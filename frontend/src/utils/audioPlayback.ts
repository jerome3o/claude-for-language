/**
 * Managed audio playback.
 *
 * Two engines, chosen per environment:
 *
 * - In the Android app, clips go to the native AudioBridge (window.AndroidAudio,
 *   see native/.../AudioBridge.java) and play through Android's own media
 *   stack. The WebView's renderer is a sandboxed, low-priority process and
 *   nothing on the web side can keep its audio thread fed while the page is
 *   busy — the first second of a clip stuttered on every card reveal, however
 *   the clip was played. MediaPlayer does not have that problem.
 * - Everywhere else, one <audio> element per player. Every clip used to get
 *   its own `new Audio(...)` around an object URL that was never revoked; the
 *   WebView capped the number of live media players and playback degraded
 *   past it. A player owns exactly ONE element and at most one object URL and
 *   releases both before the next clip.
 *
 * Callers keep one player for their lifetime and must `dispose()` it on
 * unmount.
 *
 * A clip that pauses, seeks, shows its progress, loops or plays under another
 * one (the reader's scrubber, chat voice / listening bubbles, a recording's
 * preview, clips' voice + music) is a MediaTrack (`createMediaTrack`, below):
 * the same managed element, element-only because no bridge version can seek.
 * Every <audio> the app plays goes through this module; the device voice
 * (speech synthesis) through `speakFallback` (services/audioCache.ts).
 */

import { trackClip, trackNativeClip, ClipTracker, NativeClipStats } from './audioDiagnostics';

/** Live element count, so diagnostics can catch a leak reappearing. */
let livePlayers = 0;
export function livePlayerCount(): number {
  return livePlayers;
}

// ---- Playback activity, so background work can keep out of the way ----
//
// Bulk media caching (sentence sets, the offline prefetcher) downloads several
// clips at once and writes each into IndexedDB. Doing that while a clip is
// playing competes with it for network, disk and main thread. Playback is
// user-facing and lasts a second or two; caching is background work with no
// deadline. So caching yields to playback.

let activeClips = 0;
const idleWaiters = new Set<() => void>();

function clipStarted() {
  activeClips++;
}

function clipStopped() {
  activeClips = Math.max(0, activeClips - 1);
  if (activeClips === 0) {
    const waiters = [...idleWaiters];
    idleWaiters.clear();
    waiters.forEach(resolve => resolve());
  }
}

/** True while any player has a clip in flight. */
export function isAudioPlaying(): boolean {
  return activeClips > 0;
}

/**
 * Resolve once nothing is playing. Background cache fills await this before
 * each batch so they slot into the gaps between clips.
 *
 * Capped: if audio somehow never goes quiet, caching resumes anyway rather
 * than stalling forever.
 */
export function whenAudioIdle(maxWaitMs = 15_000): Promise<void> {
  if (activeClips === 0) return Promise.resolve();
  return new Promise<void>(resolve => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      idleWaiters.delete(done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, maxWaitMs);
    idleWaiters.add(done);
  });
}

// ---- The playback bus: moving on, or the microphone opening, stops what plays ----
//
// docs/AUDIO.md "Playback rules". Jerome (Nov 2026): a scramble's answer kept playing over the next
// exercise, and into the take when he tapped 🎤 Say it again. So, in ONE place:
// - `stopAllPlayback()` stops every player / track that is playing or about to (a pending claim is
//   invalidated, so a clip still on its way never plays) and the device voice. The lesson player, the
//   homework pass and the study card call it whenever they move on (next / skip / undo / leave).
// - `holdMic()` is taken by every recorder (useAudioRecorder, the chat's voice message) before it opens
//   the microphone: it stops everything, and while any hold is open nothing new starts (a player's
//   `play` ends at once, a track's `play` resolves false, the device voice stays quiet) — so an
//   auto-play queued before the tap can't leak into the take. Calls hold no mic here: they are live media.
// Exempt by design: ambient tracks (the clips' music bed) and media that isn't an app player (the audio
// lesson / podcast player, Watch's YouTube, call audio).

export type StopReason = 'mic' | 'moved_on' | 'left';

/** Players / tracks that may be playing (registered when they start or claim, dropped when stopped / disposed). */
const busMembers = new Set<() => void>();
const stopListeners = new Set<(reason: StopReason) => void>();
let stopGeneration = 0;
let micHolds = 0;

/** Stop every app player, track and the device voice; a clip still loading for one of them never plays. */
export function stopAllPlayback(reason: StopReason = 'moved_on'): void {
  stopGeneration++;
  for (const stop of [...busMembers]) {
    try {
      stop();
    } catch {
      // A player already torn down
    }
  }
  for (const listener of [...stopListeners]) {
    try {
      listener(reason);
    } catch {
      // A listener's own failure never stops the others
    }
  }
}

/**
 * Run `fn` on every `stopAllPlayback` — for what plays several clips in a row (a conversation and its
 * line gaps) or speaks outside a player (the device voice). Returns the unsubscribe.
 */
export function onStopAllPlayback(fn: (reason: StopReason) => void): () => void {
  stopListeners.add(fn);
  return () => {
    stopListeners.delete(fn);
  };
}

/** Bumped by every `stopAllPlayback`: a sequence compares it before its next clip. */
export function playbackGeneration(): number {
  return stopGeneration;
}

/**
 * The microphone is opening: everything stops, and nothing plays until the returned release is called
 * (idempotent). Take it before getUserMedia and release it when the recorder has stopped.
 */
export function holdMic(): () => void {
  micHolds++;
  stopAllPlayback('mic');
  let released = false;
  return () => {
    if (released) return;
    released = true;
    micHolds = Math.max(0, micHolds - 1);
  };
}

/** A recorder holds the microphone: no app audio may start. */
export function isMicOpen(): boolean {
  return micHolds > 0;
}

/** Tests only: forget every hold, member and listener. */
export function resetPlaybackBusForTests(): void {
  busMembers.clear();
  stopListeners.clear();
  micHolds = 0;
  stopGeneration = 0;
}

export interface PlayHandlers {
  onPlay?: () => void;
  onEnded?: () => void;
  onError?: () => void;
  /** Which feature is playing, for diagnostics. Defaults to 'unknown'. */
  label?: string;
  /**
   * `stopAllPlayback` (moving on / the microphone opening) stopped this clip. `onEnded` does NOT fire
   * then — a sequence must not go on to its next clip — so a "playing" state resets here.
   */
  onInterrupted?: () => void;
  /**
   * A stable name for the clip's bytes — the R2 audio key. The native app
   * keeps a copy under it, so replaying the clip skips the base64 hand-off
   * across the bridge. Clips without one (ad-hoc TTS) still play; they are
   * just not kept.
   */
  cacheKey?: string;
}

export interface AudioPlayer {
  /**
   * Play a blob (wrapped in a managed object URL) or a plain URL, replacing
   * whatever was playing. Returns the id of this playback; handlers only fire
   * while it is still the current one.
   */
  play(source: Blob | string, handlers?: PlayHandlers): number;
  /** Stop playback and release the media resource. */
  stop(): void;
  /** Stop and drop the element entirely. Call on unmount. */
  dispose(): void;
  /**
   * Reserve the next playback id without starting audio, so callers can guard
   * their own async work (cache lookups, TTS generation) against being
   * superseded. Also stops whatever is currently playing.
   */
  claim(): number;
  /** True while `playId` is the most recent play/claim. */
  isCurrent(playId: number): boolean;
  /**
   * Playback speed (1 = normal) for this player's clips, applied at playback
   * with the pitch preserved — the clip is never regenerated. Takes effect on
   * the clip playing now and every later one. Only the reader sets it.
   */
  setRate(rate: number): void;
}

/** Media elements' pitch flags, prefixed in older engines. */
type PitchElement = HTMLMediaElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean; mozPreservesPitch?: boolean };

/**
 * Play `el` at `rate` with the pitch preserved (the browser time-stretches —
 * smooth, not choppy). `defaultPlaybackRate` too, because loading a new
 * source resets `playbackRate` to it.
 */
export function applyPlaybackRate(el: HTMLMediaElement, rate: number): void {
  const r = Number.isFinite(rate) && rate > 0 ? rate : 1;
  const m = el as PitchElement;
  try {
    m.preservesPitch = true;
    m.webkitPreservesPitch = true;
    m.mozPreservesPitch = true;
    if (m.defaultPlaybackRate !== r) m.defaultPlaybackRate = r;
    if (m.playbackRate !== r) m.playbackRate = r;
  } catch {
    // An engine without rate control: plays at 1×
  }
}

// ---- Native bridge (the Android app) ----

/**
 * What the app injects as window.AndroidAudio. v1 (app 1.51) has only
 * play/stop; everything else arrived with v2 and is feature-detected, since
 * the page updates on every deploy while the app updates when Obtainium gets
 * round to it.
 */
interface AndroidAudioBridge {
  /** Start a clip. `source` is a data: URL (bytes) or an https URL. */
  play(id: number, source: string): boolean;
  /** Stop the clip with this id; a superseded id is ignored. */
  stop(id: number): void;
  /**
   * v2: start a clip by cache key. With a source, the bytes are stored under
   * the key; with an empty source, the stored bytes play.
   */
  playClip?(id: number, key: string, source: string): boolean;
  /** v2: whether the app's cache holds the key. */
  hasClip?(key: string): boolean;
  /** v2: run every clip through a compressor + limiter. */
  setCompression?(on: boolean): void;
  /** v2: allow the keep-alive stream while a screen holds the output. */
  setKeepAwake?(on: boolean): void;
  /** v2: refcounted hold on the audio output (see holdNativeOutput). */
  holdOutput?(hold: boolean): void;
  /** v2: JSON snapshot of the bridge's state. */
  describe?(): string;
  /**
   * v3: playback speed for the clip with this id, pitch kept (MediaPlayer
   * PlaybackParams — Sonic time-stretching). Called before playClip for the
   * next clip, or with the playing clip's id to change speed mid-play.
   */
  setRate?(id: number, rate: number): void;
}

declare global {
  interface Window {
    AndroidAudio?: AndroidAudioBridge;
  }
}

type NativeEvent = 'play' | 'ended' | 'error' | 'superseded';

/** True when running inside the Android app with the audio bridge. */
export function hasNativeAudio(): boolean {
  return typeof window !== 'undefined' && !!window.AndroidAudio;
}

/** 0 without the bridge, 1 for the play/stop-only app, 2 with the tuning API, 3 with playback speed. */
export function nativeBridgeVersion(): number {
  const bridge = typeof window !== 'undefined' ? window.AndroidAudio : undefined;
  if (!bridge) return 0;
  if (typeof bridge.setRate === 'function') return 3;
  return typeof bridge.playClip === 'function' ? 2 : 1;
}

export interface NativeBridgeState {
  bridge: number;
  compression: boolean;
  /** 'on' | 'off' | 'unavailable' | 'unsupported' */
  effect: string;
  keep_awake: boolean;
  output_held: boolean;
  holds: number;
  /** Some app has the microphone open; the keep-alive pauses while it does. */
  recording_active?: boolean;
  route: string;
  volume: number;
  volume_max: number;
  cached_clips: number;
  sdk: number;
}

/** The bridge's own account of its state, or null without a v2 bridge. */
export function describeNativeBridge(): NativeBridgeState | null {
  const bridge = typeof window !== 'undefined' ? window.AndroidAudio : undefined;
  if (!bridge || typeof bridge.describe !== 'function') return null;
  try {
    return JSON.parse(bridge.describe()) as NativeBridgeState;
  } catch {
    return null;
  }
}

export function setNativeCompression(on: boolean): void {
  try {
    window.AndroidAudio?.setCompression?.(on);
  } catch {
    // Bridge gone
  }
}

export function setNativeKeepAwake(on: boolean): void {
  try {
    window.AndroidAudio?.setKeepAwake?.(on);
  } catch {
    // Bridge gone
  }
}

// Screens that play clips back to back (study, reader) hold the output so
// the app keeps it awake between clips. Refcounted here so the bridge sees
// one hold per page however many components ask.
let outputHolds = 0;

/**
 * Keep the native audio output awake until the returned release is called.
 * A no-op outside the app.
 */
export function holdNativeOutput(): () => void {
  let released = false;
  outputHolds++;
  if (outputHolds === 1) {
    try {
      window.AndroidAudio?.holdOutput?.(true);
    } catch {
      // Bridge gone
    }
  }
  return () => {
    if (released) return;
    released = true;
    outputHolds = Math.max(0, outputHolds - 1);
    if (outputHolds === 0) {
      try {
        window.AndroidAudio?.holdOutput?.(false);
      } catch {
        // Bridge gone
      }
    }
  };
}

/** Test seam: how many holds are outstanding. */
export function nativeOutputHoldCount(): number {
  return outputHolds;
}

// Ids handed to the bridge are unique across all players, so its events can
// be routed back to the right one.
let nextNativeId = 1;
const nativeListeners = new Map<number, (event: NativeEvent, stats?: NativeClipStats) => void>();
let nativeEventsHooked = false;

function hookNativeEvents() {
  if (nativeEventsHooked) return;
  nativeEventsHooked = true;
  window.addEventListener('android-audio', (raw: Event) => {
    const detail = (raw as CustomEvent<{ id?: number; event?: NativeEvent; stats?: NativeClipStats }>).detail;
    if (!detail || typeof detail.id !== 'number' || !detail.event) return;
    nativeListeners.get(detail.id)?.(detail.event, detail.stats);
  });
}

/** The clip bytes as a data: URL — the one string form the bridge can take. */
async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return `data:${blob.type || 'audio/mpeg'};base64,${btoa(binary)}`;
}

/** MediaError codes are numeric; name them so a report is readable. */
function describeMediaError(el: HTMLAudioElement): string {
  const code = el.error?.code;
  switch (code) {
    case 1:
      return 'MEDIA_ERR_ABORTED';
    case 2:
      return 'MEDIA_ERR_NETWORK';
    case 3:
      return 'MEDIA_ERR_DECODE';
    case 4:
      return 'MEDIA_ERR_SRC_NOT_SUPPORTED';
    default:
      return 'media-error';
  }
}

export function createAudioPlayer(): AudioPlayer {
  let element: HTMLAudioElement | null = null;
  let objectUrl: string | null = null;
  let playId = 0;
  let tracker: ClipTracker | null = null;
  // At most one clip per player is ever counted as active.
  let clipActive = false;
  // Native path: the bridge id of the clip in flight.
  let nativeId: number | null = null;
  // Playback speed (setRate); 1 = normal.
  let rate = 1;
  // The current clip's handlers, for onInterrupted when the bus stops it.
  let current: PlayHandlers | null = null;
  // On the bus while a clip plays or a claim is pending (playback bus, above).
  const busStop = () => {
    const interrupted = current;
    current = null;
    playId++;
    release();
    busMembers.delete(busStop);
    interrupted?.onInterrupted?.();
  };

  function markActive() {
    if (clipActive) return;
    clipActive = true;
    clipStarted();
  }

  function markInactive() {
    if (!clipActive) return;
    clipActive = false;
    clipStopped();
  }

  /** Release the current source: detach handlers, free the decoder and the blob. */
  function release() {
    markInactive();
    if (tracker) {
      tracker.finish();
      tracker = null;
    }
    if (nativeId !== null) {
      nativeListeners.delete(nativeId);
      try {
        window.AndroidAudio?.stop(nativeId);
      } catch {
        // Bridge gone (page reloading) — nothing to stop.
      }
      nativeId = null;
    }
    if (element) {
      element.onplay = null;
      element.onended = null;
      element.onerror = null;
      element.pause();
      // pause() keeps the decoder alive; clearing src and re-loading is what
      // actually frees it. load() on an empty src is a no-op in some engines.
      element.removeAttribute('src');
      try {
        element.load();
      } catch {
        // Older WebViews / test environments without a real media stack
      }
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
  }

  /**
   * Play through the native bridge. Returns false when the bridge is absent,
   * so the caller uses the element instead.
   */
  function playViaNative(id: number, source: Blob | string, handlers: PlayHandlers): boolean {
    const bridge = window.AndroidAudio;
    if (!bridge) return false;
    // A slowed clip needs a bridge that can set the speed (app with the v3
    // bridge); an older app plays it through the <audio> element instead,
    // which can — better a slower clip there than the wrong speed here.
    const nativeRate = typeof bridge.setRate === 'function';
    if (rate !== 1 && !nativeRate) return false;
    hookNativeEvents();

    const clipId = nextNativeId++;
    nativeId = clipId;
    if (nativeRate) {
      try {
        bridge.setRate!(clipId, rate);
      } catch {
        // Bridge gone — the clip plays at 1×
      }
    }
    const key = handlers.cacheKey ?? '';
    const clip = trackNativeClip(source, handlers.label ?? 'unknown');
    tracker = clip;
    markActive();

    const finish = (outcome: { ended?: boolean; error?: string; native?: NativeClipStats }) => {
      nativeListeners.delete(clipId);
      if (nativeId === clipId) nativeId = null;
      clip.finish(outcome);
      if (tracker === clip) tracker = null;
    };

    nativeListeners.set(clipId, (event, stats) => {
      if (playId !== id) return;
      if (event === 'play') {
        clip.markStarted?.();
        handlers.onPlay?.();
      } else if (event === 'ended') {
        finish({ ended: true, native: stats });
        markInactive();
        handlers.onEnded?.();
      } else if (event === 'superseded') {
        // Another player took the one native output. Not an error, and not
        // the end of the media either — but this clip is over.
        finish({ ended: false, native: stats });
        markInactive();
        handlers.onEnded?.();
      } else {
        finish({ error: 'native-error', native: stats });
        markInactive();
        handlers.onError?.();
      }
    });

    const reject = (reason: string) => {
      finish({ error: reason });
      markInactive();
      handlers.onError?.();
    };

    /**
     * Hand the bridge a payload; false means it would not take it. An empty
     * payload with a key asks a v2 bridge to play the copy it already holds.
     */
    const submit = (payload: string): boolean => {
      try {
        if (bridge.playClip) {
          return bridge.playClip(clipId, key, payload);
        }
        return bridge.play(clipId, payload);
      } catch {
        return false;
      }
    };

    const sendBytes = (blob: Blob) => {
      blobToDataUrl(blob).then(
        dataUrl => {
          if (playId !== id) return;
          if (!submit(dataUrl)) reject('native-rejected');
        },
        () => {
          if (playId !== id) return;
          reject('native-rejected');
        }
      );
    };

    if (typeof source === 'string') {
      if (!submit(source)) reject('native-rejected');
      return true;
    }

    // v2 bridge with the clip already on the device: play by key, no
    // base64 round trip. If the file vanished between the check and the
    // play (cache trim), fall through to sending the bytes.
    let cachedHit = false;
    if (key && bridge.playClip && bridge.hasClip) {
      try {
        cachedHit = bridge.hasClip(key);
      } catch {
        cachedHit = false;
      }
    }
    if (cachedHit && submit('')) {
      return true;
    }
    sendBytes(source);
    return true;
  }

  /** Play through an <audio> element. */
  function playViaElement(id: number, source: Blob | string, handlers: PlayHandlers): void {
    if (!element) {
      element = new Audio();
      livePlayers++;
    }
    const el = element;

    if (typeof source === 'string') {
      el.src = source;
    } else {
      objectUrl = URL.createObjectURL(source);
      el.src = objectUrl;
    }
    applyPlaybackRate(el, rate);

    tracker = trackClip(el, source, handlers.label ?? 'unknown');
    const clip = tracker;
    markActive();

    el.onplay = () => {
      if (playId === id) handlers.onPlay?.();
    };
    el.onended = () => {
      clip.finish({ ended: true });
      if (playId === id) markInactive();
      if (playId === id) handlers.onEnded?.();
    };
    el.onerror = () => {
      clip.finish({ error: describeMediaError(el) });
      if (playId === id) markInactive();
      if (playId === id) handlers.onError?.();
    };

    const started = el.play();
    // Older WebViews return undefined instead of a promise.
    if (started && typeof started.catch === 'function') {
      started.catch((err: unknown) => {
        // An aborted play (superseded by the next clip) is not an error.
        if (playId !== id) return;
        clip.finish({ error: err instanceof Error ? err.name : 'play-rejected' });
        markInactive();
        handlers.onError?.();
      });
    }
  }

  return {
    play(source, handlers = {}) {
      const id = ++playId;
      release();
      if (micHolds > 0) {
        // The microphone is open (holdMic): nothing plays into the take. The clip "ends" unheard.
        current = null;
        busMembers.delete(busStop);
        queueMicrotask(() => {
          if (playId === id) handlers.onEnded?.();
        });
        return id;
      }
      current = handlers;
      busMembers.add(busStop);
      if (!playViaNative(id, source, handlers)) {
        playViaElement(id, source, handlers);
      }
      return id;
    },

    stop() {
      playId++;
      current = null;
      busMembers.delete(busStop);
      release();
    },

    dispose() {
      playId++;
      current = null;
      busMembers.delete(busStop);
      release();
      if (element) {
        element = null;
        livePlayers--;
      }
    },

    claim() {
      const id = ++playId;
      current = null;
      release();
      // A clip on its way (cache lookup, TTS) is dropped by a stopAllPlayback too.
      busMembers.add(busStop);
      return id;
    },

    isCurrent(id) {
      return playId === id;
    },

    setRate(next) {
      rate = Number.isFinite(next) && next > 0 ? next : 1;
      if (element) applyPlaybackRate(element, rate);
      if (nativeId !== null) {
        try {
          window.AndroidAudio?.setRate?.(nativeId, rate);
        } catch {
          // Bridge gone
        }
      }
    },
  };
}

// ---- Media tracks: clips that pause, seek, show progress, loop or mix ----
//
// `createAudioPlayer` plays a clip start to end (through the native bridge in the Android app). The
// bridge — every version, v1 to v3 — has no pause / resume, seek, position or duration, and one
// output: a clip that is scrubbed (the reader's phrase blocks), shows its progress (chat voice and
// listening bubbles), pauses with its screen (clips), loops under a voice (the clips' music bed) or
// is a recording being previewed can't go through it. Those play through a MediaTrack: the same
// managed <audio> element (one per track, at most one object URL, released before the next source),
// the same pitch-kept speed (`applyPlaybackRate`), the live-player count and the clip diagnostics,
// and — unless `ambient` — the playback activity that background caching yields to. In the Android
// app these played through the WebView's <audio> before too; nothing changes for the bridge.

export interface TrackHandlers {
  /** Which feature is playing, for diagnostics. Defaults to 'unknown'. */
  label?: string;
  /** The clip's length is known (ms). */
  onLoaded?: (durationMs: number) => void;
  onPlay?: () => void;
  /** Paused (by `pause()`, the system, or the end). */
  onPause?: () => void;
  /** While playing, a few times a second: where it is (ms) and how long it is (ms, 0 = unknown). */
  onTime?: (positionMs: number, durationMs: number) => void;
  onEnded?: () => void;
  onError?: () => void;
}

export interface TrackOptions {
  /**
   * Background sound (the clips' music bed): never counted as "playing" — background caching
   * doesn't wait for it — and not filed in the clip diagnostics.
   */
  ambient?: boolean;
  /** Tracks of one group play one at a time: starting one pauses the others (chat voice messages). */
  group?: string;
  loop?: boolean;
  /** 0–1. */
  volume?: number;
}

export interface MediaTrack {
  /** Take a new source (a Blob → a managed object URL, or a URL), replacing the last; does not play. Speed / volume / loop stay. */
  load(source: Blob | string, handlers?: TrackHandlers): void;
  /** Play from where it is; false when there is no source or the browser refused. */
  play(): Promise<boolean>;
  pause(): void;
  /** Jump to `ms` (playing or not). */
  seek(ms: number): void;
  positionMs(): number;
  /** The clip's length in ms (0 until known). */
  durationMs(): number;
  isPaused(): boolean;
  /** Played to its end (and not restarted). */
  isEnded(): boolean;
  /** The source last loaded, as given (a URL), or null for a blob / none. */
  sourceUrl(): string | null;
  hasSource(): boolean;
  /** Playback speed, pitch kept (1 = normal). */
  setRate(rate: number): void;
  setVolume(volume: number): void;
  volume(): number;
  setLoop(on: boolean): void;
  /** Pause and drop the source (frees the decoder and the object URL). */
  unload(): void;
  /** Unload and drop the element. Call on unmount. */
  dispose(): void;
}
/** Playing tracks per group (one at a time). */
const groupPlaying = new Map<string, MediaTrack>();

function clampVolume(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
}

export function createMediaTrack(options: TrackOptions = {}): MediaTrack {
  let element: HTMLAudioElement | null = null;
  let objectUrl: string | null = null;
  let url: string | null = null;
  let source: Blob | string | null = null;
  let handlers: TrackHandlers = {};
  let tracker: ClipTracker | null = null;
  let active = false;
  let rate = 1;
  let vol = clampVolume(options.volume ?? 1);
  let loop = options.loop ?? false;

  const setActive = (on: boolean) => {
    if (options.ambient || active === on) return;
    active = on;
    if (on) clipStarted();
    else clipStopped();
  };
  const finishTracker = (outcome: { ended?: boolean; error?: string | null }) => {
    if (!tracker) return;
    tracker.finish(outcome);
    tracker = null;
  };
  const durationOf = (el: HTMLAudioElement) => (Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration * 1000) : 0);
  const leaveGroup = () => {
    if (options.group && groupPlaying.get(options.group) === track) groupPlaying.delete(options.group);
  };
  // On the bus while it may be playing (never an ambient track): the bus pauses it (onPause fires).
  const busPause = () => {
    busMembers.delete(busPause);
    element?.pause();
  };

  function ensureElement(): HTMLAudioElement {
    if (element) return element;
    const el = new Audio();
    livePlayers++;
    el.preload = 'auto';
    el.onloadedmetadata = () => handlers.onLoaded?.(durationOf(el));
    el.onplay = () => {
      setActive(true);
      if (!options.ambient && !tracker && source !== null) tracker = trackClip(el, source, handlers.label ?? 'unknown');
      handlers.onPlay?.();
    };
    el.onpause = () => {
      // The end pauses too: onended files that one.
      if (!el.ended) {
        finishTracker({ ended: false });
        setActive(false);
        leaveGroup();
      }
      handlers.onPause?.();
    };
    el.ontimeupdate = () => handlers.onTime?.(Math.round(el.currentTime * 1000), durationOf(el));
    el.onended = () => {
      finishTracker({ ended: true });
      setActive(false);
      leaveGroup();
      handlers.onEnded?.();
    };
    el.onerror = () => {
      if (source === null) return; // unload() clearing the source
      finishTracker({ error: describeMediaError(el) });
      setActive(false);
      leaveGroup();
      handlers.onError?.();
    };
    element = el;
    return el;
  }

  function releaseSource() {
    finishTracker({ ended: false });
    setActive(false);
    leaveGroup();
    source = null;
    url = null;
    if (element) {
      element.pause();
      element.removeAttribute('src');
      try {
        element.load();
      } catch {
        // No media stack (tests, old WebViews)
      }
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
  }

  const track: MediaTrack = {
    load(next, nextHandlers = {}) {
      releaseSource();
      handlers = nextHandlers;
      const el = ensureElement();
      source = next;
      if (typeof next === 'string') {
        url = next;
        el.src = next;
      } else {
        objectUrl = URL.createObjectURL(next);
        el.src = objectUrl;
      }
      el.loop = loop;
      el.volume = vol;
      applyPlaybackRate(el, rate);
    },
    async play() {
      const el = element;
      if (!el || source === null) return false;
      // The microphone is open (holdMic): nothing starts. The music bed (ambient) may.
      if (!options.ambient && micHolds > 0) return false;
      if (!options.ambient) busMembers.add(busPause);
      if (options.group) {
        const other = groupPlaying.get(options.group);
        if (other && other !== track) other.pause();
        groupPlaying.set(options.group, track);
      }
      applyPlaybackRate(el, rate);
      try {
        const started = el.play();
        // Older WebViews return undefined instead of a promise.
        if (started && typeof started.then === 'function') await started;
        return true;
      } catch {
        leaveGroup();
        return false;
      }
    },
    pause() {
      element?.pause();
    },
    seek(ms) {
      if (!element || source === null) return;
      try {
        element.currentTime = Math.max(0, ms) / 1000;
      } catch {
        // Not seekable yet
      }
    },
    positionMs: () => (element && source !== null ? Math.round(element.currentTime * 1000) : 0),
    durationMs: () => (element && source !== null ? durationOf(element) : 0),
    isPaused: () => !element || element.paused,
    isEnded: () => !!element && source !== null && element.ended,
    sourceUrl: () => url,
    hasSource: () => source !== null,
    setRate(next) {
      rate = Number.isFinite(next) && next > 0 ? next : 1;
      if (element) applyPlaybackRate(element, rate);
    },
    setVolume(next) {
      vol = clampVolume(next);
      if (element) element.volume = vol;
    },
    volume: () => vol,
    setLoop(on) {
      loop = on;
      if (element) element.loop = on;
    },
    unload() {
      releaseSource();
    },
    dispose() {
      busMembers.delete(busPause);
      releaseSource();
      handlers = {};
      if (element) {
        const el = element;
        el.onloadedmetadata = null;
        el.onplay = null;
        el.onpause = null;
        el.ontimeupdate = null;
        el.onended = null;
        el.onerror = null;
        element = null;
        livePlayers--;
      }
    },
  };
  return track;
}
