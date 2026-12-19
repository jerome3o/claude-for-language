/**
 * 🎯 Mini goals in the study session (docs/STUDY_SESSION.md "Mini goals"). Jerome (Dec 2026): he does a few cards,
 * gets distracted, switches to something else — he wants a small goal (every 20 cards a little confetti) so he can tell
 * he has done a chunk of work, take five, and come back.
 *
 * - **What counts**: the study day's reviews on this device (every review event since the study day started —
 *   shared/study/studyDay.ts, 4 am by default — those synced from another device included), so leaving and coming
 *   back carries on: 13 done, away, back → the next milestone is still 20, never 33. A card shown again after Again
 *   is rated again, so it counts again (each rating is a review event; Undo takes one back).
 * - **Milestones** are the multiples of the chunk (20, 40, 60 …): a rating that takes today's count from below one to
 *   it or past it reaches it. Each milestone is celebrated once a study day ([MiniGoalMark]): Undo then the same
 *   rating doesn't celebrate 20 twice.
 * - **The setting** "Mini goal" (Settings → Study, per account: `users.mini_goal`, migration 0196): every 10 / 20 / 30
 *   cards, or Off (0). NULL = the default, 20.
 *
 * Pure; the Lab app's port (core/MiniGoal.kt) is parity-tested against it (parity/fixtures/mini-goal.ts).
 */

/** Off: no indicator, no milestone. */
export const MINI_GOAL_OFF = 0;
/** The chips in Settings → Study (+ Off). */
export const MINI_GOAL_CHOICES: readonly number[] = [10, 20, 30];
/** A new account / NULL: every 20 cards. */
export const MINI_GOAL_DEFAULT = 20;

/** A value the setting may hold: 0 (Off), 10, 20 or 30. */
export function isMiniGoalChoice(v: unknown): v is number {
  return typeof v === 'number' && (v === MINI_GOAL_OFF || MINI_GOAL_CHOICES.includes(v));
}

/** The chunk that applies for a stored value (NULL / anything unknown → the default). */
export function miniGoalChunk(stored: number | null | undefined): number {
  return isMiniGoalChoice(stored) ? stored : MINI_GOAL_DEFAULT;
}

/** Where today's count stands against the chunk. */
export interface MiniGoalProgress {
  /** Cards done within the current chunk (0 … chunk − 1). */
  done: number;
  /** The chunk (the goal of each round). */
  of: number;
  /** Whole chunks done today. */
  chunks: number;
  /** Today's count at the next milestone. */
  next: number;
}

/** Today's progress (null when Off). */
export function miniGoalProgress(reviewsToday: number, chunk: number): MiniGoalProgress | null {
  if (!(chunk > 0)) return null;
  const n = Math.max(0, Math.floor(Number.isFinite(reviewsToday) ? reviewsToday : 0));
  const chunks = Math.floor(n / chunk);
  return { done: n - chunks * chunk, of: chunk, chunks, next: (chunks + 1) * chunk };
}

/** The last milestone celebrated: on which study day, at which count. */
export interface MiniGoalMark {
  /** The study day (YYYY-MM-DD, shared/study/studyDay.ts). */
  day: string;
  /** Today's count at that milestone (20, 40 …). */
  reached: number;
}

/**
 * The milestone a rating just reached (today's count [before] → [after]), or null: none crossed, Off, or that
 * milestone (or a later one) was already celebrated today.
 */
export function miniGoalReached(
  before: number,
  after: number,
  chunk: number,
  mark: MiniGoalMark | null | undefined,
  day: string,
): number | null {
  if (!(chunk > 0) || !(after > before)) return null;
  const milestone = Math.floor(after / chunk) * chunk;
  if (milestone <= 0 || milestone <= before) return null;
  if (mark && mark.day === day && mark.reached >= milestone) return null;
  return milestone;
}

/** "7 / 20" (on tap of the indicator). */
export function miniGoalLabel(p: MiniGoalProgress): string {
  return `${p.done} / ${p.of}`;
}

/** Read aloud for the indicator: "Mini goal: 7 of 20 cards". */
export function miniGoalA11y(p: MiniGoalProgress): string {
  return `Mini goal: ${p.done} of ${p.of} cards`;
}

/** The milestone card's title: "🎯 20 done". */
export function miniGoalTitle(chunk: number): string {
  return `🎯 ${chunk} done`;
}

/** Under it: "2 chunks today · 47 left today" ("1 chunk today", "nothing left today"). */
export function miniGoalLine(reached: number, chunk: number, leftToday: number): string {
  const chunks = chunk > 0 ? Math.floor(reached / chunk) : 0;
  const left = Math.max(0, Math.floor(leftToday));
  return `${chunks} ${chunks === 1 ? 'chunk' : 'chunks'} today · ${left === 0 ? 'nothing' : left} left today`;
}

/** The setting's chip: "Off" or "10". */
export function miniGoalChipLabel(chunk: number): string {
  return chunk === MINI_GOAL_OFF ? 'Off' : String(chunk);
}

/** Read aloud on a chip: "Off" or "Every 20 cards". */
export function miniGoalSettingLabel(chunk: number): string {
  return chunk === MINI_GOAL_OFF ? 'Off' : `Every ${chunk} cards`;
}

/** Under the chips. */
export function miniGoalSummary(chunk: number): string {
  return chunk === MINI_GOAL_OFF
    ? 'No mini goals: study runs straight through to the end.'
    : `A small celebration every ${chunk} cards you review today, with a chance to take a break. Your count carries on when you come back.`;
}
