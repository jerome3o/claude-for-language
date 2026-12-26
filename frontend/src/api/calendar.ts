/** The shared calendar (worker routes/calendar.ts, docs/CALENDAR.md). */
import { API_BASE, authEvents, getAuthHeaders } from './client';
import type { DateEntry, HoursMode, Trip, WeeklyHours } from '@shared/calendar';
import type { ScheduledLesson } from './scheduledLessons';

export interface OwnCalendar {
  home_zone: string | null;
  trips: Trip[];
  weekly: WeeklyHours[];
  dates: DateEntry[];
}
export interface CalendarPair {
  relationship_id: string;
  my_role: 'tutor' | 'student';
  other_user_id: string;
  name: string;
  picture_url: string | null;
  zone: string | null;
  awaiting_me: number;
  next_lesson_at: string | null;
}
export interface MyCalendar {
  me: OwnCalendar;
  pairs: CalendarPair[];
  now: string;
}
interface IsoSpan {
  start: string;
  end: string;
}
export interface CalendarSide {
  id: string;
  name: string;
  picture_url: string | null;
  /** Has said anything about when they are free. */
  said: boolean;
  zones: (IsoSpan & { zone: string | null })[];
  free: IsoSpan[];
}
export interface LessonRequest {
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
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn' | 'closed';
  asked_by_me: boolean;
  proposed_by_me: boolean;
  awaiting_me: boolean;
}
export interface PairCalendar {
  relationship_id: string;
  my_role: 'tutor' | 'student';
  now: string;
  from: string;
  to: string;
  me: CalendarSide;
  them: CalendarSide;
  both: IsoSpan[];
  lessons: ScheduledLesson[];
  my_other_lessons: { starts_at: string; ends_at: string; relationship_id: string; name: string }[];
  requests: LessonRequest[];
}

/** A refusal with the server's reason; `outside_free_times` can be sent again with outside_ok. */
export class CalendarApiError extends Error {
  constructor(public status: number, message: string, public code: string | null) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api${path}`, {
      method,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new CalendarApiError(0, 'No connection. Nothing was saved.', 'offline');
  }
  if (res.status === 401) {
    authEvents.onUnauthorized();
    throw new CalendarApiError(401, 'Please sign in again.', null);
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
  if (!res.ok || !data) throw new CalendarApiError(res.status, data?.error || 'Something went wrong. Try again.', data?.code ?? null);
  return data;
}

const id = encodeURIComponent;
type Mine = { me: OwnCalendar };

export const getMyCalendar = () => request<MyCalendar>('GET', '/calendar');
export const getPairCalendar = (relId: string, from: number, to: number) =>
  request<PairCalendar>('GET', `/relationships/${id(relId)}/calendar?from=${id(new Date(from).toISOString())}&to=${id(new Date(to).toISOString())}`);

export interface WeeklyInput {
  start: string;
  end: string;
  time_zone: string;
  follows?: boolean;
  relationship_id?: string | null;
}
/** `replace_ids`: my entries these take the place of (editing a line of several days). */
export const addWeekly = (b: WeeklyInput & { weekdays: number[]; replace_ids?: string[] }) => request<Mine>('POST', '/calendar/weekly', b);
export type DateInput = { kind: 'free' | 'busy'; relationship_id?: string | null; time_zone?: string } & (
  | { starts_at: string; ends_at: string }
  | { date: string; end_date?: string | null; start?: string | null; end?: string | null }
);
export const addDate = (b: DateInput) => request<Mine & { id: string }>('POST', '/calendar/dates', b);
export const changeDate = (entryId: string, b: Partial<DateInput>) => request<Mine>('PATCH', `/calendar/dates/${id(entryId)}`, b);
export const removeEntry = (kind: 'weekly' | 'dates' | 'trips', entryId: string) => request<Mine>('DELETE', `/calendar/${kind}/${id(entryId)}`);

export const setHomeZone = (time_zone: string, hours: HoursMode) => request<Mine>('PUT', '/calendar/home', { time_zone, hours });
export interface TripInput {
  time_zone: string;
  start_date: string;
  end_date: string | null;
  hours: HoursMode;
}
export const addTrip = (b: TripInput) => request<Mine>('POST', '/calendar/trips', b);
export const changeTrip = (tripId: string, b: Partial<TripInput>) => request<Mine>('PATCH', `/calendar/trips/${id(tripId)}`, b);
export const arrived = (b: { time_zone: string; hours?: HoursMode; end_date?: string | null }) => request<Mine>('POST', '/calendar/arrived', b);

export interface TimeInput {
  starts_at: string;
  duration_minutes: number;
  note?: string | null;
  outside_ok?: boolean;
  /** The clock the time was chosen on: weekly repeats keep it. */
  time_zone?: string;
  /** Where this device is: saved as my home zone when there is none yet. */
  device_zone?: string;
}
export const bookLesson = (relId: string, b: TimeInput & { repeat_weekly_count?: number }) => request<{ lessons: ScheduledLesson[] }>('POST', `/relationships/${id(relId)}/scheduled-lessons`, b);
export const moveLesson = (lessonId: string, b: Partial<TimeInput>) => request<{ lesson: ScheduledLesson }>('PATCH', `/scheduled-lessons/${id(lessonId)}`, b);
export const cancelLesson = (lessonId: string) => request<{ success: true }>('DELETE', `/scheduled-lessons/${id(lessonId)}`);

export const askForLesson = (relId: string, b: ({ kind: 'book' } & TimeInput) | ({ kind: 'move'; lesson_id: string } & TimeInput) | { kind: 'cancel'; lesson_id: string; note?: string | null }) =>
  request<{ request: LessonRequest }>('POST', `/relationships/${id(relId)}/lesson-requests`, b);
export const answerRequest = (r: LessonRequest, answer: 'accept' | 'decline' | 'withdraw') => request<{ request: LessonRequest }>('POST', `/lesson-requests/${id(r.id)}/${answer}`, { rev: r.rev });
export const suggestTime = (r: LessonRequest, b: TimeInput) => request<{ request: LessonRequest }>('POST', `/lesson-requests/${id(r.id)}/suggest`, { rev: r.rev, ...b });
