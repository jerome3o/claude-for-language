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
 * - **Missed cards come back** (`answerStack`): a wrong answer puts the exercise back a random-looking
 *   3–10 cards later (`stackRetryGap`: an FNV-1a hash of the card + how many answers the stack has had, so
 *   both apps agree) — at the end when fewer remain. It is done once answered right.
 * - **Revisions folded in** (Jerome, Dec 2026: "have those as green cards … some customizable amount of
 *   revisions that you can get each day"): up to `revisions` ("Revisions in the homework stack a day",
 *   default 5, 0 = off) exercises of the mini lesson revisions due join the stack each study day
 *   (`stackRevisionSource` / `stackRevisionItems`: most overdue first, a lesson's revision in its own
 *   order; `reconcileStack` admits them, spread through the queue — never more than that many waiting).
 *   A lesson's revision is recorded — as ONE run of it, through the ordinary completion — once every
 *   exercise of its revision (as pooled) is answered right in the stack, possibly over several days;
 *   outcome = what was missed first time (docs/HOMEWORK.md "Homework stack").
 * - **Counts** (`stackCounts`): blue = new, red = missed and coming back, green = revisions — like the
 *   flashcards' new / learning / review.
 * - **Explanations on demand** (💡 Explain on the card): `stackExplanation` picks which notes explain an
 *   exercise. (The automatic offer after two misses is gone: Jerome saw it too often.)
 * - **Later ›** (`laterStack`): a card he can't do now goes to the bottom, no miss.
 * - **Saved after every answer** and reconciled with the live pool when it opens again
 *   (`reconcileStack`): it resumes where he was; lessons finished elsewhere drop out, new ones join
 *   at the end.
 *
 * - **What matters first** (shared/homework/priorities.ts): an assignment can carry a level per exercise
 *   (high / medium / low / set aside). `reconcileStack` keeps new homework cards high → medium → low and
 *   leaves the set-aside ones out of the queue; they stay in the pool, so their lesson isn't done without them.
 *
 * Pure; the Lab app's port (core/…/HomeworkStack.kt) is parity-tested against it
 * (android-lab/parity/fixtures/homework-stack.ts).
 */
import type { CustomLessonSpec } from '../lesson/types';
import { priorityOf, priorityRank, type ExercisePriorities, type PriorityLevel } from './priorities';
import type { ExerciseAttempt, LessonAttemptData } from '../lesson/attempt';
import { exerciseKey, lessonSteps, type LessonStepOptions } from '../study/lessonRun';
import { fnv1a32, runOutcome, type LessonRunOutcome } from '../study/lessonRevision';
import { poolLessonEndLine } from '../study/revisionPool';
import { compareDue } from './due';
import type { StudyFeel } from '../study/studyFeel';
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
/** A missed exercise comes back between this many… */
export const STACK_RETRY_MIN = 3;
/** …and this many cards later (`stackRetryGap`; at the end when fewer remain). */
export const STACK_RETRY_MAX = 10;
/** How many lessons are interleaved at a time (oldest first). */
export const STACK_WINDOW = 3;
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
  /** The lesson it records into (defaults to `id`; a revision source's id carries its run, see `stackRevisionSourceId`). */
  lesson_id?: string;
  /** A mini lesson revision due (a green card), not homework. */
  revision?: boolean;
  /** Its assignment's levels (shared/homework/priorities.ts). */
  priorities?: ExercisePriorities | null;
}

/** One card of the stack. */
export interface StackItem {
  /** `<source id>#s<section>e<index>` */
  key: string;
  source_id: string;
  /** The lesson whose exercise it is (a homework source's id; a revision's lesson). */
  lesson_id: string;
  assignment_id: string | null;
  section: number;
  index: number;
  type: string;
  /** A revision card (green). */
  revision: boolean;
  /** How much it matters (absent = no level set: as medium). */
  level?: PriorityLevel;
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
      out.push(itemOf(a.s, ex));
      if (a.next < a.s.exercises.length) still.push(a);
    }
    active = still;
    while (active.length < w && waiting.length > 0) active.push(waiting.shift()!);
  }
  return out;
}

function itemOf(s: StackSource, ex: StackExercise): StackItem {
  const level = s.revision ? null : priorityOf(s.priorities, ex.section, ex.index);
  return {
    ...(level ? { level } : {}),
    key: stackItemKey(s.id, ex.section, ex.index),
    source_id: s.id,
    lesson_id: s.lesson_id ?? s.id,
    assignment_id: s.assignment_id,
    section: ex.section,
    index: ex.index,
    type: ex.type,
    revision: !!s.revision,
  };
}

// ============ Revisions (green cards) ============

/** "Revisions in the homework stack a day": this many by default (Jerome: "maybe just start with … 5"). */
export const STACK_REVISIONS_DEFAULT = 5;
/** …at most this many (a sanity cap on what the server stores). */
export const STACK_REVISIONS_MAX = 50;
/** Off: no revision cards in the stack. */
export const STACK_REVISIONS_OFF = 0;
/** Settings' choices (plus Off). */
export const STACK_REVISIONS_CHOICES: readonly number[] = [3, 5, 10, 20];

/** A value the setting may hold: a whole number 0 (Off) … STACK_REVISIONS_MAX. */
export function isStackRevisionsChoice(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= STACK_REVISIONS_MAX;
}

/** The stored value (`users.stack_revisions_a_day`, NULL = default) as a count; 0 = Off. */
export function stackRevisionsADay(stored: unknown): number {
  return isStackRevisionsChoice(stored) ? stored : STACK_REVISIONS_DEFAULT;
}

/** The setting's words: "5 a day" · "Off". */
export function stackRevisionsLabel(n: number): string {
  return n === STACK_REVISIONS_OFF ? 'Off' : `${n} a day`;
}

/** The line under the setting. */
export function stackRevisionsSummary(n: number): string {
  if (n === STACK_REVISIONS_OFF) return "Off — the stack holds homework only. Revisions stay in Today's revision.";
  return `Up to ${n} ${n === 1 ? 'exercise' : 'exercises'} a day from your lesson revisions join the 📚 Homework stack as green cards, most overdue first. A lesson's revision counts once all of its cards are right.`;
}

/** A mini lesson whose revision is due, as the stack sees it. */
export interface StackRevisionLesson {
  lesson_id: string;
  /** Its latest run (the revision's seed): a new run is a new revision, with its own cards. */
  run_id: string;
  /** When its revision fell due (ms). */
  due_ms: number;
  /** Its revision's scored keys (`revisionKeys`). */
  keys: readonly string[];
}

/** A revision source's id: `<lesson id>@<run id>` — so cards of an earlier revision of the lesson never match. */
export function stackRevisionSourceId(lessonId: string, runId: string): string {
  return `${lessonId}@${runId}`;
}

/**
 * A due revision as a stack source: its revision's scored exercises in lesson order, minus
 * `STACK_HIDDEN_TYPES` (and handwriting when skipped); ordered by when it fell due (`created_at`).
 */
export function stackRevisionSource(lesson: StackRevisionLesson, spec: Pick<CustomLessonSpec, 'sections'>, opts: LessonStepOptions = {}): StackSource {
  return {
    id: stackRevisionSourceId(lesson.lesson_id, lesson.run_id),
    lesson_id: lesson.lesson_id,
    revision: true,
    assignment_id: null,
    due_date: null,
    created_at: new Date(Math.max(0, lesson.due_ms)).toISOString(),
    exercises: lessonSteps(spec, [...lesson.keys], opts)
      .filter((st) => st.scored && !stackHides(st.type))
      .map((st) => ({ section: st.section, index: st.index, type: st.type })),
  };
}

/** The revision cards on offer, in intake order: most overdue lesson first, each lesson's cards in its own order. */
export function stackRevisionItems(sources: readonly StackSource[]): StackItem[] {
  const out: StackItem[] = [];
  for (const s of sources.filter((x) => x.exercises.length > 0).slice().sort(compareStackSources)) {
    for (const ex of s.exercises) out.push(itemOf({ ...s, revision: true }, ex));
  }
  return out;
}

/**
 * `fresh` spread evenly through `queue` (the j-th of m after about (j+1)/(m+1) of it), in order; all at
 * the end of an empty queue.
 */
export function spreadIn(queue: readonly string[], fresh: readonly string[]): string[] {
  const out: string[] = [];
  const n = queue.length;
  const m = fresh.length;
  let qi = 0;
  for (let j = 0; j < m; j++) {
    const upto = Math.floor(((j + 1) * n) / (m + 1));
    while (qi < upto) out.push(queue[qi++]);
    out.push(fresh[j]);
  }
  while (qi < n) out.push(queue[qi++]);
  return out;
}

// ============ Where the stack stands ============

export interface StackState {
  /** Cards still to answer, the next first. */
  queue: string[];
  /** Cards answered right in the stack. */
  done: string[];
  /** Cards missed and not answered right since (they show "🔁 Back again"; the red count). */
  missed: string[];
  /** Answers given in the stack (also seeds where a miss comes back). */
  answered: number;
  /** The study day revision cards last joined on ('YYYY-MM-DD', '' = never)… */
  rev_day: string;
  /** …and how many joined that day. */
  rev_taken: number;
}

export const NEW_STACK: Readonly<StackState> = Object.freeze({ queue: [], done: [], missed: [], answered: 0, rev_day: '', rev_taken: 0 });

/**
 * The queue by what matters: new homework cards high → medium → low, keeping their order within a level;
 * missed cards (due back soon) and revision cards keep their places. Set-aside cards leave the queue.
 */
export function prioritiseQueue(queue: readonly string[], items: readonly StackItem[], missed: readonly string[]): string[] {
  const byKey = new Map(items.map((i) => [i.key, i]));
  const held = new Set(missed);
  const left = queue.filter((k) => byKey.get(k)?.level !== 'later');
  const moves = (k: string) => !held.has(k) && !byKey.get(k)?.revision;
  const sorted = left
    .filter(moves)
    .map((k, i) => ({ k, i, rank: priorityRank(byKey.get(k)?.level) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i);
  let next = 0;
  return left.map((k) => (moves(k) ? sorted[next++].k : k));
}

/** What the stack's entry says: cards to do, how many of them matter most, and how many are set aside. */
export interface StackSummary {
  count: number;
  high: number;
  set_aside: number;
}

export function stackSummary(state: StackState, items: readonly StackItem[]): StackSummary {
  const queued = new Set(state.queue);
  const done = new Set(state.done);
  return {
    count: state.queue.length,
    high: items.filter((i) => i.level === 'high' && queued.has(i.key)).length,
    set_aside: items.filter((i) => i.level === 'later' && !done.has(i.key)).length,
  };
}

/** "⭐ 190 important ones first · 258 set aside"; null when no levels are set. */
export function stackPriorityLine(s: StackSummary): string | null {
  const parts = [...(s.high > 0 ? [`⭐ ${s.high} important ${s.high === 1 ? 'one' : 'ones'} first`] : []), ...(s.set_aside > 0 ? [`${s.set_aside} set aside`] : [])];
  return parts.length ? parts.join(' · ') : null;
}

/** The button that puts the set-aside ones back (at the end of the stack). */
export function stackBringBackLabel(n: number): string {
  return `Bring back ${n} set-aside ${n === 1 ? 'exercise' : 'exercises'}`;
}

export interface StackReconcileOptions {
  /** "Revisions in the homework stack a day" (0 = Off: no revision cards). Default STACK_REVISIONS_DEFAULT. */
  revisions?: number;
  /** Today's study day (shared/study/studyDay.ts): the intake starts afresh on a new one. */
  day?: string;
}

/**
 * The saved stack against today's pool: cards still in the pool keep their place (and their misses);
 * cards of lessons finished elsewhere drop out; homework cards new to the pool join at the end in stack
 * order. Revision cards (`revision: true`, in intake order) join only as today's allowance lets them —
 * at most `revisions` a study day, and never more than `revisions` waiting in the queue — spread evenly
 * through the queue (`spreadIn`). With `revisions` 0 no revision card is in the stack. A stack saved
 * before (with misses / offered, no rev_day) loads: the old fields are ignored. Last, the homework cards are
 * put in order of what matters (`prioritiseQueue`).
 */
export function reconcileStack(items: readonly StackItem[], saved: StackState | null | undefined, opts: StackReconcileOptions = {}): StackState {
  const cap = Math.max(0, Math.min(STACK_REVISIONS_MAX, Math.floor(opts.revisions ?? STACK_REVISIONS_DEFAULT)));
  const day = opts.day ?? '';
  const pool = cap > 0 ? items : items.filter((i) => !i.revision);
  const keys = new Set(pool.map((i) => i.key));
  const s = saved ?? NEW_STACK;
  const done = uniq((s.done ?? []).filter((k) => keys.has(k)));
  const doneSet = new Set(done);
  const queue = uniq((s.queue ?? []).filter((k) => keys.has(k) && !doneSet.has(k)));
  const inQueue = new Set(queue);
  for (const it of pool) if (!it.revision && !inQueue.has(it.key) && !doneSet.has(it.key)) queue.push(it.key);
  const revKeys = new Set(pool.filter((i) => i.revision).map((i) => i.key));
  const taken = (s.rev_day ?? '') === day ? Math.max(0, Math.floor(s.rev_taken ?? 0)) : 0;
  const ordered = prioritiseQueue(queue, pool, s.missed ?? []);
  const waiting = ordered.filter((k) => revKeys.has(k)).length;
  const room = Math.max(0, Math.min(cap - taken, cap - waiting));
  const fresh = pool.filter((i) => i.revision && !inQueue.has(i.key) && !doneSet.has(i.key)).slice(0, room).map((i) => i.key);
  const merged = spreadIn(ordered, fresh);
  const queued = new Set(merged);
  return {
    queue: merged,
    done,
    missed: uniq((s.missed ?? []).filter((k) => queued.has(k))),
    answered: Math.max(0, Math.floor(s.answered ?? 0)),
    rev_day: day,
    rev_taken: taken + fresh.length,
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

/** The counts at the top (the flashcards' blue / red / green): new, missed and coming back, revisions. */
export interface StackCounts {
  /** Homework cards not yet missed (blue). */
  new: number;
  /** Cards missed and coming back (red). */
  missed: number;
  /** Revision cards not yet missed (green). */
  revision: number;
}

/** What is left in the stack, by colour. */
export function stackCounts(state: StackState, items: readonly StackItem[]): StackCounts {
  const rev = new Set(items.filter((i) => i.revision).map((i) => i.key));
  const missed = new Set(state.missed);
  const c: StackCounts = { new: 0, missed: 0, revision: 0 };
  for (const k of state.queue) {
    if (missed.has(k)) c.missed++;
    else if (rev.has(k)) c.revision++;
    else c.new++;
  }
  return c;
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
  /** A source this answer finished (every card right): record its lesson's completion. */
  completed: string | null;
  /** A miss: how many cards come before it again (null on a right answer). */
  back_in: number | null;
  /** A miss put back at the end because fewer cards than its gap were left. */
  at_end: boolean;
}

/**
 * Where a miss comes back: STACK_RETRY_MIN–STACK_RETRY_MAX cards later, from an FNV-1a hash of the card
 * and the stack's answer count before it — random to him, the same on every device and in the Lab app.
 */
export function stackRetryGap(key: string, answered: number): number {
  const span = STACK_RETRY_MAX - STACK_RETRY_MIN + 1;
  return STACK_RETRY_MIN + (fnv1a32(`${key}|${Math.max(0, Math.floor(answered))}`) % span);
}

/**
 * One answer on card `key` (normally the top one). Right → done (and its source finished when it was its
 * last card — for a revision, every card of its revision, joined yet or not). Wrong → back
 * `stackRetryGap` (3–10) cards later, at the end when fewer remain. A key not in the queue changes nothing.
 * `items` = every card on offer (homework + all revision cards), so a revision completes only when whole.
 */
export function answerStack(state: StackState, items: readonly StackItem[], key: string, right: boolean): StackAnswer {
  const at = state.queue.indexOf(key);
  if (at < 0) return { state, completed: null, back_in: null, at_end: false };
  const item = items.find((i) => i.key === key);
  const sourceId = item?.source_id ?? '';
  const rest = state.queue.filter((k) => k !== key);
  if (right) {
    const next: StackState = {
      ...state,
      queue: rest,
      done: state.done.includes(key) ? [...state.done] : [...state.done, key],
      missed: state.missed.filter((k) => k !== key),
      answered: state.answered + 1,
    };
    const completed = item && stackSourceDone(next, items, sourceId) ? sourceId : null;
    return { state: next, completed, back_in: null, at_end: false };
  }
  const gap = stackRetryGap(key, state.answered);
  const pos = Math.min(gap, rest.length);
  const queue = [...rest.slice(0, pos), key, ...rest.slice(pos)];
  const next: StackState = {
    ...state,
    queue,
    done: [...state.done],
    missed: state.missed.includes(key) ? [...state.missed] : [...state.missed, key],
    answered: state.answered + 1,
  };
  return { state: next, completed: null, back_in: pos, at_end: rest.length < gap };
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

/** A lesson finished through the stack. */
export function stackLessonDoneLine(title: string): string {
  return `✓ “${title}” done — it counts as homework`;
}

/** A lesson's revision finished through the stack: "✓ “了” revised · Back in a week · 2 to get right". */
export function stackRevisionDoneLine(title: string, outcome: LessonRunOutcome): string {
  return `✓ “${title}” revised · ${poolLessonEndLine(outcome)}`;
}

/** The tag on a revision card. */
export const STACK_REVISION_TAG = '🔁 Revision';

/** The counts, read aloud: "5 new, 2 coming back, 3 revision". */
export function stackCountsLabel(c: StackCounts): string {
  return `${c.new} new, ${c.missed} coming back, ${c.revision} revision`;
}

/** The empty stack. */
export const STACK_EMPTY_TITLE = 'Stack cleared 🎉';
export const STACK_EMPTY_LINE = 'No homework exercises left. Word lists, readers and links are under By assignment.';
