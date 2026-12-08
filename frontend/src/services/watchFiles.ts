/**
 * 📺 Watch — adding his own video files from the web app (docs/WATCH.md "Video files"): read the
 * video's length, pull its audio track out on the device (services/videoTrack.ts — the transcriber
 * gets that, never the whole video), then upload both through 🎧 My audio's resumable multipart upload
 * (`POST /api/my-audio { media: 'video', track }`, 8 MiB parts, each retried; picking the same file
 * again sends only the missing parts). The video then streams in the Watch player from
 * `/api/user-video-media/:id` (owner only; the media token in the URL — a <video> can't send a header).
 */
import { watchFileExtension, watchFileProblem, type WatchVideoSummary } from '@shared/watch';
import { completeMyAudio, getMyAudio, sendParts, startVideoUpload, type MyAudioItem } from './myAudio';
import { blobSource, extractAudioTrack, type AudioTrack } from './videoTrack';
import { seekMediaUrl } from './realVoices';
import { track } from './analytics';

export type TrackStatus = 'extracted' | 'none' | 'failed';

export interface PreparedVideo {
  file: File;
  ext: string | null;
  durationMs: number | null;
  /** Whether this browser could read the file's metadata (null = it didn't say in time). */
  playable: boolean | null;
  audio: AudioTrack | null;
  trackStatus: TrackStatus;
  /** Why it can't be added (type, size, length) — shown, upload refused. */
  problem: string | null;
}

/** The length and whether this browser plays it, from the file's metadata (never throws; 8 s at most). */
export function readVideoMetadata(file: Blob): Promise<{ durationMs: number | null; playable: boolean | null }> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
      resolve({ durationMs: null, playable: null });
      return;
    }
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    let done = false;
    const finish = (r: { durationMs: number | null; playable: boolean | null }) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
      resolve(r);
    };
    const timer = window.setTimeout(() => finish({ durationMs: null, playable: null }), 8000);
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => finish({ durationMs: Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : null, playable: true });
    v.onerror = () => finish({ durationMs: null, playable: false });
    v.src = url;
  });
}

/** Everything the add sheet needs before the upload: length, playability, the audio track. */
export async function prepareVideoFile(file: File, onProgress?: (fraction: number) => void): Promise<PreparedVideo> {
  const ext = watchFileExtension(file.name, file.type);
  const early = watchFileProblem({ name: file.name, mime: file.type, bytes: file.size });
  if (early) return { file, ext, durationMs: null, playable: null, audio: null, trackStatus: 'none', problem: early };
  const meta = await readVideoMetadata(file);
  const problem = watchFileProblem({ name: file.name, mime: file.type, bytes: file.size, durationMs: meta.durationMs });
  let audio: AudioTrack | null = null;
  let trackStatus: TrackStatus = 'none';
  if (!problem) {
    try {
      audio = await extractAudioTrack(blobSource(file), onProgress);
      trackStatus = audio ? 'extracted' : 'none';
    } catch (err) {
      // A file the extractor can't read still uploads: the transcriber gets the video itself.
      console.warn('[watch] audio track not pulled out:', err);
      trackStatus = 'failed';
    }
  }
  return { file, ext, durationMs: meta.durationMs, playable: meta.playable, audio, trackStatus, problem };
}

/** An unfinished upload of this same file (same name and size) on his list — picking it again resumes it. */
export function unfinishedUploadFor(videos: readonly WatchVideoSummary[], file: { name: string; size: number }): WatchVideoSummary | null {
  return videos.find((v) => v.kind === 'file' && v.status === 'uploading' && v.filename === file.name && v.bytes === file.size) ?? null;
}

/**
 * Upload a prepared video (and its audio track): start — or resume `resumeId` — then every missing part,
 * then complete. `onProgress(0..1)` by bytes over both. Returns the item (queued for its transcript).
 */
export async function uploadWatchFile(
  p: PreparedVideo,
  meta: { title: string; label: string | null },
  onProgress: (fraction: number) => void,
  resumeId?: string | null,
): Promise<MyAudioItem> {
  let item: MyAudioItem;
  if (resumeId) {
    item = await getMyAudio(resumeId);
    // The same file again: its audio track comes out byte for byte the same; one that doesn't is sent as it is.
    if (item.has_track && (!p.audio || p.audio.bytes.byteLength !== item.track_bytes)) {
      throw new Error('This file’s sound came out differently this time — delete the unfinished upload and add the file again');
    }
  } else {
    item = await startVideoUpload({
      title: meta.title,
      label: meta.label,
      filename: p.file.name,
      mime: p.file.type || '',
      bytes: p.file.size,
      duration_ms: p.durationMs,
      track: p.audio ? { ext: p.audio.ext, bytes: p.audio.bytes.byteLength } : null,
    });
  }
  track('watch.file_add', { ext: p.ext ?? 'other', mb: Math.round(p.file.size / 1048576), track: p.trackStatus, resumed: !!resumeId });
  const uploads: Array<{ blob: Blob; path: 'parts' | 'track/parts'; done: number[] }> = [];
  // The audio track first: it is small, and it is what the transcript needs.
  if (item.has_track && p.audio) uploads.push({ blob: new Blob([p.audio.bytes as BlobPart]), path: 'track/parts', done: item.track_parts_done ?? [] });
  uploads.push({ blob: p.file, path: 'parts', done: item.parts_done ?? [] });
  await sendParts(item, uploads, onProgress);
  return completeMyAudio(item.id);
}

/** The video's stream URL for a <video> element (owner only: the media token rides in the URL). */
export function videoFileUrl(mediaPath: string): string {
  return seekMediaUrl(mediaPath);
}
