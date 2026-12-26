/**
 * Time-zone arithmetic for the shared calendar (docs/CALENDAR.md "Time zones"). Pure; ported to
 * android-lab core/…/calendar/CalendarZones.kt and parity-tested.
 *
 * The one primitive is `offsetMs` (what the zone's clocks read minus UTC, at an instant); all the
 * rest is built on it, so both apps, the server and the MCP tools agree. No offset is ever stored.
 *
 * The two awkward cases have one rule each:
 * - a clock time that DOES NOT EXIST (clocks go forward): a single time moves forward by the jump
 *   (02:30 → 03:30, `instantAt`); the edge of a range stops at the jump itself (`edgeAt`), so "free
 *   01:00–03:00" on that night is simply one hour shorter;
 * - a clock time that happens TWICE (clocks go back) means the first one.
 */

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
export const DAY_MINUTES = 1440;

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(zone, f);
  }
  return f;
}

/** Clock time − UTC in ms, in `zone` at the instant `ms`. */
export function offsetMs(ms: number, zone: string): number {
  const p: Record<string, number> = {};
  for (const part of formatter(zone).formatToParts(new Date(ms))) p[part.type] = Number(part.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/**
 * The zone as we store it, or null. IANA region names only ("Europe/London"; "UTC" for a browser
 * that hides its zone): a fixed offset ("+08:00", "Etc/GMT-8", "EST") would go wrong at the next
 * clock change. The runtime's own spelling is kept, because java.time is case-sensitive.
 */
export function canonicalZone(zone: unknown): string | null {
  if (typeof zone !== 'string') return null;
  const z = zone.trim();
  // Abbreviations are fixed offsets too, and rarely what was meant ("EST" is Panama, not New York).
  if (!z || z.length > 64 || /^(EST|MST|HST)$/i.test(z)) return null;
  let name: string;
  try {
    name = new Intl.DateTimeFormat('en-US', { timeZone: z }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
  if (/^(Etc\/)?(UTC|UCT|GMT|Universal|Zulu|Greenwich)$/.test(name)) return 'UTC';
  return /^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(name) && !/^(Etc\/|GMT[+-])/.test(name) ? name : null;
}

// ---------------------------------------------------------------- dates (YYYY-MM-DD)

const pad = (n: number) => String(n).padStart(2, '0');

/** The UTC midnight of a date key; NaN when it is not a real date. */
export function dateMs(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!m) return NaN;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dateKey(ms) === date ? ms : NaN;
}
/** Dates stop at the last one four digits can say, so they always compare as text and none is ever "NaN". */
const FIRST_DATE_MS = Date.UTC(1000, 0, 1);
const LAST_DATE_MS = Date.UTC(9999, 11, 31);
function dateKey(utcMs: number): string {
  const d = new Date(Math.min(Math.max(utcMs, FIRST_DATE_MS), LAST_DATE_MS));
  return `${String(d.getUTCFullYear()).padStart(4, '0')}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
export const isDateKey = (date: unknown): date is string => typeof date === 'string' && Number.isFinite(dateMs(date));
export const addDays = (date: string, days: number): string => dateKey(dateMs(date) + days * DAY_MS);
/** Whole days from `a` to `b`. */
export const daysBetween = (a: string, b: string): number => Math.round((dateMs(b) - dateMs(a)) / DAY_MS);
/** 1 = Monday … 7 = Sunday. */
export function weekdayOf(date: string): number {
  return new Date(dateMs(date)).getUTCDay() || 7;
}
/** The Monday-to-Sunday week holding `date`. */
export function weekDates(date: string): string[] {
  const monday = addDays(date, 1 - weekdayOf(date));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** "18:30" → 1110; "24:00" → 1440; null when it isn't a time. */
export function parseClock(time: unknown): number | null {
  const m = typeof time === 'string' ? /^(\d{1,2}):(\d{2})$/.exec(time.trim()) : null;
  if (!m) return null;
  const min = Number(m[1]) * 60 + Number(m[2]);
  return Number(m[2]) < 60 && min <= DAY_MINUTES ? min : null;
}
/** 1110 → "18:30" (past midnight wraps: 1500 → "01:00"). */
export function clockText(minutes: number): string {
  const m = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

// ---------------------------------------------------------------- clock ↔ instant

export interface WallTime {
  date: string;
  /** Minutes since the clock's midnight, 0–1439. */
  minutes: number;
}

/** What the clocks in `zone` read at `ms`. */
export function wallAt(ms: number, zone: string): WallTime {
  const local = ms + offsetMs(ms, zone);
  const day = Math.floor(local / DAY_MS) * DAY_MS;
  return { date: dateKey(day), minutes: Math.floor((local - day) / MINUTE_MS) };
}
export const dateAt = (ms: number, zone: string): string => wallAt(ms, zone).date;

export interface WallResolution {
  kind: 'once' | 'skipped' | 'twice';
  /** The instant a single time means: the first of two; moved forward by the jump when skipped. */
  at: number;
  /** The same as `at`, except the moment of the jump when skipped. */
  edge: number;
  /** The second instant of a time that happens twice, else `at`. */
  last: number;
}

/** A clock time in a zone. `minutes` may run past 1440 (the small hours of the next day). */
export function resolveWall(date: string, minutes: number, zone: string): WallResolution {
  const wall = dateMs(date) + minutes * MINUTE_MS;
  const before = offsetMs(wall - DAY_MS, zone);
  const after = offsetMs(wall + DAY_MS, zone);
  const valid = [wall - before, wall - after].filter((t, i, all) => all.indexOf(t) === i && offsetMs(t, zone) === wall - t).sort((a, b) => a - b);
  if (valid.length === 1) return { kind: 'once', at: valid[0], edge: valid[0], last: valid[0] };
  if (valid.length === 2) return { kind: 'twice', at: valid[0], edge: valid[0], last: valid[1] };
  // Skipped: the jump lies in (wall − after, wall − before]; find its first millisecond.
  let lo = wall - Math.max(before, after);
  let hi = wall - Math.min(before, after);
  const target = offsetMs(hi, zone);
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (offsetMs(mid, zone) === target) hi = mid;
    else lo = mid;
  }
  return { kind: 'skipped', at: wall - before, edge: hi, last: wall - before };
}
/** The instant of one clock time ("a lesson at 19:00"). */
export const instantAt = (date: string, minutes: number, zone: string): number => resolveWall(date, minutes, zone).at;
/** The instant where a range begins or ends ("free from 19:00"). */
export const edgeAt = (date: string, minutes: number, zone: string): number => resolveWall(date, minutes, zone).edge;

/** A calendar day in a zone as [start, end): 23, 24, 25 (or 23½, 24½) hours. */
export function dayRange(date: string, zone: string): { start: number; end: number } {
  return { start: edgeAt(date, 0, zone), end: edgeAt(date, DAY_MINUTES, zone) };
}

export interface ClockChange {
  at: number;
  /** +60: clocks go forward an hour; −30: back half an hour. */
  minutes: number;
}
/** The clock changes of a zone in [from, to). */
export function clockChanges(zone: string, from: number, to: number): ClockChange[] {
  const out: ClockChange[] = [];
  let t = from;
  let off = offsetMs(t, zone);
  while (t < to) {
    const next = Math.min(to, t + DAY_MS);
    const o = offsetMs(next, zone);
    if (o !== off) {
      let lo = t;
      let hi = next;
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (offsetMs(mid, zone) === off) lo = mid;
        else hi = mid;
      }
      if (hi < to) out.push({ at: hi, minutes: Math.round((o - off) / MINUTE_MS) });
    }
    t = next;
    off = o;
  }
  return out;
}

const sameClocks = new Map<string, boolean>();
/**
 * Do two zones show the same clock for a year from `from`'s day on? Paris and Berlin do; London and
 * Abidjan only in winter. Every day at noon UTC, so that zones changing their clocks a few days
 * apart (Jerusalem and Athens) are never the same, whatever day it is asked.
 */
export function sameClock(a: string, b: string, from: number): boolean {
  if (a === b) return true;
  const day = Math.floor(from / DAY_MS);
  const key = `${a}|${b}|${day}`;
  const known = sameClocks.get(key);
  if (known !== undefined) return known;
  let same = true;
  for (let d = 0; same && d <= 371; d++) {
    const t = (day + d) * DAY_MS + 12 * HOUR_MS;
    same = offsetMs(t, a) === offsetMs(t, b);
  }
  if (sameClocks.size > 2000) sameClocks.clear();
  sameClocks.set(key, same);
  return same;
}

// ---------------------------------------------------------------- names

/** Zone names browsers still report under an old spelling. */
const MODERN: Record<string, string> = { Calcutta: 'Kolkata', Katmandu: 'Kathmandu', Saigon: 'Ho Chi Minh City', Ho_Chi_Minh: 'Ho Chi Minh City', Rangoon: 'Yangon', Kiev: 'Kyiv', Lord_Howe: 'Lord Howe Island' };

/** "Asia/Shanghai" → "Shanghai", "America/Argentina/Buenos_Aires" → "Buenos Aires". */
export function zoneCity(zone: string): string {
  const last = zone.split('/').pop() ?? zone;
  return MODERN[last] ?? last.replace(/_/g, ' ');
}

/** "7 h", "5 h 45", "30 min". */
export function spanText(minutes: number): string {
  const m = Math.abs(minutes);
  const h = Math.floor(m / 60);
  if (!h) return `${m} min`;
  return m % 60 ? `${h} h ${m % 60}` : `${h} h`;
}

/** How far `theirs` is ahead of `mine` at an instant, in minutes. */
export const minutesAhead = (mine: string, theirs: string, at: number): number => Math.round((offsetMs(at, theirs) - offsetMs(at, mine)) / MINUTE_MS);
/** "8 h ahead of you", "5 h 45 behind you", "same time as you". */
export function aheadText(mine: string, theirs: string, at: number): string {
  const m = minutesAhead(mine, theirs, at);
  return m === 0 ? 'same time as you' : `${spanText(m)} ${m > 0 ? 'ahead of' : 'behind'} you`;
}
