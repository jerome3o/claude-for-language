import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CallRoom } from '../call-room';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import { type ServerMessage } from '@shared/calls';
import { bookingDealOf, errandDealOf, findActivity, meetDealOf, meetSolution, type BillSpec, type DescribeSpec, type TwentySpec } from '@shared/call-activities';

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

describe('CallRoom: in-call activities', () => {
  it('starts with roles from the relationship, runs the state machine, resyncs stale actions and keeps the result', async () => {
    const { room, ctx, join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    // An unknown activity is refused.
    await say(s, { type: 'activity_start', activity_id: 'nope' });
    expect(s.of('error').at(-1)?.message).toMatch(/isn’t available/);
    // The STUDENT starts it, but the relationship's tutor (the recipient here) is the host.
    await say(s, { type: 'activity_start', activity_id: 'describe-food-1' });
    const started = t.of('activity').at(-1)!.session!;
    expect(s.of('activity').at(-1)!.session).toEqual(started);
    expect(started.roles).toEqual({ a: STUDENT, b: TUTOR }); // the student describes
    expect(started.host).toBe(TUTOR);
    expect(started.names).toEqual({ [TUTOR]: TUTOR, [STUDENT]: STUDENT });
    expect((ctx.store.get('activity') as { v: number }).v).toBe(1);

    // The describer may not guess: refused → only the sender is told the current state.
    const before = t.sent.length;
    await say(s, { type: 'activity_action', session_id: started.session_id, action: { type: 'pick', option: started.data.options![0] } });
    expect(t.sent.length).toBe(before);
    expect(s.of('activity').at(-1)!.session!.v).toBe(1);
    // A stale session id: the same.
    await say(t, { type: 'activity_action', session_id: 'old', action: { type: 'skip' } });
    expect(t.of('activity').at(-1)!.session!.session_id).toBe(started.session_id);

    // The tutor guesses right: both see the reveal.
    const spec = findActivity('describe-food-1') as DescribeSpec;
    await say(t, { type: 'activity_action', session_id: started.session_id, action: { type: 'pick', option: spec.items[0].hanzi } });
    expect(s.of('activity').at(-1)!.session).toMatchObject({ phase: 'reveal', v: 2, results: [{ round: 0, correct: true }] });
    // Nothing is written until someone leaves / it finishes / it is closed…
    await room.snapshot();
    let rows = db.rows<{ id: string; lesson_id: string; activity_id: string; summary_json: string }>('SELECT id, lesson_id, activity_id, summary_json FROM call_activities');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: started.session_id, lesson_id: 'les-1', activity_id: 'describe-food-1' });
    expect(JSON.parse(rows[0].summary_json)).toMatchObject({ played: 1, correct: 1, finished: false });

    // Close: kept (upserted) and everyone's tile goes away.
    await say(s, { type: 'activity_action', session_id: started.session_id, action: { type: 'finish' } });
    await say(s, { type: 'activity_close', session_id: started.session_id });
    expect(t.of('activity').at(-1)!.session).toBeNull();
    rows = db.rows('SELECT id, lesson_id, activity_id, summary_json FROM call_activities');
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0].summary_json)).toMatchObject({ finished: true });
    expect(ctx.store.get('activity')).toBeNull();
  });

  it('starting another keeps the first one’s result; an unplayed one leaves nothing behind', async () => {
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    join(STUDENT, 'cs');
    await say(t, { type: 'activity_start', activity_id: 'quiz-tones-1' });
    const q = t.of('activity').at(-1)!.session!;
    await say(t, { type: 'activity_start', activity_id: 'dictation-everyday-1' });
    expect(db.rows('SELECT id FROM call_activities')).toEqual([]);
    const d = t.of('activity').at(-1)!.session!;
    expect(d.session_id).not.toBe(q.session_id);
    expect(d.roles).toEqual({ a: TUTOR, b: STUDENT });
    await say(t, { type: 'activity_action', session_id: d.session_id, action: { type: 'skip' } });
    await say(t, { type: 'activity_start', activity_id: 'quiz-tones-1' });
    // Only a skipped round — nothing played, not finished: nothing kept.
    expect(db.rows('SELECT id FROM call_activities')).toEqual([]);
  });

  it('a solo call holds both roles', async () => {
    exec("INSERT INTO calls (id, relationship_id, created_by, status) VALUES ('solo', NULL, ?, 'live')", TUTOR);
    const { join, say } = await openRoom('solo');
    const t = join(TUTOR, 'ct');
    await say(t, { type: 'activity_start', activity_id: 'dictation-everyday-1' });
    const sess = t.of('activity').at(-1)!.session!;
    expect(sess.roles).toEqual({ a: TUTOR, b: TUTOR });
    for (const action of [{ type: 'ask' }, { type: 'draft', text: '你好' }, { type: 'reveal' }]) {
      await say(t, { type: 'activity_action', session_id: sess.session_id, action });
    }
    expect(t.of('activity').at(-1)!.session!.results[0]).toMatchObject({ correct: true, answer: '你好' });
  });

  it('someone who arrived after the start takes a role with their first action', async () => {
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    await say(t, { type: 'activity_start', activity_id: 'describe-food-1' });
    const solo = t.of('activity').at(-1)!.session!;
    expect(solo.roles).toEqual({ a: TUTOR, b: TUTOR });
    const s = join(STUDENT, 'cs');
    // The student (now the describer) skips the round: accepted, roles split, both told.
    await say(s, { type: 'activity_action', session_id: solo.session_id, action: { type: 'skip' } });
    const after = t.of('activity').at(-1)!.session!;
    expect(after.roles).toEqual({ a: STUDENT, b: TUTOR });
    expect(after.round).toBe(1);
    expect(s.of('activity').at(-1)!.session).toEqual(after);
    // A new start with both in the call splits the roles straight away.
    await say(t, { type: 'activity_start', activity_id: 'quiz-tones-1' });
    const q = t.of('activity').at(-1)!.session!;
    expect(q.roles).toEqual({ a: TUTOR, b: STUDENT });
  });
});

describe('CallRoom: prepared activities (docs/VIDEO_CALLS.md "Prepared activities")', () => {
  const spec = {
    id: 'job-1-1', kind: 'dictation', title: "Dictation: last lesson's words", level: 'elementary', topic: 'Last lesson', summary: 's',
    role_names: { a: 'Reader', b: 'Writer' }, tutor_role: 'a',
    items: [{ hanzi: '头疼', pinyin: 'tóuténg', english: 'headache' }, { hanzi: '发烧', pinyin: 'fāshāo', english: 'fever' }, { hanzi: '感冒', pinyin: 'gǎnmào', english: 'a cold' }],
  };
  const prepare = (id: string, rel: string, json: unknown = spec) =>
    exec(
      "INSERT INTO prepared_activities (id, relationship_id, tutor_id, student_id, job_id, kind, title, why, spec_json, status) VALUES (?, ?, ?, ?, 'job-1', 'dictation', 't', 'why', ?, 'ready')",
      id, rel, TUTOR, STUDENT, JSON.stringify(json),
    );

  it('only the tutor starts one, only from this relationship; it plays like a catalogue activity and is marked used', async () => {
    exec("INSERT INTO users (id, email, name) VALUES ('other', 'o@example.com', 'Other')");
    exec("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel-2', 'other', ?, 'student', 'active')", TUTOR);
    prepare('job-1-1', 'rel-1');
    prepare('job-9-1', 'rel-2');
    prepare('job-1-2', 'rel-1', { ...spec, items: [] }); // broken: refused, never started
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    // The student can't start the tutor's prepared material.
    await say(s, { type: 'activity_start', activity_id: 'prepared:job-1-1' });
    expect(s.of('error').at(-1)?.message).toMatch(/Only the tutor/);
    expect(t.of('activity')).toHaveLength(0);
    // Another student's / a broken one: not available.
    await say(t, { type: 'activity_start', activity_id: 'prepared:job-9-1' });
    expect(t.of('error').at(-1)?.message).toMatch(/isn’t available/);
    await say(t, { type: 'activity_start', activity_id: 'prepared:job-1-2' });
    expect(t.of('error').at(-1)?.message).toMatch(/isn’t available/);
    expect(db.rows<{ status: string }>("SELECT status FROM prepared_activities WHERE id = 'job-1-2'")[0].status).toBe('ready');

    await say(t, { type: 'activity_start', activity_id: 'prepared:job-1-1' });
    const started = s.of('activity').at(-1)!.session!;
    expect(started.spec.id).toBe('prepared:job-1-1');
    expect(started.roles).toEqual({ a: TUTOR, b: STUDENT }); // the tutor reads, the student writes
    await say(t, { type: 'activity_action', session_id: started.session_id, action: { type: 'ask' } });
    await say(s, { type: 'activity_action', session_id: started.session_id, action: { type: 'draft', text: '头疼' } });
    await say(s, { type: 'activity_action', session_id: started.session_id, action: { type: 'submit' } });
    await say(t, { type: 'activity_action', session_id: started.session_id, action: { type: 'reveal' } });
    expect(t.of('activity').at(-1)!.session).toMatchObject({ phase: 'reveal', results: [{ round: 0, correct: true }] });
    const row = db.rows<{ status: string; used_in_call_id: string }>("SELECT status, used_in_call_id FROM prepared_activities WHERE id = 'job-1-1'")[0];
    expect(row).toEqual({ status: 'used', used_in_call_id: 'c1' });
    await say(t, { type: 'activity_close', session_id: started.session_id });
    expect(db.rows<{ activity_id: string }>('SELECT activity_id FROM call_activities')).toEqual([{ activity_id: 'prepared:job-1-1' }]);
  });
});

describe('CallRoom: arrange the room (摆一摆)', () => {
  it('the student arranges, the tutor guides and sees each move; values are checked, floods dropped; Check scores; closing keeps the summary', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] });
    const { join, say, room } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    await say(t, { type: 'activity_start', activity_id: 'arrange-bedroom-1' });
    const started = s.of('activity').at(-1)!.session!;
    expect(started.spec.kind).toBe('arrange');
    expect(started.roles).toEqual({ a: STUDENT, b: TUTOR }); // the tutor guides
    const act = (ws: FakeWs, action: unknown, session_id = started.session_id) => say(ws, { type: 'activity_action', session_id, action });
    const v = () => t.of('activity').at(-1)!.session!.v;

    // The student drags the lamp onto the desk: the tutor sees it.
    await act(s, { type: 'arrange_move', item: 'lamp', x: 31.4, y: 11.2 });
    expect(t.of('activity').at(-1)!.session!.data.board).toEqual({ lamp: { x: 31, y: 11, r: 0, under: false } });
    const afterLamp = v();

    // Refused, nothing broadcast to the tutor: the guide moving things, unknown pieces, off the board,
    // wrong types, under where nothing is, a piece of another round, garbage, a stale session.
    await act(t, { type: 'arrange_move', item: 'cup', x: 50, y: 12 });
    expect(t.of('activity').at(-1)!.session!.v).toBe(afterLamp); // only the tutor is told what is true now
    const sentToTutor = t.sent.length;
    for (const bad of [
      { type: 'arrange_move', item: 'sofa', x: 50, y: 12 },
      { type: 'arrange_move', item: 'cup', x: 150, y: 12 },
      { type: 'arrange_move', item: 'cup', x: 50, y: -1 },
      { type: 'arrange_move', item: 'cup', x: '50', y: 12 },
      { type: 'arrange_move', item: 'cup', x: 50, y: 12, r: 90 },
      { type: 'arrange_move', item: 'cup', x: 10, y: 60, under: true },
      { type: 'arrange_move', item: 'chair', x: 40, y: 27 },
      { type: 'arrange_move', item: { toString: 'cup' }, x: 50, y: 12 },
      { type: 'arrange_remove', item: 'cup' },
      { nonsense: true },
      'arrange_move',
      null,
    ]) await act(s, bad);
    await act(s, { type: 'arrange_move', item: 'cup', x: 50, y: 12 }, 'stale-session');
    await say(s, { type: 'activity_action', session_id: started.session_id });
    // Not even JSON: ignored, never thrown.
    await room.webSocketMessage(s as never, '{"type":"activity_action",');
    expect(t.sent.length).toBe(sentToTutor);
    expect(v()).toBe(afterLamp);

    // Every move counts against the budget, refused ones too — by now it is spent.
    await act(s, { type: 'arrange_move', item: 'cup', x: 50, y: 12 });
    expect(v()).toBe(afterLamp);
    // A flood a little later: at most ARRANGE_MOVES_PER_SECOND land.
    vi.setSystemTime(Date.now() + 1500);
    for (let i = 0; i < 40; i++) await act(s, { type: 'arrange_move', item: 'cup', x: 40 + (i % 20), y: 60 });
    const landed = v() - afterLamp;
    expect(landed).toBeGreaterThan(0);
    expect(landed).toBeLessThanOrEqual(10);
    // A second later the budget is back.
    vi.setSystemTime(Date.now() + 1500);
    await act(s, { type: 'arrange_move', item: 'cup', x: 50, y: 12 });
    await act(s, { type: 'arrange_move', item: 'shoes', x: 84, y: 40, under: true });
    expect(t.of('activity').at(-1)!.session!.data.board).toMatchObject({ cup: { x: 50, y: 12 }, shoes: { under: true } });

    // The tutor presses Check: both see the score and the wrong piece (the book is still in the tray).
    await act(t, { type: 'reveal' });
    for (const ws of [t, s]) {
      expect(ws.of('activity').at(-1)!.session).toMatchObject({ phase: 'reveal', data: { wrong: ['book'] }, results: [{ round: 0, answer: '3/4', items_right: 3, items_total: 4 }] });
    }
    await act(s, { type: 'next' });
    expect(t.of('activity').at(-1)!.session).toMatchObject({ round: 1, phase: 'play', data: { board: {} } });

    // Close: the summary keeps the scene, rounds, pieces right / total and the words used.
    await act(t, { type: 'finish' });
    await say(t, { type: 'activity_close', session_id: started.session_id });
    for (const ws of [t, s]) expect(ws.of('activity').at(-1)!.session).toBeNull();
    const rows = db.rows<{ kind: string; summary_json: string }>('SELECT kind, summary_json FROM call_activities');
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('arrange');
    expect(JSON.parse(rows[0].summary_json)).toMatchObject({
      finished: true,
      arrange: { scene: 'bedroom', rounds: 1, items_right: 3, items_total: 4, words: ['把…放在', '上', '下面', '左边', '右边'] },
    });
  });
});

describe('CallRoom: book by phone (打电话预订)', () => {
  it('the tutor takes the booking, the student calls; values checked, floods dropped; Confirm scores; swap by the student; close keeps the summary', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] });
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    await say(s, { type: 'activity_start', activity_id: 'booking-restaurant' });
    const started = t.of('activity').at(-1)!.session!;
    expect(started.spec.kind).toBe('booking');
    expect(started.roles).toEqual({ a: STUDENT, b: TUTOR }); // the student calls, the tutor is the restaurant
    expect(started.data).toEqual({ form: {}, deal: 0 });
    const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });
    const deal = bookingDealOf(started)!;
    const want = (id: string) => deal.wants.find((w) => w.field === id)!.want;

    // The tutor fills in the form: the student sees it (his screen counts the filled fields).
    await act(t, { type: 'booking_set', field: 'day', value: want('day') });
    await act(t, { type: 'booking_set', field: 'time', value: want('time') });
    await act(t, { type: 'booking_set', field: 'surname', value: `${want('surname')}先生` });
    expect(s.of('activity').at(-1)!.session!.data.form).toEqual({ day: want('day'), time: want('time'), surname: `${want('surname')}先生` });
    const v = s.of('activity').at(-1)!.session!.v;

    // Refused: a field this call doesn't ask, bad values, garbage, the caller filling the form.
    const sentToStudent = s.sent.length;
    for (const bad of [
      { type: 'booking_set', field: 'phone', value: '13800000000' },
      { type: 'booking_set', field: 'day', value: '9' },
      { type: 'booking_set', field: 'time', value: '03:00' },
      { type: 'booking_set', field: 'party', value: 'many' },
      { type: 'booking_set', field: { toString: 'day' }, value: '1' },
      { type: 'booking_set', field: 'day' },
    ]) await act(t, bad);
    await act(s, { type: 'booking_set', field: 'party', value: '2' });
    expect(s.sent.length).toBe(sentToStudent + 1); // only his own refusal answers him (the current session)
    expect(t.of('activity').at(-1)!.session!.v).toBe(v);

    // A typing flood: at most ARRANGE_MOVES_PER_SECOND land a second.
    vi.setSystemTime(Date.now() + 1500);
    for (let i = 0; i < 40; i++) await act(t, { type: 'booking_set', field: 'surname', value: `王${i}` });
    const landed = t.of('activity').at(-1)!.session!.v - v;
    expect(landed).toBeGreaterThan(0);
    expect(landed).toBeLessThanOrEqual(10);
    vi.setSystemTime(Date.now() + 1500);
    await act(t, { type: 'booking_set', field: 'surname', value: want('surname') });
    await act(t, { type: 'booking_set', field: 'party', value: want('party') });

    // The caller can't confirm; the restaurant can: both see the per-field check.
    await act(s, { type: 'reveal' });
    expect(t.of('activity').at(-1)!.session!.phase).toBe('play');
    await act(t, { type: 'reveal' });
    for (const ws of [t, s]) {
      expect(ws.of('activity').at(-1)!.session).toMatchObject({ phase: 'reveal', data: { wrong: [] }, results: [{ round: 0, correct: true, answer: '4/4', items_right: 4, items_total: 4 }] });
    }

    // The student swaps: he takes the bookings now, with fresh details.
    await act(s, { type: 'swap_roles' });
    const swapped = t.of('activity').at(-1)!.session!;
    expect(swapped.roles).toEqual({ a: TUTOR, b: STUDENT });
    expect(swapped).toMatchObject({ phase: 'play', data: { form: {} } });
    expect(swapped.data.deal).toBeGreaterThan(0);
    await act(s, { type: 'booking_set', field: 'party', value: '3' });
    expect(t.of('activity').at(-1)!.session!.data.form).toEqual({ party: '3' });

    // Close: the summary keeps the venue and the score.
    await act(t, { type: 'finish' });
    await say(t, { type: 'activity_close', session_id: started.session_id });
    const rows = db.rows<{ kind: string; summary_json: string }>('SELECT kind, summary_json FROM call_activities');
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('booking');
    expect(JSON.parse(rows[0].summary_json)).toMatchObject({ finished: true, booking: { venue: 'restaurant', calls: 1, fields_right: 4, fields_total: 4, missed: [] } });
  });
});

describe('CallRoom: haggling at a market (讨价还价)', () => {
  it('the student buys, the tutor sells; offers on one board for both, bad ones refused, a flood dropped; a deal is scored and kept', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] });
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    await say(s, { type: 'activity_start', activity_id: 'haggle-night-market' });
    const started = t.of('activity').at(-1)!.session!;
    expect(started.spec.kind).toBe('haggle');
    expect(started.roles).toEqual({ a: STUDENT, b: TUTOR });
    expect(started.data).toEqual({ offers: [] });
    const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });

    await act(t, { type: 'haggle_offer', side: 'b', price: 120 });
    await act(s, { type: 'haggle_offer', side: 'a', price: 40 });
    expect(s.of('activity').at(-1)!.session!.data.offers).toEqual([{ by: 'b', price: 120 }, { by: 'a', price: 40 }]);
    const v = t.of('activity').at(-1)!.session!.v;
    // Refused: an offer as the other side, bad prices, accepting your own offer.
    for (const bad of [
      { type: 'haggle_offer', side: 'b', price: 30 },
      { type: 'haggle_offer', side: 'a', price: 0 },
      { type: 'haggle_offer', side: 'a', price: 12.5 },
      { type: 'haggle_offer', side: 'a', price: '50' },
      { type: 'haggle_deal' },
    ]) await act(s, bad);
    expect(t.of('activity').at(-1)!.session!.v).toBe(v);

    // An offer flood: at most ARRANGE_MOVES_PER_SECOND land a second.
    vi.setSystemTime(Date.now() + 1500);
    for (let i = 0; i < 40; i++) await act(t, { type: 'haggle_offer', side: 'b', price: 100 - i });
    const landed = t.of('activity').at(-1)!.session!.v - v;
    expect(landed).toBeGreaterThan(0);
    expect(landed).toBeLessThanOrEqual(10);
    vi.setSystemTime(Date.now() + 1500);
    await act(t, { type: 'haggle_offer', side: 'b', price: 60 });
    await act(s, { type: 'haggle_deal' });
    for (const ws of [t, s]) expect(ws.of('activity').at(-1)!.session).toMatchObject({ phase: 'reveal', results: [{ round: 0, correct: true, answer: '60', by: STUDENT }] });
    // 🎲 The STUDENT's best at this game is kept at once (haggling's ★ are its stars); the tutor keeps none.
    const bests = db.rows<{ user_id: string; activity_id: string; best_stars: number; plays: number }>('SELECT user_id, activity_id, best_stars, plays FROM call_game_bests');
    expect(bests).toEqual([{ user_id: STUDENT, activity_id: 'haggle-night-market', best_stars: 3, plays: 1 }]);

    await act(t, { type: 'finish' });
    await say(t, { type: 'activity_close', session_id: started.session_id });
    const rows = db.rows<{ kind: string; summary_json: string }>('SELECT kind, summary_json FROM call_activities');
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('haggle');
    expect(JSON.parse(rows[0].summary_json)).toMatchObject({ finished: true, haggle: { market: '夜市', rounds: 1, deals: 1, on_target: 1, walked: 0 } });
  });
});

describe('CallRoom: 🎲 game bests', () => {
  it('a one-question kind scores the session; a session counts once; a new session plays again; the endpoint helpers find the student', async () => {
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    const spec = findActivity('describe-food-1') as DescribeSpec;
    for (let n = 0; n < 2; n++) {
      await say(t, { type: 'activity_start', activity_id: 'describe-food-1' });
      const started = t.of('activity').at(-1)!.session!;
      const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });
      // Round 1 right, round 2 wrong (n = 0); both right (n = 1).
      await act(t, { type: 'pick', option: spec.items[0].hanzi });
      await act(t, { type: 'next' });
      const opts = t.of('activity').at(-1)!.session!.data.options!;
      await act(t, { type: 'pick', option: n === 0 ? opts.find((o) => o !== spec.items[1].hanzi)! : spec.items[1].hanzi });
    }
    expect(db.rows('SELECT user_id, best_stars, best_pct, plays FROM call_game_bests')).toEqual([{ user_id: STUDENT, best_stars: 3, best_pct: 100, plays: 2 }]);
    const { callStudentId, listGameBests } = await import('../../services/calls/game-bests');
    expect(await callStudentId(db as never, { relationship_id: 'rel-1' }, TUTOR)).toBe(STUDENT);
    expect(await callStudentId(db as never, { relationship_id: 'rel-1' }, STUDENT)).toBe(STUDENT);
    expect(await callStudentId(db as never, { relationship_id: null }, TUTOR)).toBe(TUTOR);
    expect((await listGameBests(db as never, STUDENT)).map((b) => b.activity_id)).toEqual(['describe-food-1']);
    void s;
  });

  it('a solo call keeps the caller’s own best', async () => {
    newCall('solo', null);
    const { join, say } = await openRoom('solo');
    const me = join(TUTOR, 'c1');
    await say(me, { type: 'activity_start', activity_id: 'describe-food-1' });
    const started = me.of('activity').at(-1)!.session!;
    const spec = findActivity('describe-food-1') as DescribeSpec;
    await say(me, { type: 'activity_action', session_id: started.session_id, action: { type: 'pick', option: spec.items[0].hanzi } });
    expect(db.rows('SELECT user_id, best_stars FROM call_game_bests')).toEqual([{ user_id: TUTOR, best_stars: 3 }]);
  });

  it('🇬🇧 Chinese only: English in the round costs the best a star; “That wasn’t English” gives it back', async () => {
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    await say(s, { type: 'activity_start', activity_id: 'bill-dinner', chinese_only: true });
    const started = t.of('activity').at(-1)!.session!;
    expect(started.chinese_only).toBe(true);
    const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });
    await act(s, { type: 'english', text: 'how do you say that', words: 4 });
    expect(t.of('activity').at(-1)!.session!.english).toMatchObject([{ round: 0, by: STUDENT, text: 'how do you say that', words: 4 }]);
    const spec = findActivity('bill-dinner') as BillSpec;
    for (const id of spec.situations[0].strategies) await act(t, { type: 'bill_tick', strategy: id, on: true });
    await act(t, { type: 'bill_end', payer: 'a' });
    expect(db.rows('SELECT user_id, best_stars FROM call_game_bests')).toEqual([{ user_id: STUDENT, best_stars: 2 }]);
    // After the check: English is no longer counted (the round is over).
    await act(t, { type: 'english', text: 'well played', words: 2 });
    expect(t.of('activity').at(-1)!.session!.english).toHaveLength(1);
    const id = t.of('activity').at(-1)!.session!.english![0].id;
    await act(t, { type: 'english_dismiss', id });
    expect(s.of('activity').at(-1)!.session!.english![0].dismissed_by).toBe(TUTOR);
    expect(db.rows('SELECT user_id, best_stars FROM call_game_bests')).toEqual([{ user_id: STUDENT, best_stars: 3 }]);
  });

  it('a game started without Chinese only refuses English', async () => {
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    join(STUDENT, 'cs');
    await say(t, { type: 'activity_start', activity_id: 'bill-dinner' });
    const started = t.of('activity').at(-1)!.session!;
    expect(started.chinese_only).toBeUndefined();
    await say(t, { type: 'activity_action', session_id: started.session_id, action: { type: 'english', text: 'how much', words: 2 } });
    expect(t.of('activity').at(-1)!.session!.english).toBeUndefined();
  });
});

describe('CallRoom: fighting to pay the bill (抢着买单)', () => {
  it('the tutor plays the friend: ticks and ends; the student cannot; the summary keeps the Chinese pulled off', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] });
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    await say(t, { type: 'activity_start', activity_id: 'bill-dinner' });
    const started = s.of('activity').at(-1)!.session!;
    expect(started.spec.kind).toBe('bill');
    expect(started.roles).toEqual({ a: STUDENT, b: TUTOR });
    const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });

    await act(s, { type: 'bill_tick', strategy: 'insist', on: true });
    await act(s, { type: 'bill_end', payer: 'a' });
    expect(t.of('activity').at(-1)!.session!.data.used).toEqual([]);
    await act(t, { type: 'bill_tick', strategy: 'insist', on: true });
    await act(t, { type: 'bill_tick', strategy: 'aa', on: true }); // not on this card
    await act(t, { type: 'bill_tick', strategy: 'thanks', on: true });
    expect(s.of('activity').at(-1)!.session!.data.used).toEqual(['thanks', 'insist']);
    await act(t, { type: 'bill_end', payer: 'a' });
    expect(s.of('activity').at(-1)!.session).toMatchObject({ phase: 'reveal', results: [{ round: 0, correct: true, answer: 'a', items_right: 2, items_total: 4 }] });

    await act(s, { type: 'finish' });
    await say(s, { type: 'activity_close', session_id: started.session_id });
    const rows = db.rows<{ kind: string; summary_json: string }>('SELECT kind, summary_json FROM call_activities');
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0].summary_json)).toMatchObject({ finished: true, bill: { rounds: 1, won: 1, used: 2, total: 4, phrases: ['你帮了我那么多忙，这顿我请。', '这次我请！'] } });
  });
});

describe('CallRoom: 👉 show me (指一指) + ❓ twenty questions (猜猜我是谁)', () => {
  it('show me: the tutor calls and marks against the clock; the student only stops it; the best counts prompts', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] });
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    await say(s, { type: 'activity_start', activity_id: 'showme-beginner' });
    const started = s.of('activity').at(-1)!.session!;
    expect(started).toMatchObject({ phase: 'ready', roles: { a: STUDENT, b: TUTOR } });
    const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });
    await act(s, { type: 'showme_go' });
    expect(t.of('activity').at(-1)!.session!.phase).toBe('ready');
    await act(t, { type: 'showme_go' });
    expect(s.of('activity').at(-1)!.session!.data.ends_at).toBe(1_800_000_000_000 + 120_000);
    await act(s, { type: 'showme_mark', ok: true });
    expect(t.of('activity').at(-1)!.session!.data.marks).toEqual([]);
    for (let i = 0; i < 5; i++) await act(t, { type: 'showme_mark', ok: true });
    await act(s, { type: 'showme_end' });
    expect(t.of('activity').at(-1)!.session).toMatchObject({ phase: 'reveal', results: [{ items_right: 5, items_total: 7 }] });
    // 5 / 7 = 71% → ★★ for the student.
    expect(db.rows('SELECT user_id, activity_id, best_stars FROM call_game_bests')).toEqual([{ user_id: STUDENT, activity_id: 'showme-beginner', best_stars: 2 }]);
  });

  it('twenty questions: the tutor answers, the student guesses; the summary keeps the secret', async () => {
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    await say(t, { type: 'activity_start', activity_id: 'twenty-animals-things' });
    const started = s.of('activity').at(-1)!.session!;
    expect(started.roles).toEqual({ a: STUDENT, b: TUTOR });
    const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });
    await act(s, { type: 'twenty_reply', reply: 'yes' });
    await act(t, { type: 'twenty_reply', reply: 'yes' });
    await act(t, { type: 'twenty_reply', reply: 'no' });
    await act(t, { type: 'twenty_guess', text: '猫' });
    const now = s.of('activity').at(-1)!.session!;
    expect(now.data.replies).toEqual(['yes', 'no']);
    const spec = findActivity('twenty-animals-things') as TwentySpec;
    const secret = spec.secrets[now.data.spot!];
    await act(s, { type: 'twenty_guess', text: secret.hanzi });
    expect(t.of('activity').at(-1)!.session!.results).toMatchObject([{ correct: true, answer: '3', items_right: 3, variant: secret.id }]);
    expect(db.rows('SELECT user_id, best_stars FROM call_game_bests')).toEqual([{ user_id: STUDENT, best_stars: 3 }]);
    await act(s, { type: 'finish' });
    await say(s, { type: 'activity_close', session_id: started.session_id });
    const rows = db.rows<{ summary_json: string }>('SELECT summary_json FROM call_activities');
    expect(JSON.parse(rows[0].summary_json)).toMatchObject({ twenty: { rounds: 1, won: 1, questions: 3, secrets: [`${secret.hanzi} ✓`] } });
  });
});

describe('CallRoom: 🛒 shopkeeper (卖东西) + ✏️ draw what I say (我说你画)', () => {
  it('shop: the tutor sells, the student buys and counters; done shopping is scored and kept', async () => {
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    await say(s, { type: 'activity_start', activity_id: 'shop-little-shop' });
    const started = t.of('activity').at(-1)!.session!;
    expect(started.roles).toEqual({ a: STUDENT, b: TUTOR });
    const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });
    await act(s, { type: 'shop_item', name: '水', price: 5 });
    expect(t.of('activity').at(-1)!.session!.data.items).toEqual([]);
    await act(t, { type: 'shop_item', name: '矿泉水', price: 5 });
    await act(t, { type: 'shop_item', name: '饼干', price: 10 });
    const items = s.of('activity').at(-1)!.session!.data.items!;
    await act(s, { type: 'shop_offer', item: items[0].id, side: 'a', price: 4 });
    await act(t, { type: 'shop_deal', item: items[0].id });
    await act(s, { type: 'shop_offer', item: items[1].id, side: 'a', price: 8 });
    await act(t, { type: 'shop_deal', item: items[1].id });
    await act(s, { type: 'shop_assign', item: items[0].id, want: 0 });
    await act(s, { type: 'shop_assign', item: items[1].id, want: 1 });
    await act(s, { type: 'reveal' });
    // 15 → 12 is 20% off (aim 20) → ★★★.
    expect(t.of('activity').at(-1)!.session!.results).toMatchObject([{ correct: true, answer: '20', items_right: 3 }]);
    expect(db.rows('SELECT user_id, best_stars FROM call_game_bests')).toEqual([{ user_id: STUDENT, best_stars: 3 }]);
    await act(s, { type: 'finish' });
    await say(s, { type: 'activity_close', session_id: started.session_id });
    const rows = db.rows<{ summary_json: string }>('SELECT summary_json FROM call_activities');
    expect(JSON.parse(rows[0].summary_json)).toMatchObject({ shop: { rounds: 1, done: 1, avg_off: 20 } });
  });

  it('draw: the tutor draws (strokes travel to both), done, the student ticks; a bad stroke is refused', async () => {
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    await say(t, { type: 'activity_start', activity_id: 'draw-things-places' });
    const started = s.of('activity').at(-1)!.session!;
    const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });
    await act(s, { type: 'draw_stroke', c: 0, p: [10, 10, 20, 20] });
    await act(t, { type: 'draw_stroke', c: 0, p: [10, 10, 2000, 20] });
    await act(t, { type: 'draw_stroke', c: 1, p: [800, 100, 820, 120, 840, 100] });
    expect(s.of('activity').at(-1)!.session!.data.strokes).toEqual([{ c: 1, p: [800, 100, 820, 120, 840, 100] }]);
    await act(t, { type: 'reveal' });
    for (const id of ['sun:what', 'sun:where', 'flower:what', 'flower:count', 'flower:where', 'cat:what', 'cat:where']) await act(s, { type: 'draw_tick', item: id, on: true });
    expect(t.of('activity').at(-1)!.session!.results).toMatchObject([{ items_right: 7, items_total: 7, correct: true }]);
    expect(db.rows('SELECT user_id, best_stars FROM call_game_bests')).toEqual([{ user_id: STUDENT, best_stars: 3 }]);
  });
});

describe('CallRoom: 📍 let’s meet (约个时间见面)', () => {
  it('the tutor is the friend and writes the plan, the student invites; bad values refused; Confirm scores both; a best; close keeps the summary', async () => {
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    await say(s, { type: 'activity_start', activity_id: 'meet-friend' });
    const started = t.of('activity').at(-1)!.session!;
    expect(started.spec.kind).toBe('meet');
    expect(started.roles).toEqual({ a: STUDENT, b: TUTOR }); // the student invites, the tutor is the friend
    expect(started.data).toEqual({ form: {}, deal: 0 });
    const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });
    const deal = meetDealOf(started)!;
    const sol = meetSolution(deal);

    // Refused: the inviter writing, a field this level doesn't ask, values the form can't take.
    await act(s, { type: 'booking_set', field: 'day', value: sol.day });
    for (const bad of [
      { type: 'booking_set', field: 'spot', value: 'star-door' },
      { type: 'booking_set', field: 'day', value: '30' },
      { type: 'booking_set', field: 'time', value: '19:10' },
      { type: 'booking_set', field: 'place', value: 'nowhere' },
    ]) await act(t, bad);
    expect(t.of('activity').at(-1)!.session!.data.form).toEqual({});

    for (const [field, value] of Object.entries(sol)) await act(t, { type: 'booking_set', field, value });
    expect(s.of('activity').at(-1)!.session!.data.form).toEqual(sol);
    await act(s, { type: 'reveal' });
    expect(t.of('activity').at(-1)!.session!.phase).toBe('play');
    await act(t, { type: 'reveal' });
    for (const ws of [t, s]) {
      expect(ws.of('activity').at(-1)!.session).toMatchObject({ phase: 'reveal', data: { wrong: [] }, results: [{ round: 0, correct: true, answer: '3/3', items_right: 3, items_total: 3 }] });
    }
    expect(db.rows('SELECT user_id, best_stars FROM call_game_bests')).toEqual([{ user_id: STUDENT, best_stars: 3 }]);
    await act(t, { type: 'finish' });
    await say(t, { type: 'activity_close', session_id: started.session_id });
    const rows = db.rows<{ kind: string; summary_json: string }>('SELECT kind, summary_json FROM call_activities');
    expect(rows[0].kind).toBe('meet');
    expect(JSON.parse(rows[0].summary_json)).toMatchObject({ finished: true, meet: { rounds: 1, fields_right: 3, fields_total: 3, clashes: 0, missed: [] } });
  });
});

describe('CallRoom: errands (🚕 打滴滴 · 🏨 酒店)', () => {
  it('each fills only their own form; values checked, floods dropped; Done (either) scores both forms; close keeps the summary', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] });
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    await say(t, { type: 'activity_start', activity_id: 'errand-didi' });
    const started = s.of('activity').at(-1)!.session!;
    expect(started.spec.kind).toBe('errand');
    expect(started.roles).toEqual({ a: STUDENT, b: TUTOR }); // the student is the passenger, the tutor drives
    expect(started.data).toEqual({ form: {}, deal: 0 });
    const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });
    const deal = errandDealOf(started)!;
    const want = (id: string) => deal.fields.find((f) => f.id === id)!.want;
    expect(deal.fields.map((f) => `${f.by}:${f.id}`)).toEqual(['b:last4', 'a:plate', 'a:colour']);

    await act(t, { type: 'errand_set', field: 'last4', value: want('last4') });
    await act(s, { type: 'errand_set', field: 'plate', value: want('plate').toLowerCase() });
    expect(t.of('activity').at(-1)!.session!.data.form).toEqual({ last4: want('last4'), plate: want('plate').toLowerCase() });
    const v = t.of('activity').at(-1)!.session!.v;

    // Refused: the other side's field, a field this task doesn't have, a value the field can't take, garbage.
    const bad: [FakeWs, unknown][] = [
      [s, { type: 'errand_set', field: 'last4', value: '0000' }],
      [t, { type: 'errand_set', field: 'colour', value: want('colour') }],
      [t, { type: 'errand_set', field: 'pickup', value: 'north' }],
      [s, { type: 'errand_set', field: 'colour', value: 'tartan' }],
      [s, { type: 'errand_set', field: 'colour' }],
      [s, { type: 'errand_set', field: { toString: 'colour' }, value: 'white' }],
    ];
    for (const [ws, action] of bad) await act(ws, action);
    expect(t.of('activity').at(-1)!.session!.v).toBe(v);

    // A typing flood: at most ARRANGE_MOVES_PER_SECOND land a second.
    vi.setSystemTime(Date.now() + 1500);
    for (let i = 0; i < 40; i++) await act(s, { type: 'errand_set', field: 'plate', value: `A${i}` });
    const landed = t.of('activity').at(-1)!.session!.v - v;
    expect(landed).toBeGreaterThan(0);
    expect(landed).toBeLessThanOrEqual(10);
    vi.setSystemTime(Date.now() + 1500);
    await act(s, { type: 'errand_set', field: 'plate', value: want('plate') });
    await act(s, { type: 'errand_set', field: 'colour', value: want('colour') });

    // Done by the passenger: both see both forms checked.
    await act(s, { type: 'reveal' });
    for (const ws of [t, s]) {
      expect(ws.of('activity').at(-1)!.session).toMatchObject({ phase: 'reveal', data: { wrong: [] }, results: [{ round: 0, correct: true, answer: '3/3', items_right: 3, items_total: 3, by: STUDENT }] });
    }

    await act(t, { type: 'finish' });
    await say(t, { type: 'activity_close', session_id: started.session_id });
    const rows = db.rows<{ kind: string; summary_json: string }>('SELECT kind, summary_json FROM call_activities');
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('errand');
    expect(JSON.parse(rows[0].summary_json)).toMatchObject({ finished: true, errand: { venue: 'didi', tasks: 1, fields_right: 3, fields_total: 3, missed: [] } });
  });
});

describe('CallRoom: 🗺️ China map (中国地图)', () => {
  /** Every string in what a socket received (to look for a name it must never get). */
  const strings = (v: unknown): string[] =>
    typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [k, ...strings(x)]) : [];

  it('the student’s socket never gets the hinted place’s name or a clue not shown yet; the round counts in his map progress', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] });
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    await say(s, { type: 'activity_start', activity_id: 'china-map' });
    const started = s.of('activity').at(-1)!.session!;
    expect(started).toMatchObject({ phase: 'ready', roles: { a: STUDENT, b: TUTOR }, host: TUTOR });
    const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });
    await act(s, { type: 'geo_pick', mode: 'provinces', scope: 'china' });
    await act(s, { type: 'geo_answer', text: '北京 上海' });
    // The student can't hint or pick a clue.
    const sentBefore = t.sent.length;
    await act(s, { type: 'geo_hint' });
    expect(t.sent.length).toBe(sentBefore);
    const firstStudentMsg = s.sent.length;
    // She taps 广东 on her map (a 💡 picks at random — the next test).
    await act(t, { type: 'geo_hint', id: 'guangdong' });
    await act(t, { type: 'geo_clue', key: 'char' });
    await act(t, { type: 'geo_clue', key: 'capital' });
    // A refused action resyncs the sender alone — through the same filter.
    await act(s, { type: 'geo_clue', key: 'pinyin' });

    // The tutor's socket: the place, its name (the device works out the options from the id).
    const tv = t.of('activity').at(-1)!.session!;
    expect(tv.data.geo!.round!.hint).toEqual({ id: 'guangdong', level: 0 });
    expect(tv.data.geo!.clues.map((c) => c.text)).toEqual(['广＿', '省会：广州']);
    // The student's: the outline, the two clues shown — and nothing anywhere names 广东.
    const sv = s.of('activity').at(-1)!.session!;
    expect(sv.data.geo!.round!.hint).toBeNull();
    expect(sv.data.geo!.spot?.path?.length).toBeGreaterThan(10);
    expect(sv.data.geo!.clues.map((c) => c.text)).toEqual(['广＿', '省会：广州']);
    const got = s.sent.slice(firstStudentMsg).flatMap((m) => {
      if (m.type !== 'activity' || !m.session) return strings(m);
      const g = m.session.data.geo;
      // Its round's place list (every province, fame order — the map he already has) is the only place an id may be;
      // that the hinted place can't be worked out from it is the next test.
      expect(g?.round?.items).toHaveLength(34);
      return strings({ ...m, session: { ...m.session, data: { ...m.session.data, geo: g ? { ...g, round: g.round ? { ...g.round, items: [], required: [] } : null } : g } } });
    });
    expect(got.length).toBeGreaterThan(0);
    for (const secret of ['广东', 'guangdong', 'Guǎngdōng', 'Guangdong', '简称：粤', 'Gu…', 'G…']) {
      expect(got.filter((x) => x.includes(secret))).toEqual([]);
    }
    // No clue key names it either (facts are keyed by their place in the picker).
    for (const c of sv.data.geo!.clues) expect(c.key).toMatch(/^(char|initial|pinyin|abbr|capital|fact:[0-3]|neighbours|english|kind)$/);

    // He names it; then gives up: the missed places show to both, and the round is his.
    await act(s, { type: 'geo_answer', text: '广东' });
    expect(s.of('activity').at(-1)!.session!.data.geo!.round!.hinted).toEqual(['guangdong']);
    await act(s, { type: 'geo_end' });
    const done = s.of('activity').at(-1)!.session!;
    expect(done.phase).toBe('reveal');
    expect(done.results[0]).toMatchObject({ items_right: 3, items_total: 34, variant: 'provinces:china' });
    expect(done.results[0].detail!.some((l) => l.startsWith('Missed: ') && l.includes('四川'))).toBe(true);
    const rows = db.rows<{ user_id: string; id: string; kind: string; scope: string; via: string; client: string; payload_json: string }>(
      'SELECT user_id, id, kind, scope, via, client, payload_json FROM geography_results',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ user_id: STUDENT, id: `call-${started.session_id}-0`, kind: 'provinces', scope: 'china', via: 'call', client: 'server' });
    expect(JSON.parse(rows[0].payload_json)).toMatchObject({ total: 34, unaided: ['beijing', 'shanghai'], hinted: ['guangdong'], gave_up: true });
  });

  it('the basics in a call: the check shows to both, the tutor’s mark wins, a recall round is kept', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] });
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    await say(t, { type: 'activity_start', activity_id: 'china-map' });
    const started = s.of('activity').at(-1)!.session!;
    const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });
    await act(t, { type: 'geo_pick', mode: 'facts', scope: 'sichuan' });
    await act(s, {
      type: 'geo_check',
      text: '四川的省会是成都。四川在东北。',
      claims: [
        { claim: 'Its capital is Chengdu', quote: '省会是成都', verdict: 'accurate', correction: null, fact_id: 'sichuan.capital' },
        { claim: 'It is in the northeast', quote: '在东北', verdict: 'inaccurate', correction: 'It is in the southwest.', fact_id: null },
      ],
    });
    expect(t.of('activity').at(-1)!.session!.data.geo!.checks[0].claims).toHaveLength(2);
    await act(s, { type: 'geo_mark', check: 0, claim: 1, mark: 'accurate' });
    expect(t.of('activity').at(-1)!.session!.data.geo!.checks[0].claims[1].mark).toBeNull();
    await act(t, { type: 'geo_mark', check: 0, claim: 1, mark: 'accurate' });
    expect(s.of('activity').at(-1)!.session!.data.geo!.checks[0].claims[1].mark).toBe('accurate');
    await act(s, { type: 'geo_end' });
    const rows = db.rows<{ user_id: string; kind: string; scope: string; payload_json: string }>('SELECT user_id, kind, scope, payload_json FROM geography_results');
    expect(rows).toEqual([{ user_id: STUDENT, kind: 'facts_recall', scope: 'sichuan', payload_json: expect.any(String) }]);
    expect(JSON.parse(rows[0].payload_json)).toMatchObject({ facts: ['sichuan.capital'], claims: 2, accurate: 2, inaccurate: 0 });
  });

  it('a 💡 / ↻ without a place: the ROOM picks one at random from the CSPRNG — not computable from the student’s view', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] });
    const targets = new Set<string>();
    const views: string[] = [];
    let firstUnnamed = '';
    let pool: string[] = [];
    // Seeds 0…4 → the five best-known unnamed places; the student's socket gets the same thing for each (bar the outline).
    const spy = vi.spyOn(crypto, 'getRandomValues');
    try {
      for (let k = 0; k < 5; k++) {
        spy.mockImplementation(<T extends ArrayBufferView | null>(buf: T): T => {
          (buf as unknown as Uint32Array)[0] = k;
          return buf;
        });
        const { join, say } = await openRoom('c1');
        const t = join(TUTOR, 'ct');
        const s = join(STUDENT, 'cs');
        await say(s, { type: 'activity_start', activity_id: 'china-map' });
        const started = s.of('activity').at(-1)!.session!;
        const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });
        await act(s, { type: 'geo_pick', mode: 'provinces', scope: 'china' });
        await act(s, { type: 'geo_answer', text: '北京 上海' });
        const r = s.of('activity').at(-1)!.session!.data.geo!.round!;
        firstUnnamed = r.required.find((id) => !r.named.includes(id))!;
        pool = r.required.filter((id) => !r.named.includes(id)).slice(0, 5);
        await act(t, { type: 'geo_hint' });
        targets.add(t.of('activity').at(-1)!.session!.data.geo!.round!.hint!.id);
        const sv = s.of('activity').at(-1)!.session!;
        expect(sv.data.geo!.spot).toBeTruthy();
        views.push(JSON.stringify({ ...sv.data.geo, spot: null, started_at: 0 }));
        db.raw.run('DELETE FROM geography_results');
      }
    } finally {
      spy.mockRestore();
    }
    expect([...targets]).toEqual(pool);
    expect(new Set(views).size).toBe(1);
    expect(firstUnnamed).toBe('guangdong');

    // The real CSPRNG: ↻ keeps landing on different places, never the one highlighted, always one of the best known.
    const { join, say } = await openRoom('c1');
    const t = join(TUTOR, 'ct');
    const s = join(STUDENT, 'cs');
    await say(t, { type: 'activity_start', activity_id: 'china-map' });
    const started = t.of('activity').at(-1)!.session!;
    const act = (ws: FakeWs, action: unknown) => say(ws, { type: 'activity_action', session_id: started.session_id, action });
    await act(t, { type: 'geo_pick', mode: 'provinces', scope: 'china' });
    await act(t, { type: 'geo_hint' });
    const seen = new Set<string>();
    let cur = t.of('activity').at(-1)!.session!.data.geo!.round!.hint!.id;
    const best = t.of('activity').at(-1)!.session!.data.geo!.round!.required.slice(0, 6);
    for (let i = 0; i < 30; i++) {
      vi.setSystemTime(Date.now() + 1000); // the hint presses are throttled
      await act(t, { type: 'geo_hint', another: true });
      const next = t.of('activity').at(-1)!.session!.data.geo!.round!.hint!.id;
      expect(next).not.toBe(cur);
      expect(best).toContain(next);
      seen.add(next);
      cur = next;
      expect(s.of('activity').at(-1)!.session!.data.geo!.round!.hint).toBeNull();
    }
    expect(seen.size).toBeGreaterThan(2);
  });
});
