/**
 * 🌍 Map quiz — the Daily (docs/MAP_QUIZ.md "Daily"): the same 10 regions for everyone on a UTC day, per country, so
 * friends can compare. Seeded by "<YYYY-MM-DD>:<country>" (FNV-1a → mulberry32), drawn from the counted regions in
 * id order — so the pick depends only on the date, the country and the list, never on the file's order.
 */
import { countedRegions, type MapQuizCountry, type MapQuizCountryId } from './types';

export const DAILY_SIZE = 10;

/** The UTC day of a moment, "YYYY-MM-DD". */
export function utcDateKey(at: Date = new Date()): string {
  return at.toISOString().slice(0, 10);
}

/** The day before a "YYYY-MM-DD" key. */
export function previousDateKey(key: string): string {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return utcDateKey(d);
}

export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A small seeded PRNG: numbers in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The Daily's regions for a day, in play order. */
export function dailyRegionIds(country: Pick<MapQuizCountry, 'regions'> & { id: MapQuizCountryId }, dateKey: string, size = DAILY_SIZE): string[] {
  const ids = countedRegions(country).map((r) => r.id).sort();
  const rng = mulberry32(fnv1a(`${dateKey}:${country.id}`));
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, Math.min(size, ids.length));
}

/** One Daily answer: 🟩 first try, no hint · 🟨 after a wrong guess or with the hint · 🟥 skipped / three wrong / the hints showed its whole name. */
export type DailyMark = 'green' | 'yellow' | 'red';

/** Wrong guesses before a Daily region is revealed (and marked red). */
export const DAILY_MAX_WRONG = 3;

export function dailyMark(state: { named: boolean; wrong: number; hinted: boolean; shown?: boolean }): DailyMark {
  if (state.shown) return 'red';
  if (!state.named) return 'red';
  return state.wrong > 0 || state.hinted ? 'yellow' : 'green';
}

export interface Streak {
  /** The last UTC day a Daily was finished. */
  last: string | null;
  count: number;
}

/** The streak after finishing a Daily on `day` (any country counts; a second one the same day changes nothing). */
export function bumpStreak(streak: Streak, day: string): Streak {
  if (streak.last === day) return streak;
  if (streak.last && previousDateKey(day) === streak.last) return { last: day, count: streak.count + 1 };
  return { last: day, count: 1 };
}

/** The streak to show today: it lives while the last Daily was today or yesterday. */
export function currentStreak(streak: Streak, today: string): number {
  if (!streak.last) return 0;
  return streak.last === today || streak.last === previousDateKey(today) ? streak.count : 0;
}
