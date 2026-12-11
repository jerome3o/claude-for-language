/**
 * Scheduled lessons (docs/VIDEO_CALLS.md "Scheduled lessons"): lesson TIMES a tutor plans with a
 * student. A slot only decides when both of them see the "📞 Lesson with <name> now · Join" banner
 * in the apps (from 10 minutes before the start until the end) and the "Next lesson: Thu 9:00"
 * line; no reminders, attendance or calendar sync. Every tool calls the main API as the signed-in
 * user (worker/src/routes/scheduled-lessons.ts), which checks that only the two people of the
 * relationship see a slot and only its tutor changes one.
 *
 * Tools: schedule_lesson, list_scheduled_lessons, update_scheduled_lesson,
 * cancel_scheduled_lesson (tutor) and list_my_scheduled_lessons (learner).
 *
 * This is scheduling, not sending content: the "Create, then send" confirm rule does not apply,
 * but schedule_lesson still needs an explicit student (relationship_id or the student's name).
 */
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { guard, jsonResult, textResult } from './context.js';
import type { ApiClient } from '../api.js';
import { nameMatches, resolveStudent } from './homework-send.js';

export interface ScheduledLessonRow {
  id: string;
  relationship_id: string;
  tutor_id: string;
  student_id: string;
  starts_at: string;
  duration_minutes: number;
  ends_at: string;
  note: string | null;
  series_id: string | null;
  my_role: 'tutor' | 'student';
  other_user_name: string | null;
}

const rel = (id: string) => `/api/relationships/${encodeURIComponent(id)}`;

const NOT_SENDING =
  'This is scheduling, not sending content: the create-then-send confirm rule does not apply (no confirm needed), but the student must be named explicitly.';

const TIME_ZONE = z
  .string()
  .optional()
  .describe('IANA time zone of the times you give or want back, e.g. "Europe/London", "Asia/Shanghai". Ask the tutor if unsure. Needed with date + time or a starts_at without Z / offset; with repeat_weekly_count it keeps the wall-clock time across daylight-saving changes.');

const START_FIELDS = {
  starts_at: z
    .string()
    .optional()
    .describe('Start as ISO 8601 with Z or an offset ("2026-12-10T09:00:00+08:00"), or without one together with time_zone. Alternatively give date + time + time_zone.'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Local date YYYY-MM-DD (with time + time_zone).'),
  time: z.string().regex(/^\d{1,2}:\d{2}$/).optional().describe('Local 24-hour time HH:MM (with date + time_zone).'),
  time_zone: TIME_ZONE,
};

const DURATION = z.number().int().min(5).max(240).optional().describe('Length in minutes (5–240). Default 60.');
const NOTE = z.string().max(500).optional().describe('Optional short note shown to both ("Chapter 8 + homework check").');

/** "Thu 10 Dec 2026, 09:00" in a time zone (UTC when none / unknown). Pure. */
export function localLessonTime(iso: string, timeZone?: string | null): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  const opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  try {
    return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: timeZone || 'UTC' }).format(new Date(t));
  } catch {
    return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }).format(new Date(t));
  }
}

/** One slot for a model: ids, times (UTC + local), length, note, the other person. Pure. */
export function compactScheduledLesson(l: ScheduledLessonRow, timeZone?: string | null) {
  return {
    lesson_id: l.id,
    relationship_id: l.relationship_id,
    with: l.other_user_name,
    my_role: l.my_role,
    starts_at: l.starts_at,
    ends_at: l.ends_at,
    local_start: `${localLessonTime(l.starts_at, timeZone)}${timeZone ? ` (${timeZone})` : ' (UTC)'}`,
    duration_minutes: l.duration_minutes,
    note: l.note,
    ...(l.series_id ? { series_id: l.series_id } : {}),
  };
}

interface RelRow {
  id: string;
  requester_id: string;
  recipient_id: string;
  requester_role: 'tutor' | 'student';
  status: string;
  requester?: { name?: string | null; email?: string | null };
  recipient?: { name?: string | null; email?: string | null };
}

/**
 * The relationship a tutor means: `relationship_id` (checked against `student_name` when both are
 * given), else the ONE active student of this tutor whose name matches. Throws a readable error.
 */
export async function resolveLessonStudent(api: ApiClient, userId: string, relationshipId?: string, studentName?: string): Promise<{ relationship_id: string; name: string }> {
  if (relationshipId) return resolveStudent(api, userId, relationshipId, studentName);
  const name = studentName?.trim();
  if (!name) throw new Error('Name the student: pass relationship_id (from list_students) or student_name. Nothing was scheduled.');
  const rels = await api.get<{ students?: RelRow[] }>('/api/relationships');
  const mine = (rels.students ?? []).filter((r) => {
    const tutorId = r.requester_role === 'tutor' ? r.requester_id : r.recipient_id;
    return r.status === 'active' && tutorId === userId;
  });
  const hits = mine.filter((r) => {
    const s = r.requester_role === 'tutor' ? r.recipient : r.requester;
    return nameMatches(name, s?.name || '', s?.email);
  });
  if (hits.length === 1) return resolveStudent(api, userId, hits[0].id, name);
  if (!hits.length) throw new Error(`No student of yours matches "${name}" — check list_students. Nothing was scheduled.`);
  throw new Error(`Several students match "${name}" — pass relationship_id from list_students. Nothing was scheduled.`);
}

export function registerScheduledLessonTools(ctx: ToolContext): void {
  const { server, api, userId } = ctx;

  server.tool(
    'schedule_lesson',
    `Plan a lesson time with one of the tutor's students (or several weekly ones). Both of them then see a "📞 Lesson with <name> now · Join" banner in the apps from 10 minutes before the start until the end, and a "Next lesson: Thu 9:00" line; Join opens the video call. A slot is only that — no reminders, attendance or billing. ${NOT_SENDING} Give the student as relationship_id (list_students) or student_name. Give the start as local date + time + time_zone (preferred — ask the tutor's time zone if unknown) or ISO starts_at. repeat_weekly_count N makes this lesson and the next N − 1 weeks at the same local time. Returns the created slots with local times.`,
    {
      relationship_id: z.string().optional().describe('The tutor–student relationship id from list_students.'),
      student_name: z.string().optional().describe('The student\'s name as the tutor said it ("Sam"). Used to find the relationship when relationship_id is not given, and checked against it when both are.'),
      ...START_FIELDS,
      duration_minutes: DURATION,
      repeat_weekly_count: z.number().int().min(1).max(26).optional().describe('1 (default) = just this lesson; N = also the next N − 1 weeks, same local time.'),
      note: NOTE,
    },
    async ({ relationship_id, student_name, starts_at, date, time, time_zone, duration_minutes, repeat_weekly_count, note }) =>
      guard(async () => {
        const student = await resolveLessonStudent(api, userId, relationship_id, student_name);
        const body: Record<string, unknown> = {};
        if (starts_at) body.starts_at = starts_at;
        if (date) body.date = date;
        if (time) body.time = time;
        if (time_zone) body.time_zone = time_zone;
        if (duration_minutes !== undefined) body.duration_minutes = duration_minutes;
        if (repeat_weekly_count !== undefined) body.repeat_weekly_count = repeat_weekly_count;
        if (note !== undefined) body.note = note;
        const r = await api.post<{ lessons: ScheduledLessonRow[] }>(`${rel(student.relationship_id)}/scheduled-lessons`, body);
        return jsonResult({
          scheduled_with: student.name,
          count: r.lessons.length,
          lessons: r.lessons.map((l) => compactScheduledLesson(l, time_zone)),
          note: `Both of you will see a Join banner from 10 minutes before each lesson.`,
        });
      })
  );

  server.tool(
    'list_scheduled_lessons',
    'Upcoming lesson times the tutor planned (schedule_lesson), earliest first: for one student (relationship_id or student_name) or all of the tutor\'s students. Each has lesson_id (for update_scheduled_lesson / cancel_scheduled_lesson), the student, UTC and local start, length and note. include_past adds the last 30 days.',
    {
      relationship_id: z.string().optional().describe('Only this student (from list_students).'),
      student_name: z.string().optional().describe('Only this student, by name.'),
      time_zone: TIME_ZONE,
      include_past: z.boolean().optional().describe('Also lessons that ended in the last 30 days.'),
    },
    async ({ relationship_id, student_name, time_zone, include_past }) =>
      guard(async () => {
        const qs = include_past ? '?include_past=1' : '';
        let lessons: ScheduledLessonRow[];
        if (relationship_id || student_name) {
          const student = await resolveLessonStudent(api, userId, relationship_id, student_name);
          lessons = (await api.get<{ lessons: ScheduledLessonRow[] }>(`${rel(student.relationship_id)}/scheduled-lessons${qs}`)).lessons;
        } else {
          lessons = (await api.get<{ lessons: ScheduledLessonRow[] }>(`/api/scheduled-lessons${qs}`)).lessons.filter((l) => l.my_role === 'tutor');
        }
        return jsonResult({ count: lessons.length, lessons: lessons.map((l) => compactScheduledLesson(l, time_zone)) });
      })
  );

  server.tool(
    'update_scheduled_lesson',
    `Move a planned lesson, change its length or its note (tutor only). lesson_id from list_scheduled_lessons. Give the new start like schedule_lesson (date + time + time_zone, or ISO starts_at); leave out what stays. ${NOT_SENDING}`,
    {
      lesson_id: z.string().describe('From list_scheduled_lessons / schedule_lesson.'),
      ...START_FIELDS,
      duration_minutes: DURATION,
      note: z.string().max(500).optional().describe('New note; "" clears it.'),
    },
    async ({ lesson_id, starts_at, date, time, time_zone, duration_minutes, note }) =>
      guard(async () => {
        const body: Record<string, unknown> = {};
        if (starts_at) body.starts_at = starts_at;
        if (date) body.date = date;
        if (time) body.time = time;
        if (time_zone) body.time_zone = time_zone;
        if (duration_minutes !== undefined) body.duration_minutes = duration_minutes;
        if (note !== undefined) body.note = note;
        if (!Object.keys(body).length || (Object.keys(body).length === 1 && body.time_zone)) {
          throw new Error('Nothing to change: give a new start, duration_minutes or note.');
        }
        const r = await api.patch<{ lesson: ScheduledLessonRow }>(`/api/scheduled-lessons/${encodeURIComponent(lesson_id)}`, body);
        return jsonResult({ updated: compactScheduledLesson(r.lesson, time_zone) });
      })
  );

  server.tool(
    'cancel_scheduled_lesson',
    'Cancel (delete) one planned lesson time (tutor only); its banner will not show. lesson_id from list_scheduled_lessons. Other weeks of a weekly series stay — cancel each one you mean.',
    { lesson_id: z.string().describe('From list_scheduled_lessons.') },
    async ({ lesson_id }) =>
      guard(async () => {
        await api.delete(`/api/scheduled-lessons/${encodeURIComponent(lesson_id)}`);
        return textResult(`Cancelled lesson ${lesson_id}.`);
      })
  );

  server.tool(
    'list_my_scheduled_lessons',
    "The signed-in learner's upcoming lesson times that their tutor(s) planned, earliest first (with whom, UTC and local start, length, note). Read-only. Not the same as list_my_lessons, which lists past video-call lessons.",
    { time_zone: TIME_ZONE, include_past: z.boolean().optional().describe('Also lessons that ended in the last 30 days.') },
    async ({ time_zone, include_past }) =>
      guard(async () => {
        const r = await api.get<{ lessons: ScheduledLessonRow[] }>(`/api/scheduled-lessons${include_past ? '?include_past=1' : ''}`);
        const lessons = r.lessons.filter((l) => l.my_role === 'student');
        return jsonResult({ count: lessons.length, lessons: lessons.map((l) => compactScheduledLesson(l, time_zone)) });
      })
  );
}
