/**
 * How hard an example sentence is to follow by ear — Simple · Medium · Complex (docs/STUDY_SESSION.md
 * "Listen in context"). Jerome, Nov 2026: "I kind of want to pull through the complexity rating of them …
 * always have one or two simple sentences to listen to … sometimes it's too hard. And I don't know if I'm
 * learning a bad habit of just listening for keywords."
 *
 * ONE level per sentence, DERIVED from what every stored row already has (no column, no migration — every
 * existing row gets one), the same on both sides of the card:
 *
 * - **complex**: not a simple sentence by the generator's own yardstick (`isSimpleSentence`,
 *   sentenceSimplicity.ts): more than SIMPLE_SENTENCE_MAX_HAN (16) Han characters (or the word's own + 8), or
 *   more than one clause break inside;
 * - **simple**: one clause (no ，；/ inner 。！？), at most SIMPLE_LEVEL_MAX_HAN (10) Han characters (or the
 *   word's own + SIMPLE_LEVEL_WORD_ROOM (5), for a long word / a sentence card), and not tagged `complex` by the
 *   generator (its "the last, slightly harder ones");
 * - **medium**: everything in between (11–16 characters, two short halves 因为…，所以…, or tagged `complex`).
 *
 * The position in the set is deliberately NOT an input: the set starts easiest → hardest, but top-ups append
 * after it (often easy sentences), so a row's position stops saying how hard it is.
 *
 * Pure; the Lab app's port is core `SentenceLevel.kt` (parity-tested in parity/fixtures/listen-context.ts).
 */
import { clauseBreaks, hanCount, isSimpleSentence } from './sentenceSimplicity';

export type SentenceLevel = 'simple' | 'medium' | 'complex';

/** Easiest first — the order a showing lists them in. */
export const SENTENCE_LEVELS: readonly SentenceLevel[] = ['simple', 'medium', 'complex'];

/** A simple sentence has at most this many Han characters… */
export const SIMPLE_LEVEL_MAX_HAN = 10;
/** …or the word's own characters + this many (a long word / a sentence card). */
export const SIMPLE_LEVEL_WORD_ROOM = 5;

/** The pill on a row: the same words on the question and the answer side, in both apps. */
export const SENTENCE_LEVEL_LABELS: Readonly<Record<SentenceLevel, string>> = {
  simple: 'Simple',
  medium: 'Medium',
  complex: 'Complex',
};

/** The most Han characters a SIMPLE-level sentence for this word may have. */
export function simpleLevelMaxHan(word?: string | null): number {
  return Math.max(SIMPLE_LEVEL_MAX_HAN, hanCount(word) + SIMPLE_LEVEL_WORD_ROOM);
}

/** The level of one sentence for this word (see the file comment). */
export function sentenceLevel(row: { hanzi: string; focus?: string | null }, word?: string | null): SentenceLevel {
  if (!isSimpleSentence(row.hanzi, word)) return 'complex';
  if (clauseBreaks(row.hanzi) === 0 && hanCount(row.hanzi) <= simpleLevelMaxHan(word) && row.focus !== 'complex') return 'simple';
  return 'medium';
}

/** 0 simple · 1 medium · 2 complex (sorting easy → hard). */
export function sentenceLevelRank(level: SentenceLevel): number {
  return SENTENCE_LEVELS.indexOf(level);
}

/** The pill's words for a sentence. */
export function sentenceLevelLabel(row: { hanzi: string; focus?: string | null }, word?: string | null): string {
  return SENTENCE_LEVEL_LABELS[sentenceLevel(row, word)];
}
