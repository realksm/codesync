/**
 * Chrome MV3 Background Service Worker.
 * Handles onboarding launch, GitHub API operations, submission sync,
 * approach note updates, spaced-repetition reviews, and historical backfill.
 * Keeps the GitHub Personal Access Token strictly isolated from web page content scripts.
 */

import { MESSAGE_TYPES, STORAGE_KEYS } from '../shared/constants.js';
import {
  clearHistory,
  computeStats,
  getConfig,
  getHistory,
  saveConfig,
} from '../shared/storage.js';
import {
  getDueReviews,
  getReviewItems,
  getReviewKey,
  markReviewed,
  toggleReviewFlag,
} from '../shared/review-scheduler.js';
import {
  createBackfillManager,
  LEETCODE_BACKFILL_SCRIPT,
} from './backfill-engine.js';
import { createGitHubClient } from './github-client.js';
import {
  retryFailedSync,
  syncSubmission,
  updateSubmissionNote,
} from './sync-engine.js';

const PLATFORM_INJECTIONS = [
  {
    urls: ['https://leetcode.com/*'],
    main: ['src/platforms/leetcode/page-interceptor.js'],
    isolated: ['src/platforms/leetcode/content-script.js'],
  },
  {
    urls: [
      'https://www.geeksforgeeks.org/problems/*',
      'https://practice.geeksforgeeks.org/problems/*',
    ],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/geeksforgeeks/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/geeksforgeeks/content-script.js',
    ],
  },
  {
    urls: ['https://codeforces.com/*'],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/codeforces/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/codeforces/content-script.js',
    ],
  },
  {
    urls: ['https://www.hackerrank.com/*'],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/hackerrank/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/hackerrank/content-script.js',
    ],
  },
  {
    urls: ['https://www.codechef.com/*'],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/codechef/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/codechef/content-script.js',
    ],
  },
  {
    urls: ['https://neetcode.io/*'],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/neetcode/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/neetcode/content-script.js',
    ],
  },
  {
    urls: [
      'https://takeuforward.org/*',
      'https://www.takeuforward.org/*',
      'https://tuf.plus/*',
    ],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/takeuforward/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/takeuforward/content-script.js',
    ],
  },
  {
    urls: ['https://atcoder.jp/*'],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/atcoder/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/atcoder/content-script.js',
    ],
  },
  {
    urls: ['https://cses.fi/*'],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/cses/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/cses/content-script.js',
    ],
  },
  {
    urls: [
      'https://www.naukri.com/code360/*',
      'https://naukri.com/code360/*',
      'https://www.codingninjas.com/studio/*',
    ],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/code360/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/code360/content-script.js',
    ],
  },
];

let backfillManager = null;

function getBackfillManager() {
  if (!backfillManager) {
    backfillManager = createBackfillManager({
      syncFn: (submission, deps) => syncSubmission({ ...submission, isManual: true }, deps),
    });
  }
  return backfillManager;
}

// Open first-time setup wizard on install, and attach scripts to any already-open coding platform tabs
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    chrome.tabs.create({
      url: chrome.runtime.getURL('src/onboarding/onboarding.html'),
    });
  }

  if (chrome.scripting && chrome.tabs) {
    for (const entry of PLATFORM_INJECTIONS) {
      chrome.tabs.query({ url: entry.urls }, (tabs) => {
        if (chrome.runtime.lastError || !Array.isArray(tabs)) return;
        for (const tab of tabs) {
          if (!tab.id) continue;
          chrome.scripting
            .executeScript({
              target: { tabId: tab.id },
              files: entry.main,
              world: 'MAIN',
            })
            .catch(() => {});
          chrome.scripting
            .executeScript({
              target: { tabId: tab.id },
              files: entry.isolated,
              world: 'ISOLATED',
            })
            .catch(() => {});
        }
      });
    }
  }
});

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

/**
 * Normalizes the disabledPlatforms array from config.
 */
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
    autoPushOnAccepted: config.autoPushOnAccepted,
    showFloatingButton: config.showFloatingButton,
    disabledPlatforms: normalizeDisabledPlatforms(config),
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

function waitForTabComplete(tabId, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      if (err) reject(err);
      else resolve();
    };

    const onUpdated = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        finish();
      }
    };

    const onRemoved = (removedTabId) => {
      if (removedTabId === tabId) {
        finish(new Error('LeetCode tab was closed before backfill could read submissions.'));
      }
    };

    const timer = setTimeout(() => {
      finish(
        new Error(
          'Timed out waiting for leetcode.com to load. Open and sign in to leetcode.com, then retry.'
        )
      );
    }, timeoutMs);

    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);

    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) {
        finish(new Error(chrome.runtime.lastError.message));
      } else if (tab?.status === 'complete') {
        finish();
      }
    });
  });
}

async function handleMessage(message, sender) {
  const { type, payload } = message || {};

  switch (type) {
    case MESSAGE_TYPES.SYNC_SUBMISSION: {
      return syncSubmission(payload);
    }

    case MESSAGE_TYPES.OPEN_SETUP: {
      await chrome.tabs.create({
        url: chrome.runtime.getURL('src/onboarding/onboarding.html'),
      });
      return { ok: true };
    }

    case MESSAGE_TYPES.CHECK_PROBLEM_SYNCED: {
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
      const { token, ...safeConfig } = config;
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
        config: {
          ...safeConfig,
          disabledPlatforms,
          hasToken: Boolean(token),
          tokenType: token ? (token.startsWith('github_pat_') ? 'fine-grained' : 'classic') : '',
          tokenPreview: token
            ? `${token.slice(0, 6)}••••••${token.slice(-4)}`
            : '',
        },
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

      const result = await updateSubmissionNote({
        folderPath,
        timeComplexity,
        spaceComplexity,
        notes,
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

      const platform = String(payload?.platform || 'leetcode').trim().toLowerCase();
      if (platform !== 'leetcode') {
        return {
          ok: false,
          error: `Historical backfill currently supports LeetCode only (received "${platform}").`,
        };
      }

      const config = await getConfig();
      if (!config.setupComplete || !config.token || !config.owner || !config.repo) {
        return {
          ok: false,
          code: 'NOT_CONFIGURED',
          error: 'GitHub repository is not configured yet. Complete setup before importing.',
        };
      }

      const manager = getBackfillManager();
      const currentStatus = manager.getStatus();
      if (currentStatus.status === 'running' || currentStatus.status === 'paused') {
        return { ok: true, status: currentStatus };
      }

      const maxCountRaw = Number(payload?.maxCount ?? 100);
      const maxCount =
        Number.isFinite(maxCountRaw) && maxCountRaw > 0
          ? Math.min(500, Math.floor(maxCountRaw))
          : 100;
      const latestPerProblem = payload?.latestPerProblem !== false;
      const delayMsRaw = Number(payload?.delayMs ?? 900);
      const delayMs =
        Number.isFinite(delayMsRaw) && delayMsRaw >= 0 ? delayMsRaw : 900;

      const pushedStore = await chrome.storage.local.get(STORAGE_KEYS.PUSHED_SUBMISSIONS);
      const existingSubmissionIds = Array.isArray(pushedStore?.[STORAGE_KEYS.PUSHED_SUBMISSIONS])
        ? pushedStore[STORAGE_KEYS.PUSHED_SUBMISSIONS]
        : [];

      const fetchSubmissions = async (onProgress) => {
        if (typeof onProgress === 'function') {
          onProgress({ currentProblem: 'Connecting to leetcode.com...' });
        }

        const existingTabs = await chrome.tabs.query({ url: ['https://leetcode.com/*'] });
        let targetTab =
          existingTabs.find((t) => typeof t.id === 'number' && !t.discarded) || null;
        let createdTempTabId = null;

        try {
          if (!targetTab) {
            const created = await chrome.tabs.create({
              url: 'https://leetcode.com/problemset/',
              active: false,
            });
            if (!created || typeof created.id !== 'number') {
              throw new Error(
                'Open https://leetcode.com and sign in before starting a backfill import.'
              );
            }
            createdTempTabId = created.id;
            targetTab = created;
            await waitForTabComplete(created.id);
          } else if (targetTab.status !== 'complete') {
            await waitForTabComplete(targetTab.id);
          }

          if (typeof onProgress === 'function') {
            onProgress({ currentProblem: 'Fetching accepted LeetCode submissions...' });
          }

          const injectionResults = await chrome.scripting.executeScript({
            target: { tabId: targetTab.id },
            world: 'MAIN',
            func: LEETCODE_BACKFILL_SCRIPT,
            args: [
              {
                limit: maxCount,
                maxCount,
                latestPerProblem,
                existingSubmissionIds,
              },
            ],
          });

          const submissions = injectionResults?.[0]?.result;
          if (!Array.isArray(submissions)) {
            throw new Error(
              'Could not read submissions from leetcode.com. Open leetcode.com, sign in, and retry.'
            );
          }
          return submissions;
        } finally {
          if (createdTempTabId !== null) {
            chrome.tabs.remove(createdTempTabId).catch(() => {});
          }
        }
      };

      manager
        .start(fetchSubmissions, {
          platform: 'LeetCode',
          latestPerProblem,
          delayMs,
        })
        .catch(() => {});

      return {
        ok: true,
        status: manager.getStatus(),
      };
    }

    case MESSAGE_TYPES.GET_BACKFILL_STATUS: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      return {
        ok: true,
        status: getBackfillManager().getStatus(),
      };
    }

    case MESSAGE_TYPES.CONTROL_BACKFILL: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      const action = String(payload?.action || '').trim().toLowerCase();
      const manager = getBackfillManager();

      if (action === 'pause') {
        return { ok: true, status: manager.pause() };
      }
      if (action === 'resume') {
        return { ok: true, status: manager.resume() };
      }
      if (action === 'cancel') {
        return { ok: true, status: manager.cancel() };
      }
      return { ok: false, error: `Unsupported backfill action: ${action}` };
    }

    case MESSAGE_TYPES.SAVE_CONFIG: {
      if (!isExtensionPageSender(sender)) {
        return { ok: false, error: 'Unauthorized request origin.' };
      }
      const updates = { ...(payload || {}) };
      if (updates.clearToken) {
        updates.token = '';
        updates.setupComplete = false;
        delete updates.clearToken;
      } else if (updates.token === undefined || updates.token === '') {
        // Preserve existing token if caller didn't supply a new one
        delete updates.token;
      }
      const next = await saveConfig(updates);
      const { token, ...safeNext } = next;
      return {
        ok: true,
        config: {
          ...safeNext,
          disabledPlatforms: normalizeDisabledPlatforms(next),
          hasToken: Boolean(token),
          tokenType: token ? (token.startsWith('github_pat_') ? 'fine-grained' : 'classic') : '',
          tokenPreview: token
            ? `${token.slice(0, 6)}••••••${token.slice(-4)}`
            : '',
        },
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
