/**
 * CodeSync MAIN-world page interceptor for LeetCode.
 * Runs at document_start to reliably capture:
 *  1. POST /problems/<slug>/submit/ (exact typed_code, lang, question_id, submission_id)
 *  2. GET  /submissions/detail/<id>/check/ (Accepted verdict, runtime, memory, percentiles)
 *  3. POST /graphql submissionDetails responses (modern LeetCode GraphQL verdict flow)
 *  4. On-demand Monaco Editor code reads for Manual Push (never truncated by virtualized DOM).
 */
(function initCodeSyncLeetCodeInterceptor() {
  if (window.__CODESYNC_LEETCODE_INTERCEPTOR_V2__) return;
  window.__CODESYNC_LEETCODE_INTERCEPTOR_V2__ = true;

  const PAGE_SOURCE = 'codesync-page-interceptor';
  const CONTENT_SOURCE = 'codesync-content-script';

  function debug(...args) {
    try {
      if (window.localStorage?.getItem('codesync_debug') === '1') {
        console.log('[CodeSync:leetcode]', ...args);
      }
    } catch {
      // ignore
    }
  }

  /** @type {Map<string, { typedCode: string, lang: string, questionId: string, problemSlug: string, submittedAt: number }>} */
  const pendingSubmissions = new Map();
  /** @type {Map<string, { typedCode: string, lang: string, questionId: string, submittedAt: number }>} */
  const latestBySlug = new Map();
  /** @type {Set<string>} */
  const dispatchedSubmissionIds = new Set();

  function getSlugFromPath(pathname) {
    const match = /\/problems\/([^/?#]+)/i.exec(pathname || window.location.pathname || '');
    return match ? match[1].toLowerCase() : '';
  }

  function extractUrl(input) {
    if (typeof input === 'string') return input;
    if (input instanceof URL) return input.href;
    if (input && typeof input.url === 'string') return input.url;
    return '';
  }

  function parseJsonSafe(str) {
    if (!str || typeof str !== 'string') return null;
    try {
      return JSON.parse(str);
    } catch {
      return null;
    }
  }

  /**
   * Reads the full, non-truncated code and language ID from Monaco Editor if available.
   */
  function readMonacoEditor() {
    try {
      const monacoApi = window.monaco;
      if (!monacoApi || !monacoApi.editor || typeof monacoApi.editor.getModels !== 'function') {
        return null;
      }

      const models = monacoApi.editor.getModels();
      if (!Array.isArray(models) || models.length === 0) {
        return null;
      }

      const candidates = models
        .map((model) => {
          const value = typeof model.getValue === 'function' ? model.getValue() : '';
          const langId = typeof model.getLanguageId === 'function' ? model.getLanguageId() : '';
          const uri = model.uri ? String(model.uri) : '';
          return { value, langId, uri };
        })
        .filter((m) => m.value && m.value.trim().length > 0 && m.langId !== 'plaintext');

      if (candidates.length === 0) {
        const anyNonEmpty = models
          .map((m) => ({
            value: typeof m.getValue === 'function' ? m.getValue() : '',
            langId: typeof m.getLanguageId === 'function' ? m.getLanguageId() : '',
          }))
          .find((m) => m.value && m.value.trim().length > 0);
        return anyNonEmpty ? { code: anyNonEmpty.value, language: anyNonEmpty.langId } : null;
      }

      const best = candidates[candidates.length - 1];
      return {
        code: best.value,
        language: best.langId,
      };
    } catch {
      return null;
    }
  }

  /**
   * Best-effort language detector from LeetCode UI / localStorage when Monaco reports generic IDs.
   */
  function detectLeetCodeLanguage(monacoLang) {
    try {
      const buttons = document.querySelectorAll('button');
      for (const btn of buttons) {
        const text = (btn.textContent || '').trim();
        if (
          /^(C\+\+|Java|Python3?|C|C#|JavaScript|TypeScript|PHP|Swift|Kotlin|Dart|Go|Ruby|Scala|Rust|Racket|Erlang|Elixir|MySQL|MS SQL Server|Oracle|PostgreSQL|Pandas|Bash)$/i.test(
            text
          )
        ) {
          return text;
        }
      }
    } catch {
      // ignore DOM errors
    }

    try {
      const stored = window.localStorage.getItem('global_lang');
      if (stored) {
        const parsed = parseJsonSafe(stored);
        if (typeof parsed === 'string' && parsed) return parsed;
        if (typeof stored === 'string' && stored.length < 30) return stored.replace(/^"|"$/g, '');
      }
    } catch {
      // ignore storage errors
    }

    return monacoLang || '';
  }

  function dispatchVerdict(isAccepted, payload) {
    if (!payload.submissionId) return;
    if (dispatchedSubmissionIds.has(payload.submissionId)) return;
    dispatchedSubmissionIds.add(payload.submissionId);
    debug('verdict dispatched', { isAccepted, submissionId: payload.submissionId, slug: payload.problemSlug, lang: payload.language });

    window.postMessage(
      {
        source: PAGE_SOURCE,
        type: isAccepted ? 'SUBMISSION_ACCEPTED' : 'SUBMISSION_FAILED',
        payload,
      },
      '*'
    );
  }

  function handleSubmitCapture(url, requestBodyStr, responseData) {
    const slugMatch = /\/problems\/([^/?#]+)\/submit\/?/i.exec(url);
    if (!slugMatch || !responseData || !responseData.submission_id) return;

    const reqJson = parseJsonSafe(requestBodyStr);
    const problemSlug = slugMatch[1].toLowerCase();
    const submissionId = String(responseData.submission_id);

    const record = {
      typedCode: reqJson?.typed_code || readMonacoEditor()?.code || '',
      lang: reqJson?.lang || detectLeetCodeLanguage(readMonacoEditor()?.language) || '',
      questionId: reqJson?.question_id ? String(reqJson.question_id) : '',
      problemSlug,
      submittedAt: Date.now(),
    };

    pendingSubmissions.set(submissionId, record);
    latestBySlug.set(problemSlug, record);

    if (pendingSubmissions.size > 40) {
      const oldestKey = pendingSubmissions.keys().next().value;
      pendingSubmissions.delete(oldestKey);
    }

    // Notify isolated content script immediately so it can show live status and run backup polling
    window.postMessage(
      {
        source: PAGE_SOURCE,
        type: 'SUBMISSION_STARTED',
        payload: {
          submissionId,
          problemSlug,
          code: record.typedCode,
          language: record.lang,
          questionId: record.questionId,
          submittedAt: record.submittedAt,
        },
      },
      '*'
    );
  }

  function handleCheckResponse(url, responseData) {
    const checkMatch = /\/submissions\/detail\/(\d+)\/check\/?/i.exec(url);
    if (!checkMatch || !responseData) return;

    const state = String(responseData.state || '').toUpperCase();
    if (state !== 'SUCCESS') return;

    const submissionId = String(responseData.submission_id || checkMatch[1]);
    const pending = pendingSubmissions.get(submissionId);
    const monacoData = readMonacoEditor();
    const problemSlug = pending?.problemSlug || getSlugFromPath(window.location.pathname);

    const isAccepted =
      responseData.status_code === 10 ||
      String(responseData.status_msg || '').toLowerCase() === 'accepted';

    const code =
      pending?.typedCode ||
      responseData.code ||
      monacoData?.code ||
      latestBySlug.get(problemSlug)?.typedCode ||
      '';

    const language =
      responseData.pretty_lang ||
      responseData.lang ||
      pending?.lang ||
      detectLeetCodeLanguage(monacoData?.language) ||
      '';

    dispatchVerdict(isAccepted, {
      submissionId,
      problemSlug,
      questionId: String(responseData.question_id || pending?.questionId || ''),
      status: responseData.status_msg || (isAccepted ? 'Accepted' : 'Failed'),
      statusCode: responseData.status_code,
      language,
      code,
      runtime: responseData.status_runtime || '',
      runtimePercentile:
        typeof responseData.runtime_percentile === 'number'
          ? responseData.runtime_percentile
          : null,
      memory: responseData.status_memory || '',
      memoryPercentile:
        typeof responseData.memory_percentile === 'number'
          ? responseData.memory_percentile
          : null,
      totalCorrect: responseData.total_correct ?? null,
      totalTestcases: responseData.total_testcases ?? null,
      timestamp: Date.now(),
    });
  }

  /**
   * Captures modern LeetCode GraphQL `submissionDetails` verdicts.
   * Only triggers auto-sync if the submission is fresh (submitted in this session or < 120s old).
   */
  function handleGraphqlResponse(responseData) {
    const details = responseData?.data?.submissionDetails;
    if (!details || !details.id) return;

    const submissionId = String(details.id);
    const pending = pendingSubmissions.get(submissionId);
    const subTimestampMs = typeof details.timestamp === 'number' ? details.timestamp * 1000 : 0;
    const isFresh = subTimestampMs > 0 && Date.now() - subTimestampMs < 120_000;

    // Avoid auto-pushing historical submissions when user browses old submissions tab
    if (!pending && !isFresh) return;

    const isAccepted = details.statusCode === 10;
    const problemSlug =
      details.question?.titleSlug || pending?.problemSlug || getSlugFromPath(window.location.pathname);

    dispatchVerdict(isAccepted, {
      submissionId,
      problemSlug,
      questionId: String(details.question?.questionFrontendId || details.question?.questionId || pending?.questionId || ''),
      status: isAccepted ? 'Accepted' : `Status ${details.statusCode}`,
      statusCode: details.statusCode,
      language: details.lang?.verboseName || details.lang?.name || pending?.lang || '',
      code: details.code || pending?.typedCode || readMonacoEditor()?.code || '',
      runtime: details.runtimeDisplay || '',
      runtimePercentile:
        typeof details.runtimePercentile === 'number' ? details.runtimePercentile : null,
      memory: details.memoryDisplay || '',
      memoryPercentile:
        typeof details.memoryPercentile === 'number' ? details.memoryPercentile : null,
      timestamp: Date.now(),
    });
  }

  // --- Hook window.fetch non-destructively ---
  const originalFetch = window.fetch;
  if (typeof originalFetch === 'function') {
    window.fetch = async function patchedFetch(input, init) {
      const url = extractUrl(input);
      const method = (init?.method || (input && input.method) || 'GET').toUpperCase();
      const isSubmit = method === 'POST' && /\/problems\/[^/]+\/submit\/?(\?|$)/i.test(url);
      const isCheck = /\/submissions\/detail\/\d+\/check\/?(\?|$)/i.test(url);
      const isGraphql = method === 'POST' && /\/graphql\/?(\?|$)/i.test(url);

      let requestBodyStr = '';
      if (isSubmit) {
        if (typeof init?.body === 'string') {
          requestBodyStr = init.body;
        } else if (input instanceof Request) {
          try {
            requestBodyStr = await input.clone().text();
          } catch {
            requestBodyStr = '';
          }
        }
      }

      const response = await originalFetch.apply(this, arguments);

      if (isSubmit || isCheck || isGraphql) {
        try {
          const cloned = response.clone();
          cloned
            .json()
            .then((data) => {
              if (isSubmit) handleSubmitCapture(url, requestBodyStr, data);
              if (isCheck) handleCheckResponse(url, data);
              if (isGraphql && data?.data?.submissionDetails) handleGraphqlResponse(data);
            })
            .catch(() => {});
        } catch {
          // Never interfere with LeetCode's own fetch resolution
        }
      }

      return response;
    };
  }

  // --- Hook XMLHttpRequest as fallback ---
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function patchedOpen(method, url) {
    this.__codesyncMethod = String(method || 'GET').toUpperCase();
    this.__codesyncUrl = String(url || '');
    return originalOpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function patchedSend(body) {
    const url = this.__codesyncUrl || '';
    const method = this.__codesyncMethod || 'GET';
    const isSubmit = method === 'POST' && /\/problems\/[^/]+\/submit\/?(\?|$)/i.test(url);
    const isCheck = /\/submissions\/detail\/\d+\/check\/?(\?|$)/i.test(url);
    const isGraphql = method === 'POST' && /\/graphql\/?(\?|$)/i.test(url);

    if (isSubmit || isCheck || isGraphql) {
      const bodyStr = typeof body === 'string' ? body : '';
      this.addEventListener('load', function onLoad() {
        try {
          const data = parseJsonSafe(this.responseText);
          if (isSubmit) handleSubmitCapture(url, bodyStr, data);
          if (isCheck) handleCheckResponse(url, data);
          if (isGraphql && data?.data?.submissionDetails) handleGraphqlResponse(data);
        } catch {
          // ignore
        }
      });
    }

    return originalSend.apply(this, arguments);
  };

  // --- Bridge listener for Manual Push requests from Isolated Content Script ---
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== CONTENT_SOURCE) return;

    if (msg.type === 'REQUEST_EDITOR_CODE') {
      const slug = getSlugFromPath(window.location.pathname);
      const monacoData = readMonacoEditor();
      const cached = latestBySlug.get(slug);

      let code = monacoData?.code || cached?.typedCode || '';
      if (!code) {
        try {
          const lines = document.querySelectorAll('.monaco-editor .view-lines .view-line');
          if (lines.length > 0) {
            code = Array.from(lines)
              .map((line) => line.textContent || '')
              .join('\n');
          }
        } catch {
          // ignore
        }
      }

      const language =
        detectLeetCodeLanguage(monacoData?.language) ||
        cached?.lang ||
        monacoData?.language ||
        '';

      window.postMessage(
        {
          source: PAGE_SOURCE,
          type: 'EDITOR_CODE_RESPONSE',
          payload: {
            requestId: msg.payload?.requestId,
            code,
            language,
            problemSlug: slug,
          },
        },
        '*'
      );
    }
  });
})();
