/**
 * 🀄 The money, worked out in steps (docs/MAHJONG.md "The money rules"): 底 1, plus the flowers and what the kongs
 * count as, then × 2 for each double. The win screen and the practice (算一算) both show `moneyWorking`, and the
 * sentence that says it out loud (一加二是三，翻倍是六) is `moneySentence`. Numbers in Chinese: `numberZh` (两块, 十二块).
 * Pure. Lab port: core/…/mahjong/MahjongMoney.kt (parity-tested).
 */
import type { HandScore, MoneyScore, ScoreItem } from './scoring';

export interface MoneyText {
  zh: string;
  pinyin: string;
}

const D_ZH = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const D_PY = ['líng', 'yī', 'èr', 'sān', 'sì', 'wǔ', 'liù', 'qī', 'bā', 'jiǔ'];

/** Join syllables into one word: an apostrophe before a vowel (shí'èr). */
function join(a: string, b: string): string {
  return /^[aeoāáǎàēéěèōóǒò]/.test(b) ? `${a}'${b}` : `${a}${b}`;
}

/** 1–99 (`inside`: after a hundred, 12 is 一十二). */
function under100(n: number, inside: boolean): MoneyText {
  const t = Math.floor(n / 10);
  const u = n % 10;
  if (t === 0) return { zh: D_ZH[u], pinyin: D_PY[u] };
  const tens: MoneyText = t === 1 && !inside ? { zh: '十', pinyin: 'shí' } : { zh: `${D_ZH[t]}十`, pinyin: `${D_PY[t]}shí` };
  return u === 0 ? tens : { zh: tens.zh + D_ZH[u], pinyin: join(tens.pinyin, D_PY[u]) };
}

/** A number 0–9999 as it is counted: 二, 十二, 一百零二. */
export function numberZh(n: number): MoneyText {
  if (!Number.isInteger(n) || n < 0 || n > 9999) return { zh: String(n), pinyin: String(n) };
  if (n < 100) return under100(n, false);
  const zh: string[] = [];
  const py: string[] = [];
  let rest = n;
  let gap = false;
  for (const [unit, uz, up] of [[1000, '千', 'qiān'], [100, '百', 'bǎi']] as const) {
    const d = Math.floor(rest / unit);
    rest %= unit;
    if (d === 0) {
      gap = zh.length > 0;
      continue;
    }
    // 一 takes its fourth tone before 百 / 千; 200 and 2000 are 两百, 两千.
    if (gap) {
      zh.push('零');
      py.push('líng');
      gap = false;
    }
    zh.push(`${d === 2 ? '两' : D_ZH[d]}${uz}`);
    py.push(`${d === 1 ? (zh.length > 1 ? 'yī' : 'yì') : d === 2 ? 'liǎng' : D_PY[d]}${up}`);
  }
  if (rest > 0) {
    if (gap || rest < 10) {
      zh.push('零');
      py.push('líng');
    }
    const r = under100(rest, true);
    zh.push(r.zh);
    py.push(r.pinyin);
  }
  return { zh: zh.join(''), pinyin: py.join(' ') };
}

/** An amount: 一块 yí kuài, 两块 liǎng kuài, 十二块 shí'èr kuài. */
export function kuai(n: number): MoneyText {
  if (n === 1) return { zh: '一块', pinyin: 'yí kuài' };
  if (n === 2) return { zh: '两块', pinyin: 'liǎng kuài' };
  const t = numberZh(n);
  return { zh: `${t.zh}块`, pinyin: `${t.pinyin} kuài` };
}

export interface MoneyWorking {
  /** The flowers and kongs that add, before the doubling. */
  adds: ScoreItem[];
  /** 底 1 + the adds. */
  sum: number;
  /** What doubles, in order, with the running amount after each. */
  doubles: { item: ScoreItem; after: number }[];
  each: number;
  /** Names with no money of their own (自摸, 单吊 …). */
  extra: ScoreItem[];
  /** The rules cap the doubles, so some of them don't count. */
  capped: boolean;
}

/** The steps of a money score, or null when the hand wasn't scored for money. */
export function moneyWorking(score: HandScore): MoneyWorking | null {
  const m = score.money;
  if (!m) return null;
  const sum = m.base + m.flowers;
  let after = sum;
  const doubles = score.items
    .filter((i) => i.fan > 0)
    .slice(0, m.doubles)
    .map((item) => {
      after *= 2;
      return { item, after };
    });
  return {
    adds: score.items.filter((i) => (i.add ?? 0) > 0),
    sum,
    doubles,
    each: m.each,
    extra: score.items.filter((i) => i.fan === 0 && !i.add && i.id !== 'hu'),
    capped: score.raw_fan > score.fan,
  };
}

/** "(1 + 2) × 2 × 2 = 12", "1 × 2 = 2", "1 + 2 = 3", "1". */
export function moneySum(m: MoneyScore): string {
  const twos = ' × 2'.repeat(m.doubles);
  const base = m.flowers > 0 ? `${m.base} + ${m.flowers}` : `${m.base}`;
  const head = m.flowers > 0 && m.doubles > 0 ? `(${base})` : base;
  return m.flowers > 0 || m.doubles > 0 ? `${head}${twos} = ${m.each}` : head;
}

/** The sum said out loud: 一加二是三，翻倍是六 · 一块翻倍是两块 · 平胡算一块. No full stop (more may follow). */
export function moneySentence(m: MoneyScore): MoneyText {
  const zh: string[] = [];
  const py: string[] = [];
  const say = m.flowers > 0 ? numberZh : kuai;
  let n = m.base + m.flowers;
  if (m.flowers > 0) {
    const f = numberZh(m.flowers);
    const s = numberZh(n);
    zh.push(`一加${f.zh}是${s.zh}`);
    py.push(`yī jiā ${f.pinyin} shì ${s.pinyin}`);
  } else if (m.doubles === 0) {
    zh.push('平胡算一块');
    py.push('píng hú suàn yí kuài');
  }
  for (let i = 0; i < m.doubles; i++) {
    n *= 2;
    const t = say(n);
    const first = i === 0;
    const lead = first ? (m.flowers > 0 ? ['翻倍', 'fānbèi'] : ['一块翻倍', 'yí kuài fānbèi']) : ['再翻倍', 'zài fānbèi'];
    zh.push(`${lead[0]}是${t.zh}`);
    py.push(`${lead[1]} shì ${t.pinyin}`);
  }
  return { zh: zh.join('，'), pinyin: capital(py.join(', ')) };
}

export function capital(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
