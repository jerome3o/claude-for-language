import { describe, expect, it } from 'vitest';
import { broughtBack, prioritiesProblem, priorityOf } from './priorities';
import { answerStack, NEW_STACK, reconcileStack, stackBringBackLabel, stackOrder, stackPriorityLine, stackSummary, type StackSource } from './stack';
import { sentLabel } from './due';

const source = (id: string, n: number, priorities: StackSource['priorities'] = null): StackSource => ({
  id, assignment_id: `a-${id}`, due_date: '2027-01-05', created_at: `2026-12-0${id.length}`, priorities,
  exercises: Array.from({ length: n }, (_, index) => ({ section: 1, index, type: 'choice' })),
});

describe('levels', () => {
  it('takes the most exact key', () => {
    const p = { all: 'low', s1: 'medium', s1e2: 'high' } as const;
    expect([priorityOf(p, 0, 0), priorityOf(p, 1, 0), priorityOf(p, 1, 2), priorityOf(null, 1, 2)]).toEqual(['low', 'medium', 'high', null]);
  });
  it('refuses unknown keys and levels', () => {
    expect(prioritiesProblem({ all: 'high', s0e12: 'later' })).toBeNull();
    for (const bad of [null, [], { intro: 'high' }, { s1: 'urgent' }]) expect(prioritiesProblem(bad)).toBeTruthy();
  });
  it('brings set-aside ones back as low', () => {
    expect(broughtBack({ all: 'later', s1: 'high' })).toEqual({ all: 'low', s1: 'high' });
    expect(broughtBack({ all: 'low' })).toBeNull();
  });
});

describe('the stack by what matters', () => {
  const items = stackOrder([source('A', 3, { all: 'low', s1e2: 'high' }), source('BB', 3, { s1e0: 'later', s1e1: 'high' })]);
  it('serves high, then medium, then low, and leaves the set-aside out', () => {
    expect(reconcileStack(items, null).queue).toEqual(['BB#s1e1', 'A#s1e2', 'BB#s1e2', 'A#s1e0', 'A#s1e1']);
  });
  it('reorders a stack saved before the levels, and keeps a missed card where it was due back', () => {
    const plain = stackOrder([source('A', 3), source('BB', 3)]);
    const old = answerStack(reconcileStack(plain, null), plain, 'A#s1e0', false).state;
    const at = old.queue.indexOf('A#s1e0');
    const now = reconcileStack(items, old);
    expect(now.queue[0]).toBe('BB#s1e1');
    expect(now.queue).not.toContain('BB#s1e0');
    expect(now.missed).toEqual(['A#s1e0']);
    expect(Math.abs(now.queue.indexOf('A#s1e0') - at)).toBeLessThanOrEqual(1);
    expect(reconcileStack(items, now)).toEqual(now);
  });
  it('does not finish a lesson whose other exercises are set aside', () => {
    let s = reconcileStack(items, NEW_STACK);
    for (const k of ['BB#s1e1', 'BB#s1e2']) {
      const r = answerStack(s, items, k, true);
      expect(r.completed).toBeNull();
      s = r.state;
    }
    expect(stackSummary(s, items)).toEqual({ count: 3, high: 1, set_aside: 1 });
  });
  it('says what comes first', () => {
    expect(stackPriorityLine({ count: 5, high: 190, set_aside: 258 })).toBe('⭐ 190 important ones first · 258 set aside');
    expect(stackPriorityLine({ count: 5, high: 0, set_aside: 0 })).toBeNull();
    expect(stackBringBackLabel(1)).toBe('Bring back 1 set-aside exercise');
  });
});

it('says when homework was sent', () => {
  expect(sentLabel('2027-01-01', '2027-01-01')).toBe('sent today');
  expect(sentLabel('2026-12-31', '2027-01-01')).toBe('sent yesterday');
  expect(sentLabel('2026-12-14', '2027-01-01')).toBe('sent Mon 14 Dec');
  expect(sentLabel('2026-12-14', '2027-01-01', true)).toBe('added Mon 14 Dec');
  expect(sentLabel('', '2027-01-01')).toBe('');
});
