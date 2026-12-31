/**
 * LeetCode historical backfill runner with MV3 chrome.alarms keepalive
 * and resumable checkpoint recovery across service worker restarts.
 */

import { STORAGE_KEYS } from '../shared/constants.js';
import { getConfig } from '../shared/storage.js';
import {
  clearBackfillCheckpoint,
  createBackfillManager,
  loadBackfillCheckpoint,
} from './backfill-engine.js';
import {
  fetchAtCoderAcceptedSubmissions,
  fetchCodeforcesAcceptedSubmissions,
} from './multi-platform-backfill.js';
import { syncBatchSubmissions, syncSubmission } from './sync-engine.js';

export const BACKFILL_KEEPALIVE_ALARM = 'codesync_backfill_keepalive';

const LEETCODE_QUESTION_DATA_QUERY = `query questionData($titleSlug: String!) {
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

/**
 * Fetches a single page from LeetCode's /api/submissions/ endpoint inside an authenticated tab.
 * Self-contained so Chrome can serialize it for chrome.scripting.executeScript.
 */
async function fetchLeetCodeSubmissionsPageInTab(offset, limit, lastKey) {
  const qs = new URLSearchParams({
    offset: String(offset),
    limit: String(limit),
  });
  if (lastKey) qs.set('lastkey', String(lastKey));

  const res = await fetch(`https://leetcode.com/api/submissions/?${qs.toString()}`, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });

  if (!res.ok) {
    return { ok: false, status: res.status };
  }

  const data = await res.json();
  return { ok: true, status: res.status, data };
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

async function fetchLeetCodeQuestionMeta(titleSlug, cacheMap) {
  const cleanSlug = String(titleSlug || '').trim();
  if (!cleanSlug) return null;
  if (cacheMap.has(cleanSlug)) return cacheMap.get(cleanSlug);

  try {
    const res = await fetch('https://leetcode.com/graphql', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        operationName: 'questionData',
        query: LEETCODE_QUESTION_DATA_QUERY,
        variables: { titleSlug: cleanSlug },
      }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const q = json?.data?.question || null;
    if (q) cacheMap.set(cleanSlug, q);
    return q;
  } catch {
    return null;
  }
}

export function createLeetCodeBackfillRunner() {
  const questionCache = new Map();
  let manager = null;

  function syncKeepaliveAlarm(status) {
    if (typeof chrome === 'undefined' || !chrome.alarms) return;
    if (status === 'running') {
      chrome.alarms.create(BACKFILL_KEEPALIVE_ALARM, { periodInMinutes: 0.4 });
    } else {
      chrome.alarms.clear(BACKFILL_KEEPALIVE_ALARM).catch?.(() => {});
    }
  }

  async function enrichSubmission(submission) {
    if (
      !submission ||
      submission.platform !== 'LeetCode' ||
      !submission.problemSlug ||
      (submission.problemId && submission.descriptionHtml && submission.difficulty !== 'Unrated')
    ) {
      return submission;
    }

    const question = await fetchLeetCodeQuestionMeta(submission.problemSlug, questionCache);
    if (!question) return submission;

    return {
      ...submission,
      problemId:
        question.questionFrontendId != null
          ? String(question.questionFrontendId).trim()
          : submission.problemId,
      problemTitle: String(question.title || submission.problemTitle || submission.problemSlug).trim(),
      difficulty: String(question.difficulty || submission.difficulty || 'Unrated').trim(),
      tags: Array.isArray(question.topicTags)
        ? question.topicTags.map((t) => String(t?.name || '').trim()).filter(Boolean)
        : submission.tags,
      descriptionHtml:
        typeof question.content === 'string' && question.content
          ? question.content
          : submission.descriptionHtml,
    };
  }

  function getManager() {
    if (!manager) {
      manager = createBackfillManager({
        onStatusChange: (snapshot) => {
          syncKeepaliveAlarm(snapshot.status);
          chrome.storage.local
            .set({ [STORAGE_KEYS.BACKFILL_STATUS]: snapshot })
            .catch(() => {});
        },
        syncFn: async (submission, deps) => {
          const enriched = await enrichSubmission(submission);
          return syncSubmission({ ...enriched, isManual: true, preserveTimestamp: true }, deps);
        },
        batchSyncFn: async (submissions, { storageArea, signal, onProgress } = {}) => {
          const enriched = [];
          const enrichBatchSize = 5;
          for (let i = 0; i < submissions.length; i += enrichBatchSize) {
            if (signal?.aborted) break;
            const slice = submissions.slice(i, i + enrichBatchSize);
            if (typeof onProgress === 'function') {
              onProgress({
                currentProblem: `Preparing problem details (${Math.min(i + slice.length, submissions.length)}/${submissions.length})...`,
              });
            }
            const part = await Promise.all(slice.map(enrichSubmission));
            enriched.push(...part);
          }
          if (signal?.aborted) {
            return { ok: false, error: 'Cancelled' };
          }
          return syncBatchSubmissions(enriched, { storageArea, signal, onProgress });
        },
      });
    }
    return manager;
  }

  async function start(payload = {}) {
    const platform = String(payload?.platform || 'leetcode').trim().toLowerCase();
    if (platform !== 'leetcode' && platform !== 'codeforces' && platform !== 'atcoder') {
      return {
        ok: false,
        error: `Historical backfill supports LeetCode, Codeforces, and AtCoder (received "${platform}").`,
      };
    }

    const handle = String(payload?.handle || '').trim();
    if ((platform === 'codeforces' || platform === 'atcoder') && !handle) {
      return {
        ok: false,
        error: `Enter your ${platform === 'codeforces' ? 'Codeforces handle' : 'AtCoder username'} before starting import.`,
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

    const mgr = getManager();
    const currentStatus = mgr.getStatus();
    if (currentStatus.status === 'running' || currentStatus.status === 'paused') {
      return { ok: true, status: currentStatus };
    }

    await clearBackfillCheckpoint();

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
    const existingIds = new Set(
      existingSubmissionIds.map((id) => String(id).trim().toLowerCase())
    );

    const commitMode = payload?.commitMode === 'batch' ? 'batch' : 'single';

    if (platform === 'codeforces') {
      let cfTabId = null;
      let createdCfTabId = null;

      async function fetchCfPageInTab(submissionUrl) {
        if (cfTabId === null) {
          const existingTabs = await chrome.tabs.query({ url: ['https://codeforces.com/*'] });
          const found = existingTabs.find((t) => typeof t.id === 'number' && !t.discarded);
          if (found) {
            cfTabId = found.id;
            if (found.status !== 'complete') await waitForTabComplete(cfTabId);
          } else {
            const created = await chrome.tabs.create({
              url: 'https://codeforces.com/',
              active: false,
            });
            if (created && typeof created.id === 'number') {
              cfTabId = created.id;
              createdCfTabId = created.id;
              await waitForTabComplete(cfTabId);
            }
          }
        }
        if (cfTabId === null) return '';
        const res = await chrome.scripting.executeScript({
          target: { tabId: cfTabId },
          world: 'MAIN',
          func: async (url) => {
            const r = await fetch(url, { credentials: 'include', cache: 'no-store' });
            return r.ok ? r.text() : '';
          },
          args: [submissionUrl],
        });
        return typeof res?.[0]?.result === 'string' ? res[0].result : '';
      }

      const fetchCf = async (onProgress, signal) => {
        try {
          return await fetchCodeforcesAcceptedSubmissions({
            handle,
            maxCount,
            latestPerProblem,
            existingIds,
            fetchSourceInTab: fetchCfPageInTab,
            onProgress,
            signal,
          });
        } finally {
          if (createdCfTabId !== null) {
            chrome.tabs.remove(createdCfTabId).catch(() => {});
          }
        }
      };

      mgr
        .start(fetchCf, {
          platform: 'Codeforces',
          latestPerProblem,
          delayMs,
          commitMode,
        })
        .catch(() => {});

      return { ok: true, status: mgr.getStatus() };
    }

    if (platform === 'atcoder') {
      const fetchAc = (onProgress, signal) =>
        fetchAtCoderAcceptedSubmissions({
          handle,
          maxCount,
          latestPerProblem,
          existingIds,
          onProgress,
          signal,
        });

      mgr
        .start(fetchAc, {
          platform: 'AtCoder',
          latestPerProblem,
          delayMs,
          commitMode,
        })
        .catch(() => {});

      return { ok: true, status: mgr.getStatus() };
    }

    const fetchSubmissions = async (onProgress, signal) => {
      const updateProgress = (msg) => {
        if (typeof onProgress === 'function') {
          onProgress({ currentProblem: msg });
        }
      };

      const sleepAbortable = (ms) =>
        new Promise((resolve) => {
          if (signal?.aborted) {
            resolve();
            return;
          }
          const timer = setTimeout(() => {
            signal?.removeEventListener?.('abort', onAbort);
            resolve();
          }, ms);
          const onAbort = () => {
            clearTimeout(timer);
            resolve();
          };
          signal?.addEventListener?.('abort', onAbort, { once: true });
        });

      const pageSize = 20;
      const maxPages = Math.min(40, Math.max(10, Math.ceil(maxCount / 4)));
      const accepted = [];
      const seenProblemLang = new Set();
      const seenSubmissionIds = new Set();

      let targetTab = null;
      let createdTempTabId = null;
      let useTabContext = false;

      async function ensureLeetCodeTab() {
        if (targetTab && typeof targetTab.id === 'number') return targetTab;
        const existingTabs = await chrome.tabs.query({ url: ['https://leetcode.com/*'] });
        targetTab = existingTabs.find((t) => typeof t.id === 'number' && !t.discarded) || null;
        if (!targetTab) {
          updateProgress('Opening leetcode.com session...');
          const created = await chrome.tabs.create({
            url: 'https://leetcode.com/submissions/',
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
        return targetTab;
      }

      async function fetchSubmissionsPage(offset, lastKey) {
        const qs = new URLSearchParams({
          offset: String(offset),
          limit: String(pageSize),
        });
        if (lastKey) qs.set('lastkey', String(lastKey));

        if (!useTabContext) {
          try {
            const res = await fetch(`https://leetcode.com/api/submissions/?${qs.toString()}`, {
              method: 'GET',
              credentials: 'include',
              cache: 'no-store',
              signal,
            });
            if (res.ok) {
              const data = await res.json();
              return { ok: true, status: res.status, data };
            }
            if (res.status === 429) {
              return { ok: false, status: 429 };
            }
            useTabContext = true;
          } catch {
            if (signal?.aborted) return { ok: false, status: 0, aborted: true };
            useTabContext = true;
          }
        }

        const tab = await ensureLeetCodeTab();
        if (signal?.aborted) return { ok: false, status: 0, aborted: true };
        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: 'MAIN',
          func: fetchLeetCodeSubmissionsPageInTab,
          args: [offset, pageSize, lastKey || ''],
        });
        return results?.[0]?.result || { ok: false, status: 0 };
      }

      try {
        updateProgress('Scanning LeetCode submissions (page 1)...');

        let offset = 0;
        let lastKey = '';
        let hasNext = true;

        for (let page = 0; page < maxPages && hasNext && accepted.length < maxCount; page++) {
          if (signal?.aborted) break;

          let pageRes = null;
          for (let attempt = 0; attempt < 3; attempt++) {
            pageRes = await fetchSubmissionsPage(offset, lastKey);
            if (pageRes?.aborted || signal?.aborted) break;
            if (pageRes?.ok) break;
            if (pageRes?.status === 429 && attempt < 2) {
              const waitSec = 2 * (attempt + 1);
              updateProgress(
                `LeetCode rate limited - waiting ${waitSec}s before page ${page + 1}...`
              );
              await sleepAbortable(waitSec * 1000);
              continue;
            }
            break;
          }

          if (signal?.aborted || pageRes?.aborted) break;

          if (!pageRes?.ok) {
            if (page === 0) {
              if (pageRes?.status === 401 || pageRes?.status === 403) {
                throw new Error(
                  'Please sign in to leetcode.com in Chrome, then click Start Import again.'
                );
              }
              throw new Error(
                `Could not read LeetCode submissions (HTTP ${pageRes?.status || 'network'}). Open leetcode.com, sign in, and retry.`
              );
            }
            break;
          }

          const dump = Array.isArray(pageRes.data?.submissions_dump)
            ? pageRes.data.submissions_dump
            : [];
          if (dump.length === 0) break;

          for (const row of dump) {
            if (accepted.length >= maxCount) break;
            if (String(row?.status_display || '').toLowerCase() !== 'accepted') continue;

            const subId = String(row.id || '').trim();
            const slug = String(row.title_slug || '').trim();
            const code = typeof row.code === 'string' ? row.code : '';
            if (!subId || !slug || !code.trim()) continue;

            if (seenSubmissionIds.has(subId)) continue;
            seenSubmissionIds.add(subId);

            const lang = String(row.lang || row.lang_name || 'text').trim();
            if (latestPerProblem) {
              const plKey = `${slug.toLowerCase()}:${lang.toLowerCase()}`;
              if (seenProblemLang.has(plKey)) continue;
              seenProblemLang.add(plKey);
            }

            if (
              existingIds.has(subId.toLowerCase()) ||
              existingIds.has(`leetcode:${subId.toLowerCase()}`)
            ) {
              continue;
            }

            const rawTs = Number(row.timestamp ?? 0);
            const timestampMs =
              Number.isFinite(rawTs) && rawTs > 0
                ? rawTs < 1e12
                  ? rawTs * 1000
                  : rawTs
                : Date.now();

            accepted.push({
              platform: 'LeetCode',
              submissionId: subId,
              problemId: '',
              problemTitle: String(row.title || slug).trim(),
              problemSlug: slug,
              problemUrl: `https://leetcode.com/problems/${slug}/`,
              difficulty: 'Unrated',
              tags: [],
              language: lang,
              code,
              descriptionHtml: '',
              status: 'Accepted',
              runtime: String(row.runtime || '').trim(),
              runtimePercentile: null,
              memory: String(row.memory || '').trim(),
              memoryPercentile: null,
              isManual: true,
              timestamp: timestampMs,
            });
          }

          hasNext = Boolean(pageRes.data?.has_next);
          lastKey = typeof pageRes.data?.last_key === 'string' ? pageRes.data.last_key : '';
          offset += dump.length;

          updateProgress(
            `Scanning LeetCode history (page ${page + 1}, ${accepted.length} new accepted)...`
          );

          if (hasNext && accepted.length < maxCount) {
            await sleepAbortable(350);
          }
        }

        return accepted;
      } finally {
        if (createdTempTabId !== null) {
          chrome.tabs.remove(createdTempTabId).catch(() => {});
        }
      }
    };

    mgr
      .start(fetchSubmissions, {
        platform: 'LeetCode',
        latestPerProblem,
        delayMs,
        commitMode,
      })
      .catch(() => {});

    return {
      ok: true,
      status: mgr.getStatus(),
    };
  }

  async function getStatus() {
    const liveStatus = getManager().getStatus();
    if (liveStatus.status !== 'idle') {
      return { ok: true, status: liveStatus };
    }

    const checkpoint = await loadBackfillCheckpoint();
    if (checkpoint) {
      const pausedFromCheckpoint = {
        status: 'paused',
        platform: checkpoint.platform || 'LeetCode',
        commitMode: checkpoint.commitMode || 'single',
        total: Number(checkpoint.total || checkpoint.remainingQueue.length),
        completed: Number(checkpoint.completed || 0),
        skipped: Number(checkpoint.skipped || 0),
        failed: Number(checkpoint.failed || 0),
        currentProblem: '',
        errors: Array.isArray(checkpoint.errors) ? checkpoint.errors : [],
        startedAt: checkpoint.startedAt || null,
        syncStartedAt: null,
        finishedAt: null,
        etaMs: null,
        canResumeFromCheckpoint: true,
      };
      return { ok: true, status: pausedFromCheckpoint };
    }

    const stored = await chrome.storage.local.get(STORAGE_KEYS.BACKFILL_STATUS);
    const saved = stored?.[STORAGE_KEYS.BACKFILL_STATUS];
    if (saved && typeof saved === 'object') {
      if (saved.status === 'running' || saved.status === 'paused') {
        const recovered = { ...saved, status: 'cancelled', currentProblem: '', etaMs: null };
        await chrome.storage.local.set({ [STORAGE_KEYS.BACKFILL_STATUS]: recovered });
        return { ok: true, status: recovered };
      }
      return { ok: true, status: saved };
    }
    return { ok: true, status: liveStatus };
  }

  async function control(actionRaw) {
    const action = String(actionRaw || '').trim().toLowerCase();
    const mgr = getManager();
    const live = mgr.getStatus();

    if (action === 'pause') {
      return { ok: true, status: mgr.pause() };
    }

    if (action === 'resume') {
      if (live.status === 'paused') {
        return { ok: true, status: mgr.resume() };
      }
      const checkpoint = await loadBackfillCheckpoint();
      if (checkpoint) {
        mgr.resumeFromCheckpoint(checkpoint).catch(() => {});
        return { ok: true, status: mgr.getStatus() };
      }
      return { ok: true, status: live };
    }

    if (action === 'cancel') {
      syncKeepaliveAlarm('cancelled');
      await clearBackfillCheckpoint();
      if (live.status === 'running' || live.status === 'paused') {
        return { ok: true, status: mgr.cancel() };
      }
      const cancelled = {
        ...live,
        status: 'cancelled',
        currentProblem: '',
        finishedAt: Date.now(),
        etaMs: null,
      };
      await chrome.storage.local.set({ [STORAGE_KEYS.BACKFILL_STATUS]: cancelled });
      return { ok: true, status: cancelled };
    }

    return { ok: false, error: `Unsupported backfill action: ${action}` };
  }

  async function handleKeepaliveAlarm(alarm) {
    if (!alarm || alarm.name !== BACKFILL_KEEPALIVE_ALARM) return;
    const live = getManager().getStatus();
    if (live.status === 'running') {
      // Touch storage lightly to keep the MV3 service worker awake while import runs
      await chrome.storage.local.get(STORAGE_KEYS.BACKFILL_STATUS).catch(() => {});
      return;
    }

    // If Chrome restarted the worker mid-run and the alarm woke it up, auto-resume from checkpoint!
    const checkpoint = await loadBackfillCheckpoint();
    if (checkpoint) {
      getManager().resumeFromCheckpoint(checkpoint).catch(() => {});
      return;
    }

    syncKeepaliveAlarm('idle');
  }

  return {
    start,
    getStatus,
    control,
    handleKeepaliveAlarm,
  };
}
