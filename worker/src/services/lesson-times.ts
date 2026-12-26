/** Reading the time, length and note of a lesson from a request (routes/scheduled-lessons.ts, routes/calendar.ts). */
import { canonicalZone } from '@shared/calendar';
import { DEFAULT_LESSON_MINUTES, MAX_LESSON_MINUTES, MAX_LESSON_NOTE_CHARS, MIN_LESSON_MINUTES, zonedTimeToUtc } from '@shared/calls/scheduledLessons';
import { CalendarError } from './calendar';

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
 * there; or `date` + `time` + `time_zone`. Throws CalendarError(400) with a readable reason.
 * Exported for tests.
 */
export function resolveLessonStart(body: LessonTimeInput, now: number): Date {
  const asked = typeof body.time_zone === 'string' && body.time_zone.trim() ? body.time_zone.trim() : null;
  const tz = asked && canonicalZone(asked);
  if (asked && !tz) throw new CalendarError(400, `Unknown time_zone "${asked.slice(0, 40)}" — use a region name like "Europe/London" or "Asia/Shanghai", not an offset.`);
  let at: Date | null = null;
  if (typeof body.starts_at === 'string' && body.starts_at.trim()) {
    const s = body.starts_at.trim();
    const naive = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2})(:\d{2}(\.\d+)?)?$/.exec(s);
    if (naive) {
      if (!tz) throw new CalendarError(400, 'starts_at has no time zone: add Z or an offset (+08:00), or pass time_zone.');
      at = zonedTimeToUtc(naive[1], naive[2], tz);
    } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
      const t = Date.parse(s);
      at = Number.isFinite(t) ? new Date(t) : null;
    }
    if (!at) throw new CalendarError(400, 'starts_at must be an ISO date-time like 2026-12-10T09:00:00Z.');
  } else if (typeof body.date === 'string' && typeof body.time === 'string') {
    if (!tz) throw new CalendarError(400, 'date + time need a time_zone.');
    at = zonedTimeToUtc(body.date.trim(), body.time.trim(), tz);
    if (!at) throw new CalendarError(400, 'date must be YYYY-MM-DD and time HH:MM (24-hour).');
  } else {
    throw new CalendarError(400, 'Give starts_at (ISO), or date + time + time_zone.');
  }
  if (at.getTime() < now - PAST_LIMIT_MS) throw new CalendarError(400, 'That time is in the past.');
  if (at.getTime() > now + FUTURE_LIMIT_MS) throw new CalendarError(400, 'That is more than a year ahead.');
  return at;
}

/** A duration from a request: whole minutes in range, the default when absent. Exported for tests. */
export function resolveLessonMinutes(value: unknown, fallback = DEFAULT_LESSON_MINUTES): number {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < MIN_LESSON_MINUTES || n > MAX_LESSON_MINUTES) {
    throw new CalendarError(400, `duration_minutes must be ${MIN_LESSON_MINUTES}–${MAX_LESSON_MINUTES}.`);
  }
  return Math.round(n);
}

export function resolveLessonNote(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new CalendarError(400, 'note must be text.');
  const t = value.trim();
  if (t.length > MAX_LESSON_NOTE_CHARS) throw new CalendarError(400, `note is longer than ${MAX_LESSON_NOTE_CHARS} characters.`);
  return t || null;
}
