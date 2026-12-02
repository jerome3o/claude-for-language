import { describe, expect, it } from 'vitest';
import {
  listenAutoplay,
  listenAutoplayReal,
  listenTtsCount,
  listenContextProps,
  listenContextRows,
  listenRowLabel,
  listenRowState,
  moreSentencesCount,
  needsSentenceTopUp,
  topUpCount,
  wordTapAction,
} from './listenContext';

const set = [
  { id: 's2', hanzi: '我去银行取钱。', translation: 'I go to the bank to get money.', audio_url: 'generated/s2.mp3', position: 1 },
  { id: 's1', hanzi: '银行在哪儿？', translation: 'Where is the bank?', audio_url: null, position: 0 },
];

describe('listenContextRows', () => {
  it('puts the card sentence row first, then the set by position', () => {
    const card = { id: 'n1-card', hanzi: '这是银行。', translation: ' ', audio_url: 'generated/c.mp3', position: -1, is_card: 1 };
    const rows = listenContextRows([...set, card]);
    expect(rows.map((r) => r.key)).toEqual(['n1-card', 's1', 's2']);
    expect(rows[0]).toMatchObject({ fromCard: true, sentenceId: 'n1-card', translation: null, audioUrl: 'generated/c.mp3' });
    expect(rows[1]).toMatchObject({ fromCard: false, sentenceId: 's1', audioUrl: null });
  });

  it('works with no sentences', () => {
    expect(listenContextRows([])).toEqual([]);
  });
});

describe('listenRowState', () => {
  it('plays a clip online or cached, waits for a missing clip (the card sentence row too)', () => {
    expect(listenRowState({ audioUrl: 'a.mp3' }, { online: true, cached: false })).toBe('ready');
    expect(listenRowState({ audioUrl: 'a.mp3' }, { online: false, cached: true })).toBe('ready');
    expect(listenRowState({ audioUrl: 'a.mp3' }, { online: false, cached: false })).toBe('unavailable');
    expect(listenRowState({ audioUrl: null }, { online: true, cached: false })).toBe('fetch');
    expect(listenRowState({ audioUrl: null }, { online: false, cached: false })).toBe('unavailable');
  });
});

describe('listenAutoplay', () => {
  it('plays the first ready sentence, else the word', () => {
    expect(listenAutoplay(true, ['fetch', 'ready', 'ready'])).toEqual({ kind: 'sentence', index: 1 });
    expect(listenAutoplay(true, ['fetch', 'unavailable'])).toEqual({ kind: 'word' });
    expect(listenAutoplay(true, [])).toEqual({ kind: 'word' });
    expect(listenAutoplay(false, ['ready'])).toEqual({ kind: 'none' });
  });
});

describe('wordTapAction', () => {
  it('asks only before any sentence was played, when one can be', () => {
    expect(wordTapAction({ sentencesPlayed: 0, playableSentences: 3, playedWordAnyway: false })).toBe('prompt');
    expect(wordTapAction({ sentencesPlayed: 1, playableSentences: 3, playedWordAnyway: false })).toBe('play');
    expect(wordTapAction({ sentencesPlayed: 0, playableSentences: 0, playedWordAnyway: false })).toBe('play');
    expect(wordTapAction({ sentencesPlayed: 0, playableSentences: 3, playedWordAnyway: true })).toBe('play');
  });
});

describe('top-up and more', () => {
  it('tops up under five, asking for what is missing within 3–10', () => {
    expect(needsSentenceTopUp(4)).toBe(true);
    expect(needsSentenceTopUp(5)).toBe(false);
    expect(topUpCount(0)).toBe(5);
    expect(topUpCount(4)).toBe(3);
    expect(moreSentencesCount(1)).toBe(7);
    expect(moreSentencesCount(6)).toBe(3);
    expect(moreSentencesCount(20)).toBe(3);
    expect(moreSentencesCount(-5)).toBe(10);
  });
});

describe('labels and analytics', () => {
  it('labels rows and shapes the event', () => {
    expect(listenRowLabel(1, false)).toBe('Sentence 2');
    expect(listenRowLabel(0, true)).toBe('Sentence 1, played');
    expect(listenContextProps({ sentencesPlayed: 2, wordFirstPromptShown: true, playedWordAnyway: false })).toEqual({
      sentences_played: 2,
      word_first_prompt_shown: true,
      played_word_anyway: false,
      real_played: 0,
    });
    expect(listenContextProps({ sentencesPlayed: 1, wordFirstPromptShown: false, playedWordAnyway: false, realPlayed: 2 }).real_played).toBe(2);
  });

  it('keeps some TTS sentences under the real rows', () => {
    expect([0, 1, 2, 3, 5].map(listenTtsCount)).toEqual([4, 3, 2, 2, 2]);
    expect(listenAutoplayReal(true, [false, true])).toBe(1);
    expect(listenAutoplayReal(true, [false])).toBe(-1);
    expect(listenAutoplayReal(false, [true])).toBe(-1);
  });
});
