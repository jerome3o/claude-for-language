/**
 * 📺 Watch — his own video files (docs/WATCH.md "Video files"). A video file is a 🎧 My audio row
 * (`user_audio`, media 'video') whose id starts with `uv_`: the same private R2 upload in parts, the
 * same Soniox transcription (of the audio track the device pulled out of the video, when it could),
 * the same English, Real voices index and ✨ cards — played in the Watch player instead of the
 * source page. Pure rules; ported to android-lab/core (watch/Watch.kt `Files`) and parity-tested
 * (android-lab/parity/fixtures/watch.ts) — change both together.
 */
import type { WatchPlayerProblem } from './player';

/** Ids of video files start with this (`ua_` = an audio file, an 11-character id = YouTube). */
export const WATCH_FILE_ID_PREFIX = 'uv_';

/** Is this Watch id one of his own video files (not a YouTube video)? */
export function isWatchFileId(id: string | null | undefined): boolean {
  return !!id && id.startsWith(WATCH_FILE_ID_PREFIX) && id.length > WATCH_FILE_ID_PREFIX.length;
}

/**
 * The largest video file taken: 4 GiB. R2 takes 10,000 parts (8 MiB each → 80 GB) and the worker
 * streams any size with Range, so the cap is about phones and mobile data: a 45-minute episode is
 * 0.3–2 GB, a film 1–4 GB. What Soniox hears is the audio track (tens of MB) when the device could
 * pull it out; its own limit is 300 minutes.
 */
export const WATCH_FILE_MAX_BYTES = 4 * 1024 * 1024 * 1024;
/** Soniox's async limit (docs: "300 minutes per file, cannot be increased"). */
export const WATCH_FILE_MAX_MINUTES = 300;
/** An audio track pulled out of a video: 300 minutes of AAC at 256 kb/s ≈ 550 MB, so 600 MB. */
export const WATCH_TRACK_MAX_BYTES = 600 * 1024 * 1024;

/** The video files taken, by extension (the bytes are checked by the player and by Soniox). */
export const WATCH_FILE_TYPES: Readonly<Record<string, string>> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
};

/** What a file picker should offer. */
export const WATCH_FILE_ACCEPT = 'video/*,.mp4,.m4v,.mov,.webm,.mkv';

/** The file's extension when it is a video type we take, else null. */
export function watchFileExtension(filename: string | null | undefined, mime: string | null | undefined): string | null {
  const ext = (filename ?? '').toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1];
  if (ext && WATCH_FILE_TYPES[ext]) return ext;
  const m = (mime ?? '').toLowerCase().split(';')[0].trim();
  if (m === 'video/mp4') return 'mp4';
  if (m === 'video/x-m4v') return 'm4v';
  if (m === 'video/quicktime') return 'mov';
  if (m === 'video/webm') return 'webm';
  if (m === 'video/x-matroska' || m === 'video/mkv') return 'mkv';
  return null;
}

/** Why this file can't be added (type, size, length), or null when it can. */
export function watchFileProblem(file: { name: string | null; mime: string | null; bytes: number; durationMs?: number | null }): string | null {
  if (!watchFileExtension(file.name, file.mime)) return 'That isn’t a video file we take — mp4, m4v, mov, webm or mkv.';
  if (!(file.bytes > 0)) return 'That file is empty.';
  if (file.bytes > WATCH_FILE_MAX_BYTES) {
    return `This file is ${formatFileSize(file.bytes)} — video files up to ${formatFileSize(WATCH_FILE_MAX_BYTES)} can be added. A smaller copy (720p) or one episode at a time works.`;
  }
  if (file.durationMs && file.durationMs > WATCH_FILE_MAX_MINUTES * 60_000) {
    return `This video is ${Math.round(file.durationMs / 60_000)} minutes long — the transcript can be made for videos up to ${WATCH_FILE_MAX_MINUTES} minutes (5 hours).`;
  }
  return null;
}

/** "1.2 GB", "350 MB", "12 KB". */
export function formatFileSize(bytes: number): string {
  const gb = 1024 * 1024 * 1024;
  if (bytes >= gb) return `${(bytes / gb).toFixed(bytes >= 10 * gb ? 0 : 1)} GB`;
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(bytes >= 104857600 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The title a new file starts with: its name without the extension, dots / underscores as spaces. */
export function watchFileTitle(filename: string): string {
  const base = filename.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (base || 'My video').slice(0, 200);
}

/** Where his own copy of a video file plays from (Lab), as the player's source line says it. */
export type WatchFileSource = 'local' | 'kept' | 'stream';

/** The video element / ExoPlayer refused the file (it still transcribes): what the player's box says. */
export function watchFileCantPlay(ext: string | null | undefined, app: 'web' | 'lab'): { headline: string; detail: string } {
  const kind = ext ? `.${ext}` : 'this';
  return {
    headline: app === 'web' ? `This browser can’t play ${kind} files` : `The phone can’t play this ${kind} file`,
    detail:
      app === 'web'
        ? 'The transcript, 🗣 Shadow and ✨ cards still work. The Lab app plays most files (mkv, mov), or add an .mp4 / .webm copy.'
        : 'The transcript, 🗣 Shadow and ✨ cards still work. An .mp4 (H.264 + AAC) copy plays everywhere.',
  };
}

/** Why one of his video files isn't playing (each app maps its player's errors to one of these). */
export type WatchFileFailure = 'unsupported' | 'network' | 'missing' | 'timeout' | 'other';

/** A web <video> element's MediaError code → the failure (3 decode / 4 source not supported → unsupported). */
export function watchFileFailureFromMediaError(code: number): WatchFileFailure {
  if (code === 3 || code === 4) return 'unsupported';
  if (code === 2) return 'network';
  return 'other';
}

/**
 * What the player's box says for a video file that doesn't play (in the player's place, like YouTube's
 * failures — never silent). The transcript, 🗣 Shadow and ✨ cards keep working underneath.
 */
export function watchFilePlayerProblem(failure: WatchFileFailure, code: number, ext: string | null | undefined, app: 'web' | 'lab'): WatchPlayerProblem {
  const base = { stage: 'file' as const, code, openOnYouTube: false, reader: false };
  switch (failure) {
    case 'unsupported':
      return { ...base, ...watchFileCantPlay(ext, app), retry: false };
    case 'network':
      return { ...base, headline: 'The video stopped streaming', detail: 'The connection dropped. Try again — the transcript below still works.', retry: true };
    case 'missing':
      return { ...base, headline: 'The video file isn’t there', detail: 'It may have been deleted. The transcript below still works.', retry: false };
    case 'timeout':
      return { ...base, headline: "The video didn't load", detail: 'It didn’t start within 20 seconds — the connection may be slow. Try again; the transcript below still works.', retry: true };
    default:
      return { ...base, headline: 'The video couldn’t play', detail: `Something went wrong playing it (code ${code}). Try again — the transcript below still works.`, retry: true };
  }
}

/** A video file streams from the server: give it longer than YouTube's 10 s to get ready. */
export const WATCH_FILE_READY_TIMEOUT_MS = 20_000;
