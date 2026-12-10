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
 *            note?, repeat_weekly_count?, time_zone? }
 *   PATCH  /scheduled-lessons/:id                         → { lesson }        TUTOR only
 *          { starts_at | date + time + time_zone, duration_minutes?, note? }
 *   DELETE /scheduled-lessons/:id                         → { success }       TUTOR only
 *
 * Only the two people of the relationship see a slot; only its tutor plans, moves or
 * cancels one. Times are stored as UTC ISO; clients show them in the viewer's own time.
 */

import { Hono } from 'hono';
import type { Env, TutorRelationship } from '../types';
import { getMyRole, getOtherUserId, verifyRelationshipAccess } from '../services/relationships';
import { trackServer } from '../services/analytics/server-events';
import {
  DEFAULT_LESSON_MINUTES,
  MAX_LESSON_MINUTES,
  MAX_LESSON_NOTE_CHARS,
  MAX_WEEKLY_REPEAT,
  MIN_LESSON_MINUTES,
  isTimeZone,
  weeklyLessonStarts,
  zonedTimeToUtc,
} from '@shared/calls/scheduledLessons';
import * as q from '../db/scheduled-lessons-queries';

const scheduledLessons = new Hono<{ Bindings: Env }>();

class HttpError extends Error {
  constructor(public status: 400 | 403 | 404, message: string) {
    super(message);
  }
}

function fail(c: { json: (body: unknown, status?: number) => Response }, error: unknown, fallback: string): Response {
  if (error instanceof HttpError) return c.json({ error: error.message }, error.status);
  console.error('[scheduled-lessons]', error instanceof Error ? error.message : error);
  return c.json({ error: fallback }, 500);
}

/** How far back a new / moved slot may start (a lesson already under way is fine). */
const PAST_LIMIT_MS = 24 * 60 * 60_000;
/** How far ahead. */
const FUTURE_LIMIT_MS = 400 * 24 * 60 * 60_000;

export interface LessonTimeInput {
  starts_at?: unknown;
  date?: unknown;
  time?: unknown;
  time_zone?: unknown;
}

/**
 * The start a request asks for, as a UTC instant. `starts_at` must name its zone (Z or an
 * offset) unless `time_zone` is given, then a bare "2026-12-10T09:00" is wall-clock time
 * there; or `date` + `time` + `time_zone`. Throws HttpError(400) with a readable reason.
 * Exported for tests.
 */
export function resolveLessonStart(body: LessonTimeInput, now: number): Date {
  const tz = typeof body.time_zone === 'string' && body.time_zone.trim() ? body.time_zone.trim() : null;
  if (tz && !isTimeZone(tz)) throw new HttpError(400, `Unknown time_zone "${tz}" — use an IANA name like "Europe/London" or "Asia/Shanghai".`);
  let at: Date | null = null;
  if (typeof body.starts_at === 'string' && body.starts_at.trim()) {
    const s = body.starts_at.trim();
    const naive = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2})(:\d{2}(\.\d+)?)?$/.exec(s);
    if (naive) {
      if (!tz) throw new HttpError(400, 'starts_at has no time zone: add Z or an offset (+08:00), or pass time_zone.');
      at = zonedTimeToUtc(naive[1], naive[2], tz);
    } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
      const t = Date.parse(s);
      at = Number.isFinite(t) ? new Date(t) : null;
    }
    if (!at) throw new HttpError(400, 'starts_at must be an ISO date-time like 2026-12-10T09:00:00Z.');
  } else if (typeof body.date === 'string' && typeof body.time === 'string') {
    if (!tz) throw new HttpError(400, 'date + time need a time_zone.');
    at = zonedTimeToUtc(body.date.trim(), body.time.trim(), tz);
    if (!at) throw new HttpError(400, 'date must be YYYY-MM-DD and time HH:MM (24-hour).');
  } else {
    throw new HttpError(400, 'Give starts_at (ISO), or date + time + time_zone.');
  }
  if (at.getTime() < now - PAST_LIMIT_MS) throw new HttpError(400, 'That time is in the past.');
  if (at.getTime() > now + FUTURE_LIMIT_MS) throw new HttpError(400, 'That is more than a year ahead.');
  return at;
}

/** A duration from a request: whole minutes in range, the default when absent. Exported for tests. */
export function resolveLessonMinutes(value: unknown, fallback = DEFAULT_LESSON_MINUTES): number {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < MIN_LESSON_MINUTES || n > MAX_LESSON_MINUTES) {
    throw new HttpError(400, `duration_minutes must be ${MIN_LESSON_MINUTES}–${MAX_LESSON_MINUTES}.`);
  }
  return Math.round(n);
}

function resolveNote(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new HttpError(400, 'note must be text.');
  const t = value.trim();
  if (t.length > MAX_LESSON_NOTE_CHARS) throw new HttpError(400, `note is longer than ${MAX_LESSON_NOTE_CHARS} characters.`);
  return t || null;
}

const endOf = (startIso: string, minutes: number) => new Date(Date.parse(startIso) + minutes * 60_000).toISOString();

async function relationshipFor(db: D1Database, relId: string, userId: string): Promise<TutorRelationship> {
  try {
    return await verifyRelationshipAccess(db, relId, userId);
  } catch {
    throw new HttpError(404, 'Relationship not found or not active');
  }
}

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
    await relationshipFor(c.env.DB, relId, me);
    const now = Date.now();
    const since = c.req.query('include_past') === '1' ? now - 30 * 86_400_000 : now;
    const lessons = await q.listRelationshipScheduledLessons(c.env.DB, relId, me, new Date(since).toISOString());
    return c.json({ lessons, now: new Date(now).toISOString() });
  } catch (error) {
    return fail(c, error, 'Could not load lessons');
  }
});

// ============ Writes (the tutor) ============

scheduledLessons.post('/relationships/:relId/scheduled-lessons', async (c) => {
  try {
    const me = c.get('user').id;
    const relId = c.req.param('relId');
    const rel = await relationshipFor(c.env.DB, relId, me);
    if (getMyRole(rel, me) !== 'tutor') throw new HttpError(403, 'Only the tutor can schedule lessons');
    const body = await c.req.json<LessonTimeInput & { duration_minutes?: unknown; note?: unknown; repeat_weekly_count?: unknown }>().catch(() => ({}) as LessonTimeInput);
    const b = body as LessonTimeInput & { duration_minutes?: unknown; note?: unknown; repeat_weekly_count?: unknown };
    const start = resolveLessonStart(b, Date.now());
    const minutes = resolveLessonMinutes(b.duration_minutes);
    const note = resolveNote(b.note);
    const repeatRaw = b.repeat_weekly_count === undefined || b.repeat_weekly_count === null ? 1 : Number(b.repeat_weekly_count);
    if (!Number.isInteger(repeatRaw) || repeatRaw < 1 || repeatRaw > MAX_WEEKLY_REPEAT) {
      throw new HttpError(400, `repeat_weekly_count must be 1–${MAX_WEEKLY_REPEAT} (1 = just this lesson).`);
    }
    const tz = typeof b.time_zone === 'string' && isTimeZone(b.time_zone.trim()) ? b.time_zone.trim() : null;
    const starts = weeklyLessonStarts(start.toISOString(), repeatRaw, tz);
    const studentId = getOtherUserId(rel, me);
    const seriesId = starts.length > 1 ? crypto.randomUUID() : null;
    const ids = await q.insertScheduledLessons(
      c.env.DB,
      starts.map((s) => ({
        relationship_id: relId,
        tutor_id: me,
        student_id: studentId,
        starts_at: s,
        duration_minutes: minutes,
        ends_at: endOf(s, minutes),
        note,
        series_id: seriesId,
        created_by: me,
      }))
    );
    const lessons = (await Promise.all(ids.map((id) => q.getScheduledLesson(c.env.DB, id, me)))).filter((l): l is q.ScheduledLessonView => !!l);
    void trackServer('lesson_slot.created', { count: lessons.length, repeat: lessons.length > 1, duration_minutes: minutes }, { env: c.env, userId: me });
    return c.json({ lessons }, 201);
  } catch (error) {
    return fail(c, error, 'Could not schedule the lesson');
  }
});

async function tutorsLesson(db: D1Database, id: string, me: string): Promise<q.ScheduledLessonView> {
  const lesson = await q.getScheduledLesson(db, id, me);
  if (!lesson) throw new HttpError(404, 'Lesson not found');
  if (lesson.my_role !== 'tutor') throw new HttpError(403, 'Only the tutor can change a scheduled lesson');
  return lesson;
}

scheduledLessons.patch('/scheduled-lessons/:id', async (c) => {
  try {
    const me = c.get('user').id;
    const id = c.req.param('id');
    const lesson = await tutorsLesson(c.env.DB, id, me);
    const b = await c.req.json<LessonTimeInput & { duration_minutes?: unknown; note?: unknown }>().catch(() => ({}) as LessonTimeInput & { duration_minutes?: unknown; note?: unknown });
    const movesStart = (typeof b.starts_at === 'string' && b.starts_at.trim() !== '') || b.date !== undefined || b.time !== undefined;
    const startsAt = movesStart ? resolveLessonStart(b, Date.now()).toISOString() : lesson.starts_at;
    const minutes = b.duration_minutes !== undefined ? resolveLessonMinutes(b.duration_minutes) : lesson.duration_minutes;
    const note = b.note !== undefined ? resolveNote(b.note) : lesson.note;
    await q.updateScheduledLesson(c.env.DB, id, { starts_at: startsAt, duration_minutes: minutes, ends_at: endOf(startsAt, minutes), note });
    return c.json({ lesson: await q.getScheduledLesson(c.env.DB, id, me) });
  } catch (error) {
    return fail(c, error, 'Could not update the lesson');
  }
});

scheduledLessons.delete('/scheduled-lessons/:id', async (c) => {
  try {
    const me = c.get('user').id;
    const id = c.req.param('id');
    await tutorsLesson(c.env.DB, id, me);
    await q.deleteScheduledLesson(c.env.DB, id);
    return c.json({ success: true });
  } catch (error) {
    return fail(c, error, 'Could not cancel the lesson');
  }
});

export default scheduledLessons;
