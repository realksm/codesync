import { MESSAGE_TYPES } from '../shared/constants.js';
import { buildCommitMessage, buildSubmissionPaths } from '../shared/formatter.js';
import { initTheme } from '../shared/theme.js';

initTheme(document.getElementById('theme-toggle-btn'));

const PLATFORM_SAMPLES = {
  LeetCode: {
    platform: 'LeetCode',
    problemId: '1',
    problemTitle: 'Two Sum',
    problemSlug: 'two-sum',
    difficulty: 'Easy',
    language: 'python3',
    runtime: '3 ms',
    runtimePercentile: 92.4,
    memory: '17.8 MB',
    memoryPercentile: 81.2,
  },
  GeeksforGeeks: {
    platform: 'GeeksforGeeks',
    problemId: '',
    problemTitle: 'Kadane’s Algorithm',
    problemSlug: 'kadanes-algorithm',
    difficulty: 'Medium',
    language: 'cpp',
    runtime: '0.14 s',
    memory: '4.2 MB',
  },
  Codeforces: {
    platform: 'Codeforces',
    problemId: '1950A',
    problemTitle: 'Stair, Peak, or Neither?',
    problemSlug: 'stair-peak-or-neither',
    difficulty: '800',
    language: 'GNU G++20',
    runtime: '31 ms',
    memory: '100 KB',
  },
  HackerRank: {
    platform: 'HackerRank',
    problemId: '',
    problemTitle: 'Solve Me First',
    problemSlug: 'solve-me-first',
    difficulty: 'Easy',
    language: 'python3',
  },
  CodeChef: {
    platform: 'CodeChef',
    problemId: 'FLOW001',
    problemTitle: 'Add Two Numbers',
    problemSlug: 'add-two-numbers',
    difficulty: '1000',
    language: 'CPP17',
    runtime: '0.01 s',
  },
  NeetCode: {
    platform: 'NeetCode',
    problemId: '',
    problemTitle: 'Group Anagrams',
    problemSlug: 'group-anagrams',
    difficulty: 'Medium',
    language: 'python3',
  },
  TakeUForward: {
    platform: 'TakeUForward',
    problemId: '',
    problemTitle: 'Largest Element in an Array',
    problemSlug: 'largest-element',
    difficulty: 'Easy',
    language: 'cpp',
  },
};

const els = {
  connectionPill: document.getElementById('connection-pill'),
  connectionPillText: document.getElementById('connection-pill-text'),
  globalBanner: document.getElementById('global-banner'),
  globalBannerText: document.getElementById('global-banner-text'),
  globalBannerLink: document.getElementById('global-banner-link'),

  connectedAccountBar: document.getElementById('connected-account-bar'),
  accountAvatar: document.getElementById('account-avatar'),
  accountName: document.getElementById('account-name'),
  accountTokenPreview: document.getElementById('account-token-preview'),
  disconnectBtn: document.getElementById('disconnect-btn'),
  disconnectConfirmBtn: document.getElementById('disconnect-confirm-btn'),
  disconnectCancelBtn: document.getElementById('disconnect-cancel-btn'),

  tokenInput: document.getElementById('token-input'),
  tokenError: document.getElementById('token-error'),
  toggleTokenBtn: document.getElementById('toggle-token-btn'),
  verifyTokenBtn: document.getElementById('verify-token-btn'),

  tabExisting: document.getElementById('tab-existing'),
  tabCreate: document.getElementById('tab-create'),
  panelExisting: document.getElementById('panel-existing'),
  panelCreate: document.getElementById('panel-create'),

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

  prefAutoPush: document.getElementById('pref-auto-push'),
  prefFloatingBtn: document.getElementById('pref-floating-btn'),
  prefIncludeReadme: document.getElementById('pref-include-readme'),
  prefRootReadme: document.getElementById('pref-root-readme'),
  prefStatsCommit: document.getElementById('pref-stats-commit'),

  selectedRepoSummary: document.getElementById('selected-repo-summary'),
  saveConfigBtn: document.getElementById('save-config-btn'),

  previewTree: document.getElementById('preview-tree'),
  commitPreview: document.getElementById('commit-preview'),
  previewBranchPill: document.getElementById('preview-branch-pill'),
  platformPreviewList: document.getElementById('platform-preview-list'),

  trackStep1: document.getElementById('track-step-1'),
  trackStep2: document.getElementById('track-step-2'),
  trackStep3: document.getElementById('track-step-3'),
};

const state = {
  hasSavedToken: false,
  pendingToken: '',
  username: '',
  avatarUrl: '',
  tokenPreview: '',
  repos: [],
  selectedOwner: '',
  selectedRepo: '',
  branch: 'main',
  basePath: '',
  previewPlatform: 'LeetCode',
  isDirty: false,
};

let disconnectTimer = null;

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

function showBanner(type, message, showLeetCodeLink = false) {
  els.globalBanner.className = `banner ${type}`;
  els.globalBannerText.textContent = message;
  els.globalBannerLink.classList.toggle('hidden', !showLeetCodeLink);
}

function hideBanner() {
  els.globalBanner.classList.add('hidden');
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

function clearAllFieldErrors() {
  setFieldError(els.tokenInput, els.tokenError, '');
  setFieldError(els.repoSearch, els.repoError, '');
  setFieldError(els.newRepoName, els.newRepoError, '');
}

function markDirty() {
  state.isDirty = true;
}

function getEffectiveTokenPayload() {
  const typed = els.tokenInput.value.trim();
  return typed ? { token: typed } : {};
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
  if (state.username && (state.hasSavedToken || state.pendingToken)) {
    els.connectedAccountBar.classList.remove('hidden');
    els.accountName.textContent = `@${state.username}`;
    els.accountAvatar.src = state.avatarUrl || '../../icons/icon48.png';
    els.accountTokenPreview.textContent =
      state.tokenPreview || (state.pendingToken ? 'Token verified (unsaved)' : 'Token saved');
  } else {
    els.connectedAccountBar.classList.add('hidden');
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function updatePreview() {
  const sample = PLATFORM_SAMPLES[state.previewPlatform] || PLATFORM_SAMPLES.LeetCode;
  const basePath = els.basepathInput.value.trim();
  const includeReadme = els.prefIncludeReadme.checked;
  const updateRootReadme = els.prefRootReadme ? els.prefRootReadme.checked : true;
  const includeStats = els.prefStatsCommit.checked;
  const paths = buildSubmissionPaths(sample, basePath);
  const parts = paths.folderPath.split('/');
  const repoLabel =
    state.selectedOwner && state.selectedRepo
      ? `${state.selectedOwner}/${state.selectedRepo}`
      : 'your-username/your-repo';

  const branchName = els.branchInput.value.trim() || 'main';
  if (els.previewBranchPill) {
    els.previewBranchPill.textContent = branchName;
  }

  const lines = [
    `<span class="tree-accent">${escapeHtml(repoLabel)}</span>`,
  ];
  if (updateRootReadme) {
    lines.push(`<span class="tree-muted">├─</span> <span class="tree-add">~</span> <span class="tree-file">README.md</span> <span class="tree-muted">(index)</span>`);
  }
  parts.forEach((seg, idx) => {
    const indent = '  '.repeat(idx);
    lines.push(`${indent}<span class="tree-muted">└─</span> ${escapeHtml(seg)}/`);
  });
  const fileIndent = '  '.repeat(parts.length);
  lines.push(
    `${fileIndent}<span class="tree-add">+</span> <span class="tree-file">${escapeHtml(paths.solutionFilename)}</span>`
  );
  if (includeReadme) {
    lines.push(`${fileIndent}<span class="tree-add">+</span> <span class="tree-file">README.md</span>`);
  }

  els.previewTree.innerHTML = lines.join('\n');
  els.commitPreview.textContent = buildCommitMessage(sample, includeStats);

  if (state.selectedOwner && state.selectedRepo) {
    els.selectedRepoSummary.textContent = `Target: ${state.selectedOwner}/${state.selectedRepo} (${branchName})`;
  } else {
    els.selectedRepoSummary.textContent = 'Select or create a repository before saving.';
  }
}

function renderRepoList() {
  const query = els.repoSearch.value.trim().toLowerCase();
  const filtered = state.repos.filter(
    (r) =>
      r.fullName.toLowerCase().includes(query) ||
      (r.description || '').toLowerCase().includes(query)
  );

  if (state.repos.length === 0) {
    els.repoList.innerHTML =
      '<div class="repo-empty">No repositories loaded yet. Verify your GitHub token or create a new repository.</div>';
    return;
  }

  if (filtered.length === 0) {
    els.repoList.innerHTML = '<div class="repo-empty">No repositories match your search filter.</div>';
    return;
  }

  els.repoList.innerHTML = '';
  for (const repo of filtered) {
    const isSelected =
      repo.owner.toLowerCase() === state.selectedOwner.toLowerCase() &&
      repo.name.toLowerCase() === state.selectedRepo.toLowerCase();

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
    });
    els.repoList.appendChild(btn);
  }
}

async function selectRepository(repo) {
  state.selectedOwner = repo.owner;
  state.selectedRepo = repo.name;
  state.branch = repo.defaultBranch || 'main';
  els.branchInput.value = state.branch;

  renderRepoList();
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

async function loadRepositories() {
  els.refreshReposBtn.disabled = true;
  els.refreshReposBtn.textContent = 'Loading…';

  const res = await sendBg(MESSAGE_TYPES.LIST_REPOS, getEffectiveTokenPayload());

  els.refreshReposBtn.disabled = false;
  els.refreshReposBtn.textContent = 'Refresh';

  if (!res.ok) {
    showBanner('error', res.error || 'Could not load repositories. Check your token permissions and try again.');
    return;
  }

  state.repos = res.repos || [];
  renderRepoList();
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

  els.verifyTokenBtn.disabled = true;
  els.verifyTokenBtn.textContent = 'Verifying…';

  const res = await sendBg(MESSAGE_TYPES.VERIFY_TOKEN, typed ? { token: typed } : {});

  els.verifyTokenBtn.disabled = false;
  els.verifyTokenBtn.textContent = 'Verify Token';

  if (!res.ok) {
    setFieldError(els.tokenInput, els.tokenError, res.error || 'Token verification failed. Generate a new PAT and try again.');
    els.tokenInput.focus();
    return;
  }

  state.username = res.user.login;
  state.avatarUrl = res.user.avatarUrl;
  if (typed) {
    state.pendingToken = typed;
    state.tokenPreview = `${typed.slice(0, 6)}••••••${typed.slice(-4)}`;
    markDirty();
  }

  updateAccountBar();
  updateConnectionBadge(false);
  showBanner('success', `Verified GitHub account @${res.user.login}. Choose or create your repository below.`);
  await loadRepositories();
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
    setFieldError(els.tokenInput, els.tokenError, 'Verify your GitHub token in Step 1 before creating a repository.');
    els.tokenInput.focus();
    return;
  }

  els.createRepoBtn.disabled = true;
  els.createRepoBtn.textContent = 'Creating…';

  const res = await sendBg(MESSAGE_TYPES.CREATE_REPO, {
    ...getEffectiveTokenPayload(),
    name,
    description: els.newRepoDesc.value.trim(),
    isPrivate: els.newRepoPrivate.checked,
  });

  els.createRepoBtn.disabled = false;
  els.createRepoBtn.textContent = 'Create & Select Repo';

  if (!res.ok) {
    setFieldError(els.newRepoName, els.newRepoError, res.error || 'Could not create repository. Try a different name.');
    els.newRepoName.focus();
    return;
  }

  state.repos = [res.repo, ...state.repos];
  els.newRepoName.value = '';
  els.newRepoDesc.value = '';
  switchRepoTab('existing');
  markDirty();
  await selectRepository(res.repo);
  showBanner('success', `Created and selected ${res.repo.fullName}. Click “Save Configuration” to finish.`);
}

async function handleSaveConfig() {
  hideBanner();
  clearAllFieldErrors();

  const typedToken = els.tokenInput.value.trim();
  if (!typedToken && !state.hasSavedToken) {
    setFieldError(els.tokenInput, els.tokenError, 'Connect and verify your GitHub Personal Access Token first.');
    els.tokenInput.focus();
    return;
  }
  if (!state.selectedOwner || !state.selectedRepo) {
    switchRepoTab('existing');
    setFieldError(els.repoSearch, els.repoError, 'Select an existing repository or create a new one before saving.');
    els.repoSearch.focus();
    return;
  }

  const branch = els.branchInput.value.trim() || 'main';
  els.saveConfigBtn.disabled = true;
  els.saveConfigBtn.textContent = 'Saving…';

  if (typedToken && !state.username) {
    const verifyRes = await sendBg(MESSAGE_TYPES.VERIFY_TOKEN, { token: typedToken });
    if (!verifyRes.ok) {
      els.saveConfigBtn.disabled = false;
      els.saveConfigBtn.textContent = 'Save Configuration';
      setFieldError(els.tokenInput, els.tokenError, verifyRes.error || 'Invalid GitHub token. Check and retry.');
      els.tokenInput.focus();
      return;
    }
    state.username = verifyRes.user.login;
    state.avatarUrl = verifyRes.user.avatarUrl;
  }

  const res = await sendBg(MESSAGE_TYPES.SAVE_CONFIG, {
    ...(typedToken ? { token: typedToken } : {}),
    username: state.username,
    avatarUrl: state.avatarUrl,
    owner: state.selectedOwner,
    repo: state.selectedRepo,
    branch,
    basePath: els.basepathInput.value.trim(),
    autoPushOnAccepted: els.prefAutoPush.checked,
    showFloatingButton: els.prefFloatingBtn.checked,
    includeReadme: els.prefIncludeReadme.checked,
    updateRootReadme: els.prefRootReadme ? els.prefRootReadme.checked : true,
    includeStatsInCommit: els.prefStatsCommit.checked,
    setupComplete: true,
  });

  els.saveConfigBtn.disabled = false;
  els.saveConfigBtn.textContent = 'Save Configuration';

  if (!res.ok) {
    showBanner('error', res.error || 'Failed to save settings. Please try again.');
    return;
  }

  state.hasSavedToken = Boolean(res.config.hasToken);
  state.pendingToken = '';
  state.tokenPreview = res.config.tokenPreview || '';
  state.isDirty = false;
  els.tokenInput.value = '';

  updateAccountBar();
  updateConnectionBadge(true);
  updatePreview();
  showBanner(
    'success',
    `Ready! Accepted solutions across all 7 platforms will sync to ${state.selectedOwner}/${state.selectedRepo} (${branch}).`,
    true
  );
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
    state.hasSavedToken = false;
    state.pendingToken = '';
    state.username = '';
    state.avatarUrl = '';
    state.tokenPreview = '';
    state.repos = [];
    state.selectedOwner = '';
    state.selectedRepo = '';
    state.isDirty = false;
    els.tokenInput.value = '';
    updateAccountBar();
    updateConnectionBadge(false);
    renderRepoList();
    updatePreview();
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

async function hydrateInitialState() {
  const res = await sendBg(MESSAGE_TYPES.GET_STATE);
  if (!res.ok || !res.config) {
    updatePreview();
    return;
  }

  const cfg = res.config;
  state.hasSavedToken = Boolean(cfg.hasToken);
  state.username = cfg.username || '';
  state.avatarUrl = cfg.avatarUrl || '';
  state.tokenPreview = cfg.tokenPreview || '';
  state.selectedOwner = cfg.owner || '';
  state.selectedRepo = cfg.repo || '';
  state.branch = cfg.branch || 'main';
  state.isDirty = false;

  els.branchInput.value = state.branch;
  els.basepathInput.value = cfg.basePath || '';
  els.prefAutoPush.checked = cfg.autoPushOnAccepted !== false;
  els.prefFloatingBtn.checked = cfg.showFloatingButton !== false;
  els.prefIncludeReadme.checked = cfg.includeReadme !== false;
  if (els.prefRootReadme) els.prefRootReadme.checked = cfg.updateRootReadme !== false;
  els.prefStatsCommit.checked = cfg.includeStatsInCommit !== false;

  updateAccountBar();
  updateConnectionBadge(Boolean(cfg.setupComplete && cfg.hasToken && cfg.owner && cfg.repo));
  updatePreview();

  if (state.hasSavedToken) {
    await loadRepositories();
  }
}

// Event bindings
els.toggleTokenBtn.addEventListener('click', () => {
  const isPwd = els.tokenInput.type === 'password';
  els.tokenInput.type = isPwd ? 'text' : 'password';
  els.toggleTokenBtn.textContent = isPwd ? 'Hide' : 'Show';
  els.toggleTokenBtn.setAttribute('aria-pressed', String(isPwd));
  els.toggleTokenBtn.setAttribute('aria-label', isPwd ? 'Hide token' : 'Show token');
});

els.verifyTokenBtn.addEventListener('click', handleVerifyToken);
els.refreshReposBtn.addEventListener('click', loadRepositories);
els.createRepoBtn.addEventListener('click', handleCreateRepo);
els.saveConfigBtn.addEventListener('click', handleSaveConfig);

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
  const btn = e.target instanceof Element ? e.target.closest('.platform-item') : null;
  if (!btn) return;
  const plat = btn.getAttribute('data-platform');
  if (!plat || !PLATFORM_SAMPLES[plat]) return;
  state.previewPlatform = plat;
  for (const item of els.platformPreviewList.querySelectorAll('.platform-item')) {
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

// Warn before leaving with unsaved changes
window.addEventListener('beforeunload', (e) => {
  if (!state.isDirty) return;
  e.preventDefault();
  e.returnValue = '';
});

hydrateInitialState();
