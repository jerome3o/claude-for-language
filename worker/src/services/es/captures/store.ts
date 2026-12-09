/**
 * 「我没说出口的话」— every SQL statement on `es_captures` (migration 0175). Each read and write is scoped to
 * ONE account (user_id): a capture is her own words and never leaves her account.
 */
import type { CaptureSource, CaptureStatus } from '@shared/es/captures';

export interface CaptureRow {
  id: string;
  user_id: string;
  text: string;
  source: CaptureSource;
  captured_at: string;
  status: CaptureStatus;
  spanish: string | null;
  meaning: string | null;
  explanation: string | null;
  note_id: string | null;
  attempts: number;
  error: string | null;
  used_at: string | null;
  created_at: string;
  updated_at: string;
}

/** What the app gets: the row (minus bookkeeping) + the note's clip, so ▶ plays the Spanish version. */
export interface CaptureOut {
  id: string;
  text: string;
  source: CaptureSource;
  captured_at: string;
  status: CaptureStatus;
  spanish: string | null;
  meaning: string | null;
  explanation: string | null;
  note_id: string | null;
  audio_url: string | null;
  used_at: string | null;
  /** A failed one: why, in Chinese (the app offers 重试). */
  error: string | null;
}

/** The most the list sends (newest first). */
export const CAPTURE_LIST_LIMIT = 300;

const OUT_SQL = `SELECT c.id, c.text, c.source, c.captured_at, c.status, c.spanish, c.meaning, c.explanation, c.note_id,
  n.audio_url AS audio_url, c.used_at, c.error
  FROM es_captures c LEFT JOIN notes n ON n.id = c.note_id`;

export async function listCaptures(db: D1Database, userId: string, limit = CAPTURE_LIST_LIMIT): Promise<CaptureOut[]> {
  const res = await db.prepare(`${OUT_SQL} WHERE c.user_id = ? ORDER BY c.captured_at DESC, c.id LIMIT ?`).bind(userId, limit).all<CaptureOut>();
  return res.results ?? [];
}

export async function getCaptureOut(db: D1Database, userId: string, id: string): Promise<CaptureOut | null> {
  return db.prepare(`${OUT_SQL} WHERE c.user_id = ? AND c.id = ?`).bind(userId, id).first<CaptureOut>();
}

/** Any account's row with this id (the job; an id taken by another account). */
export async function getCaptureRow(db: D1Database, id: string): Promise<CaptureRow | null> {
  return db.prepare('SELECT * FROM es_captures WHERE id = ?').bind(id).first<CaptureRow>();
}

/** A new capture (pending). False when the id exists already (a retried upload, or another account's id). */
export async function insertCapture(
  db: D1Database,
  row: { id: string; userId: string; text: string; source: CaptureSource; capturedAt: string },
): Promise<boolean> {
  const res = await db
    .prepare(`INSERT INTO es_captures (id, user_id, text, source, captured_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`)
    .bind(row.id, row.userId, row.text, row.source, row.capturedAt)
    .run();
  return Number(res.meta?.changes ?? 0) > 0;
}

/** ✓ 用上了 (or taken back). Null when it isn't hers. */
export async function setCaptureUsed(db: D1Database, userId: string, id: string, usedAt: string | null): Promise<boolean> {
  const res = await db
    .prepare(`UPDATE es_captures SET used_at = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`)
    .bind(usedAt, id, userId)
    .run();
  return Number(res.meta?.changes ?? 0) > 0;
}

/** A failed capture back to pending (重试). False when it isn't hers or isn't failed. */
export async function resetFailedCapture(db: D1Database, userId: string, id: string): Promise<boolean> {
  const res = await db
    .prepare(`UPDATE es_captures SET status = 'pending', attempts = 0, error = NULL, updated_at = datetime('now') WHERE id = ? AND user_id = ? AND status = 'failed'`)
    .bind(id, userId)
    .run();
  return Number(res.meta?.changes ?? 0) > 0;
}

/** Her words are gone; the Spanish card she got from them stays in her deck. */
export async function deleteCapture(db: D1Database, userId: string, id: string): Promise<boolean> {
  const res = await db.prepare('DELETE FROM es_captures WHERE id = ? AND user_id = ?').bind(id, userId).run();
  return Number(res.meta?.changes ?? 0) > 0;
}

/** One more job run counted (before the model call, so a crash still counts). */
export async function countCaptureAttempt(db: D1Database, id: string): Promise<number> {
  await db.prepare(`UPDATE es_captures SET attempts = attempts + 1, updated_at = datetime('now') WHERE id = ?`).bind(id).run();
  const row = await db.prepare('SELECT attempts FROM es_captures WHERE id = ?').bind(id).first<{ attempts: number }>();
  return row?.attempts ?? 0;
}

/** The note exists: remember it at once, so a re-run never makes a second one. */
export async function linkCaptureNote(db: D1Database, id: string, noteId: string): Promise<void> {
  await db.prepare(`UPDATE es_captures SET note_id = ?, updated_at = datetime('now') WHERE id = ?`).bind(noteId, id).run();
}

export async function markCaptureReady(
  db: D1Database,
  id: string,
  fields: { spanish: string; meaning: string; explanation: string; noteId: string | null },
): Promise<void> {
  await db
    .prepare(
      `UPDATE es_captures SET status = 'ready', spanish = ?, meaning = ?, explanation = ?, note_id = COALESCE(?, note_id), error = NULL, updated_at = datetime('now') WHERE id = ?`,
    )
    .bind(fields.spanish, fields.meaning, fields.explanation, fields.noteId, id)
    .run();
}

/** Claude's answer kept before the note is made (a re-run reuses it instead of asking again). */
export async function saveCaptureAnswer(db: D1Database, id: string, fields: { spanish: string; meaning: string; explanation: string }): Promise<void> {
  await db
    .prepare(`UPDATE es_captures SET spanish = ?, meaning = ?, explanation = ?, updated_at = datetime('now') WHERE id = ?`)
    .bind(fields.spanish, fields.meaning, fields.explanation, id)
    .run();
}

export async function markCaptureFailed(db: D1Database, id: string, reason: string): Promise<void> {
  await db.prepare(`UPDATE es_captures SET status = 'failed', error = ?, updated_at = datetime('now') WHERE id = ?`).bind(reason, id).run();
}
