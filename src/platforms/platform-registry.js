/**
 * Extensible platform registry defining supported coding platforms
 * and the normalized submission payload contract.
 */

export const PLATFORMS = {
  leetcode: {
    id: 'leetcode',
    name: 'LeetCode',
    shortName: 'LeetCode',
    hostPatterns: ['https://leetcode.com/*'],
    status: 'active',
    color: '#ffa116',
  },
  geeksforgeeks: {
    id: 'geeksforgeeks',
    name: 'GeeksforGeeks',
    shortName: 'GFG',
    hostPatterns: [
      'https://www.geeksforgeeks.org/problems/*',
      'https://practice.geeksforgeeks.org/problems/*',
    ],
    status: 'active',
    color: '#2f8d46',
  },
  codeforces: {
    id: 'codeforces',
    name: 'Codeforces',
    shortName: 'Codeforces',
    hostPatterns: ['https://codeforces.com/*'],
    status: 'active',
    color: '#1f8acb',
  },
  hackerrank: {
    id: 'hackerrank',
    name: 'HackerRank',
    shortName: 'HackerRank',
    hostPatterns: ['https://www.hackerrank.com/*'],
    status: 'active',
    color: '#00ea64',
  },
  codechef: {
    id: 'codechef',
    name: 'CodeChef',
    shortName: 'CodeChef',
    hostPatterns: ['https://www.codechef.com/*'],
    status: 'active',
    color: '#b58863',
  },
  neetcode: {
    id: 'neetcode',
    name: 'NeetCode',
    shortName: 'NeetCode',
    hostPatterns: ['https://neetcode.io/*'],
    status: 'active',
    color: '#38bdf8',
  },
  takeuforward: {
    id: 'takeuforward',
    name: 'TakeUForward',
    shortName: 'TUF',
    hostPatterns: [
      'https://takeuforward.org/*',
      'https://www.takeuforward.org/*',
      'https://tuf.plus/*',
    ],
    status: 'active',
    color: '#ef4444',
  },
  atcoder: {
    id: 'atcoder',
    name: 'AtCoder',
    shortName: 'AtCoder',
    hostPatterns: ['https://atcoder.jp/*'],
    status: 'active',
    color: '#222222',
  },
  cses: {
    id: 'cses',
    name: 'CSES',
    shortName: 'CSES',
    hostPatterns: ['https://cses.fi/*'],
    status: 'active',
    color: '#3b82f6',
  },
  code360: {
    id: 'code360',
    name: 'Code360',
    shortName: 'Code360',
    hostPatterns: [
      'https://www.naukri.com/code360/*',
      'https://naukri.com/code360/*',
      'https://www.codingninjas.com/studio/*',
    ],
    status: 'active',
    color: '#f97316',
  },
};

/**
 * Validates and normalizes an incoming submission object from any platform adapter.
 *
 * @param {object} raw
 */
export function normalizeSubmission(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Submission payload is empty.');
  }

  return {
    platform: String(raw.platform || 'LeetCode').trim(),
    submissionId: raw.submissionId ? String(raw.submissionId).trim() : '',
    problemId: raw.problemId != null ? String(raw.problemId).trim() : '',
    problemTitle: String(raw.problemTitle || raw.problemSlug || 'Untitled Problem').trim(),
    problemSlug: String(raw.problemSlug || '').trim(),
    problemUrl: String(raw.problemUrl || '').trim(),
    difficulty: String(raw.difficulty || 'Unrated').trim(),
    tags: Array.isArray(raw.tags) ? raw.tags.map((t) => String(t).trim()).filter(Boolean) : [],
    language: String(raw.language || 'text').trim(),
    code: typeof raw.code === 'string' ? raw.code : '',
    descriptionHtml: typeof raw.descriptionHtml === 'string' ? raw.descriptionHtml : '',
    status: String(raw.status || 'Accepted').trim(),
    runtime: raw.runtime ? String(raw.runtime).trim() : '',
    runtimePercentile:
      typeof raw.runtimePercentile === 'number' && Number.isFinite(raw.runtimePercentile)
        ? raw.runtimePercentile
        : null,
    memory: raw.memory ? String(raw.memory).trim() : '',
    memoryPercentile:
      typeof raw.memoryPercentile === 'number' && Number.isFinite(raw.memoryPercentile)
        ? raw.memoryPercentile
        : null,
    isManual: Boolean(raw.isManual),
    timestamp: typeof raw.timestamp === 'number' ? raw.timestamp : Date.now(),
  };
}
