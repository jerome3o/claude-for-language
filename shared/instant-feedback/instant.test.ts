import { describe, expect, it } from 'vitest';
import {
  instantFixProblem, instantRoute, instantView, isSentenceAttempt, parseInstantResult, readSentenceTask, sentenceTipShows,
  type InstantSignals,
} from './instant';

const clean: InstantSignals = { meaning: 'yes', p_meaning_yes: 0.95, understandable: 4, natural: 4, errors: 'none', p_better: 0.05 };

describe('instantRoute', () => {
  it('clean only on the no_flag gate with no flag', () => {
    expect(instantRoute(clean)).toMatchObject({ route: 'clean', flags: [] });
    expect(instantRoute({ ...clean, p_better: 0.2 }).route).toBe('unsure');
    expect(instantRoute({ ...clean, meaning: 'partly' }).route).toBe('unsure');
  });
  it('flags win over the clean gate, most important first', () => {
    const r = instantRoute({ ...clean, understandable: 2, errors: 'serious', natural: 2 });
    expect(r.route).toBe('flagged');
    expect(r.flags).toEqual(['hard_to_follow', 'something_off', 'more_natural']);
    expect(instantRoute({ ...clean, meaning: 'no' }).flags).toEqual(['meaning_off']);
    expect(instantRoute({ ...clean, p_better: 0.5 }).flags).toEqual(['more_natural']);
    expect(instantRoute({ ...clean, p_better: 0.49, natural: 3 }).route).toBe('unsure');
  });
  it('minor errors alone are not a flag', () => {
    expect(instantRoute({ ...clean, errors: 'minor', p_better: 0.3 }).route).toBe('unsure');
  });
});

describe('instantView', () => {
  it('clean: ✓ Natural, no buttons, a quiet link; final only where allowed', () => {
    const v = instantView(instantRoute(clean))!;
    expect(v.chips).toEqual([{ id: 'natural', label: 'Natural', tone: 'good' }]);
    expect(v).toMatchObject({ improve: false, coach: 'quiet', final: false });
    expect(instantView(instantRoute(clean), { allowFinal: true })!.final).toBe(true);
  });
  it('while Claude checks: "Clear · checking…", never final', () => {
    const v = instantView(instantRoute(clean), { claudeChecking: true, allowFinal: true })!;
    expect(v.chips[0]).toEqual({ id: 'clear', label: 'Clear · checking…', tone: 'neutral' });
    expect(v.final).toBe(false);
    const u = instantView(instantRoute({ ...clean, p_better: 0.3, understandable: 3 }), { claudeChecking: true })!;
    expect(u.chips[0].label).toBe('Mostly clear · checking…');
    expect(u).toMatchObject({ improve: false, coach: null });
  });
  it('flagged: at most two flag chips, Say it better + Coach', () => {
    const v = instantView(instantRoute({ ...clean, meaning: 'no', understandable: 1, errors: 'serious', natural: 1 }))!;
    expect(v.chips.map((c) => c.id)).toEqual(['meaning_off', 'hard_to_follow']);
    expect(v).toMatchObject({ improve: true, coach: 'button', final: false });
    expect(v.label).toBe('Doesn’t quite make sense, Hard to follow');
  });
  it('unsure without a check: Clear + both buttons', () => {
    const v = instantView(instantRoute({ ...clean, p_better: 0.3 }))!;
    expect(v.chips[0].label).toBe('Clear');
    expect(v).toMatchObject({ improve: true, coach: 'button' });
  });
  it('null in, null out', () => expect(instantView(null)).toBeNull());
});

describe('parseInstantResult', () => {
  it('re-derives the route and rejects bad shapes', () => {
    expect(parseInstantResult({ route: 'clean', signals: { ...clean, p_better: 0.9 } })!.route).toBe('flagged');
    expect(parseInstantResult({ signals: { ...clean, natural: 5 } })).toBeNull();
    expect(parseInstantResult(null)).toBeNull();
    expect(parseInstantResult({ signals: { ...clean, p_better: 3 } })!.signals.p_better).toBe(1);
  });
});

describe('isSentenceAttempt', () => {
  const c = { isMatch: false, containsExpected: true };
  it('a word said inside a sentence with ≥ 2 more characters', () => {
    expect(isSentenceAttempt({ cardType: 'hanzi_to_meaning', hanzi: '银行', transcript: '我去银行取钱', comparison: c })).toBe(true);
    expect(isSentenceAttempt({ cardType: 'hanzi_to_meaning', hanzi: '银行', transcript: '去银行', comparison: c })).toBe(false);
    expect(isSentenceAttempt({ cardType: 'hanzi_to_meaning', hanzi: '银行', transcript: '我去银行。', comparison: c })).toBe(true);
  });
  it('never a match, a miss, another card type or a sentence card', () => {
    expect(isSentenceAttempt({ cardType: 'hanzi_to_meaning', hanzi: '银行', transcript: '我去银行取钱', comparison: { isMatch: true, containsExpected: false } })).toBe(false);
    expect(isSentenceAttempt({ cardType: 'hanzi_to_meaning', hanzi: '银行', transcript: '我去商店买东西', comparison: { isMatch: false, containsExpected: false } })).toBe(false);
    expect(isSentenceAttempt({ cardType: 'meaning_to_hanzi', hanzi: '银行', transcript: '我去银行取钱', comparison: c })).toBe(false);
    expect(isSentenceAttempt({ cardType: 'hanzi_to_meaning', hanzi: '我去银行。', transcript: '昨天我去银行了', comparison: c })).toBe(false);
    expect(isSentenceAttempt({ cardType: 'hanzi_to_meaning', hanzi: '银行', transcript: '我去银行', comparison: null })).toBe(false);
  });
});

describe('the rest', () => {
  it('tip, task and fix problem', () => {
    expect(sentenceTipShows(0, false)).toBe(true);
    expect(sentenceTipShows(5, false)).toBe(false);
    expect(sentenceTipShows(0, true)).toBe(false);
    expect(readSentenceTask('银行', 'bank')).toBe('Use 银行 (bank) in a sentence of your own.');
    expect(readSentenceTask('银行', ' ')).toBe('Use 银行 in a sentence of your own.');
    expect(instantFixProblem(instantRoute({ ...clean, errors: 'serious' }))).toBe('it has a grammar or word-choice error');
    expect(instantFixProblem(instantRoute(clean))).toBe('make it sound the way a native speaker would say it');
    expect(instantFixProblem(null)).toBe('');
  });
});
