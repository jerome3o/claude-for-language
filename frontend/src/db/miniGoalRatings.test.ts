/**
 * 🎯 The mini goal's count rebuilt from the device's review events (docs/STUDY_SESSION.md "Mini goals";
 * `getMiniGoalRatingsToday`): cards FINISHED in the study day — each card rated today is replayed from its whole
 * history, so a rating carries the card's due after it. Again then Good finishes a card on the Good; a learning step
 * that stays today doesn't; yesterday's study day (before 4 am) doesn't; a refused event never counts.
 */
process.env.TZ = 'Europe/London';

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { db, getMiniGoalRatingsToday } from './database';
import { resetDayRolloverCacheForTests, studyDayNow, writeDayRolloverHour } from '../services/studyDay';
import { miniGoalFinishedCount, miniGoalFinishes } from '@shared/study/miniGoal';

const T = (iso: string) => Date.parse(iso);
const ev = (id: string, cardId: string, rating: number, iso: string, synced = 1) => ({ id, card_id: cardId, rating, reviewed_at: new Date(T(iso)).toISOString(), _synced: synced });

describe('getMiniGoalRatingsToday', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    resetDayRolloverCacheForTests();
    writeDayRolloverHour(4);
    await db.reviewEvents.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts the cards finished today, each once', async () => {
    vi.setSystemTime(T('2026-12-19T15:00:00Z'));
    await db.reviewEvents.bulkPut([
      // c1: reviewed weeks ago, Again this morning (back in a minute), Good after it (tomorrow): finished once.
      ev('o1', 'c1', 3, '2026-11-20T10:00:00Z'), ev('a1', 'c1', 0, '2026-12-19T10:00:00Z'), ev('a2', 'c1', 2, '2026-12-19T10:02:00Z'),
      // c2: a new card's first Good — back in 10 minutes: not finished.
      ev('b1', 'c2', 2, '2026-12-19T11:00:00Z'),
      // c3: Easy at 03:50 — the study day before.
      ev('y1', 'c3', 3, '2026-12-19T03:50:00Z'),
      // c4: Easy, but the server refused it.
      ev('r1', 'c4', 3, '2026-12-19T12:00:00Z', -1),
      // c5: Easy twice today: one card.
      ev('e1', 'c5', 3, '2026-12-19T12:30:00Z'), ev('e2', 'c5', 3, '2026-12-19T13:30:00Z'),
    ] as never);
    const day = studyDayNow();
    const ratings = await getMiniGoalRatingsToday(day);
    expect(ratings.map((r) => r.id).sort()).toEqual(['a1', 'a2', 'b1', 'e1', 'e2']);
    expect(Object.fromEntries(ratings.map((r) => [r.id, miniGoalFinishes(r, day)]))).toEqual({ a1: false, a2: true, b1: false, e1: true, e2: true });
    expect(miniGoalFinishedCount(ratings, day)).toBe(2);
  });

  it('nothing rated today: nothing', async () => {
    vi.setSystemTime(T('2026-12-19T15:00:00Z'));
    await db.reviewEvents.bulkPut([ev('y1', 'c3', 3, '2026-12-19T03:50:00Z')] as never);
    expect(await getMiniGoalRatingsToday()).toEqual([]);
  });
});
