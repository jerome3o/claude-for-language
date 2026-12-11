/**
 * 🤝 In-person games (docs/IN_PERSON_GAMES.md) — the D1 side: making a game and its guest link,
 * finding a game by the link's token, the result and the recording.
 *
 * The guest link's token is a 256-bit bearer secret. Only its SHA-256 is stored (`token_hash`), it is
 * never logged, and it travels in the link's FRAGMENT (`/play#<token>`, never sent to a server) and in a
 * POST body (`/api/play/join`) — never in a URL the worker sees. A game's link works until the host
 * ends the game or IN_PERSON_TTL_MS after it was made.
 */
import {
  IN_PERSON_TOKEN_BYTES,
  IN_PERSON_TTL_MS,
  MAX_IN_PERSON_AUDIO_BYTES,
  firstName,
  inPersonGames,
  inPersonSpec,
  isTokenShaped,
  type InPersonStatus,
  type PlayGameInfo,
} from '@shared/in-person';
import { activitySummary, sessionBest, type ActivitySession, type ActivitySummary } from '@shared/call-activities';
import type { Env } from '../types';
import { sniffAudio } from './pronunciation/audio-convert';

export const IN_PERSON_AUDIO_PREFIX = 'in-person-audio/';
/** At most this many games open (not ended, not expired) per host at once… */
export const MAX_OPEN_GAMES = 10;
/** …and this many kept in all (each may hold a recording of up to MAX_IN_PERSON_AUDIO_BYTES). */
export const MAX_KEPT_GAMES = 500;

export class InPersonError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 | 410 | 413 | 415,
  ) {
    super(message);
  }
}

export interface InPersonRow {
  id: string;
  host_id: string;
  activity_id: string;
  kind: string;
  token_hash: string;
  guest_name: string | null;
  status: InPersonStatus;
  record: number;
  /** 🇨🇳 Chinese only (migration 0191). */
  chinese_only?: number;
  created_at: number;
  started_at: number | null;
  ended_at: number | null;
  expires_at: number;
  session_id: string | null;
  summary_json: string | null;
  best_stars: number | null;
  audio_key: string | null;
  audio_mime: string | null;
  audio_bytes: number | null;
  audio_ms: number | null;
}

/** What the host's app sees of a game (never the token hash). */
export interface InPersonGameView {
  id: string;
  activity_id: string;
  kind: string;
  title: string;
  title_zh: string | null;
  emoji: string;
  guest_name: string | null;
  status: InPersonStatus;
  record: boolean;
  /** 🇨🇳 Chinese only: English costs a round a star (the host's phone listens). */
  chinese_only: boolean;
  created_at: number;
  started_at: number | null;
  ended_at: number | null;
  expires_at: number;
  best_stars: number | null;
  summary: ActivitySummary | null;
  has_audio: boolean;
  audio_ms: number | null;
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A fresh 256-bit secret, base64url (43 characters). */
export function newSecret(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(IN_PERSON_TOKEN_BYTES)));
}

/** SHA-256 of a secret, hex. */
export async function hashSecret(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function isExpired(row: Pick<InPersonRow, 'status' | 'expires_at'>, now = Date.now()): boolean {
  return row.status === 'ended' || row.expires_at <= now;
}

function parseSummary(json: string | null): ActivitySummary | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as ActivitySummary;
  } catch {
    return null;
  }
}

export function viewOf(row: InPersonRow, now = Date.now()): InPersonGameView {
  const game = inPersonGames().find((g) => g.id === row.activity_id);
  const status: InPersonStatus = row.status !== 'ended' && row.expires_at <= now ? 'ended' : row.status;
  return {
    id: row.id,
    activity_id: row.activity_id,
    kind: row.kind,
    title: game?.title ?? row.activity_id,
    title_zh: game?.title_zh ?? null,
    emoji: game?.emoji ?? '🎲',
    guest_name: row.guest_name,
    status,
    record: row.record === 1,
    chinese_only: row.chinese_only === 1,
    created_at: row.created_at,
    started_at: row.started_at,
    ended_at: row.ended_at,
    expires_at: row.expires_at,
    best_stars: row.best_stars,
    summary: parseSummary(row.summary_json),
    has_audio: !!row.audio_key,
    audio_ms: row.audio_ms,
  };
}

/** What the guest page is told about the game (no user data beyond the host's first name). */
export function gameInfoOf(row: Pick<InPersonRow, 'activity_id' | 'record' | 'chinese_only'>, hostName: string): PlayGameInfo | null {
  const spec = inPersonSpec(row.activity_id);
  const game = inPersonGames().find((g) => g.id === row.activity_id);
  if (!spec || !game) return null;
  return {
    activity_id: spec.id,
    title: spec.title,
    title_zh: spec.title_zh ?? null,
    emoji: game.emoji,
    summary: spec.summary,
    guest_role: spec.role_names[spec.tutor_role],
    host_name: firstName(hostName) || 'Your partner',
    record: row.record === 1,
    chinese_only: row.chinese_only === 1,
    transcribed: spec.kind !== 'roleplay' && spec.kind !== 'review',
  };
}

/** The host's first name for the guest page: the account's name, never its e-mail. */
export async function hostFirstName(db: D1Database, hostId: string): Promise<string> {
  const u = await db.prepare('SELECT name FROM users WHERE id = ?').bind(hostId).first<{ name: string | null }>();
  return firstName(u?.name) || 'Your partner';
}

export async function getRow(db: D1Database, id: string): Promise<InPersonRow | null> {
  if (!/^[\w-]{1,64}$/.test(id)) return null;
  return db.prepare('SELECT * FROM in_person_games WHERE id = ?').bind(id).first<InPersonRow>();
}

/** The host's own game (404 for anyone else's). */
export async function requireOwnGame(db: D1Database, hostId: string, id: string): Promise<InPersonRow> {
  const row = await getRow(db, id);
  if (!row || row.host_id !== hostId) throw new InPersonError('Game not found', 404);
  return row;
}

/** Make a game: a row and a guest token (returned once, stored hashed). */
export async function createInPersonGame(db: D1Database, hostId: string, activityId: unknown, record: boolean, now = Date.now(), chineseOnly = false): Promise<{ row: InPersonRow; token: string }> {
  const spec = inPersonSpec(activityId);
  if (!spec) throw new InPersonError('That game can’t be played in person', 400);
  const counts = await db
    .prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status != 'ended' AND expires_at > ? THEN 1 ELSE 0 END) AS open FROM in_person_games WHERE host_id = ?")
    .bind(now, hostId)
    .first<{ total: number; open: number | null }>();
  if ((counts?.open ?? 0) >= MAX_OPEN_GAMES) throw new InPersonError(`You have ${MAX_OPEN_GAMES} games waiting — end one first`, 409);
  if ((counts?.total ?? 0) >= MAX_KEPT_GAMES) throw new InPersonError(`You have ${MAX_KEPT_GAMES} games kept — delete some old ones first`, 409);
  const token = newSecret();
  const row: InPersonRow = {
    id: crypto.randomUUID(),
    host_id: hostId,
    activity_id: spec.id,
    kind: spec.kind,
    token_hash: await hashSecret(token),
    guest_name: null,
    status: 'waiting',
    record: record ? 1 : 0,
    chinese_only: chineseOnly ? 1 : 0,
    created_at: now,
    started_at: null,
    ended_at: null,
    expires_at: now + IN_PERSON_TTL_MS,
    session_id: null,
    summary_json: null,
    best_stars: null,
    audio_key: null,
    audio_mime: null,
    audio_bytes: null,
    audio_ms: null,
  };
  await db
    .prepare('INSERT INTO in_person_games (id, host_id, activity_id, kind, token_hash, status, record, chinese_only, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(row.id, hostId, row.activity_id, row.kind, row.token_hash, row.status, row.record, row.chinese_only ?? 0, now, row.expires_at)
    .run();
  return { row, token };
}

/** A new link for a game that is still open (the old one stops working). */
export async function rotateToken(db: D1Database, hostId: string, id: string, now = Date.now()): Promise<string> {
  const row = await requireOwnGame(db, hostId, id);
  if (isExpired(row, now)) throw new InPersonError('This game has ended', 410);
  const token = newSecret();
  await db.prepare('UPDATE in_person_games SET token_hash = ? WHERE id = ?').bind(await hashSecret(token), id).run();
  return token;
}

/** The open game a guest token belongs to (null = no such link, or it has ended / expired). */
export async function gameForToken(db: D1Database, token: unknown, now = Date.now()): Promise<InPersonRow | null> {
  if (!isTokenShaped(token)) return null;
  const row = await db.prepare('SELECT * FROM in_person_games WHERE token_hash = ?').bind(await hashSecret(token)).first<InPersonRow>();
  if (!row || isExpired(row, now)) return null;
  return row;
}

export async function listInPersonGames(db: D1Database, hostId: string, limit = 30): Promise<InPersonGameView[]> {
  const rows = await db.prepare('SELECT * FROM in_person_games WHERE host_id = ? ORDER BY created_at DESC LIMIT ?').bind(hostId, Math.max(1, Math.min(100, limit))).all<InPersonRow>();
  const now = Date.now();
  return (rows.results ?? []).map((r) => viewOf(r, now));
}

/** The guest pressed Ready: the game is playing. */
export async function markPlaying(db: D1Database, id: string, sessionId: string, guestName: string, now = Date.now()): Promise<void> {
  await db
    .prepare("UPDATE in_person_games SET status = 'playing', started_at = COALESCE(started_at, ?), session_id = ?, guest_name = ? WHERE id = ? AND status != 'ended'")
    .bind(now, sessionId, guestName || null, id)
    .run();
}

/** Keep the session's result (its summary and best play). */
export async function saveResult(db: D1Database, id: string, session: ActivitySession): Promise<void> {
  const best = sessionBest(session);
  await db
    .prepare('UPDATE in_person_games SET summary_json = ?, best_stars = ?, session_id = ? WHERE id = ?')
    .bind(JSON.stringify(activitySummary(session)), best ? best.stars : null, session.session_id, id)
    .run();
}

export async function markEnded(db: D1Database, id: string, now = Date.now()): Promise<void> {
  await db.prepare("UPDATE in_person_games SET status = 'ended', ended_at = COALESCE(ended_at, ?) WHERE id = ?").bind(now, id).run();
}

const AUDIO_EXT: Record<string, { ext: string; mime: string }> = {
  webm: { ext: 'webm', mime: 'audio/webm' },
  ogg: { ext: 'ogg', mime: 'audio/ogg' },
  mp4: { ext: 'm4a', mime: 'audio/mp4' },
  wav: { ext: 'wav', mime: 'audio/wav' },
};

/** Store the host's recording of a game (replacing an earlier one). */
export async function storeInPersonAudio(
  env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>,
  hostId: string,
  id: string,
  bytes: Uint8Array,
  durationMs: number | null,
): Promise<{ key: string; mime: string; bytes: number }> {
  const row = await requireOwnGame(env.DB, hostId, id);
  if (row.record !== 1) throw new InPersonError('This game was made without recording', 409);
  if (bytes.byteLength === 0) throw new InPersonError('No audio', 400);
  if (bytes.byteLength > MAX_IN_PERSON_AUDIO_BYTES) throw new InPersonError('The recording is too long to keep', 413);
  const kind = AUDIO_EXT[sniffAudio(bytes)];
  if (!kind) throw new InPersonError('Not an audio file this app records (webm, ogg, m4a, wav)', 415);
  const key = `${IN_PERSON_AUDIO_PREFIX}${hostId}/${id}.${kind.ext}`;
  if (row.audio_key && row.audio_key !== key) await env.AUDIO_BUCKET.delete(row.audio_key).catch(() => undefined);
  await env.AUDIO_BUCKET.put(key, bytes, { httpMetadata: { contentType: kind.mime } });
  const ms = durationMs !== null && Number.isFinite(durationMs) && durationMs > 0 ? Math.round(Math.min(durationMs, 24 * 3600_000)) : null;
  await env.DB.prepare('UPDATE in_person_games SET audio_key = ?, audio_mime = ?, audio_bytes = ?, audio_ms = ? WHERE id = ?').bind(key, kind.mime, bytes.byteLength, ms, id).run();
  return { key, mime: kind.mime, bytes: bytes.byteLength };
}

/** The owner-only media route's object (null = not theirs / no audio). */
export async function inPersonAudioFor(db: D1Database, userId: string, id: string): Promise<{ key: string; mime: string } | null> {
  const row = await getRow(db, id);
  if (!row || row.host_id !== userId || !row.audio_key) return null;
  return { key: row.audio_key, mime: row.audio_mime ?? 'audio/webm' };
}

/** Delete a game and its recording (the host's own). */
export async function deleteInPersonGame(env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>, hostId: string, id: string): Promise<void> {
  const row = await requireOwnGame(env.DB, hostId, id);
  if (row.audio_key) await env.AUDIO_BUCKET.delete(row.audio_key).catch(() => undefined);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM in_person_games WHERE id = ?').bind(id),
    // 🕘 Its row in his game history.
    env.DB.prepare("DELETE FROM game_plays WHERE source = 'in_person' AND source_id = ?").bind(id),
    // 🎲 Its game feedback (kept under the game's id).
    env.DB.prepare('DELETE FROM call_game_feedback WHERE call_id = ? AND user_id = ?').bind(id, hostId),
  ]);
}
