/**
 * "Revision a day" (shared/study/revisionPool.ts; docs/STUDY_SESSION.md "Today's revision"):
 * `users.revision_box_minutes` (migration 0171) — about how many minutes of mini lesson revisions
 * Home's one "Today's revision" row holds: 10 / 20 / 30, 0 = Off, NULL = the default (20).
 * On /api/auth/me and /api/sync/changes as `revision_box_minutes`; both apps cache it on the device
 * so the box is filled offline.
 */
import { isRevisionBoxChoice, revisionBoxMinutes } from '@shared/study/revisionPool';
import { isStackRevisionsChoice, stackRevisionsADay, STACK_REVISIONS_MAX } from '@shared/homework/stack';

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

/**
 * "Revisions in the homework stack a day" (shared/homework/stack.ts; docs/HOMEWORK.md "Homework stack"):
 * `users.stack_revisions_a_day` (migration 0195) — how many exercises of the mini lesson revisions due join
 * the 📚 Homework stack each study day: 0 (Off) … 50, NULL = the default (5). On /api/auth/me and
 * /api/sync/changes as `stack_revisions_a_day`; both apps cache it so the stack fills offline.
 */
export async function getStackRevisions(db: D1Database, userId: string): Promise<number> {
  const row = await db.prepare('SELECT stack_revisions_a_day FROM users WHERE id = ?').bind(userId).first<{ stack_revisions_a_day: number | null }>();
  return stackRevisionsADay(row?.stack_revisions_a_day ?? null);
}

/** Store a count (0 = Off … 50); returns what applies now. */
export async function setStackRevisions(db: D1Database, userId: string, perDay: number): Promise<number> {
  if (!isStackRevisionsChoice(perDay)) throw new Error(`stack_revisions_a_day must be a whole number from 0 to ${STACK_REVISIONS_MAX}`);
  await db.prepare('UPDATE users SET stack_revisions_a_day = ? WHERE id = ?').bind(perDay, userId).run();
  return perDay;
}
