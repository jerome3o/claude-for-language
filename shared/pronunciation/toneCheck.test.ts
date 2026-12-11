import { describe, expect, it } from 'vitest';
import type { CharScore } from '../recordings/queue';
import {
  DEFAULT_TONE_CHECK,
  FUSSY_FINAL_SCORE,
  FUSSY_TONE_LINES,
  FUSSY_TONE_SCORE,
  NORMAL_CHAR_SCORE,
  fussyToneLine,
  judgeToneCheck,
  toneCheckBarFill,
  toneCheckCharA11y,
  toneCheckCharDetail,
  toneCheckPassMark,
  toneContextOf,
  pickToneCheckUpdate,
  toneCheckCharIssue,
  toneCheckedVerdict,
  toneCheckFits,
  toneCheckLabel,
  toneCheckModeOf,
  toneCheckOutcome,
  toneCheckReference,
  toneCheckSyllables,
  toneName,
} from './toneCheck';

const ok = (char: string, score: number, tone_suspect = false): CharScore => ({ char, score, error: 'None', ...(tone_suspect ? { tone_suspect } : {}) });

describe('the setting', () => {
  it('defaults to fussy and reads stored values', () => {
    expect(DEFAULT_TONE_CHECK).toBe('fussy');
    expect(toneCheckModeOf(null)).toBe('fussy');
    expect(toneCheckModeOf('normal')).toBe('normal');
    expect(toneCheckModeOf('off')).toBe('off');
    expect(toneCheckModeOf('strict')).toBe('fussy');
  });
  it('validates the PUT body', () => {
    expect(pickToneCheckUpdate({ tone_check: 'off' })).toEqual({ value: 'off', problems: [] });
    expect(pickToneCheckUpdate({ tone_check: null })).toEqual({ value: null, problems: [] });
    expect(pickToneCheckUpdate({}).problems.length).toBe(1);
    expect(pickToneCheckUpdate({ tone_check: 'loud' }).problems[0]).toMatch(/fussy, normal or off/);
  });
});

describe('the calibrated lines (Dec 2026: native p5 per tone × what follows, 200 clips)', () => {
  it('are the native 5th percentiles, never under Normal', () => {
    expect(FUSSY_TONE_LINES).toEqual({
      default: [80, 80, 82, 80],
      before_4th: [80, 87, 82, 80],
      before_neutral: [80, 80, 85, 80],
    });
    expect(FUSSY_FINAL_SCORE).toBe(76);
    expect(NORMAL_CHAR_SCORE).toBe(80);
    for (const lines of Object.values(FUSSY_TONE_LINES)) for (const l of lines) expect(l).toBeGreaterThanOrEqual(NORMAL_CHAR_SCORE);
    // tone (1–4) × the next tone: elsewhere / the end, a 4th, a neutral
    expect([1, 2, 3, 4].map((t) => fussyToneLine(t, null))).toEqual([80, 80, 82, 80]);
    expect([1, 2, 3, 4].map((t) => fussyToneLine(t, 1))).toEqual([80, 80, 82, 80]);
    expect([1, 2, 3, 4].map((t) => fussyToneLine(t, 4))).toEqual([80, 87, 82, 80]);
    expect([1, 2, 3, 4].map((t) => fussyToneLine(t, 5))).toEqual([80, 80, 85, 80]);
  });
  it('a native-like 4th tone at 81 now passes Fussy; a 2nd tone before a 4th at 85 still fails (its line is 87)', () => {
    // 睡觉 shuìjiào: 睡 a soft 81 with its final weakest (and weak) — failed the old uniform 85, passes the 80 line.
    const shui = { char: '睡', score: 81, error: 'None' as const, tone_suspect: true, initial_score: 92, final_score: 72, final_tone: 4 };
    expect(toneCheckCharIssue(shui, 'fussy', { tone: 4, nextTone: 4 })).toBeNull();
    const shuijiao = judgeToneCheck({ status: 'Success', char_scores: [shui, { char: '觉', score: 90, error: 'None', initial_score: 94, final_score: 88, final_tone: 4 }] }, 'fussy', ['shuì', 'jiào'])!;
    expect(shuijiao.pass).toBe(true);
    expect(shuijiao.chars[0]).toMatchObject({ char: '睡', issue: null, line: 80 });
    // 学校 xuéxiào: 学 (2nd) before a 4th at 85 with a weak final — under its 87 line.
    const xue = { char: '学', score: 85, error: 'None' as const, tone_suspect: true, initial_score: 94, final_score: 70, final_tone: 2 };
    const xuexiao = judgeToneCheck({ status: 'Success', char_scores: [xue, { char: '校', score: 92, error: 'None', initial_score: 93, final_score: 91, final_tone: 4 }] }, 'fussy', ['xué', 'xiào'])!;
    expect(xuexiao.pass).toBe(false);
    expect(xuexiao.chars[0]).toMatchObject({ char: '学', issue: 'tone', line: 87 });
    expect(judgeToneCheck({ status: 'Success', char_scores: [xue] }, 'normal', ['xué'])!.pass).toBe(true);
    // the same 学 elsewhere (before a 1st / at the end) has the 80 line
    expect(toneCheckCharIssue(xue, 'fussy', { tone: 2, nextTone: null })).toBeNull();
  });
  it('the final’s line is 76', () => {
    const xue = { char: '学', score: 84, error: 'None' as const, tone_suspect: true, initial_score: 94, final_score: 76, final_tone: 2 };
    expect(toneCheckCharIssue(xue, 'fussy', { tone: 2, nextTone: 4 })).toBeNull();
    expect(toneCheckCharIssue({ ...xue, final_score: 75.9 }, 'fussy', { tone: 2, nextTone: 4 })).toBe('tone');
  });
});

describe('one character', () => {
  it('fussy flags a tone-suspect syllable under its line (85 when the expected tone is unknown)', () => {
    expect(FUSSY_TONE_SCORE).toBe(85);
    expect(toneCheckCharIssue(ok('只', 82, true), 'fussy')).toBe('tone');
    expect(toneCheckCharIssue(ok('只', FUSSY_TONE_SCORE, true), 'fussy')).toBeNull();
    expect(toneCheckCharIssue(ok('只', 86, true), 'fussy')).toBeNull();
    // A weak-ish SOUND is not a tone: only the queue's line holds for it.
    expect(toneCheckCharIssue(ok('只', 82), 'fussy')).toBeNull();
    expect(toneCheckCharIssue(ok('只', 70), 'fussy')).toBe('sound');
  });
  it('fussy needs the final itself to be weak when Azure gave phonemes', () => {
    const soft = { ...ok('是', 82, true), initial_score: 90, final_score: 78 };
    expect(toneCheckCharIssue(soft, 'fussy')).toBeNull();
    const weak = { ...soft, final_score: FUSSY_FINAL_SCORE - 1 };
    expect(toneCheckCharIssue(weak, 'fussy')).toBe('tone');
  });
  it('a neutral tone is never a tone problem — only a sound / missed one under the Normal rule', () => {
    const de = { ...ok('的', 82, true), final_score: 60 };
    expect(toneCheckCharIssue(de, 'fussy', { tone: 5 })).toBeNull();
    expect(toneCheckCharIssue({ ...de, final_tone: 5 }, 'fussy')).toBeNull(); // Azure's own lexicon says neutral
    expect(toneCheckCharIssue({ ...de, score: 70 }, 'fussy', { tone: 5 })).toBe('sound');
    expect(toneCheckCharIssue({ ...de, score: 70 }, 'normal', { tone: 5 })).toBe('sound');
    expect(toneCheckCharIssue({ char: '的', score: 88, error: 'Mispronunciation', tone_suspect: true }, 'fussy', { tone: 5 })).toBe('sound');
    // the card's pinyin wins over Azure's lexicon
    expect(toneCheckCharIssue({ ...de, final_tone: 4 }, 'fussy', { tone: 5 })).toBeNull();
    expect(toneCheckCharIssue({ ...de, final_tone: 5 }, 'fussy', { tone: 2, nextTone: 4 })).toBe('tone'); // 82 under the 87 line
  });
  it('normal keeps the queue’s line (80) for both kinds', () => {
    expect(toneCheckCharIssue(ok('只', 82, true), 'normal')).toBeNull();
    expect(toneCheckCharIssue(ok('只', 72, true), 'normal')).toBe('tone');
    expect(toneCheckCharIssue(ok('只', 72), 'normal')).toBe('sound');
  });
  it('mispronounced, left out and extras', () => {
    expect(toneCheckCharIssue({ char: '是', score: 85, error: 'Mispronunciation' }, 'normal')).toBe('sound');
    expect(toneCheckCharIssue({ char: '是', score: 85, error: 'Mispronunciation', tone_suspect: true }, 'normal')).toBe('tone');
    expect(toneCheckCharIssue({ char: '是', score: null, error: 'Omission' }, 'fussy')).toBe('missing');
    expect(toneCheckCharIssue({ char: '的', score: 40, error: 'Insertion' }, 'fussy')).toBeNull();
    expect(toneCheckCharIssue(ok('只', 10, true), 'off')).toBeNull();
  });
  it('the lines and the pass mark', () => {
    expect(toneContextOf(4)).toBe('before_4th');
    expect(toneContextOf(5)).toBe('before_neutral');
    expect(toneContextOf(null)).toBe('default');
    expect(fussyToneLine(4, 4)).toBe(80);
    expect(fussyToneLine(null, null)).toBe(FUSSY_TONE_SCORE);
    expect(toneCheckPassMark('fussy', 4, 5)).toBe(80);
    expect(toneCheckPassMark('fussy', 2, 4)).toBe(87);
    expect(toneCheckPassMark('fussy', 5, null)).toBe(80);
    expect(toneCheckPassMark('normal', 4, 4)).toBe(80);
  });
});

/**
 * Jerome's take of 牛舍是牛睡觉的地方。 (Dec 2026), shaped like Azure's answer: said right, a run of 4th tones into a
 * neutral 的 scoring 80–88 with the finals weakest. #911's Fussy rule (tone-suspect under 90) failed 是 睡 觉 的.
 */
describe('牛舍是牛睡觉的地方 — a native-like run of 4th tones', () => {
  const syl = ['niú', 'shè', 'shì', 'niú', 'shuì', 'jiào', 'de', 'dì', 'fang'];
  const c = (char: string, score: number, initial: number, final: number, tone: number): CharScore => ({
    char, score, error: 'None', tone_suspect: final < initial && tone !== 5, initial_score: initial, final_score: final, final_tone: tone,
  });
  const take = {
    status: 'Success',
    char_scores: [
      c('牛', 94, 96, 93, 2), c('舍', 90, 95, 88, 4), c('是', 84, 93, 79, 4), c('牛', 93, 95, 92, 2),
      c('睡', 82, 92, 77, 4), c('觉', 85, 94, 80, 4), c('的', 80, 92, 72, 5), c('地', 88, 93, 85, 4), c('方', 86, 90, 84, 5),
    ],
  };
  it('passes Fussy', () => {
    const r = judgeToneCheck(take, 'fussy', syl)!;
    expect(r.chars.map((x) => x.issue)).toEqual(Array(9).fill(null));
    expect(r.pass).toBe(true);
    expect(r.chars[6]).toMatchObject({ char: '的', tone: 5, line: 80 });
    expect(r.chars[2]).toMatchObject({ char: '是', tone: 4, line: 80, initial_score: 93, final_score: 79 });
    expect(r.chars[5]).toMatchObject({ char: '觉', tone: 4, line: 80 }); // before the neutral 的
  });
  it('passes even without the card’s syllables (Azure’s lexicon marks 的 neutral)', () => {
    expect(judgeToneCheck(take, 'fussy')!.pass).toBe(true);
  });
  it('a clearly wrong tone (final ≈ 40) is still flagged', () => {
    const wrong = { ...take, char_scores: take.char_scores.map((x) => (x.char === '睡' ? c('睡', 64, 95, 40, 4) : x)) };
    const r = judgeToneCheck(wrong, 'fussy', syl)!;
    expect(r.pass).toBe(false);
    expect(r.chars.filter((x) => x.issue).map((x) => [x.char, x.issue])).toEqual([['睡', 'tone']]);
    expect(toneCheckLabel(r, syl)).toBe('Tones: 睡 may be off — should be shuì (4th)');
    expect(judgeToneCheck(wrong, 'normal', syl)!.pass).toBe(false);
  });
  it('a near miss: under the line with a weak final (the second 牛, a 2nd tone before 睡’s 4th: line 87)', () => {
    const near = { ...take, char_scores: take.char_scores.map((x, i) => (i === 3 ? c('牛', 85, 95, 70, 2) : x)) };
    const r = judgeToneCheck(near, 'fussy', syl)!;
    expect(r.chars[3]).toMatchObject({ char: '牛', issue: 'tone', line: 87 });
    expect(r.chars.filter((x) => x.issue).length).toBe(1);
    expect(judgeToneCheck(near, 'normal', syl)!.pass).toBe(true);
  });
  it('是 at 83 with a weak final — a near miss under the old 85 — now passes (its line is 80)', () => {
    const soft = { ...take, char_scores: take.char_scores.map((x) => (x.char === '是' ? c('是', 83, 95, 70, 4) : x)) };
    expect(judgeToneCheck(soft, 'fussy', syl)!.pass).toBe(true);
  });
});

describe('a take', () => {
  const zhiyou = { status: 'Success', char_scores: [ok('只', 84, true), ok('有', 97, true)] };
  it('fails fussy, passes normal', () => {
    const fussy = judgeToneCheck(zhiyou, 'fussy')!;
    expect(fussy.pass).toBe(false);
    expect(fussy.chars.map((c) => c.issue)).toEqual(['tone', null]);
    expect(judgeToneCheck(zhiyou, 'normal')!.pass).toBe(true);
  });
  it('is not checked when off, unrecognised or empty', () => {
    expect(judgeToneCheck(zhiyou, 'off')).toBeNull();
    expect(judgeToneCheck({ status: 'NoMatch', char_scores: [{ char: '只', score: null, error: 'Omission' }] }, 'fussy')).toBeNull();
    expect(judgeToneCheck({ status: 'Success', char_scores: [] }, 'fussy')).toBeNull();
    expect(judgeToneCheck(null, 'fussy')).toBeNull();
  });
  it('ignores extras said around the word', () => {
    const r = judgeToneCheck({ status: 'Success', char_scores: [{ char: '我', score: 30, error: 'Insertion' }, ok('好', 95, true)] }, 'fussy')!;
    expect(r.pass).toBe(true);
    expect(r.chars.map((c) => c.char)).toEqual(['好']);
  });
});

describe('the verdict', () => {
  const tone = { pass: false, chars: [{ char: '只', score: 60, issue: 'tone' as const }, { char: '有', score: 95, issue: null }] };
  const sound = { pass: false, chars: [{ char: '只', score: 60, issue: 'sound' as const }] };
  it('turns an accepted answer close (tones) or wrong (sound)', () => {
    expect(toneCheckedVerdict('exact', tone)).toBe('close');
    expect(toneCheckedVerdict('sound', tone)).toBe('close');
    expect(toneCheckedVerdict('contains', sound)).toBe('wrong');
  });
  it('leaves it alone when passed, not checked or already wrong', () => {
    expect(toneCheckedVerdict('exact', { pass: true, chars: [] })).toBe('exact');
    expect(toneCheckedVerdict('exact', null)).toBe('exact');
    expect(toneCheckedVerdict('wrong', tone)).toBe('wrong');
    expect(toneCheckedVerdict('close', sound)).toBe('close');
  });
  it('outcomes', () => {
    expect(toneCheckOutcome(null)).toBe('unchecked');
    expect(toneCheckOutcome({ pass: true, chars: [] })).toBe('pass');
    expect(toneCheckOutcome(tone)).toBe('tone');
    expect(toneCheckOutcome(sound)).toBe('sound');
  });
});

describe('which reference', () => {
  it('the picked example, else the word', () => {
    expect(toneCheckReference('银行', '我去银行取钱。')).toBe('我去银行取钱。');
    expect(toneCheckReference('银行', null)).toBe('银行');
  });
  it('an example check does not speak for the word said alone', () => {
    const ex = '我去银行取钱。';
    expect(toneCheckFits({ reference: ex, word: '银行', exampleHanzi: ex, verdict: 'contains', sentenceAttempt: true })).toBe(true);
    expect(toneCheckFits({ reference: ex, word: '银行', exampleHanzi: ex, verdict: 'exact', sentenceAttempt: false })).toBe(false);
    expect(toneCheckFits({ reference: ex, word: '银行', exampleHanzi: ex, verdict: 'wrong', sentenceAttempt: false })).toBe(true);
  });
  it('a word check does not speak for a sentence of his own', () => {
    expect(toneCheckFits({ reference: '银行', word: '银行', verdict: 'exact', sentenceAttempt: false })).toBe(true);
    expect(toneCheckFits({ reference: '银行', word: '银行', verdict: 'contains', sentenceAttempt: true })).toBe(false);
    expect(toneCheckFits({ reference: '银', word: '银行', verdict: 'exact', sentenceAttempt: false })).toBe(false);
  });
});

describe('the words', () => {
  it('syllables from the written pinyin, else the device', () => {
    expect(toneCheckSyllables('只有', 'zhǐyǒu')).toEqual(['zhǐ', 'yǒu']);
    expect(toneCheckSyllables('一个', 'yī gè')).toEqual(['yí', 'gè']);
    expect(toneCheckSyllables('银行', 'yin2 hang2', () => 'yín háng')).toEqual(['yín', 'háng']);
    expect(toneCheckSyllables('银行', null)).toEqual([null, null]);
  });
  it('tone names', () => {
    expect(['mā', 'má', 'mǎ', 'mà', 'ma'].map(toneName)).toEqual(['1st', '2nd', '3rd', '4th', 'neutral']);
  });
  it('the why', () => {
    const r = { pass: false, chars: [{ char: '只', score: 62, issue: 'tone' as const }, { char: '有', score: 97, issue: null }] };
    expect(toneCheckLabel(r, ['zhǐ', 'yǒu'])).toBe('Tones: 只 may be off — should be zhǐ (3rd)');
    expect(toneCheckLabel({ pass: true, chars: [] })).toBe('');
    const mixed = {
      pass: false,
      chars: [
        { char: '我', score: 50, issue: 'sound' as const },
        { char: '是', score: 70, issue: 'tone' as const },
        { char: '学', score: null, issue: 'missing' as const },
        { char: '生', score: 60, issue: 'tone' as const },
      ],
    };
    expect(toneCheckLabel(mixed, ['wǒ', 'shì', 'xué', 'shēng'])).toBe('Tones: 是 may be off — should be shì (4th) · Sound: 我 should be wǒ · Missed: 学 (xué) +1 more');
    expect(toneCheckLabel({ pass: false, chars: [{ char: '只', score: 60, issue: 'tone' }] }, [null])).toBe('Tones: 只 may be off');
    const two = { pass: false, chars: [{ char: '是', score: 70, issue: 'tone' as const }, { char: '睡', score: 70, issue: 'tone' as const }] };
    expect(toneCheckLabel(two, ['shì', 'shuì'])).toBe('Tones may be off: 是 shì (4th), 睡 shuì (4th)');
  });
  it('the bar, its label and the tap-for-numbers sheet', () => {
    const c = { char: '是', score: 82.4, issue: 'tone' as const, line: 85, tone: 4, initial_score: 93, final_score: 70.6 };
    expect(toneCheckBarFill(c)).toBe(82);
    expect(toneCheckBarFill({ score: null, issue: 'missing' })).toBe(0);
    expect(toneCheckBarFill({ score: 140, issue: null })).toBe(100);
    expect(toneCheckCharA11y(c)).toBe('是 82 of 100, needs 85 — the tone may be off');
    expect(toneCheckCharA11y({ char: '了', score: null, issue: 'missing' })).toBe('了 not heard');
    expect(toneCheckCharDetail(c, 'shì')).toEqual({
      char: '是',
      score: '82 of 100',
      needs: 'Needs 85',
      verdict: 'The tone may be off',
      parts: [
        { part: 'initial', label: 'the consonant', score: 93, weakest: false },
        { part: 'final', label: 'the vowel / tone part', score: 71, weakest: true },
      ],
      expected: 'Should be shì (4th)',
    });
    expect(toneCheckCharDetail({ char: '好', score: 95, issue: null }, null)).toMatchObject({ verdict: 'Sounded fine', parts: [], expected: null, needs: 'Needs 80' });
  });
});
