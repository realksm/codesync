/**
 * Chrome MV3 Background Service Worker.
 * Handles onboarding launch, GitHub API operations, submission sync,
 * approach note updates, spaced-repetition reviews, settings import, and historical backfill.
 * Keeps the GitHub Personal Access Token strictly isolated from web page content scripts.
 */

import { DEFAULT_GITHUB_OAUTH_CLIENT_ID, MESSAGE_TYPES, STORAGE_KEYS } from '../shared/constants.js';
import {
  clearHistory,
  computeStats,
  getConfig,
  getHistory,
  normalizePlatformRoutes,
  saveConfig,
} from '../shared/storage.js';
import {
  STORAGE_KEY as REVIEW_STORAGE_KEY,
  getDueReviews,
  getReviewItems,
  getReviewKey,
  markReviewed,
  toggleReviewFlag,
} from '../shared/review-scheduler.js';
import { createGitHubClient } from './github-client.js';
import { createDeviceAuthManager } from './github-device-auth.js';
import { createLeetCodeBackfillRunner } from './leetcode-backfill-runner.js';
import { attachScriptsToOpenPlatformTabs } from './platform-injections.js';
import {
  rebuildRootReadme,
  retryFailedSync,
  syncHistoryFromGithub,
  syncSubmission,
  updateSubmissionNote,
} from './sync-engine.js';

const backfillRunner = createLeetCodeBackfillRunner();
const deviceAuthManager = createDeviceAuthManager();

const IMPORTABLE_CONFIG_KEYS = [
  'branch',
  'basePath',
  'folderPreset',
  'folderTemplate',
  'autoPushOnAccepted',
  'showFloatingButton',
  'includeReadme',
  'includeStatsInCommit',
  'updateRootReadme',
  'keepMultipleApproaches',
  'disabledPlatforms',
  'platformRoutes',
];

// Open first-time setup wizard on install, and attach scripts to any already-open coding platform tabs
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    chrome.tabs.create({
      url: chrome.runtime.getURL('src/onboarding/onboarding.html'),
    });
  }
  attachScriptsToOpenPlatformTabs();
});

if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    backfillRunner.handleKeepaliveAlarm(alarm).catch(() => {});
  });
}

/**
 * Verifies a message came from an extension page (popup or onboarding/options tab)
 * and not a content script injected into a third-party webpage.
 */
function isExtensionPageSender(sender) {
  if (!sender || sender.id !== chrome.runtime.id) {
    return false;
  }
  const extensionPrefix = chrome.runtime.getURL('');
  if (typeof sender.url === 'string' && sender.url.startsWith(extensionPrefix)) {
    return true;
  }
  return !sender.tab;
}

/**
 * Verifies a message came from either an extension page or an injected platform tab
 * belonging to this extension.
 */
function isAllowedRuntimeSender(sender) {
  if (!sender || sender.id !== chrome.runtime.id) {
    return false;
  }
  return isExtensionPageSender(sender) || Boolean(sender.tab);
}

function normalizeDisabledPlatforms(config) {
  return Array.isArray(config?.disabledPlatforms)
    ? config.disabledPlatforms
        .map((id) => String(id || '').trim().toLowerCase())
        .filter(Boolean)
    : [];
}

/**
 * Returns a sanitized public config safe to share with content scripts (NO token!).
 */
function toPublicConfig(config) {
  return {
    setupComplete: Boolean(config.setupComplete && config.token && config.owner && config.repo),
    owner: config.owner,
    repo: config.repo,
    branch: config.branch,
    platformRoutes: normalizePlatformRoutes(config.platformRoutes),
    autoPushOnAccepted: config.autoPushOnAccepted,
    showFloatingButton: config.showFloatingButton,
    disabledPlatforms: normalizeDisabledPlatforms(config),
  };
}

function toSafeExtensionConfig(config) {
  const { token, ...safeConfig } = config;
  return {
    ...safeConfig,
    platformRoutes: normalizePlatformRoutes(config.platformRoutes),
    disabledPlatforms: normalizeDisabledPlatforms(config),
    hasToken: Boolean(token),
    tokenType: token
      ? token.startsWith('github_pat_')
        ? 'fine-grained'
        : token.startsWith('gho_')
          ? 'oauth'
          : 'classic'
      : '',
    tokenPreview: token ? `${token.slice(0, 6)}••••••${token.slice(-4)}` : '',
  };
}

function deriveFolderPath(solutionPath) {
  const str = String(solutionPath || '').trim();
  if (!str) return '';
  const idx = str.lastIndexOf('/');
  return idx > 0 ? str.slice(0, idx) : '';
}

function getEntryFolderPath(entry) {
  if (!entry || typeof entry !== 'object') return '';
  return String(entry.folderPath || deriveFolderPath(entry.solutionPath) || '').trim();
}

function sanitizeHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const { retryPayload, ...rest } = entry;
  return {
    ...rest,
    folderPath: getEntryFolderPath(rest),
    canRetry: Boolean(retryPayload),
    approachNotes: rest.approachNotes || null,
    review: rest.review || null,
  };
}

function findHistoryEntryByTarget(history, payload) {
  const folderPath = String(payload?.folderPath || '').trim();
  const reviewKey = String(payload?.reviewKey || payload?.key || '').trim();
  const platform = String(payload?.platform || '').trim().toLowerCase();
  const slug = String(payload?.problemSlug || '').trim().toLowerCase();

  if (folderPath) {
    const byFolder =
      history.find((item) => item.status === 'synced' && getEntryFolderPath(item) === folderPath) ||
      history.find((item) => getEntryFolderPath(item) === folderPath);
    if (byFolder) return byFolder;
  }

  const keyToMatch = reviewKey || (folderPath.includes('::') ? folderPath : '');
  if (keyToMatch) {
    const byKey =
      history.find((item) => item.status === 'synced' && getReviewKey(item) === keyToMatch) ||
      history.find((item) => getReviewKey(item) === keyToMatch);
    if (byKey) return byKey;
  }

  if (platform && slug) {
    return (
      history.find(
        (item) =>
          item.status === 'synced' &&
          String(item.platform || 'LeetCode').toLowerCase() === platform &&
          String(item.problemSlug || '').toLowerCase() === slug
      ) || null
    );
  }

  return null;
}

function buildFallbackProblemEntry(payload) {
  const folderPath = String(payload?.folderPath || '').trim();
  if (payload?.problemSlug || payload?.problemTitle) {
    return {
      platform: String(payload.platform || 'LeetCode').trim() || 'LeetCode',
      problemId: String(payload.problemId ?? ''),
      problemTitle: String(payload.problemTitle || payload.problemSlug || '').trim(),
      problemSlug: String(payload.problemSlug || '').trim(),
      problemUrl: String(payload.problemUrl || '').trim(),
      difficulty: String(payload.difficulty || 'Unrated').trim(),
    };
  }
  if (folderPath && !folderPath.includes('::')) {
    const segments = folderPath.split(/[/\\]+/).filter(Boolean);
    const leaf = segments[segments.length - 1] || folderPath;
    const platform = segments.length >= 2 ? segments[0] : 'LeetCode';
    const slug = leaf.replace(/^\d+-/, '') || leaf;
    return {
      platform,
      problemId: '',
      problemTitle: slug,
      problemSlug: slug,
      problemUrl: '',
      difficulty: 'Unrated',
    };
  }
  return null;
}

async function patchHistoryEntriesByMatch(matcher, patch) {
  const history = await getHistory();
  let changed = false;
  let updatedEntry = null;
  const next = history.map((item) => {
    if (matcher(item)) {
      changed = true;
      const merged = { ...item, ...patch };
      if (!updatedEntry) updatedEntry = merged;
      return merged;
    }
    return item;
  });
  if (changed) {
    await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: next });
  }
  return updatedEntry;
}

async function handleMessage(message, sender) {
  const { type, payload } = message || {};

  switch (type) {
    case MESSAGE_TYPES.SYNC_SUBMISSION: {
      if (!isAllowedRuntimeSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      return syncSubmission(payload);
    }

    case MESSAGE_TYPES.OPEN_SETUP: {
      if (!isAllowedRuntimeSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      await chrome.tabs.create({
        url: chrome.runtime.getURL('src/onboarding/onboarding.html'),
      });
      return { ok: true };
    }

    case MESSAGE_TYPES.CHECK_PROBLEM_SYNCED: {
      if (!isAllowedRuntimeSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      const [config, history, reviewItems] = await Promise.all([
        getConfig(),
        getHistory(),
        getReviewItems(),
      ]);
      const slug = String(payload?.problemSlug || '').toLowerCase();
      const platformName = String(payload?.platform || 'LeetCode');
      const platform = platformName.toLowerCase();
      const match = slug
        ? history.find(
            (item) =>
              item.status === 'synced' &&
              String(item.problemSlug || '').toLowerCase() === slug &&
              String(item.platform || 'LeetCode').toLowerCase() === platform
          )
        : null;

      const folderPath = match ? getEntryFolderPath(match) : '';
      const reviewKey = match
        ? getReviewKey(match)
        : slug
          ? getReviewKey({ platform: platformName, problemSlug: slug })
          : '';
      const rawReview = reviewKey ? reviewItems[reviewKey] || null : null;
      const review = rawReview ? { ...rawReview, folderPath } : null;
      const publicConfig = toPublicConfig(config);

      return {
        ok: true,
        config: publicConfig,
        disabledPlatforms: publicConfig.disabledPlatforms,
        syncedEntry: match
          ? {
              solutionUrl: match.solutionUrl,
              commitUrl: match.commitUrl,
              solutionPath: match.solutionPath,
              folderPath,
              language: match.language,
              timestamp: match.timestamp,
              problemTitle: match.problemTitle,
              problemSlug: match.problemSlug,
              platform: match.platform,
              approachNotes: match.approachNotes || null,
              review,
            }
          : null,
      };
    }

    case MESSAGE_TYPES.GET_STATE: {
      if (!isExtensionPageSender(sender)) {
        const config = await getConfig();
        const publicConfig = toPublicConfig(config);
        return {
          ok: true,
          config: publicConfig,
          disabledPlatforms: publicConfig.disabledPlatforms,
        };
      }
      const [config, history, reviewItems] = await Promise.all([
        getConfig(),
        getHistory(),
        getReviewItems(),
      ]);
      const stats = computeStats(history);
      const disabledPlatforms = normalizeDisabledPlatforms(config);

      const folderPathByKey = new Map();
      for (const item of history) {
        const key = getReviewKey(item);
        const fp = getEntryFolderPath(item);
        if (key && fp && (!folderPathByKey.has(key) || item.status === 'synced')) {
          folderPathByKey.set(key, fp);
        }
      }

      const enrichedReviews = {};
      for (const [key, item] of Object.entries(reviewItems)) {
        enrichedReviews[key] = {
          ...item,
          folderPath: folderPathByKey.get(key) || '',
        };
      }

      const enrichedHistory = history.map(({ retryPayload, ...rest }) => {
        const folderPath = getEntryFolderPath(rest);
        const key = getReviewKey(rest);
        const matchedReview = key && enrichedReviews[key] ? enrichedReviews[key] : null;
        return {
          ...rest,
          folderPath,
          canRetry: Boolean(retryPayload),
          review: matchedReview,
          approachNotes: rest.approachNotes || null,
        };
      });

      return {
        ok: true,
        config: toSafeExtensionConfig(config),
        disabledPlatforms,
        history: enrichedHistory,
        stats,
        reviews: enrichedReviews,
        dueReviews: getDueReviews(enrichedReviews),
      };
    }

    case MESSAGE_TYPES.UPDATE_NOTE: {
      if (!isAllowedRuntimeSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }

      const folderPath = String(payload?.folderPath || '').trim();
      const timeComplexity = String(payload?.timeComplexity || '').trim();
      const spaceComplexity = String(payload?.spaceComplexity || '').trim();
      const notes = String(payload?.notes || '').trim();

      const history = await getHistory();
      const matched = findHistoryEntryByTarget(history, { folderPath, platform: payload?.platform });

      const result = await updateSubmissionNote({
        folderPath,
        timeComplexity,
        spaceComplexity,
        notes,
        platform: payload?.platform || matched?.platform || '',
        repoFullName: matched?.repoFullName || '',
        branch: matched?.branch || '',
      });

      if (!result?.ok) {
        return result || { ok: false, error: 'Failed to update approach notes.' };
      }

      const approachNotes = { timeComplexity, spaceComplexity, notes };
      await patchHistoryEntriesByMatch(
        (item) => getEntryFolderPath(item) === folderPath,
        { approachNotes }
      );

      return {
        ok: true,
        result,
        approachNotes,
      };
    }

    case MESSAGE_TYPES.TOGGLE_REVIEW: {
      if (!isAllowedRuntimeSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }

      const [history, reviewItems] = await Promise.all([getHistory(), getReviewItems()]);
      const matchedEntry = findHistoryEntryByTarget(history, payload);
      const rawFolderPath = String(payload?.folderPath || '').trim();
      const explicitKey = String(payload?.reviewKey || payload?.key || '').trim();

      const existingReview =
        (explicitKey && reviewItems[explicitKey]) ||
        (rawFolderPath && reviewItems[rawFolderPath]) ||
        null;

      const problemEntry =
        matchedEntry || existingReview || buildFallbackProblemEntry(payload);

      if (!problemEntry) {
        return { ok: false, error: 'Could not identify problem to toggle review flag.' };
      }

      const res = await toggleReviewFlag(problemEntry);
      const resolvedFolderPath =
        getEntryFolderPath(matchedEntry) ||
        (!rawFolderPath.includes('::') ? rawFolderPath : '');
      const review = res.item ? { ...res.item, folderPath: resolvedFolderPath } : null;

      const updatedEntry = await patchHistoryEntriesByMatch(
        (item) => getReviewKey(item) === res.key,
        { review }
      );

      return {
        ok: true,
        flagged: res.flagged,
        key: res.key,
        review,
        entry: sanitizeHistoryEntry(updatedEntry || matchedEntry),
      };
    }

    case MESSAGE_TYPES.MARK_REVIEWED: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }

      const [history, reviewItems] = await Promise.all([getHistory(), getReviewItems()]);
      const matchedEntry = findHistoryEntryByTarget(history, payload);
      const rawFolderPath = String(payload?.folderPath || '').trim();
      const explicitKey = String(payload?.reviewKey || payload?.key || '').trim();

      const targetKey = matchedEntry
        ? getReviewKey(matchedEntry)
        : explicitKey ||
          (rawFolderPath && reviewItems[rawFolderPath]
            ? rawFolderPath
            : payload?.platform && (payload?.problemSlug || payload?.problemTitle)
              ? getReviewKey(payload)
              : rawFolderPath);

      if (!targetKey) {
        return { ok: false, error: 'Review target is required.' };
      }

      const res = await markReviewed(targetKey);
      if (!res.found) {
        return { ok: false, error: 'Review item not found.' };
      }

      const resolvedFolderPath =
        getEntryFolderPath(matchedEntry) ||
        (!rawFolderPath.includes('::') ? rawFolderPath : '');
      const review = res.item ? { ...res.item, folderPath: resolvedFolderPath } : null;

      const updatedEntry = await patchHistoryEntriesByMatch(
        (item) => getReviewKey(item) === res.key,
        { review }
      );

      return {
        ok: true,
        key: res.key,
        review,
        entry: sanitizeHistoryEntry(updatedEntry || matchedEntry),
      };
    }

    case MESSAGE_TYPES.START_BACKFILL: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      return backfillRunner.start(payload);
    }

    case MESSAGE_TYPES.GET_BACKFILL_STATUS: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      return backfillRunner.getStatus();
    }

    case MESSAGE_TYPES.CONTROL_BACKFILL: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      return backfillRunner.control(payload?.action);
    }

    case MESSAGE_TYPES.REBUILD_ROOT_README: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      return rebuildRootReadme();
    }

    case MESSAGE_TYPES.SYNC_HISTORY_FROM_GITHUB: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      return syncHistoryFromGithub();
    }

    case MESSAGE_TYPES.IMPORT_SETTINGS: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }

      const rawConfig = payload?.config && typeof payload.config === 'object' ? payload.config : {};
      const safePatch = {};
      for (const key of IMPORTABLE_CONFIG_KEYS) {
        if (rawConfig[key] !== undefined) {
          safePatch[key] =
            key === 'platformRoutes' ? normalizePlatformRoutes(rawConfig[key]) : rawConfig[key];
        }
      }

      const nextConfig = Object.keys(safePatch).length > 0 ? await saveConfig(safePatch) : await getConfig();

      let importedReviews = 0;
      const incomingReviews =
        payload?.reviews && typeof payload.reviews === 'object' && !Array.isArray(payload.reviews)
          ? payload.reviews
          : null;
      if (incomingReviews && Object.keys(incomingReviews).length > 0) {
        const existingReviews = await getReviewItems();
        const merged = { ...existingReviews };
        for (const [key, item] of Object.entries(incomingReviews)) {
          if (!key || !item || typeof item !== 'object') continue;
          merged[key] = {
            ...item,
            key,
          };
          importedReviews += 1;
        }
        await chrome.storage.local.set({ [REVIEW_STORAGE_KEY]: merged });
      }

      return {
        ok: true,
        config: toSafeExtensionConfig(nextConfig),
        importedReviews,
      };
    }

    case MESSAGE_TYPES.START_DEVICE_AUTH: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      const savedConfig = await getConfig();
      const clientId = String(
        payload?.clientId || savedConfig.githubOAuthClientId || DEFAULT_GITHUB_OAUTH_CLIENT_ID
      ).trim();
      if (!clientId) {
        return {
          ok: false,
          error: 'Enter your GitHub OAuth App Client ID first.',
        };
      }
      await saveConfig({ githubOAuthClientId: clientId });
      const session = await deviceAuthManager.start({ clientId, scope: 'repo' });
      return { ok: true, session };
    }

    case MESSAGE_TYPES.POLL_DEVICE_AUTH: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      const pollRes = await deviceAuthManager.poll();
      if (pollRes.status === 'authorized' && pollRes.accessToken) {
        const client = createGitHubClient(pollRes.accessToken);
        const user = await client.verifyToken();
        const next = await saveConfig({
          token: pollRes.accessToken,
          tokenWriteAccess: '',
          githubOAuthClientId: pollRes.clientId || (await getConfig()).githubOAuthClientId,
          username: user.login,
          avatarUrl: user.avatarUrl,
        });
        return {
          ok: true,
          status: 'authorized',
          user,
          config: toSafeExtensionConfig(next),
        };
      }
      return { ok: true, ...pollRes };
    }

    case MESSAGE_TYPES.CANCEL_DEVICE_AUTH: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      return { ok: true, ...deviceAuthManager.cancel() };
    }

    case MESSAGE_TYPES.SAVE_CONFIG: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      const updates = { ...(payload || {}) };
      if (updates.platformRoutes !== undefined) {
        updates.platformRoutes = normalizePlatformRoutes(updates.platformRoutes);
      }
      if (updates.clearToken) {
        updates.token = '';
        updates.tokenWriteAccess = '';
        updates.setupComplete = false;
        delete updates.clearToken;
      } else if (updates.token === undefined || updates.token === '') {
        delete updates.token;
      } else if (updates.tokenWriteAccess === undefined) {
        updates.tokenWriteAccess = '';
      }
      const next = await saveConfig(updates);
      return {
        ok: true,
        config: toSafeExtensionConfig(next),
      };
    }

    case MESSAGE_TYPES.VERIFY_TOKEN: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      const token = payload?.token || (await getConfig()).token;
      const client = createGitHubClient(token);
      const user = await client.verifyToken();
      return { ok: true, user };
    }

    case MESSAGE_TYPES.LIST_REPOS: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      const token = payload?.token || (await getConfig()).token;
      const client = createGitHubClient(token);
      const { repos, writeAccess } = await client.listRepositories({
        detectSoleRepo: Boolean(payload?.detectSoleRepo),
      });
      return { ok: true, repos, writeAccess };
    }

    case MESSAGE_TYPES.LIST_BRANCHES: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      const token = payload?.token || (await getConfig()).token;
      const client = createGitHubClient(token);
      const branches = await client.listBranches(payload.owner, payload.repo);
      return { ok: true, branches };
    }

    case MESSAGE_TYPES.CREATE_REPO: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      const token = payload?.token || (await getConfig()).token;
      const client = createGitHubClient(token);
      const repo = await client.createRepository({
        name: payload.name,
        description: payload.description,
        isPrivate: payload.isPrivate,
      });
      return { ok: true, repo };
    }

    case MESSAGE_TYPES.RETRY_SYNC: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      return retryFailedSync(payload?.entryId);
    }

    case MESSAGE_TYPES.CLEAR_HISTORY: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      await clearHistory();
      return { ok: true };
    }

    default:
      return { ok: false, error: `Unknown message type: ${type}` };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then((result) => sendResponse(result))
    .catch((err) => {
      sendResponse({
        ok: false,
        error: err?.message || 'Unexpected background error.',
        status: err?.status || 0,
      });
    });
  return true; // keep message channel open for async response
});
