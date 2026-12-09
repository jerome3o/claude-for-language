/**
 * 🎤 Say it in a sentence — on the listening card's ANSWER side (audio → 汉字; docs/STUDY_SESSION.md "Say it in a
 * sentence (the listening card)", docs/INSTANT_FEEDBACK.md). Jerome (Dec 2026): "On the audio cards, since they're
 * getting added first all the time, I want to balance listening with speaking a little bit. Can you add to the card a
 * button that allows me to record a sentence and then gives me like a natural-or-not, Jev-style rating without actually
 * finishing the card, so that I'm able to practise saying it before submitting? … I still want to have to click on the
 * characters … But I want to also make sure that I can say it naturally in a sentence."
 *
 * The pure rules both apps follow (Lab port core `SaySentence.kt`, parity-tested by
 * android-lab/parity/fixtures/say-sentence.ts):
 *
 * - **Where** (`saySentenceApplies`): the listening card (audio_to_hanzi) of a WORD (`noteKind` word: 1–4 characters, no
 *   sentence punctuation), on the answer side only — on the question the live transcript would show the characters he
 *   is meant to pick. A note that is already a sentence has nothing to put in one.
 * - **What a take is** (`saySentenceTake`; Jerome: "say a sentence on this page, or record the word and get feedback if
 *   I said it correctly and if it's natural"): the spoken check against the card (`checkSpokenAnswer`: by hanzi or by
 *   sound, erhua-aware, homophones) — `sentence` when it holds the word (`contains`) with at least
 *   `SENTENCE_ATTEMPT_EXTRA_CHARS` more Chinese characters than the word (the read card's / "Or say a sentence"'s rule);
 *   `word` when it is the word itself, or barely more (accepted or not: "You said" with the pronunciation diff against
 *   the card, as 🎤 Say it practice shows it); `no_word` for a longer take without the word ("Doesn't use 银行 yet").
 * - **The read** of a sentence: "Or say a sentence"'s own request without a picked example (`productionSentenceRequest`
 *   → surface `read_sentence`, the read card's very request, so a cached read is shared); one of the note's example
 *   sentences said = clean, no read. Jev is a ROUTER, never a grade: the row takes `sentenceTone`'s colour and the
 *   instant line says what's off — nothing more.
 * - **The outcome** (`saySentenceOutcome`, analytics `study.sentence_practice` and `practisedNaturally`): clean | flagged
 *   | unsure (the read's route; an example said = clean) | word_right | word_close | word_wrong (the word said alone:
 *   the spoken check's verdict accepted / close / not) | no_word | failed (nothing transcribed, or no read to be had).
 *   null while the read is on its way.
 * - **Practice only**: it never rates, finishes or changes the card — no review event, no FSRS effect, no suggested
 *   rating, no study time; the take is not kept (nothing uploaded but the transcription itself).
 * - **A later "lock Easy"** (not built): `practisedNaturally(tries, cardId)` says whether this card got a clean sentence
 *   in this session — the one question such a setting would ask.
 */
import { checkSpokenAnswer, isAcceptedVerdict, type AnswerVerdict } from '../cards/answer';
import { SENTENCE_ATTEMPT_EXTRA_CHARS, type InstantResult, type InstantRoute } from '../instant-feedback/instant';
import { noteKind } from '../progress/known';

/** The card type it lives on. */
export const SAY_SENTENCE_CARD_TYPE = 'audio_to_hanzi';

/** The words. */
export const SAY_SENTENCE_LABEL = 'Say it — the word or a sentence';
export const SAY_SENTENCE_AGAIN = 'Say it again';
export const SAY_SENTENCE_STOP = 'Stop';
export const SAY_SENTENCE_CHECKING = 'Checking…';
export const SAY_SENTENCE_OFFLINE = 'Needs a connection';
export const SAY_SENTENCE_EMPTY = 'Didn’t catch anything — tap to try again.';
export const saySentenceListening = (word: string) => `Listening… say ${word.trim()}, or a sentence with it`;
export const saySentenceNoWord = (word: string) => `Doesn’t use ${word.trim()} yet`;
/** The quiet line under the button: what it is (and isn't). */
export const SAY_SENTENCE_NOTE = 'Practice — the card isn’t rated.';

/** The action shows on this card: the listening card of a word. */
export function saySentenceApplies(cardType: string, hanzi: string): boolean {
  return cardType === SAY_SENTENCE_CARD_TYPE && noteKind(hanzi) === 'word';
}

export type SaySentenceKind = 'sentence' | 'word' | 'no_word';

const HAN = /\p{Script=Han}/u;
function hanCount(text: string): number {
  let n = 0;
  for (const ch of text) if (HAN.test(ch)) n++;
  return n;
}

/** What a take was (see the file comment), with the spoken check's verdict against the card. */
export function saySentenceTake(args: {
  word: string;
  alternatives?: readonly string[];
  pinyin?: string | null;
  transcript: string;
}): { kind: SaySentenceKind; verdict: AnswerVerdict } {
  const verdict = checkSpokenAnswer(args.transcript, args.word, args.alternatives ?? [], args.pinyin ?? '');
  if (!args.transcript.trim()) return { kind: 'no_word', verdict };
  const extra = hanCount(args.transcript) - hanCount(args.word);
  if (verdict === 'contains' && extra >= SENTENCE_ATTEMPT_EXTRA_CHARS) return { kind: 'sentence', verdict };
  // The word itself (or barely more): said right or not, its pronunciation is checked against the card.
  if (isAcceptedVerdict(verdict) || extra < SENTENCE_ATTEMPT_EXTRA_CHARS) return { kind: 'word', verdict };
  return { kind: 'no_word', verdict };
}

/** The quiet line for a take that is neither the word nor a sentence with it (null = the "You said" row speaks). */
export function saySentenceHint(kind: SaySentenceKind, word: string): string | null {
  return kind === 'no_word' ? saySentenceNoWord(word) : null;
}

export type SaySentenceOutcome = 'clean' | 'flagged' | 'unsure' | 'word_right' | 'word_close' | 'word_wrong' | 'no_word' | 'failed';
export const SAY_SENTENCE_OUTCOMES: readonly SaySentenceOutcome[] = ['clean', 'flagged', 'unsure', 'word_right', 'word_close', 'word_wrong', 'no_word', 'failed'];

/** Where the read of a sentence stands (the apps' instant state: idle / loading / done / none). */
export type SaySentenceRead =
  | { status: 'idle' | 'loading' }
  | { status: 'done'; result: InstantResult | null }
  | { status: 'none' };

/** A take's outcome (see the file comment); null = the read is still on its way. */
export function saySentenceOutcome(args: { kind: SaySentenceKind; verdict: AnswerVerdict; exampleMatch: boolean; read: SaySentenceRead }): SaySentenceOutcome | null {
  if (args.kind === 'no_word') return 'no_word';
  if (args.kind === 'word') return isAcceptedVerdict(args.verdict) ? 'word_right' : args.verdict === 'close' ? 'word_close' : 'word_wrong';
  if (args.exampleMatch) return 'clean';
  const read = args.read;
  if (read.status !== 'done') return read.status === 'none' ? 'failed' : null;
  if (!read.result) return 'failed';
  const route: InstantRoute = read.result.route;
  return route;
}

/** One take on a card this session (the apps keep these in memory). */
export interface SaySentenceTry {
  cardId: string;
  outcome: SaySentenceOutcome;
}

/** This card got a clean sentence in this session (a later "lock Easy" would ask exactly this). */
export function practisedNaturally(tries: readonly SaySentenceTry[], cardId: string): boolean {
  return tries.some((t) => t.cardId === cardId && t.outcome === 'clean');
}

/** How many takes this card has had this session (analytics `attempt_n` of the next one = this + 1). */
export function saySentenceAttempts(tries: readonly SaySentenceTry[], cardId: string): number {
  return tries.filter((t) => t.cardId === cardId).length;
}
