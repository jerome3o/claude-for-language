/**
 * "A tap opens the WORD it belongs to" (docs/LANGUAGE_EXPLORER.md "Explorable text"), from the
 * web app's own TypeScript (shared/explorer/segments.ts): `tapSegments` (the place's words → the
 * card's own word → the device segmenter's words over the WHOLE text), `itemAt` at every offset,
 * `codePointOffset`, and `explorableSlice` over coloured spans of a sentence — incl. Jerome's
 * 签证 (Dec 2026: tapping 签 in a grammar note's 再过半年，我的签证就到期了。 opened 签) and words
 * that run across two spans — and the card's own hanzi (`cardIsOneWord`, `cardHanziItemAt`,
 * `cardWordBack`): a ONE-word card opens the tapped character (极端 → 极), a sentence card the word. The device words come from the SHIPPED lists + the app's auto-pinyin,
 * like segment.ts. Writes explorer-tap.json; core ExplorerTapParityTest asserts the Kotlin port
 * (core/…/explorer/ExplorableSegments.kt) matches exactly.
 */
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { pinyin } from 'pinyin-pro';
import { applyYiBuToneChanges } from '../../../shared/pinyin/toneChange';
import { parseFrequencyList } from '../../../shared/decks/frequency';
import { buildSegmentDictionary, parseSegmentWords, segmentChinese } from '../../../shared/chinese/segment';
import { cardHanziItemAt, cardIsOneWord, cardWordBack, cardWordLink, codePointOffset, explorableSlice, itemAt, tapSegments, type WordSegmentInput } from '../../../shared/explorer';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: explorer-tap <out-dir>');
mkdirSync(OUT, { recursive: true });
let root = OUT;
while (!existsSync(join(root, 'android-lab', 'parity')) && dirname(root) !== root) root = dirname(root);
if (!existsSync(join(root, 'android-lab', 'parity'))) throw new Error(`repo root not found above ${OUT}`);

const dict = buildSegmentDictionary(
  parseFrequencyList(readFileSync(join(root, 'shared/data/frequency/word-freq.txt'), 'utf8')).words,
  parseSegmentWords(readFileSync(join(root, 'shared/data/frequency/segment-words.txt'), 'utf8')),
);
const autoPinyin = (text: string) => applyYiBuToneChanges(text, pinyin(text, { toneType: 'symbol', type: 'string' }));
const device = (text: string): WordSegmentInput[] => segmentChinese(text, dict, { pinyinOf: autoPinyin });

interface Case {
  text: string;
  /** Coloured spans (a structure example's parts, a diff's spans); they concatenate to the text. */
  parts?: string[];
  words?: WordSegmentInput[] | null;
  cardHanzi?: string;
  /** false: the device lists "not loaded" (by character). */
  useDevice?: boolean;
}

const CASES: Case[] = [
  // Jerome's grammar note: 签证 inside one part; 就 + 到期 across parts.
  { text: '再过半年，我的签证就到期了。', parts: ['再过', '半年', '，我的签证就到期了。'] },
  { text: '再过半年，我的签证就到期了。', parts: ['再过半年，我的签', '证就到', '期了。'] },
  { text: '再过半年，我的签证就到期了。', useDevice: false, parts: ['再过', '半年', '，我的签证就到期了。'] },
  { text: '再过 + 时间' },
  { text: '再过 counts forward from now… 再过三天 · 再过一会儿' },
  { text: '再三天就到了。', parts: ['再', '三天', '就到了。'] },
  { text: '再过三天就到了。', parts: ['再过', '三天', '就到了。'] },
  { text: '我明天去银行办签证。', parts: ['我明天去银', '行办签证。'] },
  // The card's own hanzi (Jerome, Dec 2026): a ONE-word card goes by character (极端 → 极); a sentence /
  // multi-word phrase card by the device's words; by character while the lists load.
  { text: '签证', cardHanzi: '签证' },
  { text: '极端', cardHanzi: '极端' },
  { text: '洗手间', cardHanzi: '洗手间' },
  { text: '画蛇添足', cardHanzi: '画蛇添足' },
  { text: '你好！', cardHanzi: '你好！' },
  { text: '我去洗手间。', cardHanzi: '我去洗手间。' },
  { text: '打电话给', cardHanzi: '打电话给' },
  { text: '三本书', cardHanzi: '三本书' },
  { text: '极端', cardHanzi: '极端', useDevice: false },
  { text: 'OK!', cardHanzi: 'OK!' },
  { text: '一会儿', cardHanzi: '一会儿' },
  { text: '中华人民共和国', cardHanzi: '中华人民共和国' },
  { text: '他的签证快到期了。', cardHanzi: '他的签证快到期了。' },
  { text: '好', cardHanzi: '好' },
  { text: '签证', cardHanzi: '护照' },
  // The place's own words win when they line up; else the device's.
  { text: '我去银行。', words: [{ text: '我', pinyin: 'wǒ', gloss: 'I' }, { text: '去银行', pinyin: 'qù yínháng', gloss: 'go to the bank' }, { text: '。' }] },
  { text: '我去银行。', words: [{ text: '我' }, { text: '去' }], cardHanzi: '我去银行。' },
  { text: '𠀀子好，ok', parts: ['𠀀', '子好，', 'ok'] },
  { text: '', parts: [''] },
  { text: 'hello', parts: ['he', 'llo'] },
];

const sentenceOf = (s: number, e: number) => `${s}:${e}`;

const out = CASES.map((c) => {
  const dev = c.useDevice === false ? null : device(c.text);
  const segs = tapSegments(c.text, { words: c.words, cardHanzi: c.cardHanzi, device: dev });
  const at: unknown[] = [];
  for (let o = -1; o <= c.text.length; o++) at.push(itemAt(c.text, o, segs, sentenceOf));
  const cps = [...c.text].length;
  const offsets: number[] = [];
  for (let i = 0; i <= cps + 1; i++) offsets.push(codePointOffset(c.text, i));
  const parts = c.parts ?? [c.text];
  const slices: unknown[] = [];
  let start = 0;
  for (const p of parts) {
    slices.push({ start, end: start + p.length, pieces: explorableSlice(c.text, segs, start, start + p.length, sentenceOf) });
    start += p.length;
  }
  // An out-of-range slice is clamped.
  slices.push({ start: -3, end: c.text.length + 5, pieces: explorableSlice(c.text, segs, -3, c.text.length + 5) });
  // The card's own hanzi: is it one word, what each character opens, the Character view's way back.
  const card = c.cardHanzi && c.cardHanzi === c.text
    ? {
        oneWord: cardIsOneWord(c.text, dev),
        taps: [...Array(cps + 1).keys()].map((i) => cardHanziItemAt(c.text, i, dev, sentenceOf)),
        back: [...c.text, '木'].map((ch) => cardWordBack(c.cardHanzi, ch, dev)),
      }
    : null;
  return { ...c, device: dev, segments: segs, at, offsets, slices, card };
});

writeFileSync(join(OUT, 'explorer-tap.json'), JSON.stringify({ cases: out, cardWordLink: cardWordLink('极端') }));
console.log(`explorer-tap: ${out.length} cases`);
