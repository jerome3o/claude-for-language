/**
 * Golden vectors: Today's revision (shared/study/revisionPool.ts) — the setting, today's box and what waits,
 * another round, the mixed run's layout (interleaved units, titles, sources) and the split back into each
 * lesson's attempt. Writes revision-pool.json; checked by core/…/RevisionPoolParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildPoolLesson,
  fillBox,
  isRevisionBoxChoice,
  nextRevisionRound,
  poolFinishLines,
  poolLessonEndLine,
  poolMediaKey,
  poolMinutesLabel,
  poolSourceOf,
  revisionBoxLabel,
  revisionBoxMinutes,
  revisionBoxSummary,
  splitPoolAttempt,
  stepSeconds,
  todaysRevision,
  type PoolLesson,
  type PoolPart,
} from '../../../shared/study/revisionPool';
import type { ExerciseAttempt } from '../../../shared/lesson/attempt';
import type { CustomLessonSpec, LessonExercise } from '../../../shared/lesson/types';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = rng(20261209);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

// ---- The setting
const settings = [null, undefined, 0, 5, 10, 20, 30, 45, '20', -1].map((v) => ({
  value: typeof v === 'number' ? v : null,
  choice: isRevisionBoxChoice(v),
  minutes: revisionBoxMinutes(v),
}));
const labels = [0, 10, 20, 30].map((m) => ({ minutes: m, label: revisionBoxLabel(m), summary: revisionBoxSummary(m) }));
const TYPES = ['note', 'choice', 'translate', 'scramble', 'speak', 'conversation', 'write_handwriting', 'mystery', 'judge', 'gap_choice'];
const sizes = Array.from({ length: 60 }, () => {
  const types = Array.from({ length: int(0, 12) }, () => pick(TYPES));
  const seconds = stepSeconds(types);
  return { types, seconds, label: poolMinutesLabel(seconds) };
});

// ---- Today's box
const T0 = 1_796_000_000_000;
const DAY = 86_400_000;
const boxes = Array.from({ length: 400 }, (_, n) => {
  const lessons: PoolLesson[] = Array.from({ length: int(0, 9) }, (_, k) => {
    const dueBefore = r() < 0.8;
    const ran = r() < 0.25;
    return {
      id: r() < 0.2 ? `same-${k}` : `l${n}-${k}`,
      due_ms: dueBefore ? T0 - int(0, 9) * DAY - pick([0, 0, 3_600_000]) : null,
      due_now: ran ? r() < 0.1 : r() < 0.85,
      ran_today: ran,
      seconds: pick([60, 180, 300, 480, 600, 900, 1500, 0]),
      questions: int(1, 12),
    };
  });
  const minutes = pick([10, 20, 30, 0, 20]);
  const day = pick(['2026-12-09', '2026-12-10', '2027-01-01']);
  const pool = todaysRevision(lessons, minutes, day);
  return { lessons, minutes, day, pool, next: nextRevisionRound(lessons, pool, minutes), fill: fillBox(lessons, minutes) };
});

// ---- One mixed run: layout + split
const ex = (type: string): LessonExercise => ({ type } as unknown as LessonExercise);
const runs = Array.from({ length: 150 }, (_, n) => {
  const parts: PoolPart[] = Array.from({ length: int(1, 4) }, (_, k) => {
    const sections = Array.from({ length: int(1, 3) }, () => Array.from({ length: int(1, 6) }, () => pick(['note', 'note', 'choice', 'translate', 'scramble', 'write_handwriting', 'match'])));
    const spec: CustomLessonSpec = { title: `L${k}`, sections: sections.map((types, si) => ({ title: `s${si}`, exercises: types.map(ex) })) };
    const keys: string[] = [];
    sections.forEach((types, si) => types.forEach((t, i) => { if (t !== 'note' && r() < 0.6) keys.push(`s${si}e${i}`); }));
    return { lesson_id: `L${n}-${k}`, title: pick(['把 sentences', '了 · 我吃了饭', 'China trip 1 · 在机场']), icon: pick([null, '🧩', '', '🍜']), spec, keys: r() < 0.15 ? null : keys };
  });
  const skipHandwriting = r() < 0.3;
  const build = buildPoolLesson(parts, { skipHandwriting });
  // A played run: every pooled exercise once (main pass), a few retried, some recordings.
  const rows: ExerciseAttempt[] = [];
  build.spec.sections.forEach((s, si) => s.exercises.forEach((e, i) => {
    const scored = e.type !== 'note';
    const correct = scored ? r() < 0.7 : null;
    const row: ExerciseAttempt = { section: si, index: i, type: e.type, correct, points: correct ? 1 : 0, max_points: scored ? 1 : 0, duration_ms: int(0, 60_000) };
    if (scored && r() < 0.3) row.answer = { recording: { media_key: `s${si}e${i}`, duration_ms: 2000 } };
    rows.push(row);
    if (correct === false) rows.push({ ...row, correct: true, points: 1, retry: 1, ...(r() < 0.5 ? { answer: { recording: { media_key: `s${si}e${i}r1`, duration_ms: 1500 } } } : {}) });
  }));
  if (r() < 0.2) rows.push({ section: 99, index: 0, type: 'choice', correct: true, points: 1, max_points: 1, duration_ms: 5 });
  const attempt = { started_at: '2026-12-09T10:00:00.000Z', duration_ms: 123, exercises: rows };
  const keysToMap = [...build.sources.flatMap((s, si) => s.map((_, i) => `s${si}e${i}`)), 's99e0', 'bad', 's0e9'];
  return {
    parts: parts.map((p) => ({ lesson_id: p.lesson_id, title: p.title, icon: p.icon, sections: p.spec.sections.map((s) => s.exercises.map((e) => e.type)), keys: p.keys })),
    skipHandwriting,
    titles: build.spec.sections.map((s) => s.title),
    types: build.spec.sections.map((s) => s.exercises.map((e) => e.type)),
    sources: build.sources,
    sourceOf: keysToMap.map((k) => ({ key: k, src: poolSourceOf(build.sources, k) })),
    media: [...keysToMap, 's0e0r2', 's1e0r1'].map((k) => ({ key: k, mapped: poolMediaKey(build.sources, k) })),
    attempt,
    split: splitPoolAttempt(attempt, build.sources, [...parts.map((p) => p.lesson_id), 'nobody']),
  };
});

const words = [
  ...[{ keys: ['s0e1'], missed: [] }, { keys: ['s0e1', 's0e2'], missed: ['s0e2'] }, { keys: ['a', 'b', 'c'], missed: ['a', 'b'] }].map((o) => ({ outcome: o, line: poolLessonEndLine(o) })),
];
const finish = (['today', 'more'] as const).flatMap((round) => [0, 1, 4].map((waiting) => ({ round, waiting, ...poolFinishLines(round, waiting) })));

writeFileSync(join(OUT, 'revision-pool.json'), JSON.stringify({ settings, labels, sizes, boxes, runs, words, finish }));
console.log(`revision-pool: ${boxes.length} boxes, ${runs.length} runs`);
