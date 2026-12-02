/**
 * 🎧 Real voices (docs/REAL_VOICES.md): writing a source's index to D1 and reading it back.
 *
 * Tables (migration 0162): real_audio_sources (one row per source, `rid`), real_audio_segments
 * (src, idx), real_audio_terms (the inverted index: term → src, idx, char_start), real_audio_frames
 * (an MP3's frame table in chunks). Sources are shared; who may hear one is decided per query.
 */
import type { RealVoiceKind, RealVoicePlayable, RealVoiceSegment } from '@shared/real-voices';
import type { SegmentDictionary } from '@shared/chinese/segment';
import { encodeOffsets, FRAMES_PER_CHUNK, TERM_RE, termsForText } from './build';
import { SHARED_ACCESS, SHARED_ADDED_AT } from './access';

/** Bump to re-index every source (the hourly backfill picks up older versions by itself). */
export const REAL_VOICES_INDEX_VERSION = 1;

/**
 * One kind's own index version, when it is ahead of REAL_VOICES_INDEX_VERSION (bump only that kind: the
 * hourly backfill re-indexes those sources and nothing else).
 * - call 2 (Dec 2026): a lesson's lines carry their English (filled in at indexing when the transcriber gave
 *   none — Soniox gives none — and written back to call_transcript_segments).
 */
export const REAL_VOICES_KIND_VERSION: Record<string, number> = { call: 2 };

/** The index version a source of this kind is written at / must have. */
export function indexVersionFor(kind: string): number {
  return Math.max(REAL_VOICES_INDEX_VERSION, REAL_VOICES_KIND_VERSION[kind] ?? 0);
}

/**
 * The automatic backfill's guard (docs/REAL_VOICES.md "Backfill"): leave out a source the cron queued
 * after `triedAfter` (epoch ms) or already queued `maxAttempts` times at this index version. The admin
 * backfill passes none (it forces).
 */
export interface BackfillGuard {
  triedAfter: number;
  maxAttempts: number;
}

/**
 * `AND NOT EXISTS (…)` over real_voices_backfill_tries for a source ref expression, with its binds
 * (index version, triedAfter, maxAttempts) — '' and [] without a guard.
 */
export function backfillGuardSql(refExpr: string, version: number, guard?: BackfillGuard): { sql: string; binds: number[] } {
  if (!guard) return { sql: '', binds: [] };
  return {
    sql: ` AND NOT EXISTS (SELECT 1 FROM real_voices_backfill_tries b WHERE b.ref = ${refExpr} AND b.index_version = ? AND (b.last_tried_at > ? OR b.attempts >= ?))`,
    binds: [version, guard.triedAfter, guard.maxAttempts],
  };
}

export interface SourceRow {
  rid: number;
  ref: string;
  kind: RealVoiceKind;
  source_id: string;
  owner_id: string | null;
  title: string;
  label: string | null;
  playable: RealVoicePlayable;
  /** `seek` sources: the API path the apps stream the file from (Range; owner-only routes). */
  media_path: string | null;
  /** The event it belongs to (a lesson piece → its call id). */
  group_id: string | null;
  audio_key: string | null;
  audio_mime: string | null;
  frame_ms: number | null;
  frame_count: number | null;
  segment_count: number;
  term_count: number;
  duration_ms: number | null;
  token_times: number;
  status: 'indexing' | 'ready' | 'failed';
  error: string | null;
  index_version: number;
  indexed_at: string | null;
  created_at: string;
}

export interface IndexSegment extends RealVoiceSegment {
  /** Per code point [start, end] ms from start_ms, -1 unknown; null = none. */
  char_times: number[] | null;
}

export interface IndexSourceInput {
  kind: RealVoiceKind;
  source_id: string;
  owner_id?: string | null;
  title: string;
  label?: string | null;
  playable: RealVoicePlayable;
  media_path?: string | null;
  group_id?: string | null;
  audio_key?: string | null;
  audio_mime?: string | null;
  duration_ms?: number | null;
  segments: IndexSegment[];
  /** Byte offset of every audio frame + the end of the audio as the last entry (MP3 only). */
  frames?: { frame_ms: number; offsets: number[] } | null;
}

export function sourceRef(kind: RealVoiceKind, id: string): string {
  return `${kind}:${id}`;
}

export function parseSourceRef(ref: string | null | undefined): { kind: RealVoiceKind; id: string } | null {
  const m = /^([a-z_]+):(.+)$/.exec(ref ?? '');
  return m ? { kind: m[1] as RealVoiceKind, id: m[2] } : null;
}

export async function getSource(db: D1Database, ref: string): Promise<SourceRow | null> {
  return db.prepare('SELECT * FROM real_audio_sources WHERE ref = ?').bind(ref).first<SourceRow>();
}

const SEGMENT_ROWS_PER_STMT = 10; // 9 columns × 10 = 90 bound values (D1: ≤ 100)
const TERM_ROWS_PER_STMT = 400; // inline literals (terms are Han characters only, numbers are integers)
const STMTS_PER_BATCH = 40;

async function runBatches(db: D1Database, stmts: D1PreparedStatement[]): Promise<void> {
  for (let k = 0; k < stmts.length; k += STMTS_PER_BATCH) await db.batch(stmts.slice(k, k + STMTS_PER_BATCH));
}

/** Delete a source's index rows (the source row stays). */
export async function clearSourceIndex(db: D1Database, rid: number): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM real_audio_terms WHERE src = ?').bind(rid),
    db.prepare('DELETE FROM real_audio_segments WHERE src = ?').bind(rid),
    db.prepare('DELETE FROM real_audio_frames WHERE src = ?').bind(rid),
  ]);
}

/** Remove a source and its index entirely. */
export async function deleteSource(db: D1Database, ref: string): Promise<boolean> {
  const row = await getSource(db, ref);
  if (!row) return false;
  await clearSourceIndex(db, row.rid);
  await db.prepare('DELETE FROM real_audio_sources WHERE rid = ?').bind(row.rid).run();
  return true;
}

/**
 * (Re)write a source's whole index: the source row (status indexing while it is written, so a
 * search never sees half an index), its segments, terms and frame table. Returns the counts.
 */
export async function writeSourceIndex(db: D1Database, input: IndexSourceInput, dict: SegmentDictionary, now = new Date()): Promise<{ rid: number; segments: number; terms: number; frames: number }> {
  const ref = sourceRef(input.kind, input.source_id);
  const tokenTimes = input.segments.some((s) => s.char_times) ? 1 : 0;
  await db
    .prepare(
      `INSERT INTO real_audio_sources (ref, kind, source_id, owner_id, title, label, playable, media_path, group_id, audio_key, audio_mime, frame_ms, frame_count, duration_ms, token_times, status, error, index_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'indexing', NULL, ?)
       ON CONFLICT(ref) DO UPDATE SET owner_id = excluded.owner_id, title = excluded.title, label = excluded.label, playable = excluded.playable, media_path = excluded.media_path, group_id = excluded.group_id,
         audio_key = excluded.audio_key, audio_mime = excluded.audio_mime, frame_ms = excluded.frame_ms, frame_count = excluded.frame_count,
         duration_ms = excluded.duration_ms, token_times = excluded.token_times, status = 'indexing', error = NULL, index_version = excluded.index_version`,
    )
    .bind(
      ref,
      input.kind,
      input.source_id,
      input.owner_id ?? null,
      input.title || '',
      input.label ?? null,
      input.playable,
      input.media_path ?? null,
      input.group_id ?? null,
      input.audio_key ?? null,
      input.audio_mime ?? null,
      input.frames ? input.frames.frame_ms : null,
      input.frames ? input.frames.offsets.length - 1 : null,
      input.duration_ms ?? null,
      tokenTimes,
      indexVersionFor(input.kind),
    )
    .run();
  const row = await getSource(db, ref);
  if (!row) throw new Error('The source row was not written');
  const rid = row.rid;
  await clearSourceIndex(db, rid);

  const stmts: D1PreparedStatement[] = [];
  for (let k = 0; k < input.segments.length; k += SEGMENT_ROWS_PER_STMT) {
    const part = input.segments.slice(k, k + SEGMENT_ROWS_PER_STMT);
    const values: unknown[] = [];
    for (const s of part) {
      values.push(rid, s.i, Math.round(s.start_ms), Math.round(s.end_ms), s.text, s.pinyin, s.english, s.speaker, s.char_times ? JSON.stringify(s.char_times) : null);
    }
    stmts.push(
      db.prepare(`INSERT INTO real_audio_segments (src, idx, start_ms, end_ms, text, pinyin, english, speaker, char_times) VALUES ${part.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`).bind(...values),
    );
  }

  let termCount = 0;
  let pending: string[] = [];
  const flushTerms = () => {
    if (!pending.length) return;
    stmts.push(db.prepare(`INSERT OR IGNORE INTO real_audio_terms (term, src, idx, char_start, word) VALUES ${pending.join(', ')}`));
    pending = [];
  };
  for (const s of input.segments) {
    for (const t of termsForText(s.text, dict)) {
      if (!TERM_RE.test(t.term)) continue;
      pending.push(`('${t.term}', ${rid}, ${Math.trunc(s.i)}, ${Math.trunc(t.char_start)}, ${t.word ? 1 : 0})`);
      termCount++;
      if (pending.length >= TERM_ROWS_PER_STMT) flushTerms();
    }
  }
  flushTerms();

  let frameCount = 0;
  if (input.frames) {
    const offs = input.frames.offsets;
    frameCount = offs.length - 1;
    for (let c = 0; c * FRAMES_PER_CHUNK < offs.length; c++) {
      // Each chunk carries one extra entry (the next chunk's first offset) so a clip's end is always in one chunk.
      const part = offs.slice(c * FRAMES_PER_CHUNK, (c + 1) * FRAMES_PER_CHUNK + 1);
      stmts.push(db.prepare('INSERT INTO real_audio_frames (src, chunk, offsets) VALUES (?, ?, ?)').bind(rid, c, encodeOffsets(part)));
    }
  }
  try {
    await runBatches(db, stmts);
  } catch (err) {
    await db.prepare("UPDATE real_audio_sources SET status = 'failed', error = ? WHERE rid = ?").bind(String((err as Error)?.message ?? err).slice(0, 500), rid).run();
    throw err;
  }
  await db
    .prepare("UPDATE real_audio_sources SET status = 'ready', segment_count = ?, term_count = ?, indexed_at = ? WHERE rid = ?")
    .bind(input.segments.length, termCount, now.toISOString(), rid)
    .run();
  return { rid, segments: input.segments.length, terms: termCount, frames: frameCount };
}

/**
 * Who may hear a source (SQL over `src` = a real_audio_sources alias and `?uid` bound by the caller):
 * a shared source by its kind's clause (access.ts — a podcast episode / Watch video on my list), or
 * a source I own (`owner_id`).
 */
export function accessSql(src: string, uidParam: string): string {
  const shared = Object.entries(SHARED_ACCESS).map(([kind, clause]) => `(${src}.kind = '${kind}' AND ${clause(src, uidParam)})`);
  return `(${[...shared, `(${src}.owner_id = ${uidParam})`].join(' OR ')})`;
}

/** When I added the source (for "newest first"). */
export function addedAtSql(src: string, uidParam: string): string {
  const shared = Object.entries(SHARED_ADDED_AT).map(([kind, q]) => `CASE WHEN ${src}.kind = '${kind}' THEN ${q(src, uidParam)} END`);
  return `COALESCE(${[...shared, `${src}.created_at`].join(', ')})`;
}

/** The source, when this user may hear it and it is indexed. */
export async function sourceForUser(db: D1Database, userId: string, ref: string): Promise<SourceRow | null> {
  return db
    .prepare(`SELECT s.* FROM real_audio_sources s WHERE s.ref = ?1 AND s.status = 'ready' AND ${accessSql('s', '?2')}`)
    .bind(ref, userId)
    .first<SourceRow>();
}

/** Segments [fromI, toI] of a source. */
export async function sourceSegments(db: D1Database, rid: number, fromI: number, toI: number): Promise<RealVoiceSegment[]> {
  const rows = await db
    .prepare('SELECT idx, start_ms, end_ms, text, pinyin, english, speaker FROM real_audio_segments WHERE src = ? AND idx BETWEEN ? AND ? ORDER BY idx')
    .bind(rid, fromI, toI)
    .all<{ idx: number; start_ms: number; end_ms: number; text: string; pinyin: string | null; english: string | null; speaker: string | null }>();
  return (rows.results ?? []).map((r) => ({ i: r.idx, start_ms: r.start_ms, end_ms: r.end_ms, text: r.text, pinyin: r.pinyin, english: r.english, speaker: r.speaker }));
}
