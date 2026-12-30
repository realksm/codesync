import { MESSAGE_TYPES } from '../shared/constants.js';
import { initTheme } from '../shared/theme.js';

initTheme(document.getElementById('theme-toggle-btn'));

const els = {
  openSettingsBtn: document.getElementById('open-settings-btn'),
  footerSettingsBtn: document.getElementById('footer-settings-btn'),
  unconfiguredView: document.getElementById('unconfigured-view'),
  dashboardView: document.getElementById('dashboard-view'),
  startSetupBtn: document.getElementById('start-setup-btn'),
  changeRepoBtn: document.getElementById('change-repo-btn'),

  repoLink: document.getElementById('repo-link'),
  repoBranch: document.getElementById('repo-branch'),

  statTotal: document.getElementById('stat-total'),
  statEasy: document.getElementById('stat-easy'),
  statMedium: document.getElementById('stat-medium'),
  statHard: document.getElementById('stat-hard'),
  barEasy: document.getElementById('bar-easy'),
  barMedium: document.getElementById('bar-medium'),
  barHard: document.getElementById('bar-hard'),
  barOther: document.getElementById('bar-other'),

  quickAutoPush: document.getElementById('quick-auto-push'),
  quickFloatingBtn: document.getElementById('quick-floating-btn'),

  clearHistoryBtn: document.getElementById('clear-history-btn'),
  clearConfirmBtn: document.getElementById('clear-confirm-btn'),
  clearCancelBtn: document.getElementById('clear-cancel-btn'),
  platformFilterBar: document.getElementById('platform-filter-bar'),
  historyList: document.getElementById('history-list'),
};

const numberFormatter = new Intl.NumberFormat();
const relativeTimeFormatter =
  typeof Intl.RelativeTimeFormat === 'function'
    ? new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'narrow' })
    : null;

let fullHistory = [];
let activeFilter = 'all';
let clearTimer = null;

function sendBg(type, payload = {}) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type, payload }, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(res || { ok: false, error: 'No response.' });
    });
  });
}

function openSetupPage() {
  chrome.runtime.openOptionsPage();
}

function formatRelativeTime(ts) {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'just now';

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return relativeTimeFormatter ? relativeTimeFormatter.format(-diffMin, 'minute') : `${diffMin}m ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return relativeTimeFormatter ? relativeTimeFormatter.format(-diffHr, 'hour') : `${diffHr}h ago`;
  }
  const diffDay = Math.floor(diffHr / 24);
  return relativeTimeFormatter ? relativeTimeFormatter.format(-diffDay, 'day') : `${diffDay}d ago`;
}

function difficultyBadgeClass(diff) {
  const d = String(diff || '').toLowerCase();
  if (d === 'easy' || d === 'school' || d === 'basic') return 'badge-easy';
  if (d === 'medium') return 'badge-medium';
  if (d === 'hard') return 'badge-hard';
  return 'badge-neutral';
}

function shortPlatformName(platform) {
  if (platform === 'GeeksforGeeks') return 'GFG';
  if (platform === 'Codeforces') return 'CF';
  if (platform === 'HackerRank') return 'HR';
  if (platform === 'CodeChef') return 'CC';
  if (platform === 'NeetCode') return 'NC';
  if (platform === 'TakeUForward') return 'TUF';
  return platform || 'LeetCode';
}

function resetClearConfirm() {
  if (clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
  els.clearConfirmBtn.classList.add('hidden');
  els.clearCancelBtn.classList.add('hidden');
  els.clearHistoryBtn.classList.toggle('hidden', fullHistory.length === 0);
}

function renderHistory() {
  resetClearConfirm();

  const filtered =
    activeFilter === 'all'
      ? fullHistory
      : fullHistory.filter(
          (item) => String(item.platform || 'LeetCode').toLowerCase() === activeFilter.toLowerCase()
        );

  if (fullHistory.length === 0) {
    els.historyList.innerHTML =
      '<div class="empty-history">No submissions synced yet. Submit an accepted solution on any supported platform or click the floating Push button.</div>';
    return;
  }

  if (filtered.length === 0) {
    els.historyList.innerHTML = `<div class="empty-history">No synced submissions for ${activeFilter} yet.</div>`;
    return;
  }

  els.historyList.innerHTML = '';

  for (const item of filtered.slice(0, 25)) {
    const card = document.createElement('div');
    card.className = `history-item${item.status === 'failed' ? ' failed' : ''}`;

    const top = document.createElement('div');
    top.className = 'history-top';

    const title = document.createElement('div');
    title.className = 'history-title';
    const prefix = item.problemId ? `${item.problemId}. ` : '';
    title.textContent = `${prefix}${item.problemTitle}`;

    const actionWrap = document.createElement('div');
    if (item.status === 'synced' && (item.commitUrl || item.solutionUrl)) {
      const link = document.createElement('a');
      link.className = 'history-link';
      link.href = item.commitUrl || item.solutionUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Commit ↗';
      actionWrap.appendChild(link);
    } else if (item.status === 'failed' && item.canRetry) {
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'btn btn-secondary btn-sm';
      retryBtn.style.padding = '3px 8px';
      retryBtn.style.fontSize = '11px';
      retryBtn.textContent = 'Retry';
      retryBtn.addEventListener('click', async () => {
        retryBtn.disabled = true;
        retryBtn.textContent = 'Retrying…';
        await sendBg(MESSAGE_TYPES.RETRY_SYNC, { entryId: item.id });
        await loadState();
      });
      actionWrap.appendChild(retryBtn);
    }

    top.appendChild(title);
    top.appendChild(actionWrap);
    card.appendChild(top);

    if (item.status === 'failed' && item.error) {
      const errEl = document.createElement('div');
      errEl.className = 'error-line';
      errEl.textContent = item.error;
      card.appendChild(errEl);
    }

    const bottom = document.createElement('div');
    bottom.className = 'history-bottom';

    const tags = document.createElement('div');
    tags.className = 'history-tags';

    if (item.platform) {
      const platBadge = document.createElement('span');
      platBadge.className = 'badge badge-neutral';
      platBadge.setAttribute('translate', 'no');
      platBadge.textContent = shortPlatformName(item.platform);
      tags.appendChild(platBadge);
    }

    const diffBadge = document.createElement('span');
    diffBadge.className = `badge ${difficultyBadgeClass(item.difficulty)}`;
    diffBadge.textContent = item.difficulty || 'Unrated';
    tags.appendChild(diffBadge);

    if (item.language) {
      const lang = document.createElement('span');
      lang.className = 'lang-pill';
      lang.setAttribute('translate', 'no');
      lang.textContent = item.language;
      tags.appendChild(lang);
    }

    if (item.runtime) {
      const rt = document.createElement('span');
      rt.textContent = item.runtime;
      tags.appendChild(rt);
    }

    const time = document.createElement('span');
    time.textContent = formatRelativeTime(item.timestamp);

    bottom.appendChild(tags);
    bottom.appendChild(time);
    card.appendChild(bottom);

    els.historyList.appendChild(card);
  }
}

async function loadState() {
  const res = await sendBg(MESSAGE_TYPES.GET_STATE);
  if (!res.ok) return;

  const { config, history = [], stats = {} } = res;
  fullHistory = history;

  const isConfigured = Boolean(config?.setupComplete && config?.hasToken && config?.owner && config?.repo);

  els.unconfiguredView.classList.toggle('hidden', isConfigured);
  els.dashboardView.classList.toggle('hidden', !isConfigured);

  if (!isConfigured) return;

  const fullName = `${config.owner}/${config.repo}`;
  els.repoLink.textContent = fullName;
  els.repoLink.href = `https://github.com/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`;
  els.repoBranch.textContent = `branch: ${config.branch || 'main'}`;

  const total = stats.totalSolved || 0;
  const easy = stats.easy || 0;
  const medium = stats.medium || 0;
  const hard = stats.hard || 0;
  const other = stats.other || 0;

  els.statTotal.textContent = numberFormatter.format(total);
  els.statEasy.textContent = numberFormatter.format(easy);
  els.statMedium.textContent = numberFormatter.format(medium);
  els.statHard.textContent = numberFormatter.format(hard);

  if (els.barEasy && els.barMedium && els.barHard && els.barOther) {
    const denom = Math.max(total, 1);
    els.barEasy.style.width = `${(easy / denom) * 100}%`;
    els.barMedium.style.width = `${(medium / denom) * 100}%`;
    els.barHard.style.width = `${(hard / denom) * 100}%`;
    els.barOther.style.width = `${(other / denom) * 100}%`;
  }

  els.quickAutoPush.checked = config.autoPushOnAccepted !== false;
  els.quickFloatingBtn.checked = config.showFloatingButton !== false;

  renderHistory();
}

// Navigation & Settings
els.openSettingsBtn.addEventListener('click', openSetupPage);
els.footerSettingsBtn.addEventListener('click', openSetupPage);
els.startSetupBtn.addEventListener('click', openSetupPage);
els.changeRepoBtn.addEventListener('click', openSetupPage);

// Quick toggles
els.quickAutoPush.addEventListener('change', async () => {
  await sendBg(MESSAGE_TYPES.SAVE_CONFIG, { autoPushOnAccepted: els.quickAutoPush.checked });
});

els.quickFloatingBtn.addEventListener('change', async () => {
  await sendBg(MESSAGE_TYPES.SAVE_CONFIG, { showFloatingButton: els.quickFloatingBtn.checked });
});

// Platform filter chips
els.platformFilterBar.addEventListener('click', (e) => {
  const chip = e.target instanceof Element ? e.target.closest('.filter-chip') : null;
  if (!chip) return;
  const nextFilter = chip.getAttribute('data-filter') || 'all';
  activeFilter = nextFilter;

  for (const el of els.platformFilterBar.querySelectorAll('.filter-chip')) {
    const isActive = el === chip;
    el.classList.toggle('active', isActive);
    el.setAttribute('aria-pressed', String(isActive));
  }
  renderHistory();
});

// Inline 2-step Clear History confirmation
els.clearHistoryBtn.addEventListener('click', () => {
  els.clearHistoryBtn.classList.add('hidden');
  els.clearConfirmBtn.classList.remove('hidden');
  els.clearCancelBtn.classList.remove('hidden');
  els.clearConfirmBtn.focus();
  clearTimer = window.setTimeout(resetClearConfirm, 5000);
});

els.clearCancelBtn.addEventListener('click', () => {
  resetClearConfirm();
  els.clearHistoryBtn.focus();
});

els.clearConfirmBtn.addEventListener('click', async () => {
  resetClearConfirm();
  await sendBg(MESSAGE_TYPES.CLEAR_HISTORY);
  await loadState();
});

loadState();
