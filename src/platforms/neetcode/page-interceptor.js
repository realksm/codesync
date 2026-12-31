/**
 * CodeSync MAIN-world interceptor for NeetCode (neetcode.io).
 */
(function initCodeSyncNeetCodeInterceptor() {
  if (window.__CODESYNC_NEETCODE_INTERCEPTOR__) return;
  window.__CODESYNC_NEETCODE_INTERCEPTOR__ = true;

  const PAGE_SOURCE = 'codesync-neetcode-page';
  const CONTENT_SOURCE = 'codesync-neetcode-content';
  const utils = window.CodeSyncPageUtils;
  if (!utils) return;

  let lastSubmitIntentAt = 0;
  let lastDispatchedHash = '';

  function getSlug() {
    const match = /\/problems\/([^/?#]+)/i.exec(window.location.pathname || '');
    return match ? match[1].toLowerCase() : '';
  }

  function detectNeetCodeLanguage(editorLang) {
    try {
      const ariaBtn = document.querySelector('button[aria-label^="Language:"]');
      if (ariaBtn) {
        const text = (ariaBtn.textContent || ariaBtn.getAttribute('aria-label') || '')
          .replace(/^Language:\s*/i, '')
          .trim();
        if (text && text.length < 30) return text;
      }
      const buttons = document.querySelectorAll('button, select');
      for (const el of buttons) {
        const text =
          el.tagName === 'SELECT'
            ? (el.options?.[el.selectedIndex]?.text || '').trim()
            : (el.textContent || '').trim();
        if (
          /^(Python|Python3|Java|C\+\+|JavaScript|TypeScript|C#|Go|Swift|Kotlin|Rust|Ruby|C|Dart|Scala|PHP)$/i.test(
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

  function isAcceptedResponse(json) {
    if (!json || typeof json !== 'object') return false;
    const data = json.result || json.data || json;
    if (data.accepted === true || data.allPassed === true || data.isAccepted === true) return true;
    if (String(data.status || data.verdict || '').toLowerCase() === 'accepted') return true;
    if (data.passed === true && data.failed === 0) return true;
    if (
      typeof data.passedCount === 'number' &&
      typeof data.totalCount === 'number' &&
      data.totalCount > 0 &&
      data.passedCount === data.totalCount
    ) {
      return true;
    }
    return false;
  }

  // Receive submit button click signal from isolated content script
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (event.data?.source === CONTENT_SOURCE && event.data?.type === 'SUBMIT_INTENT') {
      lastSubmitIntentAt = Date.now();
    }
  });

  utils.hookNetwork(({ url, method, requestBody, responseJson, status }) => {
    if (method !== 'POST' || !responseJson) return;
    const slug = getSlug();
    if (!slug) return;

    const reqObj = utils.parseBodySafe(requestBody) || {};
    const reqData = reqObj.data || reqObj;
    const reqCode =
      (typeof reqData.code === 'string' && reqData.code) ||
      (typeof reqData.source_code === 'string' && reqData.source_code) ||
      (typeof reqData.sourceCode === 'string' && reqData.sourceCode) ||
      '';
    const hasCode = Boolean(reqCode);
    const looksLikeSubmit =
      reqData.isSubmit === true ||
      reqData.isSubmission === true ||
      reqData.submit === true ||
      String(reqData.mode || reqData.type || '').toLowerCase() === 'submit' ||
      /submit/i.test(url) ||
      (hasCode && Date.now() - lastSubmitIntentAt < 30_000);

    if (!looksLikeSubmit) return;

    if (typeof status === 'number' && (status < 200 || status >= 300)) {
      lastSubmitIntentAt = 0;
      window.postMessage({ source: PAGE_SOURCE, type: 'SUBMISSION_FAILED', payload: { status } }, '*');
      return;
    }

    utils.debug('neetcode', 'submit response', { url, accepted: isAcceptedResponse(responseJson) });

    if (isAcceptedResponse(responseJson)) {
      const editor = utils.readEditorCode();
      const code = reqCode || editor.code || '';
      const language = reqData.language || reqData.lang || detectNeetCodeLanguage(editor.language) || '';
      const dedupHash = `${slug}:${code.length}:${Math.floor(Date.now() / 10000)}`;
      if (dedupHash === lastDispatchedHash) return;
      lastDispatchedHash = dedupHash;

      window.postMessage(
        {
          source: PAGE_SOURCE,
          type: 'SUBMISSION_ACCEPTED',
          payload: {
            submissionId: `nc_${slug}_${Date.now()}`,
            problemSlug: slug,
            code,
            language,
            status: 'Accepted',
            timestamp: Date.now(),
          },
        },
        '*'
      );
    }
  });

  utils.attachEditorBridge(PAGE_SOURCE, CONTENT_SOURCE, (base) => ({
    code: base.code,
    language: detectNeetCodeLanguage(base.language),
  }));
})();
