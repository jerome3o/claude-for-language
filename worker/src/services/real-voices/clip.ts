/**
 * 🎧 Real voices clips (docs/REAL_VOICES.md "Clips"): a moment of an MP3 source as a small,
 * standalone MP3 — the whole frames covering [from, to) (+ one frame before for the bit reservoir),
 * cut from the R2 copy with one range read. The frame table rows (real_audio_frames) give the
 * exact byte of any frame, so a clip is exact to a frame (≈ 26 ms) and plays from its first byte;
 * `X-Clip-From-Ms` says where in the source that is.
 */
import type { Env } from '../../types';
import { applyStoredFileHeaders } from '../stored-file-headers';
import { clipFrames, decodeOffsets, FRAMES_PER_CHUNK } from './build';
import type { SourceRow } from './store';
import { cutWebm, NotWebmError, parseWebm } from './webm';

/** Longest clip served (context expands to a few segments; a whole episode is the source's job). */
export const MAX_CLIP_MS = 5 * 60_000;

export class ClipError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409) {
    super(message);
  }
}

/** The byte range [start, end) and the time its first frame starts. */
export async function clipBytes(db: D1Database, src: SourceRow, fromMs: number, toMs: number): Promise<{ start: number; end: number; from_ms: number; to_ms: number }> {
  if (src.playable !== 'clip' || !src.frame_ms || !src.frame_count || !src.audio_key) throw new ClipError("This source can't be cut into clips", 409);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) throw new ClipError('from and to must be times, from before to', 400);
  if (toMs - fromMs > MAX_CLIP_MS) throw new ClipError('A clip is at most 5 minutes', 400);
  const { first, end } = clipFrames(src.frame_ms, src.frame_count, Math.max(0, fromMs), toMs);
  const c1 = Math.floor(first / FRAMES_PER_CHUNK);
  const c2 = Math.floor(end / FRAMES_PER_CHUNK);
  const rows = await db
    .prepare('SELECT chunk, offsets FROM real_audio_frames WHERE src = ? AND chunk IN (?, ?)')
    .bind(src.rid, c1, c2)
    .all<{ chunk: number; offsets: string }>();
  const chunks = new Map((rows.results ?? []).map((r) => [r.chunk, decodeOffsets(r.offsets)]));
  const at = (k: number): number | undefined => chunks.get(Math.floor(k / FRAMES_PER_CHUNK))?.[k % FRAMES_PER_CHUNK];
  const start = at(first);
  const stop = at(end);
  if (start === undefined || stop === undefined || stop <= start) throw new ClipError('The clip is outside the audio', 404);
  return { start, end: stop, from_ms: Math.round(first * src.frame_ms), to_ms: Math.round(end * src.frame_ms) };
}

function checkWindow(src: SourceRow, fromMs: number, toMs: number) {
  if (src.playable !== 'clip' || !src.audio_key) throw new ClipError("This source can't be cut into clips", 409);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) throw new ClipError('from and to must be times, from before to', 400);
  if (toMs - fromMs > MAX_CLIP_MS) throw new ClipError('A clip is at most 5 minutes', 400);
}

function clipHeaders(length: number, fromMs: number, toMs: number, contentType: string): Headers {
  const headers = new Headers({
    'Content-Length': String(length),
    'Cache-Control': 'private, max-age=604800',
    'X-Clip-From-Ms': String(fromMs),
    'X-Clip-To-Ms': String(toMs),
    'Access-Control-Expose-Headers': 'X-Clip-From-Ms, X-Clip-To-Ms',
  });
  applyStoredFileHeaders(headers, { contentType });
  return headers;
}

/**
 * A WebM / Opus source (a lesson piece, ≤ 5 min ≈ 1–2 MB): the whole file is read and the blocks
 * in [from, to) rebuilt into a standalone WebM starting at 0 (no frame table: blocks carry times).
 */
async function webmClipResponse(env: Pick<Env, 'AUDIO_BUCKET'>, src: SourceRow, fromMs: number, toMs: number): Promise<Response> {
  checkWindow(src, fromMs, toMs);
  const obj = await env.AUDIO_BUCKET.get(src.audio_key!);
  if (!obj) throw new ClipError('The audio file is gone', 404);
  let cut: ReturnType<typeof cutWebm>;
  try {
    cut = cutWebm(parseWebm(new Uint8Array(await obj.arrayBuffer())), Math.max(0, fromMs), toMs);
  } catch (err) {
    if (err instanceof NotWebmError) throw new ClipError("This source can't be cut into clips", 409);
    throw err;
  }
  if (!cut) throw new ClipError('The clip is outside the audio', 404);
  return new Response(cut.bytes, { status: 200, headers: clipHeaders(cut.bytes.byteLength, cut.from_ms, cut.to_ms, 'audio/webm') });
}

/** The clip as an HTTP response (audio/mpeg, or audio/webm for a WebM source). */
export async function clipResponse(env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>, src: SourceRow, fromMs: number, toMs: number): Promise<Response> {
  if (!src.frame_ms && (/webm/i.test(src.audio_mime ?? '') || /\.webm$/i.test(src.audio_key ?? ''))) return webmClipResponse(env, src, fromMs, toMs);
  const r = await clipBytes(env.DB, src, fromMs, toMs);
  const obj = await env.AUDIO_BUCKET.get(src.audio_key!, { range: { offset: r.start, length: r.end - r.start } });
  if (!obj) throw new ClipError('The audio file is gone', 404);
  return new Response(obj.body, { status: 200, headers: clipHeaders(r.end - r.start, r.from_ms, r.to_ms, 'audio/mpeg') });
}
