/**
 * 📍 Let's meet (约个时间见面) — the rules (docs/VIDEO_CALLS.md "In-call activities → Let's meet").
 *
 * Jerome: "a game that's like 'meet me at this place at this time'. One side has the place they want to meet; the other
 * side puts in the time and the place they're going to meet at." The 📞 Book by phone mechanics in a making-plans setting:
 *
 * - The INVITER (a, the student) has a plan card: what to do (看电影), which day, what time, where (星光电影院), the exact
 *   spot (电影院门口) and, at the top level, something to bring (记得带伞). Some cards are flexible ("两点或者三点" /
 *   "下午都可以" / "这个周末，星期六或者星期天都行"), some carry a fallback ("星期六不行的话，星期天也可以").
 * - The FRIEND (b, the tutor; in person the guest) has a diary for the week — busy slots that can clash with the first
 *   suggestion, so the two must negotiate (那天我有事，星期天可以吗？) — and the places they know with their meeting spots.
 *   They write the plan down (`booking_set`, the form action Book by phone uses) and ✓ Confirm (`reveal`).
 * - The check (`meetChecks`) compares the form with the card field by field: the card's flexible answers count, and a
 *   first choice the diary is busy at is wrong ("you were busy then") — the fallback both can make is the right one.
 *
 * The details are DEALT (`meetDeal`) from (session id, round, deal) with Book by phone's seeded stream: both screens and
 * the room agree, every game differs, a swap / restart deals fresh ones (`data.deal`). Nothing dealt is stored.
 *
 * Every line is built by `meetLine`: hanzi pieces whose pinyin is already spaced by word, joined by `wordsPinyinRaw`
 * (shared/lesson/answerCheck.ts, the card standard's one way of joining a line by word), then `applyYiBuToneChanges`
 * (一起 yìqǐ, 一刻 yí kè, 不行 bù xíng) — so a line written with plain yī / bù still comes out right. Days come from the
 * 📅 Dates game's calendar (shared/dates/calendar.ts: weekdays, `addDays`, 下个星期X = the next Monday-first week).
 *
 * Pure and parity-tested: the Lab app's `LetsMeet.kt` is a port (android-lab/parity/fixtures/call-activities.ts).
 */

import { applyYiBuToneChanges } from '../pinyin/toneChange';
import { sentenceCasePinyin, wordsPinyinRaw } from '../lesson/answerCheck';
import { addDays, weekdayOf } from '../dates/calendar';
import type { CalendarDate } from '../dates/types';
import { BOOKING_MAX_ID, BOOKING_YEAR, numberWords, parseSlot, periodOf, seededStream } from './booking';
import type {
  ActivityAction,
  ActivityRoundResult,
  ActivitySession,
  ActivitySummary,
  ActivityWord,
  MeetLevel,
  MeetPattern,
  MeetPeriod,
  MeetPlace,
  MeetSpec,
  MeetSpot,
  MeetThing,
} from './types';

// ------------------------------------------------------------------ constants

/** The form's fields, in order (a round asks day + time + place, then the spot, then what to bring). */
export type MeetField = 'day' | 'time' | 'place' | 'spot' | 'bring';
export const MEET_FIELDS: readonly MeetField[] = ['day', 'time', 'place', 'spot', 'bring'];

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });

/** The form's labels (the check, the detail lines, the summary's "missed"). */
export const MEET_FIELD_LABEL: Record<MeetField, ActivityWord> = {
  day: w('日期', 'rìqī', 'Day'),
  time: w('时间', 'shíjiān', 'Time'),
  place: w('地方', 'dìfang', 'Place'),
  spot: w('在哪儿见', 'zài nǎr jiàn', 'Meeting spot'),
  bring: w('带什么', 'dài shénme', 'Bring'),
};

/** The form's times: on the quarter hour, from 08:00 to 21:45 (the diary runs 08:00–22:00). */
export const MEET_FIRST_HOUR = 8;
export const MEET_LAST_HOUR = 21;
export const MEET_MINUTES: readonly number[] = [0, 15, 30, 45];
export const MEET_DAY_START = '08:00';
export const MEET_DAY_END = '22:00';

export type MeetVerdict = 'right' | 'missing' | 'wrong' | 'busy';

/** Why a field is wrong, in a few words (the check, the summary). */
export const MEET_REASON: Record<Exclude<MeetVerdict, 'right'>, string> = {
  missing: 'not filled in',
  wrong: 'not what they asked for',
  busy: 'you were busy then',
};

/** "下午都可以": the slots each part of the day covers, and the busy block a clash puts in it. */
export const MEET_PERIODS: Record<MeetPeriod, { from: string; to: string; starts: string[]; len: number; word: ActivityWord }> = {
  morning: { from: '09:00', to: '12:00', starts: ['09:00', '10:00'], len: 90, word: w('上午', 'shàngwǔ', 'in the morning') },
  afternoon: { from: '13:00', to: '18:00', starts: ['13:00', '14:00', '15:00'], len: 120, word: w('下午', 'xiàwǔ', 'in the afternoon') },
  evening: { from: '18:00', to: '21:00', starts: ['18:00', '19:00'], len: 90, word: w('晚上', 'wǎnshang', 'in the evening') },
};

/** The diary's everyday busy blocks (the deal sprinkles some, never over the card's answer). */
export const MEET_NOISE_BLOCKS: readonly [string, string][] = [
  ['08:00', '09:30'], ['09:00', '11:00'], ['10:00', '12:00'], ['12:00', '13:30'], ['13:00', '15:00'],
  ['14:00', '17:00'], ['15:30', '17:30'], ['18:00', '20:00'], ['19:00', '21:00'], ['20:00', '22:00'],
];

/** Percent chance of each of the two everyday busy blocks a day may get. */
const NOISE_PCT = 35;

// ------------------------------------------------------------------ times and lines in words

/** "HH:MM" → minutes since midnight (-1 when it isn't one). */
export function meetMinutes(t: string): number {
  const p = parseSlot(t);
  return p ? p.h * 60 + p.m : -1;
}

/** Minutes since midnight → "HH:MM" (clamped to the day). */
export function meetClock(n: number): string {
  const v = Math.max(0, Math.min(23 * 60 + 59, Math.floor(n)));
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
}

/** A line piece: a word / phrase (pinyin spaced by word) or punctuation (，。). */
export type MeetPiece = ActivityWord | string;

/**
 * One line from its pieces: the hanzi joined, the pinyin joined by WORD (`wordsPinyinRaw`: each piece's words, Chinese
 * punctuation as its ASCII mark), 一 / 不 tone changes applied over the whole line (`applyYiBuToneChanges`: 一起 yìqǐ,
 * 不见不散 bú jiàn bú sàn) and capitalised when it is a sentence (ends 。！？). The English is given.
 */
export function meetLine(pieces: readonly MeetPiece[], english: string): ActivityWord {
  let hanzi = '';
  const tokens: { text: string; pinyin?: string }[] = [];
  for (const p of pieces) {
    if (typeof p === 'string') {
      hanzi += p;
      tokens.push({ text: p });
      continue;
    }
    hanzi += p.hanzi;
    for (const py of p.pinyin.split(' ')) if (py) tokens.push({ text: p.hanzi, pinyin: py });
  }
  const toned = applyYiBuToneChanges(hanzi, wordsPinyinRaw(tokens));
  return { hanzi, pinyin: /[。！？]$/.test(hanzi) ? sentenceCasePinyin(toned) : toned, english };
}

/**
 * "下午三点半" / "晚上七点一刻" / "上午十点" — a time read naturally (Book by phone's `periodOf` + `numberWords`; 2 is 两,
 * :15 一刻, :30 半, :45 三刻). `period: false` leaves out the part of the day (the second time of a pair).
 */
export function meetTimeWords(t: string, period = true): ActivityWord {
  const p = parseSlot(t);
  if (!p) return { hanzi: t, pinyin: t, english: t };
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  const hour = h12 === 2 ? { hanzi: '两', pinyin: 'liǎng' } : numberWords(h12);
  const per = periodOf(p.h);
  const mins = p.m === 0 ? null : p.m === 15 ? w('一刻', 'yī kè', '') : p.m === 30 ? w('半', 'bàn', '') : p.m === 45 ? w('三刻', 'sān kè', '') : w(`${numberWords(p.m).hanzi}分`, `${numberWords(p.m).pinyin} fēn`, '');
  const en = `${h12}${p.m === 0 ? '' : `:${String(p.m).padStart(2, '0')}`} ${p.h < 12 ? 'am' : 'pm'}`;
  const pieces: MeetPiece[] = [];
  if (period) pieces.push(w(per.hanzi, per.pinyin, ''));
  pieces.push(w(`${hour.hanzi}点`, `${hour.pinyin} diǎn`, ''));
  if (mins) pieces.push(mins);
  return meetLine(pieces, en);
}

const WEEKDAY_ZH = ['一', '二', '三', '四', '五', '六', '天'];
const WEEKDAY_PY = ['xīngqīyī', "xīngqī'èr", 'xīngqīsān', 'xīngqīsì', 'xīngqīwǔ', 'xīngqīliù', 'xīngqītiān'];
const WEEKDAY_EN = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** The diary's short weekday names (1 = 周一 … 7 = 周日). */
export const MEET_SHORT_WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

/** 星期一 … 星期天 (1 = Monday … 7 = Sunday). */
export const meetWeekdayWord = (wd: number): ActivityWord => w(`星期${WEEKDAY_ZH[wd - 1]}`, WEEKDAY_PY[wd - 1], WEEKDAY_EN[wd - 1]);

// ------------------------------------------------------------------ the deal

/** One day of the friend's diary. */
export interface MeetDay {
  /** Days from "today" (0 = today). */
  offset: number;
  month: number;
  day: number;
  /** 1 = Monday … 7 = Sunday. */
  weekday: number;
  /** 0 = this (Monday-first) week, 1 = next week. */
  week: number;
}

/** A busy slot in the diary: [from, to) on a day, busy with `spec.busy[what]`. */
export interface MeetBusy {
  day: number;
  from: string;
  to: string;
  what: number;
}

/** A day the card accepts and the times it accepts on it (the first choice first). */
export interface MeetCombo {
  day: number;
  times: string[];
}

/** One line of the inviter's card. */
export interface MeetCardLine extends ActivityWord {
  field: 'plan' | MeetField;
}

/** What a level (round) deals: the inviter's card and the friend's diary + places. */
export interface MeetDeal {
  /** The diary's days ("today" first). */
  days: MeetDay[];
  /** `week` / `relative` — how the card says its days. */
  mode: MeetLevel['days'];
  pattern: MeetPattern;
  plan: string;
  place: string;
  /** The meeting spot asked for ('' when the level doesn't ask). */
  spot: string;
  /** What to bring ('' when this deal doesn't ask). */
  thing: string;
  /** Every day + times the card accepts (busy or not); the right answers are the free ones. */
  combos: MeetCombo[];
  /** The friend's diary, by day then time. */
  busy: MeetBusy[];
  /** The places the friend knows (place ids, in spec order: the card's and three others). */
  places: string[];
  /** The fields the friend's form shows this round. */
  fields: MeetField[];
  /** The inviter's card. */
  card: MeetCardLine[];
  /** The diary is busy at the card's first choice (or part of its "都可以"), so they have to negotiate. */
  clash: boolean;
}

export const meetPlace = (spec: Pick<MeetSpec, 'places'>, id: string): MeetPlace | null => spec.places.find((p) => p.id === id) ?? null;
export const meetSpot = (spec: Pick<MeetSpec, 'places'>, id: string): MeetSpot | null => {
  for (const p of spec.places) for (const s of p.spots) if (s.id === id) return s;
  return null;
};
export const meetThing = (spec: Pick<MeetSpec, 'things'>, id: string): MeetThing | null => spec.things.find((t) => t.id === id) ?? null;
/** The place a spot belongs to (null when none). */
export const meetSpotPlace = (spec: Pick<MeetSpec, 'places'>, spotId: string): MeetPlace | null => spec.places.find((p) => p.spots.some((s) => s.id === spotId)) ?? null;

/** The diary's days: `count` from `today`, weekdays from the Dates calendar, week 0 until the first Sunday. */
export function meetCalendar(today: CalendarDate, count: number): MeetDay[] {
  const wd0 = weekdayOf(today.year, today.month, today.day);
  const out: MeetDay[] = [];
  for (let i = 0; i < count; i++) {
    const d = addDays(today, i);
    out.push({ offset: i, month: d.month, day: d.day, weekday: weekdayOf(d.year, d.month, d.day), week: i <= 7 - wd0 ? 0 : 1 });
  }
  return out;
}

/** "周六 12/18" ("今天 12/13" for today) — the diary's / the check's short form of a day. */
export const meetDayShort = (d: MeetDay) => `${d.offset === 0 ? '今天' : MEET_SHORT_WEEKDAYS[d.weekday - 1]} ${d.month}/${d.day}`;

/**
 * How the card says a day: `week` mode — 明天 / 星期六; `relative` — 明天 / 后天 / 这个星期五 / 下个星期三 (the Monday-first
 * week, as the Dates game's 下个星期X). The English never gives the date: working it out from the diary is the friend's job.
 */
export function meetDayWords(d: MeetDay, mode: MeetLevel['days']): ActivityWord {
  const wd = meetWeekdayWord(d.weekday);
  if (d.offset === 0) return w('今天', 'jīntiān', 'today');
  if (d.offset === 1) return w('明天', 'míngtiān', 'tomorrow');
  if (mode === 'week') return wd;
  if (d.offset === 2) return w('后天', 'hòutiān', 'the day after tomorrow');
  return d.week === 0 ? meetLine([w('这个', 'zhège', ''), wd], `this ${wd.english}`) : meetLine([w('下个', 'xià gè', ''), wd], `next ${wd.english}`);
}

/** The quarter-hour slots of a part of the day ("下午都可以": 13:00 … 17:45). */
export function meetPeriodSlots(period: MeetPeriod): string[] {
  const p = MEET_PERIODS[period];
  const out: string[] = [];
  if (!p) return out;
  for (let m = meetMinutes(p.from); m < meetMinutes(p.to); m += 15) out.push(meetClock(m));
  return out;
}

/** Is the diary busy at `t` on `day`? */
export function meetBusyAt(busy: readonly MeetBusy[], day: number, t: string): MeetBusy | null {
  return busy.find((b) => b.day === day && b.from <= t && t < b.to) ?? null;
}

/**
 * A time the card may say: on the form's clock and never at one o'clock — the 一 / 不 rule reads 一点 as yìdiǎn ("a
 * little"), so no card time is 13:xx (`validateMeetSpec` keeps plans off it too).
 */
const sayable = (m: number) => m >= MEET_FIRST_HOUR * 60 && m <= MEET_LAST_HOUR * 60 + 45 && Math.floor(m / 60) % 12 !== 1;

/**
 * Deal level `round` (session `sessionId`, deal `deal`): the diary's days, the plan, place, spot, thing to bring, the card's
 * days / times (by the level's pattern), the diary's busy slots — the clash first, then everyday ones that never cover an
 * answer the card needs free — the friend's places, the form's fields and the card's lines. Deterministic; the random
 * calls happen in a FIXED order (a port must make them in the same order).
 */
export function meetDeal(spec: MeetSpec, sessionId: string, round: number, deal = 0): MeetDeal {
  const level = spec.levels[round];
  const next = seededStream(`${sessionId}:${round}:${deal}:meet`);
  const int = (n: number) => (n > 0 ? next() % n : 0);
  const month = 1 + int(12);
  const dom = 1 + int(28);
  const mode: MeetLevel['days'] = level?.days ?? 'week';
  let today: CalendarDate = { year: BOOKING_YEAR, month, day: dom };
  // `week`: today is a Monday (the first from the dealt date on), so 明天 … 星期天 are all this week — a bare 星期四 never
  // has to mean next week's. `relative`: any day, and the diary runs to next Sunday.
  if (mode === 'week') today = addDays(today, (8 - weekdayOf(today.year, today.month, today.day)) % 7);
  const wd0 = weekdayOf(today.year, today.month, today.day);
  const count = mode === 'week' ? 7 : 7 - wd0 + 8;
  const days = meetCalendar(today, count);
  const empty: MeetDeal = { days, mode, pattern: 'plain', plan: '', place: '', spot: '', thing: '', combos: [], busy: [], places: [], fields: [], card: [], clash: false };
  if (!level || spec.plans.length === 0 || level.patterns.length === 0) return empty;

  const pattern = level.patterns[int(level.patterns.length)];
  const plan = spec.plans[int(spec.plans.length)];
  const place = meetPlace(spec, plan.places[int(plan.places.length)]);
  if (!place || place.spots.length === 0 || plan.times.length === 0) return empty;
  const spot = level.spot ? place.spots[int(place.spots.length)] : null;
  const bringOn = level.bring === 'always' || (level.bring === 'sometimes' && int(2) === 0);
  const pool = spec.things.filter((t) => !t.plans || t.plans.includes(plan.id));
  const thing = bringOn && pool.length > 0 ? pool[int(pool.length)] : null;
  const t1 = plan.times[int(plan.times.length)];
  const d1 = 1 + int(count - 1);
  const m1 = meetMinutes(t1);
  // A plan's part of the day ("下午都可以"); an unknown one (a broken spec) reads as the afternoon.
  const period: MeetPeriod = MEET_PERIODS[plan.period] ? plan.period : 'afternoon';

  // The card's days / times, what the diary must have busy (one forced block) and what it must leave free.
  let combos: MeetCombo[] = [];
  let forced: { day: number; from: number; to: number; at: number } | null = null;
  const free: { day: number; t: string }[] = [];
  switch (pattern) {
    case 'two_times': {
      const near = plan.times.filter((t) => Math.abs(meetMinutes(t) - m1) >= 60 && Math.abs(meetMinutes(t) - m1) <= 180);
      const t2 = near.length ? near[int(near.length)] : meetClock([m1 + 60, m1 - 60, m1 + 120].find(sayable) ?? m1 + 120);
      const times = [t1, t2].sort();
      combos = [{ day: d1, times }];
      const clash = level.clash && int(2) === 0;
      if (clash) {
        const k = int(2);
        forced = { day: d1, from: meetMinutes(times[k]) - 60, to: meetMinutes(times[k]) + 60, at: meetMinutes(times[k]) };
        free.push({ day: d1, t: times[1 - k] });
      } else for (const t of times) free.push({ day: d1, t });
      break;
    }
    case 'range': {
      const slots = meetPeriodSlots(period);
      combos = [{ day: d1, times: slots }];
      const clash = level.clash && int(2) === 0;
      if (clash) {
        const p = MEET_PERIODS[period];
        const start = meetMinutes(p.starts[int(p.starts.length)]);
        forced = { day: d1, from: start, to: start + p.len, at: start };
        for (const t of slots) if (meetMinutes(t) < start || meetMinutes(t) >= start + p.len) free.push({ day: d1, t });
      } else for (const t of slots) free.push({ day: d1, t });
      break;
    }
    case 'day_clash': {
      const others: number[] = [];
      for (let o = 1; o < count; o++) if (o !== d1) others.push(o);
      const d2 = others[int(others.length)];
      combos = [{ day: d1, times: [t1] }, { day: d2, times: [t1] }];
      forced = { day: d1, from: m1 - 60, to: m1 + 60, at: m1 };
      free.push({ day: d2, t: t1 });
      break;
    }
    case 'time_clash': {
      const far = plan.times.filter((t) => Math.abs(meetMinutes(t) - m1) >= 120);
      const t2 = far.length ? far[int(far.length)] : meetClock([m1 + 120, m1 - 120, m1 + 180, m1 - 180].find(sayable) ?? m1 + 180);
      combos = [{ day: d1, times: [t1] }, { day: d1, times: [t2] }];
      forced = { day: d1, from: m1 - 60, to: m1 + 60, at: m1 };
      free.push({ day: d1, t: t2 });
      break;
    }
    case 'weekend': {
      // This weekend from Monday to Friday; from Saturday on, next weekend (下个周末) — both in the diary.
      const sat = wd0 <= 5 ? 6 - wd0 : 13 - wd0;
      combos = [{ day: sat, times: [t1] }, { day: sat + 1, times: [t1] }];
      const clash = level.clash && int(2) === 0;
      if (clash) {
        const k = int(2);
        forced = { day: sat + k, from: m1 - 60, to: m1 + 60, at: m1 };
        free.push({ day: sat + 1 - k, t: t1 });
      } else for (const c of combos) free.push({ day: c.day, t: t1 });
      break;
    }
    default:
      combos = [{ day: d1, times: [t1] }];
      free.push({ day: d1, t: t1 });
  }

  // The diary: the forced block (the clash) first, kept inside the day and off every answer that must stay free.
  const busy: MeetBusy[] = [];
  if (forced) {
    let from = Math.max(meetMinutes(MEET_DAY_START), forced.from);
    let to = Math.min(meetMinutes(MEET_DAY_END), forced.to);
    for (const f of free) {
      if (f.day !== forced.day) continue;
      const fm = meetMinutes(f.t);
      if (fm < from || fm >= to) continue;
      if (fm < forced.at) from = fm + 15;
      else to = fm;
    }
    busy.push({ day: forced.day, from: meetClock(from), to: meetClock(to), what: int(spec.busy.length) });
  }
  // …then everyday ones (two chances a day), never overlapping another or covering an answer that must stay free.
  for (const d of days) {
    for (let k = 0; k < 2; k++) {
      const roll = int(100);
      const [from, to] = MEET_NOISE_BLOCKS[int(MEET_NOISE_BLOCKS.length)];
      const what = int(spec.busy.length);
      if (roll >= NOISE_PCT) continue;
      if (busy.some((b) => b.day === d.offset && b.from < to && from < b.to)) continue;
      if (free.some((f) => f.day === d.offset && from <= f.t && f.t < to)) continue;
      busy.push({ day: d.offset, from, to, what });
    }
  }
  busy.sort((x, y) => x.day - y.day || (x.from < y.from ? -1 : x.from > y.from ? 1 : 0));

  // The friend's places: the card's and three others, in spec order.
  const rest = spec.places.filter((p) => p.id !== place.id);
  const chosen: string[] = [place.id];
  for (let i = 0; i < 3 && rest.length > 0; i++) chosen.push(rest.splice(int(rest.length), 1)[0].id);
  const places = spec.places.filter((p) => chosen.includes(p.id)).map((p) => p.id);

  const fields: MeetField[] = ['day', 'time', 'place'];
  if (spot) fields.push('spot');
  if (thing) fields.push('bring');

  // The card.
  const card: MeetCardLine[] = [];
  const line = (field: MeetCardLine['field'], pieces: MeetPiece[], english: string) => card.push({ field, ...meetLine(pieces, english) });
  line('plan', [w('一起', 'yīqǐ', ''), plan], `${plan.english} together`);
  const dayW = (o: number) => meetDayWords(days[o], mode);
  const notOk = w('不行的话', 'bù xíng de huà', '');
  const tooOk = w('也可以', 'yě kěyǐ', '');
  switch (pattern) {
    case 'weekend': {
      const wk = days[combos[0].day].week === 0 ? w('这个周末', 'zhège zhōumò', '') : w('下个周末', 'xià gè zhōumò', '');
      line('day', [wk, '，', meetWeekdayWord(6), w('或者', 'huòzhě', ''), meetWeekdayWord(7), w('都行', 'dōu xíng', '')], `${wk.hanzi === '这个周末' ? 'this' : 'next'} weekend — Saturday or Sunday`);
      break;
    }
    case 'day_clash': {
      const a = dayW(combos[0].day);
      const b = dayW(combos[1].day);
      line('day', [a], mode === 'week' && combos[0].day > 1 ? `on ${a.english}` : a.english);
      line('day', [a, notOk, '，', b, tooOk], `if ${a.english} doesn’t work, ${b.english} is fine too`);
      break;
    }
    default: {
      const a = dayW(combos[0].day);
      line('day', [a], mode === 'week' && combos[0].day > 1 ? `on ${a.english}` : a.english);
    }
  }
  switch (pattern) {
    case 'two_times': {
      const [x, y] = combos[0].times;
      const same = periodOf(Math.floor(meetMinutes(x) / 60)).hanzi === periodOf(Math.floor(meetMinutes(y) / 60)).hanzi;
      const a = meetTimeWords(x);
      const b = meetTimeWords(y, !same);
      line('time', [a, w('或者', 'huòzhě', ''), b], `at ${a.english} or ${b.english}`);
      break;
    }
    case 'range': {
      const p = MEET_PERIODS[period].word;
      line('time', [p, w('都可以', 'dōu kěyǐ', '')], `any time ${p.english}`);
      break;
    }
    case 'time_clash': {
      const a = meetTimeWords(t1);
      const t2 = combos[1].times[0];
      const same = periodOf(Math.floor(m1 / 60)).hanzi === periodOf(Math.floor(meetMinutes(t2) / 60)).hanzi;
      line('time', [a], `at ${a.english}`);
      line('time', [meetTimeWords(t1, false), notOk, '，', meetTimeWords(t2, !same), tooOk], `if ${a.english} doesn’t work, ${meetTimeWords(t2).english} is fine too`);
      break;
    }
    default: {
      const a = meetTimeWords(t1);
      line('time', [a], `at ${a.english}`);
    }
  }
  line('place', [w('去', 'qù', ''), place], `at ${place.english} (${place.hanzi})`);
  if (spot) line('spot', [w('在', 'zài', ''), spot, w('见', 'jiàn', '')], `meet ${spot.english}`);
  if (thing) line('bring', [w('记得', 'jìde', ''), w('带', 'dài', ''), thing, '，', thing.why], `tell them to bring ${thing.english} — ${thing.why.english}`);

  return { days, mode, pattern, plan: plan.id, place: place.id, spot: spot?.id ?? '', thing: thing?.id ?? '', combos, busy, places, fields, card, clash: forced !== null };
}

/** The deal a session's current round plays. */
export function meetDealOf(s: Pick<ActivitySession, 'spec' | 'session_id' | 'round' | 'data'>): MeetDeal | null {
  if (s.spec.kind !== 'meet') return null;
  return meetDeal(s.spec, s.session_id, s.round, s.data.deal ?? 0);
}

/** The free times of a combo (what the card accepts that the diary allows). */
export const meetFreeTimes = (deal: Pick<MeetDeal, 'busy'>, c: MeetCombo): string[] => c.times.filter((t) => !meetBusyAt(deal.busy, c.day, t));

/** A right form (the first free day + time the card accepts): tests, the E2E, the parity vectors. */
export function meetSolution(deal: MeetDeal): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of deal.combos) {
    const t = meetFreeTimes(deal, c)[0];
    if (t !== undefined) {
      out.day = String(c.day);
      out.time = t;
      break;
    }
  }
  out.place = deal.place;
  if (deal.spot) out.spot = deal.spot;
  if (deal.thing) out.bring = deal.thing;
  return out;
}

// ------------------------------------------------------------------ the form

/**
 * The canonical form value for `raw` in `field` (what the room stores), '' to clear, or null when it isn't one this field
 * can take: a day of the diary, a quarter-hour time 08:00–21:45, one of the friend's places, a spot at one of them, a thing.
 */
export function meetSetValue(spec: MeetSpec, deal: MeetDeal, field: string, raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (raw === '') return '';
  switch (field) {
    case 'day': {
      if (!/^[0-9]{1,2}$/.test(raw)) return null;
      const n = Number(raw);
      return n < deal.days.length ? String(n) : null;
    }
    case 'time': {
      const p = parseSlot(raw);
      return p && p.h >= MEET_FIRST_HOUR && p.h <= MEET_LAST_HOUR && MEET_MINUTES.includes(p.m) ? raw : null;
    }
    case 'place':
      return deal.places.includes(raw) ? raw : null;
    case 'spot': {
      const p = meetSpotPlace(spec, raw);
      return p && deal.places.includes(p.id) ? raw : null;
    }
    case 'bring':
      return meetThing(spec, raw) ? raw : null;
  }
  return null;
}

// ------------------------------------------------------------------ the check

/** How a form value reads on the check / the console ("周六 12/18", "15:30", "星光电影院", "电影院门口", "伞"). */
export function meetValueText(spec: MeetSpec, deal: Pick<MeetDeal, 'days'>, field: string, value: string): string {
  if (value === '') return '—';
  switch (field) {
    case 'day': {
      const d = /^[0-9]{1,2}$/.test(value) ? deal.days[Number(value)] : undefined;
      return d ? meetDayShort(d) : value;
    }
    case 'place':
      return meetPlace(spec, value)?.hanzi ?? value;
    case 'spot':
      return meetSpot(spec, value)?.hanzi ?? value;
    case 'bring':
      return meetThing(spec, value)?.hanzi ?? value;
    default:
      return value;
  }
}

/** Times as runs on the quarter-hour grid: "13:00–13:45 / 16:00–17:45", "14:00 / 15:00". */
export function meetTimeRuns(times: readonly string[]): string {
  const ms = Array.from(new Set(times.map(meetMinutes).filter((m) => m >= 0))).sort((a, b) => a - b);
  const runs: string[] = [];
  let i = 0;
  while (i < ms.length) {
    let j = i;
    while (j + 1 < ms.length && ms[j + 1] - ms[j] === 15) j++;
    runs.push(j - i >= 2 ? `${meetClock(ms[i])}–${meetClock(ms[j])}` : ms.slice(i, j + 1).map(meetClock).join(' / '));
    i = j + 1;
  }
  return runs.join(' / ');
}

/** One field of the check. */
export interface MeetFieldCheck {
  field: MeetField;
  verdict: MeetVerdict;
  /** What would have worked (the card's answers the diary allows). */
  asked: string;
  /** What the form says ("—" when empty). */
  agreed: string;
}

const formGet = (form: Record<string, string> | undefined, id: string): string => {
  const fm = form ?? {};
  return Object.prototype.hasOwnProperty.call(fm, id) && typeof fm[id] === 'string' ? fm[id] : '';
};

/**
 * Score the friend's form against the card, per field of the round:
 * - day — right when the card accepts that day and the diary has a free answer on it; `busy` when the card names it but
 *   the diary is busy at every time it accepts there (the first choice of a clash); else wrong;
 * - time — against the card's days (only the form's day when the day is right): right when accepted and free; `busy`
 *   when accepted but the diary is busy then; else wrong;
 * - place / spot / thing — the card's.
 */
export function meetChecks(spec: MeetSpec, deal: MeetDeal, form: Record<string, string> | undefined): MeetFieldCheck[] {
  const dayV = formGet(form, 'day');
  const dayN = /^[0-9]{1,2}$/.test(dayV) && Number(dayV) < deal.days.length ? Number(dayV) : -1;
  const freeDays = deal.combos.filter((c) => meetFreeTimes(deal, c).length > 0).map((c) => c.day);
  const dayRight = dayN >= 0 && freeDays.includes(dayN);
  return deal.fields.map((field) => {
    const value = formGet(form, field);
    let verdict: MeetVerdict;
    let asked: string;
    switch (field) {
      case 'day': {
        asked = Array.from(new Set(freeDays)).sort((a, b) => a - b).map((o) => meetDayShort(deal.days[o])).join(' / ');
        if (value === '') verdict = 'missing';
        else if (dayRight) verdict = 'right';
        else if (dayN >= 0 && deal.combos.some((c) => c.day === dayN)) verdict = 'busy';
        else verdict = 'wrong';
        break;
      }
      case 'time': {
        const cand = deal.combos.filter((c) => !dayRight || c.day === dayN);
        asked = meetTimeRuns(cand.flatMap((c) => meetFreeTimes(deal, c)));
        if (value === '') verdict = 'missing';
        else if (cand.some((c) => c.times.includes(value) && !meetBusyAt(deal.busy, c.day, value))) verdict = 'right';
        else if (cand.some((c) => c.times.includes(value))) verdict = 'busy';
        else verdict = 'wrong';
        break;
      }
      default: {
        const want = field === 'place' ? deal.place : field === 'spot' ? deal.spot : deal.thing;
        asked = meetValueText(spec, deal, field, want);
        verdict = value === '' ? 'missing' : value === want ? 'right' : 'wrong';
      }
    }
    return { field, verdict, asked, agreed: meetValueText(spec, deal, field, value) };
  });
}

/**
 * The friend's warning while filling in the form: is the diary busy at the FORM's day + time? Only the form and the diary
 * are read — never the card — so it gives nothing away (as Book by phone's ⚠ 满).
 */
export function meetFormBusy(deal: Pick<MeetDeal, 'busy' | 'days'>, form: Record<string, string> | undefined): MeetBusy | null {
  const d = formGet(form, 'day');
  const t = formGet(form, 'time');
  if (!/^[0-9]{1,2}$/.test(d) || Number(d) >= deal.days.length || !parseSlot(t)) return null;
  return meetBusyAt(deal.busy, Number(d), t);
}

/** One line per field for the result: "日期 ✓ 周日 12/19" / "时间 ✗ 15:00: you were busy then — it works: 17:00". */
export function meetDetail(checks: readonly MeetFieldCheck[]): string[] {
  return checks.map((c) => {
    const label = MEET_FIELD_LABEL[c.field].hanzi;
    switch (c.verdict) {
      case 'right':
        return `${label} ✓ ${c.agreed}`;
      case 'missing':
        return `${label} ✗ not filled in — it works: ${c.asked}`;
      case 'busy':
        return `${label} ✗ ${c.agreed}: you were busy then — it works: ${c.asked}`;
      default:
        return `${label} ✗ agreed ${c.agreed} — asked ${c.asked}`;
    }
  });
}

/** The `meet` block of the summary (the review page, the homework agent). Clash rounds carry `variant` "clash:<pattern>". */
export function meetSummary(s: Pick<ActivitySession, 'results'>): NonNullable<ActivitySummary['meet']> {
  let right = 0;
  let total = 0;
  let rounds = 0;
  let clashes = 0;
  let solved = 0;
  const missed: string[] = [];
  for (const r of s.results) {
    if (r.skipped || typeof r.items_total !== 'number') continue;
    rounds++;
    right += r.items_right ?? 0;
    total += r.items_total;
    const detail = r.detail ?? [];
    if ((r.variant ?? '').startsWith('clash:')) {
      clashes++;
      const ok = (label: string) => detail.some((l) => l.startsWith(`${label} ✓`));
      if (ok(MEET_FIELD_LABEL.day.hanzi) && ok(MEET_FIELD_LABEL.time.hanzi)) solved++;
    }
    for (const line of detail) {
      const i = line.indexOf(' ✗');
      if (i > 0 && !missed.includes(line.slice(0, i))) missed.push(line.slice(0, i));
    }
  }
  return { rounds, fields_right: right, fields_total: total, clashes, clashes_solved: solved, missed };
}

/** How full the friend's form is: fields with a value / fields this round (the inviter's "2 / 4 written down"). */
export function meetFilled(deal: Pick<MeetDeal, 'fields'>, form: Record<string, string> | undefined): { filled: number; total: number } {
  return { filled: deal.fields.filter((f) => formGet(form, f) !== '').length, total: deal.fields.length };
}

/** The summary line of a round ("约朋友 — 3/4 agreed (a clash)"). */
export function meetRoundLine(spec: MeetSpec, r: ActivityRoundResult): string {
  const title = spec.levels[r.round]?.title.hanzi ?? `Level ${r.round + 1}`;
  if (r.skipped) return `${title} — skipped`;
  const clash = (r.variant ?? '').startsWith('clash:') ? ' (a diary clash)' : '';
  return `${title} — ${r.items_right ?? 0}/${r.items_total ?? 0} agreed${clash}`;
}

/**
 * The meet actions (after the engine's shared controls and `mayAct`): `booking_set` by the friend while the level plays —
 * a field of this round, a value it can take, a change — and `reveal` (✓ Confirm), which scores the form and shows both.
 */
export function stepMeet(s: ActivitySession, spec: MeetSpec, action: ActivityAction): ActivitySession | null {
  const d = s.data;
  const form = d.form ?? {};
  switch (action.type) {
    case 'booking_set': {
      if (s.phase !== 'play' || typeof action.field !== 'string' || action.field.length > BOOKING_MAX_ID) return null;
      const deal = meetDeal(spec, s.session_id, s.round, d.deal ?? 0);
      const field = action.field as MeetField;
      if (!deal.fields.includes(field)) return null;
      const v = meetSetValue(spec, deal, field, action.value);
      if (v === null) return null;
      const has = Object.prototype.hasOwnProperty.call(form, field);
      if (v === '' ? !has : has && form[field] === v) return null;
      const nextForm: Record<string, string> = {};
      for (const [k, x] of Object.entries(form)) if (k !== field) nextForm[k] = x;
      if (v !== '') nextForm[field] = v;
      return { ...s, data: { ...d, form: nextForm } };
    }
    case 'reveal': {
      if (s.phase !== 'play') return null;
      const deal = meetDeal(spec, s.session_id, s.round, d.deal ?? 0);
      const checks = meetChecks(spec, deal, form);
      const right = checks.filter((c) => c.verdict === 'right').length;
      const result: ActivityRoundResult = {
        round: s.round,
        correct: right === checks.length,
        answer: `${right}/${checks.length}`,
        detail: meetDetail(checks),
        by: s.roles.b,
        items_right: right,
        items_total: checks.length,
        variant: `${deal.clash ? 'clash:' : ''}${deal.pattern}`,
      };
      return {
        ...s,
        phase: 'reveal',
        data: { ...d, wrong: checks.filter((c) => c.verdict !== 'right').map((c) => c.field) },
        results: [...s.results.filter((x) => x.round !== s.round), result].sort((x, y) => x.round - y.round),
      };
    }
    default:
      return null;
  }
}

// ------------------------------------------------------------------ validation

const PATTERNS: readonly MeetPattern[] = ['plain', 'two_times', 'range', 'day_clash', 'time_clash', 'weekend'];

/** Problems with a meet spec (empty = fine) — `validateActivitySpec` calls it. */
export function validateMeetSpec(spec: MeetSpec): string[] {
  const p: string[] = [];
  if (!spec.emoji) p.push('needs an emoji');
  const placeIds = new Set<string>();
  const spotIds = new Set<string>();
  for (const pl of spec.places) {
    if (!pl.id || placeIds.has(pl.id)) p.push(`place id "${pl.id}" is empty or repeated`);
    placeIds.add(pl.id);
    if (!pl.hanzi || !pl.pinyin || !pl.english) p.push(`place ${pl.id}: needs hanzi, pinyin and English`);
    if (pl.spots.length === 0) p.push(`place ${pl.id}: needs a meeting spot`);
    for (const s of pl.spots) {
      if (!s.id || s.id.length > BOOKING_MAX_ID || spotIds.has(s.id)) p.push(`spot id "${s.id}" is empty, too long or repeated`);
      spotIds.add(s.id);
      if (!s.hanzi || !s.pinyin || !s.english) p.push(`spot ${s.id}: needs hanzi, pinyin and English`);
    }
  }
  if (spec.places.length < 4) p.push('needs at least 4 places (the friend knows four)');
  const planIds = new Set<string>();
  if (spec.plans.length === 0) p.push('needs plans');
  for (const pl of spec.plans) {
    if (!pl.id || planIds.has(pl.id)) p.push(`plan id "${pl.id}" is empty or repeated`);
    planIds.add(pl.id);
    if (!pl.hanzi || !pl.pinyin || !pl.english) p.push(`plan ${pl.id}: needs hanzi, pinyin and English`);
    if (pl.places.length === 0 || pl.places.some((id) => !placeIds.has(id))) p.push(`plan ${pl.id}: needs places that exist`);
    if (!MEET_PERIODS[pl.period]) p.push(`plan ${pl.id}: unknown period`);
    if (pl.times.length === 0) p.push(`plan ${pl.id}: needs times`);
    for (const t of pl.times) {
      const s = parseSlot(t);
      if (!s || !MEET_MINUTES.includes(s.m) || !sayable(meetMinutes(t))) p.push(`plan ${pl.id}: time ${t} is not a quarter hour 08:00–21:45 (and not one o'clock)`);
      if (!pl.times.some((x) => Math.abs(meetMinutes(x) - meetMinutes(t)) >= 120)) p.push(`plan ${pl.id}: ${t} has no time two hours away (a time clash needs one)`);
      if (!pl.times.some((x) => Math.abs(meetMinutes(x) - meetMinutes(t)) >= 60 && Math.abs(meetMinutes(x) - meetMinutes(t)) <= 180)) p.push(`plan ${pl.id}: ${t} has no time one to three hours away ("两点或者三点" needs one)`);
    }
  }
  const thingIds = new Set<string>();
  for (const t of spec.things) {
    if (!t.id || t.id.length > BOOKING_MAX_ID || thingIds.has(t.id)) p.push(`thing id "${t.id}" is empty, too long or repeated`);
    thingIds.add(t.id);
    if (!t.hanzi || !t.why?.hanzi) p.push(`thing ${t.id}: needs a word and a why`);
    if ((t.plans ?? []).some((id) => !planIds.has(id))) p.push(`thing ${t.id}: an unknown plan`);
  }
  for (const pl of spec.plans) if (!spec.things.some((t) => !t.plans || t.plans.includes(pl.id))) p.push(`plan ${pl.id}: nothing to bring fits it`);
  if (spec.busy.length === 0) p.push('needs things to be busy with');
  if (spec.levels.length === 0) p.push('needs levels');
  spec.levels.forEach((l, i) => {
    const where = `level ${i + 1}`;
    if (!l.title?.hanzi || !l.title.english) p.push(`${where}: needs a title`);
    if (l.days !== 'week' && l.days !== 'relative') p.push(`${where}: days must be week or relative`);
    if (l.bring !== 'never' && l.bring !== 'sometimes' && l.bring !== 'always') p.push(`${where}: bring must be never, sometimes or always`);
    if (l.patterns.length === 0) p.push(`${where}: needs patterns`);
    for (const pt of l.patterns) {
      if (!PATTERNS.includes(pt)) p.push(`${where}: unknown pattern ${pt}`);
      if ((pt === 'day_clash' || pt === 'time_clash') && !l.clash) p.push(`${where}: ${pt} needs clashes on`);
      if (pt === 'weekend' && l.days !== 'relative') p.push(`${where}: weekend needs relative days`);
    }
  });
  if (spec.inviter_phrases.length === 0 || spec.friend_phrases.length === 0) p.push('needs phrases for both sides');
  return p;
}
