/**
 * Shared MAIN-world utilities for reading full code from web code editors
 * (Monaco, Ace, CodeMirror 5, CodeMirror 6, Textarea) and hooking fetch/XHR.
 */
(function initCodeSyncPageUtils() {
  if (window.CodeSyncPageUtils) return;

  function isDebugEnabled() {
    try {
      return window.localStorage?.getItem('codesync_debug') === '1';
    } catch {
      return false;
    }
  }

  function debug(tag, ...args) {
    if (!isDebugEnabled()) return;
    try {
      console.log(`[CodeSync:${tag}]`, ...args);
    } catch {
      // ignore console errors
    }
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

  function parseBodySafe(bodyStr) {
    if (!bodyStr || typeof bodyStr !== 'string') return null;
    const json = parseJsonSafe(bodyStr);
    if (json) return json;

    // Handle application/x-www-form-urlencoded payloads
    if (bodyStr.includes('=')) {
      try {
        const params = new URLSearchParams(bodyStr);
        const obj = {};
        for (const [k, v] of params.entries()) {
          obj[k] = v;
        }
        if (Object.keys(obj).length > 0) return obj;
      } catch {
        // ignore
      }
    }
    return null;
  }

  /**
   * Reads the full, non-truncated source code from whichever code editor is active on the page.
   * Supports Monaco, Ace, CodeMirror 5, CodeMirror 6, and standard <textarea> editors.
   */
  function readEditorCode() {
    // 1. Monaco Editor (LeetCode, NeetCode, HackerRank, CodeChef)
    try {
      const monacoApi = window.monaco;
      if (monacoApi?.editor && typeof monacoApi.editor.getModels === 'function') {
        const models = monacoApi.editor.getModels();
        if (Array.isArray(models) && models.length > 0) {
          const allNonEmpty = models
            .map((m) => ({
              value: typeof m.getValue === 'function' ? m.getValue() : '',
              langId: typeof m.getLanguageId === 'function' ? m.getLanguageId() : '',
            }))
            .filter((m) => m.value && m.value.trim().length > 0);

          const codeModels = allNonEmpty.filter(
            (m) => m.langId !== 'plaintext' && m.langId !== 'json' && m.langId !== 'markdown'
          );
          if (codeModels.length > 0) {
            const best = codeModels[codeModels.length - 1];
            return { code: best.value, language: best.langId, editor: 'monaco' };
          }
          const nonPlain = allNonEmpty.filter((m) => m.langId !== 'plaintext');
          if (nonPlain.length > 0) {
            const best = nonPlain[nonPlain.length - 1];
            return { code: best.value, language: best.langId, editor: 'monaco' };
          }
          if (allNonEmpty.length > 0) {
            const fallback = allNonEmpty[0];
            return { code: fallback.value, language: fallback.langId, editor: 'monaco' };
          }
        }
      }
    } catch {
      // continue to next editor
    }

    // 2. Ace Editor (GeeksforGeeks, Codeforces, HackerRank, CodeChef)
    try {
      const aceEl = document.querySelector('.ace_editor');
      if (aceEl) {
        if (aceEl.env?.editor && typeof aceEl.env.editor.getValue === 'function') {
          const code = aceEl.env.editor.getValue();
          if (code && code.trim()) {
            const modeId = aceEl.env.editor.session?.getMode?.()?.$id || '';
            const lang = modeId.split('/').pop() || '';
            return { code, language: lang, editor: 'ace' };
          }
        }
        if (window.ace && typeof window.ace.edit === 'function') {
          const ed = window.ace.edit(aceEl);
          const code = ed?.getValue?.() || '';
          if (code.trim()) {
            const modeId = ed.session?.getMode?.()?.$id || '';
            const lang = modeId.split('/').pop() || '';
            return { code, language: lang, editor: 'ace' };
          }
        }
      }
    } catch {
      // continue
    }

    // 3. CodeMirror 5
    try {
      const cmEls = document.querySelectorAll('.CodeMirror');
      for (const cmEl of cmEls) {
        const cm = cmEl.CodeMirror;
        if (cm && typeof cm.getValue === 'function') {
          const code = cm.getValue();
          if (code && code.trim()) {
            const mode = cm.getOption?.('mode');
            const lang = typeof mode === 'string' ? mode : mode?.name || '';
            return { code, language: lang, editor: 'codemirror5' };
          }
        }
      }
    } catch {
      // continue
    }

    // 4. CodeMirror 6
    try {
      const cm6El = document.querySelector('.cm-content');
      if (cm6El) {
        const view = cm6El.cmView?.view || cm6El.closest('.cm-editor')?.cmView?.view;
        const docText = view?.state?.doc?.toString?.();
        if (docText && docText.trim()) {
          return { code: docText, language: '', editor: 'codemirror6' };
        }
        const lines = cm6El.querySelectorAll('.cm-line');
        if (lines.length > 0) {
          const text = Array.from(lines)
            .map((l) => l.textContent || '')
            .join('\n');
          if (text.trim()) return { code: text, language: '', editor: 'codemirror6-dom' };
        }
      }
    } catch {
      // continue
    }

    // 5. Standard Textarea (Codeforces classic submit)
    try {
      const textarea = document.querySelector(
        '#sourceCodeTextarea, textarea[name="source"], textarea[name="code"], textarea.code-editor'
      );
      if (textarea && textarea.value && textarea.value.trim()) {
        return { code: textarea.value, language: '', editor: 'textarea' };
      }
    } catch {
      // continue
    }

    // 6. Last-resort DOM fallback for Monaco / Ace lines
    try {
      const monacoLines = document.querySelectorAll('.monaco-editor .view-lines .view-line');
      if (monacoLines.length > 0) {
        const code = Array.from(monacoLines)
          .map((l) => l.textContent || '')
          .join('\n');
        if (code.trim()) return { code, language: '', editor: 'monaco-dom' };
      }
      const aceLines = document.querySelectorAll('.ace_editor .ace_line');
      if (aceLines.length > 0) {
        const code = Array.from(aceLines)
          .map((l) => l.textContent || '')
          .join('\n');
        if (code.trim()) return { code, language: '', editor: 'ace-dom' };
      }
    } catch {
      // ignore
    }

    return { code: '', language: '', editor: 'none' };
  }

  /**
   * Registers non-destructive fetch & XHR interceptors.
   *
   * @param {(info: { url: string, method: string, requestBody: string, responseText: string, responseJson: any, status: number }) => void} onResponse
   */
  function hookNetwork(onResponse) {
    if (typeof onResponse !== 'function') return;

    const origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      window.fetch = async function codesyncPatchedFetch(input, init) {
        const url = extractUrl(input);
        const method = (init?.method || (input && input.method) || 'GET').toUpperCase();

        let requestBody = '';
        if (typeof init?.body === 'string') {
          requestBody = init.body;
        } else if (init?.body instanceof URLSearchParams) {
          requestBody = init.body.toString();
        } else if (input instanceof Request && method !== 'GET' && method !== 'HEAD') {
          try {
            requestBody = await input.clone().text();
          } catch {
            requestBody = '';
          }
        }

        const response = await origFetch.apply(this, arguments);

        try {
          const cloned = response.clone();
          cloned
            .text()
            .then((responseText) => {
              onResponse({
                url,
                method,
                requestBody,
                responseText,
                responseJson: parseJsonSafe(responseText),
                status: response.status,
              });
            })
            .catch(() => {});
        } catch {
          // Never disrupt host page fetch
        }

        return response;
      };
    }

    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function codesyncPatchedOpen(method, url) {
      this.__csMethod = String(method || 'GET').toUpperCase();
      this.__csUrl = String(url || '');
      return origOpen.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function codesyncPatchedSend(body) {
      const url = this.__csUrl || '';
      const method = this.__csMethod || 'GET';
      const requestBody =
        typeof body === 'string'
          ? body
          : body instanceof URLSearchParams
            ? body.toString()
            : '';

      this.addEventListener('load', function onLoad() {
        try {
          const responseText = typeof this.responseText === 'string' ? this.responseText : '';
          onResponse({
            url,
            method,
            requestBody,
            responseText,
            responseJson: parseJsonSafe(responseText),
            status: this.status,
          });
        } catch {
          // ignore
        }
      });

      return origSend.apply(this, arguments);
    };
  }

  /**
   * Answers REQUEST_EDITOR_CODE bridge requests from the ISOLATED content script.
   *
   * @param {string} pageSource
   * @param {string} contentSource
   * @param {() => { code?: string, language?: string }} [customReader]
   */
  function attachEditorBridge(pageSource, contentSource, customReader) {
    window.addEventListener('message', (event) => {
      if (event.source !== window) return;
      const msg = event.data;
      if (!msg || msg.source !== contentSource || msg.type !== 'REQUEST_EDITOR_CODE') return;

      const base = readEditorCode();
      const custom = typeof customReader === 'function' ? customReader(base) || {} : {};

      window.postMessage(
        {
          source: pageSource,
          type: 'EDITOR_CODE_RESPONSE',
          payload: {
            requestId: msg.payload?.requestId,
            code: custom.code || base.code || '',
            language: custom.language || base.language || '',
          },
        },
        '*'
      );
    });
  }

  window.CodeSyncPageUtils = {
    isDebugEnabled,
    debug,
    extractUrl,
    parseJsonSafe,
    parseBodySafe,
    readEditorCode,
    hookNetwork,
    attachEditorBridge,
  };
})();
