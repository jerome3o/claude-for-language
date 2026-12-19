import { describe, it, expect } from 'vitest';
import {
  isMiniGoalChoice,
  miniGoalA11y,
  miniGoalChipLabel,
  miniGoalChunk,
  miniGoalLabel,
  miniGoalLine,
  miniGoalProgress,
  miniGoalReached,
  miniGoalSettingLabel,
  miniGoalSummary,
  miniGoalTitle,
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

describe('the milestone card', () => {
  it('says what was done and what is left', () => {
    expect(miniGoalTitle(20)).toBe('🎯 20 done');
    expect(miniGoalLine(40, 20, 47)).toBe('2 chunks today · 47 left today');
    expect(miniGoalLine(20, 20, 1)).toBe('1 chunk today · 1 left today');
    expect(miniGoalLine(30, 10, 0)).toBe('3 chunks today · nothing left today');
  });
});
