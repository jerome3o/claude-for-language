import { describe, it, expect } from 'vitest';
import {
  HAGGLE_MARKETS,
  HAGGLE_MAX_OFFERS,
  activitySummary,
  findActivity,
  haggleDealPrice,
  haggleKey,
  haggleLastBy,
  haggleLatest,
  hagglePct,
  haggleStars,
  haggleSummary,
  haggleTactic,
  mayAct,
  reduceActivity,
  roleBadge,
  startActivity,
  totalRounds,
  turnRoles,
  validateActivitySpec,
  type ActivityAction,
  type ActivitySession,
  type ActivityWord,
  type HaggleSpec,
} from './index';

const T = 'tutor-1';
const S = 'student-1';
const X = 'stranger-1';
const NAMES = { [T]: 'Minghui', [S]: 'Jerome' };
const market = HAGGLE_MARKETS[0];

function start(spec: HaggleSpec = market, present = [T, S]): ActivitySession {
  return startActivity(spec, { sessionId: 'h1', starter: T, tutor: T, present, names: NAMES, now: 1 });
}
function act(s: ActivitySession, actor: string, a: ActivityAction): ActivitySession {
  const n = reduceActivity(s, a, actor, s.updated_at + 1);
  if (!n) throw new Error(`refused: ${JSON.stringify(a)} by ${actor}`);
  return n;
}
const offer = (side: 'a' | 'b', price: number): ActivityAction => ({ type: 'haggle_offer', side, price });

/** Every Chinese line of a market. */
function words(spec: HaggleSpec): ActivityWord[] {
  return [
    spec.market,
    ...spec.tactics.flatMap((t) => t.say),
    ...spec.goods.flatMap((g) => [g.item, g.want, ...g.drops, ...g.lines]),
    ...spec.buyer_phrases,
    ...spec.vendor_phrases,
  ];
}

describe('💰 haggle: the markets', () => {
  it('every market is valid, in the catalogue, and every tactic is used', () => {
    for (const spec of HAGGLE_MARKETS) {
      expect(validateActivitySpec(spec), spec.id).toEqual([]);
      expect(findActivity(spec.id)).toBe(spec);
      expect(spec.tutor_role).toBe('b');
      for (const t of spec.tactics) expect(spec.goods.some((g) => g.tactic === t.id), `${spec.id} ${t.id}`).toBe(true);
      expect(totalRounds(spec)).toBe(spec.goods.length);
    }
  });

  it('every line has tone-mark pinyin and English, and clean hanzi', () => {
    for (const spec of HAGGLE_MARKETS) {
      for (const w of words(spec)) {
        expect(w.hanzi, JSON.stringify(w)).toMatch(/\p{Script=Han}/u);
        expect(w.hanzi).not.toMatch(/[/()[\]|…]/);
        expect(w.pinyin, w.hanzi).not.toMatch(/[a-zü][1-5]/i);
        expect(w.pinyin, w.hanzi).toMatch(/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/);
        expect(w.english, w.hanzi).not.toBe('');
      }
    }
  });

  it('the prices leave room to haggle: floor ≤ aim < walk-away < opening price', () => {
    for (const spec of HAGGLE_MARKETS) {
      for (const g of spec.goods) {
        expect(g.floor).toBeLessThanOrEqual(g.target);
        expect(g.target).toBeLessThan(g.limit);
        expect(g.limit).toBeLessThan(g.list);
      }
    }
  });

  it('a broken market is reported', () => {
    const bad: HaggleSpec = {
      ...market,
      market: { hanzi: '', pinyin: '', english: '' },
      tactics: [...market.tactics, market.tactics[0], { id: 'x', emoji: '', english: '', hint: '', say: [] }],
      goods: [{ ...market.goods[0], list: 10, floor: 20, tactic: 'nope' }, { ...market.goods[1], list: 1.5 }, { ...market.goods[2], drops: [] }],
      buyer_phrases: [],
    };
    const p = validateActivitySpec(bad);
    expect(p).toContain('needs a market');
    expect(p.some((x) => x.includes('repeated'))).toBe(true);
    expect(p).toContain('tactic x: needs an English line');
    expect(p).toContain('good 1: needs floor ≤ aim < limit < opening price');
    expect(p).toContain('good 1: unknown tactic nope');
    expect(p.some((x) => x.startsWith('good 2: prices must be whole'))).toBe(true);
    expect(p).toContain('good 3: the vendor needs drops and lines');
    expect(p).toContain('needs phrases for both sides');
  });
});

describe('💰 haggle: the score', () => {
  const g = market.goods[0]; // 120 → floor 50, aim 60, limit 80
  it('how close to the floor', () => {
    expect(hagglePct(g, 120)).toBe(0);
    expect(hagglePct(g, 200)).toBe(0);
    expect(hagglePct(g, 50)).toBe(100);
    expect(hagglePct(g, 10)).toBe(100);
    expect(hagglePct(g, 85)).toBe(50);
    expect(hagglePct(g, 60)).toBe(86);
    expect(hagglePct({ list: 50, floor: 50 }, 50)).toBe(100);
    expect(hagglePct({ list: 50, floor: 50 }, 51)).toBe(0);
  });
  it('stars: aim, walk-away, any deal, none', () => {
    expect(haggleStars(g, 60)).toBe(3);
    expect(haggleStars(g, 61)).toBe(2);
    expect(haggleStars(g, 80)).toBe(2);
    expect(haggleStars(g, 81)).toBe(1);
    expect(haggleStars(g, null)).toBe(0);
  });
  it('the deal price of a result', () => {
    expect(haggleDealPrice({ answer: '60' })).toBe(60);
    expect(haggleDealPrice({ answer: 'walk' })).toBeNull();
    expect(haggleDealPrice({ answer: '60', skipped: true })).toBeNull();
    expect(haggleDealPrice(undefined)).toBeNull();
  });
  it('the answer key: what you want, the tactic, then the buyer’s sentences — each once', () => {
    const key = haggleKey(market, 0);
    expect(key[0]).toEqual(market.goods[0].want);
    expect(key.slice(1, 4)).toEqual(haggleTactic(market, 'too_expensive')!.say);
    expect(new Set(key.map((w) => w.hanzi)).size).toBe(key.length);
    expect(haggleKey(market, 99)).toEqual(market.buyer_phrases);
  });
});

describe('💰 haggle: the state machine', () => {
  it('who may act: offers and deals by either player, walking away by the buyer or the host', () => {
    const s = start();
    expect(s.roles).toEqual({ a: S, b: T });
    expect(turnRoles(s)).toEqual(['a', 'b']);
    for (const t of ['haggle_offer', 'haggle_deal'] as const) {
      expect(mayAct(s, S, t)).toBe(true);
      expect(mayAct(s, T, t)).toBe(true);
      expect(mayAct(s, X, t)).toBe(false);
    }
    expect(mayAct(s, S, 'haggle_walk')).toBe(true);
    expect(mayAct(s, T, 'haggle_walk')).toBe(true); // the host
    expect(mayAct(s, S, 'swap_roles')).toBe(true);
    expect(mayAct(s, S, 'bill_tick')).toBe(false);
    expect(roleBadge(market, 'a')).toBe('You’re buying');
    expect(roleBadge(market, 'b')).toBe('You’re selling');
  });

  it('a haggle: the vendor opens, offers go back and forth, the buyer accepts — on the aim', () => {
    let s = start();
    expect(s.phase).toBe('play');
    expect(s.data.offers).toEqual([]);
    // Nothing to accept yet; an offer as the other side is refused; bad prices are refused.
    expect(reduceActivity(s, { type: 'haggle_deal' }, S, 2)).toBeNull();
    expect(reduceActivity(s, offer('b', 120), S, 2)).toBeNull();
    for (const price of [0, -5, 1.5, 100000, NaN]) expect(reduceActivity(s, offer('a', price), S, 2)).toBeNull();
    expect(reduceActivity(s, { type: 'haggle_offer', side: 'c', price: 5 } as never, S, 2)).toBeNull();
    expect(reduceActivity(s, { type: 'haggle_offer', side: 'a', price: '50' } as never, S, 2)).toBeNull();
    s = act(s, T, offer('b', 120));
    // The same offer twice in a row is no change.
    expect(reduceActivity(s, offer('b', 120), T, 3)).toBeNull();
    // The vendor can't accept their own offer.
    expect(reduceActivity(s, { type: 'haggle_deal' }, T, 3)).toBeNull();
    s = act(s, S, offer('a', 40));
    s = act(s, T, offer('b', 90));
    s = act(s, S, offer('a', 50));
    s = act(s, T, offer('b', 60));
    expect(haggleLatest(s.data.offers)).toEqual({ by: 'b', price: 60 });
    expect(haggleLastBy(s.data.offers, 'a')).toEqual({ by: 'a', price: 50 });
    s = act(s, S, { type: 'haggle_deal' });
    expect(s.phase).toBe('reveal');
    const r = s.results[0];
    expect(r).toMatchObject({ round: 0, correct: true, answer: '60', by: S });
    expect(r.detail?.[0]).toContain('Deal at ¥60');
    expect(r.detail?.[1]).toBe('Offers: 卖 120 → 买 40 → 卖 90 → 买 50 → 卖 60');
    // Nothing more this round but Next.
    expect(reduceActivity(s, offer('a', 10), S, 99)).toBeNull();
    s = act(s, S, { type: 'next' });
    expect(s.round).toBe(1);
    expect(s.data.offers).toEqual([]);
  });

  it('the vendor accepts the buyer’s offer; over the walk-away price is not ✓', () => {
    let s = start();
    s = act(s, T, offer('b', 120));
    s = act(s, S, offer('a', 100));
    s = act(s, T, { type: 'haggle_deal' });
    expect(s.results[0]).toMatchObject({ correct: false, answer: '100' });
    expect(s.results[0].detail?.[0]).toContain('over the limit ¥80 ✗');
  });

  it('walking away ends the round with no deal; a stranger cannot', () => {
    let s = start();
    expect(reduceActivity(s, { type: 'haggle_walk' }, X, 2)).toBeNull();
    s = act(s, S, offer('a', 30));
    s = act(s, S, { type: 'haggle_walk' });
    expect(s.results[0]).toMatchObject({ correct: false, answer: 'walk' });
    expect(s.results[0].detail?.[0]).toContain('Walked away');
  });

  it('the board takes at most HAGGLE_MAX_OFFERS offers', () => {
    let s = start();
    for (let i = 0; i < HAGGLE_MAX_OFFERS; i++) s = act(s, i % 2 ? T : S, offer(i % 2 ? 'b' : 'a', 100 + i));
    expect(reduceActivity(s, offer('a', 7), S, 999)).toBeNull();
    // The last offer was the vendor's: the buyer can still take it (or walk away).
    expect(reduceActivity(s, { type: 'haggle_deal' }, T, 999)).toBeNull();
    expect(act(s, S, { type: 'haggle_deal' }).phase).toBe('reveal');
  });

  it('solo: one person plays both sides', () => {
    let s = start(market, [T]);
    expect(s.roles).toEqual({ a: T, b: T });
    s = act(s, T, offer('b', 120));
    s = act(s, T, offer('a', 55));
    s = act(s, T, { type: 'haggle_deal' });
    expect(s.results[0]).toMatchObject({ correct: true, answer: '55' });
  });

  it('a swap or reset clears the board; the summary counts deals, aims and walk-aways', () => {
    let s = start();
    s = act(s, T, offer('b', 120));
    s = act(s, S, { type: 'swap_roles' });
    expect(s.roles).toEqual({ a: T, b: S });
    expect(s.data.offers).toEqual([]);
    s = act(s, T, { type: 'swap_roles' });
    // Round 1: a deal on the aim; round 2: over the aim; round 3: walked; round 4: skipped.
    s = act(s, T, offer('b', 120));
    s = act(s, S, offer('a', 60));
    s = act(s, T, { type: 'haggle_deal' });
    s = act(s, T, { type: 'next' });
    s = act(s, T, offer('b', 70));
    s = act(s, S, { type: 'haggle_deal' });
    s = act(s, S, { type: 'next' });
    s = act(s, S, { type: 'haggle_walk' });
    s = act(s, S, { type: 'next' });
    s = act(s, T, { type: 'skip' });
    s = act(s, T, { type: 'finish' });
    const sum = activitySummary(s);
    expect(sum.haggle).toEqual({ market: '夜市', rounds: 3, deals: 2, on_target: 1, walked: 1, avg_pct: Math.round((86 + 0) / 2) });
    expect(sum.lines[0]).toBe('👕 一件T恤 (yí jiàn T xù, a T-shirt): deal at ¥60 ✓');
    expect(sum.lines.some((l) => l.includes('walked away'))).toBe(true);
    expect(sum.lines.some((l) => l.endsWith('— skipped'))).toBe(true);
    expect(haggleSummary({ spec: market, results: [] })).toEqual({ market: '夜市', rounds: 0, deals: 0, on_target: 0, walked: 0, avg_pct: 0 });
  });

  it('garbage is refused, never thrown', () => {
    const s = start();
    const junk = [{ type: 'haggle_offer' }, { type: 'haggle_offer', side: 'a' }, { type: 'haggle_offer', side: null, price: 3 }, { type: 'haggle_deal', price: 3 }, { type: 'bill_end', payer: 'a' }];
    for (const a of junk) for (const who of [T, S, X]) expect(() => reduceActivity(s, a as never, who, 5)).not.toThrow();
    expect(reduceActivity(s, junk[0] as never, S, 5)).toBeNull();
  });
});
