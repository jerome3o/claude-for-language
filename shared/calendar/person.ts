/**
 * One person's calendar: where they are on a date, and when they are free (docs/CALENDAR.md).
 * Pure; ported to android-lab core/…/calendar/CalendarPerson.kt and parity-tested.
 *
 * - WHERE: a home zone (`users.time_zone`) plus trips (dates in a zone; no end = until they say so).
 * - WEEKLY HOURS are clock times on a weekday. They follow the person: on a date inside a trip they
 *   are read in the trip's zone, otherwise in the home zone. A trip can keep them at the same
 *   MOMENT instead (they stay on home time), and one entry can be tied to a zone for good.
 * - DATES are one continuous stretch, extra free time or not free. With times they are fixed in the
 *   zone they were given in; whole days mean the days where the person is then.
 * - Each date is expanded on its own, so a clock change never shifts anything.
 */
import { addDays, clockText, DAY_MINUTES, DAY_MS, dateAt, daysBetween, edgeAt, resolveWall, wallAt, weekdayOf } from './zones';
import { clipSpans, mergeSpans, subtractSpans, type Span } from './intervals';

/** During a trip the weekly hours keep their clock time there (`clock`) or stay on home time (`moment`). */
export type HoursMode = 'clock' | 'moment';

export interface Trip {
  id: string;
  time_zone: string;
  /** First and last day there; `end_date` null = no end known. */
  start_date: string;
  end_date: string | null;
  hours: HoursMode;
}

export interface WeeklyHours {
  id: string;
  /** 1 = Monday … 7 = Sunday: the day it starts on. */
  weekday: number;
  /** Minutes since midnight, 0–1439. */
  start_min: number;
  /** After start_min and at most a day later: 1560 = 02:00 the next morning. */
  end_min: number;
  /** The zone it was said in; what counts when `follows` is off or no home zone is known. */
  time_zone: string;
  /** On: the person's clock wherever they are that day. Off: always `time_zone`. */
  follows: boolean;
  /** Only for this pair; null = everyone. */
  relationship_id: string | null;
}

export interface DateEntry {
  id: string;
  kind: 'free' | 'busy';
  start_date: string;
  end_date: string;
  /** Both null = whole days. Otherwise from start_date + start_min to end_date + end_min (≤ 1440). */
  start_min: number | null;
  end_min: number | null;
  time_zone: string;
  relationship_id: string | null;
  /** When it was said (ISO): where two overlap, the later one counts. */
  set_at: string;
  /** The exact moments, when it was given as moments: a clock time that happens twice doesn't say which. */
  starts_at?: string | null;
  ends_at?: string | null;
}

export interface CalendarPerson {
  home_zone: string | null;
  trips: readonly Trip[];
  weekly: readonly WeeklyHours[];
  dates: readonly DateEntry[];
}

/** The trip a date falls in; of two, the one that starts later. */
export function tripOn(trips: readonly Trip[], date: string): Trip | null {
  let found: Trip | null = null;
  for (const t of trips) {
    if (t.start_date <= date && (t.end_date === null || t.end_date >= date) && (!found || t.start_date > found.start_date)) found = t;
  }
  return found;
}

/** Where the person is on a date, as they plan it; null when nothing is known. */
export const zoneOn = (p: Pick<CalendarPerson, 'home_zone' | 'trips'>, date: string): string | null => tripOn(p.trips, date)?.time_zone ?? p.home_zone;

/** The zone a weekly entry's clock times are read in on a date. */
export function weeklyZoneOn(p: Pick<CalendarPerson, 'home_zone' | 'trips'>, rule: Pick<WeeklyHours, 'follows' | 'time_zone'>, date: string): string {
  if (!rule.follows) return rule.time_zone;
  const trip = tripOn(p.trips, date);
  if (trip && trip.hours === 'clock') return trip.time_zone;
  return p.home_zone ?? rule.time_zone;
}

/** The trip under way at an instant (a trip's days are days there). */
export function tripAt(trips: readonly Trip[], ms: number): Trip | null {
  let found: Trip | null = null;
  for (const t of trips) {
    const here = dateAt(ms, t.time_zone);
    if (t.start_date <= here && (t.end_date === null || t.end_date >= here) && (!found || t.start_date > found.start_date)) found = t;
  }
  return found;
}
/** Where the person is at an instant. */
export const zoneAt = (p: Pick<CalendarPerson, 'home_zone' | 'trips'>, ms: number): string | null => tripAt(p.trips, ms)?.time_zone ?? p.home_zone;

export interface ZoneSpan extends Span {
  zone: string | null;
}
/** Where the person is over [from, to), in order: what the other one needs to show their local time. */
export function zoneSpans(p: Pick<CalendarPerson, 'home_zone' | 'trips'>, from: number, to: number): ZoneSpan[] {
  const cuts = [from];
  for (const t of p.trips) {
    cuts.push(edgeAt(t.start_date, 0, t.time_zone));
    if (t.end_date) cuts.push(edgeAt(addDays(t.end_date, 1), 0, t.time_zone));
  }
  const at = [...new Set(cuts.filter((c) => c >= from && c < to))].sort((a, b) => a - b);
  const out: ZoneSpan[] = [];
  at.forEach((start, i) => {
    const zone = zoneAt(p, start);
    const end = at[i + 1] ?? to;
    const last = out[out.length - 1];
    if (last && last.zone === zone) last.end = end;
    else out.push({ start, end, zone });
  });
  return out;
}
/** The zone of a moment in such a list (before the first / after the last: the nearest). */
export function zoneInSpans(spans: readonly ZoneSpan[], ms: number): string | null {
  if (!spans.length) return null;
  return (spans.find((s) => ms >= s.start && ms < s.end) ?? (ms < spans[0].start ? spans[0] : spans[spans.length - 1])).zone;
}

/** One weekly entry on one date, or null when the clock change swallows it. */
export function weeklyOn(p: Pick<CalendarPerson, 'home_zone' | 'trips'>, rule: WeeklyHours, date: string): Span | null {
  const zone = weeklyZoneOn(p, rule, date);
  const start = edgeAt(date, rule.start_min, zone);
  const end = edgeAt(date, rule.end_min, zone);
  return end > start ? { start, end } : null;
}

/** Every occurrence of a weekly entry that touches [from, to). */
export function weeklySpans(p: Pick<CalendarPerson, 'home_zone' | 'trips'>, rule: WeeklyHours, from: number, to: number): Span[] {
  const out: Span[] = [];
  // A date is at most 14 h away from UTC's, and an entry at most a day long.
  const first = dateAt(from - 2 * DAY_MS, 'UTC');
  const days = daysBetween(first, dateAt(to + 2 * DAY_MS, 'UTC'));
  for (let i = 0; i <= days; i++) {
    const d = addDays(first, i);
    if (weekdayOf(d) !== rule.weekday) continue;
    const s = weeklyOn(p, rule, d);
    if (s && s.end > from && s.start < to) out.push(s);
  }
  return out;
}

export function dateEntrySpan(p: Pick<CalendarPerson, 'home_zone' | 'trips'>, e: DateEntry): Span | null {
  if (e.starts_at && e.ends_at) {
    const [start, end] = [Date.parse(e.starts_at), Date.parse(e.ends_at)];
    return end > start ? { start, end } : null;
  }
  const whole = e.start_min === null || e.end_min === null;
  const start = edgeAt(e.start_date, whole ? 0 : e.start_min!, whole ? zoneOn(p, e.start_date) ?? e.time_zone : e.time_zone);
  const end = edgeAt(e.end_date, whole ? DAY_MINUTES : e.end_min!, whole ? zoneOn(p, e.end_date) ?? e.time_zone : e.time_zone);
  return end > start ? { start, end } : null;
}

const concerns = (relationshipId: string | null, e: { relationship_id: string | null }) => e.relationship_id === null || e.relationship_id === relationshipId;

/**
 * When the person is free for this pair in [from, to): their weekly hours, then every dated entry
 * in the order they were said, without the times in `booked` (lessons with anyone).
 */
export function freeSpans(p: CalendarPerson, relationshipId: string | null, from: number, to: number, booked: readonly Span[] = []): Span[] {
  let free = mergeSpans(p.weekly.filter((w) => concerns(relationshipId, w)).flatMap((w) => weeklySpans(p, w, from, to)));
  const dates = p.dates.filter((d) => concerns(relationshipId, d)).sort((a, b) => (a.set_at < b.set_at ? -1 : a.set_at > b.set_at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const d of dates) {
    const span = dateEntrySpan(p, d);
    if (!span) continue;
    free = d.kind === 'free' ? mergeSpans([...free, span]) : subtractSpans(free, [span]);
  }
  return clipSpans(subtractSpans(free, booked), from, to);
}

/**
 * Has the person said anything about when they are free for this pair, from `today` on? Until then
 * nothing is "outside" it. It is about the person, not about the weeks being looked at: with one free
 * Saturday given, every other time is outside.
 */
export const hasSaidWhen = (p: CalendarPerson, relationshipId: string | null, today: string): boolean =>
  p.weekly.some((w) => concerns(relationshipId, w)) || p.dates.some((d) => d.kind === 'free' && d.end_date >= today && concerns(relationshipId, d));

/** "18:00–21:00", "22:00–02:00". */
export const weeklyText = (w: Pick<WeeklyHours, 'start_min' | 'end_min'>): string => `${clockText(w.start_min)}–${w.end_min === DAY_MINUTES ? '24:00' : clockText(w.end_min)}`;

/** Weekly entries that differ only in their day, as one line: "Mon–Fri 16:00–20:30". In order of their first day. */
export function groupWeekly<T extends WeeklyHours>(weekly: readonly T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const w of [...weekly].sort((a, b) => a.weekday - b.weekday || a.start_min - b.start_min)) {
    const key = [w.start_min, w.end_min, w.follows, w.follows ? '' : w.time_zone, w.relationship_id ?? ''].join('|');
    groups.set(key, [...(groups.get(key) ?? []), w]);
  }
  return [...groups.values()];
}

// ---------------------------------------------------------------- a stretch someone picked

export interface PickedTime {
  start: number;
  end: number;
  /** The clock time asked for does not exist that day, so it moved forward. */
  skipped: boolean;
  /** It happens twice that day; the first one is meant. */
  twice: boolean;
}
/** A lesson at a clock time in a zone, `minutes` long. */
export function pickTime(date: string, startMin: number, minutes: number, zone: string): PickedTime {
  const r = resolveWall(date, startMin, zone);
  return { start: r.at, end: r.at + minutes * 60_000, skipped: r.kind === 'skipped', twice: r.kind === 'twice' };
}
/** A stretch of the grid (`endMin` ≤ 1440) as instants; null when the clock change leaves nothing of it. */
export function pickSpan(date: string, startMin: number, endMin: number, zone: string): Span | null {
  const start = edgeAt(date, startMin, zone);
  const end = edgeAt(date, endMin, zone);
  return end > start ? { start, end } : null;
}
/** A stretch picked on the calendar as weekly hours: the weekday and clock times it has on the person's own clock that day. */
export function spanAsWeekly(p: Pick<CalendarPerson, 'home_zone' | 'trips'>, span: Span, deviceZone: string): Pick<WeeklyHours, 'weekday' | 'start_min' | 'end_min'> {
  const own = { follows: true, time_zone: deviceZone };
  const zone = weeklyZoneOn(p, own, dateAt(span.start, weeklyZoneOn(p, own, dateAt(span.start, deviceZone))));
  const s = wallAt(span.start, zone);
  const e = wallAt(span.end, zone);
  const end = e.minutes + (e.date > s.date ? DAY_MINUTES : 0);
  return { weekday: weekdayOf(s.date), start_min: s.minutes, end_min: end > s.minutes ? end : s.minutes + Math.round((span.end - span.start) / 60_000) };
}
/** Instants as a dated entry in a zone (what a drag on the grid saves). */
export function spanAsEntry(span: Span, zone: string): { start_date: string; start_min: number; end_date: string; end_min: number } {
  const s = wallAt(span.start, zone);
  const e = wallAt(span.end, zone);
  return e.minutes === 0
    ? { start_date: s.date, start_min: s.minutes, end_date: addDays(e.date, -1), end_min: DAY_MINUTES }
    : { start_date: s.date, start_min: s.minutes, end_date: e.date, end_min: e.minutes };
}
