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

  let uploadedFileCode = '';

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

    // 4. Uploaded source file
    if (uploadedFileCode && uploadedFileCode.trim()) {
      return uploadedFileCode;
    }

    return '';
  }

  document.addEventListener(
    'change',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement) || target.type !== 'file') return;
      const file = target.files && target.files[0];
      if (!file || file.size > 512 * 1024) return;
      try {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            uploadedFileCode = reader.result;
          }
        };
        reader.readAsText(file);
      } catch {
        // ignore file read errors
      }
    },
    true
  );

  function parseContestAndTask(form) {
    const pathname = window.location.pathname || '';
    const action = form?.getAttribute('action') || '';
    const contestMatch =
      /\/contests\/([^/?#]+)/i.exec(pathname) || /\/contests\/([^/?#]+)/i.exec(action);
    const contestId = contestMatch ? contestMatch[1] : '';

    let taskId = '';
    const taskField = (form || document).querySelector(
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

  function capturePendingSubmit(form) {
    const base = utils.readEditorCode();
    const code = readAtCoderSourceCode(base);
    const language = detectAtCoderLanguage(base.language);
    const { contestId, taskId } = parseContestAndTask(form);

    // Always store pending state even if code is empty during capture phase (before AtCoder
    // flushes editor text into textarea[name="sourceCode"] or on file upload); /submissions/me
    // falls back to fetchSubmissionSource() automatically.
    try {
      utils.debug('atcoder', 'submit captured', { contestId, taskId, language, codeLen: code.length });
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

  // Capture source code and language on form submit
  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target instanceof HTMLFormElement ? event.target : null;
      if (!form) return;

      const isSubmitForm =
        form.matches('form[action*="/submit"]') ||
        form.classList.contains('form-code-submit') ||
        /\/submit\/?(\?|$)/i.test(form.action || window.location.pathname || '') ||
        Boolean(form.querySelector('select[name="data.LanguageId"]'));
      if (!isSubmitForm) return;

      capturePendingSubmit(form);
    },
    true
  );

  // Backup: capture #submit button click in case AtCoder submits via JS form.submit()
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const btn = target?.closest('#submit, button[type="submit"]');
      if (!btn) return;
      const form = btn.closest('form');
      const isAtCoderSubmit =
        btn.id === 'submit' ||
        Boolean(form && (form.matches('form[action*="/submit"]') || form.querySelector('select[name="data.LanguageId"]')));
      if (!isAtCoderSubmit) return;
      capturePendingSubmit(form);
    },
    true
  );

  // Notify isolated script whenever AtCoder's live /submissions/me/status/json AJAX poll completes
  utils.hookNetwork(({ url, status }) => {
    if (!url || (typeof status === 'number' && (status < 200 || status >= 300))) return;
    if (/\/submissions\/me\/status\/json/i.test(url)) {
      utils.debug('atcoder', 'status poll response received', url);
      window.postMessage({ source: PAGE_SOURCE, type: 'ATCODER_STATUS_POLL', payload: {} }, '*');
    }
  });

  utils.attachEditorBridge(PAGE_SOURCE, CONTENT_SOURCE, (base) => ({
    code: readAtCoderSourceCode(base),
    language: detectAtCoderLanguage(base.language),
  }));
})();
