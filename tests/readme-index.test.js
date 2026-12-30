import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseManagedRows,
  ROOT_README_END,
  ROOT_README_START,
  updateRootReadmeContent,
} from '../src/shared/readme-index.js';

const TWO_SUM_PY = {
  platform: 'LeetCode',
  problemId: '1',
  problemTitle: 'Two Sum',
  problemSlug: 'two-sum',
  problemUrl: 'https://leetcode.com/problems/two-sum/',
  difficulty: 'Easy',
  language: 'python3',
  runtime: '3 ms',
  solutionPath: 'LeetCode/Easy/0001-two-sum/solution.py',
  solutionFilename: 'solution.py',
  folderPath: 'LeetCode/Easy/0001-two-sum',
};

const TWO_SUM_CPP = {
  ...TWO_SUM_PY,
  language: 'cpp',
  runtime: '0 ms',
  solutionPath: 'LeetCode/Easy/0001-two-sum/solution.cpp',
  solutionFilename: 'solution.cpp',
};

const CF_PROBLEM = {
  platform: 'Codeforces',
  problemId: '1950A',
  problemTitle: 'Stair | Peak | Neither',
  problemSlug: 'stair-peak-neither',
  problemUrl: 'https://codeforces.com/contest/1950/problem/A',
  difficulty: '800',
  language: 'GNU G++20',
  runtime: '31 ms',
  solutionPath: 'Codeforces/800/1950A-stair-peak-neither/solution.cpp',
  solutionFilename: 'solution.cpp',
  folderPath: 'Codeforces/800/1950A-stair-peak-neither',
};

test('updateRootReadmeContent generates default dashboard when no root README exists', () => {
  const md = updateRootReadmeContent(null, TWO_SUM_PY);

  assert.match(md, /^# Coding Solutions/);
  assert.ok(md.includes(ROOT_README_START));
  assert.ok(md.includes(ROOT_README_END));
  assert.match(md, /Solved-1-111111/);
  assert.match(md, /Easy-1-22c55e/);
  assert.match(md, /\| LeetCode \| 1 \|/);
  assert.match(
    md,
    /\| LeetCode \| \[0001\. Two Sum\]\(https:\/\/leetcode\.com\/problems\/two-sum\/\) \| Easy \| Python3 \| 3 ms \| \[solution\.py\]\(\.\/LeetCode\/Easy\/0001-two-sum\/solution\.py\) \|/
  );
});

test('updateRootReadmeContent preserves custom user content above and below managed markers', () => {
  const existing = `# My DSA Notes\n\nCustom intro paragraph.\n\n${ROOT_README_START}\n${ROOT_README_END}\n\n## Custom Footer\nKeep this intact!\n`;

  const step1 = updateRootReadmeContent(existing, TWO_SUM_PY);
  const step2 = updateRootReadmeContent(step1, CF_PROBLEM);

  assert.ok(step2.startsWith('# My DSA Notes\n\nCustom intro paragraph.\n\n'));
  assert.ok(step2.endsWith('\n\n## Custom Footer\nKeep this intact!\n'));
  assert.match(step2, /Solved-2-111111/);
  assert.match(step2, /\| Codeforces \| 1 \|/);
  assert.match(step2, /\| LeetCode \| 1 \|/);
});

test('updateRootReadmeContent appends managed block when existing README has no markers', () => {
  const existing = '# My Existing Repo\n\nHand-written intro.';
  const md = updateRootReadmeContent(existing, TWO_SUM_PY);

  assert.ok(md.startsWith('# My Existing Repo\n\nHand-written intro.\n\n<!-- CODESYNC:START -->'));
});

test('updateRootReadmeContent upserts same problem and merges multiple languages into one row', () => {
  const v1 = updateRootReadmeContent(null, TWO_SUM_PY);
  const v2 = updateRootReadmeContent(v1, { ...TWO_SUM_PY, runtime: '1 ms' });

  // Same language re-solve should not duplicate rows or languages
  assert.match(v2, /Solved-1-111111/);
  assert.match(v2, /\| Python3 \| 1 ms \|/);

  // Second language on same problem should merge both languages and solution links
  const v3 = updateRootReadmeContent(v2, TWO_SUM_CPP);
  assert.match(v3, /Solved-1-111111/);
  assert.match(v3, /\| Python3, C\+\+ \| 0 ms \|/);
  assert.match(
    v3,
    /\[solution\.py\]\(\.\/LeetCode\/Easy\/0001-two-sum\/solution\.py\) · \[solution\.cpp\]\(\.\/LeetCode\/Easy\/0001-two-sum\/solution\.cpp\)/
  );
});

test('updateRootReadmeContent safely escapes and round-trips pipe characters in problem titles', () => {
  const v1 = updateRootReadmeContent(null, CF_PROBLEM);
  assert.match(v1, /Stair \\\| Peak \\\| Neither/);

  const v2 = updateRootReadmeContent(v1, TWO_SUM_PY);
  const rows = parseManagedRows(v2);
  assert.equal(rows.length, 2);
  const cfRow = rows.find((r) => r.platform === 'Codeforces');
  assert.equal(cfRow.displayTitle, '1950A. Stair | Peak | Neither');
});
