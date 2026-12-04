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

export type DirectionsLevel = 'easy' | 'medium' | 'hard' | 'expert';

/** The picker's rows, easy → expert (kept in step with shared/directions/cities.ts by its test). */
export const DIRECTIONS_GAMES: { city: string; level: DirectionsLevel; title: string; title_zh: string; summary: string; night?: boolean }[] = [
  { city: 'clocktower', level: 'easy', title: 'Clock Tower Street', title_zh: '钟楼街', summary: 'One main street and a cross street — short trips, the basic words.' },
  { city: 'pagoda', level: 'medium', title: 'Pagoda Quarter', title_zh: '塔前街', summary: 'A small grid with an alley, the temple steps and a footbridge.' },
  { city: 'tvtower', level: 'hard', title: 'TV Tower District', title_zh: '电视塔区', summary: 'Irregular blocks, a park, an underpass and two look-alike corners.' },
  { city: 'riverside', level: 'hard', title: 'Riverside District', title_zh: '滨江新区', summary: 'A river with two ways across, a roundabout, metro exits A / B, a park with a pavilion, two milk-tea shops, a Ferris wheel.' },
  { city: 'hutong', level: 'expert', title: 'Drum Tower Hutongs', title_zh: '鼓楼胡同', summary: 'A maze of grey alleys with dead ends, two corner shops with the same sign, a lake and a stone bridge — the walls hide the tower.' },
  { city: 'nightmarket', level: 'expert', title: 'Compound & Night Market', title_zh: '幸福小区·夜市', summary: 'At night: a walled compound with three gates and six look-alike blocks, a lantern-lit night market, a metro under the road.', night: true },
];

export const DIRECTIONS_LEVEL_LABEL: Record<DirectionsLevel, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' };

/** The place of the current round (null when the session isn't a directions one / is out of range). */
export function directionsPlace(s: Pick<ActivitySession, 'spec' | 'data' | 'round'>): DirectionsPlace | null {
  if (s.spec.kind !== 'directions') return null;
  const i = s.data.spot ?? s.round;
  return s.spec.places[i] ?? null;
}

// ------------------------------------------------------------------ the walker's pose

/**
 * Where the walker is and looks: [x, y, z, yaw, pitch] (metres, radians; see shared/directions/world.ts),
 * plus, optionally, how he moves: 0 on foot, 1 on a bike, 2 on an e-scooter (`RIDE_CODE`; older clients
 * send 5 numbers = on foot). Sent by the walker ~10 times a second while moving (once a second when
 * still), relayed by the room to the other person only, never stored. The guide's view and map read it.
 */
export type DirectionsPose = [number, number, number, number, number, number?];

/** The ride a pose says he is on (`null` = on foot). */
export function poseRide(p: DirectionsPose | null | undefined): 'bike' | 'scooter' | null {
  const m = p?.[5];
  return m === 1 ? 'bike' : m === 2 ? 'scooter' : null;
}

/** The fastest the room relays poses: a burst of `POSE_BURST`, then one per `POSE_MIN_INTERVAL_MS`. */
export const POSE_MIN_INTERVAL_MS = 60;
export const POSE_BURST = 8;
/** The walker's client sends at most this often while moving (and `POSE_IDLE_MS` when still). */
export const POSE_SEND_MS = 100;
export const POSE_IDLE_MS = 1000;
/** A raw `pose` message longer than this is dropped unread. */
export const MAX_POSE_MESSAGE_CHARS = 400;

const LIMIT = 2000;

/**
 * A valid pose, rounded (cm / mrad), or null. Yaw is wrapped to (−π, π], pitch clamped to ±1.55. A 6th
 * number (the ride: 0 / 1 / 2) is kept when it is one of those; anything else there drops the pose.
 */
export function sanitizePose(raw: unknown): DirectionsPose | null {
  if (!Array.isArray(raw) || (raw.length !== 5 && raw.length !== 6)) return null;
  const n = raw.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN));
  if (n.some((v) => Number.isNaN(v))) return null;
  const [x, y, z, yaw, pitch, ride] = n;
  if (raw.length === 6 && ride !== 0 && ride !== 1 && ride !== 2) return null;
  if (Math.abs(x) > LIMIT || Math.abs(z) > LIMIT || y < -100 || y > 300) return null;
  if (Math.abs(yaw) > 1000 || Math.abs(pitch) > 10) return null;
  let w = yaw % (2 * Math.PI);
  if (w > Math.PI) w -= 2 * Math.PI;
  if (w <= -Math.PI) w += 2 * Math.PI;
  const r = (v: number, k: number) => Math.round(v * k) / k;
  const out: DirectionsPose = [r(x, 100), r(y, 100), r(z, 100), r(w, 1000), r(Math.max(-1.55, Math.min(1.55, pitch)), 1000)];
  if (raw.length === 6 && ride !== 0) out.push(ride);
  return out;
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
