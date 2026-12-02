/**
 * A tap opens the WORD the tapped character belongs to (docs/LANGUAGE_EXPLORER.md "Explorable
 * text"). Jerome (Dec 2026): tapping 签 in a grammar note's 再过半年，我的签证就到期了。 opened 签,
 * not 签证. The words come from the shipped device segmenter over the WHOLE text, even when the
 * text is drawn as coloured spans.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrequencyList } from '../decks/frequency';
import { buildSegmentDictionary, parseSegmentWords, segmentChinese } from '../chinese/segment';
import { codePointOffset, explorableSlice, itemAt, tapSegments } from './segments';

const data = join(__dirname, '../data/frequency');
const dict = buildSegmentDictionary(
  parseFrequencyList(readFileSync(join(data, 'word-freq.txt'), 'utf8')).words,
  parseSegmentWords(readFileSync(join(data, 'segment-words.txt'), 'utf8')),
);
const device = (text: string) => segmentChinese(text, dict);
const VISA = '再过半年，我的签证就到期了。';

describe('itemAt — a tap opens its word', () => {
  it('签 in 签证 opens 签证, with the sentence it sits in', () => {
    const words = tapSegments(VISA, { device: device(VISA) });
    expect(itemAt(VISA, VISA.indexOf('签'), words, () => VISA)).toEqual({ kind: 'word', hanzi: '签证', sentence: VISA });
    expect(itemAt(VISA, VISA.indexOf('证'), words)).toMatchObject({ kind: 'word', hanzi: '签证' });
    expect(itemAt(VISA, VISA.indexOf('到'), words)).toMatchObject({ kind: 'word', hanzi: '到期' });
  });

  it('a one-character word, or a character outside any word, opens the Character view', () => {
    const words = tapSegments(VISA, { device: device(VISA) });
    expect(itemAt(VISA, VISA.indexOf('就'), words)).toEqual({ kind: 'char', char: '就' });
    expect(itemAt(VISA, VISA.indexOf('的'), words)).toEqual({ kind: 'char', char: '的' });
  });

  it('punctuation and offsets outside the text open nothing', () => {
    const words = tapSegments(VISA, { device: device(VISA) });
    expect(itemAt(VISA, VISA.indexOf('，'), words)).toBeNull();
    expect(itemAt(VISA, -1, words)).toBeNull();
    expect(itemAt(VISA, VISA.length, words)).toBeNull();
  });

  it('without words (the lists still loading) a tap opens the character', () => {
    expect(itemAt(VISA, VISA.indexOf('签'), null)).toEqual({ kind: 'char', char: '签' });
  });
});

describe('explorableSlice — coloured spans, words over the whole sentence', () => {
  const words = tapSegments(VISA, { device: device(VISA) });

  it('a structure part keeps its colour; 签证 inside it is one tap', () => {
    const start = '再过半年'.length;
    const pieces = explorableSlice(VISA, words, start, VISA.length);
    expect(pieces.map((p) => p.text)).toEqual(['，', '我', '的', '签证', '就', '到期', '了', '。']);
    expect(pieces.find((p) => p.text === '签证')?.item).toMatchObject({ kind: 'word', hanzi: '签证' });
  });

  it('a word cut by two spans opens WHOLE from either half', () => {
    const cut = VISA.indexOf('证');
    const left = explorableSlice(VISA, words, 0, cut);
    const right = explorableSlice(VISA, words, cut, VISA.length);
    expect(left[left.length - 1]).toMatchObject({ text: '签', item: { kind: 'word', hanzi: '签证' } });
    expect(right[0]).toMatchObject({ text: '证', item: { kind: 'word', hanzi: '签证' } });
    // 到 | 期 across two spans → 到期 both times.
    const at = VISA.indexOf('期');
    expect(explorableSlice(VISA, words, 0, at).pop()).toMatchObject({ text: '到', item: { hanzi: '到期' } });
    expect(explorableSlice(VISA, words, at, VISA.length)[0]).toMatchObject({ text: '期', item: { hanzi: '到期' } });
  });

  it('the pieces of all the spans put back together are the text', () => {
    const spans = [0, 2, 4, 9, VISA.length];
    const texts = spans.slice(1).map((end, i) => explorableSlice(VISA, words, spans[i], end).map((p) => p.text).join(''));
    expect(texts.join('')).toBe(VISA);
  });

  it('✗ / ✓ rows and mixed English text go by word too', () => {
    const tip = '再过 counts forward from now… 再过三天 · 再过一会儿';
    const pieces = explorableSlice(tip, tapSegments(tip, { device: device(tip) }), 0, tip.length);
    expect(pieces.find((p) => p.text === '三天')?.item).toMatchObject({ kind: 'word', hanzi: '三天' });
    expect(pieces.find((p) => p.text === '一会儿')?.item).toMatchObject({ kind: 'word', hanzi: '一会儿' });
  });
});

describe('tapSegments — whose words', () => {
  it("the place's own words win when they line up with the text", () => {
    const words = [{ text: '我' }, { text: '去银行', gloss: 'go to the bank' }, { text: '。' }];
    expect(tapSegments('我去银行。', { words, device: device('我去银行。') })).toBe(words);
    // Words that don't line up fall through to the device's.
    expect(tapSegments('我去银行。', { words: [{ text: '我' }], device: device('我去银行。') })!.map((w) => w.text)).toEqual(['我', '去', '银行', '。']);
  });

  it("the card's own one-word hanzi opens that word, with the card's pinyin", () => {
    expect(tapSegments('签证', { cardHanzi: '签证', cardPinyin: 'qiānzhèng', device: device('签证') })).toEqual([{ text: '签证', pinyin: 'qiānzhèng' }]);
    // Even when the segmenter would cut it: 打电话给 is the card's word.
    const words = tapSegments('打电话给', { cardHanzi: '打电话给', device: device('打电话给') });
    expect(itemAt('打电话给', 0, words)).toMatchObject({ kind: 'word', hanzi: '打电话给' });
  });

  it('a sentence card is segmented', () => {
    const s = '他的签证快到期了。';
    const words = tapSegments(s, { cardHanzi: s, cardPinyin: 'Tā de qiānzhèng kuài dàoqī le.', device: device(s) });
    expect(itemAt(s, s.indexOf('签'), words)).toMatchObject({ kind: 'word', hanzi: '签证' });
  });

  it('nothing to go by → null (by character)', () => {
    expect(tapSegments('签证')).toBeNull();
  });
});

describe('codePointOffset', () => {
  it('maps a per-character row index to the UTF-16 offset', () => {
    expect(codePointOffset('𠀀子好', 0)).toBe(0);
    expect(codePointOffset('𠀀子好', 1)).toBe(2);
    expect(codePointOffset('𠀀子好', 2)).toBe(3);
    expect(codePointOffset('𠀀子好', 9)).toBe(4);
  });
});
