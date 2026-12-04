import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CallRoom } from '../call-room';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import { type ServerMessage } from '@shared/calls';
import { POSE_BURST, MAX_POSE_MESSAGE_CHARS } from '@shared/call-activities';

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
    this.sent.push(JSON.parse(s));
  }
  close() {
    this.readyState = 3;
  }
  of<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[] {
    return this.sent.filter((m) => m.type === type) as Extract<ServerMessage, { type: T }>[];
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

function newCall(id: string, rel: string | null, by = TUTOR) {
  exec("INSERT INTO calls (id, relationship_id, created_by, status) VALUES (?, ?, ?, 'live')", id, rel, by);
}

/** The room's private steps the tests drive directly. */
interface Room {
  loadPages(): Promise<void>;
  persistNow(): Promise<void>;
  snapshot(): Promise<void>;
  webSocketMessage(ws: unknown, raw: string): Promise<void>;
}

async function openRoom(callId: string) {
  const ctx = fakeCtx();
  ctx.store.set('callId', callId);
  const room = new CallRoom(ctx as never, { DB: db } as never) as unknown as Room;
  await room.loadPages();
  const join = (userId: string, clientId: string) => {
    const ws = new FakeWs({ clientId, userId, name: userId, picture: null, state: { mic: true, cam: true, screen: false, recording: false }, instance: clientId, seen: Date.now() });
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

afterEach(() => vi.useRealTimers());

describe('CallRoom: 🧭 Directions', () => {
  async function started() {
    const r = await openRoom('c1');
    const t = r.join(TUTOR, 'ct');
    const s = r.join(STUDENT, 'cs');
    await r.say(t, { type: 'activity_start', activity_id: 'directions:clocktower' });
    const session = t.of('activity').at(-1)!.session!;
    return { ...r, t, s, session };
  }

  it('starts from a city id: the student walks, the tutor guides and hosts', async () => {
    const { s, session } = await started();
    expect(session.spec.kind).toBe('directions');
    expect(session.roles).toEqual({ a: STUDENT, b: TUTOR });
    expect(session.host).toBe(TUTOR);
    expect(s.of('activity').at(-1)!.session).toEqual(session);
  });

  it('refuses an unknown city', async () => {
    const { t, say } = await started();
    await say(t, { type: 'activity_start', activity_id: 'directions:atlantis' });
    expect(t.of('error').at(-1)?.message).toMatch(/isn’t available/);
  });

  it('relays the walker’s pose to the other person only, never stores it; arriving is a normal action', async () => {
    const { t, s, say, ctx, session } = await started();
    const before = JSON.stringify([...ctx.store.entries()]);
    await say(s, { type: 'pose', session_id: session.session_id, p: [4.123, 0, 38, 0.5, -0.1] });
    expect(t.of('pose').at(-1)).toEqual({ type: 'pose', from: 'cs', session_id: session.session_id, p: [4.12, 0, 38, 0.5, -0.1] });
    expect(s.of('pose')).toHaveLength(0); // not echoed
    // On a bike: the 6th number (1 = bike) goes through, so the guide's map shows him riding.
    await say(s, { type: 'pose', session_id: session.session_id, p: [5, 0, 38, 0.5, -0.1, 1] });
    expect(t.of('pose').at(-1)!.p).toEqual([5, 0, 38, 0.5, -0.1, 1]);
    expect(JSON.stringify([...ctx.store.entries()])).toBe(before); // nothing stored
    await say(s, { type: 'activity_action', session_id: session.session_id, action: { type: 'arrive' } });
    expect(t.of('activity').at(-1)!.session).toMatchObject({ phase: 'reveal', results: [{ round: 0, correct: true, by: STUDENT }] });
    await say(t, { type: 'activity_action', session_id: session.session_id, action: { type: 'next' } });
    expect(s.of('activity').at(-1)!.session).toMatchObject({ phase: 'play', round: 1 });
  });

  it('drops poses from the guide, for another session, malformed or oversized — silently', async () => {
    const { t, s, say, session } = await started();
    await say(t, { type: 'pose', session_id: session.session_id, p: [1, 0, 1, 0, 0] }); // the guide isn't the walker
    await say(s, { type: 'pose', session_id: 'old', p: [1, 0, 1, 0, 0] });
    await say(s, { type: 'pose', session_id: session.session_id, p: [1, 0, 1, 0] });
    await say(s, { type: 'pose', session_id: session.session_id, p: [1, 0, 1, 0, 'x'] });
    await say(s, { type: 'pose', session_id: session.session_id, p: [1e9, 0, 1, 0, 0] });
    await say(s, { type: 'pose', session_id: session.session_id, p: [1, 0, 1, 0, 0], pad: 'x'.repeat(MAX_POSE_MESSAGE_CHARS) });
    await say(s, { p: [1, 0, 1, 0, 0], type: 'pose', session_id: session.session_id, pad: 'x'.repeat(MAX_POSE_MESSAGE_CHARS) });
    expect(t.of('pose')).toHaveLength(0);
    expect(s.of('pose')).toHaveLength(0);
    expect(s.of('error')).toHaveLength(0);
    expect(t.of('error')).toHaveLength(0);
  });

  it('rate-limits a flood of poses', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const { t, s, say, session } = await started();
    for (let i = 0; i < 100; i++) await say(s, { type: 'pose', session_id: session.session_id, p: [i, 0, 1, 0, 0] });
    expect(t.of('pose').length).toBe(POSE_BURST);
    vi.setSystemTime(1_000_000 + 1000);
    for (let i = 0; i < 5; i++) await say(s, { type: 'pose', session_id: session.session_id, p: [i, 0, 1, 0, 0] });
    expect(t.of('pose').length).toBe(POSE_BURST + 5);
  });

  it('no poses once the activity is closed, or for another kind', async () => {
    const { t, s, say, session } = await started();
    await say(t, { type: 'activity_close', session_id: session.session_id });
    await say(s, { type: 'pose', session_id: session.session_id, p: [1, 0, 1, 0, 0] });
    await say(t, { type: 'activity_start', activity_id: 'describe-food-1' });
    const d = t.of('activity').at(-1)!.session!;
    await say(s, { type: 'pose', session_id: d.session_id, p: [1, 0, 1, 0, 0] });
    expect(t.of('pose')).toHaveLength(0);
  });

  it('poses don’t disturb the call: signalling still flows between them', async () => {
    const { t, s, say, session } = await started();
    for (let i = 0; i < 20; i++) await say(s, { type: 'pose', session_id: session.session_id, p: [i, 0, 1, 0, 0] });
    await say(s, { type: 'signal', to: 'ct', data: { sdp: 'x' } });
    expect(t.of('signal').at(-1)).toMatchObject({ from: 'cs', data: { sdp: 'x' } });
  });
});
