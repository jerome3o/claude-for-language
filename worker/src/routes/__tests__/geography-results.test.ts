/**
 * 🗺️ China map results (routes/geography.ts + services/geography.ts; docs/GEOGRAPHY.md "Progress") on real SQLite
 * with every migration: uploads are stored idempotently by client id, junk is refused (and listed so the device stops
 * retrying it), each user only ever sees their own, the path is not a costly one, and account deletion removes the rows.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import geography from '../geography';
import { DELETE_STEPS } from '../../services/admin/delete-user';
import { costGroupFor } from '../../middleware/cost-guard';
import type { Env } from '../../types';
import { answerGeoRound, endGeoRound, geoRoundResult, hintGeoRound, startGeoRound, type GeoRoundResult } from '../../../../shared/geography';

const ME = 'user-1';
const OTHER = 'user-2';
const T0 = Date.UTC(2026, 11, 1, 8, 0, 0);

function result(id: string, over: Partial<GeoRoundResult> = {}): GeoRoundResult {
  let r = startGeoRound('cities', 'hainan', T0);
  r = hintGeoRound(r);
  r = answerGeoRound(r, '海口 三亚', T0 + 30_000).round;
  r = endGeoRound(r, T0 + 40_000, true);
  return { ...geoRoundResult(r, { id, studyDay: '2026-12-01', client: 'web' }), ...over };
}

function client(env: Env, userId: string) {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', async (c, next) => {
    c.set('user', { id: userId } as never);
    await next();
  });
  app.route('/api', geography);
  return async (method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api${path}`, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, env);
    return { status: res.status, json: (await res.json()) as any };
  };
}

describe('geography results', () => {
  let db: SqliteD1;
  let me: ReturnType<typeof client>;
  let other: ReturnType<typeof client>;

  beforeEach(async () => {
    db = await createSqliteD1();
    db.raw.run('INSERT INTO users (id, email, name, day_rollover_hour) VALUES (?, ?, ?, ?)', [ME, 'me@x.test', 'Learner', 5]);
    db.raw.run('INSERT INTO users (id, email, name) VALUES (?, ?, ?)', [OTHER, 'o@x.test', 'Other']);
    const env = { DB: db } as unknown as Env;
    me = client(env, ME);
    other = client(env, OTHER);
  });

  it('stores results idempotently by id and hands them back, newest first', async () => {
    const a = result('round-aaaa1');
    const b = result('round-bbbb2', { finished_at: T0 + 90_000, client: 'lab', via: 'call' });
    const r = await me('POST', '/me/geography/results', { results: [a, b, a] });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ accepted: ['round-aaaa1', 'round-bbbb2'], stored: 2, rejected: [] });
    const again = await me('POST', '/me/geography/results', { results: [a] });
    expect(again.json).toEqual({ accepted: ['round-aaaa1'], stored: 0, rejected: [] });
    const list = await me('GET', '/me/geography/results');
    expect(list.status).toBe(200);
    expect(list.json.day_rollover_hour).toBe(5);
    expect(list.json.results).toEqual([b, a]);
    expect(a).toMatchObject({ unaided: ['hainan.sanya'], hinted: ['hainan.haikou'], missed: ['hainan.danzhou'], hints: 1, gave_up: true });
  });

  it('takes a national-dots stage round next to the old provinces / cities rows; an unknown stage is refused', async () => {
    let n = startGeoRound('national', 'major', T0);
    n = answerGeoRound(n, '上海 北京 重庆', T0 + 10_000).round;
    n = endGeoRound(n, T0 + 20_000, true);
    const stage = geoRoundResult(n, { id: 'round-stage1', studyDay: '2026-12-01', client: 'lab' });
    const old = result('round-old-01');
    const r = await me('POST', '/me/geography/results', { results: [stage, old, { ...stage, id: 'round-stage2', scope: 'tier3' }] });
    expect(r.json).toMatchObject({ accepted: ['round-stage1', 'round-old-01'], rejected: ['round-stage2'] });
    const list = await me('GET', '/me/geography/results');
    expect(list.json.results.map((x: GeoRoundResult) => [x.id, x.kind, x.scope])).toEqual([['round-old-01', 'cities', 'hainan'], ['round-stage1', 'national', 'major']]);
    expect(list.json.results[1]).toEqual(stage);
  });

  it('refuses junk (listing it) and keeps each user to their own rows', async () => {
    const bad = { ...result('round-bad01'), unaided: ['mars'] };
    const future = result('round-future', { finished_at: Date.now() + 3 * 86400_000, started_at: Date.now() });
    const r = await me('POST', '/me/geography/results', { results: [bad, future, result('round-good1'), 'junk'] });
    expect(r.json).toEqual({ accepted: ['round-good1'], stored: 1, rejected: ['round-bad01', 'round-future'] });
    expect((await me('POST', '/me/geography/results', { results: [] })).status).toBe(400);
    expect((await me('POST', '/me/geography/results', { results: Array.from({ length: 201 }, (_, i) => result(`round-${1000 + i}`)) })).status).toBe(400);
    expect((await other('GET', '/me/geography/results')).json.results).toEqual([]);
  });

  it('is not a costly path; account deletion removes the rows', async () => {
    expect(costGroupFor('POST', '/api/me/geography/results')).toBeNull();
    expect(costGroupFor('GET', '/api/me/geography/results')).toBeNull();
    await me('POST', '/me/geography/results', { results: [result('round-gone1')] });
    await other('POST', '/me/geography/results', { results: [result('round-kept1')] });
    const step = DELETE_STEPS.find((s) => s.label === 'geography_results');
    expect(step).toBeTruthy();
    await db.prepare(step!.sql).bind(ME).run();
    expect(db.rows('SELECT user_id, id FROM geography_results')).toEqual([{ user_id: OTHER, id: 'round-kept1' }]);
  });
});
