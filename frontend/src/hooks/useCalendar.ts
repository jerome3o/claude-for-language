/**
 * The shared calendar's data (docs/CALENDAR.md): my own entries and pairs, and one pair's calendar.
 *
 * Offline-first for reading: the last copy of each is kept on the device (localStorage, per
 * account) and shown at once. A pair that has ended answers 404: its copy is dropped with it.
 */
import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, answeredStill, canonicalZone, DAY_MS, edgeAt, travelQuestion, type TravelQuestion } from '@shared/calendar';
import { CalendarApiError, getMyCalendar, getPairCalendar, type MyCalendar, type OwnCalendar, type PairCalendar } from '../api/calendar';
import { readCalendarCopy as read, writeCalendarCopy as write } from '../services/calendarCopies';
import { useAuth } from '../contexts/AuthContext';
import { useNetwork } from '../contexts/NetworkContext';
import { SCHEDULED_LESSONS_KEY } from './useScheduledLessons';

export const CALENDAR_KEY = ['calendar'] as const;
export function useMyCalendar(): { data: MyCalendar | undefined; error: Error | null } {
  const { user, isAuthenticated } = useAuth();
  const { isOnline } = useNetwork();
  const me = user?.id ?? '';
  const q = useQuery({
    queryKey: [...CALENDAR_KEY, 'mine', me],
    queryFn: async () => {
      const data = await getMyCalendar();
      write(`${me}:mine`, data);
      return data;
    },
    enabled: isAuthenticated && !!me && isOnline,
    initialData: () => read<MyCalendar>(`${me}:mine`),
    initialDataUpdatedAt: 0,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  return { data: q.data, error: q.error };
}

/** The stretch one copy covers: from the week before to five weeks on, so the next weeks open at once. */
function windowFor(monday: string, zone: string): { key: string; from: number; to: number } {
  return { key: monday, from: edgeAt(addDays(monday, -7), 0, zone) - DAY_MS, to: edgeAt(addDays(monday, 35), 0, zone) + DAY_MS };
}

/** One pair's calendar around the week that starts on `monday`. */
export function usePairCalendar(relId: string, monday: string, thisMonday: string, zone: string): { data: PairCalendar | undefined; error: CalendarApiError | null; loading: boolean } {
  const { user, isAuthenticated } = useAuth();
  const { isOnline } = useNetwork();
  const queryClient = useQueryClient();
  const me = user?.id ?? '';
  // The weeks right after this one come with it.
  const near = monday >= thisMonday && monday < addDays(thisMonday, 28);
  const w = windowFor(near ? thisMonday : monday, zone);
  const copy = `${me}:${relId}`;
  const covers = (d: PairCalendar | undefined) => (d && Date.parse(d.from) <= edgeAt(monday, 0, zone) && Date.parse(d.to) >= edgeAt(addDays(monday, 7), 0, zone) ? d : undefined);
  const q = useQuery({
    queryKey: [...CALENDAR_KEY, 'pair', me, relId, w.key, zone],
    queryFn: async () => {
      try {
        const data = await getPairCalendar(relId, w.from, w.to);
        if (near) write(copy, data);
        return data;
      } catch (err) {
        if (err instanceof CalendarApiError && err.status === 404) {
          write(copy, null);
          queryClient.setQueryData([...CALENDAR_KEY, 'pair', me, relId, w.key, zone], undefined);
        }
        throw err;
      }
    },
    enabled: isAuthenticated && !!me && isOnline,
    initialData: () => covers(read<PairCalendar>(copy)),
    initialDataUpdatedAt: 0,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: (n, err) => n < 1 && !(err instanceof CalendarApiError && err.status > 0),
  });
  const gone = q.error instanceof CalendarApiError && q.error.status === 404;
  return { data: gone ? undefined : q.data, error: q.error as CalendarApiError | null, loading: !q.data && q.fetchStatus !== 'idle' };
}

/** After any change: everything that shows lesson or free times. */
export function useRefreshCalendar(): () => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: CALENDAR_KEY }), queryClient.invalidateQueries({ queryKey: SCHEDULED_LESSONS_KEY })]);
  }, [queryClient]);
}

/** A push about lesson times arrived while the app is open (public/push-sw.js posts it to the page). */
export function useCalendarPushes(): void {
  const refresh = useRefreshCalendar();
  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'push' && e.data?.data?.type === 'lesson_calendar') void refresh();
    };
    sw.addEventListener('message', onMessage);
    return () => sw.removeEventListener('message', onMessage);
  }, [refresh]);
}

const deviceZoneNow = () => {
  try {
    return canonicalZone(new Intl.DateTimeFormat().resolvedOptions().timeZone) ?? 'UTC';
  } catch {
    return 'UTC';
  }
};
/** Where this device is. Looked up again whenever the app comes back to the front: it may have flown. */
export function useDeviceZone(): string {
  const [zone, setZone] = useState(deviceZoneNow);
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible') setZone(deviceZoneNow());
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, []);
  return zone;
}

/** "You're in Tokyo now" (shared/calendar/travel.ts): the open question on this device, and how to close it. */
export function useTravelQuestion(own: OwnCalendar | undefined): [TravelQuestion | null, (key: string) => void] {
  const { user } = useAuth();
  const zone = useDeviceZone();
  const key = `${user?.id ?? ''}:travel-asked`;
  const [answered, setAnswered] = useState<readonly string[]>(() => read<string[]>(key) ?? []);
  const save = useCallback(
    (next: readonly string[]) => {
      setAnswered(next);
      write(key, next);
    },
    [key]
  );
  const now = Date.now();
  const still = own ? answeredStill(own, zone, now, answered) : answered;
  useEffect(() => {
    if (still !== answered) save(still);
  }, [still, answered, save]);
  return [own ? travelQuestion(own, zone, now, still) : null, (k) => save([...answered.filter((x) => x !== k), k].slice(-10))];
}
