import test from 'node:test';
import assert from 'node:assert/strict';

import {
  fetchAtCoderAcceptedSubmissions,
  fetchCodeforcesAcceptedSubmissions,
  parseAtCoderSubmissionHtml,
  parseCodeforcesSourceHtml,
} from '../src/background/multi-platform-backfill.js';

test('parseCodeforcesSourceHtml and parseAtCoderSubmissionHtml decode HTML entities cleanly', () => {
  const cfHtml =
    '<html><body><pre id="program-source-text" class="prettyprint">#include &lt;bits/stdc++.h&gt;\nint main() { return 0 &amp;&amp; 1; }</pre></body></html>';
  assert.equal(
    parseCodeforcesSourceHtml(cfHtml),
    '#include <bits/stdc++.h>\nint main() { return 0 && 1; }'
  );

  const acHtml =
    '<html><body><a href="/contests/abc086/tasks/abc086_a">A - Product</a><td>9004 KiB</td><pre id="submission-code">a, b = map(int, input().split())\nprint(&quot;Odd&quot; if a*b%2 else &quot;Even&quot;)</pre></body></html>';
  const parsed = parseAtCoderSubmissionHtml(acHtml, 'abc086', 'abc086_a');
  assert.equal(parsed.problemTitle, 'A - Product');
  assert.equal(parsed.memory, '9004 KiB');
  assert.match(parsed.code, /print\("Odd"/);
});

test('fetchCodeforcesAcceptedSubmissions filters OK, deduplicates latest, skips existing, and falls back to tab on 403', async () => {
  const tabFallbackUrls = [];
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/user.status')) {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            status: 'OK',
            result: [
              {
                id: 3001,
                contestId: 1950,
                creationTimeSeconds: 1711600000,
                verdict: 'OK',
                programmingLanguage: 'GNU G++20',
                timeConsumedMillis: 31,
                memoryConsumedBytes: 102400,
                problem: { contestId: 1950, index: 'A', name: 'Stair, Peak, or Neither?', rating: 800, tags: ['implementation'] },
              },
              {
                id: 2999,
                contestId: 1950,
                creationTimeSeconds: 1711500000,
                verdict: 'OK',
                programmingLanguage: 'GNU G++20',
                problem: { contestId: 1950, index: 'A', name: 'Stair, Peak, or Neither?', rating: 800, tags: ['implementation'] },
              },
              {
                id: 2998,
                contestId: 1950,
                creationTimeSeconds: 1711400000,
                verdict: 'WRONG_ANSWER',
                programmingLanguage: 'GNU G++20',
                problem: { contestId: 1950, index: 'B', name: 'Upscaling', rating: 800, tags: [] },
              },
              {
                id: 2997,
                contestId: 1950,
                creationTimeSeconds: 1711300000,
                verdict: 'OK',
                programmingLanguage: 'Python 3',
                problem: { contestId: 1950, index: 'C', name: 'Clock Conversion', rating: 800, tags: [] },
              },
            ],
          };
        },
      };
    }
    // Simulate Cloudflare 403 on direct SW fetch -> triggers tab fallback
    return { ok: false, status: 403, async text() { return 'Blocked'; } };
  };

  const results = await fetchCodeforcesAcceptedSubmissions({
    handle: 'realksm',
    maxCount: 10,
    latestPerProblem: true,
    existingIds: new Set(['codeforces:2997']),
    fetchImpl: mockFetch,
    fetchSourceInTab: async (url) => {
      tabFallbackUrls.push(url);
      return '<pre id="program-source-text">int main() { return 0; }</pre>';
    },
    sleepFn: async () => {},
  });

  assert.equal(results.length, 1);
  assert.equal(results[0].platform, 'Codeforces');
  assert.equal(results[0].submissionId, '3001');
  assert.equal(results[0].problemId, '1950A');
  assert.equal(results[0].difficulty, '800');
  assert.equal(results[0].runtime, '31 ms');
  assert.equal(results[0].memory, '100 KB');
  assert.equal(results[0].timestamp, 1711600000 * 1000);
  assert.equal(results[0].code, 'int main() { return 0; }');
  assert.deepEqual(tabFallbackUrls, ['https://codeforces.com/contest/1950/submission/3001']);
});

test('fetchAtCoderAcceptedSubmissions fetches Kenkoooo API, picks newest AC per problem+lang, and parses atcoder.jp HTML', async () => {
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('kenkoooo.com')) {
      return {
        ok: true,
        status: 200,
        async json() {
          return [
            { id: 101, epoch_second: 1700000000, problem_id: 'abc086_a', contest_id: 'abc086', language: 'Python (CPython 3.13)', point: 100, result: 'AC', execution_time: 14 },
            { id: 102, epoch_second: 1700005000, problem_id: 'abc086_a', contest_id: 'abc086', language: 'Python (CPython 3.13)', point: 100, result: 'AC', execution_time: 11 },
            { id: 103, epoch_second: 1700006000, problem_id: 'abc086_b', contest_id: 'abc086', language: 'C++ 20', point: 200, result: 'WA', execution_time: 5 },
          ];
        },
      };
    }
    if (u.includes('/contests/abc086/submissions/102')) {
      return {
        ok: true,
        status: 200,
        async text() {
          return '<a href="/contests/abc086/tasks/abc086_a">A - Product</a><td>9004 KiB</td><pre id="submission-code">print("Even")</pre>';
        },
      };
    }
    return { ok: false, status: 404, async text() { return ''; } };
  };

  const results = await fetchAtCoderAcceptedSubmissions({
    handle: 'realksm',
    maxCount: 10,
    latestPerProblem: true,
    existingIds: new Set(),
    fetchImpl: mockFetch,
    sleepFn: async () => {},
  });

  assert.equal(results.length, 1);
  assert.equal(results[0].platform, 'AtCoder');
  assert.equal(results[0].submissionId, '102');
  assert.equal(results[0].problemId, 'abc086_a');
  assert.equal(results[0].problemTitle, 'A - Product');
  assert.equal(results[0].difficulty, '100');
  assert.equal(results[0].runtime, '11 ms');
  assert.equal(results[0].memory, '9004 KiB');
  assert.equal(results[0].timestamp, 1700005000 * 1000);
  assert.equal(results[0].code, 'print("Even")');
});
