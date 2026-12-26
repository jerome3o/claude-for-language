/**
 * 🎉 PartyRoom (docs/PARTY_GAMES.md): what really goes over each phone's socket — secrets and votes never reach a phone
 * that shouldn't have them (the RAW frames are searched) — coming back after a lock, seats, votes, limits, the purge.
 */
import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest';
import { Hono } from 'hono';
import { PartyRoom } from '../party-room';
import partyRoutes, { mountPartyPublic } from '../../routes/party';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import { createParty, getPartyRow, partyForToken, rotatePartyToken } from '../../services/party/rooms';
import { betterWay, readBetter } from '../../services/party/better';
import { deleteUserAccount } from '../../services/admin/delete-user';
import { verifyJoinTicket } from '../../services/calls/ticket';
import { CUE_MS, MAX_GUESTS, NOPE_AFTER_MS, PARTY_TTL_MS, TALK_MS, findSecret, type PartyServerMessage, type PartyState, type PartyView } from '@shared/party';

if (typeof (globalThis as { WebSocket?: unknown }).WebSocket === 'undefined') {
  (globalThis as { WebSocket?: unknown }).WebSocket = { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 };
}

const HOST = 'user-host-1';
const EMAIL = 'learner@example.com';
const clone = <T,>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

class FakeWs {
  readyState = 1;
  raw: string[] = [];
  closed: number | null = null;
  constructor(private att: unknown) {}
  serializeAttachment(a: unknown) {
    this.att = clone(a);
  }
  deserializeAttachment() {
    return clone(this.att);
  }
  send(s: string) {
    this.raw.push(s);
  }
  close(code?: number) {
    this.readyState = 3;
    this.closed = code ?? 1000;
  }
  get sent(): PartyServerMessage[] {
    return this.raw.map((s) => JSON.parse(s) as PartyServerMessage);
  }
  get view(): PartyView {
    return (this.sent.filter((m) => m.type === 'view').at(-1) as Extract<PartyServerMessage, { type: 'view' }>).view;
  }
  get key(): string | undefined {
    return (this.sent.find((m) => m.type === 'view' && m.key) as { key?: string } | undefined)?.key;
  }
}

/** The texts in what a phone was sent, lower case. Not the field names ("key"), nor ids: a player's picture can be the panda, and so can the secret. */
function textsOf(value: unknown, field = ''): string {
  if (typeof value === 'string') return ['avatar', 'key', 'id', 'you'].includes(field) ? '' : value.toLowerCase();
  if (!value || typeof value !== 'object') return '';
  return Object.entries(value).map(([k, v]) => textsOf(v, Array.isArray(value) ? field : k)).filter(Boolean).join('\n');
}

function fakeCtx() {
  const store = new Map<string, unknown>();
  const sockets: FakeWs[] = [];
  const box = { alarm: null as number | null };
  return {
    store, sockets, box,
    getWebSockets: () => sockets,
    acceptWebSocket: () => {},
    storage: {
      get: async (k: string) => clone(store.get(k)),
      put: async (k: string | Record<string, unknown>, v?: unknown) => {
        if (typeof k === 'string') store.set(k, clone(v));
        else for (const [kk, vv] of Object.entries(k)) store.set(kk, clone(vv));
      },
      deleteAll: async () => store.clear(),
      setAlarm: async (at: number) => {
        box.alarm = at;
      },
      deleteAlarm: async () => {
        box.alarm = null;
      },
    },
  };
}

interface Room {
  meta(id?: string): Promise<unknown>;
  changed(p?: string): Promise<void>;
  webSocketMessage(ws: unknown, raw: string): Promise<void>;
  webSocketClose(ws: unknown): Promise<void>;
  alarm(): Promise<void>;
  end(): Promise<void>;
  linkReplaced(): Promise<void>;
  speech(round: number): Promise<string | null>;
  said(round: number): Promise<{ lines: string[] } | null>;
  keepBetter(round: number, b: unknown): Promise<void>;
  hasSeat(key: string): Promise<boolean>;
}

let db: SqliteD1;
beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-12-25T12:00:00Z') });
  db = await createSqliteD1();
  db.raw.run("INSERT INTO users (id, email, name) VALUES (?, ?, 'Jerome Example')", [HOST, EMAIL]);
});
afterEach(() => {
  vi.useRealTimers();
});

async function open() {
  const { row, token } = await createParty(db, HOST);
  const ctx = fakeCtx();
  const make = () => new PartyRoom(ctx as never, { DB: db } as never) as unknown as Room;
  let room = make();
  await room.meta(row.id);
  let n = 0;
  const say = (ws: FakeWs, msg: unknown) => room.webSocketMessage(ws as never, typeof msg === 'string' ? msg : JSON.stringify(msg));
  const act = (ws: FakeWs, a: unknown) => say(ws, { type: 'act', a });
  const connect = (side: 'host' | 'guest', fresh = true) => {
    const ws = new FakeWs({ clientId: `c${++n}`, side, player: null, fresh });
    ctx.sockets.push(ws);
    return ws;
  };
  const host = connect('host');
  await room.changed();
  const guest = async (name: string) => {
    const ws = connect('guest');
    await say(ws, { type: 'hello', name });
    return ws;
  };
  /** Time passes and the alarm rings when it is due. */
  const wait = async (ms: number) => {
    const until = Date.now() + ms;
    while (ctx.box.alarm !== null && ctx.box.alarm <= until) {
      vi.setSystemTime(Math.max(Date.now(), ctx.box.alarm));
      ctx.box.alarm = null;
      await room.alarm();
    }
    vi.setSystemTime(until);
  };
  return { row, token, ctx, host, guest, connect, say, act, wait, room: () => room, hibernate: () => (room = make()), state: () => ctx.store.get('state') as PartyState };
}

describe('🎮 a round over the sockets', () => {
  it('the command reaches the others only when it is sent; his phone never sees it; votes stay hidden until the reveal', async () => {
    const g = await open();
    const [ana, ben] = [await g.guest('Ana'), await g.guest('Ben')];
    expect(g.host.view.players.map((p) => p.name)).toEqual(['Ana', 'Ben']);
    await g.act(ana, { t: 'start', game: 'remote', level: 'easy' }); // not hers to start
    expect(ana.view.phase).toBe('lobby');
    await g.act(g.host, { t: 'start', game: 'remote', level: 'easy' });
    const boss = ana.view.remote!.setter === ana.view.you ? ana : ben;
    const other = boss === ana ? ben : ana;
    await g.act(other, { t: 'command', action: 'put', picks: ['sock', 'head'] });
    expect(other.view.phase).toBe('build');
    await g.act(boss, { t: 'command', action: 'put', picks: ['sock', 'head'] });
    expect(other.view.remote!.en).toBe('Put a sock on your head.');
    expect(await g.room().speech(1)).toBe('把袜子放在头上。');
    await g.act(g.host, { t: 'clip_ready', round: 1 });
    await g.wait(CUE_MS);
    expect(g.host.view.phase).toBe('act');
    // Everything his phone was ever sent: no English, no Chinese of it.
    for (const leak of ['sock', '🧦', '袜子', 'wàzi', '头上']) expect(g.host.raw.join('\n')).not.toContain(leak);
    await g.act(g.host, { t: 'hint', kind: 'pinyin' });
    expect(g.host.view.remote).toMatchObject({ py: 'Bǎ wàzi fàng zài tóu shàng.', zh: null, en: null });
    expect(`${ana.raw}${ben.raw}`).not.toMatch(/\p{Script=Han}|wàzi/u);
    await g.wait(NOPE_AFTER_MS);
    await g.act(other, { t: 'vote', v: 'no' });
    expect(boss.view.remote).toMatchObject({ voted: [other.view.you], my_vote: null });
    for (const ws of [boss, g.host]) expect(ws.raw.at(-1)).not.toMatch(/"(?:v|my_vote)":"no"/);
    await g.act(boss, { t: 'vote', v: 'no' });
    expect(g.host.view.reveal).toMatchObject({ verdict: 'no', en: 'Put a sock on your head.', zh: '把袜子放在头上。', setter_points: 100 });
    expect(boss.view.reveal).toMatchObject({ zh: null, py: null });
  });

  it('a phone that locks is not waited for, and comes back to its seat after the room slept', async () => {
    const g = await open();
    const ana = await g.guest('Ana');
    const ben = await g.guest('Ben');
    await g.act(g.host, { t: 'start', game: 'remote', level: 'easy' });
    await g.act(g.host, { t: 'random' });
    await g.act(g.host, { t: 'clip_ready', round: 1 });
    await g.wait(CUE_MS);
    const id = ben.view.you;
    const key = ben.key!;
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify([...g.ctx.store.values()])).not.toContain(key); // only its hash
    await g.room().webSocketClose(ben as never);
    expect(ana.view.players.find((p) => p.id === id)!.online).toBe(false);
    await g.act(ana, { t: 'vote', v: 'yes' });
    expect(ana.view.phase).toBe('reveal');
    g.hibernate();
    // Without the link's token (it may have changed): the key is enough.
    const back = g.connect('guest', false);
    await g.say(back, { type: 'hello', key });
    expect(back.view).toMatchObject({ you: id, phase: 'reveal' });
    expect(back.key).toBeUndefined();
    expect(back.view.players).toHaveLength(2);
    // A second tab with the same key takes over; the first is closed for good.
    const tab = g.connect('guest', false);
    await g.say(tab, { type: 'hello', key });
    expect(back.closed).toBe(4000);
    // No key and no link: no seat.
    const stranger = g.connect('guest', false);
    await g.say(stranger, { type: 'hello', name: 'Eve' });
    expect(stranger.closed).toBe(4003);
    expect(await g.room().hasSeat(key)).toBe(true);
    expect(await g.room().hasSeat('A'.repeat(43))).toBe(false);
  });

  it('deadlines come by alarm: nobody builds → a random command; the round ends by itself', async () => {
    const g = await open();
    await g.guest('Ana');
    await g.act(g.host, { t: 'start', game: 'remote', level: 'harder' });
    await g.wait(60_000);
    expect(g.host.view.phase).toBe('cue');
    await g.wait(20_000);
    expect(g.host.view.phase).toBe('act');
    await g.wait(120_000);
    expect(g.host.view.phase).toBe('reveal');
    expect(g.host.view.reveal!.verdict).toBeNull();
    expect(g.ctx.box.alarm).toBe(g.row.expires_at);
  });
});

describe('🎬 a round over the sockets', () => {
  it('the secret and his Chinese never leave for the family; the subtitles do, as he talks', async () => {
    const g = await open();
    const [ana, ben] = [await g.guest('Ana'), await g.guest('Ben')];
    await g.act(g.host, { t: 'start', game: 'subs', level: 'easy' });
    const secret = findSecret(g.state().subs!.secret)!;
    expect(g.host.view.subs!.secret).toMatchObject({ en: secret.en, zh: secret.zh });
    await g.act(ana, { t: 'kids', on: true });
    await g.act(g.host, { t: 'talk' });
    await g.act(g.host, { t: 'line', id: 1, text: '这个很', final: false });
    expect(ana.sent.at(-1)).toEqual({ type: 'sub', line: { id: 1, en: 'this very', cheat: false, final: false } });
    await g.act(g.host, { t: 'line', id: 1, text: '这个很大，', final: true });
    await g.act(g.host, { t: 'line', id: 2, text: secret.zh, final: true });
    expect(ben.view.subs!.lines).toEqual([
      { id: 1, en: 'this very big,', cheat: false, final: true },
      { id: 2, en: '🚨 CHEATING', cheat: true, final: true },
    ]);
    // Everything Ben's phone was ever sent.
    const all = ben.raw.join('\n');
    expect(all).not.toContain(secret.zh);
    expect(all).not.toMatch(/\p{Script=Han}/u);
    expect(textsOf(ben.sent)).not.toContain(secret.en.toLowerCase());
    // 👶 Ana gets six pictures, not which one; Ben none.
    expect(ana.view.subs!.choices).toHaveLength(6);
    expect(ben.view.subs!.choices).toBeNull();
    await g.act(ben, { t: 'guess', text: 'wrongo' });
    expect(ana.view.subs!.guesses).toMatchObject([{ by: ben.view.you, text: 'wrongo', right: false }]);
    await g.act(ben, { t: 'guess', text: `the ${secret.en}` });
    expect(ana.view.reveal).toMatchObject({ winner: ben.view.you, en: secret.en, zh: null, said: [], better: null });
    expect(g.host.view.reveal).toMatchObject({ zh: secret.zh, better_state: 'wanted', cheats: 1 });
    expect((await g.room().said(1))!.lines).toEqual(['这个很大，', secret.zh]);
    await g.room().keepBetter(1, { english: 'It is big.', better_zh: '它很大。', better_py: 'Tā hěn dà.', tip: 'ok' });
    expect(g.host.view.reveal!.better!.english).toBe('It is big.');
    expect(ben.raw.join('\n')).not.toContain('它很大');
  });

  it('time runs out by alarm', async () => {
    const g = await open();
    const ana = await g.guest('Ana');
    await g.act(g.host, { t: 'start', game: 'subs', level: 'harder' });
    await g.act(g.host, { t: 'talk' });
    await g.wait(TALK_MS);
    expect(ana.view.phase).toBe('reveal');
    expect(ana.view.reveal!.winner).toBeNull();
  });
});

describe('seats, limits and forgetting', () => {
  it('seven phones; the eighth is told it is full; a removed one can’t come back with its key', async () => {
    const g = await open();
    const phones: FakeWs[] = [];
    for (let i = 0; i < MAX_GUESTS; i++) phones.push(await g.guest(`P${i}`));
    const late = await g.guest('Late');
    expect(late.sent.at(-1)).toEqual({ type: 'refused', reason: 'full' });
    expect(late.closed).toBe(4003);
    const key = phones[0].key!;
    await g.act(g.host, { t: 'kick', id: phones[0].view.you });
    expect(phones[0].closed).toBe(4002);
    expect(await g.room().hasSeat(key)).toBe(false);
    expect(g.host.view.players).toHaveLength(6);
    await g.act(phones[1], { t: 'kick', id: phones[2].view.you });
    expect(g.host.view.players).toHaveLength(6);
  });

  it('two phones joining at the same moment both get a seat', async () => {
    const g = await open();
    const a = g.connect('guest');
    const b = g.connect('guest');
    await Promise.all([g.say(a, { type: 'hello', name: 'Sam' }), g.say(b, { type: 'hello', name: 'Sam' })]);
    expect(g.host.view.players.map((p) => p.name).sort()).toEqual(['Sam', 'Sam 2']);
    expect(new Set(g.host.view.players.map((p) => p.avatar)).size).toBe(2);
  });

  it('one socket saying hello many times at once gets one seat', async () => {
    const g = await open();
    const ws = g.connect('guest');
    await Promise.all(Array.from({ length: 6 }, (_, i) => g.say(ws, { type: 'hello', name: `S${i}` })));
    expect(g.host.view.players).toHaveLength(1);
    expect(ws.closed).toBeNull();
    expect(Object.keys(g.ctx.store.get('keys') as object)).toEqual([ws.view.you]);
    expect(ws.sent.filter((m) => m.type === 'view' && m.key)).toHaveLength(1);
  });

  it('the link replaced: a page that opened the old one and never said hello gets no seat; those in stay', async () => {
    const g = await open();
    const ana = await g.guest('Ana');
    const waiting = g.connect('guest');
    const back = g.connect('guest', false);
    await g.room().linkReplaced();
    expect([ana.closed, waiting.closed, back.closed]).toEqual([null, 4003, null]);
    await g.say(waiting, { type: 'hello', name: 'Late' });
    expect(g.host.view.players.map((p) => p.name)).toEqual(['Ana']);
    await g.say(back, { type: 'hello', key: ana.key });
    expect(back.view.you).toBe(g.host.view.players[0].id);
  });

  it('big, broken, unknown and too many messages are dropped; names are cleaned', async () => {
    const g = await open();
    const ana = await g.guest('  A\u202ena\n<script> xxxxxxxxxxxxxxxxxxxxxxx');
    expect(ana.view.players[0].name).toBe('A na script xxxx');
    const v = g.state().v;
    for (const bad of ['{', 'null', '[]', '{"type":"act"}', '{"type":"act","a":{"t":"nope"}}', JSON.stringify({ type: 'act', a: { t: 'name', name: 'y'.repeat(2000) } })]) await g.say(ana, bad);
    expect(g.state().v).toBe(v);
    await g.act(g.host, { t: 'start', game: 'subs', level: 'easy' });
    await g.act(g.host, { t: 'talk' });
    for (let i = 0; i < 50; i++) await g.act(ana, { t: 'guess', text: `g${i}` });
    expect(g.state().subs!.guess_count).toBeLessThanOrEqual(6);
    // An unseated page (no hello) can do nothing and hears nothing.
    const silent = g.connect('guest');
    await g.act(silent, { t: 'guess', text: 'x' });
    await g.act(g.host, { t: 'line', id: 1, text: '你好', final: true });
    expect(silent.raw).toEqual([]);
  });

  it('😂 reactions go to the others, never kept', async () => {
    const g = await open();
    const ana = await g.guest('Ana');
    const ben = await g.guest('Ben');
    await g.say(ana, { type: 'react', i: 0 });
    expect(ben.sent.at(-1)).toEqual({ type: 'react', i: 0, from: ana.view.you });
    await g.say(ana, { type: 'react', i: 99 });
    await g.say(ana, { type: 'react', i: '<b>' });
    expect(ben.sent.filter((m) => m.type === 'react')).toHaveLength(1);
  });

  it('nothing of the family is ever in D1, and closing the room forgets everything', async () => {
    const g = await open();
    const ana = await g.guest('Zebedee');
    await g.act(g.host, { t: 'start', game: 'subs', level: 'easy' });
    await g.act(g.host, { t: 'talk' });
    await g.act(ana, { t: 'guess', text: 'quux' });
    for (const t of db.rows<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")) {
      const rows = JSON.stringify(db.rows(`SELECT * FROM "${t.name}"`));
      expect(rows, t.name).not.toContain('Zebedee');
      expect(rows, t.name).not.toContain('quux');
    }
    await g.room().end();
    expect(g.ctx.store.size).toBe(0);
    expect(g.ctx.box.alarm).toBeNull();
    expect(ana.sent.at(-1)).toEqual({ type: 'refused', reason: 'ended' });
    expect([ana.closed, g.host.closed]).toEqual([4100, 4100]);
  });

  it('the room ends itself after its time', async () => {
    const g = await open();
    const ana = await g.guest('Ana');
    await g.wait(PARTY_TTL_MS + 1);
    expect(ana.closed).toBe(4100);
    expect(g.ctx.store.size).toBe(0);
    expect((await getPartyRow(db, g.row.id))!.ended_at).not.toBeNull();
    expect(await partyForToken(db, g.token)).toBeNull();
    const again = new PartyRoom(fakeCtx() as never, { DB: db } as never) as unknown as Room;
    expect(await again.meta(g.row.id)).toBeNull();
  });
});

describe('the routes', () => {
  type Stub = Partial<Record<'end' | 'linkReplaced' | 'fetch' | 'speech' | 'said' | 'keepBetter' | 'hasSeat', (...a: never[]) => Promise<unknown>>>;
  const app = (stub: Stub = {}, env: Record<string, unknown> = {}) => {
    const a = new Hono();
    mountPartyPublic(a as never);
    a.use('*', async (c, next) => {
      const id = c.req.header('X-Test-User');
      if (!id) return c.json({ error: 'Unauthorized' }, 401);
      c.set('user' as never, { id } as never);
      await next();
    });
    a.route('/api', partyRoutes as never);
    const e = { DB: db, SESSION_SECRET: 's', E2E_TEST_MODE: 'true', PARTY_ROOM: { idFromName: (x: string) => x, get: () => ({ end: async () => {}, linkReplaced: async () => {}, ...stub }) }, ...env };
    return (path: string, body?: unknown, user: string | null = HOST, headers: Record<string, string> = {}) =>
      a.request(path, { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(user ? { 'X-Test-User': user } : {}), ...headers } }, e as never);
  };

  it('one party at a time; the link opens it, a new link replaces the old, seat keys still work; nobody else’s', async () => {
    const ended: string[] = [];
    const req = app({ end: async () => void ended.push('x'), hasSeat: (async (k: string) => k.startsWith('K')) as never });
    const first = (await (await req('/api/party', {})).json()) as { room: { id: string }; token: string };
    const second = (await (await req('/api/party', {})).json()) as { room: { id: string }; token: string };
    expect(ended).toHaveLength(1);
    expect(JSON.stringify(db.rows('SELECT * FROM party_rooms'))).not.toContain(second.token);
    expect((await req('/api/party/join', { token: first.token }, null)).status).toBe(404);
    const join = (await (await req('/api/party/join', { token: second.token }, null)).json()) as { ticket: string; room: string; host_name: string };
    expect(join).toMatchObject({ room: second.room.id, host_name: 'Jerome' });
    expect(JSON.stringify(join)).not.toContain(HOST);
    // The ticket is for this room only, and says it is new.
    expect((await verifyJoinTicket({ SESSION_SECRET: 's' }, join.ticket, `party:${join.room}`))!.userId).toMatch(/^new:[0-9a-f]{16}$/);
    expect(await verifyJoinTicket({ SESSION_SECRET: 's' }, join.ticket, `play:${join.room}`)).toBeNull();
    await rotatePartyToken(db, join.room);
    expect((await req('/api/party/join', { token: second.token }, null)).status).toBe(404);
    expect((await req('/api/party/join', { room: join.room, key: 'K'.repeat(43) }, null)).status).toBe(200);
    expect((await req('/api/party/join', { room: join.room, key: 'Z'.repeat(43) }, null)).status).toBe(404);
    for (const bad of [{}, { token: 5 }, { room: '../x', key: 'K'.repeat(43) }, { token: 'x'.repeat(2000) }]) expect([400, 404, 413]).toContain((await req('/api/party/join', bad, null)).status);
    for (const p of ['link', 'join', 'speech', 'better', 'end']) {
      expect((await req(`/api/party/${join.room}/${p}`, { round: 1 }, 'someone-else')).status, p).toBe(404);
      expect((await req(`/api/party/${join.room}/${p}`, { round: 1 }, null)).status, p).toBe(401);
    }
  });

  it('a ticket from a link that was replaced opens nothing; a seat’s own does', async () => {
    const opened: (string | null)[] = [];
    let told = 0;
    const req = app({
      hasSeat: (async () => true) as never,
      linkReplaced: (async () => void told++) as never,
      fetch: (async (r: Request) => (opened.push(r.headers.get('X-Party-New')), new Response('in'))) as never,
    });
    const { room, token } = (await (await req('/api/party', {})).json()) as { room: { id: string }; token: string };
    const ticket = async (body: unknown) => ((await (await req('/api/party/join', body, null)).json()) as { ticket: string }).ticket;
    const socket = async (t: string) => (await req(`/api/party/${room.id}/ws?ticket=${t}`, undefined, null, { Upgrade: 'websocket' })).status;
    const old = await ticket({ token });
    const seat = await ticket({ room: room.id, key: 'K'.repeat(43) });
    expect(await socket(old)).toBe(200);
    const { token: next } = (await (await req(`/api/party/${room.id}/link`, {})).json()) as { token: string };
    expect(told).toBe(1);
    expect(await socket(old)).toBe(401);
    expect(await socket(seat)).toBe(200);
    expect(await socket(await ticket({ token: next }))).toBe(200);
    expect(opened).toEqual(['1', '0', '1']);
  });

  it('the voice only when the room allows it; the better way once', async () => {
    let calls = 0;
    const kept: unknown[] = [];
    const req = app({
      speech: (async (r: number) => (r === 1 ? '把袜子放在头上。' : null)) as never,
      said: (async (r: number) => (r === 1 ? { zh: '大象', en: 'elephant', lines: ['它很大'], better: calls++ ? { english: 'kept', better_zh: '好', better_py: 'hǎo', tip: 't' } : null } : null)) as never,
      keepBetter: (async (_r: number, b: unknown) => void kept.push(b)) as never,
    });
    const { room } = (await (await req('/api/party', {})).json()) as { room: { id: string } };
    const clip = (await (await req(`/api/party/${room.id}/speech`, { round: 1 })).json()) as { audio_base64: string };
    expect(clip.audio_base64.length).toBeGreaterThan(100);
    expect(JSON.stringify(clip)).not.toContain('袜子');
    expect((await req(`/api/party/${room.id}/speech`, { round: 2 })).status).toBe(409);
    expect((await req(`/api/party/${room.id}/speech`, {})).status).toBe(400);
    const b = (await (await req(`/api/party/${room.id}/better`, { round: 1 })).json()) as { better: { better_py: string } };
    expect(b.better.better_py).toMatch(/^Zhè zhǒng|^Zhèzhǒng/);
    expect(kept).toHaveLength(1);
    expect(((await (await req(`/api/party/${room.id}/better`, { round: 1 })).json()) as { better: { english: string } }).better.english).toBe('kept');
    expect(kept).toHaveLength(1);
    expect((await req(`/api/party/${room.id}/better`, { round: 9 })).status).toBe(409);
    expect((await req(`/api/party/${room.id}/end`, {})).status).toBe(200);
    expect((await req(`/api/party/${room.id}/join`, {})).status).toBe(410);
  });

  it('the better way: plain Chinese with the app’s own pinyin, or refused', async () => {
    expect(() => readBetter({ english: 'a', better_zh: 'hello 你好', tip: 't' })).toThrow();
    expect(() => readBetter({ english: 'a', better_zh: '', tip: 't' })).toThrow();
    const client = { messages: { create: async () => ({ stop_reason: 'tool_use', usage: {}, content: [{ type: 'tool_use', id: 't', name: 'better', input: { english: 'It has a long nose.', better_zh: '它的鼻子很长。', tip: 'Say 它的鼻子.' } }] }) } };
    expect(await betterWay({ zh: '大象', en: 'elephant', lines: ['它鼻子长'] }, { apiKey: 'k', client: client as never })).toEqual({ english: 'It has a long nose.', better_zh: '它的鼻子很长。', better_py: 'Tā de bízi hěncháng.', tip: 'Say 它的鼻子.' });
  });

  it('deleting the account closes the party', async () => {
    const { row } = await createParty(db, HOST);
    const ended: string[] = [];
    const env = { DB: db, AUDIO_BUCKET: { delete: async () => {} }, PARTY_ROOM: { idFromName: (x: string) => x, get: (x: string) => ({ end: async () => void ended.push(x) }) } };
    await deleteUserAccount(env as never, HOST, { requesterId: 'admin', adminEmail: 'admin@example.com', confirmEmail: EMAIL } as never);
    expect(ended).toEqual([row.id]);
    expect(db.rows('SELECT * FROM party_rooms')).toEqual([]);
  });
});
