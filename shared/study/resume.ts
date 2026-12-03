/**
 * Study has no "sessions" any more: today's queue IS the session (it is always rebuilt from
 * today's review events), so leaving Study never ends anything. What leaving must not lose is
 * the card that was on screen — possibly already revealed, with a typed answer or a recording
 * on it. The study screen saves a resume point whenever that card's state changes and, when
 * Study opens again, shows that card first (still revealed, same answer) — as long as it is
 * the same day, the same deck scope, and the card is still due in today's queue (a sync may
 * have brought in its review from another device, or the day rolled over).
 *
 * Pure; the Lab app's port (core/StudyResume.kt) is parity-tested against it. docs/STUDY_SESSION.md.
 */

/**
 * The point's shape version. 2 (Nov 2026) = it says how the answer was given (`answer_mode`) and carries
 * what the answer side shows for a SPOKEN answer — the transcript, the read card's take — so a reload / a
 * process the system killed brings the card back with its "You said" box, never as a typed answer.
 * A point without `v` is older: see `restoredAnswer`.
 */
export const RESUME_POINT_VERSION = 2;

/**
 * How the card's answer was given: typed into the box, spoken (🎤 Say it on a typing card — checked in
 * spoken mode, the "You said" row), or a read card's take (its "You said" box).
 */
export type ResumeAnswerMode = 'typed' | 'spoken' | 'take';

/** The one card type answered by a take (read aloud) — every other card type is a typing card. */
export const READ_CARD_TYPE = 'hanzi_to_meaning';

export interface StudyResumePoint {
  /** `RESUME_POINT_VERSION` when saved (absent = an older point). */
  v?: number;
  /** Local date (YYYY-MM-DD) the point was saved on. */
  day: string;
  /** The deck the study screen was opened for, or 'all'. */
  scope: string;
  card_id: string;
  /** The answer side had been shown (the ratings were up). */
  revealed: boolean;
  /** What was typed ('' = nothing). */
  answer: string;
  /** Time spent on the card before leaving (the review's time_spent_ms continues from it). */
  elapsed_ms: number;
  /** The Sentence round was on screen (shared/study/sentenceRound.ts): it comes back, not the question. */
  round_open?: boolean;
  /** The round's exercises / the answer side's rows said right on this showing (the gate's count). */
  sentences_right?: string[];
  /** Hard mode (shared/study/hardMode.ts): the question's own answer was checked and its result was up (✓ / ✗ Try again). */
  feedback_open?: boolean;
  /** Hard mode: he looked at the answer before getting it right — Good / Easy stay locked on this showing. */
  gave_up?: boolean;
  /** The Sentence round's exercises as shown + each one's last result (the answer side marks them; the round comes back the same). */
  round_log?: { id: string; result?: 'right' | 'close' | 'wrong' | null }[];
  /**
   * A listening card's "Listen in context" rows as this showing offered them (shared/study/listenContext.ts
   * `pickListenRows`): the question comes back with the same sentences in the same order, and the answer
   * side's list follows it (shared/study/answerOrder.ts).
   */
  listen_shown?: string[];
  /** How `answer` (a typing card) / the take (a read card) was given; absent = nothing given, or an older point. */
  answer_mode?: ResumeAnswerMode;
  /**
   * A typing card's answer as SPOKEN (the transcript): checked in spoken mode (homophones count by sound) while the
   * box still holds exactly it, shown as the "You said" row with "🎤 Say it again".
   */
  spoken_text?: string;
  /** The spoken answer went through the review step. */
  spoken_reviewed?: boolean;
  /** "Or say a sentence": the English example picked on the question (its row key). */
  example_key?: string;
  /**
   * "Or say a sentence": the English examples as this showing offered them, in order (shared/study/productionSentence.ts
   * `productionShownKeys`): the question comes back with the same list, never re-picked.
   */
  production_shown?: string[];
  /** "🎤 Say it" practice on the answer side: the last transcript ("You said" only, never the answer). */
  practice_said?: string;
  /** A read card's take: its transcript (the "You said" box is worked out from it again, with the card). */
  take_transcript?: string;
}

/** What the card on screen comes back with, answer-wise (`restoredAnswer`). */
export interface RestoredAnswer {
  /** The typing box's text ('' on a read card — a read card never has a typed answer). */
  answer: string;
  /** How it was given ('none' = nothing yet). */
  mode: ResumeAnswerMode | 'none';
  /** A typing card's spoken transcript (`mode` 'spoken'), else null. */
  spokenText: string | null;
  spokenReviewed: boolean;
  exampleKey: string | null;
  practiceSaid: string | null;
  /** A read card's take transcript (`mode` 'take'), else null. */
  takeTranscript: string | null;
}

function text(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null;
}

/**
 * The answer a resumed card starts from, for its card type. A read card never gets a typed answer: its take's
 * transcript comes back as the "You said" box (an older point's `answer` on a read card is taken as that
 * transcript). A typing card's answer is spoken when the point says so (`answer_mode` 'spoken' + its transcript);
 * an older point can't say how it was given, so it stays typed.
 */
export function restoredAnswer(point: StudyResumePoint | null | undefined, cardType: string): RestoredAnswer {
  const none: RestoredAnswer = { answer: '', mode: 'none', spokenText: null, spokenReviewed: false, exampleKey: null, practiceSaid: null, takeTranscript: null };
  if (!point) return none;
  const answer = typeof point.answer === 'string' ? point.answer : '';
  if (cardType === READ_CARD_TYPE) {
    const take = text(point.take_transcript) ?? text(answer);
    return { ...none, mode: take ? 'take' : 'none', takeTranscript: take ? take.trim() : null };
  }
  const practiceSaid = text(point.practice_said);
  const exampleKey = text(point.example_key);
  const base = { ...none, answer, practiceSaid, exampleKey };
  if (!answer.trim()) return base;
  const spoken = point.answer_mode === 'spoken' ? (text(point.spoken_text) ?? answer).trim() : null;
  if (spoken) return { ...base, mode: 'spoken', spokenText: spoken, spokenReviewed: !!point.spoken_reviewed };
  return { ...base, mode: 'typed' };
}

/**
 * The answer fields of a point being saved (`v`, `answer_mode`, the transcripts) — the fields `restoredAnswer`
 * reads back. `spokenText` counts only while the box still holds exactly it (an edited transcript is typed).
 */
export function resumeAnswerFields(input: {
  cardType: string;
  answer: string;
  spokenText?: string | null;
  spokenReviewed?: boolean;
  exampleKey?: string | null;
  practiceSaid?: string | null;
  takeTranscript?: string | null;
}): Pick<StudyResumePoint, 'v' | 'answer_mode' | 'spoken_text' | 'spoken_reviewed' | 'example_key' | 'practice_said' | 'take_transcript'> {
  const out: Pick<StudyResumePoint, 'v' | 'answer_mode' | 'spoken_text' | 'spoken_reviewed' | 'example_key' | 'practice_said' | 'take_transcript'> = { v: RESUME_POINT_VERSION };
  if (input.cardType === READ_CARD_TYPE) {
    const take = text(input.takeTranscript);
    if (take) { out.answer_mode = 'take'; out.take_transcript = take.trim(); }
    return out;
  }
  const answer = input.answer.trim();
  const spoken = text(input.spokenText);
  if (answer) {
    if (spoken && spoken.trim() === answer) {
      out.answer_mode = 'spoken';
      out.spoken_text = spoken.trim();
      if (input.spokenReviewed) out.spoken_reviewed = true;
    } else out.answer_mode = 'typed';
  }
  const example = text(input.exampleKey);
  if (example) out.example_key = example;
  const practice = text(input.practiceSaid);
  if (practice) out.practice_said = practice;
  return out;
}

/** The scope key for a deck id (undefined / null = all decks). */
export function studyScope(deckId: string | null | undefined): string {
  return deckId ? deckId : 'all';
}

/**
 * The card to show first when Study opens: the saved card if it is still due today in this
 * scope, else null (pick as usual).
 */
export function resumeCardId(
  point: StudyResumePoint | null | undefined,
  day: string,
  scope: string,
  queueCardIds: readonly string[],
): string | null {
  if (!point || point.day !== day || point.scope !== scope) return null;
  return queueCardIds.includes(point.card_id) ? point.card_id : null;
}

/** Elapsed time to carry over (never negative, never more than an hour — a card left open all day isn't 8 h of work). */
export const RESUME_MAX_ELAPSED_MS = 3_600_000;
export function resumeElapsedMs(point: StudyResumePoint | null | undefined): number {
  const ms = point?.elapsed_ms ?? 0;
  if (!(ms > 0)) return 0;
  return Math.min(Math.round(ms), RESUME_MAX_ELAPSED_MS);
}
