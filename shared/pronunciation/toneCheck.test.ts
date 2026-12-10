import { describe, expect, it } from 'vitest';
import type { CharScore } from '../recordings/queue';
import {
  DEFAULT_TONE_CHECK,
  FUSSY_TONE_SCORE,
  judgeToneCheck,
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

describe('one character', () => {
  it('fussy flags a tone a native would not make (under 90)', () => {
    expect(toneCheckCharIssue(ok('只', 86, true), 'fussy')).toBe('tone');
    expect(toneCheckCharIssue(ok('只', FUSSY_TONE_SCORE, true), 'fussy')).toBeNull();
    // A weak-ish SOUND is not a tone: only the queue's line holds for it.
    expect(toneCheckCharIssue(ok('只', 86), 'fussy')).toBeNull();
    expect(toneCheckCharIssue(ok('只', 70), 'fussy')).toBe('sound');
  });
  it('normal keeps the queue’s line (80) for both kinds', () => {
    expect(toneCheckCharIssue(ok('只', 86, true), 'normal')).toBeNull();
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
    expect(toneCheckLabel(r, ['zhǐ', 'yǒu'])).toBe('Tones: 只 should be zhǐ (3rd)');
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
    expect(toneCheckLabel(mixed, ['wǒ', 'shì', 'xué', 'shēng'])).toBe('Tones: 是 should be shì (4th) · Sound: 我 should be wǒ · Missed: 学 (xué) +1 more');
    expect(toneCheckLabel({ pass: false, chars: [{ char: '只', score: 60, issue: 'tone' }] }, [null])).toBe('Tones: 只 was off');
  });
});
