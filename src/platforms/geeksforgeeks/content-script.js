/**
 * CodeSync ISOLATED-world adapter for GeeksforGeeks Practice.
 */
(function initCodeSyncGFGContent() {
  if (window.__CODESYNC_GFG_CONTENT__) return;
  window.__CODESYNC_GFG_CONTENT__ = true;

  const PAGE_SOURCE = 'codesync-gfg-page';
  const CONTENT_SOURCE = 'codesync-gfg-content';
  if (!window.CodeSyncWidget) return;

  const handledIds = new Set();

  function getProblemSlug() {
    const match = /\/problems\/([^/?#]+)/i.exec(window.location.pathname || '');
    return match ? match[1].toLowerCase() : '';
  }

  function isProblemPage() {
    return Boolean(getProblemSlug());
  }

  function extractProblemMetadata() {
    const slug = getProblemSlug();
    const titleEl = document.querySelector(
      '[class*="problems_header_content__title"] h3, [class*="problems_header_content__title"] h1, h3[class*="g-m-0"], main h1, main h3'
    );
    const problemTitle =
      (titleEl?.textContent || '').trim() ||
      slug
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');

    // Difficulty badge (School, Basic, Easy, Medium, Hard)
    // Live GFG renders "Difficulty: BasicAccuracy: 54.83%..." without whitespace after the value.
    const headerText =
      document.querySelector('[class*="problems_header_description"]')?.innerText ||
      document.querySelector('[class*="problems_header"]')?.innerText ||
      '';
    const diffMatch =
      /Difficulty:\s*(School|Basic|Easy|Medium|Hard)/i.exec(headerText) ||
      /\b(School|Basic|Easy|Medium|Hard)\b/i.exec(headerText);
    const difficulty = diffMatch
      ? diffMatch[1].charAt(0).toUpperCase() + diffMatch[1].slice(1).toLowerCase()
      : 'Unrated';

    const descEl = document.querySelector('[class*="problems_problem_content"]');
    const descriptionHtml = descEl ? descEl.innerHTML : '';

    const tagEls = document.querySelectorAll(
      '[class*="problems_tag_container"] a, [class*="problems_accordion_tags"] a'
    );
    const tags = Array.from(
      new Set(
        Array.from(tagEls)
          .map((a) => (a.textContent || '').trim())
          .filter((t) => t && t.length < 40)
      )
    );

    return {
      problemId: '',
      problemTitle,
      problemSlug: slug,
      problemUrl: `https://www.geeksforgeeks.org/problems/${slug}/1`,
      difficulty,
      descriptionHtml,
      tags,
    };
  }

  async function syncGfgSubmission(payload, isManual = false) {
    const subId = payload.submissionId ? String(payload.submissionId) : '';
    if (!isManual && subId) {
      if (handledIds.has(subId)) return;
      handledIds.add(subId);
    }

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
          body: 'Write or open your solution in the GeeksforGeeks editor first.',
        });
      }
      return;
    }

    await widget.performSync({
      ...meta,
      submissionId: subId,
      code,
      language,
      runtime: payload.runtime || '',
      memory: payload.memory || '',
      status: 'Accepted',
      isManual,
    });
  }

  const widget = window.CodeSyncWidget.create({
    platform: 'GeeksforGeeks',
    pageSource: PAGE_SOURCE,
    contentSource: CONTENT_SOURCE,
    isProblemPage,
    getProblemSlug,
    onManualPush: async () => {
      const editor = await widget.requestEditorCode();
      await syncGfgSubmission({ code: editor.code, language: editor.language }, true);
    },
    onPageMessage: (msg) => {
      if (msg.type === 'SUBMISSION_STARTED') {
        domWatcher.arm();
      } else if (msg.type === 'SUBMISSION_FAILED') {
        domWatcher.disarm();
      } else if (msg.type === 'SUBMISSION_ACCEPTED') {
        domWatcher.disarm();
        syncGfgSubmission(msg.payload, false);
      }
    },
  });

  const domWatcher = widget.createDomVerdictWatcher({
    selector: '[class*="problems_content_pane"], [class*="output"], [class*="result"], h1, h2, h3, h4, span, div, p',
    isAcceptedText: (txt) => /problem solved successfully/i.test(txt),
    onAccepted: () => {
      syncGfgSubmission(
        { submissionId: `gfg_dom_${getProblemSlug()}_${Math.floor(Date.now() / 10000)}` },
        false
      );
    },
  });

  // Track Submit button clicks
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const btn = target?.closest('button');
      if (!btn) return;
      const txt = (btn.textContent || '').trim().toLowerCase();
      if (txt === 'submit' || txt.includes('submit')) {
        if (!txt.includes('compile')) {
          domWatcher.arm();
        }
      }
    },
    true
  );
})();
