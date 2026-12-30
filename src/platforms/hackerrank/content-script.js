/**
 * CodeSync ISOLATED-world adapter for HackerRank.
 */
(function initCodeSyncHackerRankContent() {
  if (window.__CODESYNC_HR_CONTENT__) return;
  window.__CODESYNC_HR_CONTENT__ = true;

  const PAGE_SOURCE = 'codesync-hr-page';
  const CONTENT_SOURCE = 'codesync-hr-content';
  if (!window.CodeSyncWidget) return;

  const metadataCache = new Map();
  const handledIds = new Set();
  let lastSubmitIntentAt = 0;
  let lastDomSyncAt = 0;

  function parseChallengeFromPath(pathname) {
    const p = pathname || window.location.pathname || '';
    const mContest = /\/contests\/([^/?#]+)\/challenges\/([^/?#]+)/i.exec(p);
    if (mContest) return { contest: mContest[1], slug: mContest[2].toLowerCase() };
    const mMaster = /\/challenges\/([^/?#]+)/i.exec(p);
    if (mMaster) return { contest: 'master', slug: mMaster[1].toLowerCase() };
    return null;
  }

  function isProblemPage() {
    return Boolean(parseChallengeFromPath());
  }

  function getProblemSlug() {
    return parseChallengeFromPath()?.slug || '';
  }

  async function fetchChallengeMetadata(contest, slug) {
    const cacheKey = `${contest}:${slug}`;
    if (metadataCache.has(cacheKey)) return metadataCache.get(cacheKey);

    const problemUrl =
      contest && contest !== 'master'
        ? `https://www.hackerrank.com/contests/${contest}/challenges/${slug}/problem`
        : `https://www.hackerrank.com/challenges/${slug}/problem`;

    try {
      const res = await fetch(
        `https://www.hackerrank.com/rest/contests/${encodeURIComponent(contest || 'master')}/challenges/${encodeURIComponent(slug)}`,
        { credentials: 'include' }
      );
      if (res.ok) {
        const json = await res.json();
        const m = json?.model;
        if (m && m.name) {
          const meta = {
            problemId: '',
            problemTitle: m.name,
            problemSlug: m.slug || slug,
            problemUrl,
            difficulty: m.difficulty_name || 'Unrated',
            descriptionHtml: m.body_html || '',
            tags: m.track?.name ? [m.track.name] : [],
          };
          metadataCache.set(cacheKey, meta);
          return meta;
        }
      }
    } catch {
      // Fallback to DOM below
    }

    const titleEl = document.querySelector('h1.ui-icon-label, h1.page-label, h2.hr_tour-challenge-name, h1');
    const problemTitle =
      (titleEl?.textContent || '').trim() ||
      slug
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');

    const diffEl = document.querySelector('.difficulty-block p, [class*="difficulty"]');
    const diffMatch = /\b(Easy|Medium|Hard|Advanced|Expert)\b/i.exec(diffEl?.textContent || '');
    const descEl = document.querySelector('.challenge-body-html');

    const fallback = {
      problemId: '',
      problemTitle,
      problemSlug: slug,
      problemUrl,
      difficulty: diffMatch ? diffMatch[1] : 'Unrated',
      descriptionHtml: descEl ? descEl.innerHTML : '',
      tags: [],
    };
    metadataCache.set(cacheKey, fallback);
    return fallback;
  }

  async function syncHrSubmission(payload, isManual = false) {
    const subId = payload.submissionId ? String(payload.submissionId) : '';
    if (!isManual && subId) {
      if (handledIds.has(subId)) return;
      handledIds.add(subId);
    }

    const info = parseChallengeFromPath();
    const contest = payload.contest || info?.contest || 'master';
    const slug = payload.problemSlug || info?.slug || '';
    if (!slug) return;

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
          body: 'Write or open your solution in the HackerRank code editor first.',
        });
      }
      return;
    }

    const meta = await fetchChallengeMetadata(contest, slug);
    await widget.performSync({
      ...meta,
      submissionId: subId,
      code,
      language,
      status: 'Accepted',
      isManual,
    });
  }

  const widget = window.CodeSyncWidget.create({
    platform: 'HackerRank',
    pageSource: PAGE_SOURCE,
    contentSource: CONTENT_SOURCE,
    isProblemPage,
    getProblemSlug,
    onManualPush: async () => {
      const editor = await widget.requestEditorCode();
      await syncHrSubmission({ code: editor.code, language: editor.language }, true);
    },
    onPageMessage: (msg) => {
      if (msg.type === 'SUBMISSION_STARTED') {
        lastSubmitIntentAt = Date.now();
        widget.setWaiting(true);
      } else if (msg.type === 'SUBMISSION_ACCEPTED') {
        syncHrSubmission(msg.payload, false);
      } else if (msg.type === 'SUBMISSION_FAILED') {
        widget.setWaiting(false);
      }
    },
  });

  // Track Submit Code button clicks
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const btn = target?.closest('button');
      if (!btn) return;
      const txt = (btn.textContent || '').trim().toLowerCase();
      if (txt.includes('submit code') || btn.classList.contains('hr-monaco-submit')) {
        lastSubmitIntentAt = Date.now();
        widget.setWaiting(true);
      }
    },
    true
  );

  // DOM fallback for Congratulations / Accepted verdict banner
  const domObserver = new MutationObserver(() => {
    if (!isProblemPage()) return;
    if (Date.now() - lastSubmitIntentAt > 45_000) return;
    if (Date.now() - lastDomSyncAt < 8_000) return;

    const congrats = document.querySelector('.congrats-heading, [class*="congrats"]');
    if (congrats && /congratulations|passed all test cases/i.test(congrats.textContent || '')) {
      lastDomSyncAt = Date.now();
      lastSubmitIntentAt = 0;
      syncHrSubmission({ submissionId: `hr_dom_${getProblemSlug()}_${Math.floor(Date.now() / 10000)}` }, false);
    }
  });

  if (document.body) {
    domObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
  }
})();
