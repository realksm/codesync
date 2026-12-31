import test from 'node:test';
import assert from 'node:assert/strict';

import {
  rebuildRootReadme,
  retryFailedSync,
  syncBatchSubmissions,
  syncHistoryFromGithub,
  syncSubmission,
  updateSubmissionNote,
} from '../src/background/sync-engine.js';
import {
  DEFAULT_CONFIG,
  MAX_DEDUP_IDS,
  MAX_HISTORY_ITEMS,
  MAX_RETRY_PAYLOADS,
  MESSAGE_TYPES,
} from '../src/shared/constants.js';
import { buildActivityHeatmap } from '../src/shared/review-scheduler.js';
import {
  computeStats,
  getHistory,
  listConfiguredTargets,
  recordHistory,
  resolveTargetRepo,
  saveConfig,
} from '../src/shared/storage.js';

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
  await syncSubmission(
    {
      ...SAMPLE_SUBMISSION,
      platform: 'TakeUForward',
      submissionId: 'tuf_two_sum_1',
      problemId: '',
      problemUrl: 'https://takeuforward.org/plus/dsa/problems/two-sum',
    },
    { storageArea, clientFactory: mockClientFactory }
  );

  assert.deepEqual(pushedPaths, [
    'LeetCode/Easy/0001-two-sum/solution.py',
    'NeetCode/Easy/two-sum/solution.py',
    'TakeUForward/Easy/two-sum/solution.py',
  ]);

  const stats = computeStats(await getHistory(storageArea));
  assert.equal(stats.totalSolved, 3);
  assert.equal(stats.easy, 3);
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

test('DEFAULT_CONFIG and MESSAGE_TYPES expose Milestone 2-6 fields and message constants', () => {
  assert.equal(DEFAULT_CONFIG.keepMultipleApproaches, false);
  assert.equal(DEFAULT_CONFIG.folderPreset, 'difficulty');
  assert.equal(DEFAULT_CONFIG.folderTemplate, '');
  assert.deepEqual(DEFAULT_CONFIG.disabledPlatforms, []);

  assert.equal(MESSAGE_TYPES.UPDATE_NOTE, 'CODESYNC_UPDATE_NOTE');
  assert.equal(MESSAGE_TYPES.TOGGLE_REVIEW, 'CODESYNC_TOGGLE_REVIEW');
  assert.equal(MESSAGE_TYPES.MARK_REVIEWED, 'CODESYNC_MARK_REVIEWED');
  assert.equal(MESSAGE_TYPES.START_BACKFILL, 'CODESYNC_START_BACKFILL');
  assert.equal(MESSAGE_TYPES.GET_BACKFILL_STATUS, 'CODESYNC_GET_BACKFILL_STATUS');
  assert.equal(MESSAGE_TYPES.CONTROL_BACKFILL, 'CODESYNC_CONTROL_BACKFILL');
});

test('syncSubmission skips automatic submissions for disabledPlatforms (case-insensitive) but allows manual sync', async () => {
  const storageArea = createMemoryStorage();
  await saveConfig(
    {
      token: 'ghp_123',
      owner: 'alice',
      repo: 'dsa',
      branch: 'main',
      disabledPlatforms: ['leetcode', 'Codeforces'],
      setupComplete: true,
    },
    storageArea
  );

  let commitCalls = 0;
  const clientFactory = () => ({
    async commitFiles({ files }) {
      commitCalls += 1;
      return {
        commitSha: 'manual_sha',
        commitUrl: 'https://github.com/alice/dsa/commit/manual_sha',
        solutionUrl: `https://github.com/alice/dsa/blob/main/${files[0].path}`,
      };
    },
  });

  const autoRes = await syncSubmission(SAMPLE_SUBMISSION, { storageArea, clientFactory });
  assert.equal(autoRes.ok, false);
  assert.equal(autoRes.skipped, true);
  assert.equal(autoRes.code, 'PLATFORM_DISABLED');
  assert.equal(commitCalls, 0);

  const manualRes = await syncSubmission(
    { ...SAMPLE_SUBMISSION, isManual: true },
    { storageArea, clientFactory }
  );
  assert.equal(manualRes.ok, true);
  assert.equal(commitCalls, 1);
});

test('syncSubmission passes folderPreset and folderTemplate into buildSubmissionPaths', async () => {
  const storageArea = createMemoryStorage();
  await saveConfig(
    {
      token: 'ghp_123',
      owner: 'alice',
      repo: 'dsa',
      branch: 'main',
      basePath: 'solutions',
      folderPreset: 'topic',
      updateRootReadme: false,
      setupComplete: true,
    },
    storageArea
  );

  const committedPaths = [];
  const clientFactory = () => ({
    async commitFiles({ files }) {
      committedPaths.push(files[0].path);
      return {
        commitSha: 'preset_sha',
        commitUrl: 'https://github.com/alice/dsa/commit/preset_sha',
        solutionUrl: `https://github.com/alice/dsa/blob/main/${files[0].path}`,
      };
    },
  });

  await syncSubmission({ ...SAMPLE_SUBMISSION, isManual: true }, { storageArea, clientFactory });
  assert.equal(committedPaths[0], 'solutions/LeetCode/Array/0001-two-sum/solution.py');

  await saveConfig(
    {
      basePath: '',
      folderPreset: 'custom',
      folderTemplate: '{platform}/{lang}/{slug}',
    },
    storageArea
  );
  await syncSubmission({ ...SAMPLE_SUBMISSION, isManual: true }, { storageArea, clientFactory });
  assert.equal(committedPaths[1], 'LeetCode/Python3/two-sum/solution.py');
});

test('syncSubmission keeps multiple approaches by picking next unused solution-N.<ext>', async () => {
  const storageArea = createMemoryStorage();
  await saveConfig(
    {
      token: 'ghp_123',
      owner: 'alice',
      repo: 'dsa',
      branch: 'main',
      keepMultipleApproaches: true,
      updateRootReadme: true,
      setupComplete: true,
    },
    storageArea
  );

  let existingDirFiles = ['solution.py', 'solution-2.py', 'README.md'];
  let listCalls = 0;
  let capturedCommit = null;

  const clientFactory = () => ({
    async listDirectory({ path }) {
      listCalls += 1;
      assert.equal(path, 'LeetCode/Easy/0001-two-sum');
      return existingDirFiles;
    },
    async getFileContent() {
      return null;
    },
    async commitFiles(params) {
      capturedCommit = params;
      return {
        commitSha: 'multi_sha',
        commitUrl: 'https://github.com/alice/dsa/commit/multi_sha',
        solutionUrl: `https://github.com/alice/dsa/blob/main/${params.files[0].path}`,
      };
    },
  });

  const res = await syncSubmission(
    {
      ...SAMPLE_SUBMISSION,
      isManual: true,
      approachNotes: {
        timeComplexity: 'O(n)',
        spaceComplexity: 'O(n)',
        notes: 'Single-pass hash map.',
      },
    },
    { storageArea, clientFactory }
  );

  assert.equal(res.ok, true);
  assert.equal(listCalls, 1);
  assert.equal(res.solutionPath, 'LeetCode/Easy/0001-two-sum/solution-3.py');
  assert.equal(capturedCommit.files[0].path, 'LeetCode/Easy/0001-two-sum/solution-3.py');
  assert.match(capturedCommit.files[1].content, /## Approach & Complexity/);
  assert.match(capturedCommit.files[1].content, /Single-pass hash map\./);
  assert.match(capturedCommit.files[2].content, /\[solution-3\.py\]/);

  // Different language in same folder should still start at solution.cpp
  existingDirFiles = ['solution.py', 'README.md'];
  const cppRes = await syncSubmission(
    { ...SAMPLE_SUBMISSION, language: 'cpp', isManual: true },
    { storageArea, clientFactory }
  );
  assert.equal(cppRes.solutionPath, 'LeetCode/Easy/0001-two-sum/solution.cpp');
});

test('updateSubmissionNote patches existing problem README.md and validates inputs', async () => {
  const storageArea = createMemoryStorage();

  const unconfigured = await updateSubmissionNote(
    { folderPath: 'LeetCode/Easy/0001-two-sum', notes: 'Test' },
    { storageArea }
  );
  assert.equal(unconfigured.ok, false);
  assert.equal(unconfigured.code, 'NOT_CONFIGURED');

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

  const badPath = await updateSubmissionNote(
    { folderPath: '../secret/path', notes: 'Test' },
    { storageArea }
  );
  assert.equal(badPath.ok, false);
  assert.equal(badPath.code, 'INVALID_FOLDER');

  const emptyNote = await updateSubmissionNote(
    { folderPath: 'LeetCode/Easy/0001-two-sum', timeComplexity: '  ', notes: '' },
    { storageArea }
  );
  assert.equal(emptyNote.ok, false);
  assert.equal(emptyNote.code, 'EMPTY_NOTE');

  let storedReadme =
    '# [1. Two Sum](https://leetcode.com/problems/two-sum/)\n\n## Problem Statement\n\nFind two numbers.\n\n---\n*Synced automatically with CodeSync on 2026-12-30.*\n';
  let lastCommit = null;

  const clientFactory = () => ({
    async getFileContent({ path }) {
      assert.equal(path, 'LeetCode/Easy/0001-two-sum/README.md');
      return storedReadme;
    },
    async commitFiles(params) {
      lastCommit = params;
      storedReadme = params.files[0].content;
      return {
        commitSha: 'note_sha_1',
        commitUrl: 'https://github.com/alice/dsa/commit/note_sha_1',
        solutionUrl: 'https://github.com/alice/dsa/blob/main/LeetCode/Easy/0001-two-sum/README.md',
      };
    },
  });

  const first = await updateSubmissionNote(
    {
      folderPath: 'LeetCode/Easy/0001-two-sum',
      timeComplexity: 'O(n)',
      spaceComplexity: 'O(n)',
      notes: 'Hash map for O(1) complement lookup.',
    },
    { storageArea, clientFactory }
  );

  assert.equal(first.ok, true);
  assert.equal(first.commitSha, 'note_sha_1');
  assert.equal(lastCommit.files.length, 1);
  assert.equal(lastCommit.files[0].path, 'LeetCode/Easy/0001-two-sum/README.md');
  assert.match(storedReadme, /## Approach & Complexity/);
  assert.match(storedReadme, /- \*\*Time Complexity:\*\* `O\(n\)`/);
  assert.match(storedReadme, /Hash map for O\(1\) complement lookup\./);
  assert.match(storedReadme, /## Problem Statement/);

  // Re-updating patches the existing Approach & Complexity section cleanly in-place
  const second = await updateSubmissionNote(
    {
      folderPath: 'LeetCode/Easy/0001-two-sum',
      timeComplexity: 'O(n log n)',
      spaceComplexity: 'O(1)',
      notes: 'Sort and use two pointers.',
    },
    { storageArea, clientFactory }
  );

  assert.equal(second.ok, true);
  assert.equal((storedReadme.match(/## Approach & Complexity/g) || []).length, 1);
  assert.match(storedReadme, /- \*\*Time Complexity:\*\* `O\(n log n\)`/);
  assert.match(storedReadme, /Sort and use two pointers\./);
  assert.equal(storedReadme.includes('Hash map for O(1) complement lookup.'), false);
});

test('syncSubmission with preserveTimestamp forwards historical author date and stores original solve time', async () => {
  const storageArea = createMemoryStorage();
  await saveConfig(
    {
      token: 'ghp_123',
      username: 'alice',
      owner: 'alice',
      repo: 'dsa',
      branch: 'main',
      updateRootReadme: false,
      setupComplete: true,
    },
    storageArea
  );

  let capturedAuthor = null;
  const clientFactory = () => ({
    async commitFiles(params) {
      capturedAuthor = params.author || null;
      return { commitSha: 'hist_1', commitUrl: 'https://github.com/alice/dsa/commit/hist_1', solutionUrl: '' };
    },
  });

  const originalTs = Date.UTC(2025, 4, 10, 14, 30, 0);
  const res = await syncSubmission(
    {
      platform: 'LeetCode',
      submissionId: 'hist-101',
      problemId: '1',
      problemTitle: 'Two Sum',
      problemSlug: 'two-sum',
      difficulty: 'Easy',
      language: 'python3',
      code: 'def twoSum(): pass',
      status: 'Accepted',
      isManual: true,
      preserveTimestamp: true,
      timestamp: originalTs,
    },
    { storageArea, clientFactory }
  );

  assert.equal(res.ok, true);
  assert.equal(capturedAuthor?.date, new Date(originalTs).toISOString());
  assert.equal(capturedAuthor?.name, 'alice');
  const history = await getHistory(storageArea);
  assert.equal(history[0].timestamp, originalTs);
});

test('syncBatchSubmissions commits multiple problems + root README in 1 atomic commit and skips duplicates', async () => {
  const storageArea = createMemoryStorage();
  await saveConfig(
    {
      token: 'ghp_123',
      owner: 'alice',
      repo: 'dsa',
      branch: 'main',
      includeReadme: true,
      updateRootReadme: true,
      setupComplete: true,
    },
    storageArea
  );

  const commits = [];
  const clientFactory = () => ({
    async getFileContent() {
      return null;
    },
    async commitFiles(params) {
      commits.push(params);
      return {
        commitSha: `batch_sha_${commits.length}`,
        commitUrl: `https://github.com/alice/dsa/commit/batch_sha_${commits.length}`,
        solutionUrl: '',
      };
    },
  });

  const batch = [
    {
      platform: 'LeetCode',
      submissionId: 'b-1',
      problemId: '1',
      problemTitle: 'Two Sum',
      problemSlug: 'two-sum',
      difficulty: 'Easy',
      language: 'python3',
      code: 'print(1)',
      status: 'Accepted',
      timestamp: Date.UTC(2025, 1, 1),
    },
    {
      platform: 'LeetCode',
      submissionId: 'b-2',
      problemId: '2',
      problemTitle: 'Add Two Numbers',
      problemSlug: 'add-two-numbers',
      difficulty: 'Medium',
      language: 'cpp',
      code: 'int main(){}',
      status: 'Accepted',
      timestamp: Date.UTC(2025, 1, 2),
    },
  ];

  const first = await syncBatchSubmissions(batch, { storageArea, clientFactory });
  assert.equal(first.ok, true);
  assert.equal(first.imported, 2);
  assert.equal(first.skipped, 0);
  assert.equal(commits.length, 1);
  // 2 solutions + 2 problem READMEs + 1 root README = 5 files in 1 commit
  assert.equal(commits[0].files.length, 5);
  assert.ok(commits[0].files.some((f) => f.path === 'README.md' && f.content.includes('Two Sum') && f.content.includes('Add Two Numbers')));

  // Re-running skips both already-pushed IDs with zero new commits
  const second = await syncBatchSubmissions(batch, { storageArea, clientFactory });
  assert.equal(second.ok, true);
  assert.equal(second.imported, 0);
  assert.equal(second.skipped, 2);
  assert.equal(commits.length, 1);
});

test('rebuildRootReadme regenerates portfolio README from synced history while preserving custom prose', async () => {
  const storageArea = createMemoryStorage();
  await saveConfig(
    {
      token: 'ghp_123',
      owner: 'alice',
      repo: 'dsa',
      branch: 'main',
      updateRootReadme: false,
      setupComplete: true,
    },
    storageArea
  );

  let committedReadme = '';
  const clientFactory = () => ({
    async getFileContent({ path }) {
      if (path === 'README.md') {
        return '# My Custom Header\n\nCustom intro line.\n';
      }
      return null;
    },
    async commitFiles(params) {
      const readme = params.files.find((f) => f.path === 'README.md');
      if (readme) committedReadme = readme.content;
      return {
        commitSha: 'rebuild_sha_1',
        commitUrl: 'https://github.com/alice/dsa/commit/rebuild_sha_1',
        solutionUrl: 'https://github.com/alice/dsa/blob/main/README.md',
      };
    },
  });

  await syncSubmission(
    {
      platform: 'LeetCode',
      submissionId: 'rb-1',
      problemId: '1',
      problemTitle: 'Two Sum',
      problemSlug: 'two-sum',
      difficulty: 'Easy',
      language: 'python3',
      code: 'pass',
      status: 'Accepted',
      isManual: true,
    },
    { storageArea, clientFactory }
  );

  const rebuilt = await rebuildRootReadme({ storageArea, clientFactory });
  assert.equal(rebuilt.ok, true);
  assert.equal(rebuilt.count, 1);
  assert.match(committedReadme, /# My Custom Header/);
  assert.match(committedReadme, /Custom intro line\./);
  assert.match(committedReadme, /<!-- CODESYNC:START -->/);
  assert.match(committedReadme, /Two Sum/);
});

test('syncBatchSubmissions retries on 403 secondary rate limit honoring retryAfterSeconds', async () => {
  const storageArea = createMemoryStorage();
  await saveConfig(
    {
      token: 'ghp_123',
      owner: 'alice',
      repo: 'dsa',
      branch: 'main',
      updateRootReadme: false,
      setupComplete: true,
    },
    storageArea
  );

  const sleeps = [];
  let attempts = 0;
  const clientFactory = () => ({
    async commitFiles() {
      attempts += 1;
      if (attempts === 1) {
        const err = new Error('GitHub secondary rate limit reached. Wait 12s and try again.');
        err.status = 403;
        err.isRateLimit = true;
        err.retryAfterSeconds = 12;
        throw err;
      }
      return {
        commitSha: 'recovered_batch_sha',
        commitUrl: 'https://github.com/alice/dsa/commit/recovered_batch_sha',
        solutionUrl: '',
      };
    },
  });

  const res = await syncBatchSubmissions(
    [
      {
        platform: 'LeetCode',
        submissionId: 'rl-1',
        problemId: '1',
        problemTitle: 'Two Sum',
        problemSlug: 'two-sum',
        difficulty: 'Easy',
        language: 'python3',
        code: 'pass',
        status: 'Accepted',
      },
    ],
    {
      storageArea,
      clientFactory,
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.imported, 1);
  assert.equal(attempts, 2);
  assert.deepEqual(sleeps, [12000]);
});

test('syncHistoryFromGithub restores missing problems from GitHub README.md beyond 100 without overwriting local entries or polluting heatmap', async () => {
  assert.ok(MAX_HISTORY_ITEMS >= 5000);
  assert.ok(MAX_DEDUP_IDS >= 5000);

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

  // Seed 1 local entry with full commit metadata and timestamp
  const localTs = Date.now() - 3600_000;
  await recordHistory(
    {
      id: 'leetcode:1001',
      dedupKey: 'leetcode:1001',
      platform: 'LeetCode',
      problemId: '1',
      problemTitle: 'Two Sum',
      problemSlug: 'two-sum',
      problemUrl: 'https://leetcode.com/problems/two-sum/',
      difficulty: 'Easy',
      language: 'Python3',
      solutionPath: 'LeetCode/Easy/0001-two-sum/solution.py',
      folderPath: 'LeetCode/Easy/0001-two-sum',
      timestamp: localTs,
      commitSha: 'local_sha_1',
      commitUrl: 'https://github.com/alice/dsa/commit/local_sha_1',
      status: 'synced',
    },
    storageArea
  );

  // Build a GitHub README.md containing 120 problems (including #1 Two Sum)
  const rows = [];
  for (let i = 1; i <= 120; i++) {
    const pad = String(i).padStart(4, '0');
    const diff = i % 3 === 1 ? 'Easy' : i % 3 === 2 ? 'Medium' : 'Hard';
    const slug = i === 1 ? 'two-sum' : `problem-${i}`;
    const title = i === 1 ? 'Two Sum' : `Problem ${i}`;
    rows.push(
      `| LeetCode | [${pad}. ${title}](https://leetcode.com/problems/${slug}/) | ${diff} | Python3 | 5 ms | [solution.py](./LeetCode/${diff}/${pad}-${slug}/solution.py) |`
    );
  }
  const readmeContent = [
    '# My Solutions',
    '<!-- CODESYNC:START -->',
    '| Platform | Problem | Difficulty | Language | Runtime | Solution |',
    '| :--- | :--- | :---: | :--- | :---: | :--- |',
    ...rows,
    '<!-- CODESYNC:END -->',
  ].join('\n');

  const clientFactory = () => ({
    async getFileContent() {
      return readmeContent;
    },
  });

  const res = await syncHistoryFromGithub({ storageArea, clientFactory });
  assert.equal(res.ok, true);
  assert.equal(res.totalInReadme, 120);
  assert.equal(res.added, 119);
  assert.equal(res.stats.totalSolved, 120);
  assert.equal(res.stats.easy, 40);
  assert.equal(res.stats.medium, 40);
  assert.equal(res.stats.hard, 40);

  // Local entry #1 should stay intact at the top with its commitUrl & timestamp
  const history = await getHistory(storageArea);
  assert.equal(history.length, 120);
  assert.equal(history[0].commitUrl, 'https://github.com/alice/dsa/commit/local_sha_1');
  assert.equal(history[0].timestamp, localTs);

  // Restored entries have timestamp: null so heatmap counts only real local timestamps
  const heatmap = buildActivityHeatmap(history, { weeks: 12, utc: true });
  assert.equal(heatmap.totalInWindow, 1);

  // Running syncHistoryFromGithub a second time is idempotent
  const second = await syncHistoryFromGithub({ storageArea, clientFactory });
  assert.equal(second.ok, true);
  assert.equal(second.added, 0);
  assert.equal(second.stats.totalSolved, 120);
});

test('syncSubmission serializes concurrent pushes via commit queue so root README.md never loses rows', async () => {
  const storageArea = createMemoryStorage();
  await saveConfig(
    {
      token: 'ghp_123',
      owner: 'alice',
      repo: 'dsa',
      branch: 'main',
      setupComplete: true,
      updateRootReadme: true,
    },
    storageArea
  );

  let currentReadme = '';
  const commitOrder = [];
  const clientFactory = () => ({
    async getFileContent({ path }) {
      if (path !== 'README.md') return null;
      await new Promise((r) => setTimeout(r, 15));
      return currentReadme || null;
    },
    async commitFiles({ files, message }) {
      await new Promise((r) => setTimeout(r, 15));
      const readmeFile = files.find((f) => f.path === 'README.md');
      if (readmeFile) currentReadme = readmeFile.content;
      commitOrder.push(message);
      return {
        commitSha: `sha_${commitOrder.length}`,
        commitUrl: `https://github.com/alice/dsa/commit/sha_${commitOrder.length}`,
        solutionUrl: `https://github.com/alice/dsa/blob/main/${files[0].path}`,
      };
    },
  });

  const [res1, res2] = await Promise.all([
    syncSubmission(
      {
        platform: 'LeetCode',
        submissionId: '5001',
        problemId: '1',
        problemTitle: 'Two Sum',
        problemSlug: 'two-sum',
        difficulty: 'Easy',
        language: 'python3',
        code: 'def twoSum(): pass',
        status: 'Accepted',
      },
      { storageArea, clientFactory }
    ),
    syncSubmission(
      {
        platform: 'Codeforces',
        submissionId: '5002',
        problemId: '1950A',
        problemTitle: 'Stair Peak or Neither',
        problemSlug: '1950a',
        difficulty: '800',
        language: 'cpp',
        code: 'int main() {}',
        status: 'Accepted',
      },
      { storageArea, clientFactory }
    ),
  ]);

  assert.equal(res1.ok, true);
  assert.equal(res2.ok, true);
  assert.equal(commitOrder.length, 2);
  assert.match(currentReadme, /Two Sum/, 'Final README must retain first problem row');
  assert.match(currentReadme, /Stair Peak or Neither/, 'Final README must include second problem row');
});

test('recordHistory caps full retryPayload retention to MAX_RETRY_PAYLOADS failed entries', async () => {
  const storageArea = createMemoryStorage();
  const totalFailed = MAX_RETRY_PAYLOADS + 5;

  for (let i = 1; i <= totalFailed; i++) {
    await recordHistory(
      {
        id: `failed:${i}`,
        platform: 'LeetCode',
        problemSlug: `prob-${i}`,
        problemTitle: `Problem ${i}`,
        status: 'failed',
        error: 'Network error',
        retryPayload: {
          platform: 'LeetCode',
          problemSlug: `prob-${i}`,
          code: `print(${i})`,
        },
        timestamp: 1700000000000 + i * 1000,
      },
      storageArea
    );
  }

  const history = await getHistory(storageArea);
  assert.equal(history.length, totalFailed);
  const withRetry = history.filter((item) => Boolean(item.retryPayload));
  assert.equal(withRetry.length, MAX_RETRY_PAYLOADS);
  // Newest entries keep retryPayload; oldest 5 have it stripped while preserving metadata
  assert.ok(history[0].retryPayload, 'Newest failed entry must keep retryPayload');
  assert.equal(history[totalFailed - 1].retryPayload, undefined);
  assert.equal(history[totalFailed - 1].error, 'Network error');
});

test('per-platform repo routing directs commits, batch backfill, and GitHub README sync to platform-specific repos/branches', async () => {
  const storageArea = createMemoryStorage();
  const cfg = await saveConfig(
    {
      token: 'ghp_123',
      owner: 'alice',
      repo: 'dsa-interview',
      branch: 'main',
      basePath: '',
      platformRoutes: {
        codeforces: { owner: 'alice', repo: 'cp-archive', branch: 'cp', basePath: 'cf' },
        atcoder: { owner: '', repo: '', branch: 'atcoder-branch', basePath: '' },
      },
      setupComplete: true,
      updateRootReadme: true,
    },
    storageArea
  );

  // Unit checks for resolveTargetRepo & listConfiguredTargets
  const lcTarget = resolveTargetRepo(cfg, 'LeetCode');
  assert.deepEqual(lcTarget, {
    owner: 'alice',
    repo: 'dsa-interview',
    branch: 'main',
    basePath: '',
    isOverride: false,
  });

  const cfTarget = resolveTargetRepo(cfg, 'Codeforces');
  assert.deepEqual(cfTarget, {
    owner: 'alice',
    repo: 'cp-archive',
    branch: 'cp',
    basePath: 'cf',
    isOverride: true,
  });

  const acTarget = resolveTargetRepo(cfg, 'AtCoder');
  assert.equal(acTarget.repo, 'dsa-interview');
  assert.equal(acTarget.branch, 'atcoder-branch');
  assert.equal(acTarget.isOverride, true);

  const targets = listConfiguredTargets(cfg);
  assert.equal(targets.length, 3);

  const commitsByRepo = [];
  const readmes = new Map();
  const clientFactory = () => ({
    async getFileContent({ owner, repo, branch, path }) {
      if (path !== 'README.md') return null;
      return readmes.get(`${owner}/${repo}@${branch}`) || null;
    },
    async commitFiles({ owner, repo, branch, files }) {
      commitsByRepo.push({ owner, repo, branch, paths: files.map((f) => f.path) });
      const readme = files.find((f) => f.path === 'README.md');
      if (readme) readmes.set(`${owner}/${repo}@${branch}`, readme.content);
      return {
        commitSha: `sha_${commitsByRepo.length}`,
        commitUrl: `https://github.com/${owner}/${repo}/commit/sha_${commitsByRepo.length}`,
        solutionUrl: `https://github.com/${owner}/${repo}/blob/${branch}/${files[0].path}`,
      };
    },
  });

  const cfRes = await syncSubmission(
    {
      platform: 'Codeforces',
      submissionId: 'cf-99',
      problemId: '1950A',
      problemTitle: 'Stair Peak or Neither',
      problemSlug: '1950a-stair',
      difficulty: '800',
      language: 'cpp',
      code: 'int main() {}',
      status: 'Accepted',
    },
    { storageArea, clientFactory }
  );

  assert.equal(cfRes.ok, true);
  assert.equal(cfRes.entry.repoFullName, 'alice/cp-archive');
  assert.equal(cfRes.entry.branch, 'cp');
  assert.ok(cfRes.solutionPath.startsWith('cf/Codeforces/'));
  assert.equal(commitsByRepo[0].repo, 'cp-archive');
  assert.equal(commitsByRepo[0].branch, 'cp');

  // Batch backfill with mixed LeetCode + Codeforces splits commits across each target repo
  const batchRes = await syncBatchSubmissions(
    [
      {
        platform: 'LeetCode',
        submissionId: 'lc-200',
        problemId: '1',
        problemTitle: 'Two Sum',
        problemSlug: 'two-sum',
        difficulty: 'Easy',
        language: 'python3',
        code: 'class Solution: pass',
        status: 'Accepted',
      },
      {
        platform: 'Codeforces',
        submissionId: 'cf-201',
        problemId: '1950B',
        problemTitle: 'Upscaling',
        problemSlug: '1950b-upscaling',
        difficulty: '800',
        language: 'cpp',
        code: 'int main() { return 0; }',
        status: 'Accepted',
      },
    ],
    { storageArea, clientFactory, sleepFn: async () => {} }
  );

  assert.equal(batchRes.ok, true);
  assert.equal(batchRes.imported, 2);
  assert.equal(batchRes.commits.length, 2);
  assert.ok(commitsByRepo.some((c) => c.repo === 'dsa-interview' && c.branch === 'main'));
  assert.ok(commitsByRepo.some((c) => c.repo === 'cp-archive' && c.branch === 'cp'));

  // Clear local history and confirm syncHistoryFromGithub restores problems from BOTH repos
  await storageArea.set({ codesync_history: [] });
  const syncRes = await syncHistoryFromGithub({ storageArea, clientFactory });
  assert.equal(syncRes.ok, true);
  assert.equal(syncRes.stats.totalSolved, 3);
});
