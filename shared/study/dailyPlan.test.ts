import { describe, expect, it } from 'vitest';
import { ANALYTICS_EVENTS } from '../analytics/events';
import {
  DEFAULT_PLAN_STEPS, PLAN_ACTIVITIES, markPlanStep, movePlanStep, planAddable, planDayOf, planProblems, planSignal, planSummary, planView,
  readPlanSteps, samePlan, type PlanDay, type PlanFacts, type PlanStep,
} from './dailyPlan';

const facts: PlanFacts = { cardsLeft: 0, exercises: 80, reader: { title: 'A Cat in Paris', to: '/readers/r1' }, app: 'web' };
const steps = readPlanSteps(null);
const empty = planDayOf(null, '2027-01-01');
const times = (day: PlanDay, n: number, event: string, plan: readonly PlanStep[] = steps) => {
  const moments: string[] = [];
  for (let i = 0; i < n; i++) {
    const r = planSignal(day, plan, event);
    day = r.day;
    if (r.moment) moments.push(r.moment.text);
  }
  return { day, moments };
};

describe("today's plan", () => {
  it('only listens for events that exist', () => {
    for (const a of PLAN_ACTIVITIES) for (const s of a.signals) expect(Object.keys(ANALYTICS_EVENTS), `${a.id}: ${s}`).toContain(s);
  });

  it('starts as flashcards, homework, the China map, a reader, and walks down the list', () => {
    let v = planView(steps, empty, { ...facts, cardsLeft: 12 });
    expect(v.rows.map((r) => r.id)).toEqual(['flashcards', 'homework', 'china_map', 'reader']);
    expect(v.next?.detail).toBe('12 left today');
    v = planView(steps, empty, facts);
    expect(planSummary(v)).toBe('1 of 4 done · Next: Homework exercises');
    const { day, moments } = times(empty, 20, 'homework_stack.answer');
    expect(moments).toEqual(['Nice, you did 20!']);
    v = planView(steps, day, facts);
    expect(v.next?.id).toBe('china_map');
    expect(v.rows[1]).toMatchObject({ done: true, detail: '20 done today · 80 waiting' });
    const map = planSignal(day, steps, 'geography.round_end');
    expect(map.moment?.text).toBe('🗺️ China map done!');
    v = planView(steps, map.day, facts);
    expect(v.next).toMatchObject({ id: 'reader', detail: 'A Cat in Paris', to: '/readers/r1' });
    const end = planSignal(map.day, steps, 'reader.finish').day;
    expect(planView(steps, end, facts).next).toBeNull();
  });

  it('exercises say so every 20; a round of something else only the first time', () => {
    expect(times(empty, 61, 'homework_stack.answer').moments).toEqual(['Nice, you did 20!', 'Nice, you did 40!', 'Nice, you did 60!']);
    expect(times(empty, 3, 'geography.round_end').moments).toHaveLength(1);
    // Not in the plan: counted, never announced.
    const other = times(empty, 1, 'dates.finish');
    expect(other).toMatchObject({ moments: [], day: { counts: { dates: 1 } } });
    expect(planSignal(empty, steps, 'app.open').day).toBe(empty);
  });

  it('no homework waiting is skipped, not done', () => {
    const v = planView(steps, empty, { ...facts, exercises: 0 });
    expect(v.rows[1]).toMatchObject({ empty: true, done: false });
    expect(v.next?.id).toBe('china_map');
    expect(v.total).toBe(3);
    // Some done and the stack is empty now: that is all of it.
    const some = times(empty, 13, 'homework_stack.answer').day;
    expect(planView(steps, some, { ...facts, exercises: 0 }).rows[1]).toMatchObject({ done: true, detail: '13 done today' });
  });

  it('a tick by hand wins, and doing it after unticking ticks it again', () => {
    const ticked = markPlanStep(empty, 'china_map', true);
    expect(planView(steps, ticked, facts).rows[2].done).toBe(true);
    const un = markPlanStep(ticked, 'china_map', false);
    expect(planView(steps, un, facts).rows[2].done).toBe(false);
    expect(planView(steps, planSignal(un, steps, 'geography.round_end').day, facts).rows[2].done).toBe(true);
    expect(planDayOf(ticked, '2027-01-02')).toEqual({ day: '2027-01-02', counts: {}, marks: {} });
  });

  it('reads stored plans leniently and refuses bad new ones', () => {
    expect(readPlanSteps([{ id: 'dates' }, { id: 'from_the_future' }, { id: 'dates' }, { id: 'homework', goal: 10 }])).toEqual([{ id: 'dates' }, { id: 'homework', goal: 10 }]);
    expect(readPlanSteps([])).toEqual([]);
    expect(samePlan(readPlanSteps(null), DEFAULT_PLAN_STEPS)).toBe(true);
    expect(planProblems([{ id: 'homework', goal: 30 }, { id: 'reader' }])).toEqual([]);
    expect(planProblems([{ id: 'flashcards' }, { id: 'x' }, { id: 'reader', goal: 2 }, { id: 'homework', goal: 0 }, { id: 'homework' }])).toHaveLength(5);
  });

  it('edits: move, add', () => {
    expect(movePlanStep(steps, 'reader', -1).map((s) => s.id)).toEqual(['homework', 'reader', 'china_map']);
    expect(movePlanStep(steps, 'homework', -1)).toEqual(steps);
    expect(planAddable(steps, 'web').map((a) => a.id)).not.toContain('podcasts');
    expect(planAddable(steps, 'lab').map((a) => a.id)).toContain('podcasts');
    expect(planAddable(steps, 'web').map((a) => a.id)).not.toContain('homework');
  });
});
