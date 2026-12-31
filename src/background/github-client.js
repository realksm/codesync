/**
 * GitHub REST & Git Data API client.
 * Supports token verification, repo/branch discovery, repo creation,
 * and atomic multi-file commits (with automatic empty-repo fallback).
 */

const GITHUB_API_BASE = 'https://api.github.com';
const REPOS_PER_PAGE = 100;
const ACCESS_PROBE_BATCH_SIZE = 10;

export class GitHubApiError extends Error {
  /**
   * @param {string} message
   * @param {number} status
   * @param {object} [details]
   */
  constructor(message, status, details = null) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
    this.details = details;
  }
}

/**
 * Safely encodes a UTF-8 string to base64 in both browser/service-worker and Node.js.
 *
 * @param {string} str
 * @returns {string}
 */
export function encodeUtf8Base64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Safely decodes a GitHub API base64 payload (which may include newlines) back to UTF-8.
 *
 * @param {string} b64
 * @returns {string}
 */
export function decodeUtf8Base64(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  if (!clean) return '';
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Encodes a repo file path while keeping "/" separators intact.
 *
 * @param {string} filePath
 * @returns {string}
 */
export function encodeGitHubPath(filePath) {
  return filePath
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

/**
 * Creates a GitHub API client bound to a token (and optional custom fetch for testing).
 *
 * @param {string} token
 * @param {typeof fetch} [fetchImpl]
 */
export function createGitHubClient(token, fetchImpl = globalThis.fetch) {
  if (!token || !token.trim()) {
    throw new GitHubApiError('GitHub Personal Access Token is missing.', 401);
  }

  const cleanToken = token.trim();

  async function request(endpoint, options = {}) {
    const url = endpoint.startsWith('http') ? endpoint : `${GITHUB_API_BASE}${endpoint}`;
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${cleanToken}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    };

    let response;
    try {
      response = await fetchImpl(url, {
        cache: 'no-store',
        ...options,
        headers,
      });
    } catch (networkErr) {
      throw new GitHubApiError(
        `Network error reaching GitHub: ${networkErr?.message || 'Check your internet connection.'}`,
        0
      );
    }

    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { message: text };
      }
    }

    if (!response.ok) {
      const apiMsg = data?.message || response.statusText || 'GitHub API error';
      if (response.status === 401) {
        throw new GitHubApiError('Invalid or expired GitHub token. Please update your token in Settings.', 401, data);
      }
      if (response.status === 403 || response.status === 429) {
        const remaining = response.headers?.get?.('x-ratelimit-remaining');
        const retryAfterRaw = response.headers?.get?.('retry-after');
        const resetRaw = response.headers?.get?.('x-ratelimit-reset');
        const parsedRetryAfter = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : NaN;
        const resetDeltaSec =
          remaining === '0' && resetRaw
            ? Math.max(1, Number.parseInt(resetRaw, 10) - Math.floor(Date.now() / 1000))
            : NaN;
        const retryAfterSeconds =
          Number.isFinite(parsedRetryAfter) && parsedRetryAfter > 0
            ? parsedRetryAfter
            : Number.isFinite(resetDeltaSec) && resetDeltaSec > 0
              ? resetDeltaSec
              : null;
        const isSecondary = /secondary rate limit|abuse/i.test(apiMsg);
        const isRateLimit =
          response.status === 429 ||
          remaining === '0' ||
          Boolean(retryAfterSeconds) ||
          isSecondary ||
          /rate limit/i.test(apiMsg);

        if (isRateLimit) {
          const waitHint = retryAfterSeconds
            ? ` Wait ${retryAfterSeconds}s and try again.`
            : ' Please wait a minute and try again.';
          const rateMsg = isSecondary
            ? `GitHub secondary rate limit reached.${waitHint}`
            : `GitHub API rate limit exceeded.${waitHint}`;
          const rateErr = new GitHubApiError(rateMsg, response.status, data);
          rateErr.isRateLimit = true;
          if (retryAfterSeconds) {
            rateErr.retryAfterSeconds = retryAfterSeconds;
            rateErr.retryAfterMs = retryAfterSeconds * 1000;
          }
          throw rateErr;
        }

        throw new GitHubApiError(
          `Permission denied (${apiMsg}). Ensure your token has Contents read/write access (or classic "repo" scope).`,
          403,
          data
        );
      }
      throw new GitHubApiError(apiMsg, response.status, data);
    }

    return {
      data,
      headers: response.headers,
      status: response.status,
    };
  }

  /**
   * Validates token and returns authenticated user profile.
   */
  async function verifyToken() {
    const { data, headers } = await request('/user');
    const scopesHeader = headers?.get?.('x-oauth-scopes') || '';
    return {
      login: data.login,
      name: data.name || data.login,
      avatarUrl: data.avatar_url || '',
      htmlUrl: data.html_url || `https://github.com/${data.login}`,
      tokenType: cleanToken.startsWith('github_pat_')
        ? 'fine-grained'
        : cleanToken.startsWith('gho_')
          ? 'oauth'
          : 'classic',
      scopes: scopesHeader
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    };
  }

  /**
   * Lists repositories accessible to the authenticated user (most recently updated first).
   * For fine-grained PATs, GitHub also includes the user's public repos that were never granted
   * to the token, and `permissions` may describe the user's role rather than the token's access.
   * With `detectSoleRepo`, write access is checked per repo, and if the token can write to
   * exactly one repo (public or private) only that repo is returned.
   *
   * `writeAccess` is the outcome of that check: 'sole', 'multiple', 'none', 'unknown'
   * (inconclusive), or 'unchecked'.
   *
   * @param {{ detectSoleRepo?: boolean }} [options]
   * @returns {Promise<{ repos: object[], writeAccess: string }>}
   */
  async function listRepositories({ detectSoleRepo = false } = {}) {
    const { data } = await request(
      `/user/repos?sort=updated&direction=desc&per_page=${REPOS_PER_PAGE}&affiliation=owner,collaborator,organization_member`
    );
    const mapped = (Array.isArray(data) ? data : []).map((repo) => {
      const hasPermissionsObj = repo && typeof repo.permissions === 'object' && repo.permissions !== null;
      const canPush = hasPermissionsObj
        ? Boolean(repo.permissions.push || repo.permissions.admin || repo.permissions.maintain)
        : true;
      return {
        id: repo.id,
        fullName: repo.full_name,
        owner: repo.owner?.login || '',
        name: repo.name,
        private: Boolean(repo.private),
        defaultBranch: repo.default_branch || 'main',
        description: repo.description || '',
        htmlUrl: repo.html_url,
        updatedAt: repo.updated_at,
        canPush,
        archived: Boolean(repo.archived),
      };
    });

    const writable = mapped.filter((repo) => repo.canPush);
    const repos = writable.length > 0 ? writable : mapped;

    // A full page may hide further repos, so "exactly one" could not be established.
    const isCompleteList = mapped.length < REPOS_PER_PAGE;
    if (detectSoleRepo && isCompleteList && repos.length > 1 && cleanToken.startsWith('github_pat_')) {
      const { status, repo } = await checkWriteAccess(repos.filter((r) => !r.archived));
      return { repos: status === 'sole' ? [repo] : repos, writeAccess: status };
    }
    return { repos, writeAccess: 'unchecked' };
  }

  /**
   * Checks whether the token itself can write to a repo, without changing anything: it asks
   * GitHub to create a ref at an all-zero commit SHA, which can never succeed. A token with
   * write access gets a validation error (422, or 409 for an empty repo); one without gets 403/404.
   *
   * @returns {Promise<boolean|null>} `null` when the answer is inconclusive (rate limit, network…).
   */
  async function canTokenWrite({ owner, name }) {
    try {
      await request(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/git/refs`, {
        method: 'POST',
        body: JSON.stringify({ ref: 'refs/heads/codesync-access-check', sha: '0'.repeat(40) }),
      });
      return true;
    } catch (err) {
      if (!(err instanceof GitHubApiError)) throw err;
      if (err.status === 422 || err.status === 409) return true;
      if (err.status === 404) return false;
      if (err.status === 403) {
        return /rate limit|abuse/i.test(`${err.message} ${err.details?.message || ''}`) ? null : false;
      }
      return null;
    }
  }

  /**
   * Finds out whether the token can write to one repo, several, or none.
   * Stops as soon as the answer is known or a check is inconclusive.
   */
  async function checkWriteAccess(repos) {
    let soleRepo = null;
    for (let i = 0; i < repos.length; i += ACCESS_PROBE_BATCH_SIZE) {
      const batch = repos.slice(i, i + ACCESS_PROBE_BATCH_SIZE);
      const results = await Promise.all(batch.map(canTokenWrite));
      if (results.includes(null)) return { status: 'unknown' };
      for (const [idx, writable] of results.entries()) {
        if (!writable) continue;
        if (soleRepo) return { status: 'multiple' };
        soleRepo = batch[idx];
      }
    }
    return soleRepo ? { status: 'sole', repo: soleRepo } : { status: 'none' };
  }

  /**
   * Lists branches for a given repository.
   *
   * @param {string} owner
   * @param {string} repo
   */
  async function listBranches(owner, repo) {
    try {
      const { data } = await request(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=100`
      );
      return (Array.isArray(data) ? data : []).map((b) => b.name);
    } catch (err) {
      if (err instanceof GitHubApiError && (err.status === 404 || err.status === 409)) {
        return [];
      }
      throw err;
    }
  }

  /**
   * Creates a new GitHub repository initialized with a README.
   *
   * @param {{ name: string, description?: string, isPrivate?: boolean }} params
   */
  async function createRepository({ name, description = '', isPrivate = true }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      throw new GitHubApiError('Repository name is required.', 422);
    }

    const { data } = await request('/user/repos', {
      method: 'POST',
      body: JSON.stringify({
        name: cleanName,
        description: description || 'Coding platform solutions synced automatically by CodeSync',
        private: Boolean(isPrivate),
        auto_init: true,
      }),
    });

    return {
      id: data.id,
      fullName: data.full_name,
      owner: data.owner?.login || '',
      name: data.name,
      private: Boolean(data.private),
      defaultBranch: data.default_branch || 'main',
      description: data.description || '',
      htmlUrl: data.html_url,
    };
  }

  /**
   * Fallback file push via Contents API (used when the repository is completely empty
   * and has no Git refs/commits yet).
   */
  async function pushViaContentsApi({ owner, repo, branch, files, message, author }) {
    let lastCommitSha = '';
    const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const validAuthor =
      author && author.name && author.email
        ? {
            name: String(author.name),
            email: String(author.email),
            ...(author.date ? { date: String(author.date) } : {}),
          }
        : null;

    for (const file of files) {
      const encodedPath = encodeGitHubPath(file.path);
      let existingSha;

      try {
        const existing = await request(
          `${repoPath}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`
        );
        existingSha = existing.data?.sha;
      } catch (err) {
        if (!(err instanceof GitHubApiError && (err.status === 404 || err.status === 409))) {
          throw err;
        }
      }

      const payload = {
        message,
        content: encodeUtf8Base64(file.content),
        branch,
        ...(existingSha ? { sha: existingSha } : {}),
        ...(validAuthor ? { author: validAuthor } : {}),
      };

      const { data } = await request(`${repoPath}/contents/${encodedPath}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      lastCommitSha = data?.commit?.sha || lastCommitSha;
    }

    const firstFile = files[0]?.path || '';
    return {
      commitSha: lastCommitSha,
      commitUrl: lastCommitSha
        ? `https://github.com/${owner}/${repo}/commit/${lastCommitSha}`
        : `https://github.com/${owner}/${repo}`,
      solutionUrl: firstFile
        ? `https://github.com/${owner}/${repo}/blob/${encodeURIComponent(branch)}/${encodeGitHubPath(firstFile)}`
        : `https://github.com/${owner}/${repo}`,
    };
  }

  /**
   * Commits one or more files in a single atomic commit using the Git Data API.
   * Automatically handles empty repositories via the Contents API fallback,
   * and retries once on non-fast-forward conflicts.
   *
   * @param {{
   *   owner: string,
   *   repo: string,
   *   branch: string,
   *   files: Array<{ path: string, content: string }>,
   *   message: string
   * }} params
   */
  async function commitFiles({ owner, repo, branch, files, message, author = null }) {
    if (!owner || !repo || !branch) {
      throw new GitHubApiError('Repository owner, name, and branch are required.', 400);
    }
    if (!Array.isArray(files) || files.length === 0) {
      throw new GitHubApiError('At least one file is required to commit.', 400);
    }

    const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const encodedBranch = encodeURIComponent(branch);
    const validAuthor =
      author && author.name && author.email && author.date
        ? {
            name: String(author.name),
            email: String(author.email),
            date: String(author.date),
          }
        : null;

    const attemptAtomicCommit = async (staleHeadSha = null) => {
      // 1. Resolve branch HEAD ref
      let headSha;
      try {
        const refRes = await request(`${repoPath}/git/ref/heads/${encodedBranch}`);
        headSha = refRes.data?.object?.sha;
      } catch (err) {
        if (err instanceof GitHubApiError && (err.status === 409 || err.status === 404)) {
          // Empty repository or uninitialized branch -> initialize cleanly via Contents API
          return pushViaContentsApi({ owner, repo, branch, files, message, author: validAuthor });
        }
        throw err;
      }

      // If a previous attempt failed with 422 and git/ref still returned the same SHA,
      // query the branches endpoint directly for the authoritative HEAD commit SHA.
      if (staleHeadSha && headSha === staleHeadSha) {
        try {
          const branchRes = await request(`${repoPath}/branches/${encodedBranch}`);
          const authoritativeSha = branchRes.data?.commit?.sha;
          if (authoritativeSha) {
            headSha = authoritativeSha;
          }
        } catch {
          // Ignore and proceed with headSha
        }
      }

      if (!headSha) {
        return pushViaContentsApi({ owner, repo, branch, files, message, author: validAuthor });
      }

      // 2. Get base tree SHA from HEAD commit
      const commitRes = await request(`${repoPath}/git/commits/${headSha}`);
      const baseTreeSha = commitRes.data?.tree?.sha;

      // 3. Build tree entries with inline UTF-8 content (avoids concurrent POST /git/blobs bursts)
      const treeItems = files.map((file) => ({
        path: file.path,
        mode: '100644',
        type: 'blob',
        content: file.content,
      }));

      // 4. Create new tree layered onto base_tree
      const treeRes = await request(`${repoPath}/git/trees`, {
        method: 'POST',
        body: JSON.stringify({
          base_tree: baseTreeSha,
          tree: treeItems,
        }),
      });

      // 5. Create new commit
      const commitPayload = {
        message,
        tree: treeRes.data.sha,
        parents: [headSha],
        ...(validAuthor ? { author: validAuthor } : {}),
      };
      const newCommitRes = await request(`${repoPath}/git/commits`, {
        method: 'POST',
        body: JSON.stringify(commitPayload),
      });
      const newCommitSha = newCommitRes.data.sha;

      // 6. Fast-forward branch ref to new commit
      try {
        await request(`${repoPath}/git/refs/heads/${encodedBranch}`, {
          method: 'PATCH',
          body: JSON.stringify({
            sha: newCommitSha,
            force: false,
          }),
        });
      } catch (err) {
        if (err instanceof GitHubApiError && err.status === 422) {
          err.failedHeadSha = headSha;
        }
        throw err;
      }

      const primaryFile = files[0].path;
      return {
        commitSha: newCommitSha,
        commitUrl: `https://github.com/${owner}/${repo}/commit/${newCommitSha}`,
        solutionUrl: `https://github.com/${owner}/${repo}/blob/${encodedBranch}/${encodeGitHubPath(primaryFile)}`,
      };
    };

    let lastFailedHeadSha = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await attemptAtomicCommit(lastFailedHeadSha);
      } catch (err) {
        if (err instanceof GitHubApiError && err.status === 422) {
          lastFailedHeadSha = err.failedHeadSha || lastFailedHeadSha;
          if (attempt < 2) {
            continue;
          }
          // Final fallback: Contents API lets GitHub resolve the branch HEAD server-side.
          return pushViaContentsApi({ owner, repo, branch, files, message, author: validAuthor });
        }
        throw err;
      }
    }
  }

  /**
   * Reads a UTF-8 text file from a repository branch. Returns `null` if the file
   * does not exist yet or the repository is empty.
   *
   * @param {{ owner: string, repo: string, branch: string, path: string }} params
   * @returns {Promise<string|null>}
   */
  async function getFileContent({ owner, repo, branch, path }) {
    if (!owner || !repo || !path) return null;
    const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const encodedPath = encodeGitHubPath(path);
    const refQuery = branch ? `?ref=${encodeURIComponent(branch)}` : '';

    try {
      const { data } = await request(`${repoPath}/contents/${encodedPath}${refQuery}`);
      if (data && typeof data.content === 'string' && data.encoding === 'base64') {
        return decodeUtf8Base64(data.content);
      }
      return null;
    } catch (err) {
      if (err instanceof GitHubApiError && (err.status === 404 || err.status === 409)) {
        return null;
      }
      throw err;
    }
  }

  /**
   * Lists file names inside a repository directory. Returns `[]` if the folder
   * does not exist yet or the repository is empty (HTTP 404/409).
   *
   * @param {{ owner: string, repo: string, branch?: string, path?: string }} params
   * @returns {Promise<string[]>}
   */
  async function listDirectory({ owner, repo, branch, path = '' }) {
    if (!owner || !repo) return [];
    const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const cleanPath = String(path || '').replace(/^\/+|\/+$/g, '');
    const encodedPath = cleanPath ? `/${encodeGitHubPath(cleanPath)}` : '';
    const refQuery = branch ? `?ref=${encodeURIComponent(branch)}` : '';

    try {
      const { data } = await request(`${repoPath}/contents${encodedPath}${refQuery}`);
      if (!Array.isArray(data)) return [];
      return data
        .filter((item) => item && typeof item.name === 'string' && (!item.type || item.type === 'file'))
        .map((item) => item.name);
    } catch (err) {
      if (err instanceof GitHubApiError && (err.status === 404 || err.status === 409)) {
        return [];
      }
      throw err;
    }
  }

  return {
    verifyToken,
    listRepositories,
    listBranches,
    createRepository,
    getFileContent,
    listDirectory,
    commitFiles,
  };
}
