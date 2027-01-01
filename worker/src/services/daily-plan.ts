/**
 * 🗒️ Today's plan (docs/DAILY_PLAN.md; shared/study/dailyPlan.ts): `users.daily_plan` (migration 0206). On /api/auth/me
 * and /api/sync/changes as `daily_plan`; both apps cache it. What was done today stays on the device.
 */
import { readPlanSteps, type DailyPlan, type PlanStep } from '@shared/study/dailyPlan';

export async function getDailyPlan(db: D1Database, userId: string): Promise<DailyPlan> {
  const row = await db.prepare('SELECT daily_plan FROM users WHERE id = ?').bind(userId).first<{ daily_plan: string | null }>();
  let stored: { steps?: unknown; set_by?: unknown } | null = null;
  try {
    stored = row?.daily_plan ? JSON.parse(row.daily_plan) : null;
  } catch {
    // unreadable = the usual plan
  }
  const by = typeof stored?.set_by === 'string'
    ? await db.prepare('SELECT name FROM users WHERE id = ?').bind(stored.set_by).first<{ name: string | null }>()
    : null;
  return { steps: readPlanSteps(stored?.steps), set_by: by ? by.name ?? 'your tutor' : null };
}

/** Store checked steps (null = back to the usual plan); `by` = who changed it. */
export async function setDailyPlan(db: D1Database, userId: string, steps: PlanStep[] | null, by: string): Promise<DailyPlan> {
  const value = steps === null ? null : JSON.stringify({ steps: readPlanSteps(steps), ...(by !== userId ? { set_by: by } : {}) });
  await db.prepare('UPDATE users SET daily_plan = ? WHERE id = ?').bind(value, userId).run();
  return getDailyPlan(db, userId);
}
