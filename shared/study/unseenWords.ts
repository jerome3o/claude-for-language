/**
 * "Has a word you haven't studied" — the "!" on a "Listen in context" row (docs/STUDY_SESSION.md
 * "A word you haven't studied").
 *
 * Jerome, Dec 2026: "Could we check whether an example sentence has a word I don't know in it,
 * guaranteed, based on what cards I've already been exposed to, and flag it somehow? … I spend a lot of
 * time listening and being like: I have no idea, am I supposed to know this?"
 * …and later: "I think it's currently just selecting words that I have already but haven't started learning.
 * I also want it to be there for words that I literally don't have even added so that I know that there's an
 * unfamiliar word."
 *
 * DETERMINISTIC, on the device, no model. The sentence is cut into words by the device segmenter
 * (shared/chinese/segment.ts); a word is UNSEEN when every rule below lets it through:
 *  1. it is Chinese (all Han characters);
 *  2. it is not the card's own word;
 *  3. it is not a function word, pronoun, filler or greeting (the conversation helper's FUNCTION_WORDS,
 *     shared/conversation/popups.ts) and not a number (+ one measure word: 三本, 第一, 两次 — `isNumberWord`);
 *  4. it is new to him by ONE of two rules:
 *     a. **the character rule** (the strict one, unchanged): it holds a Han character that is in NO reviewed note's
 *        hanzi (the seen set of "New characters first" / the shimmer, shared/study/newCharacters.ts: every note with
 *        at least one reviewed card, any deck, any card type) and is not a character of the card's own word (he is
 *        learning that one right now). A character no card has ever shown him cannot have been taught by his cards;
 *     b. **the word rule** (Dec 2026): he doesn't HAVE the word at all — it is not the hanzi of any note he owns
 *        nor inside one (any deck, any state, started or not: a note 银行卡 means he has 银行 — `hasNoteWord`, the
 *        "New words first" StudiedIndex over every note), AND it is not built from words he has
 *        (`builtFromNoteWords`): every character of it lies inside a SHORTER dictionary word he has — 大学生 with
 *        大学 + 学生 (overlaps allowed), 好吃 with notes 好 + 吃. A one-character part counts only when it is a
 *        one-character note of its own (好), never a character met inside a longer note — else every word made of
 *        known characters would count as "had" and the word rule would add nothing. A word the word rule alone
 *        flags (no new character) must also pass the stricter common cut-off below (UNSEEN_NOT_ADDED_COMMON_RANK);
 *  5. it is not a name, a particle, an interjection or a sound word (the word-tag lexicon's first part of
 *     speech: nr · u · e · o — shared/cards/word-tags.ts) — and not a person's name the segmenter cut into single
 *     characters: a one-character common surname (UNSEEN_SURNAMES) and the one or two single characters right
 *     after it (李华 → 李 | 华, 张小伟) are skipped;
 *  6. it is a real word: in the segmenter's dictionary (a lone unknown character is usually part of a name);
 *  7. it is not very common: never a top-UNSEEN_COMMON_RANK word of the shipped frequency list, never an HSK 1
 *     word (the list counts written text and undercounts speech: 你好 ranks 2,399) — words he can't possibly
 *     not know. A word flagged ONLY by the word rule: never a top-UNSEEN_NOT_ADDED_COMMON_RANK word.
 *
 * A flagged word is `not_added` when he doesn't have it (the word rule holds, whichever rule flagged it), else
 * `not_started` (he has it on a card he hasn't reviewed yet). The question side shows only HOW MANY (never which:
 * the row stays audio-only); the answer side underlines them (dotted = not started, dashed = not in his cards; a tap
 * opens the explorer's Word view, where he can add it). Pure; ported to the Lab app (core/…/UnseenWords.kt),
 * parity-tested by android-lab/parity/fixtures/unseen-words.ts over the shipped segmenter, frequency list and
 * word-tag lexicon.
 */
import { hanCharacters, isHanCodePoint } from '../progress/known';
import { FUNCTION_WORDS, isNumberWord } from '../conversation/popups';
import type { SegmentDictionary } from '../chinese/segment';
import type { WordTagLexicon } from '../cards/word-tags';
import { wordTagKey } from '../cards/word-tags';
import { markStudied, emptyStudied, type StudiedIndex } from '../decks/new-card-order';
import { MEASURE_WORDS } from '../chinese/segment';

/** Words this common (wordfreq rank, 1 = 的) are never flagged. */
export const UNSEEN_COMMON_RANK = 300;
/**
 * A word only the word rule flags (he doesn't have it, but every character of it is on a reviewed card) is
 * never flagged when it is this common. "Not on any card" is much looser than "a character no card has", so
 * the cut-off is higher — measured in docs/STUDY_SESSION.md "A word you haven't studied" ("How noisy").
 */
export const UNSEEN_NOT_ADDED_COMMON_RANK = 1000;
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
  /** The words he has (every note, any deck, any state — `noteWordsOf`); null / missing = the word rule is off. */
  have?: NoteWords | null;
}

/** Why a flagged word is new: he has it but hasn't reviewed it yet, or it isn't in his cards at all. */
export type UnseenKind = 'not_started' | 'not_added';

/** A flagged word and why. */
export interface UnseenWord {
  word: string;
  kind: UnseenKind;
}

// ============ The words he has (the word rule) ============

/**
 * The words he HAS: the "New words first" StudiedIndex (shared/decks/new-card-order.ts — every Han character and
 * every 2–4-character piece inside a Han run) over the hanzi of EVERY note he owns, any deck, any state; plus the
 * notes that are exactly one Han character (好, 吃), the only one-character parts `builtFromNoteWords` takes.
 */
export interface NoteWords {
  index: StudiedIndex;
  singles: Set<string>;
}

/** Add one note (a note added during the session: cheap, a few set inserts). */
export function addNoteWords(have: NoteWords, hanzi: string): void {
  markStudied(have.index, hanzi);
  const han = hanOf(hanzi);
  if (han && [...han].length === 1) have.singles.add(han);
}

/** The words of these notes' hanzi. */
export function noteWordsOf(hanzi: Iterable<string>): NoteWords {
  const have: NoteWords = { index: emptyStudied(true), singles: new Set() };
  for (const h of hanzi) addNoteWords(have, h);
  return have;
}

/** He has the word: it is a note's hanzi or inside one (a one-character word: the character is in some note). */
export function hasNoteWord(word: string, have: NoteWords): boolean {
  const n = [...word].length;
  if (n === 0) return false;
  return n === 1 ? have.index.chars.has(word) : !!have.index.pieces?.has(word);
}

/**
 * A one-character part he can't not know: a function word, or one too common to ever be flagged itself (a
 * top-UNSEEN_COMMON_RANK word, an HSK 1 word — rule 7).
 */
function basicCharacter(ch: string, lexicon: UnseenWordLexicon): boolean {
  if (FUNCTION_SET.has(ch)) return true;
  const rank = lexicon.rank(ch);
  if (rank !== null && rank <= UNSEEN_COMMON_RANK) return true;
  const hsk = lexicon.hsk(ch);
  return hsk !== null && hsk <= UNSEEN_BASIC_HSK;
}

/** Characters a measure word follows in a demonstrative / question word + measure (这份, 那根, 每件, 哪位). */
export const UNSEEN_DEMONSTRATIVES = '这那哪每';

/** The word a reduplicated form repeats: AABB → AB (高高兴兴 → 高兴), ABAB → AB (研究研究 → 研究); null otherwise. */
export function reduplicationBase(word: string): string | null {
  const c = [...word];
  if (c.length !== 4) return null;
  if (c[0] === c[1] && c[2] === c[3] && c[0] !== c[2]) return c[0] + c[2];
  if (c[0] === c[2] && c[1] === c[3] && c[0] !== c[1]) return c[0] + c[1];
  return null;
}

/**
 * The word is built from words he has: every character lies inside a SHORTER part he has — a dictionary word of 2+
 * characters he has (`hasNoteWord`), a one-character note of his own (好, 吃), or a one-character word he can't not
 * know (a function word, a top-UNSEEN_COMMON_RANK / HSK 1 word: 很大, 放在, 听听, 看一看). Overlaps are fine
 * (大学 + 学生 → 大学生). A reduplicated or erhua form of a word he has counts too (高兴 → 高高兴兴, 有点 → 有点儿), and a demonstrative +
 * measure word (这份, 那根, 每件 — the "number + measure" skip's twin). A one-character word
 * is never "built". A character met only inside a longer note is NOT a part — else every word made of characters
 * he has seen would count as "had" and the word rule would add nothing to the character rule.
 */
export function builtFromNoteWords(word: string, have: NoteWords, lexicon: UnseenWordLexicon): boolean {
  const cps = [...word];
  const n = cps.length;
  if (n < 2) return false;
  if (n === 2 && UNSEEN_DEMONSTRATIVES.includes(cps[0]) && MEASURE_WORDS.includes(cps[1])) return true;
  // A form of a word he has: reduplicated (高高兴兴 ← 高兴) or with an erhua 儿 (有点儿 ← 有点, 一会儿 ← 一会).
  const base = reduplicationBase(word) ?? (n >= 2 && cps[n - 1] === '儿' ? cps.slice(0, n - 1).join('') : null);
  if (base !== null && hasOrBuilt(base, have, lexicon)) return true;
  const covered = new Array<boolean>(n).fill(false);
  for (let i = 0; i < n; i++) {
    if (have.singles.has(cps[i]) || basicCharacter(cps[i], lexicon)) covered[i] = true;
    for (let len = 2; len < n && i + len <= n; len++) {
      const part = cps.slice(i, i + len).join('');
      if (lexicon.inDictionary(part) && hasNoteWord(part, have)) for (let k = i; k < i + len; k++) covered[k] = true;
    }
  }
  return covered.every(Boolean);
}

/** He has the word, it is built from words he has, or (one character) it is a part he can't not know. */
function hasOrBuilt(word: string, have: NoteWords, lexicon: UnseenWordLexicon): boolean {
  if ([...word].length === 1) return have.singles.has(word) || basicCharacter(word, lexicon) || hasNoteWord(word, have);
  return hasNoteWord(word, have) || builtFromNoteWords(word, have, lexicon);
}

/** The word rule: he doesn't have the word and it isn't built from words he has (false when `have` isn't there). */
export function notAddedWord(word: string, have: NoteWords | null | undefined, lexicon: UnseenWordLexicon): boolean {
  if (!have) return false;
  return !hasNoteWord(word, have) && !builtFromNoteWords(word, have, lexicon);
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

/**
 * Why `word` is NOT flagged (null = it is an unseen word). The rules in the order they are checked. `have` = the
 * words he has (`noteWordsOf`); null = the word rule is off (the character rule alone, as before Dec 2026).
 */
export function unseenWordSkip(
  word: string,
  seen: ReadonlySet<string>,
  cardWord: string,
  lexicon: UnseenWordLexicon,
  have: NoteWords | null = null,
): UnseenSkip | null {
  if (!allHan(word)) return 'not_chinese';
  if (word === hanOf(cardWord)) return 'card_word';
  if (FUNCTION_SET.has(word)) return 'function_word';
  if (isNumberWord(word)) return 'number';
  const card = hanCharacters(cardWord);
  const newChar = hanCharacters(word).some((c) => !seen.has(c) && !card.includes(c));
  if (!newChar && !notAddedWord(word, have, lexicon)) return 'seen';
  const pos = lexicon.pos(word);
  if (pos.length > 0 && SKIP_POS.has(pos[0])) return 'name_or_particle';
  if (!lexicon.inDictionary(word)) return 'not_in_dictionary';
  const rank = lexicon.rank(word);
  if (rank !== null && rank <= (newChar ? UNSEEN_COMMON_RANK : UNSEEN_NOT_ADDED_COMMON_RANK)) return 'common';
  const hsk = lexicon.hsk(word);
  if (hsk !== null && hsk <= UNSEEN_BASIC_HSK) return 'common';
  return null;
}

/** Why a flagged word is new: `not_added` when he doesn't have it (the word rule), else `not_started`. */
export function unseenWordKind(word: string, have: NoteWords | null | undefined, lexicon: UnseenWordLexicon): UnseenKind {
  return notAddedWord(word, have, lexicon) ? 'not_added' : 'not_started';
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

/** The unseen words among `words` (a sentence's segments, in order), distinct, in order of first appearance, with why. */
export function unseenWordMarksOf(
  words: readonly string[],
  seen: ReadonlySet<string>,
  cardWord: string,
  lexicon: UnseenWordLexicon,
  have: NoteWords | null = null,
): UnseenWord[] {
  const out: UnseenWord[] = [];
  const names = nameSegmentMask(words);
  const flagged = new Set<string>();
  words.forEach((w, i) => {
    if (names[i] || flagged.has(w)) return;
    if (unseenWordSkip(w, seen, cardWord, lexicon, have) === null) {
      flagged.add(w);
      out.push({ word: w, kind: unseenWordKind(w, have, lexicon) });
    }
  });
  return out;
}

/** The unseen words among `words` (a sentence's segments, in order), distinct, in order of first appearance. */
export function unseenWordsOf(
  words: readonly string[],
  seen: ReadonlySet<string>,
  cardWord: string,
  lexicon: UnseenWordLexicon,
  have: NoteWords | null = null,
): string[] {
  return unseenWordMarksOf(words, seen, cardWord, lexicon, have).map((u) => u.word);
}

/** A sentence's unseen words with why (segmented by the context's segmenter). */
export function unseenWordMarksInSentence(text: string, ctx: UnseenWordContext): UnseenWord[] {
  if (!text) return [];
  return unseenWordMarksOf(ctx.segment(text), ctx.seen, ctx.cardWord, ctx.lexicon, ctx.have ?? null);
}

/** A sentence's unseen words (segmented by the context's segmenter). */
export function unseenWordsInSentence(text: string, ctx: UnseenWordContext): string[] {
  return unseenWordMarksInSentence(text, ctx).map((u) => u.word);
}

/** How many of these flagged words aren't in his cards at all. */
export function notAddedCount(marks: readonly UnseenWord[]): number {
  return marks.filter((m) => m.kind === 'not_added').length;
}

/** The badge in the row's corner: '' (none), "!" for one unseen word, "!2", "!3" … for more. */
export function unseenBadge(count: number): string {
  if (count <= 0) return '';
  return count === 1 ? '!' : `!${count}`;
}

/**
 * What a screen reader says for the badge ('' when none) — never which word. `notAdded` = how many of the `count`
 * words aren't in his cards at all (the rest he has but hasn't started).
 */
export function unseenBadgeLabel(count: number, notAdded = 0): string {
  if (count <= 0) return '';
  const missing = Math.max(0, Math.min(notAdded, count));
  if (missing === 0) return count === 1 ? "Has a word you haven't studied" : `Has ${count} words you haven't studied`;
  if (missing === count) return count === 1 ? "Has a word that isn't in your cards" : `Has ${count} words that aren't in your cards`;
  return `Has ${count} words you haven't studied, ${missing} not in your cards`;
}

/** What a screen reader says for an underlined word on the answer side. */
export function unseenWordLabel(word: string, kind: UnseenKind): string {
  return kind === 'not_added' ? `${word}: not in your cards` : `${word}: in your cards, not studied yet`;
}

/**
 * Rows with at least one unseen word (`study.listen_context_shown.flagged`); with each row's not-added count instead,
 * the rows with a word that isn't in his cards (`flagged_not_added`).
 */
export function unseenFlaggedRows(counts: readonly number[]): number {
  return counts.filter((n) => n > 0).length;
}
