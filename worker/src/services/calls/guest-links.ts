/**
 * 🔗 Guest links for video calls (docs/VIDEO_CALLS.md "Guest links") — the D1 side.
 *
 * - A LINK belongs to one host and one of his own live solo calls. Its token is 256 bits from the
 *   CSPRNG; only its SHA-256 is stored (`token_hash`). It works for GUEST_LINK_TTL_MS (2 h) unless
 *   the host revokes it, and admits at most `max_guests` people (seats claimed atomically).
 * - A GUEST is one person who opened the link and typed a name. Joining the lobby gives them a
 *   CREDENTIAL (`gc_` + 256 random bits; only its SHA-256 stored) that works only on the guest
 *   endpoints of THAT call and dies with the link (expiry / revocation) or when the host declines /
 *   removes them. It is not a session: `getSessionWithUser` never matches it, so every authed route
 *   answers 401 (routes/__tests__/guest-calls.test.ts walks them all).
 * - Lookups go by the hash (an index), then the stored hash is compared in constant time.
 * - Nothing here logs a token, a credential or a name.
 */
import {
  GUEST_CREDENTIAL_PREFIX,
  GUEST_LINK_TTL_MS,
  GUEST_TOKEN_BYTES,
  MAX_GUEST_JOINS_PER_LINK,
  clampMaxGuests,
  guestLinkState,
  hostFirstName,
  isGuestTokenShaped,
  sanitizeGuestName,
  type GuestLinkState,
} from '@shared/calls';

export class GuestLinkError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 | 410 | 429,
    /** For the guest page: which friendly message to show. */
    readonly reason?: GuestLinkState | 'ended' | 'invalid' | 'declined' | 'removed',
  ) {
    super(message);
  }
}

export interface GuestLinkRow {
  id: string;
  call_id: string;
  host_id: string;
  token_hash: string;
  max_guests: number;
  admitted_count: number;
  created_at: number;
  expires_at: number;
  revoked_at: number | null;
}

export interface CallGuestRow {
  id: string;
  link_id: string;
  call_id: string;
  display_name: string;
  credential_hash: string;
  status: 'waiting' | 'admitted' | 'declined' | 'removed';
  created_at: number;
  admitted_at: number | null;
  invite_id: string | null;
}

/** What the host's apps see of a link (never its hash). */
export interface GuestLinkView {
  id: string;
  call_id: string;
  max_guests: number;
  admitted_count: number;
  created_at: number;
  expires_at: number;
  revoked_at: number | null;
  state: GuestLinkState;
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A fresh 256-bit secret from the CSPRNG, base64url (43 characters). */
export function newGuestSecret(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(GUEST_TOKEN_BYTES)));
}

/** SHA-256 of a secret, hex. */
export async function sha256Hex(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Equal strings, compared without an early exit (the time doesn't depend on where they differ). */
export function timingSafeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function viewOfLink(row: GuestLinkRow, now = Date.now()): GuestLinkView {
  return {
    id: row.id,
    call_id: row.call_id,
    max_guests: row.max_guests,
    admitted_count: row.admitted_count,
    created_at: row.created_at,
    expires_at: row.expires_at,
    revoked_at: row.revoked_at,
    state: guestLinkState(row, now),
  };
}

interface CallBits {
  id: string;
  created_by: string;
  relationship_id: string | null;
  status: string;
}

async function callBits(db: D1Database, callId: string): Promise<CallBits | null> {
  return db.prepare('SELECT id, created_by, relationship_id, status FROM calls WHERE id = ?').bind(callId).first<CallBits>();
}

/**
 * The host's own live SOLO call (a guest link is never for a tutor relationship's call: its board,
 * activities and lesson data are the two people's, and the call already has its second person).
 */
export async function requireHostCall(db: D1Database, hostId: string, callId: string): Promise<CallBits> {
  const call = await callBits(db, callId);
  if (!call || call.created_by !== hostId) throw new GuestLinkError('Call not found', 404);
  if (call.relationship_id) throw new GuestLinkError('Guest links are for your own calls — start one from Video calls → Call with a guest', 400);
  if (call.status !== 'live') throw new GuestLinkError('This call has ended', 409);
  return call;
}

/**
 * A new link for the host's call. Any link the call still had is turned off first (returned in
 * `revoked`, so the caller can disconnect its guests): one working link per call.
 */
export async function createGuestLink(
  db: D1Database,
  hostId: string,
  callId: string,
  maxGuestsRaw: unknown,
  now = Date.now(),
): Promise<{ link: GuestLinkView; token: string; revoked: string[] }> {
  await requireHostCall(db, hostId, callId);
  // The links this turns off (their guests are disconnected by the caller).
  const active = await db.prepare('SELECT id FROM call_guest_links WHERE call_id = ? AND revoked_at IS NULL').bind(callId).all<{ id: string }>();
  const revoked = (active.results ?? []).map((r) => r.id);
  const token = newGuestSecret();
  const row: GuestLinkRow = {
    id: crypto.randomUUID(),
    call_id: callId,
    host_id: hostId,
    token_hash: await sha256Hex(token),
    max_guests: clampMaxGuests(maxGuestsRaw),
    admitted_count: 0,
    created_at: now,
    expires_at: now + GUEST_LINK_TTL_MS,
    revoked_at: null,
  };
  // One transaction: the old links off AND the new one in, or neither (the partial unique index
  // idx_call_guest_links_one_on refuses a second link with revoked_at NULL for the call).
  await db.batch([
    db.prepare('UPDATE call_guest_links SET revoked_at = ? WHERE call_id = ? AND revoked_at IS NULL').bind(now, callId),
    db
      .prepare(
        `INSERT INTO call_guest_links (id, call_id, host_id, token_hash, max_guests, admitted_count, created_at, expires_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, NULL)`,
      )
      .bind(row.id, row.call_id, row.host_id, row.token_hash, row.max_guests, row.created_at, row.expires_at),
  ]);
  return { link: viewOfLink(row, now), token, revoked };
}

/** The call's link that still works (null = none) — never the token (only its hash is kept). */
export async function currentGuestLink(db: D1Database, hostId: string, callId: string, now = Date.now()): Promise<GuestLinkView | null> {
  const row = await db
    .prepare('SELECT * FROM call_guest_links WHERE call_id = ? AND host_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1')
    .bind(callId, hostId, now)
    .first<GuestLinkRow>();
  return row ? viewOfLink(row, now) : null;
}

/** Every link of the call that was turned off (the room is told again — idempotent — on each revoke). */
export async function revokedCallLinks(db: D1Database, callId: string): Promise<string[]> {
  const res = await db.prepare('SELECT id FROM call_guest_links WHERE call_id = ? AND revoked_at IS NOT NULL ORDER BY created_at DESC LIMIT 50').bind(callId).all<{ id: string }>();
  return (res.results ?? []).map((r) => r.id);
}

/** Turn off every link of the call that is still on; returns their ids. */
export async function revokeCallLinks(db: D1Database, hostId: string, callId: string, now = Date.now()): Promise<string[]> {
  const res = await db
    .prepare('UPDATE call_guest_links SET revoked_at = ? WHERE call_id = ? AND host_id = ? AND revoked_at IS NULL RETURNING id')
    .bind(now, callId, hostId)
    .all<{ id: string }>();
  return (res.results ?? []).map((r) => r.id);
}

/** The link a token opens (null = no such link). By the hash's index, then a constant-time compare. */
export async function linkForToken(db: D1Database, token: unknown): Promise<GuestLinkRow | null> {
  if (!isGuestTokenShaped(token)) return null;
  const hash = await sha256Hex(token);
  const row = await db.prepare('SELECT * FROM call_guest_links WHERE token_hash = ?').bind(hash).first<GuestLinkRow>();
  if (!row || !timingSafeEqual(row.token_hash, hash)) return null;
  return row;
}

async function hostName(db: D1Database, hostId: string): Promise<string> {
  const u = await db.prepare('SELECT name FROM users WHERE id = ?').bind(hostId).first<{ name: string | null }>();
  return hostFirstName(u?.name);
}

/** What the guest page shows before asking a name: whose call, and whether the link still works. */
export async function peekGuestLink(db: D1Database, token: unknown, now = Date.now()): Promise<{ host: string; expires_at: number }> {
  const row = await linkForToken(db, token);
  if (!row) throw new GuestLinkError('This link doesn’t work', 404, 'invalid');
  const host = await hostName(db, row.host_id);
  await assertLinkOpen(db, row, now, host);
  return { host, expires_at: row.expires_at };
}

async function assertLinkOpen(db: D1Database, row: GuestLinkRow, now: number, host: string): Promise<void> {
  const state = guestLinkState(row, now);
  if (state !== 'active') throw Object.assign(new GuestLinkError(`This link is ${state}`, 410, state), { host });
  const call = await callBits(db, row.call_id);
  if (!call || call.status !== 'live') throw Object.assign(new GuestLinkError('The call has ended', 410, 'ended'), { host });
}

export interface LobbyTicket {
  credential: string;
  guest_id: string;
  call_id: string;
  host: string;
  name: string;
  expires_at: number;
}

/**
 * Into the lobby: a guest row with the typed name and a fresh credential (returned once; only its
 * hash is kept). The link must still work and its call be live; a link makes at most
 * MAX_GUEST_JOINS_PER_LINK lobby entries (a declined person may try again — not for ever).
 */
export async function joinGuestLobby(db: D1Database, token: unknown, nameRaw: unknown, now = Date.now()): Promise<LobbyTicket> {
  const row = await linkForToken(db, token);
  if (!row) throw new GuestLinkError('This link doesn’t work', 404, 'invalid');
  const host = await hostName(db, row.host_id);
  await assertLinkOpen(db, row, now, host);
  const name = sanitizeGuestName(nameRaw);
  if (!name) throw new GuestLinkError('Type your name first', 400);
  const credential = `${GUEST_CREDENTIAL_PREFIX}${newGuestSecret()}`;
  const id = crypto.randomUUID();
  // One statement: the cap can't be raced past by parallel joins.
  const res = await db
    .prepare(
      `INSERT INTO call_guests (id, link_id, call_id, display_name, credential_hash, status, created_at)
       SELECT ?, ?, ?, ?, ?, 'waiting', ?
        WHERE (SELECT COUNT(*) FROM call_guests WHERE link_id = ?) < ?`,
    )
    .bind(id, row.id, row.call_id, name, await sha256Hex(credential), now, row.id, MAX_GUEST_JOINS_PER_LINK)
    .run();
  if ((res.meta?.changes ?? 0) === 0) throw Object.assign(new GuestLinkError('This link has been used too many times', 410, 'full'), { host });
  return { credential, guest_id: id, call_id: row.call_id, host, name, expires_at: row.expires_at };
}

export interface GuestSeat {
  guest: CallGuestRow;
  link: GuestLinkRow;
  host: string;
  callLive: boolean;
}

/** The guest a credential belongs to (null = none). By the hash's index, then a constant-time compare. */
export async function guestForCredential(db: D1Database, credential: string | null): Promise<GuestSeat | null> {
  if (!credential || !credential.startsWith(GUEST_CREDENTIAL_PREFIX) || !isGuestTokenShaped(credential.slice(GUEST_CREDENTIAL_PREFIX.length))) return null;
  const hash = await sha256Hex(credential);
  const guest = await db.prepare('SELECT * FROM call_guests WHERE credential_hash = ?').bind(hash).first<CallGuestRow>();
  if (!guest || !timingSafeEqual(guest.credential_hash, hash)) return null;
  return seatOf(db, guest);
}

/** A guest's seat by id — for the room socket, whose one-minute ticket already proved the credential. */
export async function guestSeatById(db: D1Database, guestId: string, callId: string): Promise<GuestSeat | null> {
  const guest = await db.prepare('SELECT * FROM call_guests WHERE id = ? AND call_id = ?').bind(guestId, callId).first<CallGuestRow>();
  return guest ? seatOf(db, guest) : null;
}

async function seatOf(db: D1Database, guest: CallGuestRow): Promise<GuestSeat | null> {
  const link = await db.prepare('SELECT * FROM call_guest_links WHERE id = ?').bind(guest.link_id).first<GuestLinkRow>();
  if (!link || link.call_id !== guest.call_id) return null;
  const call = await callBits(db, guest.call_id);
  return { guest, link, host: await hostName(db, link.host_id), callLive: call?.status === 'live' };
}

/**
 * Why a guest's credential can't be used now (null = it can). A credential dies with its link
 * (expired / revoked), the call ending, or the host declining / removing the guest. `full` never
 * stops a guest who already holds a seat.
 */
export function seatProblem(seat: GuestSeat, now = Date.now()): GuestLinkError | null {
  const state = guestLinkState(seat.link, now);
  if (state === 'revoked' || state === 'expired') return new GuestLinkError(`This link is ${state}`, 410, state);
  if (!seat.callLive) return new GuestLinkError('The call has ended', 410, 'ended');
  if (seat.guest.status === 'declined') return new GuestLinkError('Not let in', 403, 'declined');
  if (seat.guest.status === 'removed') return new GuestLinkError('Removed from the call', 403, 'removed');
  if (seat.guest.status === 'waiting' && state === 'full') return new GuestLinkError('This link has been used', 410, 'full');
  return null;
}

/**
 * Take a seat for a waiting guest (the host admitted them). One UPDATE claims it only while the link
 * is on, not expired and has a seat left — two admits can't both take the last one. A guest already
 * admitted keeps their seat (a rejoin). → 'ok' | the link's state that stopped it | 'gone'.
 */
export async function admitGuest(db: D1Database, guestId: string, linkId: string, now = Date.now()): Promise<'ok' | 'expired' | 'revoked' | 'full' | 'gone'> {
  const guest = await db.prepare('SELECT status FROM call_guests WHERE id = ? AND link_id = ?').bind(guestId, linkId).first<{ status: string }>();
  if (!guest) return 'gone';
  if (guest.status === 'admitted') return 'ok';
  if (guest.status !== 'waiting') return 'gone';
  const claim = await db
    .prepare(
      `UPDATE call_guest_links SET admitted_count = admitted_count + 1
        WHERE id = ? AND revoked_at IS NULL AND expires_at > ? AND admitted_count < max_guests`,
    )
    .bind(linkId, now)
    .run();
  if ((claim.meta?.changes ?? 0) === 0) {
    const link = await db.prepare('SELECT * FROM call_guest_links WHERE id = ?').bind(linkId).first<GuestLinkRow>();
    if (!link) return 'gone';
    const state = guestLinkState(link, now);
    return state === 'active' ? 'full' : state;
  }
  await db.prepare(`UPDATE call_guests SET status = 'admitted', admitted_at = ? WHERE id = ? AND status = 'waiting'`).bind(now, guestId).run();
  return 'ok';
}

/** The host turned a waiting guest away / removed one from the call (their credential stops working). */
export async function closeGuestSeat(db: D1Database, guestId: string, callId: string, status: 'declined' | 'removed'): Promise<void> {
  const from = status === 'declined' ? `('waiting')` : `('waiting', 'admitted')`;
  await db.prepare(`UPDATE call_guests SET status = ? WHERE id = ? AND call_id = ? AND status IN ${from}`).bind(status, guestId, callId).run();
}

/** The call's guests for its log / the host's invite button (names only — never a credential hash). */
export async function listCallGuests(db: D1Database, callId: string): Promise<Array<Pick<CallGuestRow, 'id' | 'display_name' | 'status' | 'created_at' | 'admitted_at'> & { invited: boolean }>> {
  const rows = await db
    .prepare('SELECT id, display_name, status, created_at, admitted_at, invite_id FROM call_guests WHERE call_id = ? ORDER BY created_at')
    .bind(callId)
    .all<Pick<CallGuestRow, 'id' | 'display_name' | 'status' | 'created_at' | 'admitted_at' | 'invite_id'>>();
  return (rows.results ?? []).map(({ invite_id, ...r }) => ({ ...r, invited: !!invite_id }));
}

/** Rows of a call's guests and links (deleting a call). */
export function deleteGuestRowsStatements(db: D1Database, callId: string): D1PreparedStatement[] {
  return [db.prepare('DELETE FROM call_guests WHERE call_id = ?').bind(callId), db.prepare('DELETE FROM call_guest_links WHERE call_id = ?').bind(callId)];
}
