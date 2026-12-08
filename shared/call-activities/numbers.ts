/**
 * 🔢 Numbers (听数字) — the rules (docs/VIDEO_CALLS.md "In-call activities → Numbers").
 *
 * Jerome: "I think my numbers are bad… she has to read a number out and I have to type it in… you have
 * like a 2-minute timer. And we should try and do it each lesson."
 *
 * The READER (b, the tutor) sees the number in digits with how to say it (三千五百八十 sān qiān wǔ bǎi
 * bāshí) and reads it aloud; the TYPER (a, the student) sees only a number pad and types what he hears.
 * A round is a 2-minute race (room clock: `data.ends_at`): right → +1 and the next number; wrong → try
 * again (the reader sees what he typed); the reader may Skip (a miss). Time up → a summary for both;
 * Play again (`next`) deals fresh numbers.
 *
 * The numbers are DEALT from (session id, round, deal, level, index) with a seeded generator, so the
 * room and both screens agree and nothing dealt is stored. Each level leans on the tricky cases: 零
 * inside numbers, 一十 vs 十, 两 vs 二, the 万 boundaries.
 *
 * `numberReading` is THE one place a number becomes Chinese (hanzi + pinyin, 一 / 不 tone changes via
 * `applyYiBuToneChanges`, 两 and 零 rules). Pure and parity-tested: the Lab app's `Numbers.kt` is a port
 * (android-lab/parity/fixtures/call-activities.ts).
 */

import { applyYiBuToneChanges } from '../pinyin/toneChange';
import type { ActivityAction, ActivityRoundResult, ActivitySession, ActivitySummary, NumbersDone, NumbersSpec } from './types';

// ------------------------------------------------------------------ constants

/** The catalogue id (and kind) other features start the game by. */
export const NUMBERS_ACTIVITY_ID = 'numbers';

export type NumbersLevel = 'small' | 'hundreds' | 'wan' | 'price' | 'phone' | 'date';
export const NUMBERS_LEVELS: NumbersLevel[] = ['small', 'hundreds', 'wan', 'price', 'phone', 'date'];
/** A sensible middle: 零 in the middle and 两千 without the 万 grouping yet. */
export const NUMBERS_DEFAULT_LEVEL: NumbersLevel = 'hundreds';

export const NUMBERS_LEVEL_INFO: Record<NumbersLevel, { label: string; zh: string; hint: string }> = {
  small: { label: '0–99', zh: '一到九十九', hint: '十一 · 二十 · 九十九' },
  hundreds: { label: '100–9,999', zh: '百和千', hint: '零 in the middle · 两千' },
  wan: { label: '万 10,000+', zh: '万', hint: 'grouping by 万' },
  price: { label: 'Prices ¥', zh: '价钱', hint: '块 / 毛 · 三十八块五' },
  phone: { label: 'Phone numbers', zh: '电话号码', hint: '11 digits · 1 = 幺 yāo' },
  date: { label: 'Years · dates · times', zh: '年月日', hint: '2026年 · 12月8号 · 8:30' },
};

/** Round length (seconds): the catalogue's default, and the range `numbers_go` takes. */
export const NUMBERS_SECONDS = 120;
export const NUMBERS_MIN_SECONDS = 5;
export const NUMBERS_MAX_SECONDS = 600;
/** The timer chips the starter picks from (seconds). */
export const NUMBERS_TIMER_CHOICES = [60, 120, 180];
/** The longest typed answer the room takes. */
export const NUMBERS_MAX_TYPED = 24;
/** How many wrong tries on one number are kept (the latest). */
export const NUMBERS_MAX_ATTEMPTS = 8;
/** A device's "time's up" is taken this early (clocks are a little apart). */
export const NUMBERS_END_SLACK_MS = 1500;
/** At most this many missed numbers in the kept summary. */
export const NUMBERS_MAX_MISSED = 20;

export const isNumbersLevel = (v: unknown): v is NumbersLevel => typeof v === 'string' && (NUMBERS_LEVELS as string[]).includes(v);
export const numbersLevelOf = (v: unknown): NumbersLevel => (isNumbersLevel(v) ? v : NUMBERS_DEFAULT_LEVEL);

// ------------------------------------------------------------------ reading a number

const ZH = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const PY = ['líng', 'yī', 'èr', 'sān', 'sì', 'wǔ', 'liù', 'qī', 'bā', 'jiǔ'];

/** One word of a reading: hanzi + its pinyin (words are spaced in the pinyin line). */
interface Word {
  h: string;
  p: string;
}

/** A syllable starting with a / o / e takes an apostrophe after another syllable (shí'èr). */
const joinPy = (a: string, b: string) => (a && /^[aoeāáǎàōóǒòēéěè]/.test(b) ? `${a}'${b}` : a + b);

const LIANG: Word = { h: '两', p: 'liǎng' };
const digit = (d: number): Word => ({ h: ZH[d], p: PY[d] });

/**
 * A 1–9999 group as words. `lead`: it starts the whole number (十一 not 一十一; 两百 at the start);
 * `wan`: it is the multiplier of 万 (a lone 2 is 两万). 两 before 千 always (一万两千), before 百 only at
 * the start (两百 but 一千二百); 零 once for any run of zeros between digits; trailing zeros are silent.
 */
function groupWords(v: number, lead: boolean, wan: boolean): Word[] {
  const ds = [Math.floor(v / 1000) % 10, Math.floor(v / 100) % 10, Math.floor(v / 10) % 10, v % 10];
  const out: Word[] = [];
  let seen = false;
  let zero = false;
  for (let k = 0; k < 4; k++) {
    const d = ds[k];
    if (d === 0) {
      if (seen) zero = true;
      continue;
    }
    if (zero) {
      out.push(digit(0));
      zero = false;
    }
    if (k === 0) {
      out.push(d === 2 ? LIANG : digit(d), { h: '千', p: 'qiān' });
    } else if (k === 1) {
      out.push(d === 2 && lead && !seen ? LIANG : digit(d), { h: '百', p: 'bǎi' });
    } else if (k === 2) {
      // The tens and the ones are one word (bāshíwǔ): 十 alone at the start, 一十 in the middle.
      const w: Word = d === 1 && lead && !seen ? { h: '十', p: 'shí' } : { h: `${ZH[d]}十`, p: joinPy(PY[d], 'shí') };
      if (ds[3] > 0) {
        w.h += ZH[ds[3]];
        w.p = joinPy(w.p, PY[ds[3]]);
      }
      out.push(w);
      return out;
    } else {
      out.push(d === 2 && wan && v === 2 ? LIANG : digit(d));
    }
    seen = true;
  }
  return out;
}

/** The words of a whole number 0–99,999,999 (no tone changes yet). */
function integerWords(n: number): Word[] {
  const v = Math.max(0, Math.min(99_999_999, Math.floor(n)));
  if (v === 0) return [digit(0)];
  const hi = Math.floor(v / 10000);
  const lo = v % 10000;
  const out: Word[] = [];
  if (hi > 0) out.push(...groupWords(hi, true, true), { h: '万', p: 'wàn' });
  if (lo > 0) {
    if (hi > 0 && lo < 1000) out.push(digit(0));
    out.push(...groupWords(lo, hi === 0, false));
  }
  return out;
}

const toReading = (ws: Word[], toneChange = true): { hanzi: string; pinyin: string } => {
  const hanzi = ws.map((w) => w.h).join('');
  const pinyin = ws.map((w) => w.p).join(' ');
  return { hanzi, pinyin: toneChange ? applyYiBuToneChanges(hanzi, pinyin) : pinyin };
};

/**
 * THE Chinese reading of a whole number 0–99,999,999 (larger is clamped): hanzi + pinyin with the
 * 一 tone changes (一百 yì bǎi, 一万 yí wàn, 十一 shíyī). 3,580 → 三千五百八十 sān qiān wǔ bǎi bāshí;
 * 2,005 → 两千零五 liǎng qiān líng wǔ; 110 → 一百一十; 10,001 → 一万零一; 20,000,000 → 两千万.
 */
export function numberReading(n: number): { hanzi: string; pinyin: string } {
  return toReading(integerWords(n));
}

/** A price in jiao (¥38.5 = 385): 三十八块五 sānshíbā kuài wǔ, 两块五, 五毛, 一百零五块. */
export function priceReading(jiao: number): { hanzi: string; pinyin: string } {
  const v = Math.max(0, Math.floor(jiao));
  const yuan = Math.floor(v / 10);
  const mao = v % 10;
  const ws: Word[] = [];
  if (yuan > 0) ws.push(...(yuan === 2 ? [LIANG] : integerWords(yuan)), { h: '块', p: 'kuài' });
  if (mao > 0) {
    if (yuan > 0) ws.push(digit(mao));
    else ws.push(mao === 2 ? LIANG : digit(mao), { h: '毛', p: 'máo' });
  }
  if (ws.length === 0) ws.push(digit(0), { h: '块', p: 'kuài' });
  return toReading(ws);
}

/** A phone number digit by digit in groups of 3-4-4, 1 as 幺 (yāo): 幺三八 零五七幺 二九四六. */
export function phoneReading(digits: string): { hanzi: string; pinyin: string } {
  const groups = phoneGroupsOf(digits);
  const h = (c: string) => (c === '1' ? '幺' : ZH[Number(c)] ?? c);
  const p = (c: string) => (c === '1' ? 'yāo' : PY[Number(c)] ?? c);
  return {
    hanzi: groups.map((g) => g.split('').map(h).join('')).join(' '),
    pinyin: groups.map((g) => g.split('').map(p).join(' ')).join(', '),
  };
}

/** "13805712946" → ["138", "0571", "2946"]. */
export function phoneGroupsOf(digits: string): string[] {
  if (digits.length <= 3) return digits ? [digits] : [];
  const out = [digits.slice(0, 3)];
  for (let i = 3; i < digits.length; i += 4) out.push(digits.slice(i, i + 4));
  return out;
}

/** A year digit by digit: 2026 → 二零二六年 èr líng èr liù nián. */
export function yearReading(year: number): { hanzi: string; pinyin: string } {
  const ds = String(Math.max(0, Math.floor(year))).split('').map(Number);
  return { hanzi: `${ds.map((d) => ZH[d]).join('')}年`, pinyin: `${ds.map((d) => PY[d]).join(' ')} nián` };
}

/** A date: 12月8号 → 十二月八号 shí'èr yuè bā hào (一月一号 yīyuè yī hào). */
export function dateReading(month: number, day: number): { hanzi: string; pinyin: string } {
  return toReading([...integerWords(month), { h: '月', p: 'yuè' }, ...integerWords(day), { h: '号', p: 'hào' }]);
}

/**
 * A clock time: 8:30 → 八点半; 2:00 → 两点; 9:05 → 九点零五分; 3:15 → 三点十五分. No tone change for
 * the hour (一点 is yī diǎn as a time).
 */
export function timeReading(h: number, m: number): { hanzi: string; pinyin: string } {
  const ws: Word[] = [...(h === 2 ? [LIANG] : integerWords(h)), { h: '点', p: 'diǎn' }];
  if (m === 30) ws.push({ h: '半', p: 'bàn' });
  else if (m > 0 && m < 10) ws.push(digit(0), digit(m), { h: '分', p: 'fēn' });
  else if (m >= 10) ws.push(...integerWords(m), { h: '分', p: 'fēn' });
  return toReading(ws, false);
}

/** 3580 → "3,580". */
export function groupThousands(n: number): string {
  const s = String(Math.max(0, Math.floor(n)));
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ',';
    out += s[i];
  }
  return out;
}

// ------------------------------------------------------------------ the deal

/** What the typer types: a whole number, a price, a phone number, a year, a date (m/d) or a time (h:mm). */
export type NumbersItemKind = 'int' | 'price' | 'phone' | 'year' | 'date' | 'time';

/** One dealt number. */
export interface NumbersItem {
  kind: NumbersItemKind;
  /** The canonical answer: "3580", "38.5", "13805712946", "2026", "12/8", "8:30". */
  answer: string;
  /** What the reader sees big: "3,580", "¥38.5", "138 0571 2946", "2026年", "12月8号", "8:30". */
  shown: string;
  hanzi: string;
  pinyin: string;
}

/** A seeded uint32 stream: FNV-1a of `key`, then xorshift32 (the engine's shuffle). */
function stream(key: string): (n: number) => number {
  let x = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    x ^= key.charCodeAt(i);
    x = Math.imul(x, 0x01000193) >>> 0;
  }
  x = x >>> 0 || 1;
  return (n: number) => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return n > 0 ? x % n : 0;
  };
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const intItem = (n: number): NumbersItem => ({ kind: 'int', answer: String(n), shown: groupThousands(n), ...numberReading(n) });

/**
 * The `index`-th number of a round (0-based), dealt from `key` (session id, round and deal — see
 * `numbersKey`). Deterministic; every index is independent, so the sequence never runs out.
 */
export function numbersItem(level: NumbersLevel, key: string, index: number): NumbersItem {
  const int = stream(`${key}:${level}:${index}`);
  const c = int(10);
  switch (level) {
    case 'small': {
      const n = c === 0 ? int(11) : c <= 2 ? 11 + int(9) : c === 3 ? (2 + int(8)) * 10 : 20 + int(80);
      return intItem(n);
    }
    case 'hundreds': {
      let n: number;
      if (c === 0) n = (1 + int(9)) * 100 + 1 + int(9); // 105 一百零五
      else if (c === 1) n = (1 + int(9)) * 1000 + (1 + int(9)) * 10; // 1,010 一千零一十
      else if (c === 2) n = (1 + int(9)) * 1000 + 1 + int(9); // 2,005 两千零五
      else if (c === 3) n = int(2) === 0 ? 200 + int(100) : 2000 + int(1000); // 两百 / 两千
      else if (c === 4) n = (1 + int(9)) * 100 + 10 + int(10); // 110 一百一十
      else if (c === 5) n = int(2) === 0 ? (1 + int(9)) * 100 : (1 + int(9)) * 1000;
      else n = 100 + int(9900);
      return intItem(n);
    }
    case 'wan': {
      let n: number;
      if (c === 0) n = (1 + int(99)) * 10000 + 1 + int(999); // 一万零五
      else if (c === 1) n = (1 + int(99)) * 10000; // 三十万
      else if (c === 2) n = (10 + int(10)) * 10000 + int(10) * 1000; // 十一万 · 十五万三千
      else if (c === 3) n = 2 * [10000, 100000, 1000000, 10000000][int(4)]; // 两万 · 二十万 · 两百万 · 两千万
      else if (c === 4) n = int(2) === 0 ? (1 + int(99)) * 10000 + (1 + int(9)) * 100 : (1 + int(9)) * 1000000 + (1 + int(9)) * 10000; // 一万零三百 · 一百零一万
      else {
        const lo = [10000, 100000, 1000000, 10000000][int(4)];
        n = lo + int(9 * lo);
      }
      return intItem(n);
    }
    case 'price': {
      let j: number;
      if (c === 0) j = int(10) * 10 + 5; // 两块五
      else if (c === 1) j = (10 + int(90)) * 10;
      else if (c === 2) j = (10 + int(90)) * 10 + 1 + int(9); // 三十八块五
      else if (c === 3) j = ((1 + int(9)) * 100 + 1 + int(9)) * 10; // 一百零五块
      else if (c === 4) j = 1 + int(9); // 五毛
      else j = (1 + int(999)) * 10 + (int(2) === 0 ? 0 : 1 + int(9));
      const yuan = Math.floor(j / 10);
      const answer = j % 10 ? `${yuan}.${j % 10}` : String(yuan);
      return { kind: 'price', answer, shown: `¥${answer}`, ...priceReading(j) };
    }
    case 'phone': {
      let d = `1${3 + int(7)}`;
      for (let i = 0; i < 9; i++) d += int(6) === 0 ? '1' : String(int(10));
      return { kind: 'phone', answer: d, shown: phoneGroupsOf(d).join(' '), ...phoneReading(d) };
    }
    case 'date': {
      if (c <= 2) {
        const y = int(4) === 0 ? 1949 + int(51) : 2000 + int(36);
        return { kind: 'year', answer: String(y), shown: `${y}年`, ...yearReading(y) };
      }
      if (c <= 5) {
        const m = 1 + int(12);
        const d = 1 + int(MONTH_DAYS[m - 1]);
        return { kind: 'date', answer: `${m}/${d}`, shown: `${m}月${d}号`, ...dateReading(m, d) };
      }
      const h = 1 + int(12);
      const k = int(5);
      const m = k === 0 ? 0 : k === 1 ? 30 : k === 2 ? (int(2) === 0 ? 15 : 45) : k === 3 ? 1 + int(9) : 10 + int(50);
      const answer = `${h}:${m < 10 ? `0${m}` : m}`;
      return { kind: 'time', answer, shown: answer, ...timeReading(h, m) };
    }
  }
}

/** The deal key of the session's current round. */
export const numbersKey = (s: Pick<ActivitySession, 'session_id' | 'round' | 'data'>) => `${s.session_id}:${s.round}:${s.data.deal ?? 0}:numbers`;

/** The `index`-th number of the session's current round. */
export function numbersItemAt(s: Pick<ActivitySession, 'session_id' | 'round' | 'data'>, index: number): NumbersItem {
  return numbersItem(numbersLevelOf(s.data.level), numbersKey(s), index);
}

// ------------------------------------------------------------------ the check

/** Full-width digits / punctuation to ASCII, trimmed. */
export function numbersNorm(raw: string): string {
  let out = '';
  for (const ch of raw) {
    const c = ch.charCodeAt(0);
    if (c >= 0xff10 && c <= 0xff19) out += String.fromCharCode(c - 0xff10 + 48);
    else if (ch === '：') out += ':';
    else if (ch === '，' || ch === '、') out += ',';
    else if (ch === '．' || ch === '。') out += '.';
    else if (ch === '￥') out += '¥';
    else if (ch === '　' || ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') out += ' ';
    else out += ch;
  }
  return numbersTrim(out);
}

/** Trim spaces (ASCII, ideographic, no-break) and line breaks — the same set in both apps. */
export function numbersTrim(s: string): string {
  const sp = ' \t\n\r\u3000\u00a0';
  let a = 0;
  let b = s.length;
  while (a < b && sp.includes(s[a])) a++;
  while (b > a && sp.includes(s[b - 1])) b--;
  return s.slice(a, b);
}

const isDigits = (s: string) => s.length > 0 && s.split('').every((c) => c >= '0' && c <= '9');
const strip0 = (s: string) => {
  let i = 0;
  while (i < s.length - 1 && s[i] === '0') i++;
  return s.slice(i);
};
const without = (s: string, chars: string) => s.split('').filter((c) => !chars.includes(c)).join('');
/** The runs of digits in `s` ("12月8号" → ["12", "8"]). */
function digitRuns(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (const c of s) {
    if (c >= '0' && c <= '9') cur += c;
    else if (cur) {
      out.push(cur);
      cur = '';
    }
  }
  if (cur) out.push(cur);
  return out;
}
const pad2 = (s: string) => (s.length < 2 ? `0${s}` : s);

/** "38.5" → ["38", "50"] (yuan, fen), null if it isn't a price. */
function priceParts(s: string): [string, string] | null {
  let t = without(s, ' ,');
  if (t.startsWith('¥') || t.startsWith('$')) t = t.slice(1);
  if (t.endsWith('元') || t.endsWith('块')) t = t.slice(0, -1);
  const dot = t.indexOf('.');
  const whole = dot < 0 ? t : t.slice(0, dot);
  const frac = dot < 0 ? '' : t.slice(dot + 1);
  if (!isDigits(whole) || frac.length > 2 || (frac && !isDigits(frac))) return null;
  return [strip0(whole), (frac + '00').slice(0, 2)];
}

/**
 * Is `typed` this number? Digits only — spaces and commas are ignored, full-width digits count, a
 * leading 0 doesn't matter; a price may carry ¥ and any number of decimals up to fen (38.50 = 38.5); a
 * date / time may be split by anything (12/8, 12 8, 12月8号, 8:30) or typed run together (128, 830, 0830).
 */
export function numbersCheck(item: Pick<NumbersItem, 'kind' | 'answer'>, typed: string): boolean {
  const t = numbersNorm(typed);
  if (!t) return false;
  switch (item.kind) {
    case 'int': {
      const d = without(t, " ,'");
      return isDigits(d) && strip0(d) === item.answer;
    }
    case 'phone': {
      const d = without(t, ' ,-');
      return isDigits(d) && d === item.answer;
    }
    case 'price': {
      const a = priceParts(item.answer);
      const b = priceParts(t);
      return !!a && !!b && a[0] === b[0] && a[1] === b[1];
    }
    case 'year':
    case 'date':
    case 'time': {
      const want = digitRuns(item.answer);
      const got = digitRuns(t);
      if (got.length === want.length) return got.every((g, i) => strip0(g) === strip0(want[i]));
      if (got.length === 1 && want.length === 2) {
        const g = got[0];
        return g === want[0] + want[1] || g === want[0] + pad2(want[1]) || g === pad2(want[0]) + pad2(want[1]);
      }
      return false;
    }
  }
}

// ------------------------------------------------------------------ the round

/** Seconds left in the round at room time `now` (0 when over / not running). */
export function numbersSecondsLeft(s: Pick<ActivitySession, 'phase' | 'data'>, now: number): number {
  if (s.phase !== 'play' || typeof s.data.ends_at !== 'number') return 0;
  return Math.max(0, Math.ceil((s.data.ends_at - now) / 1000));
}

/** "1:05". */
export function numbersClock(seconds: number): string {
  const v = Math.max(0, Math.floor(seconds));
  const m = Math.floor(v / 60);
  const sec = v % 60;
  return `${m}:${sec < 10 ? `0${sec}` : sec}`;
}

/** The kept line for one number: "3,580 三千五百八十 ✓" · "2,005 两千零五 — typed 2,500 ✗" · "… — skipped ✗". */
export function numbersLine(item: NumbersItem, done: NumbersDone): string {
  const head = `${item.shown} ${item.hanzi}`;
  if (done.ok) return `${head} ✓`;
  return done.typed ? `${head} — typed ${done.typed} ✗` : `${head} — skipped ✗`;
}

/** Time up (or finished early): the numbers of the round (the one on screen counts when he tried it) → the result, `reveal`. */
function endRound(s: ActivitySession): ActivitySession {
  const d = s.data;
  const attempts = d.attempts ?? [];
  const nums: NumbersDone[] = [...(d.nums ?? [])];
  if (attempts.length > 0) nums.push({ i: d.seq ?? 0, typed: attempts[attempts.length - 1], ok: false });
  const level = numbersLevelOf(d.level);
  const key = numbersKey(s);
  const right = nums.filter((n) => n.ok).length;
  const result: ActivityRoundResult = {
    round: s.round,
    correct: null,
    answer: level,
    detail: nums.map((n) => numbersLine(numbersItem(level, key, n.i), n)),
    by: s.roles.a,
    items_right: right,
    items_total: nums.length,
  };
  return {
    ...s,
    phase: 'reveal',
    data: { ...d, nums, attempts: [] },
    results: [...s.results.filter((x) => x.round !== s.round), result].sort((x, y) => x.round - y.round),
  };
}

/** The round's data when it is set up (`ready`): the level, timer and deal carry on from round to round. */
export function numbersRoundData(spec: NumbersSpec, prev: ActivitySession['data'] | undefined): ActivitySession['data'] {
  return { level: numbersLevelOf(prev?.level), secs: prev?.secs ?? spec.seconds, deal: prev?.deal ?? 0 };
}

/**
 * The numbers actions (after the engine's shared controls and `mayAct`): `numbers_level` and
 * `numbers_go` while ready (either player), `numbers_answer` by the typer, `numbers_skip` by the reader
 * (or host), `numbers_end` once the room clock has run out. An answer / skip after time is up ends the round.
 */
export function stepNumbers(s: ActivitySession, spec: NumbersSpec, action: ActivityAction, now: number): ActivitySession | null {
  const d = s.data;
  const over = typeof d.ends_at === 'number' && now >= d.ends_at;
  switch (action.type) {
    case 'numbers_level':
      if (s.phase !== 'ready' || !isNumbersLevel(action.level) || action.level === numbersLevelOf(d.level)) return null;
      return { ...s, data: { ...d, level: action.level } };
    case 'numbers_go': {
      if (s.phase !== 'ready') return null;
      const secs = action.seconds === undefined || action.seconds === null ? (d.secs ?? spec.seconds) : action.seconds;
      if (typeof secs !== 'number' || !Number.isInteger(secs) || secs < NUMBERS_MIN_SECONDS || secs > NUMBERS_MAX_SECONDS) return null;
      return { ...s, phase: 'play', data: { ...d, level: numbersLevelOf(d.level), secs, ends_at: now + secs * 1000, seq: 0, nums: [], attempts: [] } };
    }
    case 'numbers_answer': {
      if (s.phase !== 'play') return null;
      if (over) return endRound(s);
      if (typeof action.value !== 'string') return null;
      const typed = numbersTrim(action.value);
      if (!typed || typed.length > NUMBERS_MAX_TYPED) return null;
      const seq = d.seq ?? 0;
      if (numbersCheck(numbersItemAt(s, seq), typed)) {
        return { ...s, data: { ...d, seq: seq + 1, nums: [...(d.nums ?? []), { i: seq, typed, ok: true }], attempts: [] } };
      }
      return { ...s, data: { ...d, attempts: [...(d.attempts ?? []), typed].slice(-NUMBERS_MAX_ATTEMPTS) } };
    }
    case 'numbers_skip': {
      if (s.phase !== 'play') return null;
      if (over) return endRound(s);
      const seq = d.seq ?? 0;
      const attempts = d.attempts ?? [];
      return { ...s, data: { ...d, seq: seq + 1, nums: [...(d.nums ?? []), { i: seq, typed: attempts[attempts.length - 1] ?? '', ok: false }], attempts: [] } };
    }
    case 'numbers_end':
      if (s.phase !== 'play' || typeof d.ends_at !== 'number' || now < d.ends_at - NUMBERS_END_SLACK_MS) return null;
      return endRound(s);
    default:
      return null;
  }
}

/** Finish during a round: the round so far is kept (the engine's `finish`). */
export function numbersFinish(s: ActivitySession): ActivitySession {
  return s.phase === 'play' ? endRound(s) : s;
}

// ------------------------------------------------------------------ the summary

/** Numbers right / tried in all rounds (the tile's score). */
export function numbersTally(results: readonly ActivityRoundResult[]): { right: number; total: number } {
  let right = 0;
  let total = 0;
  for (const r of results) {
    if (r.skipped) continue;
    right += r.items_right ?? 0;
    total += r.items_total ?? 0;
  }
  return { right, total };
}

/** A summary line for a round: "Round 1 · 100–9,999: 7/9 right". */
export function numbersRoundLine(r: ActivityRoundResult): string {
  return `Round ${r.round + 1} · ${NUMBERS_LEVEL_INFO[numbersLevelOf(r.answer)].label}: ${r.items_right ?? 0}/${r.items_total ?? 0} right`;
}

/** What the kept summary says: the level(s), rounds, numbers right / tried, the missed ones (their lines). */
export function numbersSummary(results: readonly ActivityRoundResult[]): NonNullable<ActivitySummary['numbers']> {
  const played = results.filter((r) => !r.skipped);
  const t = numbersTally(played);
  const levels: string[] = [];
  for (const r of played) {
    const l = numbersLevelOf(r.answer);
    if (!levels.includes(l)) levels.push(l);
  }
  const missed = played.flatMap((r) => (r.detail ?? []).filter((l) => !l.endsWith(' ✓'))).slice(0, NUMBERS_MAX_MISSED);
  return { level: levels.join(', ') || NUMBERS_DEFAULT_LEVEL, rounds: played.length, tried: t.total, right: t.right, missed };
}

// ------------------------------------------------------------------ validation

export function validateNumbersSpec(spec: NumbersSpec): string[] {
  const p: string[] = [];
  if (!Number.isInteger(spec.seconds) || spec.seconds < NUMBERS_MIN_SECONDS || spec.seconds > NUMBERS_MAX_SECONDS) p.push('seconds out of range');
  if (!Number.isInteger(spec.max_rounds) || spec.max_rounds < 1 || spec.max_rounds > 50) p.push('max_rounds must be 1–50');
  return p;
}
