import test from 'node:test';
import assert from 'node:assert/strict';

import { retryFailedSync, syncSubmission } from '../src/background/sync-engine.js';
import { computeStats, getHistory, saveConfig } from '../src/shared/storage.js';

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

const SAMPLE_SUBMISSION = {
  platform: 'LeetCode',
  submissionId: '987654321',
  problemId: '1',
  problemTitle: 'Two Sum',
  problemSlug: 'two-sum',
  problemUrl: 'https://leetcode.com/problems/two-sum/',
  difficulty: 'Easy',
  tags: ['Array', 'Hash Table'],
  language: 'python3',
  code: 'class Solution:\n    def twoSum(self, nums, target):\n        return [0, 1]',
  descriptionHtml: '<p>Return indices.</p>',
  status: 'Accepted',
  runtime: '3 ms',
  runtimePercentile: 95.1,
  memory: '17.4 MB',
  memoryPercentile: 84.2,
  isManual: false,
};

test('syncSubmission returns NOT_CONFIGURED before first-time setup', async () => {
  const storageArea = createMemoryStorage();
  const res = await syncSubmission(SAMPLE_SUBMISSION, { storageArea });

  assert.equal(res.ok, false);
  assert.equal(res.code, 'NOT_CONFIGURED');
});

test('syncSubmission skips non-accepted automatic submissions', async () => {
  const storageArea = createMemoryStorage();
  await saveConfig(
    { token: 'ghp_123', owner: 'alice', repo: 'dsa', branch: 'main', setupComplete: true },
    storageArea
  );

  const res = await syncSubmission(
    { ...SAMPLE_SUBMISSION, status: 'Wrong Answer', isManual: false },
    { storageArea }
  );

  assert.equal(res.ok, false);
  assert.equal(res.skipped, true);
  assert.equal(res.code, 'NOT_ACCEPTED');
});

test('syncSubmission commits solution + README, deduplicates repeat IDs, and updates stats', async () => {
  const storageArea = createMemoryStorage();
  await saveConfig(
    {
      token: 'ghp_123',
      owner: 'alice',
      repo: 'dsa',
      branch: 'main',
      includeReadme: true,
      autoPushOnAccepted: true,
      setupComplete: true,
    },
    storageArea
  );

  let commitCalls = 0;
  let capturedCommit = null;
  const mockClientFactory = () => ({
    async commitFiles(params) {
      commitCalls += 1;
      capturedCommit = params;
      return {
        commitSha: 'abc1234',
        commitUrl: 'https://github.com/alice/dsa/commit/abc1234',
        solutionUrl: 'https://github.com/alice/dsa/blob/main/LeetCode/Easy/0001-two-sum/solution.py',
      };
    },
  });

  const first = await syncSubmission(SAMPLE_SUBMISSION, {
    storageArea,
    clientFactory: mockClientFactory,
  });

  assert.equal(first.ok, true);
  assert.equal(first.alreadySynced, false);
  assert.equal(commitCalls, 1);
  assert.equal(capturedCommit.files.length, 3);
  assert.equal(capturedCommit.files[0].path, 'LeetCode/Easy/0001-two-sum/solution.py');
  assert.equal(capturedCommit.files[1].path, 'LeetCode/Easy/0001-two-sum/README.md');
  assert.equal(capturedCommit.files[2].path, 'README.md');
  assert.match(capturedCommit.files[2].content, /<!-- CODESYNC:START -->/);
  assert.match(capturedCommit.files[2].content, /0001\. Two Sum/);

  // Same submissionId should be deduplicated automatically
  const duplicate = await syncSubmission(SAMPLE_SUBMISSION, {
    storageArea,
    clientFactory: mockClientFactory,
  });
  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.alreadySynced, true);
  assert.equal(commitCalls, 1);

  const history = await getHistory(storageArea);
  const stats = computeStats(history);
  assert.equal(stats.totalSolved, 1);
  assert.equal(stats.easy, 1);
});

test('syncSubmission records failed attempts and retryFailedSync recovers them', async () => {
  const storageArea = createMemoryStorage();
  await saveConfig(
    {
      token: 'ghp_123',
      owner: 'alice',
      repo: 'dsa',
      branch: 'main',
      setupComplete: true,
    },
    storageArea
  );

  const failingClient = () => ({
    async commitFiles() {
      throw new Error('Temporary network outage');
    },
  });

  const failed = await syncSubmission(SAMPLE_SUBMISSION, {
    storageArea,
    clientFactory: failingClient,
  });

  assert.equal(failed.ok, false);
  assert.match(failed.error, /Temporary network outage/);

  const workingClient = () => ({
    async commitFiles() {
      return {
        commitSha: 'recovered_sha',
        commitUrl: 'https://github.com/alice/dsa/commit/recovered_sha',
        solutionUrl: 'https://github.com/alice/dsa/blob/main/LeetCode/Easy/0001-two-sum/solution.py',
      };
    },
  });

  const recovered = await retryFailedSync(failed.entry.id, {
    storageArea,
    clientFactory: workingClient,
  });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.commitSha, 'recovered_sha');

  const history = await getHistory(storageArea);
  assert.equal(history.length, 1);
  assert.equal(history[0].status, 'synced');
});

test('syncSubmission deduplicates concurrent in-flight pushes for the same submissionId', async () => {
  const storageArea = createMemoryStorage();
  await saveConfig(
    {
      token: 'ghp_123',
      owner: 'alice',
      repo: 'dsa',
      branch: 'main',
      setupComplete: true,
    },
    storageArea
  );

  let commitCalls = 0;
  const slowClientFactory = () => ({
    async commitFiles() {
      commitCalls += 1;
      await new Promise((r) => setTimeout(r, 25));
      return {
        commitSha: 'race_sha',
        commitUrl: 'https://github.com/alice/dsa/commit/race_sha',
        solutionUrl: 'https://github.com/alice/dsa/blob/main/LeetCode/Easy/0001-two-sum/solution.py',
      };
    },
  });

  const [r1, r2] = await Promise.all([
    syncSubmission(SAMPLE_SUBMISSION, { storageArea, clientFactory: slowClientFactory }),
    syncSubmission(SAMPLE_SUBMISSION, { storageArea, clientFactory: slowClientFactory }),
  ]);

  assert.equal(commitCalls, 1);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
});

test('syncSubmission keeps same-slug problems from different platforms isolated (e.g. LeetCode & NeetCode)', async () => {
  const storageArea = createMemoryStorage();
  await saveConfig(
    {
      token: 'ghp_123',
      owner: 'alice',
      repo: 'dsa',
      branch: 'main',
      setupComplete: true,
    },
    storageArea
  );

  const pushedPaths = [];
  const mockClientFactory = () => ({
    async commitFiles({ files }) {
      pushedPaths.push(files[0].path);
      return {
        commitSha: `sha_${pushedPaths.length}`,
        commitUrl: `https://github.com/alice/dsa/commit/sha_${pushedPaths.length}`,
        solutionUrl: `https://github.com/alice/dsa/blob/main/${files[0].path}`,
      };
    },
  });

  await syncSubmission(SAMPLE_SUBMISSION, { storageArea, clientFactory: mockClientFactory });
  await syncSubmission(
    {
      ...SAMPLE_SUBMISSION,
      platform: 'NeetCode',
      submissionId: 'nc_two_sum_1',
      problemId: '',
      problemUrl: 'https://neetcode.io/problems/two-sum',
    },
    { storageArea, clientFactory: mockClientFactory }
  );

  assert.deepEqual(pushedPaths, [
    'LeetCode/Easy/0001-two-sum/solution.py',
    'NeetCode/Easy/two-sum/solution.py',
  ]);

  const stats = computeStats(await getHistory(storageArea));
  assert.equal(stats.totalSolved, 2);
  assert.equal(stats.easy, 2);
});

test('syncSubmission skips root README when updateRootReadme is false and preserves existing root README when true', async () => {
  const storageArea = createMemoryStorage();
  await saveConfig(
    {
      token: 'ghp_123',
      owner: 'alice',
      repo: 'dsa',
      branch: 'main',
      includeReadme: true,
      updateRootReadme: false,
      setupComplete: true,
    },
    storageArea
  );

  let committedFiles = [];
  const clientFactory = () => ({
    async getFileContent() {
      return '# Custom Portfolio Header\n';
    },
    async commitFiles({ files }) {
      committedFiles = files;
      return {
        commitSha: 'sha_root_1',
        commitUrl: 'https://github.com/alice/dsa/commit/sha_root_1',
        solutionUrl: 'https://github.com/alice/dsa/blob/main/LeetCode/Easy/0001-two-sum/solution.py',
      };
    },
  });

  await syncSubmission(SAMPLE_SUBMISSION, { storageArea, clientFactory });
  assert.deepEqual(
    committedFiles.map((f) => f.path),
    ['LeetCode/Easy/0001-two-sum/solution.py', 'LeetCode/Easy/0001-two-sum/README.md']
  );

  await saveConfig({ updateRootReadme: true }, storageArea);
  await syncSubmission({ ...SAMPLE_SUBMISSION, isManual: true }, { storageArea, clientFactory });
  assert.deepEqual(
    committedFiles.map((f) => f.path),
    ['LeetCode/Easy/0001-two-sum/solution.py', 'LeetCode/Easy/0001-two-sum/README.md', 'README.md']
  );
  assert.ok(committedFiles[2].content.startsWith('# Custom Portfolio Header\n'));
});
