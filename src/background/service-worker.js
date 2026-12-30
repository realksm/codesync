/**
 * Chrome MV3 Background Service Worker.
 * Handles onboarding launch, GitHub API operations, and submission sync requests.
 * Keeps the GitHub Personal Access Token strictly isolated from web page content scripts.
 */

import { MESSAGE_TYPES } from '../shared/constants.js';
import {
  clearHistory,
  computeStats,
  getConfig,
  getHistory,
  saveConfig,
} from '../shared/storage.js';
import { createGitHubClient } from './github-client.js';
import { retryFailedSync, syncSubmission } from './sync-engine.js';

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
];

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
  };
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
      const [config, history] = await Promise.all([getConfig(), getHistory()]);
      const slug = String(payload?.problemSlug || '').toLowerCase();
      const platform = String(payload?.platform || 'LeetCode').toLowerCase();
      const match = history.find(
        (item) =>
          item.status === 'synced' &&
          String(item.problemSlug || '').toLowerCase() === slug &&
          String(item.platform || 'LeetCode').toLowerCase() === platform
      );

      return {
        ok: true,
        config: toPublicConfig(config),
        syncedEntry: match
          ? {
              solutionUrl: match.solutionUrl,
              commitUrl: match.commitUrl,
              solutionPath: match.solutionPath,
              language: match.language,
              timestamp: match.timestamp,
            }
          : null,
      };
    }

    case MESSAGE_TYPES.GET_STATE: {
      if (!isExtensionPageSender(sender)) {
        const config = await getConfig();
        return { ok: true, config: toPublicConfig(config) };
      }
      const [config, history] = await Promise.all([getConfig(), getHistory()]);
      const stats = computeStats(history);
      const { token, ...safeConfig } = config;
      return {
        ok: true,
        config: {
          ...safeConfig,
          hasToken: Boolean(token),
          tokenPreview: token
            ? `${token.slice(0, 6)}••••••${token.slice(-4)}`
            : '',
        },
        history: history.map(({ retryPayload, ...rest }) => ({
          ...rest,
          canRetry: Boolean(retryPayload),
        })),
        stats,
      };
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
          hasToken: Boolean(token),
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
      const repos = await client.listRepositories();
      return { ok: true, repos };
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
