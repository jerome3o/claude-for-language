/**
 * "Listening speed" (Settings → Listening & voices; docs/AUDIO.md "Listening speed", docs/STUDY_SESSION.md): how fast every
 * STORED card clip — the word, the card's sentence, sentence-set sentences, the Sentence round, listening cards —
 * plays on the device, as a FRACTION OF NATURAL SPEECH (MiniMax's scale: 1 = its natural rate). Applied at playback
 * with the pitch kept (web `applyPlaybackRate`, Lab `PlaybackParams.setSpeed(x).setPitch(1f)`): free, instant,
 * offline; no clip is ever remade for it.
 *
 * Clips are made at different rates — 0.6 until Dec 2026, the admin's `card_speed` (0.8) since, or whatever speed
 * one sentence was given (🔁 New audio → pick a speed) — so the device plays each at `target / its own rate`
 * (clamped 0.5–2). A clip's rate travels in its R2 key (`generated/<id>_<rand>-r80.mp3`, worker
 * `getUniqueAudioKey`); a key without it is an older clip, made at 0.6.
 *
 * Default = "As made" (`target` null): every clip plays as it was made — the older clips at 60 % (today's
 * experience, nothing changes), the newer ones at 80 % (what he asked for when the house speed went up). Moving the
 * slider sets one target for all of them.
 *
 * "Speed up slowly": +3 points of natural speech (≈ +0.05× at 60 %) every 14 study days (the study day turns over
 * at the account's rollover hour, shared/study/studyDay.ts) since `ramp_from`, never past `ramp_max`. Turning it on
 * while "As made" starts it at 60 % (the speed of nearly every clip he has). The step is computed, never stored;
 * the session end screen says once when it moved ("Audio is now 63% of natural speech — change in Settings").
 *
 * The account's setting is `users.listening_speed` (JSON, NULL = the default; migration 0192), carried by
 * `/api/auth/me` and `/api/sync/changes` as `listening_speed`, changed by `PUT /api/profile/listening-speed`.
 *
 * Ported to the Lab app (core ListeningSpeed.kt), parity-tested (parity/fixtures/listening-speed.ts).
 */

/** The slider: 50 % – 100 % of natural speech, in 5-point steps (stored on a 1-point grid). */
export const LISTENING_TARGET_MIN = 0.5;
export const LISTENING_TARGET_MAX = 1;
export const LISTENING_TARGET_STEP = 0.05;

/** The rate of a stored clip whose key does not say (made before Dec 2026): the old card speed. */
export const LEGACY_CLIP_RATE = 0.6;
/** Where the slider sits while "As made", and where "Speed up slowly" starts from then. */
export const AS_MADE_START_TARGET = 0.6;

/** The device's playback rate stays inside this (pitch-kept time-stretch beyond it sounds wrong). */
export const PLAYBACK_RATE_MIN = 0.5;
export const PLAYBACK_RATE_MAX = 2;

/** "Speed up slowly": this many points of natural speech … */
export const LISTENING_RAMP_STEP = 0.03;
/** … every this many study days … */
export const LISTENING_RAMP_EVERY_DAYS = 14;
/** … up to this (his own max; the default). */
export const DEFAULT_LISTENING_RAMP_MAX = 0.85;

export interface ListeningSpeed {
  /** The fraction of natural speech every stored clip plays at; null = "As made" (each clip as it was made). */
  target: number | null;
  /** "Speed up slowly" on. */
  ramp: boolean;
  /** The ramp never goes past this. */
  ramp_max: number;
  /** The study day (YYYY-MM-DD) the ramp counts from: when it was turned on or the slider last moved. */
  ramp_from: string | null;
}

export const DEFAULT_LISTENING: ListeningSpeed = {
  target: null,
  ramp: false,
  ramp_max: DEFAULT_LISTENING_RAMP_MAX,
  ramp_from: null,
};

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

function num(x: unknown): number {
  return typeof x === 'number' ? x : typeof x === 'string' && x.trim() !== '' ? Number(x) : NaN;
}

/** A target on the 1-point grid inside 50 % – 100 %. Not a number → null. */
export function snapListeningTarget(x: unknown): number | null {
  const n = num(x);
  if (!Number.isFinite(n)) return null;
  const clamped = Math.min(LISTENING_TARGET_MAX, Math.max(LISTENING_TARGET_MIN, n));
  return Number((Math.round(clamped * 100) / 100).toFixed(2));
}

function isDayKey(v: unknown): v is string {
  return typeof v === 'string' && DAY_KEY.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`));
}

/**
 * Whatever is stored (the JSON column, a sync payload, localStorage — an object or its JSON text) → a valid
 * setting. Anything unreadable → the default, never a throw.
 */
export function normalizeListeningSpeed(raw: unknown): ListeningSpeed {
  let v: unknown = raw;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return { ...DEFAULT_LISTENING };
    }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ...DEFAULT_LISTENING };
  const o = v as Record<string, unknown>;
  const target = o.target === null || o.target === undefined ? null : snapListeningTarget(o.target);
  const ramp_max = snapListeningTarget(o.ramp_max) ?? DEFAULT_LISTENING_RAMP_MAX;
  // The ramp needs a target to move.
  const ramp = o.ramp === true && target !== null;
  const ramp_from = ramp && isDayKey(o.ramp_from) ? o.ramp_from : null;
  return { target, ramp, ramp_max, ramp_from };
}

/** Is this the default (stored as NULL)? */
export function isDefaultListeningSpeed(s: ListeningSpeed): boolean {
  return s.target === null && !s.ramp && s.ramp_max === DEFAULT_LISTENING_RAMP_MAX;
}

/** Whole days from one study-day key to another (negative when `to` is earlier; NaN for a bad key). */
export function dayKeysBetween(from: string, to: string): number {
  if (!isDayKey(from) || !isDayKey(to)) return NaN;
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** The target in effect today (null = "As made"): the set one, plus the ramp's steps so far (capped) when on. */
export function effectiveListeningTarget(s: ListeningSpeed, todayKey: string): number | null {
  if (s.target === null) return null;
  const base = snapListeningTarget(s.target) as number;
  if (!s.ramp || !s.ramp_from) return base;
  const days = dayKeysBetween(s.ramp_from, todayKey);
  if (!Number.isFinite(days) || days <= 0) return base;
  const steps = Math.floor(days / LISTENING_RAMP_EVERY_DAYS);
  const cap = Math.max(base, snapListeningTarget(s.ramp_max) ?? DEFAULT_LISTENING_RAMP_MAX);
  return snapListeningTarget(Math.min(cap, base + steps * LISTENING_RAMP_STEP));
}

/** The ramp's next step (target + days until it), or null (off, "As made", or already at its max). */
export function nextListeningStep(s: ListeningSpeed, todayKey: string): { target: number; in_days: number } | null {
  if (!s.ramp || !s.ramp_from || s.target === null) return null;
  const now = effectiveListeningTarget(s, todayKey) as number;
  const cap = Math.max(snapListeningTarget(s.target) as number, snapListeningTarget(s.ramp_max) ?? DEFAULT_LISTENING_RAMP_MAX);
  if (now >= cap) return null;
  const days = dayKeysBetween(s.ramp_from, todayKey);
  if (!Number.isFinite(days)) return null;
  const inDays = LISTENING_RAMP_EVERY_DAYS - (Math.max(0, days) % LISTENING_RAMP_EVERY_DAYS);
  return { target: snapListeningTarget(Math.min(cap, now + LISTENING_RAMP_STEP)) as number, in_days: inDays };
}

/**
 * The setting after he moves the slider / flips the toggle / sets the max / goes back to "As made" today. The target
 * becomes what he hears now (`target` given → that; else today's effective target, so turning the ramp off keeps
 * what it reached; turning it on while "As made" starts at 60 %), and the ramp counts from today.
 */
export function changeListeningSpeed(
  s: ListeningSpeed,
  todayKey: string,
  change: { target?: number | null; ramp?: boolean; ramp_max?: number },
): ListeningSpeed {
  const ramp_max = change.ramp_max !== undefined ? snapListeningTarget(change.ramp_max) ?? s.ramp_max : s.ramp_max;
  if (change.target === null) return { target: null, ramp: false, ramp_max, ramp_from: null };
  let target = change.target !== undefined ? snapListeningTarget(change.target) : effectiveListeningTarget(s, todayKey);
  const ramp = change.ramp ?? s.ramp;
  if (target === null && ramp) target = AS_MADE_START_TARGET;
  const on = ramp && target !== null;
  return { target, ramp: on, ramp_max, ramp_from: on && isDayKey(todayKey) ? todayKey : null };
}

/** "65%" (the target as a whole percentage). */
export function listeningPercent(target: number): string {
  return `${Math.round(target * 100)}%`;
}

/** The setting in plain words: "65% of natural speech", or the "As made" line. */
export function listeningSpeedWords(target: number | null): string {
  if (target === null) return 'As made — each clip at the speed it was made';
  return target >= 1 ? 'Natural speech (100%)' : `${listeningPercent(target)} of natural speech`;
}

/**
 * The session end screen's one quiet line when the ramp moved the target up since the device last said so
 * (`lastSeen` = the target it last showed / he last chose; null = never — nothing to say).
 */
export function listeningSpeedStepNote(effective: number | null, lastSeen: number | null): string | null {
  if (effective === null || lastSeen === null || !Number.isFinite(lastSeen)) return null;
  if (effective <= lastSeen + 1e-9) return null;
  return `Audio is now ${listeningPercent(effective)} of natural speech — change in Settings`;
}

/** An R2 key as stored or as an `/api/audio/…` path / URL → the bare key. */
function bareKey(key: string): string {
  return key.split('?')[0].replace(/^https?:\/\/[^/]+/, '').replace(/^\/?api\/audio\//, '').replace(/^\//, '');
}

/**
 * The rate a STORED card clip (an R2 `generated/…` key) was made at: the `-r<percent>` its key carries
 * (`generated/n1_ab12-r80.mp3` → 0.8), else 0.6 (an older clip). Null = not a stored card clip (a person's
 * recording, a tutor's model take, a TTS blob).
 */
export function clipRateFromKey(key: string | null | undefined): number | null {
  if (!key) return null;
  const k = bareKey(key);
  if (!k.startsWith('generated/')) return null;
  const m = /-r(\d{2,3})\.[a-z0-9]+$/.exec(k);
  if (!m) return LEGACY_CLIP_RATE;
  const r = Number(m[1]) / 100;
  return r >= 0.5 && r <= 2 ? r : LEGACY_CLIP_RATE;
}

/** The `-r<percent>` part a new clip's key carries for its generation rate (worker getUniqueAudioKey). */
export function clipRateKeySuffix(rate: number): string {
  return Number.isFinite(rate) && rate >= 0.5 && rate <= 2 ? `-r${Math.round(rate * 100)}` : '';
}

/**
 * The playback rate for a clip: `target / the clip's own rate`, clamped 0.5–2, two decimals. 1 for "As made", or
 * for anything that is not a stored card clip.
 */
export function playbackRateForClip(key: string | null | undefined, target: number | null): number {
  if (target === null) return 1;
  const clipRate = clipRateFromKey(key);
  if (clipRate === null) return 1;
  const r = Math.min(PLAYBACK_RATE_MAX, Math.max(PLAYBACK_RATE_MIN, target / clipRate));
  return Number((Math.round(r * 100) / 100).toFixed(2));
}

/** `PUT /api/profile/listening-speed { listening_speed: {…} | null }` → the value to store (null = default). */
export function pickListeningSpeedUpdate(body: unknown): { value: ListeningSpeed | null; problems: string[] } {
  if (!body || typeof body !== 'object' || !('listening_speed' in body)) {
    return { value: null, problems: ['listening_speed is required (an object, or null for the default)'] };
  }
  const raw = (body as { listening_speed: unknown }).listening_speed;
  if (raw === null) return { value: null, problems: [] };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { value: null, problems: ['listening_speed must be an object or null'] };
  const o = raw as Record<string, unknown>;
  const problems: string[] = [];
  if (o.target !== undefined && o.target !== null && (typeof o.target !== 'number' || !Number.isFinite(o.target))) problems.push('target must be a number or null');
  if (o.ramp !== undefined && typeof o.ramp !== 'boolean') problems.push('ramp must be true or false');
  if (o.ramp_max !== undefined && (typeof o.ramp_max !== 'number' || !Number.isFinite(o.ramp_max))) problems.push('ramp_max must be a number');
  if (o.ramp_from !== undefined && o.ramp_from !== null && !isDayKey(o.ramp_from)) problems.push('ramp_from must be a YYYY-MM-DD study day');
  if (problems.length) return { value: null, problems };
  const value = normalizeListeningSpeed(o);
  return { value: isDefaultListeningSpeed(value) ? null : value, problems: [] };
}
