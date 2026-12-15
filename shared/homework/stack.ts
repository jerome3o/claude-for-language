/**
 * 📚 THE HOMEWORK STACK (experimental) — every open homework lesson's exercises mashed into ONE pool,
 * done like flashcards: one exercise per card, pick it up and put it down any time
 * (docs/HOMEWORK.md "Homework stack (experimental)").
 *
 * Jerome (Dec 2026), with ~14 overdue homeworks and custom lessons: "the list feels like too much" —
 * he wants homework to feel like flashcards, a stack he can do 1–2 cards of at a time; skip the
 * preambles (an explanation only once he gets a few wrong); everything mashed together as
 * "N exercises"; missed ones back a few cards later, not piled up at the end; no "talk for a minute"
 * cards; keep some of each lesson's order "but not super tied to that".
 *
 * It is a VIEW over the existing assignments (nothing migrated, nothing deleted): when every pooled
 * exercise of a lesson has been answered right, the app records that lesson's completion through the
 * ordinary path (its attempt, outcome and homework `done`), so the tutor sees it exactly as before.
 *
 * - **What is pooled** (`stackExercises`): a lesson's scored exercises — never its notes (the
 *   intro / explanation screens, offered on demand instead) and never the free-speaking
 *   "talk for a minute" type (`STACK_HIDDEN_TYPES`: `oral_expression`). With "Skip handwriting",
 *   write_handwriting is left out as in every run.
 * - **The order** (`stackOrder`): sources oldest / most overdue first (due date, then sent, then id);
 *   `STACK_WINDOW` sources are interleaved at a time, one exercise from each in turn, each keeping
 *   its own order (so a lesson still builds up); when one runs out the next oldest joins. Deterministic.
 * - **Missed cards come back** (`answerStack`): a wrong answer puts the exercise back
 *   `STACK_RETRY_GAP` (3) cards later — at the end when fewer remain. It is done once answered right.
 * - **Explanations on demand**: after `STACK_EXPLAIN_AFTER` (2) misses from one lesson in the stack its
 *   explanation is offered once (`explain`); `stackExplanation` picks which notes explain an exercise.
 * - **Later ›** (`laterStack`): a card he can't do now goes to the bottom, no miss.
 * - **Saved after every answer** and reconciled with the live pool when it opens again
 *   (`reconcileStack`): it resumes where he was; lessons finished elsewhere drop out, new ones join
 *   at the end.
 *
 * Pure; the Lab app's port (core/…/HomeworkStack.kt) is parity-tested against it
 * (android-lab/parity/fixtures/homework-stack.ts).
 */
import type { CustomLessonSpec } from '../lesson/types';
import type { ExerciseAttempt, LessonAttemptData } from '../lesson/attempt';
import { exerciseKey, lessonSteps, type LessonStepOptions } from '../study/lessonRun';
import { runOutcome, type LessonRunOutcome } from '../study/lessonRevision';
import { compareDue } from './due';
import type { StudyFeel } from '../study/hardMode';
import type { LessonFeelMoment } from '../lesson/feedback';
import { resultStateOf } from '../study/resultState';
import { RIGHT_MOMENT_PIECES } from '../study/rightMoment';

// ============ The rules' numbers ============

/**
 * Exercise types the stack leaves out: free speaking "talk for a minute" — `oral_expression` (a recorded
 * answer of ~30 s – 2 min, "Answer out loud"). Jerome doesn't like them; they stay in the lesson itself
 * (By assignment), and a lesson finished through the stack completes without them.
 */
export const STACK_HIDDEN_TYPES: readonly string[] = ['oral_expression'];
/** A missed exercise comes back this many cards later (at the end when fewer remain). */
export const STACK_RETRY_GAP = 3;
/** How many lessons are interleaved at a time (oldest first). */
export const STACK_WINDOW = 3;
/** Misses from one lesson in the stack before its explanation is offered. */
export const STACK_EXPLAIN_AFTER = 2;
/** The stack's route (both apps). */
export const HOMEWORK_STACK_ROUTE = '/homework-stack';
/** The stack's icon and name. */
export const HOMEWORK_STACK_ICON = '📚';
export const HOMEWORK_STACK_TITLE = 'Homework stack';

// ============ The pool ============

/** One exercise of a lesson, by its place (section, index). */
export interface StackExercise {
  section: number;
  index: number;
  type: string;
}

/** A lesson in the pool: an open homework lesson (tutor's or self-set) or a new lesson a tutor sent. */
export interface StackSource {
  /** The lesson id — completion is per lesson (any assignment on it is done with it). */
  id: string;
  /** The open assignment it comes from (null: a lesson sent for long-term review). */
  assignment_id: string | null;
  /** 'YYYY-MM-DD' (null = no due date: after every dated one). */
  due_date: string | null;
  /** When it was sent / set (ISO); orders sources with the same due date. */
  created_at: string;
  /** Its pooled exercises (`stackExercises`), in lesson order. */
  exercises: StackExercise[];
}

/** One card of the stack. */
export interface StackItem {
  /** `<lesson id>#s<section>e<index>` */
  key: string;
  source_id: string;
  assignment_id: string | null;
  section: number;
  index: number;
  type: string;
}

/** Is this exercise type left out of the stack? */
export function stackHides(type: string): boolean {
  return STACK_HIDDEN_TYPES.includes(type);
}

/**
 * A lesson's exercises that go into the stack, in lesson order: the scored ones (never the notes), minus
 * `STACK_HIDDEN_TYPES`, minus handwriting when it is skipped.
 */
export function stackExercises(spec: Pick<CustomLessonSpec, 'sections'>, opts: LessonStepOptions = {}): StackExercise[] {
  return lessonSteps(spec, null, opts)
    .filter((st) => st.scored && !stackHides(st.type))
    .map((st) => ({ section: st.section, index: st.index, type: st.type }));
}

/** A card's key. */
export function stackItemKey(sourceId: string, section: number, index: number): string {
  return `${sourceId}#${exerciseKey(section, index)}`;
}

/** The lesson's own exercise key of a card ("L1#s0e3" → "s0e3"). */
export function stackExerciseKey(itemKey: string): string {
  const i = itemKey.lastIndexOf('#');
  return i < 0 ? itemKey : itemKey.slice(i + 1);
}

/** Code-unit order (the Kotlin port's String.compareTo). */
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Oldest / most overdue first: due date (none last), then when it was sent, then id. */
export function compareStackSources(a: StackSource, b: StackSource): number {
  return compareDue(a.due_date, b.due_date) || cmp(a.created_at, b.created_at) || cmp(a.id, b.id);
}

/**
 * The stack's order: the oldest `window` lessons interleaved one exercise at a time (each in its own
 * order); a lesson that runs out makes room for the next oldest. Lessons with nothing to pool are left out.
 */
export function stackOrder(sources: readonly StackSource[], window: number = STACK_WINDOW): StackItem[] {
  const w = Math.max(1, Math.floor(window));
  const waiting = sources.filter((s) => s.exercises.length > 0).slice().sort(compareStackSources).map((s) => ({ s, next: 0 }));
  const out: StackItem[] = [];
  let active = waiting.splice(0, w);
  while (active.length > 0) {
    const still: typeof active = [];
    for (const a of active) {
      const ex = a.s.exercises[a.next++];
      out.push({ key: stackItemKey(a.s.id, ex.section, ex.index), source_id: a.s.id, assignment_id: a.s.assignment_id, section: ex.section, index: ex.index, type: ex.type });
      if (a.next < a.s.exercises.length) still.push(a);
    }
    active = still;
    while (active.length < w && waiting.length > 0) active.push(waiting.shift()!);
  }
  return out;
}

// ============ Where the stack stands ============

export interface StackState {
  /** Cards still to answer, the next first. */
  queue: string[];
  /** Cards answered right in the stack. */
  done: string[];
  /** Cards missed and not answered right since (they show "🔁 Back again"). */
  missed: string[];
  /** Misses in the stack, by lesson. */
  misses: Record<string, number>;
  /** Lessons whose explanation was offered after STACK_EXPLAIN_AFTER misses (offered once). */
  offered: string[];
  /** Answers given in the stack. */
  answered: number;
}

export const NEW_STACK: Readonly<StackState> = Object.freeze({ queue: [], done: [], missed: [], misses: {}, offered: [], answered: 0 });

/**
 * The saved stack against today's pool: cards still in the pool keep their place (and their misses);
 * cards of lessons finished elsewhere drop out; cards new to the pool join at the end in stack order.
 */
export function reconcileStack(items: readonly StackItem[], saved: StackState | null | undefined): StackState {
  const keys = new Set(items.map((i) => i.key));
  const sources = new Set(items.map((i) => i.source_id));
  const s = saved ?? NEW_STACK;
  const done = uniq((s.done ?? []).filter((k) => keys.has(k)));
  const doneSet = new Set(done);
  const queue = uniq((s.queue ?? []).filter((k) => keys.has(k) && !doneSet.has(k)));
  const inQueue = new Set(queue);
  for (const it of items) if (!inQueue.has(it.key) && !doneSet.has(it.key)) queue.push(it.key);
  const queued = new Set(queue);
  const misses: Record<string, number> = {};
  for (const id of Object.keys(s.misses ?? {}).sort()) {
    const n = s.misses[id];
    if (sources.has(id) && typeof n === 'number' && n > 0) misses[id] = Math.floor(n);
  }
  return {
    queue,
    done,
    missed: uniq((s.missed ?? []).filter((k) => queued.has(k))),
    misses,
    offered: uniq((s.offered ?? []).filter((id) => sources.has(id))),
    answered: Math.max(0, Math.floor(s.answered ?? 0)),
  };
}

function uniq(list: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const k of list) {
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(k);
  }
  return out;
}

/** The card on top; null when the stack is empty. */
export function stackCurrent(state: StackState): string | null {
  return state.queue[0] ?? null;
}

/** Every card of a lesson answered right in the stack (a lesson with no cards never is). */
export function stackSourceDone(state: StackState, items: readonly StackItem[], sourceId: string): boolean {
  const mine = items.filter((i) => i.source_id === sourceId);
  if (mine.length === 0) return false;
  const done = new Set(state.done);
  return mine.every((i) => done.has(i.key));
}

export interface StackAnswer {
  state: StackState;
  /** A lesson whose explanation to offer now (its STACK_EXPLAIN_AFTER-th miss), else null. */
  explain: string | null;
  /** A lesson this answer finished (every card right): record its completion. */
  completed: string | null;
  /** A miss: how many cards come before it again (null on a right answer). */
  back_in: number | null;
  /** A miss put back at the end because fewer than STACK_RETRY_GAP other cards were left. */
  at_end: boolean;
}

/**
 * One answer on card `key` (normally the top one). Right → done (and the lesson finished when it was its
 * last card). Wrong → back `STACK_RETRY_GAP` cards later (at the end when fewer remain), one more miss for
 * its lesson, and its explanation offered on the STACK_EXPLAIN_AFTER-th miss. A key not in the queue
 * changes nothing.
 */
export function answerStack(state: StackState, items: readonly StackItem[], key: string, right: boolean): StackAnswer {
  const at = state.queue.indexOf(key);
  if (at < 0) return { state, explain: null, completed: null, back_in: null, at_end: false };
  const item = items.find((i) => i.key === key);
  const sourceId = item?.source_id ?? '';
  const rest = state.queue.filter((k) => k !== key);
  if (right) {
    const next: StackState = {
      ...state,
      queue: rest,
      done: state.done.includes(key) ? [...state.done] : [...state.done, key],
      missed: state.missed.filter((k) => k !== key),
      misses: { ...state.misses },
      offered: [...state.offered],
      answered: state.answered + 1,
    };
    const completed = item && stackSourceDone(next, items, sourceId) ? sourceId : null;
    return { state: next, explain: null, completed, back_in: null, at_end: false };
  }
  const pos = Math.min(STACK_RETRY_GAP, rest.length);
  const queue = [...rest.slice(0, pos), key, ...rest.slice(pos)];
  const misses = { ...state.misses };
  if (sourceId) misses[sourceId] = (misses[sourceId] ?? 0) + 1;
  let explain: string | null = null;
  const offered = [...state.offered];
  if (sourceId && misses[sourceId] >= STACK_EXPLAIN_AFTER && !offered.includes(sourceId)) {
    offered.push(sourceId);
    explain = sourceId;
  }
  const next: StackState = {
    queue,
    done: [...state.done],
    missed: state.missed.includes(key) ? [...state.missed] : [...state.missed, key],
    misses,
    offered,
    answered: state.answered + 1,
  };
  return { state: next, explain, completed: null, back_in: pos, at_end: rest.length < STACK_RETRY_GAP };
}

/**
 * "Later ›": the card goes to the bottom of the stack — no miss, nothing recorded. The way out of a card
 * he can't do right now (no microphone on the train, a check that needs a connection).
 */
export function laterStack(state: StackState, key: string): StackState {
  if (!state.queue.includes(key) || state.queue.length < 2) return state;
  return { ...state, queue: [...state.queue.filter((k) => k !== key), key] };
}

// ============ Explanations on demand ============

/**
 * The notes that explain an exercise (lesson keys, in order): the notes before it in its own section;
 * else every note of the nearest earlier section that has some; else every note of the lesson.
 * Empty = the lesson explains nothing (no Explain button).
 */
export function stackExplanation(spec: Pick<CustomLessonSpec, 'sections'>, section: number, index: number): string[] {
  const notesOf = (si: number, before = Infinity): string[] => {
    const out: string[] = [];
    (spec.sections[si]?.exercises ?? []).forEach((ex, i) => {
      if (i < before && ex.type === 'note') out.push(exerciseKey(si, i));
    });
    return out;
  };
  const own = notesOf(section, index);
  if (own.length > 0) return own;
  for (let si = Math.min(section - 1, spec.sections.length - 1); si >= 0; si--) {
    const n = notesOf(si);
    if (n.length > 0) return n;
  }
  const all: string[] = [];
  spec.sections.forEach((_, si) => all.push(...notesOf(si)));
  return all;
}

// ============ A lesson finished in the stack ============

export interface StackLessonResult {
  /** First-answer points / possible (the player's score). */
  correct: number;
  total: number;
  attempt: LessonAttemptData;
  outcome: LessonRunOutcome;
}

/**
 * A lesson's answers in the stack (its attempt rows, in the order given — retries numbered `retry: n`
 * like the lesson player's) as one finished run: score from the first answers, time = the sum of its
 * rows, outcome = what was missed first time (shared/study/lessonRevision.ts — a lesson with misses
 * comes back as a revision in a week, as always).
 */
export function stackLessonResult(rows: readonly ExerciseAttempt[], startedAt: string): StackLessonResult {
  let correct = 0;
  let total = 0;
  let duration = 0;
  for (const r of rows) {
    duration += Math.max(0, r.duration_ms || 0);
    if ((r.retry ?? 0) > 0 || r.correct === null || r.correct === undefined) continue;
    correct += r.points || 0;
    total += r.max_points || 0;
  }
  const attempt: LessonAttemptData = { started_at: startedAt, duration_ms: duration, exercises: [...rows] };
  return { correct, total, attempt, outcome: runOutcome(attempt) ?? { keys: [], missed: [] } };
}

// ============ The card turns round (the answer's feel) ============

/*
 * Jerome (Dec 2026): "when you submit an answer, I kind of want the card to spin round like it does in the other view
 * … a little bit of haptics and like something good or bad … a small confetti." The card on top is ONE card: when the
 * exercise shows its answer side it turns round (the study card's flip), and its verdict is shown ON THE CARD —
 * right: a small confetti burst from the card + the success feel; close (almost / partly right): the nearly tick;
 * wrong: a short shake + the miss feel. The card wears the verdict's colour and its icon (✓ ≈ ✗ — never colour
 * alone). The exercise's own banner burst / feel step aside in the stack, so nothing is felt twice. Only the FIRST
 * verdict on a showing counts (the device's, else Claude's when it lands); the turn happens once. Reduce motion: no
 * turn, no shake, no confetti — the colour, the icon and the feel stay. Nothing here waits: the next card is never held.
 */

/** What the card on top showed: its answer side (no verdict yet), or a verdict. */
export type StackCardSignal = 'shown' | 'right' | 'close' | 'wrong';
export const STACK_CARD_SIGNALS: readonly StackCardSignal[] = ['shown', 'right', 'close', 'wrong'];
export type StackCardVerdict = Exclude<StackCardSignal, 'shown'>;

/** One showing of a card: turned to its answer side yet, and its verdict (the first one). */
export interface StackCardFace {
  flipped: boolean;
  verdict: StackCardVerdict | null;
}

export const STACK_CARD_FRONT: Readonly<StackCardFace> = Object.freeze({ flipped: false, verdict: null });

/** What a signal does to the card. */
export interface StackCardMoment {
  face: StackCardFace;
  /** Turn the card round now. */
  flip: boolean;
  /** The StudyFeel to play (haptic + its sound). */
  feel: StudyFeel | null;
  /** Confetti pieces from the card (0 = none). */
  confetti: number;
  /** A short shake of the card. */
  shake: boolean;
}

/** The card's verdict → its feel. */
const STACK_VERDICT_FEEL: Record<StackCardVerdict, StudyFeel> = { right: 'success', close: 'nearly', wrong: 'miss' };

export function stackCardMoment(face: StackCardFace, signal: StackCardSignal, reduceMotion = false): StackCardMoment {
  const flip = !face.flipped && !reduceMotion;
  if (signal === 'shown' || face.verdict !== null) {
    return { face: face.flipped ? face : { ...face, flipped: true }, flip, feel: null, confetti: 0, shake: false };
  }
  return {
    face: { flipped: true, verdict: signal },
    flip,
    feel: STACK_VERDICT_FEEL[signal],
    confetti: signal === 'right' && !reduceMotion ? RIGHT_MOMENT_PIECES : 0,
    shake: signal === 'wrong' && !reduceMotion,
  };
}

/**
 * The card goes (Continue / ✓ Got it): felt only when it showed no verdict — a self-assessed "✓ Got it" is felt as it
 * goes; a miss he called himself is not rubbed in, and a verdict already felt is never felt again.
 */
export function stackAdvanceFeel(face: StackCardFace, correct: boolean | null): StudyFeel | null {
  return face.verdict === null && correct === true ? 'success' : null;
}

/** Any surface's verdict word (Claude's correct / almost / wrong, a sentence's right / close …) → a signal; waiting → none. */
export function stackSignalOf(verdict: string | null | undefined): StackCardVerdict | null {
  const state = resultStateOf(verdict);
  return state === 'pending' ? null : state;
}

/**
 * A lesson feedback moment (shared/lesson/feedback.ts) → the card's verdict, for the moments the CARD owns in the stack;
 * 🎤 Say it again (practice) keeps its own feel, and Claude's "not right" comes with its verdict word (`stackSignalOf`).
 */
export function stackSignalOfMoment(moment: LessonFeelMoment): StackCardVerdict | null {
  switch (moment) {
    case 'checked_right':
    case 'matched_answer':
    case 'claude_right':
      return 'right';
    case 'checked_wrong':
      return 'wrong';
    default:
      return null;
  }
}

/** A result banner (✓ Correct / ✗ Not quite / "3/5 right") → the card's verdict: partly right is close. */
export function stackBannerSignal(ok: boolean, partial = false): StackCardVerdict {
  return ok ? 'right' : partial ? 'close' : 'wrong';
}

// ============ Words ============

const plural = (n: number, one: string, other: string) => `${n} ${n === 1 ? one : other}`;

/** "18 exercises" */
export function stackCountLabel(n: number): string {
  return plural(Math.max(0, n), 'exercise', 'exercises');
}

/** The entry: "Homework stack · 18 exercises". */
export function stackEntryLabel(n: number): string {
  return `${HOMEWORK_STACK_TITLE} · ${stackCountLabel(n)}`;
}

/** The counter on the card: "18 exercises left". */
export function stackLeftLabel(n: number): string {
  return `${stackCountLabel(n)} left`;
}

/** After a miss: "Back in 3 cards" · "Back at the end" · "Try it again now" (the last card). */
export function stackBackLine(backIn: number, atEnd: boolean): string {
  if (backIn <= 0) return 'Try it again now';
  if (atEnd) return 'Back at the end';
  return `Back in ${backIn} ${backIn === 1 ? 'card' : 'cards'}`;
}

/** The offer after two misses from one lesson. */
export function stackExplainOffer(title: string): string {
  return `Two misses from “${title}” — want its explanation?`;
}

/** A lesson finished through the stack. */
export function stackLessonDoneLine(title: string): string {
  return `✓ “${title}” done — it counts as homework`;
}

/** The empty stack. */
export const STACK_EMPTY_TITLE = 'Stack cleared 🎉';
export const STACK_EMPTY_LINE = 'No homework exercises left. Word lists, readers and links are under By assignment.';
