/**
 * SQL for 🌍 Name It games (migration 0203, docs/NAME_IT.md). One row per hunt, made WITH the hunt when the photo is sent
 * as a game (the link exists before anything is found). Every write the queue job makes is conditional on the row still
 * being the one it was started for, so a link turned off, a deleted hunt or a deleted account while it runs always wins.
 *
 * A failed game keeps its `public_id` (the link its maker has already sent), so two jobs can work under one link: the one
 * that was given up on and the one that was started again. `image_key` tells them apart: going live needs the row to
 * hold the job's OWN picture and the same kept things, so exactly one can, and the other removes its file.
 */
import type { NameItNames, NameItStatus } from '@shared/name-it';
import { PICTURE_HUNT_STALE_SECONDS } from './picture-hunt-queries';

export interface NameItRow {
  hunt_id: string;
  user_id: string;
  public_id: string | null;
  status: NameItStatus;
  progress: string | null;
  error: string | null;
  /** JSON: the hunt's object ids the maker kept, or "all" (ALL_KEPT): every thing the picture turns out to have. */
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

/** `kept_ids` when nothing was picked: the game was made before anyone knew what is in the picture. */
export const ALL_KEPT = '"all"';

/** A job that never came back (the worker died) counts as failed after this long. */
export const NAME_IT_STALE_SECONDS = 600;
/** …counted from the last sign of life of the game or its hunt, and never while the hunt itself is being built (that has its own limit). */
const GAME_IS_STALE = `status = 'making' AND updated_at <= datetime('now', '-${NAME_IT_STALE_SECONDS} seconds') AND NOT EXISTS (
  SELECT 1 FROM picture_hunts h WHERE h.id = name_it_games.hunt_id AND (h.status = 'generating' OR h.updated_at > datetime('now', '-${NAME_IT_STALE_SECONDS} seconds')))`;

export async function getGame(db: D1Database, huntId: string, userId: string): Promise<NameItRow | null> {
  return (await db.prepare('SELECT * FROM name_it_games WHERE hunt_id = ? AND user_id = ?').bind(huntId, userId).first<NameItRow>()) ?? null;
}

/** The queue job's row: only while it is still being made under this link. */
export async function getGameInMaking(db: D1Database, huntId: string, publicId: string): Promise<NameItRow | null> {
  return (await db.prepare(`SELECT * FROM name_it_games WHERE hunt_id = ? AND public_id = ? AND status = 'making'`).bind(huntId, publicId).first<NameItRow>()) ?? null;
}

/** The game waiting for this hunt to be built, if its maker asked for one (and hasn't turned it off since). */
export async function getWaitingGame(db: D1Database, huntId: string): Promise<{ public_id: string } | null> {
  return (await db.prepare(`SELECT public_id FROM name_it_games WHERE hunt_id = ? AND status = 'making' AND public_id IS NOT NULL`).bind(huntId).first<{ public_id: string }>()) ?? null;
}

export type PublicGame = { state: 'ready'; payload: string; image_key: string } | { state: 'making' | 'failed' };

/**
 * What anyone with the link gets. One read by primary / unique key, no write; null = no such link, or turned off. A game
 * being made says only that: nothing about the picture, the maker or how far it is. One whose job (or whose hunt's job)
 * never came back reads as failed here at once, though its row says so only when the maker looks.
 */
export async function getPublicGame(db: D1Database, publicId: string): Promise<PublicGame | null> {
  const row = await db.prepare(`
    SELECT g.status, g.payload, g.image_key,
      CASE WHEN h.status = 'generating' THEN h.created_at <= datetime('now', '-${PICTURE_HUNT_STALE_SECONDS} seconds')
           WHEN h.status = 'error' THEN 1
           ELSE MAX(g.updated_at, h.updated_at) <= datetime('now', '-${NAME_IT_STALE_SECONDS} seconds') END AS stuck
    FROM name_it_games g JOIN picture_hunts h ON h.id = g.hunt_id
    WHERE g.public_id = ?
  `).bind(publicId).first<{ status: NameItStatus; payload: string | null; image_key: string | null; stuck: number }>();
  if (!row || row.status === 'off') return null;
  if (row.status === 'ready') return row.payload && row.image_key ? { state: 'ready', payload: row.payload, image_key: row.image_key } : null;
  return { state: row.status === 'making' && !row.stuck ? 'making' : 'failed' };
}

export async function gameStatuses(db: D1Database, userId: string): Promise<Map<string, NameItStatus>> {
  const { results } = await db.prepare('SELECT hunt_id, status FROM name_it_games WHERE user_id = ?').bind(userId).all<{ hunt_id: string; status: NameItStatus }>();
  return new Map(results.map((r) => [r.hunt_id, r.status]));
}

/** Call after `markStalePictureHunts`: a game whose picture failed has failed too. */
export async function markStaleGames(db: D1Database, userId: string): Promise<void> {
  await db.batch([
    db.prepare(`
      UPDATE name_it_games SET status = 'error', error = ?, progress = NULL, updated_at = datetime('now')
      WHERE user_id = ? AND status = 'making' AND EXISTS (SELECT 1 FROM picture_hunts h WHERE h.id = name_it_games.hunt_id AND h.status = 'error')
    `).bind(HUNT_FAILED, userId),
    db.prepare(`
      UPDATE name_it_games SET status = 'error', error = 'This took too long and stopped. Try again.', progress = NULL, updated_at = datetime('now')
      WHERE user_id = ? AND ${GAME_IS_STALE}
    `).bind(userId),
  ]);
}

/** Said when the picture itself couldn't be read (the hunt's own error has the details). */
export const HUNT_FAILED = 'Finding the things in the picture didn’t work this time. Try again.';

/**
 * Start making it public. After a failure the link stays the one that was given out; after "turn off" (or the first time)
 * it is `publicId`. False = it is live or being made already (two taps make one game).
 */
export async function startGame(db: D1Database, p: { huntId: string; userId: string; publicId: string; kept: readonly string[] | 'all' }): Promise<boolean> {
  const r = await db.prepare(`
    INSERT INTO name_it_games (hunt_id, user_id, public_id, status, progress, kept_ids) VALUES (?1, ?2, ?3, 'making', 'waiting to start', ?4)
    ON CONFLICT (hunt_id) DO UPDATE SET public_id = CASE WHEN name_it_games.status = 'error' THEN COALESCE(name_it_games.public_id, ?3) ELSE ?3 END,
      status = 'making', progress = 'waiting to start', error = NULL, kept_ids = ?4, payload = NULL,
      object_count = 0, left_out = 0, published_at = NULL, updated_at = datetime('now')
    WHERE name_it_games.user_id = ?2 AND name_it_games.status IN ('error', 'off')
  `).bind(p.huntId, p.userId, p.publicId, p.kept === 'all' ? ALL_KEPT : JSON.stringify(p.kept)).run();
  return (r.meta?.changes ?? 0) > 0;
}

const IN_MAKING = `WHERE hunt_id = ? AND public_id = ? AND status = 'making'`;
/** A job that is further than its row knows (it was given up on, or a twin failed) may still finish its work. */
const NOT_OVER = `WHERE hunt_id = ? AND public_id = ? AND status IN ('making', 'error')`;
const changed = (r: D1Result) => (r.meta?.changes ?? 0) > 0;

export async function setGameProgress(db: D1Database, huntId: string, publicId: string, progress: string): Promise<void> {
  await db.prepare(`UPDATE name_it_games SET progress = ?, updated_at = datetime('now') ${IN_MAKING}`).bind(progress.slice(0, 200), huntId, publicId).run();
}

/** Names made so far (kept even when the job then fails, so trying again asks only for the rest). */
export async function setGameNames(db: D1Database, huntId: string, publicId: string, names: Record<string, NameItNames>): Promise<void> {
  await db.prepare(`UPDATE name_it_games SET names = ? ${NOT_OVER}`).bind(JSON.stringify(names), huntId, publicId).run();
}

/** Written BEFORE the picture is stored, so a stored picture always has a row that knows it. */
export async function setGameImageKey(db: D1Database, huntId: string, publicId: string, key: string): Promise<boolean> {
  return changed(await db.prepare(`UPDATE name_it_games SET image_key = ? ${NOT_OVER}`).bind(key, huntId, publicId).run());
}

/**
 * Live. False = it was turned off (or deleted), the maker changed which things are in it, or another job for the same
 * link got here first: the caller removes the picture it stored.
 */
export async function setGameReady(db: D1Database, huntId: string, publicId: string, p: { payload: string; objectCount: number; leftOut: number; imageKey: string; keptIds: string }): Promise<boolean> {
  return changed(await db.prepare(`
    UPDATE name_it_games SET status = 'ready', payload = ?, object_count = ?, left_out = ?, progress = NULL, error = NULL, published_at = datetime('now'), updated_at = datetime('now')
    ${NOT_OVER} AND image_key = ? AND kept_ids = ?
  `).bind(p.payload, p.objectCount, p.leftOut, huntId, publicId, p.imageKey, p.keptIds).run());
}

/** The live game with other things in it, under the same link. False = it isn't live under that link any more. */
export async function setGameThings(db: D1Database, huntId: string, publicId: string, p: { payload: string; objectCount: number; leftOut: number; kept: readonly string[] }): Promise<boolean> {
  return changed(await db.prepare(`
    UPDATE name_it_games SET payload = ?, object_count = ?, left_out = ?, kept_ids = ?, updated_at = datetime('now')
    WHERE hunt_id = ? AND public_id = ? AND status = 'ready'
  `).bind(p.payload, p.objectCount, p.leftOut, JSON.stringify(p.kept), huntId, publicId).run());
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
