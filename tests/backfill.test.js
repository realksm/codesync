import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LEETCODE_BACKFILL_SCRIPT,
  clearBackfillCheckpoint,
  createBackfillManager,
  deduplicateCandidates,
  fetchLeetCodeAcceptedFromPage,
  isRateLimitError,
  loadBackfillCheckpoint,
} from '../src/background/backfill-engine.js';
import { markSubmissionPushed } from '../src/shared/storage.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    async get(key) {
      if (typeof key === 'string') {
        return store.has(key) ? { [key]: store.get(key) } : {};
      }
      return Object.fromEntries(store.entries());
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) {
        store.set(k, structuredClone(v));
      }
    },
  };
}

function makeSubmission(overrides = {}) {
  const id = overrides.submissionId || '1001';
  const slug = overrides.problemSlug || 'two-sum';
  return {
    platform: 'LeetCode',
    submissionId: id,
    problemId: '1',
    problemTitle: 'Two Sum',
    problemSlug: slug,
    problemUrl: `https://leetcode.com/problems/${slug}/`,
    difficulty: 'Easy',
    tags: ['Array', 'Hash Table'],
    language: 'python3',
    code: `class Solution:\n    pass  # ${id}`,
    descriptionHtml: '<p>Statement</p>',
    status: 'Accepted',
    runtime: '4 ms',
    runtimePercentile: 92.3,
    memory: '17.2 MB',
    memoryPercentile: 80.1,
    isManual: false,
    timestamp: 1_700_000_000_000,
    ...overrides,
  };
}

test('normal batch import syncs candidates, respects delayMs, skips already-pushed IDs, and reports final state', async () => {
  const storageArea = createMemoryStorage();
  await markSubmissionPushed('leetcode:101', storageArea);

  const syncedIds = [];
  const sleepCalls = [];
  const manager = createBackfillManager({
    storageArea,
    sleepFn: async (ms) => {
      sleepCalls.push(ms);
    },
    syncFn: async (submission) => {
      syncedIds.push(submission.submissionId);
      return { ok: true, alreadySynced: false, commitSha: `sha_${submission.submissionId}` };
    },
  });

  assert.equal(manager.getStatus().status, 'idle');

  const candidates = [
    makeSubmission({ submissionId: '101', problemId: '1', problemTitle: 'Two Sum', problemSlug: 'two-sum' }),
    makeSubmission({ submissionId: '102', problemId: '2', problemTitle: 'Add Two Numbers', problemSlug: 'add-two-numbers' }),
    makeSubmission({ submissionId: '103', problemId: '3', problemTitle: 'Longest Substring', problemSlug: 'longest-substring' }),
  ];

  const finalStatus = await manager.start(candidates, { delayMs: 900 });

  assert.equal(finalStatus.status, 'completed');
  assert.equal(finalStatus.platform, 'LeetCode');
  assert.equal(finalStatus.total, 3);
  assert.equal(finalStatus.completed, 2);
  assert.equal(finalStatus.skipped, 1);
  assert.equal(finalStatus.failed, 0);
  assert.equal(finalStatus.currentProblem, '');
  assert.deepEqual(finalStatus.errors, []);
  assert.equal(typeof finalStatus.startedAt, 'number');
  assert.equal(typeof finalStatus.finishedAt, 'number');
  assert.ok(finalStatus.finishedAt >= finalStatus.startedAt);

  // Already-pushed 101 was skipped without calling syncFn or sleeping
  assert.deepEqual(syncedIds, ['102', '103']);
  // Slept once between 102 and 103, not after the final item
  assert.deepEqual(sleepCalls, [900]);
});

test('supports async page-fetcher callback fetchSubmissions(onProgress)', async () => {
  const storageArea = createMemoryStorage();
  const observedStatuses = [];
  const pushedSlugs = [];

  const manager = createBackfillManager({
    storageArea,
    sleepFn: async () => {},
    onStatusChange: (status) => observedStatuses.push(status.currentProblem),
    syncFn: async (submission) => {
      pushedSlugs.push(submission.problemSlug);
      return { ok: true, alreadySynced: false };
    },
  });

  const fetcher = async (onProgress) => {
    onProgress({ total: 2, currentProblem: 'Scanning LeetCode submissions…' });
    return [
      makeSubmission({ submissionId: '201', problemSlug: 'valid-parentheses', problemTitle: 'Valid Parentheses' }),
      makeSubmission({ submissionId: '202', problemSlug: 'merge-two-sorted-lists', problemTitle: 'Merge Two Sorted Lists' }),
    ];
  };

  const result = await manager.start(fetcher, { delayMs: 0 });
  assert.equal(result.status, 'completed');
  assert.equal(result.completed, 2);
  assert.deepEqual(pushedSlugs, ['valid-parentheses', 'merge-two-sorted-lists']);
  assert.ok(observedStatuses.includes('Scanning LeetCode submissions…'));
});

test('latest-per-problem deduplication keeps newest accepted submission per problem+language and drops non-accepted', async () => {
  const candidates = [
    makeSubmission({
      submissionId: '10',
      problemSlug: 'two-sum',
      language: 'python3',
      timestamp: 1000,
    }),
    makeSubmission({
      submissionId: '12',
      problemSlug: 'two-sum',
      language: 'Python3',
      timestamp: 3000,
    }),
    makeSubmission({
      submissionId: '11',
      problemSlug: 'two-sum',
      language: 'python3',
      timestamp: 2000,
    }),
    makeSubmission({
      submissionId: '13',
      problemSlug: 'two-sum',
      language: 'cpp',
      timestamp: 1500,
    }),
    makeSubmission({
      submissionId: '14',
      problemSlug: 'two-sum',
      language: 'python3',
      status: 'Wrong Answer',
      timestamp: 9999,
    }),
    makeSubmission({
      submissionId: '15',
      problemSlug: 'climbing-stairs',
      language: 'javascript',
      timestamp: 2500,
    }),
  ];

  const dedupedLatest = deduplicateCandidates(candidates, { latestPerProblem: true });
  assert.deepEqual(
    dedupedLatest.map((s) => `${s.problemSlug}:${s.submissionId}:${s.language}`),
    [
      'two-sum:12:Python3',
      'two-sum:13:cpp',
      'climbing-stairs:15:javascript',
    ]
  );

  // When latestPerProblem is false, all accepted distinct submissionIds are retained
  const dedupedAll = deduplicateCandidates(candidates, { latestPerProblem: false });
  assert.deepEqual(
    dedupedAll.map((s) => s.submissionId),
    ['10', '12', '11', '13', '15']
  );

  // End-to-end through manager
  const pushed = [];
  const manager = createBackfillManager({
    storageArea: createMemoryStorage(),
    sleepFn: async () => {},
    syncFn: async (sub) => {
      pushed.push(sub.submissionId);
      return { ok: true, alreadySynced: false };
    },
  });

  const status = await manager.start(candidates, { latestPerProblem: true, delayMs: 0 });
  assert.equal(status.total, 3);
  assert.equal(status.completed, 3);
  assert.deepEqual(pushed, ['12', '13', '15']);
});

test('pause and resume mid-run halts queue cleanly without CPU spinning and resumes remaining items', async () => {
  const storageArea = createMemoryStorage();
  const pushed = [];
  let releaseFirstItem;
  const firstItemStarted = new Promise((resolve) => {
    releaseFirstItem = resolve;
  });

  const manager = createBackfillManager({
    storageArea,
    sleepFn: async () => {},
    syncFn: async (sub) => {
      pushed.push(sub.submissionId);
      if (sub.submissionId === '301') {
        releaseFirstItem();
        manager.pause();
      }
      return { ok: true, alreadySynced: false };
    },
  });

  const candidates = [
    makeSubmission({ submissionId: '301', problemSlug: 'p1', problemTitle: 'P1' }),
    makeSubmission({ submissionId: '302', problemSlug: 'p2', problemTitle: 'P2' }),
    makeSubmission({ submissionId: '303', problemSlug: 'p3', problemTitle: 'P3' }),
  ];

  const runPromise = manager.start(candidates, { delayMs: 0 });
  await firstItemStarted;

  // Give microtasks time to settle while paused
  await new Promise((r) => setTimeout(r, 25));

  const pausedSnapshot = manager.getStatus();
  assert.equal(pausedSnapshot.status, 'paused');
  assert.equal(pausedSnapshot.completed, 1);
  assert.deepEqual(pushed, ['301']);

  // Resume and verify remaining items complete without duplicating item 1
  const resumedSnapshot = manager.resume();
  assert.equal(resumedSnapshot.status, 'running');

  const finalStatus = await runPromise;
  assert.equal(finalStatus.status, 'completed');
  assert.equal(finalStatus.total, 3);
  assert.equal(finalStatus.completed, 3);
  assert.deepEqual(pushed, ['301', '302', '303']);
});

test('cancel mid-run stops remaining pushes immediately (both while running and while paused)', async () => {
  const storageArea = createMemoryStorage();
  const pushed = [];

  const manager = createBackfillManager({
    storageArea,
    sleepFn: async () => {},
    syncFn: async (sub) => {
      pushed.push(sub.submissionId);
      if (sub.submissionId === '401') {
        manager.cancel();
      }
      return { ok: true, alreadySynced: false };
    },
  });

  const candidates = [
    makeSubmission({ submissionId: '401', problemSlug: 'p1', problemTitle: 'P1' }),
    makeSubmission({ submissionId: '402', problemSlug: 'p2', problemTitle: 'P2' }),
    makeSubmission({ submissionId: '403', problemSlug: 'p3', problemTitle: 'P3' }),
  ];

  const finalStatus = await manager.start(candidates, { delayMs: 5000 });
  assert.equal(finalStatus.status, 'cancelled');
  assert.equal(finalStatus.currentProblem, '');
  assert.equal(typeof finalStatus.finishedAt, 'number');
  assert.deepEqual(pushed, ['401']);

  // Also test cancelling while parked in paused state
  const pushed2 = [];
  let notifyPaused;
  const pausedReady = new Promise((resolve) => {
    notifyPaused = resolve;
  });

  const manager2 = createBackfillManager({
    storageArea: createMemoryStorage(),
    sleepFn: async () => {},
    syncFn: async (sub) => {
      pushed2.push(sub.submissionId);
      if (sub.submissionId === '401') {
        manager2.pause();
        notifyPaused();
      }
      return { ok: true, alreadySynced: false };
    },
  });

  const run2 = manager2.start(candidates, { delayMs: 0 });
  await pausedReady;
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(manager2.getStatus().status, 'paused');

  manager2.cancel();
  const finalStatus2 = await run2;
  assert.equal(finalStatus2.status, 'cancelled');
  assert.deepEqual(pushed2, ['401']);
});

test('429 and 403 rate-limit errors trigger exponential backoff retries (up to 2 retries) and recover cleanly', async () => {
  assert.equal(isRateLimitError({ ok: false, code: 'GITHUB_429', error: 'Too many requests' }), true);
  assert.equal(
    isRateLimitError({ ok: false, code: 'GITHUB_403', error: 'GitHub API rate limit exceeded.' }),
    true
  );
  assert.equal(
    isRateLimitError({ ok: false, code: 'GITHUB_403', error: 'Permission denied. Missing repo scope.' }),
    false
  );

  const sleepDurations = [];
  const attemptsById = new Map();

  const manager = createBackfillManager({
    storageArea: createMemoryStorage(),
    sleepFn: async (ms) => {
      sleepDurations.push(ms);
    },
    syncFn: async (sub) => {
      const attempt = (attemptsById.get(sub.submissionId) || 0) + 1;
      attemptsById.set(sub.submissionId, attempt);

      // Item 501 fails twice (429 then 403 rate limit), succeeds on 3rd attempt (retry #2)
      if (sub.submissionId === '501') {
        if (attempt === 1) {
          return { ok: false, status: 429, code: 'GITHUB_429', error: 'Too Many Requests' };
        }
        if (attempt === 2) {
          return {
            ok: false,
            status: 403,
            code: 'GITHUB_403',
            error: 'GitHub API rate limit exceeded. Please try again shortly.',
          };
        }
        return { ok: true, alreadySynced: false };
      }

      // Item 502 always hits 429 -> should stop after 2 retries (3 total attempts) and record failure
      if (sub.submissionId === '502') {
        const err = new Error('HTTP 429 secondary rate limit');
        err.status = 429;
        throw err;
      }

      return { ok: true, alreadySynced: false };
    },
  });

  const candidates = [
    makeSubmission({ submissionId: '501', problemSlug: 'recover-me', problemTitle: 'Recover Me' }),
    makeSubmission({ submissionId: '502', problemSlug: 'always-limited', problemTitle: 'Always Limited' }),
  ];

  const finalStatus = await manager.start(candidates, {
    delayMs: 500,
    baseBackoffMs: 1000,
    maxRetries: 2,
  });

  assert.equal(finalStatus.status, 'completed');
  assert.equal(finalStatus.total, 2);
  assert.equal(finalStatus.completed, 1);
  assert.equal(finalStatus.failed, 1);
  assert.equal(finalStatus.errors.length, 1);
  assert.equal(finalStatus.errors[0].submissionId, '502');
  assert.equal(attemptsById.get('501'), 3);
  assert.equal(attemptsById.get('502'), 3);

  // Expected sleeps:
  // Item 501 retry 1 (1000), retry 2 (2000), inter-item delay (500),
  // Item 502 retry 1 (1000), retry 2 (2000)
  assert.deepEqual(sleepDurations, [1000, 2000, 500, 1000, 2000]);
});

test('fetchLeetCodeAcceptedFromPage / LEETCODE_BACKFILL_SCRIPT is self-contained and returns normalized accepted submissions', async () => {
  assert.equal(LEETCODE_BACKFILL_SCRIPT, fetchLeetCodeAcceptedFromPage);

  // Verify chrome.scripting.executeScript serializability (no outer module references)
  const serialized = `return (${LEETCODE_BACKFILL_SCRIPT.toString()})`;
  const isolatedFn = new Function(serialized)();
  assert.equal(typeof isolatedFn, 'function');

  const prevFetch = globalThis.fetch;
  const prevDocument = globalThis.document;
  const capturedHeaders = [];

  globalThis.document = { cookie: 'foo=bar; csrftoken=test_csrf_token_123; theme=dark' };
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://leetcode.com/graphql');
    assert.equal(init.credentials, 'include');
    capturedHeaders.push(init.headers);

    const body = JSON.parse(init.body);
    if (body.operationName === 'submissionList') {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            data: {
              submissionList: {
                hasNext: false,
                submissions: [
                  {
                    id: '9003',
                    title: 'Two Sum',
                    titleSlug: 'two-sum',
                    statusDisplay: 'Accepted',
                    lang: 'python3',
                    langName: 'Python3',
                    runtime: '3 ms',
                    memory: '17.1 MB',
                    timestamp: '1700000200',
                  },
                  {
                    id: '9002',
                    title: 'Two Sum',
                    titleSlug: 'two-sum',
                    statusDisplay: 'Wrong Answer',
                    lang: 'python3',
                    timestamp: '1700000150',
                  },
                  {
                    id: '9001',
                    title: 'Two Sum',
                    titleSlug: 'two-sum',
                    statusDisplay: 'Accepted',
                    lang: 'python3',
                    timestamp: '1700000100',
                  },
                ],
              },
            },
          };
        },
      };
    }

    if (body.operationName === 'submissionDetails') {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            data: {
              submissionDetails: {
                runtimeDisplay: '3 ms',
                runtimePercentile: 96.4,
                memoryDisplay: '17.1 MB',
                memoryPercentile: 88.2,
                code: 'class Solution:\n    def twoSum(self, nums, target):\n        return [0, 1]',
                timestamp: 1700000200,
                statusCode: 10,
                lang: { name: 'python3', verboseName: 'Python3' },
                question: { titleSlug: 'two-sum' },
              },
            },
          };
        },
      };
    }

    if (body.operationName === 'questionData') {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            data: {
              question: {
                questionFrontendId: '1',
                title: 'Two Sum',
                titleSlug: 'two-sum',
                difficulty: 'Easy',
                content: '<p>Given an array of integers...</p>',
                topicTags: [{ name: 'Array' }, { name: 'Hash Table' }],
              },
            },
          };
        },
      };
    }

    throw new Error(`Unexpected GraphQL operation: ${body.operationName}`);
  };

  try {
    const submissions = await isolatedFn({ limit: 10, delayMs: 0 });
    assert.equal(submissions.length, 1);
    assert.equal(capturedHeaders.every((h) => h['x-csrftoken'] === 'test_csrf_token_123'), true);

    const [sub] = submissions;
    assert.equal(sub.platform, 'LeetCode');
    assert.equal(sub.submissionId, '9003');
    assert.equal(sub.problemId, '1');
    assert.equal(sub.problemTitle, 'Two Sum');
    assert.equal(sub.problemSlug, 'two-sum');
    assert.equal(sub.problemUrl, 'https://leetcode.com/problems/two-sum/');
    assert.equal(sub.difficulty, 'Easy');
    assert.deepEqual(sub.tags, ['Array', 'Hash Table']);
    assert.equal(sub.language, 'python3');
    assert.equal(sub.status, 'Accepted');
    assert.equal(sub.runtime, '3 ms');
    assert.equal(sub.runtimePercentile, 96.4);
    assert.equal(sub.memory, '17.1 MB');
    assert.equal(sub.memoryPercentile, 88.2);
    assert.equal(sub.timestamp, 1700000200000);
    assert.match(sub.code, /def twoSum/);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevDocument === undefined) {
      delete globalThis.document;
    } else {
      globalThis.document = prevDocument;
    }
  }
});

test('fetcher failure transitions state cleanly to error and records error entry', async () => {
  const manager = createBackfillManager({
    storageArea: createMemoryStorage(),
    sleepFn: async () => {},
    syncFn: async () => ({ ok: true }),
  });

  const finalStatus = await manager.start(async () => {
    throw new Error('Please sign in to LeetCode before importing.');
  });

  assert.equal(finalStatus.status, 'error');
  assert.equal(finalStatus.currentProblem, '');
  assert.equal(typeof finalStatus.finishedAt, 'number');
  assert.equal(finalStatus.errors.length, 1);
  assert.match(finalStatus.errors[0].error, /Please sign in to LeetCode/);
});

test('cancel wakes default sleep timer immediately without waiting for long delayMs', async () => {
  const pushed = [];
  const manager = createBackfillManager({
    storageArea: createMemoryStorage(),
    syncFn: async (sub) => {
      pushed.push(sub.submissionId);
      return { ok: true, alreadySynced: false };
    },
  });

  const candidates = [
    makeSubmission({ submissionId: '601', problemSlug: 'p1', problemTitle: 'P1' }),
    makeSubmission({ submissionId: '602', problemSlug: 'p2', problemTitle: 'P2' }),
  ];

  const started = Date.now();
  const runPromise = manager.start(candidates, { delayMs: 10_000 });
  await new Promise((r) => setTimeout(r, 20));
  manager.cancel();

  const finalStatus = await runPromise;
  const elapsed = Date.now() - started;

  assert.equal(finalStatus.status, 'cancelled');
  assert.deepEqual(pushed, ['601']);
  assert.ok(elapsed < 2000, `Expected immediate cancellation, took ${elapsed}ms`);
});

test('cancel aborts async fetcher via AbortSignal while scanning pages', async () => {
  let receivedSignal = null;
  const manager = createBackfillManager({
    storageArea: createMemoryStorage(),
    sleepFn: async () => {},
    syncFn: async () => ({ ok: true }),
  });

  const runPromise = manager.start(async (onProgress, signal) => {
    receivedSignal = signal;
    onProgress({ currentProblem: 'Scanning page 1...' });
    await new Promise((resolve) => {
      if (signal.aborted) resolve();
      else signal.addEventListener('abort', resolve, { once: true });
    });
    return [];
  });

  await new Promise((r) => setTimeout(r, 15));
  manager.cancel();

  const finalStatus = await runPromise;
  assert.equal(finalStatus.status, 'cancelled');
  assert.equal(receivedSignal?.aborted, true);
});

test('batch commitMode delegates to batchSyncFn and reports completed counts', async () => {
  const batchesReceived = [];
  const manager = createBackfillManager({
    storageArea: createMemoryStorage(),
    sleepFn: async () => {},
    batchSyncFn: async (items, { onProgress }) => {
      batchesReceived.push(items.map((i) => i.submissionId));
      onProgress({ currentProblem: 'Committing batch...', completed: items.length, skipped: 0 });
      return { ok: true, imported: items.length, skipped: 0 };
    },
  });

  const finalStatus = await manager.start(
    [
      makeSubmission({ submissionId: '701', problemSlug: 'a', problemTitle: 'A' }),
      makeSubmission({ submissionId: '702', problemSlug: 'b', problemTitle: 'B' }),
    ],
    { commitMode: 'batch' }
  );

  assert.equal(finalStatus.status, 'completed');
  assert.equal(finalStatus.commitMode, 'batch');
  assert.equal(finalStatus.completed, 2);
  assert.deepEqual(batchesReceived, [['701', '702']]);
});

test('getStatus reports positive etaMs while running after first item completes', async () => {
  const observedEtas = [];
  const manager = createBackfillManager({
    storageArea: createMemoryStorage(),
    sleepFn: async () => {
      await new Promise((r) => setTimeout(r, 15));
    },
    syncFn: async () => {
      await new Promise((r) => setTimeout(r, 15));
      return { ok: true, alreadySynced: false };
    },
    onStatusChange: (st) => {
      if (st.status === 'running' && typeof st.etaMs === 'number') {
        observedEtas.push(st.etaMs);
      }
    },
  });

  const finalStatus = await manager.start(
    [
      makeSubmission({ submissionId: '801', problemSlug: 'e1', problemTitle: 'E1' }),
      makeSubmission({ submissionId: '802', problemSlug: 'e2', problemTitle: 'E2' }),
      makeSubmission({ submissionId: '803', problemSlug: 'e3', problemTitle: 'E3' }),
    ],
    { delayMs: 10 }
  );

  assert.equal(finalStatus.status, 'completed');
  assert.equal(finalStatus.etaMs, null);
  assert.ok(observedEtas.length > 0 && observedEtas.every((v) => v > 0));
});

test('syncWithRetry honors retryAfterSeconds on secondary rate limit errors', async () => {
  const sleeps = [];
  let attempts = 0;
  const manager = createBackfillManager({
    storageArea: createMemoryStorage(),
    sleepFn: async (ms) => {
      sleeps.push(ms);
    },
    syncFn: async () => {
      attempts += 1;
      if (attempts === 1) {
        return {
          ok: false,
          status: 403,
          code: 'GITHUB_403',
          isRateLimit: true,
          retryAfterSeconds: 25,
          error: 'GitHub secondary rate limit reached. Wait 25s and try again.',
        };
      }
      return { ok: true, alreadySynced: false };
    },
  });

  const finalStatus = await manager.start(
    [makeSubmission({ submissionId: '901', problemSlug: 'r1', problemTitle: 'R1' })],
    { delayMs: 0, baseBackoffMs: 1000 }
  );

  assert.equal(finalStatus.status, 'completed');
  assert.equal(finalStatus.completed, 1);
  assert.equal(attempts, 2);
  assert.deepEqual(sleeps, [25000]);
});

test('backfill checkpoints persist remainingQueue and resumeFromCheckpoint completes seamlessly after restart', async () => {
  const storageArea = createMemoryStorage();
  storageArea.remove = async (key) => {
    await storageArea.set({ [key]: null });
  };

  const pushedIds = [];
  const snapshots = [];

  const firstManager = createBackfillManager({
    storageArea,
    sleepFn: async () => {},
    onCheckpoint: (cp) => {
      if (cp) snapshots.push(structuredClone(cp));
    },
    syncFn: async (sub) => {
      pushedIds.push(sub.submissionId);
      // Pause right after item 2 so we can simulate an MV3 worker restart from checkpoint
      if (pushedIds.length === 2) {
        firstManager.pause();
      }
      return { ok: true, alreadySynced: false };
    },
  });

  const items = [
    makeSubmission({ submissionId: '1001', problemSlug: 'p1', problemTitle: 'P1' }),
    makeSubmission({ submissionId: '1002', problemSlug: 'p2', problemTitle: 'P2' }),
    makeSubmission({ submissionId: '1003', problemSlug: 'p3', problemTitle: 'P3' }),
    makeSubmission({ submissionId: '1004', problemSlug: 'p4', problemTitle: 'P4' }),
  ];

  const runPromise = firstManager.start(items, { delayMs: 0 });
  // Wait until paused after 2 items
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(firstManager.getStatus().status, 'paused');

  const savedCheckpoint = await loadBackfillCheckpoint(storageArea);
  assert.ok(savedCheckpoint, 'Checkpoint must be persisted in storage while paused');
  assert.equal(savedCheckpoint.total, 4);
  assert.equal(savedCheckpoint.completed, 2);
  assert.deepEqual(
    savedCheckpoint.remainingQueue.map((item) => item.submissionId),
    ['1003', '1004']
  );

  // Simulate worker restart: create a brand-new manager and resume from checkpoint
  const restartedManager = createBackfillManager({
    storageArea,
    sleepFn: async () => {},
    syncFn: async (sub) => {
      pushedIds.push(sub.submissionId);
      return { ok: true, alreadySynced: false };
    },
  });

  const resumedStatus = await restartedManager.resumeFromCheckpoint(savedCheckpoint);
  assert.equal(resumedStatus.status, 'completed');
  assert.equal(resumedStatus.total, 4);
  assert.equal(resumedStatus.completed, 4);
  assert.deepEqual(pushedIds, ['1001', '1002', '1003', '1004']);

  // Checkpoint must be cleared once completed
  const afterComplete = await loadBackfillCheckpoint(storageArea);
  assert.equal(afterComplete, null);

  // Clean up paused first manager
  firstManager.cancel();
  await runPromise;
  await clearBackfillCheckpoint(storageArea);
});
