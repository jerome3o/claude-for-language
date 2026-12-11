/**
 * 🛒 Shopkeeper (卖东西) — the rules (docs/VIDEO_CALLS.md "In-call activities → Shopkeeper").
 *
 * Jerome: "the seller prices real objects on the table / around them; the buyer gets a shopping task card (budget,
 * things to buy, haggle aim); a shared price board where the seller types item names + prices in Chinese (hanzi via
 * the phone IME) and the buyer accepts / counters; scored by whether he bought everything within budget and how much
 * he haggled."
 *
 * A round is a shopping trip (a `ShopList`). The SELLER (b) puts things up (`shop_item { name, price }`: the name in
 * Chinese, the opening price) and may take an unsold one down (`shop_remove`); either side names a price on a thing
 * (`shop_offer { item, side, price }`, like 💰 haggling's board, one trail per thing); either accepts the OTHER side's
 * last price (`shop_deal`) — it's bought; the BUYER (a) puts each bought thing against a line of his list
 * (`shop_assign`). ✓ Done shopping (`reveal`, either player) scores the trip: every line covered and the total within
 * budget, then how much came off the first prices: ★★★ at the aim, ★★ at half of it, ★ otherwise; nothing if a line is
 * missing or it went over budget (`shopStars`; the round's `items_right` is its stars, of 3 — `OWN_STAR_KINDS`).
 *
 * Pure and parity-tested: the Lab app's `Shop.kt` is a port (android-lab/parity/fixtures/call-activities.ts).
 */

import { wordProblems } from './packWords';
import type { ActivityAction, ActivityRoundResult, ActivitySession, ActivitySummary, HaggleOffer, ShopItem, ShopList, ShopSpec } from './types';

export const SHOP_MAX_ITEMS = 12;
export const SHOP_MAX_NAME = 12;
export const SHOP_MAX_OFFERS = 20;
export const SHOP_MAX_PRICE = 99999;
/** The longest item id an action may name. */
export const SHOP_MAX_ID = 12;

const HAN = /\p{Script=Han}/u;
const BAD_NAME = /[\u0000-\u001f\u007f<>]/;

/** A name as the seller typed it, trimmed (null = not a usable name: 1–12 characters, at least one hanzi, no control characters or < >). */
export function shopName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  const n = Array.from(name).length;
  if (n < 1 || n > SHOP_MAX_NAME || !HAN.test(name) || BAD_NAME.test(name)) return null;
  return name;
}

const priceOk = (p: unknown): p is number => typeof p === 'number' && Number.isInteger(p) && p >= 1 && p <= SHOP_MAX_PRICE;

/** The seller's first price on a thing (its opening price). */
export function shopOpening(item: Pick<ShopItem, 'offers'>): number {
  return item.offers.find((o) => o.by === 'b')?.price ?? item.offers[0]?.price ?? 0;
}

/** The last price on a thing (null = none). */
export function shopLatest(item: Pick<ShopItem, 'offers'>): HaggleOffer | null {
  return item.offers.length ? item.offers[item.offers.length - 1] : null;
}

/** The trip so far: what was bought, spent, every line covered, within budget, % off the first prices, stars. */
export function shopScore(list: ShopList, items: readonly ShopItem[]): { spent: number; covered: boolean[]; all: boolean; within: boolean; off: number; stars: number } {
  const bought = items.filter((i) => i.sold !== null);
  let spent = 0;
  let opening = 0;
  for (const i of bought) {
    spent += i.sold ?? 0;
    opening += shopOpening(i);
  }
  const covered = list.wants.map((_, w) => bought.some((i) => i.want === w));
  const all = covered.every(Boolean);
  const within = spent <= list.budget;
  const off = opening > 0 ? Math.max(0, Math.min(100, Math.round((100 * (opening - spent)) / opening))) : 0;
  const stars = !(all && within) ? 0 : off >= list.aim_pct ? 3 : off * 2 >= list.aim_pct ? 2 : 1;
  return { spent, covered, all, within, off, stars };
}

function shopDetail(list: ShopList, items: readonly ShopItem[], sc: ReturnType<typeof shopScore>): string[] {
  const lines = list.wants.map((w, k) => {
    const got = items.filter((i) => i.sold !== null && i.want === k).map((i) => `${i.name} ¥${i.sold}`);
    return `${sc.covered[k] ? '✓' : '✗'} ${w.hanzi} (${w.english}) — ${got.length ? got.join('、') : 'nothing bought'}`;
  });
  const other = items.filter((i) => i.sold !== null && i.want === null).map((i) => `${i.name} ¥${i.sold}`);
  if (other.length) lines.push(`Also bought: ${other.join('、')}`);
  lines.push(`Spent ¥${sc.spent} of ¥${list.budget}${sc.within ? ' ✓' : ' ✗'}`);
  lines.push(`Haggled ${sc.off}% off the first prices (aim ${list.aim_pct}%)`);
  return lines;
}

/**
 * The shop actions (after the engine's shared controls and `mayAct`), while the round plays:
 * - `shop_item { name, price }` — the seller: a usable name (`shopName`, not one already up) and a whole price; at most
 *   SHOP_MAX_ITEMS things; its id is `i<v>`;
 * - `shop_remove { item }` — the seller: a thing not bought yet comes down;
 * - `shop_offer { item, side, price }` — the actor holds `side`; a thing not bought; a whole price; not the same as the
 *   last price when that side made it; at most SHOP_MAX_OFFERS a thing;
 * - `shop_deal { item }` — accept the last price on a thing, made by the OTHER side: it's bought at that price;
 * - `shop_assign { item, want }` — the buyer: a bought thing goes against line `want` of the list (-1 = none);
 * - `reveal` (either) — ✓ Done shopping: the trip is scored.
 */
export function stepShop(s: ActivitySession, spec: ShopSpec, action: ActivityAction, actor: string): ActivitySession | null {
  if (s.phase !== 'play') return null;
  const list = spec.lists[s.round];
  if (!list) return null;
  const d = s.data;
  const items = d.items ?? [];
  const find = (id: unknown) => (typeof id === 'string' && id.length <= SHOP_MAX_ID ? items.findIndex((i) => i.id === id) : -1);
  const put = (k: number, item: ShopItem): ActivitySession => ({ ...s, data: { ...d, items: items.map((x, j) => (j === k ? item : x)) } });
  switch (action.type) {
    case 'shop_item': {
      const name = shopName(action.name);
      if (name === null || !priceOk(action.price) || items.length >= SHOP_MAX_ITEMS || items.some((i) => i.name === name)) return null;
      return { ...s, data: { ...d, items: [...items, { id: `i${s.v}`, name, offers: [{ by: 'b', price: action.price }], sold: null, want: null }] } };
    }
    case 'shop_remove': {
      const k = find(action.item);
      if (k < 0 || items[k].sold !== null) return null;
      return { ...s, data: { ...d, items: items.filter((_, j) => j !== k) } };
    }
    case 'shop_offer': {
      const k = find(action.item);
      const side = action.side;
      if (k < 0 || (side !== 'a' && side !== 'b') || s.roles[side] !== actor || !priceOk(action.price)) return null;
      const item = items[k];
      if (item.sold !== null || item.offers.length >= SHOP_MAX_OFFERS) return null;
      const last = shopLatest(item);
      if (last && last.by === side && last.price === action.price) return null;
      return put(k, { ...item, offers: [...item.offers, { by: side, price: action.price }] });
    }
    case 'shop_deal': {
      const k = find(action.item);
      if (k < 0) return null;
      const item = items[k];
      const last = shopLatest(item);
      if (item.sold !== null || !last || s.roles[last.by === 'a' ? 'b' : 'a'] !== actor) return null;
      return put(k, { ...item, sold: last.price });
    }
    case 'shop_assign': {
      const k = find(action.item);
      const w = action.want;
      if (k < 0 || typeof w !== 'number' || !Number.isInteger(w) || w < -1 || w >= list.wants.length) return null;
      const item = items[k];
      const want = w === -1 ? null : w;
      if (item.sold === null || item.want === want) return null;
      return put(k, { ...item, want });
    }
    case 'reveal': {
      const sc = shopScore(list, items);
      const result: ActivityRoundResult = {
        round: s.round,
        correct: sc.all && sc.within,
        answer: String(sc.off),
        detail: shopDetail(list, items, sc),
        by: s.roles.a,
        items_right: sc.stars,
        items_total: 3,
      };
      return { ...s, phase: 'reveal', results: [...s.results.filter((x) => x.round !== s.round), result].sort((x, y) => x.round - y.round) };
    }
    default:
      return null;
  }
}

/** The summary's line for a round: "买文具 (Buying stationery): everything within budget ✓ · 18% off". */
export function shopRoundLine(spec: ShopSpec, r: ActivityRoundResult): string {
  const list = spec.lists[r.round];
  const name = list ? `${list.title.hanzi} (${list.title.english})` : `Trip ${r.round + 1}`;
  return `${name}: ${r.correct ? 'everything within budget ✓' : 'not everything within budget ✗'} · ${r.answer ?? '0'}% off`;
}

/** The `shop` block of the summary. */
export function shopSummary(s: Pick<ActivitySession, 'results'>): NonNullable<ActivitySummary['shop']> {
  let rounds = 0;
  let done = 0;
  let offSum = 0;
  for (const r of s.results) {
    if (r.skipped) continue;
    rounds++;
    if (r.correct) done++;
    const off = Number(r.answer);
    if (Number.isFinite(off)) offSum += off;
  }
  return { rounds, done, avg_off: rounds ? Math.round(offSum / rounds) : 0 };
}

/** Problems with a shop spec (empty = fine) — `validateActivitySpec` calls it. */
export function validateShopSpec(spec: ShopSpec): string[] {
  const p: string[] = [];
  if (!spec.emoji) p.push('shop needs an emoji');
  if (spec.lists.length === 0) p.push('shop needs shopping lists');
  spec.lists.forEach((l, i) => {
    const where = `list ${i + 1}`;
    p.push(...wordProblems(l.title, `${where} title`));
    if (l.wants.length < 2 || l.wants.length > 4) p.push(`${where}: needs 2–4 things to buy`);
    l.wants.forEach((w, k) => {
      if (!w.emoji) p.push(`${where} want ${k + 1}: needs an emoji`);
      p.push(...wordProblems(w, `${where} want ${k + 1}`));
    });
    if (!priceOk(l.budget)) p.push(`${where}: the budget must be whole yuan 1–${SHOP_MAX_PRICE}`);
    if (!(Number.isInteger(l.aim_pct) && l.aim_pct >= 5 && l.aim_pct <= 60)) p.push(`${where}: the aim must be 5–60 %`);
    if (l.tips.length === 0) p.push(`${where}: the seller needs price tips`);
    l.tips.forEach((w, k) => p.push(...wordProblems(w, `${where} tip ${k + 1}`)));
  });
  if (spec.buyer_phrases.length === 0 || spec.vendor_phrases.length === 0) p.push('needs phrases for both sides');
  [...spec.buyer_phrases, ...spec.vendor_phrases].forEach((w, k) => p.push(...wordProblems(w, `phrase ${k + 1}`)));
  return p;
}
