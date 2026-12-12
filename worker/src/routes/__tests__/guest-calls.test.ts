/**
 * 🔗 Guest links for video calls (routes/guest-calls.ts, services/calls/guest-links.ts, docs/VIDEO_CALLS.md
 * "Guest links"), on real SQLite through the REAL worker (its middleware order):
 * - the token: 256 bits, only its hash stored, never accepted after expiry / revocation, unknown → 404;
 * - the host's own live SOLO call only; one working link per call;
 * - max guests: seats claimed atomically, a full link lets nobody new in;
 * - the credential: works only on the guest endpoints of its call, dies with the link / a decline / a removal;
 *   TURN only after admission;
 * - EVERY authed route of the app answers 401 to a guest credential (the walk below).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Capture every Hono app the worker builds, to walk the real app's route table (test-only; the worker is untouched).
const apps = vi.hoisted(() => [] as Array<{ routes: Array<{ method: string; path: string; handler: unknown }> }>);
vi.mock('hono', async (importOriginal) => {
  const actual = await importOriginal<typeof import('hono')>();
  class RecordedHono extends actual.Hono {
    constructor(...args: ConstructorParameters<typeof actual.Hono>) {
      super(...args);
      apps.push(this as never);
    }
  }
  return { ...actual, Hono: RecordedHono };
});

import worker from '../../index';
import { authMiddleware, isPublicRoute } from '../../middleware/auth';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import { createSession } from '../../services/auth';
import { costGroupFor, resetCostGuard } from '../../middleware/cost-guard';
import {
  admitGuest,
  closeGuestSeat,
  createGuestLink,
  guestForCredential,
  joinGuestLobby,
  linkForToken,
  seatProblem,
  sha256Hex,
  timingSafeEqual,
  GuestLinkError,
} from '../../services/calls/guest-links';
import { deleteCallRows } from '../../services/calls/store';
import { createJoinTicket, verifyJoinTicket } from '../../services/calls/ticket';
import { GUEST_LINK_TTL_MS, MAX_GUEST_JOINS_PER_LINK, guestTokenFromHash } from '@shared/calls';
import type { Env } from '../../types';

let db: SqliteD1;
let hostSession: string;
const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;

/** The CallRoom as the routes see it: what they asked of it. */
const roomCalls: Array<{ method: string; args: unknown[] }> = [];
const roomState = { inCall: true, revokeFails: false };
const fakeRoom = {
  revokeGuestLinks: async (...args: unknown[]) => {
    roomCalls.push({ method: 'revokeGuestLinks', args });
    if (roomState.revokeFails) throw new Error('room unreachable');
    return 0;
  },
  guestIceAllowed: async (...args: unknown[]) => {
    roomCalls.push({ method: 'guestIceAllowed', args });
    return roomState.inCall;
  },
  guestInvite: async (...args: unknown[]) => {
    roomCalls.push({ method: 'guestInvite', args });
    return true;
  },
  fetch: async (req: Request) => {
    roomCalls.push({ method: 'fetch', args: [Object.fromEntries([...req.headers].filter(([k]) => k.startsWith('x-')))] });
    return new Response('room', { status: 200 });
  },
};
const CALL_ROOM = { idFromName: (n: string) => n, get: () => fakeRoom };

function env(): Env {
  return { DB: db, E2E_TEST_MODE: 'true', FRONTEND_URL: 'https://app.example', CALL_ROOM } as unknown as Env;
}

async function call(method: string, path: string, opts: { auth?: string; body?: unknown; ip?: string } = {}): Promise<Response> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.auth) headers.Authorization = `Bearer ${opts.auth}`;
  if (opts.ip) headers['CF-Connecting-IP'] = opts.ip;
  const req = new Request(`http://localhost${path}`, { method, headers, body: opts.body === undefined ? (method === 'GET' || method === 'HEAD' ? undefined : '{}') : JSON.stringify(opts.body) });
  return worker.fetch(req, env(), ctx);
}

function exec(sql: string, ...params: unknown[]) {
  const stmt = db.raw.prepare(sql);
  stmt.run(params as never);
  stmt.free();
}

const T0 = Date.parse('2026-12-12T10:00:00Z');

beforeEach(async () => {
  resetCostGuard();
  roomCalls.splice(0);
  roomState.inCall = true;
  roomState.revokeFails = false;
  db = await createSqliteD1();
  exec("INSERT INTO users (id, email, google_id, name, role) VALUES ('host-1', 'host@example.com', 'g-1', 'Jordan Example', 'student')");
  exec("INSERT INTO users (id, email, google_id, name, role) VALUES ('other-1', 'other@example.com', 'g-2', 'Someone Else', 'tutor')");
  exec("INSERT INTO calls (id, relationship_id, created_by, status) VALUES ('call-solo', NULL, 'host-1', 'live')");
  exec("INSERT INTO calls (id, relationship_id, created_by, status) VALUES ('call-rel', 'rel-1', 'host-1', 'live')");
  exec("INSERT INTO calls (id, relationship_id, created_by, status) VALUES ('call-ended', NULL, 'host-1', 'ended')");
  exec("INSERT INTO calls (id, relationship_id, created_by, status) VALUES ('call-other', NULL, 'other-1', 'live')");
  hostSession = (await createSession(db, 'host-1')).id;
});

describe('the link', () => {
  it('is 256 random bits, stored only as its SHA-256, and works for two hours', async () => {
    const a = await createGuestLink(db, 'host-1', 'call-solo', 2, T0);
    const b = await createGuestLink(db, 'host-1', 'call-solo', 2, T0);
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.token).not.toBe(b.token);
    const rows = db.rows<{ token_hash: string; expires_at: number; max_guests: number }>('SELECT token_hash, expires_at, max_guests FROM call_guest_links ORDER BY created_at');
    expect(rows.map((r) => r.token_hash)).toContain(await sha256Hex(a.token));
    // The token itself is nowhere in the database.
    expect(JSON.stringify(db.rows('SELECT * FROM call_guest_links'))).not.toContain(a.token);
    expect(a.link.expires_at).toBe(T0 + GUEST_LINK_TTL_MS);
    expect(a.link.max_guests).toBe(2);
    // One working link per call: the second turned the first off (its guests are disconnected by the route).
    expect(b.revoked).toEqual([a.link.id]);
    expect((await linkForToken(db, a.token))?.revoked_at).toBe(T0);
  });

  it('only for the host’s own live solo call', async () => {
    await expect(createGuestLink(db, 'host-1', 'call-rel', 1)).rejects.toMatchObject({ status: 400 });
    await expect(createGuestLink(db, 'host-1', 'call-ended', 1)).rejects.toMatchObject({ status: 409 });
    await expect(createGuestLink(db, 'host-1', 'call-other', 1)).rejects.toMatchObject({ status: 404 });
    await expect(createGuestLink(db, 'host-1', 'nope', 1)).rejects.toMatchObject({ status: 404 });
  });

  it('compares hashes in constant time (no early exit)', () => {
    expect(timingSafeEqual('abcd', 'abcd')).toBe(true);
    expect(timingSafeEqual('abcd', 'abce')).toBe(false);
    expect(timingSafeEqual('abcd', 'abc')).toBe(false);
    expect(timingSafeEqual('', '')).toBe(true);
  });
});

describe('the guest’s endpoints', () => {
  async function newLink(max = 1) {
    const res = await call('POST', '/api/calls/call-solo/guest-link', { auth: hostSession, body: { max_guests: max } });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { url: string; link: { id: string; max_guests: number } };
    const token = guestTokenFromHash(new URL(body.url).hash)!;
    expect(new URL(body.url).pathname).toBe('/g');
    return { token, link: body.link };
  }

  it('peek → join → ticket; TURN only after admission; /me', async () => {
    const { token } = await newLink();
    const peek = await call('POST', '/api/guest-calls/peek', { body: { token } });
    expect(peek.status).toBe(200);
    expect(await peek.json()).toMatchObject({ host: 'Jordan' });

    const join = await call('POST', '/api/guest-calls/join', { body: { token, name: '  Ana ‮ Li ' } });
    expect(join.status).toBe(201);
    const lobby = (await join.json()) as { credential: string; guest_id: string; call_id: string; name: string };
    expect(lobby.credential).toMatch(/^gc_[A-Za-z0-9_-]{43}$/);
    expect(lobby.call_id).toBe('call-solo');
    expect(lobby.name).toBe('Ana Li');
    expect(JSON.stringify(db.rows('SELECT * FROM call_guests'))).not.toContain(lobby.credential);

    const ticket = await call('POST', '/api/guest-calls/ticket', { auth: lobby.credential });
    expect(ticket.status).toBe(200);
    const t = (await ticket.json()) as { ticket: string; ws_path: string };
    expect(t.ws_path).toBe('/api/guest-calls/call-solo/ws');
    // The socket route forwards the seat to the room — never the credential or the token.
    const ws = await worker.fetch(new Request(`http://localhost${t.ws_path}?ticket=${encodeURIComponent(t.ticket)}`, { headers: { Upgrade: 'websocket' } }), env(), ctx);
    expect(ws.status).toBe(200);
    const fwd = roomCalls.find((c) => c.method === 'fetch')!.args[0] as Record<string, string>;
    expect(fwd).toMatchObject({ 'x-call-id': 'call-solo', 'x-guest-id': lobby.guest_id, 'x-user-id': `guest:${lobby.guest_id}`, 'x-guest-seated': '0', 'x-guest-name': 'Ana%20Li', 'x-guest-host': 'Jordan' });
    expect(JSON.stringify(fwd)).not.toContain(lobby.credential);
    expect(JSON.stringify(fwd)).not.toContain(token);
    // A guest ticket on the members' socket route is refused.
    const wrong = await worker.fetch(new Request(`http://localhost/api/calls/call-solo/ws?ticket=${encodeURIComponent(t.ticket)}`, { headers: { Upgrade: 'websocket' } }), env(), ctx);
    expect(wrong.status).toBe(401);
    const ice = await call('POST', '/api/guest-calls/ice-servers', { auth: lobby.credential });
    expect(ice.status).toBe(403); // not let in yet: no TURN
    expect(await admitGuest(db, lobby.guest_id, (await linkForToken(db, token))!.id)).toBe('ok');
    const ice2 = await call('POST', '/api/guest-calls/ice-servers', { auth: lobby.credential });
    expect(ice2.status).toBe(200);
    expect(await ice2.json()).toMatchObject({ turn: false, ttl_s: 1800 });
    expect(roomCalls.find((x) => x.method === 'guestIceAllowed')?.args).toEqual(['call-solo', lobby.guest_id]);
    // Admitted, but not in the call right now (the room says so): no TURN.
    roomState.inCall = false;
    expect((await call('POST', '/api/guest-calls/ice-servers', { auth: lobby.credential })).status).toBe(403);
    const me = await call('GET', '/api/guest-calls/me', { auth: lobby.credential });
    expect(await me.json()).toMatchObject({ status: 'admitted', host: 'Jordan', invite_url: null });
  });

  it('an unknown / malformed token is a 404 with one answer; a session token is no guest credential', async () => {
    for (const token of ['x'.repeat(43), 'short', 42, null]) {
      const res = await call('POST', '/api/guest-calls/join', { body: { token, name: 'Ana' } });
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ reason: 'invalid' });
    }
    expect((await call('POST', '/api/guest-calls/ice-servers', { auth: hostSession })).status).toBe(401);
    expect((await call('GET', '/api/guest-calls/me', { auth: hostSession })).status).toBe(401);
  });

  it('never after expiry or revocation — and the credential dies with the link', async () => {
    const { token } = await newLink();
    const lobby = (await (await call('POST', '/api/guest-calls/join', { body: { token, name: 'Ana' } })).json()) as { credential: string };
    // Revoked: the room is told to disconnect the link's guests.
    expect((await call('DELETE', '/api/calls/call-solo/guest-link', { auth: hostSession })).status).toBe(200);
    expect(roomCalls.find((c) => c.method === 'revokeGuestLinks')?.args[0]).toBe('call-solo');
    const peek = await call('POST', '/api/guest-calls/peek', { body: { token } });
    expect(peek.status).toBe(410);
    expect(await peek.json()).toMatchObject({ reason: 'revoked', host: 'Jordan' });
    expect(await (await call('POST', '/api/guest-calls/ice-servers', { auth: lobby.credential })).json()).toMatchObject({ reason: 'revoked' });
    expect((await call('GET', '/api/guest-calls/me', { auth: lobby.credential })).status).toBe(410);

    // Expired
    const second = await newLink();
    const lobby2 = (await (await call('POST', '/api/guest-calls/join', { body: { token: second.token, name: 'Bo' } })).json()) as { credential: string };
    exec('UPDATE call_guest_links SET expires_at = ? WHERE id = ?', Date.now() - 1, second.link.id);
    const late = await call('POST', '/api/guest-calls/join', { body: { token: second.token, name: 'Cy' } });
    expect(late.status).toBe(410);
    expect(await late.json()).toMatchObject({ reason: 'expired' });
    expect((await call('POST', '/api/guest-calls/ticket', { auth: lobby2.credential })).status).toBe(410);
    expect((await call('POST', '/api/guest-calls/ice-servers', { auth: lobby2.credential })).status).toBe(410);
    const seat = await guestForCredential(db, lobby2.credential);
    expect(seatProblem(seat!)?.reason).toBe('expired');
  });

  it('a call that ended stops new guests', async () => {
    const { token } = await newLink();
    exec("UPDATE calls SET status = 'ended' WHERE id = 'call-solo'");
    const res = await call('POST', '/api/guest-calls/join', { body: { token, name: 'Ana' } });
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ reason: 'ended' });
  });

  it('a name is required and capped; the lobby of one link is capped', async () => {
    const { token } = await newLink();
    expect((await call('POST', '/api/guest-calls/join', { body: { token, name: '   ' } })).status).toBe(400);
    for (let i = 0; i < MAX_GUEST_JOINS_PER_LINK; i++) {
      expect((await call('POST', '/api/guest-calls/join', { body: { token, name: `Guest ${i}` } })).status).toBe(201);
    }
    const over = await call('POST', '/api/guest-calls/join', { body: { token, name: 'One too many' } });
    expect(over.status).toBe(410);
    expect(await over.json()).toMatchObject({ reason: 'full' });
  });
});

describe('max guests: seats', () => {
  it('a link admits exactly max_guests people; a declined / removed guest’s credential dies', async () => {
    const { token, link } = await createGuestLink(db, 'host-1', 'call-solo', 2, Date.now());
    const lobbies = [];
    for (const name of ['A', 'B', 'C']) lobbies.push(await joinGuestLobby(db, token, name));
    expect(await admitGuest(db, lobbies[0].guest_id, link.id)).toBe('ok');
    expect(await admitGuest(db, lobbies[0].guest_id, link.id)).toBe('ok'); // a rejoin keeps its seat
    expect(await admitGuest(db, lobbies[1].guest_id, link.id)).toBe('ok');
    expect(await admitGuest(db, lobbies[2].guest_id, link.id)).toBe('full');
    expect(db.rows<{ admitted_count: number }>('SELECT admitted_count FROM call_guest_links')[0].admitted_count).toBe(2);
    // Full: nobody new comes in, but the seated keep working.
    await expect(joinGuestLobby(db, token, 'D')).rejects.toMatchObject({ reason: 'full' });
    expect(seatProblem((await guestForCredential(db, lobbies[0].credential))!)).toBeNull();
    expect(seatProblem((await guestForCredential(db, lobbies[2].credential))!)?.reason).toBe('full');
    await closeGuestSeat(db, lobbies[1].guest_id, 'call-solo', 'removed');
    expect(seatProblem((await guestForCredential(db, lobbies[1].credential))!)?.reason).toBe('removed');
    await closeGuestSeat(db, lobbies[2].guest_id, 'call-solo', 'declined');
    expect(seatProblem((await guestForCredential(db, lobbies[2].credential))!)?.reason).toBe('declined');
    // A seat on another call can't be closed through this call.
    await closeGuestSeat(db, lobbies[0].guest_id, 'call-other', 'removed');
    expect(seatProblem((await guestForCredential(db, lobbies[0].credential))!)).toBeNull();
  });

  it('a revoked or expired link admits nobody', async () => {
    const { token, link } = await createGuestLink(db, 'host-1', 'call-solo', 4, Date.now());
    const a = await joinGuestLobby(db, token, 'A');
    exec('UPDATE call_guest_links SET revoked_at = ? WHERE id = ?', Date.now(), link.id);
    expect(await admitGuest(db, a.guest_id, link.id)).toBe('revoked');
    exec('UPDATE call_guest_links SET revoked_at = NULL, expires_at = ? WHERE id = ?', Date.now() - 1, link.id);
    expect(await admitGuest(db, a.guest_id, link.id)).toBe('expired');
  });

  it('deleting the call deletes its links and guests', async () => {
    const { token } = await createGuestLink(db, 'host-1', 'call-solo', 1, Date.now());
    await joinGuestLobby(db, token, 'A');
    await deleteCallRows(db, 'call-solo');
    expect(db.rows('SELECT * FROM call_guest_links')).toEqual([]);
    expect(db.rows('SELECT * FROM call_guests')).toEqual([]);
  });
});

describe('scope', () => {
  it('a guest’s room ticket never opens a member’s socket route, nor another call', async () => {
    const e = { E2E_TEST_MODE: 'true' };
    const guestTicket = await createJoinTicket(e, 'guest-call:call-solo', 'guest:g1');
    expect(await verifyJoinTicket(e, guestTicket, 'call-solo')).toBeNull(); // /api/calls/:id/ws checks scope = the call id
    expect(await verifyJoinTicket(e, guestTicket, 'guest-call:call-other')).toBeNull();
    expect(await verifyJoinTicket(e, guestTicket, 'guest-call:call-solo')).toMatchObject({ userId: 'guest:g1' });
    const memberTicket = await createJoinTicket(e, 'call-solo', 'host-1');
    expect(await verifyJoinTicket(e, memberTicket, 'guest-call:call-solo')).toBeNull();
  });

  it('only the host manages the link; a stranger gets 404', async () => {
    const other = (await createSession(db, 'other-1')).id;
    expect((await call('POST', '/api/calls/call-solo/guest-link', { auth: other, body: {} })).status).toBe(404);
    expect((await call('DELETE', '/api/calls/call-solo/guest-link', { auth: other })).status).toBe(404);
    expect((await call('GET', '/api/calls/call-solo/guest-link', { auth: other })).status).toBe(404);
  });

  it('the guest routes are in the cost guard (`guest`)', () => {
    expect(costGroupFor('POST', '/api/guest-calls/ice-servers')).toBe('guest');
    expect(costGroupFor('POST', '/api/guest-calls/join')).toBe('guest');
    expect(costGroupFor('POST', '/api/guest-calls/peek')).toBeNull();
  });

  it('GuestLinkError carries the friendly reason', () => {
    expect(new GuestLinkError('x', 410, 'expired').reason).toBe('expired');
  });
});

describe('review fixes', () => {
  async function seatedGuest(minutesLeft?: number) {
    const { token, link } = await createGuestLink(db, 'host-1', 'call-solo', 1, Date.now());
    if (minutesLeft !== undefined) exec('UPDATE call_guest_links SET expires_at = ? WHERE id = ?', Date.now() + minutesLeft * 60_000, link.id);
    const lobby = await joinGuestLobby(db, token, 'Ana');
    await admitGuest(db, lobby.guest_id, link.id);
    return { token, link, lobby };
  }

  it('TURN credentials live ≤ 30 min and never past the link; a link about to end gets none', async () => {
    const realFetch = globalThis.fetch;
    const ttls: number[] = [];
    globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
      ttls.push(JSON.parse(init?.body ?? '{}').ttl);
      return new Response(JSON.stringify({ iceServers: { urls: ['turn:turn.example:3478'], username: 'u', credential: 'c' } }), { status: 200 });
    }) as typeof fetch;
    try {
      const e = { ...env(), TURN_KEY_ID: 'k', TURN_KEY_API_TOKEN: 't' } as Env;
      const ask = (cred: string) => worker.fetch(new Request('http://localhost/api/guest-calls/ice-servers', { method: 'POST', headers: { Authorization: `Bearer ${cred}` } }), e, ctx);
      const long = await seatedGuest();
      const r1 = await ask(long.lobby.credential);
      expect(r1.status).toBe(200);
      expect(await r1.json()).toMatchObject({ turn: true, ttl_s: 1800 });
      exec('DELETE FROM call_guest_links');
      const short = await seatedGuest(10);
      const r2 = await ask(short.lobby.credential);
      const b2 = (await r2.json()) as { ttl_s: number };
      expect(b2.ttl_s).toBeLessThanOrEqual(600);
      expect(b2.ttl_s).toBeGreaterThan(590);
      expect(ttls).toEqual([1800, b2.ttl_s]); // what Cloudflare was asked for
      exec('DELETE FROM call_guest_links');
      const ending = await seatedGuest(0.5);
      expect((await ask(ending.lobby.credential)).status).toBe(410);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('a revoke the room never heard answers 502 (the host retries); the retry tells the room every turned-off link', async () => {
    const { link } = await seatedGuest();
    roomState.revokeFails = true;
    const res = await call('DELETE', '/api/calls/call-solo/guest-link', { auth: hostSession });
    expect(res.status).toBe(502);
    // The link is off in D1 all the same (the room's own D1 check drops its guests within minutes).
    expect(db.rows<{ revoked_at: number | null }>('SELECT revoked_at FROM call_guest_links')[0].revoked_at).not.toBeNull();
    roomState.revokeFails = false;
    roomCalls.splice(0);
    const again = await call('DELETE', '/api/calls/call-solo/guest-link', { auth: hostSession });
    expect(again.status).toBe(200);
    expect(roomCalls.find((x) => x.method === 'revokeGuestLinks')?.args).toEqual(['call-solo', [link.id]]);
  });

  it('a new link replaces the old one in ONE transaction; the database never holds two live links for a call', async () => {
    const a = await createGuestLink(db, 'host-1', 'call-solo', 1, Date.now());
    const b = await createGuestLink(db, 'host-1', 'call-solo', 1, Date.now());
    const live = db.rows<{ id: string }>('SELECT id FROM call_guest_links WHERE call_id = ? AND revoked_at IS NULL', ['call-solo']);
    expect(live.map((r) => r.id)).toEqual([b.link.id]);
    expect(b.revoked).toEqual([a.link.id]);
    // The partial unique index refuses a second live link outright…
    expect(() => exec("INSERT INTO call_guest_links (id, call_id, host_id, token_hash, max_guests, admitted_count, created_at, expires_at) VALUES ('x', 'call-solo', 'host-1', 'h', 1, 0, 1, 2)")).toThrow();
    // …and a failed insert leaves the old link as it was (the revoke rolls back with it).
    const before = db.rows('SELECT id, revoked_at FROM call_guest_links ORDER BY created_at');
    const realBatch = db.batch.bind(db);
    (db as unknown as { batch: unknown }).batch = async (stmts: D1PreparedStatement[]) => realBatch([...stmts, db.prepare('INSERT INTO no_such_table VALUES (1)')]);
    await expect(createGuestLink(db, 'host-1', 'call-solo', 1, Date.now())).rejects.toThrow();
    (db as unknown as { batch: unknown }).batch = realBatch;
    expect(db.rows('SELECT id, revoked_at FROM call_guest_links ORDER BY created_at')).toEqual(before);
  });

  it('a removed or declined guest is never invited to the app', async () => {
    exec('UPDATE users SET can_invite = 1 WHERE id = ?', 'host-1');
    const { lobby } = await seatedGuest();
    await closeGuestSeat(db, lobby.guest_id, 'call-solo', 'removed');
    expect((await call('POST', `/api/calls/call-solo/guests/${lobby.guest_id}/invite`, { auth: hostSession })).status).toBe(404);
    const listed = (await (await call('GET', '/api/calls/call-solo/guest-link', { auth: hostSession })).json()) as { guests: Array<{ status: string }> };
    expect(listed.guests[0].status).toBe('removed');
  });

  it('the guest routes’ limit and the cost guard’s `guest` group agree: 10 a minute', async () => {
    const { COST_LIMITS } = await import('../../middleware/cost-guard');
    expect(COST_LIMITS.guest.perMinute).toBe(10);
    const toml = (await import('node:fs')).readFileSync(new URL('../../../wrangler.toml', import.meta.url), 'utf8');
    expect(toml).toMatch(/name = "GUEST_CALL_RATE_LIMITER"\s+type = "ratelimit"\s+namespace_id = "\d+"\s+simple = \{ limit = 10, period = 60 \}/);
  });
});

describe('EVERY authed route rejects a guest credential', () => {
  it('walks the real app’s route table: each route behind the auth middleware answers 401', async () => {
    const { token } = await createGuestLink(db, 'host-1', 'call-solo', 1, Date.now());
    const lobby = await joinGuestLobby(db, token, 'Ana');
    // Seated, on a live call — the strongest credential a guest can hold.
    await admitGuest(db, lobby.guest_id, (await linkForToken(db, token))!.id);
    const main = apps.find((a) => a.routes.some((r) => r.path === '/api/health'));
    expect(main).toBeTruthy();
    const routes = main!.routes;
    const authAt = routes.findIndex((r) => r.handler === authMiddleware);
    expect(authAt).toBeGreaterThan(0);
    const seen = new Set<string>();
    const checked: string[] = [];
    for (const r of routes.slice(authAt + 1)) {
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method)) continue;
      if (!r.path.startsWith('/api/') || r.path.includes('*')) continue;
      const path = r.path.replace(/:([A-Za-z_]+)(\{[^}]*\})?/g, 'x1');
      const key = `${r.method} ${path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const res = await call(r.method, path, { auth: lobby.credential });
      if (isPublicRoute(path, r.method)) {
        // A route the middleware lets through without a session (the /join page, sign-in): the guest
        // credential gets exactly what no credential gets.
        expect(res.status, `${key} (public)`).toBe((await call(r.method, path)).status);
        continue;
      }
      expect(res.status, key).toBe(401);
      checked.push(key);
    }
    // The table really was walked (hundreds of routes), including the call routes a guest would want most.
    expect(checked.length).toBeGreaterThan(300);
    for (const must of ['POST /api/calls/x1/join', 'GET /api/calls/x1', 'POST /api/calls/x1/flashcards', 'POST /api/calls/x1/gloss', 'POST /api/calls/x1/pieces', 'GET /api/decks', 'POST /api/invites', 'GET /api/calls/ice-servers', 'POST /api/calls/x1/guest-link']) {
      expect(checked, must).toContain(must);
    }
  }, 120_000);
});
