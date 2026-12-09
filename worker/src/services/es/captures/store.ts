/**
 * 「我没说出口的话」— every SQL statement on `es_captures` (migration 0175). Each read and write is scoped to
 * ONE account (user_id): a capture is her own words and never leaves her account.
 */
import { CAPTURE_STALE_MINUTES, type CaptureSource, type CaptureStatus } from '@shared/es/captures';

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
  claimed_at: string | null;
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
  /** Its last change (SQLite UTC): a `pending` one older than CAPTURE_STALE_MINUTES is stuck (the app offers 重试). */
  updated_at: string;
}

/** SQL: this row (alias-free) is pending and has not moved for CAPTURE_STALE_MINUTES. */
const STALE_SQL = `status = 'pending' AND updated_at < datetime('now', '-${CAPTURE_STALE_MINUTES} minutes')`;

/** The most the list sends (newest first). */
export const CAPTURE_LIST_LIMIT = 300;

const OUT_SQL = `SELECT c.id, c.text, c.source, c.captured_at, c.status, c.spanish, c.meaning, c.explanation, c.note_id,
  n.audio_url AS audio_url, c.used_at, c.error, c.updated_at
  FROM es_captures c LEFT JOIN notes n ON n.id = c.note_id`;

export async function listCaptures(db: D1Database, userId: string, limit = CAPTURE_LIST_LIMIT): Promise<CaptureOut[]> {
  const res = await db.prepare(`${OUT_SQL} WHERE c.user_id = ? ORDER BY c.captured_at DESC, c.id LIMIT ?`).bind(userId, limit).all<CaptureOut>();
  return res.results ?? [];
}

export async function getCaptureOut(db: D1Database, userId: string, id: string): Promise<CaptureOut | null> {
  return db.prepare(`${OUT_SQL} WHERE c.user_id = ? AND c.id = ?`).bind(userId, id).first<CaptureOut>();
}

/**
 * Every ✓ she ever ticked ({ id, used_at }) — uncapped, unlike the list, so the count and the streak never stop at
 * the list's limit.
 */
export async function listUsed(db: D1Database, userId: string): Promise<Array<{ id: string; used_at: string }>> {
  const res = await db
    .prepare('SELECT id, used_at FROM es_captures WHERE user_id = ? AND used_at IS NOT NULL ORDER BY used_at DESC')
    .bind(userId)
    .all<{ id: string; used_at: string }>();
  return res.results ?? [];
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

/**
 * 重试 / a stuck one: a failed capture, or a `pending` one that has not moved for CAPTURE_STALE_MINUTES, back to a
 * fresh pending (attempts 0). Claude's answer is dropped when no note was made from it (it was refused), so the
 * job asks again instead of re-sending it. False when it isn't hers or isn't failed / stuck.
 */
export async function requeueCapture(db: D1Database, userId: string, id: string): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE es_captures SET status = 'pending', attempts = 0, error = NULL, claimed_at = NULL,
         spanish = CASE WHEN note_id IS NULL THEN NULL ELSE spanish END,
         meaning = CASE WHEN note_id IS NULL THEN NULL ELSE meaning END,
         explanation = CASE WHEN note_id IS NULL THEN NULL ELSE explanation END,
         updated_at = datetime('now')
       WHERE id = ? AND user_id = ? AND (status = 'failed' OR (${STALE_SQL}))`,
    )
    .bind(id, userId)
    .run();
  return Number(res.meta?.changes ?? 0) > 0;
}

/** Her words are gone; the Spanish card she got from them stays in her deck. */
export async function deleteCapture(db: D1Database, userId: string, id: string): Promise<boolean> {
  const res = await db.prepare('DELETE FROM es_captures WHERE id = ? AND user_id = ?').bind(id, userId).run();
  return Number(res.meta?.changes ?? 0) > 0;
}

/**
 * A job run takes the row: only a pending one that no other run holds (or whose holder died over
 * CAPTURE_STALE_MINUTES ago); counts the attempt. Returns the attempt number, or null when it is not this run's.
 */
export async function claimCapture(db: D1Database, id: string): Promise<number | null> {
  const res = await db
    .prepare(
      `UPDATE es_captures SET claimed_at = datetime('now'), attempts = attempts + 1, updated_at = datetime('now')
       WHERE id = ? AND status = 'pending' AND (claimed_at IS NULL OR claimed_at < datetime('now', '-${CAPTURE_STALE_MINUTES} minutes'))`,
    )
    .bind(id)
    .run();
  if (Number(res.meta?.changes ?? 0) === 0) return null;
  const row = await db.prepare('SELECT attempts FROM es_captures WHERE id = ?').bind(id).first<{ attempts: number }>();
  return row?.attempts ?? 1;
}

/** The run is over without finishing (it comes back on the queue): let the next one take it. */
export async function releaseCapture(db: D1Database, id: string): Promise<void> {
  await db.prepare('UPDATE es_captures SET claimed_at = NULL WHERE id = ?').bind(id).run();
}

/** A re-upload of a stuck pending capture: touched, so it is not re-queued twice. False when it isn't stuck. */
export async function touchStaleCapture(db: D1Database, userId: string, id: string): Promise<boolean> {
  const res = await db
    .prepare(`UPDATE es_captures SET claimed_at = NULL, updated_at = datetime('now') WHERE id = ? AND user_id = ? AND ${STALE_SQL}`)
    .bind(id, userId)
    .run();
  return Number(res.meta?.changes ?? 0) > 0;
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
      `UPDATE es_captures SET status = 'ready', spanish = ?, meaning = ?, explanation = ?, note_id = COALESCE(?, note_id), error = NULL, claimed_at = NULL, updated_at = datetime('now') WHERE id = ?`,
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
  await db.prepare(`UPDATE es_captures SET status = 'failed', error = ?, claimed_at = NULL, updated_at = datetime('now') WHERE id = ?`).bind(reason, id).run();
}
