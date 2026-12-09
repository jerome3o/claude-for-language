/**
 * 一分钟独白 — every SQL of `es_monologues` (migration 0177; docs/SPANISH_APP.md "一分钟独白"). Every read and
 * write is scoped to the account; the recording itself is in R2 under ES_MONOLOGUE_PREFIX (owner only).
 */

/** R2: `es-monologue/<user>/<id>.wav` — person-made, private to its owner (served by GET /api/es/monologue/:id/audio). */
export const ES_MONOLOGUE_PREFIX = 'es-monologue/';

export function esMonologueKey(userId: string, id: string, ext = 'wav'): string {
  return `${ES_MONOLOGUE_PREFIX}${userId}/${id}.${ext}`;
}

export type EsMonologueStatus = 'pending' | 'ready' | 'failed';

export interface EsMonologueRow {
  id: string;
  user_id: string;
  topic_id: string;
  study_day: string;
  recorded_at: string;
  duration_ms: number;
  audio_key: string | null;
  audio_mime: string | null;
  transcript: string | null;
  unsure_json: string | null;
  fluency_json: string | null;
  feedback_json: string | null;
  status: EsMonologueStatus;
  error: string | null;
  claimed_at: string | null;
  claim_token: string | null;
  created_at: string;
  updated_at: string;
}

/** Any account's row by id (the route tells "yours" from "someone else's id"). */
export async function getEsMonologueAny(db: D1Database, id: string): Promise<EsMonologueRow | null> {
  return db.prepare('SELECT * FROM es_monologues WHERE id = ?').bind(id).first<EsMonologueRow>();
}

export async function getEsMonologue(db: D1Database, userId: string, id: string): Promise<EsMonologueRow | null> {
  return db.prepare('SELECT * FROM es_monologues WHERE id = ? AND user_id = ?').bind(id, userId).first<EsMonologueRow>();
}

/** Her monologues, newest first. */
export async function listEsMonologues(db: D1Database, userId: string, limit = 200): Promise<EsMonologueRow[]> {
  const rows = await db
    .prepare('SELECT * FROM es_monologues WHERE user_id = ? ORDER BY recorded_at DESC, id DESC LIMIT ?')
    .bind(userId, limit)
    .all<EsMonologueRow>();
  return rows.results ?? [];
}

export async function insertEsMonologue(
  db: D1Database,
  row: Pick<EsMonologueRow, 'id' | 'user_id' | 'topic_id' | 'study_day' | 'recorded_at' | 'duration_ms' | 'audio_key' | 'audio_mime' | 'transcript' | 'unsure_json'>,
): Promise<void> {
  await db
    .prepare(
      `INSERT OR IGNORE INTO es_monologues (id, user_id, topic_id, study_day, recorded_at, duration_ms, audio_key, audio_mime, transcript, unsure_json, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    )
    .bind(row.id, row.user_id, row.topic_id, row.study_day, row.recorded_at, row.duration_ms, row.audio_key, row.audio_mime, row.transcript, row.unsure_json)
    .run();
}

/**
 * A claim older than this is an analysis whose request died: it may be taken again. Longer than the worst analysis
 * (a transcription + the feedback's two attempts of ≤ 45 s each), so a live run is never taken over.
 */
export const ES_MONOLOGUE_CLAIM_SECONDS = 300;

/**
 * Claims the row for one analysis: its claim token (this request runs it — nobody else is, and it isn't ready), or
 * null. The row shows `pending` again (a re-analysis never shows the old failure).
 */
export async function claimEsMonologue(db: D1Database, userId: string, id: string): Promise<string | null> {
  const token = crypto.randomUUID();
  const res = await db
    .prepare(
      `UPDATE es_monologues SET claimed_at = datetime('now'), claim_token = ?, status = 'pending', error = NULL, updated_at = datetime('now')
       WHERE id = ? AND user_id = ? AND status != 'ready'
         AND (claimed_at IS NULL OR claimed_at < datetime('now', '-${ES_MONOLOGUE_CLAIM_SECONDS} seconds'))`,
    )
    .bind(token, id, userId)
    .run();
  return (res.meta?.changes ?? 0) > 0 ? token : null;
}

/**
 * What was heard (a transcription made here) and its fluency, kept even when the feedback fails (重试 reuses them) —
 * only while this run holds the claim.
 */
export async function saveEsMonologueHeard(db: D1Database, id: string, token: string, transcript: string, fluencyJson: string): Promise<void> {
  await db
    .prepare("UPDATE es_monologues SET transcript = ?, fluency_json = ?, updated_at = datetime('now') WHERE id = ? AND claim_token = ?")
    .bind(transcript, fluencyJson, id, token)
    .run();
}

/** The statement that marks the row ready — only while this run holds the claim (batched with its corrections). */
export function markEsMonologueReadyStmt(db: D1Database, id: string, token: string, feedbackJson: string): D1PreparedStatement {
  return db
    .prepare(
      "UPDATE es_monologues SET feedback_json = ?, status = 'ready', error = NULL, claimed_at = NULL, claim_token = NULL, updated_at = datetime('now') WHERE id = ? AND claim_token = ?",
    )
    .bind(feedbackJson, id, token);
}

export async function markEsMonologueFailed(db: D1Database, id: string, token: string, error: string): Promise<void> {
  await db
    .prepare("UPDATE es_monologues SET status = 'failed', error = ?, claimed_at = NULL, claim_token = NULL, updated_at = datetime('now') WHERE id = ? AND claim_token = ?")
    .bind(error, id, token)
    .run();
}

export async function deleteEsMonologueRow(db: D1Database, userId: string, id: string): Promise<void> {
  await db.prepare('DELETE FROM es_monologues WHERE id = ? AND user_id = ?').bind(id, userId).run();
}
