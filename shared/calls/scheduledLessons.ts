/**
 * Scheduled lessons ("join the lesson" banner, docs/VIDEO_CALLS.md "Scheduled lessons").
 *
 * A tutor plans lesson slots for a relationship — just { start (UTC ISO), duration, note }.
 * From 10 minutes before the start until the end, both people see a slim banner "📞 Lesson
 * with Minghui now · Join" on every main screen; Home and the tutor's student page show
 * "Next lesson: Thu 9:00". No reminders, attendance or calendar: it only decides when to
 * show the banner.
 *
 * The time rules are pure and in ONE place: the web app (components/lessons/LessonBanner.tsx)
 * and the Lab app (core/…/calls/ScheduledLessons.kt, parity-tested) decide the same way.
 * Everything works in epoch milliseconds, so daylight-saving changes never move a window;
 * only `weeklyLessonStarts` (the server's "repeat weekly × N") deals with wall-clock time.
 */

/** The banner shows from this long before the start. */
export const LESSON_BANNER_LEAD_MS = 10 * 60_000;
/** A lesson's length unless the tutor says otherwise. */
export const DEFAULT_LESSON_MINUTES = 60;
export const MIN_LESSON_MINUTES = 5;
export const MAX_LESSON_MINUTES = 240;
/** "Repeat weekly × N": at most this many lessons in one go. */
export const MAX_WEEKLY_REPEAT = 26;
/** A note on a slot is a short line ("Chapter 8 + homework check"). */
export const MAX_LESSON_NOTE_CHARS = 500;

/** The fields of a `GET /api/scheduled-lessons` row the rules use. */
export interface ScheduledLessonLike {
  id: string;
  relationship_id: string;
  /** UTC ISO ("2026-12-10T09:00:00.000Z"). */
  starts_at: string;
  duration_minutes: number;
  /** The other person of the relationship, as the viewer sees them. */
  other_user_name?: string | null;
}

export type LessonBannerPhase = 'soon' | 'now';

export interface LessonBanner {
  lesson_id: string;
  relationship_id: string;
  phase: LessonBannerPhase;
  /** "Lesson with Minghui now" / "Lesson with Minghui in 5 min". */
  title: string;
  /** The other person's first name, when known. */
  name: string | null;
  start_ms: number;
  end_ms: number;
}

/** A stored / typed duration as whole minutes in range; anything unusable is the default. */
export function clampLessonMinutes(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_LESSON_MINUTES;
  return Math.min(MAX_LESSON_MINUTES, Math.max(MIN_LESSON_MINUTES, Math.round(n)));
}

/** The start as epoch ms; NaN when unreadable (such a slot never shows). */
export function lessonStartMs(lesson: Pick<ScheduledLessonLike, 'starts_at'>): number {
  if (typeof lesson.starts_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(lesson.starts_at)) return NaN;
  return Date.parse(lesson.starts_at);
}

export function lessonEndMs(lesson: Pick<ScheduledLessonLike, 'starts_at' | 'duration_minutes'>): number {
  return lessonStartMs(lesson) + clampLessonMinutes(lesson.duration_minutes) * 60_000;
}

/** Is the banner's window open: from LESSON_BANNER_LEAD_MS before the start until (not at) the end. */
export function lessonBannerOpen(lesson: Pick<ScheduledLessonLike, 'starts_at' | 'duration_minutes'>, now: number): boolean {
  const start = lessonStartMs(lesson);
  if (!Number.isFinite(start)) return false;
  return now >= start - LESSON_BANNER_LEAD_MS && now < lessonEndMs(lesson);
}

/** The first word of a display name ("Minghui Li" → "Minghui"; "王老师" stays). */
export function lessonFirstName(name: string | null | undefined): string | null {
  const t = (name ?? '').trim();
  if (!t) return null;
  return t.split(/\s+/)[0];
}

/** "Lesson with Minghui now" / "Lesson with Minghui in 5 min" / "Lesson now". */
export function lessonBannerTitle(name: string | null, phase: LessonBannerPhase, minutesToStart: number): string {
  const who = name ? `Lesson with ${name}` : 'Lesson';
  return phase === 'now' ? `${who} now` : `${who} in ${Math.max(1, minutesToStart)} min`;
}

function byStart(a: ScheduledLessonLike, b: ScheduledLessonLike): number {
  return lessonStartMs(a) - lessonStartMs(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export interface LessonBannerContext {
  now: number;
  /** Lesson ids the user closed the banner for (✕). */
  dismissed?: readonly string[];
  /**
   * Relationships whose banner is not wanted: a call there I'm already in, or one the call
   * banner already announces ("Minghui is calling — Join").
   */
  hiddenRelationshipIds?: readonly string[];
  /** Only this relationship's lessons. */
  relationshipId?: string | null;
}

/**
 * The one lesson to announce, or null: a slot whose window is open (`lessonBannerOpen`), not
 * dismissed, not in a hidden relationship; the earliest start first (then id).
 */
export function pickLessonBanner(lessons: readonly ScheduledLessonLike[], ctx: LessonBannerContext): LessonBanner | null {
  const dismissed = new Set(ctx.dismissed ?? []);
  const hidden = new Set(ctx.hiddenRelationshipIds ?? []);
  const open = lessons
    .filter((l) => {
      if (!l || typeof l.id !== 'string' || dismissed.has(l.id) || hidden.has(l.relationship_id)) return false;
      if (ctx.relationshipId && l.relationship_id !== ctx.relationshipId) return false;
      return lessonBannerOpen(l, ctx.now);
    })
    .sort(byStart);
  const l = open[0];
  if (!l) return null;
  const start = lessonStartMs(l);
  const phase: LessonBannerPhase = ctx.now >= start ? 'now' : 'soon';
  const name = lessonFirstName(l.other_user_name);
  return {
    lesson_id: l.id,
    relationship_id: l.relationship_id,
    phase,
    title: lessonBannerTitle(name, phase, Math.ceil((start - ctx.now) / 60_000)),
    name,
    start_ms: start,
    end_ms: lessonEndMs(l),
  };
}

/** Lessons that have not ended yet, earliest first (optionally one relationship's). */
export function upcomingLessons<T extends ScheduledLessonLike>(lessons: readonly T[], now: number, relationshipId?: string | null): T[] {
  return lessons
    .filter((l) => {
      if (relationshipId && l.relationship_id !== relationshipId) return false;
      const start = lessonStartMs(l);
      return Number.isFinite(start) && lessonEndMs(l) > now;
    })
    .sort(byStart);
}

/** "Next lesson": the earliest lesson that has not ended (it may be on now), or null. */
export function nextLesson<T extends ScheduledLessonLike>(lessons: readonly T[], now: number, relationshipId?: string | null): T | null {
  return upcomingLessons(lessons, now, relationshipId)[0] ?? null;
}

// ============ Wall-clock time (the server's "repeat weekly") ============

/** Is this an IANA time zone the runtime knows ("Europe/London")? */
export function isTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The wall-clock fields of an instant in a time zone. */
function wallParts(ms: number, tz: string): { y: number; mo: number; d: number; h: number; mi: number; s: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
  return { y: get('year'), mo: get('month'), d: get('day'), h: get('hour') % 24, mi: get('minute'), s: get('second') };
}

/** Zone offset (wall − UTC) in ms at an instant. */
function zoneOffsetMs(ms: number, tz: string): number {
  const p = wallParts(ms, tz);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}

/**
 * A wall-clock date + time in a time zone as a UTC instant ("2026-12-10", "09:00",
 * "Asia/Shanghai" → 01:00Z). A time skipped by a DST jump lands just after it. Null on bad input.
 */
export function zonedTimeToUtc(date: string, time: string, tz: string): Date | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  const tm = /^(\d{1,2}):(\d{2})$/.exec(time ?? '');
  if (!dm || !tm || !isTimeZone(tz)) return null;
  const [y, mo, d, h, mi] = [Number(dm[1]), Number(dm[2]), Number(dm[3]), Number(tm[1]), Number(tm[2])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let at = guess - zoneOffsetMs(guess, tz);
  const second = guess - zoneOffsetMs(at, tz);
  if (second !== at) at = second;
  return new Date(at);
}

/**
 * The starts of `count` weekly lessons from `firstStartIso` (count clamped to 1..MAX_WEEKLY_REPEAT).
 * With a time zone each one keeps the first one's wall-clock time there (9:00 stays 9:00 across a
 * daylight-saving change); without one they are exactly 7 × 24 h apart.
 */
export function weeklyLessonStarts(firstStartIso: string, count: number, timeZone?: string | null): string[] {
  const first = Date.parse(firstStartIso);
  if (!Number.isFinite(first)) return [];
  const n = Math.min(MAX_WEEKLY_REPEAT, Math.max(1, Math.floor(Number.isFinite(count) ? count : 1)));
  const out: string[] = [new Date(first).toISOString()];
  if (!isTimeZone(timeZone)) {
    for (let i = 1; i < n; i++) out.push(new Date(first + i * 7 * 86_400_000).toISOString());
    return out;
  }
  const p = wallParts(first, timeZone);
  const time = `${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
  for (let i = 1; i < n; i++) {
    const day = new Date(Date.UTC(p.y, p.mo - 1, p.d + 7 * i));
    const date = day.toISOString().slice(0, 10);
    const at = zonedTimeToUtc(date, time, timeZone);
    out.push((at ?? new Date(first + i * 7 * 86_400_000)).toISOString());
  }
  return out;
}
