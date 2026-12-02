import { describe, expect, it } from 'vitest';
import { instantRoute, type InstantSignals } from './instant';
import { spokenWordUse } from '../cards/answer';
import { sentenceInstantOk, sentenceInstantVerdict, sentenceInstantWhen, sentenceMakingScreen, sentenceSoftLine } from './sentenceMaking';

const clean: InstantSignals = { meaning: 'yes', p_meaning_yes: 0.95, understandable: 4, natural: 4, errors: 'none', p_better: 0.05, target: 'correct' };

describe('sentenceInstantOk', () => {
  it('a fully clean read with every target word correct → the instant ✓', () => {
    expect(sentenceInstantOk(instantRoute(clean), 2)).toBe(true);
  });
  it('natural must be 4 ("exactly what a native speaker would say"): natural 3 is only half a later ✓', () => {
    expect(sentenceInstantOk(instantRoute({ ...clean, natural: 3 }), 1)).toBe(false);
  });
  it('never without the target-word question saying correct (absent = an old cached read)', () => {
    for (const target of ['misused', 'missing'] as const) expect(sentenceInstantOk(instantRoute({ ...clean, target }), 2)).toBe(false);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { target: _t, ...noTarget } = clean;
    expect(sentenceInstantOk(instantRoute(noTarget), 2)).toBe(false);
  });
  it('clean must be clean on every question: no minor error, fully understandable', () => {
    expect(sentenceInstantOk(instantRoute({ ...clean, errors: 'minor' }), 2)).toBe(false);
    expect(sentenceInstantOk(instantRoute({ ...clean, understandable: 3 }), 2)).toBe(false);
    expect(sentenceInstantOk(instantRoute({ ...clean, p_better: 0.2 }), 2)).toBe(false);
    expect(sentenceInstantOk(instantRoute({ ...clean, meaning: 'partly' }), 2)).toBe(false);
    expect(sentenceInstantOk(instantRoute({ ...clean, natural: 2 }), 2)).toBe(false);
  });
  it('1–6 target words only (Jev is asked about six); no read → no ✓', () => {
    expect(sentenceInstantOk(instantRoute(clean), 0)).toBe(false);
    expect(sentenceInstantOk(instantRoute(clean), 6)).toBe(true);
    expect(sentenceInstantOk(instantRoute(clean), 7)).toBe(false);
    expect(sentenceInstantOk(null, 2)).toBe(false);
  });
});

describe('sentenceMakingScreen', () => {
  it("Claude's verdict wins; the instant ✓ only while Claude checks; else the self-check", () => {
    expect(sentenceMakingScreen('done', true)).toBe('claude');
    expect(sentenceMakingScreen('checking', true)).toBe('instant_ok');
    expect(sentenceMakingScreen('checking', false)).toBe('self_check');
    expect(sentenceMakingScreen('unavailable', true)).toBe('self_check');
    expect(sentenceMakingScreen('none', true)).toBe('self_check');
  });
  it('verdict / when words', () => {
    expect([true, false, null].map(sentenceInstantVerdict)).toEqual(['agreed', 'overturned', 'unchecked']);
    expect(sentenceInstantWhen(false, true)).toBe('on_screen');
    expect(sentenceInstantWhen(true, false)).toBe('after_continue');
    expect(sentenceInstantWhen(true, true)).toBe('after_finish');
  });
});

describe('sentenceSoftLine (an unsure read was invisible)', () => {
  it('quiet but P(better) in the upper unsure band, or natural 3 → a soft "might" while Claude checks', () => {
    expect(sentenceSoftLine(instantRoute({ ...clean, p_better: 0.4 }), 2)).toBe('A teacher might phrase it differently · checking…');
    expect(sentenceSoftLine(instantRoute({ ...clean, natural: 3 }), 2)).toBe('A teacher might phrase it differently · checking…');
  });
  it('nothing next to the clean gate, on the instant ✓, or on a read that already says something', () => {
    expect(sentenceSoftLine(instantRoute({ ...clean, p_better: 0.25 }), 2)).toBeNull();
    expect(sentenceSoftLine(instantRoute(clean), 2)).toBeNull();
    expect(sentenceSoftLine(instantRoute({ ...clean, p_better: 0.6 }), 2)).toBeNull(); // flagged: its own chip
    expect(sentenceSoftLine(instantRoute({ ...clean, p_better: 0.4, errors: 'minor' }), 2)).toBeNull(); // "Mostly clear"
    expect(sentenceSoftLine(null, 2)).toBeNull();
  });
});

describe('spokenWordUse (the word chips of a spoken sentence)', () => {
  // Jerome, Dec 2026: 住得 + 离 said, the recogniser wrote 住的里 — both chips went ✗ red.
  const said = '我想住的里我爸爸妈妈很近因为我很爱他们';
  it('住得离 heard as 住的里: both words used, with what was heard', () => {
    expect(spokenWordUse(said, '住得')).toEqual({ used: true, heard: '住的' });
    expect(spokenWordUse(said, '离')).toEqual({ used: true, heard: '里' });
  });
  it('as written → no note; a word not there at all → not used', () => {
    expect(spokenWordUse('我想住得离我爸爸妈妈很近', '离')).toEqual({ used: true, heard: null });
    expect(spokenWordUse(said, '希望')).toEqual({ used: false, heard: null });
    expect(spokenWordUse('', '离')).toEqual({ used: false, heard: null });
  });
});
