import { describe, expect, it } from 'vitest';
import { MIN_KNOWN_STORY_WORDS, countWords, pickStoryDecks, retriesAsDueWords, storyGlossary, storyWordMode } from '../story-words';

const w = (hanzi: string) => ({ hanzi, pinyin: 'x', english: 'x' });

describe('storyWordMode — known words, or the level\'s words', () => {
  it.each([
    // [story words, learned words, mode]
    [0, 0, 'level'],
    [5, 5, 'level'],
    [MIN_KNOWN_STORY_WORDS - 1, MIN_KNOWN_STORY_WORDS - 1, 'level'],
    [MIN_KNOWN_STORY_WORDS, MIN_KNOWN_STORY_WORDS, 'known'],
    [2000, 2000, 'known'],
    // Plenty learned, a small deck picked: still a story from just that deck…
    [5, 1500, 'known'],
    [30, 1500, 'known'],
    // …but a deck with next to nothing learned was refused before, and gets the level's words now.
    [4, 1500, 'level'],
    [0, 1500, 'level'],
    // Few learned, many due words: together they are enough.
    [120, 60, 'known'],
  ] as const)('%i story words, %i learned → %s', (storyWords, learnedWords, mode) => {
    expect(storyWordMode({ storyWords, learnedWords })).toBe(mode);
  });

  it('the daily story never changes', () => {
    expect(storyWordMode({ storyWords: 5, learnedWords: 5, daily: true })).toBe('known');
  });

  it('counts different words', () => {
    expect(countWords([w('猫'), w('猫 '), w('狗'), w('')])).toBe(2);
  });
});

describe('pickStoryDecks', () => {
  it('missing, null and empty are every deck', () => {
    for (const v of [undefined, null, []]) expect(pickStoryDecks(v)).toEqual({ deckIds: undefined });
  });
  it('a list is that list', () => expect(pickStoryDecks(['a', 'b'])).toEqual({ deckIds: ['a', 'b'] }));
  it('anything else is refused in plain words', () => {
    for (const v of ['a', 5, {}, [1], [null], ['']]) {
      const out = pickStoryDecks(v);
      expect(out).toHaveProperty('error');
      expect((out as { error: string }).error).not.toMatch(/deck_ids|array/);
    }
  });
});

describe('retriesAsDueWords', () => {
  it('due words have words but no decks; a new account\'s story has neither', () => {
    expect(retriesAsDueWords({ source_deck_ids: [], vocabulary_used: [w('猫')] }, false)).toBe(true);
    expect(retriesAsDueWords({ source_deck_ids: [], vocabulary_used: [] }, false)).toBe(false);
    expect(retriesAsDueWords({ source_deck_ids: ['d'], vocabulary_used: [w('猫')] }, false)).toBe(false);
    expect(retriesAsDueWords({ source_deck_ids: ['d'], vocabulary_used: [] }, true)).toBe(true);
  });
});

it('storyGlossary: each word once, in reading order, without punctuation or words that have no meaning yet', () => {
  expect(storyGlossary([
    { words: [{ text: '他', pinyin: 'tā', gloss: 'he' }, { text: '去', pinyin: 'qù', gloss: 'go to' }, { text: '。', pinyin: '', gloss: '' }] },
    { words: [{ text: '他', pinyin: 'tā', gloss: 'him' }, { text: '魑', pinyin: '', gloss: '' }, { text: 'KTV', pinyin: 'KTV', gloss: 'karaoke' }] },
  ])).toEqual([{ hanzi: '他', pinyin: 'tā', english: 'he' }, { hanzi: '去', pinyin: 'qù', english: 'go to' }]);
});
