/**
 * 🌍 Map quiz — what this browser remembers (docs/MAP_QUIZ.md "Local storage"). No account: the best whole-map round
 * per country, each day's Daily per country, the Daily streak and a few preferences, in localStorage. Every access is
 * wrapped — private mode / blocked storage just means nothing is remembered.
 */
import type { DailyMark, MapQuizCountryId, Streak } from '@shared/map-quiz';

const PREFIX = 'mapquiz:v1:';

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // private mode / full: not remembered
  }
}

export interface AllBestRecord {
  named: number;
  total: number;
  hints: number;
  ms: number;
  /** UTC day it was set. */
  date: string;
}

export interface DailyRecord {
  date: string;
  ids: string[];
  marks: DailyMark[];
  ms: number;
}

export interface MapQuizPrefs {
  theme?: 'light' | 'dark';
  /** China: hints and labels in 汉字 or pinyin. */
  script?: 'hanzi' | 'latin';
  /** The optional 10-minute limit on Name them all. */
  limit?: boolean;
}

export const loadBest = (id: MapQuizCountryId) => read<AllBestRecord>(`best:${id}:all`);
export const saveBest = (id: MapQuizCountryId, rec: AllBestRecord) => write(`best:${id}:all`, rec);

export const loadDaily = (id: MapQuizCountryId, date: string) => {
  const rec = read<DailyRecord>(`daily:${id}:${date}`);
  return rec && rec.date === date && Array.isArray(rec.marks) ? rec : null;
};
export const saveDaily = (id: MapQuizCountryId, rec: DailyRecord) => write(`daily:${id}:${rec.date}`, rec);

export const loadStreak = (): Streak => read<Streak>('streak') ?? { last: null, count: 0 };
export const saveStreak = (s: Streak) => write('streak', s);

export const loadPrefs = (): MapQuizPrefs => read<MapQuizPrefs>('prefs') ?? {};
export const savePrefs = (p: MapQuizPrefs) => write('prefs', p);
