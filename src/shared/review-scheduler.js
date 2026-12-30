/**
 * Spaced-repetition review queue and 12-week activity heatmap builder.
 * Zero-dependency ES module decoupled from Chrome globals for clean unit testing.
 */

export const REVIEW_INTERVAL_DAYS = Object.freeze([3, 7, 14, 30]);
export const STORAGE_KEY = 'codesync_reviews';
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * @typedef {object} ReviewItem
 * @property {string} key
 * @property {string} platform
 * @property {string} problemId
 * @property {string} problemTitle
 * @property {string} problemSlug
 * @property {string} problemUrl
 * @property {string} difficulty
 * @property {number} stage
 * @property {number} flaggedAt
 * @property {number | null} lastReviewedAt
 * @property {number | null} nextReviewAt
 * @property {boolean} mastered
 * @property {number | null} masteredAt
 * @property {number} reviewCount
 */

/**
 * @typedef {ReviewItem & { isDue: boolean, daysUntilDue: number }} DueReviewItem
 */

/**
 * @typedef {object} HeatmapDay
 * @property {string} date - YYYY-MM-DD calendar date key
 * @property {number} count - Number of synced submissions on this day
 * @property {0 | 1 | 2 | 3 | 4} level - 5-step monochrome intensity bucket (0..4)
 */

/**
 * @typedef {object} ActivityHeatmap
 * @property {Array<HeatmapDay>} days
 * @property {number} totalInWindow
 * @property {number} activeDays
 * @property {number} currentStreak
 * @property {number} longestStreak
 */

/**
 * Resolves the storage area, defaulting to chrome.storage.local in extension contexts.
 *
 * @param {object} [storageArea]
 * @returns {object}
 */
function resolveStorageArea(storageArea) {
  if (storageArea) return storageArea;
  if (typeof chrome !== 'undefined' && chrome?.storage?.local) {
    return chrome.storage.local;
  }
  throw new Error('chrome.storage.local is unavailable; pass an explicit storageArea.');
}

/**
 * Parses a timestamp (epoch ms, Date, or ISO string) into epoch milliseconds.
 *
 * @param {number | string | Date} value
 * @returns {number}
 */
function parseTimestamp(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : NaN;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : NaN;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  return NaN;
}

/**
 * Converts a timestamp into an exact integer calendar day index (days since 1970-01-01).
 * Using Date.UTC(y, m, d) avoids DST 23h/25h drift for both UTC and local calendars.
 *
 * @param {number} timestampMs
 * @param {boolean} [utc=true]
 * @returns {number}
 */
function timestampToDayIndex(timestampMs, utc = true) {
  const date = new Date(timestampMs);
  if (utc) {
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / MS_PER_DAY;
  }
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / MS_PER_DAY;
}

/**
 * Formats an integer calendar day index back into YYYY-MM-DD.
 *
 * @param {number} dayIndex
 * @returns {string}
 */
function dayIndexToDateKey(dayIndex) {
  return new Date(dayIndex * MS_PER_DAY).toISOString().slice(0, 10);
}

/**
 * Formats a timestamp into a YYYY-MM-DD date key.
 *
 * @param {number | string | Date} timestamp
 * @param {boolean} [utc=true]
 * @returns {string}
 */
export function toDateKey(timestamp, utc = true) {
  const ms = parseTimestamp(timestamp);
  if (!Number.isFinite(ms)) return '';
  return dayIndexToDateKey(timestampToDayIndex(ms, utc));
}

/**
 * Maps a daily submission count to a 0..4 monochrome intensity level.
 * 0 -> 0, 1 -> 1, 2 -> 2, 3..4 -> 3, 5+ -> 4.
 *
 * @param {number} count
 * @returns {0 | 1 | 2 | 3 | 4}
 */
export function getActivityLevel(count) {
  if (!Number.isFinite(count) || count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count <= 4) return 3;
  return 4;
}

/**
 * Builds a stable, platform-scoped key for a problem entry.
 *
 * @param {object | string} item
 * @returns {string}
 */
export function getReviewKey(item) {
  if (typeof item === 'string') return item.trim();
  const platform = String(item?.platform || 'LeetCode').trim().toLowerCase();
  const identifier = String(
    item?.problemSlug || item?.problemTitle || item?.problemId || ''
  ).trim();
  return `${platform}::${identifier}`;
}

/**
 * Pure helper that creates an initial stage-0 review record for a flagged problem.
 *
 * @param {object} problemEntry
 * @param {number} [now=Date.now()]
 * @returns {ReviewItem}
 */
export function createReviewItem(problemEntry, now = Date.now()) {
  const key = getReviewKey(problemEntry);
  const identifier = key.split('::')[1] || '';
  if (!identifier) {
    throw new Error('Cannot create review item without problemSlug or problemTitle.');
  }

  return {
    key,
    platform: String(problemEntry?.platform || 'LeetCode').trim() || 'LeetCode',
    problemId: String(problemEntry?.problemId ?? ''),
    problemTitle: String(problemEntry?.problemTitle || problemEntry?.problemSlug || ''),
    problemSlug: String(problemEntry?.problemSlug || ''),
    problemUrl: String(problemEntry?.problemUrl || ''),
    difficulty: String(problemEntry?.difficulty || 'Unrated'),
    stage: 0,
    flaggedAt: now,
    lastReviewedAt: null,
    nextReviewAt: now + REVIEW_INTERVAL_DAYS[0] * MS_PER_DAY,
    mastered: false,
    masteredAt: null,
    reviewCount: 0,
  };
}

/**
 * Pure helper that advances a review item to the next spaced-repetition stage,
 * marking it mastered after completing the final stage (stage 3 / 30 days).
 *
 * @param {ReviewItem} item
 * @param {number} [now=Date.now()]
 * @returns {ReviewItem}
 */
export function advanceReviewItem(item, now = Date.now()) {
  const currentStage = Number.isInteger(item?.stage) && item.stage >= 0 ? item.stage : 0;
  const nextCount = (Number.isInteger(item?.reviewCount) ? item.reviewCount : 0) + 1;

  if (item?.mastered || currentStage >= REVIEW_INTERVAL_DAYS.length - 1) {
    return {
      ...item,
      stage: REVIEW_INTERVAL_DAYS.length,
      lastReviewedAt: now,
      nextReviewAt: null,
      mastered: true,
      masteredAt: item?.masteredAt ?? now,
      reviewCount: nextCount,
    };
  }

  const nextStage = currentStage + 1;
  const intervalDays = REVIEW_INTERVAL_DAYS[nextStage];

  return {
    ...item,
    stage: nextStage,
    lastReviewedAt: now,
    nextReviewAt: now + intervalDays * MS_PER_DAY,
    mastered: false,
    masteredAt: null,
    reviewCount: nextCount,
  };
}

/**
 * Reads the map of flagged review items keyed by reviewKey from storage.
 *
 * @param {object} [storageArea]
 * @returns {Promise<Record<string, ReviewItem>>}
 */
export async function getReviewItems(storageArea) {
  const area = resolveStorageArea(storageArea);
  const result = await area.get(STORAGE_KEY);
  const raw = result?.[STORAGE_KEY];

  if (!raw || typeof raw !== 'object') {
    return {};
  }

  if (Array.isArray(raw)) {
    /** @type {Record<string, ReviewItem>} */
    const normalized = {};
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const key = item.key || getReviewKey(item);
      if (key && !key.endsWith('::')) {
        normalized[key] = { ...item, key };
      }
    }
    return normalized;
  }

  return { ...raw };
}

/**
 * Toggles the review flag for a problem entry in storage.
 * Newly flagged (or previously mastered) items start at stage 0 with nextReviewAt = now + 3 days.
 * Active flagged items are removed from the review queue.
 *
 * @param {object} problemEntry
 * @param {object} [storageArea]
 * @param {number} [now=Date.now()]
 * @returns {Promise<{ flagged: boolean, key: string, item: ReviewItem | null, items: Record<string, ReviewItem> }>}
 */
export async function toggleReviewFlag(problemEntry, storageArea, now = Date.now()) {
  const area = resolveStorageArea(storageArea);
  const key = getReviewKey(problemEntry);
  const current = await getReviewItems(area);
  const next = { ...current };

  if (Object.prototype.hasOwnProperty.call(next, key) && !next[key]?.mastered) {
    delete next[key];
    await area.set({ [STORAGE_KEY]: next });
    return {
      flagged: false,
      key,
      item: null,
      items: next,
    };
  }

  const item = createReviewItem(problemEntry, now);
  next[item.key] = item;
  await area.set({ [STORAGE_KEY]: next });

  return {
    flagged: true,
    key: item.key,
    item,
    items: next,
  };
}

/**
 * Marks a flagged problem as reviewed, advancing its stage (0 -> 1 -> 2 -> 3 -> mastered)
 * and updating lastReviewedAt and nextReviewAt in storage.
 *
 * @param {string | object} reviewKey
 * @param {object} [storageArea]
 * @param {number} [now=Date.now()]
 * @returns {Promise<{ found: boolean, key: string, item: ReviewItem | null, items: Record<string, ReviewItem> }>}
 */
export async function markReviewed(reviewKey, storageArea, now = Date.now()) {
  const area = resolveStorageArea(storageArea);
  const key = getReviewKey(reviewKey);
  const current = await getReviewItems(area);

  if (!Object.prototype.hasOwnProperty.call(current, key)) {
    return {
      found: false,
      key,
      item: null,
      items: current,
    };
  }

  const updated = advanceReviewItem(current[key], now);
  const next = { ...current, [key]: updated };
  await area.set({ [STORAGE_KEY]: next });

  return {
    found: true,
    key,
    item: updated,
    items: next,
  };
}

/**
 * Returns all non-mastered review items sorted by nextReviewAt ascending,
 * each annotated with isDue (nextReviewAt <= now) and daysUntilDue.
 * Accepts either a review map (Record<string, ReviewItem>), a Map, or an Array.
 *
 * @param {Record<string, ReviewItem> | Map<string, ReviewItem> | Array<ReviewItem>} reviewItems
 * @param {number} [now=Date.now()]
 * @returns {Array<DueReviewItem>}
 */
export function getDueReviews(reviewItems, now = Date.now()) {
  if (!reviewItems) return [];

  let list;
  if (Array.isArray(reviewItems)) {
    list = reviewItems;
  } else if (reviewItems instanceof Map) {
    list = Array.from(reviewItems.values());
  } else if (typeof reviewItems === 'object') {
    list = Object.values(reviewItems);
  } else {
    return [];
  }

  return list
    .filter((item) => item && !item.mastered && Number.isFinite(item.nextReviewAt))
    .map((item) => {
      const diffMs = item.nextReviewAt - now;
      const isDue = item.nextReviewAt <= now;
      const rawDays = Math.ceil(diffMs / MS_PER_DAY);
      const daysUntilDue = rawDays === 0 ? 0 : rawDays;
      return {
        ...item,
        isDue,
        daysUntilDue,
      };
    })
    .sort((a, b) => {
      if (a.nextReviewAt !== b.nextReviewAt) {
        return a.nextReviewAt - b.nextReviewAt;
      }
      const flaggedDiff = (a.flaggedAt || 0) - (b.flaggedAt || 0);
      if (flaggedDiff !== 0) return flaggedDiff;
      return String(a.key || '').localeCompare(String(b.key || ''));
    });
}

/**
 * Builds a monochrome activity heatmap and streak summary from local sync history.
 * Only entries with status === 'synced' are counted.
 *
 * @param {Array<object>} history
 * @param {object} [options]
 * @param {number} [options.weeks=12]
 * @param {number | string | Date} [options.now=Date.now()]
 * @param {boolean} [options.utc=true]
 * @returns {ActivityHeatmap}
 */
export function buildActivityHeatmap(
  history,
  { weeks = 12, now = Date.now(), utc = true } = {}
) {
  const safeWeeks = Math.max(1, Math.floor(Number(weeks) || 12));
  const totalDays = safeWeeks * 7;
  const nowMs = parseTimestamp(now);
  const referenceMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const todayIndex = timestampToDayIndex(referenceMs, utc);

  /** @type {Map<number, number>} */
  const countsByDayIndex = new Map();

  if (Array.isArray(history)) {
    for (const entry of history) {
      if (!entry || entry.status !== 'synced') continue;
      const ts = parseTimestamp(entry.timestamp);
      if (!Number.isFinite(ts)) continue;
      const dayIndex = timestampToDayIndex(ts, utc);
      if (dayIndex > todayIndex) continue;
      countsByDayIndex.set(dayIndex, (countsByDayIndex.get(dayIndex) || 0) + 1);
    }
  }

  const startIndex = todayIndex - (totalDays - 1);
  /** @type {Array<HeatmapDay>} */
  const days = [];
  let totalInWindow = 0;
  let activeDays = 0;

  for (let i = 0; i < totalDays; i += 1) {
    const dayIndex = startIndex + i;
    const count = countsByDayIndex.get(dayIndex) || 0;
    totalInWindow += count;
    if (count > 0) activeDays += 1;
    days.push({
      date: dayIndexToDateKey(dayIndex),
      count,
      level: getActivityLevel(count),
    });
  }

  // Current streak: active today, or still alive if active yesterday.
  let currentStreak = 0;
  let cursor = countsByDayIndex.has(todayIndex)
    ? todayIndex
    : countsByDayIndex.has(todayIndex - 1)
      ? todayIndex - 1
      : null;

  while (cursor !== null && countsByDayIndex.has(cursor)) {
    currentStreak += 1;
    cursor -= 1;
  }

  // Longest streak across all synced history days up to today.
  const sortedActiveIndices = Array.from(countsByDayIndex.keys()).sort((a, b) => a - b);
  let longestStreak = 0;
  let runningStreak = 0;

  for (let i = 0; i < sortedActiveIndices.length; i += 1) {
    if (i === 0 || sortedActiveIndices[i] !== sortedActiveIndices[i - 1] + 1) {
      runningStreak = 1;
    } else {
      runningStreak += 1;
    }
    if (runningStreak > longestStreak) {
      longestStreak = runningStreak;
    }
  }

  return {
    days,
    totalInWindow,
    activeDays,
    currentStreak,
    longestStreak,
  };
}
