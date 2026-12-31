/**
 * One-click backfill / historical accepted-submission import engine.
 * Decoupled from Chrome runtime globals for clean unit testing and service-worker reuse.
 */

import { STORAGE_KEYS } from '../shared/constants.js';
import { resolveLanguage } from '../shared/languages.js';
import { isSubmissionPushed, markSubmissionPushed } from '../shared/storage.js';
import { normalizeSubmission } from '../platforms/platform-registry.js';
import { syncSubmission } from './sync-engine.js';

const DEFAULT_DELAY_MS = 900;
const DEFAULT_MAX_RETRIES = 2;

export async function loadBackfillCheckpoint(
  storageArea = typeof chrome !== 'undefined' ? chrome.storage?.local : undefined
) {
  if (!storageArea || typeof storageArea.get !== 'function') return null;
  try {
    const res = await storageArea.get(STORAGE_KEYS.BACKFILL_CHECKPOINT);
    const cp = res?.[STORAGE_KEYS.BACKFILL_CHECKPOINT];
    if (cp && typeof cp === 'object' && Array.isArray(cp.remainingQueue) && cp.remainingQueue.length > 0) {
      return cp;
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearBackfillCheckpoint(
  storageArea = typeof chrome !== 'undefined' ? chrome.storage?.local : undefined
) {
  if (!storageArea) return;
  try {
    if (typeof storageArea.remove === 'function') {
      await storageArea.remove(STORAGE_KEYS.BACKFILL_CHECKPOINT);
    } else if (typeof storageArea.set === 'function') {
      await storageArea.set({ [STORAGE_KEYS.BACKFILL_CHECKPOINT]: null });
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Default async sleep helper supporting optional AbortSignal cancellation.
 *
 * @param {number} ms
 * @param {AbortSignal} [signal]
 * @returns {Promise<void>}
 */
function defaultSleep(ms, signal) {
  if (ms <= 0 || signal?.aborted) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Coerces numeric timestamps (including numeric strings from platform APIs)
 * before passing into normalizeSubmission.
 *
 * @param {unknown} rawTimestamp
 * @returns {number}
 */
function coerceTimestamp(rawTimestamp) {
  if (typeof rawTimestamp === 'number' && Number.isFinite(rawTimestamp)) {
    return rawTimestamp;
  }
  if (typeof rawTimestamp === 'string' && /^\d+$/.test(rawTimestamp.trim())) {
    return Number(rawTimestamp.trim());
  }
  return Date.now();
}

/**
 * Builds the canonical deduplication key matching sync-engine.js.
 *
 * @param {{ platform: string, submissionId: string }} submission
 * @returns {string}
 */
function buildSubmissionDedupKey(submission) {
  if (!submission?.submissionId) return '';
  return `${String(submission.platform || 'LeetCode').toLowerCase()}:${submission.submissionId}`;
}

/**
 * Normalizes a language identifier into a stable deduplication key.
 *
 * @param {string} language
 * @returns {string}
 */
function buildLanguageDedupKey(language) {
  const resolved = resolveLanguage(language);
  if (resolved && resolved.ext && resolved.ext !== 'txt') {
    return resolved.ext.toLowerCase();
  }
  return String(language || 'text').trim().toLowerCase() || 'text';
}

/**
 * Filters and deduplicates candidate submissions for backfill.
 * Keeps only accepted submissions. When `latestPerProblem` is true, retains the
 * newest accepted submission per (platform, problemSlug, language).
 *
 * @param {Array<object>} candidates
 * @param {{ latestPerProblem?: boolean }} [options]
 * @returns {Array<ReturnType<typeof normalizeSubmission>>}
 */
export function deduplicateCandidates(candidates, { latestPerProblem = true } = {}) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return [];
  }

  const normalized = [];
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'object') continue;
    const sub = normalizeSubmission({
      ...raw,
      timestamp: coerceTimestamp(raw.timestamp),
    });
    if (sub.status.toLowerCase() !== 'accepted') continue;
    normalized.push(sub);
  }

  if (!latestPerProblem) {
    const seenIds = new Set();
    const unique = [];
    for (const sub of normalized) {
      const idKey = buildSubmissionDedupKey(sub);
      if (idKey) {
        if (seenIds.has(idKey)) continue;
        seenIds.add(idKey);
      }
      unique.push(sub);
    }
    return unique;
  }

  /** @type {Map<string, number>} */
  const slotByKey = new Map();
  /** @type {Array<ReturnType<typeof normalizeSubmission>>} */
  const winners = [];

  for (const sub of normalized) {
    const platformKey = sub.platform.toLowerCase();
    const slugKey = (sub.problemSlug || sub.problemTitle || sub.problemId || sub.submissionId)
      .trim()
      .toLowerCase();
    const langKey = buildLanguageDedupKey(sub.language);
    const groupKey = `${platformKey}:${slugKey}:${langKey}`;

    if (!slotByKey.has(groupKey)) {
      slotByKey.set(groupKey, winners.length);
      winners.push(sub);
      continue;
    }

    const existingIdx = slotByKey.get(groupKey);
    const existing = winners[existingIdx];
    const isNewer =
      sub.timestamp > existing.timestamp ||
      (sub.timestamp === existing.timestamp &&
        Number(sub.submissionId || 0) > Number(existing.submissionId || 0));

    if (isNewer) {
      winners[existingIdx] = sub;
    }
  }

  return winners;
}

/**
 * Determines whether a sync result or thrown error represents an HTTP 429 or
 * HTTP 403 rate-limit response that should trigger exponential backoff retry.
 *
 * @param {any} resultOrError
 * @returns {boolean}
 */
export function isRateLimitError(resultOrError) {
  if (!resultOrError || typeof resultOrError !== 'object') {
    return false;
  }

  if (resultOrError.isRateLimit === true) {
    return true;
  }

  const code = String(resultOrError.code || '').toUpperCase();
  const message = String(resultOrError.error || resultOrError.message || '');
  let status = Number(resultOrError.status ?? resultOrError.statusCode ?? 0);

  if (!status && code.startsWith('GITHUB_')) {
    const parsed = Number(code.slice('GITHUB_'.length));
    if (Number.isFinite(parsed)) status = parsed;
  }

  if (status === 429 || code === 'GITHUB_429' || code === 'RATE_LIMITED') {
    return true;
  }

  const rateLimitPattern = /rate\s*limit|too many requests|secondary rate|abuse detection/i;
  if (status === 403 || code === 'GITHUB_403') {
    return rateLimitPattern.test(message);
  }

  return /\b429\b|too many requests|rate\s*limit\s*exceeded/i.test(message);
}

/**
 * Checks whether a submission has already been recorded as pushed in storage.
 * Supports both canonical `platform:submissionId` keys and raw `submissionId` keys.
 *
 * @param {{ platform: string, submissionId: string }} submission
 * @param {object} [storageArea]
 * @returns {Promise<boolean>}
 */
async function isAlreadyPushed(submission, storageArea) {
  if (!storageArea || !submission?.submissionId) return false;

  const dedupKey = buildSubmissionDedupKey(submission);
  if (dedupKey && (await isSubmissionPushed(dedupKey, storageArea))) {
    return true;
  }
  if (await isSubmissionPushed(String(submission.submissionId), storageArea)) {
    return true;
  }
  return false;
}

/**
 * Checks whether a failed sync result represents a fatal auth/config error
 * that should stop the backfill immediately rather than failing every item.
 *
 * @param {any} resultOrError
 * @returns {boolean}
 */
function isFatalAuthOrConfigError(resultOrError) {
  const code = String(resultOrError?.code || '').toUpperCase();
  const status = Number(resultOrError?.status ?? resultOrError?.statusCode ?? 0);
  return code === 'NOT_CONFIGURED' || code === 'GITHUB_401' || status === 401;
}

/**
 * Creates a backfill manager controlling an asynchronous, rate-limited import queue
 * with live pause, resume, cancel, deduplication, and exponential backoff retries.
 *
 * @param {object} [deps]
 * @param {typeof syncSubmission} [deps.syncFn]
 * @param {object} [deps.storageArea]
 * @param {(ms: number, signal?: AbortSignal) => Promise<void>} [deps.sleepFn]
 * @param {(status: object) => void} [deps.onStatusChange]
 */
export function createBackfillManager({
  syncFn = syncSubmission,
  batchSyncFn = null,
  storageArea = typeof chrome !== 'undefined' ? chrome.storage?.local : undefined,
  sleepFn = defaultSleep,
  onStatusChange = null,
  onCheckpoint = null,
} = {}) {
  /** @type {{
   *   status: 'idle' | 'running' | 'paused' | 'completed' | 'cancelled' | 'error',
   *   platform: string,
   *   commitMode: 'single' | 'batch',
   *   total: number,
   *   completed: number,
   *   skipped: number,
   *   failed: number,
   *   currentProblem: string,
   *   errors: Array<{ problemTitle: string, problemSlug: string, submissionId: string, error: string, code?: string }>,
   *   startedAt: number | null,
   *   syncStartedAt: number | null,
   *   finishedAt: number | null,
   * }} */
  const state = {
    status: 'idle',
    platform: 'LeetCode',
    commitMode: 'single',
    total: 0,
    completed: 0,
    skipped: 0,
    failed: 0,
    currentProblem: '',
    errors: [],
    startedAt: null,
    syncStartedAt: null,
    finishedAt: null,
  };

  /** @type {Promise<void> | null} */
  let pausePromise = null;
  /** @type {(() => void) | null} */
  let resolvePause = null;
  /** @type {Promise<object> | null} */
  let activeRunPromise = null;
  /** @type {{ cancelled: boolean, abortController: AbortController, cancelPromise: Promise<void>, triggerCancel: () => void, onProgress?: ((status: object) => void) | null } | null} */
  let currentRun = null;

  /**
   * Returns an immutable snapshot of the current backfill state with live ETA estimate.
   */
  function getStatus() {
    const processed = state.completed + state.skipped + state.failed;
    let etaMs = null;
    if (
      state.status === 'running' &&
      state.total > 0 &&
      processed > 0 &&
      processed < state.total &&
      state.syncStartedAt
    ) {
      const elapsed = Math.max(1, Date.now() - state.syncStartedAt);
      etaMs = Math.round((elapsed / processed) * (state.total - processed));
    }
    return {
      ...state,
      etaMs,
      errors: state.errors.map((entry) => ({ ...entry })),
    };
  }

  function notify() {
    const snapshot = getStatus();
    if (typeof onStatusChange === 'function') {
      try {
        onStatusChange(snapshot);
      } catch {
        // Ignore observer errors
      }
    }
    if (typeof currentRun?.onProgress === 'function') {
      try {
        currentRun.onProgress(snapshot);
      } catch {
        // Ignore observer errors
      }
    }
  }

  async function persistCheckpoint(checkpoint) {
    if (typeof onCheckpoint === 'function') {
      try {
        onCheckpoint(checkpoint);
      } catch {
        // Ignore observer errors
      }
    }
    if (!storageArea) return;
    if (!checkpoint) {
      await clearBackfillCheckpoint(storageArea);
      return;
    }
    if (typeof storageArea.set === 'function') {
      try {
        await storageArea.set({ [STORAGE_KEYS.BACKFILL_CHECKPOINT]: checkpoint });
      } catch {
        // Ignore quota/storage errors so backfill still completes
      }
    }
  }

  function releasePauseGate() {
    if (resolvePause) {
      const release = resolvePause;
      resolvePause = null;
      pausePromise = null;
      release();
    }
  }

  /**
   * Suspends cleanly without busy-waiting whenever the manager is paused.
   */
  async function waitIfPaused(run) {
    while (state.status === 'paused' && !run.cancelled) {
      if (!pausePromise) {
        pausePromise = new Promise((resolve) => {
          resolvePause = resolve;
        });
      }
      await pausePromise;
    }
  }

  /**
   * Sleeps for `ms` milliseconds while waking immediately if the run is cancelled.
   */
  async function cancellableSleep(ms, run) {
    if (ms <= 0 || run.cancelled) return;
    await Promise.race([
      Promise.resolve(sleepFn(ms, run.abortController.signal)),
      run.cancelPromise,
    ]);
  }

  /**
   * Pauses an active backfill run cleanly between items without burning CPU.
   */
  function pause() {
    if (state.status !== 'running') {
      return getStatus();
    }
    state.status = 'paused';
    if (!pausePromise) {
      pausePromise = new Promise((resolve) => {
        resolvePause = resolve;
      });
    }
    notify();
    return getStatus();
  }

  /**
   * Resumes a paused backfill run.
   */
  function resume() {
    if (state.status !== 'paused') {
      return getStatus();
    }
    state.status = 'running';
    releasePauseGate();
    notify();
    return getStatus();
  }

  /**
   * Cancels an active or paused backfill run immediately.
   */
  function cancel() {
    if (state.status !== 'running' && state.status !== 'paused') {
      return getStatus();
    }
    if (currentRun) {
      currentRun.cancelled = true;
      currentRun.abortController.abort();
      currentRun.triggerCancel();
    }
    state.status = 'cancelled';
    state.currentProblem = '';
    state.finishedAt = Date.now();
    releasePauseGate();
    notify();
    return getStatus();
  }

  /**
   * Executes a single submission sync with exponential backoff retry on
   * HTTP 429 or HTTP 403 rate-limit responses.
   */
  async function syncWithRetry(submission, run, { maxRetries, baseBackoffMs }) {
    let lastResult = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (run.cancelled) {
        return { cancelled: true };
      }

      let result;
      try {
        result = await syncFn(submission, { storageArea });
      } catch (err) {
        result = {
          ok: false,
          status: err?.status ?? err?.statusCode ?? 0,
          code: err?.status ? `GITHUB_${err.status}` : err?.code || 'SYNC_FAILED',
          error: err?.message || 'Unexpected error during sync.',
          retryAfterMs: err?.retryAfterMs,
        };
      }

      if (result && result.ok) {
        return { result };
      }

      lastResult = result || {
        ok: false,
        code: 'SYNC_FAILED',
        error: 'Sync returned an empty response.',
      };

      if (run.cancelled) {
        return { cancelled: true, result: lastResult };
      }

      if (!isRateLimitError(lastResult) || attempt >= maxRetries) {
        return { result: lastResult };
      }

      const computedBackoff = baseBackoffMs * 2 ** attempt;
      const retryAfterMs =
        typeof lastResult.retryAfterMs === 'number' && lastResult.retryAfterMs > 0
          ? Math.min(180_000, lastResult.retryAfterMs)
          : typeof lastResult.retryAfterSeconds === 'number' && lastResult.retryAfterSeconds > 0
            ? Math.min(180_000, lastResult.retryAfterSeconds * 1000)
            : 0;
      const waitMs = Math.max(computedBackoff, retryAfterMs);

      const prevProblem = state.currentProblem;
      if (waitMs >= 1000) {
        const waitSec = Math.ceil(waitMs / 1000);
        state.currentProblem = prevProblem
          ? `GitHub rate limit - waiting ${waitSec}s before retrying ${prevProblem}...`
          : `GitHub rate limit - waiting ${waitSec}s...`;
        notify();
      }

      await cancellableSleep(waitMs, run);
      if (run.cancelled) {
        return { cancelled: true, result: lastResult };
      }
      await waitIfPaused(run);
      if (run.cancelled) {
        return { cancelled: true, result: lastResult };
      }
      if (prevProblem) {
        state.currentProblem = prevProblem;
        notify();
      }
    }

    return { result: lastResult };
  }

  /**
   * Starts a backfill run from either an array of candidate submissions or
   * an async fetcher callback `fetchSubmissions(onProgress)`.
   *
   * @param {Array<object> | ((onProgress: (info: object) => void) => Promise<Array<object>>)} itemsOrFetcher
   * @param {object} [options]
   * @param {string} [options.platform='LeetCode']
   * @param {boolean} [options.latestPerProblem=true]
   * @param {number} [options.delayMs=900]
   * @param {number} [options.maxRetries=2]
   * @param {number} [options.baseBackoffMs]
   * @param {(status: object) => void} [options.onProgress]
   * @returns {Promise<ReturnType<typeof getStatus>>}
   */
  function start(itemsOrFetcher, options = {}) {
    if (state.status === 'running' || state.status === 'paused') {
      return activeRunPromise || Promise.resolve(getStatus());
    }

    const platform = String(options.platform || 'LeetCode').trim() || 'LeetCode';
    const latestPerProblem = options.latestPerProblem !== false;
    const delayMs =
      typeof options.delayMs === 'number' && Number.isFinite(options.delayMs) && options.delayMs >= 0
        ? options.delayMs
        : DEFAULT_DELAY_MS;
    const maxRetries =
      typeof options.maxRetries === 'number' && Number.isFinite(options.maxRetries) && options.maxRetries >= 0
        ? Math.floor(options.maxRetries)
        : DEFAULT_MAX_RETRIES;
    const baseBackoffMs =
      typeof options.baseBackoffMs === 'number' &&
      Number.isFinite(options.baseBackoffMs) &&
      options.baseBackoffMs >= 0
        ? options.baseBackoffMs
        : delayMs > 0
          ? delayMs * 2
          : 1000;

    let triggerCancel = () => {};
    const cancelPromise = new Promise((resolve) => {
      triggerCancel = resolve;
    });

    const run = {
      cancelled: false,
      abortController: new AbortController(),
      cancelPromise,
      triggerCancel,
      onProgress: typeof options.onProgress === 'function' ? options.onProgress : null,
    };

    currentRun = run;
    releasePauseGate();

    const commitMode = options.commitMode === 'batch' ? 'batch' : 'single';
    const initialCounts =
      options.initialCounts && typeof options.initialCounts === 'object' ? options.initialCounts : null;

    state.status = 'running';
    state.platform = platform;
    state.commitMode = commitMode;
    state.total = initialCounts ? Number(initialCounts.total || 0) : 0;
    state.completed = initialCounts ? Number(initialCounts.completed || 0) : 0;
    state.skipped = initialCounts ? Number(initialCounts.skipped || 0) : 0;
    state.failed = initialCounts ? Number(initialCounts.failed || 0) : 0;
    state.currentProblem = '';
    state.errors = initialCounts && Array.isArray(initialCounts.errors)
      ? initialCounts.errors.map((entry) => ({ ...entry }))
      : [];
    state.startedAt = initialCounts?.startedAt ? Number(initialCounts.startedAt) : Date.now();
    state.syncStartedAt = null;
    state.finishedAt = null;
    notify();

    const saveQueueCheckpoint = async (remainingQueue) => {
      if (!Array.isArray(remainingQueue) || remainingQueue.length === 0) {
        await persistCheckpoint(null);
        return;
      }
      await persistCheckpoint({
        platform,
        commitMode,
        latestPerProblem,
        delayMs,
        maxRetries,
        baseBackoffMs,
        total: state.total,
        completed: state.completed,
        skipped: state.skipped,
        failed: state.failed,
        errors: state.errors.map((entry) => ({ ...entry })),
        startedAt: state.startedAt,
        remainingQueue,
        savedAt: Date.now(),
      });
    };

    const execute = async () => {
      try {
        let rawCandidates;

        if (Array.isArray(itemsOrFetcher)) {
          rawCandidates = itemsOrFetcher;
        } else if (typeof itemsOrFetcher === 'function') {
          const onFetchProgress = (info = {}) => {
            if (run.cancelled || currentRun !== run) return;
            if (typeof info.total === 'number' && info.total >= 0) {
              state.total = info.total;
            }
            if (typeof info.currentProblem === 'string') {
              state.currentProblem = info.currentProblem;
            } else if (typeof info.message === 'string') {
              state.currentProblem = info.message;
            }
            notify();
          };

          const fetched = await itemsOrFetcher(onFetchProgress, run.abortController.signal);
          rawCandidates = Array.isArray(fetched)
            ? fetched
            : Array.isArray(fetched?.submissions)
              ? fetched.submissions
              : [];
        } else {
          throw new Error('Backfill requires an array of submissions or a fetcher function.');
        }

        if (run.cancelled) {
          await persistCheckpoint(null);
          return getStatus();
        }

        await waitIfPaused(run);
        if (run.cancelled) {
          await persistCheckpoint(null);
          return getStatus();
        }

        const queue = deduplicateCandidates(rawCandidates, { latestPerProblem });
        if (!initialCounts || state.total < state.completed + state.skipped + state.failed + queue.length) {
          state.total = initialCounts
            ? state.completed + state.skipped + state.failed + queue.length
            : queue.length;
        }
        state.syncStartedAt = Date.now();
        await saveQueueCheckpoint(queue);
        notify();

        if (commitMode === 'batch' && typeof batchSyncFn === 'function' && queue.length > 0) {
          const baseCompleted = state.completed;
          const baseSkipped = state.skipped;
          let batchOffset = 0;

          const batchRes = await batchSyncFn(queue, {
            storageArea,
            signal: run.abortController.signal,
            onProgress: (info = {}) => {
              if (run.cancelled || currentRun !== run) return;
              if (typeof info.currentProblem === 'string') state.currentProblem = info.currentProblem;
              if (typeof info.completed === 'number') state.completed = baseCompleted + info.completed;
              if (typeof info.skipped === 'number') state.skipped = baseSkipped + info.skipped;
              if (typeof info.chunkCompleted === 'number' && info.chunkCompleted > 0) {
                batchOffset += info.chunkCompleted;
                saveQueueCheckpoint(queue.slice(batchOffset)).catch(() => {});
              }
              notify();
            },
          });

          if (run.cancelled) {
            await persistCheckpoint(null);
            if (state.status !== 'cancelled') state.status = 'cancelled';
            state.currentProblem = '';
            if (!state.finishedAt) state.finishedAt = Date.now();
            notify();
            return getStatus();
          }

          if (!batchRes?.ok) {
            await persistCheckpoint(null);
            state.status = 'error';
            state.currentProblem = '';
            state.finishedAt = Date.now();
            state.errors.push({
              problemTitle: '',
              problemSlug: '',
              submissionId: '',
              error: batchRes?.error || 'Batch commit backfill failed.',
            });
            notify();
            return getStatus();
          }

          await persistCheckpoint(null);
          state.completed = baseCompleted + Number(batchRes.imported || 0);
          state.skipped = baseSkipped + Number(batchRes.skipped || 0);
          state.status = 'completed';
          state.currentProblem = '';
          state.finishedAt = Date.now();
          notify();
          return getStatus();
        }

        for (let i = 0; i < queue.length; i++) {
          if (run.cancelled) break;
          await waitIfPaused(run);
          if (run.cancelled) break;

          const submission = queue[i];
          state.currentProblem =
            submission.problemTitle || submission.problemSlug || submission.submissionId || '';
          notify();

          // Skip submissions already persisted in storage
          if (await isAlreadyPushed(submission, storageArea)) {
            state.skipped += 1;
            await saveQueueCheckpoint(queue.slice(i + 1));
            notify();
            continue;
          }

          if (run.cancelled) break;

          const outcome = await syncWithRetry(submission, run, {
            maxRetries,
            baseBackoffMs,
          });

          if (outcome.cancelled) {
            break;
          }

          const result = outcome.result;
          let didPush = false;

          if (result?.ok) {
            if (result.alreadySynced) {
              state.skipped += 1;
            } else {
              state.completed += 1;
              didPush = true;
              const dedupKey = buildSubmissionDedupKey(submission);
              if (storageArea && dedupKey) {
                await markSubmissionPushed(dedupKey, storageArea);
              }
            }
          } else if (result?.skipped) {
            state.skipped += 1;
          } else {
            state.failed += 1;
            didPush = true;
            state.errors.push({
              problemTitle: submission.problemTitle,
              problemSlug: submission.problemSlug,
              submissionId: submission.submissionId,
              error: result?.error || 'Failed to sync submission.',
              ...(result?.code ? { code: result.code } : {}),
            });

            if (isFatalAuthOrConfigError(result)) {
              await persistCheckpoint(null);
              state.status = 'error';
              state.currentProblem = '';
              state.finishedAt = Date.now();
              notify();
              return getStatus();
            }
          }

          await saveQueueCheckpoint(queue.slice(i + 1));
          notify();

          const hasMore = i < queue.length - 1;
          if (hasMore && didPush && !run.cancelled) {
            await waitIfPaused(run);
            if (run.cancelled) break;
            if (delayMs > 0) {
              await cancellableSleep(delayMs, run);
            }
            if (run.cancelled) break;
            await waitIfPaused(run);
          }
        }

        if (run.cancelled) {
          await persistCheckpoint(null);
          if (state.status !== 'cancelled') {
            state.status = 'cancelled';
          }
          state.currentProblem = '';
          if (!state.finishedAt) {
            state.finishedAt = Date.now();
          }
          notify();
          return getStatus();
        }

        await persistCheckpoint(null);
        state.status = 'completed';
        state.currentProblem = '';
        state.finishedAt = Date.now();
        notify();
        return getStatus();
      } catch (err) {
        await persistCheckpoint(null);
        if (run.cancelled) {
          return getStatus();
        }
        state.status = 'error';
        state.currentProblem = '';
        state.finishedAt = Date.now();
        state.errors.push({
          problemTitle: '',
          problemSlug: '',
          submissionId: '',
          error: err?.message || 'Backfill failed unexpectedly.',
        });
        notify();
        return getStatus();
      } finally {
        if (currentRun === run) {
          activeRunPromise = null;
          currentRun = null;
          releasePauseGate();
        }
      }
    };

    activeRunPromise = execute();
    return activeRunPromise;
  }

  /**
   * Resumes a previously persisted checkpoint after an MV3 service worker restart.
   *
   * @param {object} checkpoint
   * @param {object} [options]
   */
  function resumeFromCheckpoint(checkpoint, options = {}) {
    if (!checkpoint || !Array.isArray(checkpoint.remainingQueue) || checkpoint.remainingQueue.length === 0) {
      return Promise.resolve(getStatus());
    }
    return start(checkpoint.remainingQueue, {
      platform: checkpoint.platform || 'LeetCode',
      commitMode: checkpoint.commitMode === 'batch' ? 'batch' : 'single',
      latestPerProblem: checkpoint.latestPerProblem !== false,
      delayMs: checkpoint.delayMs ?? DEFAULT_DELAY_MS,
      maxRetries: checkpoint.maxRetries ?? DEFAULT_MAX_RETRIES,
      baseBackoffMs: checkpoint.baseBackoffMs,
      initialCounts: {
        total: checkpoint.total,
        completed: checkpoint.completed,
        skipped: checkpoint.skipped,
        failed: checkpoint.failed,
        errors: checkpoint.errors,
        startedAt: checkpoint.startedAt,
      },
      ...options,
    });
  }

  return {
    start,
    resumeFromCheckpoint,
    pause,
    resume,
    cancel,
    getStatus,
  };
}

/**
 * Self-contained page script intended to be injected into an authenticated
 * LeetCode tab via `chrome.scripting.executeScript({ target: { tabId }, func: LEETCODE_BACKFILL_SCRIPT, args: [limit] })`.
 *
 * Uses same-origin GraphQL (`submissionList` + `submissionDetails` + `questionData`)
 * with the tab's `csrftoken` cookie and returns normalized accepted submissions
 * ready for `createBackfillManager().start(...)`.
 *
 * IMPORTANT: Must remain completely self-contained (zero closure references to
 * module-scope identifiers) so Chrome can serialize and execute it cleanly.
 *
 * @param {number | { limit?: number, latestPerProblem?: boolean, delayMs?: number, pageSize?: number, existingSubmissionIds?: string[] }} [limitOrOptions=100]
 * @returns {Promise<Array<object>>}
 */
export async function fetchLeetCodeAcceptedFromPage(limitOrOptions = 100) {
  const opts =
    typeof limitOrOptions === 'number'
      ? { limit: limitOrOptions }
      : limitOrOptions && typeof limitOrOptions === 'object'
        ? limitOrOptions
        : {};

  const limit =
    typeof opts.limit === 'number' && Number.isFinite(opts.limit) && opts.limit > 0
      ? Math.floor(opts.limit)
      : 100;
  const latestPerProblem = opts.latestPerProblem !== false;
  const delayMs =
    typeof opts.delayMs === 'number' && Number.isFinite(opts.delayMs) && opts.delayMs >= 0
      ? opts.delayMs
      : 250;
  const pageSize =
    typeof opts.pageSize === 'number' && Number.isFinite(opts.pageSize) && opts.pageSize > 0
      ? Math.min(20, Math.floor(opts.pageSize))
      : 20;
  const maxPages = Math.max(25, Math.ceil(limit / Math.max(1, pageSize)) * 5);

  const existingIds = new Set(
    Array.isArray(opts.existingSubmissionIds)
      ? opts.existingSubmissionIds.map((id) => String(id).trim().toLowerCase())
      : []
  );

  const sleep = (ms) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

  function getCsrfToken() {
    const cookieStr = typeof document !== 'undefined' ? document.cookie || '' : '';
    const match = /(?:^|;\s*)csrftoken=([^;]+)/i.exec(cookieStr);
    return match ? decodeURIComponent(match[1]) : '';
  }

  async function leetcodeGraphql(operationName, query, variables) {
    const csrf = getCsrfToken();
    const maxAttempts = 3;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const response = await fetch('https://leetcode.com/graphql', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(csrf ? { 'x-csrftoken': csrf } : {}),
        },
        body: JSON.stringify({ operationName, query, variables }),
      });

      if (response.status === 429 || response.status === 403) {
        if (attempt < maxAttempts - 1) {
          await sleep(Math.max(delayMs * 2, 1000) * 2 ** attempt);
          continue;
        }
        const err = new Error(`LeetCode rate limit (${response.status}) while running ${operationName}.`);
        err.status = response.status;
        throw err;
      }

      if (response.status === 401) {
        const err = new Error('Please sign in to LeetCode before importing past submissions.');
        err.status = 401;
        throw err;
      }

      if (!response.ok) {
        const err = new Error(`LeetCode GraphQL error (${response.status}) in ${operationName}.`);
        err.status = response.status;
        throw err;
      }

      return response.json();
    }

    return null;
  }

  const SUBMISSION_LIST_QUERY = `query submissionList($offset: Int!, $limit: Int!) {
    submissionList(offset: $offset, limit: $limit) {
      hasNext
      submissions {
        id
        title
        titleSlug
        statusDisplay
        lang
        langName
        runtime
        memory
        timestamp
        url
      }
    }
  }`;

  const SUBMISSION_DETAILS_QUERY = `query submissionDetails($submissionId: Int!) {
    submissionDetails(submissionId: $submissionId) {
      runtimeDisplay
      runtimePercentile
      memoryDisplay
      memoryPercentile
      code
      timestamp
      statusCode
      lang {
        name
        verboseName
      }
      question {
        questionFrontendId
        title
        titleSlug
        difficulty
        content
        topicTags {
          name
        }
      }
    }
  }`;

  const QUESTION_DATA_QUERY = `query questionData($titleSlug: String!) {
    question(titleSlug: $titleSlug) {
      questionFrontendId
      title
      titleSlug
      difficulty
      content
      topicTags {
        name
      }
    }
  }`;

  /** @type {Array<object>} */
  const acceptedSummaries = [];
  const seenProblemLang = new Set();
  const seenSubmissionIds = new Set();

  let offset = 0;
  let hasNext = true;

  for (let page = 0; page < maxPages && hasNext && acceptedSummaries.length < limit; page++) {
    const json = await leetcodeGraphql('submissionList', SUBMISSION_LIST_QUERY, {
      offset,
      limit: pageSize,
    });

    const listData = json?.data?.submissionList;
    if (!listData) {
      if (page === 0) {
        throw new Error('Could not read LeetCode submissions. Make sure you are signed in to leetcode.com.');
      }
      break;
    }

    const rows = Array.isArray(listData.submissions) ? listData.submissions : [];
    if (rows.length === 0) break;

    for (const row of rows) {
      if (acceptedSummaries.length >= limit) break;
      if (String(row?.statusDisplay || '').toLowerCase() !== 'accepted') continue;

      const subId = String(row.id || '').trim();
      const slug = String(row.titleSlug || '').trim().toLowerCase();
      if (!subId || !slug) continue;

      if (seenSubmissionIds.has(subId)) continue;
      seenSubmissionIds.add(subId);

      const langKey = String(row.lang || row.langName || '').trim().toLowerCase();
      if (latestPerProblem) {
        const problemLangKey = `${slug}:${langKey}`;
        if (seenProblemLang.has(problemLangKey)) continue;
        seenProblemLang.add(problemLangKey);
      }

      if (existingIds.has(subId.toLowerCase()) || existingIds.has(`leetcode:${subId.toLowerCase()}`)) {
        continue;
      }

      acceptedSummaries.push(row);
    }

    hasNext = Boolean(listData.hasNext);
    offset += rows.length;

    if (hasNext && acceptedSummaries.length < limit && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  /** @type {Map<string, object>} */
  const questionCache = new Map();
  /** @type {Array<object>} */
  const normalizedSubmissions = [];

  for (let i = 0; i < acceptedSummaries.length; i++) {
    const summary = acceptedSummaries[i];
    const numericId = Number(summary.id);
    if (!Number.isFinite(numericId) || numericId <= 0) continue;

    if (i > 0 && delayMs > 0) {
      await sleep(delayMs);
    }

    const detailsJson = await leetcodeGraphql('submissionDetails', SUBMISSION_DETAILS_QUERY, {
      submissionId: numericId,
    });
    const details = detailsJson?.data?.submissionDetails;
    if (!details || typeof details.code !== 'string' || !details.code.trim()) {
      continue;
    }

    const titleSlug = String(details.question?.titleSlug || summary.titleSlug || '').trim();
    if (!titleSlug) continue;

    let question = details.question || null;
    if (question && question.title && question.content && question.difficulty) {
      questionCache.set(titleSlug, question);
    } else if (questionCache.has(titleSlug)) {
      question = { ...(question || {}), ...questionCache.get(titleSlug) };
    } else {
      const qJson = await leetcodeGraphql('questionData', QUESTION_DATA_QUERY, { titleSlug });
      if (qJson?.data?.question) {
        question = { ...(question || {}), ...qJson.data.question };
        questionCache.set(titleSlug, question);
      }
    }

    const rawTs = Number(details.timestamp ?? summary.timestamp ?? 0);
    const timestampMs =
      Number.isFinite(rawTs) && rawTs > 0
        ? rawTs < 1e12
          ? rawTs * 1000
          : rawTs
        : Date.now();

    normalizedSubmissions.push({
      platform: 'LeetCode',
      submissionId: String(summary.id),
      problemId: question?.questionFrontendId != null ? String(question.questionFrontendId).trim() : '',
      problemTitle: String(question?.title || summary.title || titleSlug).trim(),
      problemSlug: titleSlug,
      problemUrl: `https://leetcode.com/problems/${titleSlug}/`,
      difficulty: String(question?.difficulty || 'Unrated').trim(),
      tags: Array.isArray(question?.topicTags)
        ? question.topicTags.map((t) => String(t?.name || '').trim()).filter(Boolean)
        : [],
      language: String(
        details.lang?.name || details.lang?.verboseName || summary.lang || summary.langName || 'text'
      ).trim(),
      code: details.code,
      descriptionHtml: typeof question?.content === 'string' ? question.content : '',
      status: 'Accepted',
      runtime: String(details.runtimeDisplay || summary.runtime || '').trim(),
      runtimePercentile:
        typeof details.runtimePercentile === 'number' && Number.isFinite(details.runtimePercentile)
          ? details.runtimePercentile
          : null,
      memory: String(details.memoryDisplay || summary.memory || '').trim(),
      memoryPercentile:
        typeof details.memoryPercentile === 'number' && Number.isFinite(details.memoryPercentile)
          ? details.memoryPercentile
          : null,
      isManual: false,
      timestamp: timestampMs,
    });
  }

  return normalizedSubmissions;
}

/**
 * Alias exported for direct use with `chrome.scripting.executeScript({ func: LEETCODE_BACKFILL_SCRIPT })`.
 */
export const LEETCODE_BACKFILL_SCRIPT = fetchLeetCodeAcceptedFromPage;
