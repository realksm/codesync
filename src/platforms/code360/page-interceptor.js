/**
 * CodeSync MAIN-world interceptor for Code360 / Coding Ninjas (naukri.com/code360/problems/*).
 * Hooks submit and submission polling endpoints for accepted verdicts and reads full
 * Monaco, Ace, or CodeMirror editor code along with the active language dropdown.
 */
(function initCodeSyncCode360Interceptor() {
  if (window.__CODESYNC_CODE360_INTERCEPTOR__) return;
  window.__CODESYNC_CODE360_INTERCEPTOR__ = true;

  const PAGE_SOURCE = 'codesync-code360-page';
  const CONTENT_SOURCE = 'codesync-code360-content';
  const utils = window.CodeSyncPageUtils;
  if (!utils) return;

  const pendingSubmissions = new Map();
  const dispatchedIds = new Set();
  let lastSubmitPayload = null;
  let lastSubmitIntentAt = 0;

  function getSlug() {
    const match = /\/problems\/([^/?#]+)/i.exec(window.location.pathname || '');
    if (!match) return '';
    return match[1].replace(/_\d+$/, '').toLowerCase();
  }

  function detectCode360Language(editorLang) {
    const selectors = [
      'mat-select.language-select .mat-select-value-text',
      'mat-select.language-select .mat-mdc-select-value-text',
      'mat-select.language-select',
      '[class*="language"] .mat-select-value-text',
      '[class*="language"] .mat-mdc-select-value-text',
      '[class*="language-dropdown"] [class*="selected"]',
      '[class*="language-select"] [class*="value"]',
      '[class*="lang-dropdown"]',
      '[data-testid*="language"]',
      'select[name*="lang" i]',
      '.selected-language',
    ];

    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const val =
        el?.tagName === 'SELECT'
          ? el.options?.[el.selectedIndex]?.text
          : el?.textContent;
      const cleaned = (val || '').replace(/\s+/g, ' ').trim();
      if (cleaned && cleaned.length < 40) {
        return cleaned;
      }
    }

    // Fallback scan across compact dropdown trigger elements
    try {
      const triggers = document.querySelectorAll('button, [role="combobox"], mat-select');
      for (const el of triggers) {
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (
          text.length < 36 &&
          /^(C\+\+|Python|Java|JavaScript|TypeScript|C#|Go|Rust|Kotlin|Swift|Ruby|C\b|SQL|MySQL|PostgreSQL)/i.test(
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

  function extractSubmissionNode(json) {
    if (!json || typeof json !== 'object') return null;
    const candidate =
      json.data?.submission ||
      json.data?.submission_detail ||
      json.data?.result ||
      json.submission ||
      json.result ||
      json.data ||
      json;
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      return null;
    }
    return candidate;
  }

  function isCode360AcceptedJson(json) {
    const node = extractSubmissionNode(json);
    if (!node) return false;

    if (
      node.is_accepted === true ||
      node.accepted === true ||
      node.all_passed === true ||
      node.all_test_cases_passed === true
    ) {
      return true;
    }

    const verdictFields = [
      node.verdict,
      node.submission_status,
      node.judge_status,
      node.result_status,
      node.test_case_status,
      node.status_msg,
      node.result,
      node.status,
    ];

    for (const rawField of verdictFields) {
      if (typeof rawField !== 'string') continue;
      const val = rawField.trim().toLowerCase();
      if (
        val === 'accepted' ||
        val === 'ac' ||
        val === 'correct' ||
        val === 'correct answer' ||
        val === 'all test cases passed' ||
        val === 'passed'
      ) {
        return true;
      }
    }

    const message = String(node.message || json.message || '').trim().toLowerCase();
    if (/all\s+test\s*cases?\s+passed|\baccepted\b/.test(message) && !/not\s+accepted/.test(message)) {
      return true;
    }

    const passed = Number(
      node.passed_test_cases ?? node.test_cases_passed ?? node.passed_count ?? NaN
    );
    const total = Number(
      node.total_test_cases ?? node.test_cases_count ?? node.total_count ?? NaN
    );
    if (Number.isFinite(passed) && Number.isFinite(total) && total > 0 && passed === total) {
      // Avoid matching run-only sample test cases unless explicitly marked as submission verdict
      const mode = String(node.submission_type || node.type || node.mode || '').toLowerCase();
      if (!mode || mode.includes('submit')) {
        return true;
      }
    }

    return false;
  }

  function formatRuntime(node) {
    const raw = node.execution_time ?? node.runtime ?? node.time_taken ?? node.time ?? '';
    if (raw === '' || raw === null || raw === undefined) return '';
    const str = String(raw).trim();
    if (!str) return '';
    return /[a-z]/i.test(str) ? str : `${str} ms`;
  }

  function formatMemory(node) {
    const raw = node.memory ?? node.memory_used ?? node.memory_taken ?? '';
    if (raw === '' || raw === null || raw === undefined) return '';
    const str = String(raw).trim();
    if (!str) return '';
    return /[a-z]/i.test(str) ? str : `${str} KB`;
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (event.data?.source === CONTENT_SOURCE && event.data?.type === 'SUBMIT_INTENT') {
      lastSubmitIntentAt = Date.now();
    }
  });

  utils.hookNetwork(({ url, method, requestBody, responseJson, status }) => {
    if (!url || !responseJson || typeof responseJson !== 'object') return;
    if (!url.startsWith('/') && !/(naukri\.com|codingninjas\.com|code360)/i.test(url)) return;

    const reqObj = utils.parseBodySafe(requestBody) || {};
    const reqMode = String(
      reqObj.submission_type || reqObj.type || reqObj.mode || ''
    ).toLowerCase();
    const isRunOrCompile =
      /(?:\/run|\/compile|custom_input|test_run|sample_run)/i.test(url) ||
      reqMode === 'run' ||
      reqMode === 'compile' ||
      reqObj.is_run === true;

    if (isRunOrCompile && reqObj.is_submit !== true && reqMode !== 'submit') {
      return;
    }

    // 1. Capture submit POST request
    const isSubmitPost =
      method === 'POST' &&
      (/(?:\/submit|submission|evaluate)/i.test(url) ||
        reqObj.is_submit === true ||
        reqMode === 'submit');

    if (isSubmitPost) {
      if (typeof status === 'number' && (status < 200 || status >= 300)) {
        lastSubmitIntentAt = 0;
        window.postMessage({ source: PAGE_SOURCE, type: 'SUBMISSION_FAILED', payload: { status } }, '*');
        return;
      }
      const node = extractSubmissionNode(responseJson) || responseJson;
      const subId = String(
        node.submission_id ||
          node.id ||
          responseJson.data?.submission_id ||
          responseJson.data?.id ||
          responseJson.submission_id ||
          responseJson.id ||
          responseJson.token ||
          ''
      );
      const editor = utils.readEditorCode();
      const record = {
        submissionId: subId,
        problemSlug: getSlug(),
        code:
          reqObj.code ||
          reqObj.source_code ||
          reqObj.user_code ||
          reqObj.submission_code ||
          editor.code ||
          '',
        language:
          reqObj.language ||
          reqObj.language_name ||
          reqObj.lang ||
          detectCode360Language(editor.language) ||
          '',
        submittedAt: Date.now(),
      };
      lastSubmitPayload = record;
      lastSubmitIntentAt = Date.now();
      if (subId) {
        pendingSubmissions.set(subId, record);
      }
      utils.debug('code360', 'submit captured', { subId, slug: record.problemSlug, lang: record.language });

      window.postMessage(
        {
          source: PAGE_SOURCE,
          type: 'SUBMISSION_STARTED',
          payload: record,
        },
        '*'
      );

      if (isCode360AcceptedJson(responseJson)) {
        const key = subId || `code360_${record.problemSlug}_${Date.now()}`;
        if (!dispatchedIds.has(key)) {
          dispatchedIds.add(key);
          window.postMessage(
            {
              source: PAGE_SOURCE,
              type: 'SUBMISSION_ACCEPTED',
              payload: {
                ...record,
                submissionId: key,
                runtime: formatRuntime(node),
                memory: formatMemory(node),
                status: 'Accepted',
                timestamp: Date.now(),
              },
            },
            '*'
          );
        }
      }
      return;
    }

    // 2. Capture polling verdict responses for active submissions
    const isPollUrl =
      /(?:submission|status|result|verdict|evaluate)/i.test(url) &&
      !/(?:all_submissions|submission_list|submissions_list|history)/i.test(url);

    if (!isPollUrl) return;

    const hasRecentSubmit =
      (lastSubmitPayload && Date.now() - lastSubmitPayload.submittedAt < 90_000) ||
      Date.now() - lastSubmitIntentAt < 90_000;
    if (!hasRecentSubmit) return;

    if (isCode360AcceptedJson(responseJson)) {
      const node = extractSubmissionNode(responseJson) || responseJson;
      const subId = String(
        node.submission_id ||
          node.id ||
          lastSubmitPayload?.submissionId ||
          `code360_${getSlug()}_${Date.now()}`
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
            code: pending?.code || node.code || node.source_code || editor.code || '',
            language:
              pending?.language ||
              node.language ||
              node.language_name ||
              detectCode360Language(editor.language) ||
              '',
            runtime: formatRuntime(node),
            memory: formatMemory(node),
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
    language: detectCode360Language(base.language) || lastSubmitPayload?.language || '',
  }));
})();
