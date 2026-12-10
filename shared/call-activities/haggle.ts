/**
 * 💰 Haggling at a market (讨价还价) — the rules (docs/VIDEO_CALLS.md "In-call activities → Haggling").
 *
 * The BUYER (a, the student) has an English card: the thing, an aim, a walk-away price and a tactic to use.
 * The VENDOR (b, the tutor) has a Chinese console: the opening price, the secret lowest price, what makes
 * them drop, counter-offer lines. Both see ONE live price board: every offer, typed as a whole number of
 * yuan (`haggle_offer`, made as a side). A round ends when either player accepts the OTHER side's last offer
 * (`haggle_deal`) or the buyer walks away (`haggle_walk`). The score: how close the deal came to the vendor's
 * floor (`hagglePct` — 100% = the floor or under, 0% = the opening price or over) and whether it was at or
 * under the aim (the round's ✓).
 *
 * Pure and parity-tested: the Lab app's `Haggle.kt` is a port (android-lab/parity/fixtures/call-activities.ts).
 */

import type {
  ActivityAction,
  ActivityRole,
  ActivityRoundResult,
  ActivitySession,
  ActivitySummary,
  ActivityWord,
  HaggleGood,
  HaggleOffer,
  HaggleSpec,
  HaggleTactic,
} from './types';

/** The highest price an offer may name (whole yuan). */
export const HAGGLE_MAX_PRICE = 99999;
/** How many offers one round's board takes (then: a deal or walking away). */
export const HAGGLE_MAX_OFFERS = 40;
/** The result's `answer` when the buyer walked away. */
export const HAGGLE_WALKED = 'walk';

export const haggleTactic = (spec: Pick<HaggleSpec, 'tactics'>, id: string): HaggleTactic | null => spec.tactics.find((t) => t.id === id) ?? null;

/** The last offer on the board (null = none yet). */
export function haggleLatest(offers: readonly HaggleOffer[] | undefined): HaggleOffer | null {
  const o = offers ?? [];
  return o.length ? o[o.length - 1] : null;
}

/** The last offer `side` made (its live price on the board; null = none yet). */
export function haggleLastBy(offers: readonly HaggleOffer[] | undefined, side: ActivityRole): HaggleOffer | null {
  const o = offers ?? [];
  for (let i = o.length - 1; i >= 0; i--) if (o[i].by === side) return o[i];
  return null;
}

/**
 * How close a price came to the vendor's floor: 100 at the floor or under, 0 at the opening price or over,
 * in between linearly, rounded to a whole percent.
 */
export function hagglePct(good: Pick<HaggleGood, 'list' | 'floor'>, price: number): number {
  const span = good.list - good.floor;
  if (!(span > 0)) return price <= good.floor ? 100 : 0;
  const v = Math.round((100 * (good.list - price)) / span);
  return Math.max(0, Math.min(100, v));
}

/** Stars for a deal: ★★★ at or under the aim, ★★ under the walk-away price, ★ any deal; 0 = no deal. */
export function haggleStars(good: Pick<HaggleGood, 'target' | 'limit'>, price: number | null): number {
  if (price === null) return 0;
  if (price <= good.target) return 3;
  if (price <= good.limit) return 2;
  return 1;
}

/** The deal price of a result (null = walked away / skipped / not a haggle result). */
export function haggleDealPrice(r: Pick<ActivityRoundResult, 'answer' | 'skipped'> | undefined): number | null {
  if (!r || r.skipped || !r.answer || !/^[0-9]{1,5}$/.test(r.answer)) return null;
  return Number(r.answer);
}

/** "¥120" — how a price reads on the board. */
export const yuan = (n: number) => `¥${n}`;

/** One line of the result: the deal (or walk-away), the aim, the floor, how close. */
function haggleDetail(good: HaggleGood, offers: readonly HaggleOffer[], price: number | null): string[] {
  const trail = offers.map((o) => `${o.by === 'a' ? '买' : '卖'} ${o.price}`).join(' → ');
  const head =
    price === null
      ? `Walked away — no deal (aim ${yuan(good.target)}, lowest price ${yuan(good.floor)})`
      : `Deal at ${yuan(price)} — ${hagglePct(good, price)}% of the way down to the lowest price ${yuan(good.floor)} (opened at ${yuan(good.list)}; aim ${yuan(good.target)}${price <= good.target ? ' ✓' : price > good.limit ? `, over the limit ${yuan(good.limit)} ✗` : ' ✗'})`;
  return trail ? [head, `Offers: ${trail}`] : [head];
}

/** The summary's line for a round: "👕 一件T恤 (yí jiàn T xù, a T-shirt): deal at ¥60 ✓". */
export function haggleRoundLine(spec: HaggleSpec, r: ActivityRoundResult): string {
  const g = spec.goods[r.round];
  const name = g ? `${g.emoji} ${g.item.hanzi} (${g.item.pinyin}, ${g.item.english})` : `Round ${r.round + 1}`;
  const price = haggleDealPrice(r);
  return price === null ? `${name}: walked away` : `${name}: deal at ${yuan(price)}${r.correct ? ' ✓' : ' ✗'}`;
}

/** The `haggle` block of the summary (the review page, the homework agent). */
export function haggleSummary(s: Pick<ActivitySession, 'results'> & { spec: HaggleSpec }): NonNullable<ActivitySummary['haggle']> {
  let rounds = 0;
  let deals = 0;
  let onTarget = 0;
  let walked = 0;
  let pctSum = 0;
  for (const r of s.results) {
    if (r.skipped) continue;
    const g = s.spec.goods[r.round];
    if (!g) continue;
    rounds++;
    const price = haggleDealPrice(r);
    if (price === null) {
      walked++;
      continue;
    }
    deals++;
    if (price <= g.target) onTarget++;
    pctSum += hagglePct(g, price);
  }
  return { market: s.spec.market.hanzi, rounds, deals, on_target: onTarget, walked, avg_pct: deals ? Math.round(pctSum / deals) : 0 };
}

/** The answer key of a round: the tactic's Chinese, then the buyer's useful sentences (each hanzi once). */
export function haggleKey(spec: HaggleSpec, round: number): ActivityWord[] {
  const g = spec.goods[round];
  const out: ActivityWord[] = [];
  const add = (w: ActivityWord) => {
    if (w.hanzi && !out.some((x) => x.hanzi === w.hanzi)) out.push(w);
  };
  if (g) {
    add(g.want);
    for (const w of haggleTactic(spec, g.tactic)?.say ?? []) add(w);
  }
  for (const w of spec.buyer_phrases) add(w);
  return out;
}

/**
 * The haggle actions (after the engine's shared controls and `mayAct`), while the round plays:
 * - `haggle_offer { side, price }` — the actor holds `side`; a whole number 1…HAGGLE_MAX_PRICE; not the same as
 *   that side's live offer when it is also the last on the board; at most HAGGLE_MAX_OFFERS a round;
 * - `haggle_deal` — accept the last offer on the board, made by the OTHER side (a solo call holds both);
 * - `haggle_walk` — no deal.
 */
export function stepHaggle(s: ActivitySession, spec: HaggleSpec, action: ActivityAction, actor: string): ActivitySession | null {
  if (s.phase !== 'play') return null;
  const good = spec.goods[s.round];
  if (!good) return null;
  const d = s.data;
  const offers = d.offers ?? [];
  const end = (price: number | null, by: string): ActivitySession => ({
    ...s,
    phase: 'reveal',
    results: [
      ...s.results.filter((x) => x.round !== s.round),
      {
        round: s.round,
        correct: price !== null && price <= good.target,
        answer: price === null ? HAGGLE_WALKED : String(price),
        detail: haggleDetail(good, offers, price),
        by,
        // The stars ARE the score (★★★ at the aim): `roundStars` reads them straight off (./stars.ts).
        items_right: haggleStars(good, price),
        items_total: 3,
      },
    ].sort((x, y) => x.round - y.round),
  });
  switch (action.type) {
    case 'haggle_offer': {
      const side = action.side;
      if (side !== 'a' && side !== 'b') return null;
      if (s.roles[side] !== actor) return null;
      const price = action.price;
      if (typeof price !== 'number' || !Number.isInteger(price) || price < 1 || price > HAGGLE_MAX_PRICE) return null;
      if (offers.length >= HAGGLE_MAX_OFFERS) return null;
      const last = haggleLatest(offers);
      if (last && last.by === side && last.price === price) return null;
      return { ...s, data: { ...d, offers: [...offers, { by: side, price }] } };
    }
    case 'haggle_deal': {
      const last = haggleLatest(offers);
      if (!last) return null;
      // Accept the OTHER side's offer: the actor must hold the role that didn't make it.
      if (s.roles[last.by === 'a' ? 'b' : 'a'] !== actor) return null;
      return end(last.price, s.roles.a);
    }
    case 'haggle_walk':
      return end(null, s.roles.a);
    default:
      return null;
  }
}

/** Problems with a haggle spec (empty = fine) — `validateActivitySpec` calls it. */
export function validateHaggleSpec(spec: HaggleSpec): string[] {
  const p: string[] = [];
  if (!spec.market?.hanzi) p.push('needs a market');
  if (spec.goods.length === 0) p.push('haggle needs goods');
  const ids = new Set<string>();
  for (const t of spec.tactics) {
    if (!t.id || ids.has(t.id)) p.push(`tactic id "${t.id}" is empty or repeated`);
    ids.add(t.id);
    if (!t.english) p.push(`tactic ${t.id}: needs an English line`);
    if (t.say.length === 0 || t.say.some((w) => !w.hanzi || !w.pinyin || !w.english)) p.push(`tactic ${t.id}: needs Chinese lines with pinyin and English`);
  }
  spec.goods.forEach((g, i) => {
    const where = `good ${i + 1}`;
    if (!g.item?.hanzi || !g.want?.hanzi || !g.want.english) p.push(`${where}: needs the item and the want`);
    const whole = [g.list, g.floor, g.target, g.limit].every((n) => Number.isInteger(n) && n >= 1 && n <= HAGGLE_MAX_PRICE);
    if (!whole) p.push(`${where}: prices must be whole yuan 1–${HAGGLE_MAX_PRICE}`);
    else if (!(g.floor <= g.target && g.target < g.limit && g.limit < g.list)) p.push(`${where}: needs floor ≤ aim < limit < opening price`);
    if (!ids.has(g.tactic)) p.push(`${where}: unknown tactic ${g.tactic}`);
    if (g.drops.length === 0 || g.lines.length === 0) p.push(`${where}: the vendor needs drops and lines`);
  });
  if (spec.buyer_phrases.length === 0 || spec.vendor_phrases.length === 0) p.push('needs phrases for both sides');
  return p;
}
