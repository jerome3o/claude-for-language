import { describe, expect, it } from 'vitest';
import {
  LESSON_PLAN_DEFAULT,
  activityFinished,
  lessonPlanAfterActivity,
  lessonPlanChipLabel,
  lessonPlanFreshlyDone,
  lessonPlanHeadline,
  lessonPlanItemCaption,
  lessonPlanItemFor,
  lessonPlanNotes,
  lessonPlanProgress,
  lessonPlanSections,
  lessonPlanTap,
  makeLessonPlan,
  mergeLessonPlans,
  reduceLessonPlan,
  sanitizeLessonPlan,
  sanitizeLessonPlanAction,
  type LessonPlanSession,
} from './lessonPlan';

const session = (id: string, results: { skipped?: boolean }[] = [], phase = 'play'): LessonPlanSession => ({ spec: { id }, phase, results });

describe('📋 This lesson', () => {
  it('the default list: numbers, a directions game, the restaurant booking — then the extras', () => {
    expect(LESSON_PLAN_DEFAULT.map((d) => d.id)).toEqual(['numbers', 'directions', 'booking', 'errand', 'haggle', 'bill']);
    expect(LESSON_PLAN_DEFAULT.filter((d) => d.optional).map((d) => d.id)).toEqual(['errand', 'haggle', 'bill']);
    const plan = makeLessonPlan();
    expect(plan.v).toBe(0);
    expect(plan.items.every((i) => i.done === null)).toBe(true);
    expect(lessonPlanChipLabel(plan)).toBe('📋 This lesson 0/3');
    // A fresh plan never shares arrays with the constant.
    plan.items[0].activity_ids.push('x');
    expect(LESSON_PLAN_DEFAULT[0].activity_ids).toEqual(['numbers']);
  });

  it('which item an activity does', () => {
    const plan = makeLessonPlan();
    expect(lessonPlanItemFor(plan, 'numbers')?.id).toBe('numbers');
    expect(lessonPlanItemFor(plan, 'numbers:phone')?.id).toBe('numbers');
    expect(lessonPlanItemFor(plan, 'directions:clocktower')?.id).toBe('directions');
    expect(lessonPlanItemFor(plan, 'directions:hutong')?.id).toBe('directions');
    expect(lessonPlanItemFor(plan, 'booking-restaurant')?.id).toBe('booking');
    expect(lessonPlanItemFor(plan, 'booking-hotel')).toBeNull();
    expect(lessonPlanItemFor(plan, 'errand-didi')?.id).toBe('errand');
    expect(lessonPlanItemFor(plan, 'errand-hotel')?.id).toBe('errand');
    expect(lessonPlanItemFor(plan, 'haggle-night-market')?.id).toBe('haggle');
    expect(lessonPlanItemFor(plan, 'haggle-antiques')?.id).toBe('haggle');
    expect(lessonPlanItemFor(plan, 'bill-dinner')?.id).toBe('bill');
    expect(lessonPlanItemFor(plan, 'describe-food-1')).toBeNull();
    expect(lessonPlanItemFor(plan, '')).toBeNull();
    expect(lessonPlanItemFor(null, 'numbers')).toBeNull();
  });

  it('finished = a round played to its end (a skip is not)', () => {
    expect(activityFinished(null)).toBe(false);
    expect(activityFinished(session('booking-restaurant'))).toBe(false);
    expect(activityFinished(session('booking-restaurant', [{ skipped: true }]))).toBe(false);
    expect(activityFinished(session('booking-restaurant', [{ skipped: true }, {}]))).toBe(true);
    expect(activityFinished(session('booking-restaurant', [], 'done'))).toBe(false);
  });

  it('auto-ticks once, when the matching activity is finished', () => {
    const plan = makeLessonPlan();
    expect(lessonPlanAfterActivity(plan, session('booking-restaurant'), 10)).toBeNull();
    expect(lessonPlanAfterActivity(plan, session('describe-food-1', [{}]), 10)).toBeNull();
    const next = lessonPlanAfterActivity(plan, session('booking-restaurant', [{}]), 1000, 'Jerome Smith')!;
    expect(next.v).toBe(1);
    expect(next.items[2].done).toEqual({ at: 1000, how: 'auto', activity_id: 'booking-restaurant', by_name: 'Jerome Smith' });
    expect(lessonPlanProgress(next)).toEqual({ done: 1, total: 3 });
    expect(lessonPlanChipLabel(next)).toBe('📋 This lesson 1/3');
    // Already done: no change.
    expect(lessonPlanAfterActivity(next, session('booking-restaurant', [{}, {}]), 2000)).toBeNull();
    // The plan it came from is untouched.
    expect(plan.items[2].done).toBeNull();
    const dir = lessonPlanAfterActivity(next, session('directions:pagoda', [{}]), 3000)!;
    expect(dir.items[1].done?.activity_id).toBe('directions:pagoda');
    expect(lessonPlanFreshlyDone(next, dir)).toEqual(['directions']);
    expect(lessonPlanFreshlyDone(null, dir)).toEqual([]);
  });

  it('an extra ticks itself and dings, but never counts in done / total', () => {
    const plan = makeLessonPlan();
    expect(lessonPlanSections(plan).core.map((i) => i.id)).toEqual(['numbers', 'directions', 'booking']);
    expect(lessonPlanSections(plan).extras.map((i) => i.id)).toEqual(['errand', 'haggle', 'bill']);
    expect(plan.items[3].optional).toBe(true);
    expect('optional' in plan.items[0]).toBe(false);
    const h = lessonPlanAfterActivity(plan, session('haggle-antiques', [{}]), 10)!;
    expect(h.items[4].done?.activity_id).toBe('haggle-antiques');
    expect(lessonPlanFreshlyDone(plan, h)).toEqual(['haggle']);
    expect(lessonPlanProgress(h)).toEqual({ done: 0, total: 3 });
    expect(lessonPlanChipLabel(h)).toBe('📋 This lesson 0/3');
    const b = reduceLessonPlan(h, { kind: 'tick', id: 'bill' }, 'Jerome', 20)!;
    expect(lessonPlanHeadline(b)).toBe('This lesson: 0/3 done');
    // Kept through a store / reload; the notes list an extra only when it was done.
    expect(sanitizeLessonPlan(JSON.parse(JSON.stringify(b)))).toEqual(b);
    expect(sanitizeLessonPlan({ items: [{ id: 'x', title: 'X', start: { kind: 'directions' }, optional: 'yes' }] })!.items[0].optional).toBeUndefined();
    const notes = lessonPlanNotes(h);
    expect(notes).toContain('✓ Haggle at a market (讨价还价) — done in the call (extra)');
    expect(notes).not.toContain('Fight to pay the bill');
    expect(lessonPlanSections(null)).toEqual({ core: [], extras: [] });
  });

  it('either person ticks / unticks by hand', () => {
    const plan = makeLessonPlan();
    const t = reduceLessonPlan(plan, { kind: 'tick', id: 'numbers' }, ' Minghui Li ', 50)!;
    expect(t.items[0].done).toEqual({ at: 50, how: 'manual', by_name: 'Minghui Li' });
    expect(lessonPlanItemCaption(t.items[0])).toBe('✓ Ticked by Minghui');
    expect(reduceLessonPlan(t, { kind: 'tick', id: 'numbers' }, 'x', 60)).toBeNull();
    expect(reduceLessonPlan(t, { kind: 'tick', id: 'nope' }, 'x', 60)).toBeNull();
    const u = reduceLessonPlan(t, { kind: 'untick', id: 'numbers' }, 'x', 70)!;
    expect(u.items[0].done).toBeNull();
    expect(u.v).toBe(2);
    expect(reduceLessonPlan(u, { kind: 'untick', id: 'numbers' }, 'x', 80)).toBeNull();
    expect(lessonPlanItemCaption(u.items[0])).toBe('2 minutes');
    const auto = lessonPlanAfterActivity(u, session('numbers', [{}]), 90)!;
    expect(lessonPlanItemCaption(auto.items[0])).toBe('✓ Done in the call');
  });

  it('what a tap does on each app', () => {
    const [numbers, directions, booking] = makeLessonPlan().items;
    const web = { has: (id: string) => id === 'booking-restaurant', directions: true };
    expect(lessonPlanTap(numbers, web)).toEqual({ kind: 'soon' });
    expect(lessonPlanTap(numbers, { ...web, has: () => true })).toEqual({ kind: 'start', activity_id: 'numbers' });
    expect(lessonPlanTap(directions, web)).toEqual({ kind: 'directions' });
    expect(lessonPlanTap(directions, { ...web, directions: false })).toEqual({ kind: 'web_only' });
    expect(lessonPlanTap(booking, web)).toEqual({ kind: 'start', activity_id: 'booking-restaurant' });
  });

  it('sanitizes actions and stored plans', () => {
    expect(sanitizeLessonPlanAction(null)).toBeNull();
    expect(sanitizeLessonPlanAction({ kind: 'tick' })).toBeNull();
    expect(sanitizeLessonPlanAction({ kind: 'delete', id: 'a' })).toBeNull();
    expect(sanitizeLessonPlanAction({ kind: 'untick', id: ' booking ' })).toEqual({ kind: 'untick', id: 'booking' });
    expect(sanitizeLessonPlan(null)).toBeNull();
    expect(sanitizeLessonPlan({ items: 'x' })).toBeNull();
    const plan = lessonPlanAfterActivity(makeLessonPlan(), session('booking-restaurant', [{}]), 5)!;
    expect(sanitizeLessonPlan(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    const messy = sanitizeLessonPlan({
      v: -3,
      items: [
        { id: 'a', title: 'A', start: { kind: 'activity', activity_id: 'x' }, done: { at: 'no' } },
        { id: 'a', title: 'dup', start: { kind: 'directions' } },
        { id: 'b', title: 'B', start: { kind: 'bogus' } },
        { id: '', title: 'C', start: { kind: 'directions' } },
        { id: 'd', title: 'D', start: { kind: 'directions' }, activity_ids: [3, 'directions:x'], done: { at: 9, how: 'weird' } },
        7,
      ],
    })!;
    expect(messy.v).toBe(0);
    expect(messy.items.map((i) => i.id)).toEqual(['a', 'd']);
    expect(messy.items[0].done).toBeNull();
    expect(messy.items[1].activity_ids).toEqual(['directions:x']);
    expect(messy.items[1].done).toEqual({ at: 9, how: 'auto' });
  });

  it('a lesson of several calls: done in any call is done', () => {
    const a = reduceLessonPlan(makeLessonPlan(), { kind: 'tick', id: 'numbers' }, 'M', 1)!;
    const b = lessonPlanAfterActivity(makeLessonPlan(), session('booking-restaurant', [{}]), 2)!;
    const m = mergeLessonPlans([a, null, b])!;
    expect(m.items.filter((i) => i.done).map((i) => i.id)).toEqual(['numbers', 'booking']);
    expect(lessonPlanHeadline(m)).toBe('This lesson: 2/3 done');
    expect(mergeLessonPlans([null])).toBeNull();
    const notes = lessonPlanNotes(m);
    expect(notes).toContain('LESSON CHECKLIST (This lesson: 2/3 done)');
    expect(notes).toContain('✓ Numbers (数字) — ticked by hand');
    expect(notes).toContain('✗ A directions game (问路) — not done');
    expect(notes).toContain('✓ Book a table by phone (打电话订位) — done in the call');
    expect(lessonPlanNotes(null)).toBe('');
  });
});
