/**
 * CodeSync MAIN-world interceptor for HackerRank.
 * Captures /rest/contests/<contest>/challenges/<slug>/submissions POST & GET polling responses.
 */
(function initCodeSyncHackerRankInterceptor() {
  if (window.__CODESYNC_HR_INTERCEPTOR__) return;
  window.__CODESYNC_HR_INTERCEPTOR__ = true;

  const PAGE_SOURCE = 'codesync-hr-page';
  const CONTENT_SOURCE = 'codesync-hr-content';
  const utils = window.CodeSyncPageUtils;
  if (!utils) return;

  const pendingSubmissions = new Map();
  const dispatchedIds = new Set();

  function parseChallengeFromPath(pathname) {
    const p = pathname || window.location.pathname || '';
    const mContest = /\/contests\/([^/?#]+)\/challenges\/([^/?#]+)/i.exec(p);
    if (mContest) return { contest: mContest[1], slug: mContest[2].toLowerCase() };
    const mMaster = /\/challenges\/([^/?#]+)/i.exec(p);
    if (mMaster) return { contest: 'master', slug: mMaster[1].toLowerCase() };
    return null;
  }

  function detectHrLanguage(editorLang) {
    const selectors = [
      '.select-language .css-1uccc91-singleValue',
      '[class*="select-language"] [class*="singleValue"]',
      '.custom-select.select-language [class*="singleValue"]',
      '#select-language-input',
      'select.language-select',
      'button[data-analytics="LanguageSelector"]',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const val =
        el?.tagName === 'SELECT'
          ? el.options?.[el.selectedIndex]?.text
          : el?.tagName === 'INPUT'
            ? el.value || el.getAttribute('placeholder') || el.closest('.select-language')?.textContent
            : el?.textContent;
      if (val && val.trim().length > 0 && val.trim().length < 30) {
        return val.trim();
      }
    }
    return editorLang || '';
  }

  utils.hookNetwork(({ url, method, requestBody, responseJson, status }) => {
    if (!url || !responseJson) return;

    // 1. Capture Submit POST (ignore compile_tests / run)
    const submitMatch = /\/rest\/contests\/([^/]+)\/challenges\/([^/]+)\/submissions\/?(\?|$)/i.exec(
      url
    );
    if (method === 'POST' && submitMatch) {
      if (typeof status === 'number' && (status < 200 || status >= 300)) {
        window.postMessage({ source: PAGE_SOURCE, type: 'SUBMISSION_FAILED', payload: { status } }, '*');
        return;
      }
      const reqObj = utils.parseBodySafe(requestBody) || {};
      const model = responseJson.model || responseJson;
      const subId = String(model?.id || '');
      const editor = utils.readEditorCode();

      const record = {
        submissionId: subId,
        contest: submitMatch[1],
        problemSlug: submitMatch[2].toLowerCase(),
        code: reqObj.code || reqObj.source_code || model?.code || editor.code || '',
        language: reqObj.language || model?.language || detectHrLanguage(editor.language) || '',
        submittedAt: Date.now(),
      };
      if (subId) pendingSubmissions.set(subId, record);
      utils.debug('hackerrank', 'submit captured', { subId, slug: record.problemSlug, lang: record.language });

      window.postMessage(
        {
          source: PAGE_SOURCE,
          type: 'SUBMISSION_STARTED',
          payload: record,
        },
        '*'
      );
      return;
    }

    // 2. Capture Submit Polling GET response
    const pollMatch = /\/rest\/contests\/([^/]+)\/challenges\/([^/]+)\/submissions\/(\d+)/i.exec(
      url
    );
    if (method === 'GET' && pollMatch) {
      const model = responseJson.model || responseJson;
      if (!model) return;

      const subId = String(model.id || pollMatch[3]);
      const statusText = String(model.status || '').trim();
      const inQueue = model.in_queue === true || /processing|queued|running/i.test(statusText);
      if (inQueue) return;

      if (dispatchedIds.has(subId)) return;

      const isAccepted =
        statusText.toLowerCase() === 'accepted' ||
        (model.status_code === 2 && model.score > 0);

      // Only auto-push submissions initiated in this session (avoid old Submissions tab browsing)
      const pending = pendingSubmissions.get(subId);
      const createdAtMs = typeof model.created_at === 'number' ? model.created_at * 1000 : 0;
      const isFresh = Boolean(pending) || (createdAtMs > 0 && Date.now() - createdAtMs < 120_000);
      if (!isFresh) return;

      dispatchedIds.add(subId);

      const editor = utils.readEditorCode();
      const info = parseChallengeFromPath();

      window.postMessage(
        {
          source: PAGE_SOURCE,
          type: isAccepted ? 'SUBMISSION_ACCEPTED' : 'SUBMISSION_FAILED',
          payload: {
            submissionId: subId,
            contest: pending?.contest || pollMatch[1] || info?.contest || 'master',
            problemSlug: pending?.problemSlug || pollMatch[2].toLowerCase() || info?.slug || '',
            code: model.code || pending?.code || editor.code || '',
            language: model.language || pending?.language || detectHrLanguage(editor.language) || '',
            status: statusText || (isAccepted ? 'Accepted' : 'Failed'),
            timestamp: Date.now(),
          },
        },
        '*'
      );
    }
  });

  utils.attachEditorBridge(PAGE_SOURCE, CONTENT_SOURCE, (base) => ({
    code: base.code,
    language: detectHrLanguage(base.language),
  }));
})();
