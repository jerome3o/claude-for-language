/**
 * "Listening speed" on this device (shared/study/listeningSpeed.ts; docs/AUDIO.md "Listening speed").
 *
 * The account's setting (`users.listening_speed`; `/api/auth/me` and `/api/sync/changes` carry it as
 * `listening_speed`, `PUT /api/profile/listening-speed` changes it), mirrored to localStorage so every stored card
 * clip follows it offline. `useNoteAudio` (hooks/useAudio.ts) and the Hard-mode listening exercise play each clip at
 * `playbackRateForClip(key, target)` — the target fraction of natural speech over the clip's own rate (its key).
 *
 * "Speed up slowly" moves the target by itself (a pure function of the setting and today's study day); the device
 * remembers the target it last showed (`last-seen`) so the session end screen can say once that it moved.
 */
import {
  DEFAULT_LISTENING,
  effectiveListeningTarget,
  listeningSpeedStepNote,
  normalizeListeningSpeed,
  playbackRateForClip,
  type ListeningSpeed,
} from '@shared/study/listeningSpeed';
import { studyToday } from './studyDay';

const KEY = 'listening-speed-v1';
const SEEN_KEY = 'listening-speed-seen-v1';
/** Fired on window when the cached setting changed. */
export const LISTENING_SPEED_CHANGED = 'listening-speed-changed';

let cached: ListeningSpeed | null = null;

export function readListeningSpeed(): ListeningSpeed {
  if (cached) return cached;
  let s: ListeningSpeed = { ...DEFAULT_LISTENING };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw !== null) s = normalizeListeningSpeed(raw);
  } catch { /* storage unavailable */ }
  cached = s;
  return s;
}

/**
 * Store the server's value: a setting, null (= the default), or a user / sync payload carrying `listening_speed`.
 * A payload without the field leaves the cache alone (an older server).
 */
export function writeListeningSpeed(src: ListeningSpeed | null | { listening_speed?: unknown } | undefined): void {
  let value: unknown;
  if (src === null) value = null;
  else if (src && typeof src === 'object' && 'listening_speed' in src) value = (src as { listening_speed?: unknown }).listening_speed ?? null;
  else if (src && typeof src === 'object' && 'ramp' in src) value = src;
  else return;
  const next = normalizeListeningSpeed(value);
  const before = JSON.stringify(readListeningSpeed());
  cached = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  if (before !== JSON.stringify(next) && typeof window !== 'undefined') {
    try { window.dispatchEvent(new CustomEvent(LISTENING_SPEED_CHANGED, { detail: next })); } catch { /* no window events */ }
  }
}

/** The target fraction of natural speech today (null = "As made"). */
export function listeningTargetToday(now: number = Date.now()): number | null {
  return effectiveListeningTarget(readListeningSpeed(), studyToday(now));
}

/** The playback rate for this clip now (1 for anything that is not a stored card clip, or "As made"). */
export function listeningRateFor(key: string | null | undefined, now: number = Date.now()): number {
  return playbackRateForClip(key, listeningTargetToday(now));
}

function readSeen(): number | null {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    if (raw === null || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

/** Remember the target he has seen / chosen (Settings saves it; the session end screen after showing its line). */
export function markListeningTargetSeen(target: number | null): void {
  try {
    if (target === null) localStorage.removeItem(SEEN_KEY);
    else localStorage.setItem(SEEN_KEY, String(target));
  } catch { /* storage unavailable */ }
}

/**
 * The session end screen's line when "Speed up slowly" moved the target since he last saw it; null = nothing to say.
 * Claims it: the line shows once per step. First time with a target and nothing seen yet → just remember it.
 */
export function claimListeningStepNote(now: number = Date.now()): string | null {
  const target = listeningTargetToday(now);
  const seen = readSeen();
  if (target === null) return null;
  if (seen === null) {
    markListeningTargetSeen(target);
    return null;
  }
  const note = listeningSpeedStepNote(target, seen);
  if (target !== seen) markListeningTargetSeen(target);
  return note;
}

/** Tests: forget the in-memory copy. */
export function resetListeningSpeedCacheForTests(): void {
  cached = null;
}
