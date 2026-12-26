/**
 * The shared calendar (docs/CALENDAR.md). Mounted under /api after the auth middleware.
 *
 *   GET    /calendar                              → { me: { home_zone, trips, weekly, dates }, pairs, now }   my own entries, my pairs
 *   GET    /relationships/:relId/calendar?from&to → the pair's calendar, as I may see it (services/calendar.ts)
 *
 * Mine alone, shown (as free times) in every pair or the one `relationship_id` names:
 *   POST   /calendar/weekly   { weekdays: [1–7], start, end, time_zone, follows?, relationship_id?, replace_ids? }   replace_ids: mine these take the place of
 *   PATCH  /calendar/weekly/:id · DELETE /calendar/weekly/:id
 *   POST   /calendar/dates    { kind: 'free' | 'busy', date, end_date?, start?, end?, time_zone?, relationship_id? } | { kind, starts_at, ends_at, time_zone }
 *   PATCH  /calendar/dates/:id · DELETE /calendar/dates/:id
 *   PUT    /calendar/home     { time_zone, hours: 'clock' | 'moment' }
 *   POST   /calendar/trips    { time_zone, start_date, end_date?, hours? } · PATCH /calendar/trips/:id · DELETE /calendar/trips/:id
 *   POST   /calendar/arrived  { time_zone, hours?, end_date? }   the answer to "you're in Tokyo now"
 *   (each → the same { me } as GET /calendar)
 *
 * Asking for a lesson time:
 *   POST   /relationships/:relId/lesson-requests  STUDENT { kind: 'book', <start>, duration_minutes?, note?, outside_ok? }
 *                                                       | { kind: 'move', lesson_id, <start>, … } | { kind: 'cancel', lesson_id, note? }
 *   POST   /lesson-requests/:id/accept    { rev }                         whose turn it is
 *   POST   /lesson-requests/:id/decline                                   whose turn it is
 *   POST   /lesson-requests/:id/suggest   { rev, <start>, duration_minutes?, note?, outside_ok? }   whose turn it is
 *   POST   /lesson-requests/:id/withdraw                                  who asked, or made the last proposal
 *
 * Booking, moving and cancelling stay the tutor's, in routes/scheduled-lessons.ts.
 * <start> = starts_at (ISO with Z / offset) | date + time + time_zone. The apps also send `device_zone`,
 * where the device is: saved as the sender's home zone when they have none.
 */
import { Hono, type Context } from 'hono';
import type { Env } from '../types';
import { trackServer } from '../services/analytics/server-events';
import {
  addDays, canonicalZone, dateAt, dateEntrySpan, DAY_MINUTES, DAY_MS, daysBetween, isDateKey, overlappingTrip, parseClock, sameClock, spanAsEntry, tripAt, tripEndsBefore, zoneOn,
  type DateEntry, type HoursMode, type Trip, type WeeklyHours,
} from '@shared/calendar';
import { ASKS_PER_HOUR, CalendarError, checkOutside, isoOf, later, myPairs, pairCalendar, pairFor, refusedBooking, requestView, tellOther, type Pair } from '../services/calendar';
import { resolveLessonMinutes, resolveLessonNote, resolveLessonStart } from '../services/lesson-times';
import { allowHourlyCounter } from '../middleware/cost-guard';
import { getScheduledLesson } from '../db/scheduled-lessons-queries';
import * as q from '../db/calendar-queries';

const calendar = new Hono<{ Bindings: Env }>();
type Ctx = Context<{ Bindings: Env }>;
type Body = Record<string, unknown>;

const MAX = { weekly: 80, dates: 400, trips: 60 } as const;
/** The widest range one calendar request covers. */
const MAX_RANGE_DAYS = 100;
const MAX_AHEAD_DAYS = 400;
/** A trip's last day: a year or two abroad, not year 9999. */
const MAX_TRIP_DAYS = 800;
/** Times further off than this are a mistake, not a page of the calendar. */
const SANE_MS = 20 * 366 * DAY_MS;

export function calendarFail(c: Ctx, error: unknown, fallback: string): Response {
  if (error instanceof CalendarError) return c.json({ error: error.message, ...error.extra }, error.status);
  console.error('[calendar]', error instanceof Error ? error.message : error);
  return c.json({ error: fallback }, 500);
}
/** A handler whose CalendarErrors become their status and message. */
const run = (fallback: string, fn: (c: Ctx, me: string) => Promise<Response>) => async (c: Ctx) => {
  try {
    return await fn(c, c.get('user').id);
  } catch (error) {
    return calendarFail(c, error, fallback);
  }
};
async function bodyOf(c: Ctx): Promise<Body> {
  const b = await c.req.json<Body>().catch(() => null);
  return b && typeof b === 'object' && !Array.isArray(b) ? b : {};
}
const bad = (message: string) => new CalendarError(400, message);
const param = (c: Ctx, name: string) => c.req.param(name) ?? '';

// ---------------------------------------------------------------- reading

async function mine(db: D1Database, me: string, now: number) {
  return q.loadPerson(db, me, addDays(dateAt(now, 'UTC'), -8));
}
async function replyMine(c: Ctx, me: string, status: 200 | 201 = 200): Promise<Response> {
  return c.json({ me: await mine(c.env.DB, me, Date.now()) }, status);
}

calendar.get('/calendar', run('Could not load your calendar', async (c, me) => {
  const now = Date.now();
  const [own, pairs] = await Promise.all([mine(c.env.DB, me, now), myPairs(c.env.DB, me, now)]);
  return c.json({ me: own, pairs, now: isoOf(now) });
}));

calendar.get('/relationships/:relId/calendar', run('Could not load the calendar', async (c, me) => {
  const pair = await pairFor(c.env.DB, param(c, 'relId'), me);
  const now = Date.now();
  const time = (name: string, fallback: number) => {
    const v = c.req.query(name);
    if (!v) return fallback;
    const t = Date.parse(v);
    if (!Number.isFinite(t) || Math.abs(t - now) > SANE_MS) throw bad(`${name} must be an ISO date-time not too far away`);
    return t;
  };
  const from = time('from', now - 8 * DAY_MS);
  const to = time('to', from + 50 * DAY_MS);
  if (to <= from || to - from > MAX_RANGE_DAYS * DAY_MS) throw bad(`Ask for at most ${MAX_RANGE_DAYS} days at once`);
  return c.json(await pairCalendar(c.env.DB, pair, from, to, now));
}));

// ---------------------------------------------------------------- my own entries

function zoneFrom(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  const z = canonicalZone(value);
  if (!z) throw bad(`Unknown time_zone "${String(value).slice(0, 40)}": use a region name like "Europe/London" or "Asia/Shanghai", not an offset.`);
  return z;
}
function clockFrom(value: unknown, name: string): number {
  const m = parseClock(value);
  if (m === null) throw bad(`${name} must be a 24-hour time like 18:30`);
  return m;
}
function dateFrom(value: unknown, name: string): string {
  if (!isDateKey(value)) throw bad(`${name} must be a date like 2027-01-05`);
  return value;
}
/** The pair an entry is for: one I am in, right now. */
async function narrowTo(db: D1Database, me: string, value: unknown): Promise<string | null> {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw bad('relationship_id must be a string');
  return (await pairFor(db, value, me)).rel.id;
}
async function roomFor(db: D1Database, me: string, kind: keyof typeof MAX, adding: number, replacing: string[] = []): Promise<void> {
  if ((await q.countEntries(db, `calendar_${kind}`, me, addDays(dateAt(Date.now(), 'UTC'), -1), replacing)) + adding > MAX[kind]) throw bad('That is more entries than the calendar holds. Remove some old ones first.');
}

/** Clock times of a weekly entry: an end at or before the start is the next morning. */
function weeklyTimes(start: unknown, end: unknown): { start_min: number; end_min: number } {
  const s = clockFrom(start, 'start');
  const e = clockFrom(end, 'end');
  if (s === DAY_MINUTES) throw bad('start must be before 24:00');
  if (s === e) throw bad('start and end are the same time');
  return { start_min: s, end_min: e > s ? e : e + DAY_MINUTES };
}

calendar.post('/calendar/weekly', run('Could not save your free hours', async (c, me) => {
  const b = await bodyOf(c);
  const db = c.env.DB;
  const days = Array.isArray(b.weekdays) ? [...new Set(b.weekdays.map(Number))] : [];
  if (!days.length || days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw bad('weekdays must list days from 1 (Monday) to 7 (Sunday)');
  const times = weeklyTimes(b.start, b.end);
  const zone = zoneFrom(b.time_zone);
  if (!zone) throw bad('Say which time zone these hours are in (time_zone)');
  const relationship_id = await narrowTo(db, me, b.relationship_id);
  const replace = Array.isArray(b.replace_ids) ? b.replace_ids.filter((x): x is string => typeof x === 'string').slice(0, MAX.weekly) : [];
  await roomFor(db, me, 'weekly', days.length, replace);
  const own = await mine(db, me, Date.now());
  // Hours that follow the person are read on their own clock, so they must be given on it.
  const follows = b.follows === undefined ? !own.home_zone || sameClock(own.home_zone, zone, Date.now()) : b.follows === true;
  if (follows && own.home_zone && !sameClock(own.home_zone, zone, Date.now())) {
    throw bad(`Your weekly hours follow your home time zone (${own.home_zone}). Give them in it, or send follows: false to tie them to ${zone}.`);
  }
  await q.insertWeekly(db, me, days.map((weekday) => ({ weekday, ...times, time_zone: zone, follows, relationship_id })), replace);
  await q.firstZone(db, me, zone);
  void trackServer('calendar.free_times', { kind: 'weekly', action: replace.length ? 'change' : 'add', count: days.length, one_pair: !!relationship_id }, { env: c.env, userId: me });
  return replyMine(c, me, 201);
}));

calendar.patch('/calendar/weekly/:id', run('Could not change your free hours', async (c, me) => {
  const b = await bodyOf(c);
  const db = c.env.DB;
  const old = await q.getWeekly(db, me, param(c, 'id'));
  if (!old) throw new CalendarError(404, 'Those hours are not there any more');
  const next: WeeklyHours = { ...old };
  if (b.weekday !== undefined) {
    if (!Number.isInteger(b.weekday) || Number(b.weekday) < 1 || Number(b.weekday) > 7) throw bad('weekday must be 1 (Monday) to 7 (Sunday)');
    next.weekday = Number(b.weekday);
  }
  if (b.start !== undefined || b.end !== undefined) {
    const clock = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
    Object.assign(next, weeklyTimes(b.start ?? clock(old.start_min), b.end ?? clock(old.end_min > DAY_MINUTES ? old.end_min - DAY_MINUTES : old.end_min)));
  }
  if (b.relationship_id !== undefined) next.relationship_id = await narrowTo(db, me, b.relationship_id);
  const zone = zoneFrom(b.time_zone);
  if (b.follows !== undefined || zone) {
    const home = (await mine(db, me, Date.now())).home_zone;
    if (b.follows === true && home && zone && !sameClock(home, zone, Date.now())) {
      throw bad(`Hours that follow you are on your home clock (${home}). Give them in it, or send follows: false to tie them to ${zone}.`);
    }
    next.follows = b.follows === undefined ? !home || sameClock(home, zone!, Date.now()) : b.follows === true;
    next.time_zone = next.follows ? home ?? zone ?? old.time_zone : zone ?? old.time_zone;
  }
  await q.updateWeekly(db, me, next);
  void trackServer('calendar.free_times', { kind: 'weekly', action: 'change', count: 1, one_pair: !!next.relationship_id }, { env: c.env, userId: me });
  return replyMine(c, me);
}));

/** A dated entry from a request, over `old` for a change. */
async function dateEntryFrom(c: Ctx, me: string, b: Body, old: DateEntry | null): Promise<Omit<DateEntry, 'id'>> {
  const db = c.env.DB;
  const now = Date.now();
  const own = await mine(db, me, now);
  const kind = b.kind ?? old?.kind;
  if (kind !== 'free' && kind !== 'busy') throw bad("kind must be 'free' or 'busy'");
  const relationship_id = b.relationship_id !== undefined ? await narrowTo(db, me, b.relationship_id) : old?.relationship_id ?? null;
  const given = zoneFrom(b.time_zone);
  const set_at = isoOf(now);
  let e: Omit<DateEntry, 'id'>;
  if (b.starts_at !== undefined || b.ends_at !== undefined) {
    const iso = (v: unknown) => (typeof v === 'string' && /(Z|[+-]\d{2}:?\d{2})$/i.test(v) ? Date.parse(v) : NaN);
    const span = { start: iso(b.starts_at), end: iso(b.ends_at) };
    if (!Number.isFinite(span.start) || !Number.isFinite(span.end) || span.end <= span.start) throw bad('starts_at and ends_at must be ISO date-times, the end after the start');
    if (Math.abs(span.start - now) > SANE_MS || Math.abs(span.end - now) > SANE_MS) throw bad('That is too far away');
    const zone = given ?? zoneOn(own, dateAt(span.start, own.home_zone ?? 'UTC')) ?? null;
    if (!zone) throw bad('Say which time zone this is in (time_zone)');
    e = { kind, relationship_id, time_zone: zone, set_at, ...spanAsEntry(span, zone), starts_at: isoOf(span.start), ends_at: isoOf(span.end) };
  } else {
    const start_date = b.date !== undefined ? dateFrom(b.date, 'date') : old?.start_date;
    if (!start_date) throw bad('Give a date');
    const wholeDays = b.start === undefined && b.end === undefined ? (old ? old.start_min === null || b.start === null : true) : b.start === null || b.end === null;
    const start_min = wholeDays ? null : b.start !== undefined ? clockFrom(b.start, 'start') : old?.start_min ?? null;
    const end_min = wholeDays ? null : b.end !== undefined ? clockFrom(b.end, 'end') : old?.end_min ?? null;
    if (!wholeDays && (start_min === null || end_min === null || start_min === DAY_MINUTES)) throw bad('Give both start and end, or neither for the whole day');
    const length = old && b.date !== undefined && b.end_date === undefined ? daysBetween(old.start_date, old.end_date) : null;
    let end_date = b.end_date ? dateFrom(b.end_date, 'end_date') : length !== null ? addDays(start_date, length) : old && b.date === undefined ? old.end_date : start_date;
    if (!wholeDays && !b.end_date && end_date === start_date && end_min! <= start_min!) end_date = addDays(end_date, 1);
    if (end_date < start_date) throw bad('end_date is before date');
    const zone = given ?? (old ? old.time_zone : zoneOn(own, start_date));
    if (!zone) throw bad('Say which time zone this is in (time_zone)');
    // Changing only what it is, or for whom, keeps the exact moments.
    const sameTime = [b.date, b.end_date, b.start, b.end, b.time_zone].every((v) => v === undefined);
    e = { kind, relationship_id, start_date, end_date, start_min, end_min, time_zone: zone, set_at, starts_at: (sameTime && old?.starts_at) || null, ends_at: (sameTime && old?.ends_at) || null };
  }
  if (daysBetween(e.start_date, e.end_date) > 180) throw bad('That is longer than half a year');
  const span = dateEntrySpan(own, { id: '', ...e });
  if (!span) throw bad('The end must be after the start');
  if (span.end <= now) throw bad('That time is in the past');
  if (span.start > now + MAX_AHEAD_DAYS * DAY_MS) throw bad('That is more than a year ahead');
  return e;
}

calendar.post('/calendar/dates', run('Could not save that', async (c, me) => {
  const e = await dateEntryFrom(c, me, await bodyOf(c), null);
  await roomFor(c.env.DB, me, 'dates', 1);
  const id = await q.insertDate(c.env.DB, me, e);
  await q.firstZone(c.env.DB, me, e.time_zone);
  void trackServer('calendar.free_times', { kind: e.kind, action: 'add', count: 1, one_pair: !!e.relationship_id }, { env: c.env, userId: me });
  return c.json({ id, me: await mine(c.env.DB, me, Date.now()) }, 201);
}));

calendar.patch('/calendar/dates/:id', run('Could not change that', async (c, me) => {
  const old = await q.getDate(c.env.DB, me, param(c, 'id'));
  if (!old) throw new CalendarError(404, 'That entry is not there any more');
  const e = await dateEntryFrom(c, me, await bodyOf(c), old);
  await q.updateDate(c.env.DB, me, { id: old.id, ...e });
  void trackServer('calendar.free_times', { kind: e.kind, action: 'change', count: 1, one_pair: !!e.relationship_id }, { env: c.env, userId: me });
  return replyMine(c, me);
}));

for (const kind of ['weekly', 'dates'] as const) {
  calendar.delete(`/calendar/${kind}/:id`, run('Could not remove that', async (c, me) => {
    if (!(await q.deleteEntry(c.env.DB, `calendar_${kind}`, me, param(c, 'id')))) throw new CalendarError(404, 'That entry is not there any more');
    void trackServer('calendar.free_times', { kind: kind === 'weekly' ? 'weekly' : 'date', action: 'remove', count: 1 }, { env: c.env, userId: me });
    return replyMine(c, me);
  }));
}

// ---------------------------------------------------------------- where I am

function hoursFrom(value: unknown, fallback: HoursMode): HoursMode {
  if (value === undefined || value === null) return fallback;
  if (value !== 'clock' && value !== 'moment') throw bad("hours must be 'clock' (same clock time there) or 'moment' (same moment as before)");
  return value;
}

/** A trip the person plans; refuses one that shares days with another. */
function tripFrom(b: Body, own: q.PersonRows, old: Trip | null, now: number): Omit<Trip, 'id'> {
  const zone = zoneFrom(b.time_zone) ?? old?.time_zone;
  if (!zone) throw bad('Say where: time_zone');
  const start_date = b.start_date !== undefined ? dateFrom(b.start_date, 'start_date') : old?.start_date ?? dateAt(now, zone);
  const end_date = b.end_date === undefined ? old?.end_date ?? null : b.end_date === null || b.end_date === '' ? null : dateFrom(b.end_date, 'end_date');
  if (end_date && end_date < start_date) throw bad('The last day is before the first');
  const today = dateAt(now, zone);
  if (end_date && end_date < today) throw bad('Those dates are in the past');
  if (end_date && daysBetween(today, end_date) > MAX_TRIP_DAYS) throw bad('That last day is too far away. Leave it out if you don’t know it yet.');
  if (daysBetween(today, start_date) > MAX_AHEAD_DAYS || daysBetween(start_date, today) > MAX_AHEAD_DAYS) throw bad('Those dates are too far away');
  const other = overlappingTrip(own.trips, start_date, end_date, old?.id);
  if (other) throw new CalendarError(409, `You already have a trip on some of those days (${other.time_zone}, ${other.start_date} to ${other.end_date ?? 'no end'}). Change or remove that one first.`, { code: 'trip_overlap', trip_id: other.id });
  return { time_zone: zone, start_date, end_date, hours: hoursFrom(b.hours, old?.hours ?? 'clock') };
}

calendar.put('/calendar/home', run('Could not change your time zone', async (c, me) => {
  const b = await bodyOf(c);
  const db = c.env.DB;
  const zone = zoneFrom(b.time_zone);
  if (!zone) throw bad('Say which time zone (time_zone)');
  const old = (await mine(db, me, Date.now())).home_zone;
  const hours = hoursFrom(b.hours, 'clock');
  await db.batch([
    // Same moment as before: the hours stay in the zone they have been read in until now.
    hours === 'moment' && old && old !== zone ? q.pinWeeklyStatement(db, me, old) : q.moveWeeklyStatement(db, me, zone),
    q.homeStatement(db, me, zone),
  ]);
  void trackServer('calendar.travel', { action: 'home', hours }, { env: c.env, userId: me });
  return replyMine(c, me);
}));

calendar.post('/calendar/trips', run('Could not save the trip', async (c, me) => {
  const db = c.env.DB;
  const now = Date.now();
  const own = await mine(db, me, now);
  if (!own.home_zone) throw bad('Say where home is first (PUT /calendar/home), so the calendar knows where you go back to.');
  const t = tripFrom(await bodyOf(c), own, null, now);
  await roomFor(db, me, 'trips', 1);
  await q.insertTripStatement(db, me, crypto.randomUUID(), t).run();
  void trackServer('calendar.travel', { action: 'plan', hours: t.hours }, { env: c.env, userId: me });
  return replyMine(c, me, 201);
}));

calendar.patch('/calendar/trips/:id', run('Could not change the trip', async (c, me) => {
  const db = c.env.DB;
  const own = await mine(db, me, Date.now());
  const old = own.trips.find((t) => t.id === param(c, 'id'));
  if (!old) throw new CalendarError(404, 'That trip is not there any more');
  const t = tripFrom(await bodyOf(c), own, old, Date.now());
  await q.updateTripStatement(db, me, { id: old.id, ...t }).run();
  void trackServer('calendar.travel', { action: 'change', hours: t.hours }, { env: c.env, userId: me });
  return replyMine(c, me);
}));

calendar.delete('/calendar/trips/:id', run('Could not remove the trip', async (c, me) => {
  if (!(await q.deleteEntry(c.env.DB, 'calendar_trips', me, param(c, 'id')))) throw new CalendarError(404, 'That trip is not there any more');
  void trackServer('calendar.travel', { action: 'remove' }, { env: c.env, userId: me });
  return replyMine(c, me);
}));

/**
 * "I'm in Tokyo now." Ends the trip under way, then: home again → nothing more; the zone of a trip
 * that starts within a week → that trip starts today; anywhere else → a trip from today, to
 * `end_date` or until they say so. The home zone never changes here.
 */
calendar.post('/calendar/arrived', run('Could not save where you are', async (c, me) => {
  const b = await bodyOf(c);
  const db = c.env.DB;
  const now = Date.now();
  const zone = zoneFrom(b.time_zone);
  if (!zone) throw bad('Say where you are (time_zone)');
  const own = await mine(db, me, now);
  if (!own.home_zone) {
    await q.homeStatement(db, me, zone).run();
    void trackServer('calendar.travel', { action: 'home' }, { env: c.env, userId: me });
    return replyMine(c, me);
  }
  const today = dateAt(now, zone);
  const current = tripAt(own.trips, now);
  const athome = sameClock(own.home_zone, zone, now);
  const statements: D1PreparedStatement[] = [];
  let trips = own.trips;
  if (current && (athome || !sameClock(current.time_zone, zone, now))) {
    const end = tripEndsBefore(current, now, athome ? null : today);
    statements.push(end ? q.updateTripStatement(db, me, { ...current, end_date: end }) : q.deleteTripStatement(db, me, current.id));
    trips = trips.flatMap((t) => (t.id !== current.id ? [t] : end ? [{ ...t, end_date: end }] : []));
  }
  if (!athome) {
    const same = trips.find((t) => sameClock(t.time_zone, zone, now) && t.start_date <= addDays(today, 7) && (t.end_date === null || t.end_date >= today));
    if (same) statements.push(q.updateTripStatement(db, me, { id: same.id, ...tripFrom({ start_date: same.start_date < today ? same.start_date : today, end_date: b.end_date || undefined, hours: b.hours }, { ...own, trips }, same, now) }));
    else {
      // The next planned trip ends this one if no end is given.
      const next = trips.filter((t) => t.start_date > today).sort((x, y) => (x.start_date < y.start_date ? -1 : 1))[0];
      const end_date = b.end_date ? dateFrom(b.end_date, 'end_date') : next ? addDays(next.start_date, -1) : null;
      statements.push(q.insertTripStatement(db, me, crypto.randomUUID(), tripFrom({ time_zone: zone, start_date: today, end_date, hours: b.hours }, { ...own, trips }, null, now)));
    }
  }
  if (statements.length) await db.batch(statements);
  void trackServer('calendar.travel', { action: athome ? 'back' : 'arrived', hours: b.hours === 'moment' ? 'moment' : 'clock' }, { env: c.env, userId: me });
  return replyMine(c, me);
}));

// ---------------------------------------------------------------- asking for a lesson time

/** A proposed time: still to come, and not on top of a lesson of my own. */
async function proposedTime(c: Ctx, pair: Pair, b: Body, fallbackMinutes: number, exceptLessonId: string | null) {
  const start = resolveLessonStart(b, Date.now()).getTime();
  const minutes = resolveLessonMinutes(b.duration_minutes, fallbackMinutes);
  if (start <= Date.now()) throw bad('That time is in the past.');
  const span = { start, end: start + minutes * 60_000 };
  const own = await q.bookedLessons(c.env.DB, pair.me, isoOf(span.start), isoOf(span.end));
  if (own.some((l) => l.id !== exceptLessonId)) throw new CalendarError(409, 'You already have a lesson then.', { code: 'taken' });
  await checkOutside(c.env.DB, pair, [span], b.outside_ok, exceptLessonId);
  return { span, starts_at: isoOf(span.start), ends_at: isoOf(span.end), duration_minutes: minutes };
}
const track = (c: Ctx, me: string, kind: q.RequestKind, action: string) => void trackServer('calendar.request', { kind, action }, { env: c.env, userId: me });

calendar.post('/relationships/:relId/lesson-requests', run('Could not send your request', async (c, me) => {
  const db = c.env.DB;
  const pair = await pairFor(db, param(c, 'relId'), me);
  if (pair.my_role !== 'student') throw new CalendarError(403, 'As the tutor you can book, move and cancel lessons yourself');
  const b = await bodyOf(c);
  const kind = b.kind === undefined ? 'book' : b.kind;
  if (kind !== 'book' && kind !== 'move' && kind !== 'cancel') throw bad("kind must be 'book', 'move' or 'cancel'");
  const note = resolveLessonNote(b.note);
  const now = Date.now();
  let lesson = null;
  if (kind !== 'book') {
    lesson = typeof b.lesson_id === 'string' ? await getScheduledLesson(db, b.lesson_id, me) : null;
    if (!lesson || lesson.relationship_id !== pair.rel.id) throw new CalendarError(404, 'Lesson not found');
    if (Date.parse(lesson.ends_at) <= now) throw bad('That lesson is over');
  }
  const t = kind === 'cancel' ? { starts_at: lesson!.starts_at, ends_at: lesson!.ends_at, duration_minutes: lesson!.duration_minutes } : await proposedTime(c, pair, b, lesson?.duration_minutes ?? 60, lesson?.id ?? null);
  if (kind === 'move' && t.starts_at === lesson!.starts_at && t.duration_minutes === lesson!.duration_minutes) throw bad('The lesson is already at that time');
  if (!(await allowHourlyCounter(c.env, `lesson_ask:${pair.rel.id}`, ASKS_PER_HOUR, now))) {
    throw new CalendarError(429, 'That is a lot of requests in one hour. Wait a little, or send a message.', { code: 'rate_limited' });
  }
  const id = await q.insertRequest(
    db,
    { relationship_id: pair.rel.id, kind, lesson_id: lesson?.id ?? null, asked_by: me, awaiting_id: pair.other, starts_at: t.starts_at, ends_at: t.ends_at, duration_minutes: t.duration_minutes, note },
    isoOf(now)
  );
  if (!id) throw new CalendarError(409, kind === 'book' ? 'You have already asked about that time' : 'You have already asked about this lesson', { code: 'already_asked' });
  await q.firstZone(db, me, canonicalZone(b.device_zone));
  track(c, me, kind, 'ask');
  later(c, tellOther(c.env, pair, kind === 'book' ? 'asked' : kind === 'move' ? 'asked_move' : 'asked_cancel', { start: Date.parse(t.starts_at), end: Date.parse(t.ends_at) }, id, kind === 'move' ? { was: { start: Date.parse(lesson!.starts_at), end: Date.parse(lesson!.ends_at) } } : {}));
  return c.json({ request: requestView((await q.getRequest(db, me, id))!, me) }, 201);
}));

/** The request, for one of the two people of its (active) pair. */
async function openRequest(c: Ctx, me: string): Promise<{ req: q.LessonRequestRow; pair: Pair }> {
  const req = await q.getRequest(c.env.DB, me, param(c, 'id'));
  if (!req) throw new CalendarError(404, 'Request not found');
  if (req.status !== 'pending') throw new CalendarError(409, answeredText(req.status), { code: 'answered', status: req.status });
  return { req, pair: await pairFor(c.env.DB, req.relationship_id, me) };
}
const answeredText = (status: q.LessonRequestRow['status']) =>
  ({ accepted: 'That request was already accepted', declined: 'That request was already declined', withdrawn: 'That request was taken back', closed: 'That request is closed: the lesson was changed since', pending: 'It changed in the meantime. Look again.' })[status];
const myTurn = (req: q.LessonRequestRow, me: string) => {
  if (req.awaiting_id !== me) throw new CalendarError(403, 'It is the other person’s turn to answer');
};
const revFrom = (b: Body): number => {
  if (!Number.isInteger(b.rev)) throw bad('Say which proposal you are answering (rev)');
  return Number(b.rev);
};
const spanOfReq = (r: q.LessonRequestRow) => ({ start: Date.parse(r.starts_at), end: Date.parse(r.ends_at) });

calendar.post('/lesson-requests/:id/accept', run('Could not accept', async (c, me) => {
  const { req, pair } = await openRequest(c, me);
  myTurn(req, me);
  const rev = revFrom(await bodyOf(c));
  if (rev !== req.rev) throw new CalendarError(409, 'The suggested time has changed. Look again before you accept.', { code: 'changed' });
  const nowIso = isoOf(Date.now());
  if (!(await q.acceptRequest(c.env.DB, req, me, pair, rev, nowIso))) {
    const now = await q.getRequest(c.env.DB, me, req.id);
    if (!now) throw new CalendarError(404, 'Request not found');
    if (now.status !== 'pending' || now.rev !== rev) throw new CalendarError(409, answeredText(now.status), { code: 'answered', status: now.status });
    if (now.kind !== 'book' && !now.lesson_starts_at) throw new CalendarError(409, 'That lesson is not there any more', { code: 'answered' });
    if (now.starts_at <= nowIso) throw new CalendarError(409, 'That time has passed', { code: 'past' });
    throw await refusedBooking(c.env.DB, pair, [spanOfReq(req)], req.lesson_id);
  }
  // Whatever else was open about the same lesson or the same time is answered too.
  await q.closeRequestsFor(c.env.DB, pair.rel.id, req.kind === 'book' ? req : { lessonId: req.lesson_id! }, nowIso);
  track(c, me, req.kind, 'accept');
  later(c, tellOther(c.env, pair, req.kind === 'cancel' ? 'accepted_cancel' : 'accepted', spanOfReq(req), req.id));
  return c.json({ request: requestView((await q.getRequest(c.env.DB, me, req.id))!, me) });
}));

calendar.post('/lesson-requests/:id/suggest', run('Could not send your suggestion', async (c, me) => {
  const { req, pair } = await openRequest(c, me);
  myTurn(req, me);
  if (req.kind === 'cancel') throw bad('This asks to cancel a lesson: answer yes or no');
  const b = await bodyOf(c);
  const rev = revFrom(b);
  const t = await proposedTime(c, pair, b, req.duration_minutes, req.lesson_id);
  const note = b.note === undefined ? req.note : resolveLessonNote(b.note);
  if (t.starts_at === req.starts_at && t.duration_minutes === req.duration_minutes) throw bad('That is the time they asked for: accept it instead');
  if (!(await q.suggestTime(c.env.DB, req.id, me, pair.other, rev, { ...t, note }, isoOf(Date.now())))) throw new CalendarError(409, 'It changed in the meantime. Look again.', { code: 'changed' });
  track(c, me, req.kind, 'suggest');
  later(c, tellOther(c.env, pair, 'suggested', t.span, req.id));
  return c.json({ request: requestView((await q.getRequest(c.env.DB, me, req.id))!, me) });
}));

for (const [action, status] of [['decline', 'declined'], ['withdraw', 'withdrawn']] as const) {
  calendar.post(`/lesson-requests/:id/${action}`, run('Could not save your answer', async (c, me) => {
    const { req, pair } = await openRequest(c, me);
    if (action === 'decline') myTurn(req, me);
    else if (req.asked_by !== me && req.proposed_by !== me) throw new CalendarError(403, 'This isn’t yours to take back: decline it instead');
    if (!(await q.endRequest(c.env.DB, req.id, me, status, isoOf(Date.now())))) throw new CalendarError(409, 'It changed in the meantime. Look again.', { code: 'changed' });
    track(c, me, req.kind, action);
    later(c, tellOther(c.env, pair, status, spanOfReq(req), req.id));
    return c.json({ request: requestView((await q.getRequest(c.env.DB, me, req.id))!, me) });
  }));
}

export default calendar;
