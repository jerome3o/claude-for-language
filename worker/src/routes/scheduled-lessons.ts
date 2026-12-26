/**
 * Scheduled lessons — when to show the "📞 Lesson with <name> now · Join" banner
 * (docs/VIDEO_CALLS.md "Scheduled lessons", shared/calls/scheduledLessons.ts).
 * Mounted under /api after the auth middleware.
 *
 *   GET    /scheduled-lessons[?include_past=1]            → { lessons, now }  mine, either side,
 *          not ended yet (include_past: also the last 30 days), every active relationship
 *   GET    /relationships/:relId/scheduled-lessons        → { lessons, now }  either side
 *   POST   /relationships/:relId/scheduled-lessons        → 201 { lessons }   TUTOR only
 *          { starts_at (ISO with Z / offset) | date + time + time_zone, duration_minutes?,
 *            note?, repeat_weekly_count?, time_zone?, outside_ok?, device_zone? }
 *   PATCH  /scheduled-lessons/:id                         → { lesson }        TUTOR only
 *          { starts_at | date + time + time_zone, duration_minutes?, note?, outside_ok? }
 *          Only what is sent changes; 409 `changed` when the lesson moved in the meantime.
 *   DELETE /scheduled-lessons/:id                         → { success }       TUTOR only
 *
 * A time either person has another lesson at is refused (409 `taken`), checked by the statement
 * that writes it. One outside the free times they have shared is a 409 `outside_free_times`
 * unless `outside_ok: true` says the tutor has seen that (docs/CALENDAR.md "Booking").
 *
 * Only the two people of the relationship see a slot; only its tutor plans, moves or
 * cancels one. Times are stored as UTC ISO; clients show them in the viewer's own time.
 */

import { Hono, type Context } from 'hono';
import type { Env } from '../types';
import { trackServer } from '../services/analytics/server-events';
import { canonicalZone } from '@shared/calendar';
import { MAX_WEEKLY_REPEAT, weeklyLessonStarts } from '@shared/calls/scheduledLessons';
import { CalendarError, checkOutside, later, pairFor, refusedBooking, tellOther } from '../services/calendar';
import { resolveLessonMinutes, resolveLessonNote, resolveLessonStart, type LessonTimeInput } from '../services/lesson-times';
import { closeRequestsFor, firstZone, insertLessonsIfFree, moveLessonIfFree } from '../db/calendar-queries';
import { calendarFail } from './calendar';
import * as q from '../db/scheduled-lessons-queries';

export { resolveLessonMinutes, resolveLessonStart };

const scheduledLessons = new Hono<{ Bindings: Env }>();

const fail = (c: Context<{ Bindings: Env }>, error: unknown, fallback: string) => calendarFail(c, error, fallback);

const endOf = (startIso: string, minutes: number) => new Date(Date.parse(startIso) + minutes * 60_000).toISOString();

// ============ Reads (either side) ============

scheduledLessons.get('/scheduled-lessons', async (c) => {
  try {
    const me = c.get('user').id;
    const now = Date.now();
    const since = c.req.query('include_past') === '1' ? now - 30 * 86_400_000 : now;
    const lessons = await q.listMyScheduledLessons(c.env.DB, me, new Date(since).toISOString());
    return c.json({ lessons, now: new Date(now).toISOString() });
  } catch (error) {
    return fail(c, error, 'Could not load lessons');
  }
});

scheduledLessons.get('/relationships/:relId/scheduled-lessons', async (c) => {
  try {
    const me = c.get('user').id;
    const relId = c.req.param('relId');
    await pairFor(c.env.DB, relId, me);
    const now = Date.now();
    const since = c.req.query('include_past') === '1' ? now - 30 * 86_400_000 : now;
    const lessons = await q.listRelationshipScheduledLessons(c.env.DB, relId, me, new Date(since).toISOString());
    return c.json({ lessons, now: new Date(now).toISOString() });
  } catch (error) {
    return fail(c, error, 'Could not load lessons');
  }
});

// ============ Writes (the tutor) ============

type LessonBody = LessonTimeInput & { duration_minutes?: unknown; note?: unknown; repeat_weekly_count?: unknown; outside_ok?: unknown; device_zone?: unknown };
const bodyOf = (c: Context<{ Bindings: Env }>) => c.req.json<LessonBody>().catch(() => ({}) as LessonBody);
const spanOf = (l: { starts_at: string; ends_at: string }) => ({ start: Date.parse(l.starts_at), end: Date.parse(l.ends_at) });

scheduledLessons.post('/relationships/:relId/scheduled-lessons', async (c) => {
  try {
    const me = c.get('user').id;
    const relId = c.req.param('relId');
    const pair = await pairFor(c.env.DB, relId, me);
    if (pair.my_role !== 'tutor') throw new CalendarError(403, 'Only the tutor can schedule lessons. You can ask for a time instead.');
    const b = await bodyOf(c);
    const start = resolveLessonStart(b, Date.now());
    const minutes = resolveLessonMinutes(b.duration_minutes);
    const note = resolveLessonNote(b.note);
    const repeatRaw = b.repeat_weekly_count === undefined || b.repeat_weekly_count === null ? 1 : Number(b.repeat_weekly_count);
    if (!Number.isInteger(repeatRaw) || repeatRaw < 1 || repeatRaw > MAX_WEEKLY_REPEAT) {
      throw new CalendarError(400, `repeat_weekly_count must be 1–${MAX_WEEKLY_REPEAT} (1 = just this lesson).`);
    }
    const starts = weeklyLessonStarts(start.toISOString(), repeatRaw, canonicalZone(b.time_zone));
    const seriesId = starts.length > 1 ? crypto.randomUUID() : null;
    const rows = starts.map((s) => ({
      relationship_id: relId,
      tutor_id: me,
      student_id: pair.student_id,
      starts_at: s,
      duration_minutes: minutes,
      ends_at: endOf(s, minutes),
      note,
      series_id: seriesId,
      created_by: me,
    }));
    await checkOutside(c.env.DB, pair, rows.map(spanOf), b.outside_ok);
    const ids = await insertLessonsIfFree(c.env.DB, rows);
    if (!ids) throw await refusedBooking(c.env.DB, pair, rows.map(spanOf));
    await firstZone(c.env.DB, me, canonicalZone(b.device_zone));
    const now = new Date().toISOString();
    for (const r of rows) await closeRequestsFor(c.env.DB, relId, r, now);
    const lessons = (await Promise.all(ids.map((id) => q.getScheduledLesson(c.env.DB, id, me)))).filter((l): l is q.ScheduledLessonView => !!l);
    void trackServer('lesson_slot.created', { count: lessons.length, repeat: lessons.length > 1, duration_minutes: minutes }, { env: c.env, userId: me });
    later(c, tellOther(c.env, pair, 'booked', spanOf(rows[0]), ids[0], { count: rows.length }));
    return c.json({ lessons }, 201);
  } catch (error) {
    return fail(c, error, 'Could not schedule the lesson');
  }
});

async function tutorsLesson(db: D1Database, id: string, me: string): Promise<q.ScheduledLessonView> {
  const lesson = await q.getScheduledLesson(db, id, me);
  if (!lesson) throw new CalendarError(404, 'Lesson not found');
  if (lesson.my_role !== 'tutor') throw new CalendarError(403, 'Only the tutor can change a scheduled lesson. You can ask to move or cancel it.');
  return lesson;
}

scheduledLessons.patch('/scheduled-lessons/:id', async (c) => {
  try {
    const me = c.get('user').id;
    const id = c.req.param('id');
    const lesson = await tutorsLesson(c.env.DB, id, me);
    const b = await bodyOf(c);
    const movesStart = (typeof b.starts_at === 'string' && b.starts_at.trim() !== '') || b.date !== undefined || b.time !== undefined;
    const startsAt = movesStart ? resolveLessonStart(b, Date.now()).toISOString() : lesson.starts_at;
    const minutes = b.duration_minutes !== undefined ? resolveLessonMinutes(b.duration_minutes) : lesson.duration_minutes;
    const note = b.note !== undefined ? resolveLessonNote(b.note) : undefined;
    const next = { starts_at: startsAt, duration_minutes: minutes, ends_at: endOf(startsAt, minutes), note };
    if (startsAt === lesson.starts_at && minutes === lesson.duration_minutes) {
      if (note !== undefined) await q.updateLessonNote(c.env.DB, id, note);
    } else {
      const pair = await pairFor(c.env.DB, lesson.relationship_id, me);
      await checkOutside(c.env.DB, pair, [spanOf(next)], b.outside_ok, id);
      if (!(await moveLessonIfFree(c.env.DB, { id, tutor_id: lesson.tutor_id, student_id: lesson.student_id, ...next }, lesson))) {
        const is = await q.getScheduledLesson(c.env.DB, id, me);
        if (!is) throw new CalendarError(404, 'Lesson not found');
        if (is.starts_at !== lesson.starts_at || is.ends_at !== lesson.ends_at) throw new CalendarError(409, 'The lesson was moved in the meantime. Look again. Nothing was changed.', { code: 'changed' });
        throw await refusedBooking(c.env.DB, pair, [spanOf(next)], id);
      }
      await closeRequestsFor(c.env.DB, lesson.relationship_id, { lessonId: id }, new Date().toISOString());
      void trackServer('lesson_slot.changed', { action: 'move' }, { env: c.env, userId: me });
      later(c, tellOther(c.env, pair, 'moved', spanOf(next), id, { was: spanOf(lesson) }));
    }
    return c.json({ lesson: await q.getScheduledLesson(c.env.DB, id, me) });
  } catch (error) {
    return fail(c, error, 'Could not update the lesson');
  }
});

scheduledLessons.delete('/scheduled-lessons/:id', async (c) => {
  try {
    const me = c.get('user').id;
    const id = c.req.param('id');
    const lesson = await tutorsLesson(c.env.DB, id, me);
    const pair = await pairFor(c.env.DB, lesson.relationship_id, me);
    await q.deleteScheduledLesson(c.env.DB, id);
    await closeRequestsFor(c.env.DB, lesson.relationship_id, { lessonId: id }, new Date().toISOString());
    void trackServer('lesson_slot.changed', { action: 'cancel' }, { env: c.env, userId: me });
    // Taking an old lesson off the list is no news.
    if (Date.parse(lesson.ends_at) > Date.now()) later(c, tellOther(c.env, pair, 'cancelled', spanOf(lesson), id));
    return c.json({ success: true });
  } catch (error) {
    return fail(c, error, 'Could not cancel the lesson');
  }
});

export default scheduledLessons;
