/**
 * The item generator for 📅 Dates by ear (docs/DATES_GAME.md): `dateItem(level, seed)` is pure and
 * deterministic — the same (level, seed) always makes the same sentence, pinyin, answer and voice, on the web
 * and in the Lab app (core/…/dates/DatesGame.kt, parity-tested). The random calls happen in a FIXED order;
 * a port must make them in the same order.
 *
 * Numbers are read by `intToHanzi` / `digitRunToHanzi` (shared/text/numberHanzi.ts: 2026年 → 二〇二六年); every
 * word's pinyin goes through `applyYiBuToneChanges` and the line is joined by word with `wordsPinyinRaw` +
 * `sentenceCasePinyin` (shared/lesson/answerCheck.ts, what `wordsPinyinLine` does — here always capitalised, so a
 * bare date reads like the sentences) — the card standard's one way of writing an automatic pinyin line.
 *
 * Unambiguous by construction: a day always exists in its month (no 29 February), relative items carry the
 * `today` they count from (shown on screen), "我们二十号见吧" only names a day later this month, and
 * 下个星期X is the X of the next Monday-first week.
 */
import { applyYiBuToneChanges } from '../pinyin/toneChange';
import { sentenceCasePinyin, wordsPinyinRaw } from '../lesson/answerCheck';
import { digitRunToHanzi, intToHanzi } from '../text/numberHanzi';
import { addDays, daysInMonth, nextWeekDay, weekdayOf } from './calendar';
import { DATES_VOICES, type CalendarDate, type DateAnswer, type DateItem, type DatesLevel } from './types';

/** mulberry32 — the 32-bit generator both apps share (Kotlin: Int arithmetic, the same steps). */
export function datesRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Rand {
  int(lo: number, hi: number): number;
  pick<T>(xs: readonly T[]): T;
}

function rand(seed: number): Rand {
  const next = datesRng(seed);
  return {
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (xs) => xs[Math.floor(next() * xs.length)],
  };
}

// ---------------------------------------------------------------- words

interface Word {
  text: string;
  pinyin: string | null;
}

const CHAR_PY: Record<string, string> = {
  '〇': 'líng', '零': 'líng', '一': 'yī', '二': 'èr', '三': 'sān', '四': 'sì', '五': 'wǔ',
  '六': 'liù', '七': 'qī', '八': 'bā', '九': 'jiǔ', '十': 'shí', '日': 'rì', '天': 'tiān',
};

/** Syllables joined into one word, with the apostrophe before a vowel-initial syllable (shí'èr). */
function joinSyllables(syllables: readonly string[]): string {
  return syllables.map((s, i) => (i > 0 && /^[aeoāáǎàēéěèōóǒò]/.test(s) ? "'" + s : s)).join('');
}

/** One word; its pinyin with the 一 / 不 tone changes (shared/pinyin/toneChange.ts). */
function word(text: string, pinyin: string): Word {
  return { text, pinyin: applyYiBuToneChanges(text, pinyin) };
}

const punct = (text: string): Word => ({ text, pinyin: null });

/** A plain word or phrase: "我的生日|wǒ de|shēngrì" style lists are written as [hanzi, pinyin] pairs. */
function words(...pairs: Array<[string, string]>): Word[] {
  return pairs.map(([t, p]) => word(t, p));
}

function numberWord(n: number): Word {
  const hanzi = intToHanzi(n);
  return word(hanzi, joinSyllables(Array.from(hanzi).map((c) => CHAR_PY[c])));
}

/** 二〇二六年: each digit its own word, read one by one. */
function yearWords(year: number): Word[] {
  const digits = digitRunToHanzi(String(year), '年');
  return [...Array.from(digits).map((c) => word(c, CHAR_PY[c])), word('年', 'nián')];
}

function monthWords(month: number): Word[] {
  return [numberWord(month), word('月', 'yuè')];
}

function dayWords(day: number, suffix: '号' | '日'): Word[] {
  return [numberWord(day), word(suffix, suffix === '号' ? 'hào' : 'rì')];
}

/** The weekday word: 星期X / 礼拜X / 周X (Sunday = 星期日 or 星期天, 礼拜天, 周日). */
export type WeekdayPrefix = '星期' | '礼拜' | '周';
const PREFIX_PY: Record<WeekdayPrefix, string[]> = { 星期: ['xīng', 'qī'], 礼拜: ['lǐ', 'bài'], 周: ['zhōu'] };
const WEEKDAY_CHARS = ['一', '二', '三', '四', '五', '六'];

function weekdayWord(prefix: WeekdayPrefix, weekday: number, sundayTian: boolean): Word {
  const ch = weekday <= 6 ? WEEKDAY_CHARS[weekday - 1] : prefix === '礼拜' || (prefix === '星期' && sundayTian) ? '天' : '日';
  return word(prefix + ch, joinSyllables([...PREFIX_PY[prefix], CHAR_PY[ch]]));
}

// ---------------------------------------------------------------- picks (fixed order of random calls)

const SUFFIXES: readonly ('号' | '日')[] = ['号', '号', '日'];
const PREFIXES: readonly WeekdayPrefix[] = ['星期', '星期', '礼拜', '周'];
const PLACES: ReadonlyArray<[string, string]> = [['北京', 'Běijīng'], ['上海', 'Shànghǎi'], ['成都', 'Chéngdū'], ['西安', "Xī'ān"]];

/** A month + a day that exists in it in `year` (never 29 February). */
function pickMonthDay(r: Rand, year: number): { month: number; day: number } {
  const month = r.int(1, 12);
  return { month, day: r.int(1, month === 2 ? 28 : daysInMonth(year, month)) };
}

function pickToday(r: Rand): CalendarDate & { weekday: number } {
  const year = r.int(2026, 2027);
  const { month, day } = pickMonthDay(r, year);
  return { year, month, day, weekday: weekdayOf(year, month, day) };
}

function finish(
  level: DatesLevel, seed: number, format: string, ws: Word[], answer: DateAnswer,
  today: DateItem['today'], voice: string,
): DateItem {
  return {
    key: `${level}-${seed}`,
    level,
    seed,
    format,
    hanzi: ws.map((w) => w.text).join(''),
    // Joined by word (wordsPinyinLine's rule), capitalised like a sentence even when it is a bare date ("Liù yuè èr hào").
    pinyin: sentenceCasePinyin(wordsPinyinRaw(ws)),
    answer,
    today,
    voice,
  };
}

const md = (month: number, day: number): DateAnswer => ({ month, day, year: null, weekday: null });

// ---------------------------------------------------------------- the levels

function level1(seed: number, r: Rand, voice: string): DateItem {
  const { month, day } = pickMonthDay(r, 2026);
  const suffix = r.pick(SUFFIXES);
  return finish(1, seed, suffix === '号' ? 'md_hao' : 'md_ri', [...monthWords(month), ...dayWords(day, suffix)], md(month, day), null, voice);
}

function level2(seed: number, r: Rand, voice: string): DateItem {
  const format = r.pick(['ymd', 'md_wd', 'ymd_wd'] as const);
  const year = r.int(1980, 2035);
  const { month, day } = pickMonthDay(r, year);
  const suffix = r.pick(SUFFIXES);
  const prefix = r.pick(PREFIXES);
  const sundayTian = r.int(0, 1) === 1;
  const weekday = weekdayOf(year, month, day);
  const withYear = format !== 'md_wd';
  const withWeekday = format !== 'ymd';
  const ws: Word[] = [...(withYear ? yearWords(year) : []), ...monthWords(month), ...dayWords(day, suffix)];
  if (withWeekday) ws.push(punct('，'), weekdayWord(prefix, weekday, sundayTian));
  return finish(2, seed, format, ws, { month, day, year: withYear ? year : null, weekday: withWeekday ? weekday : null }, null, voice);
}

const LEVEL3_FORMATS = [
  'birthday', 'trip', 'meeting', 'today_q', 'born', // the date said outright
  'tomorrow', 'after_tomorrow', 'tomorrow_trip', 'next_week', 'next_week_q', 'this_month', // counted from today
] as const;

function level3(seed: number, r: Rand, voice: string): DateItem {
  let format: (typeof LEVEL3_FORMATS)[number] = r.pick(LEVEL3_FORMATS);
  const today = pickToday(r);
  const { month, day } = pickMonthDay(r, today.year);
  const suffix = r.pick(SUFFIXES);
  const prefix = r.pick(PREFIXES);
  const sundayTian = r.int(0, 1) === 1;
  const weekday = r.int(1, 7);
  const place = r.pick(PLACES);
  const bornYear = r.int(1970, 2015);
  const laterDay = r.int(today.day + 3, Math.max(today.day + 3, daysInMonth(today.year, today.month)));
  // "我们二十号见吧" needs a day at least 3 days later in this month; near a month's end it is "明天" instead.
  if (format === 'this_month' && laterDay > daysInMonth(today.year, today.month)) format = 'tomorrow';
  const date = [...monthWords(month), ...dayWords(day, suffix)];
  const end = punct('。');
  switch (format) {
    case 'birthday':
      return finish(3, seed, format, [...words(['我', 'wǒ'], ['的', 'de'], ['生日', 'shēngrì'], ['是', 'shì']), ...date, end], md(month, day), null, voice);
    case 'trip':
      return finish(3, seed, format, [...date, ...words(['我', 'wǒ'], ['去', 'qù'], place), end], md(month, day), null, voice);
    case 'meeting':
      return finish(3, seed, format, [...words(['我们', 'wǒmen']), ...date, ...words(['开会', 'kāihuì']), end], md(month, day), null, voice);
    case 'today_q':
      return finish(3, seed, format, [...words(['今天', 'jīntiān'], ['几', 'jǐ'], ['号', 'hào']), punct('？'), ...words(['今天', 'jīntiān']), ...date, end], md(month, day), null, voice);
    case 'born': {
      const born = pickMonthDay(r, bornYear);
      return finish(
        3, seed, format,
        [...words(['我', 'wǒ'], ['是', 'shì']), ...yearWords(bornYear), ...monthWords(born.month), ...dayWords(born.day, '号'), ...words(['出生', 'chūshēng'], ['的', 'de']), end],
        { month: born.month, day: born.day, year: bornYear, weekday: null }, null, voice,
      );
    }
    case 'tomorrow': {
      const d = addDays(today, 1);
      return finish(3, seed, format, [...words(['我们', 'wǒmen'], ['明天', 'míngtiān'], ['见', 'jiàn'], ['吧', 'ba']), end], md(d.month, d.day), today, voice);
    }
    case 'after_tomorrow': {
      const d = addDays(today, 2);
      return finish(3, seed, format, [...words(['后天', 'hòutiān'], ['是', 'shì'], ['我', 'wǒ'], ['的', 'de'], ['生日', 'shēngrì']), end], md(d.month, d.day), today, voice);
    }
    case 'tomorrow_trip': {
      const d = addDays(today, 1);
      return finish(3, seed, format, [...words(['明天', 'míngtiān'], ['我', 'wǒ'], ['要', 'yào'], ['去', 'qù'], place), end], md(d.month, d.day), today, voice);
    }
    case 'next_week': {
      const d = nextWeekDay(today, weekday);
      const head = prefix === '周' ? words(['下', 'xià']) : words(['下', 'xià'], ['个', 'ge']);
      const tail = prefix === '礼拜' ? words(['我', 'wǒ'], ['回国', 'huíguó']) : words(['我', 'wǒ'], ['有', 'yǒu'], ['考试', 'kǎoshì']);
      return finish(3, seed, format, [...head, weekdayWord(prefix, weekday, sundayTian), ...tail, end], md(d.month, d.day), today, voice);
    }
    case 'next_week_q': {
      const d = nextWeekDay(today, weekday);
      return finish(
        3, seed, format,
        [...words(['下', 'xià']), weekdayWord('周', weekday, false), ...words(['是', 'shì'], ['几', 'jǐ'], ['号', 'hào']), punct('？'), ...words(['是', 'shì']), ...monthWords(d.month), ...dayWords(d.day, '号'), end],
        md(d.month, d.day), today, voice,
      );
    }
    case 'this_month':
      return finish(3, seed, format, [...words(['我们', 'wǒmen']), ...dayWords(laterDay, '号'), ...words(['见', 'jiàn'], ['吧', 'ba']), end], md(today.month, laterDay), today, voice);
  }
}

/** The item for (level, seed). seed: a non-negative 31-bit integer. */
export function dateItem(level: DatesLevel, seed: number): DateItem {
  const r = rand(Math.imul(seed, 31) + level);
  const voice = r.pick(DATES_VOICES);
  return level === 1 ? level1(seed, r, voice) : level === 2 ? level2(seed, r, voice) : level3(seed, r, voice);
}

/** The item a stored key (`<level>-<seed>`) names, or null. */
export function dateItemForKey(key: string): DateItem | null {
  const m = /^([123])-(\d{1,10})$/.exec(key);
  if (!m) return null;
  const seed = Number(m[2]);
  if (seed > 2147483647) return null;
  return dateItem(Number(m[1]) as DatesLevel, seed);
}
