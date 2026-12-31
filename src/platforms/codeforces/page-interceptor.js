/**
 * CodeSync MAIN-world helper for Codeforces.
 * Reads full code from Ace editor / #sourceCodeTextarea / #program-source-text
 * and captures form submissions before page navigation to /my or /status.
 */
(function initCodeSyncCodeforcesInterceptor() {
  if (window.__CODESYNC_CF_INTERCEPTOR__) return;
  window.__CODESYNC_CF_INTERCEPTOR__ = true;

  const PAGE_SOURCE = 'codesync-cf-page';
  const CONTENT_SOURCE = 'codesync-cf-content';
  const utils = window.CodeSyncPageUtils;
  if (!utils) return;

  function detectCfLanguage(editorLang) {
    const select = document.querySelector('select[name="programTypeId"]');
    if (select && select.selectedIndex >= 0) {
      const optText = (select.options[select.selectedIndex]?.text || '').trim();
      if (optText) return optText;
    }

    // On a submission detail page, read language from the submission info table
    const tableCells = document.querySelectorAll('table.datatable tr:nth-child(2) td');
    if (tableCells.length >= 4) {
      const langText = (tableCells[3]?.textContent || '').trim();
      if (langText) return langText;
    }

    return editorLang || '';
  }

  let uploadedFileCode = '';

  function readCfSourceCode(base) {
    // 1. Submission view page has <pre id="program-source-text">
    const pre = document.getElementById('program-source-text');
    if (pre && pre.textContent && pre.textContent.trim()) {
      return pre.textContent;
    }
    // 2. Active Ace / textarea editor
    if (base?.code && base.code.trim()) {
      return base.code;
    }
    // 3. Uploaded source file text (if submitted via file chooser)
    return uploadedFileCode || '';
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

  // Capture source code right when user submits the Codeforces form (before navigation)
  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target instanceof HTMLFormElement ? event.target : null;
      if (!form) return;

      const isSubmitForm =
        form.classList.contains('submit-form') ||
        form.classList.contains('submitForm') ||
        /\/submit/i.test(form.action || window.location.pathname) ||
        Boolean(form.querySelector('select[name="programTypeId"]'));

      if (!isSubmitForm) return;

      const base = utils.readEditorCode();
      const code = readCfSourceCode(base);
      const language = detectCfLanguage(base.language);

      const codeInput = form.querySelector('input[name="submittedProblemCode"]');
      const indexSelect = form.querySelector('select[name="submittedProblemIndex"]');
      const contestMatch = /\/(?:contest|gym)\/(\d+)/i.exec(window.location.pathname || '');
      let problemKey = '';

      if (codeInput?.value) {
        problemKey = codeInput.value.trim().toUpperCase();
      } else if (contestMatch && indexSelect?.value) {
        problemKey = `${contestMatch[1]}${indexSelect.value.trim().toUpperCase()}`;
      } else {
        const probMatch = /\/(?:contest|gym)\/(\d+)\/problem\/([A-Za-z0-9]+)/i.exec(
          window.location.pathname || ''
        ) || /\/problemset\/problem\/(\d+)\/([A-Za-z0-9]+)/i.exec(window.location.pathname || '');
        if (probMatch) {
          problemKey = `${probMatch[1]}${probMatch[2].toUpperCase()}`;
        }
      }

      // Store pending submit even when code is empty (e.g., file upload), so the status watcher
      // can still detect the live Accepted verdict and fetch source via fetchSubmissionSource().
      try {
        utils.debug('codeforces', 'form submit captured', { problemKey, language, codeLen: code.length });
        window.sessionStorage.setItem(
          'codesync_cf_pending',
          JSON.stringify({
            code,
            language,
            problemKey,
            submittedAt: Date.now(),
          })
        );
      } catch {
        // ignore storage quota errors
      }
    },
    true
  );

  utils.attachEditorBridge(PAGE_SOURCE, CONTENT_SOURCE, (base) => ({
    code: readCfSourceCode(base),
    language: detectCfLanguage(base.language),
  }));
})();
