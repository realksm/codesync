/**
 * Core sync orchestration engine.
 * Decoupled from Chrome runtime globals for clean unit testing.
 */

import {
  buildCommitMessage,
  buildProblemReadme,
  buildSubmissionPaths,
  normalizeDifficulty,
} from '../shared/formatter.js';
import { updateRootReadmeContent } from '../shared/readme-index.js';
import {
  getConfig,
  getHistory,
  isSubmissionPushed,
  markSubmissionPushed,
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
  const submission = normalizeSubmission(rawSubmission);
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
        };
      }
    }

    const paths = buildSubmissionPaths(submission, config.basePath);
    const commitMessage = buildCommitMessage(submission, config.includeStatsInCommit);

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
      timestamp: Date.now(),
    };

    try {
      const client = clientFactory(config.token);

      if (config.updateRootReadme !== false) {
        let existingRootReadme = null;
        if (typeof client.getFileContent === 'function') {
          try {
            existingRootReadme = await client.getFileContent({
              owner: config.owner,
              repo: config.repo,
              branch: config.branch || 'main',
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
        branch: config.branch || 'main',
        files,
        message: commitMessage,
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
        code: err?.status ? `GITHUB_${err.status}` : 'SYNC_FAILED',
        error: errorMessage,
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
