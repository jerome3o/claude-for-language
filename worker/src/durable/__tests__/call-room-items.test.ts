/**
 * 🖼 The call room's pictures and link cards on board pages (shared/calls/boardItems.ts), against real SQLite:
 * a picture is placed, moved, resized, deleted (only keys of this board; numbers clamped); a link on the page
 * is unfurled once by the room (E2E stand-in) and dismissed for both; everything lands in board_pages.items_json
 * and comes back in a later call. Fake sockets, as in call-room-pages.test.ts.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CallRoom } from '../call-room';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import { TextDoc, boardImageSegment, type ServerMessage, type TextOp } from '@shared/calls';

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

const r2Deleted: string[] = [];
const bucket = { delete: async (k: string) => { r2Deleted.push(k); } };

async function openRoom(callId: string, dbOverride?: unknown) {
  const ctx = fakeCtx();
  ctx.store.set('callId', callId);
  const room = new CallRoom(ctx as never, { DB: dbOverride ?? db, E2E_TEST_MODE: 'true', AUDIO_BUCKET: bucket } as never) as unknown as Room;
  await room.loadPages();
  const join = (userId: string, clientId: string) => {
    const ws = new FakeWs({ clientId, userId, name: userId, picture: null, state: { mic: true, cam: true, screen: false, recording: false }, instance: clientId });
    ctx.sockets.push(ws);
    return ws;
  };
  const say = (ws: FakeWs, msg: unknown) => room.webSocketMessage(ws as never, JSON.stringify(msg));
  return { room, ctx, join, say };
}

/** Ops that turn `doc` (the typist's replica) into `text`. */
function typeOps(doc: TextDoc, text: string): TextOp[] {
  return doc.replaceText(text);
}

const pageRows = () =>
  db.rows<{ id: string; position: number; title: string | null; text: string; created_in_call_id: string | null; deleted_at: number | null }>(
    'SELECT id, position, title, text, created_in_call_id, deleted_at FROM board_pages ORDER BY position',
  );

beforeEach(async () => {
  db = await createSqliteD1();
  exec("INSERT INTO users (id, email, name, time_zone) VALUES (?, 't@example.com', 'Tutor', 'UTC')", TUTOR);
  exec("INSERT INTO users (id, email, name) VALUES (?, 's@example.com', 'Student')", STUDENT);
  exec("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel-1', ?, ?, 'tutor', 'active')", TUTOR, STUDENT);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-30T09:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});


const KEY = `board-images/${boardImageSegment('rel-1', TUTOR)}/abcdef1234567890.jpg`;
const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 5; i++) await flush(); };

describe('call room — pictures and link cards', () => {
  it('a picture is placed, moved, resized and deleted for both; only this board’s keys; numbers clamped', async () => {
    newCall('call-1', 'rel-1');
    const { room, join, say } = await openRoom('call-1');
    const page = pageRows()[0].id;
    const tutor = join(TUTOR, 'c-tutor');
    const student = join(STUDENT, 'c-student');

    await say(tutor, { type: 'page_item', page, item: { kind: 'image', id: 'img1', key: KEY, x: -40, y: 30, w: 1e9, h: 200, by: 'someone' } });
    const got = student.of('page_items').at(-1)!;
    expect(got.page).toBe(page);
    expect(got.items).toEqual([{ kind: 'image', id: 'img1', by: TUTOR, key: KEY, anchor: null, x: 0, y: 30, w: 2400, h: 200 }]);
    // The sender gets the room's word too.
    expect(tutor.of('page_items').at(-1)!.items).toEqual(got.items);

    // Another board's key, a data URI, a path trick: refused.
    for (const key of [`board-images/r-other/abcdef1234567890.jpg`, 'data:image/png;base64,AAAA', `board-images/${boardImageSegment('rel-1', TUTOR)}/../x.jpg`]) {
      await say(student, { type: 'page_item', page, item: { kind: 'image', id: 'img2', key, x: 0, y: 0, w: 100, h: 100 } });
    }
    expect(student.of('page_items')).toHaveLength(1);

    // The student moves and resizes it (key and author stay).
    await say(student, { type: 'page_item', page, item: { kind: 'image', id: 'img1', key: KEY, x: 50, y: 60, w: 300, h: 150 } });
    expect(tutor.of('page_items').at(-1)!.items[0]).toMatchObject({ by: TUTOR, x: 50, y: 60, w: 300, h: 150 });

    // A page someone else isn't on: they get nothing.
    await say(student, { type: 'page_new' });
    const page2 = student.of('page_doc').at(-1)!.page;
    const before = tutor.of('page_items').length;
    await say(student, { type: 'page_item', page: page2, item: { kind: 'image', id: 'img9', key: KEY, x: 0, y: 0, w: 100, h: 100 } });
    expect(tutor.of('page_items')).toHaveLength(before);
    // Opening page 1 again brings its items with the document.
    await say(student, { type: 'page_open', page });
    expect(student.of('page_doc').at(-1)!.items).toEqual(tutor.of('page_items').at(-1)!.items);

    await say(tutor, { type: 'page_item_delete', page, id: 'img1' });
    expect(student.of('page_items').at(-1)!.items).toEqual([]);

    // Saved with the page; a later call gets it back.
    await say(tutor, { type: 'page_item', page, item: { kind: 'image', id: 'img3', key: KEY, x: 1, y: 2, w: 100, h: 80 } });
    await room.persistNow();
    await room.snapshot();
    const stored = db.rows<{ items_json: string | null }>('SELECT items_json FROM board_pages WHERE id = ?', [page])[0];
    expect(JSON.parse(stored.items_json!)).toEqual([{ kind: 'image', id: 'img3', by: TUTOR, key: KEY, anchor: null, x: 1, y: 2, w: 100, h: 80 }]);
  });

  it('a link on the page is unfurled once by the room and dismissed for both; links not on the page are never fetched', async () => {
    newCall('call-1', 'rel-1');
    const { room, join, say } = await openRoom('call-1');
    const page = pageRows()[0].id;
    const tutor = join(TUTOR, 'c-tutor');
    const student = join(STUDENT, 'c-student');
    const doc = new TextDoc(`${TUTOR}:abc`);
    await say(tutor, { type: 'text', page, ops: typeOps(doc, '看这个 https://www.example.com/tea \n') });

    // Not on the page / private / not http: nothing.
    await say(tutor, { type: 'board_link', page, url: 'https://elsewhere.com/x', x: 0, y: 0 });
    await say(tutor, { type: 'board_link', page, url: 'http://127.0.0.1/admin', x: 0, y: 0 });
    expect(student.of('page_items')).toHaveLength(0);

    await say(tutor, { type: 'board_link', page, url: 'https://www.example.com/tea', x: 16, y: 40 });
    await flush();
    const cards = student.of('page_items');
    expect(cards[0].items[0]).toMatchObject({ kind: 'link', url: 'https://www.example.com/tea', status: 'loading', x: 16, y: 40 });
    expect(cards.at(-1)!.items[0]).toMatchObject({ status: 'ready', title: 'Preview of example.com', site: 'example.com' });
    const id = cards.at(-1)!.items[0].id;

    // The same URL again (the other device, or a second paste): no second card, no second fetch.
    await say(student, { type: 'board_link', page, url: 'https://www.example.com/tea', x: 0, y: 0 });
    await flush();
    expect(student.of('page_items').at(-1)!.items).toHaveLength(1);

    // A client may move a card but never rewrite it.
    await say(student, { type: 'page_item', page, item: { id, x: 200, y: 90, url: 'javascript:alert(1)', title: 'pwned' } });
    expect(tutor.of('page_items').at(-1)!.items[0]).toMatchObject({ x: 200, y: 90, url: 'https://www.example.com/tea', title: 'Preview of example.com' });

    await say(student, { type: 'board_link_dismiss', page, id });
    expect(tutor.of('page_items').at(-1)!.items[0]).toMatchObject({ status: 'dismissed', title: null });
    await say(tutor, { type: 'board_link', page, url: 'https://www.example.com/tea', x: 0, y: 0 });
    await flush();
    expect(tutor.of('page_items').at(-1)!.items).toHaveLength(1);

    await room.persistNow();
    await room.snapshot();
    const stored = db.rows<{ items_json: string | null }>('SELECT items_json FROM board_pages WHERE id = ?', [page])[0];
    expect(JSON.parse(stored.items_json!)[0]).toMatchObject({ status: 'dismissed', url: 'https://www.example.com/tea' });
  });

  it('a guest can place nothing', async () => {
    newCall('call-1', 'rel-1');
    const { join, say, ctx } = await openRoom('call-1');
    const page = pageRows()[0].id;
    const tutor = join(TUTOR, 'c-tutor');
    const guest = new FakeWs({ clientId: 'c-guest', userId: 'guest:g1', name: 'Ana', picture: null, state: { mic: true, cam: true, screen: false, recording: false }, instance: 'g', guest: { id: 'g1', inCall: true } });
    ctx.sockets.push(guest);
    await say(guest, { type: 'page_item', page, item: { kind: 'image', id: 'img1', key: KEY, x: 0, y: 0, w: 100, h: 100 } });
    await say(guest, { type: 'board_link', page, url: 'https://www.example.com/tea', x: 0, y: 0 });
    expect(tutor.of('page_items')).toHaveLength(0);
  });

  it('a deleted picture is removed (R2 + row) once no page of the board shows it — a duplicated page keeps it', async () => {
    newCall('call-1', 'rel-1');
    exec("INSERT INTO board_images (key, relationship_id, owner_id, uploaded_by, call_id, content_type, bytes, created_at) VALUES (?, 'rel-1', ?, ?, 'call-1', 'image/jpeg', 10, 1)", KEY, TUTOR, TUTOR);
    r2Deleted.length = 0;
    const { join, say } = await openRoom('call-1');
    const page1 = pageRows()[0].id;
    const tutor = join(TUTOR, 'c-tutor');
    await say(tutor, { type: 'page_item', page: page1, item: { kind: 'image', id: 'img1', key: KEY, x: 1, y: 2, w: 100, h: 80 } });
    await say(tutor, { type: 'page_duplicate', page: page1 });
    const page2 = tutor.of('page_doc').at(-1)!.page;
    expect(tutor.of('page_doc').at(-1)!.items?.[0]).toMatchObject({ key: KEY });
    // Deleted from the copy: page 1 still shows it.
    await say(tutor, { type: 'page_item_delete', page: page2, id: 'img1' });
    await settle();
    expect(r2Deleted).toEqual([]);
    expect(db.rows('SELECT key FROM board_images')).toHaveLength(1);
    // Deleted from page 1 too: gone.
    await say(tutor, { type: 'page_open', page: page1 });
    await say(tutor, { type: 'page_item_delete', page: page1, id: 'img1' });
    await settle();
    expect(r2Deleted).toEqual([KEY]);
    expect(db.rows('SELECT key FROM board_images')).toHaveLength(0);
  });

  it('deleting a page releases its pictures', async () => {
    newCall('call-1', 'rel-1');
    exec("INSERT INTO board_images (key, relationship_id, owner_id, uploaded_by, call_id, content_type, bytes, created_at) VALUES (?, 'rel-1', ?, ?, 'call-1', 'image/jpeg', 10, 1)", KEY, TUTOR, TUTOR);
    r2Deleted.length = 0;
    const { join, say } = await openRoom('call-1');
    const page1 = pageRows()[0].id;
    const tutor = join(TUTOR, 'c-tutor');
    await say(tutor, { type: 'page_new' });
    const page2 = tutor.of('page_doc').at(-1)!.page;
    await say(tutor, { type: 'page_item', page: page2, item: { kind: 'image', id: 'img1', key: KEY, x: 1, y: 2, w: 100, h: 80 } });
    await say(tutor, { type: 'page_delete', page: page2 });
    await settle();
    expect(r2Deleted).toEqual([KEY]);
    expect(page1).toBeTruthy();
  });

  it('a page whose items could not be read is never written back as empty (D1 error)', async () => {
    newCall('call-0', 'rel-1');
    const first = await openRoom('call-0');
    const page = pageRows()[0].id;
    const t0 = first.join(TUTOR, 'c-t0');
    await first.say(t0, { type: 'page_item', page, item: { kind: 'image', id: 'img1', key: KEY, x: 1, y: 2, w: 100, h: 80 } });
    await first.room.persistNow();
    await first.room.snapshot();
    exec("UPDATE calls SET status = 'ended' WHERE id = 'call-0'");
    // A new call the same day continues the page; reading its items fails.
    newCall('call-1', 'rel-1');
    const failing = new Proxy(db, {
      get(target, prop, recv) {
        if (prop === 'prepare') return (sql: string) => {
          if (/SELECT items_json FROM board_pages/.test(sql)) throw new Error('D1 down');
          return target.prepare(sql);
        };
        const v = Reflect.get(target, prop, recv);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    const { room, join, say } = await openRoom('call-1', failing);
    const tutor = join(TUTOR, 'c-tutor');
    const doc = new TextDoc(`${TUTOR}:abc`);
    await say(tutor, { type: 'text', page, ops: typeOps(doc, '你好') });
    await say(tutor, { type: 'page_item', page, item: { kind: 'image', id: 'img2', key: KEY, x: 1, y: 2, w: 100, h: 80 } });
    expect(tutor.of('page_items')).toHaveLength(0);
    await room.persistNow();
    await room.snapshot();
    const stored = db.rows<{ items_json: string | null }>('SELECT items_json FROM board_pages WHERE id = ?', [page])[0];
    expect(JSON.parse(stored.items_json!).map((i: { id: string }) => i.id)).toEqual(['img1']);
  });

  it('the unfurl cap holds against messages in flight; secret links are never fetched', async () => {
    newCall('call-1', 'rel-1');
    const { join, say, ctx } = await openRoom('call-1');
    const page = pageRows()[0].id;
    const tutor = join(TUTOR, 'c-tutor');
    const doc = new TextDoc(`${TUTOR}:abc`);
    await say(tutor, { type: 'text', page, ops: typeOps(doc, 'https://a.com/one \nhttps://b.com/two \nhttps://c.com/x?token=abc \n') });
    await say(tutor, { type: 'board_link', page, url: 'https://c.com/x?token=abc', x: 0, y: 0 });
    expect(tutor.of('page_items')).toHaveLength(0);
    ctx.store.set('unfurls', 59);
    await Promise.all([
      say(tutor, { type: 'board_link', page, url: 'https://a.com/one', x: 0, y: 0 }),
      say(tutor, { type: 'board_link', page, url: 'https://b.com/two', x: 0, y: 0 }),
    ]);
    await settle();
    expect(tutor.of('page_items').at(-1)!.items).toHaveLength(1);
  });

  it('a guest never sees who placed a picture', async () => {
    newCall('call-1', 'rel-1');
    const { room } = await openRoom('call-1');
    (room as unknown as { callIdKnown: string }).callIdKnown = 'call-1';
    const msg = { type: 'page_items', page: pageRows()[0].id, items: [{ kind: 'image', id: 'i', by: TUTOR, key: KEY, anchor: null, x: 0, y: 0, w: 40, h: 40 }] };
    const out = (room as unknown as { forGuest(m: unknown): { items: { by: string }[] } | null }).forGuest(msg);
    expect(out?.items[0].by).toBe('');
  });
});
