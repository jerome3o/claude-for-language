import { describe, expect, it } from 'vitest';
import {
  instantChipLead, instantFixProblem, instantRoute, instantView, isQuietInstant, sentenceTone, sentenceToneChip, sentenceWordPill, isSentenceAttempt, parseInstantResult, readSentenceTask,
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
  it('clean: quiet — no chip, no buttons, no Coach; final only where allowed', () => {
    const v = instantView(instantRoute(clean))!;
    expect(v).toMatchObject({ quiet: true, chips: [], better: false, coach: null, final: false, label: '' });
    expect(instantView(instantRoute(clean), { allowFinal: true })!.final).toBe(true);
  });
  it('unsure but fully clear (meaning yes, understandable 4, no error): quiet too', () => {
    const r = instantRoute({ ...clean, p_better: 0.3 });
    expect(r.route).toBe('unsure');
    expect(isQuietInstant(r)).toBe(true);
    expect(instantView(r)).toMatchObject({ quiet: true, chips: [], better: false, coach: null, final: false });
  });
  it('unsure with something small: Mostly clear + the automatic better version + the Coach link', () => {
    for (const s of [{ ...clean, p_better: 0.3, errors: 'minor' as const }, { ...clean, p_better: 0.3, understandable: 3 as const }, { ...clean, meaning: 'partly' as const }]) {
      const v = instantView(instantRoute(s))!;
      expect(v.quiet).toBe(false);
      expect(v.chips).toEqual([{ id: 'mostly_clear', label: 'Mostly clear', tone: 'neutral' }]);
      expect(v).toMatchObject({ better: true, coach: 'link' });
    }
  });
  it('while Claude checks: a quiet read shows nothing; "Mostly clear · checking…" otherwise, never final', () => {
    const v = instantView(instantRoute(clean), { claudeChecking: true, allowFinal: true })!;
    expect(v).toMatchObject({ quiet: true, chips: [], final: false });
    const u = instantView(instantRoute({ ...clean, p_better: 0.3, understandable: 3 }), { claudeChecking: true })!;
    expect(u.chips[0].label).toBe('Mostly clear · checking…');
    expect(u).toMatchObject({ better: false, coach: null, quiet: false });
  });
  it('flagged: at most two flag chips, the automatic better version + the Coach link', () => {
    const v = instantView(instantRoute({ ...clean, meaning: 'no', understandable: 1, errors: 'serious', natural: 1 }))!;
    expect(v.chips.map((c) => c.id)).toEqual(['meaning_off', 'hard_to_follow']);
    expect(v).toMatchObject({ quiet: false, better: true, coach: 'link', final: false });
    expect(v.label).toBe('Doesn’t quite make sense, Hard to follow');
  });
  it('the first chip carries the better version: spinner while it is made, ✨ when ready; ≈ / ✓ / nothing otherwise', () => {
    expect(instantChipLead('flag', 'loading', true)).toBe('spinner');
    expect(instantChipLead('flag', 'ready', true)).toBe('✨');
    expect(instantChipLead('neutral', 'ready', true)).toBe('✨');
    expect(instantChipLead('flag', 'ready', false)).toBe('≈');
    expect(instantChipLead('flag', 'same', true)).toBe('≈');
    expect(instantChipLead('flag', 'failed', true)).toBe('≈');
    expect(instantChipLead('neutral', 'none', true)).toBe('');
    expect(instantChipLead('good', 'none', true)).toBe('✓');
  });
  it('null in, null out', () => {
    expect(instantView(null)).toBeNull();
    expect(isQuietInstant(null)).toBe(false);
  });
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
  it('task and fix problem', () => {
    expect(readSentenceTask('银行', 'bank')).toBe('Use 银行 (bank) in a sentence of your own.');
    expect(readSentenceTask('银行', ' ')).toBe('Use 银行 in a sentence of your own.');
    expect(instantFixProblem(instantRoute({ ...clean, errors: 'serious' }))).toBe('it has a grammar or word-choice error');
    expect(instantFixProblem(instantRoute(clean))).toBe('make it sound the way a native speaker would say it');
    expect(instantFixProblem(null)).toBe('');
  });
});

describe('sentenceTone (the word ✓, the sentence ✓ / ≈ / ✗)', () => {
  const tone = (s: InstantSignals | null, extra: { exampleMatch?: boolean; reading?: boolean } = {}) =>
    sentenceTone({ exampleMatch: !!extra.exampleMatch, result: s ? instantRoute(s) : null, reading: !!extra.reading });
  it('an example said: green without a read', () => {
    expect(tone(null, { exampleMatch: true })).toBe('right');
    expect(sentenceToneChip('right', true)).toBe('Matches the example');
  });
  it('a natural paraphrase (nothing wrong): green', () => {
    expect(tone(clean)).toBe('right');
    expect(tone({ ...clean, p_better: 0.3, natural: 3 })).toBe('right');
    expect(sentenceToneChip('right', false)).toBe('Good sentence');
  });
  it('方面: 学习方面他很聪明 for the picked 他在学习方面很聪明 — understandable, 在 dropped (a minor slip) → ≈', () => {
    // Representative instant read of that take (translate surface, the example as the model answer).
    expect(tone({ meaning: 'yes', p_meaning_yes: 0.85, understandable: 4, natural: 3, errors: 'minor', p_better: 0.4 })).toBe('close');
    // The same read without the slip would be green: a re-ordering alone is not a fault.
    expect(tone({ meaning: 'yes', p_meaning_yes: 0.9, understandable: 4, natural: 3, errors: 'none', p_better: 0.4 })).toBe('right');
  });
  it('understandable but not good Chinese → ≈ (soft flags, serious grammar, a changed meaning)', () => {
    expect(tone({ ...clean, natural: 2, p_better: 0.85 })).toBe('close');
    expect(tone({ ...clean, errors: 'serious' })).toBe('close');
    expect(tone({ ...clean, meaning: 'partly' })).toBe('close');
    expect(tone({ ...clean, understandable: 3, p_better: 0.3 })).toBe('close');
  });
  it('made no sense → ✗', () => {
    expect(tone({ ...clean, meaning: 'no' })).toBe('wrong');
    expect(tone({ ...clean, understandable: 2 })).toBe('wrong');
    expect(tone({ ...clean, understandable: 1, errors: 'serious', natural: 1, p_better: 0.97 })).toBe('wrong');
    expect(tone({ ...clean, target: 'missing' })).toBe('wrong');
  });
  it('never green before something said it is fine', () => {
    expect(tone(null, { reading: true })).toBe('checking');
    expect(tone(null)).toBe('unknown');
    expect(sentenceToneChip('unknown', false)).toBe('Used in a sentence');
    expect(sentenceWordPill(' 方面 ')).toBe('✓ 方面');
  });
});
