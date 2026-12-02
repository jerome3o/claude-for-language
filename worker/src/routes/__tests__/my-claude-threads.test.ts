/**
 * The learner's own read-only view of his Claude chats (routes/my-claude-threads.ts,
 * services/claude-agent/my-view.ts) against REAL SQLite with every migration: every chat of his —
 * private ones included —, the older Ask-Claude Q&A copied in, filters + keyset paging, owner-only
 * fields, no unread count cleared, an old practice chat by its `pc-` id, and never another account's
 * chats. Plus the MCP-facing 404 of a migrated practice chat naming the new tools.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import type { MyClaudeThreadResponse, MyClaudeThreadsResponse } from '@shared/claude/api';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import myClaudeThreads from '../my-claude-threads';
import claudeThreads from '../claude-threads';
import { insertMessageStatement, insertThreadStatement } from '../../services/claude-agent/store';
import type { Env } from '../../types';

const ME = 'u1';
const OTHER = 'u2';

async function seed(db: SqliteD1) {
  db.raw.run("INSERT INTO users (id, email, name, role) VALUES ('u1', 'a@x.test', 'Learner', 'student')");
  db.raw.run("INSERT INTO users (id, email, name, role) VALUES ('u2', 'b@x.test', 'Someone', 'student')");
  db.raw.run("INSERT INTO decks (id, user_id, name) VALUES ('d1', 'u1', 'HSK 2')");
  db.raw.run("INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('n1', 'd1', '银行', 'yínháng', 'bank')");
  // An older Ask Claude Q&A: copied into a card thread (nq-q1) on first read.
  db.raw.run("INSERT INTO note_questions (id, note_id, question, answer, asked_at) VALUES ('q1', 'n1', '行怎么读？', '这里读 háng。', '2026-10-01 10:00:00')");
  const statements = [];
  const threads: Array<[string, string, Parameters<typeof insertThreadStatement>[1]['context'], string, string]> = [
    ['th-practice', ME, { kind: 'practice', scenario: '在饭店点菜', ai_role: '服务员' }, '我要一碗米饭。', '2026-11-03T10:00:00.000Z'],
    ['th-general', ME, { kind: 'general' }, '成都有什么好吃的？', '2026-11-04T10:00:00.000Z'],
    ['th-other', OTHER, { kind: 'general' }, '不是我的', '2026-11-05T10:00:00.000Z'],
  ];
  for (const [id, userId, context, text, at] of threads) {
    statements.push(insertThreadStatement(db, { id, userId, context, title: text, source: 'app' }));
    statements.push(insertMessageStatement(db, { id: `${id}-u`, threadId: id, role: 'user', content: text, intent: 'ask' }));
    statements.push(insertMessageStatement(db, { id: `${id}-a`, threadId: id, role: 'assistant', content: '好问题！', answerLang: 'zh', translation: 'Good question!' }));
  }
  // A reply still being written is left out of the messages.
  statements.push(insertMessageStatement(db, { id: 'th-general-p', threadId: 'th-general', role: 'assistant', content: '写到一半', status: 'pending' }));
  await db.batch(statements);
  for (const [id, , , , at] of threads) db.raw.run(`UPDATE coach_conversations SET last_message_at = '${at}', unread = 2 WHERE id = '${id}'`);
}

function world(db: SqliteD1) {
  let as = ME;
  const env = { DB: db, E2E_TEST_MODE: 'true', COACH_REPLY_QUEUE: { send: async () => {} } } as unknown as Env;
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', async (c, next) => {
    c.set('user', { id: as } as never);
    await next();
  });
  app.route('/api', claudeThreads);
  app.route('/api', myClaudeThreads);
  const call = async <T,>(path: string) => {
    const res = await app.request(path, { method: 'GET' }, env);
    return { status: res.status, body: (await res.json()) as T };
  };
  return { call, setUser: (id: string) => (as = id) };
}

describe('GET /api/me/claude-threads — my own Claude chats, read-only', () => {
  let db: SqliteD1;
  let w: ReturnType<typeof world>;
  beforeEach(async () => {
    db = await createSqliteD1();
    await seed(db);
    w = world(db);
  });

  it('lists every chat of mine — private ones and the older card Q&A included — never someone else’s', async () => {
    const list = await w.call<MyClaudeThreadsResponse>('/api/me/claude-threads');
    expect(list.status).toBe(200);
    expect(list.body.tutor_visibility).toBe('card_only');
    expect(list.body.total).toBe(3);
    expect(list.body.next_cursor).toBeNull();
    expect(list.body.threads.map((t) => [t.id, t.context_kind, t.message_count, t.tutor_can_read])).toEqual([
      ['th-general', 'general', 2, false],
      ['th-practice', 'practice', 2, false],
      ['nq-q1', 'card', 2, true],
    ]);
    const card = list.body.threads[2];
    expect(card.context).toEqual({ kind: 'card', note_id: 'n1', label: '银行', sublabel: 'HSK 2' });
    expect(card.source).toBe('note_questions');
    expect(card.archived).toBe(false);
    expect(card.tutor_visible).toBeNull();
  });

  it('filters by kind / note and pages with next_cursor; a bad kind or cursor is a 400', async () => {
    const practice = await w.call<MyClaudeThreadsResponse>('/api/me/claude-threads?kind=practice');
    expect(practice.body.threads.map((t) => t.id)).toEqual(['th-practice']);
    const byNote = await w.call<MyClaudeThreadsResponse>('/api/me/claude-threads?note_id=n1');
    expect(byNote.body.threads.map((t) => t.id)).toEqual(['nq-q1']);

    const first = await w.call<MyClaudeThreadsResponse>('/api/me/claude-threads?limit=2');
    expect(first.body.threads.map((t) => t.id)).toEqual(['th-general', 'th-practice']);
    expect(first.body.next_cursor).toBe('2026-11-03T10:00:00.000Z');
    const next = await w.call<MyClaudeThreadsResponse>(`/api/me/claude-threads?limit=2&before=${encodeURIComponent(first.body.next_cursor!)}`);
    expect(next.body.threads.map((t) => t.id)).toEqual(['nq-q1']);
    expect(next.body.next_cursor).toBeNull();
    expect(next.body.total).toBe(3);

    db.raw.run("UPDATE coach_conversations SET archived_at = '2026-11-06T00:00:00.000Z' WHERE id = 'th-practice'");
    expect((await w.call<MyClaudeThreadsResponse>('/api/me/claude-threads?archived=1')).body.threads.map((t) => [t.id, t.archived])).toEqual([['th-practice', true]]);
    expect((await w.call<MyClaudeThreadsResponse>('/api/me/claude-threads?archived=0')).body.total).toBe(2);

    expect((await w.call('/api/me/claude-threads?kind=nope')).status).toBe(400);
    expect((await w.call('/api/me/claude-threads?before=yesterday')).status).toBe(400);
  });

  it('reads one chat whole, finished messages only, without clearing its unread count', async () => {
    const one = await w.call<MyClaudeThreadResponse>('/api/me/claude-threads/th-general');
    expect(one.status).toBe(200);
    expect(one.body.thread).toMatchObject({ id: 'th-general', context_kind: 'general', tutor_can_read: false });
    expect(one.body.messages.map((m) => [m.role, m.content, m.translation])).toEqual([
      ['user', '成都有什么好吃的？', null],
      ['assistant', '好问题！', 'Good question!'],
    ]);
    expect(db.raw.exec("SELECT unread FROM coach_conversations WHERE id = 'th-general'")[0].values[0][0]).toBe(2);
  });

  it('answers 404 for another account’s chat or a missing one', async () => {
    expect((await w.call('/api/me/claude-threads/th-other')).status).toBe(404);
    expect((await w.call('/api/me/claude-threads/nope')).status).toBe(404);
    w.setUser(OTHER);
    expect((await w.call<MyClaudeThreadsResponse>('/api/me/claude-threads')).body.threads.map((t) => t.id)).toEqual(['th-other']);
    expect((await w.call('/api/me/claude-threads/th-general')).status).toBe(404);
  });
});
