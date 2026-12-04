/**
 * Golden vectors for the Kotlin port of shared/dates (android-lab/core/…/dates/DatesGame.kt): 📅 Dates by ear —
 * the mulberry32 stream, the calendar (weekdays, month lengths, addDays, 下个星期X), hundreds of generated items
 * per level (hanzi, pinyin, answer, today, voice, format) and the round rules (fields, verdicts, labels, accuracy,
 * bests, the clock, the pool). Writes dates.json; checked by core/…/dates/DatesParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  DATES_DURATIONS, DATES_POOL_SIZE, DATES_PREFETCH_AHEAD, DATES_SLOW_RATE, DATES_TTS_SPEED, DATES_VOICES,
  DATES_YEAR_MAX, DATES_YEAR_MIN,
  addDays, addToPool, checkDateGuess, clockLabel, dateFields, dateItem, dateItemForKey, dateLabel, datesAccuracy,
  datesBestKey, datesRng, daysInMonth, guessComplete, isNewBest, nextReadyIndex, nextWeekDay, todayLine, weekdayOf,
  type DateGuess, type DatesLevel,
} from '../../../shared/dates';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

const rngs = [0, 1, 42, 2147483647, -5, 123456789].map((seed) => {
  const r = datesRng(seed);
  return { seed, values: Array.from({ length: 8 }, () => r()) };
});

const calendar: Array<Record<string, unknown>> = [];
const r = datesRng(99);
for (let i = 0; i < 200; i++) {
  const year = 1970 + Math.floor(r() * 80);
  const month = 1 + Math.floor(r() * 12);
  const day = 1 + Math.floor(r() * daysInMonth(year, month));
  const add = Math.floor(r() * 20);
  const wd = 1 + Math.floor(r() * 7);
  calendar.push({
    year, month, day, add, wd,
    weekday: weekdayOf(year, month, day),
    days_in_month: daysInMonth(year, month),
    added: addDays({ year, month, day }, add),
    next_week: nextWeekDay({ year, month, day }, wd),
  });
}

const items: unknown[] = [];
for (const level of [1, 2, 3] as DatesLevel[]) {
  for (let i = 0; i < 400; i++) {
    const seed = i < 5 ? [0, 1, 2147483647, 7, 31][i] : (i * 2654435761) % 2147483647;
    items.push(dateItem(level, seed));
  }
}

const keys = ['1-5', '2-0', '3-2147483647', '3-2147483648', '4-1', 'x', '1-', '2-12345678901'].map((key) => ({ key, item: dateItemForKey(key) }));

// Round rules over real items and seeded guesses.
const g = datesRng(2024);
const verdicts: unknown[] = [];
for (let i = 0; i < 150; i++) {
  const item = dateItem(((i % 3) + 1) as DatesLevel, i * 7 + 3);
  const a = item.answer;
  const flip = () => g() < 0.25;
  const guess: DateGuess = {
    month: g() < 0.1 ? null : flip() ? (a.month % 12) + 1 : a.month,
    day: g() < 0.1 ? null : flip() ? (a.day % 28) + 1 : a.day,
    year: a.year === null ? (g() < 0.5 ? null : 2000) : flip() ? a.year + 1 : a.year,
    weekday: a.weekday === null ? null : flip() ? (a.weekday % 7) + 1 : a.weekday,
  };
  verdicts.push({
    key: item.key, guess,
    fields: dateFields(a),
    complete: guessComplete(item, guess),
    verdict: checkDateGuess(item, guess),
    label: dateLabel(a),
    today_line: todayLine(item),
  });
}

const scores: unknown[] = [];
for (let total = 0; total <= 12; total++) {
  for (let right = 0; right <= total; right++) {
    scores.push({ right, total, accuracy: datesAccuracy({ right, total }) });
  }
}
const bests = [
  [null, { right: 0, total: 0 }], [null, { right: 0, total: 4 }], [null, { right: 1, total: 4 }],
  [{ right: 5, total: 6 }, { right: 5, total: 5 }], [{ right: 5, total: 6 }, { right: 5, total: 6 }],
  [{ right: 5, total: 6 }, { right: 6, total: 12 }], [{ right: 5, total: 6 }, { right: 4, total: 4 }],
].map(([prev, score]) => ({ prev, score, best: isNewBest(prev as never, score as never) }));
const clocks = [-3, 0, 0.2, 1, 9.5, 59.01, 60, 61, 119.9, 300].map((s) => ({ s, label: clockLabel(s) }));
const pools = [
  { pool: [], seed: 5, max: 3 }, { pool: [1, 2, 3], seed: 2, max: 3 }, { pool: [1, 2, 3], seed: 4, max: 3 },
  { pool: [1, 2, 3, 4, 5], seed: 6, max: 2 }, { pool: [9], seed: 9, max: 60 },
].map((p) => ({ ...p, out: addToPool(p.pool, p.seed, p.max) }));
const ready = [
  { keys: ['a', 'b', 'c'], ready: ['b', 'c'] }, { keys: ['a'], ready: [] }, { keys: [], ready: ['a'] },
].map((x) => ({ ...x, index: nextReadyIndex(x.keys, (k) => x.ready.includes(k)) }));

writeFileSync(join(OUT, 'dates.json'), JSON.stringify({
  constants: {
    durations: DATES_DURATIONS, pool_size: DATES_POOL_SIZE, prefetch_ahead: DATES_PREFETCH_AHEAD, slow_rate: DATES_SLOW_RATE,
    tts_speed: DATES_TTS_SPEED, voices: DATES_VOICES, year_min: DATES_YEAR_MIN, year_max: DATES_YEAR_MAX,
    best_key: datesBestKey(2, 120),
  },
  rngs, calendar, items, keys, verdicts, scores, bests, clocks, pools, ready,
}));
