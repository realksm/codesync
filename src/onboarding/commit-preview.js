/**
 * Live Git Commit Terminal Preview renderer and platform sample metadata for Onboarding.
 */

import { buildCommitMessage, buildSubmissionPaths } from '../shared/formatter.js';

export const ACTIVE_PLATFORM_IDS = [
  'leetcode',
  'geeksforgeeks',
  'codeforces',
  'hackerrank',
  'codechef',
  'neetcode',
  'takeuforward',
  'atcoder',
  'cses',
  'code360',
];

export const VALID_FOLDER_PRESETS = new Set(['difficulty', 'topic', 'flat', 'custom']);

export const PLATFORM_SAMPLES = {
  LeetCode: {
    platform: 'LeetCode',
    problemId: '1',
    problemTitle: 'Two Sum',
    problemSlug: 'two-sum',
    difficulty: 'Easy',
    tags: ['Array', 'Hash Table'],
    language: 'python3',
    runtime: '3 ms',
    runtimePercentile: 92.4,
    memory: '17.8 MB',
    memoryPercentile: 81.2,
  },
  GeeksforGeeks: {
    platform: 'GeeksforGeeks',
    problemId: '',
    problemTitle: "Kadane's Algorithm",
    problemSlug: 'kadanes-algorithm',
    difficulty: 'Medium',
    tags: ['Dynamic Programming', 'Arrays'],
    language: 'cpp',
    runtime: '0.14 s',
    memory: '4.2 MB',
  },
  Codeforces: {
    platform: 'Codeforces',
    problemId: '1950A',
    problemTitle: 'Stair, Peak, or Neither?',
    problemSlug: 'stair-peak-or-neither',
    difficulty: '800',
    tags: ['Implementation', 'Math'],
    language: 'GNU G++20',
    runtime: '31 ms',
    memory: '100 KB',
  },
  HackerRank: {
    platform: 'HackerRank',
    problemId: '',
    problemTitle: 'Solve Me First',
    problemSlug: 'solve-me-first',
    difficulty: 'Easy',
    tags: ['Warmup'],
    language: 'python3',
  },
  CodeChef: {
    platform: 'CodeChef',
    problemId: 'FLOW001',
    problemTitle: 'Add Two Numbers',
    problemSlug: 'add-two-numbers',
    difficulty: '1000',
    tags: ['Basic Math'],
    language: 'CPP17',
    runtime: '0.01 s',
  },
  NeetCode: {
    platform: 'NeetCode',
    problemId: '',
    problemTitle: 'Group Anagrams',
    problemSlug: 'group-anagrams',
    difficulty: 'Medium',
    tags: ['Arrays-and-Hashing'],
    language: 'python3',
  },
  TakeUForward: {
    platform: 'TakeUForward',
    problemId: '',
    problemTitle: 'Largest Element in an Array',
    problemSlug: 'largest-element',
    difficulty: 'Easy',
    tags: ['Arrays'],
    language: 'cpp',
  },
  AtCoder: {
    platform: 'AtCoder',
    problemId: 'dp_a',
    problemTitle: 'Frog 1',
    problemSlug: 'frog-1',
    difficulty: '100',
    tags: ['Dynamic Programming'],
    language: 'C++ 20 (gcc 12.2)',
    runtime: '12 ms',
    memory: '4096 KB',
  },
  CSES: {
    platform: 'CSES',
    problemId: '1068',
    problemTitle: 'Weird Algorithm',
    problemSlug: 'weird-algorithm',
    difficulty: 'Introductory',
    tags: ['Introductory Problems'],
    language: 'C++20',
    runtime: '0.01 s',
  },
  Code360: {
    platform: 'Code360',
    problemId: '1115773',
    problemTitle: 'Allocate Books',
    problemSlug: 'allocate-books',
    difficulty: 'Moderate',
    tags: ['Binary Search'],
    language: 'cpp',
  },
};

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderCommitPreview({ state, els }) {
  const sample = PLATFORM_SAMPLES[state.previewPlatform] || PLATFORM_SAMPLES.LeetCode;
  const platformKey = String(state.previewPlatform || 'LeetCode').toLowerCase();
  const route = state.platformRoutes?.[platformKey] || null;
  const basePath =
    route && route.basePath !== '' ? route.basePath : els.basepathInput.value.trim();
  const folderPreset = state.folderPreset || 'difficulty';
  const folderTemplate = els.folderTemplateInput ? els.folderTemplateInput.value.trim() : '';
  const includeReadme = els.prefIncludeReadme.checked;
  const updateRootReadme = els.prefRootReadme ? els.prefRootReadme.checked : true;
  const keepMultiple = els.prefKeepMultiple ? els.prefKeepMultiple.checked : false;
  const includeStats = els.prefStatsCommit.checked;

  const paths = buildSubmissionPaths(sample, {
    basePath,
    folderPreset,
    folderTemplate,
  });
  const parts = paths.folderPath.split('/').filter(Boolean);
  const effectiveOwner = route?.owner && route?.repo ? route.owner : state.selectedOwner;
  const effectiveRepo = route?.owner && route?.repo ? route.repo : state.selectedRepo;
  const repoLabel =
    effectiveOwner && effectiveRepo
      ? `${effectiveOwner}/${effectiveRepo}`
      : 'your-username/your-repo';

  const defaultBranch = els.branchInput.value.trim() || 'main';
  const branchName = route?.branch || defaultBranch;
  if (els.previewBranchPill) {
    els.previewBranchPill.textContent = branchName;
  }
  if (els.folderPathPreview) {
    els.folderPathPreview.textContent = paths.solutionPath;
  }

  const lines = [`<span class="tree-accent">${escapeHtml(repoLabel)}</span>`];
  if (updateRootReadme) {
    lines.push(
      '<span class="tree-muted">├─</span> <span class="tree-add">~</span> <span class="tree-file">README.md</span> <span class="tree-muted">(index)</span>'
    );
  }
  parts.forEach((seg, idx) => {
    const indent = '  '.repeat(idx);
    lines.push(`${indent}<span class="tree-muted">└─</span> ${escapeHtml(seg)}/`);
  });
  const fileIndent = '  '.repeat(parts.length);
  lines.push(
    `${fileIndent}<span class="tree-add">+</span> <span class="tree-file">${escapeHtml(paths.solutionFilename)}</span>`
  );
  if (keepMultiple) {
    const ext = paths.languageInfo?.ext || 'py';
    lines.push(
      `${fileIndent}<span class="tree-muted">+ solution-2.${escapeHtml(ext)} (next approach)</span>`
    );
  }
  if (includeReadme) {
    lines.push(`${fileIndent}<span class="tree-add">+</span> <span class="tree-file">README.md</span>`);
  }

  els.previewTree.innerHTML = lines.join('\n');
  els.commitPreview.textContent = buildCommitMessage(sample, includeStats);

  if (state.selectedOwner && state.selectedRepo) {
    els.selectedRepoSummary.textContent = `Target: ${state.selectedOwner}/${state.selectedRepo} (${defaultBranch})`;
  } else {
    els.selectedRepoSummary.textContent = 'Select or create a repository before saving.';
  }
}
