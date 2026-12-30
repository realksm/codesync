/**
 * CodeSync ISOLATED-world adapter for CodeChef.
 */
(function initCodeSyncCodeChefContent() {
  if (window.__CODESYNC_CC_CONTENT__) return;
  window.__CODESYNC_CC_CONTENT__ = true;

  const PAGE_SOURCE = 'codesync-cc-page';
  const CONTENT_SOURCE = 'codesync-cc-content';
  if (!window.CodeSyncWidget) return;

  const metadataCache = new Map();
  const handledIds = new Set();
  let lastSubmitIntentAt = 0;
  let lastDomSyncAt = 0;

  function parseRouteInfo(pathname) {
    const p = pathname || window.location.pathname || '';
    const mPractice = /\/practice\/(?:course\/[^/]+\/[^/]+\/)?problems\/([A-Za-z0-9_]+)/i.exec(p);
    if (mPractice) return { contest: 'PRACTICE', code: mPractice[1].toUpperCase() };
    const mContest = /\/([A-Z0-9_]+)\/problems\/([A-Za-z0-9_]+)/i.exec(p);
    if (mContest && mContest[1].toLowerCase() !== 'practice') {
      return { contest: mContest[1].toUpperCase(), code: mContest[2].toUpperCase() };
    }
    const mSimple = /\/(?:problems|submit)\/([A-Za-z0-9_]+)/i.exec(p);
    if (mSimple) return { contest: 'PRACTICE', code: mSimple[1].toUpperCase() };
    return null;
  }

  function isProblemPage() {
    return Boolean(parseRouteInfo());
  }

  function getProblemSlug() {
    return parseRouteInfo()?.code?.toLowerCase() || '';
  }

  async function fetchProblemMetadata(contest, code) {
    const cacheKey = `${contest}:${code}`;
    if (metadataCache.has(cacheKey)) return metadataCache.get(cacheKey);

    const problemUrl = `https://www.codechef.com/problems/${code}`;

    try {
      const res = await fetch(
        `https://www.codechef.com/api/contests/${encodeURIComponent(contest || 'PRACTICE')}/problems/${encodeURIComponent(code)}`,
        { credentials: 'include' }
      );
      if (res.ok) {
        const json = await res.json();
        if (json && (json.problem_name || json.problem_code)) {
          const title = json.problem_name || code;
          const rating = json.difficulty_rating && Number(json.difficulty_rating) > 0
            ? String(json.difficulty_rating)
            : 'Unrated';
          const meta = {
            problemId: code,
            problemTitle: title,
            problemSlug: code.toLowerCase(),
            problemUrl,
            difficulty: rating,
            descriptionHtml: json.body || '',
            tags: Array.isArray(json.tags) ? json.tags : [],
          };
          metadataCache.set(cacheKey, meta);
          return meta;
        }
      }
    } catch {
      // Fallback to DOM below
    }

    const titleEl = document.querySelector('h1, [class*="problem-name"], [class*="problemTitle"]');
    const problemTitle = (titleEl?.textContent || '').trim() || code;
    const diffMatch = /Difficulty:\s*(\d+)/i.exec(document.body?.innerText || '');
    const descEl = document.querySelector('#problem-statement, [class*="problem-statement"]');

    const fallback = {
      problemId: code,
      problemTitle,
      problemSlug: code.toLowerCase(),
      problemUrl,
      difficulty: diffMatch ? diffMatch[1] : 'Unrated',
      descriptionHtml: descEl ? descEl.innerHTML : '',
      tags: [],
    };
    metadataCache.set(cacheKey, fallback);
    return fallback;
  }

  async function syncCcSubmission(payload, isManual = false) {
    const subId = payload.submissionId ? String(payload.submissionId) : '';
    if (!isManual && subId) {
      if (handledIds.has(subId)) return;
      handledIds.add(subId);
    }

    const info = parseRouteInfo();
    const contest = info?.contest || 'PRACTICE';
    const codeId = (payload.problemCode || info?.code || '').toUpperCase();
    if (!codeId) return;

    let code = payload.code || '';
    let language = payload.language || '';
    if (!code) {
      const editor = await widget.requestEditorCode();
      code = editor.code || '';
      if (!language) language = editor.language || '';
    }

    if (!code.trim()) {
      if (isManual) {
        widget.showToast({
          variant: 'warning',
          title: 'Editor code not found',
          body: 'Write or open your solution in the CodeChef IDE first.',
        });
      }
      return;
    }

    const meta = await fetchProblemMetadata(contest, codeId);
    await widget.performSync({
      ...meta,
      submissionId: subId,
      code,
      language,
      runtime: payload.runtime || '',
      memory: payload.memory || '',
      status: 'Accepted',
      isManual,
    });
  }

  const widget = window.CodeSyncWidget.create({
    platform: 'CodeChef',
    pageSource: PAGE_SOURCE,
    contentSource: CONTENT_SOURCE,
    isProblemPage,
    getProblemSlug,
    onManualPush: async () => {
      const editor = await widget.requestEditorCode();
      await syncCcSubmission({ code: editor.code, language: editor.language }, true);
    },
    onPageMessage: (msg) => {
      if (msg.type === 'SUBMISSION_STARTED') {
        lastSubmitIntentAt = Date.now();
        widget.setWaiting(true);
      } else if (msg.type === 'SUBMISSION_ACCEPTED') {
        syncCcSubmission(msg.payload, false);
      }
    },
  });

  // Track Submit button clicks
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const btn = target?.closest('button');
      if (!btn) return;
      const txt = (btn.textContent || '').trim().toLowerCase();
      if (txt === 'submit' || (txt.includes('submit') && !txt.includes('run'))) {
        lastSubmitIntentAt = Date.now();
        widget.setWaiting(true);
      }
    },
    true
  );

  // DOM fallback observer for "Correct Answer"
  const domObserver = new MutationObserver(() => {
    if (!isProblemPage()) return;
    if (Date.now() - lastSubmitIntentAt > 45_000) return;
    if (Date.now() - lastDomSyncAt < 8_000) return;

    const resultNode = document.querySelector(
      '[class*="status-title"], [class*="submission-result"], [class*="verdict"]'
    );
    if (resultNode && /correct answer/i.test(resultNode.textContent || '')) {
      lastDomSyncAt = Date.now();
      lastSubmitIntentAt = 0;
      syncCcSubmission({ submissionId: `cc_dom_${getProblemSlug()}_${Math.floor(Date.now() / 10000)}` }, false);
    }
  });

  if (document.body) {
    domObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
  }
})();
