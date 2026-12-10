/**
 * My scheduled lessons (either side, every relationship; `GET /api/scheduled-lessons`), shared by
 * the "📞 Lesson with <name> now · Join" banner and the "Next lesson" lines.
 *
 * Offline-first: the last list is kept on the device (localStorage, per account), so the banner
 * still shows on the train; it is refreshed every 5 minutes while online and visible, and at once
 * after the tutor changes a slot (the mutations invalidate SCHEDULED_LESSONS_KEY).
 */

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listMyScheduledLessons, type ScheduledLesson } from '../api/scheduledLessons';
import { useAuth } from '../contexts/AuthContext';
import { useNetwork } from '../contexts/NetworkContext';

export const SCHEDULED_LESSONS_KEY = ['scheduled-lessons'] as const;
const MINE_KEY = [...SCHEDULED_LESSONS_KEY, 'mine'] as const;
const POLL_MS = 5 * 60_000;

const storageKey = (userId: string) => `scheduled-lessons:${userId}`;

function readCached(userId: string | undefined): ScheduledLesson[] | undefined {
  if (!userId) return undefined;
  try {
    const raw = localStorage.getItem(storageKey(userId));
    const parsed = raw ? JSON.parse(raw) : undefined;
    return Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function writeCached(userId: string, lessons: ScheduledLesson[]): void {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(lessons));
  } catch {
    /* storage full / blocked: the banner just needs the network then */
  }
}

export function useScheduledLessons(): ScheduledLesson[] {
  const { user, isAuthenticated } = useAuth();
  const { isOnline } = useNetwork();
  const userId = user?.id;
  const query = useQuery({
    queryKey: [...MINE_KEY, userId ?? ''],
    queryFn: async () => {
      const lessons = await listMyScheduledLessons();
      if (userId) writeCached(userId, lessons);
      return lessons;
    },
    enabled: isAuthenticated && !!userId && isOnline,
    initialData: () => readCached(userId),
    initialDataUpdatedAt: 0,
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 60_000,
    retry: 1,
  });
  if (!isAuthenticated || !userId) return [];
  return query.data ?? readCached(userId) ?? [];
}

/** The current time, ticking every `everyMs` (the banner opens 10 minutes before a lesson without a refetch). */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [everyMs]);
  return now;
}
