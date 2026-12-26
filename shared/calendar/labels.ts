/**
 * How times read: always in the viewer's zone, with the other person's local time beside them
 * ("Tue 19:00 · 03:00 Wed for Ana"). Pure; ported to core/…/calendar/CalendarLabels.kt. The clock
 * is 24-hour everywhere: two zones side by side leave no room for an am / pm mistake.
 */
import { clockText, DAY_MINUTES, dateAt, dateMs, daysBetween, edgeAt, addDays, offsetMs, wallAt, weekdayOf, zoneCity } from './zones';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAYS_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const weekdayName = (weekday: number, long = false): string => (long ? WEEKDAYS_LONG : WEEKDAYS)[weekday - 1] ?? '';
/** "Tuesdays", "Mon–Fri", "Tue, Thu", "Every day". */
export function weekdaysText(days: readonly number[]): string {
  const d = [...new Set(days)].sort((a, b) => a - b);
  if (d.length === 7) return 'Every day';
  if (d.length === 1) return `${weekdayName(d[0], true)}s`;
  const run = d.length > 2 && d[d.length - 1] - d[0] === d.length - 1;
  return run ? `${weekdayName(d[0])}–${weekdayName(d[d.length - 1])}` : d.map((x) => weekdayName(x)).join(', ');
}
/** "6 Jan". */
export function dayMonth(date: string): string {
  const d = new Date(dateMs(date));
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
/** "Tue 6 Jan". */
export const dateText = (date: string): string => `${weekdayName(weekdayOf(date))} ${dayMonth(date)}`;
/** "Today", "Tomorrow", "Tue 6 Jan" (with the year when it isn't this one). */
export function dateTextFrom(date: string, today: string): string {
  const n = daysBetween(today, date);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  return date.slice(0, 4) === today.slice(0, 4) || (n > 0 && n < 90) ? dateText(date) : `${dateText(date)} ${date.slice(0, 4)}`;
}
/** "5–11 Jan", "29 Dec – 4 Jan". */
export function weekText(dates: readonly string[]): string {
  const a = dates[0];
  const b = dates[dates.length - 1];
  return a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))}–${dayMonth(b)}` : `${dayMonth(a)} – ${dayMonth(b)}`;
}
export const clockAt = (ms: number, zone: string): string => clockText(wallAt(ms, zone).minutes);

/** People sleep: from 23:00 to 07:00 a time is flagged. */
export const NIGHT_START_MIN = 23 * 60;
export const NIGHT_END_MIN = 7 * 60;
/** Does any of [start, end) fall in the night of `zone`? */
export function inNight(start: number, end: number, zone: string): boolean {
  const w = wallAt(start, zone);
  if (w.minutes >= NIGHT_START_MIN || w.minutes < NIGHT_END_MIN) return true;
  return end > edgeAt(w.date, NIGHT_START_MIN, zone);
}

export interface TwoTimes {
  /** "Tue 6 Jan, 19:00–20:00" in the viewer's zone. */
  mine: string;
  /** "03:00–04:00 Wed for Ana"; "same time for Ana"; null when their zone isn't known. */
  theirs: string | null;
  /** It is another date there: −1 the day before, 1 the day after. */
  day_shift: number;
  their_night: boolean;
  my_night: boolean;
}

/** The one way a stretch of time is written for two people. `now` gives "Today" / "Tomorrow". */
export function twoTimes(start: number, end: number, myZone: string, theirZone: string | null, theirName: string, now: number): TwoTimes {
  const my = wallAt(start, myZone);
  const mine = `${dateTextFrom(my.date, dateAt(now, myZone))}, ${rangeClock(start, end, myZone)}`;
  const my_night = inNight(start, end, myZone);
  if (!theirZone) return { mine, theirs: null, day_shift: 0, their_night: false, my_night };
  const same = offsetMs(start, myZone) === offsetMs(start, theirZone);
  const their = wallAt(start, theirZone);
  const shift = daysBetween(my.date, their.date);
  return {
    mine,
    theirs: same ? `same time for ${theirName}` : `${rangeClock(start, end, theirZone)}${shift ? ` ${weekdayName(weekdayOf(their.date))}` : ''} for ${theirName}`,
    day_shift: shift,
    their_night: inNight(start, end, theirZone),
    my_night,
  };
}
/** "19:00–20:00". */
export function rangeClock(start: number, end: number, zone: string): string {
  return `${clockAt(start, zone)}–${clockAt(end, zone)}`;
}
/** The full form for a reply that must leave no doubt: "Tue 6 Jan 2027, 19:00–20:00 London time". */
export function fullTime(start: number, end: number, zone: string): string {
  const w = wallAt(start, zone);
  return `${dateText(w.date)} ${w.date.slice(0, 4)}, ${rangeClock(start, end, zone)} ${zoneTime(zone)}`;
}
/** "London time", "UTC". */
export const zoneTime = (zone: string): string => (zone === 'UTC' ? 'UTC' : `${zoneCity(zone)} time`);

/** "until Sun 10 Jan" / "3 Jan – 10 Jan" / "since 3 Jan". */
export function tripText(start: string, end: string | null, today: string): string {
  if (!end) return start <= today ? `since ${dayMonth(start)}` : `from ${dayMonth(start)}`;
  return start <= today ? `until ${dateText(end)}` : start === end ? dateText(start) : `${dayMonth(start)} – ${dayMonth(end)}`;
}

// ---------------------------------------------------------------- the grid

export interface DayBlock {
  start: number;
  end: number;
  /** Where it sits on the day's clock, 0–1440. */
  from_min: number;
  to_min: number;
}
/**
 * The parts of `spans` on one calendar day of `zone`, placed by what the clock reads there. In an
 * hour that happens twice the clock runs over the same place again; a block is then drawn as long
 * as it lasts.
 */
export function dayBlocks<T extends { start: number; end: number }>(spans: readonly T[], date: string, zone: string): (DayBlock & { source: T })[] {
  const day = { start: edgeAt(date, 0, zone), end: edgeAt(addDays(date, 1), 0, zone) };
  return spans.flatMap((source) => {
    const start = Math.max(source.start, day.start);
    const end = Math.min(source.end, day.end);
    if (end <= start) return [];
    const from_min = wallAt(start, zone).minutes;
    let to_min = end === day.end ? DAY_MINUTES : wallAt(end, zone).minutes;
    if (to_min <= from_min) to_min = Math.min(DAY_MINUTES, from_min + Math.round((end - start) / 60_000));
    return [{ start, end, from_min, to_min, source }];
  });
}
