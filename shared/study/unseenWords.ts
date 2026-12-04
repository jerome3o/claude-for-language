/**
 * "Has a word you haven't studied" — the "!" on a "Listen in context" row (docs/STUDY_SESSION.md
 * "A word you haven't studied").
 *
 * Jerome, Dec 2026: "Could we check whether an example sentence has a word I don't know in it,
 * guaranteed, based on what cards I've already been exposed to, and flag it somehow? … I spend a lot of
 * time listening and being like: I have no idea, am I supposed to know this?"
 *
 * DETERMINISTIC, on the device, no model. The sentence is cut into words by the device segmenter
 * (shared/chinese/segment.ts); a word is UNSEEN when every rule below lets it through:
 *  1. it is Chinese (all Han characters);
 *  2. it is not the card's own word;
 *  3. it is not a function word, pronoun, filler or greeting (the conversation helper's FUNCTION_WORDS,
 *     shared/conversation/popups.ts) and not a number (+ one measure word: 三本, 第一, 两次 — `isNumberWord`);
 *  4. **exposure — the strict rule that makes "guaranteed" honest**: it holds a Han character that is in NO
 *     reviewed note's hanzi (the seen set of "New characters first" / the shimmer, shared/study/newCharacters.ts:
 *     every note with at least one reviewed card, any deck, any card type) and is not a character of the card's
 *     own word (he is learning that one right now). A word made only of characters he has studied (银行 when he
 *     has 银 and 行) is NOT flagged: he may well understand it, so a flag would not be a guarantee. A character he
 *     has never had on any card cannot have been taught by his cards — that word is certainly one he hasn't
 *     studied;
 *  5. it is not a name, a particle, an interjection or a sound word (the word-tag lexicon's first part of
 *     speech: nr · u · e · o — shared/cards/word-tags.ts) — and not a person's name the segmenter cut into single
 *     characters: a one-character common surname (UNSEEN_SURNAMES) and the one or two single characters right
 *     after it (李华 → 李 | 华, 张小伟) are skipped;
 *  6. it is a real word: in the segmenter's dictionary (a lone unknown character is usually part of a name);
 *  7. it is not very common: never a top-UNSEEN_COMMON_RANK word of the shipped frequency list, never an HSK 1
 *     word (the list counts written text and undercounts speech: 你好 ranks 2,399) — words he can't possibly
 *     not know.
 *
 * The question side shows only HOW MANY (never which: the row stays audio-only); the answer side underlines
 * them (a dotted line, a tap opens the explorer's Word view). Pure; ported to the Lab app
 * (core/…/UnseenWords.kt), parity-tested by android-lab/parity/fixtures/unseen-words.ts over the shipped
 * segmenter, frequency list and word-tag lexicon.
 */
import { hanCharacters, isHanCodePoint } from '../progress/known';
import { FUNCTION_WORDS, isNumberWord } from '../conversation/popups';
import type { SegmentDictionary } from '../chinese/segment';
import type { WordTagLexicon } from '../cards/word-tags';
import { wordTagKey } from '../cards/word-tags';

/** Words this common (wordfreq rank, 1 = 的) are never flagged. */
export const UNSEEN_COMMON_RANK = 300;
/** …nor HSK words up to this level. */
export const UNSEEN_BASIC_HSK = 1;
/** First part of speech (word-tag lexicon) that is never flagged: a name, a particle, an interjection, a sound word. */
export const UNSEEN_SKIP_POS: readonly string[] = ['nr', 'u', 'e', 'o'];

/**
 * Common one-character surnames: the segmenter cuts most made-up names (李华, 张伟, 王芳) into single characters,
 * which would otherwise each look like an unseen word. A lone surname character (and the given name after it) is
 * never flagged — a missed flag on 高 or 马 is cheap, a flag on a name is not "guaranteed".
 */
export const UNSEEN_SURNAMES = '王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘蒋蔡余杜叶程苏魏吕丁沈姚卢姜崔钟谭陆汪范金石廖贾夏韦方白邹孟熊秦邱江尹薛段雷侯龙史陶黎贺顾毛郝龚邵钱严武戴莫孔向汤';
/** How many single characters after a surname character are its given name. */
export const UNSEEN_GIVEN_NAME_MAX = 2;

const FUNCTION_SET = new Set(FUNCTION_WORDS);
const SKIP_POS = new Set(UNSEEN_SKIP_POS);

/** What the device knows about a word (the shipped lists; every lookup is a map read). */
export interface UnseenWordLexicon {
  /** wordfreq rank (1 = most frequent), null = not in the shipped list. */
  rank: (word: string) => number | null;
  /** In the segmenter's dictionary. */
  inDictionary: (word: string) => boolean;
  /** Parts of speech from the word-tag lexicon, most frequent first; [] = unknown / not loaded. */
  pos: (word: string) => readonly string[];
  /** HSK level from the word-tag lexicon, null = not an HSK word / not loaded. */
  hsk: (word: string) => number | null;
}

/** The lexicon over the shipped lists (any of them missing = that rule just doesn't apply). */
export function unseenWordLexicon(
  dict: SegmentDictionary | null | undefined,
  ranks: ReadonlyMap<string, number> | null | undefined,
  tags: WordTagLexicon | null | undefined,
): UnseenWordLexicon {
  return {
    rank: (w) => ranks?.get(w) ?? null,
    inDictionary: (w) => !!dict?.costs.has(w),
    pos: (w) => tags?.words.get(wordTagKey(w))?.pos ?? [],
    hsk: (w) => tags?.words.get(wordTagKey(w))?.hsk ?? null,
  };
}

/** Everything the rule needs for one card: built once per card, then each sentence is a few map reads. */
export interface UnseenWordContext {
  /** Han characters of every note with a reviewed card (shared/study/newCharacters.ts). */
  seen: ReadonlySet<string>;
  /** The card's own hanzi. */
  cardWord: string;
  lexicon: UnseenWordLexicon;
  /** The device segmenter: the text as word segments (concatenating back to it). */
  segment: (text: string) => readonly string[];
}

export type UnseenSkip =
  | 'not_chinese'
  | 'card_word'
  | 'function_word'
  | 'number'
  | 'seen'
  | 'name_or_particle'
  | 'name'
  | 'not_in_dictionary'
  | 'common';

function allHan(word: string): boolean {
  if (!word) return false;
  for (const ch of word) if (!isHanCodePoint(ch.codePointAt(0)!)) return false;
  return true;
}

function hanOf(text: string): string {
  let out = '';
  for (const ch of text) if (isHanCodePoint(ch.codePointAt(0)!)) out += ch;
  return out;
}

/** Why `word` is NOT flagged (null = it is an unseen word). The rules in the order they are checked. */
export function unseenWordSkip(word: string, seen: ReadonlySet<string>, cardWord: string, lexicon: UnseenWordLexicon): UnseenSkip | null {
  if (!allHan(word)) return 'not_chinese';
  if (word === hanOf(cardWord)) return 'card_word';
  if (FUNCTION_SET.has(word)) return 'function_word';
  if (isNumberWord(word)) return 'number';
  const card = hanCharacters(cardWord);
  if (!hanCharacters(word).some((c) => !seen.has(c) && !card.includes(c))) return 'seen';
  const pos = lexicon.pos(word);
  if (pos.length > 0 && SKIP_POS.has(pos[0])) return 'name_or_particle';
  if (!lexicon.inDictionary(word)) return 'not_in_dictionary';
  const rank = lexicon.rank(word);
  if (rank !== null && rank <= UNSEEN_COMMON_RANK) return 'common';
  const hsk = lexicon.hsk(word);
  if (hsk !== null && hsk <= UNSEEN_BASIC_HSK) return 'common';
  return null;
}

function isSingleHan(word: string): boolean {
  const cps = [...word];
  return cps.length === 1 && isHanCodePoint(cps[0].codePointAt(0)!);
}

/**
 * Per segment: true where it is part of a person's name cut into single characters — a one-character surname
 * (UNSEEN_SURNAMES) and up to UNSEEN_GIVEN_NAME_MAX single Han characters right after it.
 */
export function nameSegmentMask(words: readonly string[]): boolean[] {
  const out = words.map(() => false);
  for (let i = 0; i < words.length; i++) {
    if (!isSingleHan(words[i]) || !UNSEEN_SURNAMES.includes(words[i])) continue;
    out[i] = true;
    for (let k = 1; k <= UNSEEN_GIVEN_NAME_MAX && i + k < words.length && isSingleHan(words[i + k]); k++) out[i + k] = true;
  }
  return out;
}

/** The unseen words among `words` (a sentence's segments, in order), distinct, in order of first appearance. */
export function unseenWordsOf(words: readonly string[], seen: ReadonlySet<string>, cardWord: string, lexicon: UnseenWordLexicon): string[] {
  const out: string[] = [];
  const names = nameSegmentMask(words);
  const flagged = new Set<string>();
  words.forEach((w, i) => {
    if (names[i] || flagged.has(w)) return;
    if (unseenWordSkip(w, seen, cardWord, lexicon) === null) {
      flagged.add(w);
      out.push(w);
    }
  });
  return out;
}

/** A sentence's unseen words (segmented by the context's segmenter). */
export function unseenWordsInSentence(text: string, ctx: UnseenWordContext): string[] {
  if (!text) return [];
  return unseenWordsOf(ctx.segment(text), ctx.seen, ctx.cardWord, ctx.lexicon);
}

/** The badge in the row's corner: '' (none), "!" for one unseen word, "!2", "!3" … for more. */
export function unseenBadge(count: number): string {
  if (count <= 0) return '';
  return count === 1 ? '!' : `!${count}`;
}

/** What a screen reader says for the badge ('' when none) — never which word. */
export function unseenBadgeLabel(count: number): string {
  if (count <= 0) return '';
  return count === 1 ? "Has a word you haven't studied" : `Has ${count} words you haven't studied`;
}

/** Rows with at least one unseen word (`study.listen_context_shown.flagged`). */
export function unseenFlaggedRows(counts: readonly number[]): number {
  return counts.filter((n) => n > 0).length;
}
