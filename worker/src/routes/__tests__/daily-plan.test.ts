/** 🗒️ Today's plan (routes/daily-plan.ts) against real SQLite: one's own, a student's by their tutor only, who set it. */
import { beforeEach, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import dailyPlan from '../daily-plan';
import type { Env } from '../../types';

let db: SqliteD1;
async function call(userId: string, method: string, path: string, body?: unknown) {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', async (c, next) => {
    c.set('user', { id: userId } as never);
    await next();
  });
  app.route('/api', dailyPlan);
  const res = await app.request(`/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, { DB: db } as unknown as Env);
  return { status: res.status, json: (await res.json()) as { daily_plan: { steps: unknown[]; set_by: string | null }; problems?: string[] } };
}
const STUDENTS = '/relationships/rel-1/daily-plan';
const USUAL = [{ id: 'homework' }, { id: 'china_map' }, { id: 'reader' }];

beforeEach(async () => {
  db = await createSqliteD1();
  for (const [id, name] of [['tutor', 'Ms Li'], ['student', 'Sam'], ['stranger', 'Nobody']]) db.raw.run('INSERT INTO users (id, email, name) VALUES (?, ?, ?)', [id, `${id}@x.test`, name]);
  db.raw.run("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel-1', 'tutor', 'student', 'tutor', 'active')");
});

describe("today's plan", () => {
  it('the usual one until changed; null puts it back', async () => {
    expect((await call('student', 'GET', '/profile/daily-plan')).json.daily_plan).toEqual({ steps: USUAL, set_by: null });
    const mine = [{ id: 'reader' }, { id: 'homework', goal: 10 }];
    expect((await call('student', 'PUT', '/profile/daily-plan', { steps: mine })).json.daily_plan).toEqual({ steps: mine, set_by: null });
    expect((await call('student', 'PUT', '/profile/daily-plan', { steps: [] })).json.daily_plan.steps).toEqual([]);
    expect((await call('student', 'PUT', '/profile/daily-plan', { steps: null })).json.daily_plan.steps).toEqual(USUAL);
  });

  it('refuses what is not a plan', async () => {
    for (const body of [{}, { steps: 'x' }, { steps: [{ id: 'nope' }] }, { steps: [null] }]) expect((await call('student', 'PUT', '/profile/daily-plan', body)).status).toBe(400);
  });

  it("a tutor changes their student's, the student sees who did and can change it back", async () => {
    const r = await call('tutor', 'PUT', STUDENTS, { steps: [{ id: 'tone_ear' }] });
    expect(r.json.daily_plan).toEqual({ steps: [{ id: 'tone_ear' }], set_by: 'Ms Li' });
    expect((await call('student', 'GET', '/profile/daily-plan')).json.daily_plan.set_by).toBe('Ms Li');
    expect((await call('tutor', 'GET', '/profile/daily-plan')).json.daily_plan.steps).toEqual(USUAL);
    expect((await call('student', 'PUT', '/profile/daily-plan', { steps: USUAL })).json.daily_plan.set_by).toBeNull();
  });

  it('nobody else', async () => {
    for (const who of ['student', 'stranger']) for (const m of ['GET', 'PUT']) expect((await call(who, m, STUDENTS, m === 'PUT' ? { steps: [] } : undefined)).status).toBe(403);
  });
});
