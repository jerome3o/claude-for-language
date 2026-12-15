/**
 * Today's revision on this device (shared/study/revisionPool.ts has the rules; docs/STUDY_SESSION.md
 * "Today's revision (pooled, time-boxed)"): the mini lesson revisions due, pooled into one box of about
 * "Revision a day" minutes, computed from the lessons and their completion events in IndexedDB — offline,
 * the same on every device. Home's card shows it as one row (`poolSummary`); /revision plays it
 * (`poolPlanFor` + `buildPoolLesson`) as one mixed run saved under REVISION_POOL_RUN_ID with its plan,
 * then records each lesson's share as that lesson's own completion (`recordPoolCompletion`).
 */
import {
  buildPoolLesson,
  nextRevisionRound,
  stepSeconds,
  todaysRevision,
  REVISION_POOL_RUN_ID,
  splitPoolAttempt,
  poolMediaKey,
  type PoolLesson,
  type PoolPart,
  type RevisionPool,
  type RevisionPoolPlan,
  type PoolLessonBuild,
  type PoolLessonResult,
} from '@shared/study/revisionPool';
import { computeLessonLearnState, isRevisionDue, revisionKeys, type LessonMarkRecord, type LessonRunRecord } from '@shared/study/lessonRevision';
import { canResumeRun, lessonShape, lessonSteps, savedRunBar } from '@shared/study/lessonRun';
import { lessonLockStatus, type LessonAttemptData } from '@shared/lesson';
import type { RetryBar, RevisionPoolSummary } from '@shared/homework';
import { db, getStudyCutoff, type LocalCustomLesson } from '../db/database';
import { runRecord, ignoredKeys } from './lessonLearn';
import { studyDayStartMs, studyToday } from './studyDay';
import { completeCustomLesson, type LessonRecording } from './custom-lesson-study';
import type { SavedLessonRun } from './lessonRuns';

/** A saved pool run carries its plan (what it plays), so it continues as it was — another day too. */
export type SavedPoolRun = SavedLessonRun & { pool?: RevisionPoolPlan };

export interface PoolState {
  lessons: PoolLesson[];
  /** The lessons by id (for the run's parts). */
  rows: Map<string, LocalCustomLesson>;
  /** Each lesson's revision keys (as of the start of the day, or now). */
  keys: Map<string, string[]>;
  /** The revision those keys belong to: its latest run's id and when it fell due (the 📚 stack's revision cards). */
  revisions: Map<string, { run_id: string; due_ms: number }>;
  /** A pool run half-done on this device (something answered), with its plan. */
  saved: SavedPoolRun | null;
  day: string;
}

/** Every lesson as the pool sees it; `covered` = lessons with an open homework row of their own. */
export async function loadPoolState(covered: ReadonlySet<string>, skipHandwriting: boolean, now: number = Date.now()): Promise<PoolState> {
  const [rows, events, marks, saved] = await Promise.all([
    db.customLessons.toArray(),
    db.customLessonCompletionEvents.toArray(),
    db.revisitEvents.toArray(),
    db.lessonRuns.get(REVISION_POOL_RUN_ID).catch(() => undefined) as Promise<SavedPoolRun | undefined>,
  ]);
  const dayStart = studyDayStartMs(now);
  const cutoff = getStudyCutoff().ts;
  const day = studyToday(now);
  const runsOf = new Map<string, LessonRunRecord[]>();
  for (const e of events) {
    const list = runsOf.get(e.lesson_id) ?? [];
    list.push(runRecord(e));
    runsOf.set(e.lesson_id, list);
  }
  const marksOf = new Map<string, LessonMarkRecord[]>();
  for (const m of marks) {
    if (m.item_kind !== 'lesson') continue;
    const list = marksOf.get(m.item_id) ?? [];
    list.push({ id: m.id, at: m.created_at, action: m.action });
    marksOf.set(m.item_id, list);
  }
  const before = (at: string) => {
    const t = Date.parse(at);
    return Number.isFinite(t) && t < dayStart;
  };
  const lessons: PoolLesson[] = [];
  const keys = new Map<string, string[]>();
  const revisions = new Map<string, { run_id: string; due_ms: number }>();
  const byId = new Map<string, LocalCustomLesson>();
  for (const row of rows) {
    byId.set(row.id, row);
    if (covered.has(row.id)) continue;
    if (row.unlock && lessonLockStatus(row.unlock, row.unlocked_at ?? null) === 'locked') continue;
    const runs = runsOf.get(row.id) ?? [];
    const ms = marksOf.get(row.id) ?? [];
    const ignore = ignoredKeys(row.spec, skipHandwriting);
    const nowState = computeLessonLearnState(runs, ms, ignore);
    const startState = computeLessonLearnState(runs.filter((r) => before(r.at)), ms.filter((m) => before(m.at)), ignore);
    const dueBefore = isRevisionDue(startState, cutoff);
    const dueNow = isRevisionDue(nowState, cutoff);
    if (!dueBefore && !dueNow) continue;
    const state = dueBefore ? startState : nowState;
    const all = lessonSteps(row.spec, null, { skipHandwriting });
    const k = revisionKeys(state, all, row.id);
    const steps = lessonSteps(row.spec, k, { skipHandwriting });
    keys.set(row.id, k);
    revisions.set(row.id, { run_id: state.last_run_id ?? '', due_ms: state.due_ms ?? 0 });
    lessons.push({
      id: row.id,
      due_ms: dueBefore ? startState.due_ms : null,
      due_now: dueNow,
      ran_today: runs.some((r) => !before(r.at)),
      seconds: stepSeconds(steps.map((s) => s.type)),
      questions: k.length,
    });
  }
  const savedRun = saved && saved.pool && canResumeRun(saved, REVISION_POOL_RUN_ID, saved.shape) ? saved : null;
  return { lessons, rows: byId, keys, revisions, saved: savedRun, day };
}

/** The box for `minutes` (todaysRevision with the setting). */
export function poolFor(state: PoolState, minutes: number): RevisionPool {
  return todaysRevision(state.lessons, minutes, state.day);
}

/** A plan's lessons as the run's parts (lessons no longer on the device are left out). */
export function poolParts(state: Pick<PoolState, 'rows'>, plan: RevisionPoolPlan): PoolPart[] {
  const parts: PoolPart[] = [];
  for (const l of plan.lessons) {
    const row = state.rows.get(l.id);
    if (!row) continue;
    parts.push({ lesson_id: row.id, title: row.title, icon: row.icon ?? row.spec.icon ?? null, spec: row.spec, keys: l.keys });
  }
  return parts;
}

/** What /revision plays: the run in progress, else today's box (or, `more`, another round). Null = nothing. */
export function poolPlanFor(state: PoolState, minutes: number, round: 'today' | 'more'): RevisionPoolPlan | null {
  if (state.saved?.pool) return state.saved.pool;
  const pool = poolFor(state, minutes);
  const ids = round === 'more' ? nextRevisionRound(state.lessons, pool, minutes) : pool.todo;
  // Today's box already done: offer the next round instead of nothing.
  const pick = ids.length > 0 ? ids : round === 'today' ? nextRevisionRound(state.lessons, pool, minutes) : [];
  if (pick.length === 0) return null;
  return {
    day: state.day,
    round: ids.length > 0 ? round : 'more',
    lessons: pick.map((id) => ({ id, keys: state.keys.get(id) ?? [] })),
  };
}

/** Revisions still waiting after a plan (the finish screen's "N more waiting"). */
export function waitingAfter(state: PoolState, minutes: number, plan: RevisionPoolPlan): number {
  const pool = poolFor(state, minutes);
  const inPlan = new Set(plan.lessons.map((l) => l.id));
  const left = [...pool.todo, ...pool.waiting].filter((id) => !inPlan.has(id));
  return new Set(left).size;
}

/** Home's row (shared/homework/home.ts `revisionPoolRow`); null = no row today. */
export function poolSummary(state: PoolState, minutes: number, skipHandwriting: boolean): RevisionPoolSummary | null {
  const pool = poolFor(state, minutes);
  const saved = state.saved;
  if (saved?.pool) {
    const inPlan = new Set(saved.pool.lessons.map((l) => l.id));
    const parts = poolParts(state, saved.pool);
    const build = buildPoolLesson(parts, { skipHandwriting });
    let bar: RetryBar | null = null;
    if (lessonShape(build.spec) === saved.shape) bar = savedRunBar(saved, REVISION_POOL_RUN_ID, build.spec);
    const seconds = parts.reduce((s, p) => s + (state.lessons.find((l) => l.id === p.lesson_id)?.seconds ?? 0), 0);
    return {
      lessons: parts.length,
      seconds,
      waiting: new Set([...pool.todo, ...pool.waiting].filter((id) => !inPlan.has(id))).size,
      in_progress: true,
      bar,
    };
  }
  if (pool.todo.length === 0 && pool.waiting.length === 0) return null;
  return { lessons: pool.todo.length, seconds: pool.seconds, waiting: pool.waiting.length, in_progress: false, bar: null };
}

/** The pooled lesson for a plan (as played). */
export function poolLessonOf(state: Pick<PoolState, 'rows'>, plan: RevisionPoolPlan, skipHandwriting: boolean): { parts: PoolPart[]; build: PoolLessonBuild } {
  const parts = poolParts(state, plan);
  return { parts, build: buildPoolLesson(parts, { skipHandwriting }) };
}

/** Lesson ids of open homework rows (they keep their own row with a due date; never pooled). */
export function coveredLessons(todo: ReadonlyArray<{ done: boolean; skipped: boolean; assignment: { kind: string; target_id: string } }>): Set<string> {
  return new Set(todo.filter((i) => !i.done && !i.skipped && i.assignment.kind === 'lesson').map((i) => i.assignment.target_id));
}

/**
 * The end of a pool run: each lesson's share recorded as its own completion (attempt, score, outcome,
 * recordings under its own media keys) through the normal path, then the pool run cleared.
 */
export async function recordPoolCompletion(
  build: PoolLessonBuild,
  parts: readonly PoolPart[],
  attempt: LessonAttemptData,
  recordings: readonly LessonRecording[],
  skippedRows: (part: PoolPart) => LessonAttemptData['exercises'],
): Promise<PoolLessonResult[]> {
  const results = splitPoolAttempt(attempt, build.sources, parts.map((p) => p.lesson_id));
  for (const r of results) {
    const part = parts.find((p) => p.lesson_id === r.lesson_id);
    const recs: LessonRecording[] = [];
    for (const rec of recordings) {
      const mk = poolMediaKey(build.sources, rec.media_key);
      if (mk && mk.lesson_id === r.lesson_id) recs.push({ media_key: mk.media_key, blob: rec.blob });
    }
    const withSkipped = part ? { ...r.attempt, exercises: [...r.attempt.exercises, ...skippedRows(part)] } : r.attempt;
    try {
      await completeCustomLesson(r.lesson_id, r.correct, r.total, withSkipped, recs, { source: 'revision_pool', outcome: r.outcome });
    } catch (err) {
      console.error('[revisionPool] completion failed:', r.lesson_id, err);
    }
  }
  try { await db.lessonRuns.delete(REVISION_POOL_RUN_ID); } catch { /* nothing kept */ }
  return results;
}
