import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrequencyList } from '../decks/frequency';
import { buildSegmentDictionary, parseSegmentWords, segmentTexts } from '../chinese/segment';
import { parseWordTagLexicon } from '../cards/word-tags';
import { seenCharactersOf, markCharactersSeen } from './newCharacters';
import {
  nameSegmentMask,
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
    expect(unseenFlaggedRows([0, 2, 1, 0])).toBe(2);
  });

  it('missing lists just turn their rule off', () => {
    const bare = unseenWordLexicon(null, null, null);
    expect(unseenWordSkip('钥匙', new Set(), '', bare)).toBe('not_in_dictionary');
    const noTags = unseenWordLexicon(dict, freq.words, null);
    expect(unseenWordSkip('钥匙', new Set(), '', noTags)).toBeNull();
  });
});
