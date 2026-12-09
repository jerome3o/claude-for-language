import { describe, expect, it } from 'vitest';
import { instantRoute, type InstantSignals } from '../instant-feedback/instant';
import {
  practisedNaturally, saySentenceApplies, saySentenceAttempts, saySentenceHint, saySentenceOutcome, saySentenceTake,
  type SaySentenceTry,
} from './saySentence';

const CLEAN: InstantSignals = { meaning: 'yes', p_meaning_yes: 0.96, understandable: 4, natural: 4, errors: 'none', p_better: 0.06 };

describe('saySentenceApplies', () => {
  it('is the listening card of a word only', () => {
    expect(saySentenceApplies('audio_to_hanzi', '银行')).toBe(true);
    expect(saySentenceApplies('audio_to_hanzi', '图书馆')).toBe(true);
    expect(saySentenceApplies('audio_to_hanzi', '我去银行。')).toBe(false);
    expect(saySentenceApplies('audio_to_hanzi', '我们一起去银行')).toBe(false);
    expect(saySentenceApplies('meaning_to_hanzi', '银行')).toBe(false);
    expect(saySentenceApplies('hanzi_to_meaning', '银行')).toBe(false);
    expect(saySentenceApplies('audio_to_hanzi', '')).toBe(false);
  });
});

describe('saySentenceTake', () => {
  const take = (transcript: string, word = '银行', pinyin = 'yínháng') => saySentenceTake({ word, pinyin, transcript });
  it('a sentence that holds the word', () => {
    expect(take('我每天都去银行。')).toEqual({ kind: 'sentence', verdict: 'contains' });
    expect(take('我去银行')).toEqual({ kind: 'sentence', verdict: 'contains' });
  });
  it('by sound too (a homophone in a sentence)', () => {
    expect(take('我想去游泳池', '游泳', 'yóuyǒng').kind).toBe('sentence');
    expect(take('我想去油泳池', '游泳', 'yóuyǒng').kind).toBe('sentence');
  });
  it('the word alone, or barely more, is the word path (its pronunciation checked) — right or not', () => {
    expect(take('银行')).toEqual({ kind: 'word', verdict: 'exact' });
    expect(take('银行。').kind).toBe('word');
    expect(take('去银行').kind).toBe('word');
    expect(take('银杭')).toEqual({ kind: 'word', verdict: 'sound' });
    expect(take('音航').kind).toBe('word');
    expect(take('音航').verdict).not.toBe('exact');
    expect(take('很好吧')).toMatchObject({ kind: 'word', verdict: 'wrong' });
  });
  it('no word: a longer take without it', () => {
    expect(take('我去商店买东西').kind).toBe('no_word');
    expect(take('我想买东西').kind).toBe('no_word');
    expect(take('').kind).toBe('no_word');
    expect(take('   ').kind).toBe('no_word');
  });
  it('the hint line', () => {
    expect(saySentenceHint('no_word', '银行')).toBe('Doesn’t use 银行 yet');
    expect(saySentenceHint('no_word', ' 银行 ')).toBe('Doesn’t use 银行 yet');
    expect(saySentenceHint('word', '银行')).toBeNull();
    expect(saySentenceHint('sentence', '银行')).toBeNull();
  });
});

describe('saySentenceOutcome', () => {
  it('no word → no_word, whatever the read', () => {
    expect(saySentenceOutcome({ kind: 'no_word', verdict: 'wrong', exampleMatch: false, read: { status: 'loading' } })).toBe('no_word');
  });
  it('the word alone → its spoken verdict, no read', () => {
    expect(saySentenceOutcome({ kind: 'word', verdict: 'exact', exampleMatch: false, read: { status: 'idle' } })).toBe('word_right');
    expect(saySentenceOutcome({ kind: 'word', verdict: 'sound', exampleMatch: false, read: { status: 'idle' } })).toBe('word_right');
    expect(saySentenceOutcome({ kind: 'word', verdict: 'close', exampleMatch: false, read: { status: 'idle' } })).toBe('word_close');
    expect(saySentenceOutcome({ kind: 'word', verdict: 'wrong', exampleMatch: false, read: { status: 'idle' } })).toBe('word_wrong');
  });
  it('one of the note\'s examples said → clean without a read', () => {
    expect(saySentenceOutcome({ kind: 'sentence', verdict: 'contains', exampleMatch: true, read: { status: 'idle' } })).toBe('clean');
  });
  it('waits for the read, then takes its route (a router, never a grade)', () => {
    expect(saySentenceOutcome({ kind: 'sentence', verdict: 'contains', exampleMatch: false, read: { status: 'loading' } })).toBeNull();
    expect(saySentenceOutcome({ kind: 'sentence', verdict: 'contains', exampleMatch: false, read: { status: 'done', result: instantRoute(CLEAN) } })).toBe('clean');
    expect(saySentenceOutcome({ kind: 'sentence', verdict: 'contains', exampleMatch: false, read: { status: 'done', result: instantRoute({ ...CLEAN, natural: 2, p_better: 0.85 }) } })).toBe('flagged');
    expect(saySentenceOutcome({ kind: 'sentence', verdict: 'contains', exampleMatch: false, read: { status: 'done', result: instantRoute({ ...CLEAN, p_better: 0.3 }) } })).toBe('unsure');
  });
  it('no read to be had → failed', () => {
    expect(saySentenceOutcome({ kind: 'sentence', verdict: 'contains', exampleMatch: false, read: { status: 'none' } })).toBe('failed');
    expect(saySentenceOutcome({ kind: 'sentence', verdict: 'contains', exampleMatch: false, read: { status: 'done', result: null } })).toBe('failed');
  });
});

describe('practisedNaturally (for a later "lock Easy")', () => {
  const tries: SaySentenceTry[] = [
    { cardId: 'a', outcome: 'flagged' },
    { cardId: 'b', outcome: 'no_word' },
    { cardId: 'a', outcome: 'clean' },
    { cardId: 'c', outcome: 'unsure' },
  ];
  it('a clean sentence on this card', () => {
    expect(practisedNaturally(tries, 'a')).toBe(true);
    expect(practisedNaturally(tries, 'b')).toBe(false);
    expect(practisedNaturally(tries, 'c')).toBe(false);
    expect(practisedNaturally([], 'a')).toBe(false);
  });
  it('counts the takes per card', () => {
    expect(saySentenceAttempts(tries, 'a')).toBe(2);
    expect(saySentenceAttempts(tries, 'z')).toBe(0);
  });
});
