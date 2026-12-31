/**
 * CodeSync ISOLATED-world adapter for TakeUForward (takeuforward.org / tuf.plus).
 */
(function initCodeSyncTakeUForwardContent() {
  if (window.__CODESYNC_TUF_CONTENT__) return;
  window.__CODESYNC_TUF_CONTENT__ = true;

  const PAGE_SOURCE = 'codesync-tuf-page';
  const CONTENT_SOURCE = 'codesync-tuf-content';
  if (!window.CodeSyncWidget) return;

  const IGNORED_PATH_SEGMENTS = new Set([
    'plus',
    'dsa',
    'data-structures-and-algorithm',
    'sql',
    'oops',
    'lld',
    'hld',
    'system-design',
    'practice',
    'problems',
    'problem',
    'topics',
    'sheets',
    'dashboard',
    'roadmap',
    'home',
    'login',
    'signup',
    'pricing',
    'profile',
    'submissions',
    'editorial',
    'description',
    'hints',
    'notes',
    'solutions',
    'discussion',
    'discuss',
  ]);

  const handledIds = new Set();
  let lastAutoSyncAt = 0;

  function hasCodeEditor() {
    return Boolean(
      document.querySelector(
        '.monaco-editor, .ace_editor, .cm-editor, textarea[name="code"], textarea[name="source"]'
      )
    );
  }

  function getProblemSlug() {
    const pathname = window.location.pathname || '';
    const directMatch = /\/problems\/([^/?#]+)/i.exec(pathname);
    if (directMatch && !IGNORED_PATH_SEGMENTS.has(directMatch[1].toLowerCase())) {
      return directMatch[1].toLowerCase();
    }

    const isTufProblemRoute =
      window.location.hostname.toLowerCase().includes('tuf.plus') ||
      /^\/(plus|practice)\//i.test(pathname);
    if (!isTufProblemRoute) return '';

    const segments = pathname
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    for (let i = segments.length - 1; i >= 0; i -= 1) {
      const seg = segments[i].toLowerCase();
      if (!IGNORED_PATH_SEGMENTS.has(seg)) {
        return seg;
      }
    }
    return '';
  }

  function isProblemPage() {
    const pathname = window.location.pathname || '';
    const slug = getProblemSlug();
    if (!slug) return false;
    if (/\/problems\/[^/?#]+/i.test(pathname)) return true;
    if (/^\/practice\/[^/]+\/[^/?#]+/i.test(pathname)) return true;
    return hasCodeEditor();
  }

  function getCanonicalProblemUrl() {
    const cleanPath = (window.location.pathname || '').replace(
      /\/(submissions|editorial|description|hints|notes|solutions|discussion|discuss)\/?$/i,
      ''
    );
    return `${window.location.origin}${cleanPath}`;
  }

  function extractProblemMetadata() {
    const slug = getProblemSlug();
    const heading = document.querySelector(
      'h1[class*="ProblemPanel"][class*="title"], [data-testid*="problem-title"], [class*="problem-title"], [class*="problemTitle"], main h1, h1'
    );
    const rawHeading = (heading?.textContent || '').replace(/\s+/g, ' ').trim();
    const idPrefixMatch = /^(\d+)\.\s*(.+)$/.exec(rawHeading);
    const problemId = idPrefixMatch ? idPrefixMatch[1] : '';
    const cleanedHeading = (idPrefixMatch ? idPrefixMatch[2] : rawHeading).trim();
    const problemTitle =
      (cleanedHeading && cleanedHeading.length < 140 ? cleanedHeading : '') ||
      slug
        .split('-')
        .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : ''))
        .join(' ');

    // Find difficulty pill near problem header
    let difficulty = 'Unrated';
    const badges = document.querySelectorAll('span, div, p, button');
    for (const el of badges) {
      if (el.children.length > 0) continue;
      const txt = (el.textContent || '').trim();
      if (/^(Easy|Medium|Hard|Basic|School)$/i.test(txt)) {
        difficulty = txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase();
        break;
      }
    }

    // Extract topic tags if rendered
    const tagEls = document.querySelectorAll(
      '[class*="topic-tag"], [class*="topicTag"], [class*="problem-tag"], [data-testid*="topic"]'
    );
    const tags = Array.from(
      new Set(
        Array.from(tagEls)
          .map((el) => (el.textContent || '').trim())
          .filter((t) => t && t.length < 40 && !/^(Easy|Medium|Hard|Basic|School)$/i.test(t))
      )
    );

    const descEl = document.querySelector(
      '[class*="ProblemTabset"] main, [class*="problem-description"], [class*="problemDescription"], [class*="problem-statement"], [data-testid*="description"], article, .prose'
    );
    const descriptionHtml = descEl ? descEl.innerHTML : '';

    return {
      problemId,
      problemTitle,
      problemSlug: slug,
      problemUrl: getCanonicalProblemUrl(),
      difficulty,
      descriptionHtml,
      tags,
    };
  }

  async function syncTakeUForwardSubmission(payload, isManual = false) {
    const subId = payload.submissionId ? String(payload.submissionId) : '';
    if (!isManual) {
      if (subId && handledIds.has(subId)) return;
      if (Date.now() - lastAutoSyncAt < 6_000) return;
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
          body: 'Write or open your solution in the TakeUForward editor first.',
        });
      }
      return;
    }

    if (!isManual) {
      if (subId) handledIds.add(subId);
      lastAutoSyncAt = Date.now();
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
    platform: 'TakeUForward',
    pageSource: PAGE_SOURCE,
    contentSource: CONTENT_SOURCE,
    isProblemPage,
    getProblemSlug,
    onManualPush: async () => {
      const editor = await widget.requestEditorCode();
      await syncTakeUForwardSubmission({ code: editor.code, language: editor.language }, true);
    },
    onPageMessage: (msg) => {
      if (msg.type === 'SUBMISSION_STARTED') {
        domWatcher.arm();
      } else if (msg.type === 'SUBMISSION_FAILED') {
        domWatcher.disarm();
      } else if (msg.type === 'SUBMISSION_ACCEPTED') {
        domWatcher.disarm();
        syncTakeUForwardSubmission(msg.payload, false);
      }
    },
  });

  const domWatcher = widget.createDomVerdictWatcher({
    selector: 'h1, h2, h3, h4, span, div, p',
    isAcceptedText: (txt, el) =>
      el.children.length === 0 &&
      /^(Accepted!?|All test cases passed!?|Solved successfully!?)$/i.test(txt),
    onAccepted: () => {
      syncTakeUForwardSubmission(
        { submissionId: `tuf_dom_${getProblemSlug()}_${Math.floor(Date.now() / 10000)}` },
        false
      );
    },
  });

  // Track Submit button clicks (ignoring "Run" / "Custom Input" buttons)
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const btn = target?.closest('button');
      if (!btn) return;
      const txt = (btn.textContent || '').trim().toLowerCase();
      const aria = (btn.getAttribute('aria-label') || '').trim().toLowerCase();
      if (
        aria === 'submit code' ||
        txt === 'submit' ||
        (txt.includes('submit') && !txt.includes('run') && !txt.includes('custom'))
      ) {
        domWatcher.arm();
        window.postMessage({ source: CONTENT_SOURCE, type: 'SUBMIT_INTENT' }, '*');
      }
    },
    true
  );

  // Re-render dock when Monaco mounts lazily
  let lastEditorPresent = hasCodeEditor();
  const editorMountObserver = new MutationObserver(() => {
    const editorPresent = hasCodeEditor();
    if (editorPresent !== lastEditorPresent) {
      lastEditorPresent = editorPresent;
      widget.renderDock();
    }
  });

  if (document.body) {
    editorMountObserver.observe(document.body, { childList: true, subtree: true });
  }
})();
