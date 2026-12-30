/**
 * CodeSync ISOLATED-world adapter for NeetCode (neetcode.io).
 */
(function initCodeSyncNeetCodeContent() {
  if (window.__CODESYNC_NEETCODE_CONTENT__) return;
  window.__CODESYNC_NEETCODE_CONTENT__ = true;

  const PAGE_SOURCE = 'codesync-neetcode-page';
  const CONTENT_SOURCE = 'codesync-neetcode-content';
  if (!window.CodeSyncWidget) return;

  let lastSubmitIntentAt = 0;
  let lastAutoSyncAt = 0;

  function getProblemSlug() {
    const match = /\/problems\/([^/?#]+)/i.exec(window.location.pathname || '');
    return match ? match[1].toLowerCase() : '';
  }

  function isProblemPage() {
    return Boolean(getProblemSlug());
  }

  function extractProblemMetadata() {
    const slug = getProblemSlug();
    const heading = document.querySelector('h1, [class*="problem-title"]');
    const problemTitle =
      (heading?.textContent || '').trim() ||
      slug
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');

    // Find difficulty pill near header
    let difficulty = 'Unrated';
    const badges = document.querySelectorAll('span, div, p');
    for (const el of badges) {
      if (el.children.length > 0) continue;
      const txt = (el.textContent || '').trim();
      if (/^(Easy|Medium|Hard)$/.test(txt)) {
        difficulty = txt;
        break;
      }
    }

    const descEl = document.querySelector(
      '[class*="question-tab"], [class*="problem-description"], .my-article-component-container, article'
    );
    const descriptionHtml = descEl ? descEl.innerHTML : '';

    return {
      problemId: '',
      problemTitle,
      problemSlug: slug,
      problemUrl: `https://neetcode.io/problems/${slug}`,
      difficulty,
      descriptionHtml,
      tags: [],
    };
  }

  async function syncNeetCodeSubmission(payload, isManual = false) {
    if (!isManual && Date.now() - lastAutoSyncAt < 6_000) return;

    const meta = extractProblemMetadata();
    let code = payload.code || '';
    let language = payload.language || '';

    if (!code) {
      const editor = await widget.requestEditorCode();
      code = editor.code || '';
      if (!language) language = editor.language || '';
    }

    if (!code.trim()) {
      if (isManual) {
        widget.showToast({
          variant: 'warning',
          title: 'Editor code not found',
          body: 'Write or open your solution in the NeetCode editor first.',
        });
      }
      return;
    }

    if (!isManual) {
      lastAutoSyncAt = Date.now();
    }

    await widget.performSync({
      ...meta,
      submissionId: payload.submissionId || '',
      code,
      language,
      status: 'Accepted',
      isManual,
    });
  }

  const widget = window.CodeSyncWidget.create({
    platform: 'NeetCode',
    pageSource: PAGE_SOURCE,
    contentSource: CONTENT_SOURCE,
    isProblemPage,
    getProblemSlug,
    onManualPush: async () => {
      const editor = await widget.requestEditorCode();
      await syncNeetCodeSubmission({ code: editor.code, language: editor.language }, true);
    },
    onPageMessage: (msg) => {
      if (msg.type === 'SUBMISSION_ACCEPTED') {
        syncNeetCodeSubmission(msg.payload, false);
      }
    },
  });

  // Track Submit button clicks (ignoring "Run")
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const btn = target?.closest('button');
      if (!btn) return;
      const txt = (btn.textContent || '').trim().toLowerCase();
      if (txt === 'submit' || (txt.includes('submit') && !txt.includes('run'))) {
        lastSubmitIntentAt = Date.now();
        widget.setWaiting(true);
        window.postMessage({ source: CONTENT_SOURCE, type: 'SUBMIT_INTENT' }, '*');
      }
    },
    true
  );

  // DOM fallback observer for "Accepted" verdict appearing right after Submit click
  const domObserver = new MutationObserver(() => {
    if (!isProblemPage()) return;
    if (Date.now() - lastSubmitIntentAt > 45_000) return;
    if (Date.now() - lastAutoSyncAt < 8_000) return;

    const candidates = document.querySelectorAll('h1, h2, h3, h4, span, div');
    for (const el of candidates) {
      if (el.children.length > 0) continue;
      const txt = (el.textContent || '').trim();
      if (txt === 'Accepted' || txt === 'Accepted!') {
        lastSubmitIntentAt = 0;
        syncNeetCodeSubmission({ submissionId: `nc_dom_${getProblemSlug()}_${Date.now()}` }, false);
        break;
      }
    }
  });

  if (document.body) {
    domObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
  }
})();
