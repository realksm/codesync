/**
 * CodeSync MAIN-world interceptor for GeeksforGeeks Practice.
 */
(function initCodeSyncGFGInterceptor() {
  if (window.__CODESYNC_GFG_INTERCEPTOR__) return;
  window.__CODESYNC_GFG_INTERCEPTOR__ = true;

  const PAGE_SOURCE = 'codesync-gfg-page';
  const CONTENT_SOURCE = 'codesync-gfg-content';
  const utils = window.CodeSyncPageUtils;
  if (!utils) return;

  const pendingSubmissions = new Map();
  const dispatchedIds = new Set();
  let lastSubmitPayload = null;

  function getSlug() {
    const match = /\/problems\/([^/?#]+)/i.exec(window.location.pathname || '');
    return match ? match[1].toLowerCase() : '';
  }

  function detectGfgLanguage(editorLang) {
    const selectors = [
      '.problems_language_dropdown__text',
      '[class*="problems_language_dropdown"] .text',
      '[class*="problems_language"] .text',
      '[class*="problems_language_dropdown"]',
      '[class*="language"] .divider.text',
      '.ui.selection.dropdown .text',
      'select[name="language"]',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const val = el?.tagName === 'SELECT' ? el.options?.[el.selectedIndex]?.text : el?.textContent;
      if (val && val.trim().length > 0 && val.trim().length < 30) {
        return val.trim();
      }
    }
    return editorLang || '';
  }

  function isGfgAcceptedJson(json) {
    if (!json || typeof json !== 'object') return false;
    const nested = json.results || json.res || json.data || json;
    const statusStr = String(nested.status || json.status || '').toUpperCase();
    const compResult = String(nested.compResult || json.compResult || '').toUpperCase();
    const msg = String(nested.message || json.message || nested.verdict || '').toLowerCase();

    if (compResult === 'S' && (statusStr === 'SUCCESS' || /solved|correct|accepted/i.test(msg))) {
      return true;
    }
    if (/problem solved successfully|correct answer/i.test(msg)) {
      return true;
    }
    if (
      typeof nested.total_correct === 'number' &&
      typeof nested.total_testcases === 'number' &&
      nested.total_testcases > 0 &&
      nested.total_correct === nested.total_testcases
    ) {
      return true;
    }
    return false;
  }

  utils.hookNetwork(({ url, method, requestBody, responseJson, status }) => {
    if (!url || (!url.startsWith('/') && !/geeksforgeeks\.org/i.test(url))) return;

    // 1. Capture submit request (ignore compile/run-only calls)
    const isSubmitUrl =
      method === 'POST' &&
      /\/submit\/?(\?|$)/i.test(url) &&
      !/compile|run|custom/i.test(url);

    if (isSubmitUrl && responseJson) {
      if (typeof status === 'number' && (status < 200 || status >= 300)) {
        window.postMessage({ source: PAGE_SOURCE, type: 'SUBMISSION_FAILED', payload: { status } }, '*');
        return;
      }
      utils.debug('gfg', 'submit intercepted', { url, responseJson });
      const reqObj = utils.parseBodySafe(requestBody) || {};
      const subId = String(
        responseJson.submission_id ||
          responseJson.res?.submission_id ||
          responseJson.id ||
          responseJson.data?.submission_id ||
          ''
      );
      const editor = utils.readEditorCode();
      const record = {
        submissionId: subId,
        code: reqObj.code || reqObj.user_code || reqObj.source_code || editor.code || '',
        language: reqObj.language || reqObj.lang || detectGfgLanguage(editor.language) || '',
        problemSlug: getSlug(),
        submittedAt: Date.now(),
      };
      lastSubmitPayload = record;
      if (subId) {
        pendingSubmissions.set(subId, record);
      }

      window.postMessage(
        {
          source: PAGE_SOURCE,
          type: 'SUBMISSION_STARTED',
          payload: record,
        },
        '*'
      );

      // Some GFG endpoints return the verdict synchronously
      if (isGfgAcceptedJson(responseJson)) {
        const key = subId || `gfg_${Date.now()}`;
        if (!dispatchedIds.has(key)) {
          dispatchedIds.add(key);
          window.postMessage(
            {
              source: PAGE_SOURCE,
              type: 'SUBMISSION_ACCEPTED',
              payload: { ...record, submissionId: key, status: 'Accepted' },
            },
            '*'
          );
        }
      }
      return;
    }

    // 2. Capture polling verdict response
    const isStatusCheck = /submission|result|status|check/i.test(url) && !/compile|run/i.test(url);
    if (isStatusCheck && responseJson && isGfgAcceptedJson(responseJson)) {
      const nested = responseJson.results || responseJson.res || responseJson.data || responseJson;
      const subId = String(
        nested.submission_id ||
          responseJson.submission_id ||
          lastSubmitPayload?.submissionId ||
          `gfg_${Date.now()}`
      );
      if (dispatchedIds.has(subId)) return;
      dispatchedIds.add(subId);

      const pending = pendingSubmissions.get(subId) || lastSubmitPayload;
      const editor = utils.readEditorCode();

      window.postMessage(
        {
          source: PAGE_SOURCE,
          type: 'SUBMISSION_ACCEPTED',
          payload: {
            submissionId: subId,
            problemSlug: pending?.problemSlug || getSlug(),
            code: pending?.code || nested.code || editor.code || '',
            language: pending?.language || nested.language || detectGfgLanguage(editor.language) || '',
            runtime: nested.time_taken ? `${nested.time_taken} s` : '',
            memory: nested.memory ? `${nested.memory}` : '',
            status: 'Accepted',
            timestamp: Date.now(),
          },
        },
        '*'
      );
    }
  });

  utils.attachEditorBridge(PAGE_SOURCE, CONTENT_SOURCE, (base) => ({
    code: base.code || lastSubmitPayload?.code || '',
    language: detectGfgLanguage(base.language) || lastSubmitPayload?.language || '',
  }));
})();
