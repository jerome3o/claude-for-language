import { describe, it, expect } from 'vitest';
import {
  SHOP_BEGINNER,
  SHOP_MAX_ITEMS,
  SHOP_PACKS,
  activitySummary,
  findActivity,
  gameCategoryOf,
  mayAct,
  playScore,
  reduceActivity,
  roleBadge,
  shopName,
  shopScore,
  startActivity,
  totalRounds,
  validateActivitySpec,
  type ActivityAction,
  type ActivitySession,
  type ActivityWord,
  type ShopSpec,
} from './index';

const T = 'tutor-1';
const S = 'student-1';
const X = 'stranger-1';
const NAMES = { [T]: 'Minghui', [S]: 'Jerome' };

function start(spec: ShopSpec = SHOP_BEGINNER): ActivitySession {
  return startActivity(spec, { sessionId: 'sh1', starter: S, tutor: T, present: [T, S], names: NAMES, now: 1 });
}
function act(s: ActivitySession, actor: string, a: ActivityAction): ActivitySession {
  const n = reduceActivity(s, a, actor, s.updated_at + 1);
  if (!n) throw new Error(`refused: ${JSON.stringify(a)} by ${actor}`);
  return n;
}
const words = (spec: ShopSpec): ActivityWord[] => [...spec.lists.flatMap((l) => [l.title, ...l.wants, ...l.tips]), ...spec.buyer_phrases, ...spec.vendor_phrases];
const itemId = (s: ActivitySession, name: string) => s.data.items!.find((i) => i.name === name)!.id;

describe('🛒 shopkeeper: the packs', () => {
  it('are valid, in the catalogue, in 购物', () => {
    for (const spec of SHOP_PACKS) {
      expect(validateActivitySpec(spec), spec.id).toEqual([]);
      expect(findActivity(spec.id)).toBe(spec);
      expect(spec.tutor_role).toBe('b');
      expect(gameCategoryOf(spec).category).toBe('shopping');
      expect(totalRounds(spec)).toBe(spec.lists.length);
    }
  });

  it('every line has tone-mark pinyin, English and clean hanzi', () => {
    for (const spec of SHOP_PACKS) {
      for (const w of words(spec)) {
        expect(w.hanzi, JSON.stringify(w)).toMatch(/\p{Script=Han}/u);
        expect(w.hanzi).not.toMatch(/[/()[\]|…_]/);
        expect(w.pinyin, w.hanzi).not.toMatch(/[a-zü][1-5]/i);
        expect(w.pinyin, w.hanzi).toMatch(/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/);
        expect(w.english, w.hanzi).not.toBe('');
      }
    }
  });

  it('a broken spec is reported', () => {
    const bad: ShopSpec = { ...SHOP_BEGINNER, emoji: '', lists: [{ ...SHOP_BEGINNER.lists[0], wants: [SHOP_BEGINNER.lists[0].wants[0]], budget: 1.5, aim_pct: 90, tips: [] }], vendor_phrases: [] };
    const p = validateActivitySpec(bad);
    expect(p).toContain('shop needs an emoji');
    expect(p).toContain('list 1: needs 2–4 things to buy');
    expect(p).toContain('list 1: the budget must be whole yuan 1–99999');
    expect(p).toContain('list 1: the aim must be 5–60 %');
    expect(p).toContain('list 1: the seller needs price tips');
    expect(p).toContain('needs phrases for both sides');
  });
});

describe('🛒 shopkeeper: names and the score', () => {
  it('a name is 1–12 characters with a hanzi, trimmed', () => {
    expect(shopName(' 水 ')).toBe('水');
    expect(shopName('红色的笔')).toBe('红色的笔');
    expect(shopName('pen')).toBeNull();
    expect(shopName('')).toBeNull();
    expect(shopName('笔'.repeat(13))).toBeNull();
    expect(shopName('<b>笔')).toBeNull();
    expect(shopName(5)).toBeNull();
  });

  it('stars: every line, within budget, then the % off (aim → ★★★, half → ★★, else ★)', () => {
    const list = SHOP_BEGINNER.lists[0]; // budget 30, aim 20
    const item = (name: string, open: number, sold: number | null, want: number | null) => ({ id: name, name, offers: [{ by: 'b' as const, price: open }], sold, want });
    expect(shopScore(list, [item('水', 5, 4, 0), item('饼干', 10, 8, 1)])).toMatchObject({ spent: 12, all: true, within: true, off: 20, stars: 3 });
    expect(shopScore(list, [item('水', 5, 5, 0), item('饼干', 10, 8, 1)]).stars).toBe(2); // 13% off
    expect(shopScore(list, [item('水', 5, 5, 0), item('饼干', 10, 10, 1)]).stars).toBe(1);
    expect(shopScore(list, [item('水', 5, 5, 0)]).stars).toBe(0); // a line missing
    expect(shopScore(list, [item('水', 50, 25, 0), item('饼干', 10, 8, 1)])).toMatchObject({ within: false, stars: 0 });
  });
});

describe('🛒 shopkeeper: playing', () => {
  it('the seller puts things up, the buyer counters, a deal, a line of the list, done shopping', () => {
    let s = start();
    expect(s.roles).toEqual({ a: S, b: T });
    expect(roleBadge(s.spec, 'a')).toBe('You’re shopping');
    expect(roleBadge(s.spec, 'b')).toBe('You run the shop');
    expect(mayAct(s, S, 'shop_item')).toBe(false);
    expect(mayAct(s, T, 'shop_assign')).toBe(true); // the host may help
    expect(mayAct(s, X, 'shop_offer')).toBe(false);
    s = act(s, T, { type: 'shop_item', name: '矿泉水', price: 5 });
    s = act(s, T, { type: 'shop_item', name: ' 饼干 ', price: 12 });
    expect(reduceActivity(s, { type: 'shop_item', name: '饼干', price: 3 }, T, 9)).toBeNull(); // already up
    expect(reduceActivity(s, { type: 'shop_item', name: 'cookie', price: 3 }, T, 9)).toBeNull();
    expect(reduceActivity(s, { type: 'shop_item', name: '糖', price: 2.5 }, T, 9)).toBeNull();
    const water = itemId(s, '矿泉水');
    const cookie = itemId(s, '饼干');
    // The buyer counters on the water; the seller meets him; the buyer accepts.
    s = act(s, S, { type: 'shop_offer', item: water, side: 'a', price: 3 });
    expect(reduceActivity(s, { type: 'shop_offer', item: water, side: 'b', price: 4 }, S, 9)).toBeNull(); // not his side
    expect(reduceActivity(s, { type: 'shop_deal', item: water }, S, 9)).toBeNull(); // his own offer
    s = act(s, T, { type: 'shop_offer', item: water, side: 'b', price: 4 });
    s = act(s, S, { type: 'shop_deal', item: water });
    expect(s.data.items!.find((i) => i.id === water)).toMatchObject({ sold: 4, want: null });
    expect(reduceActivity(s, { type: 'shop_offer', item: water, side: 'a', price: 2 }, S, 9)).toBeNull(); // bought
    expect(reduceActivity(s, { type: 'shop_remove', item: water }, T, 9)).toBeNull();
    // The seller accepts his offer on the cookies.
    s = act(s, S, { type: 'shop_offer', item: cookie, side: 'a', price: 9 });
    s = act(s, T, { type: 'shop_deal', item: cookie });
    s = act(s, S, { type: 'shop_assign', item: water, want: 0 });
    s = act(s, S, { type: 'shop_assign', item: cookie, want: 1 });
    expect(reduceActivity(s, { type: 'shop_assign', item: cookie, want: 1 }, S, 9)).toBeNull();
    expect(reduceActivity(s, { type: 'shop_assign', item: cookie, want: 2 }, S, 9)).toBeNull();
    s = act(s, S, { type: 'reveal' });
    expect(s.phase).toBe('reveal');
    // Spent 13 of 30; 17 → 13 is 24% off (aim 20) → ★★★.
    expect(s.results[0]).toMatchObject({ correct: true, answer: '24', items_right: 3, items_total: 3, by: S });
    expect(s.results[0].detail).toEqual([
      '✓ 喝的东西 (something to drink) — 矿泉水 ¥4',
      '✓ 吃的东西 (something to eat) — 饼干 ¥9',
      'Spent ¥13 of ¥30 ✓',
      'Haggled 24% off the first prices (aim 20%)',
    ]);
    expect(playScore(s, 0)?.stars).toBe(3);
    s = act(s, T, { type: 'next' });
    expect(s.data.items).toEqual([]);
    s = act(s, T, { type: 'finish' });
    const sum = activitySummary(s);
    expect(sum.shop).toEqual({ rounds: 1, done: 1, avg_off: 24 });
    expect(sum.lines[0]).toBe('买点儿吃的喝的 (Something to eat and drink): everything within budget ✓ · 24% off');
  });

  it('caps: things on the board, a removed thing', () => {
    let s = start();
    for (let i = 0; i < SHOP_MAX_ITEMS; i++) s = act(s, T, { type: 'shop_item', name: `东西${i}`, price: 5 });
    expect(reduceActivity(s, { type: 'shop_item', name: '再一个', price: 5 }, T, 99)).toBeNull();
    s = act(s, T, { type: 'shop_remove', item: s.data.items![0].id });
    expect(s.data.items).toHaveLength(SHOP_MAX_ITEMS - 1);
  });

  it('nothing bought: done shopping scores no stars, the lines say what’s missing', () => {
    let s = start();
    s = act(s, S, { type: 'reveal' });
    expect(s.results[0]).toMatchObject({ correct: false, items_right: 0 });
    expect(s.results[0].detail?.[0]).toBe('✗ 喝的东西 (something to drink) — nothing bought');
  });
});
