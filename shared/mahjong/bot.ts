/**
 * 🀄 A simple bot: legal, reasonable moves for solo practice and for tests. It sees only what a player sees
 * (its own hand + public tiles). Discard: the tile that leaves the hand fewest tiles from ready (shanten),
 * then the one with the most useful draws left (ukeire), keeping what the variant needs (a 1 / 9, the suits);
 * 缺一门 tiles first. Claims: always 胡; 碰 / 吃 / 杠 when it brings the hand closer (or opens a hand that must
 * open). At a money table it keeps to one suit once nearly all its tiles are in it (清一色 / 混一色 double).
 * Declares 听 whenever it may. Deterministic, so the Lab port (MahjongBot.kt) is parity-tested.
 */
import { applyMahjong, seatsToAct, turnOptions } from './game';
import { shanten } from './hand';
import { kindsInPlay } from './scoring';
import { KINDS, SUITS, countKinds, isSuited, kindIndex, rank, type Suit, type Tile } from './tiles';
import type { MahjongAction, MahjongGame, SeatState } from './types';

function shapeOpts(g: MahjongGame, melded: number) {
  return { sevenPairs: g.rules.seven_pairs, orphans: g.rules.thirteen_orphans, melded };
}

function sh(g: MahjongGame, tiles: readonly Tile[], melded: number): number {
  return shanten(countKinds(tiles), shapeOpts(g, melded));
}

function without(hand: readonly Tile[], tiles: readonly Tile[]): Tile[] {
  const out = hand.slice();
  for (const t of tiles) {
    const i = out.indexOf(t);
    if (i >= 0) out.splice(i, 1);
  }
  return out;
}

/** Copies of each kind I can see outside my hand (discards not claimed + shown melds). */
function seen(g: MahjongGame): number[] {
  const c = new Array<number>(KINDS).fill(0);
  for (const s of g.seat) {
    s.discards.forEach((t, i) => {
      if (!s.taken.includes(i)) c[kindIndex(t)]++;
    });
    for (const m of s.melds) if (!m.concealed) for (const t of m.tiles) c[kindIndex(t)]++;
  }
  return c;
}

/** Kinds worth trying as a draw: ones I hold, and suited neighbours within two. */
function nearKinds(counts: readonly number[], present: readonly boolean[]): number[] {
  const out: number[] = [];
  for (let k = 0; k < KINDS; k++) {
    if (!present[k]) continue;
    let near = counts[k] > 0;
    if (!near && k < 27) {
      for (let d = -2; d <= 2; d++) {
        const j = k + d;
        if (d !== 0 && j >= 0 && j < 27 && Math.floor(j / 9) === Math.floor(k / 9) && counts[j] > 0) near = true;
      }
    }
    if (near) out.push(k);
  }
  return out;
}

function ukeire(g: MahjongGame, rest: readonly Tile[], melded: number, base: number, seenC: readonly number[]): number {
  const counts = countKinds(rest);
  const present = kindsInPlay(g.rules);
  let n = 0;
  for (const k of nearKinds(counts, present)) {
    const left = 4 - counts[k] - seenC[k];
    if (left <= 0) continue;
    counts[k]++;
    if (shanten(counts, shapeOpts(g, melded)) < base) n += left;
    counts[k]--;
  }
  return n;
}

/** How many tiles of other suits a hand may still hold when it starts keeping to one suit. */
const FLUSH_STRAYS = 2;

/** Money table: the suit this hand keeps to (at most `FLUSH_STRAYS` tiles of the others, none of them claimed), or null. */
function flushSuit(g: MahjongGame, s: SeatState): Suit | null {
  if (g.rules.scoring !== 'money') return null;
  for (const su of SUITS) {
    if (s.melds.some((m) => isSuited(m.tiles[0]) && m.tiles[0][0] !== su)) continue;
    if (s.hand.filter((t) => isSuited(t) && t[0] !== su).length <= FLUSH_STRAYS) return su;
  }
  return null;
}

/** 1 when throwing `t` breaks something the variant needs (the last 1 / 9, a suit we need). */
function requirementPenalty(g: MahjongGame, s: SeatState, rest: readonly Tile[], t: Tile): number {
  const r = g.rules;
  const all = [...rest, ...s.melds.flatMap((m) => m.tiles)];
  let p = 0;
  if (r.need_terminal) {
    const isTO = (x: Tile) => !isSuited(x) || rank(x) === 1 || rank(x) === 9;
    if (isTO(t) && !all.some(isTO)) p++;
  }
  const need = Math.min(r.min_suits, r.suits);
  if (need > 0 && isSuited(t)) {
    const suits = new Set(all.filter(isSuited).map((x) => x[0]));
    if (!suits.has(t[0]) && suits.size < need) p++;
  }
  return p;
}

function chooseDiscard(g: MahjongGame, seat: number, candidates: readonly Tile[]): Tile {
  const s = g.seat[seat];
  const melded = s.melds.length;
  const seenC = seen(g);
  const keep = flushSuit(g, s);
  const stray = (t: Tile) => keep !== null && isSuited(t) && t[0] !== keep;
  let best: Tile = candidates[0];
  let bestKey: number[] | null = null;
  // First pass: shanten + penalty; ukeire only for the tied best.
  const rows = candidates.map((t) => {
    const rest = without(s.hand, [t]);
    // Keeping to one suit: a tile of another suit goes first, even one step further from ready.
    const off = !stray(t) && rest.some(stray) ? 1 : 0;
    return { t, rest, sh: sh(g, rest, melded), pen: requirementPenalty(g, s, rest, t) + off };
  });
  let minSh = 99;
  for (const r of rows) minSh = Math.min(minSh, r.sh + r.pen);
  for (const r of rows) {
    if (r.sh + r.pen > minSh) continue;
    const u = ukeire(g, r.rest, melded, r.sh, seenC);
    const k = kindIndex(r.t);
    // Honours and terminals that are alone go first; then the lowest index for a stable choice.
    const lone = countKinds(r.rest)[k] === 0 ? 1 : 0;
    const edge = k >= 27 ? 2 : rank(r.t) === 1 || rank(r.t) === 9 ? 1 : 0;
    const key = [r.sh + r.pen, -u, -(lone * 3 + edge), k];
    if (!bestKey || compareKeys(key, bestKey) < 0) {
      bestKey = key;
      best = r.t;
    }
  }
  return best;
}

function compareKeys(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** The best shanten after claiming (taking `fromHand` out, one more meld) and then discarding. */
function afterClaim(g: MahjongGame, s: SeatState, fromHand: readonly Tile[]): number {
  const rest = without(s.hand, fromHand);
  const melded = s.melds.length + 1;
  let best = 99;
  for (const t of new Set(rest)) best = Math.min(best, sh(g, without(rest, [t]), melded));
  return best;
}

/** What the bot does for `seat` now, or null when that seat has nothing to do. */
export function botAction(g: MahjongGame, seat: number): MahjongAction | null {
  const s = g.seat[seat];
  if (!s || s.won) return null;
  if (g.phase === 'void') {
    if (s.void_suit !== null) return null;
    let bestSuit = SUITS[0];
    let fewest = 99;
    for (const su of SUITS) {
      const n = s.hand.filter((t) => t[0] === su).length;
      if (n < fewest) {
        fewest = n;
        bestSuit = su;
      }
    }
    return { type: 'void', suit: bestSuit };
  }
  if (g.phase === 'claim' && g.claim) {
    const o = g.claim.options[seat];
    if (!o || g.claim.responses[seat]) return null;
    if (o.win) return { type: 'win' };
    const tile = g.claim.tile;
    const keep = flushSuit(g, s);
    if (keep !== null && isSuited(tile) && tile[0] !== keep) return { type: 'pass' };
    const cur = sh(g, s.hand, s.melds.length);
    const mustOpen = g.rules.open_required && s.melds.every((m) => m.type === 'kong' && m.concealed);
    if (o.kong) {
      const after = sh(g, without(s.hand, [tile, tile, tile]), s.melds.length + 1);
      if (after <= cur) return { type: 'kong' };
    }
    if (o.pung) {
      const after = afterClaim(g, s, [tile, tile]);
      if (after < cur || (mustOpen && after <= cur)) return { type: 'pung' };
    }
    let bestChow: Tile[] | null = null;
    let bestAfter = 99;
    for (const ch of o.chows) {
      const after = afterClaim(g, s, ch);
      if (after < bestAfter) {
        bestAfter = after;
        bestChow = ch;
      }
    }
    if (bestChow && (bestAfter < cur || (mustOpen && bestAfter <= cur))) return { type: 'chow', tiles: bestChow.slice() };
    return { type: 'pass' };
  }
  if (g.phase === 'play' && g.turn === seat) {
    const opts = turnOptions(g, seat);
    if (!opts) return null;
    if (opts.win) return { type: 'win' };
    if (opts.kongs.length > 0) {
      const melded = s.melds.length;
      let bestNow = 99;
      for (const t of new Set(s.hand)) bestNow = Math.min(bestNow, sh(g, without(s.hand, [t]), melded));
      for (const t of opts.kongs) {
        const four = s.hand.filter((x) => x === t).length === 4;
        const rest = four ? without(s.hand, [t, t, t, t]) : without(s.hand, [t]);
        if (sh(g, rest, melded + (four ? 1 : 0)) <= bestNow) return { type: 'kong', tile: t };
      }
    }
    const tile = chooseDiscard(g, seat, opts.discards);
    return opts.ready_discards.includes(tile) ? { type: 'discard', tile, ready: true } : { type: 'discard', tile };
  }
  return null;
}

/**
 * Let every bot seat act until a human seat must (or the hand is over). `isBot(seat)`. Returns the new game
 * and how many actions were taken; `max` bounds the loop.
 */
export function runBots(game: MahjongGame, isBot: (seat: number) => boolean, now: number, max = 400): { game: MahjongGame; steps: number } {
  let g = game;
  let steps = 0;
  while (steps < max) {
    const seat = seatsToAct(g).find(isBot);
    if (seat === undefined) break;
    const a = botAction(g, seat);
    if (!a) break;
    const next = applyMahjong(g, seat, a, now);
    if (!next) break;
    g = next;
    steps++;
  }
  return { game: g, steps };
}

