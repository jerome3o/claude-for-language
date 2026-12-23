/**
 * A chat opens with a bounded page (docs/CHAT.md "Opening a chat fast"): `?limit=` with `since` /
 * `before` against real SQLite with every migration — what each page holds, who may read it, and
 * that a request without `limit` (older apps, the MCP server) still gets the whole history.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import chatLive from '../chat-live';
import chatMessages from '../chat-messages';
import { getMessagesPage, UNREAD_PAGE_MAX } from '../../services/conversations';
import { applyChanges, applyNewestPage, applyOlderPage, catchUpSince, emptyThread, type ThreadPage } from '@shared/chats/thread';
import { ALBUM_MAX_PHOTOS } from '@shared/chats/bubbles';
import type { Env, MessageWithSender } from '../../types';

const TUTOR = 'tutor-1';
const STUDENT = 'student-1';
type Page = ThreadPage<MessageWithSender> & { read_state: { me: string | null; other: string | null }; conversation_id?: string; is_ai?: boolean; error?: string };

const at = (minute: number) => new Date(Date.UTC(2026, 9, 1, 0, minute)).toISOString();
const id = (i: number) => `m${String(i).padStart(4, '0')}`;

describe('GET /api/conversations/:id/messages?limit=', () => {
  let db: SqliteD1;
  let trips: number;

  const say = (i: number, sender = i % 2 ? TUTOR : STUDENT, extra: Record<string, string | number> = {}) => {
    const row: Record<string, string | number> = { id: id(i), conversation_id: 'conv-1', sender_id: sender, content: `你好 ${i}`, created_at: at(i), ...extra };
    const keys = Object.keys(row);
    db.raw.run(`INSERT INTO messages (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, Object.values(row));
  };
  const readUpTo = (user: string, i: number) =>
    db.raw.run('INSERT OR REPLACE INTO conversation_reads (conversation_id, user_id, last_read_at) VALUES (?, ?, ?)', ['conv-1', user, at(i)]);

  const app = (user: string) => {
    const env = { DB: db, SESSION_SECRET: 's' } as unknown as Env;
    const a = new Hono<{ Bindings: Env }>();
    a.use('/api/*', async (c, next) => { c.set('user', { id: user } as never); await next(); });
    a.route('/api', chatLive);
    a.route('/api', chatMessages);
    return (path: string, init?: RequestInit) => a.request(path, init, env);
  };
  const get = async (query: string, user = STUDENT, conv = 'conv-1', status = 200): Promise<Page> => {
    const res = await app(user)(`/api/conversations/${conv}/messages${query}`);
    expect(res.status).toBe(status);
    return (await res.json()) as Page;
  };

  beforeEach(async () => {
    db = await createSqliteD1();
    for (const u of [TUTOR, STUDENT, 'stranger', 'claude-ai']) db.raw.run('INSERT OR IGNORE INTO users (id, email, name, role) VALUES (?, ?, ?, ?)', [u, `${u}@x.test`, u, 'student']);
    db.raw.run("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel-1', ?, ?, 'tutor', 'active')", [TUTOR, STUDENT]);
    db.raw.run("INSERT INTO conversations (id, relationship_id, title) VALUES ('conv-1', 'rel-1', 'Chat')");
  });

  it('the newest page: bounded, oldest first, with what the header of the list needs', async () => {
    for (let i = 0; i < 230; i++) say(i);
    readUpTo(STUDENT, 225);
    readUpTo(TUTOR, 220);
    db.raw.run("INSERT INTO message_reactions (id, message_id, user_id, emoji) VALUES ('r1', ?, ?, '👍')", [id(200), TUTOR]);
    db.raw.run('UPDATE messages SET pinned_at = ?, pinned_by = ? WHERE id = ?', [at(300), TUTOR, id(3)]);
    db.raw.run('UPDATE messages SET updated_at = ? WHERE id = ?', [at(301), id(3)]);

    const page = await get('?limit=50');
    expect(page.messages.map((m) => m.id)).toEqual(Array.from({ length: 50 }, (_, k) => id(180 + k)));
    expect(page.messages[20].reactions).toEqual([{ emoji: '👍', users: [{ id: TUTOR, name: TUTOR }], count: 1 }]);
    expect(page).toMatchObject({ has_older: true, conversation_id: 'conv-1', is_ai: false, latest_timestamp: at(301), read_state: { me: at(225), other: at(220) } });
    expect(page.pinned!.map((m) => m.id)).toEqual([id(3)]); // far outside the page, still in the pinned bar
    expect(page.reset).toBeUndefined();
    // The same messages, field for field, as the whole history has them.
    const all = await get('');
    expect(page.messages).toEqual(all.messages.slice(-50));
  });

  it('walks back to the first message without a gap or a repeat, ties included', async () => {
    for (let i = 0; i < 130; i++) say(i, TUTOR, i >= 40 && i < 46 ? { created_at: at(40) } : {}); // six in the same instant
    readUpTo(STUDENT, 129);
    let win = applyNewestPage(emptyThread<MessageWithSender>(), await get('?limit=43'));
    let guard = 0;
    while (win.has_older && guard++ < 20) {
      const first = win.messages[0];
      const older = await get(`?limit=43&before=${encodeURIComponent(first.created_at)}&before_id=${first.id}`);
      expect(older.latest_timestamp).toBeNull(); // an old page must not move the cursor
      win = applyOlderPage(win, older, first.id);
    }
    expect(win.messages.map((m) => m.id)).toEqual(Array.from({ length: 130 }, (_, i) => id(i)));
    expect(win.has_older).toBe(false);
  });

  it('grows to hold everything unread (the divider has its place), up to a limit', async () => {
    for (let i = 0; i < 400; i++) say(i, TUTOR);
    readUpTo(STUDENT, 279);
    let page = await get('?limit=50');
    expect(page.messages[0].id).toBe(id(280));
    expect(page.messages).toHaveLength(120);
    readUpTo(STUDENT, 5);
    page = await get('?limit=50');
    expect(page.messages).toHaveLength(UNREAD_PAGE_MAX);
    expect(page.has_older).toBe(true);
  });

  it('never starts in the middle of a photo album', async () => {
    const photo = JSON.stringify({ kind: 'image', width: 1, height: 1, bytes: 1, mime: 'image/png', key: 'k' });
    for (let i = 0; i < 20; i++) say(i, TUTOR, i >= 8 && i < 13 ? { album_id: 'alb', album_index: i - 8, attachment: photo } : {});
    readUpTo(STUDENT, 19);
    const page = await get('?limit=9'); // would start at the 4th photo of five
    expect(page.messages[0].id).toBe(id(8));
    expect(page.messages).toHaveLength(12);
    expect(page.has_older).toBe(true);
    const older = await get(`?limit=50&before=${encodeURIComponent(at(8))}&before_id=${id(8)}`);
    expect(older.messages.map((m) => m.id)).toEqual(Array.from({ length: 8 }, (_, i) => id(i)));
    expect(older.has_older).toBe(false);
  });

  it('an album spread out in time adds only the photos right above the page: `limit` stays a bound', async () => {
    const photo = JSON.stringify({ kind: 'image', width: 1, height: 1, bytes: 1, mime: 'image/png', key: 'k' });
    // One photo at the very start, the rest of the same album at the end.
    const inAlbum = (i: number) => i === 0 || (i >= 296 && i < 302);
    for (let i = 0; i < 350; i++) say(i, TUTOR, inAlbum(i) ? { album_id: 'alb', album_index: 0, attachment: photo } : {});
    readUpTo(STUDENT, 349);
    let win = applyNewestPage(emptyThread<MessageWithSender>(), await get('?limit=50')); // starts at 300
    expect(win.messages[0].id).toBe(id(296));
    expect(win.messages).toHaveLength(54);
    expect(win.has_older).toBe(true);
    // An album id reused without end can't grow it either.
    db.raw.run("UPDATE messages SET album_id = 'alb', sender_id = ?", [TUTOR]);
    const page = await get('?limit=50');
    expect(page.messages).toHaveLength(50 + ALBUM_MAX_PHOTOS);
    expect(page.has_older).toBe(true);
    // The rest of a split album comes with the page before it: nothing missing, nothing twice.
    win = applyNewestPage(emptyThread<MessageWithSender>(), page);
    while (win.has_older) {
      const first = win.messages[0];
      win = applyOlderPage(win, await get(`?limit=100&before=${encodeURIComponent(first.created_at)}&before_id=${first.id}`), first.id);
    }
    expect(win.messages.map((m) => m.id)).toEqual(Array.from({ length: 350 }, (_, i) => id(i)));
  });

  it('never read (no marker): the plain newest page — there is no divider to place', async () => {
    for (let i = 0; i < 120; i++) say(i, TUTOR);
    const page = await get('?limit=50');
    expect(page.read_state!.me).toBeNull();
    expect(page.messages).toHaveLength(50);
    expect(page.has_older).toBe(true);
  });

  it('since: only what was created or changed, edits and deletes to old messages included', async () => {
    for (let i = 0; i < 120; i++) say(i);
    readUpTo(STUDENT, 119);
    let win = applyNewestPage(emptyThread<MessageWithSender>(), await get('?limit=50'));
    const student = app(STUDENT);
    say(120, TUTOR);
    db.raw.run('UPDATE messages SET sender_id = ? WHERE id = ?', [STUDENT, id(100)]);
    expect((await student(`/api/messages/${id(100)}`, { method: 'DELETE' })).status).toBe(200);
    expect((await student(`/api/messages/${id(101)}/reactions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"emoji":"❤️"}' })).status).toBe(200);

    const changes = await get(`?limit=200&since=${encodeURIComponent(catchUpSince(win.cursor!))}`);
    expect(changes.reset).toBeUndefined();
    expect(changes.messages.map((m) => m.id)).toEqual([id(100), id(101), id(118), id(119), id(120)]); // two again: the overlap
    win = applyChanges(win, changes);
    expect(win.messages).toHaveLength(51);
    expect(win.messages.find((m) => m.id === id(100))).toMatchObject({ content: '', deleted_at: expect.any(String) });
    expect(win.messages.find((m) => m.id === id(101))!.reactions).toHaveLength(1);
    expect(win.messages.at(-1)!.id).toBe(id(120));
  });

  it('since with more changes than the limit: the newest page instead', async () => {
    for (let i = 0; i < 300; i++) say(i, TUTOR);
    readUpTo(STUDENT, 299);
    const page = await get(`?limit=60&since=${encodeURIComponent(at(10))}`);
    expect(page).toMatchObject({ reset: true, has_older: true, latest_timestamp: at(299) });
    expect(page.messages).toHaveLength(60);
    expect(page.messages[0].id).toBe(id(240));
    // Exactly the limit is not "more".
    const exact = await get(`?limit=60&since=${encodeURIComponent(at(239))}`);
    expect(exact.reset).toBeUndefined();
    expect(exact.messages).toHaveLength(60);
  });

  it('access: only a person of the active relationship, whatever the parameters', async () => {
    for (let i = 0; i < 5; i++) say(i);
    db.raw.run('UPDATE messages SET pinned_at = ? WHERE id = ?', [at(1), id(1)]);
    const queries = ['?limit=50', `?limit=50&since=${encodeURIComponent(at(0))}`, `?limit=50&before=${encodeURIComponent(at(4))}&before_id=${id(4)}`];
    for (const q of queries) {
      expect((await get(q, 'stranger', 'conv-1', 400))).toEqual({ error: 'Conversation not found' });
      expect((await get(q, STUDENT, 'nope', 400))).toEqual({ error: 'Conversation not found' });
      expect((await get(q)).messages.length).toBeGreaterThan(0);
    }
    db.raw.run("UPDATE tutor_relationships SET status = 'removed'");
    for (const q of queries) expect((await get(q, STUDENT, 'conv-1', 400))).toEqual({ error: 'Conversation not found' });
  });

  it('another chat of mine never leaks in: before_id / since only look inside the conversation', async () => {
    say(1);
    db.raw.run("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel-2', 'stranger', ?, 'tutor', 'active')", [STUDENT]);
    db.raw.run("INSERT INTO conversations (id, relationship_id) VALUES ('conv-2', 'rel-2')");
    db.raw.run("INSERT INTO messages (id, conversation_id, sender_id, content, created_at, pinned_at) VALUES ('x1', 'conv-2', 'stranger', '别的', ?, ?)", [at(0), at(0)]);
    for (const q of ['?limit=50', `?limit=50&since=${encodeURIComponent(at(-10))}`, `?limit=50&before=${encodeURIComponent(at(1))}&before_id=zzz`]) {
      const page = await get(q, TUTOR);
      expect(page.messages.map((m) => m.id)).toEqual([id(1)]);
      expect(page.pinned ?? []).toEqual([]);
    }
  });

  it('auto-check stays the sender’s own on every kind of page', async () => {
    const check = JSON.stringify({ status: 'improvable', text: '你好 0', corrected: '你好。', alternatives: [], mistakes: [], at: at(0) });
    say(0, STUDENT, { auto_check: check, pinned_at: at(0) });
    for (const q of ['?limit=50', `?limit=50&since=${encodeURIComponent(at(-5))}`]) {
      const theirs = await get(q, TUTOR);
      expect(theirs.messages[0].auto_check ?? null).toBeNull();
      for (const p of theirs.pinned ?? []) expect(p.auto_check ?? null).toBeNull();
    }
  });

  it('refuses nonsense parameters', async () => {
    say(0);
    for (const q of ['?limit=0', '?limit=501', '?limit=abc', '?limit=1.5', '?limit=50&before=yesterday', '?limit=50&since=x', `?limit=50&since=${at(0)}&before=${at(0)}`]) await get(q, STUDENT, 'conv-1', 400);
  });

  it('a merged-away id answers as the chat it became; an old practice chat says it is one', async () => {
    say(0);
    db.raw.run("INSERT INTO conversations (id, relationship_id, merged_into) VALUES ('old', 'rel-1', 'conv-1')");
    expect(await get('?limit=50', STUDENT, 'old')).toMatchObject({ conversation_id: 'conv-1', messages: [{ id: id(0) }] });
    db.raw.run("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel-ai', ?, 'claude-ai', 'student', 'active')", [STUDENT]);
    db.raw.run("INSERT INTO conversations (id, relationship_id, is_ai_conversation) VALUES ('conv-ai', 'rel-ai', 1)");
    expect(await get('?limit=50', STUDENT, 'conv-ai')).toMatchObject({ is_ai: true, messages: [], has_older: false, latest_timestamp: null });
  });

  it('without limit: the whole history and the shape older apps and the MCP server know', async () => {
    for (let i = 0; i < 230; i++) say(i);
    readUpTo(TUTOR, 10);
    const page = await get('');
    expect(page.messages).toHaveLength(230);
    expect(Object.keys(page).sort()).toEqual(['latest_timestamp', 'messages', 'read_state']);
    expect(page.read_state).toEqual({ me: null, other: at(10) });
    const since = await get(`?since=${encodeURIComponent(at(200))}`);
    expect(since.messages.map((m) => m.id)[0]).toBe(id(201));
    expect(Object.keys(since).sort()).toEqual(['latest_timestamp', 'messages', 'read_state']);
  });

  it('two trips to D1: the access check first, and nothing else for someone without access', async () => {
    for (let i = 0; i < 120; i++) say(i);
    readUpTo(STUDENT, 119);
    trips = 0;
    const counted = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === 'batch') return (stmts: D1PreparedStatement[]) => { trips++; return target.batch(stmts); };
        if (prop === 'prepare') {
          return (sql: string) => {
            const wrap = (st: D1PreparedStatement): D1PreparedStatement =>
              new Proxy(st, {
                get(s, p) {
                  const v = (s as unknown as Record<string | symbol, unknown>)[p];
                  if (p === 'bind') return (...a: unknown[]) => wrap((v as (...x: unknown[]) => D1PreparedStatement).apply(s, a));
                  if (p === 'first' || p === 'all' || p === 'run') return (...a: unknown[]) => { trips++; return (v as (...x: unknown[]) => unknown).apply(s, a); };
                  return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(s) : v;
                },
              });
            return wrap(target.prepare(sql));
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    }) as unknown as D1Database;
    expect((await getMessagesPage(counted, 'conv-1', STUDENT, { limit: 50 }))!.messages).toHaveLength(50);
    expect(trips).toBe(2);
    trips = 0;
    await getMessagesPage(counted, 'conv-1', STUDENT, { limit: 50, since: at(100) });
    expect(trips).toBe(2);
    trips = 0;
    expect(await getMessagesPage(counted, 'conv-1', 'stranger', { limit: 50 })).toBeNull();
    expect(trips).toBe(1);
  });
});
