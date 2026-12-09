import { describe, it, expect } from 'vitest';
import {
  REVISION_BOX_DEFAULT_MINUTES,
  buildPoolLesson,
  fillBox,
  isRevisionBoxChoice,
  nextRevisionRound,
  poolFinishLines,
  poolLessonEndLine,
  poolMediaKey,
  poolMinutesLabel,
  poolSourceOf,
  poolUnits,
  revisionBoxMinutes,
  splitPoolAttempt,
  stepSeconds,
  todaysRevision,
  type PoolLesson,
  type PoolPart,
} from './revisionPool';
import { lessonSteps } from './lessonRun';
import type { CustomLessonSpec, LessonExercise } from '../lesson/types';
import type { ExerciseAttempt } from '../lesson/attempt';
import { revisionPoolRow, homeHomework } from '../homework/home';

const DAY = 86_400_000;
const T0 = Date.parse('2026-12-01T10:00:00.000Z');

function lesson(id: string, over: Partial<PoolLesson> = {}): PoolLesson {
  return { id, due_ms: T0, due_now: true, ran_today: false, seconds: 300, questions: 5, ...over };
}

const note = (text: string): LessonExercise => ({ type: 'note', text } as unknown as LessonExercise);
const choice = (q: string): LessonExercise => ({ type: 'choice', question: q, options: ['对', '错'], answer: 0 } as unknown as LessonExercise);
const translate = (en: string, zh: string): LessonExercise => ({ type: 'translate', english: en, chinese: zh } as unknown as LessonExercise);

function spec(title: string, exercises: LessonExercise[][]): CustomLessonSpec {
  return { title, sections: exercises.map((ex, i) => ({ title: `${title} ${i}`, exercises: ex })) };
}

describe('the setting', () => {
  it('defaults to about 20 minutes; 10 / 20 / 30 / Off are the choices', () => {
    expect(REVISION_BOX_DEFAULT_MINUTES).toBe(20);
    expect(revisionBoxMinutes(null)).toBe(20);
    expect(revisionBoxMinutes(undefined)).toBe(20);
    expect(revisionBoxMinutes(7)).toBe(20);
    expect(revisionBoxMinutes(0)).toBe(0);
    expect(revisionBoxMinutes(30)).toBe(30);
    expect([0, 10, 20, 30].every(isRevisionBoxChoice)).toBe(true);
    expect(isRevisionBoxChoice('20')).toBe(false);
  });

  it('labels the time approximately, never as a countdown', () => {
    expect(poolMinutesLabel(1190)).toBe('~20 min');
    expect(poolMinutesLabel(10)).toBe('~1 min');
    expect(stepSeconds(['note', 'choice', 'mystery'])).toBe(40 + 20 + 40);
  });
});

describe("today's box", () => {
  it('takes whole revisions, oldest due first, into about the box', () => {
    const ls = [
      lesson('c', { due_ms: T0 + 2 * DAY, seconds: 400 }),
      lesson('a', { due_ms: T0, seconds: 500 }),
      lesson('b', { due_ms: T0 + DAY, seconds: 600 }),
      lesson('d', { due_ms: T0 + 3 * DAY, seconds: 100 }),
    ];
    const pool = todaysRevision(ls, 20, '2026-12-09');
    // 500 + 600 = 1100 ≤ 1200; c (400) doesn't fit; d (100) does.
    expect(pool.box).toEqual(['a', 'b', 'd']);
    expect(pool.todo).toEqual(['a', 'b', 'd']);
    expect(pool.waiting).toEqual(['c']);
    expect(pool.seconds).toBe(1200);
  });

  it('always takes at least one, even when it alone is bigger than the box', () => {
    const pool = todaysRevision([lesson('big', { seconds: 3000 }), lesson('small', { due_ms: T0 + DAY, seconds: 60 })], 10, 'd');
    expect(pool.box).toEqual(['big']);
    expect(pool.waiting).toEqual(['small']);
  });

  it('breaks ties the same way on every device, seeded by the study day', () => {
    const ls = ['x1', 'x2', 'x3', 'x4', 'x5'].map((id) => lesson(id, { seconds: 600 }));
    const a = todaysRevision(ls, 20, '2026-12-09').box;
    expect(todaysRevision([...ls].reverse(), 20, '2026-12-09').box).toEqual(a);
    expect(a).toHaveLength(2);
    // Another day may pick others.
    const days = new Set(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].map((d) => todaysRevision(ls, 20, d).box.join()));
    expect(days.size).toBeGreaterThan(1);
  });

  it('stays the same through the day: a box lesson done today is done, nothing new is pulled in', () => {
    const before = [lesson('a', { seconds: 600 }), lesson('b', { seconds: 600, due_ms: T0 + DAY }), lesson('c', { seconds: 600, due_ms: T0 + 2 * DAY })];
    expect(todaysRevision(before, 20, 'd').box).toEqual(['a', 'b']);
    // 'a' was finished today: its current state is a revision in a week (not due now).
    const after = before.map((l) => (l.id === 'a' ? { ...l, due_now: false, ran_today: true } : l));
    const pool = todaysRevision(after, 20, 'd');
    expect(pool.box).toEqual(['a', 'b']);
    expect(pool.todo).toEqual(['b']);
    expect(pool.waiting).toEqual(['c']);
    const done = after.map((l) => (l.id === 'b' ? { ...l, due_now: false, ran_today: true } : l));
    expect(todaysRevision(done, 20, 'd').todo).toEqual([]);
  });

  it('leaves out lessons not due at the start of the day, and ones done for good / deleted since', () => {
    const pool = todaysRevision([
      lesson('new-today', { due_ms: null, due_now: false, ran_today: true }),
      lesson('retired', { due_now: false, ran_today: false }),
      lesson('ok'),
    ], 20, 'd');
    expect(pool.box).toEqual(['ok']);
    expect(pool.waiting).toEqual([]);
  });

  it('"Another round" fills a box from the ones waiting', () => {
    const ls = [lesson('a', { seconds: 1100 }), lesson('b', { seconds: 700, due_ms: T0 + DAY }), lesson('c', { seconds: 700, due_ms: T0 + 2 * DAY }), lesson('d', { seconds: 900, due_ms: T0 + 3 * DAY })];
    const pool = todaysRevision(ls, 20, 'd');
    expect(pool.box).toEqual(['a']);
    expect(nextRevisionRound(ls, pool, 20)).toEqual(['b']);
    expect(nextRevisionRound(ls, pool, 30)).toEqual(['b', 'c']);
    expect(fillBox([], 20)).toEqual([]);
  });
});

describe('one mixed run', () => {
  const a = spec('把 sentences', [[note('把 + object + verb'), choice('我把书放在桌子上了。'), translate('I put the book on the table.', '我把书放在桌子上了。')], [choice('他把门关了。')]]);
  const b = spec('了 lesson', [[note('了 after a verb'), translate('I ate.', '我吃了。'), choice('我吃了饭。')]]);
  const parts: PoolPart[] = [
    { lesson_id: 'A', title: '把 sentences', icon: '🧩', spec: a, keys: ['s0e2', 's1e0'] },
    { lesson_id: 'B', title: '了 lesson', icon: null, spec: b, keys: ['s0e1', 's0e2'] },
  ];

  it('groups each question with the note before it', () => {
    const units = poolUnits(lessonSteps(a, ['s0e1', 's0e2', 's1e0']));
    expect(units.map((u) => u.map((s) => s.key))).toEqual([['s0e0', 's0e1'], ['s0e2'], ['s1e0']]);
  });

  it('interleaves the lessons round-robin, each section titled with its lesson', () => {
    const { spec: pooled, sources } = buildPoolLesson(parts);
    expect(pooled.sections.map((s) => s.title)).toEqual(['🧩 把 sentences', '🎓 了 lesson', '🧩 把 sentences', '🎓 了 lesson']);
    expect(pooled.sections.map((s) => s.exercises.map((e) => e.type))).toEqual([['note', 'translate'], ['note', 'translate'], ['choice'], ['choice']]);
    expect(sources[0]).toEqual([{ lesson_id: 'A', section: 0, index: 0 }, { lesson_id: 'A', section: 0, index: 2 }]);
    expect(poolSourceOf(sources, 's3e0')).toEqual({ lesson_id: 'B', section: 0, index: 2, key: 's0e2' });
    expect(poolSourceOf(sources, 's9e0')).toBeNull();
    expect(poolMediaKey(sources, 's1e1r2')).toEqual({ lesson_id: 'B', media_key: 's0e1r2' });
  });

  it('splits the run back into each lesson: rows, score, time, recordings and outcome', () => {
    const { sources } = buildPoolLesson(parts);
    const row = (section: number, index: number, type: string, correct: boolean | null, extra: Partial<ExerciseAttempt> = {}): ExerciseAttempt => ({
      section, index, type, correct, points: correct ? 1 : 0, max_points: correct === null ? 0 : 1, duration_ms: 10_000, ...extra,
    });
    const attempt = {
      started_at: '2026-12-09T10:00:00.000Z',
      duration_ms: 999_999,
      exercises: [
        row(0, 0, 'note', null),
        row(0, 1, 'translate', true),
        row(1, 0, 'note', null),
        row(1, 1, 'translate', false, { answer: { recording: { media_key: 's1e1', duration_ms: 3000 } } }),
        row(2, 0, 'choice', true),
        row(3, 0, 'choice', true),
        row(1, 1, 'translate', true, { retry: 1, answer: { recording: { media_key: 's1e1r1', duration_ms: 3000 } } }),
      ],
    };
    const [ra, rb] = splitPoolAttempt(attempt, sources, ['A', 'B', 'C']);
    expect(ra.lesson_id).toBe('A');
    expect(ra.attempt.exercises.map((r) => `s${r.section}e${r.index}`)).toEqual(['s0e0', 's0e2', 's1e0']);
    expect([ra.correct, ra.total]).toEqual([2, 2]);
    expect(ra.attempt.duration_ms).toBe(30_000);
    expect(ra.outcome).toEqual({ keys: ['s0e2', 's1e0'], missed: [] });
    expect(poolLessonEndLine(ra.outcome)).toMatch(/done for good/);
    expect(rb.lesson_id).toBe('B');
    expect([rb.correct, rb.total]).toEqual([1, 2]);
    expect(rb.outcome).toEqual({ keys: ['s0e1', 's0e2'], missed: ['s0e1'] });
    expect(rb.attempt.exercises.map((r) => r.answer?.recording?.media_key).filter(Boolean)).toEqual(['s0e1', 's0e1r1']);
    expect(poolLessonEndLine(rb.outcome)).toBe('Back in a week · 1 to get right');
  });

  it('says it is done, and what waits, without a total', () => {
    expect(poolFinishLines('today', 0).title).toBe("Today's revision done 🎉");
    expect(poolFinishLines('today', 0).line).toMatch(/back tomorrow/);
    expect(poolFinishLines('more', 3).line).toMatch(/^3 more waiting/);
  });
});

describe("Home's row", () => {
  it('one "Today\'s revision" row instead of a row per revision, after the tutor\'s homework', () => {
    expect(revisionPoolRow({ lessons: 3, seconds: 1150, waiting: 4, in_progress: false, bar: null })).toMatchObject({
      title: "Today's revision", progress: '3 lessons', size: '~19 min', due: '4 more waiting', tone: 'none', route: '/revision',
    });
    expect(revisionPoolRow({ lessons: 0, seconds: 0, waiting: 2, in_progress: false, bar: null })).toMatchObject({ progress: '✓ done today', due: '2 more waiting', route: '/revision?round=more' });
    expect(revisionPoolRow({ lessons: 0, seconds: 0, waiting: 0, in_progress: false, bar: null })).toBeNull();
    const lessons = [1, 2, 3].map((i) => ({
      id: `r${i}`, title: `rev ${i}`, created_at: '2026-11-01', status: 'revision' as const, locked: false, revision_due: true, revision: 1, due_ms: T0, size: '5 questions · ~4 min', tutor_name: null,
    }));
    const off = homeHomework([], [], { lessons });
    expect(off.rows.map((r) => r.key)).toEqual(['revision:r1', 'revision:r2', 'revision:r3']);
    const on = homeHomework([], [], { lessons, pool: { lessons: 2, seconds: 600, waiting: 1, in_progress: false, bar: null } });
    expect(on.rows.map((r) => r.key)).toEqual(['pool:today']);
    expect(on.more).toBe(0);
  });
});
