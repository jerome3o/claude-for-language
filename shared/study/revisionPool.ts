/**
 * TODAY'S REVISION — the mini lesson revisions pooled into one time-boxed run a day
 * (docs/STUDY_SESSION.md "Today's revision (pooled, time-boxed)").
 *
 * Jerome (Dec 2026): "The revision is getting too much for me … I'm just not really sure if I'm ever
 * going to get through all these things. There's just so many different things to revise." Every
 * lesson finished with a mistake comes back a week later as its own revision (lessonRevision.ts), so
 * the Home card grew one "🔁 <title> · Revision N" row per lesson. Now they are ONE row:
 * "🔁 Today's revision · 3 lessons · ~20 min", with a quiet "4 more waiting" — never a total.
 *
 * - **The box** (`todaysRevision`): every revision due (any lesson — tutor homework, his own, podcast
 *   companions) is in the POOL. Today's box takes WHOLE revisions — each still recorded as that
 *   lesson's own run, so done forever / back in a week is unchanged — oldest due first (ties broken
 *   by an FNV-1a hash seeded with the study day, so every device fills it the same), first-fit into
 *   about `boxMinutes` (Settings → Lessons & homework → "Revision a day", REVISION_BOX_DEFAULT_MINUTES), and
 *   always at least one even when it alone is bigger. Approximate by design: never a countdown.
 * - **Stable for the day**: the box is picked from the lessons' state at the START of the study day
 *   (shared/study/studyDay.ts, 4 am by default) — `due_ms` — so finishing one never pulls another in.
 *   A box lesson run today is done; the box is done when all are.
 * - **Nothing is lost, nothing nags**: revisions not in today's box simply wait (`waiting`) — not
 *   overdue, no red. "▶ Another round" (`nextRevisionRound`) fills another box from them.
 * - **One mixed run** (`buildPoolLesson`): the box's questions interleaved round-robin across its
 *   lessons, each with the note before it (its context), each section titled with its lesson, played
 *   by the ordinary lesson player as one run (saved after every exercise under REVISION_POOL_RUN_ID,
 *   the retry round at the end — each lesson's misses come back, mixed). At the end
 *   `splitPoolAttempt` gives every lesson its own attempt rows, score, recordings and outcome, recorded
 *   through the normal completion path.
 *
 * Pure; the Lab app's port (core/…/RevisionPool.kt) is parity-tested against it
 * (android-lab/parity/fixtures/revision-pool.ts).
 */
import type { CustomLessonSpec, LessonExercise } from '../lesson/types';
import type { ExerciseAttempt, LessonAttemptData } from '../lesson/attempt';
import { lessonSteps, type LessonRunStep } from './lessonRun';
import { fnv1a32, runOutcome, type LessonRunOutcome } from './lessonRevision';
import { DEFAULT_EXERCISE_SECONDS, EXERCISE_SECONDS } from '../homework/size';

// ============ The setting: "Revision a day" ============

/** About this many minutes of revision a day, by default (Jerome: "maybe 20 minutes… seems fine"). */
export const REVISION_BOX_DEFAULT_MINUTES = 20;
/** Settings → Lessons & homework → "Revision a day": these, or Off. */
export const REVISION_BOX_CHOICES: readonly number[] = [10, 20, 30];
/** Off: every lesson's revision is its own row again (as before Dec 2026). */
export const REVISION_BOX_OFF = 0;

/** A value the setting may hold: 10 / 20 / 30, or 0 (Off). */
export function isRevisionBoxChoice(v: unknown): v is number {
  return typeof v === 'number' && (v === REVISION_BOX_OFF || REVISION_BOX_CHOICES.includes(v));
}

/** The stored value (`users.revision_box_minutes`, NULL = default) as minutes; 0 = Off. */
export function revisionBoxMinutes(stored: unknown): number {
  return isRevisionBoxChoice(stored) ? stored : REVISION_BOX_DEFAULT_MINUTES;
}

/** The setting's words: "About 20 min a day" · "Off". */
export function revisionBoxLabel(minutes: number): string {
  return minutes === REVISION_BOX_OFF ? 'Off' : `About ${minutes} min a day`;
}

/** The line under the setting. */
export function revisionBoxSummary(minutes: number): string {
  if (minutes === REVISION_BOX_OFF) return "Off — each lesson's revision is its own row on Home, as before.";
  return `Home shows one "Today's revision": about ${minutes} minutes of your lesson revisions, mixed together. The rest wait for another day — nothing is lost, nothing is overdue.`;
}

// ============ Sizes ============

/** Seconds a list of exercise types takes, roughly (EXERCISE_SECONDS, shared/homework/size.ts). */
export function stepSeconds(types: readonly string[]): number {
  let s = 0;
  for (const t of types) s += EXERCISE_SECONDS[t] ?? DEFAULT_EXERCISE_SECONDS;
  return s;
}

/** "~20 min" — never less than 1, never a countdown. */
export function poolMinutesLabel(seconds: number): string {
  return `~${Math.max(1, Math.floor(seconds / 60 + 0.5))} min`;
}

// ============ Today's box ============

/** One lesson as the pool sees it. */
export interface PoolLesson {
  id: string;
  /**
   * When its revision was due, by the lessons' state at the START of the study day (its runs before
   * then) — null when it was not a revision due by today's cutoff then. Orders the pool (oldest first).
   */
  due_ms: number | null;
  /** A revision due now (`isRevisionDue` on its current state). */
  due_now: boolean;
  /** A run of it finished in today's study day. */
  ran_today: boolean;
  /** Its revision's size: estimated seconds (every step, the context notes too) and scored questions. */
  seconds: number;
  questions: number;
}

export interface RevisionPool {
  /** Today's box, in play order (its lessons done today included). */
  box: string[];
  /** Box lessons still to do today. */
  todo: string[];
  /** Revisions due that are not in today's box and not done today — "N more waiting", in pool order. */
  waiting: string[];
  /** Size of `todo`. */
  seconds: number;
  questions: number;
}

/** The pool's order: oldest due first, then a hash of the study day + lesson (every device agrees). */
export function poolCompare(dayKey: string): (a: PoolLesson, b: PoolLesson) => number {
  return (a, b) => {
    const d = (a.due_ms ?? 0) - (b.due_ms ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
    const ha = fnv1a32(`${dayKey}|${a.id}`);
    const hb = fnv1a32(`${dayKey}|${b.id}`);
    if (ha !== hb) return ha < hb ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };
}

/**
 * Whole revisions into about `boxMinutes`: first-fit in the given order (a big one that doesn't fit
 * is passed over for a smaller one after it), always at least the first.
 */
export function fillBox(ordered: readonly PoolLesson[], boxMinutes: number): string[] {
  const limit = Math.max(0, boxMinutes) * 60;
  const out: string[] = [];
  let used = 0;
  for (const l of ordered) {
    const s = Math.max(0, l.seconds);
    if (out.length === 0 || used + s <= limit) {
      out.push(l.id);
      used += s;
    }
  }
  return out;
}

/** Today's box, what is left of it and what waits (`dayKey` = the study day, shared/study/studyDay.ts). */
export function todaysRevision(lessons: readonly PoolLesson[], boxMinutes: number, dayKey: string): RevisionPool {
  const cmp = poolCompare(dayKey);
  const candidates = lessons.filter((l) => l.due_ms !== null && (l.due_now || l.ran_today)).sort(cmp);
  const box = fillBox(candidates, boxMinutes);
  const inBox = new Set(box);
  const byId = new Map(lessons.map((l) => [l.id, l]));
  const todo = box.filter((id) => {
    const l = byId.get(id);
    return !!l && l.due_now && !l.ran_today;
  });
  const waiting = lessons.filter((l) => l.due_now && !l.ran_today && !inBox.has(l.id)).sort(cmp).map((l) => l.id);
  let seconds = 0;
  let questions = 0;
  for (const id of todo) {
    const l = byId.get(id)!;
    seconds += Math.max(0, l.seconds);
    questions += Math.max(0, l.questions);
  }
  return { box, todo, waiting, seconds, questions };
}

/** "▶ Another round": another box from the revisions waiting. */
export function nextRevisionRound(lessons: readonly PoolLesson[], pool: Pick<RevisionPool, 'waiting'>, boxMinutes: number): string[] {
  const byId = new Map(lessons.map((l) => [l.id, l]));
  const waiting = pool.waiting.map((id) => byId.get(id)).filter((l): l is PoolLesson => !!l);
  return fillBox(waiting, boxMinutes);
}

// ============ One mixed run ============

/** The saved pool run's id (lessonRuns / LessonProgressStore): one pool run at a time. */
export const REVISION_POOL_RUN_ID = 'revision-pool';
/** The pooled run's title. */
export const REVISION_POOL_TITLE = "Today's revision";
export const REVISION_POOL_ICON = '🔁';

/** What a pool run plays: the lessons, in box order, each with its revision's scored keys. */
export interface RevisionPoolPlan {
  /** The study day it was filled on. */
  day: string;
  /** 'today' = today's box; 'more' = "Another round". */
  round: 'today' | 'more';
  lessons: Array<{ id: string; keys: string[] }>;
}

/** One lesson going into the run. */
export interface PoolPart {
  lesson_id: string;
  title: string;
  icon: string | null;
  spec: Pick<CustomLessonSpec, 'sections'>;
  /** Its revision's scored keys (`revisionKeys`); null = the whole lesson. */
  keys: string[] | null;
}

/** Where an exercise of the pooled lesson comes from. */
export interface PoolSource {
  lesson_id: string;
  section: number;
  index: number;
}

export interface PoolLessonBuild {
  spec: CustomLessonSpec;
  /** By the pooled lesson's section, then exercise index: the original. */
  sources: PoolSource[][];
}

/**
 * A run's steps as UNITS: each scored question with the note(s) right before it (its context);
 * notes after the last question are left out.
 */
export function poolUnits(steps: readonly LessonRunStep[]): LessonRunStep[][] {
  const units: LessonRunStep[][] = [];
  let pending: LessonRunStep[] = [];
  for (const st of steps) {
    pending.push(st);
    if (st.scored) {
      units.push(pending);
      pending = [];
    }
  }
  return units;
}

/**
 * The pooled lesson: the parts' units interleaved round-robin (A1 B1 C1 A2 B2 …), one section per
 * unit titled "<icon> <lesson title>", plus where each exercise came from. With `skipHandwriting`,
 * write_handwriting is left out (as in every run).
 */
export function buildPoolLesson(parts: readonly PoolPart[], opts: { skipHandwriting?: boolean } = {}): PoolLessonBuild {
  const perPart = parts.map((p) => poolUnits(lessonSteps(p.spec, p.keys, { skipHandwriting: !!opts.skipHandwriting })));
  const sections: CustomLessonSpec['sections'] = [];
  const sources: PoolSource[][] = [];
  const most = perPart.reduce((m, u) => Math.max(m, u.length), 0);
  for (let round = 0; round < most; round++) {
    parts.forEach((p, pi) => {
      const unit = perPart[pi][round];
      if (!unit) return;
      const exercises: LessonExercise[] = [];
      const from: PoolSource[] = [];
      for (const st of unit) {
        const ex = p.spec.sections[st.section]?.exercises[st.index];
        if (!ex) continue;
        exercises.push(ex);
        from.push({ lesson_id: p.lesson_id, section: st.section, index: st.index });
      }
      if (exercises.length === 0) return;
      sections.push({ title: `${p.icon || '🎓'} ${p.title}`, exercises });
      sources.push(from);
    });
  }
  return { spec: { title: REVISION_POOL_TITLE, icon: REVISION_POOL_ICON, sections }, sources };
}

/** The original of a pooled exercise key ("s3e1" → that lesson's "s0e4"); null when unknown. */
export function poolSourceOf(sources: readonly PoolSource[][], key: string): (PoolSource & { key: string }) | null {
  const m = /^s(\d+)e(\d+)$/.exec(key);
  if (!m) return null;
  const src = sources[Number(m[1])]?.[Number(m[2])];
  return src ? { ...src, key: `s${src.section}e${src.index}` } : null;
}

/** A recording's media key in the pooled run ("s3e1", "s3e1r2") → the lesson's own ("s0e4r2"); null when unknown. */
export function poolMediaKey(sources: readonly PoolSource[][], mediaKey: string): { lesson_id: string; media_key: string } | null {
  const m = /^s(\d+)e(\d+)(.*)$/.exec(mediaKey);
  if (!m) return null;
  const src = sources[Number(m[1])]?.[Number(m[2])];
  return src ? { lesson_id: src.lesson_id, media_key: `s${src.section}e${src.index}${m[3]}` } : null;
}

/** One lesson's share of a finished pool run — recorded as that lesson's own run. */
export interface PoolLessonResult {
  lesson_id: string;
  /** Main-pass points / possible (the player's score). */
  correct: number;
  total: number;
  attempt: LessonAttemptData;
  outcome: LessonRunOutcome;
}

/**
 * The pooled attempt split back into each lesson's (in `order`): its rows with their own section /
 * index (and recording keys), its score, its time (the sum of its rows) and its outcome. A lesson with
 * no rows (nothing of it was played) is left out.
 */
export function splitPoolAttempt(attempt: LessonAttemptData, sources: readonly PoolSource[][], order: readonly string[]): PoolLessonResult[] {
  const rows = new Map<string, ExerciseAttempt[]>();
  for (const row of attempt.exercises ?? []) {
    const src = sources[row.section]?.[row.index];
    if (!src) continue;
    let answer = row.answer;
    if (answer?.recording) {
      const mk = poolMediaKey(sources, answer.recording.media_key);
      if (mk) answer = { ...answer, recording: { ...answer.recording, media_key: mk.media_key } };
    }
    const mapped: ExerciseAttempt = { ...row, section: src.section, index: src.index, ...(answer ? { answer } : {}) };
    const list = rows.get(src.lesson_id) ?? [];
    list.push(mapped);
    rows.set(src.lesson_id, list);
  }
  const out: PoolLessonResult[] = [];
  for (const id of order) {
    const list = rows.get(id);
    if (!list || list.length === 0) continue;
    let correct = 0;
    let total = 0;
    let duration = 0;
    for (const r of list) {
      duration += Math.max(0, r.duration_ms || 0);
      if ((r.retry ?? 0) > 0 || r.correct === null || r.correct === undefined) continue;
      correct += r.points || 0;
      total += r.max_points || 0;
    }
    const lessonAttempt: LessonAttemptData = { started_at: attempt.started_at, duration_ms: duration, exercises: list };
    out.push({ lesson_id: id, correct, total, attempt: lessonAttempt, outcome: runOutcome(lessonAttempt) ?? { keys: [], missed: [] } });
  }
  return out;
}

// ============ Words ============

/** "3 lessons" */
export function poolLessonsLabel(n: number): string {
  return `${n} ${n === 1 ? 'lesson' : 'lessons'}`;
}

/** "4 more waiting" — quiet, never a total to get through. */
export function poolWaitingLabel(n: number): string {
  return n > 0 ? `${n} more waiting` : '';
}

/** One lesson's line on the finish screen. */
export function poolLessonEndLine(outcome: LessonRunOutcome): string {
  if (outcome.missed.length === 0) return 'All right first time — done for good';
  const n = outcome.missed.length;
  return `Back in a week · ${n} to get right`;
}

/** The finish screen's heading and line. */
export function poolFinishLines(round: 'today' | 'more', waiting: number): { title: string; line: string } {
  const title = round === 'today' ? "Today's revision done 🎉" : 'Another round done 🎉';
  if (waiting > 0) return { title, line: `${poolWaitingLabel(waiting)} — they'll keep. Back tomorrow, or another round now.` };
  return { title, line: 'Nothing else waiting · back tomorrow' };
}
