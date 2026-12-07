/**
 * 🎧 Real voices — "My audio" (docs/REAL_VOICES.md "My audio"): a learner's own audio files.
 *
 * Upload: an R2 multipart upload driven by the app, one 8 MiB part per request
 * (`PUT /api/my-audio/:id/parts/:n`), resumable — the parts that arrived are rows in
 * user_audio_parts, so after a lost connection the app sends only the missing ones, then
 * `POST …/complete`. Kept privately in R2 `user-audio/<user>/<id>.<ext>` (person-made, never
 * collected, served only to the owner).
 *
 * Transcription: the podcast pipeline's pieces, not a fork (services/podcasts): Soniox async on a
 * signed link (`/api/user-audio-source/:id`, the podcasts' HMAC), the same token → segment rules,
 * automatic pinyin, the same translator, checkpointed on the row and resumable on
 * audio-lesson-queue (`{ kind: 'user_audio', audioId }`). Ready → indexed for Real voices
 * (kind 'upload', owner_id = the uploader).
 */
import type { Env } from '../../types';
import { trackServer } from '../analytics/server-events';
import { fakeTokens, isFakeMode, MAX_ATTEMPTS, SOFT_DEADLINE_MS, sonioxClient, type SttClient } from '../podcasts/job';
import { tokensToSegments, untranslated, withPinyin, type PodcastSegment } from '../podcasts/segments';
import { anthropicSegmentTranslate, fakeSegmentTranslate, TRANSLATE_BATCH, translateCostUsd, type SegmentTranslate } from '../podcasts/translate';
import { sourceUrl } from '../podcasts/source-url';
import { packTokenTimes } from '../real-voices/build';
import { deleteSource, sourceRef } from '../real-voices/store';
import { clearNotesSourceRecording } from '../content/notes';

export const USER_AUDIO_PREFIX = 'user-audio/';
export const PART_SIZE = 8 * 1024 * 1024;
export const MAX_USER_AUDIO_BYTES = 500 * 1024 * 1024;
const STT_POLL_S = 20;
const STT_TIMEOUT_MS = 90 * 60 * 1000;

/** The audio types taken (by extension; the bytes are checked by Soniox). */
export const USER_AUDIO_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  m4b: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  webm: 'audio/webm',
  flac: 'audio/flac',
};

export type UserAudioStatus = 'uploading' | 'queued' | 'transcribing' | 'translating' | 'ready' | 'failed';

export interface UserAudioRow {
  id: string;
  user_id: string;
  title: string;
  label: string | null;
  filename: string | null;
  mime: string;
  bytes: number;
  audio_key: string;
  upload_id: string | null;
  part_size: number;
  status: UserAudioStatus;
  progress: string | null;
  progress_done: number | null;
  progress_total: number | null;
  error: string | null;
  attempts: number;
  duration_ms: number | null;
  stt_job_id: string | null;
  stt_started_at: string | null;
  segments_json: string | null;
  token_times_json: string | null;
  usage_json: string | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
}

export interface UserAudioMessage {
  kind: 'user_audio';
  audioId: string;
}

export function isUserAudioMessage(b: unknown): b is UserAudioMessage {
  const m = b as Partial<UserAudioMessage> | null;
  return !!m && m.kind === 'user_audio' && typeof m.audioId === 'string';
}

/** The file's extension when it is an audio type we take, else null. */
export function audioExtension(filename: string | null | undefined, mime: string | null | undefined): string | null {
  const ext = (filename ?? '').toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1];
  if (ext && USER_AUDIO_TYPES[ext]) return ext;
  const m = (mime ?? '').toLowerCase();
  const byMime = Object.entries(USER_AUDIO_TYPES).find(([, t]) => t === m);
  if (byMime) return byMime[0];
  if (m === 'audio/mp3' || m === 'audio/x-mpeg') return 'mp3';
  if (m === 'audio/x-m4a') return 'm4a';
  if (m === 'audio/x-wav' || m === 'audio/wave') return 'wav';
  return null;
}

export function partCount(bytes: number, partSize = PART_SIZE): number {
  return Math.max(1, Math.ceil(bytes / partSize));
}

/** What the apps get (no transcript JSON). */
export function userAudioView(r: UserAudioRow, partsDone: number[] = []) {
  const segs = r.segments_json ? parseSegments(r.segments_json) : [];
  return {
    id: r.id,
    title: r.title,
    label: r.label,
    filename: r.filename,
    mime: r.mime,
    bytes: r.bytes,
    status: r.status,
    progress: r.progress,
    progress_done: r.progress_done,
    progress_total: r.progress_total,
    error: r.error,
    duration_ms: r.duration_ms,
    segment_count: segs.length,
    part_size: r.part_size,
    parts_total: partCount(r.bytes, r.part_size),
    parts_done: partsDone,
    src: sourceRef('upload', r.id),
    created_at: r.created_at,
    finished_at: r.finished_at,
  };
}

export function parseSegments(raw: string | null): PodcastSegment[] {
  try {
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? (v as PodcastSegment[]) : [];
  } catch {
    return [];
  }
}

export async function getUserAudio(db: D1Database, id: string): Promise<UserAudioRow | null> {
  return db.prepare('SELECT * FROM user_audio WHERE id = ?').bind(id).first<UserAudioRow>();
}

export async function listUserAudio(db: D1Database, userId: string): Promise<UserAudioRow[]> {
  const rows = await db.prepare('SELECT * FROM user_audio WHERE user_id = ? ORDER BY created_at DESC LIMIT 200').bind(userId).all<UserAudioRow>();
  return rows.results ?? [];
}

export async function updateUserAudio(db: D1Database, id: string, fields: Partial<Omit<UserAudioRow, 'id' | 'user_id'>>): Promise<void> {
  const keys = Object.keys(fields) as Array<keyof typeof fields>;
  if (!keys.length) return;
  await db
    .prepare(`UPDATE user_audio SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
    .bind(...keys.map((k) => (fields[k] === undefined ? null : (fields[k] as unknown))), new Date().toISOString(), id)
    .run();
}

export async function partsDone(db: D1Database, id: string): Promise<Array<{ n: number; etag: string; bytes: number }>> {
  const rows = await db.prepare('SELECT n, etag, bytes FROM user_audio_parts WHERE audio_id = ? ORDER BY n').bind(id).all<{ n: number; etag: string; bytes: number }>();
  return rows.results ?? [];
}

export class UserAudioError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 | 413 | 415) {
    super(message);
  }
}

/** Start an upload: the row + the R2 multipart upload. */
export async function startUpload(
  env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>,
  userId: string,
  input: { title?: unknown; label?: unknown; filename?: unknown; mime?: unknown; bytes?: unknown },
): Promise<UserAudioRow> {
  const filename = typeof input.filename === 'string' ? input.filename.slice(0, 200) : null;
  const ext = audioExtension(filename, typeof input.mime === 'string' ? input.mime : null);
  if (!ext) throw new UserAudioError('That file isn’t an audio type we take (mp3, m4a, aac, wav, ogg / opus, webm, flac)', 415);
  const bytes = Number(input.bytes);
  if (!Number.isInteger(bytes) || bytes <= 0) throw new UserAudioError('bytes must be the file’s size', 400);
  if (bytes > MAX_USER_AUDIO_BYTES) throw new UserAudioError('Files up to 500 MB', 413);
  const title = (typeof input.title === 'string' && input.title.trim() ? input.title.trim() : (filename ?? 'My audio').replace(/\.[a-z0-9]+$/i, '')).slice(0, 200);
  const label = typeof input.label === 'string' && input.label.trim() ? input.label.trim().slice(0, 120) : null;
  const id = `ua_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
  const mime = USER_AUDIO_TYPES[ext];
  const key = `${USER_AUDIO_PREFIX}${userId}/${id}.${ext}`;
  const upload = await env.AUDIO_BUCKET.createMultipartUpload(key, { httpMetadata: { contentType: mime } });
  await env.DB
    .prepare(`INSERT INTO user_audio (id, user_id, title, label, filename, mime, bytes, audio_key, upload_id, part_size, status, progress) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'uploading', 'Uploading…')`)
    .bind(id, userId, title, label, filename, mime, bytes, key, upload.uploadId, PART_SIZE)
    .run();
  return (await getUserAudio(env.DB, id))!;
}

/** One part (1-based) of an upload in progress. Idempotent: a part sent again replaces its row. */
export async function putPart(env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>, row: UserAudioRow, n: number, body: ArrayBuffer): Promise<{ n: number; bytes: number }> {
  if (row.status !== 'uploading' || !row.upload_id) throw new UserAudioError('This file is already uploaded', 409);
  const total = partCount(row.bytes, row.part_size);
  if (!Number.isInteger(n) || n < 1 || n > total) throw new UserAudioError(`Part numbers are 1–${total}`, 400);
  const want = n < total ? row.part_size : row.bytes - row.part_size * (total - 1);
  if (body.byteLength !== want) throw new UserAudioError(`Part ${n} must be ${want} bytes (got ${body.byteLength})`, 400);
  const upload = env.AUDIO_BUCKET.resumeMultipartUpload(row.audio_key, row.upload_id);
  const part = await upload.uploadPart(n, body);
  await env.DB
    .prepare('INSERT INTO user_audio_parts (audio_id, n, etag, bytes) VALUES (?, ?, ?, ?) ON CONFLICT(audio_id, n) DO UPDATE SET etag = excluded.etag, bytes = excluded.bytes')
    .bind(row.id, n, part.etag, body.byteLength)
    .run();
  await updateUserAudio(env.DB, row.id, { progress: `Uploading… ${Math.round((n / total) * 100)}%` });
  return { n, bytes: body.byteLength };
}

/** Every part arrived: complete the upload and queue the transcription. */
export async function completeUpload(env: Pick<Env, 'DB' | 'AUDIO_BUCKET' | 'AUDIO_LESSON_QUEUE'>, row: UserAudioRow): Promise<UserAudioRow> {
  if (row.status !== 'uploading' || !row.upload_id) return row;
  const parts = await partsDone(env.DB, row.id);
  const total = partCount(row.bytes, row.part_size);
  const missing: number[] = [];
  for (let n = 1; n <= total; n++) if (!parts.some((p) => p.n === n)) missing.push(n);
  if (missing.length) throw new UserAudioError(`Parts still missing: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? '…' : ''}`, 409);
  const upload = env.AUDIO_BUCKET.resumeMultipartUpload(row.audio_key, row.upload_id);
  await upload.complete(parts.map((p) => ({ partNumber: p.n, etag: p.etag })));
  await env.DB.prepare('DELETE FROM user_audio_parts WHERE audio_id = ?').bind(row.id).run();
  await updateUserAudio(env.DB, row.id, { status: 'queued', upload_id: null, progress: 'Waiting to start…', attempts: 0, error: null });
  await env.AUDIO_LESSON_QUEUE.send({ kind: 'user_audio', audioId: row.id } satisfies UserAudioMessage as never);
  void trackServer('my_audio.upload', { mb: Math.round(row.bytes / 1048576), parts: total }, { env: env as Env, userId: row.user_id });
  return (await getUserAudio(env.DB, row.id))!;
}

/** Remove a file: the R2 object (or the unfinished upload), its index and the row. */
export async function deleteUserAudio(env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>, row: UserAudioRow): Promise<void> {
  if (row.upload_id) await env.AUDIO_BUCKET.resumeMultipartUpload(row.audio_key, row.upload_id).abort().catch(() => {});
  await env.AUDIO_BUCKET.delete(row.audio_key).catch(() => {});
  await deleteSource(env.DB, sourceRef('upload', row.id));
  // ✨ Its card suggestions go, and cards made from it forget it (its title leaves them too).
  await env.DB.prepare('DELETE FROM recording_card_jobs WHERE src = ?').bind(sourceRef('upload', row.id)).run();
  await clearNotesSourceRecording(env.DB, sourceRef('upload', row.id));
  await env.DB.prepare('DELETE FROM user_audio WHERE id = ?').bind(row.id).run();
}

export interface UserAudioJobDeps {
  stt?: SttClient | null;
  translate?: SegmentTranslate;
  requeue?: (msg: UserAudioMessage, delaySeconds: number) => Promise<void>;
  indexNow?: (id: string) => Promise<void>;
  now?: () => number;
}

export type UserAudioOutcome = 'done' | 'continue' | 'waiting' | 'failed' | 'skipped';

/** Run what is left of a file's transcription (the row is the checkpoint). Never throws for a job failure. */
export async function runUserAudioJob(env: Env, id: string, deps: UserAudioJobDeps = {}): Promise<UserAudioOutcome> {
  const now = deps.now ?? Date.now;
  const started = now();
  const fake = isFakeMode(env) && deps.stt === undefined;
  const requeue = deps.requeue ?? (async (msg, delaySeconds) => {
    await env.AUDIO_LESSON_QUEUE.send(msg as never, delaySeconds > 0 ? { delaySeconds } : undefined);
  });
  const again = async (delay: number): Promise<UserAudioOutcome> => {
    await requeue({ kind: 'user_audio', audioId: id }, delay);
    return delay > 0 ? 'waiting' : 'continue';
  };
  let row = await getUserAudio(env.DB, id);
  if (!row || row.status === 'ready' || row.status === 'failed' || row.status === 'uploading') return 'skipped';
  const fail = async (stage: string, err: unknown, permanent = false): Promise<UserAudioOutcome> => {
    const attempts = (row!.attempts ?? 0) + 1;
    const reason = err instanceof Error ? err.message : String(err);
    console.error(`[my-audio] ${stage} failed for ${id} (attempt ${attempts}):`, reason);
    if (permanent || attempts >= MAX_ATTEMPTS) {
      await updateUserAudio(env.DB, id, { status: 'failed', error: reason, attempts, progress: null });
      void trackServer('server.user_audio_transcribed', { ok: false, stage, minutes: 0, segments: 0 }, { env, userId: row!.user_id });
      return 'failed';
    }
    await updateUserAudio(env.DB, id, { attempts, error: reason });
    return again(60 * attempts);
  };

  if (row.status === 'queued') {
    await updateUserAudio(env.DB, id, { status: 'transcribing', progress: 'Transcribing…' });
    row = (await getUserAudio(env.DB, id))!;
  }

  if (row.status === 'transcribing') {
    let tokens = null;
    let durationMs = row.duration_ms;
    if (fake) {
      tokens = fakeTokens();
      durationMs = 30_000;
    } else {
      const stt = deps.stt ?? ((env.SONIOX_API_KEY || '').trim() ? sonioxClient(env.SONIOX_API_KEY!.trim()) : null);
      if (!stt) return fail('transcribe', new Error('Transcription is not configured on the server'), true);
      try {
        if (!row.stt_job_id) {
          const origin = (env.PUBLIC_API_URL || '').trim();
          if (!origin) return fail('transcribe', new Error('No public origin for the audio link'), true);
          const jobId = await stt.create(await sourceUrl(env.SESSION_SECRET, origin, id, now(), 'user-audio-source'), id);
          await updateUserAudio(env.DB, id, { stt_job_id: jobId, stt_started_at: new Date(now()).toISOString() });
          return again(STT_POLL_S);
        }
        const s = await stt.status(row.stt_job_id);
        if (s.status === 'error') {
          await stt.remove(row.stt_job_id);
          await updateUserAudio(env.DB, id, { stt_job_id: null });
          return fail('transcribe', new Error(`Transcription failed: ${s.error || 'unknown error'}`));
        }
        if (s.status !== 'completed') {
          if (now() - Date.parse(row.stt_started_at ?? '') > STT_TIMEOUT_MS) {
            await stt.remove(row.stt_job_id);
            await updateUserAudio(env.DB, id, { stt_job_id: null });
            return fail('transcribe', new Error('Transcription timed out'));
          }
          await updateUserAudio(env.DB, id, { progress: s.status === 'queued' ? 'Waiting for the transcriber…' : 'Transcribing…' });
          return again(STT_POLL_S);
        }
        if (s.audio_duration_ms) durationMs = s.audio_duration_ms;
        tokens = await stt.transcript(row.stt_job_id);
        await stt.remove(row.stt_job_id);
      } catch (err) {
        return fail('transcribe', err);
      }
    }
    const segments = withPinyin(tokensToSegments(tokens));
    if (!segments.length) return fail('transcribe', new Error('No speech was found in this file'), true);
    await updateUserAudio(env.DB, id, {
      status: 'translating',
      stt_job_id: null,
      segments_json: JSON.stringify(segments),
      token_times_json: JSON.stringify(packTokenTimes(tokens)),
      duration_ms: durationMs ?? segments[segments.length - 1].end_ms,
      attempts: 0,
      error: null,
      progress: 'Translating…',
      progress_done: segments.length - untranslated(segments).length,
      progress_total: segments.length,
    });
    row = (await getUserAudio(env.DB, id))!;
  }

  if (row.status === 'translating') {
    const translate = deps.translate ?? (fake ? fakeSegmentTranslate() : env.ANTHROPIC_API_KEY ? anthropicSegmentTranslate(env.ANTHROPIC_API_KEY) : null);
    const segments = parseSegments(row.segments_json);
    const usage = (() => {
      try {
        const u = row!.usage_json ? (JSON.parse(row!.usage_json) as { input_tokens?: number; output_tokens?: number }) : {};
        return { input_tokens: u.input_tokens ?? 0, output_tokens: u.output_tokens ?? 0 };
      } catch {
        return { input_tokens: 0, output_tokens: 0 };
      }
    })();
    while (translate && untranslated(segments).length) {
      if (now() - started > SOFT_DEADLINE_MS) return again(0);
      const todo = untranslated(segments).slice(0, TRANSLATE_BATCH);
      const first = todo[0];
      try {
        const out = await translate({
          segments: todo.map((i) => ({ i, text: segments[i].text, speaker: segments[i].speaker })),
          before: segments.slice(Math.max(0, first - 3), first).map((s) => s.text),
          podcastTitle: row.label,
          episodeTitle: row.title,
        });
        for (const it of out.items) if (segments[it.i]) segments[it.i].english = it.english;
        if (out.usage) {
          usage.input_tokens += out.usage.input_tokens;
          usage.output_tokens += out.usage.output_tokens;
        }
      } catch (err) {
        await updateUserAudio(env.DB, id, { segments_json: JSON.stringify(segments), usage_json: JSON.stringify(usage) });
        return fail('translate', err);
      }
      const done = segments.length - untranslated(segments).length;
      await updateUserAudio(env.DB, id, { segments_json: JSON.stringify(segments), usage_json: JSON.stringify(usage), progress: `Translating ${done} / ${segments.length}`, progress_done: done, progress_total: segments.length, attempts: 0, error: null });
    }
    await updateUserAudio(env.DB, id, {
      status: 'ready',
      progress: null,
      progress_done: segments.length,
      progress_total: segments.length,
      error: null,
      segments_json: JSON.stringify(segments),
      usage_json: JSON.stringify({ ...usage, cost_usd: Number(translateCostUsd(usage).toFixed(4)) }),
      finished_at: new Date(now()).toISOString(),
    });
    const minutes = Math.round((row.duration_ms ?? 0) / 60000);
    void trackServer('server.user_audio_transcribed', { ok: true, stage: 'done', minutes, segments: segments.length }, { env, userId: row.user_id });
    // Indexed for Real voices: at once in tests / E2E, else on the queue.
    if (deps.indexNow) await deps.indexNow(id);
    else if (fake) {
      const { runRealVoicesIndex } = await import('../real-voices/job');
      await runRealVoicesIndex(env, 'upload', id).catch((err) => console.error('[my-audio] index failed', id, err));
    } else {
      const { enqueueRealVoicesIndex } = await import('../real-voices/job');
      await enqueueRealVoicesIndex(env, 'upload', id).catch((err) => console.error('[my-audio] index not queued', id, err));
    }
    return 'done';
  }
  return 'skipped';
}

/** Retry a failed file from the stage it failed in. */
export async function resetFailedUserAudio(db: D1Database, row: UserAudioRow): Promise<void> {
  const status: UserAudioStatus = row.segments_json ? 'translating' : 'transcribing';
  await updateUserAudio(db, row.id, { status, error: null, attempts: 0, stt_job_id: null, progress: 'Waiting to start…' });
}
