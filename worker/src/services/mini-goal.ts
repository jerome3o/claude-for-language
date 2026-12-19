/**
 * 🎯 "Mini goal" (shared/study/miniGoal.ts; docs/STUDY_SESSION.md "Mini goals"): `users.mini_goal` (migration 0196) —
 * a small celebration every this many cards reviewed in the study day: 10 | 20 | 30, 0 = Off, NULL = the default (20).
 * On /api/auth/me and /api/sync/changes as `mini_goal`; both apps cache it so the session counts offline.
 */
import { isMiniGoalChoice, miniGoalChunk } from '@shared/study/miniGoal';

export async function getMiniGoal(db: D1Database, userId: string): Promise<number> {
  const row = await db.prepare('SELECT mini_goal FROM users WHERE id = ?').bind(userId).first<{ mini_goal: number | null }>();
  return miniGoalChunk(row?.mini_goal ?? null);
}

/** Store a chunk (0 = Off, 10, 20, 30); returns what applies now. */
export async function setMiniGoal(db: D1Database, userId: string, chunk: number): Promise<number> {
  if (!isMiniGoalChoice(chunk)) throw new Error('mini_goal must be 0 (Off), 10, 20 or 30');
  await db.prepare('UPDATE users SET mini_goal = ? WHERE id = ?').bind(chunk, userId).run();
  return chunk;
}
