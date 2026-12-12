/**
 * 🔗 Guests in the CallRoom (docs/VIDEO_CALLS.md "Guest links"), with a fake Durable Object and a mocked clock:
 * - a guest in the lobby hears nothing of the call and can send nothing but ping / leave;
 * - only the host admits, only while present, only with room in the call; the seat is claimed in D1;
 * - in the call a guest gets a reduced welcome (no lesson data, only this call's board pages, first names) and
 *   may send only its allowlist (no End, games, materials, timer, goals, old pages);
 * - the host leaving puts the guest back out of the call (a guest is never in a call the host isn't in);
 * - revocation and expiry disconnect it; the host can decline / remove; guests never keep a call alive.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    ctx: unknown;
    env: unknown;
    constructor(ctx: unknown, env: unknown) {
      this.ctx = ctx;
      this.env = env;
    }
  },
}));

vi.mock('../../services/calls/store', () => ({ markCallEnded: vi.fn(async () => true), saveRoomSnapshot: vi.fn(async () => {}) }));
vi.mock('../../services/calls/processing', () => ({ advanceCallProcessing: vi.fn(async () => {}) }));
vi.mock('../../services/calls/alerts', () => ({ alertCallMissed: vi.fn(async () => {}) }));
const admitGuest = vi.fn(async () => 'ok' as const);
const closeGuestSeat = vi.fn(async () => {});
vi.mock('../../services/calls/guest-links', () => ({
  admitGuest: (...a: unknown[]) => admitGuest(...(a as [])),
  closeGuestSeat: (...a: unknown[]) => closeGuestSeat(...(a as [])),
}));
// The host's board: one page from an EARLIER call (used today, so the call opens on it) — never the guest's to see.
const T0 = Date.parse('2026-12-12T10:00:00Z');
let pageSeq = 0;
vi.mock('../../services/calls/pages', () => ({
  loadScopePages: vi.fn(async () => [{ id: 'old-page', title: 'Private notes', preview: 'my notes', chars: 8, created_at: T0 - 3600_000, updated_at: T0 - 60_000, call_id: 'call-earlier', last_used_at: T0 - 60_000 }]),
  insertPage: vi.fn(async (_db: unknown, _scope: unknown, p: { callId?: string | null }) => {
    pageSeq++;
    return { id: `new-page-${pageSeq}`, title: null, preview: '', chars: 0, created_at: Date.now(), updated_at: Date.now(), call_id: p.callId ?? null, last_used_at: Date.now() };
  }),
  loadPageDoc: vi.fn(async () => null),
  savePages: vi.fn(async () => {}),
  linkCallPages: vi.fn(async () => {}),
}));

import { CallRoom } from '../call-room';
import { GUEST_CLOSE_CODES, GUEST_LINK_TTL_MS, PRESENCE_TIMEOUT_MS, type ServerMessage } from '@shared/calls';

const OPEN = 1;
const CLOSED = 3;
if (typeof (globalThis as { WebSocket?: unknown }).WebSocket === 'undefined') {
  (globalThis as { WebSocket?: unknown }).WebSocket = { CONNECTING: 0, OPEN, CLOSING: 2, CLOSED };
}

class FakeSocket {
  readyState = OPEN;
  sent: ServerMessage[] = [];
  closed: { code: number; reason: string } | null = null;
  constructor(private attachment: Record<string, unknown>) {}
  deserializeAttachment() {
    return structuredClone(this.attachment);
  }
  serializeAttachment(a: Record<string, unknown>) {
    this.attachment = structuredClone(a);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code: number, reason: string) {
    this.closed = { code, reason };
    this.readyState = CLOSED;
  }
  of<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[] {
    return this.sent.filter((m) => m.type === type) as Extract<ServerMessage, { type: T }>[];
  }
  get att() {
    return this.attachment;
  }
}

/** D1 as the room asks it: the call row (a solo call of `host`), everything else empty. */
const fakeDb = {
  prepare: (sql: string) => {
    const stmt = {
      bind: () => stmt,
      first: async () => {
        if (/FROM calls c LEFT JOIN users/.test(sql)) return { relationship_id: null, created_by: 'host', time_zone: 'UTC' };
        if (/FROM calls WHERE id = \?/.test(sql)) return { id: 'call-1', relationship_id: null, lesson_id: null, created_by: 'host' };
        return null;
      },
      all: async () => ({ results: [] }),
      run: async () => ({ meta: { changes: 1 } }),
    };
    return stmt;
  },
  batch: async () => [],
};

function makeRoom() {
  const store = new Map<string, unknown>();
  const sockets: FakeSocket[] = [];
  const storage = {
    get: async (k: string) => structuredClone(store.get(k)),
    put: async (k: string | Record<string, unknown>, v?: unknown) => {
      if (typeof k === 'string') store.set(k, structuredClone(v));
      else for (const [kk, vv] of Object.entries(k)) store.set(kk, structuredClone(vv));
    },
    setAlarm: async () => {},
    delete: async (k: string) => store.delete(k),
    deleteAlarm: async () => {},
  };
  const ctx = { storage, getWebSockets: () => sockets.filter((s) => s.readyState === OPEN) };
  const room = new CallRoom(ctx as never, { DB: fakeDb } as never);
  const r = {
    room,
    store,
    sockets,
    /** A member's socket already in the room. */
    add(userId: string, name = userId) {
      const ws = new FakeSocket({ clientId: `c-${userId}-${sockets.length}`, userId, name, picture: 'https://pictures.example/me.png', state: {}, seen: Date.now(), leaveToken: `tok-${userId}` });
      sockets.push(ws);
      return ws;
    },
    /** A guest's socket in the lobby (as `acceptGuest` leaves it). */
    addGuest(id: string, name: string, opts: { seated?: boolean; exp?: number; linkId?: string } = {}) {
      const ws = new FakeSocket({
        clientId: `c-guest-${id}`,
        userId: `guest:${id}`,
        name,
        picture: null,
        state: {},
        seen: Date.now(),
        leaveToken: `tok-${id}`,
        guest: { id, linkId: opts.linkId ?? 'link-1', exp: opts.exp ?? Date.now() + GUEST_LINK_TTL_MS, host: 'Jordan', seated: !!opts.seated, inCall: false, since: Date.now() },
      });
      sockets.push(ws);
      return ws;
    },
    send: (ws: FakeSocket, msg: Record<string, unknown>) => room.webSocketMessage(ws as never, JSON.stringify(msg)),
    sync: () => (room as unknown as { syncGuests(): Promise<void> }).syncGuests(),
  };
  return r;
}

async function readyRoom() {
  const r = makeRoom();
  await r.room.presence('call-1', T0);
  const host = r.add('host', 'Jordan Example');
  // The host's first message loads the board (the call opened on the earlier page).
  await r.send(host, { type: 'page_open', page: 'old-page' });
  return { r, host };
}

describe('CallRoom guests', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    admitGuest.mockClear();
    admitGuest.mockImplementation(async () => 'ok' as const);
    closeGuestSeat.mockClear();
    pageSeq = 0;
  });
  afterEach(() => vi.useRealTimers());

  it('a guest in the lobby hears nothing of the call and can send nothing but ping / leave', async () => {
    const { r, host } = await readyRoom();
    const guest = r.addGuest('g1', 'Ana');
    await r.sync();
    expect(host.of('guests').at(-1)!.guests).toEqual([expect.objectContaining({ id: 'g1', name: 'Ana', status: 'waiting' })]);
    await r.send(host, { type: 'chat', text: '我的笔记' });
    await r.send(host, { type: 'text', page: 'old-page', ops: [{ t: 'ins', id: [1, 'host:a'], after: null, text: '秘密' }] });
    expect(guest.sent.filter((m) => m.type !== 'guest_status')).toEqual([]);
    // Its own attempts go nowhere.
    host.sent = [];
    await r.send(guest, { type: 'chat', text: 'hello?' });
    await r.send(guest, { type: 'signal', to: host.att.clientId, data: { hello: true } });
    await r.send(guest, { type: 'end' });
    expect(host.sent).toEqual([]);
    expect(r.store.get('ended')).toBeUndefined();
  });

  it('the host admits: the seat is claimed, the guest gets a reduced welcome, then they talk', async () => {
    const { r, host } = await readyRoom();
    r.store.set('goals', { items: [{ id: 'x', name: 'secret structure' }] });
    const guest = r.addGuest('g1', 'Ana');
    await r.send(host, { type: 'guest_admit', guest_id: 'g1' });
    expect(admitGuest).toHaveBeenCalledWith(fakeDb, 'g1', 'link-1', T0);
    const welcome = guest.of('welcome')[0];
    expect(welcome).toMatchObject({ guest: true, activity: null, goals: null, lesson_plan: null, timer: null, view: null, tutor_id: null });
    // Only the board page made in THIS call — never the host's earlier page.
    expect(welcome.pages!.map((p) => p.id)).toEqual(['new-page-1']);
    expect(welcome.page).toBe('new-page-1');
    expect(JSON.stringify(welcome)).not.toContain('Private notes');
    // The host by first name, no picture.
    expect(welcome.peers).toEqual([expect.objectContaining({ user_id: 'host', name: 'Jordan', picture_url: null })]);
    // The host sees them join and is moved onto the call's fresh page.
    expect(host.of('peer_joined').at(-1)!.peer).toMatchObject({ user_id: 'guest:g1', name: 'Ana' });
    expect(host.of('page_doc').at(-1)!.page).toBe('new-page-1');
    expect(host.of('guests').at(-1)!.guests[0]).toMatchObject({ status: 'in_call' });
    // Chat and signalling both ways.
    await r.send(guest, { type: 'chat', text: '你好' });
    expect(host.of('chat').at(-1)!.message).toMatchObject({ user_id: 'guest:g1', name: 'Ana', text: '你好' });
    await r.send(host, { type: 'chat', text: '欢迎' });
    expect(guest.of('chat').at(-1)!.message).toMatchObject({ name: 'Jordan', text: '欢迎' });
    await r.send(guest, { type: 'signal', to: host.att.clientId, data: { hello: true } });
    expect(host.of('signal')).toHaveLength(1);
    // The board: the call's page yes, the host's earlier page never.
    await r.send(guest, { type: 'text', page: 'new-page-1', ops: [{ t: 'ins', id: [1, 'guest:g1:p'], after: null, text: '好' }] });
    expect(host.of('text').at(-1)).toMatchObject({ page: 'new-page-1' });
    const before = host.of('text').length;
    await r.send(guest, { type: 'text', page: 'old-page', ops: [{ t: 'ins', id: [2, 'guest:g1:p'], after: null, text: '坏' }] });
    expect(host.of('text')).toHaveLength(before);
    await r.send(guest, { type: 'page_open', page: 'old-page' });
    expect(guest.of('page_doc').filter((m) => m.page === 'old-page')).toEqual([]);
  });

  it('in the call a guest still can’t end it, start games, present, run the timer or touch goals', async () => {
    const { r, host } = await readyRoom();
    const guest = r.addGuest('g1', 'Ana');
    await r.send(host, { type: 'guest_admit', guest_id: 'g1' });
    host.sent = [];
    for (const msg of [
      { type: 'end' },
      { type: 'activity_start', activity_id: 'arrange-living' },
      { type: 'material_open', material_id: 'm1', page: 0 },
      { type: 'timer', action: { type: 'set', seconds: 60 } },
      { type: 'goals', action: { type: 'add', name: 'x' } },
      { type: 'lesson_plan', action: { type: 'tick', id: 'x' } },
      { type: 'page_new' },
      { type: 'page_delete', page: 'new-page-1' },
      { type: 'annot_mode', persist: false },
      { type: 'annot', stroke: { id: 's', color: '#f00', points: [[0.1, 0.1]], done: true }, target: 'material:m1:0' },
      { type: 'guest_admit', guest_id: 'g1' },
      { type: 'view', view: { mode: 'focus' }, cid: 'x' },
    ]) {
      await r.send(guest, msg);
    }
    expect(host.sent).toEqual([]);
    expect(r.store.get('ended')).toBeUndefined();
    expect(r.store.get('activity')).toBeUndefined();
    // And the host can't start a game while a guest is in the call (games write to the account).
    await r.send(host, { type: 'activity_start', activity_id: 'arrange-living' });
    expect(host.of('error').at(-1)!.message).toMatch(/guest/);
  });

  it('only the host admits, never a full call; a second seated guest waits for room', async () => {
    const { r, host } = await readyRoom();
    const a = r.addGuest('g1', 'Ana');
    const b = r.addGuest('g2', 'Bo');
    await r.send(host, { type: 'guest_admit', guest_id: 'g1' });
    await r.send(host, { type: 'guest_admit', guest_id: 'g2' });
    expect(admitGuest).toHaveBeenCalledTimes(1);
    expect(host.of('error').at(-1)!.message).toMatch(/holds two people/);
    expect(b.of('welcome')).toEqual([]);
    expect(a.of('welcome')).toHaveLength(1);
  });

  it('a seat D1 refuses (full / expired) is no admission', async () => {
    const { r, host } = await readyRoom();
    const g = r.addGuest('g1', 'Ana');
    admitGuest.mockImplementationOnce(async () => 'full' as never);
    await r.send(host, { type: 'guest_admit', guest_id: 'g1' });
    expect(g.of('welcome')).toEqual([]);
    expect(host.of('error').at(-1)!.message).toMatch(/as many people as it can/);
    admitGuest.mockImplementationOnce(async () => 'expired' as never);
    await r.send(host, { type: 'guest_admit', guest_id: 'g1' });
    expect(g.closed?.code).toBe(GUEST_CLOSE_CODES.expired);
  });

  it('the host leaving puts the guest out of the call; the host back brings them in again', async () => {
    const { r, host } = await readyRoom();
    const guest = r.addGuest('g1', 'Ana');
    await r.send(host, { type: 'guest_admit', guest_id: 'g1' });
    await r.send(host, { type: 'leave' });
    expect(guest.of('guest_status').at(-1)).toMatchObject({ status: 'host_away', host: 'Jordan' });
    expect((guest.att.guest as { inCall: boolean }).inCall).toBe(false);
    // Nothing of the room reaches it now; its messages go nowhere.
    guest.sent = [];
    await r.send(guest, { type: 'chat', text: 'anyone?' });
    expect(JSON.stringify(r.store.get('chat') ?? [])).not.toContain('anyone?');
    // The host's new socket: the seated guest is welcomed back without a new seat.
    const host2 = r.add('host', 'Jordan Example');
    await r.sync();
    expect(guest.of('welcome')).toHaveLength(1);
    expect(admitGuest).toHaveBeenCalledTimes(1);
    expect(host2.of('peer_joined').at(-1)!.peer.user_id).toBe('guest:g1');
  });

  it('revoking the link disconnects its guests at once (and keeps them out)', async () => {
    const { r, host } = await readyRoom();
    const guest = r.addGuest('g1', 'Ana');
    const waiting = r.addGuest('g2', 'Bo');
    const otherLink = r.addGuest('g3', 'Cy', { linkId: 'link-2' });
    await r.send(host, { type: 'guest_admit', guest_id: 'g1' });
    expect(await r.room.revokeGuestLinks('call-1', ['link-1'])).toBe(2);
    expect(guest.closed?.code).toBe(GUEST_CLOSE_CODES.revoked);
    expect(waiting.closed?.code).toBe(GUEST_CLOSE_CODES.revoked);
    expect(guest.of('guest_status').at(-1)).toMatchObject({ status: 'revoked' });
    expect(host.of('peer_left').at(-1)!.client_id).toBe(guest.att.clientId);
    expect(otherLink.closed).toBeNull();
    expect(r.store.get('revokedLinks')).toEqual(['link-1']);
  });

  it('the link’s end disconnects the guest (on its next message, or the room’s next look)', async () => {
    const { r, host } = await readyRoom();
    const guest = r.addGuest('g1', 'Ana', { exp: T0 + 60_000 });
    const lobby = r.addGuest('g2', 'Bo', { exp: T0 + 60_000 });
    await r.send(host, { type: 'guest_admit', guest_id: 'g1' });
    vi.setSystemTime(T0 + 60_000);
    await r.send(guest, { type: 'ping', t: 1 });
    expect(guest.closed?.code).toBe(GUEST_CLOSE_CODES.expired);
    await r.room.alarm();
    expect(lobby.closed?.code).toBe(GUEST_CLOSE_CODES.expired);
  });

  it('the host declines a waiting guest or removes one in the call; the seat closes in D1', async () => {
    const { r, host } = await readyRoom();
    const a = r.addGuest('g1', 'Ana');
    const b = r.addGuest('g2', 'Bo');
    await r.send(host, { type: 'guest_decline', guest_id: 'g2' });
    expect(closeGuestSeat).toHaveBeenCalledWith(fakeDb, 'g2', 'call-1', 'declined');
    expect(b.closed?.code).toBe(GUEST_CLOSE_CODES.declined);
    await r.send(host, { type: 'guest_admit', guest_id: 'g1' });
    await r.send(host, { type: 'guest_remove', guest_id: 'g1' });
    expect(closeGuestSeat).toHaveBeenCalledWith(fakeDb, 'g1', 'call-1', 'removed');
    expect(a.closed?.code).toBe(GUEST_CLOSE_CODES.removed);
    expect(host.of('guests').at(-1)!.guests).toEqual([]);
  });

  it('a silent guest socket is dropped; guests never keep the call alive or count as present', async () => {
    const { r, host } = await readyRoom();
    const guest = r.addGuest('g1', 'Ana');
    await r.send(host, { type: 'guest_admit', guest_id: 'g1' });
    expect((await r.room.presence('call-1', T0)).present).toEqual(['host']);
    await r.send(host, { type: 'leave' });
    vi.setSystemTime(T0 + PRESENCE_TIMEOUT_MS + 1000);
    await r.room.alarm();
    expect(guest.closed?.code).toBe(4003);
  });

  it('the app invite reaches only that guest', async () => {
    const { r, host } = await readyRoom();
    const a = r.addGuest('g1', 'Ana');
    await r.send(host, { type: 'guest_admit', guest_id: 'g1' });
    expect(await r.room.guestInvite('call-1', 'g1', 'https://app.example/join/abc')).toBe(true);
    expect(a.of('guest_invite')[0]).toMatchObject({ url: 'https://app.example/join/abc', host: 'Jordan' });
    expect(host.of('guest_invite')).toEqual([]);
    expect(host.of('guests').at(-1)!.guests[0]).toMatchObject({ invited: true });
    expect(await r.room.guestInvite('call-1', 'nobody', 'x')).toBe(false);
  });

  it('ending the call tells lobby guests too and closes every socket', async () => {
    const { r, host } = await readyRoom();
    const inCall = r.addGuest('g1', 'Ana');
    const lobby = r.addGuest('g2', 'Bo');
    await r.send(host, { type: 'guest_admit', guest_id: 'g1' });
    await r.send(host, { type: 'end' });
    expect(inCall.of('ended')).toHaveLength(1);
    expect(lobby.of('guest_status').at(-1)).toMatchObject({ status: 'ended' });
    expect(lobby.closed?.code).toBe(GUEST_CLOSE_CODES.ended);
    expect(inCall.closed?.code).toBe(GUEST_CLOSE_CODES.ended);
  });
});
