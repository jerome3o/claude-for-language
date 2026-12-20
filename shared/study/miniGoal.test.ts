import { describe, it, expect } from 'vitest';
import { withForgetEvents, type ReviewEvent } from '../scheduler/compute-state';
import type { StudyDay } from './studyDay';
import {
  isMiniGoalChoice,
  miniGoalBanner,
  miniGoalBannerA11y,
  miniGoalFinishedCount,
  miniGoalFinishes,
  miniGoalRatingsFromHistory,
  miniGoalWithRating,
  miniGoalWithoutRating,
  type MiniGoalRating,
  miniGoalA11y,
  miniGoalChipLabel,
  miniGoalChunk,
  miniGoalLabel,
  miniGoalProgress,
  miniGoalReached,
  miniGoalSettingLabel,
  miniGoalSummary,
  MINI_GOAL_DEFAULT,
  MINI_GOAL_OFF,
} from './miniGoal';

describe('mini goal setting', () => {
  it('accepts Off, 10, 20 and 30 only', () => {
    for (const v of [0, 10, 20, 30]) expect(isMiniGoalChoice(v)).toBe(true);
    for (const v of [5, 15, 25, 40, -10, 20.5, '20', null, undefined, NaN]) expect(isMiniGoalChoice(v)).toBe(false);
  });

  it('NULL or anything unknown is the default (20); Off stays Off', () => {
    expect(miniGoalChunk(null)).toBe(MINI_GOAL_DEFAULT);
    expect(miniGoalChunk(undefined)).toBe(20);
    expect(miniGoalChunk(15)).toBe(20);
    expect(miniGoalChunk(0)).toBe(MINI_GOAL_OFF);
    expect(miniGoalChunk(30)).toBe(30);
  });

  it('labels its chips and says what it does', () => {
    expect(miniGoalChipLabel(0)).toBe('Off');
    expect(miniGoalChipLabel(20)).toBe('20');
    expect(miniGoalSettingLabel(10)).toBe('Every 10 cards');
    expect(miniGoalSummary(0)).toMatch(/No mini goals/);
    expect(miniGoalSummary(20)).toMatch(/every 20 cards/);
  });
});

describe('miniGoalProgress', () => {
  it('is null when Off', () => {
    expect(miniGoalProgress(13, 0)).toBeNull();
  });

  it('counts within the current chunk across the day', () => {
    expect(miniGoalProgress(0, 20)).toEqual({ done: 0, of: 20, chunks: 0, next: 20 });
    expect(miniGoalProgress(13, 20)).toEqual({ done: 13, of: 20, chunks: 0, next: 20 });
    expect(miniGoalProgress(20, 20)).toEqual({ done: 0, of: 20, chunks: 1, next: 40 });
    expect(miniGoalProgress(47, 20)).toEqual({ done: 7, of: 20, chunks: 2, next: 60 });
    expect(miniGoalProgress(47, 10)).toEqual({ done: 7, of: 10, chunks: 4, next: 50 });
  });

  it('never goes negative', () => {
    expect(miniGoalProgress(-3, 20)).toEqual({ done: 0, of: 20, chunks: 0, next: 20 });
    expect(miniGoalProgress(NaN, 20)).toEqual({ done: 0, of: 20, chunks: 0, next: 20 });
  });

  it('labels "7 / 20" and reads it aloud', () => {
    const p = miniGoalProgress(47, 20)!;
    expect(miniGoalLabel(p)).toBe('7 / 20');
    expect(miniGoalA11y(p)).toBe('Mini goal: 7 of 20 cards');
  });
});

describe('miniGoalReached', () => {
  const day = '2026-12-19';

  it('fires when a rating reaches a multiple of the chunk', () => {
    expect(miniGoalReached(19, 20, 20, null, day)).toBe(20);
    expect(miniGoalReached(39, 40, 20, null, day)).toBe(40);
    expect(miniGoalReached(9, 10, 10, null, day)).toBe(10);
  });

  it('not in between, not on Off, not without a rating', () => {
    expect(miniGoalReached(12, 13, 20, null, day)).toBeNull();
    expect(miniGoalReached(20, 21, 20, null, day)).toBeNull();
    expect(miniGoalReached(19, 20, 0, null, day)).toBeNull();
    expect(miniGoalReached(20, 20, 20, null, day)).toBeNull();
    expect(miniGoalReached(20, 19, 20, null, day)).toBeNull();
    expect(miniGoalReached(0, 0, 20, null, day)).toBeNull();
  });

  it('a jump past a milestone (a sync brought reviews in) still reaches it', () => {
    expect(miniGoalReached(18, 22, 20, null, day)).toBe(20);
  });

  it('13 today, leave and come back: the next milestone is still 20', () => {
    // The count is the study day's, so it resumes at 13: 7 more reach 20 (never 13 + 20 = 33).
    let count = 13;
    let reached: number | null = null;
    for (let i = 0; i < 7; i++) {
      reached = miniGoalReached(count, count + 1, 20, null, day);
      count++;
      if (i < 6) expect(reached).toBeNull();
    }
    expect(reached).toBe(20);
  });

  it('each milestone once a study day: Undo and the same rating do not celebrate it twice', () => {
    const mark = { day, reached: 20 };
    expect(miniGoalReached(19, 20, 20, mark, day)).toBeNull();
    expect(miniGoalReached(39, 40, 20, mark, day)).toBe(40);
    // Yesterday's mark doesn't count today.
    expect(miniGoalReached(19, 20, 20, { day: '2026-12-18', reached: 40 }, day)).toBe(20);
  });

  it('a changed chunk mid-day uses the new multiples', () => {
    expect(miniGoalReached(29, 30, 30, { day, reached: 20 }, day)).toBe(30);
    expect(miniGoalReached(29, 30, 10, { day, reached: 20 }, day)).toBe(30);
    expect(miniGoalReached(19, 20, 10, { day, reached: 30 }, day)).toBeNull();
  });
});

describe('the milestone banner', () => {
  it('says how many are done and what is left', () => {
    expect(miniGoalBanner(20, 47)).toBe('🎯 20 done · 47 left today');
    expect(miniGoalBanner(40, 1)).toBe('🎯 40 done · 1 left today');
    expect(miniGoalBanner(30, 0)).toBe('🎯 30 done · nothing left today');
    expect(miniGoalBanner(20, -2)).toBe('🎯 20 done · nothing left today');
    expect(miniGoalBannerA11y(20, 47)).toBe('Mini goal reached: 20 cards finished today. 47 left today.');
  });
});

describe('cards finished for the day', () => {
  // The study day of 19 Dec with a 4 am rollover (UTC for the test).
  const day: StudyDay = { key: '2026-12-19', startMs: Date.parse('2026-12-19T04:00:00Z'), endMs: Date.parse('2026-12-20T04:00:00Z') };
  const MIN = 60_000;
  const at = (hhmm: string, date = '2026-12-19') => `${date}T${hhmm}:00.000Z`;
  const ev = (id: string, card: string, rating: 0 | 1 | 2 | 3, when: string): ReviewEvent => ({ id, card_id: card, rating, reviewed_at: when });
  const count = (events: ReviewEvent[]) => miniGoalFinishedCount(byCard(events).flatMap((h) => miniGoalRatingsFromHistory(h, day)), day);
  function byCard(events: ReviewEvent[]): ReviewEvent[][] {
    const m = new Map<string, ReviewEvent[]>();
    for (const e of events) m.set(e.card_id, [...(m.get(e.card_id) ?? []), e]);
    return [...m.values()].map((l) => l.sort((a, b) => a.reviewed_at.localeCompare(b.reviewed_at)));
  }

  it('Easy on a new card finishes it (due in days); Good on a new card does not yet (back in 10 minutes)', () => {
    expect(count([ev('a', 'c1', 3, at('10:00'))])).toBe(1);
    expect(count([ev('a', 'c1', 2, at('10:00'))])).toBe(0);
  });

  it('Again then Good: only the Good that sends it to tomorrow counts', () => {
    const again = [ev('a', 'c1', 0, at('10:00'))];
    expect(count(again)).toBe(0);
    expect(count([...again, ev('b', 'c1', 2, at('10:02'))])).toBe(1);
  });

  it('learning steps that stay today do not count; the step that leaves today does', () => {
    const steps = [ev('a', 'c1', 1, at('10:00')), ev('b', 'c1', 1, at('10:07'))];
    expect(count(steps)).toBe(0);
    expect(count([...steps, ev('c', 'c1', 2, at('10:14'))])).toBe(1);
  });

  it('a card counts once a day however often it is rated', () => {
    const events = [ev('a', 'c1', 3, at('10:00')), ev('b', 'c1', 3, at('11:00')), ev('c', 'c1', 0, at('12:00')), ev('d', 'c1', 2, at('12:05'))];
    expect(count(events)).toBe(1);
    expect(count([...events, ev('e', 'c2', 3, at('13:00'))])).toBe(2);
  });

  it('Undo of the finishing rating takes it back off', () => {
    const r = (id: string, card: string, due: number | null, when = Date.parse(at('10:00'))): MiniGoalRating => ({ id, card_id: card, reviewed_at_ms: when, due_ms: due });
    const tomorrow = Date.parse(at('10:00', '2026-12-21'));
    let list: MiniGoalRating[] = [];
    list = miniGoalWithRating(list, r('a', 'c1', Date.parse(at('10:01'))), day);
    expect(miniGoalFinishedCount(list, day)).toBe(0);
    list = miniGoalWithRating(list, r('b', 'c1', tomorrow, Date.parse(at('10:02'))), day);
    expect(miniGoalFinishedCount(list, day)).toBe(1);
    list = miniGoalWithoutRating(list, 'b');
    expect(miniGoalFinishedCount(list, day)).toBe(0);
    // A rating from yesterday's study day drops out of the session's list.
    list = miniGoalWithRating([r('y', 'c9', tomorrow, Date.parse(at('03:00')))], r('c', 'c2', tomorrow), day);
    expect(list.map((x) => x.id)).toEqual(['c']);
  });

  it('a card reviewed on both sides of the rollover counts on the day it was finished', () => {
    // 03:50 is still 18 Dec's study day: its Easy finished the card then, not today.
    expect(count([ev('a', 'c1', 3, at('03:50'))])).toBe(0);
    // Again at 03:50 (yesterday), Good at 04:10 (today): today's rating finishes it.
    expect(count([ev('a', 'c1', 0, at('03:50')), ev('b', 'c1', 2, at('04:10'))])).toBe(1);
    // Today's last minutes: due an hour or less on is still "due today" (the queue's cutoff), a day on is not.
    expect(miniGoalFinishes({ reviewed_at_ms: Date.parse(at('03:30', '2026-12-20')) - 1, due_ms: Date.parse(at('04:20', '2026-12-20')) }, day)).toBe(false);
    expect(miniGoalFinishes({ reviewed_at_ms: Date.parse(at('03:50', '2026-12-20')), due_ms: Date.parse(at('03:50', '2026-12-21')) }, day)).toBe(true);
    // Not within the day at all.
    expect(miniGoalFinishes({ reviewed_at_ms: day.endMs, due_ms: day.endMs + 2 * 24 * 60 * MIN }, day)).toBe(false);
  });

  it('a forget restarts the replay and is no rating itself', () => {
    const events = withForgetEvents([ev('a', 'c1', 3, at('10:00'))], [{ id: 'f', card_id: 'c1', forgotten_at: at('11:00') }]);
    const ratings = miniGoalRatingsFromHistory(events, day);
    expect(ratings.map((r) => r.id)).toEqual(['a']);
    expect(miniGoalFinishedCount(ratings, day)).toBe(1);
    // Forgotten, then Good: back in 10 minutes, so that rating finishes nothing.
    const after = [...events, ev('b', 'c1', 2, at('11:05'))];
    expect(miniGoalRatingsFromHistory(after, day).map((r) => miniGoalFinishes(r, day))).toEqual([true, false]);
  });
});
