/**
 * Shared ISOLATED-world Shadow DOM Floating Dock, Inline Note Popover,
 * Review Flag Toggle, Toast Stack, and Background Sync Bridge used across
 * GeeksforGeeks, Codeforces, HackerRank, CodeChef, NeetCode, TakeUForward,
 * AtCoder, CSES, and Code360 adapters.
 */
(function initCodeSyncWidget() {
  if (window.CodeSyncWidget) return;

  const MESSAGE_TYPES = {
    SYNC_SUBMISSION: 'CODESYNC_SYNC_SUBMISSION',
    OPEN_SETUP: 'CODESYNC_OPEN_SETUP',
    CHECK_PROBLEM_SYNCED: 'CODESYNC_CHECK_PROBLEM_SYNCED',
    UPDATE_NOTE: 'CODESYNC_UPDATE_NOTE',
    TOGGLE_REVIEW: 'CODESYNC_TOGGLE_REVIEW',
  };

  function deriveFolderPath(solutionPath) {
    const str = String(solutionPath || '').trim();
    if (!str) return '';
    const idx = str.lastIndexOf('/');
    return idx > 0 ? str.slice(0, idx) : '';
  }

  function isPlatformDisabled(config, platformName) {
    const list = Array.isArray(config?.disabledPlatforms) ? config.disabledPlatforms : [];
    const target = String(platformName || '').trim().toLowerCase();
    if (!target) return false;
    return list.some((entry) => String(entry || '').trim().toLowerCase() === target);
  }

  function hasApproachNotes(notesObj) {
    if (!notesObj || typeof notesObj !== 'object') return false;
    return Boolean(
      String(notesObj.timeComplexity || '').trim() ||
        String(notesObj.spaceComplexity || '').trim() ||
        String(notesObj.notes || '').trim()
    );
  }

  function isDebugEnabled() {
    try {
      return window.localStorage?.getItem('codesync_debug') === '1';
    } catch {
      return false;
    }
  }

  function debugLog(platformName, ...args) {
    if (!isDebugEnabled()) return;
    try {
      console.log(`[CodeSync:${platformName || 'widget'}]`, ...args);
    } catch {
      // ignore console errors
    }
  }

  const PLATFORM_DEFAULT_POSITIONS = {
    geeksforgeeks: { bottom: 76, right: 20 },
    codechef: { bottom: 76, right: 20 },
    codeforces: { bottom: 20, left: 20 },
  };

  const DEFAULT_NEGATIVE_RE =
    /\b(too frequently|try again|please wait|rate limit|throttl|wrong answer|time limit|memory limit|runtime error|compilation error|compile error|partially accepted|not accepted|output limit|presentation error)\b/i;

  function getDefaultDockPosition(platformName, overridePos) {
    if (overridePos && typeof overridePos === 'object') return { ...overridePos };
    const key = String(platformName || '').trim().toLowerCase();
    return PLATFORM_DEFAULT_POSITIONS[key]
      ? { ...PLATFORM_DEFAULT_POSITIONS[key] }
      : { bottom: 20, right: 20 };
  }

  function loadSavedDockPosition(platformName) {
    const key = `codesync_dock_pos_${String(platformName || 'default').trim().toLowerCase()}`;
    try {
      const raw = window.localStorage?.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.bottom === 'number' && (typeof parsed.right === 'number' || typeof parsed.left === 'number')) {
        return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return null;
  }

  function saveDockPosition(platformName, pos) {
    const key = `codesync_dock_pos_${String(platformName || 'default').trim().toLowerCase()}`;
    try {
      if (!pos) {
        window.localStorage?.removeItem(key);
      } else {
        window.localStorage?.setItem(key, JSON.stringify(pos));
      }
    } catch {
      // ignore storage errors
    }
  }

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
    defaultPosition,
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
      disabledPlatforms: [],
    };
    let currentSyncedEntry = null;
    let currentSlug = '';
    let isSyncing = false;
    let isWaitingForVerdict = false;
    let isNotePopoverOpen = false;
    let isSavingNote = false;
    let isTogglingReview = false;

    const pendingEditorRequests = new Map();

    let hostEl = null;
    let shadowRoot = null;
    let wrapperEl = null;
    let dockEl = null;
    let dragHandleEl = null;
    let pushBtnEl = null;
    let pushLabelEl = null;
    let statusDotEl = null;
    let repoSubEl = null;
    let dockActionsEl = null;
    let noteBtnEl = null;
    let reviewBtnEl = null;
    let notePopoverEl = null;
    let noteCloseBtnEl = null;
    let noteTimeInputEl = null;
    let noteSpaceInputEl = null;
    let noteTextareaEl = null;
    let noteStatusEl = null;
    let noteCancelBtnEl = null;
    let noteSaveBtnEl = null;
    let toastStackEl = null;

    function unmountUI() {
      const existing = document.getElementById('codesync-shadow-host');
      if (existing) existing.remove();
      hostEl = null;
      shadowRoot = null;
      wrapperEl = null;
      dockEl = null;
      dragHandleEl = null;
      pushBtnEl = null;
      pushLabelEl = null;
      statusDotEl = null;
      repoSubEl = null;
      dockActionsEl = null;
      noteBtnEl = null;
      reviewBtnEl = null;
      notePopoverEl = null;
      noteCloseBtnEl = null;
      noteTimeInputEl = null;
      noteSpaceInputEl = null;
      noteTextareaEl = null;
      noteStatusEl = null;
      noteCancelBtnEl = null;
      noteSaveBtnEl = null;
      toastStackEl = null;
      isNotePopoverOpen = false;
    }

    function applyHostPosition(pos) {
      if (!hostEl) return;
      const vw = Math.max(320, window.innerWidth || 1280);
      const vh = Math.max(240, window.innerHeight || 720);
      const clampedBottom = Math.max(12, Math.min(vh - 64, Math.round(pos.bottom ?? 20)));
      const useLeft = typeof pos.left === 'number' && typeof pos.right !== 'number';

      hostEl.style.bottom = `${clampedBottom}px`;
      hostEl.style.top = 'auto';
      if (useLeft) {
        const clampedLeft = Math.max(12, Math.min(vw - 140, Math.round(pos.left)));
        hostEl.style.left = `${clampedLeft}px`;
        hostEl.style.right = 'auto';
      } else {
        const clampedRight = Math.max(12, Math.min(vw - 140, Math.round(pos.right ?? 20)));
        hostEl.style.right = `${clampedRight}px`;
        hostEl.style.left = 'auto';
      }

      if (wrapperEl) {
        wrapperEl.classList.toggle('align-left', useLeft);
      }
    }

    function mountUI() {
      if (isPlatformDisabled(currentConfig, platform)) {
        unmountUI();
        return;
      }

      const existing = document.getElementById('codesync-shadow-host');
      if (existing) existing.remove();

      const host = document.createElement('div');
      host.id = 'codesync-shadow-host';
      host.style.cssText =
        'position:fixed;bottom:20px;right:20px;z-index:2147483640;pointer-events:none;font-family:"IBM Plex Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';
      document.documentElement.appendChild(host);
      hostEl = host;

      shadowRoot = host.attachShadow({ mode: 'open' });
      shadowRoot.innerHTML = `
        <style>
          :host {
            all: initial;
            --cs-bg: rgba(11, 11, 11, 0.96);
            --cs-surface: #111111;
            --cs-surface-elevated: #1a1a1a;
            --cs-border: #262626;
            --cs-border-strong: #404040;
            --cs-text: #fafafa;
            --cs-muted: #a3a3a3;
            --cs-accent: #ffffff;
            --cs-on-primary: #090909;
            --cs-live: #22c55e;
            --cs-accent-soft: rgba(255, 255, 255, 0.10);
            --cs-accent-soft-hover: rgba(255, 255, 255, 0.18);
            --cs-radius-sm: 4px;
            --cs-radius-md: 6px;
            --cs-radius-lg: 10px;
            --cs-radius-pill: 999px;
            --cs-shadow-float: inset 0 1px rgba(255, 255, 255, 0.06), 0 1px 2px rgba(0, 0, 0, 0.5), 0 12px 32px -12px rgba(0, 0, 0, 0.9);
            --cs-shadow-input: inset 0 1px 2px rgba(0, 0, 0, 0.55);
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
          .cs-wrapper.align-left {
            align-items: flex-start;
          }
          .cs-toasts {
            display: flex;
            flex-direction: column;
            align-items: flex-end;
            gap: 8px;
            max-width: 340px;
          }
          .cs-wrapper.align-left .cs-toasts {
            align-items: flex-start;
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
            min-width: 268px;
            animation: cs-slide-in 180ms var(--cs-ease-out);
          }
          .cs-toast.success { border-left: 3px solid #22c55e; }
          .cs-toast.error { border-left: 3px solid #fb7185; }
          .cs-toast.warning { border-left: 3px solid #eab308; }
          .cs-toast.info { border-left: 3px solid #d4d4d4; }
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
            color: var(--cs-muted);
            word-break: break-word;
          }
          .cs-toast-actions {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 6px;
            margin-top: 2px;
          }
          .cs-link-btn {
            appearance: none;
            border: 1px solid var(--cs-border);
            background: var(--cs-surface-elevated);
            color: var(--cs-text);
            font-family: inherit;
            font-size: 11.5px;
            font-weight: 600;
            padding: 5px 9px;
            border-radius: var(--cs-radius-sm);
            text-decoration: none;
            cursor: pointer;
            touch-action: manipulation;
            transition: background-color 140ms var(--cs-ease-out), border-color 140ms var(--cs-ease-out), color 140ms var(--cs-ease-out);
          }
          .cs-link-btn.primary {
            background: var(--cs-accent);
            border-color: var(--cs-accent);
            color: var(--cs-on-primary);
          }
          .cs-link-btn.active {
            background: var(--cs-accent);
            border-color: var(--cs-accent);
            color: var(--cs-on-primary);
          }
          .cs-link-btn.secondary {
            background: var(--cs-accent-soft);
            border-color: var(--cs-border);
            color: var(--cs-text);
          }
          .cs-link-btn:focus-visible,
          .cs-close:focus-visible,
          .cs-pill:focus-visible,
          .cs-dock-btn:focus-visible,
          .cs-input:focus-visible,
          .cs-textarea:focus-visible,
          .cs-btn-primary:focus-visible,
          .cs-btn-ghost:focus-visible {
            outline: none;
            box-shadow: var(--cs-focus-ring);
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
          .cs-note-popover {
            pointer-events: auto;
            width: 312px;
            background: var(--cs-bg);
            color: var(--cs-text);
            border: 1px solid var(--cs-border);
            border-radius: var(--cs-radius-lg);
            padding: 12px 14px;
            box-shadow: var(--cs-shadow-float);
            backdrop-filter: blur(12px);
            display: flex;
            flex-direction: column;
            gap: 10px;
            animation: cs-slide-in 160ms var(--cs-ease-out);
          }
          .cs-note-popover.hidden {
            display: none;
          }
          .cs-note-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
          }
          .cs-note-title {
            font-size: 12.5px;
            font-weight: 600;
            letter-spacing: -0.01em;
            color: var(--cs-text);
          }
          .cs-note-row {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 8px;
          }
          .cs-field {
            display: flex;
            flex-direction: column;
            gap: 4px;
          }
          .cs-label {
            font-size: 11px;
            font-weight: 500;
            color: var(--cs-muted);
          }
          .cs-input,
          .cs-textarea {
            width: 100%;
            background: var(--cs-surface);
            color: var(--cs-text);
            border: 1px solid var(--cs-border);
            border-radius: var(--cs-radius-sm);
            padding: 6px 8px;
            font-size: 12px;
            box-shadow: var(--cs-shadow-input);
            transition: border-color 120ms var(--cs-ease-out);
          }
          .cs-input {
            font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          }
          .cs-textarea {
            font-family: inherit;
            line-height: 1.45;
            resize: vertical;
            min-height: 64px;
          }
          .cs-input::placeholder,
          .cs-textarea::placeholder {
            color: #737373;
          }
          .cs-note-status {
            font-size: 11.5px;
            color: var(--cs-muted);
            min-height: 0;
          }
          .cs-note-status.error {
            color: #fb7185;
          }
          .cs-note-footer {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
          }
          .cs-note-hint {
            font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
            font-size: 10px;
            color: var(--cs-muted);
          }
          .cs-note-footer-actions {
            display: inline-flex;
            align-items: center;
            gap: 6px;
          }
          .cs-bigo-row {
            display: flex;
            flex-wrap: wrap;
            gap: 4px;
            margin-top: 2px;
          }
          .cs-bigo-chip {
            appearance: none;
            background: var(--cs-surface-elevated);
            color: var(--cs-muted);
            border: 1px solid var(--cs-border);
            border-radius: var(--cs-radius-sm);
            padding: 2px 5px;
            font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
            font-size: 10px;
            font-weight: 500;
            line-height: 1.25;
            cursor: pointer;
            touch-action: manipulation;
            transition: background-color 120ms var(--cs-ease-out), border-color 120ms var(--cs-ease-out), color 120ms var(--cs-ease-out);
          }
          .cs-bigo-chip.active {
            background: var(--cs-accent);
            color: var(--cs-on-primary);
            border-color: var(--cs-accent);
          }
          .cs-btn-ghost,
          .cs-btn-primary {
            appearance: none;
            font-family: inherit;
            font-size: 11.5px;
            font-weight: 600;
            padding: 6px 11px;
            border-radius: var(--cs-radius-md);
            cursor: pointer;
            touch-action: manipulation;
            transition: background-color 120ms var(--cs-ease-out), border-color 120ms var(--cs-ease-out), opacity 120ms var(--cs-ease-out);
          }
          .cs-btn-ghost {
            background: var(--cs-surface-elevated);
            color: var(--cs-text);
            border: 1px solid var(--cs-border);
          }
          .cs-btn-primary {
            background: var(--cs-accent);
            color: var(--cs-on-primary);
            border: 1px solid var(--cs-accent);
          }
          .cs-btn-primary:disabled,
          .cs-btn-ghost:disabled {
            opacity: 0.6;
            cursor: wait;
          }
          .cs-dock {
            pointer-events: auto;
            display: inline-flex;
            align-items: stretch;
            background: var(--cs-bg);
            border: 1px solid var(--cs-border);
            border-radius: var(--cs-radius-lg);
            box-shadow: var(--cs-shadow-float);
            backdrop-filter: blur(10px);
            overflow: hidden;
            transition: border-color 140ms var(--cs-ease-out);
          }
          .cs-dock.hidden { display: none; }
          .cs-drag-handle {
            appearance: none;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 18px;
            padding: 0;
            background: transparent;
            color: var(--cs-muted);
            border: none;
            border-right: 1px solid var(--cs-border);
            cursor: grab;
            touch-action: none;
            flex-shrink: 0;
            transition: background-color 120ms var(--cs-ease-out), color 120ms var(--cs-ease-out);
          }
          .cs-drag-handle:active {
            cursor: grabbing;
            color: var(--cs-text);
          }
          .cs-drag-handle:focus-visible {
            outline: none;
            box-shadow: var(--cs-focus-ring);
          }
          .cs-dock-actions {
            display: inline-flex;
            align-items: stretch;
          }
          .cs-dock-actions.hidden { display: none; }
          .cs-dock-btn {
            appearance: none;
            display: inline-flex;
            align-items: center;
            gap: 4px;
            background: transparent;
            color: var(--cs-muted);
            border: none;
            border-right: 1px solid var(--cs-border);
            padding: 8px 10px;
            font-family: inherit;
            font-size: 11px;
            font-weight: 600;
            letter-spacing: -0.01em;
            white-space: nowrap;
            cursor: pointer;
            touch-action: manipulation;
            transition: background-color 120ms var(--cs-ease-out), color 120ms var(--cs-ease-out);
          }
          .cs-dock-btn.has-note {
            color: var(--cs-text);
          }
          .cs-dock-btn.active {
            background: var(--cs-accent);
            color: var(--cs-on-primary);
          }
          .cs-dock-btn:disabled {
            opacity: 0.65;
            cursor: wait;
          }
          .cs-pill {
            appearance: none;
            display: inline-flex;
            align-items: center;
            gap: 8px;
            background: transparent;
            color: var(--cs-text);
            border: none;
            padding: 7px 12px 7px 10px;
            font-family: inherit;
            font-size: 12px;
            font-weight: 600;
            letter-spacing: -0.01em;
            cursor: pointer;
            touch-action: manipulation;
            transition: background-color 140ms var(--cs-ease-out);
          }
          @media (hover: hover) and (pointer: fine) {
            .cs-link-btn:hover {
              background: var(--cs-accent-soft-hover);
              border-color: var(--cs-border-strong);
            }
            .cs-link-btn.primary:hover,
            .cs-link-btn.active:hover,
            .cs-btn-primary:hover {
              background: #e5e5e5;
              border-color: #e5e5e5;
              color: var(--cs-on-primary);
            }
            .cs-btn-ghost:hover {
              background: #242424;
              border-color: var(--cs-border-strong);
            }
            .cs-bigo-chip:hover {
              color: var(--cs-text);
              border-color: var(--cs-border-strong);
            }
            .cs-bigo-chip.active:hover {
              color: var(--cs-on-primary);
              border-color: var(--cs-accent);
            }
            .cs-close:hover {
              color: var(--cs-text);
              background: var(--cs-accent-soft);
            }
            .cs-dock:hover {
              border-color: var(--cs-border-strong);
            }
            .cs-pill:hover,
            .cs-dock-btn:hover,
            .cs-drag-handle:hover {
              background: var(--cs-accent-soft);
              color: var(--cs-text);
            }
            .cs-dock-btn.active:hover {
              background: #e5e5e5;
              color: var(--cs-on-primary);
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
            .cs-toast,
            .cs-note-popover {
              animation: none !important;
            }
            .cs-pill,
            .cs-dock-btn,
            .cs-link-btn,
            .cs-input,
            .cs-textarea,
            .cs-btn-ghost,
            .cs-btn-primary {
              transition: none !important;
            }
          }
        </style>
        <div class="cs-wrapper" id="cs-wrapper">
          <div class="cs-toasts" id="cs-toasts" role="status" aria-live="polite" aria-atomic="false"></div>
          <div class="cs-note-popover hidden" id="cs-note-popover" role="dialog" aria-label="Approach and complexity notes">
            <div class="cs-note-header">
              <span class="cs-note-title">Approach &amp; Complexity</span>
              <button class="cs-close" id="cs-note-close" type="button" aria-label="Close note editor">×</button>
            </div>
            <div class="cs-note-row">
              <div class="cs-field">
                <label class="cs-label" for="cs-note-time">Time</label>
                <input class="cs-input" id="cs-note-time" type="text" placeholder="O(n)" autocomplete="off" />
                <div class="cs-bigo-row" data-target="time" role="group" aria-label="Time complexity presets">
                  <button class="cs-bigo-chip" type="button" data-val="O(1)">O(1)</button>
                  <button class="cs-bigo-chip" type="button" data-val="O(log n)">O(log n)</button>
                  <button class="cs-bigo-chip" type="button" data-val="O(n)">O(n)</button>
                  <button class="cs-bigo-chip" type="button" data-val="O(n log n)">O(n log n)</button>
                  <button class="cs-bigo-chip" type="button" data-val="O(n²)">O(n²)</button>
                </div>
              </div>
              <div class="cs-field">
                <label class="cs-label" for="cs-note-space">Space</label>
                <input class="cs-input" id="cs-note-space" type="text" placeholder="O(1)" autocomplete="off" />
                <div class="cs-bigo-row" data-target="space" role="group" aria-label="Space complexity presets">
                  <button class="cs-bigo-chip" type="button" data-val="O(1)">O(1)</button>
                  <button class="cs-bigo-chip" type="button" data-val="O(log n)">O(log n)</button>
                  <button class="cs-bigo-chip" type="button" data-val="O(n)">O(n)</button>
                  <button class="cs-bigo-chip" type="button" data-val="O(n²)">O(n²)</button>
                </div>
              </div>
            </div>
            <label class="cs-field">
              <span class="cs-label">Notes</span>
              <textarea class="cs-textarea" id="cs-note-text" rows="3" placeholder="Key insight, edge cases, or pattern..."></textarea>
            </label>
            <div class="cs-note-status" id="cs-note-status" role="status" aria-live="polite"></div>
            <div class="cs-note-footer">
              <span class="cs-note-hint">Ctrl+Enter · Esc</span>
              <div class="cs-note-footer-actions">
                <button class="cs-btn-ghost" id="cs-note-cancel" type="button">Cancel</button>
                <button class="cs-btn-primary" id="cs-note-save" type="button">Save Note</button>
              </div>
            </div>
          </div>
          <div class="cs-dock" id="cs-dock">
            <button
              class="cs-drag-handle"
              id="cs-drag-handle"
              type="button"
              title="Drag to move dock (double-click to reset)"
              aria-label="Drag to reposition CodeSync dock"
            >
              <svg width="8" height="12" viewBox="0 0 8 12" fill="currentColor" aria-hidden="true">
                <circle cx="2" cy="2" r="1"></circle>
                <circle cx="6" cy="2" r="1"></circle>
                <circle cx="2" cy="6" r="1"></circle>
                <circle cx="6" cy="6" r="1"></circle>
                <circle cx="2" cy="10" r="1"></circle>
                <circle cx="6" cy="10" r="1"></circle>
              </svg>
            </button>
            <div class="cs-dock-actions hidden" id="cs-dock-actions">
              <button class="cs-dock-btn" id="cs-note-btn" type="button" title="Add or edit approach notes" aria-expanded="false">Note</button>
              <button class="cs-dock-btn" id="cs-review-btn" type="button" title="Flag for spaced-repetition review" aria-pressed="false">Flag</button>
            </div>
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

      wrapperEl = shadowRoot.getElementById('cs-wrapper');
      dockEl = shadowRoot.getElementById('cs-dock');
      dragHandleEl = shadowRoot.getElementById('cs-drag-handle');
      pushBtnEl = shadowRoot.getElementById('cs-push-btn');
      pushLabelEl = shadowRoot.getElementById('cs-label');
      statusDotEl = shadowRoot.getElementById('cs-dot');
      repoSubEl = shadowRoot.getElementById('cs-repo-sub');
      dockActionsEl = shadowRoot.getElementById('cs-dock-actions');
      noteBtnEl = shadowRoot.getElementById('cs-note-btn');
      reviewBtnEl = shadowRoot.getElementById('cs-review-btn');
      notePopoverEl = shadowRoot.getElementById('cs-note-popover');
      noteCloseBtnEl = shadowRoot.getElementById('cs-note-close');
      noteTimeInputEl = shadowRoot.getElementById('cs-note-time');
      noteSpaceInputEl = shadowRoot.getElementById('cs-note-space');
      noteTextareaEl = shadowRoot.getElementById('cs-note-text');
      noteStatusEl = shadowRoot.getElementById('cs-note-status');
      noteCancelBtnEl = shadowRoot.getElementById('cs-note-cancel');
      noteSaveBtnEl = shadowRoot.getElementById('cs-note-save');
      toastStackEl = shadowRoot.getElementById('cs-toasts');

      applyHostPosition(loadSavedDockPosition(platform) || getDefaultDockPosition(platform, defaultPosition));

      if (dragHandleEl) {
        let dragState = null;

        dragHandleEl.addEventListener('pointerdown', (event) => {
          if (event.button !== 0 || !hostEl) return;
          event.preventDefault();
          const rect = hostEl.getBoundingClientRect();
          dragState = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            origLeft: rect.left,
            origBottom: window.innerHeight - rect.bottom,
            width: rect.width,
            moved: false,
          };
          dragHandleEl.setPointerCapture?.(event.pointerId);
        });

        dragHandleEl.addEventListener('pointermove', (event) => {
          if (!dragState || event.pointerId !== dragState.pointerId || !hostEl) return;
          const dx = event.clientX - dragState.startX;
          const dy = event.clientY - dragState.startY;
          if (!dragState.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
          dragState.moved = true;

          const vw = Math.max(320, window.innerWidth || 1280);
          const vh = Math.max(240, window.innerHeight || 720);
          const nextLeft = Math.max(12, Math.min(vw - Math.max(140, dragState.width) - 12, dragState.origLeft + dx));
          const nextBottom = Math.max(12, Math.min(vh - 64, dragState.origBottom - dy));
          const centerX = nextLeft + dragState.width / 2;
          const nextPos =
            centerX < vw / 2
              ? { bottom: Math.round(nextBottom), left: Math.round(nextLeft) }
              : { bottom: Math.round(nextBottom), right: Math.round(Math.max(12, vw - (nextLeft + dragState.width))) };

          dragState.lastPos = nextPos;
          applyHostPosition(nextPos);
        });

        const finishDrag = (event) => {
          if (!dragState || event.pointerId !== dragState.pointerId) return;
          if (dragState.moved && dragState.lastPos) {
            saveDockPosition(platform, dragState.lastPos);
          }
          dragHandleEl.releasePointerCapture?.(event.pointerId);
          dragState = null;
        };

        dragHandleEl.addEventListener('pointerup', finishDrag);
        dragHandleEl.addEventListener('pointercancel', finishDrag);
        dragHandleEl.addEventListener('dblclick', (event) => {
          event.preventDefault();
          saveDockPosition(platform, null);
          applyHostPosition(getDefaultDockPosition(platform, defaultPosition));
        });
      }

      pushBtnEl.addEventListener('click', async () => {
        if (!currentConfig.setupComplete) {
          await sendToBackground(MESSAGE_TYPES.OPEN_SETUP);
          return;
        }
        if (typeof onManualPush === 'function') {
          await onManualPush();
        }
      });

      noteBtnEl.addEventListener('click', () => {
        if (isNotePopoverOpen) {
          closeNotePopover();
        } else {
          openNotePopover();
        }
      });

      reviewBtnEl.addEventListener('click', async () => {
        await toggleReviewForCurrent();
      });

      noteCloseBtnEl.addEventListener('click', closeNotePopover);
      noteCancelBtnEl.addEventListener('click', closeNotePopover);
      noteSaveBtnEl.addEventListener('click', handleSaveNote);

      notePopoverEl.addEventListener('click', (event) => {
        const chip = event.target instanceof Element ? event.target.closest('.cs-bigo-chip') : null;
        if (!chip) return;
        const row = chip.closest('.cs-bigo-row');
        const target = row?.getAttribute('data-target');
        const val = chip.getAttribute('data-val') || '';
        if (target === 'time' && noteTimeInputEl) {
          noteTimeInputEl.value = val;
        } else if (target === 'space' && noteSpaceInputEl) {
          noteSpaceInputEl.value = val;
        }
        syncBigoChipStates();
      });

      noteTimeInputEl.addEventListener('input', syncBigoChipStates);
      noteSpaceInputEl.addEventListener('input', syncBigoChipStates);

      notePopoverEl.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          closeNotePopover();
          noteBtnEl?.focus();
        } else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
          event.preventDefault();
          handleSaveNote();
        }
      });

      renderDock();
    }

    function syncBigoChipStates() {
      if (!notePopoverEl) return;
      const tVal = (noteTimeInputEl?.value || '').trim();
      const sVal = (noteSpaceInputEl?.value || '').trim();
      for (const chip of notePopoverEl.querySelectorAll('.cs-bigo-chip')) {
        const target = chip.closest('.cs-bigo-row')?.getAttribute('data-target');
        const val = chip.getAttribute('data-val') || '';
        const isMatch = target === 'time' ? tVal === val : sVal === val;
        chip.classList.toggle('active', isMatch);
      }
    }

    function openNotePopover() {
      if (isPlatformDisabled(currentConfig, platform)) return;
      if (!currentSyncedEntry?.folderPath) return;
      if (!shadowRoot || !document.getElementById('codesync-shadow-host')) {
        mountUI();
      }
      if (!notePopoverEl) return;

      const existing = currentSyncedEntry.approachNotes || {};
      noteTimeInputEl.value = existing.timeComplexity || '';
      noteSpaceInputEl.value = existing.spaceComplexity || '';
      noteTextareaEl.value = existing.notes || '';
      noteStatusEl.textContent = '';
      noteStatusEl.className = 'cs-note-status';
      syncBigoChipStates();

      isNotePopoverOpen = true;
      notePopoverEl.classList.remove('hidden');
      noteBtnEl?.setAttribute('aria-expanded', 'true');
      noteTimeInputEl.focus();
    }

    function closeNotePopover() {
      isNotePopoverOpen = false;
      if (notePopoverEl) {
        notePopoverEl.classList.add('hidden');
      }
      noteBtnEl?.setAttribute('aria-expanded', 'false');
    }

    async function handleSaveNote() {
      if (isSavingNote || !currentSyncedEntry?.folderPath) return;

      const timeComplexity = (noteTimeInputEl?.value || '').trim();
      const spaceComplexity = (noteSpaceInputEl?.value || '').trim();
      const notes = (noteTextareaEl?.value || '').trim();

      if (!timeComplexity && !spaceComplexity && !notes) {
        noteStatusEl.textContent = 'Enter complexity or approach notes before saving.';
        noteStatusEl.className = 'cs-note-status error';
        return;
      }

      isSavingNote = true;
      noteSaveBtnEl.disabled = true;
      noteSaveBtnEl.textContent = 'Saving...';
      noteStatusEl.textContent = '';
      noteStatusEl.className = 'cs-note-status';

      try {
        const res = await sendToBackground(MESSAGE_TYPES.UPDATE_NOTE, {
          folderPath: currentSyncedEntry.folderPath,
          platform,
          timeComplexity,
          spaceComplexity,
          notes,
        });

        if (res?.ok) {
          currentSyncedEntry = {
            ...currentSyncedEntry,
            approachNotes: { timeComplexity, spaceComplexity, notes },
          };
          closeNotePopover();
          renderDock();
          showToast({
            variant: 'success',
            title: 'Approach notes saved',
            body: `Updated ${res.result?.readmePath || 'README.md'} on GitHub.`,
            linkUrl: res.result?.commitUrl || res.result?.readmeUrl || '',
            linkLabel: 'View Commit ↗',
          });
        } else {
          noteStatusEl.textContent = res?.error || 'Could not update approach notes.';
          noteStatusEl.className = 'cs-note-status error';
        }
      } finally {
        isSavingNote = false;
        if (noteSaveBtnEl) {
          noteSaveBtnEl.disabled = false;
          noteSaveBtnEl.textContent = 'Save Note';
        }
      }
    }

    async function toggleReviewForCurrent() {
      if (isTogglingReview || !currentSyncedEntry) return { ok: false };
      isTogglingReview = true;
      if (reviewBtnEl) reviewBtnEl.disabled = true;

      try {
        const res = await sendToBackground(MESSAGE_TYPES.TOGGLE_REVIEW, {
          folderPath: currentSyncedEntry.folderPath || '',
          platform,
          problemSlug: currentSyncedEntry.problemSlug || currentSlug,
          problemTitle: currentSyncedEntry.problemTitle || '',
        });

        if (res?.ok) {
          currentSyncedEntry = {
            ...currentSyncedEntry,
            review: res.review || null,
          };
          renderDock();
          return { ok: true, flagged: Boolean(res.review), review: res.review || null };
        }
        return { ok: false, error: res?.error || 'Could not update review flag.' };
      } finally {
        isTogglingReview = false;
        if (reviewBtnEl) reviewBtnEl.disabled = false;
      }
    }

    function getTargetRepoLabel() {
      const key = String(platform || '').trim().toLowerCase();
      const route = currentConfig.platformRoutes?.[key];
      if (route && route.owner && route.repo) {
        return `${route.owner}/${route.repo}`;
      }
      return `${currentConfig.owner}/${currentConfig.repo}`;
    }

    function renderDock() {
      if (isPlatformDisabled(currentConfig, platform)) {
        unmountUI();
        return;
      }

      const visible = Boolean(isProblemPage()) && currentConfig.showFloatingButton;
      if (!visible) {
        if (dockEl) dockEl.classList.add('hidden');
        closeNotePopover();
        return;
      }

      if (!shadowRoot || !document.getElementById('codesync-shadow-host')) {
        mountUI();
      }
      if (!dockEl || !pushBtnEl) return;

      dockEl.classList.remove('hidden');

      const showSyncedActions = Boolean(
        currentConfig.setupComplete &&
          currentSyncedEntry &&
          currentSyncedEntry.folderPath &&
          !isSyncing
      );

      if (dockActionsEl) {
        dockActionsEl.classList.toggle('hidden', !showSyncedActions);
      }

      if (showSyncedActions && noteBtnEl && reviewBtnEl) {
        const notesObj = currentSyncedEntry.approachNotes;
        const hasNotes = hasApproachNotes(notesObj);
        const timeLabel = String(notesObj?.timeComplexity || '').trim();
        noteBtnEl.textContent = hasNotes ? (timeLabel ? `Note · ${timeLabel}` : 'Edit Note') : 'Note';
        noteBtnEl.classList.toggle('has-note', hasNotes);
        noteBtnEl.title = hasNotes ? 'Edit approach & complexity notes' : 'Add approach & complexity notes';

        const isFlagged = Boolean(currentSyncedEntry.review && !currentSyncedEntry.review.mastered);
        reviewBtnEl.textContent = isFlagged ? 'Flagged' : 'Flag';
        reviewBtnEl.classList.toggle('active', isFlagged);
        reviewBtnEl.setAttribute('aria-pressed', String(isFlagged));
        reviewBtnEl.title = isFlagged ? 'Flagged for spaced-repetition review' : 'Flag for spaced-repetition review';
      } else {
        closeNotePopover();
      }

      const targetRepoLabel = getTargetRepoLabel();

      if (isSyncing) {
        pushBtnEl.disabled = true;
        statusDotEl.className = 'cs-dot syncing';
        pushLabelEl.textContent = 'Syncing to GitHub...';
        repoSubEl.textContent = targetRepoLabel;
        return;
      }

      if (isWaitingForVerdict) {
        pushBtnEl.disabled = false;
        statusDotEl.className = 'cs-dot syncing';
        pushLabelEl.textContent = 'Checking verdict...';
        repoSubEl.textContent = targetRepoLabel;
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
      repoSubEl.textContent = targetRepoLabel;
    }

    function showToast({
      variant = 'info',
      title,
      body = '',
      linkUrl = '',
      linkLabel = '',
      actionLabel = '',
      onAction = null,
      actions = [],
      duration = 6500,
    }) {
      if (isPlatformDisabled(currentConfig, platform)) return;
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

      let timeoutId = null;
      function removeToast() {
        if (timeoutId) clearTimeout(timeoutId);
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }

      const customActions = Array.isArray(actions) ? actions : [];
      if (linkUrl || (actionLabel && onAction) || customActions.length > 0) {
        const actionsRow = document.createElement('div');
        actionsRow.className = 'cs-toast-actions';

        if (linkUrl) {
          const a = document.createElement('a');
          a.className = 'cs-link-btn primary';
          a.href = linkUrl;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = linkLabel || 'View Commit ↗';
          actionsRow.appendChild(a);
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
          actionsRow.appendChild(btn);
        }

        for (const action of customActions) {
          if (!action || !action.label || typeof action.onClick !== 'function') continue;
          const btn = document.createElement('button');
          btn.className = `cs-link-btn secondary${action.active ? ' active' : ''}`;
          btn.type = 'button';
          btn.textContent = action.label;
          if (typeof action.active === 'boolean') {
            btn.setAttribute('aria-pressed', String(action.active));
          }
          btn.addEventListener('click', async () => {
            await action.onClick(btn, removeToast);
            if (!action.keepOpen) {
              removeToast();
            }
          });
          actionsRow.appendChild(btn);
        }

        toast.appendChild(actionsRow);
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
        currentConfig = {
          ...currentConfig,
          ...(res.config || {}),
          disabledPlatforms: Array.isArray(res.config?.disabledPlatforms)
            ? res.config.disabledPlatforms
            : Array.isArray(res.disabledPlatforms)
              ? res.disabledPlatforms
              : currentConfig.disabledPlatforms,
        };
        currentSyncedEntry = slug ? res.syncedEntry || null : null;
        renderDock();
      }
    }

    async function performSync(payload) {
      if (isSyncing) return { ok: false, skipped: true };
      if (!payload?.isManual && isPlatformDisabled(currentConfig, platform)) {
        return { ok: false, skipped: true, code: 'PLATFORM_DISABLED' };
      }

      isSyncing = true;
      isWaitingForVerdict = false;
      renderDock();

      try {
        const normalized = {
          ...payload,
          platform,
          timestamp: payload.timestamp || Date.now(),
        };

        debugLog(platform, 'performSync', {
          problemSlug: normalized.problemSlug,
          problemTitle: normalized.problemTitle,
          language: normalized.language,
          difficulty: normalized.difficulty,
          codeLen: (normalized.code || '').length,
          isManual: Boolean(normalized.isManual),
        });

        const res = await sendToBackground(MESSAGE_TYPES.SYNC_SUBMISSION, normalized);
        debugLog(platform, 'syncResult', res);

        if (res?.ok) {
          const folderPath = res.folderPath || deriveFolderPath(res.solutionPath);
          currentSyncedEntry = {
            ...(currentSyncedEntry || {}),
            solutionUrl: res.solutionUrl,
            commitUrl: res.commitUrl,
            solutionPath: res.solutionPath,
            folderPath,
            problemTitle: normalized.problemTitle || currentSyncedEntry?.problemTitle || '',
            problemSlug: normalized.problemSlug || currentSlug,
            platform,
          };
          if (!res.alreadySynced) {
            const idPrefix = normalized.problemId ? `${normalized.problemId}. ` : '';
            const toastActions = [];
            if (folderPath) {
              toastActions.push({
                label: hasApproachNotes(currentSyncedEntry.approachNotes) ? 'Edit Note' : 'Add Note',
                onClick: () => openNotePopover(),
              });
              const isToastFlagged = Boolean(
                currentSyncedEntry.review && !currentSyncedEntry.review.mastered
              );
              toastActions.push({
                label: isToastFlagged ? 'Flagged' : 'Flag for Review',
                active: isToastFlagged,
                keepOpen: true,
                onClick: async (btnEl) => {
                  const toggleRes = await toggleReviewForCurrent();
                  if (toggleRes.ok) {
                    btnEl.textContent = toggleRes.flagged ? 'Flagged' : 'Flag for Review';
                    btnEl.classList.toggle('active', toggleRes.flagged);
                    btnEl.setAttribute('aria-pressed', String(toggleRes.flagged));
                  }
                },
              });
            }
            showToast({
              variant: 'success',
              title: `Synced ${platform} to GitHub`,
              body: `${idPrefix}${normalized.problemTitle} -> ${res.solutionPath}`,
              linkUrl: res.commitUrl || res.solutionUrl,
              linkLabel: 'View Commit ↗',
              actions: toastActions,
              duration: 8500,
            });
          }
        } else if (res?.skipped) {
          // Auto-push paused, platform disabled, or non-accepted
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
      if (isPlatformDisabled(currentConfig, platform)) {
        isWaitingForVerdict = false;
        return;
      }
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

      if (isPlatformDisabled(currentConfig, platform)) return;

      debugLog(platform, 'pageMessage', msg.type, msg.payload);

      if (typeof onPageMessage === 'function') {
        onPageMessage(msg);
      }
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && (changes.codesync_config || changes.codesync_reviews)) {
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
          closeNotePopover();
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

    /**
     * Diff-only DOM verdict fallback that ignores pre-existing Accepted text left over
     * from a prior Run or prior Submit, and cancels immediately when throttle/failure banners appear.
     */
    function createDomVerdictWatcher({
      isAcceptedText,
      isNegativeText,
      selector = 'h1, h2, h3, h4, span, div, p',
      windowMs = 45_000,
      cooldownMs = 8_000,
      onAccepted,
    }) {
      let armedAt = 0;
      let lastFiredAt = 0;
      let staleNodes = new WeakSet();

      function matchesAccepted(el) {
        if (!el || el.nodeType !== 1) return false;
        if (el.id === 'codesync-shadow-host' || el.closest?.('#codesync-shadow-host')) return false;
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!txt || txt.length > 400) return false;
        return Boolean(isAcceptedText(txt, el));
      }

      function matchesNegative(text) {
        if (!text || text.length > 400) return false;
        if (typeof isNegativeText === 'function' && isNegativeText(text)) return true;
        return DEFAULT_NEGATIVE_RE.test(text);
      }

      function snapshotStale() {
        const nextStale = new WeakSet();
        try {
          const existing = document.querySelectorAll(selector);
          for (const el of existing) {
            if (matchesAccepted(el)) {
              nextStale.add(el);
            }
          }
        } catch {
          // ignore selector errors
        }
        staleNodes = nextStale;
      }

      function arm() {
        snapshotStale();
        armedAt = Date.now();
        setWaiting(true);
        debugLog(platform, 'domWatcher armed');
      }

      function disarm() {
        if (armedAt) {
          debugLog(platform, 'domWatcher disarmed');
        }
        armedAt = 0;
        setWaiting(false);
      }

      function collectMutatedElements(mutations) {
        const added = new Set();
        for (const m of mutations) {
          if (m.type === 'characterData') {
            const parent = m.target?.parentElement;
            if (parent) {
              if (!matchesAccepted(parent)) {
                staleNodes.delete(parent);
              }
              added.add(parent);
            }
          } else if (m.type === 'childList') {
            if (m.target && m.target.nodeType === 1) {
              if (!matchesAccepted(m.target)) {
                staleNodes.delete(m.target);
              }
              added.add(m.target);
            }
            for (const node of m.addedNodes || []) {
              if (!node) continue;
              if (node.nodeType === 1) {
                added.add(node);
                if (typeof node.querySelectorAll === 'function') {
                  for (const child of node.querySelectorAll(selector)) {
                    added.add(child);
                  }
                }
              } else if (node.nodeType === 3 && node.parentElement) {
                added.add(node.parentElement);
              }
            }
          }
        }
        return added;
      }

      const observer = new MutationObserver((mutations) => {
        if (!armedAt) return;
        if (!isProblemPage()) return;
        const now = Date.now();
        if (now - armedAt > windowMs) {
          disarm();
          return;
        }
        if (now - lastFiredAt < cooldownMs) return;

        const candidates = collectMutatedElements(mutations);
        let freshAccepted = null;

        for (const el of candidates) {
          if (!el || el.nodeType !== 1) continue;
          if (el.id === 'codesync-shadow-host' || el.closest?.('#codesync-shadow-host')) continue;
          if (staleNodes.has(el)) continue;

          const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
          if (!txt || txt.length > 400) continue;

          if (matchesNegative(txt)) {
            debugLog(platform, 'domWatcher cancelled on negative/throttle text', txt.slice(0, 80));
            disarm();
            return;
          }

          if (!freshAccepted && matchesAccepted(el)) {
            freshAccepted = el;
          }
        }

        if (freshAccepted) {
          debugLog(platform, 'domWatcher detected fresh Accepted node', (freshAccepted.textContent || '').trim().slice(0, 80));
          lastFiredAt = now;
          armedAt = 0;
          setWaiting(false);
          if (typeof onAccepted === 'function') {
            onAccepted();
          }
        }
      });

      if (document.body) {
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      }

      return { arm, disarm, isArmed: () => Boolean(armedAt) };
    }

    refreshState();

    return {
      performSync,
      requestEditorCode,
      showToast,
      setWaiting,
      refreshState,
      renderDock,
      openNotePopover,
      toggleReviewForCurrent,
      createDomVerdictWatcher,
      debug: (...args) => debugLog(platform, ...args),
      isDisabled: () => isPlatformDisabled(currentConfig, platform),
      getConfig: () => currentConfig,
    };
  }

  window.CodeSyncWidget = { create, sendToBackground };
})();
