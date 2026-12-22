import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrequencyList } from '../decks/frequency';
import { buildSegmentDictionary, parseSegmentWords, segmentTexts } from '../chinese/segment';
import { parseWordTagLexicon } from '../cards/word-tags';
import { seenCharactersOf, markCharactersSeen } from './newCharacters';
import {
  builtFromNoteWords,
  hasNoteWord,
  nameSegmentMask,
  notAddedCount,
  noteWordsOf,
  addNoteWords,
  reduplicationBase,
  unseenWordKind,
  unseenWordLabel,
  unseenWordMarksInSentence,
  UNSEEN_NOT_ADDED_COMMON_RANK,
  unseenBadge,
  unseenBadgeLabel,
  unseenFlaggedRows,
  unseenWordLexicon,
  unseenWordsInSentence,
  unseenWordSkip,
  type UnseenWordContext,
} from './unseenWords';

const data = join(__dirname, '../data');
const freq = parseFrequencyList(readFileSync(join(data, 'frequency/word-freq.txt'), 'utf8'));
const dict = buildSegmentDictionary(freq.words, parseSegmentWords(readFileSync(join(data, 'frequency/segment-words.txt'), 'utf8')));
const tags = parseWordTagLexicon(readFileSync(join(data, 'word-tags/word-tags.txt'), 'utf8'));
const lexicon = unseenWordLexicon(dict, freq.words, tags);

// Made-up studied notes (the hanzi of notes with a reviewed card).
const STUDIED = ['我', '你', '他', '她', '是', '去', '银行', '明天', '学校', '喜欢', '吃饭', '朋友', '一起', '看', '电影', '今天', '天气', '很好', '想', '要', '买东西', '在家', '工作', '老师', '学生', '上车', '时间', '多少'];

function ctx(cardWord: string, studied: readonly string[] = STUDIED): UnseenWordContext {
  return { seen: seenCharactersOf(studied), cardWord, lexicon, segment: (t) => segmentTexts(t, dict) };
}

/** With the word rule: `notes` = every note he has (the studied ones + some he hasn't started). */
function ctxWith(cardWord: string, notes: readonly string[], studied: readonly string[] = STUDIED): UnseenWordContext {
  return { ...ctx(cardWord, studied), have: noteWordsOf(notes) };
}

describe('unseen words (a word he has never had on a card)', () => {
  it('flags a word with a character no reviewed note has', () => {
    expect(unseenWordsInSentence('她的婚礼非常热闹。', ctx('结婚'))).toEqual(['婚礼', '热闹']);
    expect(unseenWordsInSentence('哎呀，我忘了带钥匙！', ctx('结婚'))).toEqual(['钥匙']);
  });

  it('never flags the card\'s own word, nor a word whose only new characters are the card\'s', () => {
    const c = ctx('结婚');
    expect(unseenWordSkip('结婚', c.seen, '结婚', lexicon)).toBe('card_word');
    // 婚 is the card's (he is learning it now): 结婚 inside another segmentation never flags for it.
    expect(unseenWordsInSentence('你打算什么时候结婚？', c)).toEqual(['打算']);
  });

  it('a word made only of characters he has studied is not "guaranteed" unknown', () => {
    // 上 and 学 are seen (上车, 学校) though 上学 was never a note: he may well get it, so no flag.
    expect(unseenWordSkip('上学', seenCharactersOf(['上车', '学校']), '结婚', lexicon)).toBe('seen');
  });

  it('skips function words, numbers, names, particles and very common words', () => {
    const seen = seenCharactersOf([]);
    expect(unseenWordSkip('因为', seen, '', lexicon)).toBe('function_word');
    expect(unseenWordSkip('三本', seen, '', lexicon)).toBe('number');
    expect(unseenWordSkip('第一', seen, '', lexicon)).toBe('number');
    expect(unseenWordSkip('北京', seen, '', lexicon)).toBe('name_or_particle');
    expect(unseenWordSkip('哎呀', seen, '', lexicon)).toBe('name_or_particle');
    expect(unseenWordSkip('孩子', seen, '', lexicon)).toBe('common');
    expect(unseenWordSkip('。', seen, '', lexicon)).toBe('not_chinese');
    // A lone character the dictionary doesn't know (part of a name, a rare variant).
    expect(unseenWordSkip('龘', seen, '', lexicon)).toBe('not_in_dictionary');
  });

  it('a made-up name cut into single characters is never flagged', () => {
    expect(nameSegmentMask(['王', '小明', '和', '李', '华', '结婚', '了'])).toEqual([true, false, false, true, true, false, false]);
    expect(unseenWordsInSentence('王小明和李华结婚了。', ctx('结婚'))).toEqual([]);
  });

  it('distinct words, in order; a rating adds the note\'s characters (the next card knows them)', () => {
    const c = ctx('结婚');
    expect(unseenWordsInSentence('钥匙呢？钥匙在哪儿？', c)).toEqual(['钥匙']);
    markCharactersSeen(c.seen as Set<string>, '钥匙');
    expect(unseenWordsInSentence('钥匙呢？钥匙在哪儿？', c)).toEqual([]);
  });

  it('is fast: well under 5 ms for a card', () => {
    const c = ctx('结婚');
    const t0 = performance.now();
    for (let i = 0; i < 40; i++) unseenWordsInSentence(`他已经结婚五年了，有两个孩子，婚礼很热闹${i}。`, c);
    expect((performance.now() - t0) / 10).toBeLessThan(5);
  });

  it('badge and label say how many, never which', () => {
    expect([0, 1, 2, 3].map(unseenBadge)).toEqual(['', '!', '!2', '!3']);
    expect(unseenBadgeLabel(0)).toBe('');
    expect(unseenBadgeLabel(1)).toBe("Has a word you haven't studied");
    expect(unseenBadgeLabel(2)).toBe("Has 2 words you haven't studied");
    expect(unseenBadgeLabel(1, 1)).toBe("Has a word that isn't in your cards");
    expect(unseenBadgeLabel(2, 2)).toBe("Has 2 words that aren't in your cards");
    expect(unseenBadgeLabel(3, 1)).toBe("Has 3 words you haven't studied, 1 not in your cards");
    expect(unseenBadgeLabel(1, 5)).toBe("Has a word that isn't in your cards");
    expect(unseenFlaggedRows([0, 2, 1, 0])).toBe(2);
    expect(unseenWordLabel('钥匙', 'not_added')).toBe('钥匙: not in your cards');
    expect(unseenWordLabel('钥匙', 'not_started')).toBe('钥匙: in your cards, not studied yet');
  });

  it('missing lists just turn their rule off', () => {
    const bare = unseenWordLexicon(null, null, null);
    expect(unseenWordSkip('钥匙', new Set(), '', bare)).toBe('not_in_dictionary');
    const noTags = unseenWordLexicon(dict, freq.words, null);
    expect(unseenWordSkip('钥匙', new Set(), '', noTags)).toBeNull();
  });
});

describe('the word rule (a word he doesn\'t have at all, Dec 2026)', () => {
  // He has every studied note, plus notes he hasn't started yet.
  const NOTES = [...STUDIED, '钥匙', '婚礼'];

  it('flags a word in none of his notes even when he has studied all its characters', () => {
    // 校 (学校) and 友 (朋友) are seen, but 校友 is on no card: the character rule alone lets it through…
    expect(unseenWordSkip('校友', seenCharactersOf(STUDIED), '', lexicon)).toBe('seen');
    // …the word rule flags it, as "not in your cards".
    const have = noteWordsOf(NOTES);
    expect(unseenWordSkip('校友', seenCharactersOf(STUDIED), '', lexicon, have)).toBeNull();
    expect(unseenWordKind('校友', have, lexicon)).toBe('not_added');
    expect(unseenWordMarksInSentence('他是我的校友。', ctxWith('朋友', NOTES))).toEqual([{ word: '校友', kind: 'not_added' }]);
  });

  it('a word he has but hasn\'t started is "not started"; one he doesn\'t have is "not added"', () => {
    const marks = unseenWordMarksInSentence('哎呀，我忘了带钥匙！她的婚礼非常热闹。', ctxWith('结婚', NOTES));
    expect(marks).toEqual([
      { word: '钥匙', kind: 'not_started' },
      { word: '婚礼', kind: 'not_started' },
      { word: '热闹', kind: 'not_added' },
    ]);
    expect(notAddedCount(marks)).toBe(1);
  });

  it('a word inside one of his notes is one he has (any deck, any state)', () => {
    const have = noteWordsOf(['银行卡', '我们明天去银行取钱。']);
    expect(hasNoteWord('银行', have)).toBe(true);
    expect(hasNoteWord('取钱', have)).toBe(true);
    expect(hasNoteWord('银', have)).toBe(true);
    expect(hasNoteWord('学校', have)).toBe(false);
    // A note added during the session counts from the next sentence on.
    addNoteWords(have, '学校');
    expect(hasNoteWord('学校', have)).toBe(true);
  });

  it('a compound of words he has is not flagged (overlaps, one-character notes, forms)', () => {
    const have = noteWordsOf(['大学', '学生', '校', '友', '高兴', '有点']);
    expect(builtFromNoteWords('大学生', have, lexicon)).toBe(true); // 大学 + 学生, overlapping
    expect(builtFromNoteWords('校友', have, lexicon)).toBe(true); // one-character notes 校 + 友
    expect(builtFromNoteWords('高高兴兴', have, lexicon)).toBe(true); // reduplicated 高兴
    expect(reduplicationBase('高高兴兴')).toBe('高兴');
    expect(reduplicationBase('研究研究')).toBe('研究');
    expect(reduplicationBase('银行卡')).toBeNull();
    expect(builtFromNoteWords('有点儿', have, lexicon)).toBe(true); // erhua of 有点
    expect(builtFromNoteWords('这份', have, lexicon)).toBe(true); // demonstrative + measure
    expect(builtFromNoteWords('很大', have, lexicon)).toBe(true); // a function word + a very common word
    // A character met only inside a longer note is not a part: 学校 + 朋友 don't build 校友.
    expect(builtFromNoteWords('校友', noteWordsOf(['学校', '朋友']), lexicon)).toBe(false);
    // A one-character word is never "built".
    expect(builtFromNoteWords('猫', have, lexicon)).toBe(false);
  });

  it('a word only the word rule flags must not be a top-UNSEEN_NOT_ADDED_COMMON_RANK word', () => {
    expect(UNSEEN_NOT_ADDED_COMMON_RANK).toBe(1000);
    // 照片 (rank ~400): 照 and 片 studied (拍照, 图片) but 照片 isn't a note — too common to flag by the word rule.
    const notes = ['拍照', '图片'];
    expect(lexicon.rank('照片')).toBeLessThanOrEqual(UNSEEN_NOT_ADDED_COMMON_RANK);
    expect(lexicon.rank('照片')).toBeGreaterThan(300);
    expect(unseenWordSkip('照片', seenCharactersOf(notes), '', lexicon, noteWordsOf(notes))).toBe('common');
    // …while the character rule keeps its own (lower) cut-off: with 片 never studied it IS flagged.
    expect(unseenWordSkip('照片', seenCharactersOf(['拍照']), '', lexicon, noteWordsOf(notes))).toBeNull();
  });

  it('keeps every other skip: card word, function words, numbers, names, not in the dictionary, HSK 1', () => {
    const have = noteWordsOf([]);
    const seen = seenCharactersOf(['因', '为', '三', '本', '北', '京', '孩', '子', '龘']);
    expect(unseenWordSkip('结婚', seen, '结婚', lexicon, have)).toBe('card_word');
    expect(unseenWordSkip('因为', seen, '', lexicon, have)).toBe('function_word');
    expect(unseenWordSkip('三本', seen, '', lexicon, have)).toBe('number');
    expect(unseenWordSkip('北京', seen, '', lexicon, have)).toBe('name_or_particle');
    expect(unseenWordSkip('孩子', seen, '', lexicon, have)).toBe('common');
    expect(unseenWordSkip('龘', seen, '', lexicon, have)).toBe('not_in_dictionary');
    expect(unseenWordsInSentence('王小明和李华结婚了。', ctxWith('结婚', []))).toEqual([]);
  });

  it('without the note words (null) the word rule is off — never "has nothing"', () => {
    expect(unseenWordKind('校友', null, lexicon)).toBe('not_started');
    expect(unseenWordsInSentence('他是我的校友。', { ...ctx('朋友'), have: null })).toEqual([]);
  });

  it('is not noisy: over the segmenter corpus with ~1,250 HSK 1–2 notes it adds few flagged sentences', () => {
    // A made-up learner: every HSK 1–2 word of the lexicon is a note, 4 in 5 of them reviewed.
    const notes = [...tags.words].filter(([w, e]) => e.hsk !== null && e.hsk <= 2 && /^[\u4e00-\u9fff]+$/.test(w)).map(([w]) => w);
    const studied = notes.filter((_, i) => i % 5 !== 0);
    const sentences = readFileSync(join(__dirname, '../chinese/__fixtures__/corpus.txt'), 'utf8')
      .split('\n')
      .filter((l) => l && !l.startsWith('#'))
      .flatMap((l) => l.replace(/\\n/g, '\n').split(/(?<=[。！？])|\n/))
      .map((t) => t.trim())
      .filter((t) => [...t.matchAll(/[\u4e00-\u9fff]/g)].length >= 6 && !/[A-Za-z「」"“”=＝：:]/.test(t));
    expect(sentences.length).toBeGreaterThan(300);
    const charOnly = ctx('', studied);
    const both = ctxWith('', notes, studied);
    const a = sentences.filter((t) => unseenWordsInSentence(t, charOnly).length > 0).length;
    const b = sentences.filter((t) => unseenWordsInSentence(t, both).length > 0).length;
    expect(b).toBeGreaterThanOrEqual(a);
    // The word rule adds at most 12 points of flagged sentences.
    expect((b - a) / sentences.length).toBeLessThan(0.12);
  });
});
