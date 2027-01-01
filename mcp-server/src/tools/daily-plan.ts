/** 🗒️ Today's plan (docs/DAILY_PLAN.md; worker routes/daily-plan.ts): what the apps suggest after the flashcards. */
import { z } from 'zod';
import { PLAN_ACTIVITIES, PLAN_GOAL_MAX, PLAN_MAX_STEPS, planActivity, planGoal, type DailyPlan, type PlanStepId } from '../../../shared/study/dailyPlan';
import type { ToolContext } from './context.js';
import { guard, jsonResult } from './context.js';

const IDS = PLAN_ACTIVITIES.map((a) => a.id) as [PlanStepId, ...PlanStepId[]];
const REL = z.string().optional().describe('A student\'s relationship id (from list_students) to work on THEIR plan as their tutor. Leave out for the signed-in user\'s own.');
const path = (relationshipId?: string) => (relationshipId ? `/api/relationships/${encodeURIComponent(relationshipId)}/daily-plan` : '/api/profile/daily-plan');

const shown = (p: DailyPlan) => ({
  plan: ['Flashcards (always first)', ...p.steps.map((s) => `${planActivity(s.id)?.label}${planActivity(s.id)?.adjustable ? ` (${planGoal(s)})` : ''}`)],
  steps: p.steps,
  ...(p.set_by ? { set_by: p.set_by } : {}),
});

export function registerDailyPlanTools({ server, api }: ToolContext): void {
  server.tool(
    'get_daily_plan',
    '🗒️ Today\'s plan: the ordered list of what the app suggests after the flashcards (homework exercises, the China map game, a graded reader …), each ticked off as it is done. The signed-in user\'s own, or with relationship_id a student\'s (tutor only). Also lists every step a plan can hold.',
    { relationship_id: REL },
    async ({ relationship_id }) =>
      guard(async () => {
        const { daily_plan } = await api.get<{ daily_plan: DailyPlan }>(path(relationship_id));
        return jsonResult({
          ...shown(daily_plan),
          available: PLAN_ACTIVITIES.map((a) => ({ id: a.id, what: `${a.label}: ${a.todo}`, ...(a.adjustable ? { usual_goal: a.goal } : {}), ...(a.app ? { only_in: 'the Android app' } : {}) })),
        });
      }),
  );

  server.tool(
    'set_daily_plan',
    'Change 🗒️ Today\'s plan: the whole list of steps after the flashcards, in order (it replaces the old list; call get_daily_plan first to change one thing). The signed-in user\'s own, or with relationship_id a student\'s, only when the tutor asked to change that student\'s plan. Flashcards always come first and are not in the list. The apps pick it up on their next sync; a student sees who set it in Settings and can change it back.',
    {
      relationship_id: REL,
      steps: z.array(z.object({
        id: z.enum(IDS),
        goal: z.number().int().min(1).max(PLAN_GOAL_MAX).optional().describe('Only for homework: how many exercises make the step done (usual 20).'),
      })).max(PLAN_MAX_STEPS).nullable().describe('The steps in order; [] = only flashcards; null = the usual plan.'),
    },
    async ({ relationship_id, steps }) =>
      guard(async () => jsonResult(shown((await api.put<{ daily_plan: DailyPlan }>(path(relationship_id), { steps })).daily_plan))),
  );
}
