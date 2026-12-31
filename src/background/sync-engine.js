/**
 * Core sync orchestration engine.
 * Decoupled from Chrome runtime globals for clean unit testing.
 */

import {
  buildCommitMessage,
  buildProblemReadme,
  buildSubmissionPaths,
  normalizeDifficulty,
  upsertApproachSection,
} from '../shared/formatter.js';
import {
  parseManagedRows,
  ROOT_README_END,
  ROOT_README_START,
  updateRootReadmeContent,
} from '../shared/readme-index.js';
import {
  computeStats,
  getConfig,
  getHistory,
  isSubmissionPushed,
  markSubmissionPushed,
  mergeHistoryEntries,
  recordHistory,
} from '../shared/storage.js';
import { normalizeSubmission } from '../platforms/platform-registry.js';
import { createGitHubClient } from './github-client.js';

/** Tracks submission dedup keys currently being pushed to prevent concurrent races. */
const inFlightDedupKeys = new Set();

function ensureTrailingNewline(content) {
  if (!content) return '';
  return content.endsWith('\n') ? content : `${content}\n`;
}

function buildCommitAuthor(config, rawTimestamp) {
  const ts = Number(rawTimestamp);
  if (!Number.isFinite(ts) || ts <= 0) return null;
  const username = String(config?.username || config?.owner || '').trim();
  if (!username) return null;
  const iso = new Date(ts).toISOString();
  if (!iso || iso === 'Invalid Date') return null;
  return {
    name: username,
    email: `${username}@users.noreply.github.com`,
    date: iso,
  };
}

/**
 * Picks the next unused `solution-2.<ext>`, `solution-3.<ext>`, etc. filename
 * when `solution.<ext>` already exists in `existingFiles`.
 *
 * @param {string[]} existingFiles
 * @param {string} defaultFilename
 * @param {string} ext
 * @returns {string}
 */
function pickNextSolutionFilename(existingFiles, defaultFilename, ext) {
  const existingSet = new Set(
    (Array.isArray(existingFiles) ? existingFiles : []).map((name) => String(name).toLowerCase())
  );
  if (!existingSet.has(defaultFilename.toLowerCase())) {
    return defaultFilename;
  }
  let index = 2;
  while (existingSet.has(`solution-${index}.${ext}`.toLowerCase())) {
    index += 1;
  }
  return `solution-${index}.${ext}`;
}

/**
 * Syncs a normalized coding platform submission to the configured GitHub repository.
 *
 * @param {object} rawSubmission
 * @param {object} [deps]
 * @param {object} [deps.storageArea]
 * @param {typeof createGitHubClient} [deps.clientFactory]
 */
export async function syncSubmission(
  rawSubmission,
  { storageArea = chrome.storage.local, clientFactory = createGitHubClient } = {}
) {
  const normalized = normalizeSubmission(rawSubmission);
  const submission =
    rawSubmission?.approachNotes && !normalized.approachNotes
      ? { ...normalized, approachNotes: rawSubmission.approachNotes }
      : normalized;
  const dedupKey = submission.submissionId
    ? `${submission.platform.toLowerCase()}:${submission.submissionId}`
    : '';

  const shouldLock = !submission.isManual && Boolean(dedupKey);
  if (shouldLock) {
    if (inFlightDedupKeys.has(dedupKey)) {
      return {
        ok: true,
        alreadySynced: true,
      };
    }
    inFlightDedupKeys.add(dedupKey);
  }

  try {
    const config = await getConfig(storageArea);

    if (!config.setupComplete || !config.token || !config.owner || !config.repo) {
      return {
        ok: false,
        code: 'NOT_CONFIGURED',
        error: 'GitHub repository is not configured yet. Click to open CodeSync setup.',
      };
    }

    const disabledPlatforms = Array.isArray(config.disabledPlatforms)
      ? config.disabledPlatforms.map((p) => String(p || '').trim().toLowerCase()).filter(Boolean)
      : [];

    if (!submission.isManual && disabledPlatforms.includes(submission.platform.toLowerCase())) {
      return {
        ok: false,
        skipped: true,
        code: 'PLATFORM_DISABLED',
        error: `Auto-sync is disabled for ${submission.platform}.`,
      };
    }

    if (!submission.isManual && !config.autoPushOnAccepted) {
      return {
        ok: false,
        skipped: true,
        code: 'AUTO_PUSH_DISABLED',
        error: 'Auto-push on accepted submissions is paused.',
      };
    }

    if (!submission.isManual && submission.status.toLowerCase() !== 'accepted') {
      return {
        ok: false,
        skipped: true,
        code: 'NOT_ACCEPTED',
        error: `Skipping non-accepted submission (${submission.status}).`,
      };
    }

    if (!submission.code || !submission.code.trim()) {
      return {
        ok: false,
        code: 'EMPTY_CODE',
        error: 'Could not read solution code from the editor.',
      };
    }

    if (shouldLock) {
      const alreadyPushed = await isSubmissionPushed(dedupKey, storageArea);
      if (alreadyPushed) {
        const history = await getHistory(storageArea);
        const existing = history.find((item) => item.dedupKey === dedupKey);
        return {
          ok: true,
          alreadySynced: true,
          commitUrl: existing?.commitUrl || '',
          solutionUrl: existing?.solutionUrl || '',
          solutionPath: existing?.solutionPath || '',
          folderPath: existing?.folderPath || '',
        };
      }
    }

    const pathOptions = {
      basePath: config.basePath,
      folderPreset: config.folderPreset,
      folderTemplate: config.folderTemplate,
    };
    let paths = buildSubmissionPaths(submission, pathOptions);
    const commitMessage = buildCommitMessage(submission, config.includeStatsInCommit);

    const preserveTimestamp = Boolean(rawSubmission?.preserveTimestamp);
    const effectiveTimestamp =
      preserveTimestamp && Number.isFinite(Number(submission.timestamp)) && Number(submission.timestamp) > 0
        ? Number(submission.timestamp)
        : Date.now();
    const commitAuthor = preserveTimestamp ? buildCommitAuthor(config, effectiveTimestamp) : null;

    const entryId =
      dedupKey || `${submission.platform.toLowerCase()}:${submission.problemSlug}:${submission.timestamp}`;

    const baseEntry = {
      id: entryId,
      dedupKey,
      platform: submission.platform,
      problemId: submission.problemId,
      problemTitle: submission.problemTitle,
      problemSlug: submission.problemSlug,
      problemUrl: submission.problemUrl,
      difficulty: normalizeDifficulty(submission.difficulty),
      language: paths.languageInfo.name,
      solutionPath: paths.solutionPath,
      folderPath: paths.folderPath,
      repoFullName: `${config.owner}/${config.repo}`,
      branch: config.branch,
      runtime: submission.runtime,
      memory: submission.memory,
      isManual: submission.isManual,
      timestamp: effectiveTimestamp,
    };

    try {
      const client = clientFactory(config.token);
      const branch = config.branch || 'main';

      if (config.keepMultipleApproaches && typeof client.listDirectory === 'function') {
        let existingFiles = [];
        try {
          existingFiles = await client.listDirectory({
            owner: config.owner,
            repo: config.repo,
            branch,
            path: paths.folderPath,
          });
        } catch {
          // Non-fatal: fall back to default solution filename if listing fails transiently
          existingFiles = [];
        }

        const nextFilename = pickNextSolutionFilename(
          existingFiles,
          paths.solutionFilename,
          paths.languageInfo.ext
        );
        if (nextFilename !== paths.solutionFilename) {
          paths = buildSubmissionPaths(submission, {
            ...pathOptions,
            solutionFilename: nextFilename,
          });
          baseEntry.solutionPath = paths.solutionPath;
          baseEntry.folderPath = paths.folderPath;
        }
      }

      const files = [
        {
          path: paths.solutionPath,
          content: ensureTrailingNewline(submission.code),
        },
      ];

      if (config.includeReadme) {
        files.push({
          path: paths.readmePath,
          content: buildProblemReadme(submission),
        });
      }

      if (config.updateRootReadme !== false) {
        let existingRootReadme = null;
        if (typeof client.getFileContent === 'function') {
          try {
            existingRootReadme = await client.getFileContent({
              owner: config.owner,
              repo: config.repo,
              branch,
              path: 'README.md',
            });
          } catch {
            // Non-fatal: fall back to generating fresh dashboard if read fails transiently
            existingRootReadme = null;
          }
        }

        const nextRootReadme = updateRootReadmeContent(existingRootReadme, {
          platform: submission.platform,
          problemId: submission.problemId,
          problemTitle: submission.problemTitle,
          problemSlug: submission.problemSlug,
          problemUrl: submission.problemUrl,
          difficulty: submission.difficulty,
          language: submission.language,
          runtime: submission.runtime,
          solutionPath: paths.solutionPath,
          solutionFilename: paths.solutionFilename,
          folderPath: paths.folderPath,
        });

        files.push({
          path: 'README.md',
          content: nextRootReadme,
        });
      }

      const result = await client.commitFiles({
        owner: config.owner,
        repo: config.repo,
        branch,
        files,
        message: commitMessage,
        ...(commitAuthor ? { author: commitAuthor } : {}),
      });

      if (dedupKey) {
        await markSubmissionPushed(dedupKey, storageArea);
      }

      const successEntry = {
        ...baseEntry,
        status: 'synced',
        commitSha: result.commitSha,
        commitUrl: result.commitUrl,
        solutionUrl: result.solutionUrl,
        error: '',
      };

      await recordHistory(successEntry, storageArea);

      return {
        ok: true,
        alreadySynced: false,
        commitSha: result.commitSha,
        commitUrl: result.commitUrl,
        solutionUrl: result.solutionUrl,
        solutionPath: paths.solutionPath,
        folderPath: paths.folderPath,
        entry: successEntry,
      };
    } catch (err) {
      const errorMessage = err?.message || 'Unknown error while pushing to GitHub.';
      const failedEntry = {
        ...baseEntry,
        status: 'failed',
        error: errorMessage,
        retryPayload: submission,
      };

      await recordHistory(failedEntry, storageArea);

      return {
        ok: false,
        status: err?.status ?? 0,
        code: err?.status ? `GITHUB_${err.status}` : 'SYNC_FAILED',
        error: errorMessage,
        isRateLimit: Boolean(err?.isRateLimit),
        retryAfterSeconds: err?.retryAfterSeconds ?? null,
        retryAfterMs: err?.retryAfterMs ?? null,
        entry: failedEntry,
      };
    }
  } finally {
    if (shouldLock) {
      inFlightDedupKeys.delete(dedupKey);
    }
  }
}

/**
 * Patches or appends an "## Approach & Complexity" section onto an already-committed
 * problem README.md in the configured GitHub repository.
 *
 * @param {{
 *   folderPath: string,
 *   timeComplexity?: string,
 *   spaceComplexity?: string,
 *   notes?: string
 * }} params
 * @param {object} [deps]
 * @param {object} [deps.storageArea]
 * @param {typeof createGitHubClient} [deps.clientFactory]
 */
export async function updateSubmissionNote(
  { folderPath, timeComplexity = '', spaceComplexity = '', notes = '' } = {},
  { storageArea = chrome.storage.local, clientFactory = createGitHubClient } = {}
) {
  const config = await getConfig(storageArea);

  if (!config.setupComplete || !config.token || !config.owner || !config.repo) {
    return {
      ok: false,
      code: 'NOT_CONFIGURED',
      error: 'GitHub repository is not configured yet. Click to open CodeSync setup.',
    };
  }

  const folderSegments = String(folderPath || '')
    .trim()
    .split(/[/\\]+/)
    .filter(Boolean);

  if (folderSegments.length === 0 || folderSegments.some((seg) => seg === '.' || seg === '..')) {
    return {
      ok: false,
      code: 'INVALID_FOLDER',
      error: 'A valid problem folder path is required to update approach notes.',
    };
  }

  const approachNotes = {
    timeComplexity: String(timeComplexity || '').trim(),
    spaceComplexity: String(spaceComplexity || '').trim(),
    notes: String(notes || '').trim(),
  };

  if (!approachNotes.timeComplexity && !approachNotes.spaceComplexity && !approachNotes.notes) {
    return {
      ok: false,
      code: 'EMPTY_NOTE',
      error: 'Please provide complexity or approach notes to save.',
    };
  }

  const normalizedFolder = folderSegments.join('/');
  const readmePath = `${normalizedFolder}/README.md`;
  const branch = config.branch || 'main';

  try {
    const client = clientFactory(config.token);
    let existingReadme = null;
    if (typeof client.getFileContent === 'function') {
      existingReadme = await client.getFileContent({
        owner: config.owner,
        repo: config.repo,
        branch,
        path: readmePath,
      });
    }

    const nextReadme = upsertApproachSection(existingReadme || '', approachNotes);
    const problemFolderLabel = folderSegments[folderSegments.length - 1] || normalizedFolder;
    const message = `docs: update approach notes for ${problemFolderLabel}`;

    const result = await client.commitFiles({
      owner: config.owner,
      repo: config.repo,
      branch,
      files: [{ path: readmePath, content: nextReadme }],
      message,
    });

    return {
      ok: true,
      readmePath,
      commitSha: result.commitSha,
      commitUrl: result.commitUrl,
      readmeUrl: result.solutionUrl,
    };
  } catch (err) {
    return {
      ok: false,
      code: err?.status ? `GITHUB_${err.status}` : 'UPDATE_NOTE_FAILED',
      error: err?.message || 'Failed to update approach notes on GitHub.',
    };
  }
}

function sleepWithAbort(ms, signal) {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener?.('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

function isBatchRateLimitError(err) {
  if (!err || typeof err !== 'object') return false;
  if (err.isRateLimit || err.status === 429) return true;
  if (err.status === 403 && /rate\s*limit|secondary rate|abuse/i.test(String(err.message || ''))) {
    return true;
  }
  return false;
}

/**
 * Commits an array of historical/backfilled submissions in one atomic GitHub commit
 * (chunked cleanly for very large imports), updating root README.md once per commit.
 * Honors GitHub Retry-After headers on secondary rate limits.
 *
 * @param {Array<object>} rawSubmissions
 * @param {object} [deps]
 */
export async function syncBatchSubmissions(
  rawSubmissions,
  {
    storageArea = chrome.storage.local,
    clientFactory = createGitHubClient,
    onProgress = null,
    sleepFn = sleepWithAbort,
    signal = null,
    chunkSize = 40,
  } = {}
) {
  const config = await getConfig(storageArea);
  if (!config.setupComplete || !config.token || !config.owner || !config.repo) {
    return {
      ok: false,
      code: 'NOT_CONFIGURED',
      error: 'GitHub repository is not configured yet. Click to open CodeSync setup.',
      imported: 0,
      skipped: 0,
    };
  }

  const list = Array.isArray(rawSubmissions) ? rawSubmissions : [];
  if (list.length === 0) {
    return { ok: true, imported: 0, skipped: 0, commits: [] };
  }

  const client = clientFactory(config.token);
  const branch = config.branch || 'main';
  const pathOptions = {
    basePath: config.basePath,
    folderPreset: config.folderPreset,
    folderTemplate: config.folderTemplate,
  };

  let imported = 0;
  let skipped = 0;
  const commits = [];
  const safeChunkSize = Math.max(1, Math.min(80, Math.floor(Number(chunkSize) || 40)));

  const eligible = [];
  for (const raw of list) {
    const normalized = normalizeSubmission(raw);
    const submission =
      raw?.approachNotes && !normalized.approachNotes
        ? { ...normalized, approachNotes: raw.approachNotes }
        : normalized;
    if (!submission.code || !submission.code.trim()) {
      skipped += 1;
      continue;
    }
    const dedupKey = submission.submissionId
      ? `${submission.platform.toLowerCase()}:${submission.submissionId}`
      : '';
    if (dedupKey && (await isSubmissionPushed(dedupKey, storageArea))) {
      skipped += 1;
      continue;
    }
    eligible.push({ submission, dedupKey });
  }

  if (eligible.length === 0) {
    return { ok: true, imported: 0, skipped, commits: [] };
  }

  for (let start = 0; start < eligible.length; start += safeChunkSize) {
    const chunk = eligible.slice(start, start + safeChunkSize);
    const fileMap = new Map();
    const pendingEntries = [];

    let rootReadmeContent = null;
    if (config.updateRootReadme !== false && typeof client.getFileContent === 'function') {
      try {
        rootReadmeContent = await client.getFileContent({
          owner: config.owner,
          repo: config.repo,
          branch,
          path: 'README.md',
        });
      } catch {
        rootReadmeContent = null;
      }
    }

    for (const { submission, dedupKey } of chunk) {
      let paths = buildSubmissionPaths(submission, pathOptions);
      if (config.keepMultipleApproaches && fileMap.has(paths.solutionPath)) {
        const existingInFolder = [...fileMap.keys()]
          .filter((p) => p.startsWith(`${paths.folderPath}/`))
          .map((p) => p.slice(paths.folderPath.length + 1));
        const nextName = pickNextSolutionFilename(
          existingInFolder,
          paths.solutionFilename,
          paths.languageInfo.ext
        );
        paths = buildSubmissionPaths(submission, { ...pathOptions, solutionFilename: nextName });
      }

      fileMap.set(paths.solutionPath, ensureTrailingNewline(submission.code));
      if (config.includeReadme) {
        fileMap.set(paths.readmePath, buildProblemReadme(submission));
      }

      if (config.updateRootReadme !== false) {
        rootReadmeContent = updateRootReadmeContent(rootReadmeContent, {
          platform: submission.platform,
          problemId: submission.problemId,
          problemTitle: submission.problemTitle,
          problemSlug: submission.problemSlug,
          problemUrl: submission.problemUrl,
          difficulty: submission.difficulty,
          language: submission.language,
          runtime: submission.runtime,
          solutionPath: paths.solutionPath,
          solutionFilename: paths.solutionFilename,
          folderPath: paths.folderPath,
        });
      }

      const rawTs = Number(submission.timestamp);
      const effectiveTimestamp = Number.isFinite(rawTs) && rawTs > 0 ? rawTs : Date.now();
      const entryId =
        dedupKey || `${submission.platform.toLowerCase()}:${submission.problemSlug}:${effectiveTimestamp}`;

      pendingEntries.push({
        dedupKey,
        entry: {
          id: entryId,
          dedupKey,
          platform: submission.platform,
          problemId: submission.problemId,
          problemTitle: submission.problemTitle,
          problemSlug: submission.problemSlug,
          problemUrl: submission.problemUrl,
          difficulty: normalizeDifficulty(submission.difficulty),
          language: paths.languageInfo.name,
          solutionPath: paths.solutionPath,
          folderPath: paths.folderPath,
          repoFullName: `${config.owner}/${config.repo}`,
          branch,
          runtime: submission.runtime,
          memory: submission.memory,
          isManual: true,
          timestamp: effectiveTimestamp,
          status: 'synced',
          error: '',
        },
      });
    }

    if (config.updateRootReadme !== false && typeof rootReadmeContent === 'string') {
      fileMap.set('README.md', rootReadmeContent);
    }

    const files = [...fileMap.entries()].map(([path, content]) => ({ path, content }));
    const platformLabel = chunk[0]?.submission?.platform || 'LeetCode';
    const batchLabel =
      eligible.length > safeChunkSize
        ? ` (${Math.floor(start / safeChunkSize) + 1}/${Math.ceil(eligible.length / safeChunkSize)})`
        : '';
    const message = `feat(${platformLabel}): backfill ${chunk.length} accepted ${chunk.length === 1 ? 'solution' : 'solutions'}${batchLabel}`;

    let result = null;
    let commitError = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (signal?.aborted) {
        return { ok: false, cancelled: true, error: 'Cancelled', imported, skipped, commits };
      }
      if (typeof onProgress === 'function') {
        onProgress({
          currentProblem: `Committing batch of ${chunk.length} solutions${batchLabel}...`,
        });
      }
      try {
        result = await client.commitFiles({
          owner: config.owner,
          repo: config.repo,
          branch,
          files,
          message,
        });
        commitError = null;
        break;
      } catch (err) {
        commitError = err;
        if (isBatchRateLimitError(err) && attempt < 2 && !signal?.aborted) {
          const waitSec = Math.min(
            180,
            Math.max(5, Number(err.retryAfterSeconds) || 30 * (attempt + 1))
          );
          if (typeof onProgress === 'function') {
            onProgress({
              currentProblem: `GitHub rate limit - waiting ${waitSec}s before retrying batch${batchLabel}...`,
            });
          }
          await sleepFn(waitSec * 1000, signal);
          continue;
        }
        break;
      }
    }

    if (commitError || !result) {
      return {
        ok: false,
        status: commitError?.status ?? 0,
        code: commitError?.status ? `GITHUB_${commitError.status}` : 'BATCH_COMMIT_FAILED',
        isRateLimit: Boolean(commitError?.isRateLimit),
        retryAfterSeconds: commitError?.retryAfterSeconds ?? null,
        error: commitError?.message || 'Failed to commit backfill batch to GitHub.',
        imported,
        skipped,
        commits,
      };
    }

    commits.push(result.commitSha);

    for (const item of pendingEntries) {
      if (item.dedupKey) {
        await markSubmissionPushed(item.dedupKey, storageArea);
      }
      await recordHistory(
        {
          ...item.entry,
          commitSha: result.commitSha,
          commitUrl: result.commitUrl,
          solutionUrl: `https://github.com/${config.owner}/${config.repo}/blob/${encodeURIComponent(branch)}/${item.entry.solutionPath}`,
        },
        storageArea
      );
      imported += 1;
    }

    if (typeof onProgress === 'function') {
      onProgress({ completed: imported, skipped });
    }

    if (start + safeChunkSize < eligible.length && !signal?.aborted) {
      await sleepFn(1500, signal);
    }
  }

  return {
    ok: true,
    imported,
    skipped,
    commits,
  };
}

/**
 * Rebuilds the root portfolio README.md on GitHub from all synced history entries
 * while preserving custom user content outside the managed CodeSync markers.
 *
 * @param {object} [deps]
 */
export async function rebuildRootReadme({
  storageArea = chrome.storage.local,
  clientFactory = createGitHubClient,
} = {}) {
  const config = await getConfig(storageArea);
  if (!config.setupComplete || !config.token || !config.owner || !config.repo) {
    return {
      ok: false,
      code: 'NOT_CONFIGURED',
      error: 'GitHub repository is not configured yet. Save your repository settings first.',
    };
  }

  const history = await getHistory(storageArea);
  const syncedEntries = history
    .filter((item) => item && item.status === 'synced' && (item.solutionPath || item.folderPath))
    .slice()
    .sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));

  const client = clientFactory(config.token);
  const branch = config.branch || 'main';

  let existingReadme = null;
  if (typeof client.getFileContent === 'function') {
    try {
      existingReadme = await client.getFileContent({
        owner: config.owner,
        repo: config.repo,
        branch,
        path: 'README.md',
      });
    } catch {
      existingReadme = null;
    }
  }

  let nextReadme = existingReadme || '';
  for (const item of syncedEntries) {
    const solPath = String(item.solutionPath || '').trim();
    const folderPath =
      String(item.folderPath || '').trim() ||
      (solPath.includes('/') ? solPath.slice(0, solPath.lastIndexOf('/')) : '');
    const solutionFilename = solPath ? solPath.split('/').pop() : '';

    nextReadme = updateRootReadmeContent(nextReadme, {
      platform: item.platform || 'LeetCode',
      problemId: item.problemId || '',
      problemTitle: item.problemTitle || item.problemSlug || 'Untitled',
      problemSlug: item.problemSlug || '',
      problemUrl: item.problemUrl || '',
      difficulty: item.difficulty || 'Unrated',
      language: item.language || 'text',
      runtime: item.runtime || '',
      solutionPath: solPath || `${folderPath}/solution`,
      solutionFilename,
      folderPath,
    });
  }

  if (!nextReadme.trim()) {
    return {
      ok: false,
      code: 'NO_SYNCED_PROBLEMS',
      error: 'No synced submissions found yet. Sync or import at least one solution first.',
    };
  }

  try {
    const result = await client.commitFiles({
      owner: config.owner,
      repo: config.repo,
      branch,
      files: [{ path: 'README.md', content: nextReadme }],
      message: 'docs: rebuild CodeSync portfolio README.md',
    });

    return {
      ok: true,
      count: syncedEntries.length,
      commitSha: result.commitSha,
      commitUrl: result.commitUrl,
      readmeUrl: result.solutionUrl,
    };
  } catch (err) {
    return {
      ok: false,
      code: err?.status ? `GITHUB_${err.status}` : 'REBUILD_FAILED',
      error: err?.message || 'Failed to rebuild root README.md on GitHub.',
    };
  }
}

function safeDecodePath(rawPath) {
  const clean = String(rawPath || '').replace(/^\.\//, '').replace(/^\/+/, '').trim();
  if (!clean) return '';
  return clean
    .split('/')
    .map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    })
    .join('/');
}

function parseRowMetadata(row) {
  const rawTitle = String(row?.displayTitle || '').trim();
  let problemId = '';
  let problemTitle = rawTitle;

  const idMatch = /^([A-Za-z0-9_-]+)\.\s+(.+)$/.exec(rawTitle);
  if (idMatch) {
    const rawId = idMatch[1];
    problemId = /^\d+$/.test(rawId) ? String(Number.parseInt(rawId, 10)) : rawId;
    problemTitle = idMatch[2].trim();
  }

  const solutionPath = safeDecodePath(row?.solutions?.[0]?.path || '');
  const lastSlash = solutionPath.lastIndexOf('/');
  const folderPath = lastSlash > 0 ? solutionPath.slice(0, lastSlash) : '';

  let problemSlug = '';
  const urlStr = String(row?.problemUrl || '').trim();
  if (urlStr) {
    const lcMatch = /\/problems\/([^/?#]+)/i.exec(urlStr);
    if (lcMatch) problemSlug = lcMatch[1].toLowerCase();
  }
  if (!problemSlug && folderPath) {
    const leaf = folderPath.split('/').pop() || '';
    problemSlug = leaf.replace(/^\d+-/, '').toLowerCase();
  }
  if (!problemSlug && problemTitle) {
    problemSlug = problemTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  return {
    problemId,
    problemTitle: problemTitle || problemSlug || 'Untitled',
    problemSlug,
    solutionPath,
    folderPath,
  };
}

/**
 * Syncs any problems already indexed in the GitHub repo's root README.md into local
 * history so total solved counts and search stay accurate across devices or large imports.
 * Never mutates GitHub and never overwrites richer local entries.
 *
 * @param {object} [deps]
 */
export async function syncHistoryFromGithub({
  storageArea = chrome.storage.local,
  clientFactory = createGitHubClient,
} = {}) {
  const config = await getConfig(storageArea);
  if (!config.setupComplete || !config.token || !config.owner || !config.repo) {
    return {
      ok: false,
      code: 'NOT_CONFIGURED',
      error: 'GitHub repository is not configured yet.',
    };
  }

  const client = clientFactory(config.token);
  const branch = config.branch || 'main';

  let readmeContent = null;
  try {
    readmeContent = await client.getFileContent({
      owner: config.owner,
      repo: config.repo,
      branch,
      path: 'README.md',
    });
  } catch (err) {
    return {
      ok: false,
      code: err?.status ? `GITHUB_${err.status}` : 'README_FETCH_FAILED',
      error: err?.message || 'Could not read README.md from GitHub.',
    };
  }

  if (!readmeContent) {
    const currentHistory = await getHistory(storageArea);
    return {
      ok: true,
      added: 0,
      totalInReadme: 0,
      totalHistory: currentHistory.length,
      stats: computeStats(currentHistory),
    };
  }

  const startIdx = readmeContent.indexOf(ROOT_README_START);
  const endIdx = readmeContent.indexOf(ROOT_README_END);
  const managedBlock =
    startIdx !== -1 && endIdx !== -1 && endIdx > startIdx
      ? readmeContent.slice(startIdx + ROOT_README_START.length, endIdx)
      : readmeContent;

  const rows = parseManagedRows(managedBlock);
  const importedEntries = rows.map((row) => {
    const platform = row.platform || 'LeetCode';
    const meta = parseRowMetadata(row);
    const encodedPath = meta.solutionPath
      ? meta.solutionPath
          .split('/')
          .map((seg) => encodeURIComponent(seg))
          .join('/')
      : '';
    const solutionUrl = encodedPath
      ? `https://github.com/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/blob/${encodeURIComponent(branch)}/${encodedPath}`
      : '';

    return {
      id: `github:${platform.toLowerCase()}:${meta.folderPath || meta.problemSlug}`,
      dedupKey: '',
      platform,
      problemId: meta.problemId,
      problemTitle: meta.problemTitle,
      problemSlug: meta.problemSlug,
      problemUrl: row.problemUrl || '',
      difficulty: normalizeDifficulty(row.difficulty),
      language: Array.isArray(row.languages) && row.languages.length > 0 ? row.languages[0] : '',
      solutionPath: meta.solutionPath,
      folderPath: meta.folderPath,
      repoFullName: `${config.owner}/${config.repo}`,
      branch,
      runtime: row.runtime || '',
      memory: '',
      isManual: false,
      timestamp: null,
      syncedFromGithub: true,
      status: 'synced',
      error: '',
      commitSha: '',
      commitUrl: '',
      solutionUrl,
    };
  });

  const { history: mergedHistory, added } = await mergeHistoryEntries(importedEntries, storageArea);
  return {
    ok: true,
    added,
    totalInReadme: rows.length,
    totalHistory: mergedHistory.length,
    stats: computeStats(mergedHistory),
  };
}

/**
 * Retries a previously failed history entry by ID.
 *
 * @param {string} entryId
 * @param {object} [deps]
 */
export async function retryFailedSync(
  entryId,
  { storageArea = chrome.storage.local, clientFactory = createGitHubClient } = {}
) {
  const history = await getHistory(storageArea);
  const target = history.find((item) => item.id === entryId);
  if (!target || !target.retryPayload) {
    return {
      ok: false,
      error: 'Could not find retry data for this submission.',
    };
  }

  return syncSubmission(
    { ...target.retryPayload, isManual: true },
    { storageArea, clientFactory }
  );
}
