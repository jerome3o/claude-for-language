/**
 * 📺 Watch — his own video files (docs/WATCH.md "Video files"): 🎧 My audio rows with media 'video'
 * (services/user-audio, id `uv_…`) shaped as Watch videos, so the list and the player treat them like
 * YouTube videos: the transcript's sentences are the player's lines (Chinese, pinyin, English, speaker).
 * Owner only — every read checks `user_id`; nobody else ever sees one (404).
 */
import { isWatchFileId, type WatchLine, type WatchVideoDetail, type WatchVideoSummary } from '@shared/watch';
import { getUserAudio, listUserAudio, parseSegments, updateUserAudio, type UserAudioRow } from '../user-audio';
import { sourceRef } from '../real-voices/store';

/** His video file `id`, or null (not one, not his, not there). */
export async function myVideoFile(db: D1Database, userId: string, id: string): Promise<UserAudioRow | null> {
  if (!isWatchFileId(id)) return null;
  const row = await getUserAudio(db, id);
  return row && row.user_id === userId && row.media === 'video' ? row : null;
}

export async function myVideoFiles(db: D1Database, userId: string): Promise<UserAudioRow[]> {
  return listUserAudio(db, userId, 'video');
}

export function watchFileSummary(r: UserAudioRow): WatchVideoSummary {
  const segments = r.status === 'ready' || r.status === 'translating' ? parseSegments(r.segments_json).length : 0;
  return {
    id: r.id,
    title: r.title,
    channel: r.label,
    duration_ms: r.duration_ms,
    status: r.status,
    progress: r.progress,
    chunks_done: 0,
    chunks_total: 0,
    progress_done: r.progress_done ?? (r.status === 'ready' ? segments : null),
    progress_total: r.progress_total ?? (r.status === 'ready' ? segments : null),
    error: r.error,
    position_ms: r.position_ms ?? 0,
    last_opened_at: r.last_opened_at ?? null,
    added_at: r.created_at,
    kind: 'file',
    bytes: r.bytes,
    filename: r.filename,
    mime: r.mime,
  };
}

export function watchFileLines(r: UserAudioRow): WatchLine[] {
  return parseSegments(r.segments_json).map((s, i) => ({
    i,
    start_ms: s.start_ms,
    end_ms: s.end_ms,
    zh: s.text,
    pinyin: s.pinyin ?? null,
    english: s.english ?? null,
    speaker: s.speaker ? `Speaker ${s.speaker}` : null,
  }));
}

export function watchFileDetail(r: UserAudioRow): WatchVideoDetail {
  return {
    ...watchFileSummary(r),
    lines: watchFileLines(r),
    gaps: [],
    finished_at: r.finished_at,
    media_path: r.status === 'uploading' ? null : `/api/user-video-media/${encodeURIComponent(r.id)}`,
    src: sourceRef('upload', r.id),
  };
}

export async function touchVideoFile(db: D1Database, id: string): Promise<void> {
  await updateUserAudio(db, id, { last_opened_at: new Date().toISOString() });
}

export async function saveVideoFilePosition(db: D1Database, id: string, positionMs: number): Promise<void> {
  await db
    .prepare('UPDATE user_audio SET position_ms = ?, last_opened_at = ? WHERE id = ?')
    .bind(Math.max(0, Math.round(positionMs)), new Date().toISOString(), id)
    .run();
}
