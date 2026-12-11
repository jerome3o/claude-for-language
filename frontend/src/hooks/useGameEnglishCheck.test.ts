import { describe, expect, it, beforeEach } from 'vitest';
import { findActivity, reduceActivity, startActivity, type ActivitySpec } from '@shared/call-activities';
import { CHINESE_ONLY_KEY, englishCheckWanted, loadChineseOnly, saveChineseOnly } from './useGameEnglishCheck';

const start = (chineseOnly: boolean) =>
  startActivity(findActivity('bill-dinner') as ActivitySpec, { sessionId: 's1', starter: 't', tutor: 't', present: ['t', 's'], names: {}, now: 1, chineseOnly });

describe('useGameEnglishCheck helpers', () => {
  beforeEach(() => localStorage.clear());

  it('the switch is ON by default and remembered per device', () => {
    expect(loadChineseOnly()).toBe(true);
    saveChineseOnly(false);
    expect(localStorage.getItem(CHINESE_ONLY_KEY)).toBe('off');
    expect(loadChineseOnly()).toBe(false);
    saveChineseOnly(true);
    expect(loadChineseOnly()).toBe(true);
  });

  it('listens only in a Chinese-only game that is still going, for someone who plays in it', () => {
    const on = start(true);
    expect(englishCheckWanted(on, 's')).toBe(true);
    expect(englishCheckWanted(on, 't')).toBe(true);
    expect(englishCheckWanted(on, 'stranger')).toBe(false);
    expect(englishCheckWanted(start(false), 's')).toBe(false);
    expect(englishCheckWanted(null, 's')).toBe(false);
    const done = reduceActivity(on, { type: 'finish' }, 't', 2)!;
    expect(englishCheckWanted(done, 's')).toBe(false);
  });
});
