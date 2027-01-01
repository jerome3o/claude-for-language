import { describe, it, expect } from 'vitest';
import { CONTRIVED_SENTENCE_FOCUSES, isContrivedSentence, naturalSentenceCount, naturalSentencesFirst } from './sentenceFocus';
import { listenContextRows, listenNaturalCount, needsSentenceTopUp } from './listenContext';

// Jerome, Nov 2026: "a few example sentences … are used to build a sentence with some related or similar sounding
// word … they make kind of contrived sentences."
const s = (key: string, focus: string | null = 'core') => ({ key, hanzi: `银行${key}`, focus });

describe('which sentences are contrived', () => {
  it('only the old forced focuses', () => {
    expect([...CONTRIVED_SENTENCE_FOCUSES]).toEqual(['shared_character', 'contrast']);
    expect(['shared_character', 'contrast'].map(isContrivedSentence)).toEqual([true, true]);
    expect(['core', 'collocation', 'complex', 'from_card', '', null, undefined, 'Contrast'].map(isContrivedSentence)).toEqual(
      [false, false, false, false, false, false, false, false],
    );
  });

  it('natural first, each group kept in order; counted apart', () => {
    const rows = [s('a'), s('b', 'contrast'), s('c', null), s('d', 'shared_character'), s('e', 'complex')];
    expect(naturalSentencesFirst(rows).map((r) => r.key)).toEqual(['a', 'c', 'e', 'b', 'd']);
    expect(naturalSentenceCount(rows)).toBe(3);
  });
});

describe('Listen in context', () => {
  it('lists the contrived rows last, flagged, and never counts them', () => {
    const rows = listenContextRows([
      { id: 'n-card', hanzi: '我去银行。', position: -1, is_card: 1 },
      { id: 'a', hanzi: '银行a', position: 0, focus: 'contrast' },
      { id: 'b', hanzi: '银行b', position: 1, focus: 'core' },
      { id: 'c', hanzi: '银行c', position: 2, focus: 'shared_character' },
      { id: 'd', hanzi: '银行d', position: 3 },
    ]);
    expect(rows.map((r) => [r.key, r.contrived])).toEqual([['n-card', false], ['b', false], ['d', false], ['a', true], ['c', true]]);
    expect(listenNaturalCount(rows)).toBe(3);
    expect(needsSentenceTopUp(listenNaturalCount(rows))).toBe(true);
  });
});
