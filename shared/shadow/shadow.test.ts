import { describe, expect, it } from 'vitest';
import {
  shadowAfterTake,
  shadowGood,
  shadowHandsFreeDefault,
  shadowHanCount,
  shadowPrompt,
  shadowRecord,
  shadowScore,
  shadowScoreBucket,
  shadowScoreLine,
  shadowShouldStop,
  shadowSummary,
  shadowSummaryLine,
  shadowTake,
  shadowTakeLimitMs,
  shadowTextShown,
} from './index';

const LINE = '这个周末你一般做什么？';

describe('shadowScore / shadowTake', () => {
  it('an accepted take is 100, nothing said is 0', () => {
    expect(shadowScore(LINE, LINE, true)).toBe(100);
    expect(shadowScore(LINE, '', false)).toBe(0);
    expect(shadowTake(LINE, LINE)).toMatchObject({ accepted: true, score: 100, state: 'match' });
  });

  it('counts the characters of the line he said right; left-out characters are missed', () => {
    const t = shadowTake('这个周末你做什么', LINE);
    expect(t.accepted).toBe(false);
    expect(t.score).toBeGreaterThan(60);
    expect(t.score).toBeLessThan(100);
    const half = shadowTake('这个周末', LINE);
    expect(half.score).toBeLessThan(t.score);
  });

  it('a homophone counts as right (sound)', () => {
    expect(shadowScore('他在银行工作', '他在银杭工作', false)).toBe(100);
  });
});

describe('good takes, records, summary', () => {
  it('good = accepted or ≥ 85', () => {
    expect(shadowGood({ accepted: true, score: 0 })).toBe(true);
    expect(shadowGood({ accepted: false, score: 85 })).toBe(true);
    expect(shadowGood({ accepted: false, score: 84 })).toBe(false);
  });

  it('keeps the best score, the tries and whether it was ever good', () => {
    let r = shadowRecord(null, { accepted: false, score: 40 });
    expect(r).toEqual({ latest: 40, best: 40, tries: 1, good: false });
    r = shadowRecord(r, { accepted: true, score: 100 });
    r = shadowRecord(r, { accepted: false, score: 20 });
    expect(r).toEqual({ latest: 20, best: 100, tries: 3, good: true });
  });

  it('summarises best scores per line', () => {
    const s = shadowSummary({ 0: { latest: 50, best: 100, tries: 2, good: true }, 3: { latest: 61, best: 61, tries: 1, good: false } });
    expect(s).toEqual({ tried: 2, average: 81, good: 1, takes: 3 });
    expect(shadowSummaryLine(s)).toBe('2 lines · average 81% · 1 well said');
    expect(shadowSummaryLine(shadowSummary({}))).toBe('No lines tried yet');
    expect(shadowSummary(new Map([[1, { latest: 10, best: 10, tries: 1, good: false }]])).tried).toBe(1);
  });

  it('score lines and buckets', () => {
    expect(shadowScoreLine(100, true)).toBe('✓ 100% — well said');
    expect(shadowScoreLine(82, false)).toBe('≈ 82% of the line right');
    expect(shadowScoreLine(40, false)).toBe('✕ 40% of the line right');
    expect(shadowScoreBucket(87)).toBe(80);
    expect(shadowScoreBucket(100)).toBe(100);
    expect(shadowScoreBucket(-3)).toBe(0);
  });
});

describe('hands-free stop', () => {
  const base = { target: LINE, lineMs: 3000 };
  it('limit = 2 × line + 3 s within 5–25 s', () => {
    expect(shadowTakeLimitMs(3000)).toBe(9000);
    expect(shadowTakeLimitMs(0)).toBe(5000);
    expect(shadowTakeLimitMs(60_000)).toBe(25_000);
    expect(shadowTakeLimitMs(Number.NaN)).toBe(5000);
  });
  it('stops at the limit, after 7 s of nothing, when most of the line is in and quiet, or after a long quiet', () => {
    expect(shadowShouldStop({ ...base, elapsedMs: 9000, quietMs: 0, heard: '这个' })).toBe(true);
    expect(shadowShouldStop({ ...base, elapsedMs: 6900, quietMs: 6900, heard: '' })).toBe(false);
    expect(shadowShouldStop({ ...base, elapsedMs: 7000, quietMs: 7000, heard: '' })).toBe(true);
    expect(shadowShouldStop({ ...base, elapsedMs: 4000, quietMs: 1200, heard: '这个周末你做什' })).toBe(true);
    expect(shadowShouldStop({ ...base, elapsedMs: 4000, quietMs: 1200, heard: '这个' })).toBe(false);
    expect(shadowShouldStop({ ...base, elapsedMs: 5000, quietMs: 2500, heard: '这个' })).toBe(true);
  });
  it('counts Han characters only', () => {
    expect(shadowHanCount('你好, OK！')).toBe(2);
  });
});

describe('after a take, text, defaults, prompts', () => {
  it('goes on only after a good take with Auto-advance', () => {
    expect(shadowAfterTake(0, 3, true, true)).toBe('next');
    expect(shadowAfterTake(2, 3, true, true)).toBe('done');
    expect(shadowAfterTake(0, 3, false, true)).toBe('stay');
    expect(shadowAfterTake(0, 3, true, false)).toBe('stay');
  });
  it('listen first hides the Chinese until he had a go', () => {
    expect(shadowTextShown(true, false)).toBe(false);
    expect(shadowTextShown(true, true)).toBe(true);
    expect(shadowTextShown(false, false)).toBe(true);
  });
  it('hands-free except on iOS', () => {
    expect(shadowHandsFreeDefault('ios')).toBe(false);
    expect(shadowHandsFreeDefault('android')).toBe(true);
  });
  it('prompts', () => {
    expect(shadowPrompt('ready', true)).toBe('Your turn — say it');
    expect(shadowPrompt('ready', false)).toContain('tap 🎤');
  });
});
