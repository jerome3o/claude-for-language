/**
 * 🎧 Real voices (docs/REAL_VOICES.md "Indexing"): building a source's index on audio-lesson-queue
 * (`{ kind: 'real_voices_index', sourceKind, sourceId }`) when a podcast episode / Watch video
 * becomes ready, and the admin backfill of everything ready before.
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
import { indexMp3, NotMp3Error } from '../transcript-timing/mp3-index';
import { trackServer } from '../analytics/server-events';
import { charTimesForSegments, unpackTokenTimes } from './build';
import { REAL_VOICES_INDEX_VERSION, deleteSource, sourceRef, writeSourceIndex, type IndexSegment, type IndexSourceInput } from './store';

export type RealVoicesSourceKind = 'podcast' | 'video';

export interface RealVoicesIndexMessage {
  kind: 'real_voices_index';
  sourceKind: RealVoicesSourceKind;
  sourceId: string;
}

export function isRealVoicesIndexMessage(body: unknown): body is RealVoicesIndexMessage {
  const b = body as Partial<RealVoicesIndexMessage> | null;
  return !!b && b.kind === 'real_voices_index' && (b.sourceKind === 'podcast' || b.sourceKind === 'video') && typeof b.sourceId === 'string';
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

/** What a podcast episode / Watch video indexes as (null: not ready / gone). */
export async function indexInputFor(env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>, kind: RealVoicesSourceKind, id: string): Promise<IndexSourceInput | null> {
  if (kind === 'podcast') {
    const ep = await getEpisode(env.DB, id);
    if (!ep || ep.status !== 'ready') return null;
    const segs = parseSegments(ep.segments_json);
    const charTimes = charTimesForSegments(segs, unpackTokenTimes(ep.token_times_json));
    const frames = ep.audio_key && isMp3(ep.audio_mime, ep.audio_key) ? await frameTable(env, ep.audio_key) : null;
    const segments: IndexSegment[] = segs.map((s, k) => ({ i: s.i, start_ms: s.start_ms, end_ms: s.end_ms, text: s.text, pinyin: s.pinyin, english: s.english, speaker: s.speaker, char_times: charTimes[k] }));
    return {
      kind,
      source_id: id,
      title: ep.title,
      label: ep.podcast_title,
      playable: frames ? 'clip' : 'none',
      audio_key: ep.audio_key,
      audio_mime: ep.audio_mime,
      duration_ms: ep.duration_ms,
      segments,
      frames,
    };
  }
  const v = await getVideo(env.DB, id);
  if (!v || v.status !== 'ready') return null;
  const lines = parseLines(v.lines_json);
  return {
    kind,
    source_id: id,
    title: v.title,
    label: v.channel,
    playable: 'youtube',
    duration_ms: v.duration_ms,
    segments: lines.map((l) => ({ i: l.i, start_ms: l.start_ms, end_ms: l.end_ms, text: l.zh, pinyin: l.pinyin, english: l.english, speaker: l.speaker, char_times: null })),
    frames: null,
  };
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

export interface BackfillPlan {
  podcasts: string[];
  videos: string[];
}

/** Ready podcast episodes / Watch videos with no index of the current version (oldest first). */
export async function backfillTargets(db: D1Database, limit: number): Promise<BackfillPlan> {
  const podcasts = await db
    .prepare(
      `SELECT e.id FROM podcast_episodes e
        LEFT JOIN real_audio_sources s ON s.ref = 'podcast:' || e.id
        WHERE e.status = 'ready' AND (s.rid IS NULL OR s.status != 'ready' OR s.index_version < ?)
        ORDER BY e.finished_at LIMIT ?`,
    )
    .bind(REAL_VOICES_INDEX_VERSION, limit)
    .all<{ id: string }>();
  const videos = await db
    .prepare(
      `SELECT v.id FROM watch_videos v
        LEFT JOIN real_audio_sources s ON s.ref = 'video:' || v.id
        WHERE v.status = 'ready' AND (s.rid IS NULL OR s.status != 'ready' OR s.index_version < ?)
        ORDER BY v.finished_at LIMIT ?`,
    )
    .bind(REAL_VOICES_INDEX_VERSION, limit)
    .all<{ id: string }>();
  return { podcasts: (podcasts.results ?? []).map((r) => r.id), videos: (videos.results ?? []).map((r) => r.id) };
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
