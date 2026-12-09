/**
 * "Revision a day" (shared/study/revisionPool.ts; docs/STUDY_SESSION.md "Today's revision"):
 * `users.revision_box_minutes` (migration 0171) — about how many minutes of mini lesson revisions
 * Home's one "Today's revision" row holds: 10 / 20 / 30, 0 = Off, NULL = the default (20).
 * On /api/auth/me and /api/sync/changes as `revision_box_minutes`; both apps cache it on the device
 * so the box is filled offline.
 */
import { isRevisionBoxChoice, revisionBoxMinutes } from '@shared/study/revisionPool';

export async function getRevisionBoxMinutes(db: D1Database, userId: string): Promise<number> {
  const row = await db.prepare('SELECT revision_box_minutes FROM users WHERE id = ?').bind(userId).first<{ revision_box_minutes: number | null }>();
  return revisionBoxMinutes(row?.revision_box_minutes ?? null);
}

/** Store a choice (10 / 20 / 30 / 0 = Off); returns what applies now. */
export async function setRevisionBoxMinutes(db: D1Database, userId: string, minutes: number): Promise<number> {
  if (!isRevisionBoxChoice(minutes)) throw new Error('revision_box_minutes must be 10, 20, 30 or 0');
  await db.prepare('UPDATE users SET revision_box_minutes = ? WHERE id = ?').bind(minutes, userId).run();
  return minutes;
}
