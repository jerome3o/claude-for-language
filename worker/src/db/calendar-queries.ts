/**
 * All SQL for the shared calendar (migration 0202, routes/calendar.ts, docs/CALENDAR.md), and the
 * atomic side of booking: a lesson is only ever written by a statement that itself checks, in the
 * same write, that neither of the two has another lesson then and that they are still connected.
 */
import { canonicalZone, type DateEntry, type Trip, type WeeklyHours } from '@shared/calendar';
import type { NewScheduledLesson } from './scheduled-lessons-queries';

type WeeklyRow = Omit<WeeklyHours, 'follows'> & { follows: number };
const WEEKLY = 'id, weekday, start_min, end_min, time_zone, follows, relationship_id';
const DATES = 'id, kind, start_date, end_date, start_min, end_min, time_zone, relationship_id, set_at, starts_at, ends_at';
const ACTIVE = `(relationship_id IS NULL OR relationship_id IN (SELECT id FROM tutor_relationships WHERE status = 'active'))`;
const TRIPS = 'id, time_zone, start_date, end_date, hours';

/** The profile's zone as the phones can read it (java.time minds the spelling). */
const homeOf = (zone: string | null | undefined): string | null => (zone ? canonicalZone(zone) ?? zone : null);
const toWeekly = (r: WeeklyRow): WeeklyHours => ({ ...r, follows: !!r.follows });

export interface PersonRows {
  home_zone: string | null;
  trips: Trip[];
  weekly: WeeklyHours[];
  dates: DateEntry[];
}

/** A person's own entries; dated ones only from `sinceDate` on. Entries narrowed to a pair that ended are left out. */
export async function loadPerson(db: D1Database, userId: string, sinceDate: string): Promise<PersonRows> {
  const [user, trips, weekly, dates] = await db.batch([
    db.prepare('SELECT time_zone FROM users WHERE id = ?').bind(userId),
    db.prepare(`SELECT ${TRIPS} FROM calendar_trips WHERE user_id = ? AND (end_date IS NULL OR end_date >= ?) ORDER BY start_date, id`).bind(userId, sinceDate),
    db.prepare(`SELECT ${WEEKLY} FROM calendar_weekly WHERE user_id = ? AND ${ACTIVE} ORDER BY weekday, start_min, id`).bind(userId),
    db.prepare(`SELECT ${DATES} FROM calendar_dates WHERE user_id = ? AND end_date >= ? AND ${ACTIVE} ORDER BY start_date, start_min, id`).bind(userId, sinceDate),
  ]);
  return {
    home_zone: homeOf((user.results as { time_zone: string | null }[])[0]?.time_zone),
    trips: trips.results as Trip[],
    weekly: (weekly.results as WeeklyRow[]).map(toWeekly),
    dates: dates.results as DateEntry[],
  };
}

/** Only where several people are (home zone and trips), in two queries however many they are. */
export async function loadWhereabouts(db: D1Database, userIds: string[], sinceDate: string): Promise<Map<string, Pick<PersonRows, 'home_zone' | 'trips'>>> {
  const ids = JSON.stringify(userIds);
  const [users, trips] = await db.batch([
    db.prepare('SELECT id, time_zone FROM users WHERE id IN (SELECT value FROM json_each(?))').bind(ids),
    db.prepare(`SELECT user_id, ${TRIPS} FROM calendar_trips WHERE user_id IN (SELECT value FROM json_each(?)) AND (end_date IS NULL OR end_date >= ?)`).bind(ids, sinceDate),
  ]);
  const out = new Map<string, { home_zone: string | null; trips: Trip[] }>();
  for (const u of users.results as { id: string; time_zone: string | null }[]) out.set(u.id, { home_zone: homeOf(u.time_zone), trips: [] });
  for (const { user_id, ...t } of trips.results as (Trip & { user_id: string })[]) out.get(user_id)?.trips.push(t);
  return out;
}

export interface BookedRow {
  id: string;
  relationship_id: string;
  starts_at: string;
  ends_at: string;
  other_name: string | null;
  other_email: string | null;
}
/** A person's lessons (either side, active pairs) touching [from, to). */
export async function bookedLessons(db: D1Database, userId: string, from: string, to: string): Promise<BookedRow[]> {
  const res = await db
    .prepare(
      `SELECT s.id, s.relationship_id, s.starts_at, s.ends_at, u.name AS other_name, u.email AS other_email
       FROM scheduled_lessons s
       JOIN tutor_relationships r ON r.id = s.relationship_id AND r.status = 'active'
       LEFT JOIN users u ON u.id = CASE WHEN s.tutor_id = ?1 THEN s.student_id ELSE s.tutor_id END
       WHERE (s.tutor_id = ?1 OR s.student_id = ?1) AND s.ends_at > ?2 AND s.starts_at < ?3
       ORDER BY s.starts_at, s.id LIMIT 500`
    )
    .bind(userId, from, to)
    .all<BookedRow>();
  return res.results ?? [];
}

// ---------------------------------------------------------------- own entries

/** `replace`: entries of mine these take the place of, in the same transaction. */
export async function insertWeekly(db: D1Database, userId: string, rows: Omit<WeeklyHours, 'id'>[], replace: string[] = []): Promise<void> {
  await db.batch([
    ...replace.map((id) => db.prepare('DELETE FROM calendar_weekly WHERE id = ? AND user_id = ?').bind(id, userId)),
    ...rows.map((r) =>
      db
        .prepare(
          `INSERT INTO calendar_weekly (id, user_id, relationship_id, weekday, start_min, end_min, time_zone, follows)
           SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 WHERE NOT EXISTS (
             SELECT 1 FROM calendar_weekly WHERE user_id = ?2 AND relationship_id IS ?3 AND weekday = ?4 AND start_min = ?5 AND end_min = ?6
               AND follows = ?8 AND (?8 = 1 OR time_zone = ?7))`
        )
        .bind(crypto.randomUUID(), userId, r.relationship_id, r.weekday, r.start_min, r.end_min, r.time_zone, r.follows ? 1 : 0)
    ),
  ]);
}
export async function updateWeekly(db: D1Database, userId: string, r: WeeklyHours): Promise<void> {
  await db
    .prepare('UPDATE calendar_weekly SET relationship_id = ?, weekday = ?, start_min = ?, end_min = ?, time_zone = ?, follows = ? WHERE id = ? AND user_id = ?')
    .bind(r.relationship_id, r.weekday, r.start_min, r.end_min, r.time_zone, r.follows ? 1 : 0, r.id, userId)
    .run();
}
export async function getWeekly(db: D1Database, userId: string, id: string): Promise<WeeklyHours | null> {
  const r = await db.prepare(`SELECT ${WEEKLY} FROM calendar_weekly WHERE id = ? AND user_id = ?`).bind(id, userId).first<WeeklyRow>();
  return r ? toWeekly(r) : null;
}

export async function insertDate(db: D1Database, userId: string, e: Omit<DateEntry, 'id'>): Promise<string> {
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO calendar_dates (id, user_id, relationship_id, kind, start_date, end_date, start_min, end_min, time_zone, set_at, starts_at, ends_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, userId, e.relationship_id, e.kind, e.start_date, e.end_date, e.start_min, e.end_min, e.time_zone, e.set_at, e.starts_at ?? null, e.ends_at ?? null)
    .run();
  return id;
}
export async function updateDate(db: D1Database, userId: string, e: DateEntry): Promise<void> {
  await db
    .prepare('UPDATE calendar_dates SET relationship_id = ?, kind = ?, start_date = ?, end_date = ?, start_min = ?, end_min = ?, time_zone = ?, set_at = ?, starts_at = ?, ends_at = ? WHERE id = ? AND user_id = ?')
    .bind(e.relationship_id, e.kind, e.start_date, e.end_date, e.start_min, e.end_min, e.time_zone, e.set_at, e.starts_at ?? null, e.ends_at ?? null, e.id, userId)
    .run();
}
export const getDate = (db: D1Database, userId: string, id: string): Promise<DateEntry | null> =>
  db.prepare(`SELECT ${DATES} FROM calendar_dates WHERE id = ? AND user_id = ?`).bind(id, userId).first<DateEntry>();

export async function deleteEntry(db: D1Database, table: 'calendar_weekly' | 'calendar_dates' | 'calendar_trips', userId: string, id: string): Promise<boolean> {
  const r = await db.prepare(`DELETE FROM ${table} WHERE id = ? AND user_id = ?`).bind(id, userId).run();
  return (r.meta?.changes ?? 0) > 0;
}
/** The entries that still count: not over by `today`, not for a pair that has ended (nobody could see or remove those). `except`: about to be replaced. */
export async function countEntries(db: D1Database, table: 'calendar_weekly' | 'calendar_dates' | 'calendar_trips', userId: string, today: string, except: string[] = []): Promise<number> {
  const current = table === 'calendar_weekly' ? ACTIVE : table === 'calendar_dates' ? `end_date >= ?2 AND ${ACTIVE}` : '(end_date IS NULL OR end_date >= ?2)';
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?1 AND ?2 IS NOT NULL AND ${current} AND id NOT IN (SELECT value FROM json_each(?3))`)
    .bind(userId, today, JSON.stringify(except))
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

// ---------------------------------------------------------------- where they are

export const homeStatement = (db: D1Database, userId: string, zone: string): D1PreparedStatement => db.prepare('UPDATE users SET time_zone = ? WHERE id = ?').bind(zone, userId);
/**
 * The first time someone says when they are free, or their app sends the zone of the device in hand,
 * that says where they are: saved as home when there is none yet, so the other person sees their
 * local time. Never changes one, and never taken from the zone a lesson time was given in: a Claude
 * may well have booked in the other person's.
 */
export async function firstZone(db: D1Database, userId: string, zone: string | null): Promise<void> {
  if (zone) await db.prepare('UPDATE users SET time_zone = ? WHERE id = ? AND time_zone IS NULL').bind(zone, userId).run();
}
/** Weekly hours that followed the person stay where they were from now on ("same moment as before"). */
export const pinWeeklyStatement = (db: D1Database, userId: string, zone: string): D1PreparedStatement =>
  db.prepare('UPDATE calendar_weekly SET follows = 0, time_zone = ? WHERE user_id = ? AND follows = 1').bind(zone, userId);
export const moveWeeklyStatement = (db: D1Database, userId: string, zone: string): D1PreparedStatement =>
  db.prepare('UPDATE calendar_weekly SET time_zone = ? WHERE user_id = ? AND follows = 1').bind(zone, userId);
export const insertTripStatement = (db: D1Database, userId: string, id: string, t: Omit<Trip, 'id'>): D1PreparedStatement =>
  db.prepare('INSERT INTO calendar_trips (id, user_id, time_zone, start_date, end_date, hours) VALUES (?, ?, ?, ?, ?, ?)').bind(id, userId, t.time_zone, t.start_date, t.end_date, t.hours);
export const updateTripStatement = (db: D1Database, userId: string, t: Trip): D1PreparedStatement =>
  db.prepare('UPDATE calendar_trips SET time_zone = ?, start_date = ?, end_date = ?, hours = ? WHERE id = ? AND user_id = ?').bind(t.time_zone, t.start_date, t.end_date, t.hours, t.id, userId);
export const deleteTripStatement = (db: D1Database, userId: string, id: string): D1PreparedStatement => db.prepare('DELETE FROM calendar_trips WHERE id = ? AND user_id = ?').bind(id, userId);

// ---------------------------------------------------------------- booking (atomic)

/** Another lesson of either person (?-numbered: tutor, student) that overlaps [startsAt, endsAt), in a pair that is still active. */
const clash = (tutor: string, student: string, startsAt: string, endsAt: string, except: string) => `EXISTS (
  SELECT 1 FROM scheduled_lessons s JOIN tutor_relationships sr ON sr.id = s.relationship_id AND sr.status = 'active'
  WHERE (s.tutor_id IN (${tutor}, ${student}) OR s.student_id IN (${tutor}, ${student}))
    AND s.starts_at < ${endsAt} AND s.ends_at > ${startsAt} AND s.id IS NOT ${except})`;

/**
 * Insert every row or none: one statement, so two bookings at the same moment can't both see the
 * time as open. False = somebody has a lesson in one of them (or the pair has ended).
 */
export async function insertLessonsIfFree(db: D1Database, rows: NewScheduledLesson[]): Promise<string[] | null> {
  const ids = rows.map(() => crypto.randomUUID());
  const first = rows[0];
  const res = await db
    .prepare(
      `WITH new AS (SELECT value AS v FROM json_each(?1))
       INSERT INTO scheduled_lessons (id, relationship_id, tutor_id, student_id, starts_at, duration_minutes, ends_at, note, series_id, created_by)
       SELECT v->>'id', ?2, ?3, ?4, v->>'starts_at', ?5, v->>'ends_at', ?6, ?7, ?8 FROM new
       WHERE EXISTS (SELECT 1 FROM tutor_relationships WHERE id = ?2 AND status = 'active')
         AND NOT EXISTS (SELECT 1 FROM new n WHERE ${clash('?3', '?4', "n.v->>'starts_at'", "n.v->>'ends_at'", 'NULL')})`
    )
    .bind(JSON.stringify(rows.map((r, i) => ({ id: ids[i], starts_at: r.starts_at, ends_at: r.ends_at }))), first.relationship_id, first.tutor_id, first.student_id, first.duration_minutes, first.note, first.series_id, first.created_by)
    .run();
  return (res.meta?.changes ?? 0) >= rows.length ? ids : null;
}

/**
 * Move / resize a lesson unless either person has another one then, the pair has ended, or it is no
 * longer where it was when it was read (`was`). `note` undefined = leave it.
 */
export async function moveLessonIfFree(
  db: D1Database,
  l: { id: string; tutor_id: string; student_id: string; starts_at: string; ends_at: string; duration_minutes: number; note?: string | null },
  was: { starts_at: string; ends_at: string }
): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE scheduled_lessons SET starts_at = ?2, ends_at = ?3, duration_minutes = ?4, note = CASE WHEN ?10 THEN ?5 ELSE note END, updated_at = datetime('now')
       WHERE id = ?1 AND starts_at = ?8 AND ends_at = ?9 AND EXISTS (SELECT 1 FROM tutor_relationships WHERE id = relationship_id AND status = 'active')
         AND NOT ${clash('?6', '?7', '?2', '?3', '?1')}`
    )
    .bind(l.id, l.starts_at, l.ends_at, l.duration_minutes, l.note ?? null, l.tutor_id, l.student_id, was.starts_at, was.ends_at, l.note === undefined ? 0 : 1)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

/** Open requests a direct booking / move / cancellation has answered. */
export async function closeRequestsFor(db: D1Database, relationshipId: string, by: { lessonId: string } | { starts_at: string; ends_at: string }, nowIso: string): Promise<void> {
  const base = `UPDATE lesson_time_requests SET status = 'closed', updated_at = ? WHERE relationship_id = ? AND status = 'pending'`;
  if ('lessonId' in by) await db.prepare(`${base} AND lesson_id = ?`).bind(nowIso, relationshipId, by.lessonId).run();
  else await db.prepare(`${base} AND kind = 'book' AND starts_at < ? AND ends_at > ?`).bind(nowIso, relationshipId, by.ends_at, by.starts_at).run();
}

// ---------------------------------------------------------------- requests

export type RequestKind = 'book' | 'move' | 'cancel';
export interface LessonRequestRow {
  id: string;
  relationship_id: string;
  kind: RequestKind;
  lesson_id: string | null;
  asked_by: string;
  proposed_by: string;
  awaiting_id: string;
  starts_at: string;
  ends_at: string;
  duration_minutes: number;
  note: string | null;
  rev: number;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn' | 'closed';
  answer_token: string | null;
  created_at: string;
  updated_at: string;
  /** The lesson a move / cancel is about, as it stands. */
  lesson_starts_at: string | null;
  lesson_ends_at: string | null;
}
const REQ = `q.id, q.relationship_id, q.kind, q.lesson_id, q.asked_by, q.proposed_by, q.awaiting_id, q.starts_at, q.ends_at, q.duration_minutes, q.note, q.rev, q.status, q.answer_token, q.created_at, q.updated_at,
  l.starts_at AS lesson_starts_at, l.ends_at AS lesson_ends_at`;
const REQ_FROM = `FROM lesson_time_requests q
  JOIN tutor_relationships r ON r.id = q.relationship_id AND r.status = 'active' AND (r.requester_id = ?1 OR r.recipient_id = ?1)
  LEFT JOIN scheduled_lessons l ON l.id = q.lesson_id`;
/** Still answerable at `?2`: the time isn't past, and the lesson it is about is still to come. */
const REQ_OPEN = `q.status = 'pending' AND (q.kind = 'cancel' OR q.starts_at > ?2) AND (q.kind = 'book' OR l.ends_at > ?2)`;

export async function openRequests(db: D1Database, userId: string, nowIso: string, relationshipId: string | null = null): Promise<LessonRequestRow[]> {
  const res = await db
    .prepare(`SELECT ${REQ} ${REQ_FROM} WHERE ${REQ_OPEN} AND (?3 IS NULL OR q.relationship_id = ?3) ORDER BY q.starts_at, q.id LIMIT 200`)
    .bind(userId, nowIso, relationshipId)
    .all<LessonRequestRow>();
  return res.results ?? [];
}
/** One request, for one of the two people of an active pair. */
export const getRequest = (db: D1Database, userId: string, id: string): Promise<LessonRequestRow | null> =>
  db.prepare(`SELECT ${REQ} ${REQ_FROM} WHERE q.id = ?2`).bind(userId, id).first<LessonRequestRow>();

/**
 * Insert unless the same question is already open (the same lesson, or a time that overlaps). What
 * nobody answered in time (see REQ_OPEN) is closed first: no longer shown, it mustn't stand in the way.
 */
export async function insertRequest(
  db: D1Database,
  r: Pick<LessonRequestRow, 'relationship_id' | 'kind' | 'lesson_id' | 'asked_by' | 'awaiting_id' | 'starts_at' | 'ends_at' | 'duration_minutes' | 'note'>,
  nowIso: string
): Promise<string | null> {
  const id = crypto.randomUUID();
  const [, res] = await db.batch([
    db
      .prepare(
        `UPDATE lesson_time_requests SET status = 'closed', updated_at = ?2 WHERE relationship_id = ?1 AND status = 'pending' AND (
           (kind != 'cancel' AND starts_at <= ?2)
           OR (kind != 'book' AND NOT EXISTS (SELECT 1 FROM scheduled_lessons l WHERE l.id = lesson_id AND l.ends_at > ?2)))`
      )
      .bind(r.relationship_id, nowIso),
    db.prepare(
      `INSERT INTO lesson_time_requests (id, relationship_id, kind, lesson_id, asked_by, proposed_by, awaiting_id, starts_at, ends_at, duration_minutes, note, created_at, updated_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11
       WHERE EXISTS (SELECT 1 FROM tutor_relationships WHERE id = ?2 AND status = 'active')
         AND (SELECT COUNT(*) FROM lesson_time_requests WHERE relationship_id = ?2 AND status = 'pending' AND starts_at > ?11) < 20
         AND NOT EXISTS (SELECT 1 FROM lesson_time_requests WHERE relationship_id = ?2 AND status = 'pending' AND (
           (?3 != 'book' AND lesson_id = ?4) OR (?3 = 'book' AND kind = 'book' AND starts_at < ?8 AND ends_at > ?7)))`
    )
      .bind(id, r.relationship_id, r.kind, r.lesson_id, r.asked_by, r.awaiting_id, r.starts_at, r.ends_at, r.duration_minutes, r.note, nowIso),
  ]);
  return (res.meta?.changes ?? 0) > 0 ? id : null;
}

/**
 * Accept and carry out, in one transaction. The first statement decides: still pending, still the
 * proposal that was seen (`rev`), still this person's turn, pair active, nobody booked then. The
 * others do nothing unless it wrote this call's token.
 */
export async function acceptRequest(db: D1Database, req: LessonRequestRow, me: string, people: { tutor_id: string; student_id: string }, rev: number, nowIso: string): Promise<boolean> {
  const token = crypto.randomUUID();
  const mine = `SELECT 1 FROM lesson_time_requests q WHERE q.id = ?1 AND q.answer_token = ?2`;
  await db.batch([
    db
      .prepare(
        `UPDATE lesson_time_requests SET status = 'accepted', answer_token = ?2, updated_at = ?5
         WHERE id = ?1 AND status = 'pending' AND rev = ?3 AND awaiting_id = ?4
           AND EXISTS (SELECT 1 FROM tutor_relationships WHERE id = relationship_id AND status = 'active')
           AND (kind = 'book' OR EXISTS (SELECT 1 FROM scheduled_lessons l WHERE l.id = lesson_id AND l.ends_at > ?5))
           AND (kind = 'cancel' OR (starts_at > ?5 AND NOT ${clash('?6', '?7', 'lesson_time_requests.starts_at', 'lesson_time_requests.ends_at', 'lesson_time_requests.lesson_id')}))`
      )
      .bind(req.id, token, rev, me, nowIso, people.tutor_id, people.student_id),
    db
      .prepare(
        `INSERT INTO scheduled_lessons (id, relationship_id, tutor_id, student_id, starts_at, duration_minutes, ends_at, note, created_by)
         SELECT ?3, relationship_id, ?4, ?5, starts_at, duration_minutes, ends_at, note, ?6 FROM lesson_time_requests WHERE id = ?1 AND answer_token = ?2 AND kind = 'book'`
      )
      .bind(req.id, token, crypto.randomUUID(), people.tutor_id, people.student_id, me),
    db
      .prepare(
        `UPDATE scheduled_lessons SET (starts_at, ends_at, duration_minutes) = (SELECT starts_at, ends_at, duration_minutes FROM lesson_time_requests WHERE id = ?1), updated_at = datetime('now')
         WHERE id = (SELECT lesson_id FROM lesson_time_requests WHERE id = ?1 AND kind = 'move') AND EXISTS (${mine})`
      )
      .bind(req.id, token),
    db
      .prepare(`DELETE FROM scheduled_lessons WHERE id = (SELECT lesson_id FROM lesson_time_requests WHERE id = ?1 AND kind = 'cancel') AND EXISTS (${mine})`)
      .bind(req.id, token),
  ]);
  return !!(await db.prepare(mine).bind(req.id, token).first());
}

/** The other one's turn, with a new time. */
export async function suggestTime(db: D1Database, id: string, me: string, other: string, rev: number, t: { starts_at: string; ends_at: string; duration_minutes: number; note: string | null }, nowIso: string): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE lesson_time_requests SET proposed_by = ?2, awaiting_id = ?3, starts_at = ?5, ends_at = ?6, duration_minutes = ?7, note = ?8, rev = rev + 1, updated_at = ?9
       WHERE id = ?1 AND status = 'pending' AND rev = ?4 AND awaiting_id = ?2 AND kind != 'cancel'
         AND EXISTS (SELECT 1 FROM tutor_relationships WHERE id = relationship_id AND status = 'active')`
    )
    .bind(id, me, other, rev, t.starts_at, t.ends_at, t.duration_minutes, t.note, nowIso)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

/** Declined by whose turn it is, or withdrawn by who asked or made the last proposal. */
export async function endRequest(db: D1Database, id: string, me: string, status: 'declined' | 'withdrawn', nowIso: string): Promise<boolean> {
  const who = status === 'declined' ? 'awaiting_id = ?2' : '(asked_by = ?2 OR proposed_by = ?2)';
  const res = await db.prepare(`UPDATE lesson_time_requests SET status = ?3, updated_at = ?4 WHERE id = ?1 AND status = 'pending' AND ${who}`).bind(id, me, status, nowIso).run();
  return (res.meta?.changes ?? 0) > 0;
}
