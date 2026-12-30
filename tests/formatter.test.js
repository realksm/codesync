import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveLanguage } from '../src/shared/languages.js';
import {
  buildCommitMessage,
  buildProblemReadme,
  buildSubmissionPaths,
  FOLDER_PRESETS,
  htmlToMarkdown,
  resolveFolderTemplate,
  upsertApproachSection,
} from '../src/shared/formatter.js';

test('resolveLanguage maps platform-specific compiler & editor names across all 6 platforms', () => {
  assert.deepEqual(resolveLanguage('python3'), { name: 'Python3', ext: 'py', highlight: 'python' });
  assert.deepEqual(resolveLanguage('C++'), { name: 'C++', ext: 'cpp', highlight: 'cpp' });
  assert.deepEqual(resolveLanguage('GNU G++20 13.2 (64 bit, winlibs)'), { name: 'C++', ext: 'cpp', highlight: 'cpp' });
  assert.deepEqual(resolveLanguage('c_cpp'), { name: 'C++', ext: 'cpp', highlight: 'cpp' });
  assert.deepEqual(resolveLanguage('CPP17'), { name: 'C++', ext: 'cpp', highlight: 'cpp' });
  assert.deepEqual(resolveLanguage('PYTH 3'), { name: 'Python3', ext: 'py', highlight: 'python' });
  assert.deepEqual(resolveLanguage('PyPy 3-64'), { name: 'PyPy3', ext: 'py', highlight: 'python' });
  assert.deepEqual(resolveLanguage('Java 21 64bit'), { name: 'Java', ext: 'java', highlight: 'java' });
  assert.deepEqual(resolveLanguage('GNU C11'), { name: 'C', ext: 'c', highlight: 'c' });
  assert.deepEqual(resolveLanguage('Node.js'), { name: 'JavaScript', ext: 'js', highlight: 'javascript' });
  assert.deepEqual(resolveLanguage('typescript'), { name: 'TypeScript', ext: 'ts', highlight: 'typescript' });
  assert.deepEqual(resolveLanguage('mysql'), { name: 'MySQL', ext: 'sql', highlight: 'sql' });
  assert.deepEqual(resolveLanguage(''), { name: 'Unknown', ext: 'txt', highlight: 'text' });
});

test('buildSubmissionPaths builds clean folders for all 7 platforms', () => {
  assert.equal(
    buildSubmissionPaths({
      platform: 'GeeksforGeeks',
      difficulty: 'Medium',
      problemId: '',
      problemSlug: 'kadanes-algorithm',
      language: 'c_cpp',
    }).solutionPath,
    'GeeksforGeeks/Medium/kadanes-algorithm/solution.cpp'
  );
  assert.equal(
    buildSubmissionPaths({
      platform: 'HackerRank',
      difficulty: 'Easy',
      problemId: '',
      problemSlug: 'solve-me-first',
      language: 'python3',
    }).solutionPath,
    'HackerRank/Easy/solve-me-first/solution.py'
  );
  assert.equal(
    buildSubmissionPaths({
      platform: 'CodeChef',
      difficulty: '1400',
      problemId: 'FLOW001',
      problemSlug: 'flow001',
      language: 'CPP17',
    }).solutionPath,
    'CodeChef/1400/FLOW001/solution.cpp'
  );
  assert.equal(
    buildSubmissionPaths({
      platform: 'NeetCode',
      difficulty: 'Medium',
      problemId: '',
      problemSlug: 'group-anagrams',
      language: 'Python',
    }).solutionPath,
    'NeetCode/Medium/group-anagrams/solution.py'
  );
  assert.equal(
    buildSubmissionPaths({
      platform: 'TakeUForward',
      difficulty: 'Easy',
      problemId: '',
      problemSlug: 'largest-element',
      language: 'C++',
    }).solutionPath,
    'TakeUForward/Easy/largest-element/solution.cpp'
  );
});

test('buildSubmissionPaths builds Platform/Difficulty/Problem paths with padded IDs and optional basePath', () => {
  const paths = buildSubmissionPaths({
    platform: 'LeetCode',
    difficulty: 'easy',
    problemId: '1',
    problemSlug: 'two-sum',
    language: 'python3',
  });

  assert.equal(paths.folderPath, 'LeetCode/Easy/0001-two-sum');
  assert.equal(paths.solutionPath, 'LeetCode/Easy/0001-two-sum/solution.py');
  assert.equal(paths.readmePath, 'LeetCode/Easy/0001-two-sum/README.md');

  const prefixed = buildSubmissionPaths(
    {
      platform: 'Codeforces',
      difficulty: '1500',
      problemId: '1950A',
      problemSlug: 'stair-peak-or-neither',
      language: 'cpp',
    },
    '/dsa/practice/'
  );
  assert.equal(prefixed.solutionPath, 'dsa/practice/Codeforces/1500/1950A-stair-peak-or-neither/solution.cpp');
});

test('htmlToMarkdown converts problem HTML into clean Markdown', () => {
  const html =
    '<p>Given an array <code>nums</code>, return <strong>indices</strong> of two numbers.</p>' +
    '<pre><strong>Input:</strong> nums = [2,7,11,15]\n<strong>Output:</strong> [0,1]</pre>' +
    '<ul><li><code>2 &le; nums.length &le; 10<sup>4</sup></code></li></ul>';

  const md = htmlToMarkdown(html);
  assert.match(md, /Given an array `nums`, return \*\*indices\*\* of two numbers\./);
  assert.match(md, /```text\nInput: nums = \[2,7,11,15\]\nOutput: \[0,1\]\n```/);
  assert.match(md, /- `2 <= nums\.length <= 10\^4`/);
});

test('buildProblemReadme includes badges, topics, stats table, and statement', () => {
  const readme = buildProblemReadme({
    platform: 'LeetCode',
    problemId: '1',
    problemTitle: 'Two Sum',
    problemSlug: 'two-sum',
    problemUrl: 'https://leetcode.com/problems/two-sum/',
    difficulty: 'Easy',
    language: 'python3',
    tags: ['Array', 'Hash Table'],
    runtime: '3 ms',
    runtimePercentile: 92.45,
    memory: '17.8 MB',
    memoryPercentile: 81.2,
    descriptionHtml: '<p>Find two numbers that add up to target.</p>',
    timestamp: Date.UTC(2026, 11, 30),
  });

  assert.match(readme, /# \[1\. Two Sum\]\(https:\/\/leetcode\.com\/problems\/two-sum\/\)/);
  assert.match(readme, /`Array` · `Hash Table`/);
  assert.match(readme, /\| Runtime \| 3 ms \| Beats 92\.45% \|/);
  assert.match(readme, /\| Memory \| 17\.8 MB \| Beats 81\.20% \|/);
  assert.match(readme, /Find two numbers that add up to target\./);
  assert.match(readme, /2026-12-30/);
});

test('buildCommitMessage formats title with optional runtime and memory stats', () => {
  const withStats = buildCommitMessage(
    {
      platform: 'LeetCode',
      problemId: '42',
      problemTitle: 'Trapping Rain Water',
      difficulty: 'Hard',
      language: 'cpp',
      runtime: '0 ms',
      runtimePercentile: 100,
      memory: '22.1 MB',
      memoryPercentile: 88.4,
    },
    true
  );
  assert.equal(
    withStats,
    'feat(LeetCode): 0042. Trapping Rain Water [Hard] (C++) - Runtime: 0 ms (100.0%), Memory: 22.1 MB (88.4%)'
  );

  const withoutStats = buildCommitMessage(
    {
      platform: 'LeetCode',
      problemId: '42',
      problemTitle: 'Trapping Rain Water',
      difficulty: 'Hard',
      language: 'cpp',
      runtime: '0 ms',
    },
    false
  );
  assert.equal(withoutStats, 'feat(LeetCode): 0042. Trapping Rain Water [Hard] (C++)');
});

test('buildSubmissionPaths supports options object with difficulty, topic, flat, custom presets, and custom filename', () => {
  assert.ok(FOLDER_PRESETS.difficulty);
  assert.ok(FOLDER_PRESETS.topic);
  assert.ok(FOLDER_PRESETS.flat);
  assert.ok(FOLDER_PRESETS.custom);

  const sub = {
    platform: 'LeetCode',
    difficulty: 'Medium',
    problemId: '49',
    problemSlug: 'group-anagrams',
    tags: ['Hash Table', 'String'],
    language: 'python3',
  };

  const byTopic = buildSubmissionPaths(sub, { folderPreset: 'topic' });
  assert.equal(byTopic.folderPath, 'LeetCode/Hash-Table/0049-group-anagrams');
  assert.equal(byTopic.solutionPath, 'LeetCode/Hash-Table/0049-group-anagrams/solution.py');

  const topicFallback = buildSubmissionPaths({ ...sub, tags: [] }, { folderPreset: 'topic' });
  assert.equal(topicFallback.folderPath, 'LeetCode/General/0049-group-anagrams');

  const flat = buildSubmissionPaths(sub, { basePath: 'dsa', folderPreset: 'flat' });
  assert.equal(flat.folderPath, 'dsa/LeetCode/0049-group-anagrams');

  const custom = buildSubmissionPaths(sub, {
    basePath: '/archive/',
    folderPreset: 'custom',
    folderTemplate: '{lang}/{platform}/{topic}/{id}-{slug}',
    solutionFilename: 'solution-2.py',
  });
  assert.equal(custom.folderPath, 'archive/Python3/LeetCode/Hash-Table/0049-group-anagrams');
  assert.equal(custom.solutionFilename, 'solution-2.py');
  assert.equal(
    custom.solutionPath,
    'archive/Python3/LeetCode/Hash-Table/0049-group-anagrams/solution-2.py'
  );
  assert.equal(
    custom.readmePath,
    'archive/Python3/LeetCode/Hash-Table/0049-group-anagrams/README.md'
  );

  // Traversal in solutionFilename is stripped to basename safely
  const safeFile = buildSubmissionPaths(sub, { solutionFilename: '../../evil.py' });
  assert.equal(safeFile.solutionFilename, 'evil.py');
  assert.equal(safeFile.solutionPath, 'LeetCode/Medium/0049-group-anagrams/evil.py');
});

test('resolveFolderTemplate resolves all tokens and blocks path traversal attacks', () => {
  const sub = {
    platform: 'LeetCode',
    difficulty: 'Hard',
    tags: ['Dynamic Programming'],
    problemId: '42',
    problemSlug: 'trapping-rain-water',
    language: 'cpp',
  };

  assert.equal(
    resolveFolderTemplate('{platform}/{difficulty}/{topic}/{id}/{slug}/{folder}/{lang}', sub),
    'LeetCode/Hard/Dynamic-Programming/0042/trapping-rain-water/0042-trapping-rain-water/C++'
  );

  // Strips .. and . segments across both forward and back slashes
  const sanitized = resolveFolderTemplate('../../../etc/{platform}/.././{folder}\\..\\secret', sub);
  assert.equal(sanitized, 'etc/LeetCode/0042-trapping-rain-water/secret');
  assert.equal(sanitized.includes('..'), false);

  // Sanitizes malicious token values
  const malicious = resolveFolderTemplate('{platform}/{slug}', {
    platform: '../evil',
    problemSlug: '../../passwd',
  });
  assert.equal(malicious.includes('..'), false);
  assert.equal(malicious, 'evil/passwd');

  // Empty or traversal-only template falls back to default preset
  assert.equal(resolveFolderTemplate('../../..', sub), 'LeetCode/Hard/0042-trapping-rain-water');
  assert.equal(resolveFolderTemplate('', sub), 'LeetCode/Hard/0042-trapping-rain-water');
});

test('buildProblemReadme renders optional Approach & Complexity section without em dashes', () => {
  const readme = buildProblemReadme({
    platform: 'LeetCode',
    problemId: '1',
    problemTitle: 'Two Sum',
    problemSlug: 'two-sum',
    problemUrl: 'https://leetcode.com/problems/two-sum/',
    difficulty: 'Easy',
    language: 'python3',
    descriptionHtml: '<p>Find indices.<img src="https://example.com/diagram.png" /></p>',
    approachNotes: {
      timeComplexity: 'O(n)',
      spaceComplexity: '`O(n)`',
      notes: 'Store seen values in a hash map for single-pass lookup.',
    },
    timestamp: Date.UTC(2026, 11, 30),
  });

  assert.match(readme, /## Approach & Complexity/);
  assert.match(readme, /- \*\*Time Complexity:\*\* `O\(n\)`/);
  assert.match(readme, /- \*\*Space Complexity:\*\* `O\(n\)`/);
  assert.match(readme, /Store seen values in a hash map for single-pass lookup\./);
  assert.match(readme, /!\[Problem diagram\]\(https:\/\/example\.com\/diagram\.png\)/);
  assert.equal(readme.includes('\u2014'), false);
  // Approach section appears before Problem Statement
  assert.ok(readme.indexOf('## Approach & Complexity') < readme.indexOf('## Problem Statement'));
});

test('upsertApproachSection inserts, updates in-place, and handles empty README cleanly', () => {
  const baseReadme = buildProblemReadme({
    platform: 'LeetCode',
    problemId: '1',
    problemTitle: 'Two Sum',
    problemSlug: 'two-sum',
    difficulty: 'Easy',
    language: 'python3',
    descriptionHtml: '<p>Return two indices.</p>',
    timestamp: Date.UTC(2026, 11, 30),
  });

  // Insert into README that does not have Approach & Complexity yet
  const inserted = upsertApproachSection(baseReadme, {
    timeComplexity: 'O(n^2)',
    spaceComplexity: 'O(1)',
    notes: 'Nested loop brute force.',
  });
  assert.match(inserted, /## Approach & Complexity/);
  assert.match(inserted, /- \*\*Time Complexity:\*\* `O\(n\^2\)`/);
  assert.match(inserted, /## Problem Statement/);
  assert.ok(inserted.indexOf('## Approach & Complexity') < inserted.indexOf('## Problem Statement'));
  assert.match(inserted, /\*Synced automatically with CodeSync on 2026-12-30\.\*/);

  // Replace existing Approach & Complexity section without duplicating
  const updated = upsertApproachSection(inserted, {
    timeComplexity: 'O(n)',
    spaceComplexity: 'O(n)',
    notes: 'Hash map complement lookup.',
  });
  assert.equal((updated.match(/## Approach & Complexity/g) || []).length, 1);
  assert.match(updated, /- \*\*Time Complexity:\*\* `O\(n\)`/);
  assert.match(updated, /Hash map complement lookup\./);
  assert.equal(updated.includes('Nested loop brute force.'), false);
  assert.match(updated, /## Problem Statement/);
  assert.match(updated, /Return two indices\./);

  // Insert before footer when no Problem Statement exists
  const noDescReadme = buildProblemReadme({
    platform: 'Codeforces',
    problemId: '1950A',
    problemTitle: 'Stair Peak',
    difficulty: '800',
    language: 'cpp',
    timestamp: Date.UTC(2026, 11, 30),
  });
  const withNotesBeforeFooter = upsertApproachSection(noDescReadme, { notes: 'Simple branch check.' });
  assert.ok(
    withNotesBeforeFooter.indexOf('## Approach & Complexity') <
      withNotesBeforeFooter.indexOf('---')
  );

  // Empty README creates standalone Approach & Complexity section
  const fresh = upsertApproachSection('', { timeComplexity: 'O(log n)' });
  assert.equal(fresh, '## Approach & Complexity\n\n- **Time Complexity:** `O(log n)`\n');

  // Empty approachNotes leaves existing README untouched
  assert.equal(upsertApproachSection(baseReadme, {}), baseReadme);
});
