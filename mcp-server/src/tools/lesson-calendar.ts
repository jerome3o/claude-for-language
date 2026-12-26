/**
 * The shared calendar of a tutor and a student (docs/CALENDAR.md), for either one's Claude: what
 * that person can do in the app, with the same permissions, because every tool calls the main API
 * as the signed-in user (worker routes/calendar.ts and routes/scheduled-lessons.ts).
 *
 *   reading     get_lesson_calendar, find_lesson_times, list_scheduled_lessons (list_my_scheduled_lessons: its old name for learners)
 *   my own      set_weekly_free_hours, set_free_date, remove_free_time, plan_travel, remove_travel, set_time_zone
 *   the tutor   schedule_lesson, update_scheduled_lesson, cancel_scheduled_lesson
 *   the student request_lesson_time
 *   either      answer_lesson_request
 *
 * What reaches the other person (a booking, a request, an answer: they get a notification) needs
 * `confirm: true`, the "create, then send" rule of docs/MCP.md. My own free times don't: they only
 * show in the calendar. Every time in a reply is said in both people's local time, so a wrong
 * guess at a zone is there to see.
 */
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { errorResult, guard, jsonResult } from './context.js';
import { ApiError, type ApiClient } from '../api.js';
import { nameMatches } from './homework-send.js';
import {
  addDays, aheadText, canonicalZone, dateAt, dateText, edgeAt, fullTime, inNight, isDateKey, lessonSlots, sameClock, tripText, wallAt, weekdayName, weeklyText, zoneInSpans, zoneTime, clockText, subtractSpans,
  type DateEntry, type Trip, type WeeklyHours, type ZoneSpan,
} from '../../../shared/calendar';

// ---------------------------------------------------------------- what the API answers

interface IsoSpan { start: string; end: string }
interface PersonSide { id: string; name: string; said: boolean; zones: (IsoSpan & { zone: string | null })[]; free: IsoSpan[] }
export interface LessonRow {
  id: string;
  relationship_id: string;
  starts_at: string;
  ends_at: string;
  duration_minutes: number;
  note: string | null;
  series_id: string | null;
  my_role: 'tutor' | 'student';
  other_user_name: string | null;
}
interface RequestRow {
  id: string;
  relationship_id: string;
  kind: 'book' | 'move' | 'cancel';
  lesson_id: string | null;
  lesson_starts_at: string | null;
  lesson_ends_at: string | null;
  starts_at: string;
  ends_at: string;
  duration_minutes: number;
  note: string | null;
  rev: number;
  status: string;
  asked_by_me: boolean;
  proposed_by_me: boolean;
  awaiting_me: boolean;
}
interface PairView {
  relationship_id: string;
  my_role: 'tutor' | 'student';
  now: string;
  me: PersonSide;
  them: PersonSide;
  both: IsoSpan[];
  lessons: LessonRow[];
  my_other_lessons: { starts_at: string; ends_at: string; name: string }[];
  requests: RequestRow[];
}
interface Own { home_zone: string | null; trips: Trip[]; weekly: WeeklyHours[]; dates: DateEntry[] }
interface PairRow { relationship_id: string; my_role: 'tutor' | 'student'; name: string; zone: string | null; awaiting_me: number; next_lesson_at: string | null }
interface MyCalendar { me: Own; pairs: PairRow[]; now: string }

// ---------------------------------------------------------------- parameters

const RELATIONSHIP = z.string().optional().describe('Whose calendar: the relationship_id from get_lesson_calendar (or list_students / my_tutors).');
const WITH_NAME = z.string().optional().describe('Or the other person\'s name as the user said it. Checked against relationship_id when both are given. May be left out when the user has only one tutor or student.');
const ONLY_WITH = z.string().optional().describe('Show this only to one tutor / student (their relationship_id). Leave out: it counts for everyone the user has lessons with.');
const ZONE = 'IANA region name such as "Europe/London" or "Asia/Shanghai", never an offset or abbreviation.';
const START = {
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Local date YYYY-MM-DD (with time and time_zone).'),
  time: z.string().regex(/^\d{1,2}:\d{2}$/).optional().describe('Local 24-hour time HH:MM (with date and time_zone).'),
  time_zone: z.string().optional().describe(`The zone date + time are in: ${ZONE} When the user says "7 pm" they mean where they are; get_lesson_calendar says where that is. Ask if unsure. With repeat_weekly_count it keeps the clock time through daylight-saving changes.`),
  starts_at: z.string().optional().describe('Instead of date + time: ISO 8601 with Z or an offset.'),
};
const DURATION = z.number().int().min(5).max(240).optional().describe('Length in minutes (5–240). Default 60, or the lesson\'s own length when moving.');
const NOTE = z.string().max(500).optional().describe('A short note both can read.');
const OUTSIDE_OK = z.boolean().optional().describe('Only after a first try was refused as outside free times AND the user, told that, said to go ahead anyway.');
const HOURS = z.enum(['same_clock_time', 'same_moment']).optional().describe('What the weekly free hours do there. same_clock_time (default): 18:00 stays 18:00 on the local clock. same_moment: they stay when they were, so the local clock time changes. Ask the user if they haven\'t said.');

export const CONFIRM_REACHES = z
  .literal(true)
  .describe('Required, must be true: the other person is notified. Set it ONLY after the user explicitly asked, in this conversation, for exactly this ("book Sam for Tuesday 7 pm", "tell her yes"). If they only asked what is possible, answer that and ask first.');
const NEEDS_CONFIRM = 'Nothing was done. This reaches the other person and needs confirm: true, which you may set only after the user explicitly asked for exactly this in this conversation. Tell them what you would do, with both local times, and ask.';
const REACHES = 'REACHES THE OTHER PERSON (they get a notification): needs confirm: true, set only when the user explicitly asked for exactly this.';

type StartArgs = { date?: string; time?: string; time_zone?: string; starts_at?: string };
const startBody = (a: StartArgs): Record<string, unknown> => ({
  ...(a.starts_at ? { starts_at: a.starts_at } : {}),
  ...(a.date ? { date: a.date } : {}),
  ...(a.time ? { time: a.time } : {}),
  ...(a.time_zone ? { time_zone: a.time_zone } : {}),
});

// ---------------------------------------------------------------- saying times

const ms = (iso: string) => Date.parse(iso);
const zonesOf = (p: PersonSide): ZoneSpan[] => p.zones.map((s) => ({ start: ms(s.start), end: ms(s.end), zone: s.zone }));

/** One stretch of time for a model: UTC and both local times, with what is easy to miss said in words. */
export function bothTimes(view: Pick<PairView, 'me' | 'them'>, startIso: string, endIso: string, givenZone?: string | null) {
  const [start, end] = [ms(startIso), ms(endIso)];
  const mine = zoneInSpans(zonesOf(view.me), start) ?? givenZone ?? null;
  const theirs = zoneInSpans(zonesOf(view.them), start);
  const watch: string[] = [];
  if (theirs && inNight(start, end, theirs)) watch.push(`that is in ${view.them.name}'s night`);
  if (mine && inNight(start, end, mine)) watch.push("that is in the user's night");
  if (mine && theirs && dateAt(start, mine) !== dateAt(start, theirs)) watch.push(`it is ${dateText(dateAt(start, theirs))} for ${view.them.name}`);
  return {
    starts_at: startIso,
    ends_at: endIso,
    for_user: mine ? fullTime(start, end, mine) : 'unknown: the user has no time zone in the calendar (set_time_zone)',
    [`for_${view.them.name.split(/\s+/)[0]}`]: theirs ? fullTime(start, end, theirs) : 'unknown: they have not said where they are',
    ...(givenZone && mine && !sameClock(givenZone, mine, start) ? { as_given: fullTime(start, end, givenZone) } : {}),
    ...(watch.length ? { watch_out: watch.join('; ') } : {}),
  };
}

/** After something was done, a calendar that can't be read must not look as if it failed: then UTC, and why. */
const timesOr = (view: PairView | null, startIso: string, endIso: string, zone?: string | null) =>
  view
    ? bothTimes(view, startIso, endIso, zone)
    : { starts_at: startIso, ends_at: endIso, ...(zone ? { as_given: fullTime(ms(startIso), ms(endIso), zone) } : {}), local_times: 'The calendar could not be read just now; get_lesson_calendar has both local times.' };

const lessonOut = (view: PairView | null, l: LessonRow, zone?: string | null) => ({ lesson_id: l.id, ...timesOr(view, l.starts_at, l.ends_at, zone), minutes: l.duration_minutes, ...(l.note ? { note: l.note } : {}), ...(l.series_id ? { series_id: l.series_id } : {}) });

function requestOut(view: PairView | null, r: RequestRow, name = view?.them.name ?? 'the other person') {
  const what = { book: 'a lesson at this time', move: 'to move a lesson to this time', cancel: 'to cancel this lesson' }[r.kind];
  return {
    request_id: r.id,
    rev: r.rev,
    asks: `${r.asked_by_me ? 'The user' : name} asked for ${what}${r.rev > 1 ? `; ${r.proposed_by_me ? 'the user' : name} then suggested this time instead` : ''}`,
    whose_turn: r.awaiting_me ? 'the user (answer_lesson_request: accept, decline or suggest)' : `${name} (the user can withdraw)`,
    ...timesOr(view, r.starts_at, r.ends_at),
    ...(r.kind === 'move' && r.lesson_starts_at ? { lesson_is_now: timesOr(view, r.lesson_starts_at, r.lesson_ends_at ?? r.lesson_starts_at) } : {}),
    ...(r.note ? { note: r.note } : {}),
  };
}

function ownOut(own: Own, now: number) {
  const zone = own.home_zone;
  const today = dateAt(now, zone ?? 'UTC');
  return {
    home_time_zone: zone ?? 'not set yet (set_time_zone)',
    weekly_free_hours: own.weekly.map((w) => ({
      entry_id: w.id,
      when: `${weekdayName(w.weekday, true)}s ${weeklyText(w)}`,
      on_which_clock: w.follows ? 'the user\'s own, wherever they are that day' : `always ${zoneTime(w.time_zone)}`,
      ...(w.relationship_id ? { only_with: w.relationship_id } : {}),
    })),
    dates: own.dates.map((d) => ({
      entry_id: d.id,
      kind: d.kind === 'free' ? 'free' : 'not free',
      when:
        d.start_min === null || d.end_min === null
          ? `${dateText(d.start_date)}${d.end_date !== d.start_date ? ` to ${dateText(d.end_date)}` : ''}, all day`
          : `${dateText(d.start_date)} ${clockText(d.start_min)} to ${d.end_date !== d.start_date ? `${dateText(d.end_date)} ` : ''}${d.end_min === 1440 ? '24:00' : clockText(d.end_min)} ${zoneTime(d.time_zone)}`,
      ...(d.relationship_id ? { only_with: d.relationship_id } : {}),
    })),
    travel: own.trips.map((t) => ({
      trip_id: t.id,
      where: t.time_zone,
      when: tripText(t.start_date, t.end_date, today),
      start_date: t.start_date,
      end_date: t.end_date,
      weekly_hours: t.hours === 'clock' ? 'same_clock_time' : 'same_moment',
    })),
  };
}

// ---------------------------------------------------------------- finding the pair

async function resolvePair(api: ApiClient, relationshipId?: string, name?: string, opts: { role?: 'tutor' | 'student'; mustName?: boolean } = {}): Promise<{ pair: PairRow; mine: MyCalendar }> {
  const mine = await api.get<MyCalendar>('/api/calendar');
  const wanted = name?.trim();
  const say = mine.pairs.map((p) => `${p.name} (${p.my_role === 'tutor' ? 'student' : 'tutor'}, relationship_id ${p.relationship_id})`).join(', ') || 'nobody';
  if (relationshipId) {
    const pair = mine.pairs.find((p) => p.relationship_id === relationshipId);
    if (!pair) throw new Error(`No active tutor or student with relationship_id ${relationshipId}. The user has: ${say}. Nothing was done.`);
    if (wanted && !nameMatches(wanted, pair.name, null)) throw new Error(`relationship_id ${relationshipId} is ${pair.name}, not "${wanted}". Nothing was done; ask who they meant.`);
    return { pair, mine };
  }
  const pool = mine.pairs.filter((p) => !opts.role || p.my_role === opts.role);
  if (!wanted && opts.mustName) throw new Error(`Name the student: relationship_id or student_name. The user has: ${say}. Nothing was done.`);
  const hits = wanted ? pool.filter((p) => nameMatches(wanted, p.name, null)) : pool;
  if (hits.length === 1) return { pair: hits[0], mine };
  if (!hits.length) throw new Error(`${wanted ? `Nobody matches "${wanted}"` : 'Nobody to share a calendar with'}. The user has: ${say}. Nothing was done.`);
  throw new Error(`${wanted ? `Several people match "${wanted}"` : 'Say with whom'}: pass relationship_id. The user has: ${say}. Nothing was done.`);
}

const pairView = (api: ApiClient, relId: string, from: number, to: number) =>
  api.get<PairView>(`/api/relationships/${encodeURIComponent(relId)}/calendar?from=${encodeURIComponent(new Date(from).toISOString())}&to=${encodeURIComponent(new Date(to).toISOString())}`);
const HOUR = 3_600_000;
/** The pair's view around some lessons, for saying their times in both zones. */
const viewAround = (api: ApiClient, relId: string, lessons: { starts_at: string; ends_at: string }[]) => {
  const from = Math.min(...lessons.map((l) => ms(l.starts_at))) - HOUR;
  // A long series is wider than one view may be; the zones in it always reach a year ahead.
  return pairView(api, relId, from, Math.min(Math.max(...lessons.map((l) => ms(l.ends_at))) + HOUR, from + 99 * 24 * HOUR));
};

/** The same once something has been done: null rather than an error. */
const viewAfter = (api: ApiClient, relId: string, lessons: { starts_at: string; ends_at: string }[]): Promise<PairView | null> => viewAround(api, relId, lessons).catch(() => null);

/** A booking / request refused as outside free times: say so with both local times, and how to go on. */
async function orOutside<T>(api: ApiClient, relId: string, args: StartArgs, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const code = err instanceof ApiError && err.body && typeof err.body === 'object' ? (err.body as { code?: unknown }).code : null;
    if (code !== 'outside_free_times') throw err;
    let when = '';
    const zone = canonicalZone(args.time_zone);
    const at = args.starts_at && /(Z|[+-]\d{2}:?\d{2})$/i.test(args.starts_at) ? ms(args.starts_at) : args.date && args.time && zone ? edgeAt(args.date, Number(args.time.split(':')[0]) * 60 + Number(args.time.split(':')[1]), zone) : NaN;
    if (Number.isFinite(at)) {
      const iso = new Date(at).toISOString();
      const v = await viewAround(api, relId, [{ starts_at: iso, ends_at: iso }]).catch(() => null);
      const theirs = v && zoneInSpans(zonesOf(v.them), at);
      const mine = v && (zoneInSpans(zonesOf(v.me), at) ?? zone);
      if (v && mine) when = ` It would start ${startText(at, mine)}${theirs ? `, ${startText(at, theirs)} for ${v.them.name}` : ''}.`;
    }
    throw new Error(`Nothing was done: ${(err as Error).message.replace(/ Send outside_ok.*$/, '')}${when} Tell the user. If they still want it, call again with outside_ok: true; or use find_lesson_times for times that suit both.`);
  }
}
const startText = (at: number, zone: string) => `${dateText(dateAt(at, zone))} ${clockText(wallAt(at, zone).minutes)} ${zoneTime(zone)}`;

// ---------------------------------------------------------------- the tools

export function registerLessonCalendarTools(ctx: ToolContext): void {
  const { server, api } = ctx;

  server.tool(
    'get_lesson_calendar',
    'The calendar the user shares with a tutor or student: when each is free, when BOTH are, booked lessons, requests waiting for an answer, trips and time zones, each time in both people\'s local time. Also the ids the other calendar tools need. The other person\'s times are only ever "free" or not: never why. Without a person and with several tutors / students it returns the user\'s own entries and the list of people. Start here for anything about lesson times.',
    {
      relationship_id: RELATIONSHIP,
      with_name: WITH_NAME,
      from_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('First day, YYYY-MM-DD. Default today.'),
      days: z.number().int().min(1).max(60).optional().describe('How many days. Default 14.'),
    },
    async ({ relationship_id, with_name, from_date, days }) =>
      guard(async () => {
        if (!relationship_id && !with_name) {
          const all = await api.get<MyCalendar>('/api/calendar');
          if (all.pairs.length !== 1) {
            return jsonResult({
              people: all.pairs.map((p) => ({ name: p.name, they_are: p.my_role === 'tutor' ? 'the user\'s student' : 'the user\'s tutor', relationship_id: p.relationship_id, time_zone_now: p.zone, requests_waiting_for_user: p.awaiting_me, next_lesson: p.next_lesson_at })),
              user: ownOut(all.me, ms(all.now)),
              next: 'Pass relationship_id or with_name for the times shared with one of them.',
            });
          }
        }
        const { pair, mine } = await resolvePair(api, relationship_id, with_name);
        const now = ms(mine.now);
        const [from, to] = range(mine.me.home_zone ?? 'UTC', now, from_date, days ?? 14);
        const v = await pairView(api, pair.relationship_id, from, to);
        const zone = zoneInSpans(zonesOf(v.me), now);
        const theirs = zoneInSpans(zonesOf(v.them), now);
        const list = (spans: IsoSpan[]) => spans.filter((s) => ms(s.end) > now).slice(0, 80).map((s) => bothTimes(v, s.start, s.end));
        return jsonResult({
          with: v.them.name,
          relationship_id: v.relationship_id,
          user_is: v.my_role === 'tutor' ? 'the tutor (books, moves and cancels: schedule_lesson …)' : 'the student (asks: request_lesson_time)',
          time_zones: { user_now: zone, them_now: theirs, ...(zone && theirs ? { they_are: aheadText(zone, theirs, now) } : {}) },
          both_free: list(v.both),
          they_are_free: v.them.said ? list(v.them.free) : `${v.them.name} has not said when they are free`,
          user_is_free: v.me.said ? list(v.me.free) : 'The user has not said when they are free (set_weekly_free_hours, set_free_date)',
          lessons: v.lessons.map((l) => lessonOut(v, l)),
          requests: v.requests.map((r) => requestOut(v, r)),
          user_lessons_with_others: v.my_other_lessons.map((l) => ({ with: l.name, ...bothTimes({ me: v.me, them: { ...v.them, zones: [] } }, l.starts_at, l.ends_at) })).map(({ starts_at, ends_at, for_user, with: who }) => ({ with: who, starts_at, ends_at, for_user })),
          user: ownOut(mine.me, now),
        });
      })
  );

  server.tool(
    'find_lesson_times',
    'Times a lesson would suit both people: inside the free times of both, on the half hours, each in both local times, without the times already asked about. Leaves out anyone\'s night (23:00–07:00) unless asked. Books nothing.',
    {
      relationship_id: RELATIONSHIP,
      with_name: WITH_NAME,
      duration_minutes: DURATION,
      from_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('First day, YYYY-MM-DD. Default today.'),
      days: z.number().int().min(1).max(60).optional().describe('How many days. Default 14.'),
      include_night: z.boolean().optional(),
    },
    async ({ relationship_id, with_name, duration_minutes, from_date, days, include_night }) =>
      guard(async () => {
        const { pair, mine } = await resolvePair(api, relationship_id, with_name);
        const now = ms(mine.now);
        const [from, to] = range(mine.me.home_zone ?? 'UTC', now, from_date, days ?? 14);
        const v = await pairView(api, pair.relationship_id, from, to);
        const theirs = zonesOf(v.them);
        const slots = lessonSlots(subtractSpans(v.both.map((s) => ({ start: ms(s.start), end: ms(s.end) })), v.requests.filter((r) => r.kind !== 'cancel').map((r) => ({ start: ms(r.starts_at), end: ms(r.ends_at) }))), duration_minutes ?? 60, zoneInSpans(zonesOf(v.me), now) ?? 'UTC', (t) => zoneInSpans(theirs, t), now).filter((s) => include_night || !s.night);
        const missing = [...(v.me.said ? [] : ['the user']), ...(v.them.said ? [] : [v.them.name])];
        return jsonResult({
          with: v.them.name,
          relationship_id: v.relationship_id,
          minutes: duration_minutes ?? 60,
          count: slots.length,
          times: slots.slice(0, 40).map((s) => bothTimes(v, new Date(s.start).toISOString(), new Date(s.end).toISOString())),
          ...(missing.length ? { why_so_few: `${missing.join(' and ')} ${missing.length > 1 ? 'have' : 'has'} not said when they are free.` } : {}),
          next: v.my_role === 'tutor' ? 'schedule_lesson books one, once the user has chosen.' : 'request_lesson_time asks for one, once the user has chosen.',
        });
      })
  );

  const IN_ZONE = z.string().optional().describe(`Also say the times in this zone: ${ZONE} The user's and the other person's local times come anyway.`);
  const PAST = z.boolean().optional().describe('Also lessons that ended in the last 30 days.');
  const lessonList = async (all: LessonRow[], timeZone?: string) => {
    const views = new Map<string, PairView | null>();
    for (const id of new Set(all.map((l) => l.relationship_id))) views.set(id, await viewAfter(api, id, all.filter((l) => l.relationship_id === id)));
    const zone = canonicalZone(timeZone);
    return jsonResult({
      count: all.length,
      lessons: all.map((l) => ({ with: l.other_user_name, user_is: l.my_role, relationship_id: l.relationship_id, ...lessonOut(views.get(l.relationship_id) ?? null, l, zone) })),
    });
  };
  const booked = async (past?: boolean) => (await api.get<{ lessons: LessonRow[] }>(`/api/scheduled-lessons${past ? '?include_past=1' : ''}`)).lessons;

  server.tool(
    'list_scheduled_lessons',
    'Booked lesson times, earliest first, as tutor or as student: all of the user\'s, or with one person. Each in both local times, with lesson_id. Not list_my_lessons, which lists past video calls. include_past adds the last 30 days.',
    { relationship_id: RELATIONSHIP, with_name: WITH_NAME, time_zone: IN_ZONE, include_past: PAST },
    async ({ relationship_id, with_name, time_zone, include_past }) =>
      guard(async () => {
        const only = relationship_id || with_name ? (await resolvePair(api, relationship_id, with_name)).pair.relationship_id : null;
        return lessonList((await booked(include_past)).filter((l) => !only || l.relationship_id === only), time_zone);
      })
  );

  // Its old name for learners: setups that call it keep working.
  server.tool(
    'list_my_scheduled_lessons',
    'The booked lesson times the user has as a STUDENT, earliest first, each in both local times. The same as list_scheduled_lessons, which also covers lessons they teach. include_past adds the last 30 days.',
    { time_zone: IN_ZONE, include_past: PAST },
    async ({ time_zone, include_past }) => guard(async () => lessonList((await booked(include_past)).filter((l) => l.my_role === 'student'), time_zone))
  );

  // ---- my own free times and where I am

  const mineResult = async (what: string, own?: Own) => {
    const me = own ?? (await api.get<MyCalendar>('/api/calendar').catch(() => null))?.me;
    return jsonResult({ done: what, nobody_was_notified: true, ...(me ? { user: ownOut(me, Date.now()) } : {}) });
  };

  server.tool(
    'set_weekly_free_hours',
    'Say when the user is free for lessons every week ("Tuesdays and Thursdays 18:00–21:00"), or change one entry (entry_id from get_lesson_calendar). It shows as free time in every calendar they share, or one (only_with). The hours are clock times that follow the user: when they travel they are read on the clock where they are, unless a trip says otherwise; daylight saving never shifts them. Hours given in a zone that is not the user\'s home zone are tied to that zone. An end before the start is the next morning. Nobody is notified.',
    {
      entry_id: z.string().optional().describe('Change this entry instead of adding.'),
      weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional().describe('1 = Monday … 7 = Sunday. One entry per day. For a change: one day.'),
      start: z.string().regex(/^\d{1,2}:\d{2}$/).optional().describe('24-hour clock, HH:MM.'),
      end: z.string().regex(/^\d{1,2}:\d{2}$/).optional().describe('24-hour clock; 24:00 is midnight.'),
      time_zone: z.string().optional().describe(`The zone the hours are said in: ${ZONE} Needed when adding.`),
      only_with: ONLY_WITH,
    },
    async ({ entry_id, weekdays, start, end, time_zone, only_with }) =>
      guard(async () => {
        const body = { ...(start ? { start } : {}), ...(end ? { end } : {}), ...(time_zone ? { time_zone } : {}), ...(only_with !== undefined ? { relationship_id: only_with || null } : {}) };
        if (entry_id) {
          if (weekdays && weekdays.length > 1) throw new Error('One entry is one weekday. Change it to one day, and add the others.');
          const r = await api.patch<{ me: Own }>(`/api/calendar/weekly/${encodeURIComponent(entry_id)}`, { ...body, ...(weekdays ? { weekday: weekdays[0] } : {}) });
          return mineResult('Changed those weekly hours.', r.me);
        }
        if (!weekdays || !start || !end || !time_zone) throw new Error('Give weekdays, start, end and time_zone.');
        const r = await api.post<{ me: Own }>('/api/calendar/weekly', { ...body, weekdays });
        return mineResult(`Free every ${weekdays.map((d) => weekdayName(d, true)).join(', ')} ${start}–${end} (${time_zone}).`, r.me);
      })
  );

  server.tool(
    'set_free_date',
    'One-off: extra free time, or NOT free, on a date ("free Saturday 10–12", "not free 3–10 January"), or change such an entry (entry_id). Without times it is the whole day(s). Where two entries overlap, the one said last counts, and both count over the weekly hours. Nobody is notified.',
    {
      entry_id: z.string().optional().describe('Change this entry instead of adding.'),
      kind: z.enum(['free', 'not_free']).optional().describe('Needed when adding.'),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('First day, YYYY-MM-DD.'),
      end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Last day, for more than one.'),
      start: z.string().regex(/^\d{1,2}:\d{2}$/).optional().describe('24-hour HH:MM; with end.'),
      end: z.string().regex(/^\d{1,2}:\d{2}$/).optional(),
      time_zone: z.string().optional().describe(`The zone the times are in: ${ZONE} Default: where the user will be on that date.`),
      only_with: ONLY_WITH,
    },
    async ({ entry_id, kind, date, end_date, start, end, time_zone, only_with }) =>
      guard(async () => {
        const body = {
          ...(kind ? { kind: kind === 'free' ? 'free' : 'busy' } : {}), ...(date ? { date } : {}), ...(end_date ? { end_date } : {}), ...(start ? { start } : {}), ...(end ? { end } : {}),
          ...(time_zone ? { time_zone } : {}), ...(only_with !== undefined ? { relationship_id: only_with || null } : {}),
        };
        const r = entry_id ? await api.patch<{ me: Own }>(`/api/calendar/dates/${encodeURIComponent(entry_id)}`, body) : await api.post<{ me: Own }>('/api/calendar/dates', body);
        return mineResult(entry_id ? 'Changed that entry.' : 'Saved.', r.me);
      })
  );

  server.tool(
    'remove_free_time',
    'Remove entries the user made: weekly hours or dated ones, by entry_id from get_lesson_calendar. To be away one week only, use set_free_date with not_free instead. Booked lessons stay. Nobody is notified.',
    { entry_ids: z.array(z.string()).min(1).max(30) },
    async ({ entry_ids }) =>
      guard(async () => {
        const own = (await api.get<MyCalendar>('/api/calendar')).me;
        const unknown = entry_ids.filter((id) => ![...own.weekly, ...own.dates].some((e) => e.id === id));
        if (unknown.length) throw new Error(`Not among the user's entries: ${unknown.join(', ')}. Nothing was removed; see get_lesson_calendar.`);
        for (const id of entry_ids) await api.delete(`/api/calendar/${own.weekly.some((w) => w.id === id) ? 'weekly' : 'dates'}/${encodeURIComponent(id)}`);
        return mineResult(`Removed ${entry_ids.length}.`);
      })
  );

  server.tool(
    'plan_travel',
    'The user will be in another time zone on some dates ("in Tokyo 3–10 January"), or change such a trip (trip_id). Their weekly free hours are then right for those weeks, and the other person sees the right local time. Booked lessons never move. Trips can\'t overlap. For being somewhere from now on use set_time_zone. Nobody is notified.',
    {
      trip_id: z.string().optional().describe('Change this trip instead of adding.'),
      time_zone: z.string().optional().describe(`Where: ${ZONE} Needed when adding.`),
      start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('First day there. Needed when adding.'),
      end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Last day there. Leave out if they don\'t know.'),
      weekly_hours: HOURS,
    },
    async ({ trip_id, time_zone, start_date, end_date, weekly_hours }) =>
      guard(async () => {
        if (!trip_id && (!time_zone || !start_date)) throw new Error('Give time_zone and start_date.');
        const body = { ...(time_zone ? { time_zone } : {}), ...(start_date ? { start_date } : {}), ...(end_date ? { end_date } : {}), ...(weekly_hours ? { hours: hoursMode(weekly_hours) } : {}) };
        const r = trip_id ? await api.patch<{ me: Own }>(`/api/calendar/trips/${encodeURIComponent(trip_id)}`, body) : await api.post<{ me: Own }>('/api/calendar/trips', body);
        return mineResult(trip_id ? 'Changed the trip.' : 'Planned the trip.', r.me);
      })
  );

  server.tool('remove_travel', 'Remove a trip (trip_id from get_lesson_calendar): the user is at home on those dates. Nobody is notified.', { trip_id: z.string() }, async ({ trip_id }) =>
    guard(async () => mineResult('Removed the trip.', (await api.delete<{ me: Own }>(`/api/calendar/trips/${encodeURIComponent(trip_id)}`)).me))
  );

  server.tool(
    'set_time_zone',
    'Where the user is. as: "here_now": they are in this zone today, until until_date or until they say otherwise; being in the home zone again ends the trip. as: "home": they live there now (their profile\'s time zone). Ask which when it isn\'t clear. weekly_hours says what their weekly free hours do. Booked lessons never move. Nobody is notified.',
    {
      time_zone: z.string().describe(ZONE),
      as: z.enum(['here_now', 'home']),
      until_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('here_now only: the last day there, if known.'),
      weekly_hours: HOURS,
    },
    async ({ time_zone, as, until_date, weekly_hours }) =>
      guard(async () => {
        const hours = weekly_hours ? { hours: hoursMode(weekly_hours) } : {};
        const r = as === 'home' ? await api.put<{ me: Own }>('/api/calendar/home', { time_zone, ...hours }) : await api.post<{ me: Own }>('/api/calendar/arrived', { time_zone, ...hours, ...(until_date ? { end_date: until_date } : {}) });
        return mineResult(as === 'home' ? `Home is ${time_zone} now.` : `The user is in ${time_zone} now.`, r.me);
      })
  );

  // ---- the tutor

  server.tool(
    'schedule_lesson',
    `TUTOR: book a lesson with one of the tutor's students, or several weekly ones. Both then see it, and a "Lesson with <name> now · Join" banner from 10 minutes before. ${REACHES} Name the student. Refused when either of them already has a lesson then, and, unless outside_ok, when it is outside the free times they have shared. A series is booked whole or not at all.`,
    {
      relationship_id: RELATIONSHIP,
      student_name: z.string().optional().describe('The student\'s name as the tutor said it ("Sam"); checked against relationship_id when both are given.'),
      ...START,
      duration_minutes: DURATION,
      repeat_weekly_count: z.number().int().min(1).max(26).optional().describe('1 (default) = just this lesson; N = also the next N − 1 weeks at the same local time.'),
      note: NOTE,
      outside_ok: OUTSIDE_OK,
      confirm: CONFIRM_REACHES,
    },
    async ({ relationship_id, student_name, duration_minutes, repeat_weekly_count, note, outside_ok, confirm, ...start }) =>
      guard(async () => {
        if (confirm !== true) return errorResult(NEEDS_CONFIRM);
        const { pair } = await resolvePair(api, relationship_id, student_name, { role: 'tutor', mustName: true });
        const r = await orOutside(api, pair.relationship_id, start, () =>
          api.post<{ lessons: LessonRow[] }>(`/api/relationships/${encodeURIComponent(pair.relationship_id)}/scheduled-lessons`, {
            ...startBody(start), ...(duration_minutes !== undefined ? { duration_minutes } : {}), ...(repeat_weekly_count !== undefined ? { repeat_weekly_count } : {}), ...(note !== undefined ? { note } : {}), ...(outside_ok ? { outside_ok } : {}),
          })
        );
        const v = await viewAfter(api, pair.relationship_id, r.lessons);
        return jsonResult({ done: `BOOKED with ${pair.name}, who has been notified.`, count: r.lessons.length, lessons: r.lessons.map((l) => lessonOut(v, l, canonicalZone(start.time_zone))) });
      })
  );

  server.tool(
    'update_scheduled_lesson',
    `TUTOR: move a booked lesson, or change its length or note; leave out what stays. ${REACHES} Same refusals as schedule_lesson. A student asks with request_lesson_time instead.`,
    { lesson_id: z.string().describe('From get_lesson_calendar / list_scheduled_lessons.'), ...START, duration_minutes: DURATION, note: z.string().max(500).optional().describe('New note; "" clears it.'), outside_ok: OUTSIDE_OK, confirm: CONFIRM_REACHES },
    async ({ lesson_id, duration_minutes, note, outside_ok, confirm, ...start }) =>
      guard(async () => {
        if (confirm !== true) return errorResult(NEEDS_CONFIRM);
        const change = { ...startBody(start), ...(duration_minutes !== undefined ? { duration_minutes } : {}), ...(note !== undefined ? { note } : {}) };
        if (!Object.keys(change).some((k) => k !== 'time_zone')) throw new Error('Nothing to change: give a new start, duration_minutes or note.');
        const old = await myLesson(api, lesson_id);
        const { lesson } = await orOutside(api, old.relationship_id, start, () => api.patch<{ lesson: LessonRow }>(`/api/scheduled-lessons/${encodeURIComponent(lesson_id)}`, { ...change, ...(outside_ok ? { outside_ok } : {}) }));
        const v = await viewAfter(api, lesson.relationship_id, [lesson, old]);
        const name = v?.them.name ?? old.other_user_name ?? 'The student';
        const moved = lesson.starts_at !== old.starts_at || lesson.duration_minutes !== old.duration_minutes;
        return jsonResult({ done: moved ? `MOVED; ${name} has been notified.` : 'Changed the note.', lesson: lessonOut(v, lesson, canonicalZone(start.time_zone)), ...(moved ? { it_was: timesOr(v, old.starts_at, old.ends_at) } : {}) });
      })
  );

  server.tool(
    'cancel_scheduled_lesson',
    `TUTOR: cancel one booked lesson. ${REACHES} Other weeks of a series stay: cancel each one meant. A student asks with request_lesson_time instead.`,
    { lesson_id: z.string().describe('From get_lesson_calendar / list_scheduled_lessons.'), confirm: CONFIRM_REACHES },
    async ({ lesson_id, confirm }) =>
      guard(async () => {
        if (confirm !== true) return errorResult(NEEDS_CONFIRM);
        const old = await myLesson(api, lesson_id);
        await api.delete(`/api/scheduled-lessons/${encodeURIComponent(lesson_id)}`);
        const v = await viewAfter(api, old.relationship_id, [old]);
        return jsonResult({ done: `CANCELLED; ${v?.them.name ?? old.other_user_name ?? 'the student'} has been notified.`, it_was: lessonOut(v, old) });
      })
  );

  // ---- the student, and answers

  server.tool(
    'request_lesson_time',
    `STUDENT: ask the tutor for a lesson at a time (what: new), or to move or cancel a booked one (lesson_id). Nothing is booked or changed until the tutor says yes. ${REACHES} Outside the shared free times it is refused unless outside_ok. The tutor books directly with schedule_lesson instead.`,
    {
      relationship_id: RELATIONSHIP,
      with_name: WITH_NAME,
      what: z.enum(['new', 'move', 'cancel']),
      lesson_id: z.string().optional().describe('For move and cancel.'),
      ...START,
      duration_minutes: DURATION,
      note: NOTE,
      outside_ok: OUTSIDE_OK,
      confirm: CONFIRM_REACHES,
    },
    async ({ relationship_id, with_name, what, lesson_id, duration_minutes, note, outside_ok, confirm, ...start }) =>
      guard(async () => {
        if (confirm !== true) return errorResult(NEEDS_CONFIRM);
        if (what !== 'new' && !lesson_id) throw new Error('Which lesson? Give lesson_id.');
        const relId = relationship_id || with_name || what === 'new' ? (await resolvePair(api, relationship_id, with_name, { role: 'student' })).pair.relationship_id : (await myLesson(api, lesson_id!)).relationship_id;
        const { request } = await orOutside(api, relId, start, () =>
          api.post<{ request: RequestRow }>(`/api/relationships/${encodeURIComponent(relId)}/lesson-requests`, {
            kind: what === 'new' ? 'book' : what, ...(lesson_id ? { lesson_id } : {}), ...(what === 'cancel' ? {} : startBody(start)), ...(duration_minutes !== undefined ? { duration_minutes } : {}), ...(note !== undefined ? { note } : {}), ...(outside_ok ? { outside_ok } : {}),
          })
        );
        const v = await viewAfter(api, relId, [request]);
        return jsonResult({ done: `ASKED ${v?.them.name ?? 'the tutor'}, who has been notified. Nothing is booked or changed until they answer.`, request: requestOut(v, request) });
      })
  );

  server.tool(
    'answer_lesson_request',
    `Answer a request from get_lesson_calendar. accept: the lesson is booked, moved or cancelled. decline. suggest: another time (it is then the other person's turn). withdraw: take back what the user asked or suggested. Accept, decline and suggest only when it is the user's turn. ${REACHES}`,
    {
      request_id: z.string(),
      answer: z.enum(['accept', 'decline', 'suggest', 'withdraw']),
      rev: z.number().int().optional().describe('For accept and suggest: the request\'s rev as you last showed it to the user, so a time that has changed since is not accepted unseen.'),
      ...START,
      duration_minutes: DURATION,
      note: NOTE,
      outside_ok: OUTSIDE_OK,
      confirm: CONFIRM_REACHES,
    },
    async ({ request_id, answer, rev, duration_minutes, note, outside_ok, confirm, ...start }) =>
      guard(async () => {
        if (confirm !== true) return errorResult(NEEDS_CONFIRM);
        const path = `/api/lesson-requests/${encodeURIComponent(request_id)}/${answer}`;
        if ((answer === 'accept' || answer === 'suggest') && rev === undefined) throw new Error('Give rev, from get_lesson_calendar. Nothing was done.');
        const { request } = await (answer === 'suggest'
          ? (async () => {
              // For the warning's local times the pair is needed; the request names it.
              const relId = (await findRequest(api, request_id)).relationship_id;
              return orOutside(api, relId, start, () => api.post<{ request: RequestRow }>(path, { rev, ...startBody(start), ...(duration_minutes !== undefined ? { duration_minutes } : {}), ...(note !== undefined ? { note } : {}), ...(outside_ok ? { outside_ok } : {}) }));
            })()
          : api.post<{ request: RequestRow }>(path, answer === 'accept' ? { rev } : {}));
        const v = await viewAfter(api, request.relationship_id, [request]);
        const name = v?.them.name ?? 'the other person';
        const done = {
          accept: request.kind === 'cancel' ? 'ACCEPTED: the lesson is cancelled.' : request.kind === 'move' ? 'ACCEPTED: the lesson is moved.' : 'ACCEPTED: the lesson is booked.',
          decline: 'DECLINED. Nothing was booked or changed.',
          suggest: `SUGGESTED another time; it is ${name}'s turn.`,
          withdraw: 'WITHDRAWN. Nothing was booked or changed.',
        }[answer];
        return jsonResult({ done: `${done} ${name[0].toUpperCase()}${name.slice(1)} has been notified.`, time: timesOr(v, request.starts_at, request.ends_at, canonicalZone(start.time_zone)), ...(answer === 'suggest' ? { request: requestOut(v, request) } : {}) });
      })
  );
}

const hoursMode = (h: 'same_clock_time' | 'same_moment') => (h === 'same_clock_time' ? 'clock' : 'moment');

/** [from, to) for whole days on the user's calendar. */
function range(zone: string, now: number, fromDate: string | undefined, days: number): [number, number] {
  if (fromDate && !isDateKey(fromDate)) throw new Error(`${fromDate} is not a date.`);
  const first = fromDate ?? dateAt(now, zone);
  return [edgeAt(first, 0, zone), edgeAt(addDays(first, days), 0, zone)];
}
async function myLesson(api: ApiClient, id: string): Promise<LessonRow> {
  const l = (await api.get<{ lessons: LessonRow[] }>('/api/scheduled-lessons?include_past=1')).lessons.find((x) => x.id === id);
  if (!l) throw new Error(`No lesson ${id} among the user's lessons: see list_scheduled_lessons. Nothing was done.`);
  return l;
}
async function findRequest(api: ApiClient, id: string): Promise<RequestRow> {
  for (const p of (await api.get<MyCalendar>('/api/calendar')).pairs) {
    const now = Date.now();
    const r = (await pairView(api, p.relationship_id, now, now + HOUR)).requests.find((x) => x.id === id);
    if (r) return r;
  }
  throw new Error('That request is not open any more. Nothing was done.');
}
