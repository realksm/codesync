/**
 * CodeSync ISOLATED-world adapter for CSES (cses.fi).
 * - Caches task metadata (problemId, title, slug, category/difficulty, statement HTML) in sessionStorage.
 * - Watches verdict table on /problemset/result/<subId>/ via MutationObserver for ACCEPTED.
 * - Supports 1-click manual push on result, submit, and task pages.
 */
(function initCodeSyncCsesContent() {
  if (window.__CODESYNC_CSES_CONTENT__) return;
  window.__CODESYNC_CSES_CONTENT__ = true;

  const PAGE_SOURCE = 'codesync-cses-page';
  const CONTENT_SOURCE = 'codesync-cses-content';
  const CACHE_PREFIX = 'codesync_cses_meta_';
  const PENDING_KEY = 'codesync_cses_pending';
  if (!window.CodeSyncWidget) return;

  const handledSubmissionIds = new Set();

  function slugify(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  function readPreElementText(preEl) {
    if (!preEl) return '';
    const lineItems = preEl.querySelectorAll('ol.linenums > li, li');
    if (lineItems.length > 0) {
      return Array.from(lineItems)
        .map((li) => (li.textContent || '').replace(/\r?\n$/, ''))
        .join('\n');
    }
    return preEl.textContent || '';
  }

  function readResultPageCode() {
    const candidates = document.querySelectorAll(
      'pre.linenums, pre.prettyprint, .content pre, pre'
    );
    for (const pre of candidates) {
      const text = readPreElementText(pre);
      if (text && text.trim()) return text;
    }
    return '';
  }

  function parseTaskId(pathname) {
    const p = pathname || window.location.pathname || '';
    const match = /\/problemset\/task\/(\d+)/i.exec(p);
    return match ? match[1] : '';
  }

  function parseSubmitTaskId(pathname) {
    const p = pathname || window.location.pathname || '';
    const match = /\/problemset\/submit\/(\d+)/i.exec(p);
    return match ? match[1] : '';
  }

  function parseResultSubmissionId(pathname) {
    const p = pathname || window.location.pathname || '';
    const match = /\/problemset\/result\/(\d+)/i.exec(p);
    return match ? match[1] : '';
  }

  function isProblemPage() {
    return Boolean(parseTaskId() || parseSubmitTaskId() || parseResultSubmissionId());
  }

  function readCachedMeta(taskId) {
    if (!taskId) return null;
    try {
      const raw = window.sessionStorage.getItem(`${CACHE_PREFIX}${taskId}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function getTaskIdFromPage() {
    const direct = parseTaskId() || parseSubmitTaskId();
    if (direct) return direct;

    if (parseResultSubmissionId()) {
      const link = document.querySelector('a[href*="/problemset/task/"]');
      if (link) {
        try {
          return parseTaskId(new URL(link.href, window.location.origin).pathname);
        } catch {
          // ignore
        }
      }
    }
    return '';
  }

  function getProblemSlug() {
    const taskId = getTaskIdFromPage();
    if (!taskId) return '';
    const cached = readCachedMeta(taskId);
    if (cached?.problemSlug) return cached.problemSlug;
    return taskId;
  }

  function extractCategoryFromDoc(doc) {
    const sidebarHeaders = doc.querySelectorAll('.nav.sidebar h4, .sidebar h4');
    for (const h4 of sidebarHeaders) {
      const text = (h4.textContent || '').replace(/\s+/g, ' ').trim();
      if (
        text &&
        !/^(cses problem set|your submissions|task|submit|results|statistics|hacks)$/i.test(text)
      ) {
        return text;
      }
    }
    return '';
  }

  function parseTaskDocument(doc, taskId, fallbackUrl) {
    const titleEl = doc.querySelector('.title-block h1, h1');
    const problemTitle =
      (titleEl?.textContent || '').replace(/\s+/g, ' ').trim() || `CSES ${taskId}`;
    const category = extractCategoryFromDoc(doc);

    const parts = [];
    const constraintsEl = doc.querySelector('.task-constraints');
    if (constraintsEl) parts.push(constraintsEl.outerHTML);
    const mdEl = doc.querySelector('.content .md, .md');
    if (mdEl) {
      parts.push(mdEl.innerHTML);
    } else {
      const contentEl = doc.querySelector('.content');
      if (contentEl) parts.push(contentEl.innerHTML);
    }

    const slug = slugify(problemTitle) || `task-${taskId}`;
    return {
      problemId: String(taskId),
      problemTitle,
      problemSlug: slug,
      problemUrl: fallbackUrl || `https://cses.fi/problemset/task/${taskId}`,
      difficulty: category || 'Unrated',
      tags: category ? [category] : [],
      descriptionHtml: parts.join('\n'),
    };
  }

  function cacheCurrentTaskIfApplicable() {
    const taskId = parseTaskId();
    if (!taskId) return;
    try {
      const meta = parseTaskDocument(document, taskId, window.location.href);
      window.sessionStorage.setItem(`${CACHE_PREFIX}${taskId}`, JSON.stringify(meta));
    } catch {
      // ignore storage errors
    }
  }

  async function resolveTaskMetadata(taskId, taskUrl) {
    const cached = readCachedMeta(taskId);
    if (cached) return cached;

    const targetUrl = taskUrl || `https://cses.fi/problemset/task/${taskId}`;
    try {
      const res = await fetch(targetUrl, { credentials: 'include' });
      if (res.ok) {
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const meta = parseTaskDocument(doc, taskId, targetUrl);
        try {
          window.sessionStorage.setItem(`${CACHE_PREFIX}${taskId}`, JSON.stringify(meta));
        } catch {
          // ignore storage errors
        }
        return meta;
      }
    } catch {
      // fallback below
    }

    return {
      problemId: String(taskId),
      problemTitle: `CSES ${taskId}`,
      problemSlug: `task-${taskId}`,
      problemUrl: targetUrl,
      difficulty: 'Unrated',
      tags: [],
      descriptionHtml: '',
    };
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

  function extractResultPageInfo() {
    let taskLink = null;
    let language = '';
    let accepted = false;
    let maxRuntimeSec = -1;

    const summaryRows = document.querySelectorAll(
      'table.summary-table tr, .content table tr, table tr'
    );
    for (const row of summaryRows) {
      const cells = row.querySelectorAll('th, td');
      if (cells.length >= 2) {
        const label = (cells[0].textContent || '').trim();
        const valueCell = cells[1];
        const valueText = (valueCell.textContent || '').replace(/\s+/g, ' ').trim();

        if (/^task$/i.test(label)) {
          taskLink = valueCell.querySelector('a[href*="/problemset/task/"]') || taskLink;
        } else if (/^language$/i.test(label)) {
          language = valueText;
        } else if (/^(result|status|verdict)$/i.test(label)) {
          if (/\bACCEPTED\b/i.test(valueText) && !/\b(NOT|UN)\s*ACCEPTED\b/i.test(valueText)) {
            accepted = true;
          }
        }
      }

      // Parse test case timings (e.g. "0.04 s") to report peak execution time
      for (const cell of cells) {
        const rtMatch = /^(\d+(?:\.\d+)?)\s*s$/i.exec((cell.textContent || '').trim());
        if (rtMatch) {
          const val = parseFloat(rtMatch[1]);
          if (Number.isFinite(val) && val > maxRuntimeSec) {
            maxRuntimeSec = val;
          }
        }
      }
    }

    if (!taskLink) {
      taskLink = document.querySelector('.content a[href*="/problemset/task/"], a[href*="/problemset/task/"]');
    }

    if (!accepted) {
      const verdictBadges = document.querySelectorAll(
        '.inline-score, .task-score.full, #status, td.verdict'
      );
      for (const el of verdictBadges) {
        const txt = (el.textContent || '').trim();
        if (/\bACCEPTED\b/i.test(txt) && !/\b(NOT|UN)\s*ACCEPTED\b/i.test(txt)) {
          accepted = true;
          break;
        }
      }
    }

    const runtime = maxRuntimeSec >= 0 ? `${maxRuntimeSec.toFixed(2)} s` : '';
    return { taskLink, language, accepted, runtime };
  }

  async function processResultPageAutoSync() {
    const submissionId = parseResultSubmissionId();
    if (!submissionId || handledSubmissionIds.has(submissionId)) return;

    const pending = readPendingSubmission();
    if (!pending) return;

    const info = extractResultPageInfo();
    if (!info.accepted) return;

    const taskId = info.taskLink
      ? parseTaskId(new URL(info.taskLink.href, window.location.origin).pathname)
      : pending.taskId || '';

    if (pending.taskId && taskId && String(pending.taskId) !== String(taskId)) {
      return;
    }

    const domCode = readResultPageCode();
    const code = pending.code?.trim() ? pending.code : domCode;
    if (!code || !code.trim()) return;

    handledSubmissionIds.add(submissionId);
    try {
      window.sessionStorage.removeItem(PENDING_KEY);
    } catch {
      // ignore
    }

    const meta = taskId
      ? await resolveTaskMetadata(taskId, info.taskLink?.href)
      : {
          problemId: submissionId,
          problemTitle: `CSES Submission ${submissionId}`,
          problemSlug: `submission-${submissionId}`,
          problemUrl: window.location.href,
          difficulty: 'Unrated',
          tags: [],
          descriptionHtml: '',
        };

    await widget.performSync({
      ...meta,
      submissionId,
      code,
      language: info.language || pending.language || '',
      runtime: info.runtime,
      status: 'Accepted',
      isManual: false,
    });
  }

  async function handleManualPush() {
    const submissionId = parseResultSubmissionId();
    if (submissionId) {
      const editor = await widget.requestEditorCode();
      const domCode = readResultPageCode();
      const pending = readPendingSubmission();
      const code = editor.code?.trim()
        ? editor.code
        : domCode.trim()
          ? domCode
          : pending?.code || '';

      if (!code.trim()) {
        widget.showToast({
          variant: 'warning',
          title: 'Source code not found',
          body: 'Could not read source code on this CSES result page.',
        });
        return;
      }

      const info = extractResultPageInfo();
      const taskId = info.taskLink
        ? parseTaskId(new URL(info.taskLink.href, window.location.origin).pathname)
        : pending?.taskId || '';

      const meta = taskId
        ? await resolveTaskMetadata(taskId, info.taskLink?.href)
        : {
            problemId: submissionId,
            problemTitle: `CSES Submission ${submissionId}`,
            problemSlug: `submission-${submissionId}`,
            problemUrl: window.location.href,
            difficulty: 'Unrated',
            tags: [],
            descriptionHtml: '',
          };

      await widget.performSync({
        ...meta,
        submissionId,
        code,
        language: info.language || editor.language || pending?.language || '',
        runtime: info.runtime,
        status: 'Accepted',
        isManual: true,
      });
      return;
    }

    const editor = await widget.requestEditorCode();
    if (!editor.code?.trim()) {
      widget.showToast({
        variant: 'warning',
        title: 'Source code not found',
        body: 'Select a solution file on the Submit page or open a CSES result page.',
      });
      return;
    }

    const taskId = parseTaskId() || parseSubmitTaskId();
    const meta = taskId
      ? await resolveTaskMetadata(taskId)
      : {
          problemId: '',
          problemTitle: 'CSES Solution',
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
    platform: 'CSES',
    pageSource: PAGE_SOURCE,
    contentSource: CONTENT_SOURCE,
    isProblemPage,
    getProblemSlug,
    onManualPush: handleManualPush,
  });

  // Cache metadata when visiting a task page
  cacheCurrentTaskIfApplicable();

  // Watch result page for live ACCEPTED verdict transitions
  if (parseResultSubmissionId()) {
    if (readPendingSubmission()) {
      widget.setWaiting(true);
    }

    processResultPageAutoSync();
    const target =
      document.querySelector('table.summary-table, .content') || document.body;
    if (target) {
      const observer = new MutationObserver(() => {
        processResultPageAutoSync();
      });
      observer.observe(target, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
      });
    }
  }
})();
