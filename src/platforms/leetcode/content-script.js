/**
 * CodeSync ISOLATED-world content script for LeetCode.
 * Combines 3 redundant auto-sync paths (all deduplicated by submissionId):
 *  1. Direct verdict events from MAIN-world page-interceptor (/check/ & GraphQL)
 *  2. Backup polling when SUBMISSION_STARTED fires (in case LeetCode checks via another channel)
 *  3. URL (/submissions/<id>) & DOM Accepted watcher + GraphQL submissionDetails fallback
 * Also renders an isolated Shadow DOM floating push button & toast notification stack.
 */
(function initCodeSyncLeetCodeContent() {
  if (window.__CODESYNC_LEETCODE_CONTENT__) return;
  window.__CODESYNC_LEETCODE_CONTENT__ = true;

  const PAGE_SOURCE = 'codesync-page-interceptor';
  const CONTENT_SOURCE = 'codesync-content-script';

  const MESSAGE_TYPES = {
    SYNC_SUBMISSION: 'CODESYNC_SYNC_SUBMISSION',
    OPEN_SETUP: 'CODESYNC_OPEN_SETUP',
    CHECK_PROBLEM_SYNCED: 'CODESYNC_CHECK_PROBLEM_SYNCED',
  };

  /** @type {Map<string, object>} */
  const metadataCache = new Map();
  /** @type {Map<string, { resolve: Function, timer: number }>} */
  const pendingEditorRequests = new Map();
  /** @type {Set<string>} */
  const handledSubmissionIds = new Set();
  /** @type {Map<string, object>} */
  const startedSubmissions = new Map();

  let currentSlug = '';
  let currentConfig = {
    setupComplete: false,
    owner: '',
    repo: '',
    branch: 'main',
    autoPushOnAccepted: true,
    showFloatingButton: true,
  };
  let currentSyncedEntry = null;
  let isSyncing = false;
  let isWaitingForVerdict = false;
  let lastSubmitIntentAt = 0;

  // Shadow DOM references
  let shadowRoot = null;
  let dockEl = null;
  let pushBtnEl = null;
  let pushLabelEl = null;
  let statusDotEl = null;
  let repoSubEl = null;
  let toastStackEl = null;

  function getSlugFromPath(pathname) {
    const match = /\/problems\/([^/?#]+)/i.exec(pathname || window.location.pathname || '');
    return match ? match[1].toLowerCase() : '';
  }

  function getSubmissionIdFromPath(pathname) {
    const match = /\/problems\/[^/?#]+\/submissions\/(\d+)/i.exec(pathname || window.location.pathname || '');
    return match ? match[1] : '';
  }

  function getCsrfToken() {
    const match = /(?:^|;\s*)csrftoken=([^;]+)/i.exec(document.cookie || '');
    return match ? decodeURIComponent(match[1]) : '';
  }

  /**
   * Sends a message to the Background Service Worker safely.
   */
  function sendToBackground(type, payload = {}) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type, payload }, (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          resolve(response || { ok: false, error: 'No response from background worker.' });
        });
      } catch (err) {
        resolve({ ok: false, error: err?.message || 'Extension context invalidated.' });
      }
    });
  }

  /**
   * Requests the current Monaco editor code & language from the MAIN-world interceptor.
   */
  function requestEditorCode() {
    return new Promise((resolve) => {
      const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const timer = window.setTimeout(() => {
        pendingEditorRequests.delete(requestId);
        resolve({ code: '', language: '', problemSlug: getSlugFromPath() });
      }, 1500);

      pendingEditorRequests.set(requestId, { resolve, timer });

      window.postMessage(
        {
          source: CONTENT_SOURCE,
          type: 'REQUEST_EDITOR_CODE',
          payload: { requestId },
        },
        '*'
      );
    });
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
   * via LeetCode GraphQL. Used as our bulletproof backup when a submission completes.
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

  /**
   * Backup verdict poller: if a submissionId is detected (via SUBMISSION_STARTED or URL change
   * after clicking Submit) and the MAIN-world interceptor didn't deliver the verdict yet,
   * poll `/submissions/detail/<id>/check/` and GraphQL `submissionDetails` until resolved.
   */
  async function watchSubmissionFallback(submissionId, startedInfo = null) {
    if (!submissionId || handledSubmissionIds.has(submissionId)) return;

    const maxAttempts = 16;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await new Promise((r) => setTimeout(r, attempt === 0 ? 1500 : 1200));

      if (handledSubmissionIds.has(submissionId)) {
        return; // Already handled by MAIN-world interceptor
      }

      // Try REST check endpoint first
      try {
        const res = await fetch(`https://leetcode.com/submissions/detail/${submissionId}/check/`, {
          credentials: 'include',
        });
        if (res.ok) {
          const data = await res.json();
          if (String(data?.state || '').toUpperCase() === 'SUCCESS') {
            isWaitingForVerdict = false;
            renderDockState();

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
              const editor = await requestEditorCode();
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
        isWaitingForVerdict = false;
        renderDockState();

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

    isWaitingForVerdict = false;
    renderDockState();
  }

  async function handleAcceptedVerdict(payload) {
    const subId = payload.submissionId ? String(payload.submissionId) : '';
    if (subId) {
      if (handledSubmissionIds.has(subId)) return;
      handledSubmissionIds.add(subId);
    }

    isWaitingForVerdict = false;

    // If code was somehow missing, try fetching it from GraphQL submissionDetails before syncing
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
      const editor = await requestEditorCode();
      code = editor.code || '';
      if (!language) language = editor.language || '';
    }

    await performSync({
      ...payload,
      code,
      language,
      status: 'Accepted',
      isManual: false,
    });
  }

  // --- Isolated Shadow DOM UI ---
  function mountUI() {
    const existing = document.getElementById('codesync-shadow-host');
    if (existing) {
      // Remove any orphaned host left behind from a prior extension reload
      existing.remove();
    }

    const host = document.createElement('div');
    host.id = 'codesync-shadow-host';
    host.style.cssText =
      'position:fixed;bottom:20px;right:20px;z-index:2147483640;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif;';
    document.documentElement.appendChild(host);

    shadowRoot = host.attachShadow({ mode: 'open' });
    shadowRoot.innerHTML = `
      <style>
        :host {
          all: initial;
          --cs-bg: rgba(11, 11, 11, 0.96);
          --cs-border: #2a2a2a;
          --cs-text: #fafafa;
          --cs-muted: #a3a3a3;
          --cs-accent: #ffffff;
          --cs-live: #22c55e;
          --cs-accent-soft: rgba(255, 255, 255, 0.10);
          --cs-radius-sm: 4px;
          --cs-radius-lg: 10px;
          --cs-radius-pill: 999px;
          --cs-shadow-float: inset 0 1px rgba(255, 255, 255, 0.06), 0 1px 2px rgba(0, 0, 0, 0.5), 0 12px 32px -12px rgba(0, 0, 0, 0.9);
          --cs-focus-ring: 0 0 0 2px #060606, 0 0 0 4px #fafafa;
          --cs-dot-halo: 0 0 0 3px rgba(34, 197, 94, 0.22);
          --cs-dot-warn: 0 0 0 3px rgba(234, 179, 8, 0.24);
          --cs-dot-sync: 0 0 0 3px rgba(250, 250, 250, 0.25);
          --cs-ease-out: cubic-bezier(0.23, 1, 0.32, 1);
          font-family: "IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        * {
          box-sizing: border-box;
        }
        .cs-wrapper {
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 10px;
          pointer-events: none;
        }
        .cs-toasts {
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 8px;
          max-width: 340px;
        }
        .cs-toast {
          pointer-events: auto;
          background: var(--cs-bg);
          color: var(--cs-text);
          border: 1px solid var(--cs-border);
          border-radius: var(--cs-radius-lg);
          padding: 12px 14px;
          box-shadow: var(--cs-shadow-float);
          backdrop-filter: blur(12px);
          display: flex;
          flex-direction: column;
          gap: 6px;
          min-width: 260px;
          animation: cs-slide-in 180ms var(--cs-ease-out);
        }
        .cs-toast.success { border-left: 3px solid #34d399; }
        .cs-toast.error { border-left: 3px solid #fb7185; }
        .cs-toast.warning { border-left: 3px solid #fbbf24; }
        .cs-toast.info { border-left: 3px solid #38bdf8; }
        .cs-toast-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          font-size: 13px;
          font-weight: 600;
          letter-spacing: -0.01em;
        }
        .cs-toast-body {
          font-size: 12px;
          line-height: 1.45;
          color: #cbd5e1;
          word-break: break-word;
        }
        .cs-toast-actions {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-top: 2px;
        }
        .cs-link-btn {
          appearance: none;
          border: none;
          background: var(--cs-accent-soft);
          color: var(--cs-accent);
          font-size: 11.5px;
          font-weight: 600;
          padding: 5px 10px;
          border-radius: var(--cs-radius-sm);
          text-decoration: none;
          cursor: pointer;
          touch-action: manipulation;
          transition: background-color 140ms var(--cs-ease-out), color 140ms var(--cs-ease-out);
        }
        .cs-link-btn:focus-visible,
        .cs-close:focus-visible,
        .cs-pill:focus-visible {
          outline: none;
          box-shadow: var(--cs-focus-ring);
        }
        .cs-link-btn.secondary {
          background: rgba(148, 163, 184, 0.14);
          color: var(--cs-text);
        }
        .cs-close {
          appearance: none;
          border: none;
          background: transparent;
          color: var(--cs-muted);
          font-size: 15px;
          line-height: 1;
          cursor: pointer;
          touch-action: manipulation;
          padding: 2px 4px;
          border-radius: var(--cs-radius-sm);
        }
        .cs-dock {
          pointer-events: auto;
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }
        .cs-dock.hidden {
          display: none;
        }
        .cs-pill {
          appearance: none;
          display: inline-flex;
          align-items: center;
          gap: 9px;
          background: var(--cs-bg);
          color: var(--cs-text);
          border: 1px solid var(--cs-border);
          border-radius: var(--cs-radius-lg);
          padding: 8px 13px 8px 11px;
          font-size: 12.5px;
          font-weight: 600;
          letter-spacing: -0.01em;
          cursor: pointer;
          touch-action: manipulation;
          box-shadow: var(--cs-shadow-float);
          backdrop-filter: blur(10px);
          transition: transform 140ms var(--cs-ease-out), border-color 140ms var(--cs-ease-out);
        }
        @media (hover: hover) and (pointer: fine) {
          .cs-link-btn:hover {
            background: rgba(52, 211, 153, 0.24);
            color: #6ee7b7;
          }
          .cs-link-btn.secondary:hover {
            background: rgba(148, 163, 184, 0.24);
          }
          .cs-close:hover {
            color: var(--cs-text);
            background: rgba(148, 163, 184, 0.15);
          }
          .cs-pill:hover {
            transform: translateY(-1px);
            border-color: var(--cs-accent);
          }
        }
        .cs-pill:active {
          transform: translateY(0) scale(0.98);
        }
        .cs-pill:disabled {
          opacity: 0.72;
          cursor: wait;
        }
        .cs-dot {
          width: 8px;
          height: 8px;
          border-radius: var(--cs-radius-pill);
          background: var(--cs-live);
          box-shadow: var(--cs-dot-halo);
          flex-shrink: 0;
        }
        .cs-dot.unconfigured {
          background: #eab308;
          box-shadow: var(--cs-dot-warn);
        }
        .cs-dot.syncing {
          background: #fafafa;
          box-shadow: var(--cs-dot-sync);
        }
        .cs-text-col {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          line-height: 1.15;
        }
        .cs-repo-sub {
          font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 10.5px;
          font-weight: 500;
          color: var(--cs-muted);
          max-width: 165px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        @keyframes cs-slide-in {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @media (prefers-reduced-motion: reduce) {
          .cs-toast {
            animation: none !important;
          }
          .cs-pill,
          .cs-link-btn {
            transition: none !important;
          }
        }
      </style>
      <div class="cs-wrapper">
        <div class="cs-toasts" id="cs-toasts" role="status" aria-live="polite" aria-atomic="false"></div>
        <div class="cs-dock" id="cs-dock">
          <button class="cs-pill" id="cs-push-btn" type="button" title="Auto-pushes on Accepted, or click to push manually">
            <span class="cs-dot" id="cs-dot" aria-hidden="true"></span>
            <span class="cs-text-col">
              <span id="cs-label">Auto-Sync Ready</span>
              <span class="cs-repo-sub" id="cs-repo-sub" translate="no">CodeSync</span>
            </span>
          </button>
        </div>
      </div>
    `;

    dockEl = shadowRoot.getElementById('cs-dock');
    pushBtnEl = shadowRoot.getElementById('cs-push-btn');
    pushLabelEl = shadowRoot.getElementById('cs-label');
    statusDotEl = shadowRoot.getElementById('cs-dot');
    repoSubEl = shadowRoot.getElementById('cs-repo-sub');
    toastStackEl = shadowRoot.getElementById('cs-toasts');

    pushBtnEl.addEventListener('click', handleManualPushClick);
    renderDockState();
  }

  function renderDockState() {
    if (!dockEl || !pushBtnEl) return;

    const onProblemPage = Boolean(getSlugFromPath());
    if (!onProblemPage || !currentConfig.showFloatingButton) {
      dockEl.classList.add('hidden');
      return;
    }
    dockEl.classList.remove('hidden');

    if (isSyncing) {
      pushBtnEl.disabled = true;
      statusDotEl.className = 'cs-dot syncing';
      pushLabelEl.textContent = 'Syncing to GitHub…';
      repoSubEl.textContent = `${currentConfig.owner}/${currentConfig.repo}`;
      return;
    }

    if (isWaitingForVerdict) {
      pushBtnEl.disabled = false;
      statusDotEl.className = 'cs-dot syncing';
      pushLabelEl.textContent = 'Checking verdict…';
      repoSubEl.textContent = `${currentConfig.owner}/${currentConfig.repo}`;
      return;
    }

    pushBtnEl.disabled = false;

    if (!currentConfig.setupComplete) {
      statusDotEl.className = 'cs-dot unconfigured';
      pushLabelEl.textContent = 'Setup GitHub Sync';
      repoSubEl.textContent = 'Click to connect repo';
      return;
    }

    statusDotEl.className = 'cs-dot';
    if (currentSyncedEntry) {
      pushLabelEl.textContent = 'Synced · Push Update';
      repoSubEl.textContent = `${currentConfig.owner}/${currentConfig.repo}`;
    } else if (currentConfig.autoPushOnAccepted) {
      pushLabelEl.textContent = 'Auto-Sync · Push Now';
      repoSubEl.textContent = `${currentConfig.owner}/${currentConfig.repo}`;
    } else {
      pushLabelEl.textContent = 'Push to GitHub';
      repoSubEl.textContent = `${currentConfig.owner}/${currentConfig.repo}`;
    }
  }

  function showToast({ variant = 'info', title, body = '', linkUrl = '', linkLabel = '', actionLabel = '', onAction = null, duration = 6500 }) {
    if (!shadowRoot || !document.getElementById('codesync-shadow-host')) {
      mountUI();
    }
    if (!toastStackEl) return;

    const toast = document.createElement('div');
    toast.className = `cs-toast ${variant}`;

    const header = document.createElement('div');
    header.className = 'cs-toast-header';

    const titleSpan = document.createElement('span');
    titleSpan.textContent = title;

    const closeBtn = document.createElement('button');
    closeBtn.className = 'cs-close';
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');

    header.appendChild(titleSpan);
    header.appendChild(closeBtn);
    toast.appendChild(header);

    if (body) {
      const bodyEl = document.createElement('div');
      bodyEl.className = 'cs-toast-body';
      bodyEl.textContent = body;
      toast.appendChild(bodyEl);
    }

    if (linkUrl || (actionLabel && onAction)) {
      const actions = document.createElement('div');
      actions.className = 'cs-toast-actions';

      if (linkUrl) {
        const a = document.createElement('a');
        a.className = 'cs-link-btn';
        a.href = linkUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = linkLabel || 'View on GitHub ↗';
        actions.appendChild(a);
      }

      if (actionLabel && onAction) {
        const btn = document.createElement('button');
        btn.className = 'cs-link-btn secondary';
        btn.type = 'button';
        btn.textContent = actionLabel;
        btn.addEventListener('click', () => {
          onAction();
          removeToast();
        });
        actions.appendChild(btn);
      }

      toast.appendChild(actions);
    }

    let timeoutId = null;
    function removeToast() {
      if (timeoutId) clearTimeout(timeoutId);
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }

    closeBtn.addEventListener('click', removeToast);
    toastStackEl.appendChild(toast);

    if (duration > 0) {
      timeoutId = window.setTimeout(removeToast, duration);
    }
  }

  /**
   * Refreshes public config and sync status for the active LeetCode problem.
   */
  async function refreshProblemState() {
    const slug = getSlugFromPath();
    if (!slug) {
      renderDockState();
      return;
    }
    currentSlug = slug;

    const res = await sendToBackground(MESSAGE_TYPES.CHECK_PROBLEM_SYNCED, {
      platform: 'LeetCode',
      problemSlug: slug,
    });

    if (res?.ok) {
      currentConfig = { ...currentConfig, ...(res.config || {}) };
      currentSyncedEntry = res.syncedEntry || null;
      renderDockState();
    }
  }

  /**
   * Core push routine used by both Auto-Push (on Accepted) and Manual Push.
   */
  async function performSync(payload) {
    if (isSyncing) return;
    isSyncing = true;
    renderDockState();

    try {
      const slug = payload.problemSlug || getSlugFromPath();
      const meta = await fetchProblemMetadata(slug);

      const enriched = {
        platform: 'LeetCode',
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
      };

      const res = await sendToBackground(MESSAGE_TYPES.SYNC_SUBMISSION, enriched);

      if (res?.ok) {
        currentSyncedEntry = {
          solutionUrl: res.solutionUrl,
          commitUrl: res.commitUrl,
          solutionPath: res.solutionPath,
        };
        if (!res.alreadySynced) {
          const idPrefix = enriched.problemId ? `${enriched.problemId}. ` : '';
          showToast({
            variant: 'success',
            title: 'Synced to GitHub',
            body: `${idPrefix}${enriched.problemTitle} → ${res.solutionPath}`,
            linkUrl: res.commitUrl || res.solutionUrl,
            linkLabel: 'View Commit ↗',
          });
        }
      } else if (res?.skipped) {
        // Respect user setting (e.g. auto-push paused) silently
      } else if (res?.code === 'NOT_CONFIGURED') {
        showToast({
          variant: 'warning',
          title: 'GitHub not connected',
          body: 'Choose your target repository once to start syncing solutions.',
          actionLabel: 'Open Setup',
          onAction: () => sendToBackground(MESSAGE_TYPES.OPEN_SETUP),
        });
      } else {
        showToast({
          variant: 'error',
          title: 'GitHub sync failed',
          body: res?.error || 'Could not push solution to GitHub.',
          actionLabel: 'Retry',
          onAction: () => performSync({ ...payload, isManual: true }),
          duration: 9000,
        });
      }
    } finally {
      isSyncing = false;
      renderDockState();
    }
  }

  async function handleManualPushClick() {
    if (!currentConfig.setupComplete) {
      await sendToBackground(MESSAGE_TYPES.OPEN_SETUP);
      return;
    }

    const editor = await requestEditorCode();
    if (!editor.code || !editor.code.trim()) {
      showToast({
        variant: 'warning',
        title: 'Editor code not found',
        body: 'Write or open your solution in the LeetCode code editor first, then try again.',
      });
      return;
    }

    await performSync({
      problemSlug: editor.problemSlug || getSlugFromPath(),
      code: editor.code,
      language: editor.language,
      status: 'Accepted',
      isManual: true,
    });
  }

  // --- Listen for Submit button clicks / Ctrl+Enter shortcut as secondary intent signal ---
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const submitBtn = target.closest(
        '[data-e2e-locator="console-submit-button"], button[data-cy="submit-code-btn"]'
      );
      if (submitBtn) {
        lastSubmitIntentAt = Date.now();
        isWaitingForVerdict = true;
        renderDockState();
      }
    },
    true
  );

  document.addEventListener(
    'keydown',
    (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && getSlugFromPath()) {
        lastSubmitIntentAt = Date.now();
      }
    },
    true
  );

  // --- Listen for messages from MAIN-world page interceptor ---
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== PAGE_SOURCE) return;

    if (msg.type === 'EDITOR_CODE_RESPONSE') {
      const reqId = msg.payload?.requestId;
      const pending = pendingEditorRequests.get(reqId);
      if (pending) {
        clearTimeout(pending.timer);
        pendingEditorRequests.delete(reqId);
        pending.resolve(msg.payload);
      }
      return;
    }

    if (msg.type === 'SUBMISSION_STARTED') {
      const subId = msg.payload?.submissionId ? String(msg.payload.submissionId) : '';
      lastSubmitIntentAt = Date.now();
      isWaitingForVerdict = true;
      renderDockState();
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
      isWaitingForVerdict = false;
      renderDockState();
    }
  });

  // --- Listen for config changes (e.g. user toggles floating button or completes setup) ---
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.codesync_config) {
      refreshProblemState();
    }
  });

  // --- Track Next.js SPA navigation across LeetCode pages & new submission URLs ---
  let lastPathname = window.location.pathname;
  const checkNavigation = () => {
    if (window.location.pathname !== lastPathname) {
      const prevPathname = lastPathname;
      lastPathname = window.location.pathname;

      const newSlug = getSlugFromPath(lastPathname);
      if (newSlug && newSlug !== currentSlug) {
        currentSyncedEntry = null;
        isWaitingForVerdict = false;
        refreshProblemState();
      } else if (!newSlug) {
        currentSlug = '';
        isWaitingForVerdict = false;
        renderDockState();
      }

      // If LeetCode navigated to /problems/<slug>/submissions/<id>/ right after submitting,
      // trigger the backup watcher even if MAIN-world fetch hook didn't fire.
      const subId = getSubmissionIdFromPath(lastPathname);
      if (subId && subId !== getSubmissionIdFromPath(prevPathname) && !handledSubmissionIds.has(subId)) {
        const startedInfo = startedSubmissions.get(subId) || null;
        if (startedInfo || Date.now() - lastSubmitIntentAt < 90_000) {
          watchSubmissionFallback(subId, startedInfo);
        }
      }
    }
  };
  window.addEventListener('popstate', checkNavigation);
  window.setInterval(checkNavigation, 600);

  // Initialize
  mountUI();
  refreshProblemState();
})();
