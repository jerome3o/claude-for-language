/**
 * The round rules of 📅 Dates by ear (docs/DATES_GAME.md): what the picker must ask, judging a guess, the
 * score line, "best per duration + level", the offline pool and picking the next item whose clip is ready.
 * Pure; Lab: core/…/dates/DatesGame.kt (parity-tested).
 */
import { DATES_POOL_SIZE, type DateAnswer, type DateField, type DateGuess, type DateItem, type DatesScore } from './types';

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3));
export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const WEEKDAY_SHORT = WEEKDAY_NAMES.map((d) => d.slice(0, 3));
/** The picker's weekday labels (1 = 一 … 7 = 日). */
export const WEEKDAY_HANZI = ['一', '二', '三', '四', '五', '六', '日'];

/** The fields the picker shows for this item, in picker order. */
export function dateFields(answer: DateAnswer): DateField[] {
  const out: DateField[] = [];
  if (answer.year !== null) out.push('year');
  out.push('month', 'day');
  if (answer.weekday !== null) out.push('weekday');
  return out;
}

export const EMPTY_GUESS: DateGuess = { month: null, day: null, year: null, weekday: null };

/** Every field the item asks for is picked (Check is enabled). */
export function guessComplete(item: DateItem, guess: DateGuess): boolean {
  return dateFields(item.answer).every((f) => guess[f] !== null);
}

export interface DateVerdict {
  right: boolean;
  /** The asked fields the guess got wrong (picker order). */
  wrong: DateField[];
}

export function checkDateGuess(item: DateItem, guess: DateGuess): DateVerdict {
  const wrong = dateFields(item.answer).filter((f) => guess[f] !== item.answer[f]);
  return { right: wrong.length === 0, wrong };
}

/** "Thursday, 5 March 2026" / "5 March" — only the parts the item asks for. */
export function dateLabel(answer: Pick<DateAnswer, 'month' | 'day'> & Partial<Pick<DateAnswer, 'year' | 'weekday'>>): string {
  const core = `${answer.day} ${MONTH_NAMES[answer.month - 1]}` + (answer.year != null ? ` ${answer.year}` : '');
  return answer.weekday != null ? `${WEEKDAY_NAMES[answer.weekday - 1]}, ${core}` : core;
}

/** "Today is Thursday, 4 December" for an item counted from a day, else null. */
export function todayLine(item: DateItem): string | null {
  return item.today ? `Today is ${dateLabel({ month: item.today.month, day: item.today.day, weekday: item.today.weekday })}` : null;
}

/** Whole percent right (0 when nothing was answered). */
export function datesAccuracy(score: DatesScore): number {
  return score.total === 0 ? 0 : Math.round((100 * score.right) / score.total);
}

/** The key a best is kept under: `<level>-<seconds>`. */
export function datesBestKey(level: number, seconds: number): string {
  return `${level}-${seconds}`;
}

/** A new best: more right than before, or as many right with fewer misses. A round with nothing right never is one. */
export function isNewBest(previous: DatesScore | null | undefined, score: DatesScore): boolean {
  if (score.right === 0) return false;
  if (!previous) return true;
  return score.right > previous.right || (score.right === previous.right && score.total < previous.total);
}

/** "0:42" from whole seconds left. */
export function clockLabel(secondsLeft: number): string {
  const s = Math.max(0, Math.ceil(secondsLeft));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The offline pool after a seed's clip landed: newest last, no repeats, at most `max` (the oldest drop). */
export function addToPool(pool: readonly number[], seed: number, max: number = DATES_POOL_SIZE): number[] {
  const out = pool.filter((s) => s !== seed);
  out.push(seed);
  return out.length > max ? out.slice(out.length - max) : out;
}

/** The first queued item whose clip is on the device, or -1 (the round waits on the network, never skips to nothing). */
export function nextReadyIndex(keys: readonly string[], isReady: (key: string) => boolean): number {
  for (let i = 0; i < keys.length; i++) if (isReady(keys[i])) return i;
  return -1;
}
