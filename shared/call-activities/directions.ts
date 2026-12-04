/**
 * 🧭 Directions (city walk) — the parts the call needs everywhere (the picker, the room, the tile
 * shell): the games on offer, the activity ids, the walker's POSE (a light message, never part of
 * the state machine) and its validation. The cities themselves (shared/directions/) are only loaded
 * by the room and by the game's lazy chunk. docs/VIDEO_CALLS.md "In-call activities → Directions".
 */
import type { ActivitySession, DirectionsPlace } from './types';

export const DIRECTIONS_ACTIVITY_PREFIX = 'directions:';
export const directionsActivityId = (cityId: string) => `${DIRECTIONS_ACTIVITY_PREFIX}${cityId}`;
export function directionsCityId(activityId: string): string | null {
  if (!activityId.startsWith(DIRECTIONS_ACTIVITY_PREFIX)) return null;
  const id = activityId.slice(DIRECTIONS_ACTIVITY_PREFIX.length);
  return /^[a-z0-9-]{1,40}$/.test(id) ? id : null;
}

/** The picker's rows, easy → hard (kept in step with shared/directions/cities.ts by its test). */
export const DIRECTIONS_GAMES: { city: string; level: 'easy' | 'medium' | 'hard'; title: string; title_zh: string; summary: string }[] = [
  { city: 'clocktower', level: 'easy', title: 'Clock Tower Street', title_zh: '钟楼街', summary: 'One main street and a cross street — short trips, the basic words.' },
  { city: 'pagoda', level: 'medium', title: 'Pagoda Quarter', title_zh: '塔前街', summary: 'A small grid with an alley, the temple steps and a footbridge.' },
  { city: 'tvtower', level: 'hard', title: 'TV Tower District', title_zh: '电视塔区', summary: 'Irregular blocks, a park, an underpass and two look-alike corners.' },
];

export const DIRECTIONS_LEVEL_LABEL: Record<'easy' | 'medium' | 'hard', string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

/** The place of the current round (null when the session isn't a directions one / is out of range). */
export function directionsPlace(s: Pick<ActivitySession, 'spec' | 'data' | 'round'>): DirectionsPlace | null {
  if (s.spec.kind !== 'directions') return null;
  const i = s.data.spot ?? s.round;
  return s.spec.places[i] ?? null;
}

// ------------------------------------------------------------------ the walker's pose

/**
 * Where the walker is and looks: [x, y, z, yaw, pitch] (metres, radians; see shared/directions/world.ts).
 * Sent by the walker ~10 times a second while moving (once a second when still), relayed by the room to
 * the other person only, never stored. The guide's view and map read it.
 */
export type DirectionsPose = [number, number, number, number, number];

/** The fastest the room relays poses: a burst of `POSE_BURST`, then one per `POSE_MIN_INTERVAL_MS`. */
export const POSE_MIN_INTERVAL_MS = 60;
export const POSE_BURST = 8;
/** The walker's client sends at most this often while moving (and `POSE_IDLE_MS` when still). */
export const POSE_SEND_MS = 100;
export const POSE_IDLE_MS = 1000;
/** A raw `pose` message longer than this is dropped unread. */
export const MAX_POSE_MESSAGE_CHARS = 400;

const LIMIT = 2000;

/** A valid pose, rounded (cm / mrad), or null. Yaw is wrapped to (−π, π], pitch clamped to ±1.55. */
export function sanitizePose(raw: unknown): DirectionsPose | null {
  if (!Array.isArray(raw) || raw.length !== 5) return null;
  const n = raw.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN));
  if (n.some((v) => Number.isNaN(v))) return null;
  const [x, y, z, yaw, pitch] = n;
  if (Math.abs(x) > LIMIT || Math.abs(z) > LIMIT || y < -100 || y > 300) return null;
  if (Math.abs(yaw) > 1000 || Math.abs(pitch) > 10) return null;
  let w = yaw % (2 * Math.PI);
  if (w > Math.PI) w -= 2 * Math.PI;
  if (w <= -Math.PI) w += 2 * Math.PI;
  const r = (v: number, k: number) => Math.round(v * k) / k;
  return [r(x, 100), r(y, 100), r(z, 100), r(w, 1000), r(Math.max(-1.55, Math.min(1.55, pitch)), 1000)];
}

/**
 * The room's rate limit for one socket: a small token bucket (`POSE_BURST` tokens, refilled one per
 * `POSE_MIN_INTERVAL_MS`). Pure: returns the new bucket and whether this pose may pass.
 */
export function poseBucket(prev: { tokens: number; at: number } | undefined, now: number): { bucket: { tokens: number; at: number }; ok: boolean } {
  const base = prev ?? { tokens: POSE_BURST, at: now };
  const refill = Math.max(0, now - base.at) / POSE_MIN_INTERVAL_MS;
  const tokens = Math.min(POSE_BURST, base.tokens + refill);
  if (tokens < 1) return { bucket: { tokens, at: now }, ok: false };
  return { bucket: { tokens: tokens - 1, at: now }, ok: true };
}
