/**
 * Historical accepted-submission backfill fetchers and HTML parsers for Codeforces and AtCoder.
 * Pure ESM with injectable fetch/sleep/tab-fallback hooks for deterministic unit testing.
 */

function defaultSleep(ms, signal) {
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

export function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

/**
 * Extracts source code from a Codeforces submission page HTML string.
 *
 * @param {string} html
 * @returns {string}
 */
export function parseCodeforcesSourceHtml(html) {
  const raw = String(html || '');
  const match =
    /<pre[^>]*id=["']program-source-text["'][^>]*>([\s\S]*?)<\/pre>/i.exec(raw) ||
    /<pre[^>]*class=["'][^"']*program-source[^"']*["'][^>]*>([\s\S]*?)<\/pre>/i.exec(raw);
  if (!match) return '';
  return decodeHtmlEntities(match[1].replace(/<[^>]+>/g, '')).replace(/\r\n/g, '\n');
}

/**
 * Extracts source code, problem title, and memory from an AtCoder submission page HTML string.
 *
 * @param {string} html
 * @param {string} [contestId]
 * @param {string} [problemId]
 */
export function parseAtCoderSubmissionHtml(html, contestId = '', problemId = '') {
  const raw = String(html || '');
  const codeMatch = /<pre[^>]*id=["']submission-code["'][^>]*>([\s\S]*?)<\/pre>/i.exec(raw);
  const code = codeMatch
    ? decodeHtmlEntities(codeMatch[1].replace(/<[^>]+>/g, '')).replace(/\r\n/g, '\n')
    : '';

  let problemTitle = '';
  if (contestId && problemId) {
    const escapedContest = contestId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedProb = problemId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const linkRe = new RegExp(
      `<a[^>]*href=["'][^"']*/contests/${escapedContest}/tasks/${escapedProb}["'][^>]*>([\\s\\S]*?)<\\/a>`,
      'i'
    );
    const titleMatch = linkRe.exec(raw);
    if (titleMatch) {
      problemTitle = decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    }
  }
  if (!problemTitle) {
    const anyTask = /<a[^>]*href=["']\/contests\/[^/"']+\/tasks\/[^/"']+["'][^>]*>([\s\S]*?)<\/a>/i.exec(raw);
    if (anyTask) {
      problemTitle = decodeHtmlEntities(anyTask[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    }
  }

  const memMatch = /(\d+\s*Ki?B)/i.exec(raw);
  const memory = memMatch ? memMatch[1].replace(/\s+/g, ' ').trim() : '';

  return { code, problemTitle, memory };
}

function slugifyTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Fetches accepted historical Codeforces submissions for a handle via `user.status`
 * and retrieves each submission's source code.
 */
export async function fetchCodeforcesAcceptedSubmissions({
  handle,
  maxCount = 100,
  latestPerProblem = true,
  existingIds = new Set(),
  fetchImpl = globalThis.fetch,
  fetchSourceInTab = null,
  sleepFn = defaultSleep,
  onProgress = null,
  signal = null,
} = {}) {
  const cleanHandle = String(handle || '').trim();
  if (!cleanHandle) {
    throw new Error('Enter your Codeforces handle before starting import.');
  }

  const updateProgress = (msg) => {
    if (typeof onProgress === 'function') {
      onProgress({ currentProblem: msg });
    }
  };

  const fetchLimit = Math.min(2000, Math.max(200, maxCount * 5));
  updateProgress(`Fetching Codeforces submissions for ${cleanHandle}...`);

  const statusUrl = `https://codeforces.com/api/user.status?handle=${encodeURIComponent(cleanHandle)}&from=1&count=${fetchLimit}`;
  let res;
  try {
    res = await fetchImpl(statusUrl, {
      method: 'GET',
      cache: 'no-store',
      signal,
    });
  } catch (err) {
    if (signal?.aborted) return [];
    throw new Error(`Could not reach Codeforces API: ${err?.message || 'Network error.'}`);
  }

  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }

  if (!res.ok || json?.status !== 'OK' || !Array.isArray(json?.result)) {
    const comment = json?.comment || `HTTP ${res.status}`;
    throw new Error(`Codeforces API error for "${cleanHandle}": ${comment}`);
  }

  const candidates = [];
  const seenProblemLang = new Set();
  const seenSubIds = new Set();

  for (const row of json.result) {
    if (candidates.length >= maxCount) break;
    if (String(row?.verdict || '').toUpperCase() !== 'OK') continue;

    const subId = String(row.id || '').trim();
    const contestId = row.contestId ?? row.problem?.contestId;
    const index = String(row.problem?.index || '').trim();
    if (!subId || !contestId || !index) continue;

    if (seenSubIds.has(subId)) continue;
    seenSubIds.add(subId);

    if (
      existingIds.has(subId.toLowerCase()) ||
      existingIds.has(`codeforces:${subId.toLowerCase()}`)
    ) {
      continue;
    }

    const lang = String(row.programmingLanguage || 'text').trim();
    const problemKey = `${contestId}${index}`.toLowerCase();
    if (latestPerProblem) {
      const plKey = `${problemKey}:${lang.toLowerCase()}`;
      if (seenProblemLang.has(plKey)) continue;
      seenProblemLang.add(plKey);
    }

    candidates.push(row);
  }

  const accepted = [];
  let useTabFallback = false;

  for (let i = 0; i < candidates.length; i++) {
    if (signal?.aborted) break;
    const row = candidates[i];
    const subId = String(row.id);
    const contestId = String(row.contestId ?? row.problem?.contestId);
    const index = String(row.problem?.index || '').trim();
    const problemId = `${contestId}${index}`;
    const problemTitle = String(row.problem?.name || problemId).trim();
    const isGym = Number(contestId) >= 100000;
    const submissionUrl = `https://codeforces.com/${isGym ? 'gym' : 'contest'}/${contestId}/submission/${subId}`;
    const problemUrl = isGym
      ? `https://codeforces.com/gym/${contestId}/problem/${index}`
      : `https://codeforces.com/contest/${contestId}/problem/${index}`;

    updateProgress(`Fetching Codeforces source (${i + 1}/${candidates.length}): ${problemId} ${problemTitle}`);

    let code = '';
    if (!useTabFallback) {
      try {
        const pageRes = await fetchImpl(submissionUrl, {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
          signal,
        });
        if (pageRes.ok) {
          const html = await pageRes.text();
          code = parseCodeforcesSourceHtml(html);
        } else if ((pageRes.status === 403 || pageRes.status === 503) && typeof fetchSourceInTab === 'function') {
          useTabFallback = true;
        }
      } catch {
        if (signal?.aborted) break;
        if (typeof fetchSourceInTab === 'function') {
          useTabFallback = true;
        }
      }
    }

    if (!code && useTabFallback && typeof fetchSourceInTab === 'function') {
      try {
        const tabHtml = await fetchSourceInTab(submissionUrl);
        if (tabHtml) code = parseCodeforcesSourceHtml(tabHtml);
      } catch {
        // Skip unreadable submission
      }
    }

    if (!code.trim()) continue;

    const rawTs = Number(row.creationTimeSeconds ?? 0);
    const timestampMs = Number.isFinite(rawTs) && rawTs > 0 ? rawTs * 1000 : Date.now();
    const runtime =
      typeof row.timeConsumedMillis === 'number' ? `${row.timeConsumedMillis} ms` : '';
    const memory =
      typeof row.memoryConsumedBytes === 'number' && row.memoryConsumedBytes > 0
        ? `${Math.round(row.memoryConsumedBytes / 1024)} KB`
        : '';

    accepted.push({
      platform: 'Codeforces',
      submissionId: subId,
      problemId,
      problemTitle,
      problemSlug: `${problemId.toLowerCase()}-${slugifyTitle(problemTitle)}`.replace(/-+$/, ''),
      problemUrl,
      difficulty: row.problem?.rating ? String(row.problem.rating) : 'Unrated',
      tags: Array.isArray(row.problem?.tags) ? row.problem.tags.filter(Boolean) : [],
      language: String(row.programmingLanguage || 'text').trim(),
      code,
      descriptionHtml: '',
      status: 'Accepted',
      runtime,
      runtimePercentile: null,
      memory,
      memoryPercentile: null,
      isManual: true,
      timestamp: timestampMs,
    });

    if (i < candidates.length - 1 && !signal?.aborted) {
      await sleepFn(450, signal);
    }
  }

  return accepted;
}

/**
 * Fetches accepted historical AtCoder submissions for a username via Kenkoooo's public
 * AtCoder Problems API and retrieves each submission's source code from atcoder.jp.
 */
export async function fetchAtCoderAcceptedSubmissions({
  handle,
  maxCount = 100,
  latestPerProblem = true,
  existingIds = new Set(),
  fetchImpl = globalThis.fetch,
  sleepFn = defaultSleep,
  onProgress = null,
  signal = null,
} = {}) {
  const cleanHandle = String(handle || '').trim();
  if (!cleanHandle) {
    throw new Error('Enter your AtCoder username before starting import.');
  }

  const updateProgress = (msg) => {
    if (typeof onProgress === 'function') {
      onProgress({ currentProblem: msg });
    }
  };

  updateProgress(`Fetching AtCoder submissions for ${cleanHandle}...`);

  // Collect all submissions in 500-item windows from Kenkoooo's public API
  const allRows = [];
  let fromSecond = 0;
  for (let page = 0; page < 10; page++) {
    if (signal?.aborted) break;
    const apiUrl = `https://kenkoooo.com/atcoder/atcoder-api/v3/user/submissions?user=${encodeURIComponent(cleanHandle)}&from_second=${fromSecond}`;
    let res;
    try {
      res = await fetchImpl(apiUrl, {
        method: 'GET',
        cache: 'no-store',
        signal,
      });
    } catch (err) {
      if (signal?.aborted) return [];
      if (page === 0) {
        throw new Error(`Could not reach AtCoder submissions API: ${err?.message || 'Network error.'}`);
      }
      break;
    }

    if (!res.ok) {
      if (page === 0) {
        throw new Error(`AtCoder submissions API error (HTTP ${res.status}) for "${cleanHandle}".`);
      }
      break;
    }

    let chunk = [];
    try {
      chunk = await res.json();
    } catch {
      chunk = [];
    }
    if (!Array.isArray(chunk) || chunk.length === 0) break;

    allRows.push(...chunk);
    if (chunk.length < 500) break;
    const lastEpoch = Number(chunk[chunk.length - 1]?.epoch_second || 0);
    if (!Number.isFinite(lastEpoch) || lastEpoch <= fromSecond) break;
    fromSecond = lastEpoch + 1;
  }

  // Sort newest first so latestPerProblem picks the most recent AC submission
  allRows.sort((a, b) => Number(b?.epoch_second || 0) - Number(a?.epoch_second || 0));

  const candidates = [];
  const seenProblemLang = new Set();
  const seenSubIds = new Set();

  for (const row of allRows) {
    if (candidates.length >= maxCount) break;
    if (String(row?.result || '').toUpperCase() !== 'AC') continue;

    const subId = String(row.id || '').trim();
    const contestId = String(row.contest_id || '').trim();
    const problemId = String(row.problem_id || '').trim();
    if (!subId || !contestId || !problemId) continue;

    if (seenSubIds.has(subId)) continue;
    seenSubIds.add(subId);

    if (
      existingIds.has(subId.toLowerCase()) ||
      existingIds.has(`atcoder:${subId.toLowerCase()}`)
    ) {
      continue;
    }

    const lang = String(row.language || 'text').trim();
    if (latestPerProblem) {
      const plKey = `${problemId.toLowerCase()}:${lang.toLowerCase()}`;
      if (seenProblemLang.has(plKey)) continue;
      seenProblemLang.add(plKey);
    }

    candidates.push(row);
  }

  const accepted = [];
  for (let i = 0; i < candidates.length; i++) {
    if (signal?.aborted) break;
    const row = candidates[i];
    const subId = String(row.id);
    const contestId = String(row.contest_id);
    const problemId = String(row.problem_id);
    const submissionUrl = `https://atcoder.jp/contests/${encodeURIComponent(contestId)}/submissions/${encodeURIComponent(subId)}`;
    const problemUrl = `https://atcoder.jp/contests/${encodeURIComponent(contestId)}/tasks/${encodeURIComponent(problemId)}`;

    updateProgress(`Fetching AtCoder source (${i + 1}/${candidates.length}): ${problemId}`);

    let html = '';
    try {
      const pageRes = await fetchImpl(submissionUrl, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        signal,
      });
      if (pageRes.ok) {
        html = await pageRes.text();
      }
    } catch {
      if (signal?.aborted) break;
      continue;
    }

    const parsed = parseAtCoderSubmissionHtml(html, contestId, problemId);
    if (!parsed.code.trim()) continue;

    const rawTs = Number(row.epoch_second ?? 0);
    const timestampMs = Number.isFinite(rawTs) && rawTs > 0 ? rawTs * 1000 : Date.now();
    const pointNum = Number(row.point);
    const difficulty = Number.isFinite(pointNum) && pointNum > 0 ? String(Math.round(pointNum)) : 'Unrated';
    const runtime =
      typeof row.execution_time === 'number' && Number.isFinite(row.execution_time)
        ? `${row.execution_time} ms`
        : '';

    accepted.push({
      platform: 'AtCoder',
      submissionId: subId,
      problemId,
      problemTitle: parsed.problemTitle || problemId,
      problemSlug: slugifyTitle(problemId),
      problemUrl,
      difficulty,
      tags: [contestId],
      language: String(row.language || 'text').trim(),
      code: parsed.code,
      descriptionHtml: '',
      status: 'Accepted',
      runtime,
      runtimePercentile: null,
      memory: parsed.memory || '',
      memoryPercentile: null,
      isManual: true,
      timestamp: timestampMs,
    });

    if (i < candidates.length - 1 && !signal?.aborted) {
      await sleepFn(450, signal);
    }
  }

  return accepted;
}
