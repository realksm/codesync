/**
 * CodeSync ISOLATED-world content script for LeetCode.
 * Built on the shared CodeSyncWidget Shadow DOM dock, note popover, review flag, and toast layer.
 * Combines 3 redundant auto-sync paths (all deduplicated by submissionId):
 *  1. Direct verdict events from MAIN-world page-interceptor (/check/ & GraphQL)
 *  2. Backup polling when SUBMISSION_STARTED fires (in case LeetCode checks via another channel)
 *  3. URL (/submissions/<id>) & GraphQL submissionDetails fallback after submit intent
 */
(function initCodeSyncLeetCodeContent() {
  if (window.__CODESYNC_LEETCODE_CONTENT__) return;
  window.__CODESYNC_LEETCODE_CONTENT__ = true;

  const Widget = window.CodeSyncWidget;
  if (!Widget) return;

  const PLATFORM_NAME = 'LeetCode';
  const PAGE_SOURCE = 'codesync-page-interceptor';
  const CONTENT_SOURCE = 'codesync-content-script';

  /** @type {Map<string, object>} */
  const metadataCache = new Map();
  /** @type {Set<string>} */
  const handledSubmissionIds = new Set();
  /** @type {Map<string, object>} */
  const startedSubmissions = new Map();

  let lastSubmitIntentAt = 0;

  function getSlugFromPath(pathname) {
    const match = /\/problems\/([^/?#]+)/i.exec(pathname || window.location.pathname || '');
    return match ? match[1].toLowerCase() : '';
  }

  function getSubmissionIdFromPath(pathname) {
    const match = /\/problems\/[^/?#]+\/submissions\/(\d+)/i.exec(
      pathname || window.location.pathname || ''
    );
    return match ? match[1] : '';
  }

  function extractPathname(href) {
    if (!href) return window.location.pathname || '';
    try {
      return new URL(href, window.location.origin).pathname;
    } catch {
      return String(href);
    }
  }

  function getCsrfToken() {
    const match = /(?:^|;\s*)csrftoken=([^;]+)/i.exec(document.cookie || '');
    return match ? decodeURIComponent(match[1]) : '';
  }

  /**
   * Executes a same-origin GraphQL request against LeetCode with cookies & CSRF token.
   */
  async function leetcodeGraphql(operationName, query, variables) {
    const csrf = getCsrfToken();
    const res = await fetch('https://leetcode.com/graphql', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(csrf ? { 'x-csrftoken': csrf } : {}),
      },
      body: JSON.stringify({ operationName, query, variables }),
    });
    if (!res.ok) return null;
    return res.json();
  }

  /**
   * Fetches full submission details (code, language, verdict, runtime, memory, timestamp)
   * via LeetCode GraphQL. Used as our backup when a submission completes.
   */
  async function fetchSubmissionDetailsGraphql(submissionId) {
    const numericId = Number(submissionId);
    if (!Number.isFinite(numericId) || numericId <= 0) return null;

    try {
      const json = await leetcodeGraphql(
        'submissionDetails',
        `query submissionDetails($submissionId: Int!) {
          submissionDetails(submissionId: $submissionId) {
            runtimeDisplay
            runtimePercentile
            memoryDisplay
            memoryPercentile
            code
            timestamp
            statusCode
            lang {
              name
              verboseName
            }
            question {
              questionFrontendId
              title
              titleSlug
              difficulty
              content
              topicTags {
                name
              }
            }
          }
        }`,
        { submissionId: numericId }
      );
      return json?.data?.submissionDetails || null;
    } catch {
      return null;
    }
  }

  /**
   * Fetches problem title, frontend ID, difficulty, topic tags, and HTML statement
   * directly from LeetCode's same-origin GraphQL endpoint, with DOM fallback.
   */
  async function fetchProblemMetadata(titleSlug) {
    if (!titleSlug) return null;
    if (metadataCache.has(titleSlug)) {
      return metadataCache.get(titleSlug);
    }

    const problemUrl = `https://leetcode.com/problems/${titleSlug}/`;

    try {
      const json = await leetcodeGraphql(
        'questionData',
        `query questionData($titleSlug: String!) {
          question(titleSlug: $titleSlug) {
            questionFrontendId
            title
            titleSlug
            difficulty
            content
            topicTags {
              name
            }
          }
        }`,
        { titleSlug }
      );

      const q = json?.data?.question;
      if (q && q.title) {
        const meta = {
          problemId: q.questionFrontendId || '',
          problemTitle: q.title,
          problemSlug: q.titleSlug || titleSlug,
          problemUrl,
          difficulty: q.difficulty || 'Unrated',
          descriptionHtml: q.content || '',
          tags: Array.isArray(q.topicTags) ? q.topicTags.map((t) => t.name).filter(Boolean) : [],
        };
        metadataCache.set(titleSlug, meta);
        return meta;
      }
    } catch {
      // Fallback to DOM scraping below
    }

    const headingMatch = /^(\d+)\.\s*(.+)$/.exec(
      (document.querySelector('a[href*="/problems/"]')?.textContent || document.title || '').trim()
    );
    const titleFallback = headingMatch
      ? headingMatch[2].replace(/\s*-\s*LeetCode$/i, '').trim()
      : titleSlug
          .split('-')
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ');

    const bodyText = document.body?.innerText || '';
    let diffFallback = 'Unrated';
    if (/\bEasy\b/.test(bodyText)) diffFallback = 'Easy';
    else if (/\bMedium\b/.test(bodyText)) diffFallback = 'Medium';
    else if (/\bHard\b/.test(bodyText)) diffFallback = 'Hard';

    const fallbackMeta = {
      problemId: headingMatch ? headingMatch[1] : '',
      problemTitle: titleFallback,
      problemSlug: titleSlug,
      problemUrl,
      difficulty: diffFallback,
      descriptionHtml: '',
      tags: [],
    };
    metadataCache.set(titleSlug, fallbackMeta);
    return fallbackMeta;
  }

  async function enrichAndSync(payload) {
    const slug = payload.problemSlug || getSlugFromPath();
    const meta = await fetchProblemMetadata(slug);

    return widget.performSync({
      platform: PLATFORM_NAME,
      submissionId: payload.submissionId || '',
      problemId: meta?.problemId || payload.questionId || '',
      problemTitle: meta?.problemTitle || slug,
      problemSlug: meta?.problemSlug || slug,
      problemUrl: meta?.problemUrl || `https://leetcode.com/problems/${slug}/`,
      difficulty: meta?.difficulty || 'Unrated',
      tags: meta?.tags || [],
      descriptionHtml: meta?.descriptionHtml || '',
      language: payload.language || '',
      code: payload.code || '',
      status: payload.status || 'Accepted',
      runtime: payload.runtime || '',
      runtimePercentile: payload.runtimePercentile ?? null,
      memory: payload.memory || '',
      memoryPercentile: payload.memoryPercentile ?? null,
      isManual: Boolean(payload.isManual),
      timestamp: payload.timestamp || Date.now(),
    });
  }

  async function handleAcceptedVerdict(payload) {
    if (widget.isDisabled()) return;

    const subId = payload.submissionId ? String(payload.submissionId) : '';
    if (subId) {
      if (handledSubmissionIds.has(subId)) return;
      handledSubmissionIds.add(subId);
    }

    widget.setWaiting(false);

    let code = payload.code || '';
    let language = payload.language || '';
    if (!code && subId) {
      const details = await fetchSubmissionDetailsGraphql(subId);
      if (details?.code) code = details.code;
      if (!language && (details?.lang?.verboseName || details?.lang?.name)) {
        language = details.lang.verboseName || details.lang.name;
      }
    }
    if (!code) {
      const editor = await widget.requestEditorCode();
      code = editor.code || '';
      if (!language) language = editor.language || '';
    }

    await enrichAndSync({
      ...payload,
      code,
      language,
      status: 'Accepted',
      isManual: false,
    });
  }

  /**
   * Backup verdict poller: if a submissionId is detected (via SUBMISSION_STARTED or URL change
   * after clicking Submit) and the MAIN-world interceptor didn't deliver the verdict yet,
   * poll `/submissions/detail/<id>/check/` and GraphQL `submissionDetails` until resolved.
   */
  async function watchSubmissionFallback(submissionId, startedInfo = null) {
    if (widget.isDisabled()) return;
    if (!submissionId || handledSubmissionIds.has(submissionId)) return;

    const maxAttempts = 16;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await new Promise((r) => setTimeout(r, attempt === 0 ? 1500 : 1200));

      if (widget.isDisabled()) {
        widget.setWaiting(false);
        return;
      }

      if (handledSubmissionIds.has(submissionId)) {
        return;
      }

      // Try REST check endpoint first
      try {
        const res = await fetch(`https://leetcode.com/submissions/detail/${submissionId}/check/`, {
          credentials: 'include',
        });
        if (res.ok) {
          const data = await res.json();
          if (String(data?.state || '').toUpperCase() === 'SUCCESS') {
            widget.setWaiting(false);

            const isAccepted =
              data.status_code === 10 || String(data.status_msg || '').toLowerCase() === 'accepted';
            if (!isAccepted) {
              handledSubmissionIds.add(submissionId);
              return;
            }

            let code = startedInfo?.code || data.code || '';
            let language = data.pretty_lang || data.lang || startedInfo?.language || '';
            if (!code) {
              const gql = await fetchSubmissionDetailsGraphql(submissionId);
              if (gql?.code) code = gql.code;
              if (!language && (gql?.lang?.verboseName || gql?.lang?.name)) {
                language = gql.lang.verboseName || gql.lang.name;
              }
            }
            if (!code) {
              const editor = await widget.requestEditorCode();
              code = editor.code || '';
              if (!language) language = editor.language || '';
            }

            await handleAcceptedVerdict({
              submissionId,
              problemSlug: startedInfo?.problemSlug || getSlugFromPath(),
              questionId: String(data.question_id || startedInfo?.questionId || ''),
              status: 'Accepted',
              language,
              code,
              runtime: data.status_runtime || '',
              runtimePercentile:
                typeof data.runtime_percentile === 'number' ? data.runtime_percentile : null,
              memory: data.status_memory || '',
              memoryPercentile:
                typeof data.memory_percentile === 'number' ? data.memory_percentile : null,
              timestamp: Date.now(),
            });
            return;
          }
          continue;
        }
      } catch {
        // Fall through to GraphQL check
      }

      // Try GraphQL submissionDetails fallback
      const details = await fetchSubmissionDetailsGraphql(submissionId);
      if (details && typeof details.statusCode === 'number') {
        widget.setWaiting(false);

        const subTsMs = typeof details.timestamp === 'number' ? details.timestamp * 1000 : 0;
        const isFresh =
          Boolean(startedInfo) ||
          Date.now() - lastSubmitIntentAt < 90_000 ||
          (subTsMs > 0 && Date.now() - subTsMs < 120_000);

        if (!isFresh || details.statusCode !== 10) {
          handledSubmissionIds.add(submissionId);
          return;
        }

        if (details.question?.title && details.question?.titleSlug) {
          metadataCache.set(details.question.titleSlug, {
            problemId: details.question.questionFrontendId || '',
            problemTitle: details.question.title,
            problemSlug: details.question.titleSlug,
            problemUrl: `https://leetcode.com/problems/${details.question.titleSlug}/`,
            difficulty: details.question.difficulty || 'Unrated',
            descriptionHtml: details.question.content || '',
            tags: Array.isArray(details.question.topicTags)
              ? details.question.topicTags.map((t) => t.name).filter(Boolean)
              : [],
          });
        }

        await handleAcceptedVerdict({
          submissionId,
          problemSlug: details.question?.titleSlug || startedInfo?.problemSlug || getSlugFromPath(),
          questionId: String(details.question?.questionFrontendId || startedInfo?.questionId || ''),
          status: 'Accepted',
          language: details.lang?.verboseName || details.lang?.name || startedInfo?.language || '',
          code: details.code || startedInfo?.code || '',
          runtime: details.runtimeDisplay || '',
          runtimePercentile:
            typeof details.runtimePercentile === 'number' ? details.runtimePercentile : null,
          memory: details.memoryDisplay || '',
          memoryPercentile:
            typeof details.memoryPercentile === 'number' ? details.memoryPercentile : null,
          timestamp: Date.now(),
        });
        return;
      }
    }

    widget.setWaiting(false);
  }

  const widget = Widget.create({
    platform: PLATFORM_NAME,
    pageSource: PAGE_SOURCE,
    contentSource: CONTENT_SOURCE,
    isProblemPage: () => Boolean(getSlugFromPath()),
    getProblemSlug: () => getSlugFromPath(),
    async onManualPush() {
      const editor = await widget.requestEditorCode();
      if (!editor.code || !editor.code.trim()) {
        widget.showToast({
          variant: 'warning',
          title: 'Editor code not found',
          body: 'Write or open your solution in the LeetCode code editor first, then try again.',
        });
        return;
      }

      await enrichAndSync({
        problemSlug: editor.problemSlug || getSlugFromPath(),
        code: editor.code,
        language: editor.language,
        status: 'Accepted',
        isManual: true,
      });
    },
    onPageMessage(msg) {
      if (msg.type === 'SUBMISSION_STARTED') {
        const subId = msg.payload?.submissionId ? String(msg.payload.submissionId) : '';
        lastSubmitIntentAt = Date.now();
        widget.setWaiting(true);
        if (subId) {
          startedSubmissions.set(subId, msg.payload);
          watchSubmissionFallback(subId, msg.payload);
        }
        return;
      }

      if (msg.type === 'SUBMISSION_ACCEPTED') {
        handleAcceptedVerdict(msg.payload);
        return;
      }

      if (msg.type === 'SUBMISSION_FAILED') {
        if (msg.payload?.submissionId) {
          handledSubmissionIds.add(String(msg.payload.submissionId));
        }
        widget.setWaiting(false);
      }
    },
    onRouteChange(newHref, prevHref) {
      if (widget.isDisabled()) return;

      const nextPath = extractPathname(newHref);
      const prevPath = extractPathname(prevHref);
      const subId = getSubmissionIdFromPath(nextPath);
      if (
        subId &&
        subId !== getSubmissionIdFromPath(prevPath) &&
        !handledSubmissionIds.has(subId)
      ) {
        const startedInfo = startedSubmissions.get(subId) || null;
        if (startedInfo || Date.now() - lastSubmitIntentAt < 90_000) {
          watchSubmissionFallback(subId, startedInfo);
        }
      }
    },
  });

  // Listen for Submit button clicks / Ctrl+Enter shortcut as secondary intent signal
  document.addEventListener(
    'click',
    (event) => {
      if (widget.isDisabled()) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const submitBtn = target.closest(
        '[data-e2e-locator="console-submit-button"], button[data-cy="submit-code-btn"]'
      );
      if (submitBtn) {
        lastSubmitIntentAt = Date.now();
        widget.setWaiting(true);
      }
    },
    true
  );

  document.addEventListener(
    'keydown',
    (event) => {
      if (widget.isDisabled()) return;
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && getSlugFromPath()) {
        lastSubmitIntentAt = Date.now();
      }
    },
    true
  );
})();
