/**
 * 🖼 Pictures on board pages (shared/calls/boardItems.ts, docs/VIDEO_CALLS.md "Pictures and link
 * cards on the board"): the upload, and who may read one.
 *
 * Upload (`POST /api/calls/:id/board-images`, raw bytes): a member of the call (never a guest — the
 * route sits behind the session middleware), while the call is live. The device has already
 * downscaled it (≤ BOARD_IMAGE_MAX_SIDE px, JPEG / PNG); the server trusts nothing it says:
 *   - at most BOARD_IMAGE_MAX_BYTES;
 *   - the TYPE IS SNIFFED FROM THE BYTES — PNG, JPEG or WebP only (SVG, HTML, GIF, anything else: 415);
 *   - a sane size (1 … BOARD_IMAGE_MAX_PIXELS_SIDE px a side);
 *   - JPEG metadata (EXIF incl. GPS) stripped;
 *   - at most MAX_CALL_IMAGES per call.
 * Stored in R2 under `board-images/<scope>/<random id>.<ext>` with the sniffed type, and a
 * `board_images` row (migration 0198) naming the board: the relationship, or for a solo call its owner.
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
} from '@shared/calls';
import { sniffImage, extFor } from '../picture-hunt';
import { stripJpegMetadata } from '../image-bytes';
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

/** Check and store one uploaded picture for `call`'s board. */
export async function storeBoardImage(env: Env, call: CallRow, userId: string, body: ArrayBuffer): Promise<StoredBoardImage> {
  if (call.status !== 'live') throw new BoardImageError(409, 'This call has ended');
  if (body.byteLength === 0) throw new BoardImageError(400, 'No picture was sent');
  if (body.byteLength > BOARD_IMAGE_MAX_BYTES) throw new BoardImageError(413, 'That picture is too big (5 MB at most)');
  let bytes = new Uint8Array(body);
  const sniffed = sniffImage(bytes);
  if (!sniffed) throw new BoardImageError(415, 'Only photos and pictures (JPEG, PNG or WebP) can go on the board');
  if (sniffed.width < 1 || sniffed.height < 1 || sniffed.width > BOARD_IMAGE_MAX_PIXELS_SIDE || sniffed.height > BOARD_IMAGE_MAX_PIXELS_SIDE) {
    throw new BoardImageError(415, 'That picture’s size can’t be read');
  }
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM board_images WHERE call_id = ?').bind(call.id).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_CALL_IMAGES) throw new BoardImageError(429, 'This call has as many pictures as it can hold');
  if (sniffed.mime === 'image/jpeg') bytes = new Uint8Array(stripJpegMetadata(bytes));

  const segment = boardImageSegment(call.relationship_id, call.created_by);
  const key = `board-images/${segment}/${crypto.randomUUID().replace(/-/g, '')}.${extFor(sniffed.mime)}`;
  await env.AUDIO_BUCKET.put(key, bytes, { httpMetadata: { contentType: sniffed.mime } });
  await env.DB
    .prepare(
      `INSERT INTO board_images (key, relationship_id, owner_id, uploaded_by, call_id, content_type, bytes, width, height, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(key, call.relationship_id, call.relationship_id ? userId : call.created_by, userId, call.id, sniffed.mime, bytes.byteLength, sniffed.width, sniffed.height, Date.now())
    .run();
  return { key, width: sniffed.width, height: sniffed.height, content_type: sniffed.mime, bytes: bytes.byteLength };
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
