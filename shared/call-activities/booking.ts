/**
 * 📞 Book by phone (打电话预订) — the rules (docs/VIDEO_CALLS.md "In-call activities → Book by phone").
 *
 * The CALLER (a) has a task card: book a table / a room with these details. The STAFF (b) has the
 * booking console — the calendar with what is full, the seats / rooms, the dishes to order ahead, a
 * phrasebook — and fills in the form from what they hear, then Confirm (`reveal`). The check compares
 * the form with the card field by field (`bookingChecks`), with the card's flexible answers ("七点或者
 * 七点半都可以") and the console's full slots ("七点已经满了") taken into account.
 *
 * The details of each call are DEALT (`bookingDeal`) from (session id, round, deal) with a seeded
 * generator: the room and both screens get the same card and the same console, every game differs,
 * and a swap / restart deals fresh ones (`data.deal`). Nothing dealt is stored in the session.
 *
 * Pure and parity-tested: the Lab app’s `BookByPhone.kt` is a port (android-lab/parity/fixtures/call-activities.ts).
 */

import type {
  ActivityAction,
  ActivityRoundResult,
  ActivitySession,
  ActivitySummary,
  ActivityWord,
  BookingField,
  BookingOption,
  BookingSpec,
} from './types';

// ------------------------------------------------------------------ constants

/** The longest typed value the form keeps (surname, phone). */
export const BOOKING_MAX_TEXT = 20;
/** The longest field id an action may name. */
export const BOOKING_MAX_ID = 40;

/** Common surnames, each with the way people spell it on the phone (三横王 = "three strokes" Wang). */
export interface BookingSurname {
  hanzi: string;
  /** Capitalised, as in a name: "Zhāng". */
  pinyin: string;
  english: string;
  /** How you say which character it is. */
  spell: ActivityWord;
  /** Easy to tell apart (used when the call doesn't ask for spelling). */
  easy?: boolean;
}

export const BOOKING_SURNAMES: BookingSurname[] = [
  { hanzi: '王', pinyin: 'Wáng', english: 'Wang', easy: true, spell: { hanzi: '三横王', pinyin: 'sān héng Wáng', english: 'three-strokes Wang (三 + a line)' } },
  { hanzi: '李', pinyin: 'Lǐ', english: 'Li', easy: true, spell: { hanzi: '木子李', pinyin: 'mù zǐ Lǐ', english: 'Li of 木 + 子 (tree + child)' } },
  { hanzi: '林', pinyin: 'Lín', english: 'Lin', easy: true, spell: { hanzi: '双木林', pinyin: 'shuāng mù Lín', english: 'Lin of two 木 (two trees)' } },
  { hanzi: '刘', pinyin: 'Liú', english: 'Liu', easy: true, spell: { hanzi: '文刀刘', pinyin: 'wén dāo Liú', english: 'Liu of 文 + 刀 (writing + knife)' } },
  { hanzi: '周', pinyin: 'Zhōu', english: 'Zhou', easy: true, spell: { hanzi: '周末的周', pinyin: 'zhōumò de Zhōu', english: 'Zhou as in 周末 (weekend)' } },
  { hanzi: '黄', pinyin: 'Huáng', english: 'Huang', easy: true, spell: { hanzi: '草头黄', pinyin: 'cǎotóu Huáng', english: 'Huang with the grass top' } },
  { hanzi: '张', pinyin: 'Zhāng', english: 'Zhang', spell: { hanzi: '弓长张', pinyin: 'gōng cháng Zhāng', english: 'Zhang of 弓 + 长 (bow + long) — not 章' } },
  { hanzi: '章', pinyin: 'Zhāng', english: 'Zhang', spell: { hanzi: '立早章', pinyin: 'lì zǎo Zhāng', english: 'Zhang of 立 + 早 (stand + early) — not 张' } },
  { hanzi: '陈', pinyin: 'Chén', english: 'Chen', spell: { hanzi: '耳东陈', pinyin: 'ěr dōng Chén', english: 'Chen of 阝 + 东 (ear + east) — not 程' } },
  { hanzi: '程', pinyin: 'Chéng', english: 'Cheng', spell: { hanzi: '禾呈程', pinyin: 'hé chéng Chéng', english: 'Cheng of 禾 + 呈 (grain + present) — not 陈' } },
  { hanzi: '杨', pinyin: 'Yáng', english: 'Yang', spell: { hanzi: '木易杨', pinyin: 'mù yì Yáng', english: 'Yang of 木 + 易 (tree + easy)' } },
  { hanzi: '吴', pinyin: 'Wú', english: 'Wu', spell: { hanzi: '口天吴', pinyin: 'kǒu tiān Wú', english: 'Wu of 口 + 天 (mouth + sky)' } },
  { hanzi: '胡', pinyin: 'Hú', english: 'Hu', spell: { hanzi: '古月胡', pinyin: 'gǔ yuè Hú', english: 'Hu of 古 + 月 (old + moon)' } },
  { hanzi: '徐', pinyin: 'Xú', english: 'Xu', spell: { hanzi: '双人徐', pinyin: 'shuāng rén Xú', english: 'Xu with the "two people" side (彳)' } },
  { hanzi: '汪', pinyin: 'Wāng', english: 'Wang', spell: { hanzi: '三点水的汪', pinyin: 'sān diǎn shuǐ de Wāng', english: 'Wang with the water side (氵) — not 王' } },
];

export type BookingVerdict = 'right' | 'missing' | 'wrong' | 'full';

/** Why a field is wrong, in a few words (the check, the summary). */
export const BOOKING_REASON: Record<Exclude<BookingVerdict, 'right'>, string> = {
  missing: 'not filled in',
  wrong: 'not what they asked for',
  full: 'that was already full',
};

// ------------------------------------------------------------------ numbers, days and times in words

const ZH_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const PY_DIGITS = ['líng', 'yī', 'èr', 'sān', 'sì', 'wǔ', 'liù', 'qī', 'bā', 'jiǔ'];
const EN_NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const ZH_WEEKDAYS = ['星期天', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const PY_WEEKDAYS = ['xīngqītiān', 'xīngqīyī', 'xīngqī\'èr', 'xīngqīsān', 'xīngqīsì', 'xīngqīwǔ', 'xīngqīliù'];
/** The console's short day names (周六). */
export const BOOKING_SHORT_WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const EN_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A syllable starting with a / o / e takes an apostrophe after another syllable (shí'èr). */
const joinPy = (a: string, b: string) => (a && /^[aoeāáǎàōóǒòēéěè]/.test(b) ? `${a}'${b}` : a + b);

/** 0–99 as a Chinese number (hanzi + pinyin): 十二 shí'èr, 二十一 èrshíyī. */
export function numberWords(n: number): { hanzi: string; pinyin: string } {
  const v = Math.max(0, Math.min(99, Math.floor(n)));
  if (v < 10) return { hanzi: ZH_DIGITS[v], pinyin: PY_DIGITS[v] };
  const tens = Math.floor(v / 10);
  const ones = v % 10;
  let hanzi = tens === 1 ? '十' : `${ZH_DIGITS[tens]}十`;
  let pinyin = tens === 1 ? 'shí' : joinPy(PY_DIGITS[tens], 'shí');
  if (ones > 0) {
    hanzi += ZH_DIGITS[ones];
    pinyin = joinPy(pinyin, PY_DIGITS[ones]);
  }
  return { hanzi, pinyin };
}

/** A number of people / things before a measure word: 2 is 两 (liǎng); 1 is 一 with its tone change before `measureTone`. */
export function countWords(n: number, measureTone = 4): ActivityWord {
  if (n === 2) return { hanzi: '两', pinyin: 'liǎng', english: 'two' };
  if (n === 1) return { hanzi: '一', pinyin: measureTone === 4 ? 'yí' : 'yì', english: 'one' };
  const w = numberWords(n);
  return { ...w, english: n <= 10 ? EN_NUMBERS[n] : String(n) };
}

/** One day of the console's calendar. */
export interface BookingDay {
  /** Days from "today" (0 = today). */
  offset: number;
  month: number;
  day: number;
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
}

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Day of the week (0 = Sunday) of a date in BOOKING_YEAR (Sakamoto). */
export function weekdayOf(year: number, month: number, day: number): number {
  const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  const y = month < 3 ? year - 1 : year;
  return (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + t[month - 1] + day) % 7;
}

/** The (fictional) year the calendars are in — a non-leap year so every month has its usual days. */
export const BOOKING_YEAR = 2027;

/** `count` days from (month, day): the console's calendar, rolling over month / year ends. */
export function bookingCalendar(month: number, day: number, count: number): BookingDay[] {
  const out: BookingDay[] = [];
  let m = month;
  let d = day;
  let y = BOOKING_YEAR;
  for (let i = 0; i < count; i++) {
    out.push({ offset: i, month: m, day: d, weekday: weekdayOf(y, m, d) });
    d++;
    if (d > DAYS_IN_MONTH[m - 1]) {
      d = 1;
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }
  }
  return out;
}

/** "星期六（12月6号）" / "明天（12月6号）" — how the caller says a day. */
export function dayWords(d: BookingDay): ActivityWord {
  const date = `${d.month}月${d.day}号`;
  const datePy = `${numberWords(d.month).pinyin} yuè ${numberWords(d.day).pinyin} hào`;
  const dateEn = `${EN_WEEKDAYS[d.weekday]} ${d.day} ${EN_MONTHS[d.month - 1]}`;
  if (d.offset === 0) return { hanzi: `今天（${date}）`, pinyin: `jīntiān (${datePy})`, english: `today, ${dateEn}` };
  if (d.offset === 1) return { hanzi: `明天（${date}）`, pinyin: `míngtiān (${datePy})`, english: `tomorrow, ${dateEn}` };
  return { hanzi: `${ZH_WEEKDAYS[d.weekday]}（${date}）`, pinyin: `${PY_WEEKDAYS[d.weekday]} (${datePy})`, english: dateEn };
}

/** "周六 12/6" — the console's / the check's short form of a day. */
export const dayShort = (d: BookingDay) => `${BOOKING_SHORT_WEEKDAYS[d.weekday]} ${d.month}/${d.day}`;

/** Hour and minute of "HH:MM" (null when it isn't one). */
export function parseSlot(t: string): { h: number; m: number } | null {
  const m = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(t);
  return m ? { h: Number(m[1]), m: Number(m[2]) } : null;
}

/** The part of the day a time is said with (晚上) — 📍 Let's meet reads its times with it too. */
export function periodOf(h: number): { hanzi: string; pinyin: string } {
  if (h < 5) return { hanzi: '凌晨', pinyin: 'língchén' };
  if (h < 9) return { hanzi: '早上', pinyin: 'zǎoshang' };
  if (h < 12) return { hanzi: '上午', pinyin: 'shàngwǔ' };
  if (h === 12) return { hanzi: '中午', pinyin: 'zhōngwǔ' };
  if (h < 18) return { hanzi: '下午', pinyin: 'xiàwǔ' };
  return { hanzi: '晚上', pinyin: 'wǎnshang' };
}

/** "晚上七点半" (wǎnshang qī diǎn bàn, 7:30 pm). `period: false` leaves out 晚上 (the second time of a pair). */
export function timeWords(t: string, period = true): ActivityWord {
  const p = parseSlot(t);
  if (!p) return { hanzi: t, pinyin: t, english: t };
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  const hour = h12 === 2 ? { hanzi: '两', pinyin: 'liǎng' } : numberWords(h12);
  const per = periodOf(p.h);
  const mins = p.m === 0 ? { hanzi: '', pinyin: '' } : p.m === 30 ? { hanzi: '半', pinyin: ' bàn' } : { hanzi: `${numberWords(p.m).hanzi}分`, pinyin: ` ${numberWords(p.m).pinyin} fēn` };
  const en = `${h12}${p.m === 0 ? '' : `:${String(p.m).padStart(2, '0')}`} ${p.h < 12 ? 'am' : 'pm'}`;
  return {
    hanzi: `${period ? per.hanzi : ''}${hour.hanzi}点${mins.hanzi}`,
    pinyin: `${period ? `${per.pinyin} ` : ''}${hour.pinyin} diǎn${mins.pinyin}`,
    english: en,
  };
}

/** A phone number as you'd say it: digits in groups of 3-4-4, 1 read as 幺 (yāo). */
export function phoneWords(digits: string): ActivityWord {
  const groups = phoneGroups(digits);
  const py = groups.map((g) => g.split('').map((c) => (c === '1' ? 'yāo' : PY_DIGITS[Number(c)] ?? c)).join(' ')).join(', ');
  return { hanzi: groups.join(' '), pinyin: py, english: groups.join(' ') };
}

/** "13805712946" → ["138", "0571", "2946"] (any other length: groups of 4 after the first 3). */
export function phoneGroups(digits: string): string[] {
  if (digits.length <= 3) return digits ? [digits] : [];
  const out = [digits.slice(0, 3)];
  for (let i = 3; i < digits.length; i += 4) out.push(digits.slice(i, i + 4));
  return out;
}

/** A card template with its value filled in: `{x}` in each of hanzi / pinyin / english. */
export function fillSay(t: ActivityWord | undefined, x: ActivityWord): ActivityWord {
  if (!t) return { ...x };
  return { hanzi: t.hanzi.split('{x}').join(x.hanzi), pinyin: t.pinyin.split('{x}').join(x.pinyin), english: t.english.split('{x}').join(x.english) };
}

/** Two card phrases as one line: "晚上七点，七点半也可以". */
const joinLine = (a: ActivityWord, b: ActivityWord): ActivityWord => ({ hanzi: `${a.hanzi}，${b.hanzi}`, pinyin: `${a.pinyin}, ${b.pinyin}`, english: `${a.english}, ${b.english}` });

/** A number of nights: 一晚 yì wǎn, 两晚 liǎng wǎn, 三晚 sān wǎn. */
export function nightsWords(n: number): ActivityWord {
  const c = countWords(n, 3);
  return { hanzi: `${c.hanzi}晚`, pinyin: `${c.pinyin} wǎn`, english: `${c.english} night${n === 1 ? '' : 's'}` };
}

// ------------------------------------------------------------------ the deal

/** The details one field of a call wants. Values are in the form's encoding (`bookingSetValue`). */
export interface BookingWant {
  field: string;
  /** Exactly what the caller would like. */
  want: string;
  /** Every value that is fine (want first; one more for a flexible field). */
  ok: string[];
}

/** One line of the caller's task card. */
export interface BookingCardLine extends ActivityWord {
  field: string;
}

/** What a call (round) deals: the caller's card and the staff's console. */
export interface BookingDeal {
  /** The console's calendar ("today" first). */
  days: BookingDay[];
  /** One per asked field, in the call's order. */
  wants: BookingWant[];
  /** The caller's name and number (also inside `wants`). */
  surname: string;
  phone: string;
  /** The caller's task card. */
  card: BookingCardLine[];
  /** Console: full cells of the time grid, "day@HH:MM". */
  full: string[];
  /** Console: options taken on a day (a seat that evening, a room that night), "field:option@day". */
  sold_out: string[];
}

/** A seeded uint32 stream (FNV-1a of the key, then xorshift32) — the same as the engine's shuffle (📍 Let's meet deals with it too). */
export function seededStream(key: string): () => number {
  let x = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    x ^= key.charCodeAt(i);
    x = Math.imul(x, 0x01000193) >>> 0;
  }
  x = x >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x;
  };
}

export const bookingField = (spec: BookingSpec, id: string): BookingField | null => spec.fields.find((f) => f.id === id) ?? null;
const optionOf = (f: BookingField, id: string): BookingOption | null => f.options?.find((o) => o.id === id) ?? null;
/** The spec's day field (check-in / the day of the booking) — the first of type `day`. */
const dayFieldOf = (spec: BookingSpec): BookingField | null => spec.fields.find((f) => f.type === 'day') ?? null;
const checkoutFieldOf = (spec: BookingSpec): BookingField | null => spec.fields.find((f) => f.type === 'checkout') ?? null;
const timeGridOf = (spec: BookingSpec): BookingField | null => spec.fields.find((f) => f.type === 'time' && f.grid === true) ?? null;

/**
 * Deal the details of call `round` (session `sessionId`, deal `deal`): the calendar, what the caller
 * wants for each asked field (with a second acceptable answer for flexible ones), the card's lines,
 * and the console's full cells / taken options — the caller's first choice taken when the call says so,
 * the acceptable alternative always free. Deterministic: the same arguments always deal the same.
 */
export function bookingDeal(spec: BookingSpec, sessionId: string, round: number, deal = 0): BookingDeal {
  const call = spec.calls[round];
  const next = seededStream(`${sessionId}:${round}:${deal}:booking`);
  const int = (n: number) => (n > 0 ? next() % n : 0);
  const between = (r: [number, number] | undefined, lo: number, hi: number) => {
    const a = r ? r[0] : lo;
    const b = r ? r[1] : hi;
    return b <= a ? a : a + int(b - a + 1);
  };
  const window = Math.max(1, Math.min(31, Math.floor(spec.window)));
  const month = 1 + int(12);
  const dom = 1 + int(28);
  const days = bookingCalendar(month, dom, window);
  const empty: BookingDeal = { days, wants: [], surname: '', phone: '', card: [], full: [], sold_out: [] };
  if (!call) return empty;

  const flex = new Set(call.flex ?? []);
  const full = new Set(call.full ?? []);
  const wants: BookingWant[] = [];
  const card: BookingCardLine[] = [];
  let surname = '';
  let phone = '';
  let dayOffset = -1;
  let checkoutOffset = -1;
  const clampDay = (v: number) => Math.max(0, Math.min(window - 1, v));

  for (const id of call.ask) {
    const f = bookingField(spec, id);
    if (!f) continue;
    switch (f.type) {
      case 'day': {
        dayOffset = clampDay(between(call.days, 1, window - 1));
        wants.push({ field: id, want: String(dayOffset), ok: [String(dayOffset)] });
        card.push({ field: id, ...fillSay(f.say, dayWords(days[dayOffset])) });
        break;
      }
      case 'checkout': {
        const nights = Math.max(1, between(call.nights, 1, 3));
        const from = dayOffset < 0 ? 0 : dayOffset;
        checkoutOffset = clampDay(from + nights);
        wants.push({ field: id, want: String(checkoutOffset), ok: [String(checkoutOffset)] });
        card.push({ field: id, ...(call.checkout_date ? fillSay(f.say, dayWords(days[checkoutOffset])) : fillSay(f.alt_say, nightsWords(checkoutOffset - from))) });
        break;
      }
      case 'time': {
        const slots = f.slots ?? [];
        const pool = (call.times ?? slots).filter((t) => slots.includes(t));
        const pref = pool.length ? pool[int(pool.length)] : '';
        const ok = [pref];
        let line = fillSay(f.say, timeWords(pref));
        if (flex.has(id) && slots.length > 1) {
          const i = slots.indexOf(pref);
          const alt = i + 1 < slots.length ? slots[i + 1] : slots[i - 1];
          ok.push(alt);
          const samePeriod = parseSlot(alt) && parseSlot(pref) && periodOf(parseSlot(alt)!.h).hanzi === periodOf(parseSlot(pref)!.h).hanzi;
          line = joinLine(line, fillSay(f.flex_say, timeWords(alt, !samePeriod)));
        }
        wants.push({ field: id, want: pref, ok });
        card.push({ field: id, ...line });
        break;
      }
      case 'count': {
        const n = between(call.count, f.min ?? 1, f.max ?? 10);
        wants.push({ field: id, want: String(n), ok: [String(n)] });
        card.push({ field: id, ...fillSay(f.say, countWords(n)) });
        break;
      }
      case 'surname': {
        const pool = call.spell ? BOOKING_SURNAMES : BOOKING_SURNAMES.filter((s) => s.easy);
        const s = pool[int(pool.length)];
        surname = s.hanzi;
        wants.push({ field: id, want: s.hanzi, ok: [s.hanzi] });
        // The English names the character too (徐, not just "Xu"): a name can't be worked out from English,
        // and the caller's card is English-first (he says the rest in Chinese himself).
        const x: ActivityWord = call.spell
          ? { hanzi: `${s.hanzi}，${s.spell.hanzi}`, pinyin: `${s.pinyin}, ${s.spell.pinyin}`, english: `${s.english} (${s.hanzi}) — ${s.spell.english}` }
          : { hanzi: s.hanzi, pinyin: s.pinyin, english: `${s.english} (${s.hanzi})` };
        card.push({ field: id, ...fillSay(f.say, x) });
        break;
      }
      case 'phone': {
        let digits = `1${['3', '5', '8'][int(3)]}`;
        for (let i = 0; i < 9; i++) digits += String(int(10));
        phone = digits;
        wants.push({ field: id, want: digits, ok: [digits] });
        card.push({ field: id, ...fillSay(f.say, phoneWords(digits)) });
        break;
      }
      case 'choice': {
        const all = (f.options ?? []).map((o) => o.id);
        const pool = (call.pick?.[id] ?? all).filter((o) => all.includes(o));
        const pref = pool.length ? pool[int(pool.length)] : '';
        const ok = [pref];
        const o = optionOf(f, pref);
        let line: ActivityWord = o ? { ...o.say } : { hanzi: pref, pinyin: '', english: '' };
        if (flex.has(id)) {
          const rest = pool.filter((x) => x !== pref);
          const others = rest.length ? rest : all.filter((x) => x !== pref);
          if (others.length) {
            const alt = others[int(others.length)];
            ok.push(alt);
            const ao = optionOf(f, alt);
            if (ao) line = joinLine(line, fillSay(f.flex_say, ao));
          }
        }
        wants.push({ field: id, want: pref, ok });
        card.push({ field: id, ...line });
        break;
      }
      case 'multi': {
        const all = (f.options ?? []).map((o) => o.id);
        const rest = (call.pick?.[id] ?? all).filter((o) => all.includes(o));
        const k = Math.min(rest.length, Math.max(0, between(call.multi?.[id], 1, 1)));
        const chosen: string[] = [];
        for (let i = 0; i < k; i++) chosen.push(rest.splice(int(rest.length), 1)[0]);
        const want = all.filter((o) => chosen.includes(o)).join(',');
        wants.push({ field: id, want, ok: [want] });
        for (const c of all.filter((o) => chosen.includes(o))) {
          const o = optionOf(f, c);
          if (o) card.push({ field: id, ...o.say });
        }
        break;
      }
    }
  }

  // The console: the time grid's full cells (the caller's first time full when the call says so; their
  // alternative always free) and the taken seats / rooms (likewise, on the day or one night of the stay).
  const fullCells: string[] = [];
  const grid = timeGridOf(spec);
  const tw = grid ? wants.find((w) => w.field === grid.id) : undefined;
  if (grid) {
    for (const d of days) {
      for (const t of grid.slots ?? []) {
        const busy = int(100) < 22;
        if (tw && d.offset === dayOffset) {
          if (t === tw.ok[0]) {
            if (full.has(grid.id) && tw.ok.length > 1) fullCells.push(`${d.offset}@${t}`);
            continue;
          }
          if (tw.ok.includes(t)) continue;
        }
        if (busy) fullCells.push(`${d.offset}@${t}`);
      }
    }
  }
  const stay: number[] = [];
  if (dayOffset >= 0) {
    if (checkoutOffset > dayOffset) for (let n = dayOffset; n < checkoutOffset; n++) stay.push(n);
    else stay.push(dayOffset);
  }
  const taken: string[] = [];
  for (const f of spec.fields) {
    if (f.type !== 'choice' || f.stock !== true) continue;
    const w = wants.find((x) => x.field === f.id);
    const takeFirst = !!w && full.has(f.id) && w.ok.length > 1 && stay.length > 0;
    const night = takeFirst ? stay[int(stay.length)] : -1;
    for (const d of days) {
      for (const o of f.options ?? []) {
        const busy = int(100) < 15;
        if (w && stay.includes(d.offset) && w.ok.includes(o.id)) {
          if (takeFirst && o.id === w.ok[0] && d.offset === night) taken.push(`${f.id}:${o.id}@${d.offset}`);
          continue;
        }
        if (busy) taken.push(`${f.id}:${o.id}@${d.offset}`);
      }
    }
  }
  return { days, wants, surname, phone, card, full: fullCells, sold_out: taken };
}

/** The deal a session's current round plays. */
export function bookingDealOf(s: Pick<ActivitySession, 'spec' | 'session_id' | 'round' | 'data'>): BookingDeal | null {
  if (s.spec.kind !== 'booking') return null;
  return bookingDeal(s.spec, s.session_id, s.round, s.data.deal ?? 0);
}

// ------------------------------------------------------------------ the form

const isDigits = (v: string, max: number) => v.length > 0 && v.length <= max && /^[0-9]+$/.test(v);

/**
 * The canonical form value for `raw` in field `f` (what the room stores), '' to clear, or null when it
 * isn't a value this field can take: a day of the calendar, a slot, a whole number in range, an
 * option id, a comma list of option ids (kept in option order, each once), or typed text (cut to
 * BOOKING_MAX_TEXT).
 */
export function bookingSetValue(spec: BookingSpec, f: BookingField, raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (raw === '') return '';
  switch (f.type) {
    case 'day':
    case 'checkout': {
      if (!isDigits(raw, 2)) return null;
      const n = Number(raw);
      return n < Math.floor(spec.window) ? String(n) : null;
    }
    case 'time':
      return (f.slots ?? []).includes(raw) ? raw : null;
    case 'count': {
      if (!isDigits(raw, 2)) return null;
      const n = Number(raw);
      return n >= (f.min ?? 1) && n <= (f.max ?? 99) ? String(n) : null;
    }
    case 'surname':
    case 'phone':
      return raw.slice(0, BOOKING_MAX_TEXT);
    case 'choice':
      return optionOf(f, raw) ? raw : null;
    case 'multi': {
      const ids = raw.split(',');
      if (ids.some((id) => !optionOf(f, id))) return null;
      return (f.options ?? []).map((o) => o.id).filter((id) => ids.includes(id)).join(',');
    }
  }
  return null;
}

/** The fields the staff's form shows in round `round` (the call's asked fields that exist). */
export function bookingFormFields(spec: BookingSpec, round: number): BookingField[] {
  const out: BookingField[] = [];
  for (const id of spec.calls[round]?.ask ?? []) {
    const f = bookingField(spec, id);
    if (f && !out.includes(f)) out.push(f);
  }
  return out;
}

// ------------------------------------------------------------------ the check

const SPACES = ' \t\n\r 　';
const dropSpaces = (v: string) => v.split('').filter((c) => !SPACES.includes(c)).join('');

/** A typed surname as compared: no spaces, a trailing 先生 / 女士 / 小姐 dropped. */
export function normSurname(v: string): string {
  const s = dropSpaces(v);
  for (const t of ['先生', '女士', '小姐']) if (s.length > t.length && s.endsWith(t)) return s.slice(0, s.length - t.length);
  return s;
}

/** Only the digits of a typed phone number. */
export const normPhone = (v: string) => v.split('').filter((c) => c >= '0' && c <= '9').join('');

/** How a form value reads on the check / the console ("周六 12/6", "19:30", "靠窗", "吃素、花生过敏"). */
export function bookingValueText(f: BookingField, value: string, days: readonly BookingDay[]): string {
  if (value === '') return '—';
  switch (f.type) {
    case 'day':
    case 'checkout': {
      const d = /^[0-9]{1,2}$/.test(value) ? days[Number(value)] : undefined;
      return d ? dayShort(d) : value;
    }
    case 'phone': {
      const digits = normPhone(value);
      return digits ? phoneGroups(digits).join(' ') : value;
    }
    case 'surname':
      return dropSpaces(value) || '—';
    case 'choice':
      return optionOf(f, value)?.hanzi ?? value;
    case 'multi':
      return value.split(',').map((id) => optionOf(f, id)?.hanzi ?? id).join('、');
    default:
      return value;
  }
}

/** One field of the check. */
export interface BookingFieldCheck {
  field: string;
  verdict: BookingVerdict;
  /** What the caller asked for ("19:00 / 19:30"). */
  asked: string;
  /** What the form says ("—" when empty). */
  booked: string;
}

/**
 * Score the staff's form against the caller's card: per asked field, in order — empty → missing; a value
 * the card doesn't accept → wrong; an accepted time whose grid cell is full that day, or an accepted
 * seat / room taken that day (any night of the stay) → full; else right. The day of a "full" check is the
 * form's (or, not filled in, the card's).
 */
export function bookingChecks(spec: BookingSpec, deal: BookingDeal, form: Record<string, string> | undefined): BookingFieldCheck[] {
  const fm = form ?? {};
  const get = (id: string) => (Object.prototype.hasOwnProperty.call(fm, id) && typeof fm[id] === 'string' ? fm[id] : '');
  const dayF = dayFieldOf(spec);
  const outF = checkoutFieldOf(spec);
  const want = (id: string) => deal.wants.find((w) => w.field === id);
  const dayOf = (f: BookingField | null): number => {
    if (!f) return -1;
    const v = get(f.id) || want(f.id)?.want || '';
    // Only a day of the calendar counts (a canonical value); anything else is no day.
    return /^[0-9]{1,2}$/.test(v) && Number(v) < deal.days.length ? Number(v) : -1;
  };
  const from = dayOf(dayF);
  const to = dayOf(outF);
  const stay: number[] = [];
  if (from >= 0) {
    if (to > from) for (let n = from; n < to; n++) stay.push(n);
    else stay.push(from);
  }
  return deal.wants.flatMap((w) => {
    const f = bookingField(spec, w.field);
    if (!f) return [];
    const value = get(f.id);
    const asked = f.type === 'surname' || f.type === 'phone' || f.type === 'multi' || f.type === 'day' || f.type === 'checkout' || f.type === 'count'
      ? bookingValueText(f, w.want, deal.days)
      : w.ok.map((v) => bookingValueText(f, v, deal.days)).join(' / ');
    const booked = bookingValueText(f, value, deal.days);
    let verdict: BookingVerdict;
    if (value === '' || (f.type === 'surname' && normSurname(value) === '') || (f.type === 'phone' && normPhone(value) === '')) verdict = 'missing';
    else if (f.type === 'surname') verdict = normSurname(value) === w.want ? 'right' : 'wrong';
    else if (f.type === 'phone') verdict = normPhone(value) === w.want ? 'right' : 'wrong';
    else if (!w.ok.includes(value)) verdict = 'wrong';
    else if (f.type === 'time' && f.grid === true && from >= 0 && deal.full.includes(`${from}@${value}`)) verdict = 'full';
    else if (f.type === 'choice' && f.stock === true && stay.some((n) => deal.sold_out.includes(`${f.id}:${value}@${n}`))) verdict = 'full';
    else verdict = 'right';
    return [{ field: f.id, verdict, asked, booked }];
  });
}

/**
 * The console's warning while the staff fills in the form: is the value of `fieldId` already full on the
 * FORM's day (a time grid cell marked 满, or a seat / room taken on the day / any night of the stay)?
 * Only the form is read — never the caller's card — so the warning gives nothing away (Dec 2026: a 满 time
 * was easy to book without noticing; only the check said "that was already full").
 */
export function bookingValueFull(spec: BookingSpec, deal: BookingDeal, form: Record<string, string> | undefined, fieldId: string): boolean {
  const fm = form ?? {};
  const get = (id: string) => (Object.prototype.hasOwnProperty.call(fm, id) && typeof fm[id] === 'string' ? fm[id] : '');
  const f = bookingField(spec, fieldId);
  const value = f ? get(f.id) : '';
  if (!f || value === '') return false;
  const dayOf = (d: BookingField | null): number => {
    const v = d ? get(d.id) : '';
    return /^[0-9]{1,2}$/.test(v) && Number(v) < deal.days.length ? Number(v) : -1;
  };
  const from = dayOf(dayFieldOf(spec));
  if (from < 0) return false;
  if (f.type === 'time' && f.grid === true) return deal.full.includes(`${from}@${value}`);
  if (f.type === 'choice' && f.stock === true) {
    const to = dayOf(checkoutFieldOf(spec));
    const stay: number[] = [];
    if (to > from) for (let n = from; n < to; n++) stay.push(n);
    else stay.push(from);
    return stay.some((n) => deal.sold_out.includes(`${f.id}:${value}@${n}`));
  }
  return false;
}

/** One line per field for the result: "日期 ✓ 周六 12/6" / "时间 ✗ 19:00 was already full — asked 19:00 / 19:30". */
export function bookingDetail(spec: BookingSpec, checks: readonly BookingFieldCheck[]): string[] {
  return checks.map((c) => {
    const label = bookingField(spec, c.field)?.label.hanzi ?? c.field;
    switch (c.verdict) {
      case 'right':
        return `${label} ✓ ${c.booked}`;
      case 'missing':
        return `${label} ✗ not filled in — asked ${c.asked}`;
      case 'full':
        return `${label} ✗ ${c.booked} was already full — asked ${c.asked}`;
      default:
        return `${label} ✗ booked ${c.booked} — asked ${c.asked}`;
    }
  });
}

/** Fields right / fields checked over the session's confirmed calls (skipped calls don't count). */
export function bookingTally(results: readonly ActivityRoundResult[]): { right: number; total: number } {
  let right = 0;
  let total = 0;
  for (const r of results) {
    if (r.skipped || typeof r.items_total !== 'number') continue;
    right += r.items_right ?? 0;
    total += r.items_total;
  }
  return { right, total };
}

/** The `booking` block of the summary (the review page, the homework agent). */
export function bookingSummary(s: Pick<ActivitySession, 'results'> & { spec: BookingSpec }): NonNullable<ActivitySummary['booking']> {
  const t = bookingTally(s.results);
  const missed: string[] = [];
  for (const r of s.results) {
    if (r.skipped) continue;
    for (const line of r.detail ?? []) {
      const i = line.indexOf(' ✗');
      if (i > 0 && !missed.includes(line.slice(0, i))) missed.push(line.slice(0, i));
    }
  }
  return {
    venue: s.spec.venue,
    calls: s.results.filter((r) => !r.skipped && typeof r.items_total === 'number').length,
    fields_right: t.right,
    fields_total: t.total,
    missed,
  };
}

/** How full the staff's form is: asked fields with a value / asked fields (the caller's "3 / 7 filled in"). */
export function bookingFilled(spec: BookingSpec, round: number, form: Record<string, string> | undefined): { filled: number; total: number } {
  const fields = bookingFormFields(spec, round);
  const fm = form ?? {};
  return { filled: fields.filter((f) => Object.prototype.hasOwnProperty.call(fm, f.id) && fm[f.id] !== '').length, total: fields.length };
}

/**
 * The booking actions (after the engine's shared controls and `mayAct`): `booking_set` by the staff
 * while the call plays — a field of this call, a value the field can take, a change — and `reveal`
 * (Confirm booking), which scores the form and shows it to both.
 */
export function stepBooking(s: ActivitySession, spec: BookingSpec, action: ActivityAction): ActivitySession | null {
  const d = s.data;
  const form = d.form ?? {};
  switch (action.type) {
    case 'booking_set': {
      if (s.phase !== 'play' || typeof action.field !== 'string' || action.field.length > BOOKING_MAX_ID) return null;
      if (!(spec.calls[s.round]?.ask ?? []).includes(action.field)) return null;
      const f = bookingField(spec, action.field);
      if (!f) return null;
      const v = bookingSetValue(spec, f, action.value);
      if (v === null) return null;
      const has = Object.prototype.hasOwnProperty.call(form, f.id);
      if (v === '' ? !has : has && form[f.id] === v) return null;
      const next: Record<string, string> = {};
      for (const [k, x] of Object.entries(form)) if (k !== f.id) next[k] = x;
      if (v !== '') next[f.id] = v;
      return { ...s, data: { ...d, form: next } };
    }
    case 'reveal': {
      if (s.phase !== 'play') return null;
      const deal = bookingDeal(spec, s.session_id, s.round, d.deal ?? 0);
      const checks = bookingChecks(spec, deal, form);
      const right = checks.filter((c) => c.verdict === 'right').length;
      const result: ActivityRoundResult = {
        round: s.round,
        correct: right === checks.length,
        answer: `${right}/${checks.length}`,
        detail: bookingDetail(spec, checks),
        by: s.roles.b,
        items_right: right,
        items_total: checks.length,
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

/** Problems with a booking spec (empty = fine) — `validateActivitySpec` calls it. */
export function validateBookingSpec(spec: BookingSpec): string[] {
  const p: string[] = [];
  const W = spec.window;
  if (!Number.isInteger(W) || W < 2 || W > 31) p.push('window must be 2–31 days');
  if (!spec.business?.hanzi) p.push('needs a business name');
  if (!spec.venue) p.push('needs a venue');
  const ids = new Set<string>();
  const TYPES = ['day', 'checkout', 'time', 'count', 'surname', 'phone', 'choice', 'multi'];
  for (const f of spec.fields) {
    if (!f.id || f.id.length > BOOKING_MAX_ID || ids.has(f.id)) p.push(`field id "${f.id}" is empty, too long or repeated`);
    ids.add(f.id);
    if (!TYPES.includes(f.type)) p.push(`field ${f.id}: unknown type ${f.type}`);
    if (!f.label?.hanzi) p.push(`field ${f.id}: needs a label`);
    if (f.type === 'choice' || f.type === 'multi') {
      const opts = f.options ?? [];
      if (opts.length === 0) p.push(`field ${f.id}: needs options`);
      const oids = new Set<string>();
      for (const o of opts) {
        if (!o.id || o.id.includes(',') || oids.has(o.id)) p.push(`field ${f.id}: option id "${o.id}" is empty, has a comma or is repeated`);
        oids.add(o.id);
        if (!o.say?.hanzi) p.push(`field ${f.id}: option ${o.id} needs a card line`);
      }
    }
    if (f.type === 'time') {
      const slots = f.slots ?? [];
      if (slots.length === 0) p.push(`field ${f.id}: needs slots`);
      if (slots.some((t) => !parseSlot(t)) || new Set(slots).size !== slots.length) p.push(`field ${f.id}: slots must be different HH:MM times`);
    }
    if (f.type === 'count' && !((f.min ?? 1) >= 1 && (f.min ?? 1) <= (f.max ?? 99) && (f.max ?? 99) <= 99)) p.push(`field ${f.id}: min / max out of order`);
    if (f.stock && f.type !== 'choice') p.push(`field ${f.id}: only a choice can have stock`);
    if (f.grid && f.type !== 'time') p.push(`field ${f.id}: only a time can have a grid`);
  }
  if (spec.fields.filter((f) => f.type === 'day').length > 1) p.push('one day field at most');
  if (spec.fields.filter((f) => f.type === 'checkout').length > 1) p.push('one checkout field at most');
  if (spec.fields.filter((f) => f.type === 'time' && f.grid).length > 1) p.push('one time grid at most');
  if (spec.calls.length === 0) p.push('booking needs calls');
  spec.calls.forEach((c, ci) => {
    const where = `call ${ci + 1}`;
    if (!c.title || !c.title_zh) p.push(`${where}: needs a title`);
    if (c.ask.length === 0) p.push(`${where}: asks for nothing`);
    if (new Set(c.ask).size !== c.ask.length) p.push(`${where}: a field twice`);
    let sawDay = false;
    for (const id of c.ask) {
      const f = bookingField(spec, id);
      if (!f) {
        p.push(`${where}: no field ${id}`);
        continue;
      }
      if (f.type === 'day') sawDay = true;
      if (f.type === 'checkout' && !sawDay) p.push(`${where}: checkout before the day`);
      if (f.type === 'checkout' && (c.checkout_date ? !f.say : !f.alt_say)) p.push(`${where}: checkout needs its card line`);
    }
    const inAsk = (id: string) => c.ask.includes(id);
    for (const id of c.flex ?? []) {
      const f = bookingField(spec, id);
      if (!inAsk(id) || !f || (f.type !== 'time' && f.type !== 'choice')) p.push(`${where}: only an asked time or choice can be flexible (${id})`);
      else if (!f.flex_say) p.push(`${where}: ${id} needs a flex line`);
    }
    for (const id of c.full ?? []) {
      const f = bookingField(spec, id);
      if (!(c.flex ?? []).includes(id)) p.push(`${where}: ${id} can only be full when it is flexible`);
      else if (f && f.type === 'time' && !f.grid) p.push(`${where}: ${id} is full but has no grid`);
      else if (f && f.type === 'choice' && !f.stock) p.push(`${where}: ${id} is full but has no stock`);
      if (f && f.type === 'choice' && (c.pick?.[id] ?? f.options ?? []).length < 2 && (f.options ?? []).length < 2) p.push(`${where}: ${id} needs a second option`);
    }
    const [d0, d1] = c.days ?? [1, W - 1];
    if (!(Number.isInteger(d0) && Number.isInteger(d1) && d0 >= 0 && d0 <= d1 && d1 < W)) p.push(`${where}: days out of the calendar`);
    if (c.ask.some((id) => bookingField(spec, id)?.type === 'checkout')) {
      const [n0, n1] = c.nights ?? [1, 3];
      if (!(n0 >= 1 && n0 <= n1 && d1 + n1 < W)) p.push(`${where}: the stay runs past the calendar`);
    }
    for (const id of c.ask) {
      const f = bookingField(spec, id);
      if (f?.type === 'count' && c.count && !(c.count[0] >= (f.min ?? 1) && c.count[0] <= c.count[1] && c.count[1] <= (f.max ?? 99))) p.push(`${where}: count out of range`);
      if (f?.type === 'time' && (c.times ?? []).some((t) => !(f.slots ?? []).includes(t))) p.push(`${where}: a time that is not a slot`);
      if ((f?.type === 'choice' || f?.type === 'multi') && (c.pick?.[id] ?? []).some((o) => !optionOf(f, o))) p.push(`${where}: ${id} picks an unknown option`);
      if (f?.type === 'multi') {
        const pool = c.pick?.[id] ?? (f.options ?? []).map((o) => o.id);
        const [k0, k1] = c.multi?.[id] ?? [1, 1];
        if (!(k0 >= 1 && k0 <= k1 && k1 <= pool.length)) p.push(`${where}: ${id} asks for more options than it has`);
      }
    }
  });
  if (spec.staff_phrases.length === 0 || spec.caller_phrases.length === 0) p.push('needs phrases for both sides');
  return p;
}
