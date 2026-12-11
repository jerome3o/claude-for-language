import { describe, it, expect, beforeEach } from 'vitest';
import { PlayRoom } from '../play-room';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import { findActivity, type DescribeSpec } from '@shared/call-activities';
import type { PlayServerMessage } from '@shared/in-person';
import {
  createInPersonGame,
  gameForToken,
  inPersonAudioFor,
  InPersonError,
  rotateToken,
  storeInPersonAudio,
  deleteInPersonGame,
  listInPersonGames,
  MAX_OPEN_GAMES,
} from '../../services/in-person';
import { deleteUserAccount } from '../../services/admin/delete-user';

if (typeof (globalThis as { WebSocket?: unknown }).WebSocket === 'undefined') {
  (globalThis as { WebSocket?: unknown }).WebSocket = { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 };
}

const HOST = 'user-host-1';
const HOST_EMAIL = 'learner@example.com';
const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

class FakeWs {
  readyState = 1;
  raw: string[] = [];
  closed: number | null = null;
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
  }
  close(code?: number) {
    this.readyState = 3;
    this.closed = code ?? 1000;
  }
  get sent(): PlayServerMessage[] {
    return this.raw.map((s) => JSON.parse(s));
  }
  of<T extends PlayServerMessage['type']>(type: T): Extract<PlayServerMessage, { type: T }>[] {
    return this.sent.filter((m) => m.type === type) as Extract<PlayServerMessage, { type: T }>[];
  }
  last() {
    const states = this.sent.filter((m) => m.type === 'state' || m.type === 'welcome') as Extract<PlayServerMessage, { type: 'state' | 'welcome' }>[];
    return states.at(-1)!;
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
      deleteAll: async () => store.clear(),
      setAlarm: async () => {},
      deleteAlarm: async () => {},
    },
  };
}

function fakeBucket() {
  const objects = new Map<string, Uint8Array>();
  return {
    objects,
    put: async (k: string, v: Uint8Array) => {
      objects.set(k, v);
    },
    delete: async (k: string) => {
      objects.delete(k);
    },
  };
}

interface Room {
  meta(gameId?: string): Promise<unknown>;
  webSocketMessage(ws: unknown, raw: string): Promise<void>;
  webSocketClose(ws: unknown): Promise<void>;
  end(gameId?: string): Promise<void>;
  release(): Promise<void>;
  purge(): Promise<void>;
  alarm(): Promise<void>;
}

let db: SqliteD1;

beforeEach(async () => {
  db = await createSqliteD1();
  db.raw.run("INSERT INTO users (id, email, name) VALUES (?, ?, 'Jerome Example')", [HOST, HOST_EMAIL]);
});

async function openGame(activityId = 'describe-food-1') {
  const { row, token } = await createInPersonGame(db, HOST, activityId, true);
  const ctx = fakeCtx();
  const room = new PlayRoom(ctx as never, { DB: db } as never) as unknown as Room;
  await room.meta(row.id);
  let n = 0;
  const join = (side: 'host' | 'guest') => {
    const ws = new FakeWs({ clientId: `c${++n}`, side, claimed: side === 'host' });
    ctx.sockets.push(ws);
    return ws;
  };
  const say = (ws: FakeWs, msg: unknown) => room.webSocketMessage(ws as never, typeof msg === 'string' ? msg : JSON.stringify(msg));
  return { row, token, room, ctx, join, say };
}

describe('in-person games: the link', () => {
  it('stores only the token hash, finds the game by the token, refuses others; a new link replaces the old', async () => {
    const { row, token } = await createInPersonGame(db, HOST, 'describe-food-1', true);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = db.rows<{ token_hash: string }>('SELECT token_hash FROM in_person_games');
    expect(stored[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(token);
    expect((await gameForToken(db, token))?.id).toBe(row.id);
    expect(await gameForToken(db, token.slice(0, 42) + (token.endsWith('A') ? 'B' : 'A'))).toBeNull();
    expect(await gameForToken(db, 'short')).toBeNull();
    expect(await gameForToken(db, { token } as unknown)).toBeNull();
    // Expired: refused.
    expect(await gameForToken(db, token, row.expires_at + 1)).toBeNull();
    const fresh = await rotateToken(db, HOST, row.id);
    expect(await gameForToken(db, token)).toBeNull();
    expect((await gameForToken(db, fresh))?.id).toBe(row.id);
    // Someone else's game: 404.
    await expect(rotateToken(db, 'someone-else', row.id)).rejects.toBeInstanceOf(InPersonError);
  });

  it('refuses a game that can’t be played in person (Review together, a prepared one-off, unknown)', async () => {
    for (const id of ['directions:atlantis', 'review-together', 'prepared:abc', 'nope', 42]) {
      await expect(createInPersonGame(db, HOST, id, true)).rejects.toMatchObject({ status: 400 });
    }
  });
});

describe('PlayRoom', () => {
  it('one guest claims the seat; a second device is refused and knocks; the host can let it in', async () => {
    const { room, join, say } = await openGame();
    const host = join('host');
    const g1 = join('guest');
    // Nothing before hello.
    await say(g1, { type: 'ready' });
    expect(g1.sent).toEqual([]);
    await say(g1, { type: 'hello', name: 'Li' });
    const w = g1.of('welcome')[0];
    expect(w.side).toBe('guest');
    expect(w.guest_key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(w.game).toMatchObject({ activity_id: 'describe-food-1', host_name: 'Jerome', record: true });
    expect(host.last().lobby).toMatchObject({ guest_here: true, guest_name: 'Li', guest_ready: false });

    // A second device with the link but no key: refused, the host sees a knock.
    const g2 = join('guest');
    await say(g2, { type: 'hello' });
    expect(g2.of('refused')[0].reason).toBe('taken');
    expect(g2.closed).toBe(4003);
    expect(host.last().lobby.knocks).toBe(1);
    // A wrong key: also refused.
    const g3 = join('guest');
    await say(g3, { type: 'hello', guest_key: 'x'.repeat(43) });
    expect(g3.of('refused')[0].reason).toBe('taken');

    // The first page reloads with its key: it gets the seat back (the old socket goes).
    const g1b = join('guest');
    await say(g1b, { type: 'hello', guest_key: w.guest_key });
    expect(g1b.of('welcome')).toHaveLength(1);
    expect(g1.closed).toBe(4000);

    // The guest can't end the game (a release is the host's new-link route only, never a socket message).
    await say(g1b, { type: 'release_guest' });
    await say(g1b, { type: 'end' });
    expect(host.last().lobby.status).toBe('waiting');
    // The host makes a new link (the route calls release()): the seat is free, the old page is told and closed.
    await room.release();
    expect(g1b.of('refused').at(-1)?.reason).toBe('released');
    expect(g1b.closed).toBe(4002);
    expect(host.last().lobby).toMatchObject({ guest_here: false, knocks: 0, guest_name: '' });
    const g4 = join('guest');
    await say(g4, { type: 'hello' });
    expect(g4.of('welcome')[0].guest_key).toBeTruthy();
    expect(g4.of('welcome')[0].guest_key).not.toBe(w.guest_key);
  });

  it('Ready starts the game: the guest takes the tutor’s side, the learner hosts; no real user id or e-mail reaches the guest', async () => {
    const { row, join, say } = await openGame();
    const host = join('host');
    const guest = join('guest');
    await say(guest, { type: 'hello' });
    await say(guest, { type: 'ready', name: '  <b>Li\u0000 Na</b>  ' });
    const s = guest.last().session!;
    expect(s).toBeTruthy();
    // describe: tutor_role = b (the guesser) → the guest guesses, the learner describes.
    expect(s.roles).toEqual({ a: 'host', b: 'guest' });
    expect(s.host).toBe('host');
    expect(s.names).toEqual({ host: 'Jerome', guest: 'b Li Na /b' });
    expect(host.last().lobby).toMatchObject({ status: 'playing', guest_ready: true });
    const db1 = db.rows<{ status: string; guest_name: string; session_id: string }>('SELECT status, guest_name, session_id FROM in_person_games')[0];
    expect(db1).toMatchObject({ status: 'playing', guest_name: 'b Li Na /b', session_id: s.session_id });
    for (const raw of guest.raw) {
      expect(raw).not.toContain(HOST);
      expect(raw).not.toContain(HOST_EMAIL);
      expect(raw).not.toContain('Example');
      expect(raw).not.toContain(row.token_hash);
    }

    // Shape checks before the engine: wrong types, unknown types, huge strings, huge frames.
    const v = s.v;
    for (const action of [{ type: 'pick', option: 7 }, { type: 'pick' }, { type: 'nuke' }, { type: 'pick', option: 'x'.repeat(500) }, null, 'pick']) {
      await say(guest, { type: 'action', session_id: s.session_id, action });
    }
    await say(guest, 'x'.repeat(10_000));
    expect(host.last().session!.v).toBe(v);
    // The guest may not use the host's controls.
    await say(guest, { type: 'action', session_id: s.session_id, action: { type: 'swap_roles' } });
    expect(host.last().session!.v).toBe(v);

    // The guest guesses right: both see it; the result + the LEARNER's best are kept.
    const spec = findActivity('describe-food-1') as DescribeSpec;
    await say(guest, { type: 'action', session_id: s.session_id, action: { type: 'pick', option: spec.items[0].hanzi } });
    expect(host.last().session).toMatchObject({ phase: 'reveal', results: [{ round: 0, correct: true, by: 'guest' }] });
    const saved = db.rows<{ summary_json: string; best_stars: number }>('SELECT summary_json, best_stars FROM in_person_games')[0];
    expect(JSON.parse(saved.summary_json)).toMatchObject({ played: 1, correct: 1 });
    const bests = db.rows<{ user_id: string; activity_id: string }>('SELECT user_id, activity_id FROM call_game_bests');
    expect(bests).toEqual([{ user_id: HOST, activity_id: 'describe-food-1' }]);

    // The host swaps roles (his control).
    await say(host, { type: 'action', session_id: s.session_id, action: { type: 'swap_roles' } });
    expect(guest.last().session!.roles).toEqual({ a: 'guest', b: 'host' });

    // A stale session id: just the sender is told what is true.
    const before = guest.raw.length;
    await say(host, { type: 'action', session_id: 'old', action: { type: 'next' } });
    expect(guest.raw.length).toBe(before);

    // Ready again / renaming after the start does nothing.
    await say(guest, { type: 'ready', name: 'Someone' });
    expect(host.last().session!.names.guest).toBe('b Li Na /b');
  });

  it('the host ends it: the guest page is told and closed, the link stops working, nothing more is played', async () => {
    const { row, token, join, say } = await openGame('quiz-tones-1');
    const host = join('host');
    const guest = join('guest');
    await say(guest, { type: 'hello' });
    await say(guest, { type: 'ready' });
    const s = host.last().session!;
    await say(host, { type: 'end' });
    expect(guest.last().lobby.status).toBe('ended');
    expect(guest.closed).toBe(4100);
    expect(db.rows<{ status: string; ended_at: number }>('SELECT status, ended_at FROM in_person_games')[0]).toMatchObject({ status: 'ended' });
    expect(await gameForToken(db, token)).toBeNull();
    const v = host.last().session!.v;
    await say(host, { type: 'action', session_id: s.session_id, action: { type: 'ask' } });
    expect(host.last().session!.v).toBe(v);
    // A guest page that comes back gets nothing (the room was purged; /api/play/join refuses the dead link first).
    const again = join('guest');
    await say(again, { type: 'hello' });
    expect(again.sent).toEqual([]);
    expect((await listInPersonGames(db, HOST))[0]).toMatchObject({ id: row.id, status: 'ended', title: expect.any(String) });
  });
});

describe('PlayRoom: ending, purging, deleting', () => {
  it('ending purges the room: storage and alarm gone, every page closed, the result and best kept in D1', async () => {
    const { ctx, join, say } = await openGame();
    const host = join('host');
    const guest = join('guest');
    await say(guest, { type: 'hello', name: 'Li' });
    await say(guest, { type: 'ready' });
    const s = host.last().session!;
    const spec = findActivity('describe-food-1') as DescribeSpec;
    await say(guest, { type: 'action', session_id: s.session_id, action: { type: 'pick', option: spec.items[0].hanzi } });
    await say(host, { type: 'end' });
    expect(ctx.store.size).toBe(0);
    expect(host.closed).toBe(4100);
    expect(guest.closed).toBe(4100);
    expect(host.last().lobby.status).toBe('ended'); // the last state reached both pages first
    const row = db.rows<{ status: string; summary_json: string | null; guest_name: string }>('SELECT status, summary_json, guest_name FROM in_person_games')[0];
    expect(row.status).toBe('ended');
    expect(JSON.parse(row.summary_json!)).toMatchObject({ correct: 1 });
    expect(db.rows('SELECT user_id FROM call_game_bests')).toEqual([{ user_id: HOST }]);
    // A page coming back gets nothing: the room doesn't come back for an ended game.
    const again = join('guest');
    await say(again, { type: 'hello' });
    expect(again.sent).toEqual([]);
    expect(ctx.store.size).toBe(0);
  });

  it('the end route works when the host never connected: the row is ended, the link is dead', async () => {
    const { row, token } = await createInPersonGame(db, HOST, 'describe-food-1', true);
    const ctx = fakeCtx();
    const room = new PlayRoom(ctx as never, { DB: db } as never) as unknown as Room;
    await room.end(row.id);
    expect(db.rows<{ status: string }>('SELECT status FROM in_person_games')[0].status).toBe('ended');
    expect(await gameForToken(db, token)).toBeNull();
    expect(ctx.store.size).toBe(0);
  });

  it('a deleted game writes nothing again (no best for a deleted user): the next action / the alarm purges the room', async () => {
    const { row, ctx, join, say, room } = await openGame();
    const host = join('host');
    const guest = join('guest');
    await say(guest, { type: 'hello' });
    await say(guest, { type: 'ready' });
    const s = host.last().session!;
    // The account / the game is deleted (its rows go) while the room still runs.
    db.raw.run('DELETE FROM in_person_games WHERE id = ?', [row.id]);
    const spec = findActivity('describe-food-1') as DescribeSpec;
    await say(guest, { type: 'action', session_id: s.session_id, action: { type: 'pick', option: spec.items[0].hanzi } });
    expect(db.rows('SELECT user_id FROM call_game_bests')).toEqual([]);
    expect(ctx.store.size).toBe(0);
    expect(guest.closed).toBe(4100);
    await room.alarm();
    expect(db.rows('SELECT user_id FROM call_game_bests')).toEqual([]);
    expect(db.rows('SELECT id FROM in_person_games')).toEqual([]);
  });

  it('a new link during play frees the seat: the intruder is out, a new phone joins the running game', async () => {
    const { token, room, join, say, row } = await openGame();
    const host = join('host');
    const intruder = join('guest');
    await say(intruder, { type: 'hello', name: 'X' });
    await say(intruder, { type: 'ready' });
    const s = host.last().session!;
    const fresh = await rotateToken(db, HOST, row.id);
    await room.release();
    expect(intruder.of('refused').at(-1)?.reason).toBe('released');
    expect(intruder.closed).toBe(4002);
    expect(await gameForToken(db, token)).toBeNull();
    expect((await gameForToken(db, fresh))?.id).toBe(row.id);
    const real = join('guest');
    await say(real, { type: 'hello' });
    const w = real.of('welcome')[0];
    expect(w.session?.session_id).toBe(s.session_id);
    expect(w.lobby).toMatchObject({ status: 'playing', guest_here: true });
  });

  it('purge (game deleted / account deleted) closes every page and empties the room', async () => {
    const { room, ctx, join, say } = await openGame();
    const host = join('host');
    const guest = join('guest');
    await say(guest, { type: 'hello' });
    await room.purge();
    expect(ctx.store.size).toBe(0);
    expect([host.closed, guest.closed]).toEqual([4100, 4100]);
  });
});

describe('in-person games: limits and account deletion', () => {
  it('caps the open games per host', async () => {
    for (let i = 0; i < MAX_OPEN_GAMES; i++) await createInPersonGame(db, HOST, 'describe-food-1', true);
    await expect(createInPersonGame(db, HOST, 'describe-food-1', true)).rejects.toMatchObject({ status: 409 });
    db.raw.run("UPDATE in_person_games SET status = 'ended'");
    await expect(createInPersonGame(db, HOST, 'describe-food-1', true)).resolves.toBeTruthy();
  });

  it('account deletion removes the games and purges their rooms (open ones and recently ended)', async () => {
    const open = await createInPersonGame(db, HOST, 'describe-food-1', true);
    const ended = await createInPersonGame(db, HOST, 'quiz-tones-1', true);
    db.raw.run("UPDATE in_person_games SET status = 'ended', ended_at = ? WHERE id = ?", [Date.now(), ended.row.id]);
    const old = await createInPersonGame(db, HOST, 'quiz-tones-1', true);
    db.raw.run("UPDATE in_person_games SET status = 'ended', ended_at = 1, expires_at = 2 WHERE id = ?", [old.row.id]);
    const purged: string[] = [];
    const ns = {
      idFromName: (name: string) => name,
      get: (id: string) => ({ purge: async () => void purged.push(id) }),
    };
    const bucket = { list: async () => ({ objects: [], truncated: false }), delete: async () => undefined };
    db.raw.run("INSERT INTO users (id, email, name) VALUES ('admin-1', 'admin@example.com', 'Admin')");
    await deleteUserAccount({ DB: db, AUDIO_BUCKET: bucket, PLAY_ROOM: ns } as never, HOST, { actorId: 'admin-1', confirmEmail: HOST_EMAIL });
    expect(db.rows('SELECT id FROM in_person_games')).toEqual([]);
    expect(purged.sort()).toEqual([open.row.id, ended.row.id].sort());
  });
});

describe('PlayRoom: 🧭 the city walk', () => {
  it('relays the walker’s pose to the other phone only — not the guide’s, not a stale session, not stored', async () => {
    const { ctx, join, say } = await openGame('directions:clocktower');
    const host = join('host');
    const guest = join('guest');
    await say(guest, { type: 'hello' });
    await say(guest, { type: 'ready' });
    const s = host.last().session!;
    expect(s.spec.kind).toBe('directions');
    const walker = s.roles.a === 'host' ? host : guest;
    const guide = walker === host ? guest : host;
    await say(walker, { type: 'pose', session_id: s.session_id, p: [1, 1.6, 2, 0.5, 0] });
    expect(guide.of('pose')).toEqual([{ type: 'pose', session_id: s.session_id, p: [1, 1.6, 2, 0.5, 0] }]);
    expect(walker.of('pose')).toEqual([]);
    // The guide can't send one; a bad pose / an old session is dropped.
    await say(guide, { type: 'pose', session_id: s.session_id, p: [1, 1, 1, 0, 0] });
    await say(walker, { type: 'pose', session_id: 'old', p: [1, 1, 1, 0, 0] });
    await say(walker, { type: 'pose', session_id: s.session_id, p: [1, 'x', 1, 0, 0] });
    expect(guide.of('pose')).toHaveLength(1);
    expect(walker.of('pose')).toHaveLength(0);
    expect([...ctx.store.keys()].some((k) => k.includes('pose'))).toBe(false);
  });
});

describe('in-person games: the recording', () => {
  const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]);

  it('keeps the host’s recording privately; only he gets it; deleting the game removes it', async () => {
    const bucket = fakeBucket();
    const env = { DB: db, AUDIO_BUCKET: bucket } as never;
    const { row } = await createInPersonGame(db, HOST, 'describe-food-1', true);
    await expect(storeInPersonAudio(env, HOST, row.id, new Uint8Array([1, 2, 3, 4, 5]), null)).rejects.toMatchObject({ status: 415 });
    await expect(storeInPersonAudio(env, 'someone-else', row.id, webm, null)).rejects.toMatchObject({ status: 404 });
    const stored = await storeInPersonAudio(env, HOST, row.id, webm, 61_000);
    expect(stored.key).toBe(`in-person-audio/${HOST}/${row.id}.webm`);
    expect(bucket.objects.has(stored.key)).toBe(true);
    expect(await inPersonAudioFor(db, HOST, row.id)).toEqual({ key: stored.key, mime: 'audio/webm' });
    expect(await inPersonAudioFor(db, 'someone-else', row.id)).toBeNull();
    expect((await listInPersonGames(db, HOST))[0]).toMatchObject({ has_audio: true, audio_ms: 61_000 });
    await deleteInPersonGame(env, HOST, row.id);
    expect(bucket.objects.size).toBe(0);
    expect(db.rows('SELECT id FROM in_person_games')).toEqual([]);
  });

  it('refuses a recording for a game made without recording', async () => {
    const env = { DB: db, AUDIO_BUCKET: fakeBucket() } as never;
    const { row } = await createInPersonGame(db, HOST, 'describe-food-1', false);
    await expect(storeInPersonAudio(env, HOST, row.id, webm, null)).rejects.toMatchObject({ status: 409 });
  });
});

describe('PlayRoom: 🇨🇳 Chinese only & 🎲 game feedback in person', () => {
  async function openChineseOnly(activityId = 'describe-food-1', chineseOnly = true) {
    const { row } = await createInPersonGame(db, HOST, activityId, true, Date.now(), chineseOnly);
    const ctx = fakeCtx();
    const sent: unknown[] = [];
    const room = new PlayRoom(ctx as never, { DB: db, E2E_TEST_MODE: 'true', CALL_QUEUE: { send: async (m: unknown) => void sent.push(m) } } as never) as unknown as Room;
    await room.meta(row.id);
    let n = 0;
    const join = (side: 'host' | 'guest') => {
      const ws = new FakeWs({ clientId: `c${++n}`, side, claimed: side === 'host' });
      ctx.sockets.push(ws);
      return ws;
    };
    const say = (ws: FakeWs, msg: unknown) => room.webSocketMessage(ws as never, JSON.stringify(msg));
    const host = join('host');
    const guest = join('guest');
    await say(guest, { type: 'hello' });
    await say(guest, { type: 'ready', name: 'Ana' });
    return { row, room, host, guest, say, sent };
  }

  it('the session is Chinese only; the host’s English is flagged as “someone”’s; the guest can’t report English but can dismiss a flag', async () => {
    const { host, guest, say } = await openChineseOnly();
    const s = host.last().session!;
    expect(s.chinese_only).toBe(true);
    expect(guest.of('welcome')[0].game.chinese_only).toBe(true);
    expect(s.names.someone).toBe('someone');
    await say(guest, { type: 'action', session_id: s.session_id, action: { type: 'english', text: 'how do you say this', words: 4 } });
    expect(host.last().session!.english).toEqual([]);
    await say(host, { type: 'action', session_id: s.session_id, action: { type: 'english', text: 'how do you say this', words: 4 } });
    const flags = host.last().session!.english!;
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({ by: 'someone', text: 'how do you say this', round: 0 });
    // Bad shapes never reach the engine.
    await say(host, { type: 'action', session_id: s.session_id, action: { type: 'english', text: 7, words: 4 } });
    expect(host.last().session!.english).toHaveLength(1);
    // "That wasn't English" from the guest page.
    await say(guest, { type: 'action', session_id: s.session_id, action: { type: 'english_dismiss', id: flags[0].id } });
    expect(host.last().session!.english![0].dismissed_by).toBe('guest');
  });

  it('Chinese only off: no flags; ending a played game queues the after-game feedback (in person), an unplayed one doesn’t', async () => {
    const off = await openChineseOnly('describe-food-1', false);
    const s = off.host.last().session!;
    expect(s.chinese_only).toBeUndefined();
    await off.say(off.host, { type: 'action', session_id: s.session_id, action: { type: 'english', text: 'how do you say this', words: 4 } });
    expect(off.host.last().session!.english ?? []).toEqual([]);
    const spec = findActivity('describe-food-1') as DescribeSpec;
    await off.say(off.guest, { type: 'action', session_id: s.session_id, action: { type: 'pick', option: spec.items[0].hanzi } });
    await off.room.end();
    expect(off.sent).toEqual([{ kind: 'game_feedback', callId: off.row.id, inPerson: true }]);
    const unplayed = await openChineseOnly('describe-food-1', true);
    await unplayed.room.end();
    expect(unplayed.sent).toEqual([]);
  });
});
