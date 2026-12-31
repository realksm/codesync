import { DEFAULT_GITHUB_OAUTH_CLIENT_ID, MESSAGE_TYPES } from '../shared/constants.js';
import { applyTheme, initTheme } from '../shared/theme.js';
import {
  ACTIVE_PLATFORM_IDS,
  PLATFORM_SAMPLES,
  VALID_FOLDER_PRESETS,
  escapeHtml,
  renderCommitPreview,
} from './commit-preview.js';
import {
  buildSettingsExport,
  downloadSettingsFile,
  parseSettingsImport,
} from './settings-transfer.js';

initTheme(document.getElementById('theme-toggle-btn'));

const BACKFILL_POLL_INTERVAL_MS = 1000;

const els = {
  connectionPill: document.getElementById('connection-pill'),
  connectionPillText: document.getElementById('connection-pill-text'),
  globalBanner: document.getElementById('global-banner'),
  globalBannerText: document.getElementById('global-banner-text'),
  globalBannerSaveBtn: document.getElementById('global-banner-save-btn'),
  globalBannerLink: document.getElementById('global-banner-link'),

  connectedAccountBar: document.getElementById('connected-account-bar'),
  accountAvatar: document.getElementById('account-avatar'),
  accountName: document.getElementById('account-name'),
  accountTokenType: document.getElementById('account-token-type'),
  accountTokenPreview: document.getElementById('account-token-preview'),
  changeTokenBtn: document.getElementById('change-token-btn'),
  disconnectBtn: document.getElementById('disconnect-btn'),
  disconnectConfirmBtn: document.getElementById('disconnect-confirm-btn'),
  disconnectCancelBtn: document.getElementById('disconnect-cancel-btn'),

  tokenInputGroup: document.getElementById('token-input-group'),
  tabAuthPat: document.getElementById('tab-auth-pat'),
  tabAuthDevice: document.getElementById('tab-auth-device'),
  panelAuthPat: document.getElementById('panel-auth-pat'),
  panelAuthDevice: document.getElementById('panel-auth-device'),
  deviceClientId: document.getElementById('device-client-id'),
  startDeviceAuthBtn: document.getElementById('start-device-auth-btn'),
  deviceAuthError: document.getElementById('device-auth-error'),
  deviceCodePanel: document.getElementById('device-code-panel'),
  deviceUserCode: document.getElementById('device-user-code'),
  copyDeviceCodeBtn: document.getElementById('copy-device-code-btn'),
  openDeviceUriLink: document.getElementById('open-device-uri-link'),
  cancelDeviceAuthBtn: document.getElementById('cancel-device-auth-btn'),
  deviceAuthStatus: document.getElementById('device-auth-status'),
  tokenInput: document.getElementById('token-input'),
  tokenError: document.getElementById('token-error'),
  toggleTokenBtn: document.getElementById('toggle-token-btn'),
  verifyTokenBtn: document.getElementById('verify-token-btn'),

  repoTabs: document.getElementById('repo-tabs'),
  repoSectionDesc: document.getElementById('repo-section-desc'),
  repoAccessCallout: document.getElementById('repo-access-callout'),
  tabExisting: document.getElementById('tab-existing'),
  tabCreate: document.getElementById('tab-create'),
  panelExisting: document.getElementById('panel-existing'),
  panelCreate: document.getElementById('panel-create'),

  repoSearchRow: document.getElementById('repo-search-row'),
  repoAutoNote: document.getElementById('repo-auto-note'),
  repoSelectedNote: document.getElementById('repo-selected-note'),
  changeRepoBtn: document.getElementById('change-repo-btn'),
  refreshSingleRepoBtn: document.getElementById('refresh-single-repo-btn'),
  repoSearch: document.getElementById('repo-search'),
  refreshReposBtn: document.getElementById('refresh-repos-btn'),
  repoList: document.getElementById('repo-list'),
  repoError: document.getElementById('repo-error'),

  newRepoName: document.getElementById('new-repo-name'),
  newRepoError: document.getElementById('new-repo-error'),
  newRepoDesc: document.getElementById('new-repo-desc'),
  newRepoPrivate: document.getElementById('new-repo-private'),
  createRepoBtn: document.getElementById('create-repo-btn'),

  branchInput: document.getElementById('branch-input'),
  branchSuggestions: document.getElementById('branch-suggestions'),
  basepathInput: document.getElementById('basepath-input'),

  folderPresetGroup: document.getElementById('folder-preset-group'),
  folderPathPreview: document.getElementById('folder-path-preview'),
  customTemplatePanel: document.getElementById('custom-template-panel'),
  folderTemplateInput: document.getElementById('folder-template-input'),
  templateTokenList: document.getElementById('template-token-list'),

  prefAutoPush: document.getElementById('pref-auto-push'),
  prefFloatingBtn: document.getElementById('pref-floating-btn'),
  prefKeepMultiple: document.getElementById('pref-keep-multiple'),
  prefIncludeReadme: document.getElementById('pref-include-readme'),
  prefRootReadme: document.getElementById('pref-root-readme'),
  rebuildReadmeBtn: document.getElementById('rebuild-readme-btn'),
  rebuildReadmeStatus: document.getElementById('rebuild-readme-status'),
  prefStatsCommit: document.getElementById('pref-stats-commit'),

  platformToggleGrid: document.getElementById('platform-toggle-grid'),
  enabledPlatformsBadge: document.getElementById('enabled-platforms-badge'),
  sidebarPlatformsBadge: document.getElementById('sidebar-platforms-badge'),
  routesCountBadge: document.getElementById('routes-count-badge'),
  routePlatformSelect: document.getElementById('route-platform-select'),
  routeRepoSelect: document.getElementById('route-repo-select'),
  routeBranchInput: document.getElementById('route-branch-input'),
  routeBasepathInput: document.getElementById('route-basepath-input'),
  routeApplyBtn: document.getElementById('route-apply-btn'),
  platformRoutesList: document.getElementById('platform-routes-list'),

  saveBar: document.getElementById('save-bar'),
  dirtyDot: document.getElementById('dirty-dot'),
  saveBarMessage: document.getElementById('save-bar-message'),
  saveBarLive: document.getElementById('save-bar-live'),
  selectedRepoSummary: document.getElementById('selected-repo-summary'),
  saveConfigBtn: document.getElementById('save-config-btn'),
  wizardNav: document.getElementById('wizard-nav'),
  wizardStepCounter: document.getElementById('wizard-step-counter'),
  wizardBackBtn: document.getElementById('wizard-back-btn'),
  wizardNextBtn: document.getElementById('wizard-next-btn'),

  backfillPlatformIcon: document.getElementById('backfill-platform-icon'),
  backfillPlatform: document.getElementById('backfill-platform'),
  backfillHandleField: document.getElementById('backfill-handle-field'),
  backfillHandleLabel: document.getElementById('backfill-handle-label'),
  backfillHandle: document.getElementById('backfill-handle'),
  backfillStatusBadge: document.getElementById('backfill-status-badge'),
  backfillLimit: document.getElementById('backfill-limit'),
  backfillCommitMode: document.getElementById('backfill-commit-mode'),
  backfillStartBtn: document.getElementById('backfill-start-btn'),
  backfillPauseBtn: document.getElementById('backfill-pause-btn'),
  backfillCancelBtn: document.getElementById('backfill-cancel-btn'),
  backfillProgress: document.getElementById('backfill-progress'),
  backfillCurrentProblem: document.getElementById('backfill-current-problem'),
  backfillCounter: document.getElementById('backfill-counter'),
  backfillProgressTrack: document.getElementById('backfill-progress-track'),
  backfillProgressFill: document.getElementById('backfill-progress-fill'),
  backfillStatImported: document.getElementById('backfill-stat-imported'),
  backfillStatSkipped: document.getElementById('backfill-stat-skipped'),
  backfillStatFailedWrap: document.getElementById('backfill-stat-failed-wrap'),
  backfillStatFailed: document.getElementById('backfill-stat-failed'),
  backfillEtaWrap: document.getElementById('backfill-eta-wrap'),
  backfillEta: document.getElementById('backfill-eta'),
  backfillError: document.getElementById('backfill-error'),

  exportSettingsBtn: document.getElementById('export-settings-btn'),
  importSettingsBtn: document.getElementById('import-settings-btn'),
  importSettingsFile: document.getElementById('import-settings-file'),
  transferStatus: document.getElementById('transfer-status'),
  transferError: document.getElementById('transfer-error'),

  previewTree: document.getElementById('preview-tree'),
  commitPreview: document.getElementById('commit-preview'),
  previewBranchPill: document.getElementById('preview-branch-pill'),
  platformPreviewList: document.getElementById('platform-preview-list'),

  trackStep1: document.getElementById('track-step-1'),
  trackStep2: document.getElementById('track-step-2'),
  trackStep3: document.getElementById('track-step-3'),
};

const state = {
  setupComplete: false,
  wizardStep: 1,
  hasSavedToken: false,
  pendingToken: '',
  tokenType: '',
  editingToken: false,
  username: '',
  avatarUrl: '',
  tokenPreview: '',
  repos: [],
  repoPickerOpen: false,
  writeAccess: 'unchecked',
  selectedOwner: '',
  selectedRepo: '',
  branch: 'main',
  basePath: '',
  folderPreset: 'difficulty',
  folderTemplate: '',
  disabledPlatforms: new Set(),
  platformRoutes: {},
  githubOAuthClientId: '',
  previewPlatform: 'LeetCode',
  isDirty: false,
  editCount: 0,
  /** Outcome of the last save, shown in the save bar: null or { type: 'saved' | 'error', message }. */
  saveResult: null,
  backfillStatus: null,
};

let disconnectTimer = null;
let backfillPollTimer = null;
let backfillPollInFlight = false;
let devicePollTimer = null;
let devicePollRun = 0;

const PLATFORM_DISPLAY_NAMES = {
  leetcode: 'LeetCode',
  geeksforgeeks: 'GeeksforGeeks',
  codeforces: 'Codeforces',
  hackerrank: 'HackerRank',
  codechef: 'CodeChef',
  neetcode: 'NeetCode',
  takeuforward: 'TakeUForward',
  atcoder: 'AtCoder',
  cses: 'CSES',
  code360: 'Code360',
};

const BACKFILL_HANDLES_KEY = 'codesync_backfill_handles';

function sendBg(type, payload = {}) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type, payload }, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(res || { ok: false, error: 'No response from background service worker.' });
    });
  });
}

function showBanner(type, message, { showLeetCodeLink = false, showSaveAction = false } = {}) {
  els.globalBanner.className = `banner ${type}`;
  els.globalBannerText.textContent = message;
  els.globalBannerLink.classList.toggle('hidden', !showLeetCodeLink);
  els.globalBannerSaveBtn?.classList.toggle('hidden', !showSaveAction);
}

function hideBanner() {
  els.globalBanner.classList.add('hidden');
  els.globalBannerSaveBtn?.classList.add('hidden');
}

function setButtonLoading(btn, loading, label) {
  if (!btn) return;
  btn.disabled = loading;
  btn.classList.toggle('is-loading', loading);
  btn.setAttribute('aria-busy', String(loading));
  if (typeof label === 'string') {
    btn.textContent = label;
  }
}

function setFieldError(inputEl, errorEl, message) {
  if (!errorEl) return;
  if (message) {
    errorEl.textContent = message;
    errorEl.classList.remove('hidden');
    if (inputEl) inputEl.setAttribute('aria-invalid', 'true');
  } else {
    errorEl.textContent = '';
    errorEl.classList.add('hidden');
    if (inputEl) inputEl.removeAttribute('aria-invalid');
  }
}

/** Shows a token problem on the token tab, which may not be the open one. */
function showTokenError(message) {
  switchAuthMode('pat');
  setFieldError(els.tokenInput, els.tokenError, message);
  els.tokenInput.focus();
}

/** Asks the user to connect GitHub, using whichever sign-in tab is open. */
function showConnectFirstError(message) {
  if (!els.panelAuthDevice || els.panelAuthDevice.classList.contains('hidden')) {
    showTokenError(message);
    return;
  }
  setFieldError(null, els.deviceAuthError, message);
  els.startDeviceAuthBtn?.focus();
}

function clearAllFieldErrors() {
  setFieldError(els.tokenInput, els.tokenError, '');
  setFieldError(els.deviceClientId, els.deviceAuthError, '');
  setFieldError(els.repoSearch, els.repoError, '');
  setFieldError(els.newRepoName, els.newRepoError, '');
}

const SAVED_MESSAGE_MS = 4000;
let saveResultTimer = null;

/** Draws the save bar: the last save's outcome first, then unsaved changes, then the target repo. */
function syncDirtyUI() {
  const result = state.saveResult;
  const saving = els.saveConfigBtn.classList.contains('is-loading');
  const showDirty = state.isDirty && !result && !saving;
  const message = result ? result.message : showDirty ? 'Unsaved changes' : '';

  els.saveBar?.classList.toggle('is-dirty', showDirty);
  els.saveBar?.classList.toggle('is-saved', result?.type === 'saved');
  els.saveBar?.classList.toggle('is-error', result?.type === 'error');
  els.saveBar?.classList.toggle('has-message', Boolean(message));
  els.dirtyDot?.classList.toggle('hidden', !showDirty);
  if (els.saveBarMessage && els.saveBarMessage.textContent !== message) els.saveBarMessage.textContent = message;
  if (els.saveBarLive) els.saveBarLive.textContent = result ? result.message : '';
  if (!saving) {
    els.saveConfigBtn.textContent =
      result?.type === 'saved' ? 'Saved ✓' : result?.type === 'error' ? 'Try again' : 'Save Configuration';
  }
}

/** Shows how a save went, next to the button. Success clears itself; an error stays until the next edit or save. */
function setSaveResult(result) {
  clearTimeout(saveResultTimer);
  state.saveResult = result;
  syncDirtyUI();
  if (result?.type === 'saved') {
    saveResultTimer = setTimeout(() => setSaveResult(null), SAVED_MESSAGE_MS);
  }
}

function markDirty() {
  state.isDirty = true;
  state.editCount += 1;
  setSaveResult(null);
}

function syncBackfillAvailability() {
  const configured = Boolean(state.hasSavedToken && state.selectedOwner && state.selectedRepo);
  const phase = String(state.backfillStatus?.status || 'idle').toLowerCase();
  const isActive = phase === 'running' || phase === 'paused';
  if (els.backfillStartBtn && !isActive) {
    els.backfillStartBtn.disabled = !configured;
    els.backfillStartBtn.title = configured
      ? ''
      : 'Save your repository configuration above to enable LeetCode backfill.';
  }
  if (els.rebuildReadmeBtn && !els.rebuildReadmeBtn.classList.contains('is-loading')) {
    els.rebuildReadmeBtn.disabled = !configured;
  }
}

function formatEtaLabel(etaMs) {
  const ms = Number(etaMs);
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const totalSec = Math.max(1, Math.round(ms / 1000));
  if (totalSec < 60) return `~${totalSec}s left`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs > 0 ? `~${mins}m ${secs}s left` : `~${mins}m left`;
}

function getEffectiveTokenPayload() {
  const typed = els.tokenInput.value.trim();
  return typed ? { token: typed } : {};
}

function getDisabledPlatformsList() {
  return ACTIVE_PLATFORM_IDS.filter((id) => state.disabledPlatforms.has(id));
}

function syncWizardUI() {
  const inWizard = !state.setupComplete;
  document.body.classList.toggle('wizard-mode', inWizard);
  els.wizardNav?.classList.toggle('hidden', !inWizard);

  const stepCards = document.querySelectorAll('.card[data-wizard-step]');
  for (const card of stepCards) {
    const cardStep = Number(card.getAttribute('data-wizard-step'));
    card.classList.toggle('wizard-active', !inWizard || cardStep === state.wizardStep);
  }

  const tracks = [els.trackStep1, els.trackStep2, els.trackStep3];
  tracks.forEach((el, idx) => {
    if (!el) return;
    el.classList.toggle('current', inWizard && state.wizardStep === idx + 1);
  });

  if (!inWizard) return;

  const hasAuth = Boolean(state.username && (state.hasSavedToken || state.pendingToken));
  const hasRepo = Boolean(state.selectedOwner && state.selectedRepo);

  if (els.wizardStepCounter) {
    els.wizardStepCounter.textContent = `Step ${state.wizardStep} of 3`;
  }
  if (els.wizardBackBtn) {
    els.wizardBackBtn.classList.toggle('hidden', state.wizardStep <= 1);
  }
  if (els.wizardNextBtn && !els.wizardNextBtn.classList.contains('is-loading')) {
    if (state.wizardStep === 1) {
      els.wizardNextBtn.textContent = 'Continue →';
      els.wizardNextBtn.disabled = !hasAuth;
    } else if (state.wizardStep === 2) {
      els.wizardNextBtn.textContent = 'Continue →';
      els.wizardNextBtn.disabled = !hasRepo;
    } else {
      els.wizardNextBtn.textContent = 'Finish Setup';
      els.wizardNextBtn.disabled = !(hasAuth && hasRepo);
    }
  }
}

function goToWizardStep(nextStep) {
  const clamped = Math.max(1, Math.min(3, Number(nextStep) || 1));
  state.wizardStep = clamped;
  syncWizardUI();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function updateConnectionBadge(configured) {
  els.connectionPill.classList.toggle('connected', Boolean(configured));
  if (configured && state.selectedOwner && state.selectedRepo) {
    els.connectionPillText.textContent = `${state.selectedOwner}/${state.selectedRepo}`;
  } else if (state.username) {
    els.connectionPillText.textContent = `Connected as @${state.username}`;
  } else {
    els.connectionPillText.textContent = 'Not Configured';
  }

  const hasAuth = Boolean(state.username && (state.hasSavedToken || state.pendingToken));
  const hasRepo = Boolean(state.selectedOwner && state.selectedRepo);
  els.trackStep1?.classList.toggle('done', hasAuth);
  els.trackStep2?.classList.toggle('done', hasRepo);
  els.trackStep3?.classList.toggle('done', Boolean(configured));
  syncWizardUI();
}

function resetDisconnectConfirm() {
  if (disconnectTimer) {
    clearTimeout(disconnectTimer);
    disconnectTimer = null;
  }
  els.disconnectBtn.classList.remove('hidden');
  els.disconnectConfirmBtn.classList.add('hidden');
  els.disconnectCancelBtn.classList.add('hidden');
}

function updateAccountBar() {
  resetDisconnectConfirm();
  const isConnected = Boolean(state.username && (state.hasSavedToken || state.pendingToken));
  if (isConnected) {
    els.connectedAccountBar.classList.remove('hidden');
    els.accountName.textContent = `@${state.username}`;
    els.accountAvatar.src = state.avatarUrl || '../../icons/icon48.png';
    els.accountTokenPreview.textContent =
      state.tokenPreview || (state.pendingToken ? 'Token verified (unsaved)' : 'Token saved');
    if (els.accountTokenType) {
      const label =
        state.tokenType === 'fine-grained'
          ? 'Fine-grained PAT'
          : state.tokenType === 'oauth'
            ? 'GitHub OAuth'
            : state.tokenType === 'classic'
              ? 'Classic PAT'
              : '';
      els.accountTokenType.textContent = label;
      els.accountTokenType.classList.toggle('hidden', !label);
    }
    const showInput = !state.hasSavedToken || state.editingToken;
    els.tokenInputGroup?.classList.toggle('hidden', !showInput);
    if (els.changeTokenBtn) {
      els.changeTokenBtn.textContent = showInput ? 'Hide' : 'Change Sign-in';
      els.changeTokenBtn.classList.toggle('hidden', !state.hasSavedToken);
    }
  } else {
    els.connectedAccountBar.classList.add('hidden');
    els.tokenInputGroup?.classList.remove('hidden');
  }
}

function syncFolderPresetUI() {
  const preset = VALID_FOLDER_PRESETS.has(state.folderPreset) ? state.folderPreset : 'difficulty';
  state.folderPreset = preset;

  if (els.folderPresetGroup) {
    for (const card of els.folderPresetGroup.querySelectorAll('.preset-card')) {
      const radio = card.querySelector('input[type="radio"]');
      const active = Boolean(radio && radio.value === preset);
      card.classList.toggle('active', active);
      if (radio) radio.checked = active;
    }
  }

  els.customTemplatePanel?.classList.toggle('hidden', preset !== 'custom');
}

function syncPlatformToggleUI() {
  const total = ACTIVE_PLATFORM_IDS.length;
  const enabledCount = total - getDisabledPlatformsList().length;

  if (els.enabledPlatformsBadge) {
    els.enabledPlatformsBadge.textContent = `${enabledCount} / ${total} Enabled`;
  }
  if (els.sidebarPlatformsBadge) {
    els.sidebarPlatformsBadge.textContent =
      enabledCount === total ? `${total} Active` : `${enabledCount}/${total} Active`;
  }

  if (els.platformToggleGrid) {
    for (const input of els.platformToggleGrid.querySelectorAll('.platform-toggle-input')) {
      const id = input.getAttribute('data-platform-id');
      if (!id) continue;
      const isDisabled = state.disabledPlatforms.has(id);
      input.checked = !isDisabled;
      const card = input.closest('.platform-toggle-card');
      card?.classList.toggle('is-disabled', isDisabled);
    }
  }

  if (els.platformPreviewList) {
    for (const item of els.platformPreviewList.querySelectorAll('.platform-pill')) {
      const id = item.getAttribute('data-platform-id');
      if (!id) continue;
      const isDisabled = state.disabledPlatforms.has(id);
      item.classList.toggle('is-disabled', isDisabled);
    }
  }
}

function insertTemplateToken(token) {
  const input = els.folderTemplateInput;
  if (!input) return;

  const start = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
  const end = typeof input.selectionEnd === 'number' ? input.selectionEnd : input.value.length;
  const before = input.value.slice(0, start);
  const after = input.value.slice(end);

  const needsLeadingSlash = before.length > 0 && !before.endsWith('/') && !before.endsWith('-');
  const insertion = `${needsLeadingSlash ? '/' : ''}${token}`;
  input.value = `${before}${insertion}${after}`;

  const nextCursor = before.length + insertion.length;
  input.focus();
  input.setSelectionRange(nextCursor, nextCursor);

  state.folderTemplate = input.value;
  markDirty();
  updatePreview();
}

function updatePreview() {
  renderCommitPreview({ state, els });
}

function isSelectedRepo(repo) {
  return (
    repo.owner.toLowerCase() === state.selectedOwner.toLowerCase() &&
    repo.name.toLowerCase() === state.selectedRepo.toLowerCase()
  );
}

function openRepoPicker() {
  state.repoPickerOpen = true;
  els.repoSearch.value = '';
  renderRepoList();
  els.repoSearch.focus();
}

function renderRepoList() {
  syncRouteRepoSelect();
  const isSingleScopedRepo = state.repos.length === 1;
  // Once a repository is chosen, show only that one until the user clicks Change.
  const isCollapsed =
    !isSingleScopedRepo && !state.repoPickerOpen && state.repos.some(isSelectedRepo);
  const hideCreateTab = state.writeAccess === 'sole' && isSingleScopedRepo;
  els.repoTabs?.classList.toggle('hidden', hideCreateTab);
  els.repoSearchRow?.classList.toggle('hidden', isSingleScopedRepo || isCollapsed);
  els.repoSelectedNote?.classList.toggle('hidden', !isCollapsed);
  els.repoAutoNote?.classList.toggle('hidden', !isSingleScopedRepo);
  els.repoAccessCallout?.classList.toggle('hidden', state.writeAccess !== 'none');
  if (els.repoSectionDesc) {
    els.repoSectionDesc.textContent = hideCreateTab
      ? 'Your fine-grained PAT is scoped to this repository. Configure your branch and folder structure below.'
      : 'Select an existing repository or initialize a private one, then configure your folder structure.';
  }

  const query = isSingleScopedRepo || isCollapsed ? '' : els.repoSearch.value.trim().toLowerCase();
  const filtered = state.repos
    .filter((r) => !isCollapsed || isSelectedRepo(r))
    .filter(
      (r) =>
        r.fullName.toLowerCase().includes(query) ||
        (r.description || '').toLowerCase().includes(query)
    )
    .sort((a, b) => {
      const aSelected = isSelectedRepo(a);
      const bSelected = isSelectedRepo(b);
      if (aSelected !== bSelected) return aSelected ? -1 : 1;
      return 0;
    });

  if (state.repos.length === 0) {
    const emptyMsg =
      state.hasSavedToken || state.pendingToken
        ? 'No writable repositories found for this token. Grant "Contents: Read and write" access to your target repository on GitHub, then click Refresh.'
        : 'No repositories loaded yet. Verify your GitHub token or create a new repository.';
    els.repoList.innerHTML = `<div class="repo-empty">${emptyMsg}</div>`;
    return;
  }

  if (filtered.length === 0) {
    els.repoList.innerHTML = '<div class="repo-empty">No repositories match your search filter.</div>';
    return;
  }

  els.repoList.innerHTML = '';
  for (const repo of filtered) {
    const isSelected = isSelectedRepo(repo);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `repo-item${isSelected ? ' selected' : ''}`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(isSelected));

    const left = document.createElement('div');
    left.className = 'repo-item-body';
    const nameEl = document.createElement('div');
    nameEl.className = 'repo-item-name';
    nameEl.setAttribute('translate', 'no');
    nameEl.textContent = repo.fullName;
    left.appendChild(nameEl);

    if (repo.description) {
      const descEl = document.createElement('div');
      descEl.className = 'repo-item-desc';
      descEl.textContent = repo.description;
      left.appendChild(descEl);
    }

    const badge = document.createElement('span');
    badge.className = `badge ${repo.private ? 'badge-neutral' : 'badge-accent'}`;
    badge.textContent = repo.private ? 'Private' : 'Public';

    btn.appendChild(left);
    btn.appendChild(badge);

    btn.addEventListener('click', () => {
      markDirty();
      setFieldError(els.repoSearch, els.repoError, '');
      selectRepository(repo);
      if (!els.repoSelectedNote.classList.contains('hidden')) els.changeRepoBtn.focus();
    });
    els.repoList.appendChild(btn);
  }
}

async function selectRepository(repo, { preserveBranch = false } = {}) {
  state.selectedOwner = repo.owner;
  state.selectedRepo = repo.name;
  state.repoPickerOpen = false;
  if (!preserveBranch || !els.branchInput.value.trim()) {
    state.branch = repo.defaultBranch || 'main';
    els.branchInput.value = state.branch;
  }

  renderRepoList();
  syncRouteRepoSelect();
  renderPlatformRoutes();
  updatePreview();
  updateConnectionBadge(Boolean(state.hasSavedToken && state.selectedRepo));

  const res = await sendBg(MESSAGE_TYPES.LIST_BRANCHES, {
    ...getEffectiveTokenPayload(),
    owner: repo.owner,
    repo: repo.name,
  });

  els.branchSuggestions.innerHTML = '';
  if (res.ok && Array.isArray(res.branches) && res.branches.length > 0) {
    for (const b of res.branches) {
      const opt = document.createElement('option');
      opt.value = b;
      els.branchSuggestions.appendChild(opt);
    }
    if (!res.branches.includes(els.branchInput.value)) {
      els.branchInput.value = res.branches[0];
      updatePreview();
    }
  }
}

async function loadRepositories({
  preserveSavedBranch = false,
  probingMessage = '',
  forceDetectSoleRepo = false,
} = {}) {
  const isTypedNewToken = Boolean(els.tokenInput.value.trim());
  const isFineGrained = state.tokenType === 'fine-grained';
  const useCachedSoleRepo =
    !forceDetectSoleRepo &&
    !isTypedNewToken &&
    isFineGrained &&
    state.writeAccess === 'sole' &&
    Boolean(state.selectedOwner && state.selectedRepo);

  const shouldDetectSoleRepo =
    !useCachedSoleRepo &&
    (forceDetectSoleRepo ||
      isTypedNewToken ||
      !(preserveSavedBranch && state.selectedRepo) ||
      (isFineGrained && state.writeAccess === 'unchecked'));

  setButtonLoading(els.refreshReposBtn, true, 'Loading…');
  setButtonLoading(els.refreshSingleRepoBtn, true, 'Loading…');
  if (probingMessage && els.repoList) {
    els.repoList.innerHTML = `<div class="repo-empty">${escapeHtml(probingMessage)}</div>`;
  }

  const res = await sendBg(MESSAGE_TYPES.LIST_REPOS, {
    ...getEffectiveTokenPayload(),
    detectSoleRepo: shouldDetectSoleRepo,
  });

  setButtonLoading(els.refreshReposBtn, false, 'Refresh');
  setButtonLoading(els.refreshSingleRepoBtn, false, 'Refresh');

  if (!res.ok) {
    showBanner('error', res.error || 'Could not load repositories. Check your token permissions and try again.');
    return null;
  }

  const fetchedRepos = res.repos || [];

  // Reopening Settings with a cached sole-repo fine-grained PAT: keep locked to the saved repo
  // without re-probing every public repo, while still refreshing its metadata & branches.
  if (useCachedSoleRepo) {
    const matchedSaved = fetchedRepos.find(
      (r) =>
        r.owner.toLowerCase() === state.selectedOwner.toLowerCase() &&
        r.name.toLowerCase() === state.selectedRepo.toLowerCase()
    );
    if (matchedSaved) {
      state.repos = [matchedSaved];
      state.writeAccess = 'sole';
      els.repoSearch.value = '';
      setFieldError(els.repoSearch, els.repoError, '');
      switchRepoTab('existing');
      await selectRepository(matchedSaved, { preserveBranch: preserveSavedBranch });
      return { autoSelectedRepo: matchedSaved, writeAccess: 'sole' };
    }
    // Saved repo is no longer present (renamed/deleted) -> fall back to a fresh access check.
    return loadRepositories({
      preserveSavedBranch: false,
      forceDetectSoleRepo: true,
      probingMessage: 'Checking repository write access for your fine-grained PAT…',
    });
  }

  state.repos = fetchedRepos;
  state.writeAccess = res.writeAccess || 'unchecked';

  // Persist detected write-access scope for an already-saved fine-grained PAT so future Settings opens are instant.
  if (
    !isTypedNewToken &&
    state.hasSavedToken &&
    isFineGrained &&
    (state.writeAccess === 'sole' || state.writeAccess === 'multiple')
  ) {
    sendBg(MESSAGE_TYPES.SAVE_CONFIG, { tokenWriteAccess: state.writeAccess }).catch(() => {});
  }

  // If the token can write to a single repository (public or private), auto-select it immediately.
  if (state.repos.length === 1) {
    const onlyRepo = state.repos[0];
    const alreadySelected =
      state.selectedOwner.toLowerCase() === onlyRepo.owner.toLowerCase() &&
      state.selectedRepo.toLowerCase() === onlyRepo.name.toLowerCase();
    els.repoSearch.value = '';
    setFieldError(els.repoSearch, els.repoError, '');
    switchRepoTab('existing');
    await selectRepository(onlyRepo, { preserveBranch: preserveSavedBranch && alreadySelected });
    return { autoSelectedRepo: onlyRepo, writeAccess: state.writeAccess };
  }

  renderRepoList();

  const accessProblem = {
    none: 'This fine-grained token cannot write to any repository yet. Enable Repository access and Contents: Read and write on GitHub, then click Refresh.',
    unknown: 'GitHub did not answer every access check (possibly a rate limit). Select your repository below, or wait a minute and click Refresh.',
  }[res.writeAccess];
  if (accessProblem) showBanner('error', accessProblem);

  return { autoSelectedRepo: null, accessProblem, writeAccess: state.writeAccess };
}

async function handleVerifyToken() {
  hideBanner();
  clearAllFieldErrors();

  const typed = els.tokenInput.value.trim();
  if (!typed && !state.hasSavedToken) {
    setFieldError(els.tokenInput, els.tokenError, 'Paste your GitHub Personal Access Token, then click Verify Token.');
    els.tokenInput.focus();
    return;
  }

  setButtonLoading(els.verifyTokenBtn, true, 'Verifying…');

  const res = await sendBg(MESSAGE_TYPES.VERIFY_TOKEN, typed ? { token: typed } : {});

  if (!res.ok) {
    setButtonLoading(els.verifyTokenBtn, false, 'Verify Token');
    setFieldError(els.tokenInput, els.tokenError, res.error || 'Token verification failed. Generate a new PAT and try again.');
    els.tokenInput.focus();
    return;
  }

  const detectedType =
    res.user.tokenType || (typed ? (typed.startsWith('github_pat_') ? 'fine-grained' : 'classic') : state.tokenType);
  const isFineGrained = detectedType === 'fine-grained';
  const scopes = Array.isArray(res.user.scopes) ? res.user.scopes : [];
  const missingClassicScope =
    detectedType === 'classic' &&
    scopes.length > 0 &&
    !scopes.includes('repo') &&
    !scopes.includes('public_repo');

  state.username = res.user.login;
  state.avatarUrl = res.user.avatarUrl;
  state.tokenType = detectedType;
  if (typed) {
    state.pendingToken = typed;
    state.tokenPreview = `${typed.slice(0, 6)}••••••${typed.slice(-4)}`;
    markDirty();
  }

  updateAccountBar();
  updateConnectionBadge(false);

  if (isFineGrained) {
    setButtonLoading(els.verifyTokenBtn, true, 'Checking repos…');
    showBanner(
      'info',
      `Fine-grained PAT verified for @${res.user.login}. Checking repository write access to auto-select your scoped repo…`
    );
  } else {
    setButtonLoading(els.verifyTokenBtn, true, 'Loading repos…');
  }

  const loadResult = await loadRepositories({
    probingMessage: isFineGrained
      ? 'Checking repository write access for your fine-grained PAT (this may take a couple of seconds)…'
      : 'Loading your repositories…',
  });

  setButtonLoading(els.verifyTokenBtn, false, 'Verify Token');

  if (missingClassicScope) {
    showBanner(
      'error',
      `Verified @${res.user.login} (Classic PAT), but this token is missing the "repo" scope. Regenerate with "repo" checked to push solutions.`
    );
    return;
  }

  if (loadResult?.autoSelectedRepo) {
    const repo = loadResult.autoSelectedRepo;
    const typeLabel = isFineGrained ? 'Fine-grained PAT' : 'Classic PAT';
    if (!state.setupComplete && state.wizardStep === 1) {
      goToWizardStep(2);
    }
    showBanner(
      'success',
      `Verified @${res.user.login} (${typeLabel}) and auto-selected ${repo.fullName} (${els.branchInput.value || repo.defaultBranch || 'main'}).`,
      { showSaveAction: true }
    );
  } else if (loadResult !== null && !loadResult.accessProblem) {
    const typeLabel = isFineGrained ? 'Fine-grained PAT' : 'Classic PAT';
    if (!state.setupComplete && state.wizardStep === 1) {
      goToWizardStep(2);
    }
    showBanner('success', `Verified @${res.user.login} (${typeLabel}). Choose or create your repository below.`);
  } else if (loadResult?.accessProblem && !state.setupComplete && state.wizardStep === 1) {
    goToWizardStep(2);
  }
}

async function handleCreateRepo() {
  hideBanner();
  clearAllFieldErrors();

  const name = els.newRepoName.value.trim();
  if (!name) {
    setFieldError(els.newRepoName, els.newRepoError, 'Enter a repository name (for example, dsa-solutions).');
    els.newRepoName.focus();
    return;
  }
  if (!state.pendingToken && !state.hasSavedToken) {
    showConnectFirstError('Connect GitHub in Step 1 before creating a repository.');
    return;
  }

  setButtonLoading(els.createRepoBtn, true, 'Creating…');

  const res = await sendBg(MESSAGE_TYPES.CREATE_REPO, {
    ...getEffectiveTokenPayload(),
    name,
    description: els.newRepoDesc.value.trim(),
    isPrivate: els.newRepoPrivate.checked,
  });

  setButtonLoading(els.createRepoBtn, false, 'Create & Select Repo');

  if (!res.ok) {
    setFieldError(els.newRepoName, els.newRepoError, res.error || 'Could not create repository. Try a different name.');
    els.newRepoName.focus();
    return;
  }

  state.repos = [res.repo, ...state.repos];
  if (state.writeAccess === 'sole') {
    state.writeAccess = 'multiple';
  }
  els.newRepoName.value = '';
  els.newRepoDesc.value = '';
  switchRepoTab('existing');
  markDirty();
  await selectRepository(res.repo);
  showBanner('success', `Created and selected ${res.repo.fullName}. Click “Save Configuration” to finish.`);
}

async function handleSaveConfig() {
  const isFirstSetup = !state.setupComplete;
  hideBanner();
  setSaveResult(null);
  clearAllFieldErrors();

  const typedToken = els.tokenInput.value.trim();
  if (!typedToken && !state.hasSavedToken) {
    showConnectFirstError('Connect your GitHub account first.');
    return;
  }
  if (!state.selectedOwner || !state.selectedRepo) {
    switchRepoTab('existing');
    setFieldError(els.repoSearch, els.repoError, 'Select an existing repository or create a new one before saving.');
    els.repoSearch.focus();
    return;
  }

  const branch = els.branchInput.value.trim() || 'main';
  const hadFocus = document.activeElement === els.saveConfigBtn;
  setButtonLoading(els.saveConfigBtn, true, 'Saving…');
  syncDirtyUI();
  if (!state.setupComplete && state.wizardStep === 3) {
    setButtonLoading(els.wizardNextBtn, true, 'Finishing…');
  }

  if (typedToken && !state.username) {
    const verifyRes = await sendBg(MESSAGE_TYPES.VERIFY_TOKEN, { token: typedToken });
    if (!verifyRes.ok) {
      setButtonLoading(els.saveConfigBtn, false, 'Save Configuration');
      setButtonLoading(els.wizardNextBtn, false, 'Finish Setup');
      syncDirtyUI();
      showTokenError(verifyRes.error || 'Invalid GitHub token. Check and retry.');
      return;
    }
    state.username = verifyRes.user.login;
    state.avatarUrl = verifyRes.user.avatarUrl;
  }

  const disabledPlatforms = getDisabledPlatformsList();
  const folderTemplate = els.folderTemplateInput ? els.folderTemplateInput.value.trim() : '';
  const editCountAtSave = state.editCount;

  const res = await sendBg(MESSAGE_TYPES.SAVE_CONFIG, {
    ...(typedToken ? { token: typedToken } : {}),
    tokenWriteAccess:
      state.tokenType === 'fine-grained' && (state.writeAccess === 'sole' || state.writeAccess === 'multiple')
        ? state.writeAccess
        : '',
    githubOAuthClientId: els.deviceClientId ? els.deviceClientId.value.trim() : state.githubOAuthClientId,
    username: state.username,
    avatarUrl: state.avatarUrl,
    owner: state.selectedOwner,
    repo: state.selectedRepo,
    branch,
    basePath: els.basepathInput.value.trim(),
    platformRoutes: state.platformRoutes,
    folderPreset: state.folderPreset,
    folderTemplate,
    autoPushOnAccepted: els.prefAutoPush.checked,
    showFloatingButton: els.prefFloatingBtn.checked,
    keepMultipleApproaches: els.prefKeepMultiple ? els.prefKeepMultiple.checked : false,
    includeReadme: els.prefIncludeReadme.checked,
    updateRootReadme: els.prefRootReadme ? els.prefRootReadme.checked : true,
    includeStatsInCommit: els.prefStatsCommit.checked,
    disabledPlatforms,
    setupComplete: true,
  });

  setButtonLoading(els.saveConfigBtn, false, 'Save Configuration');
  setButtonLoading(els.wizardNextBtn, false, 'Finish Setup');
  syncDirtyUI();
  // Disabling the button while saving drops keyboard focus, so give it back.
  if (hadFocus && document.activeElement === document.body) els.saveConfigBtn.focus({ preventScroll: true });

  if (!res.ok) {
    const message = res.error || 'Failed to save settings. Please try again.';
    if (isFirstSetup) {
      // The save bar is hidden during setup, so report at the top and go there.
      showBanner('error', message);
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      setSaveResult({ type: 'error', message });
    }
    return;
  }

  const editedDuringSave = state.editCount !== editCountAtSave;
  state.setupComplete = true;
  state.hasSavedToken = Boolean(res.config.hasToken);
  state.pendingToken = '';
  state.editingToken = false;
  state.tokenType = res.config.tokenType || state.tokenType;
  state.tokenPreview = res.config.tokenPreview || '';
  state.isDirty = editedDuringSave;
  els.tokenInput.value = '';

  syncDirtyUI();
  updateAccountBar();
  updateConnectionBadge(true);
  updatePreview();
  syncBackfillAvailability();

  const enabledCount = ACTIVE_PLATFORM_IDS.length - disabledPlatforms.length;
  const platformSummary =
    enabledCount === ACTIVE_PLATFORM_IDS.length
      ? `all ${ACTIVE_PLATFORM_IDS.length} platforms`
      : `${enabledCount} of ${ACTIVE_PLATFORM_IDS.length} platforms`;

  const target = `${state.selectedOwner}/${state.selectedRepo} (${branch})`;

  if (isFirstSetup) {
    showBanner('success', `Ready! Accepted solutions across ${platformSummary} will sync to ${target}.`, {
      showLeetCodeLink: true,
    });
    window.scrollTo({ top: 0, behavior: 'auto' });
  } else if (!editedDuringSave) {
    setSaveResult({ type: 'saved', message: `Saved. Syncing ${platformSummary} to ${target}.` });
  }
}

async function handleDisconnectConfirmed() {
  resetDisconnectConfirm();
  const res = await sendBg(MESSAGE_TYPES.SAVE_CONFIG, {
    clearToken: true,
    username: '',
    avatarUrl: '',
    owner: '',
    repo: '',
  });
  if (res.ok) {
    state.setupComplete = false;
    state.wizardStep = 1;
    state.hasSavedToken = false;
    state.pendingToken = '';
    state.editingToken = false;
    state.tokenType = '';
    state.username = '';
    state.avatarUrl = '';
    state.tokenPreview = '';
    state.repos = [];
    state.writeAccess = 'unchecked';
    state.selectedOwner = '';
    state.selectedRepo = '';
    state.isDirty = false;
    els.tokenInput.value = '';
    setSaveResult(null);
    updateAccountBar();
    updateConnectionBadge(false);
    renderRepoList();
    updatePreview();
    syncBackfillAvailability();
    showBanner('success', 'Disconnected GitHub account and cleared local token.');
  }
}

function switchRepoTab(mode, focusTab = false) {
  const isExisting = mode === 'existing';
  els.tabExisting.classList.toggle('active', isExisting);
  els.tabCreate.classList.toggle('active', !isExisting);
  els.tabExisting.setAttribute('aria-selected', String(isExisting));
  els.tabCreate.setAttribute('aria-selected', String(!isExisting));
  els.tabExisting.tabIndex = isExisting ? 0 : -1;
  els.tabCreate.tabIndex = isExisting ? -1 : 0;
  els.panelExisting.classList.toggle('hidden', !isExisting);
  els.panelCreate.classList.toggle('hidden', isExisting);
  if (focusTab) {
    (isExisting ? els.tabExisting : els.tabCreate).focus();
  }
}

/* Backfill Import Controls & Polling */
function stopBackfillPolling() {
  if (backfillPollTimer) {
    clearInterval(backfillPollTimer);
    backfillPollTimer = null;
  }
}

function startBackfillPolling() {
  if (backfillPollTimer) return;
  backfillPollTimer = window.setInterval(() => {
    pollBackfillStatus();
  }, BACKFILL_POLL_INTERVAL_MS);
}

function setBackfillError(message) {
  if (!els.backfillError) return;
  if (message) {
    els.backfillError.textContent = message;
    els.backfillError.classList.remove('hidden');
  } else {
    els.backfillError.textContent = '';
    els.backfillError.classList.add('hidden');
  }
}

function renderBackfillStatus(statusObj, explicitError = '') {
  const st = statusObj && typeof statusObj === 'object' ? statusObj : null;
  state.backfillStatus = st;

  const phase = String(st?.status || 'idle').toLowerCase();
  const total = Number(st?.total || 0);
  const imported = Number(st?.completed || 0);
  const skipped = Number(st?.skipped || 0);
  const failed = Number(st?.failed || 0);
  const doneCount = imported + skipped;
  const processedCount = doneCount + failed;
  const currentProblem = String(st?.currentProblem || '').trim();
  const errors = Array.isArray(st?.errors) ? st.errors : [];

  const isRunning = phase === 'running';
  const isPaused = phase === 'paused';
  const isActive = isRunning || isPaused;

  if (els.backfillStatusBadge) {
    const labelMap = {
      idle: 'Idle',
      running: 'Running',
      paused: 'Paused',
      completed: 'Completed',
      cancelled: 'Cancelled',
      error: 'Error',
    };
    els.backfillStatusBadge.textContent = labelMap[phase] || 'Idle';
    els.backfillStatusBadge.className = 'badge badge-neutral backfill-status-badge';
    if (isRunning) els.backfillStatusBadge.classList.add('is-running');
    else if (isPaused) els.backfillStatusBadge.classList.add('is-paused');
    else if (phase === 'error') els.backfillStatusBadge.classList.add('is-error');
    else if (phase === 'completed') els.backfillStatusBadge.classList.add('badge-accent');
  }

  if (els.backfillLimit) {
    els.backfillLimit.disabled = isActive;
  }
  if (els.backfillCommitMode) {
    els.backfillCommitMode.disabled = isActive;
  }
  if (els.backfillPlatform) {
    els.backfillPlatform.disabled = isActive;
  }
  if (els.backfillHandle) {
    els.backfillHandle.disabled = isActive;
  }

  if (els.backfillStartBtn) {
    els.backfillStartBtn.classList.toggle('hidden', isActive);
    setButtonLoading(
      els.backfillStartBtn,
      false,
      phase === 'completed' || phase === 'cancelled' ? 'Run Again' : 'Start Import'
    );
    els.backfillStartBtn.disabled = isActive || !(state.hasSavedToken && state.selectedOwner && state.selectedRepo);
  }

  if (els.backfillPauseBtn) {
    els.backfillPauseBtn.classList.toggle('hidden', !isActive);
    els.backfillPauseBtn.disabled = !isActive;
    els.backfillPauseBtn.textContent = isPaused ? 'Resume' : 'Pause';
  }

  if (els.backfillCancelBtn) {
    els.backfillCancelBtn.classList.toggle('hidden', !isActive);
    els.backfillCancelBtn.disabled = !isActive;
  }

  const showProgress = phase !== 'idle';
  els.backfillProgress?.classList.toggle('hidden', !showProgress);

  if (showProgress) {
    const ratio = total > 0 ? Math.min(1, Math.max(0, processedCount / total)) : 0;
    const pct = Math.round(ratio * 100);
    const indeterminate = isRunning && total === 0;

    if (els.backfillProgressTrack) {
      els.backfillProgressTrack.setAttribute('aria-valuenow', String(indeterminate ? 0 : pct));
    }
    if (els.backfillProgressFill) {
      els.backfillProgressFill.classList.toggle('is-indeterminate', indeterminate);
      els.backfillProgressFill.style.setProperty('--progress', indeterminate ? '100%' : `${pct}%`);
    }

    if (els.backfillCounter) {
      els.backfillCounter.textContent = total > 0 ? `${doneCount} / ${total}` : `${doneCount} synced`;
    }

    if (els.backfillCurrentProblem) {
      if (isRunning) {
        els.backfillCurrentProblem.textContent = currentProblem
          ? `Syncing: ${currentProblem}`
          : 'Fetching accepted submissions from LeetCode…';
      } else if (isPaused) {
        if (st?.canResumeFromCheckpoint) {
          els.backfillCurrentProblem.textContent =
            'Saved checkpoint ready. Click Resume to continue importing remaining solutions.';
        } else {
          els.backfillCurrentProblem.textContent = currentProblem
            ? `Paused at: ${currentProblem}`
            : 'Import paused.';
        }
      } else if (phase === 'completed') {
        els.backfillCurrentProblem.textContent =
          total === 0
            ? 'No new accepted LeetCode submissions found.'
            : `Import complete (${imported} imported, ${skipped} skipped).`;
      } else if (phase === 'cancelled') {
        els.backfillCurrentProblem.textContent = `Import cancelled after ${doneCount} of ${total} items.`;
      } else if (phase === 'error') {
        els.backfillCurrentProblem.textContent = 'Import stopped due to an error.';
      }
    }

    if (els.backfillStatImported) {
      els.backfillStatImported.textContent = `${imported} imported`;
    }
    if (els.backfillStatSkipped) {
      els.backfillStatSkipped.textContent = `${skipped} skipped`;
    }
    if (els.backfillStatFailedWrap && els.backfillStatFailed) {
      els.backfillStatFailedWrap.classList.toggle('hidden', failed === 0);
      els.backfillStatFailed.textContent = `${failed} failed`;
    }
    if (els.backfillEtaWrap && els.backfillEta) {
      const etaLabel = isRunning ? formatEtaLabel(st?.etaMs) : '';
      els.backfillEtaWrap.classList.toggle('hidden', !etaLabel);
      els.backfillEta.textContent = etaLabel;
    }
  }

  if (explicitError) {
    setBackfillError(explicitError);
  } else if (errors.length > 0) {
    const latest = errors[errors.length - 1];
    const problemPrefix = latest.problemTitle ? `${latest.problemTitle}: ` : '';
    const summaryPrefix = errors.length > 1 ? `${errors.length} errors. Latest: ` : '';
    setBackfillError(`${summaryPrefix}${problemPrefix}${latest.error || 'Failed to sync submission.'}`);
  } else {
    setBackfillError('');
  }

  if (isActive) {
    startBackfillPolling();
  } else {
    stopBackfillPolling();
  }
}

async function pollBackfillStatus() {
  if (backfillPollInFlight) return;
  backfillPollInFlight = true;
  try {
    const res = await sendBg(MESSAGE_TYPES.GET_BACKFILL_STATUS);
    if (res.ok && res.status) {
      renderBackfillStatus(res.status);
    } else if (!res.ok) {
      stopBackfillPolling();
    }
  } finally {
    backfillPollInFlight = false;
  }
}

function loadSavedBackfillHandles() {
  try {
    const raw = window.localStorage.getItem(BACKFILL_HANDLES_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveBackfillHandle(platform, handle) {
  try {
    const handles = loadSavedBackfillHandles();
    handles[platform] = handle;
    window.localStorage.setItem(BACKFILL_HANDLES_KEY, JSON.stringify(handles));
  } catch {
    // ignore storage errors
  }
}

function syncBackfillPlatformUI() {
  const plat = String(els.backfillPlatform?.value || 'leetcode').toLowerCase();
  const needsHandle = plat === 'codeforces' || plat === 'atcoder';

  if (els.backfillPlatformIcon) {
    const iconFile =
      plat === 'codeforces' ? 'codeforces.svg' : plat === 'atcoder' ? 'atcoder.svg' : 'leetcode.svg';
    els.backfillPlatformIcon.src = `../assets/logos/${iconFile}`;
  }
  els.backfillHandleField?.classList.toggle('hidden', !needsHandle);

  if (needsHandle) {
    if (els.backfillHandleLabel) {
      els.backfillHandleLabel.textContent = plat === 'codeforces' ? 'Codeforces Handle' : 'AtCoder Username';
    }
    if (els.backfillHandle) {
      els.backfillHandle.placeholder = plat === 'codeforces' ? 'e.g. tourist' : 'e.g. realksm';
      const saved = loadSavedBackfillHandles();
      els.backfillHandle.value = saved[plat] || '';
    }
  }
}

async function handleStartBackfill() {
  setBackfillError('');

  if (!state.hasSavedToken || !state.selectedOwner || !state.selectedRepo) {
    setBackfillError('Save your GitHub token and target repository configuration before starting an import.');
    return;
  }

  const platform = String(els.backfillPlatform?.value || 'leetcode').toLowerCase();
  const handle = els.backfillHandle ? els.backfillHandle.value.trim() : '';
  if ((platform === 'codeforces' || platform === 'atcoder') && !handle) {
    setBackfillError(
      `Enter your ${platform === 'codeforces' ? 'Codeforces handle' : 'AtCoder username'} before starting import.`
    );
    els.backfillHandle?.focus();
    return;
  }
  if (handle && (platform === 'codeforces' || platform === 'atcoder')) {
    saveBackfillHandle(platform, handle);
  }

  const maxCount = Number(els.backfillLimit?.value || 100) || 100;
  const commitMode = els.backfillCommitMode?.value === 'single' ? 'single' : 'batch';
  setButtonLoading(els.backfillStartBtn, true, 'Starting…');

  const res = await sendBg(MESSAGE_TYPES.START_BACKFILL, {
    platform,
    handle,
    maxCount,
    commitMode,
    latestPerProblem: true,
    delayMs: 900,
  });

  if (!res.ok) {
    setButtonLoading(els.backfillStartBtn, false, 'Start Import');
    setBackfillError(
      res.error || 'Could not start historical import. Check your session/handle and retry.'
    );
    return;
  }

  renderBackfillStatus(res.status || { status: 'running', total: 0, completed: 0, skipped: 0, failed: 0 });
}

/* GitHub OAuth Device Flow UI */
function stopDeviceAuthPolling() {
  devicePollRun += 1;
  if (devicePollTimer) {
    clearTimeout(devicePollTimer);
    devicePollTimer = null;
  }
}

function switchAuthMode(mode, focusTab = false) {
  const isDevice = mode === 'device';
  els.tabAuthPat?.classList.toggle('active', !isDevice);
  els.tabAuthDevice?.classList.toggle('active', isDevice);
  els.tabAuthPat?.setAttribute('aria-selected', String(!isDevice));
  els.tabAuthDevice?.setAttribute('aria-selected', String(isDevice));
  if (els.tabAuthPat) els.tabAuthPat.tabIndex = isDevice ? -1 : 0;
  if (els.tabAuthDevice) els.tabAuthDevice.tabIndex = isDevice ? 0 : -1;
  els.panelAuthPat?.classList.toggle('hidden', isDevice);
  els.panelAuthDevice?.classList.toggle('hidden', !isDevice);
  if (focusTab) {
    (isDevice ? els.tabAuthDevice : els.tabAuthPat)?.focus();
  }
}

async function pollDeviceAuthOnceUI(intervalSec) {
  stopDeviceAuthPolling();
  const run = devicePollRun;
  const delayMs = Math.max(5, Number(intervalSec) || 5) * 1000;
  devicePollTimer = window.setTimeout(async () => {
    devicePollTimer = null;
    const res = await sendBg(MESSAGE_TYPES.POLL_DEVICE_AUTH);
    // Cancelled or restarted while this check was in flight (unless sign-in already completed).
    if (run !== devicePollRun && res.status !== 'authorized') return;
    if (!res.ok) {
      els.deviceCodePanel?.classList.add('hidden');
      setButtonLoading(els.startDeviceAuthBtn, false, 'Sign in with GitHub');
      setFieldError(els.deviceClientId, els.deviceAuthError, res.error || 'Device Flow polling failed.');
      return;
    }

    if (res.status === 'pending' || res.status === 'slow_down') {
      if (els.deviceAuthStatus) {
        els.deviceAuthStatus.textContent = res.retrying
          ? 'Could not reach GitHub. Retrying automatically…'
          : 'Waiting for approval on GitHub… (complete sign-in in the GitHub tab)';
      }
      pollDeviceAuthOnceUI(res.interval || intervalSec);
      return;
    }

    if (res.status === 'authorized' && res.user) {
      els.deviceCodePanel?.classList.add('hidden');
      setButtonLoading(els.startDeviceAuthBtn, false, 'Sign in with GitHub');
      state.username = res.user.login;
      state.avatarUrl = res.user.avatarUrl;
      state.hasSavedToken = true;
      state.pendingToken = '';
      state.tokenType = 'oauth';
      state.tokenPreview = res.config?.tokenPreview || '';
      state.editingToken = false;
      updateAccountBar();
      updateConnectionBadge(Boolean(state.selectedOwner && state.selectedRepo));
      const loadResult = await loadRepositories({
        probingMessage: 'Loading your GitHub repositories…',
      });
      if (!state.setupComplete && state.wizardStep === 1) {
        goToWizardStep(2);
      }
      showBanner(
        'success',
        `Signed in as @${res.user.login} with GitHub. ${
          loadResult?.autoSelectedRepo
            ? `Auto-selected ${loadResult.autoSelectedRepo.fullName}.`
            : 'Choose or create your repository below.'
        }`,
        { showSaveAction: Boolean(loadResult?.autoSelectedRepo) }
      );
      return;
    }

    els.deviceCodePanel?.classList.add('hidden');
    setButtonLoading(els.startDeviceAuthBtn, false, 'Sign in with GitHub');
    setFieldError(
      els.deviceClientId,
      els.deviceAuthError,
      res.error || 'GitHub sign-in was interrupted. Click Sign in with GitHub to try again.'
    );
  }, delayMs);
}

async function handleStartDeviceAuth() {
  hideBanner();
  setFieldError(els.deviceClientId, els.deviceAuthError, '');

  const customClientId = els.deviceClientId ? els.deviceClientId.value.trim() : '';
  const clientId = customClientId || DEFAULT_GITHUB_OAUTH_CLIENT_ID;
  if (!clientId) {
    setFieldError(
      els.deviceClientId,
      els.deviceAuthError,
      'Enter your public GitHub OAuth App Client ID (with Enable Device Flow checked on GitHub).'
    );
    els.deviceClientId?.focus();
    return;
  }

  state.githubOAuthClientId = clientId;
  setButtonLoading(els.startDeviceAuthBtn, true, 'Requesting code…');

  const res = await sendBg(MESSAGE_TYPES.START_DEVICE_AUTH, { clientId });
  if (!res.ok || !res.session) {
    setButtonLoading(els.startDeviceAuthBtn, false, 'Sign in with GitHub');
    setFieldError(
      els.deviceClientId,
      els.deviceAuthError,
      res.error || 'Could not start GitHub Device Flow. Check your Client ID and Device Flow setting.'
    );
    return;
  }

  const session = res.session;
  if (els.deviceUserCode) els.deviceUserCode.textContent = session.userCode || '----';
  if (els.openDeviceUriLink) {
    els.openDeviceUriLink.href = session.verificationUri || 'https://github.com/login/device';
  }
  if (els.deviceAuthStatus) {
    els.deviceAuthStatus.textContent =
      'Copy the code above, open GitHub, paste it, and approve access. Waiting for approval…';
  }
  els.deviceCodePanel?.classList.remove('hidden');
  setButtonLoading(els.startDeviceAuthBtn, true, 'Waiting…');
  pollDeviceAuthOnceUI(session.interval || 5);
}

async function handleCancelDeviceAuth() {
  stopDeviceAuthPolling();
  els.deviceCodePanel?.classList.add('hidden');
  setButtonLoading(els.startDeviceAuthBtn, false, 'Sign in with GitHub');
  await sendBg(MESSAGE_TYPES.CANCEL_DEVICE_AUTH);
}

/* Per-Platform Repository Routing UI */
function syncRouteRepoSelect() {
  if (!els.routeRepoSelect) return;
  const prevVal = els.routeRepoSelect.value;
  els.routeRepoSelect.innerHTML = '';

  const defOpt = document.createElement('option');
  defOpt.value = '';
  defOpt.textContent =
    state.selectedOwner && state.selectedRepo
      ? `Default (${state.selectedOwner}/${state.selectedRepo})`
      : 'Default Repository';
  els.routeRepoSelect.appendChild(defOpt);

  const seen = new Set();
  for (const repo of state.repos) {
    if (!repo?.fullName || seen.has(repo.fullName.toLowerCase())) continue;
    seen.add(repo.fullName.toLowerCase());
    const opt = document.createElement('option');
    opt.value = repo.fullName;
    opt.textContent = repo.fullName;
    els.routeRepoSelect.appendChild(opt);
  }

  for (const route of Object.values(state.platformRoutes || {})) {
    if (!route?.owner || !route?.repo) continue;
    const full = `${route.owner}/${route.repo}`;
    if (seen.has(full.toLowerCase())) continue;
    seen.add(full.toLowerCase());
    const opt = document.createElement('option');
    opt.value = full;
    opt.textContent = full;
    els.routeRepoSelect.appendChild(opt);
  }

  if (prevVal) {
    els.routeRepoSelect.value = prevVal;
  }
}

function syncRouteFormForSelectedPlatform() {
  const platId = String(els.routePlatformSelect?.value || 'leetcode').toLowerCase();
  const existing = state.platformRoutes?.[platId] || null;
  if (els.routeRepoSelect) {
    els.routeRepoSelect.value = existing?.owner && existing?.repo ? `${existing.owner}/${existing.repo}` : '';
  }
  if (els.routeBranchInput) {
    els.routeBranchInput.value = existing?.branch || '';
  }
  if (els.routeBasepathInput) {
    els.routeBasepathInput.value = existing?.basePath || '';
  }
}

function renderPlatformRoutes() {
  const entries = Object.entries(state.platformRoutes || {}).filter(
    ([, r]) => r && ((r.owner && r.repo) || r.branch || r.basePath)
  );

  if (els.routesCountBadge) {
    els.routesCountBadge.textContent =
      entries.length === 0 ? 'Default All' : `${entries.length} ${entries.length === 1 ? 'Override' : 'Overrides'}`;
  }

  if (!els.platformRoutesList) return;
  els.platformRoutesList.classList.toggle('hidden', entries.length === 0);
  els.platformRoutesList.innerHTML = '';

  for (const [platId, route] of entries) {
    const row = document.createElement('div');
    row.className = 'route-row';

    const info = document.createElement('div');
    info.className = 'route-row-info';

    const platEl = document.createElement('span');
    platEl.className = 'route-row-platform';
    platEl.textContent = PLATFORM_DISPLAY_NAMES[platId] || platId;

    const targetParts = [];
    targetParts.push(route.owner && route.repo ? `${route.owner}/${route.repo}` : 'Default repo');
    if (route.branch) targetParts.push(`branch: ${route.branch}`);
    if (route.basePath) targetParts.push(`folder: ${route.basePath}`);

    const targetEl = document.createElement('span');
    targetEl.className = 'route-row-target';
    targetEl.setAttribute('translate', 'no');
    targetEl.textContent = targetParts.join(' · ');

    info.appendChild(platEl);
    info.appendChild(targetEl);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-danger-ghost btn-sm';
    removeBtn.textContent = 'Remove';
    removeBtn.addEventListener('click', () => {
      delete state.platformRoutes[platId];
      syncRouteFormForSelectedPlatform();
      renderPlatformRoutes();
      markDirty();
      updatePreview();
    });

    row.appendChild(info);
    row.appendChild(removeBtn);
    els.platformRoutesList.appendChild(row);
  }
}

function handleApplyPlatformRoute() {
  const platId = String(els.routePlatformSelect?.value || '').trim().toLowerCase();
  if (!platId) return;

  const repoFull = String(els.routeRepoSelect?.value || '').trim();
  const branch = String(els.routeBranchInput?.value || '').trim();
  const basePath = String(els.routeBasepathInput?.value || '').trim();

  let owner = '';
  let repo = '';
  if (repoFull.includes('/')) {
    const [o, r] = repoFull.split('/');
    owner = (o || '').trim();
    repo = (r || '').trim();
  }

  if ((owner && repo) || branch || basePath) {
    state.platformRoutes[platId] = { owner, repo, branch, basePath };
  } else {
    delete state.platformRoutes[platId];
  }

  const displayName = PLATFORM_DISPLAY_NAMES[platId];
  if (displayName && PLATFORM_SAMPLES[displayName]) {
    state.previewPlatform = displayName;
    for (const item of els.platformPreviewList?.querySelectorAll('.platform-pill') || []) {
      const active = item.getAttribute('data-platform') === displayName;
      item.classList.toggle('active', active);
      item.setAttribute('aria-selected', String(active));
    }
  }

  renderPlatformRoutes();
  markDirty();
  updatePreview();
}

function setRebuildStatus(message, isError = false) {
  if (!els.rebuildReadmeStatus) return;
  els.rebuildReadmeStatus.textContent = message;
  els.rebuildReadmeStatus.classList.toggle('is-error', isError);
}

async function handleRebuildRootReadme() {
  if (!state.hasSavedToken || !state.selectedOwner || !state.selectedRepo) {
    setRebuildStatus('Save your repository settings before rebuilding README.md.', true);
    return;
  }

  setButtonLoading(els.rebuildReadmeBtn, true, 'Rebuilding…');
  setRebuildStatus('Rebuilding root README.md from your synced history…');

  const res = await sendBg(MESSAGE_TYPES.REBUILD_ROOT_README);
  setButtonLoading(els.rebuildReadmeBtn, false, 'Rebuild Portfolio README');
  syncBackfillAvailability();

  if (!res.ok) {
    setRebuildStatus(res.error || 'Could not rebuild root README.md.', true);
    return;
  }

  setRebuildStatus(
    `Rebuilt README.md in ${state.selectedOwner}/${state.selectedRepo} with ${res.count} synced ${res.count === 1 ? 'problem' : 'problems'}.`
  );
}

async function handleControlBackfill(action) {
  setBackfillError('');
  if (els.backfillPauseBtn) els.backfillPauseBtn.disabled = true;
  if (els.backfillCancelBtn) els.backfillCancelBtn.disabled = true;

  const res = await sendBg(MESSAGE_TYPES.CONTROL_BACKFILL, { action });

  if (!res.ok) {
    if (els.backfillPauseBtn) els.backfillPauseBtn.disabled = false;
    if (els.backfillCancelBtn) els.backfillCancelBtn.disabled = false;
    setBackfillError(res.error || `Could not ${action} import.`);
    return;
  }

  if (res.status) {
    renderBackfillStatus(res.status);
  } else {
    await pollBackfillStatus();
  }
}

function setTransferFeedback({ status = '', error = '' } = {}) {
  if (els.transferStatus) {
    els.transferStatus.textContent = status;
    els.transferStatus.classList.toggle('hidden', !status);
  }
  if (els.transferError) {
    els.transferError.textContent = error;
    els.transferError.classList.toggle('hidden', !error);
  }
}

async function handleExportSettings() {
  setTransferFeedback();
  const res = await sendBg(MESSAGE_TYPES.GET_STATE);
  if (!res.ok || !res.config) {
    setTransferFeedback({ error: res.error || 'Could not read current settings to export.' });
    return;
  }

  const currentTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  const payload = buildSettingsExport({
    config: {
      ...res.config,
      branch: els.branchInput.value.trim() || res.config.branch || 'main',
      basePath: els.basepathInput.value.trim(),
      folderPreset: state.folderPreset,
      folderTemplate: els.folderTemplateInput ? els.folderTemplateInput.value.trim() : '',
      autoPushOnAccepted: els.prefAutoPush.checked,
      showFloatingButton: els.prefFloatingBtn.checked,
      keepMultipleApproaches: els.prefKeepMultiple ? els.prefKeepMultiple.checked : false,
      includeReadme: els.prefIncludeReadme.checked,
      updateRootReadme: els.prefRootReadme ? els.prefRootReadme.checked : true,
      includeStatsInCommit: els.prefStatsCommit.checked,
      disabledPlatforms: getDisabledPlatformsList(),
      platformRoutes: state.platformRoutes,
    },
    reviews: res.reviews || {},
    theme: currentTheme,
  });

  downloadSettingsFile(payload);
  const reviewCount = Object.keys(payload.reviews || {}).length;
  setTransferFeedback({
    status: `Exported settings${reviewCount > 0 ? ` and ${reviewCount} review ${reviewCount === 1 ? 'item' : 'items'}` : ''} (GitHub token excluded).`,
  });
}

async function handleImportSettingsFile(file) {
  setTransferFeedback();
  if (!file) return;

  let text = '';
  try {
    text = await file.text();
  } catch {
    setTransferFeedback({ error: 'Could not read the selected file.' });
    return;
  }

  const parsed = parseSettingsImport(text);
  if (!parsed.ok) {
    setTransferFeedback({ error: parsed.error || 'Invalid settings backup file.' });
    return;
  }

  const res = await sendBg(MESSAGE_TYPES.IMPORT_SETTINGS, {
    config: parsed.config,
    reviews: parsed.reviews,
  });

  if (!res.ok) {
    setTransferFeedback({ error: res.error || 'Failed to import settings.' });
    return;
  }

  if (parsed.theme === 'light' || parsed.theme === 'dark') {
    applyTheme(parsed.theme);
    try {
      window.localStorage.setItem('codesync_theme', parsed.theme);
    } catch {
      // ignore
    }
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.set({ codesync_theme: parsed.theme }).catch(() => {});
    }
  }

  await hydrateInitialState();
  const importedReviews = Number(res.importedReviews ?? parsed.reviewCount ?? 0);
  const reviewSuffix =
    importedReviews > 0
      ? ` and ${importedReviews} review ${importedReviews === 1 ? 'item' : 'items'}`
      : '';
  setTransferFeedback({
    status: `Imported settings${reviewSuffix}. Your existing GitHub token and repo were preserved.`,
  });
}

async function hydrateInitialState() {
  const res = await sendBg(MESSAGE_TYPES.GET_STATE);
  if (!res.ok || !res.config) {
    state.setupComplete = false;
    state.wizardStep = 1;
    syncFolderPresetUI();
    syncPlatformToggleUI();
    syncWizardUI();
    updatePreview();
    return;
  }

  const cfg = res.config;
  state.setupComplete = Boolean(cfg.setupComplete && cfg.hasToken && cfg.owner && cfg.repo);
  state.wizardStep = state.setupComplete ? 1 : cfg.hasToken ? (cfg.owner && cfg.repo ? 3 : 2) : 1;
  state.hasSavedToken = Boolean(cfg.hasToken);
  state.tokenType = cfg.tokenType || '';
  state.writeAccess =
    cfg.tokenType === 'fine-grained' && (cfg.tokenWriteAccess === 'sole' || cfg.tokenWriteAccess === 'multiple')
      ? cfg.tokenWriteAccess
      : 'unchecked';
  state.editingToken = false;
  state.username = cfg.username || '';
  state.avatarUrl = cfg.avatarUrl || '';
  state.tokenPreview = cfg.tokenPreview || '';
  state.selectedOwner = cfg.owner || '';
  state.selectedRepo = cfg.repo || '';
  state.branch = cfg.branch || 'main';
  if (state.writeAccess === 'sole' && state.selectedOwner && state.selectedRepo) {
    state.repos = [
      {
        owner: state.selectedOwner,
        name: state.selectedRepo,
        fullName: `${state.selectedOwner}/${state.selectedRepo}`,
        defaultBranch: state.branch,
        description: '',
        private: false,
      },
    ];
    switchRepoTab('existing');
    renderRepoList();
  }
  state.folderPreset = VALID_FOLDER_PRESETS.has(cfg.folderPreset) ? cfg.folderPreset : 'difficulty';
  state.folderTemplate = typeof cfg.folderTemplate === 'string' ? cfg.folderTemplate : '';
  state.disabledPlatforms = new Set(
    Array.isArray(cfg.disabledPlatforms)
      ? cfg.disabledPlatforms.map((id) => String(id || '').trim().toLowerCase()).filter(Boolean)
      : []
  );
  state.platformRoutes =
    cfg.platformRoutes && typeof cfg.platformRoutes === 'object' ? { ...cfg.platformRoutes } : {};
  const savedClientId =
    typeof cfg.githubOAuthClientId === 'string' ? cfg.githubOAuthClientId.trim() : '';
  state.githubOAuthClientId = savedClientId || DEFAULT_GITHUB_OAUTH_CLIENT_ID;
  state.isDirty = false;

  if (els.deviceClientId) {
    els.deviceClientId.value =
      savedClientId && savedClientId !== DEFAULT_GITHUB_OAUTH_CLIENT_ID ? savedClientId : '';
  }
  els.branchInput.value = state.branch;
  els.basepathInput.value = cfg.basePath || '';
  if (els.folderTemplateInput) els.folderTemplateInput.value = state.folderTemplate;
  els.prefAutoPush.checked = cfg.autoPushOnAccepted !== false;
  els.prefFloatingBtn.checked = cfg.showFloatingButton !== false;
  if (els.prefKeepMultiple) els.prefKeepMultiple.checked = cfg.keepMultipleApproaches === true;
  els.prefIncludeReadme.checked = cfg.includeReadme !== false;
  if (els.prefRootReadme) els.prefRootReadme.checked = cfg.updateRootReadme !== false;
  els.prefStatsCommit.checked = cfg.includeStatsInCommit !== false;

  setSaveResult(null);
  syncFolderPresetUI();
  syncPlatformToggleUI();
  syncRouteRepoSelect();
  syncRouteFormForSelectedPlatform();
  renderPlatformRoutes();
  syncBackfillPlatformUI();
  updateAccountBar();
  updateConnectionBadge(Boolean(cfg.setupComplete && cfg.hasToken && cfg.owner && cfg.repo));
  updatePreview();
  syncBackfillAvailability();

  const tasks = [pollBackfillStatus()];
  if (state.hasSavedToken) {
    tasks.push(
      loadRepositories({
        preserveSavedBranch: true,
        probingMessage:
          state.tokenType === 'fine-grained' && state.writeAccess === 'unchecked'
            ? 'Checking repository write access for your fine-grained PAT…'
            : '',
      })
    );
  }
  await Promise.all(tasks);
}

// Event bindings
els.toggleTokenBtn.addEventListener('click', () => {
  const isPwd = els.tokenInput.type === 'password';
  els.tokenInput.type = isPwd ? 'text' : 'password';
  els.toggleTokenBtn.textContent = isPwd ? 'Hide' : 'Show';
  els.toggleTokenBtn.setAttribute('aria-pressed', String(isPwd));
  els.toggleTokenBtn.setAttribute('aria-label', isPwd ? 'Hide token' : 'Show token');
});

els.changeTokenBtn?.addEventListener('click', () => {
  state.editingToken = !state.editingToken;
  updateAccountBar();
  if (state.editingToken) {
    // Open the method already in use, so an expired token can be replaced right away.
    const usesToken = state.tokenType === 'fine-grained' || state.tokenType === 'classic';
    switchAuthMode(usesToken ? 'pat' : 'device');
    (usesToken ? els.tokenInput : els.startDeviceAuthBtn)?.focus();
  }
});

els.verifyTokenBtn.addEventListener('click', handleVerifyToken);
els.refreshReposBtn.addEventListener('click', () =>
  loadRepositories({
    preserveSavedBranch: Boolean(state.selectedRepo),
    forceDetectSoleRepo: true,
    probingMessage:
      state.tokenType === 'fine-grained'
        ? 'Checking repository write access for your fine-grained PAT…'
        : 'Refreshing your repositories…',
  })
);
els.changeRepoBtn.addEventListener('click', openRepoPicker);
els.refreshSingleRepoBtn?.addEventListener('click', () =>
  loadRepositories({
    preserveSavedBranch: Boolean(state.selectedRepo),
    forceDetectSoleRepo: true,
    probingMessage:
      state.tokenType === 'fine-grained'
        ? 'Checking repository write access for your fine-grained PAT…'
        : 'Refreshing your repositories…',
  })
);
els.createRepoBtn.addEventListener('click', handleCreateRepo);
els.saveConfigBtn.addEventListener('click', handleSaveConfig);
els.globalBannerSaveBtn?.addEventListener('click', handleSaveConfig);

// Stepwise First-Time Setup Wizard navigation
els.wizardBackBtn?.addEventListener('click', () => {
  if (state.wizardStep > 1) {
    goToWizardStep(state.wizardStep - 1);
  }
});

els.wizardNextBtn?.addEventListener('click', () => {
  if (state.wizardStep === 1) {
    const hasAuth = Boolean(state.username && (state.hasSavedToken || state.pendingToken));
    if (hasAuth) goToWizardStep(2);
  } else if (state.wizardStep === 2) {
    if (state.selectedOwner && state.selectedRepo) goToWizardStep(3);
  } else {
    handleSaveConfig();
  }
});

[
  [els.trackStep1, 1],
  [els.trackStep2, 2],
  [els.trackStep3, 3],
].forEach(([trackEl, stepNum]) => {
  trackEl?.addEventListener('click', (e) => {
    if (state.setupComplete) return;
    e.preventDefault();
    const hasAuth = Boolean(state.username && (state.hasSavedToken || state.pendingToken));
    const hasRepo = Boolean(state.selectedOwner && state.selectedRepo);
    if (stepNum === 1 || (stepNum === 2 && hasAuth) || (stepNum === 3 && hasAuth && hasRepo)) {
      goToWizardStep(stepNum);
    }
  });
});

// Folder structure preset radios & clickable template tokens
els.folderPresetGroup?.addEventListener('change', (e) => {
  const target = e.target;
  if (!(target instanceof HTMLInputElement) || target.name !== 'folderPreset') return;
  if (!VALID_FOLDER_PRESETS.has(target.value)) return;
  state.folderPreset = target.value;
  syncFolderPresetUI();
  markDirty();
  updatePreview();
  if (state.folderPreset === 'custom') {
    els.folderTemplateInput?.focus();
  }
});

els.folderTemplateInput?.addEventListener('input', () => {
  state.folderTemplate = els.folderTemplateInput.value;
  markDirty();
  updatePreview();
});

els.templateTokenList?.addEventListener('click', (e) => {
  const btn = e.target instanceof Element ? e.target.closest('.token-chip') : null;
  if (!btn) return;
  const token = btn.getAttribute('data-token');
  if (!token) return;
  insertTemplateToken(token);
});

// Per-platform enable/disable toggles
els.platformToggleGrid?.addEventListener('change', (e) => {
  const target = e.target;
  if (!(target instanceof HTMLInputElement) || !target.classList.contains('platform-toggle-input')) return;
  const id = target.getAttribute('data-platform-id');
  if (!id) return;
  if (target.checked) {
    state.disabledPlatforms.delete(id);
  } else {
    state.disabledPlatforms.add(id);
  }
  syncPlatformToggleUI();
  markDirty();
});

// Backfill, README rebuild, Device Flow, Routing & Settings Export/Import actions
els.tabAuthPat?.addEventListener('click', () => switchAuthMode('pat'));
els.tabAuthDevice?.addEventListener('click', () => switchAuthMode('device'));
for (const tabBtn of [els.tabAuthPat, els.tabAuthDevice].filter(Boolean)) {
  tabBtn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      switchAuthMode(tabBtn === els.tabAuthPat ? 'device' : 'pat', true);
    }
  });
}
els.startDeviceAuthBtn?.addEventListener('click', handleStartDeviceAuth);
els.cancelDeviceAuthBtn?.addEventListener('click', handleCancelDeviceAuth);
els.copyDeviceCodeBtn?.addEventListener('click', async () => {
  const code = els.deviceUserCode?.textContent?.trim() || '';
  if (!code || code === '----') return;
  try {
    await navigator.clipboard.writeText(code);
    els.copyDeviceCodeBtn.textContent = 'Copied';
    setTimeout(() => {
      if (els.copyDeviceCodeBtn) els.copyDeviceCodeBtn.textContent = 'Copy Code';
    }, 1500);
  } catch {
    // ignore clipboard errors
  }
});

els.routePlatformSelect?.addEventListener('change', syncRouteFormForSelectedPlatform);
els.routeApplyBtn?.addEventListener('click', handleApplyPlatformRoute);

els.backfillPlatform?.addEventListener('change', () => {
  setBackfillError('');
  syncBackfillPlatformUI();
});

els.rebuildReadmeBtn?.addEventListener('click', handleRebuildRootReadme);
els.backfillStartBtn?.addEventListener('click', handleStartBackfill);
els.backfillPauseBtn?.addEventListener('click', () => {
  const currentPhase = String(state.backfillStatus?.status || '').toLowerCase();
  handleControlBackfill(currentPhase === 'paused' ? 'resume' : 'pause');
});
els.backfillCancelBtn?.addEventListener('click', () => {
  handleControlBackfill('cancel');
});
els.exportSettingsBtn?.addEventListener('click', handleExportSettings);
els.importSettingsBtn?.addEventListener('click', () => {
  els.importSettingsFile?.click();
});
els.importSettingsFile?.addEventListener('change', async (e) => {
  const input = e.target;
  const file = input instanceof HTMLInputElement ? input.files?.[0] : null;
  if (file) {
    await handleImportSettingsFile(file);
  }
  if (input instanceof HTMLInputElement) {
    input.value = '';
  }
});

// Inline 2-step Disconnect confirmation
els.disconnectBtn.addEventListener('click', () => {
  els.disconnectBtn.classList.add('hidden');
  els.disconnectConfirmBtn.classList.remove('hidden');
  els.disconnectCancelBtn.classList.remove('hidden');
  els.disconnectConfirmBtn.focus();
  disconnectTimer = window.setTimeout(resetDisconnectConfirm, 6000);
});
els.disconnectCancelBtn.addEventListener('click', () => {
  resetDisconnectConfirm();
  els.disconnectBtn.focus();
});
els.disconnectConfirmBtn.addEventListener('click', handleDisconnectConfirmed);

// Accessible tabs with click + arrow key navigation
els.tabExisting.addEventListener('click', () => switchRepoTab('existing'));
els.tabCreate.addEventListener('click', () => switchRepoTab('create'));
for (const tabBtn of [els.tabExisting, els.tabCreate]) {
  tabBtn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const nextMode = tabBtn === els.tabExisting ? 'create' : 'existing';
      switchRepoTab(nextMode, true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      switchRepoTab('existing', true);
    } else if (e.key === 'End') {
      e.preventDefault();
      switchRepoTab('create', true);
    }
  });
}

// Platform preview switcher
els.platformPreviewList.addEventListener('click', (e) => {
  const btn = e.target instanceof Element ? e.target.closest('.platform-pill') : null;
  if (!btn) return;
  const plat = btn.getAttribute('data-platform');
  if (!plat || !PLATFORM_SAMPLES[plat]) return;
  state.previewPlatform = plat;
  for (const item of els.platformPreviewList.querySelectorAll('.platform-pill')) {
    const active = item === btn;
    item.classList.toggle('active', active);
    item.setAttribute('aria-selected', String(active));
  }
  updatePreview();
});

// Clear field errors on typing & track dirty state
els.tokenInput.addEventListener('input', () => {
  setFieldError(els.tokenInput, els.tokenError, '');
  markDirty();
});
els.newRepoName.addEventListener('input', () => {
  setFieldError(els.newRepoName, els.newRepoError, '');
});
els.repoSearch.addEventListener('input', renderRepoList);
els.branchInput.addEventListener('input', () => {
  markDirty();
  updatePreview();
});
els.basepathInput.addEventListener('input', () => {
  markDirty();
  updatePreview();
});
els.prefAutoPush.addEventListener('change', markDirty);
els.prefFloatingBtn.addEventListener('change', markDirty);
els.prefKeepMultiple?.addEventListener('change', () => {
  markDirty();
  updatePreview();
});
els.prefIncludeReadme.addEventListener('change', () => {
  markDirty();
  updatePreview();
});
els.prefRootReadme?.addEventListener('change', () => {
  markDirty();
  updatePreview();
});
els.prefStatsCommit.addEventListener('change', () => {
  markDirty();
  updatePreview();
});

// Clean up polling and warn before leaving with unsaved changes
window.addEventListener('pagehide', () => {
  stopBackfillPolling();
  stopDeviceAuthPolling();
});
window.addEventListener('beforeunload', (e) => {
  stopBackfillPolling();
  stopDeviceAuthPolling();
  if (!state.isDirty) return;
  e.preventDefault();
  e.returnValue = '';
});

hydrateInitialState();
