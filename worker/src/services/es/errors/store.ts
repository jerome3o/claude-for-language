/**
 * 我的常见错误 — every SQL of `es_corrections` (migration 0177; docs/SPANISH_APP.md "我的常见错误 error tracking").
 * Each correction Claude gives her (a role-play's "结束" summary, a monologue's feedback) is one row with its error
 * tag (shared/es/errors.ts); `counted` rows are HER mistakes and are counted by tag over time. Every read and write
 * is scoped to the account.
 */
import { countsAsEsMistake, ES_ERROR_TAGS, ES_ERROR_WEEKS, esWeeklyCounts, parseEsErrorTag, type EsErrorTag } from '@shared/es/errors';
import type { EsRolePlayCorrection } from '@shared/es/roleplay';

export type EsCorrectionSource = 'roleplay' | 'monologue';

export interface EsCorrectionRow {
  id: string;
  user_id: string;
  source: EsCorrectionSource;
  source_id: string;
  item_index: number;
  tag: string;
  counted: number;
  said: string;
  better: string;
  meaning: string;
  why: string;
  note_id: string | null;
  card_claimed_at: string | null;
  created_at: string;
}

export function esCorrectionId(source: EsCorrectionSource, sourceId: string, index: number): string {
  return `${source}:${sourceId}:${index}`;
}

export interface EsCorrectionOptions {
  /** When she spoke (SQLite UTC or ISO); default now. */
  createdAt?: string;
  /** What she said, as transcribed: a correction counts only when its `said` is in it. */
  heard?: string;
  /**
   * A condition the writes need (SQL + its values, e.g. "this run still holds the monologue's claim"): every
   * statement applies only while it holds, so a run that lost its claim writes nothing.
   */
  guard?: { sql: string; binds: unknown[] };
}

/**
 * The statements that store the corrections of one summary / feedback (OR IGNORE by their deterministic ids; with a
 * guard, earlier rows of this source are replaced). For a `db.batch` with the source's own write.
 */
export function esCorrectionStmts(
  db: D1Database,
  userId: string,
  source: EsCorrectionSource,
  sourceId: string,
  corrections: readonly EsRolePlayCorrection[],
  opts: EsCorrectionOptions = {},
): D1PreparedStatement[] {
  const at = opts.createdAt ?? null;
  const guard = opts.guard ? `WHERE ${opts.guard.sql}` : '';
  const gb = opts.guard?.binds ?? [];
  const stmts: D1PreparedStatement[] = [];
  if (opts.guard) stmts.push(db.prepare(`DELETE FROM es_corrections WHERE user_id = ? AND source_id = ? AND ${opts.guard.sql}`).bind(userId, sourceId, ...gb));
  corrections.forEach((c, i) =>
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO es_corrections (id, user_id, source, source_id, item_index, tag, counted, said, better, meaning, why, created_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')) ${guard}`,
        )
        .bind(esCorrectionId(source, sourceId, i), userId, source, sourceId, i, parseEsErrorTag(c.tag), countsAsEsMistake(c, opts.heard) ? 1 : 0, c.said, c.better, c.meaning, c.why, at, ...gb),
    ),
  );
  return stmts;
}

/** The corrections of one summary / feedback, stored once. */
export async function recordEsCorrections(
  db: D1Database,
  userId: string,
  source: EsCorrectionSource,
  sourceId: string,
  corrections: readonly EsRolePlayCorrection[],
  opts: EsCorrectionOptions = {},
): Promise<void> {
  if (!corrections.length) return;
  await db.batch(esCorrectionStmts(db, userId, source, sourceId, corrections, opts));
}

export async function getEsCorrection(db: D1Database, userId: string, id: string): Promise<EsCorrectionRow | null> {
  return db.prepare('SELECT * FROM es_corrections WHERE id = ? AND user_id = ?').bind(id, userId).first<EsCorrectionRow>();
}

/** The corrections of one source that are cards already (their indexes). */
export async function esCorrectionCards(db: D1Database, userId: string, sourceId: string): Promise<number[]> {
  const rows = await db
    .prepare('SELECT item_index FROM es_corrections WHERE user_id = ? AND source_id = ? AND note_id IS NOT NULL ORDER BY item_index')
    .bind(userId, sourceId)
    .all<{ item_index: number }>();
  return (rows.results ?? []).map((r) => r.item_index);
}

/** A claim older than this is a request that died: it may be taken again. */
const CLAIM_SECONDS = 120;

/** Claims a correction for making its card: true = this request makes it (no card yet, nobody else on it). */
export async function claimEsCorrectionCard(db: D1Database, userId: string, id: string): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE es_corrections SET card_claimed_at = datetime('now')
       WHERE id = ? AND user_id = ? AND note_id IS NULL
         AND (card_claimed_at IS NULL OR card_claimed_at < datetime('now', '-${CLAIM_SECONDS} seconds'))`,
    )
    .bind(id, userId)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function releaseEsCorrectionCard(db: D1Database, userId: string, id: string): Promise<void> {
  await db.prepare('UPDATE es_corrections SET card_claimed_at = NULL WHERE id = ? AND user_id = ? AND note_id IS NULL').bind(id, userId).run();
}

export async function setEsCorrectionNote(db: D1Database, userId: string, id: string, noteId: string): Promise<void> {
  await db.prepare('UPDATE es_corrections SET note_id = ?, card_claimed_at = NULL WHERE id = ? AND user_id = ?').bind(noteId, id, userId).run();
}

/** A source is gone (a monologue deleted): its corrections go with it (cards made from them stay). */
export async function deleteEsCorrectionsOf(db: D1Database, userId: string, sourceId: string): Promise<void> {
  await db.prepare('DELETE FROM es_corrections WHERE user_id = ? AND source_id = ?').bind(userId, sourceId).run();
}

export interface EsErrorTypeStats {
  tag: EsErrorTag;
  /** Her mistakes of this kind, ever. */
  total: number;
  /** …in the last 7 days. */
  recent: number;
  /** …per 7-day window, oldest first (ES_ERROR_WEEKS numbers). */
  weekly: number[];
  /** Of them, how many are speaking cards she still has (专项练习 bumps these). */
  with_cards: number;
}

/** Her mistakes by tag (every tag, in the taxonomy's order) and per week. */
export async function esErrorStats(db: D1Database, userId: string, now = Date.now()): Promise<EsErrorTypeStats[]> {
  const rows = await db
    .prepare(
      `SELECT c.tag, c.created_at, CASE WHEN n.id IS NULL THEN 0 ELSE 1 END AS has_card
       FROM es_corrections c LEFT JOIN notes n ON n.id = c.note_id
       WHERE c.user_id = ? AND c.counted = 1`,
    )
    .bind(userId)
    .all<{ tag: string; created_at: string; has_card: number }>();
  const byTag = new Map<EsErrorTag, { times: string[]; cards: number }>();
  for (const r of rows.results ?? []) {
    const tag = parseEsErrorTag(r.tag);
    const e = byTag.get(tag) ?? { times: [], cards: 0 };
    e.times.push(r.created_at);
    if (r.has_card) e.cards += 1;
    byTag.set(tag, e);
  }
  return ES_ERROR_TAGS.map((tag) => {
    const e = byTag.get(tag) ?? { times: [], cards: 0 };
    const weekly = esWeeklyCounts(e.times, now, ES_ERROR_WEEKS);
    return { tag, total: e.times.length, recent: weekly[weekly.length - 1], weekly, with_cards: e.cards };
  });
}

export interface EsErrorItem {
  id: string;
  source: EsCorrectionSource;
  source_id: string;
  said: string;
  better: string;
  meaning: string;
  why: string;
  /** Her speaking card made from it (null = none, or she deleted it). */
  note_id: string | null;
  created_at: string;
}

/** Her mistakes of one kind, newest first. */
export async function esErrorItems(db: D1Database, userId: string, tag: EsErrorTag, limit = 50): Promise<EsErrorItem[]> {
  const rows = await db
    .prepare(
      `SELECT c.id, c.source, c.source_id, c.said, c.better, c.meaning, c.why, n.id AS note_id, c.created_at
       FROM es_corrections c LEFT JOIN notes n ON n.id = c.note_id
       WHERE c.user_id = ? AND c.tag = ? AND c.counted = 1
       ORDER BY c.created_at DESC, c.id DESC LIMIT ?`,
    )
    .bind(userId, tag, limit)
    .all<EsErrorItem>();
  return rows.results ?? [];
}

/** The rows a 专项练习 uses: her newest counted mistakes of [tag] — with the raw note id (a deleted card is skipped). */
export async function esFocusCandidates(db: D1Database, userId: string, tag: EsErrorTag, limit: number): Promise<Array<EsCorrectionRow & { note_exists: number }>> {
  const rows = await db
    .prepare(
      `SELECT c.*, CASE WHEN n.id IS NULL THEN 0 ELSE 1 END AS note_exists
       FROM es_corrections c LEFT JOIN notes n ON n.id = c.note_id
       WHERE c.user_id = ? AND c.tag = ? AND c.counted = 1
       ORDER BY c.created_at DESC, c.id DESC LIMIT ?`,
    )
    .bind(userId, tag, limit)
    .all<EsCorrectionRow & { note_exists: number }>();
  return rows.results ?? [];
}
