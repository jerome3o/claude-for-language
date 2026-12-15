import { describe, it, expect } from 'vitest';
import {
  answerStack,
  laterStack,
  compareStackSources,
  NEW_STACK,
  reconcileStack,
  stackBackLine,
  stackCurrent,
  stackEntryLabel,
  stackExerciseKey,
  stackExercises,
  stackExplanation,
  stackItemKey,
  stackLeftLabel,
  stackLessonResult,
  stackOrder,
  stackSourceDone,
  stackRetryGap,
  stackCounts,
  stackCountsLabel,
  stackRevisionItems,
  stackRevisionSource,
  stackRevisionSourceId,
  stackRevisionDoneLine,
  stackRevisionsADay,
  isStackRevisionsChoice,
  stackRevisionsLabel,
  spreadIn,
  STACK_RETRY_MIN,
  STACK_RETRY_MAX,
  STACK_REVISIONS_DEFAULT,
  type StackItem,
  STACK_CARD_FRONT,
  stackAdvanceFeel,
  stackBannerSignal,
  stackCardMoment,
  stackSignalOf,
  stackSignalOfMoment,
  type StackCardFace,
  type StackSource,
  type StackState,
} from './stack';
import type { CustomLessonSpec, LessonExercise } from '../lesson/types';
import type { ExerciseAttempt } from '../lesson/attempt';

const note = (title = 'Intro'): LessonExercise => ({ type: 'note', title, body: 'Body' } as unknown as LessonExercise);
const choice = (): LessonExercise => ({ type: 'choice', question: '你好?', options: ['a', 'b'], correct: 0 } as unknown as LessonExercise);
const oral = (): LessonExercise => ({ type: 'oral_expression', prompt: 'Talk about your weekend.' } as unknown as LessonExercise);
const hand = (): LessonExercise => ({ type: 'write_handwriting', answer: '你好' } as unknown as LessonExercise);
const translate = (): LessonExercise => ({ type: 'translate', english: 'Hello', reference_hanzi: '你好' } as unknown as LessonExercise);

function src(id: string, n: number, due: string | null = null, created = '2026-12-01T00:00:00Z'): StackSource {
  return { id, assignment_id: `a-${id}`, due_date: due, created_at: created, exercises: Array.from({ length: n }, (_, i) => ({ section: 0, index: i, type: 'choice' })) };
}

describe('stackExercises', () => {
  const spec: Pick<CustomLessonSpec, 'sections'> = {
    sections: [
      { title: 'A', exercises: [note(), choice(), oral(), translate()] },
      { title: 'B', exercises: [hand(), note('More'), choice()] },
    ],
  };
  it('leaves out notes and talk-for-a-minute (oral_expression)', () => {
    expect(stackExercises(spec).map((e) => `${e.section}.${e.index}:${e.type}`)).toEqual(['0.1:choice', '0.3:translate', '1.0:write_handwriting', '1.2:choice']);
  });
  it('honours Skip handwriting', () => {
    expect(stackExercises(spec, { skipHandwriting: true }).map((e) => e.type)).toEqual(['choice', 'translate', 'choice']);
  });
});

describe('stackOrder', () => {
  it('orders sources oldest / most overdue first, then sent, then id', () => {
    const a = src('a', 1, '2026-12-05');
    const b = src('b', 1, '2026-12-01');
    const c = src('c', 1, null, '2026-11-01T00:00:00Z');
    const d = src('d', 1, '2026-12-01', '2026-11-30T00:00:00Z');
    expect([a, b, c, d].sort(compareStackSources).map((s) => s.id)).toEqual(['d', 'b', 'a', 'c']);
  });

  it('interleaves the oldest three, each in its own order, the next joining when one runs out', () => {
    const order = stackOrder([src('a', 1, '2026-12-01'), src('b', 3, '2026-12-02'), src('c', 2, '2026-12-03'), src('d', 2, '2026-12-04')]);
    expect(order.map((i) => i.key)).toEqual([
      'a#s0e0', 'b#s0e0', 'c#s0e0',
      'b#s0e1', 'c#s0e1', 'd#s0e0',
      'b#s0e2', 'd#s0e1',
    ]);
    expect(order[0]).toMatchObject({ source_id: 'a', lesson_id: 'a', assignment_id: 'a-a', section: 0, index: 0, type: 'choice', revision: false });
  });

  it('keeps each source in its own relative order and is deterministic', () => {
    const sources = [src('x', 4), src('y', 2), src('z', 5), src('w', 3)];
    const o1 = stackOrder(sources);
    const o2 = stackOrder([...sources].reverse());
    expect(o1).toEqual(o2);
    for (const s of sources) {
      const mine = o1.filter((i) => i.source_id === s.id).map((i) => i.index);
      expect(mine).toEqual([...mine].sort((p, q) => p - q));
      expect(mine.length).toBe(s.exercises.length);
    }
  });

  it('skips sources with nothing to pool', () => {
    expect(stackOrder([src('a', 0), src('b', 1)]).map((i) => i.source_id)).toEqual(['b']);
  });

  it('keys round-trip', () => {
    expect(stackItemKey('L1', 2, 3)).toBe('L1#s2e3');
    expect(stackExerciseKey('L1#s2e3')).toBe('s2e3');
  });
});

describe('answerStack', () => {
  const items = stackOrder([src('a', 3), src('b', 3)]);
  const start = reconcileStack(items, null);

  it('a right answer is done; the last of a lesson completes it', () => {
    let s = start;
    expect(stackCurrent(s)).toBe('a#s0e0');
    let r = answerStack(s, items, 'a#s0e0', true);
    expect(r.completed).toBeNull();
    expect(r.state.queue.length).toBe(5);
    s = r.state;
    for (const k of ['b#s0e0', 'a#s0e1', 'b#s0e1']) s = answerStack(s, items, k, true).state;
    r = answerStack(s, items, 'a#s0e2', true);
    expect(r.completed).toBe('a');
    expect(stackSourceDone(r.state, items, 'a')).toBe(true);
    expect(stackSourceDone(r.state, items, 'b')).toBe(false);
  });

  it(`a miss comes back ${STACK_RETRY_MIN}–${STACK_RETRY_MAX} cards later, or at the end`, () => {
    const big = stackOrder([src('a', 8), src('b', 8)]);
    const s0 = reconcileStack(big, null);
    const r = answerStack(s0, big, 'a#s0e0', false);
    const gap = stackRetryGap('a#s0e0', 0);
    expect(r.back_in).toBe(gap);
    expect(r.at_end).toBe(false);
    expect(r.state.queue.indexOf('a#s0e0')).toBe(gap);
    expect(r.state.queue.filter((k) => k !== 'a#s0e0')).toEqual(s0.queue.slice(1));
    expect(r.state.missed).toEqual(['a#s0e0']);
    // Near the end: at the end.
    let s: StackState = { ...start, queue: ['a#s0e2', 'b#s0e2'] };
    const r2 = answerStack(s, items, 'a#s0e2', false);
    expect(r2.state.queue).toEqual(['b#s0e2', 'a#s0e2']);
    expect(r2.at_end).toBe(true);
    s = { ...start, queue: ['b#s0e2'] };
    const r3 = answerStack(s, items, 'b#s0e2', false);
    expect(r3.state.queue).toEqual(['b#s0e2']);
    expect(r3.back_in).toBe(0);
  });

  it('the gap is 3–10, spread over the range, and the same for the same card + answer count', () => {
    const seen = new Set<number>();
    for (let n = 0; n < 400; n++) {
      const g = stackRetryGap(`L${n % 7}#s0e${n % 5}`, n);
      expect(g).toBeGreaterThanOrEqual(3);
      expect(g).toBeLessThanOrEqual(10);
      seen.add(g);
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
    expect(stackRetryGap('x#s0e1', 4)).toBe(stackRetryGap('x#s0e1', 4));
  });

  it('a missed card is done once answered right', () => {
    let s = answerStack(start, items, 'a#s0e0', false).state;
    s = answerStack(s, items, 'a#s0e0', true).state;
    expect(s.done).toContain('a#s0e0');
    expect(s.missed).toEqual([]);
    expect(s.answered).toBe(2);
  });

  it('an unknown key changes nothing', () => {
    expect(answerStack(start, items, 'zzz', true).state).toBe(start);
  });
});

describe('reconcileStack', () => {
  it('resumes where it was; finished lessons drop out; new ones join at the end', () => {
    const items = stackOrder([src('a', 2), src('b', 2)]);
    let s = reconcileStack(items, null);
    s = answerStack(s, items, 'a#s0e0', true).state;
    s = answerStack(s, items, 'b#s0e0', false).state;
    // Next time: lesson a finished elsewhere, c is new.
    const later = stackOrder([src('b', 2), src('c', 1)]);
    const r = reconcileStack(later, JSON.parse(JSON.stringify(s)));
    expect(r.queue).toEqual(['b#s0e1', 'b#s0e0', 'c#s0e0']);
    expect(r.done).toEqual([]);
    expect(r.missed).toEqual(['b#s0e0']);
    expect(r.answered).toBe(2);
  });
  it('a fresh stack is the order itself', () => {
    const items = stackOrder([src('a', 2)]);
    expect(reconcileStack(items, NEW_STACK).queue).toEqual(['a#s0e0', 'a#s0e1']);
  });
  it('a stack saved before revisions (misses / offered, no rev_day) still loads', () => {
    const items = stackOrder([src('a', 2)]);
    const old = { queue: ['a#s0e1'], done: ['a#s0e0'], missed: ['a#s0e1'], misses: { a: 1 }, offered: ['a'], answered: 3 } as unknown as StackState;
    expect(reconcileStack(items, old, { day: '2026-12-15' })).toEqual({ queue: ['a#s0e1'], done: ['a#s0e0'], missed: ['a#s0e1'], answered: 3, rev_day: '2026-12-15', rev_taken: 0 });
  });
});

describe('revisions in the stack', () => {
  const spec: Pick<CustomLessonSpec, 'sections'> = {
    sections: [{ title: 'A', exercises: [note(), choice(), oral(), translate(), choice(), hand()] }],
  };
  const rev = (id: string, due: number, keys: string[]): StackSource =>
    stackRevisionSource({ lesson_id: id, run_id: `run-${id}`, due_ms: due, keys }, spec);

  it('a revision source: its revision keys minus hidden types, keyed by lesson + run', () => {
    const s = rev('L1', Date.UTC(2026, 11, 1), ['s0e1', 's0e2', 's0e4']);
    expect(s.id).toBe(stackRevisionSourceId('L1', 'run-L1'));
    expect(s.id).toBe('L1@run-L1');
    expect(s.lesson_id).toBe('L1');
    expect(s.revision).toBe(true);
    expect(s.created_at).toBe('2026-12-01T00:00:00.000Z');
    expect(s.exercises.map((e) => `s${e.section}e${e.index}`)).toEqual(['s0e1', 's0e4']);
    const sk = stackRevisionSource({ lesson_id: 'L', run_id: 'r', due_ms: 0, keys: ['s0e5', 's0e1'] }, spec, { skipHandwriting: true });
    expect(sk.exercises.map((e) => e.index)).toEqual([1]);
  });

  it('intake order: most overdue lesson first, each in its own order', () => {
    const items = stackRevisionItems([rev('B', 2000, ['s0e1', 's0e3']), rev('A', 1000, ['s0e3', 's0e4'])]);
    expect(items.map((i) => i.key)).toEqual(['A@run-A#s0e3', 'A@run-A#s0e4', 'B@run-B#s0e1', 'B@run-B#s0e3']);
    expect(items.every((i) => i.revision)).toBe(true);
    expect(items[0]).toMatchObject({ source_id: 'A@run-A', lesson_id: 'A', assignment_id: null });
  });

  it('spreads new cards evenly through the queue', () => {
    expect(spreadIn(['a', 'b', 'c', 'd', 'e', 'f'], ['X', 'Y'])).toEqual(['a', 'b', 'X', 'c', 'd', 'Y', 'e', 'f']);
    expect(spreadIn([], ['X', 'Y'])).toEqual(['X', 'Y']);
    expect(spreadIn(['a'], [])).toEqual(['a']);
  });

  const homework = stackOrder([src('h', 6)]);
  const revs = stackRevisionItems([rev('A', 1000, ['s0e1', 's0e3', 's0e4']), rev('B', 2000, ['s0e1', 's0e3', 's0e4'])]);
  const all: StackItem[] = [...homework, ...revs];

  it('takes up to N a day, spread through the queue, and counts them green', () => {
    const s = reconcileStack(all, null, { revisions: 2, day: '2026-12-15' });
    expect(s.queue.filter((k) => k.includes('@'))).toEqual(['A@run-A#s0e1', 'A@run-A#s0e3']);
    expect(s.queue.length).toBe(8);
    expect(s.queue[0]).toBe('h#s0e0');
    expect(s.rev_day).toBe('2026-12-15');
    expect(s.rev_taken).toBe(2);
    expect(stackCounts(s, all)).toEqual({ new: 6, missed: 0, revision: 2 });
    // Opening again the same day takes no more.
    expect(reconcileStack(all, s, { revisions: 2, day: '2026-12-15' })).toEqual(s);
  });

  it('the allowance is per study day, and never more than N waiting', () => {
    let s = reconcileStack(all, null, { revisions: 2, day: '2026-12-15' });
    // Answer one revision card right today: no more join today.
    s = answerStack(s, all, 'A@run-A#s0e1', true).state;
    s = reconcileStack(all, s, { revisions: 2, day: '2026-12-15' });
    expect(s.queue.filter((k) => k.includes('@'))).toEqual(['A@run-A#s0e3']);
    // Tomorrow: one is still waiting, so one more joins (2 waiting at most).
    s = reconcileStack(all, s, { revisions: 2, day: '2026-12-16' });
    expect(s.queue.filter((k) => k.includes('@')).sort()).toEqual(['A@run-A#s0e3', 'A@run-A#s0e4']);
    expect(s.rev_taken).toBe(1);
    // A bigger setting lets more in at once.
    s = reconcileStack(all, s, { revisions: 5, day: '2026-12-16' });
    expect(s.queue.filter((k) => k.includes('@')).length).toBe(5);
  });

  it('Off (0) leaves every revision card out', () => {
    const on = reconcileStack(all, null, { revisions: 3, day: 'd' });
    const off = reconcileStack(all, on, { revisions: 0, day: 'd' });
    expect(off.queue).toEqual(homework.map((i) => i.key));
    expect(stackCounts(off, all).revision).toBe(0);
  });

  it("a lesson's revision completes only when every card of it is right — joined over days", () => {
    let s = reconcileStack(all, null, { revisions: 2, day: 'd1' });
    s = answerStack(s, all, 'A@run-A#s0e1', true).state;
    const r = answerStack(s, all, 'A@run-A#s0e3', true);
    expect(r.completed).toBeNull();
    s = reconcileStack(all, r.state, { revisions: 2, day: 'd2' });
    expect(s.queue).toContain('A@run-A#s0e4');
    const done = answerStack(s, all, 'A@run-A#s0e4', true);
    expect(done.completed).toBe('A@run-A');
  });

  it('a revision recorded elsewhere drops out; its next revision is new cards', () => {
    const s = reconcileStack(all, null, { revisions: 2, day: 'd1' });
    const next = stackRevisionItems([stackRevisionSource({ lesson_id: 'A', run_id: 'run-2', due_ms: 5000, keys: ['s0e1'] }, spec)]);
    const r = reconcileStack([...homework, ...next], s, { revisions: 2, day: 'd1' });
    expect(r.queue.filter((k) => k.includes('@'))).toEqual([]);
    expect(r.rev_taken).toBe(2);
    const t = reconcileStack([...homework, ...next], r, { revisions: 2, day: 'd2' });
    expect(t.queue.filter((k) => k.includes('@'))).toEqual(['A@run-2#s0e1']);
  });

  it('counts: a missed card is red whatever it is', () => {
    let s = reconcileStack(all, null, { revisions: 2, day: 'd' });
    s = answerStack(s, all, s.queue[0], false).state;
    const rk = s.queue.find((k) => k.includes('@'))!;
    s = { ...s, queue: [rk, ...s.queue.filter((k) => k !== rk)] };
    s = answerStack(s, all, rk, false).state;
    expect(stackCounts(s, all)).toEqual({ new: 5, missed: 2, revision: 1 });
    expect(stackCountsLabel(stackCounts(s, all))).toBe('5 new, 2 coming back, 1 revision');
  });

  it('the setting', () => {
    expect(stackRevisionsADay(null)).toBe(STACK_REVISIONS_DEFAULT);
    expect(stackRevisionsADay(0)).toBe(0);
    expect(stackRevisionsADay(12)).toBe(12);
    expect(stackRevisionsADay(51)).toBe(5);
    expect(stackRevisionsADay(2.5)).toBe(5);
    expect(isStackRevisionsChoice(50)).toBe(true);
    expect(isStackRevisionsChoice(-1)).toBe(false);
    expect(isStackRevisionsChoice('5')).toBe(false);
    expect(stackRevisionsLabel(0)).toBe('Off');
    expect(stackRevisionsLabel(5)).toBe('5 a day');
  });

  it('the done line', () => {
    expect(stackRevisionDoneLine('了', { keys: ['s0e1'], missed: [] })).toBe('✓ “了” revised · All right first time — done for good');
    expect(stackRevisionDoneLine('了', { keys: ['s0e1', 's0e2'], missed: ['s0e2'] })).toBe('✓ “了” revised · Back in a week · 1 to get right');
  });
});

describe('laterStack', () => {
  it('moves the card to the bottom, no miss', () => {
    const items = stackOrder([src('a', 3)]);
    const s = reconcileStack(items, null);
    const l = laterStack(s, 'a#s0e0');
    expect(l.queue).toEqual(['a#s0e1', 'a#s0e2', 'a#s0e0']);
    expect(l.answered).toBe(0);
    expect(laterStack({ ...s, queue: ['a#s0e0'] }, 'a#s0e0').queue).toEqual(['a#s0e0']);
    expect(laterStack(s, 'nope')).toBe(s);
  });
});

describe('stackExplanation', () => {
  const spec: Pick<CustomLessonSpec, 'sections'> = {
    sections: [
      { title: 'A', exercises: [note('one'), note('two'), choice()] },
      { title: 'B', exercises: [choice(), note('three'), choice()] },
      { title: 'C', exercises: [choice()] },
    ],
  };
  it('the notes before it in its section, else the nearest earlier section, else all', () => {
    expect(stackExplanation(spec, 0, 2)).toEqual(['s0e0', 's0e1']);
    expect(stackExplanation(spec, 1, 2)).toEqual(['s1e1']);
    expect(stackExplanation(spec, 1, 0)).toEqual(['s0e0', 's0e1']);
    expect(stackExplanation(spec, 2, 0)).toEqual(['s1e1']);
    const late: Pick<CustomLessonSpec, 'sections'> = { sections: [{ title: 'A', exercises: [choice(), note('after')] }] };
    expect(stackExplanation(late, 0, 0)).toEqual(['s0e1']);
    expect(stackExplanation({ sections: [{ title: 'A', exercises: [choice()] }] }, 0, 0)).toEqual([]);
  });
});

describe('stackLessonResult', () => {
  it('scores first answers, sums time, outcome = missed first time', () => {
    const rows: ExerciseAttempt[] = [
      { section: 0, index: 1, type: 'choice', correct: false, points: 0, max_points: 1, duration_ms: 1000 },
      { section: 0, index: 3, type: 'translate', correct: true, points: 1, max_points: 1, duration_ms: 2000 },
      { section: 0, index: 1, type: 'choice', correct: true, points: 1, max_points: 1, duration_ms: 500, retry: 1 },
    ];
    const r = stackLessonResult(rows, '2026-12-10T10:00:00.000Z');
    expect(r.correct).toBe(1);
    expect(r.total).toBe(2);
    expect(r.attempt.duration_ms).toBe(3500);
    expect(r.outcome).toEqual({ keys: ['s0e1', 's0e3'], missed: ['s0e1'] });
  });
});

describe('words', () => {
  it('labels', () => {
    expect(stackEntryLabel(18)).toBe('Homework stack · 18 exercises');
    expect(stackEntryLabel(1)).toBe('Homework stack · 1 exercise');
    expect(stackLeftLabel(0)).toBe('0 exercises left');
    expect(stackBackLine(3, false)).toBe('Back in 3 cards');
    expect(stackBackLine(1, true)).toBe('Back at the end');
    expect(stackBackLine(0, true)).toBe('Try it again now');
  });
});

describe('the card turns round (stackCardMoment)', () => {
  it('turns once when the answer side shows, with nothing felt yet', () => {
    const m = stackCardMoment(STACK_CARD_FRONT, 'shown');
    expect(m).toEqual({ face: { flipped: true, verdict: null }, flip: true, feel: null, confetti: 0, shake: false });
    const again = stackCardMoment(m.face, 'shown');
    expect(again.flip).toBe(false);
    expect(again.face).toBe(m.face);
  });

  it('right: a small burst from the card and the success feel; the turn too when it had not turned', () => {
    const m = stackCardMoment(STACK_CARD_FRONT, 'right');
    expect(m).toEqual({ face: { flipped: true, verdict: 'right' }, flip: true, feel: 'success', confetti: 12, shake: false });
    const shown = stackCardMoment(STACK_CARD_FRONT, 'shown').face;
    expect(stackCardMoment(shown, 'right').flip).toBe(false);
    expect(stackCardMoment(shown, 'right').confetti).toBe(12);
  });

  it('close: the nearly tick, no burst, no shake', () => {
    expect(stackCardMoment(STACK_CARD_FRONT, 'close')).toMatchObject({ feel: 'nearly', confetti: 0, shake: false, face: { verdict: 'close' } });
  });

  it('wrong: a shake and the miss feel, never confetti', () => {
    expect(stackCardMoment(STACK_CARD_FRONT, 'wrong')).toMatchObject({ feel: 'miss', confetti: 0, shake: true, face: { verdict: 'wrong' } });
  });

  it('only the first verdict counts (the device, then Claude agreeing or not, is felt once)', () => {
    const right = stackCardMoment(STACK_CARD_FRONT, 'right').face;
    for (const s of ['right', 'close', 'wrong', 'shown'] as const) {
      const m = stackCardMoment(right, s);
      expect(m).toEqual({ face: right, flip: false, feel: null, confetti: 0, shake: false });
    }
  });

  it('reduce motion: no turn, no shake, no confetti — the verdict and its feel stay', () => {
    expect(stackCardMoment(STACK_CARD_FRONT, 'right', true)).toEqual({ face: { flipped: true, verdict: 'right' }, flip: false, feel: 'success', confetti: 0, shake: false });
    expect(stackCardMoment(STACK_CARD_FRONT, 'wrong', true)).toMatchObject({ flip: false, shake: false, feel: 'miss' });
  });

  it('a self-assessed ✓ Got it is felt as the card goes; a verdict already felt, or a miss he called, is not', () => {
    const face: StackCardFace = { flipped: true, verdict: null };
    expect(stackAdvanceFeel(face, true)).toBe('success');
    expect(stackAdvanceFeel(face, false)).toBeNull();
    expect(stackAdvanceFeel(face, null)).toBeNull();
    expect(stackAdvanceFeel({ flipped: true, verdict: 'right' }, true)).toBeNull();
  });

  it('maps verdict words, feedback moments and banners to the card', () => {
    expect(stackSignalOf('correct')).toBe('right');
    expect(stackSignalOf('acceptable')).toBe('right');
    expect(stackSignalOf('almost')).toBe('close');
    expect(stackSignalOf('close')).toBe('close');
    expect(stackSignalOf('wrong')).toBe('wrong');
    expect(stackSignalOf(null)).toBeNull();
    expect(stackSignalOf('checking')).toBeNull();
    expect(stackSignalOfMoment('matched_answer')).toBe('right');
    expect(stackSignalOfMoment('claude_right')).toBe('right');
    expect(stackSignalOfMoment('checked_wrong')).toBe('wrong');
    expect(stackSignalOfMoment('claude_not_right')).toBeNull();
    expect(stackSignalOfMoment('say_again_right')).toBeNull();
    expect(stackBannerSignal(true)).toBe('right');
    expect(stackBannerSignal(false, true)).toBe('close');
    expect(stackBannerSignal(false)).toBe('wrong');
  });
});
