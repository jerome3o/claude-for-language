import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CallRoom } from '../call-room';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import { type ServerMessage } from '@shared/calls';
import type { ActivitySession } from '@shared/call-activities';
import { botAction, seatsToAct, type MahjongAction, type MahjongGame, type MahjongView } from '@shared/mahjong';

// Node 20 (CI) has no global WebSocket; the room only reads WebSocket.OPEN.
if (typeof (globalThis as { WebSocket?: unknown }).WebSocket === 'undefined') {
  (globalThis as { WebSocket?: unknown }).WebSocket = { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 };
}

const TUTOR = 'tutor-1';
const STUDENT = 'student-1';
const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

class FakeWs {
  readyState = 1;
  sent: ServerMessage[] = [];
  raw: string[] = [];
  private att: unknown;
  constructor(att: unknown) {
    this.att = clone(att);
  }
  serializeAttachment(a: unknown) {
    this.att = clone(a);
  }
  deserializeAttachment() {
    return clone(this.att);
  }
  send(s: string) {
    this.raw.push(s);
    this.sent.push(JSON.parse(s));
  }
  close() {
    this.readyState = 3;
  }
  of<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[] {
    return this.sent.filter((m) => m.type === type) as Extract<ServerMessage, { type: T }>[];
  }
  view(): MahjongView | null {
    return this.of('mahjong').at(-1)?.view ?? null;
  }
}

function fakeCtx() {
  const store = new Map<string, unknown>();
  const sockets: FakeWs[] = [];
  return {
    store,
    sockets,
    getWebSockets: () => sockets,
    acceptWebSocket: () => {},
    storage: {
      get: async (k: string) => clone(store.get(k)),
      put: async (k: string | Record<string, unknown>, v?: unknown) => {
        if (typeof k === 'string') store.set(k, clone(v));
        else for (const [kk, vv] of Object.entries(k)) store.set(kk, clone(vv));
      },
      delete: async (k: string) => store.delete(k),
      setAlarm: async () => {},
      deleteAlarm: async () => {},
    },
  };
}

let db: SqliteD1;
function exec(sql: string, ...params: Array<string | number | null>) {
  db.raw.run(sql, params);
}

interface Room {
  loadPages(): Promise<void>;
  webSocketMessage(ws: unknown, raw: string): Promise<void>;
  sendMahjongViews(session: ActivitySession, only?: unknown): Promise<void>;
}

async function openRoom(callId: string) {
  const ctx = fakeCtx();
  ctx.store.set('callId', callId);
  const room = new CallRoom(ctx as never, { DB: db } as never) as unknown as Room;
  await room.loadPages();
  const join = (userId: string, clientId: string) => {
    const ws = new FakeWs({ clientId, userId, name: userId === TUTOR ? '王老师' : 'Jerome', picture: null, state: { mic: true, cam: true, screen: false, recording: false }, instance: clientId, seen: Date.now() });
    ctx.sockets.push(ws);
    return ws;
  };
  const say = (ws: FakeWs, msg: unknown) => room.webSocketMessage(ws as never, JSON.stringify(msg));
  return { room, ctx, join, say };
}

beforeEach(async () => {
  db = await createSqliteD1();
  exec("INSERT INTO users (id, email, name) VALUES (?, 't@example.com', 'Tutor')", TUTOR);
  exec("INSERT INTO users (id, email, name) VALUES (?, 's@example.com', 'Student')", STUDENT);
  exec("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel-1', ?, ?, 'student', 'active')", STUDENT, TUTOR);
  exec("INSERT INTO call_lessons (id, relationship_id, created_by, started_at) VALUES ('les-1', 'rel-1', ?, 1)", TUTOR);
  exec("INSERT INTO calls (id, relationship_id, created_by, status, lesson_id) VALUES ('c1', 'rel-1', ?, 'live', 'les-1')", STUDENT);
});

/**
 * THE hidden-information check: nothing this socket ever received carries the seed, the wall, a tile of a hand that
 * isn't its own, another seat's claim options, or the 宝 before one of its seats declared 听.
 */
function expectNoLeak(ws: FakeWs, game: MahjongGame | null, mine: number[]) {
  for (const raw of ws.raw) {
    if (game) {
      expect(raw).not.toContain(game.seed);
      if (game.wall.length >= 8) expect(raw).not.toContain(JSON.stringify(game.wall.slice(0, 8)).slice(1, -1));
    }
    expect(raw).not.toContain('"wall"');
    expect(raw).not.toContain('"seed"');
  }
  for (const m of ws.of('mahjong')) {
    const v = m.view;
    if (!v) continue;
    expect(v.me).toEqual(mine);
    for (const s of v.seat) {
      if (mine.includes(s.seat)) continue;
      if (v.phase !== 'over') expect(s.hand).toBeNull();
      expect(s.drawn).toBeNull();
      if (v.phase !== 'over') for (const meld of s.melds) if (meld.concealed) expect(meld.tiles).toEqual([]);
    }
    if (v.claim) for (const c of v.claim.mine) expect(mine).toContain(c.seat);
    if (v.turn_options) expect(mine).toContain(v.turn_options.seat);
    if (!v.seat.some((s) => mine.includes(s.seat) && s.ready)) expect(v.bao).toBeNull();
  }
}

async function started(seats: 2 | 4 = 4, rules: Record<string, unknown> = { preset: 'northeast' }) {
  const r = await openRoom('c1');
  const t = r.join(TUTOR, 'ct');
  const s = r.join(STUDENT, 'cs');
  await r.say(s, { type: 'activity_start', activity_id: 'mahjong' });
  let session = t.of('activity').at(-1)!.session!;
  await r.say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'config', seats, rules } });
  await r.say(t, { type: 'mahjong', session_id: session.session_id, op: { op: 'start' } });
  session = t.of('activity').at(-1)!.session!;
  const game = () => r.ctx.store.get('mahjong') as MahjongGame;
  const socketFor = (seat: number) => {
    const role = (game().seats === 4 ? ['a', 'b', 'a', 'b'] : ['a', 'b'])[seat];
    return role === 'a' ? s : t;
  };
  return { ...r, t, s, session, game, socketFor };
}

afterEach(() => vi.useRealTimers());

describe('CallRoom: 🀄 mahjong', () => {
  it('starts as a lobby either person sets up; the rules are normalized by the room', async () => {
    const r = await openRoom('c1');
    const t = r.join(TUTOR, 'ct');
    const s = r.join(STUDENT, 'cs');
    await r.say(s, { type: 'activity_start', activity_id: 'mahjong' });
    const session = t.of('activity').at(-1)!.session!;
    expect(session.spec.kind).toBe('mahjong');
    expect(session.roles).toEqual({ a: STUDENT, b: TUTOR });
    expect(session.data.mahjong).toMatchObject({ status: 'lobby', seats: 2, game_id: null });
    expect(session.data.mahjong!.rules.preset).toBe('northeast');
    // Garbage in the rules never gets through: the preset + valid keys only.
    await r.say(t, { type: 'mahjong', session_id: session.session_id, op: { op: 'config', seats: 4, rules: { preset: 'harbin', chow: 'yes', min_fan: 1e9, evil: '<script>' } } });
    const pub = s.of('activity').at(-1)!.session!.data.mahjong!;
    expect(pub.seats).toBe(4);
    expect(pub.rules.preset).toBe('harbin');
    expect(pub.rules.chow).toBe(true);
    expect(pub.rules.min_fan).toBe(88);
    expect(JSON.stringify(pub)).not.toContain('evil');
    // No game yet: nothing hidden exists to send.
    expect(r.ctx.store.get('mahjong')).toBeUndefined();
  });

  it('deals from a secret seed: each person gets ONLY their own hands (4 seats: two each)', async () => {
    const { t, s, game } = await started(4);
    const g = game();
    expect(g.seats).toBe(4);
    const sv = s.view()!;
    const tv = t.view()!;
    expect(sv.me).toEqual([0, 2]);
    expect(tv.me).toEqual([1, 3]);
    expect(sv.seat[0].hand).toEqual(g.seat[0].hand);
    expect(sv.seat[2].hand).toEqual(g.seat[2].hand);
    expect(sv.seat[1].hand).toBeNull();
    expect(sv.seat[3].hand).toBeNull();
    expect(tv.seat[1].hand).toEqual(g.seat[1].hand);
    expect(tv.seat[0].hand).toBeNull();
    expect(sv.wall_count).toBe(g.wall.length);
    expectNoLeak(s, g, [0, 2]);
    expectNoLeak(t, g, [1, 3]);
  });

  it('plays whole hands through the room — legal moves only, never leaking, the lesson gets a line per hand', async () => {
    for (const seats of [2, 4] as const) {
      for (const preset of ['northeast', 'harbin', 'sichuan']) {
        const { t, s, say, session, game, socketFor } = await started(seats, { preset, claim_ms: 0 });
        let steps = 0;
        // People tap a few times a second; the room's flood limit (10 a second) must never bite a real game.
        vi.useFakeTimers();
        let clock = Date.now();
        while (game().phase !== 'over' && steps++ < 800) {
          vi.setSystemTime((clock += 150));
          const g = game();
          const seat = seatsToAct(g)[0];
          const action = botAction(g, seat) as MahjongAction;
          await say(socketFor(seat), { type: 'mahjong', session_id: session.session_id, op: { op: 'act', seat, action } });
          expect(game().v).toBe(g.v + 1);
        }
        expect(game().phase).toBe('over');
        const pub = t.of('activity').at(-1)!.session!.data.mahjong!;
        expect(pub.hands).toBe(1);
        expect(pub.log).toHaveLength(1);
        expect(pub.log[0]).toMatch(/^Hand 1/);
        expect(pub.scores).toEqual(game().seat.map((x) => x.score));
        // At the end every hand is shown to both.
        expect(s.view()!.seat.every((x) => x.hand !== null)).toBe(true);
        const mineS = seats === 4 ? [0, 2] : [0];
        const mineT = seats === 4 ? [1, 3] : [1];
        expectNoLeak(s, game(), mineS);
        expectNoLeak(t, game(), mineT);
        // Next hand: either person deals it; the views go back to hidden.
        vi.setSystemTime((clock += 1000));
        await say(t, { type: 'mahjong', session_id: session.session_id, op: { op: 'next_hand' } });
        vi.useRealTimers();
        expect(game().hand_no).toBe(2);
        expect(s.view()!.seat.filter((x) => !mineS.includes(x.seat)).every((x) => x.hand === null)).toBe(true);
      }
    }
    // Six whole games with a bot choosing every move: a few seconds locally, longer on a shared CI runner.
  }, 60_000);

  it('refuses a move for the other person’s seat, out of turn, malformed or for an old session — nothing changes', async () => {
    const { t, s, say, session, game } = await started(2);
    const g0 = game();
    expect(g0.turn).toBe(0); // the student's seat deals
    const tViews = t.of('mahjong').length;
    // The tutor tries to discard for the student's seat.
    await say(t, { type: 'mahjong', session_id: session.session_id, op: { op: 'act', seat: 0, action: { type: 'discard', tile: g0.seat[0].hand[0] } } });
    expect(game()).toEqual(g0);
    expect(t.of('mahjong').length).toBe(tViews + 1); // she just gets her own view back
    expect(t.view()!.me).toEqual([1]);
    // Out of turn, from her own seat.
    await say(t, { type: 'mahjong', session_id: session.session_id, op: { op: 'act', seat: 1, action: { type: 'discard', tile: g0.seat[1].hand[0] } } });
    expect(game()).toEqual(g0);
    // A tile he doesn't hold / malformed ops / an old session / a tick before any deadline.
    const notHeld = ['m1', 'm2', 'm3', 'z5', 'z7'].find((x) => !g0.seat[0].hand.includes(x))!;
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'act', seat: 0, action: { type: 'discard', tile: notHeld } } });
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'act', seat: 0, action: { type: 'discard', tile: 'x9' } } });
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'act', seat: '0', action: { type: 'discard', tile: g0.seat[0].hand[0] } } });
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'peek' } });
    await say(s, { type: 'mahjong', session_id: 'old', op: { op: 'act', seat: 0, action: { type: 'discard', tile: g0.seat[0].hand[0] } } });
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'tick' } });
    // Changing the rules mid-game is refused.
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'config', seats: 4 } });
    expect(game()).toEqual(g0);
    expect(t.of('activity').at(-1)!.session!.data.mahjong!.seats).toBe(2);
    expectNoLeak(s, g0, [0]);
    expectNoLeak(t, g0, [1]);
  });

  it('a claim window closes only on the ROOM’s clock (a client’s tick is just a nudge)', async () => {
    const { s, say, session, game, ctx } = await started(2, { preset: 'northeast', claim_ms: 15000 });
    // Make a window: put the tile the tutor can pung in the student's hand, then discard it.
    const g = game();
    const tile = g.seat[1].hand.find((x, i, a) => a.indexOf(x) !== i) ?? g.seat[1].hand[0];
    g.seat[0].hand = [...g.seat[0].hand.slice(1), tile].sort();
    if (g.seat[1].hand.filter((x) => x === tile).length < 2) g.seat[1].hand = [...g.seat[1].hand.slice(1), tile].sort();
    ctx.store.set('mahjong', g);
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'act', seat: 0, action: { type: 'discard', tile } } });
    const open = game();
    expect(open.phase).toBe('claim');
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'tick' } });
    expect(game()).toEqual(open); // its deadline is 15 s away on the room's clock
    open.claim!.deadline = Date.now() - 1;
    ctx.store.set('mahjong', open);
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'tick' } });
    expect(game().phase).toBe('play');
    expect(game().turn).toBe(1);
  });

  it('a rejoin gets its own view again; leaving ends the game gracefully; closing drops the hidden state', async () => {
    const { room, t, s, say, session, game, join, ctx } = await started(2);
    const g = game();
    const again = join(STUDENT, 'cs2');
    await room.sendMahjongViews(t.of('activity').at(-1)!.session!, again);
    expect(again.view()!.seat[0].hand).toEqual(g.seat[0].hand);
    expect(again.view()!.seat[1].hand).toBeNull();
    expectNoLeak(again, g, [0]);
    // He leaves: back to the lobby for her, the game kept in the log, the hidden state gone.
    await say(s, { type: 'leave' });
    const pub = t.of('activity').at(-1)!.session!.data.mahjong!;
    expect(pub.status).toBe('lobby');
    expect(pub.log.at(-1)).toMatch(/left — the game ended/);
    expect(ctx.store.get('mahjong')).toBeUndefined();
    expect(t.view()).toBeNull();
    // Deal again and close: nothing hidden stays in the room.
    await say(t, { type: 'mahjong', session_id: session.session_id, op: { op: 'start' } });
    expect(ctx.store.get('mahjong')).toBeDefined();
    await say(t, { type: 'activity_close', session_id: session.session_id });
    expect(ctx.store.get('mahjong')).toBeUndefined();
  });

  it('back to the lobby keeps the log; generic activity actions are refused', async () => {
    const { t, s, say, session, ctx } = await started(2);
    await say(s, { type: 'activity_action', session_id: session.session_id, action: { type: 'finish' } });
    expect(t.of('activity').at(-1)!.session!.phase).toBe('play');
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'lobby' } });
    expect(t.of('activity').at(-1)!.session!.data.mahjong!.status).toBe('lobby');
    expect(ctx.store.get('mahjong')).toBeUndefined();
    expect(s.view()).toBeNull();
  });
});
