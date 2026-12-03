/**
 * Say a sentence on the English → 汉字 card (meaning_to_hanzi; docs/STUDY_SESSION.md "Say the answer" → "Or say a
 * sentence", docs/INSTANT_FEEDBACK.md). Jerome (Nov 2026): "On the English → 汉字 cards, show some of the example
 * sentences in English and let me record THAT instead (say the sentence in Chinese). On the answer side, if I recorded
 * a sentence, figure out if it was natural, and whether it includes the word I was meant to use. If it includes the
 * word, it's okay. If it's unnatural, give me a pointer to why / what's better."
 *
 * The pure rules both apps follow (Lab port core `ProductionSentence.kt`, parity-tested by
 * android-lab/parity/fixtures/production-sentence.ts):
 *
 * - **Which examples the question offers** (`productionExamples`): a meaning → hanzi card of a WORD (`noteKind` word),
 *   at most `PRODUCTION_EXAMPLES_MAX` (5) of the note's example sentences, in the list's own order with the card's own
 *   sentence first (then the set, easiest first — the order both apps already hold them in): only rows with an English
 *   line, whose Chinese holds the word (or a listed alternative) and is longer than it, not hidden by him, not
 *   contrived (written around a look-alike — Jerome doesn't want those, Nov 2026), the same English / Chinese once.
 *   Only the English is ever shown before the answer — never the Chinese or pinyin. Jerome (Nov 2026): "I love this
 *   view … about four, maybe more, example sentences to choose from" — it was two.
 * - **The list holds still for a showing** (`productionShownKeys` / `productionShownExamples`). Jerome (Dec 2026, the Lab
 *   app): "Sometimes when I click the first one to select it, another one pops up on top of it." A row arriving
 *   mid-showing (the card's own sentence once its English is fetched: it goes first; a set row from the top-up or a
 *   sync; his history read a moment after the rows) re-ran the pick and pushed the list down under his finger, so the
 *   row he pressed ended up selected one place lower. Now, like "Listen in context" (`pickListenRows` + `listen_shown`),
 *   the pick is frozen the first time it can offer something once the rows and his history are read: the examples
 *   and their order stay until the card leaves (the resume point carries the keys, `production_shown`, so a resumed
 *   card shows the same list); a sentence that arrives meanwhile waits for the next showing, never inserted. The
 *   selection is the tapped row's KEY (`productionPickKey`), never an index.
 * - **Enough to choose from** (`productionTopUpWant`): fewer than `PRODUCTION_EXAMPLES_TARGET` (4) usable examples →
 *   the sentence top-up is asked for more (`POST /api/sentences/top-up`, reason `production`: added after the set,
 *   one job per note a day on the server, at most every ten minutes per word on the device) — when the card shows,
 *   and ahead of time for the upcoming English → 汉字 cards (web sync, Lab study queue). A row whose English isn't
 *   on the device yet counts as usable (the card fetches it), so a card sentence without English never asks.
 * - **A sentence attempt** (`isProductionSentenceAttempt`): the spoken answer contains the word — the spoken check's
 *   `contains` verdict (by hanzi or by sound, erhua-aware: `checkSpokenAnswer` → `spokenAnswerWithin`) — and has at
 *   least `SENTENCE_ATTEMPT_EXTRA_CHARS` more Chinese characters than the word (the read card's rule). It counts as
 *   RIGHT ("✓ Used in a sentence"): the card tests the word. A take without the word is judged as before.
 * - **Which instant read** (`productionSentenceRequest`): a chosen example → surface `translate` (its English, its
 *   Chinese as the model answer, the word as the focus); otherwise his own sentence → `read_sentence` (the word + its
 *   meaning), the very request the read card makes, so a cached read is shared.
 */
import { isAcceptedVerdict, type AnswerVerdict } from '../cards/answer';
import { SENTENCE_ATTEMPT_EXTRA_CHARS, readSentenceTask } from '../instant-feedback/instant';
import type { InstantRequestShape } from '../instant-feedback/pills';
import { noteKind } from '../progress/known';
import { isContrivedSentence } from './sentenceFocus';
import { SENTENCE_TOPUP_MAX, SENTENCE_TOPUP_MIN } from './sentenceHistory';

/** At most this many English examples on the question. */
export const PRODUCTION_EXAMPLES_MAX = 5;
/** Fewer usable examples than this → ask the sentence top-up for more (`productionTopUpWant`). */
export const PRODUCTION_EXAMPLES_TARGET = 4;
/** The top-up's reason (`POST /api/sentences/top-up`, `server.sentence_topup`). */
export const PRODUCTION_TOPUP_REASON = 'production';
/** An English line longer than this is not offered (the card has to fit a folded phone). */
export const PRODUCTION_EXAMPLE_MAX_CHARS = 100;

/** The words. */
export const PRODUCTION_SENTENCE_PROMPT = 'Or say a sentence:';
export const PRODUCTION_SENTENCE_CHOSEN = 'Say this in Chinese:';
export const PRODUCTION_EXAMPLE_LABEL = 'The example';

/** One of the note's sentences as the question reads it (the list's order: the card's own first). */
export interface ProductionSentenceRow {
  key: string;
  hanzi: string;
  /** The English line this device holds (the row's own, or its cached translation); null / '' = none. */
  translation: string | null;
  pinyin?: string | null;
  /** The set row's focus (a contrived one is never offered). */
  focus?: string | null;
  /** The card's own sentence. */
  fromCard?: boolean;
}

/** An English example offered on the question. */
export interface ProductionExample {
  key: string;
  english: string;
  hanzi: string;
  pinyin: string | null;
  fromCard: boolean;
}

const HAN = /\p{Script=Han}/u;

function hanCount(text: string): number {
  let n = 0;
  for (const ch of text) if (HAN.test(ch)) n++;
  return n;
}

/** Letters and digits only (spaces, punctuation out): "我 去 银行。" holds 银行 and is the same as 我去银行. */
function bare(text: string): string {
  return text.replace(/[^\p{L}\p{N}]/gu, '');
}

/** The card offers sentences at all: a meaning → hanzi card of a word. */
export function productionSentenceApplies(cardType: string, hanzi: string): boolean {
  return cardType === 'meaning_to_hanzi' && noteKind(hanzi) === 'word';
}

/** What `productionExamples` / `productionTopUpWant` read. */
export interface ProductionExamplesArgs {
  cardType: string;
  word: string;
  alternatives?: readonly string[];
  rows: readonly ProductionSentenceRow[];
  /** Row keys he hid (his practice history). */
  hiddenKeys?: readonly string[];
}

/** One row as an example, or null when it can't be one (no / too long English, contrived, the word not inside a longer sentence). */
function exampleOf(r: ProductionSentenceRow, targets: readonly string[], wordHan: number): ProductionExample | null {
  const english = (r.translation ?? '').trim();
  if (!english || english.length > PRODUCTION_EXAMPLE_MAX_CHARS) return null;
  if (isContrivedSentence(r.focus)) return null;
  const hanzi = r.hanzi.trim();
  const h = bare(hanzi);
  if (hanCount(hanzi) <= wordHan || !targets.some((t) => h.includes(t))) return null;
  const pinyin = (r.pinyin ?? '').trim();
  return { key: r.key, english, hanzi, pinyin: pinyin || null, fromCard: !!r.fromCard };
}

function wordTargets(args: ProductionExamplesArgs): string[] {
  return [args.word, ...(args.alternatives ?? [])].map(bare).filter((t) => t.length > 0);
}

/** The English examples the question offers (see the file comment). */
export function productionExamples(args: ProductionExamplesArgs): ProductionExample[] {
  if (!productionSentenceApplies(args.cardType, args.word)) return [];
  const targets = wordTargets(args);
  const wordHan = hanCount(args.word);
  const hidden = new Set(args.hiddenKeys ?? []);
  const ordered = [...args.rows.filter((r) => !!r.fromCard), ...args.rows.filter((r) => !r.fromCard)];
  const out: ProductionExample[] = [];
  const seenEnglish = new Set<string>();
  const seenHanzi = new Set<string>();
  for (const r of ordered) {
    if (out.length >= PRODUCTION_EXAMPLES_MAX) break;
    if (hidden.has(r.key)) continue;
    const e = exampleOf(r, targets, wordHan);
    if (!e) continue;
    const ek = e.english.toLowerCase();
    const h = bare(e.hanzi);
    if (seenEnglish.has(ek) || seenHanzi.has(h)) continue;
    seenEnglish.add(ek);
    seenHanzi.add(h);
    out.push(e);
  }
  return out;
}

/**
 * The keys this showing's list is frozen to (see the file comment). `shown` = the keys already frozen (or restored from
 * the resume point): kept as they are. Otherwise the pick as it stands (`offered`) is frozen once `ready` (the rows
 * and his history read) and it offers something. An empty list shows nothing, so nothing can move: it keeps waiting.
 * null = not frozen yet.
 */
export function productionShownKeys(args: { shown: readonly string[] | null | undefined; offered: readonly Pick<ProductionExample, 'key'>[]; ready: boolean }): string[] | null {
  if (args.shown && args.shown.length > 0) return [...args.shown];
  if (!args.ready || args.offered.length === 0) return null;
  return args.offered.map((e) => e.key);
}

/**
 * The examples the question shows. Not frozen (`shown` empty) → the pick as it stands (`productionExamples`).
 * Frozen → exactly those rows, in that order, each read from the rows as they are now: one hidden or outranked
 * meanwhile stays, a new one never comes in; a key whose row is gone or can't be an example (a resumed card whose
 * English isn't back yet) is left out, never replaced.
 */
export function productionShownExamples(args: ProductionExamplesArgs, shown: readonly string[] | null | undefined): ProductionExample[] {
  if (!shown || shown.length === 0) return productionExamples(args);
  if (!productionSentenceApplies(args.cardType, args.word)) return [];
  const targets = wordTargets(args);
  const wordHan = hanCount(args.word);
  const byKey = new Map<string, ProductionSentenceRow>();
  for (const r of args.rows) if (!byKey.has(r.key)) byKey.set(r.key, r);
  const out: ProductionExample[] = [];
  const seen = new Set<string>();
  for (const key of shown) {
    if (out.length >= PRODUCTION_EXAMPLES_MAX) break;
    if (seen.has(key)) continue;
    seen.add(key);
    const r = byKey.get(key);
    const e = r ? exampleOf(r, targets, wordHan) : null;
    if (e) out.push(e);
  }
  return out;
}

/** A tap on the row `tapped` (its key): picks it, or clears it when it was the picked one. */
export function productionPickKey(chosen: string | null | undefined, tapped: string): string | null {
  return chosen === tapped ? null : tapped;
}

/** The picked example, found by key, never by position (null when it isn't in the list). */
export function productionChosenExample<T extends Pick<ProductionExample, 'key'>>(examples: readonly T[], chosen: string | null | undefined): T | null {
  if (!chosen) return null;
  return examples.find((e) => e.key === chosen) ?? null;
}

/** An ask for more sentences (`requestMoreSentences` / Lab `SentencePracticeStore.requestMore`). */
export interface ProductionTopUpWant {
  reason: typeof PRODUCTION_TOPUP_REASON;
  count: number;
}

/**
 * Ask the sentence top-up for more: a meaning → hanzi card of a word that would offer fewer than
 * `PRODUCTION_EXAMPLES_TARGET` examples. A row with no English on the device counts as if it had one (the card
 * fetches it when it shows). `count` = enough to fill the list with a little to spare (some may be hidden later),
 * within the top-up's bounds. null = enough.
 */
export function productionTopUpWant(args: ProductionExamplesArgs): ProductionTopUpWant | null {
  if (!productionSentenceApplies(args.cardType, args.word)) return null;
  const rows = args.rows.map((r) => ((r.translation ?? '').trim() ? r : { ...r, translation: `\u0000${r.key}` }));
  const offered = productionExamples({ ...args, rows }).length;
  if (offered >= PRODUCTION_EXAMPLES_TARGET) return null;
  const count = Math.min(SENTENCE_TOPUP_MAX, Math.max(SENTENCE_TOPUP_MIN, PRODUCTION_EXAMPLES_MAX - offered + 2));
  return { reason: PRODUCTION_TOPUP_REASON, count };
}

/**
 * The spoken answer is the word used in a sentence: a meaning → hanzi card of a word, the spoken check's `contains`
 * verdict (the word inside it, by hanzi or by sound), and at least `SENTENCE_ATTEMPT_EXTRA_CHARS` more Chinese
 * characters than the word. It counts as right ("✓ Used in a sentence").
 */
export function isProductionSentenceAttempt(args: { cardType: string; hanzi: string; transcript: string; verdict: AnswerVerdict | null | undefined }): boolean {
  if (args.verdict !== 'contains' || !productionSentenceApplies(args.cardType, args.hanzi)) return false;
  return hanCount(args.transcript) >= hanCount(args.hanzi) + SENTENCE_ATTEMPT_EXTRA_CHARS;
}

/** What a spoken answer on such a card was, for analytics: a sentence with the word, the word itself, or no word. */
export type ProductionSentenceOutcome = 'sentence' | 'word' | 'missed';

export function productionSentenceOutcome(attempt: boolean, verdict: AnswerVerdict): ProductionSentenceOutcome {
  if (attempt) return 'sentence';
  return isAcceptedVerdict(verdict) ? 'word' : 'missed';
}

/** The task line Claude's ✨ Say it better is told. */
export function productionSentenceFixTask(word: string, english: string | null | undefined, example: Pick<ProductionExample, 'english'> | null | undefined): string {
  if (example) return `Say “${example.english.trim()}” in Chinese, using ${word.trim()}.`;
  return readSentenceTask(word, english);
}

/** The instant read's request for a sentence attempt (see the file comment). */
export function productionSentenceRequest(args: {
  word: string;
  english: string | null | undefined;
  answer: string;
  example?: Pick<ProductionExample, 'english' | 'hanzi' | 'pinyin'> | null;
}): InstantRequestShape {
  const word = args.word.trim();
  const answer = args.answer.trim();
  const ex = args.example;
  if (ex) {
    const meaning = (args.english ?? '').trim();
    const focus = (meaning ? `${word} (${meaning})` : word).slice(0, 120);
    return {
      surface: 'translate',
      answer,
      input: 'spoken',
      words: [word],
      prompt_en: ex.english.trim(),
      model_answer: ex.hanzi.trim(),
      ...(ex.pinyin?.trim() ? { model_pinyin: ex.pinyin.trim() } : {}),
      exercise_type: 'translate',
      focus,
    };
  }
  return { surface: 'read_sentence', answer, input: 'spoken', words: [word], task: readSentenceTask(word, args.english) };
}
