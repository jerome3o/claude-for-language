import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CallRoom } from '../call-room';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import { type ServerMessage } from '@shared/calls';
import type { ActivitySession } from '@shared/call-activities';
import { botAction, buildTiles, mahjongDice, mahjongWall, presetRules, seatsToAct, shuffle, sortTiles, tableEvents, type MahjongAction, type MahjongGame, type MahjongTableEvent, type MahjongView, type Tile } from '@shared/mahjong';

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
      alarm: null as number | null,
      async setAlarm(at: number) {
        this.alarm = at;
      },
      async getAlarm() {
        return this.alarm;
      },
      async deleteAlarm() {
        this.alarm = null;
      },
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
  alarm(): Promise<void>;
}

/** A move made on the game as it is now (the view the client holds). */
const actOp = (g: MahjongGame, seat: number, action: MahjongAction) => ({ op: 'act', seat, action, game_id: g.id, hand: g.hand_no, v: g.v });
const T = (x: string): Tile[] => x.split(/\s+/).filter(Boolean);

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
    // Whether anyone else can claim a discard (or has answered) is never sent.
    expect(raw).not.toContain('waiting_others');
    expect(raw).not.toContain('"options"');
    expect(raw).not.toContain('"responses"');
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

/**
 * The drawn table (shared/mahjong/table.ts) is built from the views alone: the two people get the very same wall,
 * dice and events from what each received — so it can tell neither of them anything the other's view would not.
 */
function expectSameTable(a: FakeWs, b: FakeWs, game: MahjongGame) {
  const views = (ws: FakeWs) => ws.of('mahjong').map((m) => m.view).filter((v): v is MahjongView => !!v && v.id === game.id && v.hand_no === game.hand_no);
  const va = views(a);
  const vb = views(b);
  const byV = new Map(vb.map((v) => [v.v, v]));
  let compared = 0;
  for (const v of va) {
    const w = byV.get(v.v);
    if (!w) continue;
    expect(mahjongWall(v)).toEqual(mahjongWall(w));
    compared++;
  }
  expect(compared).toBeGreaterThan(10);
  // The dice are the game's public id's, never the seed's.
  expect(mahjongWall(va[0]).dice).toEqual(mahjongDice(game.id, game.hand_no));
  const events = (vs: MahjongView[]) => {
    const out: MahjongTableEvent[] = [];
    vs.reduce<MahjongView | null>((prev, v) => (out.push(...tableEvents(prev, v)), v), null);
    return out;
  };
  expect(events(va)).toEqual(events(vb));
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
    // The money table is the default, under an id apps already installed know (`presetKey`).
    expect(session.data.mahjong!.rules).toMatchObject({ preset: 'northeast', variant: 'money', scoring: 'money' });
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
      for (const preset of ['northeast_money', 'northeast', 'harbin', 'sichuan']) {
        // "Wait for an answer" (0) is not a call's rule: the room gives every claim a time limit.
        const { t, s, say, session, game, socketFor } = await started(seats, { preset, claim_ms: 0 });
        expect(game().rules.claim_ms).toBe(15000);
        expect(game()).toMatchObject({ secure_wall: true, pause_ms: 1500 });
        let steps = 0;
        let pauses = 0;
        // People tap a few times a second; the room's flood limit (10 a second) must never bite a real game.
        vi.useFakeTimers();
        let clock = Date.now();
        while (game().phase !== 'over' && steps++ < 1200) {
          vi.setSystemTime((clock += 150));
          const g = game();
          const seat = seatsToAct(g)[0];
          if (seat === undefined) {
            // Every discard pauses (claimable or not): the room's clock closes it at the pause's end.
            expect(g.phase).toBe('claim');
            if (pauses++ % 8 === 0 && clock < g.claim!.until) {
              // A tick before the pause's end is only a nudge: nothing changes.
              await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'tick' } });
              expect(game()).toEqual(g);
            }
            vi.setSystemTime((clock = Math.max(clock + 150, g.claim!.until)));
            await say(t, { type: 'mahjong', session_id: session.session_id, op: { op: 'tick' } });
            expect(game().v).toBe(g.v + 1);
            continue;
          }
          const action = botAction(g, seat) as MahjongAction;
          await say(socketFor(seat), { type: 'mahjong', session_id: session.session_id, op: actOp(g, seat, action) });
          expect(game().v).toBe(g.v + 1);
        }
        expect(pauses).toBeGreaterThan(0);
        expect(game().phase).toBe('over');
        const pub = t.of('activity').at(-1)!.session!.data.mahjong!;
        expect(pub.hands).toBe(1);
        expect(pub.log).toHaveLength(1);
        expect(pub.log[0]).toMatch(/^Hand 1/);
        if (preset === 'northeast_money') {
          expect(pub.log[0]).toMatch(/^Hand 1 \(东北麻将, \d seats\) · (a draw|.* · [^·]*\d 块( each)? · \+\d+$)/);
          expect(pub.log[0]).not.toContain('番');
          expect(pub.scores.reduce((a, b) => a + b, 0)).toBe(0);
        }
        expect(pub.scores).toEqual(game().seat.map((x) => x.score));
        // At the end every hand is shown to both.
        expect(s.view()!.seat.every((x) => x.hand !== null)).toBe(true);
        const mineS = seats === 4 ? [0, 2] : [0];
        const mineT = seats === 4 ? [1, 3] : [1];
        expectNoLeak(s, game(), mineS);
        expectNoLeak(t, game(), mineT);
        expectSameTable(s, t, game());
        // Next hand: either person deals it; the views go back to hidden.
        vi.setSystemTime((clock += 1000));
        await say(t, { type: 'mahjong', session_id: session.session_id, op: { op: 'next_hand', game_id: game().id, hand: 1 } });
        vi.useRealTimers();
        expect(game().hand_no).toBe(2);
        expect(s.view()!.seat.filter((x) => !mineS.includes(x.seat)).every((x) => x.hand === null)).toBe(true);
      }
    }
    // Eight whole games with a bot choosing every move: a few seconds locally, longer on a shared CI runner.
  }, 60_000);

  it('an app from before the money table: its config is the strict Northeast, and a game dealt before goes on', async () => {
    const { t, s, say, session, game, ctx } = await started(2, { preset: 'northeast_money' });
    expect(game().rules).toMatchObject({ preset: 'northeast', variant: 'money' });
    await say(t, { type: 'mahjong', session_id: session.session_id, op: { op: 'lobby' } });
    // An old app sends the rules back without `variant` (and doesn't know the money scoring).
    const { variant: _gone, ...old } = presetRules('northeast');
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'config', seats: 2, rules: old } });
    expect(t.of('activity').at(-1)!.session!.data.mahjong!.rules).toEqual(presetRules('northeast'));
    // A game whose saved rules have no `variant` at all is still played, scored the strict way.
    await say(t, { type: 'mahjong', session_id: session.session_id, op: { op: 'start' } });
    const g = game();
    ctx.store.set('mahjong', { ...g, rules: { ...old, claim_ms: 15000 } });
    await say(s, { type: 'mahjong', session_id: session.session_id, op: actOp(game(), 0, { type: 'discard', tile: g.seat[0].hand[0] }) });
    expect(game().v).toBe(g.v + 1);
  });

  it('a hidden kong of winds at the money table: nothing the other person gets tells which tile it is, or what it counts', async () => {
    const { t, s, say, session, game, ctx } = await started(2, { preset: 'northeast_money' });
    const g = game();
    const hand = ['m1', 'm4', 'm7', 'p1', 'p4', 'p7', 's1', 's4', 's7', 'z4', 'z4', 'z4', 'z4', 'z6'];
    ctx.store.set('mahjong', { ...g, wall: ['m2', 'm3', 'p2', 'p3'], seat: g.seat.map((x, i) => (i === 0 ? { ...x, hand, drawn: 'z6', flowers: [] } : { ...x, hand: x.hand.map(() => 'p9'), flowers: [] })) });
    const before = t.raw.length;
    await say(s, { type: 'mahjong', session_id: session.session_id, op: actOp(game(), 0, { type: 'kong', tile: 'z4' }) });
    expect(game().seat[0].melds[0]).toMatchObject({ type: 'kong', concealed: true, tiles: ['z4', 'z4', 'z4', 'z4'] });
    const got = t.raw.slice(before).join('\n');
    expect(got).not.toBe('');
    expect(got).not.toContain('z4');
    expect(got).not.toContain('wind_kong');
    expect(got).not.toContain('"money":{');
  });

  it('refuses a move for the other person’s seat, out of turn, malformed or for an old session — nothing changes', async () => {
    const { t, s, say, session, game } = await started(2);
    const g0 = game();
    expect(g0.turn).toBe(0); // the student's seat deals
    const tViews = t.of('mahjong').length;
    // The tutor tries to discard for the student's seat.
    await say(t, { type: 'mahjong', session_id: session.session_id, op: actOp(g0, 0, { type: 'discard', tile: g0.seat[0].hand[0] }) });
    expect(game()).toEqual(g0);
    expect(t.of('mahjong').length).toBe(tViews + 1); // she just gets her own view back
    expect(t.view()!.me).toEqual([1]);
    // Out of turn, from her own seat.
    await say(t, { type: 'mahjong', session_id: session.session_id, op: actOp(g0, 1, { type: 'discard', tile: g0.seat[1].hand[0] }) });
    expect(game()).toEqual(g0);
    // A tile he doesn't hold / malformed ops / an old session / a tick before any deadline.
    const notHeld = ['m1', 'm2', 'm3', 'z5', 'z7'].find((x) => !g0.seat[0].hand.includes(x))!;
    await say(s, { type: 'mahjong', session_id: session.session_id, op: actOp(g0, 0, { type: 'discard', tile: notHeld }) });
    await say(s, { type: 'mahjong', session_id: session.session_id, op: actOp(g0, 0, { type: 'discard', tile: 'x9' as Tile }) });
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { ...actOp(g0, 0, { type: 'discard', tile: g0.seat[0].hand[0] }), seat: '0' } });
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'peek' } });
    await say(s, { type: 'mahjong', session_id: 'old', op: actOp(g0, 0, { type: 'discard', tile: g0.seat[0].hand[0] }) });
    // A move made on another game / hand / a view from the future, or with no view at all.
    const discard = { type: 'discard', tile: g0.seat[0].hand[0] } as const;
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { ...actOp(g0, 0, discard), game_id: 'other' } });
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { ...actOp(g0, 0, discard), hand: 2 } });
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { ...actOp(g0, 0, discard), v: g0.v + 1 } });
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'act', seat: 0, action: discard } });
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'next_hand', game_id: g0.id, hand: 1 } });
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'tick' } });
    // Changing the rules mid-game is refused.
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'config', seats: 4 } });
    expect(game()).toEqual(g0);
    expect(t.of('activity').at(-1)!.session!.data.mahjong!.seats).toBe(2);
    expectNoLeak(s, g0, [0]);
    expectNoLeak(t, g0, [1]);
  });

  /**
   * A 2-seat game the student (seat 0) is about to discard `z5` in. `claimable`: the tutor holds z5 z5 (碰);
   * otherwise nothing of hers can take it. Everything the student can see is the same either way.
   */
  async function aboutToDiscard(claimable: boolean) {
    const r = await started(2, { preset: 'northeast', claim_ms: 15000 });
    const g = r.game();
    g.seat[0].hand = sortTiles(T('z5 m1 m2 m3 p1 p2 p3 s1 s2 s3 s7 s8 s9 z7'));
    g.seat[0].drawn = 'z7';
    g.seat[0].melds = [];
    g.seat[1].hand = sortTiles(T(claimable ? 'z5 z5 m4 m7 p2 p5 p8 s3 s6 z1 z2 z3 z4' : 'm1 m4 m7 p2 p5 p8 s3 s6 s9 z1 z2 z3 z4'));
    g.seat[1].melds = [];
    g.wall = T('m5 m6 m7 m8 m9 p4 p5 p6 p7 p8 p9 s4 s5 s6 s1 s2 s3 z6 z6 z6');
    g.turn = 0;
    g.phase = 'play';
    g.claim = null;
    r.ctx.store.set('mahjong', g);
    r.ctx.store.set('mahjongMark', { id: g.id, v: g.v, situation: 'set by the test' });
    return r;
  }

  it('every discard pauses the same, claimable or not: the discarder gets the very same messages', async () => {
    const seen: unknown[][] = [];
    for (const claimable of [true, false]) {
      vi.useFakeTimers();
      vi.setSystemTime(1_000_000);
      const { s, t, say, session, game, room } = await aboutToDiscard(claimable);
      const before = s.of('mahjong').length;
      await say(s, { type: 'mahjong', session_id: session.session_id, op: actOp(game(), 0, { type: 'discard', tile: 'z5' }) });
      expect(game().phase).toBe('claim');
      expect(game().claim!.until).toBe(1_001_500);
      if (claimable) {
        // She answers at once (碰 or 过 alike): nothing reaches him, and the window still runs to the pause's end.
        expect(t.view()!.claim!.mine[0].option.pung).toBe(true);
        vi.setSystemTime(1_000_200);
        await say(t, { type: 'mahjong', session_id: session.session_id, op: actOp(game(), 1, { type: 'pass' }) });
        expect(game().phase).toBe('claim');
      } else {
        expect(t.view()!.claim!.mine).toEqual([]);
      }
      // No client ticks: the ROOM's alarm closes the window at the pause's end.
      vi.setSystemTime(1_001_500);
      await room.alarm();
      expect(game().phase).toBe('play');
      expect(game().turn).toBe(1);
      // What he got from the discard on, minus the game's id and version: identical in both rooms.
      seen.push(s.of('mahjong').slice(before).map((m) => ({ ...m, session_id: '-', view: m.view && { ...m.view, id: '-', v: 0 } })));
      vi.useRealTimers();
    }
    expect(seen[0].length).toBe(2); // the window opening, the next turn
    expect(seen[0]).toEqual(seen[1]);
  });

  it('a claim window closes only on the ROOM’s clock; a late or stale answer is refused', async () => {
    const { s, t, say, session, game, ctx } = await aboutToDiscard(true);
    const before = game();
    await say(s, { type: 'mahjong', session_id: session.session_id, op: actOp(before, 0, { type: 'discard', tile: 'z5' }) });
    const open = game();
    expect(open.phase).toBe('claim');
    // A double tap (the same move on the view before) changes nothing.
    await say(s, { type: 'mahjong', session_id: session.session_id, op: actOp(before, 0, { type: 'discard', tile: 'z7' }) });
    expect(game()).toEqual(open);
    // A client's tick is only a nudge: the pause is 1.5 s away on the room's clock.
    await say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'tick' } });
    expect(game()).toEqual(open);
    // An answer made on the view from before this discard is stale.
    await say(t, { type: 'mahjong', session_id: session.session_id, op: actOp(before, 1, { type: 'pung' }) });
    expect(game()).toEqual(open);
    // Time's up on the room's clock: her 碰 arrives too late — the room closes the window first.
    open.claim!.until = Date.now() - 2;
    open.claim!.deadline = Date.now() - 1;
    ctx.store.set('mahjong', open);
    await say(t, { type: 'mahjong', session_id: session.session_id, op: actOp(open, 1, { type: 'pung' }) });
    expect(game().phase).toBe('play');
    expect(game().turn).toBe(1);
    expect(game().seat[1].melds).toEqual([]);
  });

  it('the wall comes from the CSPRNG: two rooms with the same seed deal different walls', async () => {
    const uuid = vi.spyOn(crypto, 'randomUUID').mockReturnValue('00000000-0000-4000-8000-000000000000');
    try {
      const a = await started(4);
      const b = await started(4);
      const ga = a.game();
      const gb = b.game();
      expect(ga.seed).toBe(gb.seed);
      expect(ga.secure_wall).toBe(true);
      expect(ga.wall.join('')).not.toBe(gb.wall.join(''));
      expect(ga.seat[0].hand).not.toEqual(gb.seat[0].hand);
      // …and not the seeded shuffle of that seed.
      const seeded = shuffle(buildTiles(ga.rules), `${ga.seed}:1`);
      expect(ga.wall.join('')).not.toBe(seeded.slice(-ga.wall.length).join(''));
    } finally {
      uuid.mockRestore();
    }
  });

  it('a game one person dealt alone is dealt again when the other joins (they had seen every hand)', async () => {
    const r = await openRoom('c1');
    const s = r.join(STUDENT, 'cs');
    await r.say(s, { type: 'activity_start', activity_id: 'mahjong' });
    let session = s.of('activity').at(-1)!.session!;
    expect(session.roles).toEqual({ a: STUDENT, b: STUDENT });
    await r.say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'start' } });
    expect(s.view()!.me).toEqual([0, 1]); // alone: both seats, every hand
    const solo = r.ctx.store.get('mahjong') as MahjongGame;
    // The tutor comes in and taps: the roles split, the game he saw whole is dropped — back to the lobby.
    const t = r.join(TUTOR, 'ct');
    await r.say(t, { type: 'mahjong', session_id: session.session_id, op: actOp(solo, 1, { type: 'pass' }) });
    session = t.of('activity').at(-1)!.session!;
    expect(session.roles).toEqual({ a: STUDENT, b: TUTOR });
    expect(session.data.mahjong!.status).toBe('lobby');
    expect(session.data.mahjong!.log.at(-1)).toMatch(/joined — deal again/);
    expect(r.ctx.store.get('mahjong')).toBeUndefined();
    expect(s.view()).toBeNull();
    // Dealt again: each sees only their own.
    await r.say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'start' } });
    const g = r.ctx.store.get('mahjong') as MahjongGame;
    expect(g.id).not.toBe(solo.id);
    expect(s.view()!.me).toEqual([0]);
    expect(t.view()!.me).toEqual([1]);
    expectNoLeak(t, g, [1]);
  });

  it('dealing with the other person in the call but still without a role splits the roles first', async () => {
    const r = await openRoom('c1');
    const s = r.join(STUDENT, 'cs');
    await r.say(s, { type: 'activity_start', activity_id: 'mahjong' });
    const session = s.of('activity').at(-1)!.session!;
    expect(session.roles).toEqual({ a: STUDENT, b: STUDENT });
    const t = r.join(TUTOR, 'ct'); // here, but has not tapped anything yet
    await r.say(s, { type: 'mahjong', session_id: session.session_id, op: { op: 'start' } });
    expect(s.of('activity').at(-1)!.session!.roles).toEqual({ a: STUDENT, b: TUTOR });
    const g = r.ctx.store.get('mahjong') as MahjongGame;
    expect(s.view()!.me).toEqual([0]);
    expect(t.view()!.me).toEqual([1]);
    expectNoLeak(s, g, [0]);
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
