import { describe, it, expect } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { ZodTypeAny } from 'zod';
import { bothTimes, registerLessonCalendarTools, type LessonRow } from './lesson-calendar';
import type { ToolContext } from './context';
import { ApiError, type ApiClient } from '../api';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;

const LONDON = 'Europe/London';
const SHANGHAI = 'Asia/Shanghai';
const NOW = '2027-01-04T09:00:00.000Z';
const YEAR = { start: '2027-01-01T00:00:00.000Z', end: '2028-01-01T00:00:00.000Z' };
const START = '2027-01-05T19:00:00.000Z';
const END = '2027-01-05T20:00:00.000Z';

const LESSON = (over: Partial<LessonRow> = {}): LessonRow => ({ id: 'l1', relationship_id: 'rel-1', starts_at: START, ends_at: END, duration_minutes: 60, note: null, series_id: null, my_role: 'tutor', other_user_name: 'Ana Lima', ...over });
const REQUEST = (over: Record<string, unknown> = {}) => ({
  id: 'q1', relationship_id: 'rel-1', kind: 'book', lesson_id: null, lesson_starts_at: null, lesson_ends_at: null, starts_at: START, ends_at: END, duration_minutes: 60, note: null, rev: 1, status: 'pending',
  asked_by_me: false, proposed_by_me: false, awaiting_me: true, ...over,
});
const VIEW = (over: Record<string, unknown> = {}) => ({
  relationship_id: 'rel-1', my_role: 'tutor', now: NOW,
  me: { id: 'me', name: 'Wang', said: true, zones: [{ ...YEAR, zone: LONDON }], free: [{ start: '2027-01-05T08:00:00.000Z', end: '2027-01-05T12:00:00.000Z' }] },
  them: { id: 'a', name: 'Ana Lima', said: true, zones: [{ ...YEAR, zone: SHANGHAI }], free: [{ start: '2027-01-05T09:00:00.000Z', end: '2027-01-05T14:00:00.000Z' }] },
  both: [{ start: '2027-01-05T09:00:00.000Z', end: '2027-01-05T12:00:00.000Z' }],
  lessons: [LESSON()], my_other_lessons: [], requests: [REQUEST()], ...over,
});
const OWN = { home_zone: LONDON, trips: [{ id: 't1', time_zone: 'Asia/Tokyo', start_date: '2027-02-01', end_date: '2027-02-05', hours: 'clock' }], weekly: [{ id: 'w1', weekday: 2, start_min: 1080, end_min: 1260, time_zone: LONDON, follows: true, relationship_id: null }], dates: [{ id: 'd1', kind: 'busy', start_date: '2027-01-09', end_date: '2027-01-10', start_min: null, end_min: null, time_zone: LONDON, relationship_id: null, set_at: NOW }] };
const CAL = (roles: ('tutor' | 'student')[] = ['tutor']) => ({
  now: NOW, me: OWN,
  pairs: roles.map((my_role, i) => ({ relationship_id: `rel-${i + 1}`, my_role, name: ['Ana Lima', 'Ben Cole', 'Ana Costa'][i], zone: SHANGHAI, awaiting_me: 0, next_lesson_at: null })),
});

function fake(routes: Record<string, unknown>) {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const handle = (method: string) => async (full: string, body?: unknown) => {
    const path = full.split('?')[0];
    calls.push({ method, path, body });
    const r = routes[`${method} ${path}`];
    if (r === undefined) throw new ApiError(404, `No fake route ${method} ${path}`, {});
    if (r instanceof Error) throw r;
    return r;
  };
  const api = { get: handle('GET'), post: handle('POST'), put: handle('PUT'), patch: handle('PATCH'), delete: handle('DELETE') };
  const tools = new Map<string, { description: string; shape: Record<string, ZodTypeAny>; handler: Handler }>();
  const server = { tool: (name: string, description: string, shape: Record<string, ZodTypeAny>, handler: Handler) => tools.set(name, { description, shape, handler }) };
  registerLessonCalendarTools({ server, api: api as unknown as ApiClient, env: {}, userId: 'me' } as unknown as ToolContext);
  const run = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await tools.get(name)!.handler(args);
    const text = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
    return { error: !!r.isError, text, json: r.isError ? null : JSON.parse(text) };
  };
  return { tools, calls, run, writes: () => calls.filter((c) => c.method !== 'GET') };
}
const BASE = { 'GET /api/calendar': CAL(), 'GET /api/relationships/rel-1/calendar': VIEW(), 'GET /api/scheduled-lessons': { lessons: [LESSON()] } };
const REACHING = ['schedule_lesson', 'update_scheduled_lesson', 'cancel_scheduled_lesson', 'request_lesson_time', 'answer_lesson_request'];

describe('lesson calendar tools', () => {
  it('there is one tool per thing, and those that notify the other person need confirm: true', async () => {
    const { tools, run, writes } = fake(BASE);
    expect([...tools.keys()].sort()).toEqual([
      'answer_lesson_request', 'cancel_scheduled_lesson', 'find_lesson_times', 'get_lesson_calendar', 'list_my_scheduled_lessons', 'list_scheduled_lessons', 'plan_travel', 'remove_free_time', 'remove_travel',
      'request_lesson_time', 'schedule_lesson', 'set_free_date', 'set_time_zone', 'set_weekly_free_hours', 'update_scheduled_lesson',
    ]);
    for (const [name, t] of tools) {
      expect('confirm' in t.shape, name).toBe(REACHING.includes(name));
      if (!REACHING.includes(name)) continue;
      expect(t.description, name).toContain('REACHES THE OTHER PERSON');
      expect(t.shape.confirm.safeParse(undefined).success, name).toBe(false);
      expect(t.shape.confirm.safeParse(false).success, name).toBe(false);
      const r = await run(name, { student_name: 'Ana', lesson_id: 'l1', request_id: 'q1', answer: 'accept', rev: 1, what: 'cancel', starts_at: START });
      expect(r.error, name).toBe(true);
      expect(r.text).toMatch(/Nothing was done/);
    }
    expect(writes()).toEqual([]);
  });

  it('get_lesson_calendar: both local times on everything, whose turn, my entries with their ids', async () => {
    const { run } = fake(BASE);
    const { json } = await run('get_lesson_calendar', { with_name: 'Ana' });
    expect(json.time_zones).toEqual({ user_now: LONDON, them_now: SHANGHAI, they_are: '8 h ahead of you' });
    expect(json.both_free).toEqual([expect.objectContaining({ for_user: 'Tue 5 Jan 2027, 09:00–12:00 London time', for_Ana: 'Tue 5 Jan 2027, 17:00–20:00 Shanghai time' })]);
    expect(json.lessons[0]).toMatchObject({ lesson_id: 'l1', for_Ana: 'Wed 6 Jan 2027, 03:00–04:00 Shanghai time', watch_out: "that is in Ana Lima's night; it is Wed 6 Jan for Ana Lima" });
    expect(json.requests[0]).toMatchObject({ request_id: 'q1', rev: 1, asks: 'Ana Lima asked for a lesson at this time', whose_turn: expect.stringContaining('the user') });
    expect(json.user.weekly_free_hours[0]).toMatchObject({ entry_id: 'w1', when: 'Tuesdays 18:00–21:00' });
    expect(json.user.dates[0]).toMatchObject({ entry_id: 'd1', kind: 'not free', when: 'Sat 9 Jan to Sun 10 Jan, all day' });
    expect(json.user.travel[0]).toMatchObject({ trip_id: 't1', when: '1 Feb – 5 Feb' });
  });

  it('finds the person: one pair needs no name to read, several do; a wrong or double name stops', async () => {
    expect((await fake(BASE).run('get_lesson_calendar')).json.with).toBe('Ana Lima');
    const many = fake({ ...BASE, 'GET /api/calendar': CAL(['tutor', 'student', 'tutor']) });
    expect((await many.run('get_lesson_calendar')).json.people).toHaveLength(3);
    expect((await many.run('get_lesson_calendar', { with_name: 'Ana' })).text).toMatch(/Several people match "Ana"/);
    expect((await many.run('get_lesson_calendar', { relationship_id: 'rel-2', with_name: 'Ana' })).text).toMatch(/is Ben Cole, not "Ana"/);
    expect((await many.run('schedule_lesson', { starts_at: START, confirm: true })).text).toMatch(/Name the student/);
    // Ben is the user's tutor, so not someone to book a lesson with.
    expect((await many.run('schedule_lesson', { student_name: 'Ben', starts_at: START, confirm: true })).text).toMatch(/Nobody matches "Ben"/);
    expect(many.writes()).toEqual([]);
  });

  it('find_lesson_times offers half hours inside both, and says who has not said anything', async () => {
    const { json } = await fake(BASE).run('find_lesson_times', { duration_minutes: 90 });
    expect(json.count).toBe(4);
    // Not what is already asked about.
    const asked = fake({ ...BASE, 'GET /api/relationships/rel-1/calendar': VIEW({ requests: [REQUEST({ starts_at: '2027-01-05T09:00:00.000Z', ends_at: '2027-01-05T10:00:00.000Z' })] }) });
    expect((await asked.run('find_lesson_times')).json.times[0].starts_at).toBe('2027-01-05T10:00:00.000Z');
    expect(json.times[3]).toMatchObject({ starts_at: '2027-01-05T10:30:00.000Z', for_Ana: 'Tue 5 Jan 2027, 18:30–20:00 Shanghai time' });
    const none = fake({ ...BASE, 'GET /api/relationships/rel-1/calendar': VIEW({ both: [], them: { ...VIEW().them, said: false, free: [] } }) });
    expect((await none.run('find_lesson_times')).json.why_so_few).toBe('Ana Lima has not said when they are free.');
  });

  it('schedule_lesson posts local date, time and zone, and says the time in both zones and as given', async () => {
    const f = fake({ ...BASE, 'POST /api/relationships/rel-1/scheduled-lessons': { lessons: [LESSON()] } });
    const { json } = await f.run('schedule_lesson', { student_name: 'Ana', date: '2027-01-05', time: '14:00', time_zone: 'America/New_York', repeat_weekly_count: 1, confirm: true });
    expect(f.writes()).toEqual([{ method: 'POST', path: '/api/relationships/rel-1/scheduled-lessons', body: { date: '2027-01-05', time: '14:00', time_zone: 'America/New_York', repeat_weekly_count: 1 } }]);
    expect(json.done).toMatch(/^BOOKED with Ana Lima/);
    expect(json.lessons[0]).toMatchObject({ for_user: 'Tue 5 Jan 2027, 19:00–20:00 London time', for_Ana: 'Wed 6 Jan 2027, 03:00–04:00 Shanghai time', as_given: 'Tue 5 Jan 2027, 14:00–15:00 New York time' });
  });

  it('something done is reported as done even when the calendar cannot be read afterwards', async () => {
    const down = new ApiError(500, 'Could not load the calendar', {});
    const moved = LESSON({ starts_at: '2027-01-06T10:00:00.000Z', ends_at: '2027-01-06T11:00:00.000Z' });
    const f = fake({
      ...BASE, 'GET /api/relationships/rel-1/calendar': down, 'POST /api/relationships/rel-1/scheduled-lessons': { lessons: [LESSON()] }, 'PATCH /api/scheduled-lessons/l1': { lesson: moved },
      'DELETE /api/scheduled-lessons/l1': { success: true }, 'POST /api/lesson-requests/q1/accept': { request: REQUEST({ status: 'accepted' }) },
    });
    const booked = await f.run('schedule_lesson', { student_name: 'Ana', starts_at: START, confirm: true });
    expect(booked.error).toBe(false);
    expect(booked.json).toMatchObject({ done: expect.stringMatching(/^BOOKED with Ana Lima/), lessons: [{ lesson_id: 'l1', starts_at: START, local_times: expect.stringContaining('could not be read') }] });
    expect((await f.run('update_scheduled_lesson', { lesson_id: 'l1', starts_at: moved.starts_at, confirm: true })).json.done).toBe('MOVED; Ana Lima has been notified.');
    expect((await f.run('cancel_scheduled_lesson', { lesson_id: 'l1', confirm: true })).json.done).toMatch(/^CANCELLED/);
    expect((await f.run('answer_lesson_request', { request_id: 'q1', answer: 'accept', rev: 1, confirm: true })).json.done).toBe('ACCEPTED: the lesson is booked. The other person has been notified.');
    const s = fake({ ...BASE, 'GET /api/calendar': CAL(['student']), 'GET /api/relationships/rel-1/calendar': down, 'POST /api/relationships/rel-1/lesson-requests': { request: REQUEST({ asked_by_me: true }) } });
    expect((await s.run('request_lesson_time', { what: 'new', starts_at: START, confirm: true })).json.done).toMatch(/^ASKED/);
  });

  it('the old name for learners still lists the lessons they take, in any zone asked for', async () => {
    const f = fake({ ...BASE, 'GET /api/calendar': CAL(['student']), 'GET /api/scheduled-lessons': { lessons: [LESSON({ my_role: 'student' }), LESSON({ id: 'l2', my_role: 'tutor' })] } });
    const { json } = await f.run('list_my_scheduled_lessons', { time_zone: 'America/New_York' });
    expect(json).toMatchObject({ count: 1, lessons: [{ lesson_id: 'l1', user_is: 'student', as_given: 'Tue 5 Jan 2027, 14:00–15:00 New York time' }] });
    expect((await f.run('list_scheduled_lessons')).json.count).toBe(2);
  });

  it('outside free times: nothing booked, both local times, and how to go on', async () => {
    const refuse = new ApiError(409, 'Ana isn’t free then. Send outside_ok to go ahead anyway.', { code: 'outside_free_times', outside: ['them'] });
    const f = fake({ ...BASE, 'POST /api/relationships/rel-1/scheduled-lessons': refuse });
    const r = await f.run('schedule_lesson', { relationship_id: 'rel-1', date: '2027-01-05', time: '19:00', time_zone: LONDON, confirm: true });
    expect(r.error).toBe(true);
    expect(r.text).toBe('Nothing was done: Ana isn’t free then. It would start Tue 5 Jan 19:00 London time, Wed 6 Jan 03:00 Shanghai time for Ana Lima. Tell the user. If they still want it, call again with outside_ok: true; or use find_lesson_times for times that suit both.');
    const taken = fake({ ...BASE, 'POST /api/relationships/rel-1/scheduled-lessons': new ApiError(409, 'That time is taken. Nothing was booked.', { code: 'taken' }) });
    expect((await taken.run('schedule_lesson', { relationship_id: 'rel-1', starts_at: START, confirm: true })).text).toBe('That time is taken. Nothing was booked. (HTTP 409)');
  });

  it('moving and cancelling say what it was', async () => {
    const f = fake({ ...BASE, 'PATCH /api/scheduled-lessons/l1': { lesson: LESSON({ starts_at: '2027-01-06T10:00:00.000Z', ends_at: '2027-01-06T11:00:00.000Z' }) }, 'DELETE /api/scheduled-lessons/l1': { success: true } });
    const moved = (await f.run('update_scheduled_lesson', { lesson_id: 'l1', starts_at: '2027-01-06T10:00:00Z', confirm: true })).json;
    expect(moved).toMatchObject({ done: expect.stringMatching(/^MOVED/), it_was: { starts_at: START }, lesson: { starts_at: '2027-01-06T10:00:00.000Z' } });
    expect((await f.run('update_scheduled_lesson', { lesson_id: 'l1', time_zone: LONDON, confirm: true })).text).toMatch(/Nothing to change/);
    expect((await f.run('cancel_scheduled_lesson', { lesson_id: 'l1', confirm: true })).json).toMatchObject({ done: expect.stringMatching(/^CANCELLED/), it_was: { lesson_id: 'l1' } });
    expect((await f.run('cancel_scheduled_lesson', { lesson_id: 'nope', confirm: true })).text).toMatch(/No lesson nope/);
  });

  it('the student asks; either answers what they have seen', async () => {
    const student = { ...BASE, 'GET /api/calendar': CAL(['student']), 'GET /api/relationships/rel-1/calendar': VIEW({ my_role: 'student' }) };
    const mine = REQUEST({ asked_by_me: true, proposed_by_me: true, awaiting_me: false });
    const f = fake({ ...student, 'POST /api/relationships/rel-1/lesson-requests': { request: mine } });
    const asked = (await f.run('request_lesson_time', { what: 'new', date: '2027-01-05', time: '19:00', time_zone: LONDON, confirm: true })).json;
    expect(asked.done).toMatch(/^ASKED Ana Lima.*Nothing is booked/);
    expect(asked.request.asks).toBe('The user asked for a lesson at this time');
    expect((await f.run('request_lesson_time', { what: 'cancel', lesson_id: 'l1', confirm: true })).error).toBe(false);
    expect(f.writes().map((w) => w.body)).toEqual([{ kind: 'book', date: '2027-01-05', time: '19:00', time_zone: LONDON }, { kind: 'cancel', lesson_id: 'l1' }]);

    const t = fake({
      ...BASE,
      'POST /api/lesson-requests/q1/accept': { request: REQUEST({ status: 'accepted' }) },
      'POST /api/lesson-requests/q1/suggest': { request: REQUEST({ rev: 2, awaiting_me: false, proposed_by_me: true, starts_at: '2027-01-05T10:00:00.000Z', ends_at: '2027-01-05T11:00:00.000Z' }) },
      'POST /api/lesson-requests/q1/decline': { request: REQUEST({ status: 'declined' }) },
    });
    expect((await t.run('answer_lesson_request', { request_id: 'q1', answer: 'accept', confirm: true })).text).toMatch(/Give rev/);
    expect((await t.run('answer_lesson_request', { request_id: 'q1', answer: 'accept', rev: 1, confirm: true })).json.done).toMatch(/^ACCEPTED: the lesson is booked/);
    const s = (await t.run('answer_lesson_request', { request_id: 'q1', answer: 'suggest', rev: 1, date: '2027-01-05', time: '10:00', time_zone: LONDON, confirm: true })).json;
    expect(s.request.asks).toBe('Ana Lima asked for a lesson at this time; the user then suggested this time instead');
    expect((await t.run('answer_lesson_request', { request_id: 'q1', answer: 'decline', confirm: true })).json.done).toMatch(/^DECLINED/);
    expect(t.writes().map((w) => w.body)).toEqual([{ rev: 1 }, { rev: 1, date: '2027-01-05', time: '10:00', time_zone: LONDON }, {}]);
  });

  it('my own free times and travel go to my endpoints and notify nobody', async () => {
    const f = fake({
      ...BASE, 'POST /api/calendar/weekly': { me: OWN }, 'PATCH /api/calendar/weekly/w1': { me: OWN }, 'POST /api/calendar/dates': { me: OWN }, 'DELETE /api/calendar/weekly/w1': { me: OWN }, 'DELETE /api/calendar/dates/d1': { me: OWN },
      'POST /api/calendar/trips': { me: OWN }, 'DELETE /api/calendar/trips/t1': { me: OWN }, 'POST /api/calendar/arrived': { me: OWN }, 'PUT /api/calendar/home': { me: OWN },
    });
    expect((await f.run('set_weekly_free_hours', { weekdays: [2, 4], start: '18:00', end: '21:00', time_zone: LONDON })).json).toMatchObject({ done: 'Free every Tuesday, Thursday 18:00–21:00 (Europe/London).', nobody_was_notified: true });
    await f.run('set_weekly_free_hours', { entry_id: 'w1', weekdays: [3], end: '20:00' });
    await f.run('set_free_date', { kind: 'not_free', date: '2027-01-09', end_date: '2027-01-10' });
    await f.run('remove_free_time', { entry_ids: ['w1', 'd1'] });
    await f.run('plan_travel', { time_zone: 'Asia/Tokyo', start_date: '2027-01-03', end_date: '2027-01-10', weekly_hours: 'same_moment' });
    await f.run('remove_travel', { trip_id: 't1' });
    await f.run('set_time_zone', { time_zone: 'Asia/Tokyo', as: 'here_now', until_date: '2027-01-10' });
    await f.run('set_time_zone', { time_zone: 'Asia/Tokyo', as: 'home', weekly_hours: 'same_clock_time' });
    expect(f.writes().map((w) => [w.method, w.path.replace('/api/calendar/', ''), w.body])).toEqual([
      ['POST', 'weekly', { start: '18:00', end: '21:00', time_zone: LONDON, weekdays: [2, 4] }],
      ['PATCH', 'weekly/w1', { end: '20:00', weekday: 3 }],
      ['POST', 'dates', { kind: 'busy', date: '2027-01-09', end_date: '2027-01-10' }],
      ['DELETE', 'weekly/w1', undefined],
      ['DELETE', 'dates/d1', undefined],
      ['POST', 'trips', { time_zone: 'Asia/Tokyo', start_date: '2027-01-03', end_date: '2027-01-10', hours: 'moment' }],
      ['DELETE', 'trips/t1', undefined],
      ['POST', 'arrived', { time_zone: 'Asia/Tokyo', end_date: '2027-01-10' }],
      ['PUT', 'home', { time_zone: 'Asia/Tokyo', hours: 'clock' }],
    ]);
    expect((await f.run('remove_free_time', { entry_ids: ['x'] })).text).toMatch(/Nothing was removed/);
  });

  it('says so when a zone is not known', () => {
    const v = VIEW({ me: { ...VIEW().me, zones: [{ ...YEAR, zone: null }] }, them: { ...VIEW().them, zones: [] } });
    expect(bothTimes(v as never, START, END)).toMatchObject({ for_user: expect.stringMatching(/^unknown/), for_Ana: expect.stringMatching(/^unknown/) });
    expect(bothTimes(v as never, START, END, LONDON).for_user).toBe('Tue 5 Jan 2027, 19:00–20:00 London time');
  });
});
