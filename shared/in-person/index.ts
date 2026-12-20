/**
 * 🤝 In-person games (docs/IN_PERSON_GAMES.md): any two-person game of the in-call games menu
 * (shared/call-activities) played on two phones side by side — at a lesson, at a café — without a
 * video call. The learner (the HOST, signed in) picks a game and shows a QR code / sends a link;
 * the other person (the GUEST) opens a public web page (`/play#<token>`, no account, no app),
 * reads the recording notice, presses Ready — and the game starts. The host's phone records the
 * audio of the game (its own device, uploaded in the background like a study recording).
 *
 * The game state is the call engine's ActivitySession, reduced by `reduceActivity` in a small
 * PlayRoom Durable Object (worker/src/durable/play-room.ts) — every existing game works unchanged.
 *
 * Privacy: the session never carries a real user id. The two people are the pseudo ids `host` and
 * `guest`; the room maps `host` back to the learner only when it records his best (call_game_bests).
 * The guest sees the host's FIRST name only.
 */

import {
  findActivity,
  menuGames,
  startActivity,
  type ActivityAction,
  type ActivitySession,
  type ActivitySpec,
  type DirectionsPose,
  type MenuGame,
} from '../call-activities';
import { buildDirectionsSpec } from '../directions/spec';

/** The pseudo user ids in an in-person session (never a real user id). */
export const IN_PERSON_HOST = 'host';
export const IN_PERSON_GUEST = 'guest';
export type InPersonSide = typeof IN_PERSON_HOST | typeof IN_PERSON_GUEST;
/**
 * 🇬🇧 Who an English flag is from in person: ONE phone (the host's) hears both people and the room, and it can't tell who
 * spoke, so the room writes the host's flags as said by "someone" (`names[IN_PERSON_SOMEONE] = 'someone'`).
 */
export const IN_PERSON_SOMEONE = 'someone';
/** The caveat shown with the Chinese-only switch and every English flag in person. */
export const IN_PERSON_ENGLISH_CAVEAT = '🎙 One phone in a room — background noise can trip this.';

/** The guest link's secret: 32 random bytes (256 bits), base64url → 43 characters. */
export const IN_PERSON_TOKEN_BYTES = 32;
/** A game can be joined / played for this long after it was made (then it ends by itself). */
export const IN_PERSON_TTL_MS = 4 * 60 * 60 * 1000;
/** The guest's first name (optional). */
export const MAX_GUEST_NAME = 30;
/** A guest frame / host frame larger than this is dropped unread. */
export const MAX_PLAY_MESSAGE_CHARS = 4000;
/** The kept recording of one game (≈ 4 h of 32 kbit/s Opus). */
export const MAX_IN_PERSON_AUDIO_BYTES = 60 * 1024 * 1024;
/** Where the guest page lives (the token rides in the fragment, which never reaches a server log). */
export const IN_PERSON_GUEST_PATH = '/play';

/** The guest link for a token, on the web app at `origin`. */
export function guestLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${IN_PERSON_GUEST_PATH}#${token}`;
}

/** A token as the guest page reads it from its fragment (`#<token>` / `#t=<token>`); null = not a token. */
export function tokenFromHash(hash: string): string | null {
  const raw = hash.replace(/^#/, '').replace(/^t=/, '').trim();
  return isTokenShaped(raw) ? raw : null;
}

/** 43 base64url characters (what `IN_PERSON_TOKEN_BYTES` random bytes encode to). */
export function isTokenShaped(s: unknown): s is string {
  return typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s);
}

/** The guest's key (handed to the first device that joins, so only it can come back): same shape. */
export const isGuestKeyShaped = isTokenShaped;

/** The first word of a display name ("Jerome Swannack" → "Jerome"), never an e-mail; '' when there is none. */
export function firstName(name: string | null | undefined): string {
  const s = (name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim();
  if (!s || s.includes('@')) return '';
  return s.split(/\s+/)[0].slice(0, MAX_GUEST_NAME);
}

/** The guest's name as typed: control characters and angle brackets out, spaces collapsed, at most MAX_GUEST_NAME. */
export function sanitizeGuestName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f-\u009f<>​-‏‪-‮⁦-⁩]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_GUEST_NAME)
    .trim();
}

/**
 * The games that can be played in person: every game of the menu — the turn-based ones, the live 🛋️ Arrange
 * the room, and the 🧭 3D city walks (web only: the walker's pose is relayed like in a call). Not Review
 * together (it needs a tutor and a student), not a tutor's prepared one-off, and not 🗺️ China map (its guide's clues
 * are kept off the namer's screen — one shared phone can't do that).
 */
export function inPersonGames(): MenuGame[] {
  return menuGames().filter((g) => g.kind !== 'geography');
}

let ids: Set<string> | null = null;
export function isInPersonGame(activityId: unknown): activityId is string {
  if (typeof activityId !== 'string') return false;
  ids ??= new Set(inPersonGames().map((g) => g.id));
  return ids.has(activityId);
}

/** The spec of an in-person game (null = not one). */
export function inPersonSpec(activityId: unknown): ActivitySpec | null {
  return isInPersonGame(activityId) ? (findActivity(activityId) ?? buildDirectionsSpec(activityId)) : null;
}

/**
 * Start the session: the GUEST takes the spec's `tutor_role` (the console / the describer… — what the
 * tutor plays in a call; they're the one who already speaks Chinese), the learner the other role. The
 * learner is the HOST: he alone restarts, resets a round and swaps roles (the engine's `mayAct`).
 */
export function startInPerson(spec: ActivitySpec, o: { sessionId: string; hostName: string; guestName: string; now: number; chineseOnly?: boolean }): ActivitySession {
  const s = startActivity(spec, {
    sessionId: o.sessionId,
    starter: IN_PERSON_GUEST,
    tutor: IN_PERSON_GUEST,
    present: [IN_PERSON_HOST],
    names: { [IN_PERSON_HOST]: o.hostName || 'Host', [IN_PERSON_GUEST]: o.guestName || 'Guest' },
    now: o.now,
    chineseOnly: o.chineseOnly === true,
  });
  // 🇬🇧 "someone" says the English flags (one phone can't tell who spoke).
  return { ...s, host: IN_PERSON_HOST, ...(s.chinese_only ? { names: { ...s.names, [IN_PERSON_SOMEONE]: 'someone' } } : {}) };
}

/**
 * 🇬🇧 The host's English flag as the room keeps it: said by "someone" (one phone can't tell who spoke). Every other session
 * change is untouched. `before` is the session the action was applied to.
 */
export function attributeInPersonEnglish(before: ActivitySession, after: ActivitySession): ActivitySession {
  const old = before.english?.length ?? 0;
  const list = after.english ?? [];
  if (list.length <= old) return after;
  return { ...after, english: list.map((f, i) => (i >= old && f.by === IN_PERSON_HOST ? { ...f, by: IN_PERSON_SOMEONE } : f)) };
}

/**
 * 🎲 What a finished round sends from the host's phone in person (null = nothing to check): everything the one mic heard
 * during it (both people and the room — the feedback is told so), his typed dictation answer, and the round's English
 * flags (said by "someone"; dismissed ones out).
 */
export function inPersonRoundToSend(
  s: Pick<ActivitySession, 'spec' | 'results' | 'english'>,
  round: number,
  speech: readonly string[],
): { heard: string; english: string[] } | null {
  const result = s.results.find((r) => r.round === round);
  if (!result || result.skipped) return null;
  const typed = s.spec.kind === 'dictation' && result.by === IN_PERSON_HOST && typeof result.answer === 'string' ? result.answer : '';
  const heard = [...speech, typed].map((t) => t.trim()).filter(Boolean).join(' ');
  const english = (s.english ?? []).filter((f) => f.round === round && !f.dismissed_by).map((f) => f.text);
  return heard || english.length ? { heard, english } : null;
}

/** The session with `host` mapped to the learner's real id (for his best at the game; the guest stays `guest`). */
export function sessionForRecord<S extends Pick<ActivitySession, 'roles'>>(s: S, hostUserId: string): S {
  const map = (id: string) => (id === IN_PERSON_HOST ? hostUserId : id);
  return { ...s, roles: { a: map(s.roles.a), b: map(s.roles.b) } };
}

// ------------------------------------------------------------------ guest actions

/**
 * The action types a player may send (everything in ActivityAction but Review together's, which is never
 * played in person). The engine decides who may send which (`mayAct`); this only checks the SHAPE, so a
 * hostile frame can't reach the reducer with a field of the wrong type or a huge string.
 */
const ACTION_FIELDS: Record<string, Record<string, 'string' | 'number' | 'boolean' | 'role' | 'string?' | 'number?' | 'boolean?' | 'number|null?' | 'points'>> = {
  next: {},
  skip: {},
  reset_round: {},
  swap_roles: {},
  restart: {},
  finish: {},
  pick: { option: 'string' },
  ask: {},
  play_audio: {},
  reveal: {},
  mark: { correct: 'boolean' },
  draft: { text: 'string' },
  submit: {},
  place: { tile: 'number' },
  unplace: { tile: 'number' },
  clear_tiles: {},
  said: {},
  fill: { cell: 'string', value: 'string' },
  line_done: {},
  line_back: {},
  arrange_move: { item: 'string', x: 'number', y: 'number', r: 'number?', under: 'boolean?' },
  arrange_remove: { item: 'string' },
  booking_set: { field: 'string', value: 'string' },
  numbers_level: { level: 'string' },
  numbers_go: { seconds: 'number|null?' },
  numbers_answer: { value: 'string' },
  numbers_skip: {},
  numbers_end: {},
  errand_set: { field: 'string', value: 'string' },
  haggle_offer: { side: 'role', price: 'number' },
  haggle_deal: {},
  haggle_walk: {},
  bill_tick: { strategy: 'string', on: 'boolean' },
  bill_end: { payer: 'string' },
  scenario_set: { field: 'string', value: 'string' },
  showme_go: {},
  showme_mark: { ok: 'boolean' },
  showme_end: {},
  twenty_reply: { reply: 'string' },
  twenty_undo: {},
  twenty_got: {},
  twenty_guess: { text: 'string' },
  twenty_give_up: {},
  shop_item: { name: 'string', price: 'number' },
  shop_remove: { item: 'string' },
  shop_offer: { item: 'string', side: 'role', price: 'number' },
  shop_deal: { item: 'string' },
  shop_assign: { item: 'string', want: 'number' },
  draw_stroke: { c: 'number', p: 'points' },
  draw_undo: {},
  draw_clear: {},
  draw_tick: { item: 'string', on: 'boolean' },
  // 🇬🇧 Chinese only: the host's phone reports English (the room refuses it from the guest); either dismisses a flag.
  english: { text: 'string', words: 'number' },
  english_dismiss: { id: 'string' },
};

/** Most numbers a `points` field may carry (✏️ a stroke: DRAW_MAX_POINTS x, y pairs). */
export const MAX_ACTION_POINTS = 128;

/** Longest string field an action may carry (a dictation draft is MAX_DRAFT_CHARS = 120; ids are short). */
export const MAX_ACTION_STRING = 200;

/**
 * A client's action, checked for shape: a known type, exactly its fields with the right types, strings at most
 * MAX_ACTION_STRING, finite numbers. `fill`'s value may also be null (clears the cell). Null = refused.
 */
export function sanitizePlayAction(raw: unknown): ActivityAction | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const type = r.type;
  if (typeof type !== 'string' || !Object.prototype.hasOwnProperty.call(ACTION_FIELDS, type)) return null;
  const fields = ACTION_FIELDS[type];
  const out: Record<string, unknown> = { type };
  for (const [k, kind] of Object.entries(fields)) {
    const v = r[k];
    const optional = kind.endsWith('?');
    if (v === undefined) {
      if (optional) continue;
      if (type === 'fill' && k === 'value') return null;
      return null;
    }
    if (type === 'fill' && k === 'value' && v === null) {
      out[k] = null;
      continue;
    }
    switch (kind) {
      case 'string':
        if (typeof v !== 'string' || v.length > MAX_ACTION_STRING) return null;
        break;
      case 'number':
      case 'number?':
        if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e9) return null;
        break;
      case 'number|null?':
        if (v !== null && (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e9)) return null;
        break;
      case 'boolean':
      case 'boolean?':
        if (typeof v !== 'boolean') return null;
        break;
      case 'role':
        if (v !== 'a' && v !== 'b') return null;
        break;
      case 'points':
        // ✏️ A stroke's points: an array of finite numbers, size-capped (the engine checks they're on the canvas).
        if (!Array.isArray(v) || v.length > MAX_ACTION_POINTS || !v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e9)) return null;
        out[k] = v.slice();
        continue;
      default:
        return null;
    }
    out[k] = v;
  }
  return out as ActivityAction;
}

// ------------------------------------------------------------------ the room

/** Where a game is. `waiting`: made, the guest hasn't pressed Ready; `playing`; `ended` (by the host, or expired). */
export type InPersonStatus = 'waiting' | 'playing' | 'ended';

/** The lobby as both sides see it. */
export interface PlayLobby {
  status: InPersonStatus;
  /** The guest's page is open (their socket is connected). */
  guest_here: boolean;
  guest_ready: boolean;
  guest_name: string;
  /** A second device tried the link while the seat was taken (the host may let it in instead). */
  knocks: number;
  /** The host's phone is connected. */
  host_here: boolean;
}

/** What the game is, for the guest page before the session starts (no user data). */
export interface PlayGameInfo {
  activity_id: string;
  title: string;
  title_zh: string | null;
  emoji: string;
  summary: string;
  /** What the guest will play (the spec's role name for `tutor_role`). */
  guest_role: string;
  host_name: string;
  /** The host's phone records the audio of the game (the guest is told before Ready). */
  record: boolean;
  /** 🇨🇳 Chinese only: English costs a round a star (the host's phone listens for it). */
  chinese_only?: boolean;
  /**
   * 🎙 The host's phone transcribes what's said during the game (a scored game: 🎲 feedback on his Chinese, and the English
   * check) — the guest is told before Ready.
   */
  transcribed?: boolean;
}

/** Messages a player's page sends. */
export type PlayClientMessage =
  | { type: 'hello'; guest_key?: string; name?: string }
  | { type: 'name'; name: string }
  | { type: 'ready'; name?: string }
  | { type: 'action'; session_id: string; action: unknown }
  | { type: 'end' }
  | { type: 'ping'; t?: number }
  // 🧭 Directions: the walker's pose (~10 Hz), relayed to the other phone, never stored.
  | { type: 'pose'; session_id: string; p: DirectionsPose };

/** Messages the room sends. */
export type PlayServerMessage =
  | { type: 'welcome'; side: InPersonSide; server_time: number; game: PlayGameInfo; lobby: PlayLobby; session: ActivitySession | null; guest_key?: string }
  | { type: 'state'; server_time: number; lobby: PlayLobby; session: ActivitySession | null }
  | { type: 'refused'; reason: 'taken' | 'ended' | 'released' }
  | { type: 'pong'; t: number }
  | { type: 'pose'; session_id: string; p: DirectionsPose }
  | { type: 'error'; message: string };

/** One line for the host's lobby. */
export function lobbyLine(l: PlayLobby, game: Pick<PlayGameInfo, 'record'>): string {
  if (l.status === 'ended') return 'The game has ended.';
  if (l.status === 'playing') return l.guest_here ? 'Playing' : `${l.guest_name || 'Your partner'}’s page is closed — it carries on when they reopen the link.`;
  if (!l.guest_here) return 'Waiting for them to open the link…';
  if (!l.guest_ready) return `${l.guest_name || 'They'} opened the link — waiting for them to press Ready${game.record ? ' (they’ve been told you record)' : ''}.`;
  return 'Ready ✓ — starting…';
}
