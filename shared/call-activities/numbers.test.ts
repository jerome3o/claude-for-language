import { describe, it, expect } from 'vitest';
import {
  ACTIVITY_CATALOGUE,
  NUMBERS_ACTIVITY_ID,
  NUMBERS_LEVELS,
  NUMBERS_SPEC,
  activitySummary,
  dateReading,
  findActivity,
  groupThousands,
  mayAct,
  numberReading,
  numbersCheck,
  numbersItem,
  numbersItemAt,
  numbersSecondsLeft,
  numbersTally,
  phoneReading,
  priceReading,
  reduceActivity,
  startActivity,
  timeReading,
  validateActivitySpec,
  yearReading,
  type ActivityAction,
  type ActivitySession,
} from './index';

const r = (n: number) => numberReading(n);

describe('numbers: reading a number (THE helper)', () => {
  it.each([
    [0, '零', 'líng'],
    [1, '一', 'yī'],
    [2, '二', 'èr'],
    [10, '十', 'shí'],
    [11, '十一', 'shíyī'],
    [12, '十二', "shí'èr"],
    [20, '二十', 'èrshí'],
    [99, '九十九', 'jiǔshíjiǔ'],
    [100, '一百', 'yì bǎi'],
    [101, '一百零一', 'yì bǎi líng yī'],
    [110, '一百一十', 'yì bǎi yīshí'],
    [115, '一百一十五', 'yì bǎi yīshíwǔ'],
    [200, '两百', 'liǎng bǎi'],
    [250, '两百五十', 'liǎng bǎi wǔshí'],
    [1001, '一千零一', 'yì qiān líng yī'],
    [1010, '一千零一十', 'yì qiān líng yīshí'],
    [1200, '一千二百', 'yì qiān èr bǎi'],
    [2000, '两千', 'liǎng qiān'],
    [2005, '两千零五', 'liǎng qiān líng wǔ'],
    [2222, '两千二百二十二', "liǎng qiān èr bǎi èrshí'èr"],
    [3580, '三千五百八十', 'sān qiān wǔ bǎi bāshí'],
    [10000, '一万', 'yí wàn'],
    [10001, '一万零一', 'yí wàn líng yī'],
    [10010, '一万零一十', 'yí wàn líng yīshí'],
    // After 零 the shared tone-change rule keeps 一 as yī (a digit before it).
    [10100, '一万零一百', 'yí wàn líng yī bǎi'],
    [12000, '一万两千', 'yí wàn liǎng qiān'],
    [20000, '两万', 'liǎng wàn'],
    [100000, '十万', 'shí wàn'],
    [100500, '十万零五百', 'shí wàn líng wǔ bǎi'],
    [110000, '十一万', 'shíyī wàn'],
    [1010000, '一百零一万', 'yì bǎi líng yī wàn'],
    [2000000, '两百万', 'liǎng bǎi wàn'],
    [20000000, '两千万', 'liǎng qiān wàn'],
    [12345678, '一千二百三十四万五千六百七十八', 'yì qiān èr bǎi sānshísì wàn wǔ qiān liù bǎi qīshíbā'],
  ])('%i → %s %s', (n, hanzi, pinyin) => {
    expect(r(n)).toEqual({ hanzi, pinyin });
  });

  it('clamps out of range', () => {
    expect(r(-5).hanzi).toBe('零');
    expect(r(1e12).hanzi).toBe(r(99_999_999).hanzi);
    expect(r(3.7).hanzi).toBe('三');
  });

  it('prices: 块 / 毛, 两', () => {
    expect(priceReading(385)).toEqual({ hanzi: '三十八块五', pinyin: 'sānshíbā kuài wǔ' });
    expect(priceReading(15)).toEqual({ hanzi: '一块五', pinyin: 'yí kuài wǔ' });
    expect(priceReading(25).hanzi).toBe('两块五');
    expect(priceReading(20).hanzi).toBe('两块');
    expect(priceReading(5)).toEqual({ hanzi: '五毛', pinyin: 'wǔ máo' });
    expect(priceReading(2).hanzi).toBe('两毛');
    expect(priceReading(1050).hanzi).toBe('一百零五块');
    expect(priceReading(2000).hanzi).toBe('两百块');
    expect(priceReading(0).hanzi).toBe('零块');
  });

  it('phone numbers digit by digit, 1 = 幺', () => {
    expect(phoneReading('13805712946')).toEqual({ hanzi: '幺三八 零五七幺 二九四六', pinyin: 'yāo sān bā, líng wǔ qī yāo, èr jiǔ sì liù' });
  });

  it('years, dates, times', () => {
    expect(yearReading(2026)).toEqual({ hanzi: '二零二六年', pinyin: 'èr líng èr liù nián' });
    expect(dateReading(12, 8)).toEqual({ hanzi: '十二月八号', pinyin: "shí'èr yuè bā hào" });
    expect(dateReading(1, 1)).toEqual({ hanzi: '一月一号', pinyin: 'yī yuè yī hào' });
    expect(timeReading(1, 0)).toEqual({ hanzi: '一点', pinyin: 'yī diǎn' });
    expect(timeReading(2, 30)).toEqual({ hanzi: '两点半', pinyin: 'liǎng diǎn bàn' });
    expect(timeReading(9, 5).hanzi).toBe('九点零五分');
    expect(timeReading(11, 45).hanzi).toBe('十一点四十五分');
  });

  it('groups thousands', () => {
    expect(groupThousands(3580)).toBe('3,580');
    expect(groupThousands(20000000)).toBe('20,000,000');
    expect(groupThousands(999)).toBe('999');
  });
});

describe('numbers: the check', () => {
  const int = { kind: 'int' as const, answer: '3580' };
  it('whole numbers: digits only, spaces / commas / full-width ok', () => {
    for (const t of ['3580', '3,580', ' 3 580 ', '３５８０', '03580', '3，580']) expect(numbersCheck(int, t)).toBe(true);
    for (const t of ['3508', '358', '3580.0', '', 'abc', '3580元']) expect(numbersCheck(int, t)).toBe(false);
    expect(numbersCheck({ kind: 'int', answer: '0' }, '0')).toBe(true);
    expect(numbersCheck({ kind: 'int', answer: '0' }, '00')).toBe(true);
  });
  it('prices: ¥ and decimals', () => {
    const p = { kind: 'price' as const, answer: '38.5' };
    for (const t of ['38.5', '38.50', '¥38.5', '￥38.5', '38.5元', '０38.5', '38．5']) expect(numbersCheck(p, t)).toBe(true);
    for (const t of ['385', '38.05', '38', '38.555', '¥']) expect(numbersCheck(p, t)).toBe(false);
    expect(numbersCheck({ kind: 'price', answer: '105' }, '105.00')).toBe(true);
    expect(numbersCheck({ kind: 'price', answer: '0.5' }, '.5')).toBe(false);
    expect(numbersCheck({ kind: 'price', answer: '0.5' }, '0.5')).toBe(true);
  });
  it('phones: every digit', () => {
    const ph = { kind: 'phone' as const, answer: '13805712946' };
    expect(numbersCheck(ph, '138 0571 2946')).toBe(true);
    expect(numbersCheck(ph, '138-0571-2946')).toBe(true);
    expect(numbersCheck(ph, '1380571294')).toBe(false);
  });
  it('dates and times: split any way or run together', () => {
    const d = { kind: 'date' as const, answer: '12/8' };
    for (const t of ['12/8', '12 8', '12-08', '12月8号', '128', '1208']) expect(numbersCheck(d, t)).toBe(true);
    for (const t of ['1/28', '8/12', '12']) expect(numbersCheck(d, t)).toBe(false);
    const tm = { kind: 'time' as const, answer: '8:05' };
    for (const t of ['8:05', '8:5', '805', '0805', '８：０５']) expect(numbersCheck(tm, t)).toBe(true);
    expect(numbersCheck(tm, '8:50')).toBe(false);
    expect(numbersCheck({ kind: 'year', answer: '2026' }, '2026年')).toBe(true);
    expect(numbersCheck({ kind: 'year', answer: '2026' }, '2062')).toBe(false);
  });
});

describe('numbers: the deal', () => {
  it('is deterministic, different per key, and every item checks against itself', () => {
    for (const level of NUMBERS_LEVELS) {
      const a = Array.from({ length: 30 }, (_, i) => numbersItem(level, 'k1', i));
      expect(Array.from({ length: 30 }, (_, i) => numbersItem(level, 'k1', i))).toEqual(a);
      expect(Array.from({ length: 30 }, (_, i) => numbersItem(level, 'k2', i)).map((x) => x.answer)).not.toEqual(a.map((x) => x.answer));
      for (const it of a) {
        expect(numbersCheck(it, it.answer)).toBe(true);
        expect(numbersCheck(it, it.shown)).toBe(true);
        expect(it.hanzi).not.toBe('');
        expect(it.pinyin).not.toMatch(/[0-9]/);
      }
    }
  });
  it('stays in range per level', () => {
    for (let i = 0; i < 400; i++) {
      expect(Number(numbersItem('small', 's', i).answer)).toBeLessThanOrEqual(99);
      const h = Number(numbersItem('hundreds', 's', i).answer);
      expect(h >= 100 && h <= 9999).toBe(true);
      const w = Number(numbersItem('wan', 's', i).answer);
      expect(w >= 10000 && w <= 99_999_999).toBe(true);
      expect(numbersItem('phone', 's', i).answer).toMatch(/^1[3-9]\d{9}$/);
      expect(numbersItem('price', 's', i).answer).toMatch(/^\d+(\.\d)?$/);
    }
  });
  it('leans on the tricky cases', () => {
    const hs = Array.from({ length: 300 }, (_, i) => numbersItem('hundreds', 'x', i).hanzi);
    expect(hs.some((h) => h.includes('零'))).toBe(true);
    expect(hs.some((h) => h.startsWith('两'))).toBe(true);
    expect(hs.some((h) => h.includes('一十'))).toBe(true);
    const ws = Array.from({ length: 300 }, (_, i) => numbersItem('wan', 'x', i).hanzi);
    expect(ws.some((h) => /万零/.test(h))).toBe(true);
    expect(ws.some((h) => h.startsWith('两'))).toBe(true);
  });
});

// ------------------------------------------------------------------ the state machine

const T = 'tutor';
const S = 'student';
const T0 = 1_760_000_000_000;

function start(present = [T, S]): ActivitySession {
  return startActivity(NUMBERS_SPEC, { sessionId: 'sess-1', starter: T, tutor: T, present, names: { [T]: 'Minghui', [S]: 'Jerome' }, now: T0 });
}
const go = (s: ActivitySession | null, actor: string, a: ActivityAction, now: number) => {
  expect(s).not.toBeNull();
  return reduceActivity(s!, a, actor, now);
};

describe('numbers: the state machine', () => {
  it('is in the catalogue as "numbers" and valid', () => {
    expect(findActivity(NUMBERS_ACTIVITY_ID)?.kind).toBe('numbers');
    expect(ACTIVITY_CATALOGUE.filter((a) => a.kind === 'numbers')).toHaveLength(1);
    expect(validateActivitySpec(NUMBERS_SPEC)).toEqual([]);
    expect(validateActivitySpec({ ...NUMBERS_SPEC, seconds: 1, max_rounds: 0 } as never)).toHaveLength(2);
  });

  it('the tutor reads (b), the student types (a); either picks the level and starts', () => {
    const s = start();
    expect(s.roles).toEqual({ a: S, b: T });
    expect(s.phase).toBe('ready');
    expect(s.data.level).toBe('hundreds');
    const lv = go(s, S, { type: 'numbers_level', level: 'wan' }, T0 + 1)!;
    expect(lv.data.level).toBe('wan');
    expect(go(lv, S, { type: 'numbers_level', level: 'wan' }, T0 + 2)).toBeNull();
    expect(go(lv, S, { type: 'numbers_level', level: 'nope' }, T0 + 2)).toBeNull();
    expect(go(lv, 'stranger', { type: 'numbers_go' }, T0 + 2)).toBeNull();
    const p = go(lv, T, { type: 'numbers_go' }, T0 + 1000)!;
    expect(p.phase).toBe('play');
    expect(p.data.ends_at).toBe(T0 + 1000 + 120_000);
    expect(numbersSecondsLeft(p, T0 + 1000)).toBe(120);
    expect(go(p, S, { type: 'numbers_level', level: 'small' }, T0 + 2000)).toBeNull();
    expect(go(lv, T, { type: 'numbers_go', seconds: 2 }, T0)).toBeNull();
    expect(go(lv, T, { type: 'numbers_go', seconds: 60 }, T0)!.data.secs).toBe(60);
  });

  it('right → +1 and the next number; wrong → try again (the reader sees it); skip → a miss', () => {
    let s = go(start(), T, { type: 'numbers_go' }, T0)!;
    const first = numbersItemAt(s, 0);
    // Only the typer answers; only the reader (or host) skips.
    expect(go(s, T, { type: 'numbers_answer', value: first.answer }, T0 + 1)).toBeNull(); // the host reads — never types
    expect(mayAct(s, T, 'numbers_answer')).toBe(false);
    expect(mayAct(s, S, 'numbers_skip')).toBe(false);
    s = go(s, S, { type: 'numbers_answer', value: '1' }, T0 + 1000)!;
    expect(s.data.attempts).toEqual(['1']);
    expect(s.data.seq).toBe(0);
    s = go(s, S, { type: 'numbers_answer', value: ` ${first.shown} ` }, T0 + 2000)!;
    expect(s.data.seq).toBe(1);
    expect(s.data.attempts).toEqual([]);
    expect(s.data.nums).toEqual([{ i: 0, typed: first.shown, ok: true }]);
    s = go(s, S, { type: 'numbers_answer', value: '99999' }, T0 + 3000)!;
    s = go(s, T, { type: 'numbers_skip' }, T0 + 4000)!;
    expect(s.data.nums?.[1]).toEqual({ i: 1, typed: '99999', ok: false });
    expect(go(s, S, { type: 'numbers_answer', value: '' }, T0 + 5000)).toBeNull();
    expect(go(s, S, { type: 'numbers_answer', value: '1'.repeat(25) }, T0 + 5000)).toBeNull();
    // The generic Skip never skips the timed round.
    expect(go(s, T, { type: 'skip' }, T0 + 5000)).toBeNull();
  });

  it('time up: refused early, then a summary for both; an answer after time ends the round', () => {
    let s = go(start(), T, { type: 'numbers_go' }, T0)!;
    s = go(s, S, { type: 'numbers_answer', value: numbersItemAt(s, 0).answer }, T0 + 1000)!;
    s = go(s, S, { type: 'numbers_answer', value: '7' }, T0 + 2000)!;
    expect(go(s, S, { type: 'numbers_end' }, T0 + 60_000)).toBeNull();
    const end = go(s, S, { type: 'numbers_end' }, T0 + 119_000)!; // within the slack
    expect(end.phase).toBe('reveal');
    expect(end.results).toHaveLength(1);
    expect(end.results[0]).toMatchObject({ round: 0, correct: null, answer: 'hundreds', items_right: 1, items_total: 2, by: S });
    expect(end.results[0].detail?.[1]).toMatch(/— typed 7 ✗$/);
    const late = go(s, S, { type: 'numbers_answer', value: '5' }, T0 + 121_000)!;
    expect(late.phase).toBe('reveal');
    expect(numbersTally(late.results)).toEqual({ right: 1, total: 2 });
    const sum = activitySummary(late);
    expect(sum.numbers).toMatchObject({ level: 'hundreds', rounds: 1, tried: 2, right: 1 });
    expect(sum.numbers?.missed).toHaveLength(1);
    expect(sum.lines[0]).toBe('Round 1 · 100–9,999: 1/2 right');
  });

  it('play again deals fresh numbers; the level carries on; finish keeps the round being played', () => {
    let s = go(start(), S, { type: 'numbers_level', level: 'phone' }, T0)!;
    s = go(s, T, { type: 'numbers_go' }, T0)!;
    const firstRound = numbersItemAt(s, 0).answer;
    s = go(s, T, { type: 'numbers_end' }, T0 + 120_000)!;
    s = go(s, S, { type: 'next' }, T0 + 121_000)!;
    expect(s.round).toBe(1);
    expect(s.phase).toBe('ready');
    expect(s.data.level).toBe('phone');
    s = go(s, S, { type: 'numbers_go' }, T0 + 122_000)!;
    expect(numbersItemAt(s, 0).answer).not.toBe(firstRound);
    s = go(s, S, { type: 'numbers_answer', value: '123' }, T0 + 123_000)!;
    const done = go(s, S, { type: 'finish' }, T0 + 124_000)!;
    expect(done.phase).toBe('done');
    expect(done.results).toHaveLength(2);
    expect(activitySummary(done).numbers).toMatchObject({ level: 'phone', rounds: 2, tried: 1, right: 0 });
  });

  it('either player may swap roles (a fresh deal, back to ready)', () => {
    let s = go(start(), T, { type: 'numbers_go' }, T0)!;
    const before = numbersItemAt(s, 0).answer;
    s = go(s, S, { type: 'swap_roles' }, T0 + 1000)!;
    expect(s.roles).toEqual({ a: T, b: S });
    expect(s.phase).toBe('ready');
    s = go(s, S, { type: 'numbers_go' }, T0 + 2000)!;
    expect(numbersItemAt(s, 0).answer).not.toBe(before);
  });

  it('solo: one person holds both roles', () => {
    let s = start([T]);
    expect(s.roles).toEqual({ a: T, b: T });
    s = go(s, T, { type: 'numbers_go' }, T0)!;
    s = go(s, T, { type: 'numbers_answer', value: numbersItemAt(s, 0).answer }, T0 + 10)!;
    s = go(s, T, { type: 'numbers_skip' }, T0 + 20)!;
    expect(s.data.nums?.map((n) => n.ok)).toEqual([true, false]);
  });
});
