/**
 * 🎧 Real voices (docs/REAL_VOICES.md "Indexing"): building a source's index on audio-lesson-queue
 * (`{ kind: 'real_voices_index', sourceKind, sourceId }`) when a podcast episode / Watch video
 * becomes ready, the hourly backfill of everything ready before (or indexed at an older version), and the
 * admin backfill that forces it.
 *
 * A podcast episode: its segments (+ Soniox's token times when kept — exact word times, else
 * interpolated) and, for an MP3 copy, the frame table (the R2 copy walked once, streaming), so any
 * clip is one indexed read + one R2 range read. A Watch video: its lines (word times interpolated;
 * played through YouTube's embed, never cut).
 */
import type { Env } from '../../types';
import { segmentDictionary } from '../segmenter';
import { parseSegments, getEpisode } from '../podcasts/store';
import { getVideo, parseLines } from '../watch/store';
import { getUserAudio, parseSegments as parseUserAudioSegments } from '../user-audio';
import { getPiece, type PieceRow } from '../calls/recording';
import { getCall } from '../calls/store';
import { conversationIndexInput, pendingConversationSources } from '../conversation-kept-audio';
import { indexMp3, NotMp3Error } from '../transcript-timing/mp3-index';
import { anthropicSegmentTranslate, fakeSegmentTranslate, SEGMENT_SYSTEM, TRANSLATE_BATCH, type SegmentTranslate } from '../podcasts/translate';
import { trackServer } from '../analytics/server-events';
import { charTimesForSegments, unpackTokenTimes } from './build';
import {
  backfillGuardSql,
  indexVersionFor,
  deleteSource,
  sourceRef,
  writeSourceIndex,
  type BackfillGuard,
  type IndexSegment,
  type IndexSourceInput,
} from './store';

/** What indexing reads: D1, R2, and (a lesson's English) the translator's key / the E2E stand-in. */
export type IndexEnv = Pick<Env, 'DB' | 'AUDIO_BUCKET'> & Partial<Pick<Env, 'ANTHROPIC_API_KEY' | 'E2E_TEST_MODE'>>;

/** A source kind with an adapter in SOURCE_ADAPTERS ('podcast', 'video', 'upload', …). */
export type RealVoicesSourceKind = string;

export interface RealVoicesIndexMessage {
  kind: 'real_voices_index';
  sourceKind: RealVoicesSourceKind;
  sourceId: string;
}

export function isRealVoicesIndexMessage(body: unknown): body is RealVoicesIndexMessage {
  const b = body as Partial<RealVoicesIndexMessage> | null;
  return !!b && b.kind === 'real_voices_index' && typeof b.sourceKind === 'string' && !!SOURCE_ADAPTERS[b.sourceKind] && typeof b.sourceId === 'string';
}

export async function enqueueRealVoicesIndex(env: Pick<Env, 'AUDIO_LESSON_QUEUE'>, sourceKind: RealVoicesSourceKind, sourceId: string, delaySeconds = 0): Promise<void> {
  const msg: RealVoicesIndexMessage = { kind: 'real_voices_index', sourceKind, sourceId };
  await env.AUDIO_LESSON_QUEUE.send(msg as never, delaySeconds > 0 ? { delaySeconds } : undefined);
}

function isMp3(mime: string | null | undefined, key: string | null | undefined): boolean {
  return /mpeg|mp3/i.test(mime ?? '') || /\.mp3$/i.test(key ?? '');
}

/** The frame table of an MP3 in R2 (null when the object is missing or not an MP3). */
async function frameTable(env: Pick<Env, 'AUDIO_BUCKET'>, key: string): Promise<{ frame_ms: number; offsets: number[] } | null> {
  const obj = await env.AUDIO_BUCKET.get(key);
  if (!obj) return null;
  try {
    const ix = await indexMp3(obj.body);
    if (!ix.offsets.length) return null;
    return { frame_ms: ix.frameMs, offsets: [...ix.offsets, ix.audioEnd] };
  } catch (err) {
    if (err instanceof NotMp3Error) return null;
    throw err;
  }
}

/** The segments of a transcript with their per-character times. */
function withCharTimes(segs: Array<{ i: number; start_ms: number; end_ms: number; text: string; pinyin: string | null; english: string | null; speaker: string | null }>, tokenTimesJson: string | null | undefined): IndexSegment[] {
  const charTimes = charTimesForSegments(segs, unpackTokenTimes(tokenTimesJson));
  return segs.map((s, k) => ({ i: s.i, start_ms: s.start_ms, end_ms: s.end_ms, text: s.text, pinyin: s.pinyin, english: s.english, speaker: s.speaker, char_times: charTimes[k] }));
}

/**
 * One kind of Real voices source (docs/REAL_VOICES.md "Adding a source"): how to read one source
 * for the index, and which ready ones still need indexing (the backfill). Who may hear it is
 * `owner_id` (owner-only sources) or a clause in access.ts (shared ones).
 */
export interface RealVoiceSourceAdapter {
  /** The source as the index stores it; null = gone / not ready (a stale index is dropped). */
  load(env: IndexEnv, id: string): Promise<IndexSourceInput | null>;
  /** Ready sources with no index of `version` (oldest first); `guard` = the hourly backfill's (store.ts). */
  pending(db: D1Database, version: number, limit: number, guard?: BackfillGuard): Promise<string[]>;
}

/** `SELECT id` of a table's ready rows with no current index of `kind`. */
function pendingSql(table: string, kind: string): RealVoiceSourceAdapter['pending'] {
  return async (db, version, limit, guard) => {
    const g = backfillGuardSql(`'${kind}:' || t.id`, version, guard);
    const rows = await db
      .prepare(
        `SELECT t.id FROM ${table} t
          LEFT JOIN real_audio_sources s ON s.ref = '${kind}:' || t.id
          WHERE t.status = 'ready' AND (s.rid IS NULL OR s.status != 'ready' OR s.index_version < ?)${g.sql}
          ORDER BY t.finished_at LIMIT ?`,
      )
      .bind(version, ...g.binds, limit)
      .all<{ id: string }>();
    return (rows.results ?? []).map((r) => r.id);
  };
}

export const SOURCE_ADAPTERS: Record<string, RealVoiceSourceAdapter> = {
  // 🎙 A podcast episode: shared; an MP3 copy is cut into clips (anything else: text + Open › only).
  podcast: {
    async load(env, id) {
      const ep = await getEpisode(env.DB, id);
      if (!ep || ep.status !== 'ready') return null;
      const frames = ep.audio_key && isMp3(ep.audio_mime, ep.audio_key) ? await frameTable(env, ep.audio_key) : null;
      return {
        kind: 'podcast',
        source_id: id,
        title: ep.title,
        label: ep.podcast_title,
        playable: frames ? 'clip' : 'none',
        audio_key: ep.audio_key,
        audio_mime: ep.audio_mime,
        duration_ms: ep.duration_ms,
        segments: withCharTimes(parseSegments(ep.segments_json), ep.token_times_json),
        frames,
      };
    },
    pending: pendingSql('podcast_episodes', 'podcast'),
  },
  // 📺 A Watch video: shared; lines only, played through YouTube's embed (never cut).
  video: {
    async load(env, id) {
      const v = await getVideo(env.DB, id);
      if (!v || v.status !== 'ready') return null;
      return {
        kind: 'video',
        source_id: id,
        title: v.title,
        label: v.channel,
        playable: 'youtube',
        duration_ms: v.duration_ms,
        segments: parseLines(v.lines_json).map((l) => ({ i: l.i, start_ms: l.start_ms, end_ms: l.end_ms, text: l.zh, pinyin: l.pinyin, english: l.english, speaker: l.speaker, char_times: null })),
        frames: null,
      };
    },
    pending: pendingSql('watch_videos', 'video'),
  },
  // 🎧 My audio: its owner only; an MP3 is cut into clips, any other format played by seeking the streamed file.
  // A 📺 video file (docs/WATCH.md "Video files") is heard through its audio track when the device pulled one out
  // (`/api/user-audio-media` serves the track); its "Open ›" is the Watch player (sourcePath: an id `uv_…`).
  upload: {
    async load(env, id) {
      const ua = await getUserAudio(env.DB, id);
      if (!ua || ua.status !== 'ready') return null;
      const audioKey = ua.track_key ?? ua.audio_key;
      const audioMime = ua.track_key ? ua.track_mime ?? 'audio/mp4' : ua.mime;
      const frames = isMp3(audioMime, audioKey) ? await frameTable(env, audioKey) : null;
      return {
        kind: 'upload',
        source_id: id,
        owner_id: ua.user_id,
        title: ua.title,
        label: ua.label,
        playable: frames ? 'clip' : 'seek',
        media_path: frames ? null : `/api/user-audio-media/${encodeURIComponent(id)}`,
        audio_key: audioKey,
        audio_mime: audioMime,
        duration_ms: ua.duration_ms,
        segments: withCharTimes(parseUserAudioSegments(ua.segments_json), ua.token_times_json),
        frames,
      };
    },
    pending: pendingSql('user_audio', 'upload'),
  },
  // 💬 A conversation kept with "🎙 Keep the audio" (docs/CONVERSATION_HELPER.md): its owner only, played by
  // seeking the kept recording (webm / ogg / m4a / wav — never cut); the kept transcript's timed lines.
  conversation: {
    load: (env, id) => conversationIndexInput(env.DB, id),
    pending: pendingConversationSources,
  },
};

/** A call transcript segment row (epoch ms on the server clock). */
export interface CallSegmentRow {
  /** The row's id (to write a translation back); absent in older callers / tests. */
  id?: string;
  start_ms: number;
  end_ms: number;
  text: string;
  pinyin: string | null;
  translation: string | null;
}

/**
 * A lesson piece's segments in the piece's own time: the transcript stores epoch ms (piece start +
 * offset), the recording starts at 0 — so a moment is `start_ms − piece.started_at` into the file.
 */
export function pieceSegments(piece: Pick<PieceRow, 'started_at'>, rows: CallSegmentRow[], speaker: string | null): IndexSegment[] {
  return rows
    .filter((r) => (r.text ?? '').trim() !== '')
    .map((r, i) => {
      const start = Math.max(0, Math.round(r.start_ms - piece.started_at));
      const end = Math.max(start, Math.round(r.end_ms - piece.started_at));
      return { i, start_ms: start, end_ms: end, text: r.text.trim(), pinyin: r.pinyin, english: r.translation, speaker, char_times: null };
    });
}

const HAN = /[㐀-鿿]/;

/** The translator's brief for a lesson piece (the podcast one, about one speaker of a recorded lesson). */
export const LESSON_SEGMENT_SYSTEM = SEGMENT_SYSTEM.replace(
  'the transcript of a Chinese podcast',
  'the transcript of ONE speaker in a recorded Chinese lesson (a tutor or a learner on a video call; Chinese mixed with English)',
);

/** The translator the index job uses: E2E_TEST_MODE's stand-in first, else Claude, else none. */
export function lessonTranslator(env: Partial<Pick<Env, 'ANTHROPIC_API_KEY' | 'E2E_TEST_MODE'>>): SegmentTranslate | null {
  if (env.E2E_TEST_MODE === 'true') return fakeSegmentTranslate();
  return env.ANTHROPIC_API_KEY ? anthropicSegmentTranslate(env.ANTHROPIC_API_KEY, { system: LESSON_SEGMENT_SYSTEM }) : null;
}

/**
 * 🎓 The English of a lesson piece's lines (docs/REAL_VOICES.md "Lessons"): the transcriber may give none
 * (Soniox gives no translation), so every line with Chinese and no English is translated — the podcasts'
 * translator, TRANSLATE_BATCH lines a call — and written back to call_transcript_segments (the call review
 * page shows it too). Returns the rows with their English; a failed call leaves those lines without English
 * (the index is still written; the next re-index tries again).
 */
export async function fillCallTranslations(
  db: D1Database,
  rows: CallSegmentRow[],
  translate: SegmentTranslate | null,
  context: { speaker: string; date: string | null },
): Promise<CallSegmentRow[]> {
  const out = rows.map((r) => ({ ...r }));
  const todo = out.map((r, i) => ({ r, i })).filter(({ r }) => !(r.translation ?? '').trim() && HAN.test(r.text ?? ''));
  if (!translate || !todo.length) return out;
  for (let k = 0; k < todo.length; k += TRANSLATE_BATCH) {
    const batch = todo.slice(k, k + TRANSLATE_BATCH);
    const first = batch[0].i;
    try {
      const res = await translate({
        segments: batch.map(({ r, i }) => ({ i, text: r.text.trim(), speaker: null })),
        before: out.slice(Math.max(0, first - 3), first).map((r) => r.text),
        podcastTitle: null,
        episodeTitle: '',
        label: `A recorded Chinese lesson — ${context.speaker} speaking${context.date ? `, ${context.date}` : ''}`,
      });
      const writes: D1PreparedStatement[] = [];
      for (const it of res.items) {
        const row = out[it.i];
        if (!row) continue;
        row.translation = it.english;
        if (row.id) writes.push(db.prepare('UPDATE call_transcript_segments SET translation = ? WHERE id = ?').bind(it.english, row.id));
      }
      if (writes.length) await db.batch(writes);
    } catch (err) {
      console.warn('[real-voices] lesson lines not translated:', batch.length, String(err).slice(0, 160));
    }
  }
  return out;
}

/** "3 Oct" — a lesson's label (its date; safe on a card's question side). */
export function lessonDateLabel(epochMs: number | null | undefined): string | null {
  if (!epochMs || !Number.isFinite(epochMs)) return null;
  return new Date(epochMs).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function isWebm(mime: string | null | undefined, key: string | null | undefined): boolean {
  return /webm/i.test(mime ?? '') || /\.webm$/i.test(key ?? '');
}

// 🎓 A recorded lesson: one source per piece (one person's own microphone, ≤ 5 min), heard by the
// call's members only (access.ts). WebM / Opus is cut into standalone clips (webm.ts); an MP3 by its
// frame table; anything else (Safari's mp4) is played by seeking the piece through /api/audio.
SOURCE_ADAPTERS.call = {
  async load(env, id) {
    const piece = await getPiece(env.DB, id);
    if (!piece || piece.status !== 'done' || !piece.audio_key) return null;
    const call = await getCall(env.DB, piece.call_id);
    if (!call) return null;
    const who = await env.DB.prepare('SELECT name FROM users WHERE id = ?').bind(piece.user_id).first<{ name: string | null }>();
    const name = (who?.name ?? '').trim().split(/\s+/)[0] || 'Someone';
    const read = await env.DB
      .prepare('SELECT id, start_ms, end_ms, text, pinyin, translation FROM call_transcript_segments WHERE piece_id = ? ORDER BY start_ms')
      .bind(id)
      .all<CallSegmentRow>();
    const label = lessonDateLabel(piece.started_at || call.started_at);
    const rows = { results: await fillCallTranslations(env.DB, read.results ?? [], lessonTranslator(env), { speaker: name, date: label }) };
    const mime = piece.mime_type;
    const frames = isMp3(mime, piece.audio_key) ? await frameTable(env, piece.audio_key) : null;
    const cut = isWebm(mime, piece.audio_key) || !!frames;
    return {
      kind: 'call',
      source_id: id,
      group_id: piece.call_id,
      title: `${name} in your lesson`,
      label,
      playable: cut ? 'clip' : 'seek',
      media_path: cut ? null : `/api/audio/${piece.audio_key}`,
      audio_key: piece.audio_key,
      audio_mime: mime,
      duration_ms: piece.duration_ms,
      segments: pieceSegments(piece, rows.results ?? [], name),
      frames,
    };
  },
  async pending(db, version, limit, guard) {
    const g = backfillGuardSql("'call:' || p.id", version, guard);
    const rows = await db
      .prepare(
        `SELECT p.id FROM call_recording_pieces p
          LEFT JOIN real_audio_sources s ON s.ref = 'call:' || p.id
          WHERE p.status = 'done' AND p.audio_key IS NOT NULL AND (s.rid IS NULL OR s.status != 'ready' OR s.index_version < ?)${g.sql}
          ORDER BY p.started_at LIMIT ?`,
      )
      .bind(version, ...g.binds, limit)
      .all<{ id: string }>();
    return (rows.results ?? []).map((r) => r.id);
  },
};

/** What a source indexes as (null: not ready / gone / no such kind). */
export async function indexInputFor(env: IndexEnv, kind: RealVoicesSourceKind, id: string): Promise<IndexSourceInput | null> {
  return SOURCE_ADAPTERS[kind]?.load(env, id) ?? null;
}

export type IndexOutcome = { status: 'indexed'; segments: number; terms: number; frames: number; ms: number } | { status: 'skipped'; reason: string };

/** Build (or rebuild) one source's index. Throws on a D1 / R2 failure (the queue retries). */
export async function runRealVoicesIndex(env: Pick<Env, 'DB' | 'AUDIO_BUCKET'> & Partial<Env>, kind: RealVoicesSourceKind, id: string): Promise<IndexOutcome> {
  const started = Date.now();
  const input = await indexInputFor(env, kind, id);
  if (!input) {
    // Gone or no longer ready: drop a stale index.
    await deleteSource(env.DB, sourceRef(kind, id));
    return { status: 'skipped', reason: 'not ready' };
  }
  if (!input.segments.length) return { status: 'skipped', reason: 'no segments' };
  const out = await writeSourceIndex(env.DB, input, segmentDictionary());
  const ms = Date.now() - started;
  void trackServer('server.real_voices_indexed', { kind, segments: out.segments, terms: out.terms, clip: out.frames > 0, ms }, { env: env as Env });
  return { status: 'indexed', segments: out.segments, terms: out.terms, frames: out.frames, ms };
}

/** Per kind: ready sources with no index of the current version (oldest first). */
export type BackfillPlan = Record<string, string[]>;

export async function backfillTargets(db: D1Database, limit: number, guard?: BackfillGuard): Promise<BackfillPlan> {
  const out: BackfillPlan = {};
  for (const [kind, adapter] of Object.entries(SOURCE_ADAPTERS)) out[kind] = await adapter.pending(db, indexVersionFor(kind), limit, guard);
  return out;
}

// ------------------------------------------------------------------ the hourly backfill

/** The hourly run (":37", the homework e-mail / audio keep-alive slot) that keeps the index complete by itself. */
export const REAL_VOICES_BACKFILL_CRON = '37 * * * *';
/** Sources queued per run, across kinds. */
export const AUTO_BACKFILL_PER_RUN = 25;
/** A source the cron queued is not queued again for this long (it indexes in minutes when it can). */
export const AUTO_BACKFILL_RETRY_GAP_MS = 6 * 60 * 60 * 1000;
/** After this many tries at one index version a source is left to the admin backfill. */
export const AUTO_BACKFILL_MAX_ATTEMPTS = 5;

/**
 * Up to `max` sources from a plan, taken round-robin across kinds (oldest first within a kind), so
 * a long podcast backlog never starves Watch videos or lessons.
 */
export function pickBackfill(plan: BackfillPlan, max: number): Array<{ kind: RealVoicesSourceKind; id: string }> {
  const out: Array<{ kind: RealVoicesSourceKind; id: string }> = [];
  const lists = Object.entries(plan).filter(([, ids]) => ids.length);
  for (let round = 0; out.length < max; round++) {
    let took = false;
    for (const [kind, ids] of lists) {
      if (round < ids.length && out.length < max) {
        out.push({ kind, id: ids[round] });
        took = true;
      }
    }
    if (!took) break;
  }
  return out;
}

export interface AutoBackfillResult {
  queued: number;
  by_kind: Record<string, number>;
}

/**
 * The hourly backfill (docs/REAL_VOICES.md "Backfill"): queue up to AUTO_BACKFILL_PER_RUN ready sources
 * with no index of the current version on the live path's queue message, leaving out those queued in
 * the last 6 h or tried AUTO_BACKFILL_MAX_ATTEMPTS times. Nothing pending = one plain SELECT per kind
 * and an empty plan. Each queued source gets a try recorded (real_voices_backfill_tries).
 */
export async function runRealVoicesBackfillCron(env: Pick<Env, 'DB' | 'AUDIO_LESSON_QUEUE'>, now = Date.now(), perRun = AUTO_BACKFILL_PER_RUN): Promise<AutoBackfillResult> {
  const guard: BackfillGuard = { triedAfter: now - AUTO_BACKFILL_RETRY_GAP_MS, maxAttempts: AUTO_BACKFILL_MAX_ATTEMPTS };
  const picks = pickBackfill(await backfillTargets(env.DB, perRun, guard), perRun);
  const by_kind: Record<string, number> = {};
  if (!picks.length) return { queued: 0, by_kind };
  const messages = picks.map(({ kind, id }): { body: RealVoicesIndexMessage } => ({ body: { kind: 'real_voices_index', sourceKind: kind, sourceId: id } }));
  await env.AUDIO_LESSON_QUEUE.sendBatch(messages as never);
  await env.DB.batch(
    picks.map(({ kind, id }) =>
      env.DB
        .prepare(
          `INSERT INTO real_voices_backfill_tries (ref, index_version, attempts, last_tried_at) VALUES (?, ?, 1, ?)
           ON CONFLICT(ref) DO UPDATE SET attempts = CASE WHEN index_version = excluded.index_version THEN attempts + 1 ELSE 1 END,
             index_version = excluded.index_version, last_tried_at = excluded.last_tried_at`,
        )
        .bind(sourceRef(kind, id), indexVersionFor(kind), now),
    ),
  );
  for (const { kind } of picks) by_kind[kind] = (by_kind[kind] ?? 0) + 1;
  return { queued: picks.length, by_kind };
}

/** The index's size overall (the admin backfill reports it). */
export async function indexStats(db: D1Database): Promise<{ sources: number; ready: number; failed: number; segments: number; terms: number; by_kind: Record<string, number> }> {
  const rows = await db
    .prepare('SELECT kind, status, COUNT(*) AS n, SUM(segment_count) AS segs, SUM(term_count) AS terms FROM real_audio_sources GROUP BY kind, status')
    .all<{ kind: string; status: string; n: number; segs: number | null; terms: number | null }>();
  const out = { sources: 0, ready: 0, failed: 0, segments: 0, terms: 0, by_kind: {} as Record<string, number> };
  for (const r of rows.results ?? []) {
    out.sources += r.n;
    if (r.status === 'ready') {
      out.ready += r.n;
      out.segments += r.segs ?? 0;
      out.terms += r.terms ?? 0;
      out.by_kind[r.kind] = (out.by_kind[r.kind] ?? 0) + r.n;
    }
    if (r.status === 'failed') out.failed += r.n;
  }
  return out;
}
