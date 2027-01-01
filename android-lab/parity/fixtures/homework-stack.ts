/**
 * Golden vectors: the 📚 homework stack (shared/homework/stack.ts) — which exercises are pooled, the order (oldest
 * first, 3 interleaved), the state machine (right / miss → 3–10 cards later / Later ›, a lesson finished), the retry
 * gap, revision cards (sources, intake order, the daily allowance over study days, spread through the queue, counts),
 * reconciling a saved stack with a changed pool, the explanation notes, a finished lesson's run and the words.
 * Writes homework-stack.json; checked by core/…/HomeworkStackParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  answerStack,
  laterStack,
  reconcileStack,
  stackBringBackLabel,
  stackPriorityLine,
  stackSummary,
  stackAdvanceFeel,
  stackBackLine,
  stackBannerSignal,
  stackCardMoment,
  stackSignalOf,
  stackSignalOfMoment,
  STACK_CARD_FRONT,
  STACK_CARD_SIGNALS,
  type StackCardFace,
  stackCountLabel,
  stackEntryLabel,
  stackExerciseKey,
  stackExercises,
  stackExplanation,
  stackCounts,
  stackCountsLabel,
  stackRetryGap,
  stackRevisionItems,
  stackRevisionSource,
  stackRevisionDoneLine,
  stackRevisionsADay,
  stackRevisionsLabel,
  stackRevisionsSummary,
  isStackRevisionsChoice,
  spreadIn,
  stackLeftLabel,
  stackLessonDoneLine,
  stackLessonResult,
  stackOrder,
  type StackItem,
  type StackSource,
  type StackState,
} from '../../../shared/homework/stack';
import type { ExerciseAttempt } from '../../../shared/lesson/attempt';
import { LESSON_FEEL_MOMENTS } from '../../../shared/lesson/feedback';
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
const r = rng(20261212);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

const TYPES = ['note', 'choice', 'translate', 'scramble', 'oral_expression', 'speak', 'conversation', 'write_handwriting', 'judge', 'gap_choice', 'mystery'];
const specOf = (sections: string[][]): Pick<CustomLessonSpec, 'sections'> => ({
  sections: sections.map((types) => ({ title: '', exercises: types.map((type) => ({ type } as unknown as LessonExercise)) })),
});
const randomSections = () => Array.from({ length: int(1, 3) }, () => Array.from({ length: int(0, 6) }, () => pick(TYPES)));

// ---- Which exercises are pooled
const pooled = Array.from({ length: 60 }, () => {
  const sections = randomSections();
  const skip = r() < 0.4;
  return { sections, skip, exercises: stackExercises(specOf(sections), { skipHandwriting: skip }) };
});

// ---- Sources and the order
const DATES = [null, '2026-12-01', '2026-12-03', '2026-12-03', '2026-12-10'];
const CREATED = ['2026-11-01T10:00:00.000Z', '2026-11-20T08:00:00.000Z', '2026-11-20T08:00:00.000Z', '2026-12-02T09:30:00.000Z'];
function randomSources(): StackSource[] {
  return Array.from({ length: int(0, 6) }, (_, i) => {
    const sections = randomSections();
    return {
      id: `L${int(0, 40)}${i}`,
      assignment_id: r() < 0.3 ? null : `A${i}`,
      due_date: pick(DATES),
      created_at: pick(CREATED),
      exercises: stackExercises(specOf(sections)),
    };
  });
}
const orders = Array.from({ length: 50 }, () => {
  const sources = randomSources();
  const window = pick([1, 2, 3, 3, 3, 4]);
  return { sources, window, items: stackOrder(sources, window) };
});

// ---- The state machine: a sequence of answers / Later ›, every step's result
const runs = Array.from({ length: 50 }, () => {
  const sources = randomSources();
  const items = stackOrder(sources);
  let state = reconcileStack(items, null);
  const steps: Array<{ op: 'answer' | 'later'; right: boolean; key: string; state: StackState; completed: string | null; back_in: number | null; at_end: boolean }> = [];
  for (let n = 0; n < 40 && state.queue.length > 0; n++) {
    const roll = r();
    const op = roll < 0.55 ? 'right' : roll < 0.88 ? 'wrong' : roll < 0.96 ? 'later' : 'other';
    // Mostly the top card; sometimes another one in the queue, or a key not in it.
    const key = op === 'other' ? (r() < 0.5 ? 'nope#s0e0' : pick(state.queue)) : r() < 0.85 ? state.queue[0] : pick(state.queue);
    if (op === 'later') {
      state = laterStack(state, key);
      steps.push({ op: 'later', right: false, key, state, completed: null, back_in: null, at_end: false });
    } else {
      const right = op === 'right' || (op === 'other' && r() < 0.5);
      const res = answerStack(state, items, key, right);
      state = res.state;
      steps.push({ op: 'answer', right, key, state, completed: res.completed, back_in: res.back_in, at_end: res.at_end });
    }
  }
  return { sources, items, steps };
});

// ---- The retry gap
const gaps = Array.from({ length: 200 }, (_, n) => {
  const key = `${pick(['L1', 'abc-123', '了', 'L9@run-2'])}#s${int(0, 4)}e${int(0, 12)}`;
  const answered = n < 10 ? n : int(0, 5000);
  return { key, answered, gap: stackRetryGap(key, answered) };
});

// ---- Spreading new cards through a queue
const spreads = Array.from({ length: 40 }, (_, n) => {
  const queue = Array.from({ length: int(0, 14) }, (_, i) => `q${i}`);
  const fresh = Array.from({ length: n < 3 ? n : int(0, 7) }, (_, i) => `f${i}`);
  return { queue, fresh, result: spreadIn(queue, fresh) };
});

// ---- Revision sources and their intake order
const REV_SECTIONS = () => randomSections();
function randomRevisionSources(): Array<{ lesson: { lesson_id: string; run_id: string; due_ms: number; keys: string[] }; sections: string[][]; skip: boolean; source: StackSource }> {
  return Array.from({ length: int(0, 4) }, (_, i) => {
    const sections = REV_SECTIONS();
    const all: string[] = [];
    sections.forEach((types, si) => types.forEach((_, ei) => all.push(`s${si}e${ei}`)));
    const keys = all.filter(() => r() < 0.6);
    if (r() < 0.2) keys.push('s9e9');
    const lesson = { lesson_id: `R${int(0, 30)}${i}`, run_id: `run-${int(0, 9)}`, due_ms: pick([0, 1_765_000_000_000, 1_765_100_000_123, 1_765_100_000_123]), keys };
    const skip = r() < 0.3;
    return { lesson, sections, skip, source: stackRevisionSource(lesson, specOf(sections), { skipHandwriting: skip }) };
  });
}
const revisionSources = Array.from({ length: 40 }, () => {
  const list = randomRevisionSources();
  return { list, items: stackRevisionItems(list.map((x) => x.source)) };
});

// ---- Revisions in the stack: reconcile over study days with answers between, every step's result
const DAYS = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-18'];
const revisionRuns = Array.from({ length: 40 }, () => {
  const homework = stackOrder(randomSources());
  const revs = stackRevisionItems(randomRevisionSources().map((x) => x.source));
  const items: StackItem[] = [...homework, ...revs];
  const revisions = pick([0, 1, 2, 3, 5, 5, 10, 60, -2]);
  let state: StackState | null = r() < 0.2 ? null : reconcileStack(homework, null);
  const start = state;
  let dayIdx = 0;
  const steps: Array<{ op: 'open' | 'answer'; day: string; revisions: number; key: string; right: boolean; state: StackState; completed: string | null; back_in: number | null; at_end: boolean; counts: ReturnType<typeof stackCounts> }> = [];
  for (let n = 0; n < 30; n++) {
    if (n === 0 || r() < 0.2) {
      if (n > 0 && r() < 0.6) dayIdx = Math.min(DAYS.length - 1, dayIdx + 1);
      const rv = r() < 0.15 ? pick([0, 2, 5]) : revisions;
      state = reconcileStack(items, state, { revisions: rv, day: DAYS[dayIdx] });
      steps.push({ op: 'open', day: DAYS[dayIdx], revisions: rv, key: '', right: false, state, completed: null, back_in: null, at_end: false, counts: stackCounts(state, items) });
      continue;
    }
    if (!state || state.queue.length === 0) continue;
    const key = r() < 0.85 ? state.queue[0] : pick(state.queue);
    const right = r() < 0.6;
    const res = answerStack(state, items, key, right);
    state = res.state;
    steps.push({ op: 'answer', day: DAYS[dayIdx], revisions, key, right, state, completed: res.completed, back_in: res.back_in, at_end: res.at_end, counts: stackCounts(state, items) });
  }
  return { items, start, steps };
});

// ---- Reconcile a saved stack with a changed pool
const reconciles = Array.from({ length: 40 }, () => {
  const before = stackOrder(randomSources());
  let state = reconcileStack(before, null);
  for (let n = 0; n < int(0, 12) && state.queue.length > 0; n++) state = answerStack(state, before, state.queue[0], r() < 0.6).state;
  // Drop some sources, add others.
  const keep = new Set(before.map((i) => i.source_id).filter(() => r() < 0.6));
  const kept = before.filter((i) => keep.has(i.source_id));
  const extra = stackOrder(randomSources()).filter((i) => !keep.has(i.source_id));
  const after = [...kept, ...extra];
  const saved = r() < 0.15 ? null : state;
  return { items: after, saved, result: reconcileStack(after, saved) };
});

// ---- What matters first: levels on the sources, over a stack saved without them and then with answers
const LEVELS = ['high', 'medium', 'low', 'later'] as const;
const prioritised = Array.from({ length: 50 }, () => {
  const plain = randomSources();
  const sources = plain.map((s) => {
    if (r() < 0.2) return s;
    const p: Record<string, (typeof LEVELS)[number]> = {};
    if (r() < 0.5) p.all = pick(LEVELS);
    for (let i = 0; i < 3; i++) if (r() < 0.5) p[`s${i}`] = pick(LEVELS);
    for (const e of s.exercises) if (r() < 0.3) p[`s${e.section}e${e.index}`] = pick(LEVELS);
    return { ...s, priorities: p };
  });
  const before = stackOrder(plain);
  let saved: StackState | null = r() < 0.2 ? null : reconcileStack(before, null);
  for (let n = 0; saved && n < int(0, 8) && saved.queue.length > 0; n++) saved = answerStack(saved, before, saved.queue[0], r() < 0.5).state;
  const items = [...stackOrder(sources), ...stackRevisionItems(randomRevisionSources().map((x) => x.source))];
  const result = reconcileStack(items, saved, { revisions: 3, day: '2027-01-01' });
  const summary = stackSummary(result, items);
  return { sources, items, saved, result, summary, line: stackPriorityLine(summary), bring_back: stackBringBackLabel(summary.set_aside) };
});

// ---- Explanations
const explanations = Array.from({ length: 60 }, () => {
  const sections = randomSections();
  const section = int(0, sections.length - 1);
  const index = int(0, Math.max(0, sections[section].length - 1));
  return { sections, section, index, keys: stackExplanation(specOf(sections), section, index) };
});

// ---- A finished lesson's run
const results = Array.from({ length: 40 }, () => {
  const rows: ExerciseAttempt[] = Array.from({ length: int(0, 8) }, () => {
    const correct = r() < 0.1 ? null : r() < 0.6;
    const max = int(0, 3);
    return {
      section: int(0, 2),
      index: int(0, 5),
      type: pick(['choice', 'translate', 'conversation', 'judge']),
      correct,
      points: correct ? int(0, max) : 0,
      max_points: max,
      duration_ms: int(-10, 90_000),
      ...(r() < 0.3 ? { retry: int(1, 3) } : {}),
    };
  });
  return { rows, started_at: '2026-12-10T09:00:00.000Z', result: stackLessonResult(rows, '2026-12-10T09:00:00.000Z') };
});

// ---- Words
const words = {
  counts: [0, 1, 2, 18].map((n) => ({ n, count: stackCountLabel(n), entry: stackEntryLabel(n), left: stackLeftLabel(n) })),
  back: [[0, true], [0, false], [1, false], [1, true], [2, true], [3, false]].map(([b, e]) => ({ back_in: b, at_end: e, line: stackBackLine(b as number, e as boolean) })),
  titles: ['了 · 我吃了饭', 'Restaurant'].map((t) => ({
    title: t,
    done: stackLessonDoneLine(t),
    revised_clean: stackRevisionDoneLine(t, { keys: ['s0e1'], missed: [] }),
    revised_missed: stackRevisionDoneLine(t, { keys: ['s0e1', 's0e2', 's1e0'], missed: ['s0e2', 's1e0'] }),
  })),
  counts_labels: [{ new: 5, missed: 2, revision: 3 }, { new: 0, missed: 0, revision: 0 }].map((c) => ({ ...c, label: stackCountsLabel(c) })),
  revisions_setting: [null, 0, 1, 3, 5, 10, 20, 50, 51, -1].map((v) => ({
    stored: v,
    valid: isStackRevisionsChoice(v),
    value: stackRevisionsADay(v),
  })),
  revisions_words: [0, 1, 3, 5, 20].map((n) => ({ n, label: stackRevisionsLabel(n), summary: stackRevisionsSummary(n) })),
  keys: ['L1#s2e3', 'plain', 'a#b#s0e1'].map((k) => ({ key: k, exercise: stackExerciseKey(k) })),
};

// ---- The card turns round: a showing's signals → each moment, then the advance feel
const cards = Array.from({ length: 60 }, () => {
  const reduce = r() < 0.2;
  let face: StackCardFace = STACK_CARD_FRONT;
  const signals = Array.from({ length: int(0, 5) }, () => pick([...STACK_CARD_SIGNALS]));
  const moments = signals.map((s) => {
    const m = stackCardMoment(face, s, reduce);
    face = m.face;
    return m;
  });
  const correct = r() < 0.15 ? null : r() < 0.6;
  return { reduce, signals, moments, correct, advance: stackAdvanceFeel(face, correct) };
});
const cardWords = {
  verdicts: ['correct', 'acceptable', 'almost', 'close', 'wrong', 'right', 'checking', '', null, 'needs_work', 'missed_it'].map((v) => ({ verdict: v, signal: stackSignalOf(v) })),
  moments: LESSON_FEEL_MOMENTS.map((m) => ({ moment: m, signal: stackSignalOfMoment(m) })),
  banners: [[true, false], [true, true], [false, true], [false, false]].map(([ok, partial]) => ({ ok, partial, signal: stackBannerSignal(ok, partial) })),
};

writeFileSync(join(OUT, 'homework-stack.json'), JSON.stringify({ pooled, orders, runs, gaps, spreads, revisionSources, revisionRuns, reconciles, prioritised, explanations, results, words, cards, card_words: cardWords }));
