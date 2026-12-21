/**
 * 🖼 Pictures on board pages (shared/calls/boardItems.ts, docs/VIDEO_CALLS.md "Pictures and link
 * cards on the board"): the upload, and who may read one.
 *
 * Upload (`POST /api/calls/:id/board-images`, raw bytes): a member of the call (never a guest — the
 * route sits behind the session middleware), while the call is live and its relationship ACTIVE. The
 * device has already downscaled it (≤ BOARD_IMAGE_MAX_SIDE px, JPEG / PNG); the server trusts nothing it says:
 *   - at most BOARD_IMAGE_MAX_BYTES (the route reads the body through a capped reader: a chunked body with
 *     no Content-Length is cut off at 5 MB + 1 byte, never buffered whole);
 *   - the TYPE IS SNIFFED FROM THE BYTES — PNG, JPEG or WebP only (SVG, HTML, GIF, anything else: 415);
 *   - a sane size (1 … BOARD_IMAGE_MAX_PIXELS_SIDE px a side);
 *   - metadata stripped: JPEG APPn / COM (EXIF incl. GPS, XMP), PNG eXIf / tEXt / iTXt / zTXt / tIME, WebP EXIF / XMP;
 *   - at most MAX_CALL_IMAGES per call and, per uploader, BOARD_IMAGES_PER_DAY pictures / BOARD_IMAGE_BYTES_PER_DAY
 *     bytes in a rolling 24 h (a solo call isn't reused, so a per-call cap alone is no cap) — checked again
 *     INSIDE the INSERT (a conditional insert), so parallel uploads can't race past them; a refused insert
 *     (or a failed one) deletes the R2 object it had just written.
 * Stored in R2 under `board-images/<scope>/<random id>.<ext>` with the sniffed type, and a
 * `board_images` row (migration 0198) naming the board: the relationship, or for a solo call its owner.
 *
 * Removal: a picture deleted from the board (or its page deleted) is removed — R2 object and row — once no
 * page of that board still shows it (Duplicate shares keys): `releaseBoardImages`, from the room. The daily
 * `sweepBoardImages` removes what nothing references after a day (an upload never placed, a deleted page's
 * pictures, a room that never got to release). R2 keys with no row at all are collectable by the storage
 * clean-up (`board-images/` is registered collectable, referenced by `board_images.key`).
 *
 * Reading goes through `GET /api/audio/<key>` (shared/media/access.ts: `board-images/` is private):
 * `canReadBoardImage` — either person of the ACTIVE relationship, or the solo board's owner. A guest
 * has no account, so never.
 */

import type { Env } from '../../types';
import {
  BOARD_IMAGE_MAX_BYTES,
  BOARD_IMAGE_MAX_PIXELS_SIDE,
  MAX_CALL_IMAGES,
  boardImageSegment,
  isBoardImageKey,
  sanitizePageItems,
} from '@shared/calls';
import { sniffImage, extFor } from '../picture-hunt';
import { stripJpegMetadata, stripPngMetadata, stripWebpMetadata } from '../image-bytes';

/** Per uploader, in any 24 h: pictures and bytes (a loop of "new solo call" can't fill the bucket). */
export const BOARD_IMAGES_PER_DAY = 200;
export const BOARD_IMAGE_BYTES_PER_DAY = 200 * 1024 * 1024;
const DAY_MS = 24 * 3600_000;
/** The sweep leaves anything younger than this (an upload about to be placed, a page not yet written back). */
export const BOARD_IMAGE_SWEEP_AGE_MS = DAY_MS;
import { CallError, type CallRow } from './store';

export interface StoredBoardImage {
  key: string;
  width: number;
  height: number;
  content_type: string;
  bytes: number;
}

export class BoardImageError extends Error {
  constructor(public status: 400 | 404 | 409 | 413 | 415 | 429, message: string) {
    super(message);
  }
}

/** Check and store one uploaded picture for `call`'s board ([body]: the bytes as read, ≤ the cap). */
export async function storeBoardImage(env: Env, call: CallRow, userId: string, body: Uint8Array, now = Date.now()): Promise<StoredBoardImage> {
  if (call.status !== 'live') throw new BoardImageError(409, 'This call has ended');
  if (call.relationship_id) {
    const rel = await env.DB.prepare(`SELECT status FROM tutor_relationships WHERE id = ?`).bind(call.relationship_id).first<{ status: string }>();
    if (rel?.status !== 'active') throw new BoardImageError(404, 'Call not found');
  }
  if (body.byteLength === 0) throw new BoardImageError(400, 'No picture was sent');
  if (body.byteLength > BOARD_IMAGE_MAX_BYTES) throw new BoardImageError(413, 'That picture is too big (5 MB at most)');
  let bytes = body;
  const sniffed = sniffImage(bytes);
  if (!sniffed) throw new BoardImageError(415, 'Only photos and pictures (JPEG, PNG or WebP) can go on the board');
  if (sniffed.width < 1 || sniffed.height < 1 || sniffed.width > BOARD_IMAGE_MAX_PIXELS_SIDE || sniffed.height > BOARD_IMAGE_MAX_PIXELS_SIDE) {
    throw new BoardImageError(415, 'That picture’s size can’t be read');
  }
  // A quick look first (the INSERT below checks again, race-safe).
  const since = now - DAY_MS;
  const [perCall, perUser] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS n FROM board_images WHERE call_id = ?').bind(call.id).first<{ n: number }>(),
    env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(bytes), 0) AS b FROM board_images WHERE uploaded_by = ? AND created_at > ?').bind(userId, since).first<{ n: number; b: number }>(),
  ]);
  if ((perCall?.n ?? 0) >= MAX_CALL_IMAGES) throw new BoardImageError(429, 'This call has as many pictures as it can hold');
  if ((perUser?.n ?? 0) >= BOARD_IMAGES_PER_DAY || (perUser?.b ?? 0) + bytes.byteLength > BOARD_IMAGE_BYTES_PER_DAY) {
    throw new BoardImageError(429, 'You’ve added a lot of pictures today — try again tomorrow');
  }
  if (sniffed.mime === 'image/jpeg') bytes = new Uint8Array(stripJpegMetadata(bytes));
  else if (sniffed.mime === 'image/png') bytes = stripPngMetadata(bytes);
  else bytes = stripWebpMetadata(bytes);

  const segment = boardImageSegment(call.relationship_id, call.created_by);
  const key = `board-images/${segment}/${crypto.randomUUID().replace(/-/g, '')}.${extFor(sniffed.mime)}`;
  await env.AUDIO_BUCKET.put(key, bytes, { httpMetadata: { contentType: sniffed.mime } });
  let inserted = false;
  try {
    const res = await env.DB
      .prepare(
        `INSERT INTO board_images (key, relationship_id, owner_id, uploaded_by, call_id, content_type, bytes, width, height, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
          WHERE (SELECT COUNT(*) FROM board_images WHERE call_id = ?) < ?
            AND (SELECT COUNT(*) FROM board_images WHERE uploaded_by = ? AND created_at > ?) < ?
            AND (SELECT COALESCE(SUM(bytes), 0) FROM board_images WHERE uploaded_by = ? AND created_at > ?) + ? <= ?`,
      )
      .bind(
        key, call.relationship_id, call.relationship_id ? userId : call.created_by, userId, call.id, sniffed.mime, bytes.byteLength, sniffed.width, sniffed.height, now,
        call.id, MAX_CALL_IMAGES,
        userId, since, BOARD_IMAGES_PER_DAY,
        userId, since, bytes.byteLength, BOARD_IMAGE_BYTES_PER_DAY,
      )
      .run();
    inserted = (res.meta?.changes ?? 0) > 0;
  } finally {
    // Refused or failed: the object just written must not stay behind without its row.
    if (!inserted) await env.AUDIO_BUCKET.delete(key).catch((err: unknown) => console.error('[board-images] orphan delete failed:', err));
  }
  if (!inserted) throw new BoardImageError(429, 'You’ve added a lot of pictures today — try again tomorrow');
  return { key, width: sniffed.width, height: sniffed.height, content_type: sniffed.mime, bytes: bytes.byteLength };
}

/** The picture keys a page's stored items show. */
function keysOf(itemsJson: string | null | undefined): string[] {
  if (!itemsJson) return [];
  try {
    return sanitizePageItems(JSON.parse(itemsJson)).flatMap((it) => (it.kind === 'image' ? [it.key] : []));
  } catch {
    return [];
  }
}

/**
 * Pictures removed from a board (deleted, or their page deleted): each goes — R2 object and row — unless a page
 * of the board still shows it. [stillShown] = keys the room's own pages (in memory, maybe newer than D1) still
 * show; [roomPages] = those pages' ids, whose D1 copy is stale and is not looked at. Never throws.
 */
export async function releaseBoardImages(
  env: Env,
  scope: { relationshipId: string | null; userId: string },
  keys: string[],
  stillShown: ReadonlySet<string>,
  roomPages: ReadonlySet<string>,
): Promise<string[]> {
  const removed: string[] = [];
  const candidates = [...new Set(keys)].filter((k) => isBoardImageKey(k) && !stillShown.has(k));
  if (candidates.length === 0) return removed;
  try {
    const where = scope.relationshipId ? 'relationship_id = ?' : 'relationship_id IS NULL AND owner_id = ?';
    const rows = await env.DB
      .prepare(`SELECT id, items_json FROM board_pages WHERE ${where} AND deleted_at IS NULL AND items_json IS NOT NULL`)
      .bind(scope.relationshipId ?? scope.userId)
      .all<{ id: string; items_json: string | null }>();
    const used = new Set<string>();
    for (const r of rows.results ?? []) if (!roomPages.has(r.id)) for (const k of keysOf(r.items_json)) used.add(k);
    for (const key of candidates) {
      if (used.has(key)) continue;
      await env.DB.prepare('DELETE FROM board_images WHERE key = ?').bind(key).run();
      await env.AUDIO_BUCKET.delete(key);
      removed.push(key);
    }
  } catch (err) {
    console.error('[board-images] release failed (the daily sweep will retry):', err);
  }
  return removed;
}

/**
 * The daily sweep: board pictures older than a day that no live page shows (never placed, on a deleted page,
 * deleted in a room that couldn't release them), outside a call that is still live. At most [limit] a run.
 */
export async function sweepBoardImages(env: Env, now = Date.now(), limit = 200): Promise<{ checked: number; removed: number }> {
  const rows = await env.DB
    .prepare(
      `SELECT b.key, b.relationship_id, b.owner_id FROM board_images b
        WHERE b.created_at < ? AND (b.call_id IS NULL OR b.call_id NOT IN (SELECT id FROM calls WHERE status = 'live'))
        ORDER BY b.created_at LIMIT ?`,
    )
    .bind(now - BOARD_IMAGE_SWEEP_AGE_MS, limit)
    .all<{ key: string; relationship_id: string | null; owner_id: string }>();
  let removed = 0;
  const byScope = new Map<string, { scope: { relationshipId: string | null; userId: string }; keys: string[] }>();
  for (const r of rows.results ?? []) {
    const id = r.relationship_id ? `r:${r.relationship_id}` : `u:${r.owner_id}`;
    const entry = byScope.get(id) ?? { scope: { relationshipId: r.relationship_id, userId: r.owner_id }, keys: [] };
    entry.keys.push(r.key);
    byScope.set(id, entry);
  }
  for (const { scope, keys } of byScope.values()) removed += (await releaseBoardImages(env, scope, keys, new Set(), new Set())).length;
  return { checked: rows.results?.length ?? 0, removed };
}

/** May `userId` see this board picture? Either person of its ACTIVE relationship, or the solo board's owner. */
export async function canReadBoardImage(db: D1Database, userId: string, key: string): Promise<boolean> {
  if (!userId) return false;
  const row = await db
    .prepare('SELECT relationship_id, owner_id FROM board_images WHERE key = ?')
    .bind(key)
    .first<{ relationship_id: string | null; owner_id: string }>();
  if (!row) return false;
  if (!row.relationship_id) return row.owner_id === userId;
  const rel = await db
    .prepare(`SELECT 1 AS ok FROM tutor_relationships WHERE id = ? AND status = 'active' AND (requester_id = ? OR recipient_id = ?)`)
    .bind(row.relationship_id, userId, userId)
    .first<{ ok: number }>();
  return !!rel;
}

export function boardImageErrorStatus(error: unknown): { status: number; message: string } | null {
  if (error instanceof BoardImageError) return { status: error.status, message: error.message };
  if (error instanceof CallError) return { status: error.status, message: error.message };
  return null;
}
