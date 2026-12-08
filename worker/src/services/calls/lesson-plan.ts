/**
 * 📋 This lesson (shared/calls/lessonPlan.ts, docs/VIDEO_CALLS.md "📋 This lesson"): the call's
 * checklist in D1 (`calls.lesson_plan_json`, migration 0170).
 *
 * - `initLessonPlan`: a new call's plan — the newest plan of an earlier call of the same lesson (a
 *   dropped connection carries its ticks on), else a fresh one from `LESSON_PLAN_DEFAULT`.
 * - `saveLessonPlan`: the room writes it on leave / end.
 * - `lessonPlanOf`: a lesson's plan (an item done in any of its calls is done) for the review page and
 *   the notes agent.
 */
import { makeLessonPlan, mergeLessonPlans, sanitizeLessonPlan, type LessonPlan } from '@shared/calls';

const parse = (json: string | null | undefined): LessonPlan | null => {
  if (!json) return null;
  try {
    return sanitizeLessonPlan(JSON.parse(json));
  } catch {
    return null;
  }
};

export async function initLessonPlan(db: D1Database, call: { id: string; lesson_id: string | null }): Promise<LessonPlan> {
  if (call.lesson_id) {
    const row = await db
      .prepare('SELECT lesson_plan_json FROM calls WHERE lesson_id = ? AND id != ? AND lesson_plan_json IS NOT NULL ORDER BY started_at DESC, created_at DESC LIMIT 1')
      .bind(call.lesson_id, call.id)
      .first<{ lesson_plan_json: string | null }>();
    const prev = parse(row?.lesson_plan_json);
    if (prev && prev.items.length > 0) return { ...prev, v: 0 };
  }
  return makeLessonPlan();
}

export async function saveLessonPlan(db: D1Database, callId: string, plan: LessonPlan): Promise<void> {
  await db.prepare('UPDATE calls SET lesson_plan_json = ? WHERE id = ?').bind(JSON.stringify(plan), callId).run();
}

/** A lesson's plan from its calls (null = none of them had one). */
export async function lessonPlanOf(db: D1Database, callIds: string[]): Promise<LessonPlan | null> {
  if (callIds.length === 0) return null;
  const rows = await db
    .prepare(`SELECT id, lesson_plan_json FROM calls WHERE id IN (${callIds.map(() => '?').join(',')})`)
    .bind(...callIds)
    .all<{ id: string; lesson_plan_json: string | null }>();
  const byId = new Map((rows.results ?? []).map((r) => [r.id, r.lesson_plan_json]));
  return mergeLessonPlans(callIds.map((id) => parse(byId.get(id))));
}
