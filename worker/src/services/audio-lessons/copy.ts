/**
 * Voice-only homework (docs/HOMEWORK.md §13, docs/AUDIO_LESSONS.md "Say it back"): a tutor sends one of her
 * READY audio lessons (usually a composed lesson with `say` turns) and the student gets their OWN copy — the
 * row (plan, script, chapters, transcript, say points, words) and the MP3 copied into the student's R2 prefix
 * — so it plays, offline and hands-free, in their audio-lesson player and their podcast feed. Nothing is
 * re-recorded (no TTS, no model). Sending the same lesson again reuses the student's copy.
 */
import type { AudioLessonInput } from '@shared/audio-lesson';
import type { Env } from '../../types';
import * as q from '../../db/audio-lesson-queries';

export class AudioLessonCopyError extends Error {
  constructor(public status: 400 | 404 | 409, message: string) {
    super(message);
  }
}

export interface AudioLessonCopy {
  id: string;
  title: string;
  /** The lesson's say turns (0 = a plain listening lesson). */
  say_points: number;
  /** The student already had this copy (nothing new was made). */
  existing: boolean;
}

function parse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** The student's copy of `sourceId` (made once; the tutor's own ready lesson only). */
export async function copyAudioLessonForStudent(
  env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>,
  input: { tutorId: string; studentId: string; sourceId: string; tutorName?: string | null },
): Promise<AudioLessonCopy> {
  const db = env.DB;
  const src = await q.getAudioLesson(db, input.sourceId, input.tutorId);
  if (!src) throw new AudioLessonCopyError(404, 'Audio lesson not found in your account');
  if (src.status !== 'ready' || !src.audio_key) throw new AudioLessonCopyError(400, 'That audio lesson is not ready yet — send it once it has been recorded');
  const timeline = parse<{ say_points?: unknown[] }>(src.timeline_json, {});
  const sayPoints = Array.isArray(timeline.say_points) ? timeline.say_points.length : 0;

  const existing = await db
    .prepare(
      `SELECT id FROM audio_lessons WHERE user_id = ? AND format IS NOT NULL AND json_valid(input_json)
         AND json_extract(input_json, '$.copied_from') = ? AND audio_key IS NOT NULL ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(input.studentId, src.id)
    .first<{ id: string }>();
  if (existing) return { id: existing.id, title: src.title, say_points: sayPoints, existing: true };

  const obj = await env.AUDIO_BUCKET.get(src.audio_key);
  if (!obj) throw new AudioLessonCopyError(409, "That lesson's audio file is missing — make it again");
  const bytes = new Uint8Array(await obj.arrayBuffer());

  const srcInput = parse<AudioLessonInput>(src.input_json, {});
  const label = input.tutorName?.trim() ? `Homework from ${input.tutorName.trim()}` : 'Homework';
  const copyInput: AudioLessonInput & { copied_from: string; assigned_by: string } = {
    ...(srcInput.title ? { title: srcInput.title } : {}),
    // The video lesson a recap came from is the tutor's; the student sees who sent it.
    source: { label },
    copied_from: src.id,
    assigned_by: input.tutorId,
  };
  const id = await q.createAudioLesson(db, { userId: input.studentId, format: src.format, title: src.title, input: copyInput });
  const version = q.audioVersion(src) ?? crypto.randomUUID().split('-')[0];
  const fileKey = q.audioLessonFileKey(input.studentId, id, version);
  await env.AUDIO_BUCKET.put(fileKey, bytes, { httpMetadata: { contentType: 'audio/mpeg' } });
  await q.patchAudioLesson(db, id, {
    status: 'ready',
    progress: 'Ready',
    plan_json: parse<unknown>(src.plan_json, null),
    script_json: parse<unknown>(src.script_json, null),
    timeline_json: parse<unknown>(src.timeline_json, null),
    words_json: parse<unknown>(src.words_json, []),
    audio_key: fileKey,
    duration_ms: src.duration_ms,
    size_bytes: bytes.length,
    usage_json: parse<unknown>(src.usage_json, null),
    zh_provider: src.zh_provider,
    started_at: src.started_at,
    finished_at: new Date().toISOString(),
  });
  return { id, title: src.title, say_points: sayPoints, existing: false };
}
