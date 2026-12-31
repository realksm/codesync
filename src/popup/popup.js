import { MESSAGE_TYPES } from '../shared/constants.js';
import {
  buildActivityHeatmap,
  getDueReviews,
  getReviewItems,
  getReviewKey,
  MS_PER_DAY,
  REVIEW_INTERVAL_DAYS,
} from '../shared/review-scheduler.js';
import { initTheme } from '../shared/theme.js';
import { LATEST_RELEASE_URL, getAvailableUpdate } from '../shared/update-check.js';

initTheme(document.getElementById('theme-toggle-btn'));

const ALL_PLATFORM_IDS = [
  'leetcode',
  'geeksforgeeks',
  'codeforces',
  'hackerrank',
  'codechef',
  'neetcode',
  'takeuforward',
  'atcoder',
  'cses',
  'code360',
];

const PLATFORM_SHORT_LABELS = {
  leetcode: 'LeetCode',
  geeksforgeeks: 'GFG',
  codeforces: 'CF',
  hackerrank: 'HR',
  codechef: 'CC',
  neetcode: 'NC',
  takeuforward: 'TUF',
  atcoder: 'AC',
  cses: 'CSES',
  code360: 'C360',
};

const els = {
  updateNotice: document.getElementById('update-notice'),
  updateNoticeText: document.getElementById('update-notice-text'),
  openSettingsBtn: document.getElementById('open-settings-btn'),
  footerSettingsBtn: document.getElementById('footer-settings-btn'),
  unconfiguredView: document.getElementById('unconfigured-view'),
  dashboardView: document.getElementById('dashboard-view'),
  startSetupBtn: document.getElementById('start-setup-btn'),
  syncGithubBtn: document.getElementById('sync-github-btn'),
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

  streakCurrent: document.getElementById('streak-current'),
  streakLongest: document.getElementById('streak-longest'),
  heatmapGrid: document.getElementById('heatmap-grid'),
  heatmapTotal: document.getElementById('heatmap-total'),
  heatmapActiveDays: document.getElementById('heatmap-active-days'),
  heatmapDetail: document.getElementById('heatmap-detail'),

  reviewCard: document.getElementById('review-card'),
  reviewDuePill: document.getElementById('review-due-pill'),
  reviewScheduleHint: document.getElementById('review-schedule-hint'),
  reviewQueueList: document.getElementById('review-queue-list'),
  filterDueCount: document.getElementById('filter-due-count'),

  quickAutoPush: document.getElementById('quick-auto-push'),
  quickFloatingBtn: document.getElementById('quick-floating-btn'),

  clearHistoryBtn: document.getElementById('clear-history-btn'),
  clearConfirmBtn: document.getElementById('clear-confirm-btn'),
  clearCancelBtn: document.getElementById('clear-cancel-btn'),
  platformFilterBar: document.getElementById('platform-filter-bar'),
  historySearch: document.getElementById('history-search'),
  historyList: document.getElementById('history-list'),

  footerPlatformCount: document.getElementById('footer-platform-count'),
  footerStatusDot: document.getElementById('footer-status-dot'),
};

const numberFormatter = new Intl.NumberFormat();
const relativeTimeFormatter =
  typeof Intl.RelativeTimeFormat === 'function'
    ? new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'narrow' })
    : null;
const heatmapDateFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

const HISTORY_PAGE_SIZE = 50;
const AUTO_README_SYNC_TTL_MS = 5 * 60 * 1000;
const LAST_README_SYNC_KEY = 'codesync_last_readme_sync_at';

let fullHistory = [];
let reviewMap = {};
let activeFilter = 'all';
let searchQuery = '';
let openNoteFolderPath = '';
let visibleHistoryLimit = HISTORY_PAGE_SIZE;
let showAllDue = false;
let clearTimer = null;
let hasAutoSyncedThisOpen = false;
let defaultHeatmapDetail = 'Hover a square to inspect daily sync count.';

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
  if (!Number.isFinite(ts) || ts <= 0) return 'in repo';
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

function formatHeatmapDate(isoDate) {
  const ms = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(ms)) return isoDate;
  return heatmapDateFormatter.format(new Date(ms));
}

function difficultyBadgeClass(diff) {
  const d = String(diff || '').toLowerCase();
  if (d === 'easy' || d === 'school' || d === 'basic') return 'badge-easy';
  if (d === 'medium' || d === 'moderate') return 'badge-medium';
  if (d === 'hard' || d === 'ninja') return 'badge-hard';
  return 'badge-neutral';
}

function shortPlatformName(platform) {
  const key = String(platform || '').trim().toLowerCase();
  if (PLATFORM_SHORT_LABELS[key]) {
    return PLATFORM_SHORT_LABELS[key];
  }
  return platform || 'LeetCode';
}

function resolveFolderPath(item) {
  if (!item || typeof item !== 'object') return '';
  if (typeof item.folderPath === 'string' && item.folderPath.trim()) {
    return item.folderPath.trim();
  }
  if (typeof item.solutionPath === 'string' && item.solutionPath.includes('/')) {
    const derived = item.solutionPath.split('/').slice(0, -1).join('/').trim();
    if (derived) return derived;
  }
  return item.key || getReviewKey(item);
}

function createFlagIconSvg(filled = false) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '10');
  svg.setAttribute('height', '10');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', filled ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z');
  const line = document.createElementNS(ns, 'line');
  line.setAttribute('x1', '4');
  line.setAttribute('y1', '22');
  line.setAttribute('x2', '4');
  line.setAttribute('y2', '15');

  svg.appendChild(path);
  svg.appendChild(line);
  return svg;
}

function formatReviewDueLabel(review, now = Date.now()) {
  if (!review) return '';
  if (review.mastered) return 'Mastered';
  if (!Number.isFinite(review.nextReviewAt)) return 'Flagged';

  const diffMs = review.nextReviewAt - now;
  if (diffMs <= 0) {
    const overdueDays = Math.floor(Math.abs(diffMs) / MS_PER_DAY);
    return overdueDays >= 1 ? `Overdue ${overdueDays}d` : 'Due today';
  }
  const days = Math.max(1, Math.ceil(diffMs / MS_PER_DAY));
  return `Due in ${days}d`;
}

function formatReviewStageLabel(review) {
  const stage = Number.isInteger(review?.stage) ? review.stage : 0;
  const interval = REVIEW_INTERVAL_DAYS[Math.min(stage, REVIEW_INTERVAL_DAYS.length - 1)] || 3;
  return `S${Math.min(stage + 1, REVIEW_INTERVAL_DAYS.length)}/${REVIEW_INTERVAL_DAYS.length} (${interval}d)`;
}

function findReviewForHistoryItem(item) {
  if (!item) return null;
  const byKey = reviewMap[getReviewKey(item)];
  if (byKey) return byKey;

  const folder = resolveFolderPath(item);
  if (folder && reviewMap[folder]) return reviewMap[folder];

  for (const candidate of Object.values(reviewMap)) {
    if (folder && candidate?.folderPath && candidate.folderPath === folder) {
      return candidate;
    }
  }
  if (item.review && typeof item.review === 'object') {
    return item.review;
  }
  return null;
}

function findHistoryMatchForReview(review) {
  if (!review) return null;
  const reviewKey = review.key || getReviewKey(review);
  return (
    fullHistory.find(
      (entry) =>
        (review.folderPath && entry.folderPath === review.folderPath) ||
        getReviewKey(entry) === reviewKey
    ) || null
  );
}

async function resolveReviewMap(stateRes, history) {
  const merged = {};

  const upsert = (rawKey, rawItem) => {
    if (!rawItem || typeof rawItem !== 'object') return;
    const key = rawItem.key || rawKey || getReviewKey(rawItem);
    if (!key) return;
    merged[key] = { ...rawItem, key };
  };

  if (stateRes?.reviews && typeof stateRes.reviews === 'object') {
    if (Array.isArray(stateRes.reviews)) {
      for (const item of stateRes.reviews) upsert('', item);
    } else {
      for (const [k, item] of Object.entries(stateRes.reviews)) upsert(k, item);
    }
  } else {
    try {
      const stored = await getReviewItems();
      for (const [k, item] of Object.entries(stored)) upsert(k, item);
    } catch {
      // Non-fatal if storage is unavailable in isolated preview contexts
    }
  }

  for (const entry of history) {
    if (entry?.review && typeof entry.review === 'object') {
      const key = entry.review.key || getReviewKey(entry);
      upsert(key, {
        platform: entry.platform,
        problemId: entry.problemId,
        problemTitle: entry.problemTitle,
        problemSlug: entry.problemSlug,
        problemUrl: entry.problemUrl,
        difficulty: entry.difficulty,
        folderPath: resolveFolderPath(entry),
        ...entry.review,
        key,
      });
    }
  }

  // Enrich review items with matching history metadata (folderPath, problemUrl)
  for (const [key, item] of Object.entries(merged)) {
    const match = history.find(
      (entry) =>
        (item.folderPath && entry.folderPath === item.folderPath) ||
        getReviewKey(entry) === key
    );
    if (match) {
      merged[key] = {
        ...item,
        folderPath: item.folderPath || resolveFolderPath(match),
        problemUrl: item.problemUrl || match.problemUrl || '',
        problemTitle: item.problemTitle || match.problemTitle || match.problemSlug || '',
        problemId: item.problemId || match.problemId || '',
        platform: item.platform || match.platform || 'LeetCode',
        difficulty: item.difficulty || match.difficulty || 'Unrated',
      };
    }
  }

  return merged;
}

function renderPlatformFooterAndChips(disabledPlatforms) {
  const disabledSet = new Set(
    (Array.isArray(disabledPlatforms) ? disabledPlatforms : [])
      .map((id) => String(id || '').trim().toLowerCase())
      .filter((id) => ALL_PLATFORM_IDS.includes(id))
  );

  const activeCount = Math.max(0, ALL_PLATFORM_IDS.length - disabledSet.size);
  els.footerPlatformCount.textContent = `${activeCount} ${activeCount === 1 ? 'Platform' : 'Platforms'} Active`;
  els.footerStatusDot.classList.toggle('muted', activeCount === 0);

  let activeChipHidden = false;
  for (const chip of els.platformFilterBar.querySelectorAll('.filter-chip[data-platform-id]')) {
    const platformId = chip.getAttribute('data-platform-id') || '';
    const isDisabled = disabledSet.has(platformId);
    chip.classList.toggle('hidden', isDisabled);
    chip.classList.toggle('is-disabled-platform', isDisabled);
    if (isDisabled && chip.classList.contains('active')) {
      activeChipHidden = true;
    }
  }

  if (activeChipHidden) {
    activeFilter = 'all';
    for (const c of els.platformFilterBar.querySelectorAll('.filter-chip')) {
      const isAll = c.getAttribute('data-filter') === 'all';
      c.classList.toggle('active', isAll);
      c.setAttribute('aria-pressed', String(isAll));
    }
  }
}

function renderHeatmap() {
  const heatmap = buildActivityHeatmap(fullHistory, { weeks: 12, utc: true });

  els.streakCurrent.textContent = `${numberFormatter.format(heatmap.currentStreak)}d`;
  els.streakLongest.textContent = `${numberFormatter.format(heatmap.longestStreak)}d`;
  els.heatmapTotal.textContent = numberFormatter.format(heatmap.totalInWindow);
  els.heatmapActiveDays.textContent = numberFormatter.format(heatmap.activeDays);

  defaultHeatmapDetail =
    heatmap.totalInWindow > 0
      ? `${numberFormatter.format(heatmap.totalInWindow)} synced across ${numberFormatter.format(heatmap.activeDays)} active ${heatmap.activeDays === 1 ? 'day' : 'days'} in 12w`
      : 'No synced solutions in the last 12 weeks yet.';
  els.heatmapDetail.textContent = defaultHeatmapDetail;

  els.heatmapGrid.innerHTML = '';
  const fragment = document.createDocumentFragment();

  for (const day of heatmap.days) {
    const cell = document.createElement('span');
    cell.className = 'heatmap-cell';
    cell.setAttribute('role', 'gridcell');
    cell.setAttribute('data-level', String(day.level));
    const dateLabel = formatHeatmapDate(day.date);
    const solveCopy =
      day.count === 0
        ? 'No synced solutions'
        : `${numberFormatter.format(day.count)} synced ${day.count === 1 ? 'solution' : 'solutions'}`;
    const tooltip = `${dateLabel} (${day.date}): ${solveCopy}`;
    cell.setAttribute('title', tooltip);
    cell.setAttribute('aria-label', tooltip);
    cell.dataset.detail = `${dateLabel}: ${solveCopy}`;
    fragment.appendChild(cell);
  }

  els.heatmapGrid.appendChild(fragment);
}

function renderReviewQueue() {
  const now = Date.now();
  const scheduled = getDueReviews(reviewMap, now);
  const dueNow = scheduled.filter((item) => item.isDue);
  const upcoming = scheduled.filter((item) => !item.isDue);

  els.reviewDuePill.textContent = `${numberFormatter.format(dueNow.length)} due`;
  els.reviewDuePill.classList.toggle('has-due', dueNow.length > 0);

  els.filterDueCount.textContent = numberFormatter.format(dueNow.length);
  els.filterDueCount.classList.toggle('has-due', dueNow.length > 0);

  els.reviewQueueList.innerHTML = '';

  if (dueNow.length === 0 && upcoming.length === 0) {
    els.reviewCard?.classList.add('hidden');
    els.reviewCard?.classList.remove('is-compact');
    return;
  }

  els.reviewCard?.classList.remove('hidden');

  if (dueNow.length === 0) {
    els.reviewCard?.classList.add('is-compact');
    const nextItem = upcoming[0];
    const nextLabel = formatReviewDueLabel(nextItem, now);
    if (els.reviewScheduleHint) {
      els.reviewScheduleHint.textContent = `Next ${nextLabel.toLowerCase()} (${upcoming.length} flagged)`;
    }
    return;
  }

  els.reviewCard?.classList.remove('is-compact');
  if (els.reviewScheduleHint) {
    els.reviewScheduleHint.textContent = '3d / 7d / 14d / 30d';
  }

  const visibleDue = showAllDue ? dueNow : dueNow.slice(0, 5);

  for (const item of visibleDue) {
    const row = document.createElement('div');
    row.className = 'review-item';

    const main = document.createElement('div');
    main.className = 'review-item-main';

    const titleText = `${item.problemId ? `${item.problemId}. ` : ''}${item.problemTitle || item.problemSlug}`;
    let titleEl;
    if (item.problemUrl) {
      titleEl = document.createElement('a');
      titleEl.href = item.problemUrl;
      titleEl.target = '_blank';
      titleEl.rel = 'noopener noreferrer';
    } else {
      titleEl = document.createElement('div');
    }
    titleEl.className = 'review-item-title';
    titleEl.textContent = titleText;
    titleEl.setAttribute('title', titleText);

    const meta = document.createElement('div');
    meta.className = 'review-item-meta';

    const platBadge = document.createElement('span');
    platBadge.className = 'badge badge-neutral';
    platBadge.setAttribute('translate', 'no');
    platBadge.textContent = shortPlatformName(item.platform);
    meta.appendChild(platBadge);

    const stageEl = document.createElement('span');
    stageEl.textContent = formatReviewStageLabel(item);
    meta.appendChild(stageEl);

    const dueTag = document.createElement('span');
    dueTag.className = 'review-due-tag';
    dueTag.textContent = formatReviewDueLabel(item, now);
    meta.appendChild(dueTag);

    main.appendChild(titleEl);
    main.appendChild(meta);

    const reviewBtn = document.createElement('button');
    reviewBtn.type = 'button';
    reviewBtn.className = 'review-action-btn';
    reviewBtn.textContent = 'Mark Reviewed';
    reviewBtn.setAttribute('aria-label', `Mark ${titleText} as reviewed`);
    reviewBtn.addEventListener('click', async () => {
      reviewBtn.disabled = true;
      reviewBtn.textContent = 'Saving...';
      try {
        const historyMatch = findHistoryMatchForReview(item);
        const folderPath = item.folderPath || resolveFolderPath(historyMatch || item);
        const reviewKey = item.key || getReviewKey(item);
        await sendBg(MESSAGE_TYPES.MARK_REVIEWED, {
          folderPath,
          reviewKey,
          key: reviewKey,
        });
        await loadState();
      } finally {
        if (reviewBtn.isConnected) {
          reviewBtn.disabled = false;
          reviewBtn.textContent = 'Mark Reviewed';
        }
      }
    });

    row.appendChild(main);
    row.appendChild(reviewBtn);
    els.reviewQueueList.appendChild(row);
  }

  if (dueNow.length > 5) {
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'text-btn';
    moreBtn.textContent = showAllDue
      ? 'Show fewer due items'
      : `Show all ${numberFormatter.format(dueNow.length)} due items`;
    moreBtn.addEventListener('click', () => {
      showAllDue = !showAllDue;
      renderReviewQueue();
    });
    els.reviewQueueList.appendChild(moreBtn);
  }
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

function renderEmptyHistory(message) {
  els.historyList.innerHTML = '';
  const empty = document.createElement('div');
  empty.className = 'empty-history';
  empty.textContent = message;
  els.historyList.appendChild(empty);
}

function renderHistory() {
  resetClearConfirm();

  let filtered;
  if (activeFilter === 'all') {
    filtered = fullHistory;
  } else if (activeFilter === 'review') {
    filtered = fullHistory
      .filter((item) => {
        const review = findReviewForHistoryItem(item);
        return Boolean(review && !review.mastered);
      })
      .sort((a, b) => {
        const ra = findReviewForHistoryItem(a);
        const rb = findReviewForHistoryItem(b);
        return (ra?.nextReviewAt || Number.MAX_SAFE_INTEGER) - (rb?.nextReviewAt || Number.MAX_SAFE_INTEGER);
      });
  } else {
    filtered = fullHistory.filter(
      (item) => String(item.platform || 'LeetCode').toLowerCase() === activeFilter.toLowerCase()
    );
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  if (normalizedQuery) {
    filtered = filtered.filter((item) => {
      const hay = [
        item.problemId,
        item.problemTitle,
        item.problemSlug,
        item.platform,
        item.language,
        item.difficulty,
        item.approachNotes?.timeComplexity,
        item.approachNotes?.spaceComplexity,
        item.approachNotes?.notes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }

  if (fullHistory.length === 0) {
    renderEmptyHistory(
      'No submissions synced yet. Submit an accepted solution on any supported platform or click the floating Push button.'
    );
    return;
  }

  if (filtered.length === 0) {
    if (normalizedQuery) {
      renderEmptyHistory(`No synced submissions match "${searchQuery.trim()}".`);
    } else if (activeFilter === 'review') {
      renderEmptyHistory('No problems flagged for review yet. Click Flag on any synced submission.');
    } else {
      renderEmptyHistory(`No synced submissions for ${activeFilter} yet.`);
    }
    return;
  }

  els.historyList.innerHTML = '';
  const now = Date.now();
  const visibleItems = filtered.slice(0, visibleHistoryLimit);

  for (const item of visibleItems) {
    const card = document.createElement('div');
    card.className = `history-item${item.status === 'failed' ? ' failed' : ''}`;

    const review = findReviewForHistoryItem(item);
    const isFlagged = Boolean(review && !review.mastered);

    const top = document.createElement('div');
    top.className = 'history-top';

    const title = document.createElement('div');
    title.className = 'history-title';
    const prefix = item.problemId ? `${item.problemId}. ` : '';
    const displayTitle = `${prefix}${item.problemTitle}`;
    title.textContent = displayTitle;

    const actionWrap = document.createElement('div');
    actionWrap.className = 'history-actions';

    const itemFolderPath = resolveFolderPath(item);
    const hasNotes = Boolean(
      item.approachNotes &&
        (String(item.approachNotes.timeComplexity || '').trim() ||
          String(item.approachNotes.spaceComplexity || '').trim() ||
          String(item.approachNotes.notes || '').trim())
    );
    const isNoteOpen = Boolean(itemFolderPath && openNoteFolderPath === itemFolderPath);

    if (item.status === 'synced' && itemFolderPath) {
      const noteBtn = document.createElement('button');
      noteBtn.type = 'button';
      noteBtn.className = `note-toggle-btn${hasNotes ? ' has-note' : ''}`;
      noteBtn.setAttribute('aria-expanded', String(isNoteOpen));
      noteBtn.setAttribute('aria-label', `${hasNotes ? 'Edit' : 'Add'} approach note for ${displayTitle}`);
      noteBtn.textContent = hasNotes ? 'Note' : '+ Note';
      noteBtn.addEventListener('click', () => {
        openNoteFolderPath = isNoteOpen ? '' : itemFolderPath;
        renderHistory();
      });
      actionWrap.appendChild(noteBtn);
    }

    if (item.status === 'synced') {
      const flagBtn = document.createElement('button');
      flagBtn.type = 'button';
      flagBtn.className = `review-flag-btn${isFlagged ? ' flagged' : ''}`;
      flagBtn.setAttribute('aria-pressed', String(isFlagged));
      flagBtn.setAttribute(
        'aria-label',
        isFlagged ? `Unflag ${displayTitle} from review queue` : `Flag ${displayTitle} for review`
      );
      flagBtn.setAttribute(
        'title',
        isFlagged ? 'Remove from spaced-repetition review queue' : 'Flag for spaced review (3d / 7d / 14d / 30d)'
      );
      flagBtn.appendChild(createFlagIconSvg(isFlagged));
      const flagText = document.createElement('span');
      flagText.textContent = isFlagged ? 'Flagged' : 'Flag';
      flagBtn.appendChild(flagText);

      flagBtn.addEventListener('click', async () => {
        flagBtn.disabled = true;
        try {
          const folderPath = resolveFolderPath(item);
          const reviewKey = getReviewKey(item);
          await sendBg(MESSAGE_TYPES.TOGGLE_REVIEW, {
            folderPath,
            reviewKey,
            key: reviewKey,
            platform: item.platform,
            problemId: item.problemId,
            problemTitle: item.problemTitle,
            problemSlug: item.problemSlug,
            problemUrl: item.problemUrl,
            difficulty: item.difficulty,
          });
          await loadState();
        } finally {
          if (flagBtn.isConnected) {
            flagBtn.disabled = false;
          }
        }
      });

      actionWrap.appendChild(flagBtn);
    }

    if (item.status === 'synced' && (item.commitUrl || item.solutionUrl)) {
      const link = document.createElement('a');
      link.className = 'history-link';
      link.href = item.commitUrl || item.solutionUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = item.commitUrl ? 'Commit ↗' : 'View ↗';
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
        retryBtn.textContent = 'Retrying...';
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

    if (review) {
      const reviewTag = document.createElement('span');
      reviewTag.className = 'review-next-pill';
      reviewTag.textContent = formatReviewDueLabel(review, now);
      tags.appendChild(reviewTag);
    } else if (item.runtime) {
      const rt = document.createElement('span');
      rt.textContent = item.runtime;
      tags.appendChild(rt);
    }

    const time = document.createElement('span');
    time.textContent = formatRelativeTime(item.timestamp);

    bottom.appendChild(tags);
    bottom.appendChild(time);
    card.appendChild(bottom);

    if (isNoteOpen && itemFolderPath) {
      const panel = document.createElement('div');
      panel.className = 'inline-note-panel';

      const grid = document.createElement('div');
      grid.className = 'inline-note-grid';

      const existingNotes = item.approachNotes || {};

      const makeField = (labelText, placeholder, initialVal, presets) => {
        const field = document.createElement('div');
        field.className = 'inline-note-field';
        const lbl = document.createElement('span');
        lbl.className = 'inline-note-label';
        lbl.textContent = labelText;
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'input inline-note-input';
        input.placeholder = placeholder;
        input.value = initialVal || '';
        input.autocomplete = 'off';
        field.appendChild(lbl);
        field.appendChild(input);

        const chipRow = document.createElement('div');
        chipRow.className = 'inline-bigo-row';
        for (const p of presets) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'inline-bigo-chip';
          chip.textContent = p;
          chip.addEventListener('click', () => {
            input.value = p;
          });
          chipRow.appendChild(chip);
        }
        field.appendChild(chipRow);
        return { field, input };
      };

      const timeField = makeField('Time', 'O(n)', existingNotes.timeComplexity, ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)']);
      const spaceField = makeField('Space', 'O(1)', existingNotes.spaceComplexity, ['O(1)', 'O(log n)', 'O(n)']);
      grid.appendChild(timeField.field);
      grid.appendChild(spaceField.field);
      panel.appendChild(grid);

      const notesField = document.createElement('div');
      notesField.className = 'inline-note-field';
      const notesLbl = document.createElement('span');
      notesLbl.className = 'inline-note-label';
      notesLbl.textContent = 'Notes';
      const notesArea = document.createElement('textarea');
      notesArea.className = 'input inline-note-textarea';
      notesArea.placeholder = 'Key insight, edge cases, or pattern...';
      notesArea.value = existingNotes.notes || '';
      notesField.appendChild(notesLbl);
      notesField.appendChild(notesArea);
      panel.appendChild(notesField);

      const footer = document.createElement('div');
      footer.className = 'inline-note-footer';

      const statusEl = document.createElement('span');
      statusEl.className = 'inline-note-status';
      statusEl.setAttribute('aria-live', 'polite');

      const actions = document.createElement('div');
      actions.className = 'inline-note-actions';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-ghost btn-xs';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', () => {
        openNoteFolderPath = '';
        renderHistory();
      });

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn btn-primary btn-xs';
      saveBtn.textContent = 'Save Note';

      const saveInlineNote = async () => {
        const tc = timeField.input.value.trim();
        const sc = spaceField.input.value.trim();
        const nt = notesArea.value.trim();
        if (!tc && !sc && !nt) {
          statusEl.textContent = 'Enter complexity or notes first.';
          return;
        }
        statusEl.textContent = '';
        saveBtn.disabled = true;
        saveBtn.classList.add('is-loading');
        saveBtn.textContent = 'Saving…';
        try {
          const res = await sendBg(MESSAGE_TYPES.UPDATE_NOTE, {
            folderPath: itemFolderPath,
            timeComplexity: tc,
            spaceComplexity: sc,
            notes: nt,
          });
          if (res?.ok) {
            openNoteFolderPath = '';
            await loadState();
          } else {
            statusEl.textContent = res?.error || 'Could not save note.';
          }
        } finally {
          if (saveBtn.isConnected) {
            saveBtn.disabled = false;
            saveBtn.classList.remove('is-loading');
            saveBtn.textContent = 'Save Note';
          }
        }
      };

      saveBtn.addEventListener('click', saveInlineNote);
      panel.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          openNoteFolderPath = '';
          renderHistory();
        } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          saveInlineNote();
        }
      });

      actions.appendChild(cancelBtn);
      actions.appendChild(saveBtn);
      footer.appendChild(statusEl);
      footer.appendChild(actions);
      panel.appendChild(footer);
      card.appendChild(panel);
    }

    els.historyList.appendChild(card);
  }

  if (filtered.length > visibleItems.length) {
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'history-more-btn';
    moreBtn.textContent = `Show more (${numberFormatter.format(visibleItems.length)} of ${numberFormatter.format(filtered.length)})`;
    moreBtn.addEventListener('click', () => {
      visibleHistoryLimit += HISTORY_PAGE_SIZE;
      renderHistory();
    });
    els.historyList.appendChild(moreBtn);
  }
}

async function runGithubHistorySync({ manual = false } = {}) {
  if (manual && els.syncGithubBtn) {
    els.syncGithubBtn.disabled = true;
    els.syncGithubBtn.classList.add('is-loading');
    els.syncGithubBtn.textContent = 'Syncing…';
  }
  try {
    const syncRes = await sendBg(MESSAGE_TYPES.SYNC_HISTORY_FROM_GITHUB);
    if (syncRes?.ok) {
      chrome.storage.local.set({ [LAST_README_SYNC_KEY]: Date.now() }).catch(() => {});
      if (syncRes.added > 0 || manual) {
        await loadState({ skipAutoSync: true });
      }
    }
  } finally {
    if (manual && els.syncGithubBtn?.isConnected) {
      els.syncGithubBtn.disabled = false;
      els.syncGithubBtn.classList.remove('is-loading');
      els.syncGithubBtn.textContent = 'Sync';
    }
  }
}

async function maybeAutoSyncFromGithub(totalSolved) {
  if (hasAutoSyncedThisOpen) return;
  hasAutoSyncedThisOpen = true;
  try {
    const stored = await chrome.storage.local.get(LAST_README_SYNC_KEY);
    const lastSyncAt = Number(stored?.[LAST_README_SYNC_KEY] || 0);
    // Always sync once if local count looks capped at the old 100 limit or TTL elapsed.
    const shouldSync =
      totalSolved === 100 || !lastSyncAt || Date.now() - lastSyncAt > AUTO_README_SYNC_TTL_MS;
    if (shouldSync) {
      await runGithubHistorySync({ manual: false });
    }
  } catch {
    // Non-fatal in isolated environments
  }
}

async function loadState({ skipAutoSync = false } = {}) {
  const res = await sendBg(MESSAGE_TYPES.GET_STATE);
  if (!res.ok) return;

  const { config, history = [], stats = {} } = res;
  fullHistory = history;
  reviewMap = await resolveReviewMap(res, history);

  renderPlatformFooterAndChips(config?.disabledPlatforms);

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

  renderHeatmap();
  renderReviewQueue();
  renderHistory();

  if (!skipAutoSync) {
    maybeAutoSyncFromGithub(total);
  }
}

// Heatmap hover readout
els.heatmapGrid.addEventListener('mouseover', (e) => {
  const cell = e.target instanceof Element ? e.target.closest('.heatmap-cell') : null;
  if (cell?.dataset?.detail) {
    els.heatmapDetail.textContent = cell.dataset.detail;
  }
});

els.heatmapGrid.addEventListener('mouseleave', () => {
  els.heatmapDetail.textContent = defaultHeatmapDetail;
});

// Navigation & Settings
els.openSettingsBtn.addEventListener('click', openSetupPage);
els.footerSettingsBtn.addEventListener('click', openSetupPage);
els.startSetupBtn.addEventListener('click', openSetupPage);
els.syncGithubBtn?.addEventListener('click', () => runGithubHistorySync({ manual: true }));
els.changeRepoBtn.addEventListener('click', openSetupPage);

// Quick toggles
els.quickAutoPush.addEventListener('change', async () => {
  await sendBg(MESSAGE_TYPES.SAVE_CONFIG, { autoPushOnAccepted: els.quickAutoPush.checked });
});

els.quickFloatingBtn.addEventListener('change', async () => {
  await sendBg(MESSAGE_TYPES.SAVE_CONFIG, { showFloatingButton: els.quickFloatingBtn.checked });
});

// History quick search
els.historySearch?.addEventListener('input', () => {
  searchQuery = els.historySearch.value || '';
  visibleHistoryLimit = HISTORY_PAGE_SIZE;
  renderHistory();
});

// Platform & Review filter chips
els.platformFilterBar.addEventListener('click', (e) => {
  const chip = e.target instanceof Element ? e.target.closest('.filter-chip') : null;
  if (!chip) return;
  const nextFilter = chip.getAttribute('data-filter') || 'all';
  activeFilter = nextFilter;
  visibleHistoryLimit = HISTORY_PAGE_SIZE;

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

async function showUpdateNotice() {
  const { version, update_url: storeUpdateUrl } = chrome.runtime.getManifest();
  // Installs from an extension store update themselves.
  if (storeUpdateUrl) return;
  const latest = await getAvailableUpdate({ currentVersion: version });
  if (!latest) return;
  els.updateNoticeText.textContent = `CodeSync ${latest} is available`;
  els.updateNotice.href = LATEST_RELEASE_URL;
  els.updateNotice.classList.remove('hidden');
}

loadState();
showUpdateNotice();
