/**
 * Shared ISOLATED-world Shadow DOM Floating Dock, Toast Stack, and Background Sync Bridge
 * used across GeeksforGeeks, Codeforces, HackerRank, CodeChef, and NeetCode adapters.
 */
(function initCodeSyncWidget() {
  if (window.CodeSyncWidget) return;

  const MESSAGE_TYPES = {
    SYNC_SUBMISSION: 'CODESYNC_SYNC_SUBMISSION',
    OPEN_SETUP: 'CODESYNC_OPEN_SETUP',
    CHECK_PROBLEM_SYNCED: 'CODESYNC_CHECK_PROBLEM_SYNCED',
  };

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

  function create({
    platform,
    pageSource,
    contentSource,
    isProblemPage,
    getProblemSlug,
    onManualPush,
    onPageMessage,
    onRouteChange,
  }) {
    let currentConfig = {
      setupComplete: false,
      owner: '',
      repo: '',
      branch: 'main',
      autoPushOnAccepted: true,
      showFloatingButton: true,
    };
    let currentSyncedEntry = null;
    let currentSlug = '';
    let isSyncing = false;
    let isWaitingForVerdict = false;

    const pendingEditorRequests = new Map();

    let shadowRoot = null;
    let dockEl = null;
    let pushBtnEl = null;
    let pushLabelEl = null;
    let statusDotEl = null;
    let repoSubEl = null;
    let toastStackEl = null;

    function mountUI() {
      const existing = document.getElementById('codesync-shadow-host');
      if (existing) existing.remove();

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
            --cs-surface: #141414;
            --cs-border: #2a2a2a;
            --cs-text: #fafafa;
            --cs-muted: #a3a3a3;
            --cs-accent: #ffffff;
            --cs-live: #22c55e;
            --cs-accent-soft: rgba(255, 255, 255, 0.10);
            --cs-radius-sm: 4px;
            --cs-radius-md: 6px;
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
          * { box-sizing: border-box; }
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
          }
          .cs-dock.hidden { display: none; }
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
            .cs-close:hover {
              color: var(--cs-text);
              background: rgba(148, 163, 184, 0.15);
            }
            .cs-pill:hover {
              transform: translateY(-1px);
              border-color: var(--cs-accent);
            }
          }
          .cs-pill:disabled { opacity: 0.72; cursor: wait; }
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
            .cs-pill {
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
                <span id="cs-label">Auto-Sync · Push Now</span>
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

      pushBtnEl.addEventListener('click', async () => {
        if (!currentConfig.setupComplete) {
          await sendToBackground(MESSAGE_TYPES.OPEN_SETUP);
          return;
        }
        if (typeof onManualPush === 'function') {
          await onManualPush();
        }
      });

      renderDock();
    }

    function renderDock() {
      if (!dockEl || !pushBtnEl) return;

      const visible = Boolean(isProblemPage()) && currentConfig.showFloatingButton;
      if (!visible) {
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
      } else if (currentConfig.autoPushOnAccepted) {
        pushLabelEl.textContent = 'Auto-Sync · Push Now';
      } else {
        pushLabelEl.textContent = 'Push to GitHub';
      }
      repoSubEl.textContent = `${currentConfig.owner}/${currentConfig.repo}`;
    }

    function showToast({
      variant = 'info',
      title,
      body = '',
      linkUrl = '',
      linkLabel = '',
      actionLabel = '',
      onAction = null,
      duration = 6500,
    }) {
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
          a.textContent = linkLabel || 'View Commit ↗';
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

    function requestEditorCode() {
      return new Promise((resolve) => {
        const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const timer = window.setTimeout(() => {
          pendingEditorRequests.delete(requestId);
          resolve({ code: '', language: '' });
        }, 1500);

        pendingEditorRequests.set(requestId, { resolve, timer });
        window.postMessage(
          {
            source: contentSource,
            type: 'REQUEST_EDITOR_CODE',
            payload: { requestId },
          },
          '*'
        );
      });
    }

    async function refreshState() {
      const slug = getProblemSlug() || '';
      currentSlug = slug;

      const res = await sendToBackground(MESSAGE_TYPES.CHECK_PROBLEM_SYNCED, {
        platform,
        problemSlug: slug,
      });

      if (res?.ok) {
        currentConfig = { ...currentConfig, ...(res.config || {}) };
        currentSyncedEntry = slug ? res.syncedEntry || null : null;
        renderDock();
      }
    }

    async function performSync(payload) {
      if (isSyncing) return { ok: false, skipped: true };
      isSyncing = true;
      isWaitingForVerdict = false;
      renderDock();

      try {
        const normalized = {
          ...payload,
          platform,
          timestamp: payload.timestamp || Date.now(),
        };

        const res = await sendToBackground(MESSAGE_TYPES.SYNC_SUBMISSION, normalized);

        if (res?.ok) {
          currentSyncedEntry = {
            solutionUrl: res.solutionUrl,
            commitUrl: res.commitUrl,
            solutionPath: res.solutionPath,
          };
          if (!res.alreadySynced) {
            const idPrefix = normalized.problemId ? `${normalized.problemId}. ` : '';
            showToast({
              variant: 'success',
              title: `Synced ${platform} to GitHub`,
              body: `${idPrefix}${normalized.problemTitle} → ${res.solutionPath}`,
              linkUrl: res.commitUrl || res.solutionUrl,
              linkLabel: 'View Commit ↗',
            });
          }
        } else if (res?.skipped) {
          // Auto-push paused or non-accepted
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
            onAction: () => performSync({ ...normalized, isManual: true }),
            duration: 9000,
          });
        }
        return res;
      } finally {
        isSyncing = false;
        renderDock();
      }
    }

    function setWaiting(waiting) {
      isWaitingForVerdict = Boolean(waiting);
      renderDock();
    }

    // Listen to MAIN-world messages
    window.addEventListener('message', (event) => {
      if (event.source !== window) return;
      const msg = event.data;
      if (!msg || msg.source !== pageSource) return;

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

      if (typeof onPageMessage === 'function') {
        onPageMessage(msg);
      }
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes.codesync_config) {
        refreshState();
      }
    });

    // SPA Navigation watcher
    let lastHref = window.location.href;
    const handleNav = () => {
      if (window.location.href !== lastHref) {
        const prevHref = lastHref;
        lastHref = window.location.href;
        const newSlug = getProblemSlug() || '';
        if (newSlug !== currentSlug) {
          currentSyncedEntry = null;
          isWaitingForVerdict = false;
          refreshState();
        } else {
          renderDock();
        }
        if (typeof onRouteChange === 'function') {
          onRouteChange(lastHref, prevHref);
        }
      }
    };
    window.addEventListener('popstate', handleNav);
    window.setInterval(handleNav, 700);

    mountUI();
    refreshState();

    return {
      performSync,
      requestEditorCode,
      showToast,
      setWaiting,
      refreshState,
      renderDock,
      getConfig: () => currentConfig,
    };
  }

  window.CodeSyncWidget = { create, sendToBackground };
})();
