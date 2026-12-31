/**
 * Storage helper wrapping chrome.storage.local with clean defaults and history management.
 */

import {
  DEFAULT_CONFIG,
  MAX_DEDUP_IDS,
  MAX_HISTORY_ITEMS,
  MAX_RETRY_PAYLOADS,
  STORAGE_KEYS,
} from './constants.js';

/**
 * Reads the user configuration merged with defaults.
 *
 * @param {object} [storageArea]
 * @returns {Promise<typeof DEFAULT_CONFIG>}
 */
export async function getConfig(storageArea = chrome.storage.local) {
  const result = await storageArea.get(STORAGE_KEYS.CONFIG);
  return { ...DEFAULT_CONFIG, ...(result[STORAGE_KEYS.CONFIG] || {}) };
}

/**
 * Persists partial or full configuration updates.
 *
 * @param {Partial<typeof DEFAULT_CONFIG>} updates
 * @param {object} [storageArea]
 */
export async function saveConfig(updates, storageArea = chrome.storage.local) {
  const current = await getConfig(storageArea);
  const next = { ...current, ...updates };
  await storageArea.set({ [STORAGE_KEYS.CONFIG]: next });
  return next;
}

/**
 * Returns the sync history array (most recent first).
 *
 * @param {object} [storageArea]
 * @returns {Promise<Array<object>>}
 */
export async function getHistory(storageArea = chrome.storage.local) {
  const result = await storageArea.get(STORAGE_KEYS.HISTORY);
  return Array.isArray(result[STORAGE_KEYS.HISTORY]) ? result[STORAGE_KEYS.HISTORY] : [];
}

/**
 * Prepends a sync history item, trims to MAX_HISTORY_ITEMS, and caps full
 * retryPayload retention to the latest MAX_RETRY_PAYLOADS failed entries so
 * chrome.storage.local never bloats on repeated failures.
 *
 * @param {object} entry
 * @param {object} [storageArea]
 */
export async function recordHistory(entry, storageArea = chrome.storage.local) {
  const history = await getHistory(storageArea);
  const filtered = history.filter((item) => item.id !== entry.id);
  const trimmed = [entry, ...filtered].slice(0, MAX_HISTORY_ITEMS);
  let retryCount = 0;
  const next = trimmed.map((item) => {
    if (!item || !item.retryPayload) return item;
    retryCount += 1;
    if (retryCount <= MAX_RETRY_PAYLOADS) return item;
    const { retryPayload, ...rest } = item;
    return rest;
  });
  await storageArea.set({ [STORAGE_KEYS.HISTORY]: next });
  return next;
}

function getNormalizedProblemKey(item) {
  const platform = String(item?.platform || 'LeetCode').trim().toLowerCase();
  const ident = String(item?.problemSlug || item?.problemTitle || item?.problemId || '')
    .trim()
    .toLowerCase();
  return ident ? `${platform}::${ident}` : '';
}

function getNormalizedFolderKey(item) {
  const folder = String(item?.folderPath || '').trim();
  if (folder) return folder.toLowerCase();
  const sol = String(item?.solutionPath || '').trim();
  const idx = sol.lastIndexOf('/');
  return idx > 0 ? sol.slice(0, idx).toLowerCase() : '';
}

/**
 * Appends historical entries restored from GitHub (e.g., root README.md)
 * without overwriting richer local entries that already exist in storage.
 *
 * @param {Array<object>} entries
 * @param {object} [storageArea]
 */
export async function mergeHistoryEntries(entries, storageArea = chrome.storage.local) {
  const history = await getHistory(storageArea);
  const incoming = Array.isArray(entries) ? entries : [];
  if (incoming.length === 0) {
    return { history, added: 0 };
  }

  const existingFolders = new Set();
  const existingKeys = new Set();

  for (const item of history) {
    if (!item || item.status !== 'synced') continue;
    const fk = getNormalizedFolderKey(item);
    const pk = getNormalizedProblemKey(item);
    if (fk) existingFolders.add(fk);
    if (pk) existingKeys.add(pk);
  }

  const toAppend = [];
  for (const entry of incoming) {
    if (!entry || entry.status !== 'synced') continue;
    const fk = getNormalizedFolderKey(entry);
    const pk = getNormalizedProblemKey(entry);
    if ((fk && existingFolders.has(fk)) || (pk && existingKeys.has(pk))) {
      continue;
    }
    if (fk) existingFolders.add(fk);
    if (pk) existingKeys.add(pk);
    toAppend.push(entry);
  }

  if (toAppend.length === 0) {
    return { history, added: 0 };
  }

  const next = [...history, ...toAppend].slice(0, MAX_HISTORY_ITEMS);
  await storageArea.set({ [STORAGE_KEYS.HISTORY]: next });
  return { history: next, added: toAppend.length };
}

/**
 * Clears all sync history entries.
 *
 * @param {object} [storageArea]
 */
export async function clearHistory(storageArea = chrome.storage.local) {
  await storageArea.set({ [STORAGE_KEYS.HISTORY]: [] });
}

/**
 * Checks whether a submission ID has already been pushed to avoid duplicates.
 *
 * @param {string} submissionKey
 * @param {object} [storageArea]
 */
export async function isSubmissionPushed(submissionKey, storageArea = chrome.storage.local) {
  if (!submissionKey) return false;
  const result = await storageArea.get(STORAGE_KEYS.PUSHED_SUBMISSIONS);
  const pushed = Array.isArray(result[STORAGE_KEYS.PUSHED_SUBMISSIONS])
    ? result[STORAGE_KEYS.PUSHED_SUBMISSIONS]
    : [];
  return pushed.includes(String(submissionKey));
}

/**
 * Marks a submission key as pushed.
 *
 * @param {string} submissionKey
 * @param {object} [storageArea]
 */
export async function markSubmissionPushed(submissionKey, storageArea = chrome.storage.local) {
  if (!submissionKey) return;
  const result = await storageArea.get(STORAGE_KEYS.PUSHED_SUBMISSIONS);
  const pushed = Array.isArray(result[STORAGE_KEYS.PUSHED_SUBMISSIONS])
    ? result[STORAGE_KEYS.PUSHED_SUBMISSIONS]
    : [];
  const keyStr = String(submissionKey);
  if (!pushed.includes(keyStr)) {
    const next = [keyStr, ...pushed].slice(0, MAX_DEDUP_IDS);
    await storageArea.set({ [STORAGE_KEYS.PUSHED_SUBMISSIONS]: next });
  }
}

/**
 * Computes summary stats across unique synced problems in history.
 *
 * @param {Array<object>} history
 */
export function computeStats(history) {
  const uniqueProblems = new Map();
  let totalPushes = 0;

  for (const item of history) {
    if (item.status !== 'synced') continue;
    totalPushes += 1;
    const key =
      getNormalizedProblemKey(item) ||
      `${String(item.platform || 'LeetCode').toLowerCase()}::${String(item.problemSlug || item.problemTitle || '').toLowerCase()}`;
    if (!uniqueProblems.has(key)) {
      uniqueProblems.set(key, item.difficulty || 'Unrated');
    }
  }

  let easy = 0;
  let medium = 0;
  let hard = 0;
  let other = 0;

  for (const diff of uniqueProblems.values()) {
    const d = String(diff).toLowerCase();
    if (d === 'easy' || d === 'school' || d === 'basic') easy += 1;
    else if (d === 'medium' || d === 'moderate') medium += 1;
    else if (d === 'hard' || d === 'ninja') hard += 1;
    else other += 1;
  }

  return {
    totalSolved: uniqueProblems.size,
    totalPushes,
    easy,
    medium,
    hard,
    other,
  };
}

/**
 * Sanitizes a platformRoutes override map keyed by lowercase platform ID.
 *
 * @param {unknown} rawRoutes
 * @returns {Record<string, { owner: string, repo: string, branch: string, basePath: string }>}
 */
export function normalizePlatformRoutes(rawRoutes) {
  if (!rawRoutes || typeof rawRoutes !== 'object' || Array.isArray(rawRoutes)) {
    return {};
  }

  const normalized = {};
  for (const [rawKey, rawVal] of Object.entries(rawRoutes)) {
    const key = String(rawKey || '').trim().toLowerCase();
    if (!key || !rawVal || typeof rawVal !== 'object') continue;

    let owner = String(rawVal.owner || '').trim();
    let repo = String(rawVal.repo || '').trim();
    if (!owner && repo.includes('/')) {
      const [o, r] = repo.split('/');
      owner = (o || '').trim();
      repo = (r || '').trim();
    }
    const branch = String(rawVal.branch || '').trim();
    const hasBasePath = typeof rawVal.basePath === 'string';
    const basePath = hasBasePath ? rawVal.basePath.trim() : '';

    if ((owner && repo) || branch || basePath) {
      normalized[key] = {
        owner: owner && repo ? owner : '',
        repo: owner && repo ? repo : '',
        branch,
        basePath,
      };
    }
  }
  return normalized;
}

/**
 * Resolves the effective GitHub target (owner, repo, branch, basePath) for a given platform,
 * applying any per-platform override in `config.platformRoutes` and falling back to defaults.
 *
 * @param {object} config
 * @param {string} platform
 */
export function resolveTargetRepo(config, platform) {
  const defaultOwner = String(config?.owner || '').trim();
  const defaultRepo = String(config?.repo || '').trim();
  const defaultBranch = String(config?.branch || 'main').trim() || 'main';
  const defaultBasePath = String(config?.basePath || '').trim();

  const key = String(platform || '').trim().toLowerCase();
  const routes = normalizePlatformRoutes(config?.platformRoutes);
  const route = key ? routes[key] : null;

  if (!route) {
    return {
      owner: defaultOwner,
      repo: defaultRepo,
      branch: defaultBranch,
      basePath: defaultBasePath,
      isOverride: false,
    };
  }

  const owner = route.owner && route.repo ? route.owner : defaultOwner;
  const repo = route.owner && route.repo ? route.repo : defaultRepo;
  const branch = route.branch || defaultBranch;
  const basePath = route.basePath !== '' ? route.basePath : defaultBasePath;
  const isOverride =
    owner.toLowerCase() !== defaultOwner.toLowerCase() ||
    repo.toLowerCase() !== defaultRepo.toLowerCase() ||
    branch !== defaultBranch ||
    basePath !== defaultBasePath;

  return {
    owner,
    repo,
    branch,
    basePath,
    isOverride,
  };
}

/**
 * Returns all distinct configured (owner, repo, branch) targets across default config
 * and any per-platform overrides.
 *
 * @param {object} config
 * @returns {Array<{ owner: string, repo: string, branch: string }>}
 */
export function listConfiguredTargets(config) {
  const targets = [];
  const seen = new Set();

  const add = (owner, repo, branch) => {
    const o = String(owner || '').trim();
    const r = String(repo || '').trim();
    const b = String(branch || 'main').trim() || 'main';
    if (!o || !r) return;
    const key = `${o.toLowerCase()}/${r.toLowerCase()}@${b}`;
    if (seen.has(key)) return;
    seen.add(key);
    targets.push({ owner: o, repo: r, branch: b });
  };

  add(config?.owner, config?.repo, config?.branch);
  const routes = normalizePlatformRoutes(config?.platformRoutes);
  for (const route of Object.values(routes)) {
    add(
      route.owner || config?.owner,
      route.repo || config?.repo,
      route.branch || config?.branch
    );
  }

  return targets;
}
