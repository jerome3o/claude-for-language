/** One pair's calendar as instants, ready for the grid and the sheets. */
import { outsideOf, overlapsSpan, twoTimes, zoneInSpans, type Span, type TwoTimes, type ZoneSpan } from '@shared/calendar';
import type { LessonRequest, PairCalendar } from '../../api/calendar';
import type { ScheduledLesson } from '../../api/scheduledLessons';

export interface LessonSpan extends Span {
  lesson: ScheduledLesson;
}
export interface RequestSpan extends Span {
  request: LessonRequest;
}
export interface OtherSpan extends Span {
  name: string;
}
export interface PairModel {
  relId: string;
  role: 'tutor' | 'student';
  /** The other person's first name, as every label uses it. */
  name: string;
  data: PairCalendar;
  /** What the copy covers: outside it only the server knows. */
  window: Span;
  mine: Span[];
  theirs: Span[];
  both: Span[];
  lessons: LessonSpan[];
  others: OtherSpan[];
  requests: RequestSpan[];
  theirZones: ZoneSpan[];
  theirZone: (ms: number) => string | null;
  /** A time for both, in the zone on screen. */
  say: (span: Span, zone: string, now?: number) => TwoTimes;
}

const span = (s: { start: string; end: string }): Span => ({ start: Date.parse(s.start), end: Date.parse(s.end) });
const timed = (s: { starts_at: string; ends_at: string }): Span => ({ start: Date.parse(s.starts_at), end: Date.parse(s.ends_at) });

export function pairModel(data: PairCalendar): PairModel {
  const theirZones = data.them.zones.map((z) => ({ ...span(z), zone: z.zone }));
  const theirZone = (ms: number) => zoneInSpans(theirZones, ms);
  const name = data.them.name.trim().split(/\s+/)[0];
  return {
    relId: data.relationship_id,
    role: data.my_role,
    name,
    data,
    window: { start: Date.parse(data.from), end: Date.parse(data.to) },
    mine: data.me.free.map(span),
    theirs: data.them.free.map(span),
    both: data.both.map(span),
    lessons: data.lessons.map((lesson) => ({ ...timed(lesson), lesson })),
    others: data.my_other_lessons.map((l) => ({ ...timed(l), name: l.name.trim().split(/\s+/)[0] })),
    // A cancel is about a lesson that is on the calendar already.
    requests: data.requests.filter((r) => r.kind !== 'cancel').map((request) => ({ ...timed(request), request })),
    theirZones,
    theirZone,
    say: (s, zone, now = Date.now()) => twoTimes(s.start, s.end, zone, theirZone(s.start), name, now),
  };
}

export interface TimeCheck {
  /** A lesson of mine is on it already: can't be booked. */
  taken: boolean;
  /** Whose shared free times it is outside of. */
  outside: ('me' | 'them')[];
  past: boolean;
  /** The copy on the device doesn't reach that far. */
  unknown: boolean;
}
export function checkTime(m: PairModel, s: Span, now: number, exceptLessonId?: string | null): TimeCheck {
  const known = s.start >= m.window.start && s.end <= m.window.end;
  const own = m.lessons.find((l) => l.lesson.id === exceptLessonId);
  // Moving a lesson: its own old time is free again.
  const free = (spans: Span[]) => (own ? [...spans, own] : spans);
  return {
    taken: overlapsSpan([...m.lessons.filter((l) => l !== own), ...m.others], s.start, s.end),
    outside: known ? outsideOf(s.start, s.end, { said: m.data.me.said, free: free(m.mine) }, { said: m.data.them.said, free: free(m.theirs) }) : [],
    past: s.start <= now,
    unknown: !known,
  };
}
