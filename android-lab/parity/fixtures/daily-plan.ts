/**
 * Golden vectors: 🗒️ today's plan (shared/study/dailyPlan.ts) — the catalogue and copy, reading stored steps (unknown,
 * doubled, too many, odd goals), moving and adding, a day of signals with ticks by hand and the pop-ups they give, and
 * the view with its summary. Writes daily-plan.json; checked by core/…/DailyPlanParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_PLAN_STEPS, PLAN_ACTIVITIES, PLAN_COPY, PLAN_GOAL_CHOICES, PLAN_GOAL_MAX, PLAN_MAX_STEPS, PLAN_ROUTE,
  markPlanStep, movePlanStep, planAddable, planDayOf, planGoal, planSignal, planSummary, planView, readPlanSteps, samePlan,
  type PlanDay, type PlanFacts, type PlanStep, type PlanStepId,
} from '../../../shared/study/dailyPlan';

const out = process.argv[2];
mkdirSync(out, { recursive: true });

const raws: unknown[] = [
  null, 'homework', { steps: [] }, [], ['homework', 'reader'], [{ id: 'flashcards' }, { id: 'reader' }, { id: 'future_game' }],
  [{ id: 'homework', goal: 10 }, { id: 'china_map' }], [{ id: 'homework', goal: 20 }], [{ id: 'homework', goal: 0 }],
  [{ id: 'homework', goal: 201 }], [{ id: 'homework', goal: 200 }], [{ id: 'homework', goal: 7.5 }], [{ id: 'homework', goal: '10' }],
  [{ id: 'homework', goal: null }], [{ id: 'reader', goal: 5 }], [{ id: 'reader' }, { id: 'reader' }, null, 4, {}, { id: 3 }],
  PLAN_ACTIVITIES.map((a) => ({ id: a.id })),
];
const read = raws.map((raw) => {
  const steps = readPlanSteps(raw);
  return { raw, steps, goals: steps.map(planGoal), lab: planAddable(steps, 'lab').map((a) => a.id), web: planAddable(steps, 'web').map((a) => a.id) };
});

const lists: PlanStep[][] = [
  [], [...DEFAULT_PLAN_STEPS], [{ id: 'homework', goal: 10 }, { id: 'china_map' }, { id: 'reader' }], [{ id: 'homework', goal: 20 }, { id: 'china_map' }, { id: 'reader' }],
  [{ id: 'podcasts' }, { id: 'homework', goal: 5 }, { id: 'coach' }, { id: 'tone_ear' }],
];
const same = lists.flatMap((a, i) => lists.map((b, j) => ({ a: i, b: j, same: samePlan(a, b) })));
const moves = lists.flatMap((steps, i) => (['homework', 'reader', 'china_map', 'mahjong'] as PlanStepId[]).flatMap((id) => ([-1, 1] as const).map((by) => ({ list: i, id, by, steps: movePlanStep(steps, id, by) }))));

const day = '2027-01-03';
const factsList: PlanFacts[] = [];
for (const cardsLeft of [null, 0, 12]) {
  for (const exercises of [null, 0, 34]) {
    for (const reader of [null, { title: 'The lost umbrella', to: '/readers/r1' }]) factsList.push({ cardsLeft, exercises, reader, app: 'lab' });
  }
}
factsList.push({ cardsLeft: 3, exercises: 4, reader: null, app: 'web' });

// Days: events (e), ticks by hand (+id / -id), replayed per list.
const rep = (e: string, n: number) => Array.from({ length: n }, () => e);
const scripts: string[][] = [
  [],
  rep('homework_stack.answer', 41),
  ['geography.round_end', 'geography.round_end', 'reader.finish', 'study.session_start', 'plan.step_done'],
  ['+china_map', 'geography.round_end', '-reader', 'reader.finish', 'reader.finish', '+homework', ...rep('homework_stack.answer', 10), '-homework', ...rep('homework_stack.answer', 11)],
  ['tone_ear.finish', '-tone_ear', 'tone_ear.finish', '+podcasts', 'quest.complete', '-podcasts'],
  PLAN_ACTIVITIES.flatMap((a) => a.signals),
];
const days = lists.flatMap((steps, list) => scripts.map((script) => {
  let d: PlanDay = planDayOf(null, day);
  const log = script.map((s) => {
    if (s[0] === '+' || s[0] === '-') {
      d = markPlanStep(d, s.slice(1) as PlanStepId, s[0] === '+');
      return { s, day: d, moment: null };
    }
    const r = planSignal(d, steps, s);
    d = r.day;
    return { s, day: d, moment: r.moment };
  });
  return { list, log, views: factsList.map((facts) => { const v = planView(steps, d, facts); return { facts, view: v, summary: planSummary(v) }; }) };
}));

const saved: PlanDay = { day, counts: { homework: 3 }, marks: { reader: true } };
const turnover = [day, '2027-01-04'].map((today) => ({ saved, today, day: planDayOf(saved, today) }));

writeFileSync(join(out, 'daily-plan.json'), JSON.stringify({
  activities: PLAN_ACTIVITIES, defaults: DEFAULT_PLAN_STEPS, maxSteps: PLAN_MAX_STEPS, goalChoices: PLAN_GOAL_CHOICES, goalMax: PLAN_GOAL_MAX,
  route: PLAN_ROUTE, copy: PLAN_COPY, read, lists, same, moves, days, turnover,
}));
