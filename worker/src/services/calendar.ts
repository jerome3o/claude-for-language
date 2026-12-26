/**
 * The shared calendar of a tutor-student pair (docs/CALENDAR.md): what each of the two may see,
 * and the checks around booking. The time rules are shared/calendar; the SQL is
 * db/calendar-queries.ts.
 *
 * WHAT THE OTHER PERSON GETS is built here and nowhere else (`theirSide`): when they are free for
 * this pair, and the zone they are in on those dates. Never their entries, and never that a time
 * is taken by someone else: it is simply not free.
 */
import type { Context } from 'hono';
import type { Env, TutorRelationship } from '../types';
import { CLAUDE_AI_USER_ID } from '../types';
import {
  addDays, coversSpan, dateAt, DAY_MS, freeSpans, hasSaidWhen, intersectSpans, overlapsSpan, twoTimes, zoneAt, zoneSpans, zoneTime,
  type CalendarPerson, type Span,
} from '@shared/calendar';
import { getMyRole, getOtherUserId, verifyRelationshipAccess } from './relationships';
import { bookedLessons, loadPerson, loadWhereabouts, openRequests, type BookedRow, type LessonRequestRow, type PersonRows } from '../db/calendar-queries';
import { listRelationshipScheduledLessons } from '../db/scheduled-lessons-queries';
import { pushToUsers } from './push';
import { pushToDevices } from './push/devices';
import { allowHourlyCounter } from '../middleware/cost-guard';

export class CalendarError extends Error {
  constructor(
    public status: 400 | 403 | 404 | 409 | 429,
    message: string,
    public extra: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

export const isoOf = (ms: number): string => new Date(ms).toISOString();
const displayName = (name: string | null, email: string | null): string => name?.trim() || email?.split('@')[0] || 'Someone';

export interface Pair {
  rel: TutorRelationship;
  me: string;
  other: string;
  my_role: 'tutor' | 'student';
  tutor_id: string;
  student_id: string;
}
/** The pair, for one of its two people while it is active. Everything about a pair starts here. */
export async function pairFor(db: D1Database, relId: string, me: string): Promise<Pair> {
  let rel: TutorRelationship;
  try {
    rel = await verifyRelationshipAccess(db, relId, me);
  } catch {
    throw new CalendarError(404, 'Relationship not found or not active');
  }
  const other = getOtherUserId(rel, me);
  if (other === CLAUDE_AI_USER_ID) throw new CalendarError(404, 'There is no calendar with Claude');
  const my_role = getMyRole(rel, me) === 'tutor' ? 'tutor' : 'student';
  return { rel, me, other, my_role, tutor_id: my_role === 'tutor' ? me : other, student_id: my_role === 'tutor' ? other : me };
}

// ---------------------------------------------------------------- one person, for a pair

export interface PersonTimes {
  person: PersonRows;
  /** Lessons with anyone. */
  booked: BookedRow[];
  said: boolean;
  free: Span[];
}
const spanOf = (l: { starts_at: string; ends_at: string }): Span => ({ start: Date.parse(l.starts_at), end: Date.parse(l.ends_at) });

/** `exceptLessonId`: a lesson being moved doesn't stand in its own way. */
export async function personTimes(db: D1Database, userId: string, relId: string, from: number, to: number, exceptLessonId: string | null = null): Promise<PersonTimes> {
  const now = Date.now();
  const [person, all] = await Promise.all([loadPerson(db, userId, addDays(dateAt(Math.min(from, now), 'UTC'), -2)), bookedLessons(db, userId, isoOf(from), isoOf(to))]);
  const booked = all.filter((l) => l.id !== exceptLessonId);
  return { person, booked, said: hasSaidWhen(person, relId, addDays(dateAt(now, 'UTC'), -1)), free: freeSpans(person, relId, from, to, booked.map(spanOf)) };
}

const isoSpans = (spans: readonly Span[]) => spans.map((s) => ({ start: isoOf(s.start), end: isoOf(s.end) }));

async function userCard(db: D1Database, id: string): Promise<{ id: string; name: string; picture_url: string | null }> {
  const u = await db.prepare('SELECT name, email, picture_url FROM users WHERE id = ?').bind(id).first<{ name: string | null; email: string | null; picture_url: string | null }>();
  return { id, name: displayName(u?.name ?? null, u?.email ?? null), picture_url: u?.picture_url ?? null };
}

/** Everything one person may know about the other's time. */
async function theirSide(db: D1Database, id: string, t: PersonTimes, from: number, to: number) {
  return { ...(await userCard(db, id)), said: t.said, zones: zonesOf(t.person, from, to), free: isoSpans(t.free) };
}
/**
 * How far a pair's calendar goes, whatever is asked for: the last five weeks (`include_past` lists 30
 * days of lessons) and as far ahead as a lesson can be. Where someone was and when they were free
 * before that is nobody else's business.
 */
export const VIEW_BACK_MS = 35 * DAY_MS;
export const VIEW_AHEAD_MS = 401 * DAY_MS;
/** As far ahead as a lesson can be: every lesson needs its local time. */
const zonesOf = (p: CalendarPerson, from: number, to: number) => zoneSpans(p, from, Math.max(to, Date.now() + VIEW_AHEAD_MS)).map((z) => ({ start: isoOf(z.start), end: isoOf(z.end), zone: z.zone }));

/** A request as one side sees it. */
export function requestView(r: LessonRequestRow, me: string) {
  return {
    id: r.id,
    relationship_id: r.relationship_id,
    kind: r.kind,
    lesson_id: r.lesson_id,
    lesson_starts_at: r.lesson_starts_at,
    lesson_ends_at: r.lesson_ends_at,
    starts_at: r.starts_at,
    ends_at: r.ends_at,
    duration_minutes: r.duration_minutes,
    note: r.note,
    rev: r.rev,
    status: r.status,
    asked_by_me: r.asked_by === me,
    proposed_by_me: r.proposed_by === me,
    awaiting_me: r.awaiting_id === me,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export async function pairCalendar(db: D1Database, pair: Pair, askedFrom: number, askedTo: number, now: number) {
  const { me, other, rel } = pair;
  const within = (t: number) => Math.min(Math.max(t, now - VIEW_BACK_MS), now + VIEW_AHEAD_MS);
  const from = within(askedFrom);
  // A range wholly outside leaves an instant of nothing, so the page can still say where everyone is.
  const to = Math.max(within(askedTo), from + 1);
  const [mine, theirs, lessons, requests] = await Promise.all([
    personTimes(db, me, rel.id, from, to),
    personTimes(db, other, rel.id, from, to),
    listRelationshipScheduledLessons(db, rel.id, me, isoOf(from), 500),
    openRequests(db, me, isoOf(now), rel.id),
  ]);
  return {
    relationship_id: rel.id,
    my_role: pair.my_role,
    now: isoOf(now),
    from: isoOf(from),
    to: isoOf(to),
    me: { ...(await userCard(db, me)), said: mine.said, zones: zonesOf(mine.person, from, to), free: isoSpans(mine.free) },
    them: await theirSide(db, other, theirs, from, to),
    both: isoSpans(intersectSpans(mine.free, theirs.free)),
    lessons: lessons.filter((l) => l.starts_at < isoOf(to)),
    // My own lessons with other people, for me only.
    my_other_lessons: mine.booked
      .filter((l) => l.relationship_id !== rel.id)
      .map((l) => ({ starts_at: l.starts_at, ends_at: l.ends_at, relationship_id: l.relationship_id, name: displayName(l.other_name, l.other_email) })),
    requests: requests.map((r) => requestView(r, me)),
  };
}

export interface CalendarPairSummary {
  relationship_id: string;
  my_role: 'tutor' | 'student';
  other_user_id: string;
  name: string;
  picture_url: string | null;
  zone: string | null;
  awaiting_me: number;
  next_lesson_at: string | null;
}
/** My pairs (not Claude), those with something to answer first, then by next lesson. */
export async function myPairs(db: D1Database, me: string, now: number): Promise<CalendarPairSummary[]> {
  const [rels, open, booked] = await Promise.all([
    db
      .prepare(
        `SELECT r.*, u.name AS u_name, u.email AS u_email, u.picture_url AS u_picture FROM tutor_relationships r
         JOIN users u ON u.id = CASE WHEN r.requester_id = ?1 THEN r.recipient_id ELSE r.requester_id END
         WHERE (r.requester_id = ?1 OR r.recipient_id = ?1) AND r.status = 'active' AND u.id != ?2`
      )
      .bind(me, CLAUDE_AI_USER_ID)
      .all<TutorRelationship & { u_name: string | null; u_email: string | null; u_picture: string | null }>(),
    openRequests(db, me, isoOf(now)),
    bookedLessons(db, me, isoOf(now), isoOf(now + 400 * DAY_MS)),
  ]);
  const people = rels.results ?? [];
  const where = await loadWhereabouts(db, people.map((r) => getOtherUserId(r, me)), addDays(dateAt(now, 'UTC'), -2));
  const out = people.map((r): CalendarPairSummary => {
    const other = getOtherUserId(r, me);
    const there = where.get(other);
    return {
      relationship_id: r.id,
      my_role: getMyRole(r, me) === 'tutor' ? 'tutor' : 'student',
      other_user_id: other,
      name: displayName(r.u_name, r.u_email),
      picture_url: r.u_picture,
      zone: there ? zoneAt(there, now) : null,
      awaiting_me: open.filter((q) => q.relationship_id === r.id && q.awaiting_id === me).length,
      next_lesson_at: booked.find((l) => l.relationship_id === r.id)?.starts_at ?? null,
    };
  });
  return out.sort((a, b) => b.awaiting_me - a.awaiting_me || (a.next_lesson_at ?? '9').localeCompare(b.next_lesson_at ?? '9') || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------- before a time is booked or asked for

/**
 * Whose free times these stretches fall outside of. For the other person a time taken by someone
 * else counts exactly like any other time they aren't free, and says nothing more.
 */
export async function outsideWhose(db: D1Database, pair: Pair, spans: readonly Span[], exceptLessonId: string | null = null): Promise<('me' | 'them')[]> {
  const from = Math.min(...spans.map((s) => s.start)) - DAY_MS;
  const to = Math.max(...spans.map((s) => s.end)) + DAY_MS;
  const outside = async (id: string) => {
    const t = await personTimes(db, id, pair.rel.id, from, to, exceptLessonId);
    return spans.some((s) => (t.said ? !coversSpan(t.free, s.start, s.end) : overlapsSpan(t.booked.map(spanOf), s.start, s.end)));
  };
  const [me, them] = await Promise.all([outside(pair.me), outside(pair.other)]);
  return [...(me ? (['me'] as const) : []), ...(them ? (['them'] as const) : [])];
}

/** Throws the 409 the apps turn into a warning, unless the person has already said "even so". */
export async function checkOutside(db: D1Database, pair: Pair, spans: readonly Span[], outsideOk: unknown, exceptLessonId: string | null = null): Promise<void> {
  if (outsideOk === true) return;
  const who = await outsideWhose(db, pair, spans, exceptLessonId);
  if (!who.length) return;
  const name = (await userCard(db, pair.other)).name;
  const what = who.length === 2 ? `it is outside your free times and ${name}’s` : who[0] === 'me' ? 'it is outside your own free times' : `${name} isn’t free then`;
  throw new CalendarError(409, `${spans.length > 1 ? 'For at least one of these lessons, ' : ''}${what}. Send outside_ok to go ahead anyway.`.replace(/^i/, 'I'), { code: 'outside_free_times', outside: who });
}

/** Why a booking was refused, without saying more than the person may know. */
export async function refusedBooking(db: D1Database, pair: Pair, spans: readonly Span[], exceptLessonId: string | null = null): Promise<CalendarError> {
  await pairFor(db, pair.rel.id, pair.me);
  const from = isoOf(Math.min(...spans.map((s) => s.start)));
  const to = isoOf(Math.max(...spans.map((s) => s.end)));
  const mine = (await bookedLessons(db, pair.me, from, to)).filter((l) => l.id !== exceptLessonId && spans.some((s) => overlapsSpan([spanOf(l)], s.start, s.end)));
  return new CalendarError(409, mine.length ? 'You already have a lesson then. Nothing was booked.' : 'That time is taken. Nothing was booked.', { code: 'taken' });
}

// ---------------------------------------------------------------- telling the other person

export type LessonNews = 'asked' | 'asked_move' | 'asked_cancel' | 'suggested' | 'accepted' | 'accepted_cancel' | 'declined' | 'withdrawn' | 'booked' | 'moved' | 'cancelled';
/** At most this many new requests an hour in one pair, and pushes an hour to one person in it. */
export const ASKS_PER_HOUR = 20;
export const PUSHES_PER_HOUR = 30;

const NEWS: Record<LessonNews, (name: string) => string> = {
  asked: (n) => `${n} asks for a lesson`,
  asked_move: (n) => `${n} asks to move a lesson`,
  asked_cancel: (n) => `${n} asks to cancel a lesson`,
  suggested: (n) => `${n} suggests another time`,
  accepted: (n) => `${n} said yes`,
  accepted_cancel: (n) => `${n} agreed to cancel the lesson`,
  declined: (n) => `${n} can’t make it`,
  withdrawn: (n) => `${n} took the request back`,
  booked: (n) => `${n} booked a lesson`,
  moved: (n) => `${n} moved a lesson`,
  cancelled: (n) => `${n} cancelled a lesson`,
};

const ABOUT_LESSON: readonly LessonNews[] = ['booked', 'moved', 'cancelled'];

/**
 * The push: who, what, and the time on the RECIPIENT's clock where they'll be then, with the zone
 * named. Requests of one pair share one notification, so the newest replaces the last; a booked
 * lesson has its own. Over the hour's limit it stays silent: the calendar has it. Never throws.
 */
export async function tellOther(env: Env, pair: Pair, news: LessonNews, span: Span, subjectId: string, more: { count?: number; was?: Span } = {}): Promise<void> {
  try {
    if (!(await allowHourlyCounter(env, `lesson_push:${pair.rel.id}:${pair.other}`, PUSHES_PER_HOUR, Date.now()))) return;
    const about = ABOUT_LESSON.includes(news) ? subjectId : pair.rel.id;
    const [from, person] = await Promise.all([userCard(env.DB, pair.me), loadPerson(env.DB, pair.other, addDays(dateAt(Date.now(), 'UTC'), -2))]);
    const zone = zoneAt(person, span.start);
    const first = from.name.split(/\s+/)[0];
    const when = zone ? `${twoTimes(span.start, span.end, zone, null, '', Date.now()).mine} ${zoneTime(zone)}` : null;
    const was = zone && more.was ? ` (it was ${twoTimes(more.was.start, more.was.end, zone, null, '', Date.now()).mine})` : '';
    const body = when ? `${when}${was}${more.count && more.count > 1 ? `, and the ${more.count - 1} weeks after` : ''}` : 'Open the calendar to see when';
    const data = { type: 'lesson_calendar', title: NEWS[news](first), body, url: `/calendar/${pair.rel.id}`, tag: `lesson-time-${about}`, relationship_id: pair.rel.id };
    await Promise.allSettled([
      pushToUsers(env, [pair.other], data, { ttl: 86400, urgency: 'high', topic: `les${about.replace(/[^A-Za-z0-9]/g, '').slice(0, 28)}` }),
      pushToDevices(env, [pair.other], { ...data, recipient_id: pair.other }, { collapseKey: data.tag, ttlSeconds: 86400 }),
    ]);
  } catch (err) {
    console.error('[calendar] push failed:', err instanceof Error ? err.message : err);
  }
}

/** Work that may finish after the reply (the push). */
export function later(c: Context<{ Bindings: Env }>, work: Promise<unknown>): void {
  try {
    c.executionCtx.waitUntil(work);
  } catch {
    // No execution context (tests): it just runs.
  }
}
