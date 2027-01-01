/**
 * 📚 The homework stack on this device (shared/homework/stack.ts has the rules; docs/HOMEWORK.md
 * "Homework stack (experimental)"): every open homework lesson's exercises in ONE pool, done like
 * flashcards. A view over the existing assignments — computed from IndexedDB, offline:
 *
 * - **Sources** (`loadStackSources`): the open lesson assignments (the tutor's and self-set — the same
 *   To do list as /homework) and the new lessons a tutor sent for long-term review (Home's "🎓 … new"
 *   rows); locked lessons and lessons not on the device wait. Word lists, readers, links and audio
 *   lessons are not exercises: they stay under By assignment.
 * - **Revision cards** (green): the mini lesson revisions due (the same pool as Today's revision —
 *   services/revisionPool.ts `loadPoolState`: not locked, no open assignment of their own), minus the
 *   lessons of a Today's-revision run in progress (that run will record them); up to "Revisions in the
 *   homework stack a day" (services/stackRevisions.ts) join a study day (`reconcileStack`).
 * - **Saved after every answer** (`homeworkStack`, Dexie v40): the stack's state and each source's
 *   answers (attempt rows) until it is finished. Leaving at any point loses nothing.
 * - **A lesson finished in the stack** (`completeStackLesson`): its answers become one run of that
 *   lesson, recorded through the ordinary `completeCustomLesson` — completion event (attempt + outcome,
 *   uploaded by the sync), revision state, and the homework `done` for its assignment, so the tutor sees
 *   it exactly as if it had been done in the lesson player. A lesson's REVISION finished in the stack is
 *   recorded the same way (one run of the lesson: its revision's answers, outcome = missed first time),
 *   so its next revision is scheduled as after any revision run; it then drops out of Today's revision
 *   (a box lesson run today is done) — and one recorded there drops out of the stack.
 */
import {
  answerStack,
  reconcileStack,
  stackExercises,
  stackLessonResult,
  stackOrder,
  stackRevisionItems,
  stackRevisionSource,
  stackSummary,
  NEW_STACK,
  type StackItem,
  type StackSource,
  type StackState,
  type StackSummary,
  type StackAnswer,
} from '@shared/homework/stack';
import { isSkipped, type ExercisePriorities, type HomeworkAssignment } from '@shared/homework';
import { API_BASE, getAuthHeaders } from '../api/client';
import { lessonLockStatus, skippedHandwritingRows, type ExerciseAttempt } from '@shared/lesson';
import type { LessonRunOutcome } from '@shared/study/lessonRevision';
import { db, getStudyCutoff, type LocalCustomLesson } from '../db/database';
import { sortHomeworkItems, toHomeworkItems } from './homework';
import { homeLessonOf } from './lessonLearn';
import { completeCustomLesson } from './custom-lesson-study';
import { coveredLessons, loadPoolState } from './revisionPool';
import { studyToday } from './studyDay';

export const HOMEWORK_STACK_ID = 'stack';

/** The saved stack (one row). */
export interface SavedHomeworkStack {
  id: string;
  state: StackState;
  /** Each lesson's answers in the stack (attempt rows, retries numbered), until it is finished. */
  rows: Record<string, ExerciseAttempt[]>;
  /** When each lesson's first answer in the stack was given (its attempt's started_at). */
  started: Record<string, string>;
  saved_at: string;
}

export interface StackPool {
  /** Homework sources, then revision sources. */
  sources: StackSource[];
  /** Every card on offer: the homework order, then the revision cards in intake order (not all of them join). */
  items: StackItem[];
  /** The lessons by id (titles, specs). */
  lessons: Map<string, LocalCustomLesson>;
  /** A revision source's revision keys (by source id) — its completion's skipped-handwriting rows. */
  revisionKeys: Map<string, string[]>;
}

/** The lessons in the stack, from the device (`skipHandwriting`: write_handwriting left out). */
export async function loadStackSources(skipHandwriting: boolean): Promise<StackPool> {
  const pool = await loadHomeworkSources(skipHandwriting);
  const revisions = await loadRevisionSources(skipHandwriting, pool.covered).catch((err) => {
    console.warn('[homeworkStack] revisions unavailable:', err);
    return { sources: [] as StackSource[], keys: new Map<string, string[]>() };
  });
  return {
    sources: [...pool.sources, ...revisions.sources],
    items: [...stackOrder(pool.sources), ...stackRevisionItems(revisions.sources)],
    lessons: pool.lessons,
    revisionKeys: revisions.keys,
  };
}

/**
 * The mini lesson revisions due as stack sources: Today's revision's pool (not locked, no open homework row),
 * due now and not run today, minus a Today's-revision run in progress (it will record them).
 */
async function loadRevisionSources(skipHandwriting: boolean, covered: ReadonlySet<string>): Promise<{ sources: StackSource[]; keys: Map<string, string[]> }> {
  const state = await loadPoolState(covered, skipHandwriting);
  const inRun = new Set((state.saved?.pool?.lessons ?? []).map((l) => l.id));
  const sources: StackSource[] = [];
  const keys = new Map<string, string[]>();
  for (const l of state.lessons) {
    if (!l.due_now || l.ran_today || inRun.has(l.id)) continue;
    const row = state.rows.get(l.id);
    const rev = state.revisions.get(l.id);
    const k = state.keys.get(l.id);
    if (!row || !rev || !k) continue;
    const src = stackRevisionSource({ lesson_id: l.id, run_id: rev.run_id, due_ms: rev.due_ms, keys: k }, row.spec, { skipHandwriting });
    sources.push(src);
    keys.set(src.id, k);
  }
  return { sources, keys };
}

async function loadHomeworkSources(skipHandwriting: boolean): Promise<{ sources: StackSource[]; lessons: Map<string, LocalCustomLesson>; covered: Set<string> }> {
  const [assignments, events, rows] = await Promise.all([
    db.homeworkAssignments.toArray(),
    db.homeworkEvents.toArray(),
    db.customLessons.toArray(),
  ]);
  const lessons = new Map(rows.map((r) => [r.id, r]));
  const cutoff = getStudyCutoff().ts;
  const bySource = new Map<string, StackSource>();
  const add = (lessonId: string, assignmentId: string | null, due: string | null, created: string, priorities: ExercisePriorities | null = null) => {
    const row = lessons.get(lessonId);
    if (!row) return;
    if (row.unlock && lessonLockStatus(row.unlock, row.unlocked_at ?? null) === 'locked') return;
    const prev = bySource.get(lessonId);
    // Two assignments on one lesson: one source, the earliest due date.
    if (prev && (prev.due_date ?? '9999') <= (due ?? '9999')) return;
    bySource.set(lessonId, {
      id: lessonId,
      assignment_id: assignmentId,
      due_date: due,
      created_at: created,
      exercises: stackExercises(row.spec, { skipHandwriting }),
      priorities,
    });
  };
  // Open homework lessons (the tutor's and self-set): the To do list.
  const { todo } = sortHomeworkItems(toHomeworkItems(assignments, events));
  for (const item of todo) {
    const a = item.assignment;
    if (a.kind === 'lesson') add(a.target_id, a.id, a.due_date, a.created_at, a.exercise_priorities);
  }
  // New lessons a tutor sent for long-term review (Home's "🎓 … new" rows), never done yet.
  for (const a of assignments) {
    if (a.kind !== 'lesson' || a.mode !== 'fsrs' || a.status !== 'active' || bySource.has(a.target_id)) continue;
    if (isSkipped(events.filter((e) => e.assignment_id === a.id), a.skipped_at)) continue;
    const row = lessons.get(a.target_id);
    if (!row || homeLessonOf(row, cutoff).status !== 'new') continue;
    add(a.target_id, a.id, null, a.created_at, a.exercise_priorities);
  }
  const sources = [...bySource.values()];
  return { sources, lessons, covered: coveredLessons(todo) };
}

/** The saved stack, or null. */
export async function loadSavedStack(): Promise<SavedHomeworkStack | null> {
  try {
    return (await db.homeworkStack.get(HOMEWORK_STACK_ID)) ?? null;
  } catch {
    return null;
  }
}

/** Never throws: a failed save only means this answer isn't kept on the device. */
export async function saveStack(saved: SavedHomeworkStack): Promise<void> {
  try {
    await db.homeworkStack.put({ ...saved, id: HOMEWORK_STACK_ID, saved_at: new Date().toISOString() });
  } catch (err) {
    console.warn('[homeworkStack] save failed:', err);
  }
}

/** The stack as it opens: the pool, and where it stood (resumed when something was answered). `revisions` = a day's revision cards. */
export async function openStack(skipHandwriting: boolean, revisions: number): Promise<{ pool: StackPool; saved: SavedHomeworkStack; resumed: boolean }> {
  const [pool, prev] = await Promise.all([loadStackSources(skipHandwriting), loadSavedStack()]);
  const state = reconcileStack(pool.items, prev?.state ?? NEW_STACK, { revisions, day: studyToday() });
  const live = new Set(pool.sources.map((s) => s.id));
  const rows: Record<string, ExerciseAttempt[]> = {};
  const started: Record<string, string> = {};
  for (const [id, list] of Object.entries(prev?.rows ?? {})) if (live.has(id) && Array.isArray(list)) rows[id] = list;
  for (const [id, at] of Object.entries(prev?.started ?? {})) if (live.has(id) && typeof at === 'string') started[id] = at;
  return {
    pool,
    saved: { id: HOMEWORK_STACK_ID, state, rows, started, saved_at: prev?.saved_at ?? new Date().toISOString() },
    resumed: state.answered > 0 && state.queue.length > 0,
  };
}

/** What the stack holds now (the entry's count, what comes first, what is set aside). */
export async function loadStackSummary(skipHandwriting: boolean, revisions: number): Promise<StackSummary> {
  const [pool, prev] = await Promise.all([loadStackSources(skipHandwriting), loadSavedStack()]);
  return stackSummary(reconcileStack(pool.items, prev?.state ?? NEW_STACK, { revisions, day: studyToday() }), pool.items);
}

/** "Bring back N set-aside exercises" (needs a connection): the server's levels, then this device's copy. */
export async function bringBackSetAside(): Promise<void> {
  const res = await fetch(`${API_BASE}/api/me/homework/priorities/bring-back`, { method: 'POST', headers: getAuthHeaders() });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { assignments } = (await res.json()) as { assignments: HomeworkAssignment[] };
  for (const a of assignments) await db.homeworkAssignments.update(a.id, { exercise_priorities: a.exercise_priorities ?? null });
}

/**
 * One answer: the stack moves on (shared rules), the answer is added to its lesson's rows — saved at once.
 * Returns the stack's answer (what came back, what to offer, which lesson it finished).
 */
export function applyStackAnswer(saved: SavedHomeworkStack, items: readonly StackItem[], item: StackItem, row: ExerciseAttempt, right: boolean): { saved: SavedHomeworkStack; answer: StackAnswer } {
  const answer = answerStack(saved.state, items, item.key, right);
  const list = saved.rows[item.source_id] ?? [];
  // A card answered before (a miss come back) is a retry, numbered like the lesson player's.
  const prior = list.filter((r) => r.section === item.section && r.index === item.index).length;
  const withRetry: ExerciseAttempt = prior > 0 ? { ...row, retry: prior } : row;
  return {
    answer,
    saved: {
      ...saved,
      state: answer.state,
      rows: { ...saved.rows, [item.source_id]: [...list, withRetry] },
      started: saved.started[item.source_id] ? saved.started : { ...saved.started, [item.source_id]: new Date(Date.now() - Math.max(0, row.duration_ms || 0)).toISOString() },
    },
  };
}

/**
 * Every pooled exercise of a source answered right: its answers (`rows`, taken out of the stack's rows by the
 * caller) are recorded as ONE run of the lesson through the ordinary completion path — completion event with
 * attempt + outcome (uploaded by the sync), revision state, the homework `done` for its assignment. For a
 * revision source `revisionKeys` = its revision's keys (the run asked only those). Returns the outcome, or null
 * when it could not be recorded (the caller puts the rows back).
 */
export async function recordStackLessonDone(
  lesson: LocalCustomLesson,
  rows: readonly ExerciseAttempt[],
  startedAt: string | undefined,
  skipHandwriting: boolean,
  revisionKeys: readonly string[] | null = null,
): Promise<LessonRunOutcome | null> {
  const result = stackLessonResult(rows, startedAt ?? new Date().toISOString());
  const attempt = skipHandwriting ? { ...result.attempt, exercises: [...result.attempt.exercises, ...skippedHandwritingRows(lesson.spec, revisionKeys)] } : result.attempt;
  try {
    await completeCustomLesson(lesson.id, result.correct, result.total, attempt, [], { source: 'homework_stack', outcome: result.outcome });
    return result.outcome;
  } catch (err) {
    console.error('[homeworkStack] completion failed:', lesson.id, err);
    return null;
  }
}

/** The stack without a finished source's rows (they went into its completion). */
export function withoutLessonRows(saved: SavedHomeworkStack, sourceId: string): SavedHomeworkStack {
  const rows = { ...saved.rows };
  delete rows[sourceId];
  const started = { ...saved.started };
  delete started[sourceId];
  return { ...saved, rows, started };
}
