/**
 * CodeSync ISOLATED-world adapter for Codeforces.
 * - Caches problem metadata (title, rating difficulty, tags, statement) when visiting problems.
 * - Watches live verdict updates on /my, /status, and /submissions/<handle> tables and auto-pushes Accepted solutions.
 * - Supports 1-click manual push on problem, submit, and submission detail pages.
 */
(function initCodeSyncCodeforcesContent() {
  if (window.__CODESYNC_CF_CONTENT__) return;
  window.__CODESYNC_CF_CONTENT__ = true;

  const PAGE_SOURCE = 'codesync-cf-page';
  const CONTENT_SOURCE = 'codesync-cf-content';
  const CACHE_PREFIX = 'codesync_cf_meta_';
  const PENDING_KEY = 'codesync_cf_pending';
  if (!window.CodeSyncWidget) return;

  const handledSubmissionIds = new Set();

  function slugify(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  function parseProblemUrlInfo(pathname) {
    const p = pathname || window.location.pathname || '';
    const m1 = /\/(?:contest|gym)\/(\d+)\/problem\/([A-Za-z0-9]+)/i.exec(p);
    if (m1) return { contestId: m1[1], index: m1[2].toUpperCase(), key: `${m1[1]}${m1[2].toUpperCase()}` };
    const m2 = /\/problemset\/problem\/(\d+)\/([A-Za-z0-9]+)/i.exec(p);
    if (m2) return { contestId: m2[1], index: m2[2].toUpperCase(), key: `${m2[1]}${m2[2].toUpperCase()}` };
    return null;
  }

  function isSubmissionDetailPage() {
    return /\/(?:contest|gym)\/\d+\/submission\/\d+|\/problemset\/submission\/\d+\/\d+/i.test(
      window.location.pathname || ''
    );
  }

  function isStatusPage() {
    return /\/(?:contest|gym)\/\d+\/my|\/problemset\/status|\/submissions\//i.test(
      window.location.pathname || ''
    );
  }

  function isSubmitPage() {
    return /\/submit\/?$/i.test(window.location.pathname || '');
  }

  function isProblemPage() {
    return Boolean(parseProblemUrlInfo()) || isSubmissionDetailPage() || isSubmitPage();
  }

  function getProblemSlug() {
    const info = parseProblemUrlInfo();
    if (info) return info.key.toLowerCase();
    if (isSubmissionDetailPage()) {
      const link = document.querySelector('table.datatable a[href*="/problem/"]');
      const parsed = link ? parseProblemUrlInfo(new URL(link.href).pathname) : null;
      if (parsed) return parsed.key.toLowerCase();
    }
    return '';
  }

  function getLoggedInHandle() {
    const profileLinks = document.querySelectorAll('.lang-chooser a[href^="/profile/"], #header a[href^="/profile/"]');
    for (const a of profileLinks) {
      const match = /\/profile\/([^/?#]+)/i.exec(a.getAttribute('href') || '');
      if (match) return match[1];
    }
    return '';
  }

  function parseProblemDocument(doc, contestId, index, fallbackUrl) {
    const titleRaw = (doc.querySelector('.problem-statement .header .title')?.textContent || '').trim();
    const cleanTitle = titleRaw.replace(/^[A-Za-z0-9]+\.\s*/, '').trim() || `Problem ${contestId}${index}`;

    let difficulty = 'Unrated';
    const tags = [];
    const tagEls = doc.querySelectorAll('.tag-box');
    for (const el of tagEls) {
      const txt = (el.textContent || '').trim();
      const ratingMatch = /^\*(\d+)$/.exec(txt);
      if (ratingMatch) {
        difficulty = ratingMatch[1];
      } else if (txt) {
        tags.push(txt);
      }
    }

    const statementEl = doc.querySelector('.problem-statement');
    const descriptionHtml = statementEl ? statementEl.innerHTML : '';

    return {
      problemId: `${contestId}${index}`,
      problemTitle: cleanTitle,
      problemSlug: slugify(cleanTitle) || `${contestId}${index}`.toLowerCase(),
      problemUrl: fallbackUrl || `https://codeforces.com/contest/${contestId}/problem/${index}`,
      difficulty,
      tags,
      descriptionHtml,
    };
  }

  function cacheCurrentProblemIfApplicable() {
    const info = parseProblemUrlInfo();
    if (!info) return;
    try {
      const meta = parseProblemDocument(document, info.contestId, info.index, window.location.href);
      window.sessionStorage.setItem(`${CACHE_PREFIX}${info.key}`, JSON.stringify(meta));
    } catch {
      // ignore
    }
  }

  async function resolveProblemMetadata(contestId, index, problemUrl) {
    const key = `${contestId}${index}`;
    try {
      const cached = window.sessionStorage.getItem(`${CACHE_PREFIX}${key}`);
      if (cached) return JSON.parse(cached);
    } catch {
      // ignore
    }

    const targetUrl = problemUrl || `https://codeforces.com/contest/${contestId}/problem/${index}`;
    try {
      const res = await fetch(targetUrl, { credentials: 'include' });
      if (res.ok) {
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const meta = parseProblemDocument(doc, contestId, index, targetUrl);
        try {
          window.sessionStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(meta));
        } catch {
          // ignore
        }
        return meta;
      }
    } catch {
      // fallback below
    }

    return {
      problemId: key,
      problemTitle: `Problem ${key}`,
      problemSlug: key.toLowerCase(),
      problemUrl: targetUrl,
      difficulty: 'Unrated',
      tags: [],
      descriptionHtml: '',
    };
  }

  async function fetchSubmissionSource(contestId, submissionId) {
    const urls = [
      `https://codeforces.com/contest/${contestId}/submission/${submissionId}`,
      `https://codeforces.com/problemset/submission/${contestId}/${submissionId}`,
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url, { credentials: 'include' });
        if (!res.ok) continue;
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const pre = doc.getElementById('program-source-text');
        if (pre && pre.textContent && pre.textContent.trim()) {
          return pre.textContent;
        }
      } catch {
        // try next url
      }
    }
    return '';
  }

  function readPendingSubmission() {
    try {
      const raw = window.sessionStorage.getItem(PENDING_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (Date.now() - (parsed.submittedAt || 0) > 5 * 60_000) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async function processStatusRow(row) {
    const submissionId = row.getAttribute('data-submission-id');
    if (!submissionId || handledSubmissionIds.has(submissionId)) return;

    const verdictCell = row.querySelector('.submissionVerdictWrapper, td.status-verdict-cell');
    if (!verdictCell) return;

    const isAccepted =
      verdictCell.getAttribute('submissionverdict') === 'OK' ||
      Boolean(verdictCell.querySelector('.verdict-accepted')) ||
      /\bAccepted\b/i.test(verdictCell.textContent || '');

    if (!isAccepted) return;

    // Verify this submission belongs to the logged-in handle (if visible)
    const handle = getLoggedInHandle();
    const authorCell = row.querySelector('td.status-party-cell a');
    const author = (authorCell?.textContent || '').trim();
    if (handle && author && author.toLowerCase() !== handle.toLowerCase()) {
      return;
    }

    const problemLink = row.querySelector('td[data-problemid] a, a[href*="/problem/"]');
    const parsedProb = problemLink ? parseProblemUrlInfo(new URL(problemLink.href).pathname) : null;
    if (!parsedProb) return;

    // Only auto-sync fresh submissions (matched pending submit OR submitted within last 2 minutes)
    const pending = readPendingSubmission();
    const matchesPending =
      pending && (!pending.problemKey || pending.problemKey === parsedProb.key);

    const isFirstRow = row === document.querySelector('table.status-frame-datatable tr[data-submission-id]');
    if (!matchesPending && !isFirstRow) return;

    // If not matched via pending form submit, require recent submission timestamp or waiting flag
    if (!matchesPending) {
      return;
    }

    handledSubmissionIds.add(submissionId);
    try {
      window.sessionStorage.removeItem(PENDING_KEY);
    } catch {
      // ignore
    }

    const cells = Array.from(row.querySelectorAll('td'));
    const probCellIdx = cells.findIndex((td) => td.querySelector('a[href*="/problem/"]'));
    const langCell = probCellIdx >= 0 ? cells[probCellIdx + 1] : cells[4];
    const runtimeCell = cells.find((td) => /\b\d+\s*ms\b/i.test((td.textContent || '').trim()));
    const memoryCell = cells.find((td) => /\b\d+\s*KB\b/i.test((td.textContent || '').trim()));

    const language = (langCell?.textContent || pending?.language || '').replace(/\s+/g, ' ').trim();
    const runtime = (runtimeCell?.textContent || cells[6]?.textContent || '').replace(/\s+/g, ' ').trim();
    const memory = (memoryCell?.textContent || cells[7]?.textContent || '').replace(/\s+/g, ' ').trim();

    const [meta, fetchedCode] = await Promise.all([
      resolveProblemMetadata(parsedProb.contestId, parsedProb.index, problemLink.href),
      pending?.code ? Promise.resolve(pending.code) : fetchSubmissionSource(parsedProb.contestId, submissionId),
    ]);

    if (!fetchedCode || !fetchedCode.trim()) return;

    await widget.performSync({
      ...meta,
      submissionId,
      code: fetchedCode,
      language,
      runtime,
      memory,
      status: 'Accepted',
      isManual: false,
    });
  }

  async function handleManualPush() {
    // 1. On a submission detail page (/contest/123/submission/456)
    if (isSubmissionDetailPage()) {
      const editor = await widget.requestEditorCode();
      const link = document.querySelector('table.datatable a[href*="/problem/"]');
      const parsed = link ? parseProblemUrlInfo(new URL(link.href).pathname) : null;
      const subMatch = /\/submission\/(?:(\d+)\/)?(\d+)/i.exec(window.location.pathname || '');
      const submissionId = subMatch ? subMatch[2] : '';

      if (!editor.code?.trim()) {
        widget.showToast({
          variant: 'warning',
          title: 'Source code not found',
          body: 'Could not read source code on this submission page.',
        });
        return;
      }

      const meta = parsed
        ? await resolveProblemMetadata(parsed.contestId, parsed.index, link.href)
        : {
            problemId: '',
            problemTitle: 'Codeforces Submission',
            problemSlug: `submission-${submissionId || Date.now()}`,
            problemUrl: window.location.href,
            difficulty: 'Unrated',
            tags: [],
            descriptionHtml: '',
          };

      await widget.performSync({
        ...meta,
        submissionId,
        code: editor.code,
        language: editor.language,
        status: 'Accepted',
        isManual: true,
      });
      return;
    }

    // 2. On a problem or submit page
    const editor = await widget.requestEditorCode();
    if (!editor.code?.trim()) {
      widget.showToast({
        variant: 'warning',
        title: 'Editor code not found',
        body: 'Paste your solution in the Codeforces submit box or open an Accepted submission page.',
      });
      return;
    }

    const info = parseProblemUrlInfo();
    const meta = info
      ? await resolveProblemMetadata(info.contestId, info.index, window.location.href)
      : {
          problemId: '',
          problemTitle: 'Codeforces Solution',
          problemSlug: `solution-${Date.now()}`,
          problemUrl: window.location.href,
          difficulty: 'Unrated',
          tags: [],
          descriptionHtml: '',
        };

    await widget.performSync({
      ...meta,
      code: editor.code,
      language: editor.language,
      status: 'Accepted',
      isManual: true,
    });
  }

  const widget = window.CodeSyncWidget.create({
    platform: 'Codeforces',
    pageSource: PAGE_SOURCE,
    contentSource: CONTENT_SOURCE,
    isProblemPage,
    getProblemSlug,
    onManualPush: handleManualPush,
  });

  // Cache metadata when on a problem page
  cacheCurrentProblemIfApplicable();

  // Watch status table for live Accepted verdicts
  if (isStatusPage()) {
    const scanTable = () => {
      const rows = document.querySelectorAll('table.status-frame-datatable tr[data-submission-id]');
      for (const row of Array.from(rows).slice(0, 5)) {
        processStatusRow(row);
      }
    };

    const pending = readPendingSubmission();
    if (pending) {
      widget.setWaiting(true);
    }

    scanTable();
    const table = document.querySelector('table.status-frame-datatable');
    if (table) {
      const observer = new MutationObserver(scanTable);
      observer.observe(table, { childList: true, subtree: true, characterData: true, attributes: true });
    }
  }
})();
