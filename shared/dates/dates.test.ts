import { describe, expect, it } from 'vitest';
import {
  DATES_VOICES, DATES_YEAR_MAX, DATES_YEAR_MIN, EMPTY_GUESS,
  addDays, addToPool, checkDateGuess, clockLabel, dateFields, dateItem, dateItemForKey, dateLabel, datesAccuracy,
  daysInMonth, guessComplete, isNewBest, nextReadyIndex, nextWeekDay, todayLine, weekdayOf,
  type DateItem, type DatesLevel,
} from './index';
import { LESSON_VOICE_IDS } from '../lesson/voices';

const many = (level: DatesLevel, n = 600): DateItem[] => Array.from({ length: n }, (_, i) => dateItem(level, i * 7919 + 13));

describe('calendar', () => {
  it('knows weekdays (1 = Monday)', () => {
    expect(weekdayOf(1970, 1, 1)).toBe(4); // Thursday
    expect(weekdayOf(2026, 12, 4)).toBe(5); // Friday
    expect(weekdayOf(2000, 2, 29)).toBe(2); // Tuesday
    expect(weekdayOf(2027, 1, 3)).toBe(7); // Sunday
  });
  it('knows month lengths and leap years', () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(1900, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(2026, 4)).toBe(30);
  });
  it('adds days across a month and a year', () => {
    expect(addDays({ year: 2026, month: 12, day: 31 }, 1)).toEqual({ year: 2027, month: 1, day: 1 });
    expect(addDays({ year: 2026, month: 2, day: 27 }, 2)).toEqual({ year: 2026, month: 3, day: 1 });
  });
  it('下个星期X is the X of the next Monday-first week', () => {
    // Friday 4 December 2026 → next Wednesday is 9 December, next Sunday 13 December.
    expect(nextWeekDay({ year: 2026, month: 12, day: 4 }, 3)).toEqual({ year: 2026, month: 12, day: 9 });
    expect(nextWeekDay({ year: 2026, month: 12, day: 4 }, 7)).toEqual({ year: 2026, month: 12, day: 13 });
    // On a Monday, next Monday is a week on.
    expect(nextWeekDay({ year: 2026, month: 11, day: 30 }, 1)).toEqual({ year: 2026, month: 12, day: 7 });
  });
});

describe('dateItem', () => {
  it('is deterministic from (level, seed)', () => {
    expect(dateItem(2, 12345)).toEqual(dateItem(2, 12345));
    expect(dateItemForKey('3-987')).toEqual(dateItem(3, 987));
    expect(dateItemForKey('4-1')).toBeNull();
    expect(dateItemForKey('nope')).toBeNull();
  });

  it('level 1 says a month and a day, with 号 or 日', () => {
    const items = many(1);
    for (const it of items) {
      expect(it.hanzi).toMatch(/^[一二三四五六七八九十]+月[一二三四五六七八九十]+[号日]$/);
      expect(it.answer.year).toBeNull();
      expect(it.answer.weekday).toBeNull();
      expect(it.today).toBeNull();
      expect(it.answer.day).toBeLessThanOrEqual(it.answer.month === 2 ? 28 : daysInMonth(2026, it.answer.month));
    }
    expect(new Set(items.map((i) => i.format))).toEqual(new Set(['md_hao', 'md_ri']));
    const twelfth = items.find((i) => i.answer.month === 12 && i.answer.day === 31);
    if (twelfth) expect(twelfth.hanzi.startsWith('十二月三十一')).toBe(true);
  });

  it('writes the sample dates the way the brief does', () => {
    const all = [...many(1, 3000), ...many(2, 3000)];
    const find = (m: number, d: number, s: string) => all.find((i) => i.answer.month === m && i.answer.day === d && i.hanzi.includes(s));
    expect(find(3, 5, '三月五号')?.pinyin).toMatch(/^Sān yuè wǔ hào/);
    expect(find(12, 31, '十二月三十一号')?.pinyin).toMatch(/Shí'èr yuè sānshíyī hào|shí'èr yuè sānshíyī hào/);
    expect(all.some((i) => i.hanzi.startsWith('二〇二六年'))).toBe(true);
    expect(all.some((i) => i.hanzi.includes('礼拜三'))).toBe(true);
    expect(all.some((i) => i.hanzi.includes('周三'))).toBe(true);
    expect(all.some((i) => i.hanzi.includes('星期天'))).toBe(true);
    expect(all.some((i) => i.hanzi.includes('星期日'))).toBe(true);
    expect(all.some((i) => i.hanzi.includes('礼拜日'))).toBe(false);
  });

  it('level 2 weekdays are the real weekday of that date', () => {
    for (const it of many(2)) {
      const year = it.answer.year;
      if (it.answer.weekday !== null && year !== null) expect(it.answer.weekday).toBe(weekdayOf(year, it.answer.month, it.answer.day));
      if (it.answer.year !== null) {
        expect(it.answer.year).toBeGreaterThanOrEqual(DATES_YEAR_MIN);
        expect(it.answer.year).toBeLessThanOrEqual(DATES_YEAR_MAX);
        expect(it.hanzi).toMatch(/^[〇一二三四五六七八九]{4}年/);
      }
      expect(it.answer.year !== null || it.answer.weekday !== null).toBe(true);
      expect(it.answer.month !== 2 || it.answer.day <= 28).toBe(true);
    }
  });

  it('level 3 puts dates in sentences and counts relative words from a shown today', () => {
    const items = many(3, 2000);
    const formats = new Set(items.map((i) => i.format));
    for (const f of ['birthday', 'trip', 'meeting', 'today_q', 'born', 'tomorrow', 'after_tomorrow', 'tomorrow_trip', 'next_week', 'next_week_q', 'this_month']) {
      expect(formats.has(f)).toBe(true);
    }
    for (const it of items) {
      expect(it.hanzi).toMatch(/[。！？]$/);
      const relative = /明天|后天|下个|下周|我们[一二三四五六七八九十]+号见吧/.test(it.hanzi);
      expect(it.today !== null).toBe(relative);
      if (!it.today) continue;
      const t = it.today;
      expect(todayLine(it)).toMatch(/^Today is \w+day, \d+ \w+$/);
      const plus = (n: number) => addDays(t, n);
      if (it.hanzi.includes('后天')) expect([it.answer.month, it.answer.day]).toEqual([plus(2).month, plus(2).day]);
      else if (it.hanzi.includes('明天')) expect([it.answer.month, it.answer.day]).toEqual([plus(1).month, plus(1).day]);
      if (it.format === 'this_month') {
        expect(it.answer.month).toBe(t.month);
        expect(it.answer.day).toBeGreaterThanOrEqual(t.day + 3);
        expect(it.answer.day).toBeLessThanOrEqual(daysInMonth(t.year, t.month));
      }
      if (it.format === 'next_week' || it.format === 'next_week_q') {
        const target = { year: t.year, month: it.answer.month, day: it.answer.day };
        // Always in the next Monday-first week: 1–13 days on, and after the coming Sunday.
        const days = [...Array(14).keys()].find((n) => { const d = plus(n); return d.month === target.month && d.day === target.day; });
        expect(days).toBeDefined();
        expect(days!).toBeGreaterThan(7 - t.weekday);
        expect(days!).toBeLessThanOrEqual(14 - t.weekday);
      }
    }
    const q = items.find((i) => i.format === 'next_week_q')!;
    expect(q.hanzi).toMatch(/^下周[一二三四五六日]是几号？是.+月.+号。$/);
  });

  it('writes 一 with its date tones and joins pinyin by word', () => {
    const items = [...many(1, 2000), ...many(2, 2000), ...many(3, 2000)];
    for (const it of items) {
      expect(it.pinyin).not.toMatch(/yí|yì/); // dates, numbers and weekdays keep yī
      expect(it.pinyin).not.toMatch(/[0-9]/);
      expect(it.pinyin[0]).toBe(it.pinyin[0].toUpperCase());
    }
    const sunday = items.find((i) => i.hanzi.endsWith('星期一'));
    if (sunday) expect(sunday.pinyin.endsWith('xīngqīyī')).toBe(true);
    expect(items.find((i) => i.hanzi.includes('礼拜二'))?.pinyin).toContain("lǐbài'èr");
  });

  it('speaks in the varied voices, all of them practice-TTS voices', () => {
    const voices = new Set(many(1).map((i) => i.voice));
    expect(voices).toEqual(new Set(DATES_VOICES));
    for (const v of DATES_VOICES) expect(LESSON_VOICE_IDS.has(v)).toBe(true);
  });
});

describe('round rules', () => {
  const item = dateItem(2, 4242);
  it('asks the fields the item says', () => {
    expect(dateFields({ month: 1, day: 2, year: null, weekday: null })).toEqual(['month', 'day']);
    expect(dateFields({ month: 1, day: 2, year: 2026, weekday: 5 })).toEqual(['year', 'month', 'day', 'weekday']);
  });
  it('judges a guess field by field', () => {
    const exact = { ...item.answer };
    expect(guessComplete(item, EMPTY_GUESS)).toBe(false);
    expect(guessComplete(item, exact)).toBe(true);
    expect(checkDateGuess(item, exact)).toEqual({ right: true, wrong: [] });
    const off = { ...exact, day: exact.day === 1 ? 2 : 1 };
    expect(checkDateGuess(item, off)).toEqual({ right: false, wrong: ['day'] });
  });
  it('labels, scores and keeps bests', () => {
    expect(dateLabel({ month: 3, day: 5, year: null, weekday: null })).toBe('5 March');
    expect(dateLabel({ month: 12, day: 10, year: 2026, weekday: 4 })).toBe('Thursday, 10 December 2026');
    expect(datesAccuracy({ right: 0, total: 0 })).toBe(0);
    expect(datesAccuracy({ right: 2, total: 3 })).toBe(67);
    expect(isNewBest(null, { right: 0, total: 3 })).toBe(false);
    expect(isNewBest(null, { right: 1, total: 3 })).toBe(true);
    expect(isNewBest({ right: 5, total: 6 }, { right: 5, total: 5 })).toBe(true);
    expect(isNewBest({ right: 5, total: 6 }, { right: 5, total: 7 })).toBe(false);
    expect(clockLabel(60)).toBe('1:00');
    expect(clockLabel(4.2)).toBe('0:05');
    expect(clockLabel(-3)).toBe('0:00');
  });
  it('keeps the newest pool seeds and finds the next ready clip', () => {
    expect(addToPool([1, 2, 3], 2, 3)).toEqual([1, 3, 2]);
    expect(addToPool([1, 2, 3], 4, 3)).toEqual([2, 3, 4]);
    expect(nextReadyIndex(['a', 'b', 'c'], (k) => k !== 'a')).toBe(1);
    expect(nextReadyIndex(['a'], () => false)).toBe(-1);
  });
});
