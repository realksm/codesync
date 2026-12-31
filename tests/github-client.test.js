import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createGitHubClient,
  decodeUtf8Base64,
  encodeUtf8Base64,
  GitHubApiError,
} from '../src/background/github-client.js';

function jsonResponse(body, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: {
      get: (k) => headers[k.toLowerCase()] ?? null,
    },
    text: async () => (body === null ? '' : JSON.stringify(body)),
  };
}

test('encodeUtf8Base64 and decodeUtf8Base64 round-trip ASCII, Unicode, and line-wrapped base64', () => {
  const sample = 'def solve(): # O(n) — café ✓\n    return 42\n';
  const encoded = encodeUtf8Base64(sample);
  const wrapped = `${encoded.slice(0, 12)}\n${encoded.slice(12)}\n`;
  assert.equal(decodeUtf8Base64(wrapped), sample);
});

test('getFileContent returns decoded UTF-8 content on 200 and null on 404', async () => {
  const existing = '# My Solutions\nHello ✓\n';
  const mockFetch = async (url) => {
    if (url.includes('/contents/README.md')) {
      return jsonResponse({
        encoding: 'base64',
        content: `${encodeUtf8Base64(existing)}\n`,
      });
    }
    return jsonResponse({ message: 'Not Found' }, 404);
  };

  const client = createGitHubClient('ghp_testtoken123', mockFetch);
  const content = await client.getFileContent({
    owner: 'alice',
    repo: 'dsa',
    branch: 'main',
    path: 'README.md',
  });
  assert.equal(content, existing);

  const missing = await client.getFileContent({
    owner: 'alice',
    repo: 'dsa',
    branch: 'main',
    path: 'MISSING.md',
  });
  assert.equal(missing, null);
});

test('commitFiles performs single atomic commit via Git Data API when branch exists', async () => {
  const calls = [];
  let blobCount = 0;

  const mockFetch = async (url, init = {}) => {
    calls.push({ method: init.method || 'GET', url, body: init.body ? JSON.parse(init.body) : null });

    if (url.endsWith('/git/ref/heads/main')) {
      return jsonResponse({ object: { sha: 'head_sha_1' } });
    }
    if (url.endsWith('/git/commits/head_sha_1')) {
      return jsonResponse({ tree: { sha: 'base_tree_1' } });
    }
    if (url.endsWith('/git/blobs') && init.method === 'POST') {
      blobCount += 1;
      return jsonResponse({ sha: `blob_sha_${blobCount}` }, 201);
    }
    if (url.endsWith('/git/trees') && init.method === 'POST') {
      return jsonResponse({ sha: 'new_tree_sha' }, 201);
    }
    if (url.endsWith('/git/commits') && init.method === 'POST') {
      return jsonResponse({ sha: 'new_commit_sha' }, 201);
    }
    if (url.endsWith('/git/refs/heads/main') && init.method === 'PATCH') {
      return jsonResponse({ object: { sha: 'new_commit_sha' } });
    }
    throw new Error(`Unexpected request: ${init.method || 'GET'} ${url}`);
  };

  const client = createGitHubClient('ghp_testtoken123', mockFetch);
  const result = await client.commitFiles({
    owner: 'alice',
    repo: 'leetcode-solutions',
    branch: 'main',
    message: 'feat(LeetCode): 0001. Two Sum [Easy] (Python3)',
    files: [
      { path: 'LeetCode/Easy/0001-two-sum/solution.py', content: 'print(1)\n' },
      { path: 'LeetCode/Easy/0001-two-sum/README.md', content: '# Two Sum\n' },
    ],
  });

  assert.equal(result.commitSha, 'new_commit_sha');
  assert.equal(result.commitUrl, 'https://github.com/alice/leetcode-solutions/commit/new_commit_sha');
  assert.equal(
    result.solutionUrl,
    'https://github.com/alice/leetcode-solutions/blob/main/LeetCode/Easy/0001-two-sum/solution.py'
  );

  // Tree creation should include both files inline with ZERO POST /git/blobs calls
  assert.equal(blobCount, 0);
  const treeCall = calls.find((c) => c.url.endsWith('/git/trees'));
  assert.equal(treeCall.body.base_tree, 'base_tree_1');
  assert.equal(treeCall.body.tree.length, 2);
  assert.equal(treeCall.body.tree[0].content, 'print(1)\n');
  assert.equal(treeCall.body.tree[1].content, '# Two Sum\n');

  // Single commit created with head_sha_1 parent
  const commitCall = calls.find((c) => c.url.endsWith('/git/commits') && c.method === 'POST');
  assert.deepEqual(commitCall.body.parents, ['head_sha_1']);
});

test('commitFiles falls back cleanly to Contents API on empty repository (409)', async () => {
  const puts = [];
  const mockFetch = async (url, init = {}) => {
    if (url.endsWith('/git/ref/heads/main')) {
      return jsonResponse({ message: 'Git Repository is empty.' }, 409);
    }
    if (url.includes('/contents/') && (init.method || 'GET') === 'GET') {
      return jsonResponse({ message: 'Not Found' }, 404);
    }
    if (url.includes('/contents/') && init.method === 'PUT') {
      puts.push({ url, body: JSON.parse(init.body) });
      return jsonResponse({ commit: { sha: `init_sha_${puts.length}` } }, 201);
    }
    throw new Error(`Unexpected request: ${init.method || 'GET'} ${url}`);
  };

  const client = createGitHubClient('ghp_testtoken123', mockFetch);
  const result = await client.commitFiles({
    owner: 'alice',
    repo: 'empty-repo',
    branch: 'main',
    message: 'Initial commit',
    files: [
      { path: 'LeetCode/Easy/0001-two-sum/solution.py', content: 'x = 1\n' },
      { path: 'LeetCode/Easy/0001-two-sum/README.md', content: '# Two Sum\n' },
    ],
  });

  assert.equal(puts.length, 2);
  assert.equal(result.commitSha, 'init_sha_2');
});

test('verifyToken throws friendly GitHubApiError on 401 unauthorized', async () => {
  const mockFetch = async () => jsonResponse({ message: 'Bad credentials' }, 401);
  const client = createGitHubClient('bad_token', mockFetch);

  await assert.rejects(
    () => client.verifyToken(),
    (err) => err instanceof GitHubApiError && err.status === 401 && /Invalid or expired/i.test(err.message)
  );
});

test('listDirectory returns file names in a folder and [] on 404 or 409', async () => {
  const requestedUrls = [];
  const mockFetch = async (url) => {
    requestedUrls.push(url);
    if (url.includes('/contents/LeetCode/Easy/0001-two-sum')) {
      return jsonResponse([
        { name: 'solution.py', type: 'file' },
        { name: 'solution-2.py', type: 'file' },
        { name: 'README.md', type: 'file' },
        { name: 'notes', type: 'dir' },
      ]);
    }
    if (url.includes('/contents/missing-folder')) {
      return jsonResponse({ message: 'Not Found' }, 404);
    }
    if (url.includes('/contents/empty-repo-folder')) {
      return jsonResponse({ message: 'This repository is empty.' }, 409);
    }
    if (url.includes('/contents/single-file.py')) {
      return jsonResponse({ name: 'single-file.py', type: 'file', encoding: 'base64', content: '' });
    }
    return jsonResponse({ message: 'Server Error' }, 500);
  };

  const client = createGitHubClient('ghp_testtoken123', mockFetch);

  const files = await client.listDirectory({
    owner: 'alice',
    repo: 'dsa',
    branch: 'main',
    path: 'LeetCode/Easy/0001-two-sum',
  });
  assert.deepEqual(files, ['solution.py', 'solution-2.py', 'README.md']);
  assert.ok(requestedUrls[0].endsWith('/repos/alice/dsa/contents/LeetCode/Easy/0001-two-sum?ref=main'));

  assert.deepEqual(
    await client.listDirectory({ owner: 'alice', repo: 'dsa', branch: 'main', path: 'missing-folder' }),
    []
  );
  assert.deepEqual(
    await client.listDirectory({ owner: 'alice', repo: 'dsa', branch: 'main', path: 'empty-repo-folder' }),
    []
  );
  assert.deepEqual(
    await client.listDirectory({ owner: 'alice', repo: 'dsa', branch: 'main', path: 'single-file.py' }),
    []
  );

  await assert.rejects(
    () => client.listDirectory({ owner: 'alice', repo: 'dsa', branch: 'main', path: 'error-folder' }),
    (err) => err instanceof GitHubApiError && err.status === 500
  );
});

test('commitFiles sends cache: no-store and recovers from 422 non-fast-forward using fresh branch HEAD', async () => {
  const seenCaches = [];
  let patchCount = 0;

  const mockFetch = async (url, init = {}) => {
    seenCaches.push(init.cache);

    // Simulate stale git/ref returning head_old even on retry
    if (url.endsWith('/git/ref/heads/main')) {
      return jsonResponse({ object: { sha: 'head_old' } });
    }
    // Authoritative branches endpoint has the fresh HEAD SHA
    if (url.endsWith('/branches/main')) {
      return jsonResponse({ commit: { sha: 'head_fresh' } });
    }
    if (url.endsWith('/git/commits/head_old')) {
      return jsonResponse({ tree: { sha: 'tree_old' } });
    }
    if (url.endsWith('/git/commits/head_fresh')) {
      return jsonResponse({ tree: { sha: 'tree_fresh' } });
    }
    if (url.endsWith('/git/blobs') && init.method === 'POST') {
      return jsonResponse({ sha: 'blob_readme' }, 201);
    }
    if (url.endsWith('/git/trees') && init.method === 'POST') {
      const body = JSON.parse(init.body);
      return jsonResponse({ sha: body.base_tree === 'tree_fresh' ? 'new_tree_fresh' : 'new_tree_old' }, 201);
    }
    if (url.endsWith('/git/commits') && init.method === 'POST') {
      const body = JSON.parse(init.body);
      return jsonResponse({ sha: body.parents[0] === 'head_fresh' ? 'commit_fresh' : 'commit_old' }, 201);
    }
    if (url.endsWith('/git/refs/heads/main') && init.method === 'PATCH') {
      patchCount += 1;
      const body = JSON.parse(init.body);
      if (body.sha === 'commit_old') {
        return jsonResponse({ message: 'Update is not a fast forward' }, 422);
      }
      return jsonResponse({ object: { sha: body.sha } });
    }
    throw new Error(`Unexpected request: ${init.method || 'GET'} ${url}`);
  };

  const client = createGitHubClient('ghp_testtoken123', mockFetch);
  const result = await client.commitFiles({
    owner: 'alice',
    repo: 'dsa',
    branch: 'main',
    message: 'docs: update approach notes',
    files: [{ path: 'LeetCode/Easy/0001-two-sum/README.md', content: '# Notes\n' }],
  });

  assert.equal(patchCount, 2);
  assert.equal(result.commitSha, 'commit_fresh');
  assert.ok(seenCaches.every((c) => c === 'no-store'), 'All GitHub API requests must bypass browser HTTP cache');
});

test('listRepositories filters out read-only public repos when fine-grained PAT is scoped to one repo', async () => {
  const mockFetch = async (url) => {
    assert.ok(url.includes('/user/repos'));
    return jsonResponse([
      {
        id: 1,
        full_name: 'realksm/codesync',
        owner: { login: 'realksm' },
        name: 'codesync',
        private: false,
        default_branch: 'main',
        permissions: { admin: false, maintain: false, push: false, triage: false, pull: true },
      },
      {
        id: 2,
        full_name: 'realksm/LeetCode',
        owner: { login: 'realksm' },
        name: 'LeetCode',
        private: true,
        default_branch: 'main',
        permissions: { admin: false, maintain: false, push: true, triage: false, pull: true },
      },
      {
        id: 3,
        full_name: 'realksm/opspilot',
        owner: { login: 'realksm' },
        name: 'opspilot',
        private: false,
        default_branch: 'main',
        permissions: { admin: false, maintain: false, push: false, triage: false, pull: true },
      },
    ]);
  };

  const client = createGitHubClient('github_pat_scoped_123', mockFetch);
  const { repos } = await client.listRepositories();

  assert.equal(repos.length, 1);
  assert.equal(repos[0].fullName, 'realksm/LeetCode');
  assert.equal(repos[0].canPush, true);
});

function scopedTokenFetch(repos, probeResponse) {
  const probes = [];
  const fetchImpl = async (url, options = {}) => {
    if (url.includes('/user/repos')) {
      return jsonResponse(
        repos.map((r, i) => ({
          id: i + 1,
          full_name: `me/${r.name}`,
          owner: { login: 'me' },
          default_branch: 'main',
          // GitHub reports the user's own role here, not what the token was granted.
          permissions: { admin: true, push: true, pull: true },
          ...r,
        }))
      );
    }
    assert.equal(options.method, 'POST');
    assert.equal(JSON.parse(options.body).sha, '0'.repeat(40));
    const name = url.match(/\/repos\/me\/([^/]+)\/git\/refs$/)[1];
    probes.push(name);
    const [status, message] = probeResponse(name);
    return jsonResponse({ message }, status);
  };
  return { fetchImpl, probes };
}

const DENIED = [403, 'Resource not accessible by personal access token'];
const GRANTED = [422, 'Object does not exist'];
const names = (repos) => repos.map((r) => r.name);

for (const [label, isPrivate, response] of [
  ['public', false, GRANTED],
  ['private', true, GRANTED],
  ['empty', false, [409, 'Git Repository is empty.']],
]) {
  test(`listRepositories detects the sole ${label} repo a fine-grained PAT can write to`, async () => {
    const { fetchImpl } = scopedTokenFetch(
      [{ name: 'a', private: false }, { name: 'target', private: isPrivate }, { name: 'b', private: false }],
      (name) => (name === 'target' ? response : DENIED)
    );
    const { repos, writeAccess } = await createGitHubClient('github_pat_x', fetchImpl).listRepositories({ detectSoleRepo: true });
    assert.deepEqual(names(repos), ['target']);
    assert.equal(writeAccess, 'sole');
  });
}

test('listRepositories keeps the full list when sole access is not established', async () => {
  const list = [{ name: 'a' }, { name: 'b' }, { name: 'c' }];
  const cases = [
    ['multiple', (name) => (name === 'c' ? DENIED : GRANTED)],
    ['none', () => DENIED],
    ['unknown', (name) => (name === 'a' ? GRANTED : [403, 'You have exceeded a secondary rate limit'])],
  ];
  for (const [expected, respond] of cases) {
    const { fetchImpl } = scopedTokenFetch(list, respond);
    const { repos, writeAccess } = await createGitHubClient('github_pat_x', fetchImpl).listRepositories({ detectSoleRepo: true });
    assert.deepEqual(names(repos), ['a', 'b', 'c']);
    assert.equal(writeAccess, expected);
  }
});

test('listRepositories does not check write access for classic tokens or unless asked', async () => {
  const { fetchImpl, probes } = scopedTokenFetch([{ name: 'a' }, { name: 'b' }], () => GRANTED);
  await createGitHubClient('ghp_x', fetchImpl).listRepositories({ detectSoleRepo: true });
  await createGitHubClient('github_pat_x', fetchImpl).listRepositories();
  assert.deepEqual(probes, []);
});

test('commitFiles forwards optional author timestamp to Git Data API commit payload', async () => {
  let capturedCommitBody = null;
  const mockFetch = async (url, init = {}) => {
    if (url.endsWith('/git/ref/heads/main')) return jsonResponse({ object: { sha: 'head_1' } });
    if (url.endsWith('/git/commits/head_1')) return jsonResponse({ tree: { sha: 'tree_1' } });
    if (url.endsWith('/git/blobs') && init.method === 'POST') return jsonResponse({ sha: 'blob_1' }, 201);
    if (url.endsWith('/git/trees') && init.method === 'POST') return jsonResponse({ sha: 'tree_2' }, 201);
    if (url.endsWith('/git/commits') && init.method === 'POST') {
      capturedCommitBody = JSON.parse(init.body);
      return jsonResponse({ sha: 'commit_2' }, 201);
    }
    if (url.endsWith('/git/refs/heads/main') && init.method === 'PATCH') {
      return jsonResponse({ object: { sha: 'commit_2' } });
    }
    throw new Error(`Unexpected request: ${init.method || 'GET'} ${url}`);
  };

  const client = createGitHubClient('ghp_test', mockFetch);
  await client.commitFiles({
    owner: 'alice',
    repo: 'dsa',
    branch: 'main',
    message: 'feat(LeetCode): Two Sum',
    files: [{ path: 'LeetCode/Easy/0001-two-sum/solution.py', content: 'x=1\n' }],
    author: {
      name: 'alice',
      email: 'alice@users.noreply.github.com',
      date: '2025-06-15T12:00:00.000Z',
    },
  });

  assert.deepEqual(capturedCommitBody.author, {
    name: 'alice',
    email: 'alice@users.noreply.github.com',
    date: '2025-06-15T12:00:00.000Z',
  });
});

test('request classifies 403 secondary rate limits accurately with retryAfterSeconds instead of Permission denied', async () => {
  const mockFetch = async () =>
    jsonResponse(
      { message: 'You have exceeded a secondary rate limit. Please wait a few minutes before you try again.' },
      403,
      { 'x-ratelimit-remaining': '4950', 'retry-after': '45' }
    );

  const client = createGitHubClient('ghp_test', mockFetch);
  await assert.rejects(
    () => client.verifyToken(),
    (err) => {
      assert.ok(err instanceof GitHubApiError);
      assert.equal(err.status, 403);
      assert.equal(err.isRateLimit, true);
      assert.equal(err.retryAfterSeconds, 45);
      assert.equal(err.retryAfterMs, 45000);
      assert.match(err.message, /secondary rate limit/i);
      assert.doesNotMatch(err.message, /Permission denied/i);
      return true;
    }
  );
});
