/** Proleptic Gregorian calendar arithmetic, integers only (no Date, no time zones) — ported 1:1 to Kotlin. */
import type { CalendarDate } from './types';

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function daysInMonth(year: number, month: number): number {
  return month === 2 && isLeapYear(year) ? 29 : MONTH_DAYS[month - 1];
}

/** Days since 1970-01-01 (Howard Hinnant's days_from_civil; years ≥ 1 here). */
export function dayNumber(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** 1 = Monday … 7 = Sunday. */
export function weekdayOf(year: number, month: number, day: number): number {
  const n = dayNumber(year, month, day);
  return (((n + 3) % 7) + 7) % 7 + 1;
}

/** `date` moved by `days` (0 ≤ days ≤ a few weeks). */
export function addDays(date: CalendarDate, days: number): CalendarDate {
  let { year, month, day } = date;
  for (let i = 0; i < days; i++) {
    day++;
    if (day > daysInMonth(year, month)) {
      day = 1;
      month++;
      if (month > 12) {
        month = 1;
        year++;
      }
    }
  }
  return { year, month, day };
}

/** The given weekday (1–7) of the calendar week (Monday first) after the one `today` is in — 下个星期X. */
export function nextWeekDay(today: CalendarDate, weekday: number): CalendarDate {
  const wd = weekdayOf(today.year, today.month, today.day);
  return addDays(today, 7 - wd + weekday);
}
