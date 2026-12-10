/**
 * Scheduled lessons (routes/scheduled-lessons.ts) against a real SQLite with every migration:
 * the tutor plans / moves / cancels, both sides list, nobody else sees anything.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import scheduledLessons, { resolveLessonMinutes, resolveLessonStart } from '../scheduled-lessons';
import type { Env } from '../../types';

const TUTOR = 'tutor-1';
const STUDENT = 'student-1';
const STRANGER = 'stranger';

describe('scheduled lessons API', () => {
  let db: SqliteD1;

  function app(userId: string) {
    const a = new Hono<{ Bindings: Env }>();
    a.use('/api/*', async (c, next) => {
      c.set('user', { id: userId } as never);
      await next();
    });
    a.route('/api', scheduledLessons);
    const env = { DB: db } as unknown as Env;
    return async (method: string, path: string, body?: unknown) => {
      const res = await a.request(path, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, env);
      return { status: res.status, json: (await res.json()) as Record<string, any> };
    };
  }

  const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

  beforeEach(async () => {
    db = await createSqliteD1();
    for (const [id, name] of [[TUTOR, 'Teacher Wang'], [STUDENT, 'Sam Student'], [STRANGER, 'Nobody']]) {
      db.raw.run('INSERT INTO users (id, email, name, role) VALUES (?, ?, ?, ?)', [id, `${id}@x.test`, name, 'student']);
    }
    db.raw.run("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel-1', ?, ?, 'student', 'active')", [STUDENT, TUTOR]);
  });

  it('the tutor schedules; both sides list it with the other person\'s name; strangers get 404', async () => {
    const start = inHours(2);
    const made = await app(TUTOR)('POST', '/api/relationships/rel-1/scheduled-lessons', { starts_at: start, note: 'Chapter 8' });
    expect(made.status).toBe(201);
    expect(made.json.lessons).toHaveLength(1);
    expect(made.json.lessons[0]).toMatchObject({ starts_at: start, duration_minutes: 60, note: 'Chapter 8', my_role: 'tutor', other_user_name: 'Sam Student', student_id: STUDENT });
    expect(made.json.lessons[0].ends_at).toBe(new Date(Date.parse(start) + 3_600_000).toISOString());

    const mine = await app(STUDENT)('GET', '/api/scheduled-lessons');
    expect(mine.json.lessons).toHaveLength(1);
    expect(mine.json.lessons[0]).toMatchObject({ my_role: 'student', other_user_name: 'Teacher Wang', relationship_id: 'rel-1' });
    expect((await app(STUDENT)('GET', '/api/relationships/rel-1/scheduled-lessons')).json.lessons).toHaveLength(1);

    expect((await app(STRANGER)('GET', '/api/scheduled-lessons')).json.lessons).toEqual([]);
    expect((await app(STRANGER)('GET', '/api/relationships/rel-1/scheduled-lessons')).status).toBe(404);
    expect((await app(STRANGER)('POST', '/api/relationships/rel-1/scheduled-lessons', { starts_at: start })).status).toBe(404);
  });

  it('only the tutor may schedule, move or cancel', async () => {
    expect((await app(STUDENT)('POST', '/api/relationships/rel-1/scheduled-lessons', { starts_at: inHours(2) })).status).toBe(403);
    const { json } = await app(TUTOR)('POST', '/api/relationships/rel-1/scheduled-lessons', { starts_at: inHours(2) });
    const id = json.lessons[0].id;
    expect((await app(STUDENT)('PATCH', `/api/scheduled-lessons/${id}`, { duration_minutes: 30 })).status).toBe(403);
    expect((await app(STUDENT)('DELETE', `/api/scheduled-lessons/${id}`)).status).toBe(403);
    expect((await app(STRANGER)('DELETE', `/api/scheduled-lessons/${id}`)).status).toBe(404);

    const moved = await app(TUTOR)('PATCH', `/api/scheduled-lessons/${id}`, { duration_minutes: 30, note: '  ' });
    expect(moved.json.lesson).toMatchObject({ duration_minutes: 30, note: null });
    expect(Date.parse(moved.json.lesson.ends_at) - Date.parse(moved.json.lesson.starts_at)).toBe(30 * 60_000);

    expect((await app(TUTOR)('DELETE', `/api/scheduled-lessons/${id}`)).json).toEqual({ success: true });
    expect((await app(STUDENT)('GET', '/api/scheduled-lessons')).json.lessons).toEqual([]);
  });

  it('repeat weekly × N makes N rows in one series, keeping the wall-clock time in the zone', async () => {
    const { json, status } = await app(TUTOR)('POST', '/api/relationships/rel-1/scheduled-lessons', {
      date: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
      time: '09:00',
      time_zone: 'Asia/Shanghai',
      duration_minutes: 45,
      repeat_weekly_count: 3,
    });
    expect(status).toBe(201);
    expect(json.lessons).toHaveLength(3);
    expect(new Set(json.lessons.map((l: { series_id: string }) => l.series_id)).size).toBe(1);
    for (const l of json.lessons) expect(l.starts_at).toMatch(/T01:00:00\.000Z$/);
  });

  it('a lesson that has ended is not listed (unless include_past); a removed relationship hides everything', async () => {
    db.raw.run(
      "INSERT INTO scheduled_lessons (id, relationship_id, tutor_id, student_id, starts_at, duration_minutes, ends_at, created_by) VALUES ('old', 'rel-1', ?, ?, ?, 60, ?, ?)",
      [TUTOR, STUDENT, inHours(-3), inHours(-2), TUTOR]
    );
    expect((await app(STUDENT)('GET', '/api/scheduled-lessons')).json.lessons).toEqual([]);
    expect((await app(STUDENT)('GET', '/api/scheduled-lessons?include_past=1')).json.lessons).toHaveLength(1);
    db.raw.run("UPDATE tutor_relationships SET status = 'removed' WHERE id = 'rel-1'");
    expect((await app(STUDENT)('GET', '/api/scheduled-lessons?include_past=1')).json.lessons).toEqual([]);
  });

  it('bad input is a 400 with a reason', async () => {
    const post = (body: unknown) => app(TUTOR)('POST', '/api/relationships/rel-1/scheduled-lessons', body);
    expect((await post({})).status).toBe(400);
    expect((await post({ starts_at: '2026-12-10T09:00' })).json.error).toMatch(/time zone/);
    expect((await post({ starts_at: inHours(-48) })).json.error).toMatch(/past/);
    expect((await post({ starts_at: inHours(2), duration_minutes: 1 })).status).toBe(400);
    expect((await post({ starts_at: inHours(2), repeat_weekly_count: 99 })).status).toBe(400);
    expect((await post({ starts_at: inHours(2), time_zone: 'Mars/Base' })).status).toBe(400);
  });
});

describe('resolveLessonStart', () => {
  const now = Date.parse('2026-12-10T00:00:00Z');
  it('takes ISO with a zone, a bare time with time_zone, or date + time + time_zone', () => {
    expect(resolveLessonStart({ starts_at: '2026-12-11T09:00:00+08:00' }, now).toISOString()).toBe('2026-12-11T01:00:00.000Z');
    expect(resolveLessonStart({ starts_at: '2026-12-11T09:00', time_zone: 'Europe/London' }, now).toISOString()).toBe('2026-12-11T09:00:00.000Z');
    expect(resolveLessonStart({ date: '2026-12-11', time: '9:00', time_zone: 'America/New_York' }, now).toISOString()).toBe('2026-12-11T14:00:00.000Z');
  });
  it('durations', () => {
    expect(resolveLessonMinutes(undefined)).toBe(60);
    expect(resolveLessonMinutes('45')).toBe(45);
    expect(() => resolveLessonMinutes(500)).toThrow();
  });
});
