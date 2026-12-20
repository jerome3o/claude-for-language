/**
 * 🎯 Mini goals in the study session (docs/STUDY_SESSION.md "Mini goals"). Jerome (Dec 2026): he does a few cards,
 * gets distracted, switches to something else — he wants a small goal (every 20 cards a little confetti) so he can tell
 * he has done a chunk of work. It never stops him: the next card is up at once, the celebration rides on top.
 *
 * - **What counts** (Jerome: "20 cards that I've finished for the day"): the distinct cards FINISHED in the study day
 *   (shared/study/studyDay.ts, 4 am by default). A rating finishes its card when the scheduler's derived state after it
 *   (`computeCardDues`, the replay every device runs) leaves the card no longer due today — due after the queue's own
 *   "due today" cutoff (`studyCutoffMs` at that moment). Good / Easy that sends it to tomorrow or later counts; Again /
 *   Hard whose short step brings it back later today doesn't, until the card finally leaves today's queue. A card counts
 *   once a day however often it is rated; Undo of the rating that finished it takes it back off.
 * - Rebuilt from the day's review events (and each card's history) on every visit, so leaving and coming back, a
 *   reload, another device's synced reviews all agree: 13 finished, away, back → the next milestone is still 20.
 * - **Milestones** are the multiples of the chunk (20, 40, 60 …): a rating that takes today's count from below one to
 *   it or past it reaches it. Each milestone is celebrated once a study day ([MiniGoalMark]): Undo then the same
 *   rating doesn't celebrate 20 twice.
 * - **The setting** "Mini goal" (Settings → Study, per account: `users.mini_goal`, migration 0196): every 10 / 20 / 30
 *   cards, or Off (0). NULL = the default, 20.
 *
 * Pure; the Lab app's port (core/MiniGoal.kt) is parity-tested against it (parity/fixtures/mini-goal.ts).
 */
import { computeCardDues, isForgetEvent, type ReviewEvent } from '../scheduler/compute-state';
import { studyCutoffMs, type StudyDay } from './studyDay';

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
export function miniGoalProgress(finishedToday: number, chunk: number): MiniGoalProgress | null {
  if (!(chunk > 0)) return null;
  const n = Math.max(0, Math.floor(Number.isFinite(finishedToday) ? finishedToday : 0));
  const chunks = Math.floor(n / chunk);
  return { done: n - chunks * chunk, of: chunk, chunks, next: (chunks + 1) * chunk };
}

/** One rating as the mini goal sees it: its card, when, and when the card is due again after it (derived state). */
export interface MiniGoalRating {
  /** The review event's id (Undo takes this one back). */
  id: string;
  card_id: string;
  reviewed_at_ms: number;
  /** The card's due time right after this rating (`computeCardDues` / the session's replay); null = not scheduled. */
  due_ms: number | null;
}

/**
 * Whether a rating finished its card for [day]: it was made within the day, and the card is no longer due today after
 * it — due after the queue's "due today" cutoff at that moment (`studyCutoffMs`: the day's end, or an hour on if later).
 */
export function miniGoalFinishes(r: Pick<MiniGoalRating, 'reviewed_at_ms' | 'due_ms'>, day: StudyDay): boolean {
  if (!(r.reviewed_at_ms >= day.startMs && r.reviewed_at_ms < day.endMs)) return false;
  return r.due_ms != null && Number.isFinite(r.due_ms) && r.due_ms > studyCutoffMs(r.reviewed_at_ms, day);
}

/** Today's count: the distinct cards with at least one rating that finished them within [day]. */
export function miniGoalFinishedCount(ratings: readonly MiniGoalRating[], day: StudyDay): number {
  const cards = new Set<string>();
  for (const r of ratings) if (miniGoalFinishes(r, day)) cards.add(r.card_id);
  return cards.size;
}

/**
 * One card's ratings within [day], each with the card's due after it — replayed from the card's WHOLE history
 * ([events]: sorted by reviewed_at, forgets merged with `withForgetEvents`; the same replay as computeCardState).
 * Forgets are not ratings and never appear.
 */
export function miniGoalRatingsFromHistory(events: readonly ReviewEvent[], day: StudyDay): MiniGoalRating[] {
  const dues = computeCardDues(events);
  const out: MiniGoalRating[] = [];
  events.forEach((e, i) => {
    if (isForgetEvent(e)) return;
    const at = Date.parse(e.reviewed_at);
    if (!(at >= day.startMs && at < day.endMs)) return;
    out.push({ id: e.id, card_id: e.card_id, reviewed_at_ms: at, due_ms: dues[i]?.due_ms ?? null });
  });
  return out;
}

/**
 * The session's list after one more rating (the same id replaces) — only [day]'s ratings are kept, so a session that
 * runs over the rollover starts the new day from zero.
 */
export function miniGoalWithRating(ratings: readonly MiniGoalRating[], r: MiniGoalRating, day: StudyDay): MiniGoalRating[] {
  return [...ratings.filter((x) => x.id !== r.id && x.reviewed_at_ms >= day.startMs && x.reviewed_at_ms < day.endMs), r];
}

/** The session's list after Undo of rating [id]. */
export function miniGoalWithoutRating(ratings: readonly MiniGoalRating[], id: string): MiniGoalRating[] {
  return ratings.filter((x) => x.id !== id);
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

/** The banner over the next card at a milestone: "🎯 20 done · 47 left today" ("nothing left today"). */
export function miniGoalBanner(reached: number, leftToday: number): string {
  const left = Math.max(0, Math.floor(leftToday));
  return `🎯 ${Math.max(0, Math.floor(reached))} done · ${left === 0 ? 'nothing' : left} left today`;
}

/** Read aloud when the banner appears: "Mini goal reached: 20 cards finished today. 47 left today." */
export function miniGoalBannerA11y(reached: number, leftToday: number): string {
  const left = Math.max(0, Math.floor(leftToday));
  return `Mini goal reached: ${Math.max(0, Math.floor(reached))} cards finished today. ${left === 0 ? 'Nothing' : left} left today.`;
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
    : `A small celebration every ${chunk} cards you finish for the day, without stopping you: the next card is already up. Your count carries on when you come back.`;
}
