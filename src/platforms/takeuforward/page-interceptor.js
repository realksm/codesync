/**
 * CodeSync MAIN-world interceptor for TakeUForward (takeuforward.org / tuf.plus).
 * Captures Monaco editor code, language selection, and submit/judge Accepted verdicts.
 */
(function initCodeSyncTakeUForwardInterceptor() {
  if (window.__CODESYNC_TUF_INTERCEPTOR__) return;
  window.__CODESYNC_TUF_INTERCEPTOR__ = true;

  const PAGE_SOURCE = 'codesync-tuf-page';
  const CONTENT_SOURCE = 'codesync-tuf-content';
  const utils = window.CodeSyncPageUtils;
  if (!utils) return;

  const IGNORED_PATH_SEGMENTS = new Set([
    'plus',
    'dsa',
    'data-structures-and-algorithm',
    'sql',
    'oops',
    'lld',
    'hld',
    'system-design',
    'practice',
    'problems',
    'problem',
    'topics',
    'sheets',
    'dashboard',
    'roadmap',
    'home',
    'login',
    'signup',
    'pricing',
    'profile',
    'submissions',
    'editorial',
    'description',
    'hints',
    'notes',
    'solutions',
    'discussion',
    'discuss',
  ]);

  const JUDGE0_LANG_MAP = {
    45: 'Assembly',
    46: 'Bash',
    50: 'C',
    51: 'C#',
    52: 'C++',
    53: 'C++',
    54: 'C++',
    60: 'Go',
    62: 'Java',
    63: 'JavaScript',
    68: 'PHP',
    70: 'Python',
    71: 'Python3',
    72: 'Ruby',
    73: 'Rust',
    74: 'TypeScript',
    75: 'C',
    76: 'C++',
    78: 'Kotlin',
    82: 'SQL',
    83: 'Swift',
    91: 'Java',
    92: 'Python3',
    93: 'JavaScript',
    94: 'TypeScript',
    95: 'Go',
    100: 'Python3',
    102: 'JavaScript',
    105: 'C++',
  };

  const pendingSubmissions = new Map();
  const dispatchedIds = new Set();
  let lastSubmitIntentAt = 0;
  let lastSubmitPayload = null;
  let lastDispatchedHash = '';

  function getSlug() {
    const pathname = window.location.pathname || '';
    const directMatch = /\/problems\/([^/?#]+)/i.exec(pathname);
    if (directMatch && !IGNORED_PATH_SEGMENTS.has(directMatch[1].toLowerCase())) {
      return directMatch[1].toLowerCase();
    }

    const segments = pathname
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    for (let i = segments.length - 1; i >= 0; i -= 1) {
      const seg = segments[i].toLowerCase();
      if (!IGNORED_PATH_SEGMENTS.has(seg)) {
        return seg;
      }
    }
    return '';
  }

  function resolveRawLanguage(rawLang) {
    if (typeof rawLang === 'number' && JUDGE0_LANG_MAP[rawLang]) {
      return JUDGE0_LANG_MAP[rawLang];
    }
    if (typeof rawLang === 'string') {
      const trimmed = rawLang.trim();
      if (/^\d+$/.test(trimmed) && JUDGE0_LANG_MAP[Number(trimmed)]) {
        return JUDGE0_LANG_MAP[Number(trimmed)];
      }
      if (trimmed) return trimmed;
    }
    return '';
  }

  function detectTufLanguage(editorLang) {
    try {
      const ariaBtn = document.querySelector('button[aria-label="Programming language"]');
      if (ariaBtn) {
        const text = (ariaBtn.textContent || '').trim();
        if (text && text.length < 30) return text;
      }
      const controls = document.querySelectorAll(
        'select, button[role="combobox"], [data-testid*="lang"], [class*="language"] button, [class*="lang"] button, button'
      );
      for (const el of controls) {
        const text =
          el.tagName === 'SELECT'
            ? (el.options?.[el.selectedIndex]?.text || '').trim()
            : (el.textContent || '').trim();
        if (
          /^(C\+\+|C\+\+\s*\d+|CPP|Java|Java\s*\d+|Python|Python\s*3|Python3|JavaScript|TypeScript|C#|Go|Golang|Rust|Kotlin|Swift|Ruby|PHP|C|SQL|MySQL|PostgreSQL|Oracle)$/i.test(
            text
          )
        ) {
          return text;
        }
      }
    } catch {
      // ignore
    }
    return editorLang || '';
  }

  function isAcceptedTestItem(item) {
    if (!item || typeof item !== 'object') return false;
    if (item.passed === true || item.isPassed === true || item.accepted === true) return true;
    const statusId = item.status?.id ?? item.status_id ?? item.statusId;
    if (Number(statusId) === 3) return true;
    const statusText = String(
      item.status?.description || item.status || item.verdict || item.result || ''
    )
      .trim()
      .toLowerCase();
    return statusText === 'accepted' || statusText === 'ac' || statusText === 'passed' || statusText === 'correct';
  }

  function isAcceptedResponse(json) {
    if (!json || typeof json !== 'object') return false;
    const data = json.data || json.result || json.submission || json;
    if (!data || typeof data !== 'object') return false;

    if (
      data.accepted === true ||
      data.isAccepted === true ||
      data.is_accepted === true ||
      data.allPassed === true ||
      data.all_passed === true ||
      data.allTestCasesPassed === true ||
      data.all_test_cases_passed === true
    ) {
      return true;
    }

    const statusId = data.status?.id ?? data.status_id ?? data.statusId ?? json.status_id;
    if (Number(statusId) === 3) return true;

    const statusStr = String(
      data.status?.description ||
        data.verdict ||
        data.status ||
        data.result ||
        data.message ||
        json.verdict ||
        json.message ||
        ''
    )
      .trim()
      .toLowerCase();

    if (
      statusStr === 'accepted' ||
      statusStr === 'ac' ||
      /all test cases passed|accepted|solved successfully|correct answer/i.test(statusStr)
    ) {
      if (!/not accepted|wrong|failed|error|tle|mle/i.test(statusStr)) {
        return true;
      }
    }

    const passedCount =
      data.passedTestCases ??
      data.passed_test_cases ??
      data.passedCount ??
      data.passed_count ??
      data.testCasesPassed ??
      data.total_correct ??
      data.passed;
    const totalCount =
      data.totalTestCases ??
      data.total_test_cases ??
      data.totalCount ??
      data.total_count ??
      data.total_testcases ??
      data.total;

    if (
      typeof passedCount === 'number' &&
      typeof totalCount === 'number' &&
      totalCount > 0 &&
      passedCount === totalCount
    ) {
      return true;
    }

    const testList =
      (Array.isArray(data.testResults) && data.testResults) ||
      (Array.isArray(data.testCases) && data.testCases) ||
      (Array.isArray(data.test_cases) && data.test_cases) ||
      (Array.isArray(data.results) && data.results) ||
      null;

    if (testList && testList.length > 0 && testList.every(isAcceptedTestItem)) {
      return true;
    }

    return false;
  }

  function extractRuntime(json) {
    const data = json?.data || json?.result || json?.submission || json || {};
    const raw =
      data.runtime ?? data.executionTime ?? data.execution_time ?? data.time ?? data.timeTaken ?? '';
    if (raw === '' || raw === null || raw === undefined) return '';
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return raw < 10 ? `${raw} s` : `${raw} ms`;
    }
    return String(raw).trim();
  }

  function extractMemory(json) {
    const data = json?.data || json?.result || json?.submission || json || {};
    const raw = data.memory ?? data.memoryUsed ?? data.memory_used ?? '';
    if (raw === '' || raw === null || raw === undefined) return '';
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return raw > 1000 ? `${(raw / 1024).toFixed(1)} MB` : `${raw} KB`;
    }
    return String(raw).trim();
  }

  function emitAccepted({ submissionId, problemSlug, code, language, runtime, memory }) {
    const slug = problemSlug || getSlug();
    if (!slug) return;

    const cleanId = submissionId ? String(submissionId) : '';
    if (cleanId && dispatchedIds.has(cleanId)) return;

    const dedupHash = `${slug}:${(code || '').length}:${Math.floor(Date.now() / 10000)}`;
    if (!cleanId && dedupHash === lastDispatchedHash) return;

    if (cleanId) dispatchedIds.add(cleanId);
    lastDispatchedHash = dedupHash;

    window.postMessage(
      {
        source: PAGE_SOURCE,
        type: 'SUBMISSION_ACCEPTED',
        payload: {
          submissionId: cleanId || `tuf_${slug}_${Date.now()}`,
          problemSlug: slug,
          code: code || '',
          language: language || '',
          runtime: runtime || '',
          memory: memory || '',
          status: 'Accepted',
          timestamp: Date.now(),
        },
      },
      '*'
    );
  }

  // Receive submit button click signal from isolated content script
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (event.data?.source === CONTENT_SOURCE && event.data?.type === 'SUBMIT_INTENT') {
      lastSubmitIntentAt = Date.now();
    }
  });

  utils.hookNetwork(({ url, method, requestBody, responseJson, status }) => {
    if (!url || !responseJson) return;
    const slug = getSlug();
    if (!slug) return;

    const reqObj = utils.parseBodySafe(requestBody) || {};
    const reqData = reqObj.data || reqObj;
    const reqCode =
      (typeof reqData.code === 'string' && reqData.code) ||
      (typeof reqData.source_code === 'string' && reqData.source_code) ||
      (typeof reqData.sourceCode === 'string' && reqData.sourceCode) ||
      (typeof reqData.user_code === 'string' && reqData.user_code) ||
      '';
    const hasCode = Boolean(reqCode);

    const explicitSubmit =
      reqData.isSubmit === true ||
      reqData.submit === true ||
      reqData.is_submit === true ||
      String(reqData.mode || reqData.type || reqData.action || '').toLowerCase() === 'submit';

    const looksLikeRunOnly =
      !explicitSubmit &&
      (/\/(run|compile|execute|test-?case|custom-?input|dry-?run)/i.test(url) ||
        String(reqData.mode || reqData.type || reqData.action || '').toLowerCase() === 'run');

    if (looksLikeRunOnly) return;

    const recentSubmitIntent = Date.now() - lastSubmitIntentAt < 35_000;
    const isSubmitPost =
      method === 'POST' &&
      (explicitSubmit ||
        /\/(submit|submissions|judge|evaluate)\b/i.test(url) ||
        (hasCode && recentSubmitIntent));

    if (isSubmitPost) {
      const respErrorMsg = String(responseJson.message || responseJson.error || responseJson.data?.message || '');
      const isHttpError = typeof status === 'number' && (status < 200 || status >= 300);
      const isRejected =
        isHttpError ||
        responseJson.success === false ||
        responseJson.ok === false ||
        /too frequently|rate limit|please wait|try again|throttl/i.test(respErrorMsg);

      if (isRejected) {
        utils.debug('takeuforward', 'submit rejected/throttled', { status, url, respErrorMsg });
        lastSubmitIntentAt = 0;
        window.postMessage(
          {
            source: PAGE_SOURCE,
            type: 'SUBMISSION_FAILED',
            payload: { status, message: respErrorMsg },
          },
          '*'
        );
        return;
      }
      const respData = responseJson.data || responseJson.result || responseJson;
      const subId = String(
        respData?.submissionId ||
          respData?.submission_id ||
          respData?.id ||
          respData?._id ||
          respData?.token ||
          responseJson.submissionId ||
          responseJson.submission_id ||
          responseJson.id ||
          ''
      );
      const editor = utils.readEditorCode();
      const rawLang =
        reqData.language ||
        reqData.lang ||
        reqData.language_name ||
        reqData.languageName ||
        reqData.language_id ||
        reqData.languageId;
      const record = {
        submissionId: subId,
        problemSlug: slug,
        code: reqCode || editor.code || '',
        language: resolveRawLanguage(rawLang) || detectTufLanguage(editor.language) || '',
        submittedAt: Date.now(),
      };
      lastSubmitPayload = record;
      if (subId) {
        pendingSubmissions.set(subId, record);
      }
      utils.debug('takeuforward', 'submit captured', { subId, slug: record.problemSlug, lang: record.language });

      window.postMessage(
        {
          source: PAGE_SOURCE,
          type: 'SUBMISSION_STARTED',
          payload: record,
        },
        '*'
      );

      if (isAcceptedResponse(responseJson)) {
        emitAccepted({
          ...record,
          runtime: extractRuntime(responseJson),
          memory: extractMemory(responseJson),
        });
      }
      return;
    }

    // Async polling response after a Submit
    if (typeof status === 'number' && (status < 200 || status >= 300)) return;
    const isPollUrl = /submission|status|result|verdict|judge|check/i.test(url);
    const hasRecentSubmit =
      recentSubmitIntent ||
      (lastSubmitPayload && Date.now() - lastSubmitPayload.submittedAt < 60_000);

    if (isPollUrl && hasRecentSubmit && isAcceptedResponse(responseJson)) {
      const respData = responseJson.data || responseJson.result || responseJson;
      const subId = String(
        respData?.submissionId ||
          respData?.submission_id ||
          respData?.id ||
          respData?._id ||
          lastSubmitPayload?.submissionId ||
          ''
      );
      const pending = (subId && pendingSubmissions.get(subId)) || lastSubmitPayload;
      const editor = utils.readEditorCode();
      const respLang = resolveRawLanguage(
        respData?.language || respData?.lang || respData?.language_id || respData?.languageId
      );

      emitAccepted({
        submissionId: subId,
        problemSlug: pending?.problemSlug || slug,
        code: pending?.code || respData?.code || respData?.source_code || editor.code || '',
        language: pending?.language || respLang || detectTufLanguage(editor.language) || '',
        runtime: extractRuntime(responseJson),
        memory: extractMemory(responseJson),
      });
    }
  });

  utils.attachEditorBridge(PAGE_SOURCE, CONTENT_SOURCE, (base) => ({
    code: base.code || lastSubmitPayload?.code || '',
    language: detectTufLanguage(base.language) || lastSubmitPayload?.language || '',
  }));
})();
