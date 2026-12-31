/**
 * CodeSync MAIN-world helper for CSES (cses.fi).
 * Captures code (editor, textarea, or uploaded file) and language on /problemset/submit/<id>
 * into sessionStorage, and reads source code from <pre> blocks on /problemset/result/<subId>/.
 */
(function initCodeSyncCsesInterceptor() {
  if (window.__CODESYNC_CSES_INTERCEPTOR__) return;
  window.__CODESYNC_CSES_INTERCEPTOR__ = true;

  const PAGE_SOURCE = 'codesync-cses-page';
  const CONTENT_SOURCE = 'codesync-cses-content';
  const PENDING_KEY = 'codesync_cses_pending';
  const utils = window.CodeSyncPageUtils;
  if (!utils) return;

  let uploadedFileCode = '';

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

  function readResultPagePre() {
    const candidates = document.querySelectorAll(
      'pre.linenums, pre.prettyprint, .content pre, pre'
    );
    for (const pre of candidates) {
      const text = readPreElementText(pre);
      if (text && text.trim()) return text;
    }
    return '';
  }

  function detectCsesLanguage(editorLang) {
    const langSelect = document.querySelector('select[name="lang"]');
    if (langSelect && langSelect.selectedIndex >= 0) {
      const langText = (langSelect.options[langSelect.selectedIndex]?.text || '').trim();
      const optSelect = document.querySelector('select[name="option"]');
      const optText =
        optSelect && optSelect.selectedIndex >= 0
          ? (optSelect.options[optSelect.selectedIndex]?.text || '').trim()
          : '';
      if (optText && /pypy/i.test(optText)) return optText;
      if (langText) return langText;
    }

    // On result pages, read Language from the summary table
    const rows = document.querySelectorAll('table.summary-table tr, .content table tr, table tr');
    for (const row of rows) {
      const cells = row.querySelectorAll('th, td');
      if (cells.length >= 2) {
        const label = (cells[0].textContent || '').trim();
        if (/^language$/i.test(label)) {
          const val = (cells[1].textContent || '').trim();
          if (val) return val;
        }
      }
    }

    return editorLang || '';
  }

  function readCsesSourceCode(base) {
    // 1. Result page renders submitted source code inside <pre>
    if (/\/problemset\/result\/\d+/i.test(window.location.pathname || '')) {
      const preText = readResultPagePre();
      if (preText.trim()) return preText;
    }

    // 2. Active code editor (if a browser editor or textarea is present)
    if (base?.code && base.code.trim()) {
      return base.code;
    }

    // 3. Any generic textarea on submit page
    const textarea = document.querySelector(
      'textarea[name="code"], textarea[name="source"], form textarea'
    );
    if (textarea && textarea.value && textarea.value.trim()) {
      return textarea.value;
    }

    // 4. Uploaded file text captured from input[type="file"]
    if (uploadedFileCode && uploadedFileCode.trim()) {
      return uploadedFileCode;
    }

    return '';
  }

  // Capture text of files selected in CSES's standard file upload input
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

  // Capture code and language on submit before navigation to /problemset/result/<subId>/
  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target instanceof HTMLFormElement ? event.target : null;
      if (!form) return;

      const pathname = window.location.pathname || '';
      const isSubmitForm =
        /\/problemset\/submit\/\d+/i.test(pathname) ||
        /\/course\/send\.php/i.test(form.action || '') ||
        Boolean(form.querySelector('select[name="lang"]'));
      if (!isSubmitForm) return;

      const base = utils.readEditorCode();
      const code = readCsesSourceCode(base);
      const language = detectCsesLanguage(base.language);

      let taskId = '';
      const taskInput = form.querySelector('input[name="task"]');
      if (taskInput && taskInput.value) {
        taskId = String(taskInput.value).trim();
      }
      if (!taskId) {
        const urlMatch = /\/problemset\/(?:submit|task)\/(\d+)/i.exec(pathname);
        if (urlMatch) taskId = urlMatch[1];
      }

      try {
        utils.debug('cses', 'form submit captured', { taskId, language, codeLen: code.length });
        window.sessionStorage.setItem(
          PENDING_KEY,
          JSON.stringify({
            code,
            language,
            taskId,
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
    code: readCsesSourceCode(base),
    language: detectCsesLanguage(base.language),
  }));
})();
