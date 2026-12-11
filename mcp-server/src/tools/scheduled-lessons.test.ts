import { describe, it, expect } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { compactScheduledLesson, localLessonTime, registerScheduledLessonTools, type ScheduledLessonRow } from './scheduled-lessons';
import type { ToolContext } from './context';
import { ApiError, type ApiClient } from '../api';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;

const RELS = {
  students: [
    { id: 'rel-1', requester_id: 'me', recipient_id: 's1', requester_role: 'tutor', status: 'active', recipient: { name: 'Sam Student', email: 'sam@example.com' } },
    { id: 'rel-2', requester_id: 's2', recipient_id: 'me', requester_role: 'student', status: 'active', requester: { name: 'Alex Learner', email: 'alex@example.com' } },
    { id: 'rel-3', requester_id: 'me', recipient_id: 's3', requester_role: 'tutor', status: 'active', recipient: { name: 'Sam Other', email: 'other@example.com' } },
  ],
  tutors: [],
};

const ROW = (over: Partial<ScheduledLessonRow> = {}): ScheduledLessonRow => ({
  id: 'sl-1',
  relationship_id: 'rel-1',
  tutor_id: 'me',
  student_id: 's1',
  starts_at: '2026-12-11T01:00:00.000Z',
  duration_minutes: 60,
  ends_at: '2026-12-11T02:00:00.000Z',
  note: null,
  series_id: null,
  my_role: 'tutor',
  other_user_name: 'Sam Student',
  ...over,
});

function fakeContext(routes: Record<string, unknown | ((body: unknown) => unknown)>) {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const handle = (method: string) => async (path: string, body?: unknown) => {
    calls.push({ method, path, body });
    const r = routes[`${method} ${path}`];
    if (r === undefined) throw new ApiError(404, `No fake route ${method} ${path}`, {});
    return typeof r === 'function' ? (r as (b: unknown) => unknown)(body) : r;
  };
  const api = { get: handle('GET'), post: handle('POST'), patch: handle('PATCH'), delete: handle('DELETE') };
  const tools = new Map<string, { description: string; handler: Handler }>();
  const server = { tool: (name: string, description: string, _s: unknown, handler: Handler) => { tools.set(name, { description, handler }); } };
  registerScheduledLessonTools({ server, api: api as unknown as ApiClient, env: {}, userId: 'me' } as unknown as ToolContext);
  return { tools, calls };
}

const text = (r: CallToolResult) => r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');

describe('scheduled lesson tools', () => {
  it('registers the five tools; the scheduling ones say the confirm rule does not apply', () => {
    const { tools } = fakeContext({});
    expect([...tools.keys()].sort()).toEqual(['cancel_scheduled_lesson', 'list_my_scheduled_lessons', 'list_scheduled_lessons', 'schedule_lesson', 'update_scheduled_lesson']);
    expect(tools.get('schedule_lesson')!.description).toMatch(/not sending content/);
    expect(tools.get('schedule_lesson')!.description).toMatch(/no confirm needed/);
    expect(tools.get('list_my_scheduled_lessons')!.description).toMatch(/Not the same as list_my_lessons/);
  });

  it('schedule_lesson by student name: finds the one match, posts local date + time + zone and the repeat', async () => {
    const { tools, calls } = fakeContext({
      'GET /api/relationships': RELS,
      'POST /api/relationships/rel-2/scheduled-lessons': { lessons: [ROW({ relationship_id: 'rel-2', other_user_name: 'Alex Learner' }), ROW({ id: 'sl-2', relationship_id: 'rel-2', starts_at: '2026-12-18T01:00:00.000Z', series_id: 'ser' })] },
    });
    const r = await tools.get('schedule_lesson')!.handler({ student_name: 'Alex', date: '2026-12-11', time: '09:00', time_zone: 'Asia/Shanghai', repeat_weekly_count: 2, duration_minutes: 45 });
    expect(r.isError).toBeFalsy();
    const out = JSON.parse(text(r));
    expect(out.scheduled_with).toBe('Alex Learner');
    expect(out.count).toBe(2);
    expect(out.lessons[0].local_start).toBe('Fri, 11 Dec 2026, 09:00 (Asia/Shanghai)');
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.path).toBe('/api/relationships/rel-2/scheduled-lessons');
    expect(post.body).toEqual({ date: '2026-12-11', time: '09:00', time_zone: 'Asia/Shanghai', duration_minutes: 45, repeat_weekly_count: 2 });
  });

  it('schedule_lesson needs an explicit, unambiguous student of this tutor', async () => {
    const { tools, calls } = fakeContext({ 'GET /api/relationships': RELS });
    expect(text(await tools.get('schedule_lesson')!.handler({ starts_at: '2026-12-11T01:00:00Z' }))).toMatch(/Name the student/);
    expect(text(await tools.get('schedule_lesson')!.handler({ student_name: 'Sam', starts_at: '2026-12-11T01:00:00Z' }))).toMatch(/Several students/);
    expect(text(await tools.get('schedule_lesson')!.handler({ student_name: 'Nobody', starts_at: '2026-12-11T01:00:00Z' }))).toMatch(/No student of yours/);
    expect(text(await tools.get('schedule_lesson')!.handler({ relationship_id: 'rel-1', student_name: 'Alex', starts_at: '2026-12-11T01:00:00Z' }))).toMatch(/not "Alex"/);
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('list / update / cancel hit their endpoints; list filters to the tutor side', async () => {
    const { tools, calls } = fakeContext({
      'GET /api/scheduled-lessons': { lessons: [ROW(), ROW({ id: 'mine-as-student', my_role: 'student' })] },
      'GET /api/relationships': RELS,
      'GET /api/relationships/rel-1/scheduled-lessons?include_past=1': { lessons: [ROW()] },
      'PATCH /api/scheduled-lessons/sl-1': { lesson: ROW({ duration_minutes: 30 }) },
      'DELETE /api/scheduled-lessons/sl-1': { success: true },
    });
    const all = JSON.parse(text(await tools.get('list_scheduled_lessons')!.handler({})));
    expect(all.lessons.map((l: { lesson_id: string }) => l.lesson_id)).toEqual(['sl-1']);
    const one = JSON.parse(text(await tools.get('list_scheduled_lessons')!.handler({ relationship_id: 'rel-1', include_past: true })));
    expect(one.count).toBe(1);
    const mine = JSON.parse(text(await tools.get('list_my_scheduled_lessons')!.handler({})));
    expect(mine.lessons.map((l: { lesson_id: string }) => l.lesson_id)).toEqual(['mine-as-student']);

    const upd = JSON.parse(text(await tools.get('update_scheduled_lesson')!.handler({ lesson_id: 'sl-1', duration_minutes: 30 })));
    expect(upd.updated.duration_minutes).toBe(30);
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ duration_minutes: 30 });
    expect((await tools.get('update_scheduled_lesson')!.handler({ lesson_id: 'sl-1', time_zone: 'UTC' })).isError).toBe(true);
    expect(text(await tools.get('cancel_scheduled_lesson')!.handler({ lesson_id: 'sl-1' }))).toBe('Cancelled lesson sl-1.');
  });

  it('API refusals come back as error results', async () => {
    const { tools } = fakeContext({ 'DELETE /api/scheduled-lessons/x': () => { throw new ApiError(403, 'Only the tutor can change a scheduled lesson', {}); } });
    const r = await tools.get('cancel_scheduled_lesson')!.handler({ lesson_id: 'x' });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/Only the tutor/);
  });

  it('local times', () => {
    expect(localLessonTime('2026-12-11T01:00:00.000Z', 'Europe/London')).toBe('Fri, 11 Dec 2026, 01:00');
    expect(localLessonTime('2026-12-11T01:00:00.000Z', 'Bad/Zone')).toBe('Fri, 11 Dec 2026, 01:00');
    expect(compactScheduledLesson(ROW()).local_start).toBe('Fri, 11 Dec 2026, 01:00 (UTC)');
  });
});
