/** Lesson times out of the time both are free. Pure; ported to core/…/calendar/CalendarLabels.kt. */
import { MINUTE_MS, wallAt } from './zones';
import { coversSpan, type Span } from './intervals';
import { inNight } from './labels';

/** Lesson starts offered: every half hour on the viewer's clock. */
export const SLOT_STEP_MIN = 30;

export interface Slot extends Span {
  /** In the night of either person. */
  night: boolean;
}

/**
 * Starts for a lesson of `minutes` inside `both`, on the half hours of `zone`'s clock (or at the
 * start of a stretch that begins in between), from `now` on.
 */
export function lessonSlots(both: readonly Span[], minutes: number, zone: string, theirZoneAt: (ms: number) => string | null, now: number, limit = 500): Slot[] {
  const out: Slot[] = [];
  const length = minutes * MINUTE_MS;
  for (const s of both) {
    let start = Math.max(s.start, now);
    if (start > s.start || start === now) start = nextStep(start, zone);
    while (start + length <= s.end) {
      const theirs = theirZoneAt(start);
      out.push({ start, end: start + length, night: inNight(start, start + length, zone) || (!!theirs && inNight(start, start + length, theirs)) });
      if (out.length >= limit) return out;
      start = nextStep(start + MINUTE_MS, zone);
    }
  }
  return out;
}
/** The first half hour of the zone's clock at or after `ms`. */
function nextStep(ms: number, zone: string): number {
  const exact = Math.ceil(ms / MINUTE_MS) * MINUTE_MS;
  const over = wallAt(exact, zone).minutes % SLOT_STEP_MIN;
  return over ? exact + (SLOT_STEP_MIN - over) * MINUTE_MS : exact;
}

/** Whose free times a lesson would fall outside of. Someone who has said nothing yet isn't counted. */
export function outsideOf(start: number, end: number, mine: { said: boolean; free: readonly Span[] }, theirs: { said: boolean; free: readonly Span[] }): ('me' | 'them')[] {
  const out: ('me' | 'them')[] = [];
  if (mine.said && !coversSpan(mine.free, start, end)) out.push('me');
  if (theirs.said && !coversSpan(theirs.free, start, end)) out.push('them');
  return out;
}

