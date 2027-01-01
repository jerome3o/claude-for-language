/**
 * Self-set homework (docs/HOMEWORK.md "Self-set homework") against REAL SQLite with every
 * migration: POST /api/me/homework on the learner's own lesson / reader / deck (due today by
 * default, idempotent, someone else's → 404), PATCH /api/me/homework/:id (self-set only), the
 * learner's sync includes it with no tutor name, and no tutor view (the relationship's homework,
 * the load gauge, the homework library, the dashboard's one-off headline) ever shows it.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import { homeworkRoutes } from '../homework';
import { assignHomework, parseAssignItems, recordEvents, studentLoad } from '../../services/homework';
import { relationshipLibrary } from '../../services/homework-library';
import * as hw from '../../db/homework-queries';
import { SELF_RELATIONSHIP_ID, sortHomeworkItems, toHomeworkItems } from '@shared/homework';
import type { Env } from '../../types';

const TUTOR = 'tutor-1';
const STUDENT = 'student-1';
const OTHER = 'student-2';
const TODAY = '2026-11-30';

function exec(db: SqliteD1, sql: string, ...params: unknown[]) {
  const stmt = db.raw.prepare(sql);
  stmt.run(params as never);
  stmt.free();
}

function rows<T>(db: SqliteD1, sql: string, ...params: unknown[]): T[] {
  const stmt = db.raw.prepare(sql);
  stmt.bind(params as never);
  const out: T[] = [];
  while (stmt.step()) out.push(stmt.getAsObject() as T);
  stmt.free();
  return out;
}

const SPEC = JSON.stringify({ title: '订酒店', sections: [{ exercises: [{ type: 'note', text: '你好' }] }] });

function seed(db: SqliteD1) {
  exec(db, "INSERT INTO users (id, email, name, role) VALUES (?, 't@x.com', 'Tutor', 'tutor')", TUTOR);
  exec(db, "INSERT INTO users (id, email, name, time_zone) VALUES (?, 's@x.com', 'Learner', 'Europe/London')", STUDENT);
  exec(db, "INSERT INTO users (id, email, name) VALUES (?, 'o@x.com', 'Other')", OTHER);
  exec(db, "INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel-1', ?, ?, 'tutor', 'active')", TUTOR, STUDENT);
  exec(db, "INSERT INTO custom_lessons (id, user_id, title, spec, source) VALUES ('my-lesson', ?, '订酒店 Booking a hotel', ?, 'mcp')", STUDENT, SPEC);
  exec(db, "INSERT INTO custom_lessons (id, user_id, title, spec, source) VALUES ('their-lesson', ?, 'Not mine', ?, 'mcp')", OTHER, SPEC);
  exec(db, "INSERT INTO graded_readers (id, user_id, title_chinese, title_english, difficulty_level, status, source_deck_ids, vocabulary_used) VALUES ('my-reader', ?, '小明', 'Xiaoming', 'beginner', 'ready', '[]', '[]')", STUDENT);
  exec(db, "INSERT INTO decks (id, user_id, name) VALUES ('my-deck', ?, 'Hotel words')", STUDENT);
  exec(db, "INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('n1', 'my-deck', '房间', 'fángjiān', 'room')");
  exec(db, "INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('n2', 'my-deck', '押金', 'yājīn', 'deposit')");
  // The tutor's library lesson, to send real tutor homework alongside.
  exec(db, "INSERT INTO lesson_library (id, owner_id, title, spec) VALUES ('lib-1', ?, 'Tutor lesson', ?)", TUTOR, SPEC);
}

describe('self-set homework', () => {
  let db: SqliteD1;
  let env: Env;
  let app: Hono<{ Bindings: Env }>;
  let me = STUDENT;
  const call = (method: string, path: string, body?: unknown) =>
    app.request(path, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, env);

  beforeEach(async () => {
    db = await createSqliteD1();
    seed(db);
    env = { DB: db } as unknown as Env;
    me = STUDENT;
    app = new Hono<{ Bindings: Env }>();
    app.use('/api/*', async (c, next) => {
      c.set('user', { id: me } as never);
      await next();
    });
    app.route('/api', homeworkRoutes);
  });

  it('adds his own lesson as one-off homework due today, with no tutor and no e-mail', async () => {
    const res = await call('POST', '/api/me/homework', { items: [{ kind: 'lesson', target_id: 'my-lesson' }], today: TODAY });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { assignments: Array<Record<string, unknown>>; skipped: unknown[]; errors: unknown[] };
    expect(body.errors).toEqual([]);
    expect(body.assignments).toHaveLength(1);
    expect(body.assignments[0]).toMatchObject({
      relationship_id: SELF_RELATIONSHIP_ID,
      tutor_id: STUDENT,
      student_id: STUDENT,
      kind: 'lesson',
      target_id: 'my-lesson',
      mode: 'one_off',
      due_date: TODAY,
      status: 'active',
      title: '订酒店 Booking a hotel',
      tutor_name: null,
    });
    // Stored as already told: the "sent you homework" e-mail never picks it up.
    expect(rows<{ notified_at: string | null }>(db, 'SELECT notified_at FROM assignments')[0].notified_at).toBeTruthy();

    // His sync (GET /api/me/homework) carries it; the shared rules put it in To do.
    const sync = (await (await call('GET', '/api/me/homework')).json()) as { assignments: Parameters<typeof toHomeworkItems>[0] };
    expect(sync.assignments.map((a) => a.target_id)).toEqual(['my-lesson']);
    expect(sortHomeworkItems(toHomeworkItems(sync.assignments, [], TODAY)).todo).toHaveLength(1);
  });

  it('defaults the due date to today in his own time zone and takes a chosen date, readers and decks too', async () => {
    const res = await call('POST', '/api/me/homework', {
      items: [
        { kind: 'reader', target_id: 'my-reader', due_date: '2026-12-03' },
        { kind: 'deck', target_id: 'my-deck' },
      ],
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { today: string; assignments: Array<{ kind: string; due_date: string; item_ids: string[] | null; title: string }> };
    expect(body.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const reader = body.assignments.find((a) => a.kind === 'reader')!;
    const deck = body.assignments.find((a) => a.kind === 'deck')!;
    expect(reader).toMatchObject({ due_date: '2026-12-03', title: 'Xiaoming' });
    expect(deck).toMatchObject({ due_date: body.today, title: 'Hotel words' });
    expect(deck.item_ids).toEqual(['n1', 'n2']);
  });

  it('is idempotent: a second add of the same target is skipped', async () => {
    await call('POST', '/api/me/homework', { items: [{ kind: 'lesson', target_id: 'my-lesson' }], today: TODAY });
    const res = await call('POST', '/api/me/homework', { items: [{ kind: 'lesson', target_id: 'my-lesson' }], today: TODAY });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { assignments: unknown[]; skipped: Array<{ reason: string }> };
    expect(body.assignments).toEqual([]);
    expect(body.skipped[0].reason).toBe('Already on your homework');
    expect(rows(db, 'SELECT id FROM assignments')).toHaveLength(1);
  });

  it('after "Remove from my homework" (a skip event) adding it again makes a fresh one', async () => {
    const first = (await (await call('POST', '/api/me/homework', { items: [{ kind: 'lesson', target_id: 'my-lesson' }], today: TODAY })).json()) as { assignments: Array<{ id: string }> };
    const id = first.assignments[0].id;
    await recordEvents(db, STUDENT, [{ id: 'skip-1', assignment_id: id, item_id: 'my-lesson', result: 'skip', created_at: '2026-11-30T09:00:00Z' }]);
    // Removed: in no list of his (no tutor to show a "Skipped" to).
    const all = await hw.listStudentAssignments(db, STUDENT);
    const events = await hw.listEvents(db, all.map((a) => a.id));
    const sorted = sortHomeworkItems(toHomeworkItems(all, events, TODAY));
    expect([sorted.todo.length, sorted.done.length, sorted.skipped.length]).toEqual([0, 0, 0]);

    const again = await call('POST', '/api/me/homework', { items: [{ kind: 'lesson', target_id: 'my-lesson' }], today: TODAY });
    expect(again.status).toBe(201);
    const statuses = rows<{ id: string; status: string }>(db, 'SELECT id, status FROM assignments ORDER BY created_at');
    expect(statuses.find((r) => r.id === id)?.status).toBe('cancelled');
    expect(statuses.filter((r) => r.status === 'active')).toHaveLength(1);
  });

  it("someone else's lesson → 404, nothing written", async () => {
    const res = await call('POST', '/api/me/homework', { items: [{ kind: 'lesson', target_id: 'their-lesson' }], today: TODAY });
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: string; errors: Array<{ error: string }> };
    expect(body.error).toBe('Lesson not found in your account');
    expect(rows(db, 'SELECT id FROM assignments')).toHaveLength(0);
  });

  it('rejects a bad body', async () => {
    expect((await call('POST', '/api/me/homework', { items: [] })).status).toBe(400);
    expect((await call('POST', '/api/me/homework', { items: [{ kind: 'link', target_id: 'x' }] })).status).toBe(400);
    expect((await call('POST', '/api/me/homework', { items: [{ kind: 'lesson', target_id: 'my-lesson', due_date: 'tomorrow' }] })).status).toBe(400);
  });

  it('PATCH moves the date or cancels — self-set homework only, and only his', async () => {
    const created = (await (await call('POST', '/api/me/homework', { items: [{ kind: 'lesson', target_id: 'my-lesson' }], today: TODAY })).json()) as { assignments: Array<{ id: string }> };
    const id = created.assignments[0].id;
    let res = await call('PATCH', `/api/me/homework/${id}`, { due_date: '2026-12-05' });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { assignment: { due_date: string } }).assignment.due_date).toBe('2026-12-05');
    res = await call('PATCH', `/api/me/homework/${id}`, { status: 'cancelled' });
    expect(((await res.json()) as { assignment: { status: string } }).assignment.status).toBe('cancelled');

    // A tutor's assignment can't be changed through it.
    const sent = await assignHomework(env, { relationshipId: 'rel-1', tutorId: TUTOR, studentId: STUDENT, items: parseAssignItems([{ kind: 'lesson', source_id: 'lib-1', mode: 'one_off', due_date: TODAY }]), today: TODAY });
    expect(sent.errors).toEqual([]);
    expect((await call('PATCH', `/api/me/homework/${sent.assignments[0].id}`, { status: 'cancelled' })).status).toBe(404);
    // Nor someone else's self-set homework.
    me = OTHER;
    expect((await call('PATCH', `/api/me/homework/${id}`, { status: 'active' })).status).toBe(404);
  });

  it('tutor views never show it: relationship homework, load gauge, library', async () => {
    await call('POST', '/api/me/homework', { items: [{ kind: 'lesson', target_id: 'my-lesson' }, { kind: 'deck', target_id: 'my-deck' }], today: TODAY });
    const sent = await assignHomework(env, { relationshipId: 'rel-1', tutorId: TUTOR, studentId: STUDENT, items: parseAssignItems([{ kind: 'lesson', source_id: 'lib-1', mode: 'one_off', due_date: TODAY }]), today: TODAY });
    expect(sent.assignments).toHaveLength(1);

    // The learner sees both his own and the tutor's (with her name).
    const mine = await hw.listStudentAssignments(db, STUDENT);
    expect(mine.map((a) => a.tutor_name ?? '').sort()).toEqual(['', '', 'Tutor']);

    me = TUTOR;
    const res = await call('GET', `/api/relationships/rel-1/homework?today=${TODAY}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { assignments: Array<{ relationship_id: string }>; load: { one_off_items: number } };
    expect(body.assignments.map((a) => a.relationship_id)).toEqual(['rel-1']);
    const load = await studentLoad(db, STUDENT, TODAY);
    expect(load.one_off.items).toBe(1);
    const lib = await relationshipLibrary(db, TUTOR, { relationship_id: 'rel-1', student_id: STUDENT, student_name: 'Learner' }, TODAY);
    expect(lib.every((i) => i.kind !== 'deck' || i.target_id !== 'my-deck')).toBe(true);
    expect(lib.filter((i) => i.kind === 'lesson')).toHaveLength(1);
  });

  describe('what matters first', () => {
    const put = (lessons: unknown) => call('PUT', '/api/me/homework/priorities', { lessons });
    const mine = async () => ((await (await call('GET', '/api/me/homework')).json()) as { assignments: Array<{ target_id: string; exercise_priorities: unknown; status: string }> }).assignments;
    beforeEach(async () => {
      await call('POST', '/api/me/homework', { items: [{ kind: 'lesson', target_id: 'my-lesson' }], today: TODAY });
    });

    it('stores the levels on his own open lesson, and the sync carries them', async () => {
      const res = await put([{ lesson_id: 'my-lesson', priorities: { all: 'later', s0e1: 'high' } }, { lesson_id: 'nope', priorities: { all: 'low' } }]);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ not_found: ['nope'], assignments: [{ target_id: 'my-lesson' }] });
      expect((await mine())[0].exercise_priorities).toEqual({ all: 'later', s0e1: 'high' });
    });

    it('brings back what was set aside, and deletes or finishes nothing', async () => {
      await put([{ lesson_id: 'my-lesson', priorities: { all: 'later', s0e1: 'high' } }]);
      const res = await call('POST', '/api/me/homework/priorities/bring-back');
      expect(((await res.json()) as { assignments: unknown[] }).assignments).toHaveLength(1);
      expect(await mine()).toMatchObject([{ exercise_priorities: { all: 'low', s0e1: 'high' }, status: 'active' }]);
      await put([{ lesson_id: 'my-lesson', priorities: null }]);
      expect((await mine())[0].exercise_priorities).toBeNull();
    });

    it('refuses unknown levels, and nobody can set them on someone else\'s homework', async () => {
      expect((await put([{ lesson_id: 'my-lesson', priorities: { all: 'urgent' } }])).status).toBe(400);
      expect((await put([])).status).toBe(400);
      me = OTHER;
      expect(await (await put([{ lesson_id: 'my-lesson', priorities: { all: 'later' } }])).json()).toEqual({ assignments: [], not_found: ['my-lesson'] });
      me = STUDENT;
      expect((await mine())[0].exercise_priorities).toBeNull();
    });
  });
});
