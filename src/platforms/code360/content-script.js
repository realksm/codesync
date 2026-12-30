/**
 * CodeSync ISOLATED-world adapter for Code360 / Coding Ninjas (naukri.com/code360/problems/*).
 * Extracts problem metadata (title, Easy/Moderate/Hard/Ninja difficulty, tags, description HTML)
 * and combines network verdict events with a Submit-click DOM Accepted fallback.
 */
(function initCodeSyncCode360Content() {
  if (window.__CODESYNC_CODE360_CONTENT__) return;
  window.__CODESYNC_CODE360_CONTENT__ = true;

  const PAGE_SOURCE = 'codesync-code360-page';
  const CONTENT_SOURCE = 'codesync-code360-content';
  if (!window.CodeSyncWidget) return;

  const handledIds = new Set();
  let lastSubmitIntentAt = 0;
  let lastAutoSyncAt = 0;

  function parseProblemUrlInfo(pathname) {
    const p = pathname || window.location.pathname || '';
    const match = /\/problems\/([^/?#]+)/i.exec(p);
    if (!match) return null;

    const raw = match[1];
    const suffixMatch = /^(.+?)_(\d+)$/.exec(raw);
    if (suffixMatch) {
      return {
        rawSlug: raw.toLowerCase(),
        problemSlug: suffixMatch[1].toLowerCase(),
        problemId: suffixMatch[2],
      };
    }

    return {
      rawSlug: raw.toLowerCase(),
      problemSlug: raw.toLowerCase(),
      problemId: '',
    };
  }

  function getProblemSlug() {
    return parseProblemUrlInfo()?.problemSlug || '';
  }

  function isProblemPage() {
    return Boolean(parseProblemUrlInfo());
  }

  function extractDifficulty() {
    const diffSelectors = [
      '[class*="difficulty"]',
      '[data-testid*="difficulty"]',
      '[class*="problem-level"]',
      '[class*="level-badge"]',
      '[class*="badge"]',
    ];
    for (const sel of diffSelectors) {
      const nodes = document.querySelectorAll(sel);
      for (const el of nodes) {
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        const m = /\b(Easy|Moderate|Medium|Hard|Ninja)\b/i.exec(text);
        if (m && text.length < 30) {
          const val = m[1].toLowerCase();
          return val.charAt(0).toUpperCase() + val.slice(1);
        }
      }
    }

    // Leaf-node scan near the top of the page
    const leafCandidates = document.querySelectorAll('span, div, p');
    for (const el of leafCandidates) {
      if (el.children.length > 0) continue;
      const text = (el.textContent || '').trim();
      if (/^(Easy|Moderate|Medium|Hard|Ninja)$/i.test(text)) {
        const val = text.toLowerCase();
        return val.charAt(0).toUpperCase() + val.slice(1);
      }
    }

    return 'Unrated';
  }

  function extractTags() {
    const tagSelectors = [
      '[class*="topic-tag"]',
      '[class*="problem-tag"]',
      '[class*="tag-chip"]',
      '[class*="topic-chip"]',
      '[class*="tags-container"] span',
      '[class*="tags-container"] a',
      '[class*="company-tag"]',
    ];
    const ignored = /^(easy|moderate|medium|hard|ninja|topics|companies|tags|show more|show less)$/i;
    const found = new Set();

    for (const sel of tagSelectors) {
      const els = document.querySelectorAll(sel);
      for (const el of els) {
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt && txt.length >= 2 && txt.length < 40 && !ignored.test(txt)) {
          found.add(txt);
        }
      }
    }

    return Array.from(found).slice(0, 15);
  }

  function extractProblemMetadata() {
    const info = parseProblemUrlInfo();
    const slug = info?.problemSlug || '';

    const titleEl = document.querySelector(
      'h1[class*="problem"], [class*="problem-title"] h1, [class*="problem-title"], [class*="problemTitle"], [data-testid*="problem-title"], main h1, h1'
    );
    const problemTitle =
      (titleEl?.textContent || '').replace(/\s+/g, ' ').trim() ||
      slug
        .split('-')
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ') ||
      'Code360 Problem';

    const difficulty = extractDifficulty();
    const tags = extractTags();

    const descEl = document.querySelector(
      '[class*="problem-statement"], [class*="problem-description"], [class*="description-container"], #problem-statement, article'
    );
    const descriptionHtml = descEl ? descEl.innerHTML : '';

    return {
      problemId: info?.problemId || '',
      problemTitle,
      problemSlug: slug || 'problem',
      problemUrl: `${window.location.origin}${window.location.pathname}`,
      difficulty,
      descriptionHtml,
      tags,
    };
  }

  async function syncCode360Submission(payload, isManual = false) {
    const subId = payload.submissionId ? String(payload.submissionId) : '';
    if (!isManual) {
      if (subId && handledIds.has(subId)) return;
      if (Date.now() - lastAutoSyncAt < 6_000) return;
      if (subId) handledIds.add(subId);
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
          body: 'Write or open your solution in the Code360 editor first.',
        });
      }
      return;
    }

    if (!isManual) {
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
    platform: 'Code360',
    pageSource: PAGE_SOURCE,
    contentSource: CONTENT_SOURCE,
    isProblemPage,
    getProblemSlug,
    onManualPush: async () => {
      const editor = await widget.requestEditorCode();
      await syncCode360Submission({ code: editor.code, language: editor.language }, true);
    },
    onPageMessage: (msg) => {
      if (msg.type === 'SUBMISSION_STARTED') {
        lastSubmitIntentAt = Date.now();
        widget.setWaiting(true);
      } else if (msg.type === 'SUBMISSION_ACCEPTED') {
        lastSubmitIntentAt = 0;
        syncCode360Submission(msg.payload, false);
      }
    },
  });

  // Track Submit button clicks (ignoring Run / Compile / Custom Input)
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const btn = target?.closest('button');
      if (!btn) return;
      const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (
        txt === 'submit' ||
        (txt.includes('submit') && !txt.includes('run') && !txt.includes('compile'))
      ) {
        lastSubmitIntentAt = Date.now();
        widget.setWaiting(true);
        window.postMessage({ source: CONTENT_SOURCE, type: 'SUBMIT_INTENT' }, '*');
      }
    },
    true
  );

  // DOM fallback observer for "Accepted" or "All test cases passed" right after Submit click
  const domObserver = new MutationObserver(() => {
    if (!isProblemPage()) return;
    if (Date.now() - lastSubmitIntentAt > 45_000) return;
    if (Date.now() - lastAutoSyncAt < 8_000) return;

    const resultContainers = document.querySelectorAll(
      '[class*="result"], [class*="verdict"], [class*="submission"], [class*="output"], [class*="status"], [class*="console"]'
    );
    for (const container of resultContainers) {
      const text = (container.innerText || container.textContent || '').trim();
      if (!text || text.length > 4000) continue;
      if (/\bnot\s+accepted\b|\bpartially\s+accepted\b/i.test(text)) continue;

      if (
        /all\s+test\s*cases?\s+passed/i.test(text) ||
        /(?:^|\n)\s*accepted!?\s*(?:$|\n)/i.test(text)
      ) {
        lastSubmitIntentAt = 0;
        syncCode360Submission(
          { submissionId: `code360_dom_${getProblemSlug()}_${Math.floor(Date.now() / 10000)}` },
          false
        );
        return;
      }
    }

    const leafNodes = document.querySelectorAll('h1, h2, h3, h4, span, div, p');
    for (const el of leafNodes) {
      if (el.children.length > 0) continue;
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (/^(Accepted!?|All test cases passed!?)$/i.test(txt)) {
        lastSubmitIntentAt = 0;
        syncCode360Submission(
          { submissionId: `code360_dom_${getProblemSlug()}_${Math.floor(Date.now() / 10000)}` },
          false
        );
        break;
      }
    }
  });

  if (document.body) {
    domObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
  }
})();
