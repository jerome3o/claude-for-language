/**
 * Scheduled lessons (worker routes/scheduled-lessons.ts, docs/VIDEO_CALLS.md "Scheduled lessons"):
 * the slots that decide when the "📞 Lesson with <name> now · Join" banner shows.
 */

import { API_BASE, getAuthHeaders, authEvents } from './client';
import type { ScheduledLessonLike } from '@shared/calls';

const API_PATH = `${API_BASE}/api`;

export interface ScheduledLesson extends ScheduledLessonLike {
  tutor_id: string;
  student_id: string;
  ends_at: string;
  note: string | null;
  series_id: string | null;
  my_role: 'tutor' | 'student';
  other_user_id: string;
  other_user_name: string | null;
}

export interface NewScheduledLesson {
  /** UTC ISO. */
  starts_at: string;
  duration_minutes?: number;
  note?: string | null;
  /** 1 = just this lesson; N = this one and the next N − 1 weeks. */
  repeat_weekly_count?: number;
  /** The planner's IANA zone, so weekly repeats keep the wall-clock time across DST. */
  time_zone?: string;
  /** Where this device is: saved as the tutor's home zone when there is none yet. */
  device_zone?: string;
  /** The tutor has seen that it is outside the free times the two shared. */
  outside_ok?: boolean;
}

/** Why the server didn't: `outside_free_times` (can be sent again with outside_ok), `taken`, … */
export class LessonRefusedError extends Error {
  constructor(message: string, public code: string | null) {
    super(message);
  }
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_PATH}${url}`, {
    ...options,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders(), ...(options?.headers as Record<string, string> | undefined) },
  });
  if (response.status === 401) {
    authEvents.onUnauthorized();
    throw new Error('Unauthorized');
  }
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Unknown error' }));
    throw new LessonRefusedError(error.error || `HTTP ${response.status}`, error.code ?? null);
  }
  return response.json();
}

/** Mine, either side, every relationship; not ended yet. */
export async function listMyScheduledLessons(): Promise<ScheduledLesson[]> {
  return (await request<{ lessons: ScheduledLesson[] }>('/scheduled-lessons')).lessons;
}

export async function listRelationshipScheduledLessons(relId: string): Promise<ScheduledLesson[]> {
  return (await request<{ lessons: ScheduledLesson[] }>(`/relationships/${encodeURIComponent(relId)}/scheduled-lessons`)).lessons;
}

export async function scheduleLessons(relId: string, input: NewScheduledLesson): Promise<ScheduledLesson[]> {
  return (await request<{ lessons: ScheduledLesson[] }>(`/relationships/${encodeURIComponent(relId)}/scheduled-lessons`, { method: 'POST', body: JSON.stringify(input) })).lessons;
}

export async function deleteScheduledLesson(id: string): Promise<void> {
  await request<{ success: true }>(`/scheduled-lessons/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** The planner's own IANA time zone, when the browser knows it. */
export function deviceTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}
