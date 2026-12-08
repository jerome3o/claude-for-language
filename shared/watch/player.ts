/**
 * 📺 Watch — what the YouTube player's failures say (docs/WATCH.md "When the video doesn't play").
 * Pure; ported to android-lab/core (watch/Watch.kt) and parity-tested
 * (android-lab/parity/fixtures/watch.ts) — change both together.
 *
 * Every outcome of the embedded player reaches the screen: an `onError` code from YouTube's IFrame
 * API, or no `onReady` within WATCH_PLAYER_READY_TIMEOUT_MS. The message takes the player's place
 * (never drawn over a working player); the transcript keeps working underneath.
 */

/** No `onReady` from YouTube's player within this long → "The video didn't load". */
export const WATCH_PLAYER_READY_TIMEOUT_MS = 10_000;

/** Why the player isn't playing: a YouTube error code, the ready timeout, or the API script failing to load. */
export type WatchPlayerFailure = { kind: 'error'; code: number } | { kind: 'timeout' } | { kind: 'script' };

export interface WatchPlayerProblem {
  /** Analytics `watch.player_error { code, stage }`: stage = error | ready_timeout | script | file (one of his video files: code = the player's error code). */
  stage: 'error' | 'ready_timeout' | 'script' | 'file';
  /** YouTube's code (0 for the timeout / the script). */
  code: number;
  headline: string;
  detail: string;
  /** Offer "Open on YouTube ↗" (the video may well play there). */
  openOnYouTube: boolean;
  /** Offer "Try again" (rebuild the player). */
  retry: boolean;
  /**
   * The video can never play inside an app (its owner turned embedding off, 101 / 150): the player becomes the
   * READER — the transcript line by line, each line read with the app voice, 🗣 Shadow on top (docs/WATCH.md
   * "When the video can't play here").
   */
  reader: boolean;
}

/** The reader's words in the player's place (embedding off). */
export const WATCH_READER_NOTE =
  'Its owner doesn’t let it play inside other apps. Read it here line by line instead — each line is read by the app’s voice, not the original speakers — and 🗣 Shadow works on it too.';
/** Where the real voices are: the channel's own downloads in 🎧 My audio. */
export const WATCH_READER_REAL_VOICES = 'For the real voices: download the channel’s MP3s and add them to 🎧 My audio — Shadow works there with the original speakers.';
/** The line card's label in the reader: honest about whose voice it is. */
export const WATCH_READER_VOICE = '🔊 App voice — not the original speaker';

/** The words for a failure. */
export function watchPlayerProblem(failure: WatchPlayerFailure): WatchPlayerProblem {
  if (failure.kind === 'timeout') {
    return {
      stage: 'ready_timeout',
      code: 0,
      headline: "The video didn't load",
      detail: "YouTube's player didn't start. The connection may be slow — try again, or watch it in YouTube. The transcript below still works.",
      openOnYouTube: true,
      retry: true,
      reader: false,
    };
  }
  if (failure.kind === 'script') {
    return {
      stage: 'script',
      code: 0,
      headline: "YouTube's player couldn't load",
      detail: 'Check the connection and try again. The transcript below still works.',
      openOnYouTube: true,
      retry: true,
      reader: false,
    };
  }
  const code = failure.code;
  const base = { stage: 'error' as const, code };
  switch (code) {
    case 101:
    case 150:
      return {
        ...base,
        headline: "This video can't play inside the app",
        detail: WATCH_READER_NOTE,
        openOnYouTube: true,
        retry: false,
        reader: true,
      };
    case 100:
      return {
        ...base,
        headline: "This video isn't available",
        detail: "It was removed, or it's private.",
        openOnYouTube: true,
        retry: false,
        reader: false,
      };
    case 2:
      return {
        ...base,
        headline: "YouTube didn't recognise this video",
        detail: 'The link may be cut short. Open it in YouTube and share it again.',
        openOnYouTube: true,
        retry: false,
        reader: false,
      };
    case 5:
      return {
        ...base,
        headline: "The video couldn't play here",
        detail: "This device's player couldn't play it (error 5). Try again, or watch it in YouTube.",
        openOnYouTube: true,
        retry: true,
        reader: false,
      };
    case 152:
    case 153:
      return {
        ...base,
        headline: 'YouTube refused the embedded player',
        detail: `YouTube didn't accept where the player is running (error ${code}). Try again, or watch it in YouTube.`,
        openOnYouTube: true,
        retry: true,
        reader: false,
      };
    default:
      return {
        ...base,
        headline: "The video couldn't play",
        detail: `YouTube's player stopped with error ${code}. Try again, or watch it in YouTube.`,
        openOnYouTube: true,
        retry: true,
        reader: false,
      };
  }
}

/** The player was made at `startedAt` and hasn't said it's ready: has it waited too long? (ms clocks.) */
export function watchPlayerTimedOut(startedAt: number, now: number, ready: boolean): boolean {
  return !ready && now - startedAt >= WATCH_PLAYER_READY_TIMEOUT_MS;
}
