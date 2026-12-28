/**
 * SQL for 🌍 Name It games (migration 0203, docs/NAME_IT.md). One row per hunt. Every write the queue job makes is
 * conditional on the row still being the one it was started for (`public_id` + `making`), so a link turned off, a deleted
 * hunt or a deleted account while it runs always wins.
 */
import type { NameItNames, NameItStatus } from '@shared/name-it';

export interface NameItRow {
  hunt_id: string;
  user_id: string;
  public_id: string | null;
  status: NameItStatus;
  progress: string | null;
  error: string | null;
  kept_ids: string;
  names: string | null;
  payload: string | null;
  image_key: string | null;
  object_count: number;
  left_out: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

/** A job that never came back (the worker died) counts as failed after this long. */
export const NAME_IT_STALE_SECONDS = 600;

export async function getGame(db: D1Database, huntId: string, userId: string): Promise<NameItRow | null> {
  return (await db.prepare('SELECT * FROM name_it_games WHERE hunt_id = ? AND user_id = ?').bind(huntId, userId).first<NameItRow>()) ?? null;
}

/** The queue job's row: only while it is still being made under this link. */
export async function getGameInMaking(db: D1Database, huntId: string, publicId: string): Promise<NameItRow | null> {
  return (await db.prepare(`SELECT * FROM name_it_games WHERE hunt_id = ? AND public_id = ? AND status = 'making'`).bind(huntId, publicId).first<NameItRow>()) ?? null;
}

/** What anyone with the link gets. One read; null = no such link, not ready, or turned off. */
export async function getPublicGame(db: D1Database, publicId: string): Promise<{ payload: string; image_key: string } | null> {
  const row = await db.prepare(`SELECT payload, image_key FROM name_it_games WHERE public_id = ? AND status = 'ready'`).bind(publicId).first<{ payload: string | null; image_key: string | null }>();
  return row?.payload && row.image_key ? { payload: row.payload, image_key: row.image_key } : null;
}

export async function gameStatuses(db: D1Database, userId: string): Promise<Map<string, NameItStatus>> {
  const { results } = await db.prepare('SELECT hunt_id, status FROM name_it_games WHERE user_id = ?').bind(userId).all<{ hunt_id: string; status: NameItStatus }>();
  return new Map(results.map((r) => [r.hunt_id, r.status]));
}

export async function markStaleGames(db: D1Database, userId: string): Promise<void> {
  await db.prepare(`
    UPDATE name_it_games SET status = 'error', error = 'This took too long and stopped. Try again.', progress = NULL, updated_at = datetime('now')
    WHERE user_id = ? AND status = 'making' AND updated_at <= datetime('now', '-' || ? || ' seconds')
  `).bind(userId, NAME_IT_STALE_SECONDS).run();
}

/** Start making it public under a new link. False = it is live or being made already (two taps make one game). */
export async function startGame(db: D1Database, p: { huntId: string; userId: string; publicId: string; keptIds: string[] }): Promise<boolean> {
  const r = await db.prepare(`
    INSERT INTO name_it_games (hunt_id, user_id, public_id, status, progress, kept_ids) VALUES (?1, ?2, ?3, 'making', 'waiting to start', ?4)
    ON CONFLICT (hunt_id) DO UPDATE SET public_id = ?3, status = 'making', progress = 'waiting to start', error = NULL, kept_ids = ?4, payload = NULL,
      object_count = 0, left_out = 0, published_at = NULL, updated_at = datetime('now')
    WHERE name_it_games.user_id = ?2 AND name_it_games.status IN ('error', 'off')
  `).bind(p.huntId, p.userId, p.publicId, JSON.stringify(p.keptIds)).run();
  return (r.meta?.changes ?? 0) > 0;
}

const IN_MAKING = `WHERE hunt_id = ? AND public_id = ? AND status = 'making'`;
const changed = (r: D1Result) => (r.meta?.changes ?? 0) > 0;

export async function setGameProgress(db: D1Database, huntId: string, publicId: string, progress: string): Promise<void> {
  await db.prepare(`UPDATE name_it_games SET progress = ?, updated_at = datetime('now') ${IN_MAKING}`).bind(progress.slice(0, 200), huntId, publicId).run();
}

/** Names made so far (kept even when the job then fails, so trying again asks only for the rest). */
export async function setGameNames(db: D1Database, huntId: string, publicId: string, names: Record<string, NameItNames>): Promise<void> {
  await db.prepare(`UPDATE name_it_games SET names = ? ${IN_MAKING}`).bind(JSON.stringify(names), huntId, publicId).run();
}

/** Written BEFORE the picture is stored, so a stored picture always has a row that knows it. */
export async function setGameImageKey(db: D1Database, huntId: string, publicId: string, key: string): Promise<boolean> {
  return changed(await db.prepare(`UPDATE name_it_games SET image_key = ? ${IN_MAKING}`).bind(key, huntId, publicId).run());
}

/** Live. False = it was turned off (or deleted) meanwhile: the caller removes the picture it stored. */
export async function setGameReady(db: D1Database, huntId: string, publicId: string, p: { payload: string; objectCount: number; leftOut: number }): Promise<boolean> {
  return changed(await db.prepare(`
    UPDATE name_it_games SET status = 'ready', payload = ?, object_count = ?, left_out = ?, progress = NULL, error = NULL, published_at = datetime('now'), updated_at = datetime('now')
    ${IN_MAKING}
  `).bind(p.payload, p.objectCount, p.leftOut, huntId, publicId).run());
}

export async function setGameError(db: D1Database, huntId: string, publicId: string, error: string): Promise<void> {
  await db.prepare(`UPDATE name_it_games SET status = 'error', error = ?, progress = NULL, payload = NULL, updated_at = datetime('now') ${IN_MAKING}`).bind(error.slice(0, 300), huntId, publicId).run();
}

/** The link is dead from this statement on. The picture's key stays until its file is really gone (`clearGameImage`). */
export async function setGameOff(db: D1Database, huntId: string, userId: string): Promise<void> {
  await db.prepare(`
    UPDATE name_it_games SET status = 'off', public_id = NULL, payload = NULL, progress = NULL, error = NULL, published_at = NULL, object_count = 0, left_out = 0, updated_at = datetime('now')
    WHERE hunt_id = ? AND user_id = ?
  `).bind(huntId, userId).run();
}

export async function clearGameImage(db: D1Database, huntId: string, key: string): Promise<void> {
  await db.prepare('UPDATE name_it_games SET image_key = NULL WHERE hunt_id = ? AND image_key = ?').bind(huntId, key).run();
}

export async function deleteGame(db: D1Database, huntId: string, userId: string): Promise<void> {
  await db.prepare('DELETE FROM name_it_games WHERE hunt_id = ? AND user_id = ?').bind(huntId, userId).run();
}
