/**
 * 🎉 Party games (docs/PARTY_GAMES.md) — the D1 side: making a room and its guest link, finding a room by the link's
 * token. The token is a 256-bit bearer secret like the in-person games' (services/in-person.ts): only its SHA-256 is
 * stored, it travels in the link's FRAGMENT and in a POST body, never in a URL the worker sees, and is never logged.
 */
import { PARTY_TTL_MS, isPartySecret } from '@shared/party';
import { hashSecret, newSecret } from '../in-person';

export interface PartyRoomRow {
  id: string;
  host_id: string;
  token_hash: string;
  created_at: number;
  expires_at: number;
  ended_at: number | null;
}

export const partyOpen = (row: Pick<PartyRoomRow, 'ended_at' | 'expires_at'>, now = Date.now()): boolean => row.ended_at === null && row.expires_at > now;

export async function getPartyRow(db: D1Database, id: string): Promise<PartyRoomRow | null> {
  if (!/^[\w-]{1,64}$/.test(id)) return null;
  return db.prepare('SELECT * FROM party_rooms WHERE id = ?').bind(id).first<PartyRoomRow>();
}

/** His room, or null (anyone else's room reads as not there). */
export async function ownPartyRow(db: D1Database, hostId: string, id: string): Promise<PartyRoomRow | null> {
  const row = await getPartyRow(db, id);
  return row && row.host_id === hostId ? row : null;
}

/** His open room, if there is one (one party at a time). */
export async function openPartyOf(db: D1Database, hostId: string, now = Date.now()): Promise<PartyRoomRow | null> {
  return db.prepare('SELECT * FROM party_rooms WHERE host_id = ? AND ended_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1').bind(hostId, now).first<PartyRoomRow>();
}

export async function createParty(db: D1Database, hostId: string, now = Date.now()): Promise<{ row: PartyRoomRow; token: string }> {
  const token = newSecret();
  const row: PartyRoomRow = { id: crypto.randomUUID(), host_id: hostId, token_hash: await hashSecret(token), created_at: now, expires_at: now + PARTY_TTL_MS, ended_at: null };
  // Yesterday's rooms are nothing any more.
  await db.batch([
    db.prepare('DELETE FROM party_rooms WHERE host_id = ? AND expires_at < ?').bind(hostId, now - 86_400_000),
    db.prepare('INSERT INTO party_rooms (id, host_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').bind(row.id, hostId, row.token_hash, now, row.expires_at),
  ]);
  return { row, token };
}

/** Which link a ticket came by: enough of the token's hash to tell a replaced link's ticket from the current one's. */
export const partyLinkMark = (row: Pick<PartyRoomRow, 'token_hash'>): string => row.token_hash.slice(0, 16);

/** A new link: the old one stops working (phones already in the room stay — they have their own seat key). */
export async function rotatePartyToken(db: D1Database, id: string): Promise<string> {
  const token = newSecret();
  await db.prepare('UPDATE party_rooms SET token_hash = ? WHERE id = ?').bind(await hashSecret(token), id).run();
  return token;
}

export async function partyForToken(db: D1Database, token: unknown, now = Date.now()): Promise<PartyRoomRow | null> {
  if (!isPartySecret(token)) return null;
  const row = await db.prepare('SELECT * FROM party_rooms WHERE token_hash = ?').bind(await hashSecret(token)).first<PartyRoomRow>();
  return row && partyOpen(row, now) ? row : null;
}

export async function markPartyEnded(db: D1Database, id: string, now = Date.now()): Promise<void> {
  await db.prepare('UPDATE party_rooms SET ended_at = COALESCE(ended_at, ?) WHERE id = ?').bind(now, id).run();
}
