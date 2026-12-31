/**
 * CodeSync ISOLATED-world adapter for AtCoder (atcoder.jp).
 * - Caches task metadata (problemId, title, slug, score difficulty, statement HTML) in sessionStorage.
 * - Watches live verdict updates on /contests/<contest>/submissions/me and /submissions/<id> for AC.
 * - Supports 1-click manual push on task, submit, and submission detail pages.
 */
(function initCodeSyncAtCoderContent() {
  if (window.__CODESYNC_ATCODER_CONTENT__) return;
  window.__CODESYNC_ATCODER_CONTENT__ = true;

  const PAGE_SOURCE = 'codesync-atcoder-page';
  const CONTENT_SOURCE = 'codesync-atcoder-content';
  const CACHE_PREFIX = 'codesync_atcoder_meta_';
  const PENDING_KEY = 'codesync_atcoder_pending';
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

  function parseTaskUrlInfo(pathname) {
    const p = pathname || window.location.pathname || '';
    const match = /\/contests\/([^/?#]+)\/tasks\/([^/?#]+)/i.exec(p);
    if (!match) return null;
    return {
      contestId: match[1],
      taskId: match[2],
      key: match[2].toLowerCase(),
    };
  }

  function parseSubmissionDetailUrl(pathname) {
    const p = pathname || window.location.pathname || '';
    const match = /\/contests\/([^/?#]+)\/submissions\/(\d+)/i.exec(p);
    if (!match) return null;
    return {
      contestId: match[1],
      submissionId: match[2],
    };
  }

  function isMySubmissionsPage() {
    return /\/contests\/[^/?#]+\/submissions\/me\/?$/i.test(window.location.pathname || '');
  }

  function isContestSubmitPage() {
    return /\/contests\/[^/?#]+\/submit\/?$/i.test(window.location.pathname || '');
  }

  function isProblemPage() {
    return (
      Boolean(parseTaskUrlInfo()) ||
      Boolean(parseSubmissionDetailUrl()) ||
      isContestSubmitPage() ||
      (isMySubmissionsPage() && Boolean(readPendingSubmission()))
    );
  }

  function readCachedMeta(taskId) {
    if (!taskId) return null;
    try {
      const raw = window.sessionStorage.getItem(`${CACHE_PREFIX}${taskId.toLowerCase()}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function getTaskIdFromPage() {
    const taskInfo = parseTaskUrlInfo();
    if (taskInfo) return taskInfo.taskId;

    if (parseSubmissionDetailUrl()) {
      const taskLink = document.querySelector('table a[href*="/tasks/"]');
      if (taskLink) {
        try {
          const parsed = parseTaskUrlInfo(new URL(taskLink.href, window.location.origin).pathname);
          if (parsed) return parsed.taskId;
        } catch {
          // ignore malformed URL
        }
      }
    }

    if (isContestSubmitPage()) {
      const select = document.querySelector('select[name="data.TaskScreenName"]');
      if (select && select.value) return String(select.value).trim();
    }

    return '';
  }

  function getProblemSlug() {
    const taskId = getTaskIdFromPage();
    if (!taskId) return '';
    const cached = readCachedMeta(taskId);
    if (cached?.problemSlug) return cached.problemSlug;
    return taskId.toLowerCase();
  }

  function parseTaskDocument(doc, contestId, taskId, fallbackUrl) {
    let cleanTitle = '';
    const headingEl = doc.querySelector('#main-container span.h2, span.h2, h2');
    if (headingEl) {
      const clone = headingEl.cloneNode(true);
      clone.querySelectorAll('a, button, small').forEach((el) => el.remove());
      const rawTitle = (clone.textContent || '').replace(/\s+/g, ' ').trim();
      cleanTitle = rawTitle.replace(/^[A-Za-z0-9]+\s*-\s*/, '').trim();
    }
    if (!cleanTitle) {
      const docTitle = (doc.title || '').replace(/\s*-\s*AtCoder.*$/i, '').trim();
      cleanTitle = docTitle.replace(/^[A-Za-z0-9]+\s*-\s*/, '').trim() || taskId;
    }

    const statementRoot =
      doc.querySelector('#task-statement .lang-en') ||
      doc.querySelector('#task-statement');
    const descriptionHtml = statementRoot ? statementRoot.innerHTML : '';

    // Extract point score (e.g. "Score : 300 points") as difficulty indicator
    let difficulty = 'Unrated';
    const statementText = (statementRoot?.textContent || doc.body?.textContent || '');
    const scoreMatch = /(?:Score|配点)\s*[:：]\s*(\d+)/i.exec(statementText);
    if (scoreMatch) {
      difficulty = scoreMatch[1];
    }

    const slug = slugify(cleanTitle) || taskId.toLowerCase();
    return {
      problemId: taskId,
      problemTitle: cleanTitle,
      problemSlug: slug,
      problemUrl:
        fallbackUrl || `https://atcoder.jp/contests/${contestId}/tasks/${taskId}`,
      difficulty,
      tags: contestId ? [contestId.toUpperCase()] : [],
      descriptionHtml,
    };
  }

  function cacheCurrentTaskIfApplicable() {
    const info = parseTaskUrlInfo();
    if (!info) return;
    try {
      const meta = parseTaskDocument(
        document,
        info.contestId,
        info.taskId,
        window.location.href
      );
      window.sessionStorage.setItem(`${CACHE_PREFIX}${info.key}`, JSON.stringify(meta));
    } catch {
      // ignore storage errors
    }
  }

  async function resolveTaskMetadata(contestId, taskId, taskUrl) {
    const key = String(taskId || '').toLowerCase();
    const cached = readCachedMeta(key);
    if (cached) return cached;

    const targetUrl =
      taskUrl || `https://atcoder.jp/contests/${contestId}/tasks/${taskId}`;
    try {
      const res = await fetch(targetUrl, { credentials: 'include' });
      if (res.ok) {
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const meta = parseTaskDocument(doc, contestId, taskId, targetUrl);
        try {
          window.sessionStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(meta));
        } catch {
          // ignore storage errors
        }
        return meta;
      }
    } catch {
      // fallback below
    }

    return {
      problemId: taskId,
      problemTitle: taskId,
      problemSlug: key || `task-${Date.now()}`,
      problemUrl: targetUrl,
      difficulty: 'Unrated',
      tags: contestId ? [contestId.toUpperCase()] : [],
      descriptionHtml: '',
    };
  }

  async function fetchSubmissionSource(contestId, submissionId) {
    const url = `https://atcoder.jp/contests/${contestId}/submissions/${submissionId}`;
    try {
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) return '';
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const pre = doc.getElementById('submission-code');
      const code = readPreElementText(pre);
      return code.trim() ? code : '';
    } catch {
      return '';
    }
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

  function isAcceptedBadge(container) {
    if (!container) return false;
    const badges = container.querySelectorAll(
      'span.label-success, span[data-original-title="Accepted"], span[title="Accepted"]'
    );
    for (const badge of badges) {
      if (/^AC$/i.test((badge.textContent || '').trim())) {
        return true;
      }
    }
    return false;
  }

  function isFinalNonAcceptedBadge(container) {
    if (!container) return false;
    const badges = container.querySelectorAll('span.label-warning, span.label-danger');
    for (const badge of badges) {
      const txt = (badge.textContent || '').trim();
      if (/^(WA|TLE|MLE|RE|CE|OLE|QLE|IE)$/i.test(txt)) {
        return true;
      }
    }
    return false;
  }

  function extractDetailPageMetadata() {
    let taskLink = null;
    let language = '';
    let runtime = '';
    let memory = '';
    let accepted = false;

    const rows = document.querySelectorAll('table tr');
    for (const row of rows) {
      const th = (row.querySelector('th')?.textContent || '').trim();
      const td = row.querySelector('td');
      if (!td) continue;
      const text = (td.textContent || '').replace(/\s+/g, ' ').trim();

      if (/^(task|問題)$/i.test(th)) {
        taskLink = td.querySelector('a[href*="/tasks/"]');
      } else if (/^(language|言語)$/i.test(th)) {
        language = text;
      } else if (/^(status|結果)$/i.test(th)) {
        accepted = isAcceptedBadge(td) || /^AC$/i.test(text);
      } else if (/^(exec time|実行時間)$/i.test(th)) {
        runtime = text;
      } else if (/^(memory|メモリ)$/i.test(th)) {
        memory = text;
      }
    }

    return { taskLink, language, runtime, memory, accepted };
  }

  async function processSubmissionsTableRow(row) {
    let subMatch = null;
    const explicitDetail = row.querySelector('a.submission-details-link');
    if (explicitDetail) {
      subMatch = /\/contests\/([^/?#]+)\/submissions\/(\d+)/i.exec(
        explicitDetail.getAttribute('href') || ''
      );
    }
    if (!subMatch) {
      const links = row.querySelectorAll('a[href*="/submissions/"]');
      for (const link of links) {
        const m = /\/contests\/([^/?#]+)\/submissions\/(\d+)/i.exec(
          link.getAttribute('href') || ''
        );
        if (m) {
          subMatch = m;
          break;
        }
      }
    }
    if (!subMatch) return;

    const contestId = subMatch[1];
    const submissionId = subMatch[2];
    if (handledSubmissionIds.has(submissionId)) return;

    const pending = readPendingSubmission();
    if (!pending) return;

    const taskLink = row.querySelector('a[href*="/tasks/"]');
    const parsedTask = taskLink
      ? parseTaskUrlInfo(new URL(taskLink.href, window.location.origin).pathname)
      : null;
    if (!parsedTask) return;

    const matchesTask =
      !pending.taskId || pending.taskId.toLowerCase() === parsedTask.taskId.toLowerCase();
    const matchesContest =
      !pending.contestId ||
      pending.contestId.toLowerCase() === parsedTask.contestId.toLowerCase();
    if (!matchesTask || !matchesContest) return;

    if (!isAcceptedBadge(row)) {
      if (isFinalNonAcceptedBadge(row)) {
        try {
          window.sessionStorage.removeItem(PENDING_KEY);
        } catch {
          // ignore
        }
        widget.setWaiting(false);
      }
      return;
    }

    handledSubmissionIds.add(submissionId);
    try {
      window.sessionStorage.removeItem(PENDING_KEY);
    } catch {
      // ignore
    }

    const cells = Array.from(row.querySelectorAll('td'));
    const language = (cells[3]?.textContent || pending.language || '').trim();
    const runtimeCell = cells.find((td) => /^\d+\s*ms$/i.test((td.textContent || '').trim()));
    const memoryCell = cells.find((td) => /^\d+\s*Ki?B$/i.test((td.textContent || '').trim()));
    const runtime = (runtimeCell?.textContent || '').replace(/\s+/g, ' ').trim();
    const memory = (memoryCell?.textContent || '').replace(/\s+/g, ' ').trim();

    const [meta, code] = await Promise.all([
      resolveTaskMetadata(parsedTask.contestId, parsedTask.taskId, taskLink.href),
      pending.code
        ? Promise.resolve(pending.code)
        : fetchSubmissionSource(contestId, submissionId),
    ]);

    if (!code || !code.trim()) return;

    await widget.performSync({
      ...meta,
      submissionId,
      code,
      language,
      runtime,
      memory,
      status: 'Accepted',
      isManual: false,
    });
  }

  async function processSubmissionDetailAutoSync() {
    const detailInfo = parseSubmissionDetailUrl();
    if (!detailInfo || handledSubmissionIds.has(detailInfo.submissionId)) return;

    const pending = readPendingSubmission();
    if (!pending) return;

    const info = extractDetailPageMetadata();
    if (!info.accepted) return;

    const parsedTask = info.taskLink
      ? parseTaskUrlInfo(new URL(info.taskLink.href, window.location.origin).pathname)
      : null;

    if (
      parsedTask &&
      pending.taskId &&
      pending.taskId.toLowerCase() !== parsedTask.taskId.toLowerCase()
    ) {
      return;
    }

    handledSubmissionIds.add(detailInfo.submissionId);
    try {
      window.sessionStorage.removeItem(PENDING_KEY);
    } catch {
      // ignore
    }

    const preCode = readPreElementText(document.getElementById('submission-code'));
    const code = preCode.trim() ? preCode : pending.code || '';
    if (!code.trim()) return;

    const meta = parsedTask
      ? await resolveTaskMetadata(parsedTask.contestId, parsedTask.taskId, info.taskLink.href)
      : {
          problemId: pending.taskId || detailInfo.submissionId,
          problemTitle: pending.taskId || `AtCoder Submission ${detailInfo.submissionId}`,
          problemSlug: (pending.taskId || `submission-${detailInfo.submissionId}`).toLowerCase(),
          problemUrl: window.location.href,
          difficulty: 'Unrated',
          tags: [detailInfo.contestId.toUpperCase()],
          descriptionHtml: '',
        };

    await widget.performSync({
      ...meta,
      submissionId: detailInfo.submissionId,
      code,
      language: info.language || pending.language || '',
      runtime: info.runtime,
      memory: info.memory,
      status: 'Accepted',
      isManual: false,
    });
  }

  async function handleManualPush() {
    const detailInfo = parseSubmissionDetailUrl();
    if (detailInfo) {
      const editor = await widget.requestEditorCode();
      const domCode = readPreElementText(document.getElementById('submission-code'));
      const code = editor.code?.trim() ? editor.code : domCode;
      const info = extractDetailPageMetadata();

      if (!code || !code.trim()) {
        widget.showToast({
          variant: 'warning',
          title: 'Source code not found',
          body: 'Could not read source code on this AtCoder submission page.',
        });
        return;
      }

      const parsedTask = info.taskLink
        ? parseTaskUrlInfo(new URL(info.taskLink.href, window.location.origin).pathname)
        : null;
      const meta = parsedTask
        ? await resolveTaskMetadata(parsedTask.contestId, parsedTask.taskId, info.taskLink.href)
        : {
            problemId: detailInfo.submissionId,
            problemTitle: `AtCoder Submission ${detailInfo.submissionId}`,
            problemSlug: `submission-${detailInfo.submissionId}`,
            problemUrl: window.location.href,
            difficulty: 'Unrated',
            tags: [detailInfo.contestId.toUpperCase()],
            descriptionHtml: '',
          };

      await widget.performSync({
        ...meta,
        submissionId: detailInfo.submissionId,
        code,
        language: info.language || editor.language || '',
        runtime: info.runtime,
        memory: info.memory,
        status: 'Accepted',
        isManual: true,
      });
      return;
    }

    const editor = await widget.requestEditorCode();
    if (!editor.code?.trim()) {
      widget.showToast({
        variant: 'warning',
        title: 'Editor code not found',
        body: 'Write your solution in the AtCoder editor or open an Accepted submission page.',
      });
      return;
    }

    const taskInfo = parseTaskUrlInfo();
    let contestId = taskInfo?.contestId || '';
    let taskId = taskInfo?.taskId || '';

    if (!taskId) {
      const contestMatch = /\/contests\/([^/?#]+)/i.exec(window.location.pathname || '');
      contestId = contestMatch ? contestMatch[1] : '';
      const taskSelect = document.querySelector('select[name="data.TaskScreenName"]');
      taskId = taskSelect?.value ? String(taskSelect.value).trim() : '';
    }

    const meta =
      contestId && taskId
        ? await resolveTaskMetadata(contestId, taskId)
        : {
            problemId: taskId,
            problemTitle: taskId || 'AtCoder Solution',
            problemSlug: (taskId || `solution-${Date.now()}`).toLowerCase(),
            problemUrl: window.location.href,
            difficulty: 'Unrated',
            tags: contestId ? [contestId.toUpperCase()] : [],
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

  let scanSubmissionsTable = null;

  const widget = window.CodeSyncWidget.create({
    platform: 'AtCoder',
    pageSource: PAGE_SOURCE,
    contentSource: CONTENT_SOURCE,
    isProblemPage,
    getProblemSlug,
    onManualPush: handleManualPush,
    onPageMessage: (msg) => {
      if (msg.type === 'ATCODER_STATUS_POLL' && typeof scanSubmissionsTable === 'function') {
        window.setTimeout(scanSubmissionsTable, 120);
      }
    },
  });

  // Cache metadata when visiting a task page
  cacheCurrentTaskIfApplicable();

  // Watch submissions table on /contests/<contest>/submissions/me for live AC verdicts
  if (isMySubmissionsPage()) {
    scanSubmissionsTable = () => {
      const rows = document.querySelectorAll('table.table tbody tr, table tbody tr');
      for (const row of Array.from(rows).slice(0, 5)) {
        processSubmissionsTableRow(row);
      }
    };

    if (readPendingSubmission()) {
      widget.setWaiting(true);
    }

    scanSubmissionsTable();
    const observeRoot = document.body || document.querySelector('table.table, table');
    if (observeRoot) {
      const observer = new MutationObserver(scanSubmissionsTable);
      observer.observe(observeRoot, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
      });
    }

    // Backup poll in case AtCoder replaces table rows before MutationObserver attaches
    let pollTicks = 0;
    const pollTimer = window.setInterval(() => {
      pollTicks += 1;
      if (!readPendingSubmission() || pollTicks > 60) {
        window.clearInterval(pollTimer);
        return;
      }
      scanSubmissionsTable();
    }, 1500);
  } else if (parseSubmissionDetailUrl()) {
    if (readPendingSubmission()) {
      widget.setWaiting(true);
    }

    processSubmissionDetailAutoSync();
    const tableTarget = document.querySelector('#main-container table, table') || document.body;
    if (tableTarget) {
      const observer = new MutationObserver(() => {
        processSubmissionDetailAutoSync();
      });
      observer.observe(tableTarget, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
      });
    }
  }
})();
