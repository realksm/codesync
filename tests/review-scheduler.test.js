import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildActivityHeatmap,
  getActivityLevel,
  getDueReviews,
  getReviewItems,
  getReviewKey,
  markReviewed,
  MS_PER_DAY,
  REVIEW_INTERVAL_DAYS,
  STORAGE_KEY,
  toDateKey,
  toggleReviewFlag,
} from '../src/shared/review-scheduler.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    async get(key) {
      if (typeof key === 'string') {
        return store.has(key) ? { [key]: store.get(key) } : {};
      }
      return Object.fromEntries(store.entries());
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) {
        store.set(k, structuredClone(v));
      }
    },
  };
}

const TWO_SUM_ENTRY = {
  id: 'leetcode:1001',
  platform: 'LeetCode',
  problemId: '1',
  problemTitle: 'Two Sum',
  problemSlug: 'two-sum',
  problemUrl: 'https://leetcode.com/problems/two-sum/',
  difficulty: 'Easy',
  status: 'synced',
  timestamp: Date.UTC(2026, 11, 1, 10, 0, 0),
};

const CF_ENTRY = {
  id: 'codeforces:2002',
  platform: 'Codeforces',
  problemId: '4A',
  problemTitle: 'Watermelon',
  problemSlug: '',
  problemUrl: 'https://codeforces.com/problemset/problem/4/A',
  difficulty: '800',
  status: 'synced',
  timestamp: Date.UTC(2026, 11, 2, 10, 0, 0),
};

test('constants match Milestone 4 spaced-repetition spec', () => {
  assert.deepEqual(REVIEW_INTERVAL_DAYS, [3, 7, 14, 30]);
  assert.equal(STORAGE_KEY, 'codesync_reviews');
});

test('getReviewKey produces stable platform-scoped keys with slug or title fallback', () => {
  assert.equal(getReviewKey(TWO_SUM_ENTRY), 'leetcode::two-sum');
  assert.equal(getReviewKey(CF_ENTRY), 'codeforces::Watermelon');
  assert.equal(
    getReviewKey({ platform: 'NeetCode', problemSlug: 'two-sum', problemTitle: 'Two Sum' }),
    'neetcode::two-sum'
  );
  assert.notEqual(
    getReviewKey(TWO_SUM_ENTRY),
    getReviewKey({ ...TWO_SUM_ENTRY, platform: 'NeetCode' })
  );
});

test('toggleReviewFlag flags new problem at stage 0 (+3 days) and unflags on second toggle', async () => {
  const storageArea = createMemoryStorage();
  const t0 = Date.UTC(2026, 11, 1, 12, 0, 0);

  assert.deepEqual(await getReviewItems(storageArea), {});

  const flagged = await toggleReviewFlag(TWO_SUM_ENTRY, storageArea, t0);
  assert.equal(flagged.flagged, true);
  assert.equal(flagged.key, 'leetcode::two-sum');
  assert.equal(flagged.item.stage, 0);
  assert.equal(flagged.item.flaggedAt, t0);
  assert.equal(flagged.item.lastReviewedAt, null);
  assert.equal(flagged.item.nextReviewAt, t0 + 3 * MS_PER_DAY);
  assert.equal(flagged.item.mastered, false);
  assert.equal(flagged.item.problemUrl, TWO_SUM_ENTRY.problemUrl);

  const stored = await getReviewItems(storageArea);
  assert.equal(Object.keys(stored).length, 1);
  assert.equal(stored['leetcode::two-sum'].stage, 0);

  const unflagged = await toggleReviewFlag(TWO_SUM_ENTRY, storageArea, t0 + 1000);
  assert.equal(unflagged.flagged, false);
  assert.equal(unflagged.item, null);
  assert.deepEqual(await getReviewItems(storageArea), {});
});

test('markReviewed advances through all stages (0 -> 1 -> 2 -> 3 -> mastered)', async () => {
  const storageArea = createMemoryStorage();
  const t0 = Date.UTC(2026, 10, 1, 9, 0, 0);

  await toggleReviewFlag(TWO_SUM_ENTRY, storageArea, t0);
  const key = getReviewKey(TWO_SUM_ENTRY);

  // Stage 0 -> 1 (next review in 7 days)
  const t1 = t0 + 3 * MS_PER_DAY;
  const r1 = await markReviewed(key, storageArea, t1);
  assert.equal(r1.found, true);
  assert.equal(r1.item.stage, 1);
  assert.equal(r1.item.lastReviewedAt, t1);
  assert.equal(r1.item.nextReviewAt, t1 + 7 * MS_PER_DAY);
  assert.equal(r1.item.mastered, false);
  assert.equal(r1.item.reviewCount, 1);

  // Stage 1 -> 2 (next review in 14 days)
  const t2 = t1 + 7 * MS_PER_DAY;
  const r2 = await markReviewed(key, storageArea, t2);
  assert.equal(r2.item.stage, 2);
  assert.equal(r2.item.lastReviewedAt, t2);
  assert.equal(r2.item.nextReviewAt, t2 + 14 * MS_PER_DAY);
  assert.equal(r2.item.mastered, false);
  assert.equal(r2.item.reviewCount, 2);

  // Stage 2 -> 3 (next review in 30 days)
  const t3 = t2 + 14 * MS_PER_DAY;
  const r3 = await markReviewed(key, storageArea, t3);
  assert.equal(r3.item.stage, 3);
  assert.equal(r3.item.lastReviewedAt, t3);
  assert.equal(r3.item.nextReviewAt, t3 + 30 * MS_PER_DAY);
  assert.equal(r3.item.mastered, false);
  assert.equal(r3.item.reviewCount, 3);

  // Stage 3 -> mastered
  const t4 = t3 + 30 * MS_PER_DAY;
  const r4 = await markReviewed(key, storageArea, t4);
  assert.equal(r4.item.stage, 4);
  assert.equal(r4.item.lastReviewedAt, t4);
  assert.equal(r4.item.nextReviewAt, null);
  assert.equal(r4.item.mastered, true);
  assert.equal(r4.item.masteredAt, t4);
  assert.equal(r4.item.reviewCount, 4);

  // Calling markReviewed again on mastered item stays mastered and preserves masteredAt
  const t5 = t4 + 5 * MS_PER_DAY;
  const r5 = await markReviewed(key, storageArea, t5);
  assert.equal(r5.item.stage, 4);
  assert.equal(r5.item.mastered, true);
  assert.equal(r5.item.masteredAt, t4);
  assert.equal(r5.item.nextReviewAt, null);
  assert.equal(r5.item.lastReviewedAt, t5);

  // Missing key returns found: false cleanly
  const missing = await markReviewed('leetcode::non-existent', storageArea, t4);
  assert.equal(missing.found, false);
  assert.equal(missing.item, null);
});

test('getDueReviews excludes mastered items, sorts by nextReviewAt ascending, and annotates isDue & daysUntilDue', async () => {
  const storageArea = createMemoryStorage();
  const base = Date.UTC(2026, 11, 10, 12, 0, 0);

  // Overdue by 2 days (flagged 5 days ago -> due 2 days ago)
  await toggleReviewFlag(
    { ...TWO_SUM_ENTRY, problemSlug: 'overdue-problem', problemTitle: 'Overdue' },
    storageArea,
    base - 5 * MS_PER_DAY
  );

  // Due right now (flagged 3 days ago -> due exactly at base)
  await toggleReviewFlag(
    { ...TWO_SUM_ENTRY, problemSlug: 'due-now', problemTitle: 'Due Now' },
    storageArea,
    base - 3 * MS_PER_DAY
  );

  // Upcoming in 2 days (flagged 1 day ago -> due in 2 days)
  await toggleReviewFlag(
    { ...TWO_SUM_ENTRY, problemSlug: 'upcoming-soon', problemTitle: 'Upcoming Soon' },
    storageArea,
    base - 1 * MS_PER_DAY
  );

  // Mastered item (should be excluded)
  await toggleReviewFlag(CF_ENTRY, storageArea, base - 60 * MS_PER_DAY);
  const cfKey = getReviewKey(CF_ENTRY);
  await markReviewed(cfKey, storageArea, base - 57 * MS_PER_DAY);
  await markReviewed(cfKey, storageArea, base - 50 * MS_PER_DAY);
  await markReviewed(cfKey, storageArea, base - 36 * MS_PER_DAY);
  await markReviewed(cfKey, storageArea, base - 6 * MS_PER_DAY);

  const itemsMap = await getReviewItems(storageArea);
  const dueFromMap = getDueReviews(itemsMap, base);
  const dueFromArray = getDueReviews(Object.values(itemsMap), base);

  assert.deepEqual(dueFromMap, dueFromArray);
  assert.deepEqual(
    dueFromMap.map((i) => i.problemSlug),
    ['overdue-problem', 'due-now', 'upcoming-soon']
  );

  assert.equal(dueFromMap[0].isDue, true);
  assert.equal(dueFromMap[0].daysUntilDue, -2);

  assert.equal(dueFromMap[1].isDue, true);
  assert.equal(dueFromMap[1].daysUntilDue, 0);

  assert.equal(dueFromMap[2].isDue, false);
  assert.equal(dueFromMap[2].daysUntilDue, 2);

  // Slightly overdue (6 hours past due) should be isDue=true and daysUntilDue=0 (no -0)
  const slightOverdue = getDueReviews([itemsMap['leetcode::due-now']], base + 6 * 60 * 60 * 1000);
  assert.equal(slightOverdue[0].isDue, true);
  assert.equal(Object.is(slightOverdue[0].daysUntilDue, 0), true);
});

test('getActivityLevel maps counts to 0..4 buckets accurately', () => {
  assert.equal(getActivityLevel(0), 0);
  assert.equal(getActivityLevel(-1), 0);
  assert.equal(getActivityLevel(1), 1);
  assert.equal(getActivityLevel(2), 2);
  assert.equal(getActivityLevel(3), 3);
  assert.equal(getActivityLevel(4), 3);
  assert.equal(getActivityLevel(5), 4);
  assert.equal(getActivityLevel(12), 4);
});

test('buildActivityHeatmap builds 84-day buckets, ignores failed/non-synced entries, and computes level buckets', () => {
  const now = Date.UTC(2026, 11, 30, 15, 0, 0); // 2026-12-30

  const makeEntry = (daysAgo, status = 'synced', extraMs = 0) => ({
    id: `entry-${daysAgo}-${extraMs}-${status}`,
    platform: 'LeetCode',
    problemId: '1',
    problemTitle: 'Two Sum',
    problemSlug: 'two-sum',
    problemUrl: 'https://leetcode.com/problems/two-sum/',
    difficulty: 'Easy',
    status,
    timestamp: now - daysAgo * MS_PER_DAY + extraMs,
  });

  const history = [
    // Today: 1 synced + 2 failed (should count as 1 -> level 1)
    makeEntry(0, 'synced', 1000),
    makeEntry(0, 'failed', 2000),
    makeEntry(0, 'pending', 3000),
    // 1 day ago: 2 synced -> level 2
    makeEntry(1, 'synced', 1000),
    makeEntry(1, 'synced', 2000),
    // 5 days ago: 4 synced -> level 3
    makeEntry(5, 'synced', 1000),
    makeEntry(5, 'synced', 2000),
    makeEntry(5, 'synced', 3000),
    makeEntry(5, 'synced', 4000),
    // 83 days ago (oldest bucket in 84-day window): 5 synced -> level 4
    makeEntry(83, 'synced', 1000),
    makeEntry(83, 'synced', 2000),
    makeEntry(83, 'synced', 3000),
    makeEntry(83, 'synced', 4000),
    makeEntry(83, 'synced', 5000),
    // 84 days ago (just outside 84-day window): should NOT be in totalInWindow/activeDays
    makeEntry(84, 'synced', 1000),
  ];

  const heatmap = buildActivityHeatmap(history, { weeks: 12, now });

  assert.equal(heatmap.days.length, 84);
  assert.equal(heatmap.days[0].date, toDateKey(now - 83 * MS_PER_DAY));
  assert.equal(heatmap.days[83].date, '2026-12-30');

  assert.equal(heatmap.days[0].count, 5);
  assert.equal(heatmap.days[0].level, 4);

  assert.equal(heatmap.days[83 - 5].count, 4);
  assert.equal(heatmap.days[83 - 5].level, 3);

  assert.equal(heatmap.days[83 - 1].count, 2);
  assert.equal(heatmap.days[83 - 1].level, 2);

  assert.equal(heatmap.days[83].count, 1);
  assert.equal(heatmap.days[83].level, 1);

  assert.equal(heatmap.days[40].count, 0);
  assert.equal(heatmap.days[40].level, 0);

  assert.equal(heatmap.totalInWindow, 1 + 2 + 4 + 5);
  assert.equal(heatmap.activeDays, 4);
  assert.equal(heatmap.currentStreak, 2);
  assert.equal(heatmap.longestStreak, 2); // 84 & 83 days ago also form a 2-day streak, same as today & yesterday
});

test('buildActivityHeatmap calculates streaks accurately for active today, active yesterday, broken streak, and empty history', () => {
  const now = Date.UTC(2026, 2, 10, 12, 0, 0); // 2026-03-10
  const syncedOn = (daysAgo) => ({
    status: 'synced',
    timestamp: now - daysAgo * MS_PER_DAY,
  });

  // 1. Empty history
  const empty = buildActivityHeatmap([], { now });
  assert.equal(empty.days.length, 84);
  assert.equal(empty.totalInWindow, 0);
  assert.equal(empty.activeDays, 0);
  assert.equal(empty.currentStreak, 0);
  assert.equal(empty.longestStreak, 0);

  // 2. Active today: 4-day current streak, earlier 6-day longest streak
  const activeToday = buildActivityHeatmap(
    [
      syncedOn(0),
      syncedOn(1),
      syncedOn(2),
      syncedOn(3),
      // gap at day 4
      syncedOn(10),
      syncedOn(11),
      syncedOn(12),
      syncedOn(13),
      syncedOn(14),
      syncedOn(15),
    ],
    { now }
  );
  assert.equal(activeToday.currentStreak, 4);
  assert.equal(activeToday.longestStreak, 6);

  // 3. Not active today, active yesterday: streak stays alive (3 days)
  const activeYesterday = buildActivityHeatmap(
    [syncedOn(1), syncedOn(2), syncedOn(3), syncedOn(3)],
    { now }
  );
  assert.equal(activeYesterday.currentStreak, 3);
  assert.equal(activeYesterday.longestStreak, 3);

  // 4. Broken streak: last active 2 days ago (had a 5-day run before that)
  const broken = buildActivityHeatmap(
    [syncedOn(2), syncedOn(3), syncedOn(4), syncedOn(5), syncedOn(6)],
    { now }
  );
  assert.equal(broken.currentStreak, 0);
  assert.equal(broken.longestStreak, 5);

  // 5. Failed entry today does not count as active today
  const failedToday = buildActivityHeatmap(
    [
      { status: 'failed', timestamp: now },
      syncedOn(2),
      syncedOn(3),
    ],
    { now }
  );
  assert.equal(failedToday.currentStreak, 0);
  assert.equal(failedToday.longestStreak, 2);
});

test('buildActivityHeatmap handles leap-year boundaries, custom weeks, and ignores future or invalid timestamps', () => {
  const now = Date.UTC(2024, 2, 1, 18, 0, 0); // 2024-03-01 (leap year)
  const history = [
    { status: 'synced', timestamp: Date.UTC(2024, 1, 28, 23, 30, 0) }, // 2024-02-28
    { status: 'synced', timestamp: Date.UTC(2024, 1, 29, 0, 15, 0) },  // 2024-02-29
    { status: 'synced', timestamp: Date.UTC(2024, 2, 1, 8, 0, 0) },    // 2024-03-01
    { status: 'synced', timestamp: Date.UTC(2024, 2, 2, 8, 0, 0) },    // future day -> ignored
    { status: 'synced', timestamp: 'not-a-date' },                     // invalid -> ignored
    null,
  ];

  const heatmap = buildActivityHeatmap(history, { weeks: 4, now });
  assert.equal(heatmap.days.length, 28);
  assert.equal(heatmap.days[25].date, '2024-02-28');
  assert.equal(heatmap.days[26].date, '2024-02-29');
  assert.equal(heatmap.days[27].date, '2024-03-01');
  assert.equal(heatmap.totalInWindow, 3);
  assert.equal(heatmap.activeDays, 3);
  assert.equal(heatmap.currentStreak, 3);
  assert.equal(heatmap.longestStreak, 3);
});

test('toggleReviewFlag cleanly re-flags a mastered item at stage 0 on first toggle', async () => {
  const storageArea = createMemoryStorage();
  const t0 = Date.UTC(2026, 9, 1, 10, 0, 0);
  const key = getReviewKey(TWO_SUM_ENTRY);

  await toggleReviewFlag(TWO_SUM_ENTRY, storageArea, t0);
  await markReviewed(key, storageArea, t0 + 3 * MS_PER_DAY);
  await markReviewed(key, storageArea, t0 + 10 * MS_PER_DAY);
  await markReviewed(key, storageArea, t0 + 24 * MS_PER_DAY);
  const mastered = await markReviewed(key, storageArea, t0 + 54 * MS_PER_DAY);
  assert.equal(mastered.item.mastered, true);

  // Toggling a mastered item should immediately re-flag it at stage 0 (not delete it)
  const tReflag = t0 + 60 * MS_PER_DAY;
  const reflagged = await toggleReviewFlag(TWO_SUM_ENTRY, storageArea, tReflag);
  assert.equal(reflagged.flagged, true);
  assert.equal(reflagged.item.stage, 0);
  assert.equal(reflagged.item.mastered, false);
  assert.equal(reflagged.item.reviewCount, 0);
  assert.equal(reflagged.item.nextReviewAt, tReflag + 3 * MS_PER_DAY);

  // Toggling again while active unflags and removes it
  const unflagged = await toggleReviewFlag(TWO_SUM_ENTRY, storageArea, tReflag + 1000);
  assert.equal(unflagged.flagged, false);
  assert.equal(unflagged.item, null);
  assert.deepEqual(await getReviewItems(storageArea), {});
});
