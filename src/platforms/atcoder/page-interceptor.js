/**
 * CodeSync MAIN-world helper for AtCoder (atcoder.jp).
 * Reads full code from Ace/CodeMirror/textarea/#submission-code and captures
 * submit form code and language into sessionStorage before navigation to /submissions/me.
 */
(function initCodeSyncAtCoderInterceptor() {
  if (window.__CODESYNC_ATCODER_INTERCEPTOR__) return;
  window.__CODESYNC_ATCODER_INTERCEPTOR__ = true;

  const PAGE_SOURCE = 'codesync-atcoder-page';
  const CONTENT_SOURCE = 'codesync-atcoder-content';
  const PENDING_KEY = 'codesync_atcoder_pending';
  const utils = window.CodeSyncPageUtils;
  if (!utils) return;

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

  function detectAtCoderLanguage(editorLang) {
    const select = document.querySelector('select[name="data.LanguageId"]');
    if (select && select.selectedIndex >= 0) {
      const optText = (select.options[select.selectedIndex]?.text || '').trim();
      if (optText) return optText;
    }

    // On submission detail pages, read language from the submission metadata table
    const rows = document.querySelectorAll('table tr');
    for (const row of rows) {
      const th = (row.querySelector('th')?.textContent || '').trim();
      if (/^(language|言語)$/i.test(th)) {
        const tdText = (row.querySelector('td')?.textContent || '').trim();
        if (tdText) return tdText;
      }
    }

    return editorLang || '';
  }

  function readAtCoderSourceCode(base) {
    // 1. Submission detail page renders full code inside #submission-code
    const submissionPre = document.getElementById('submission-code');
    if (submissionPre) {
      const preText = readPreElementText(submissionPre);
      if (preText.trim()) return preText;
    }

    // 2. Active Ace / CodeMirror / Monaco editor from shared bridge
    if (base?.code && base.code.trim()) {
      return base.code;
    }

    // 3. AtCoder plain-text fallback textarea
    const textarea = document.querySelector(
      'textarea[name="sourceCode"], #plain-textarea, textarea.plain-textarea'
    );
    if (textarea && textarea.value && textarea.value.trim()) {
      return textarea.value;
    }

    return '';
  }

  function parseContestAndTask(form) {
    const pathname = window.location.pathname || '';
    const action = form?.getAttribute('action') || '';
    const contestMatch =
      /\/contests\/([^/?#]+)/i.exec(pathname) || /\/contests\/([^/?#]+)/i.exec(action);
    const contestId = contestMatch ? contestMatch[1] : '';

    let taskId = '';
    const taskField = form?.querySelector(
      'input[name="data.TaskScreenName"], select[name="data.TaskScreenName"]'
    );
    if (taskField && taskField.value) {
      taskId = String(taskField.value).trim();
    }
    if (!taskId) {
      const taskMatch = /\/contests\/[^/]+\/tasks\/([^/?#]+)/i.exec(pathname);
      if (taskMatch) taskId = taskMatch[1];
    }

    return { contestId, taskId };
  }

  // Capture source code and language right when user submits the AtCoder form
  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target instanceof HTMLFormElement ? event.target : null;
      if (!form) return;

      const isSubmitForm =
        form.matches('form[action*="/submit"]') ||
        /\/submit\/?(\?|$)/i.test(form.action || window.location.pathname || '');
      if (!isSubmitForm) return;

      const base = utils.readEditorCode();
      const code = readAtCoderSourceCode(base);
      const language = detectAtCoderLanguage(base.language);
      const { contestId, taskId } = parseContestAndTask(form);

      if (code && code.trim()) {
        try {
          window.sessionStorage.setItem(
            PENDING_KEY,
            JSON.stringify({
              code,
              language,
              contestId,
              taskId,
              submittedAt: Date.now(),
            })
          );
        } catch {
          // ignore storage quota errors
        }
      }
    },
    true
  );

  utils.attachEditorBridge(PAGE_SOURCE, CONTENT_SOURCE, (base) => ({
    code: readAtCoderSourceCode(base),
    language: detectAtCoderLanguage(base.language),
  }));
})();
