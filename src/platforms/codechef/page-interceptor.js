/**
 * CodeSync MAIN-world interceptor for CodeChef.
 * Captures /api/ide/submit and submission status polling responses.
 */
(function initCodeSyncCodeChefInterceptor() {
  if (window.__CODESYNC_CC_INTERCEPTOR__) return;
  window.__CODESYNC_CC_INTERCEPTOR__ = true;

  const PAGE_SOURCE = 'codesync-cc-page';
  const CONTENT_SOURCE = 'codesync-cc-content';
  const utils = window.CodeSyncPageUtils;
  if (!utils) return;

  const pendingSubmissions = new Map();
  const dispatchedIds = new Set();
  let lastSubmitPayload = null;

  function parseCodeChefProblem(pathname) {
    const p = pathname || window.location.pathname || '';
    const m1 = /\/problems\/([A-Za-z0-9_]+)/i.exec(p);
    if (m1) return m1[1].toUpperCase();
    const m2 = /\/submit\/([A-Za-z0-9_]+)/i.exec(p);
    if (m2) return m2[1].toUpperCase();
    return '';
  }

  const CODECHEF_LANG_MAP = {
    4: 'Python',
    10: 'Java',
    11: 'C',
    17: 'Ruby',
    27: 'C#',
    29: 'PHP',
    41: 'C++',
    44: 'C++',
    47: 'Kotlin',
    54: 'C++',
    56: 'JavaScript',
    62: 'Java',
    63: 'C++',
    85: 'Swift',
    93: 'Rust',
    114: 'Go',
    115: 'C++',
    116: 'Python3',
    117: 'PyPy3',
  };

  function resolveCcLanguage(rawLang, editorLang) {
    if (typeof rawLang === 'number' && CODECHEF_LANG_MAP[rawLang]) {
      return CODECHEF_LANG_MAP[rawLang];
    }
    if (typeof rawLang === 'string') {
      const trimmed = rawLang.trim();
      if (/^\d+$/.test(trimmed)) {
        return CODECHEF_LANG_MAP[Number(trimmed)] || detectCcLanguage(editorLang) || '';
      }
      if (trimmed) return trimmed;
    }
    return detectCcLanguage(editorLang) || '';
  }

  function detectCcLanguage(editorLang) {
    const selectors = [
      '[class*="language-select"] [class*="singleValue"]',
      '[class*="select-language"]',
      'select[name="language"]',
      '[id*="language-select"]',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const val = el?.tagName === 'SELECT' ? el.options?.[el.selectedIndex]?.text : el?.textContent;
      if (val && val.trim().length > 0 && val.trim().length < 35) {
        return val.trim();
      }
    }
    return editorLang || '';
  }

  function isAcceptedCodeChefJson(json) {
    if (!json || typeof json !== 'object') return false;
    const rc = String(json.result_code || json.result || json.verdict || '').toLowerCase();
    const status = String(json.status || '').toLowerCase();
    if (rc === 'accepted' || rc === 'ac' || rc === 'correct answer') return true;
    if (status === 'correct answer' || status === 'accepted') return true;
    return false;
  }

  utils.hookNetwork(({ url, method, requestBody, responseJson, status }) => {
    if (!url || !responseJson) return;

    // 1. Capture submit POST
    const isSubmitPost =
      method === 'POST' &&
      /\/api\/ide\/submit|\/submit\/complete|\/submit\/?(\?|$)/i.test(url) &&
      !/run/i.test(url);

    if (isSubmitPost) {
      if (typeof status === 'number' && (status < 200 || status >= 300)) {
        window.postMessage({ source: PAGE_SOURCE, type: 'SUBMISSION_FAILED', payload: { status } }, '*');
        return;
      }
      const reqObj = utils.parseBodySafe(requestBody) || {};
      const subId = String(
        responseJson.upid || responseJson.submission_id || responseJson.id || responseJson.solution_id || ''
      );
      const editor = utils.readEditorCode();
      const record = {
        submissionId: subId,
        problemCode: (reqObj.problemCode || reqObj.problem_code || parseCodeChefProblem()).toUpperCase(),
        code: reqObj.sourceCode || reqObj.source_code || reqObj.code || editor.code || '',
        language: resolveCcLanguage(reqObj.language || reqObj.language_id, editor.language),
        submittedAt: Date.now(),
      };
      lastSubmitPayload = record;
      if (subId) pendingSubmissions.set(subId, record);
      utils.debug('codechef', 'submit captured', { subId, problemCode: record.problemCode, lang: record.language });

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

    // 2. Capture polling verdict GET
    const isPoll = /\/api\/ide\/submit|get_submission_status|submission_status/i.test(url);
    if (isPoll && isAcceptedCodeChefJson(responseJson)) {
      const subId = String(
        responseJson.upid ||
          responseJson.submission_id ||
          responseJson.id ||
          lastSubmitPayload?.submissionId ||
          `cc_${Date.now()}`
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
            problemCode: pending?.problemCode || parseCodeChefProblem(),
            code: pending?.code || responseJson.code || editor.code || '',
            language:
              pending?.language ||
              resolveCcLanguage(responseJson.language || responseJson.language_id, editor.language),
            runtime: responseJson.time ? `${responseJson.time} s` : '',
            memory: responseJson.memory ? `${responseJson.memory} MB` : '',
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
    language: detectCcLanguage(base.language) || lastSubmitPayload?.language || '',
  }));
})();
