/**
 * The shared calendar (routes/calendar.ts + the booking side of routes/scheduled-lessons.ts) against a
 * real SQLite with every migration: who may see and do what, what the other person is told, and that no
 * two lessons can land on the same time.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import calendar from '../calendar';
import scheduledLessons from '../scheduled-lessons';
import { addDays, clockChanges, dateAt, instantAt, weekdayOf } from '@shared/calendar';
import type { Env } from '../../types';

const pushes: { to: string[]; data: Record<string, string> }[] = [];
vi.mock('../../services/push', () => ({ pushToUsers: vi.fn(async (_e: unknown, to: string[], data: Record<string, string>) => void pushes.push({ to, data })) }));
vi.mock('../../services/push/devices', () => ({ pushToDevices: vi.fn(async () => undefined) }));

const TUTOR = 'tutor-1';
const ANA = 'ana';
const BEN = 'ben';
const STRANGER = 'stranger';
const LONDON = 'Europe/London';
const SHANGHAI = 'Asia/Shanghai';

/** A date `n` days from now, and its weekday. */
const day = (n: number) => addDays(dateAt(Date.now(), 'UTC'), n);
const iso = (date: string, hour: number, zone = 'UTC') => new Date(instantAt(date, hour * 60, zone)).toISOString();

describe('shared calendar API', () => {
  let db: SqliteD1;
  const call = (userId: string) => async (method: string, path: string, body?: unknown) => {
    const a = new Hono<{ Bindings: Env }>();
    a.use('/api/*', async (c, next) => {
      c.set('user', { id: userId } as never);
      await next();
    });
    a.route('/api', scheduledLessons);
    a.route('/api', calendar);
    const res = await a.request(`/api${path}`, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { DB: db } as unknown as Env);
    return { status: res.status, json: (await res.json()) as Record<string, any> };
  };
  const tutor = call(TUTOR);
  const ana = call(ANA);
  const ben = call(BEN);
  const stranger = call(STRANGER);
  const settle = () => new Promise((r) => setTimeout(r, 20));

  beforeEach(async () => {
    pushes.length = 0;
    db = await createSqliteD1();
    for (const [id, name, tz] of [[TUTOR, 'Teacher Wang', SHANGHAI], [ANA, 'Ana Lima', LONDON], [BEN, 'Ben Cole', null], [STRANGER, 'Nobody', LONDON]]) {
      db.raw.run('INSERT INTO users (id, email, name, role, time_zone) VALUES (?, ?, ?, ?, ?)', [id, `${id}@x.test`, name, 'student', tz]);
    }
    db.raw.run("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel-a', ?, ?, 'student', 'active')", [ANA, TUTOR]);
    db.raw.run("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel-b', ?, ?, 'tutor', 'active')", [TUTOR, BEN]);
  });

  /** Ana free 08:00–12:00 London, the tutor 16:00–22:00 Shanghai, on day(5) and its weekday every week. */
  async function bothFree(n = 5) {
    const date = day(n);
    expect((await ana('POST', '/calendar/weekly', { weekdays: [weekdayOf(date)], start: '08:00', end: '12:00', time_zone: LONDON })).status).toBe(201);
    expect((await tutor('POST', '/calendar/weekly', { weekdays: [weekdayOf(date)], start: '16:00', end: '22:00', time_zone: SHANGHAI })).status).toBe(201);
    return date;
  }

  describe('who sees what', () => {
    it('both people see the pair; a stranger, or the tutor\'s other student, gets 404 everywhere', async () => {
      const date = await bothFree();
      const seen = (await ana('GET', '/relationships/rel-a/calendar')).json;
      expect(seen).toMatchObject({ my_role: 'student', me: { name: 'Ana Lima', said: true }, them: { name: 'Teacher Wang', said: true } });
      expect(seen.both.length).toBeGreaterThan(0);
      expect((await tutor('GET', '/relationships/rel-a/calendar')).json).toMatchObject({ my_role: 'tutor', them: { id: ANA } });

      const { json } = await ana('POST', '/relationships/rel-a/lesson-requests', { starts_at: iso(date, 9, LONDON), outside_ok: true });
      const lesson = (await tutor('POST', '/relationships/rel-a/scheduled-lessons', { starts_at: iso(day(8), 9), outside_ok: true })).json.lessons[0];
      for (const who of [stranger, ben]) {
        expect((await who('GET', '/relationships/rel-a/calendar')).status).toBe(404);
        expect((await who('POST', '/relationships/rel-a/lesson-requests', { starts_at: iso(date, 10) })).status).toBe(404);
        for (const action of ['accept', 'decline', 'suggest', 'withdraw']) {
          expect((await who('POST', `/lesson-requests/${json.request.id}/${action}`, { rev: 1, starts_at: iso(date, 10) })).status, action).toBe(404);
        }
        expect((await who('POST', '/calendar/weekly', { weekdays: [1], start: '08:00', end: '09:00', time_zone: LONDON, relationship_id: 'rel-a' })).status).toBe(404);
        expect((await who('POST', '/relationships/rel-b/lesson-requests', { kind: 'cancel', lesson_id: lesson.id })).status).toBe(404);
      }
    });

    it('the other person gets free times and a zone, never the entries, never a booking with someone else', async () => {
      const date = await bothFree();
      await tutor('POST', '/calendar/dates', { kind: 'busy', date, start: '18:30', end: '19:30' });
      const booked = await tutor('POST', '/relationships/rel-b/scheduled-lessons', { starts_at: iso(date, 17, SHANGHAI), note: 'secret note' });
      expect(booked.status).toBe(201);
      const seen = (await ana('GET', '/relationships/rel-a/calendar')).json;
      expect(Object.keys(seen.them).sort()).toEqual(['free', 'id', 'name', 'picture_url', 'said', 'zones']);
      const that = seen.them.free.filter((s: { start: string }) => dateAt(Date.parse(s.start), SHANGHAI) === date);
      expect(that).toEqual([
        { start: iso(date, 16, SHANGHAI), end: iso(date, 17, SHANGHAI) },
        { start: iso(date, 18, SHANGHAI), end: iso(date, 18.5, SHANGHAI) },
        { start: iso(date, 19.5, SHANGHAI), end: iso(date, 22, SHANGHAI) },
      ]);
      const text = JSON.stringify(seen);
      for (const leak of ['Ben', BEN, 'rel-b', 'secret', booked.json.lessons[0].id, 'busy']) expect(text, leak).not.toContain(leak);
      expect(seen.lessons).toEqual([]);
      // The tutor sees their own other lesson, by name.
      expect((await tutor('GET', '/relationships/rel-a/calendar')).json.my_other_lessons).toEqual([expect.objectContaining({ relationship_id: 'rel-b', name: 'Ben Cole' })]);
      // Asking for that time warns exactly as for any time that isn't free.
      const warn = await ana('POST', '/relationships/rel-a/lesson-requests', { starts_at: iso(date, 17, SHANGHAI), duration_minutes: 30 });
      const plain = await ana('POST', '/relationships/rel-a/lesson-requests', { starts_at: iso(date, 18.5, SHANGHAI), duration_minutes: 30 });
      expect(warn).toEqual(plain);
      expect(warn).toMatchObject({ status: 409, json: { code: 'outside_free_times' } });
    });

    it('an entry for one pair stays in that pair', async () => {
      const date = day(4);
      await tutor('POST', '/calendar/dates', { kind: 'free', date, start: '10:00', end: '12:00', relationship_id: 'rel-b' });
      expect((await ana('GET', '/relationships/rel-a/calendar')).json.them).toMatchObject({ said: false, free: [] });
      expect((await ben('GET', '/relationships/rel-b/calendar')).json.them.free).toHaveLength(1);
      expect((await tutor('POST', '/calendar/dates', { kind: 'free', date, relationship_id: 'rel-x' })).status).toBe(404);
    });

    it('ending the pair cuts everything at once', async () => {
      const date = await bothFree();
      const { request } = (await ana('POST', '/relationships/rel-a/lesson-requests', { starts_at: iso(date, 9, LONDON) })).json;
      const lesson = (await tutor('POST', '/relationships/rel-a/scheduled-lessons', { starts_at: iso(date, 18, SHANGHAI) })).json.lessons[0];
      db.raw.run("UPDATE tutor_relationships SET status = 'removed' WHERE id = 'rel-a'");
      for (const who of [ana, tutor]) {
        expect((await who('GET', '/relationships/rel-a/calendar')).status).toBe(404);
        expect((await who('POST', `/lesson-requests/${request.id}/accept`, { rev: 1 })).status).toBe(404);
        expect((await who('POST', `/lesson-requests/${request.id}/withdraw`, {})).status).toBe(404);
        expect((await who('GET', '/calendar')).json.pairs.map((p: { relationship_id: string }) => p.relationship_id)).not.toContain('rel-a');
      }
      expect((await tutor('PATCH', `/scheduled-lessons/${lesson.id}`, { duration_minutes: 30 })).status).toBe(404);
      // Its lessons no longer take up the tutor's time either.
      expect((await tutor('POST', '/relationships/rel-b/scheduled-lessons', { starts_at: iso(date, 18, SHANGHAI) })).status).toBe(201);
    });

    it('nobody changes someone else\'s entries', async () => {
      const own = (await ana('POST', '/calendar/weekly', { weekdays: [2], start: '18:00', end: '21:00', time_zone: LONDON })).json.me.weekly[0];
      const date = (await ana('POST', '/calendar/dates', { kind: 'busy', date: day(3) })).json.id;
      const trip = (await ana('POST', '/calendar/trips', { time_zone: 'Asia/Tokyo', start_date: day(10), end_date: day(12) })).json.me.trips[0];
      for (const [kind, id] of [['weekly', own.id], ['dates', date], ['trips', trip.id]]) {
        expect((await tutor('PATCH', `/calendar/${kind}/${id}`, { start: '10:00' })).status).toBe(404);
        expect((await tutor('DELETE', `/calendar/${kind}/${id}`)).status).toBe(404);
      }
      expect((await tutor('GET', '/calendar')).json.me).toEqual({ home_zone: SHANGHAI, trips: [], weekly: [], dates: [] });
      expect((await ana('GET', '/calendar')).json.me).toMatchObject({ weekly: [{ id: own.id }], dates: [{ id: date }], trips: [{ id: trip.id }] });
    });
  });

  describe('how far it can be asked', () => {
    const view = (who: typeof ana, q: string) => who('GET', `/relationships/rel-a/calendar${q}`);

    it('where someone was and when they were free before the last weeks is not told', async () => {
      db.raw.run("INSERT INTO calendar_trips (id, user_id, time_zone, start_date, end_date) VALUES ('old', ?, 'Asia/Tokyo', ?, ?)", [TUTOR, day(-200), day(-180)]);
      await tutor('POST', '/calendar/weekly', { weekdays: [1, 2, 3, 4, 5, 6, 7], start: '10:00', end: '12:00', time_zone: SHANGHAI });
      const old = await view(ana, `?from=${day(-195)}T00:00:00Z&to=${day(-185)}T00:00:00Z`);
      expect(old.status).toBe(200);
      // At most the first instant that may be seen: it is free itself when this runs between 10:00 and 12:00 in Shanghai.
      expect(old.json.them.free.filter((f: { start: string }) => f.start.slice(0, 10) < day(-36))).toEqual([]);
      expect(old.json.them.free.length).toBeLessThanOrEqual(1);
      expect(JSON.stringify(old.json)).not.toContain('Tokyo');
      const wide = (await view(ana, `?from=${day(-60)}T00:00:00Z&to=${day(20)}T00:00:00Z`)).json;
      expect(wide.them.free.length).toBeGreaterThan(20);
      expect(wide.from.slice(0, 10) >= day(-36)).toBe(true);
      expect(wide.them.free[0].start.slice(0, 10) >= day(-36)).toBe(true);
      expect(wide.them.zones[0].start.slice(0, 10) >= day(-36)).toBe(true);
    });

    it('a range in the year 10000 is refused, not searched', async () => {
      await tutor('POST', '/calendar/weekly', { weekdays: [2], start: '10:00', end: '12:00', time_zone: SHANGHAI });
      for (const from of ['%2B010000-01-05T00:00:00Z', '-010000-01-05T00:00:00Z', 'soon']) expect((await view(ana, `?from=${from}`)).status, from).toBe(400);
      expect((await tutor('POST', '/calendar/dates', { kind: 'free', starts_at: '+010000-01-05T00:00:00Z', ends_at: '+010000-01-06T00:00:00Z' })).status).toBe(400);
    });

    it('a trip ends within a couple of years, or has no end; one that says 9999 breaks nobody', async () => {
      const trip = (end_date: string | null) => tutor('POST', '/calendar/trips', { time_zone: 'Asia/Tokyo', start_date: day(3), end_date });
      expect((await trip('9999-12-31')).status).toBe(400);
      expect((await tutor('POST', '/calendar/arrived', { time_zone: 'Asia/Tokyo', end_date: '9999-12-31' })).status).toBe(400);
      const made = (await trip(null)).json.me.trips[0];
      expect((await tutor('PATCH', `/calendar/trips/${made.id}`, { end_date: '9999-12-31' })).status).toBe(400);
      db.raw.run("UPDATE calendar_trips SET end_date = '9999-12-31'");
      for (const who of [ana, tutor]) expect((await view(who, '')).status).toBe(200);
    });
  });

  describe('my own entries', () => {
    it('only what still counts takes up room, and naming entries that are not there makes none', async () => {
      for (let i = 0; i < 400; i++) db.raw.run("INSERT INTO calendar_dates (id, user_id, kind, start_date, end_date, time_zone, set_at) VALUES (?, ?, 'free', '2026-01-01', '2026-01-01', ?, '2026-01-01')", [`d${i}`, TUTOR, SHANGHAI]);
      expect((await tutor('POST', '/calendar/dates', { kind: 'free', date: day(3) })).status).toBe(201);
      db.raw.run('UPDATE calendar_dates SET start_date = ?, end_date = ?', [day(3), day(3)]);
      expect((await tutor('POST', '/calendar/dates', { kind: 'free', date: day(4) })).status).toBe(400);
      const nobody = Array.from({ length: 80 }, (_, i) => `x${i}`);
      let n = 0;
      for (let h = 0; h < 14; h++) n += (await ana('POST', '/calendar/weekly', { weekdays: [1, 2, 3, 4, 5, 6, 7], start: `${h}:00`, end: '23:00', time_zone: LONDON, replace_ids: nobody })).status === 201 ? 7 : 0;
      expect(n).toBe(77);
    });

    it('moments stay moments in the hour that comes twice, also when only the kind changes', async () => {
      const back = clockChanges(LONDON, Date.now(), Date.now() + 395 * 86_400_000).find((c) => c.minutes < 0)!;
      const span = { start: new Date(back.at).toISOString(), end: new Date(back.at + 30 * 60_000).toISOString() };
      const { id } = (await ana('POST', '/calendar/dates', { kind: 'busy', starts_at: span.start, ends_at: span.end, time_zone: LONDON })).json;
      await ana('PATCH', `/calendar/dates/${id}`, { kind: 'free' });
      const around = `?from=${new Date(back.at - 86_400_000).toISOString()}&to=${new Date(back.at + 86_400_000).toISOString()}`;
      expect((await tutor('GET', `/relationships/rel-a/calendar${around}`)).json.them.free).toEqual([span]);
      // A new clock time is a clock time again.
      const me = (await ana('PATCH', `/calendar/dates/${id}`, { start: '05:00', end: '06:00' })).json.me;
      expect(me.dates[0]).toMatchObject({ start_min: 300, starts_at: null });
    });

    it('hours that follow me are changed on my own clock, or not at all', async () => {
      const { id } = (await ana('POST', '/calendar/weekly', { weekdays: [2], start: '18:00', end: '20:00', time_zone: LONDON })).json.me.weekly[0];
      expect((await ana('PATCH', `/calendar/weekly/${id}`, { start: '09:00', end: '10:00', time_zone: SHANGHAI, follows: true })).status).toBe(400);
      expect((await ana('GET', '/calendar')).json.me.weekly[0]).toMatchObject({ start_min: 1080, time_zone: LONDON });
      expect((await ana('PATCH', `/calendar/weekly/${id}`, { start: '09:00', end: '10:00', time_zone: SHANGHAI })).json.me.weekly[0]).toMatchObject({ follows: false, time_zone: SHANGHAI });
    });

    it('weekly hours: several days, past midnight, once each, with a real zone', async () => {
      const w = await ana('POST', '/calendar/weekly', { weekdays: [2, 4], start: '22:00', end: '01:30', time_zone: LONDON });
      expect(w.json.me.weekly.map((x: Record<string, unknown>) => [x.weekday, x.start_min, x.end_min, x.follows])).toEqual([[2, 1320, 1530, true], [4, 1320, 1530, true]]);
      expect((await ana('POST', '/calendar/weekly', { weekdays: [2], start: '22:00', end: '01:30', time_zone: LONDON })).json.me.weekly).toHaveLength(2);
      const id = w.json.me.weekly[0].id;
      expect((await ana('PATCH', `/calendar/weekly/${id}`, { end: '23:00' })).json.me.weekly[0]).toMatchObject({ start_min: 1320, end_min: 1380 });
      expect((await ana('DELETE', `/calendar/weekly/${id}`)).json.me.weekly).toHaveLength(1);
      // A new set in place of the old one, all at once; nobody else's can be replaced.
      const old = (await ana('GET', '/calendar')).json.me.weekly.map((x: { id: string }) => x.id);
      const theirs = (await tutor('POST', '/calendar/weekly', { weekdays: [1], start: '08:00', end: '09:00', time_zone: SHANGHAI })).json.me.weekly[0].id;
      const set = await ana('POST', '/calendar/weekly', { weekdays: [1, 2], start: '19:00', end: '20:00', time_zone: LONDON, replace_ids: [...old, theirs] });
      expect(set.json.me.weekly.map((x: { weekday: number }) => x.weekday)).toEqual([1, 2]);
      expect((await tutor('GET', '/calendar')).json.me.weekly).toHaveLength(1);
      const bad = async (b: unknown) => (await ana('POST', '/calendar/weekly', b)).status;
      expect(await bad({ weekdays: [], start: '18:00', end: '19:00', time_zone: LONDON })).toBe(400);
      expect(await bad({ weekdays: [8], start: '18:00', end: '19:00', time_zone: LONDON })).toBe(400);
      expect(await bad({ weekdays: [1], start: '18:00', end: '18:00', time_zone: LONDON })).toBe(400);
      expect(await bad({ weekdays: [1], start: '6pm', end: '19:00', time_zone: LONDON })).toBe(400);
      expect(await bad({ weekdays: [1], start: '18:00', end: '19:00' })).toBe(400);
      for (const time_zone of ['+08:00', 'Etc/GMT-8', 'Mars/Base']) expect(await bad({ weekdays: [1], start: '18:00', end: '19:00', time_zone })).toBe(400);
    });

    it('hours in another zone are tied to it; the first hours say where home is', async () => {
      expect((await ana('POST', '/calendar/weekly', { weekdays: [1], start: '18:00', end: '19:00', time_zone: SHANGHAI })).json.me).toMatchObject({ home_zone: LONDON, weekly: [{ follows: false, time_zone: SHANGHAI }] });
      expect((await ana('POST', '/calendar/weekly', { weekdays: [1], start: '18:00', end: '19:00', time_zone: SHANGHAI, follows: true })).status).toBe(400);
      expect((await ben('POST', '/calendar/weekly', { weekdays: [1], start: '18:00', end: '19:00', time_zone: 'Asia/Kathmandu' })).json.me).toMatchObject({ home_zone: expect.stringMatching(/Kat/), weekly: [{ follows: true }] });
      // The app asking for a lesson says it too (the device's zone), but nothing ever changes a home zone that is there.
      db.raw.run('UPDATE users SET time_zone = NULL WHERE id = ?', [BEN]);
      await ben('POST', '/relationships/rel-b/lesson-requests', { date: day(6), time: '18:00', time_zone: LONDON, device_zone: LONDON, outside_ok: true });
      await ben('POST', '/relationships/rel-b/lesson-requests', { date: day(7), time: '18:00', time_zone: SHANGHAI, device_zone: SHANGHAI, outside_ok: true });
      expect((await tutor('GET', '/relationships/rel-b/calendar')).json.them.zones[0].zone).toBe(LONDON);
    });

    it('dates: whole days, times, instants; read where I will be then', async () => {
      const whole = (await ana('POST', '/calendar/dates', { kind: 'busy', date: day(3), end_date: day(5) })).json;
      expect(whole.me.dates[0]).toMatchObject({ start_min: null, end_min: null, time_zone: LONDON, end_date: day(5) });
      await ana('POST', '/calendar/trips', { time_zone: 'Asia/Tokyo', start_date: day(10), end_date: day(20) });
      const inTokyo = (await ana('POST', '/calendar/dates', { kind: 'free', date: day(12), start: '22:00', end: '01:00' })).json;
      expect(inTokyo.me.dates.find((d: { id: string }) => d.id === inTokyo.id)).toMatchObject({ time_zone: 'Asia/Tokyo', end_date: day(13), start_min: 1320, end_min: 60 });
      const moved = (await ana('PATCH', `/calendar/dates/${inTokyo.id}`, { date: day(14) })).json.me.dates.find((d: { id: string }) => d.id === inTokyo.id);
      expect(moved).toMatchObject({ start_date: day(14), end_date: day(15), start_min: 1320 });
      const drag = (await ana('POST', '/calendar/dates', { kind: 'free', starts_at: iso(day(6), 9), ends_at: iso(day(6), 10), time_zone: 'Asia/Kathmandu' })).json;
      expect(drag.me.dates.find((d: { id: string }) => d.id === drag.id)).toMatchObject({ start_min: 14 * 60 + 45, end_min: 15 * 60 + 45 });
      expect((await ana('POST', '/calendar/dates', { kind: 'free', date: day(-3) })).status).toBe(400);
      expect((await ana('POST', '/calendar/dates', { kind: 'maybe', date: day(3) })).status).toBe(400);
      expect((await ben('POST', '/calendar/dates', { kind: 'free', date: day(3) })).status).toBe(400); // no zone known
    });
  });

  describe('travel', () => {
    it('a planned trip moves my weekly hours there for those days, for the other person too', async () => {
      const date = day(9);
      await ana('POST', '/calendar/weekly', { weekdays: [weekdayOf(date)], start: '18:00', end: '21:00', time_zone: LONDON });
      await ana('POST', '/calendar/trips', { time_zone: 'Asia/Tokyo', start_date: day(8), end_date: day(10) });
      const them = (await tutor('GET', '/relationships/rel-a/calendar')).json.them;
      expect(them.free).toContainEqual({ start: iso(date, 18, 'Asia/Tokyo'), end: iso(date, 21, 'Asia/Tokyo') });
      expect(them.free).toContainEqual({ start: iso(addDays(date, 7), 18, LONDON), end: iso(addDays(date, 7), 21, LONDON) });
      expect(them.zones.map((z: { zone: string }) => z.zone)).toEqual([LONDON, 'Asia/Tokyo', LONDON]);
      expect((await ana('POST', '/calendar/trips', { time_zone: 'Asia/Seoul', start_date: day(10) })).json).toMatchObject({ code: 'trip_overlap' });
    });

    it('"I\'m here now": a trip until they say so; home again ends it; the home zone never moves', async () => {
      const date = day(9);
      await ana('POST', '/calendar/weekly', { weekdays: [weekdayOf(date)], start: '18:00', end: '21:00', time_zone: LONDON });
      const free = async () => (await tutor('GET', '/relationships/rel-a/calendar')).json.them.free;
      expect((await ana('POST', '/calendar/arrived', { time_zone: 'Asia/Tokyo', hours: 'moment' })).json.me).toMatchObject({ home_zone: LONDON, trips: [{ time_zone: 'Asia/Tokyo', end_date: null, hours: 'moment' }] });
      expect(await free()).toContainEqual({ start: iso(date, 18, LONDON), end: iso(date, 21, LONDON) });
      const again = (await ana('POST', '/calendar/arrived', { time_zone: 'Asia/Tokyo', hours: 'clock' })).json.me;
      expect(again.trips).toHaveLength(1);
      expect(await free()).toContainEqual({ start: iso(date, 18, 'Asia/Tokyo'), end: iso(date, 21, 'Asia/Tokyo') });
      // On to New York, then home.
      const ny = (await ana('POST', '/calendar/arrived', { time_zone: 'America/New_York', end_date: day(20) })).json.me;
      expect(ny.trips.filter((t: { end_date: string | null }) => t.end_date === null || t.end_date >= day(0)).map((t: { time_zone: string }) => t.time_zone)).toEqual(['America/New_York']);
      const home = (await ana('POST', '/calendar/arrived', { time_zone: 'Europe/Lisbon' })).json.me;
      expect(home.home_zone).toBe(LONDON);
      expect((await tutor('GET', '/relationships/rel-a/calendar')).json.them.zones.at(-1).zone).toBe(LONDON);
      expect(await free()).toContainEqual({ start: iso(date, 18, LONDON), end: iso(date, 21, LONDON) });
    });

    it('arriving before a planned trip starts it today, with the same checks as any trip', async () => {
      await ana('PUT', '/calendar/home', { time_zone: LONDON });
      await ana('POST', '/calendar/trips', { time_zone: 'Asia/Tokyo', start_date: day(4), end_date: day(12) });
      expect((await ana('POST', '/calendar/arrived', { time_zone: 'Asia/Tokyo', end_date: day(-3) })).status).toBe(400);
      const { trips } = (await ana('POST', '/calendar/arrived', { time_zone: 'Asia/Tokyo' })).json.me;
      expect(trips).toHaveLength(1);
      expect(trips[0].start_date < day(4)).toBe(true);
      expect(trips[0].end_date).toBe(day(12));
    });

    it('moving home: the same clock time, or the same moment for good', async () => {
      const date = day(9);
      await ana('POST', '/calendar/weekly', { weekdays: [weekdayOf(date)], start: '12:00', end: '13:00', time_zone: LONDON });
      expect((await ana('PUT', '/calendar/home', { time_zone: 'Asia/Tokyo', hours: 'moment' })).json.me).toMatchObject({ home_zone: 'Asia/Tokyo', weekly: [{ follows: false, time_zone: LONDON }] });
      await ana('POST', '/calendar/weekly', { weekdays: [weekdayOf(date)], start: '09:00', end: '10:00', time_zone: 'Asia/Tokyo' });
      const me = (await ana('PUT', '/calendar/home', { time_zone: SHANGHAI, hours: 'clock' })).json.me;
      expect(me.weekly.map((w: Record<string, unknown>) => [w.start_min, w.follows, w.time_zone])).toEqual([[540, true, SHANGHAI], [720, false, LONDON]]);
      expect((await ana('PUT', '/calendar/home', { time_zone: 'EST' })).status).toBe(400);
    });
  });

  describe('booking', () => {
    it('warns outside free times, books inside them, and tells the student in the student\'s time', async () => {
      const date = await bothFree();
      const post = (h: number, more = {}) => tutor('POST', '/relationships/rel-a/scheduled-lessons', { starts_at: iso(date, h, LONDON), ...more });
      expect((await post(11.5)).json).toMatchObject({ code: 'outside_free_times', outside: ['them'] });
      expect((await post(15)).json).toMatchObject({ outside: ['me', 'them'] });
      const ok = await post(9);
      expect(ok.status).toBe(201);
      await settle();
      expect(pushes).toEqual([{ to: [ANA], data: expect.objectContaining({ type: 'lesson_calendar', title: 'Teacher booked a lesson', url: '/calendar/rel-a', body: expect.stringMatching(/09:00–10:00 London time$/) }) }]);
      expect((await post(15, { outside_ok: true })).status).toBe(201);
      // Nobody has said anything in the other pair: nothing to be outside of.
      expect((await tutor('POST', '/relationships/rel-b/scheduled-lessons', { starts_at: iso(day(20), 9), outside_ok: true })).status).toBe(201);
    });

    it('never books either person twice, across pairs, in a series, or at the same moment', async () => {
      const at = (h: number) => iso(day(5), h);
      const a = (h: number, more = {}) => tutor('POST', '/relationships/rel-a/scheduled-lessons', { starts_at: at(h), outside_ok: true, ...more });
      const b = (h: number, more = {}) => tutor('POST', '/relationships/rel-b/scheduled-lessons', { starts_at: at(h), outside_ok: true, ...more });
      expect((await a(9)).status).toBe(201);
      expect((await b(9.5)).json).toMatchObject({ code: 'taken' });
      expect((await b(10)).status).toBe(201); // back to back is fine
      // A series is all or nothing.
      expect((await tutor('POST', '/relationships/rel-b/scheduled-lessons', { starts_at: iso(day(5), 8.5), duration_minutes: 30, repeat_weekly_count: 3 })).status).toBe(201);
      const before = db.rows('SELECT COUNT(*) AS n FROM scheduled_lessons')[0];
      expect((await a(8.75, { starts_at: iso(day(12), 8.75), repeat_weekly_count: 4 })).status).toBe(409);
      expect(db.rows('SELECT COUNT(*) AS n FROM scheduled_lessons')[0]).toEqual(before);
      // Two at once: one wins.
      const both = await Promise.all([a(15), b(15), a(15.5), b(14.5)]);
      const made = both.filter((r) => r.status === 201).length;
      expect(made).toBeGreaterThanOrEqual(1);
      const rows = db.rows<{ starts_at: string; ends_at: string }>(`SELECT starts_at, ends_at FROM scheduled_lessons WHERE starts_at >= '${at(14)}' AND starts_at < '${at(17)}' ORDER BY starts_at`);
      for (let i = 1; i < rows.length; i++) expect(rows[i].starts_at >= rows[i - 1].ends_at).toBe(true);
    });

    it('moving: not onto another lesson, but over its own old time; a note needs no free time', async () => {
      const at = (h: number) => iso(day(5), h);
      const one = (await tutor('POST', '/relationships/rel-a/scheduled-lessons', { starts_at: at(9), outside_ok: true })).json.lessons[0];
      await tutor('POST', '/relationships/rel-b/scheduled-lessons', { starts_at: at(11), outside_ok: true });
      const patch = (b: unknown) => tutor('PATCH', `/scheduled-lessons/${one.id}`, b);
      expect((await patch({ starts_at: at(10.5), outside_ok: true })).json.code).toBe('taken');
      expect((await patch({ starts_at: at(9.5), outside_ok: true })).json.lesson.starts_at).toBe(at(9.5));
      expect((await patch({ note: 'Bring the book' })).json.lesson.note).toBe('Bring the book');
      expect((await ana('PATCH', `/scheduled-lessons/${one.id}`, { note: 'x' })).status).toBe(403);
      expect((await ana('POST', '/relationships/rel-a/scheduled-lessons', { starts_at: at(16) })).status).toBe(403);
    });
  });

  describe('two people at once', () => {
    it('a note saved while the lesson is being moved keeps the move', async () => {
      const l = (await tutor('POST', '/relationships/rel-a/scheduled-lessons', { starts_at: iso(day(5), 9), outside_ok: true })).json.lessons[0];
      const move = (await ana('POST', '/relationships/rel-a/lesson-requests', { kind: 'move', lesson_id: l.id, starts_at: iso(day(5), 14) })).json.request;
      /** Runs `first` right before the next write to scheduled_lessons that isn't its own. */
      const before = (first: () => Promise<unknown>) => {
        const real = db.prepare.bind(db);
        let armed = true;
        db.prepare = ((sql: string) => {
          const st = real(sql);
          if (!armed || !/^\s*UPDATE scheduled_lessons/.test(sql)) return st;
          armed = false;
          const bind = st.bind.bind(st);
          st.bind = (...args: unknown[]) => {
            const bound = bind(...args);
            const run = bound.run.bind(bound);
            bound.run = (async () => (await first(), run())) as typeof bound.run;
            return bound;
          };
          return st;
        }) as typeof db.prepare;
      };
      before(async () => expect((await tutor('POST', `/lesson-requests/${move.id}/accept`, { rev: 1 })).status).toBe(200));
      expect((await tutor('PATCH', `/scheduled-lessons/${l.id}`, { note: 'Bring the book' })).json.lesson).toMatchObject({ starts_at: iso(day(5), 14), note: 'Bring the book' });
      // Two moves at once: the second one hasn't seen the first.
      before(async () => expect((await tutor('PATCH', `/scheduled-lessons/${l.id}`, { starts_at: iso(day(5), 16) })).status).toBe(200));
      expect((await tutor('PATCH', `/scheduled-lessons/${l.id}`, { duration_minutes: 30 })).json.code).toBe('changed');
      expect((await tutor('GET', '/scheduled-lessons')).json.lessons[0]).toMatchObject({ starts_at: iso(day(5), 16), duration_minutes: 60, note: 'Bring the book' });
    });

    it('two lessons that already overlap (from before this rule): the note can still change', async () => {
      const l = (await tutor('POST', '/relationships/rel-a/scheduled-lessons', { starts_at: iso(day(5), 9), outside_ok: true })).json.lessons[0];
      const other = (await tutor('POST', '/relationships/rel-b/scheduled-lessons', { starts_at: iso(day(5), 12), outside_ok: true })).json.lessons[0];
      db.raw.run('UPDATE scheduled_lessons SET starts_at = ?, ends_at = ? WHERE id = ?', [l.starts_at, l.ends_at, other.id]);
      expect((await tutor('PATCH', `/scheduled-lessons/${l.id}`, { note: 'Both of you' })).json.lesson.note).toBe('Both of you');
      expect((await tutor('PATCH', `/scheduled-lessons/${l.id}`, { duration_minutes: 45, outside_ok: true })).json.code).toBe('taken');
    });
  });

  describe('asking for a time', () => {
    const ask = async (h = 9, more: Record<string, unknown> = {}) => (await ana('POST', '/relationships/rel-a/lesson-requests', { starts_at: iso(day(5), h, LONDON), ...more })).json.request;

    it('the student asks, the tutor accepts, both have the lesson', async () => {
      await bothFree();
      const req = await ask();
      expect(req).toMatchObject({ kind: 'book', status: 'pending', awaiting_me: false, asked_by_me: true, rev: 1 });
      expect((await tutor('GET', '/calendar')).json.pairs[0]).toMatchObject({ relationship_id: 'rel-a', awaiting_me: 1 });
      expect((await tutor('GET', '/relationships/rel-a/calendar')).json.requests[0]).toMatchObject({ id: req.id, awaiting_me: true });
      // Not the student's to accept.
      expect((await ana('POST', `/lesson-requests/${req.id}/accept`, { rev: 1 })).status).toBe(403);
      expect((await ana('POST', `/lesson-requests/${req.id}/decline`)).status).toBe(403);
      expect((await tutor('POST', `/lesson-requests/${req.id}/accept`, {})).status).toBe(400);
      const ok = await tutor('POST', `/lesson-requests/${req.id}/accept`, { rev: 1 });
      expect(ok.json.request.status).toBe('accepted');
      for (const who of [ana, tutor]) expect((await who('GET', '/scheduled-lessons')).json.lessons).toEqual([expect.objectContaining({ starts_at: iso(day(5), 9, LONDON), tutor_id: TUTOR, student_id: ANA })]);
      expect((await tutor('POST', `/lesson-requests/${req.id}/accept`, { rev: 1 })).status).toBe(409);
      expect(db.rows('SELECT id FROM scheduled_lessons')).toHaveLength(1);
      await settle();
      expect(pushes.map((p) => [p.to[0], p.data.title])).toEqual([[TUTOR, 'Ana asks for a lesson'], [ANA, 'Teacher said yes']]);
      expect(pushes[0].data.body).toMatch(/Shanghai time$/);
    });

    it('suggesting hands the turn over; nobody accepts a time they have not seen', async () => {
      await bothFree();
      const req = await ask();
      expect((await ana('POST', `/lesson-requests/${req.id}/suggest`, { rev: 1, starts_at: iso(day(5), 10, LONDON) })).status).toBe(403);
      const s = await tutor('POST', `/lesson-requests/${req.id}/suggest`, { rev: 1, starts_at: iso(day(5), 10, LONDON) });
      expect(s.json.request).toMatchObject({ rev: 2, awaiting_me: false, proposed_by_me: true, asked_by_me: false });
      expect((await tutor('POST', `/lesson-requests/${req.id}/accept`, { rev: 2 })).status).toBe(403);
      expect((await ana('POST', `/lesson-requests/${req.id}/accept`, { rev: 1 })).json.code).toBe('changed');
      expect((await ana('POST', `/lesson-requests/${req.id}/accept`, { rev: 2 })).status).toBe(200);
      expect((await tutor('GET', '/scheduled-lessons')).json.lessons[0].starts_at).toBe(iso(day(5), 10, LONDON));
    });

    it('either can end it: decline, withdraw the request, withdraw the suggestion', async () => {
      await bothFree();
      const a = await ask(9);
      expect((await tutor('POST', `/lesson-requests/${a.id}/withdraw`)).status).toBe(403);
      expect((await tutor('POST', `/lesson-requests/${a.id}/decline`)).json.request.status).toBe('declined');
      const b = await ask(9);
      expect((await ana('POST', `/lesson-requests/${b.id}/withdraw`)).json.request.status).toBe('withdrawn');
      expect((await tutor('POST', `/lesson-requests/${b.id}/accept`, { rev: 1 })).status).toBe(409);
      const c = await ask(9);
      await tutor('POST', `/lesson-requests/${c.id}/suggest`, { rev: 1, starts_at: iso(day(5), 10, LONDON) });
      expect((await tutor('POST', `/lesson-requests/${c.id}/withdraw`)).json.request.status).toBe('withdrawn');
      expect(db.rows('SELECT id FROM scheduled_lessons')).toHaveLength(0);
      expect((await ana('GET', '/relationships/rel-a/calendar')).json.requests).toEqual([]);
    });

    it('a move nobody answered in time does not lock the lesson', async () => {
      const l = (await tutor('POST', '/relationships/rel-a/scheduled-lessons', { starts_at: iso(day(10), 9), outside_ok: true })).json.lessons[0];
      const old = (await ana('POST', '/relationships/rel-a/lesson-requests', { kind: 'move', lesson_id: l.id, starts_at: iso(day(3), 9) })).json.request;
      db.raw.run('UPDATE lesson_time_requests SET starts_at = ?, ends_at = ?', [iso(day(-1), 9), iso(day(-1), 10)]);
      expect((await ana('GET', '/relationships/rel-a/calendar')).json.requests).toEqual([]);
      const next = await ana('POST', '/relationships/rel-a/lesson-requests', { kind: 'move', lesson_id: l.id, starts_at: iso(day(12), 9) });
      expect(next.status).toBe(201);
      expect((await tutor('POST', `/lesson-requests/${old.id}/suggest`, { rev: 1, starts_at: iso(day(11), 9) })).json).toMatchObject({ code: 'answered', status: 'closed' });
      // One that is still open does stand in the way.
      expect((await ana('POST', '/relationships/rel-a/lesson-requests', { kind: 'cancel', lesson_id: l.id })).json.code).toBe('already_asked');
    });

    it('with only a single free date given, every later week is outside it', async () => {
      await tutor('POST', '/calendar/dates', { kind: 'free', date: day(5), start: '10:00', end: '12:00' });
      const at = (n: number, more = {}) => ana('POST', '/relationships/rel-a/lesson-requests', { starts_at: iso(day(n), 9), ...more });
      expect((await at(20)).json).toMatchObject({ code: 'outside_free_times', outside: ['them'] });
      expect((await at(3)).json.code).toBe('outside_free_times');
      expect((await ana('GET', `/relationships/rel-a/calendar?from=${day(15)}T00:00:00Z`)).json.them).toMatchObject({ said: true, free: [] });
      expect((await at(20, { outside_ok: true })).status).toBe(201);
    });

    it('asking over and over stops at the hour\'s limit, and one notification shows the latest', async () => {
      let refused = null;
      for (let i = 0; i < 30 && !refused; i++) {
        const r = await ana('POST', '/relationships/rel-a/lesson-requests', { starts_at: iso(day(5), 9) });
        if (r.status !== 201) refused = r;
        else await ana('POST', `/lesson-requests/${r.json.request.id}/withdraw`);
      }
      expect(refused).toMatchObject({ status: 429, json: { code: 'rate_limited' } });
      await settle();
      expect(pushes.length).toBe(30);
      expect(new Set(pushes.map((p) => p.data.tag)).size).toBe(1);
      // The other pair has its own hour.
      expect((await ben('POST', '/relationships/rel-b/lesson-requests', { starts_at: iso(day(5), 9) })).status).toBe(201);
    });

    it('a lesson time never says where its sender lives; their device or their own free times do', async () => {
      const home = async () => (await ben('GET', '/calendar')).json.me.home_zone;
      const ask = (h: string, more = {}) => ben('POST', '/relationships/rel-b/lesson-requests', { date: day(5), time: h, time_zone: SHANGHAI, ...more });
      expect((await ask('09:00')).status).toBe(201);
      expect(await home()).toBeNull();
      expect((await ask('14:00', { device_zone: 'Asia/Kathmandu' })).status).toBe(201);
      const set = await home();
      expect(['Asia/Kathmandu', 'Asia/Katmandu']).toContain(set);
      await ask('18:00', { device_zone: LONDON });
      expect(await home()).toBe(set);
      db.raw.run('UPDATE users SET time_zone = NULL WHERE id = ?', [TUTOR]);
      await tutor('POST', '/relationships/rel-b/scheduled-lessons', { date: day(8), time: '09:00', time_zone: LONDON, outside_ok: true });
      expect((await tutor('GET', '/calendar')).json.me.home_zone).toBeNull();
    });

    it('the same time twice, the past, and the tutor asking are refused', async () => {
      await bothFree();
      await ask(9);
      expect((await ana('POST', '/relationships/rel-a/lesson-requests', { starts_at: iso(day(5), 9.5, LONDON) })).json.code).toBe('already_asked');
      expect((await ana('POST', '/relationships/rel-a/lesson-requests', { starts_at: new Date(Date.now() - 60_000).toISOString() })).status).toBe(400);
      expect((await tutor('POST', '/relationships/rel-a/lesson-requests', { starts_at: iso(day(5), 9, LONDON) })).status).toBe(403);
    });

    it('accepting onto a lesson booked meanwhile books nothing and leaves the request open', async () => {
      await bothFree();
      const req = await ask();
      expect((await tutor('POST', '/relationships/rel-b/scheduled-lessons', { starts_at: iso(day(5), 9.5, LONDON) })).status).toBe(201);
      expect((await tutor('POST', `/lesson-requests/${req.id}/accept`, { rev: 1 })).json).toMatchObject({ code: 'taken', error: expect.stringContaining('You already have a lesson') });
      expect(db.rows('SELECT status FROM lesson_time_requests')).toEqual([{ status: 'pending' }]);
      expect(db.rows("SELECT id FROM scheduled_lessons WHERE relationship_id = 'rel-a'")).toHaveLength(0);
    });

    it('moving and cancelling a lesson are requests too; the tutor changing it closes them', async () => {
      await bothFree();
      const book = async (h: number) => (await tutor('POST', '/relationships/rel-a/scheduled-lessons', { starts_at: iso(day(5), h, LONDON) })).json.lessons[0];
      const l = await book(9);
      const move = (await ana('POST', '/relationships/rel-a/lesson-requests', { kind: 'move', lesson_id: l.id, starts_at: iso(day(5), 9.5, LONDON) })).json.request;
      expect(move).toMatchObject({ kind: 'move', lesson_starts_at: l.starts_at, duration_minutes: 60 });
      expect((await ana('POST', '/relationships/rel-a/lesson-requests', { kind: 'cancel', lesson_id: l.id })).json.code).toBe('already_asked');
      expect((await tutor('POST', `/lesson-requests/${move.id}/accept`, { rev: 1 })).status).toBe(200);
      expect((await ana('GET', '/scheduled-lessons')).json.lessons).toEqual([expect.objectContaining({ id: l.id, starts_at: iso(day(5), 9.5, LONDON) })]);

      const cancel = (await ana('POST', '/relationships/rel-a/lesson-requests', { kind: 'cancel', lesson_id: l.id })).json.request;
      expect((await tutor('POST', `/lesson-requests/${cancel.id}/suggest`, { rev: 1, starts_at: iso(day(5), 11, LONDON) })).status).toBe(400);
      expect((await tutor('POST', `/lesson-requests/${cancel.id}/accept`, { rev: 1 })).status).toBe(200);
      expect((await ana('GET', '/scheduled-lessons')).json.lessons).toEqual([]);

      const two = await book(9);
      const again = (await ana('POST', '/relationships/rel-a/lesson-requests', { kind: 'move', lesson_id: two.id, starts_at: iso(day(5), 10.5, LONDON) })).json.request;
      await tutor('PATCH', `/scheduled-lessons/${two.id}`, { starts_at: iso(day(5), 10, LONDON) });
      expect((await tutor('POST', `/lesson-requests/${again.id}/accept`, { rev: 1 })).json).toMatchObject({ code: 'answered', status: 'closed' });
      expect((await ana('POST', '/relationships/rel-a/lesson-requests', { kind: 'cancel', lesson_id: 'nope' })).status).toBe(404);
    });
  });
});
