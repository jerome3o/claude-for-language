/**
 * 🗒️ Today's plan (services/daily-plan.ts; docs/DAILY_PLAN.md). Mounted under /api after auth.
 *
 *   GET /profile/daily-plan                     → { daily_plan: { steps, set_by } }
 *   PUT /profile/daily-plan { steps | null }    → the same (null = the usual plan; 400 + problems)
 *   GET / PUT /relationships/:relId/daily-plan  the student's, by their tutor only
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { planProblems, type PlanStep } from '@shared/study/dailyPlan';
import { getDailyPlan, setDailyPlan } from '../services/daily-plan';
import { guardTutorOf } from './student-profile';

const dailyPlan = new Hono<{ Bindings: Env }>();

/** The steps to store, or what is wrong with them. */
function stepsOf(body: { steps?: unknown } | null): { steps: PlanStep[] | null } | { problems: string[] } {
  if (body?.steps === null) return { steps: null };
  const problems = planProblems(body?.steps);
  return problems.length ? { problems } : { steps: body!.steps as PlanStep[] };
}

dailyPlan.get('/profile/daily-plan', async (c) => c.json({ daily_plan: await getDailyPlan(c.env.DB, c.get('user').id) }));

dailyPlan.put('/profile/daily-plan', async (c) => {
  const userId = c.get('user').id;
  const r = stepsOf(await c.req.json<{ steps?: unknown }>().catch(() => null));
  if ('problems' in r) return c.json({ error: r.problems.join('; '), problems: r.problems }, 400);
  return c.json({ daily_plan: await setDailyPlan(c.env.DB, userId, r.steps, userId) });
});

const FORBIDDEN = "Only the student's tutor can see or change their plan";

dailyPlan.get('/relationships/:relId/daily-plan', async (c) => {
  const g = await guardTutorOf(c.env.DB, c.req.param('relId'), c.get('user').id);
  if (!g.ok) return c.json({ error: g.status === 403 ? FORBIDDEN : g.error }, g.status);
  return c.json({ daily_plan: await getDailyPlan(c.env.DB, g.studentId) });
});

dailyPlan.put('/relationships/:relId/daily-plan', async (c) => {
  const userId = c.get('user').id;
  const g = await guardTutorOf(c.env.DB, c.req.param('relId'), userId);
  if (!g.ok) return c.json({ error: g.status === 403 ? FORBIDDEN : g.error }, g.status);
  const r = stepsOf(await c.req.json<{ steps?: unknown }>().catch(() => null));
  if ('problems' in r) return c.json({ error: r.problems.join('; '), problems: r.problems }, 400);
  return c.json({ daily_plan: await setDailyPlan(c.env.DB, g.studentId, r.steps, userId) });
});

export default dailyPlan;
