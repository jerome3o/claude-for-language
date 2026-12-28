/**
 * 🌍 Name It — one round, as plain data. The clock is a deadline (a timestamp), never a counter: a phone that slept, a
 * tab in the background or a slow timer can't stretch or shorten it. Two minutes from Start, and two minutes again from
 * every right answer.
 */
import type { NameItMatch } from './match';

export const NAME_IT_CLOCK_MS = 120_000;

export type RoundEnd = 'all' | 'time' | 'done';

export interface NameItRound {
  startedAt: number;
  deadline: number;
  /** Object ids, in the order they were found. */
  found: string[];
  endedAt: number | null;
  end: RoundEnd | null;
}

export function startRound(now: number): NameItRound {
  return { startedAt: now, deadline: now + NAME_IT_CLOCK_MS, found: [], endedAt: null, end: null };
}

/** What the clock shows; never more than the full two minutes (a phone whose time was set back). */
export function timeLeft(round: NameItRound, now: number): number {
  return Math.min(NAME_IT_CLOCK_MS, Math.max(0, round.deadline - (round.endedAt ?? now)));
}

/** Ends the round when its time is over — at the deadline, however late anyone looks. */
export function tickRound(round: NameItRound, now: number): NameItRound {
  if (round.end || now < round.deadline) return round;
  return { ...round, end: 'time', endedAt: round.deadline };
}

/** A checked answer: a find lights up and puts the clock back; the last find ends the round. Too late counts for nothing. */
export function answerRound(round: NameItRound, match: NameItMatch, total: number, now: number): NameItRound {
  const r = tickRound(round, now);
  if (r.end || match.kind !== 'found') return r;
  const fresh = match.ids.filter((id) => !r.found.includes(id));
  if (!fresh.length) return r;
  const found = [...r.found, ...fresh];
  const all = found.length >= total;
  return { ...r, found, deadline: now + NAME_IT_CLOCK_MS, ...(all ? { end: 'all' as const, endedAt: now } : {}) };
}

/** "I'm done". */
export function finishRound(round: NameItRound, now: number): NameItRound {
  const r = tickRound(round, now);
  return r.end ? r : { ...r, end: 'done', endedAt: now };
}

/** "2:00", "0:07" — the last second still shows 0:01. */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
