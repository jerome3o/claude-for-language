/**
 * "You seem to be in Tokyo now": when to ask, and what the two answers mean (docs/CALENDAR.md
 * "Travel"). Pure; ported to core/…/calendar/CalendarTravel.kt.
 *
 * The device only ever ASKS. What is shown follows the device in hand; where the person lives and
 * where they are changes when they say so. The question is asked once per (where we thought they
 * were → where this device is): `key` is remembered on the device whatever the answer, until the
 * two agree again (`answeredStill`), so the next journey is a new question.
 */
import { addDays, dateAt, sameClock, weekdayOf } from './zones';
import { tripAt, weeklyOn, weeklyZoneOn, zoneAt, type CalendarPerson } from './person';
import { rangeClock, weekdayName, zoneTime } from './labels';

export type TravelQuestionKind =
  /** No home zone yet: is this it? */
  | 'home'
  /** Somewhere new: same clock time or same moment? */
  | 'moved'
  /** Back in the home zone while a trip is still running. */
  | 'back'
  /** Already in the zone of a trip that starts within a week. */
  | 'early';

export interface TravelQuestion {
  kind: TravelQuestionKind;
  key: string;
  /** Where the device is. */
  zone: string;
  /** Where the calendar thought they were (null: nowhere yet). */
  expected: string | null;
  trip_id: string | null;
  /** The next weekly hours under each answer, in the device's clock; null without weekly hours. */
  example: { clock: string; moment: string; before: string } | null;
}

export function travelQuestion(p: CalendarPerson, deviceZone: string, now: number, answered: readonly string[]): TravelQuestion | null {
  const expected = zoneAt(p, now);
  const key = `${expected ?? ''}>${deviceZone}`;
  if (answered.includes(key)) return null;
  const q = { key, zone: deviceZone, expected };
  if (!expected) return { ...q, kind: 'home', trip_id: null, example: null };
  if (sameClock(expected, deviceZone, now)) return null;
  const trip = tripAt(p.trips, now);
  if (trip && p.home_zone && sameClock(p.home_zone, deviceZone, now)) return { ...q, kind: 'back', trip_id: trip.id, example: null };
  const today = dateAt(now, deviceZone);
  const planned = p.trips.filter((t) => t.start_date > today && t.start_date <= addDays(today, 7) && sameClock(t.time_zone, deviceZone, now)).sort((a, b) => (a.start_date < b.start_date ? -1 : 1))[0];
  if (planned) return { ...q, kind: 'early', trip_id: planned.id, example: null };
  return { ...q, kind: 'moved', trip_id: trip?.id ?? null, example: travelExample(p, expected, deviceZone, now) };
}

/** The answered questions worth remembering: none once the device is where the calendar says they are. */
export function answeredStill(p: CalendarPerson, deviceZone: string, now: number, answered: readonly string[]): readonly string[] {
  const expected = zoneAt(p, now);
  return answered.length && expected && sameClock(expected, deviceZone, now) ? [] : answered;
}

/** The next weekly hours that follow the person: as they are, and what each answer makes of them. */
function travelExample(p: CalendarPerson, expected: string, deviceZone: string, now: number): TravelQuestion['example'] {
  const today = dateAt(now, expected);
  let best: { start: number; end: number; date: string; zone: string } | null = null;
  for (const w of p.weekly) {
    if (!w.follows) continue;
    for (let i = 1; i <= 7; i++) {
      const date = addDays(today, i);
      if (weekdayOf(date) !== w.weekday) continue;
      const s = weeklyOn(p, w, date);
      if (s && (!best || s.start < best.start)) best = { ...s, date, zone: weeklyZoneOn(p, w, date) };
    }
  }
  if (!best) return null;
  const clock = rangeClock(best.start, best.end, best.zone);
  const day = weekdayName(weekdayOf(best.date));
  return {
    before: `${day} ${clock} ${zoneTime(best.zone)}`,
    clock: `${day} ${clock}`,
    moment: `${weekdayName(weekdayOf(dateAt(best.start, deviceZone)))} ${rangeClock(best.start, best.end, deviceZone)}`,
  };
}

/**
 * The last day of a trip that ends now: yesterday there, so it is over at once whichever way they
 * flew; and before the first day of what follows. Null = it never really started: drop it.
 */
export function tripEndsBefore(trip: { start_date: string; time_zone: string }, now: number, nextStart: string | null = null): string | null {
  let end = addDays(dateAt(now, trip.time_zone), -1);
  if (nextStart && addDays(nextStart, -1) < end) end = addDays(nextStart, -1);
  return end >= trip.start_date ? end : null;
}

/** Trips can't overlap: the first of `trips` (other than `exceptId`) that shares a day with [start, end]. */
export function overlappingTrip<T extends { id: string; start_date: string; end_date: string | null }>(trips: readonly T[], start: string, end: string | null, exceptId?: string): T | null {
  return trips.find((t) => t.id !== exceptId && (end === null || t.start_date <= end) && (t.end_date === null || t.end_date >= start)) ?? null;
}
