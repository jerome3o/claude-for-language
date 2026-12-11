/**
 * 🕘 Game history routes (routes/game-history.ts) against real SQLite: his own history and Got it; the tutor's read-only
 * view of her student's; nobody else's.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import gameHistory from '../game-history';
import type { Env } from '../../types';

let db: SqliteD1;
beforeEach(async () => {
  db = await createSqliteD1();
  for (const [id, name] of [['student', 'Jerome'], ['tutor', 'Li'], ['stranger', 'X']]) db.raw.run('INSERT INTO users (id, email, name) VALUES (?, ?, ?)', [id, `${id}@x.test`, name]);
  db.raw.run("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel', 'tutor', 'student', 'tutor', 'active')");
  db.raw.run(`INSERT INTO game_plays (user_id, session_id, activity_id, kind, title, source, source_id, partner_name, stars, pct, english_lost, played_at, updated_at)
    VALUES ('student', 's1', 'bill-dinner', 'bill', 'Fight to pay', 'call', 'call-1', 'Li', 2, 70, 0, 100, 100)`);
  db.raw.run(`INSERT INTO call_game_feedback (id, call_id, user_id, item_key, session_id, activity_id, activity_title, round, kind, heard, status, natural, better_hanzi)
    VALUES ('f1', 'call-1', 'student', 's1:0:speech', 's1', 'bill-dinner', 'Fight to pay', 0, 'speech', '我请客吧', 'done', 0, '这次我请客。')`);
});

function client(userId: string) {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', async (c, next) => {
    c.set('user', { id: userId } as never);
    await next();
  });
  app.route('/api', gameHistory);
  const env = { DB: db } as unknown as Env;
  return async (method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api${path}`, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, env);
    return { status: res.status, json: (await res.json()) as any };
  };
}

describe('🕘 game history routes', () => {
  it('his own history; Got it and undo on his own item only', async () => {
    const me = client('student');
    const h = await me('GET', '/me/game-history');
    expect(h.status).toBe(200);
    expect(h.json.plays).toHaveLength(1);
    expect(h.json.feedback[0]).toMatchObject({ id: 'f1', resolved: false, session_id: 's1' });
    expect((await me('POST', '/me/game-feedback/f1/resolve', {})).json).toEqual({ ok: true, resolved: true });
    expect((await me('GET', '/me/game-history')).json.feedback[0].resolved).toBe(true);
    expect((await me('POST', '/me/game-feedback/f1/resolve', { resolved: false })).json).toEqual({ ok: true, resolved: false });
    expect((await client('stranger')('POST', '/me/game-feedback/f1/resolve', {})).status).toBe(404);
    expect((await client('stranger')('GET', '/me/game-history')).json).toMatchObject({ plays: [], feedback: [] });
  });

  it('the tutor reads her student’s history; the student and strangers can’t use the tutor route', async () => {
    const t = await client('tutor')('GET', '/relationships/rel/game-history');
    expect(t.status).toBe(200);
    expect(t.json.feedback.map((i: { id: string }) => i.id)).toEqual(['f1']);
    expect((await client('student')('GET', '/relationships/rel/game-history')).status).toBe(403);
    expect((await client('stranger')('GET', '/relationships/rel/game-history')).status).toBe(404);
  });
});
