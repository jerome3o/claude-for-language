/**
 * 🀄 Hand shapes: every way the concealed tiles split into sets + a pair, seven pairs, thirteen orphans,
 * the tiles a hand waits on, and shanten (how many tiles from ready) for the bot. Pure functions over the
 * 34-kind count array (tiles.ts). Lab port: core/…/mahjong/MahjongHand.kt (parity-tested).
 */
import { KINDS } from './tiles';

export interface HandSet {
  type: 'chow' | 'pung';
  /** Kind index of its lowest tile. */
  k: number;
}

export interface Decomposition {
  /** 'standard' = sets + pair; 'pairs' = seven pairs; 'orphans' = thirteen orphans. */
  shape: 'standard' | 'pairs' | 'orphans';
  /** Kind of the pair (standard / orphans); -1 for seven pairs. */
  pair: number;
  /** The concealed sets, lowest first (standard only). */
  sets: HandSet[];
}

/** The 13 kinds of thirteen orphans: 1 / 9 of each suit and every honour. */
export const ORPHAN_KINDS: readonly number[] = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

function canChowFrom(i: number): boolean {
  return i < 27 && i % 9 <= 6;
}

function splitSets(c: number[], from: number, acc: HandSet[], out: HandSet[][]): void {
  let i = from;
  while (i < KINDS && c[i] === 0) i++;
  if (i >= KINDS) {
    out.push(acc.slice());
    return;
  }
  if (c[i] >= 3) {
    c[i] -= 3;
    acc.push({ type: 'pung', k: i });
    splitSets(c, i, acc, out);
    acc.pop();
    c[i] += 3;
  }
  if (canChowFrom(i) && c[i + 1] > 0 && c[i + 2] > 0) {
    c[i]--; c[i + 1]--; c[i + 2]--;
    acc.push({ type: 'chow', k: i });
    splitSets(c, i, acc, out);
    acc.pop();
    c[i]++; c[i + 1]++; c[i + 2]++;
  }
}

/**
 * Every way `counts` (the concealed tiles, a multiple of 3 plus 2) splits into a pair + sets, plus seven
 * pairs / thirteen orphans when allowed and nothing is melded. Deterministic order: standard shapes by
 * pair kind then as found, then seven pairs, then orphans. Duplicates removed.
 */
export function decompositions(counts: readonly number[], opts: { sevenPairs: boolean; orphans: boolean; melded: number }): Decomposition[] {
  const c = counts.slice();
  let total = 0;
  for (let i = 0; i < KINDS; i++) total += c[i];
  const out: Decomposition[] = [];
  if (total % 3 !== 2) return out;
  const seen = new Set<string>();
  for (let p = 0; p < KINDS; p++) {
    if (c[p] < 2) continue;
    c[p] -= 2;
    const found: HandSet[][] = [];
    splitSets(c, 0, [], found);
    c[p] += 2;
    for (const sets of found) {
      const key = `${p}|${sets.map((s) => `${s.type[0]}${s.k}`).join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ shape: 'standard', pair: p, sets });
    }
  }
  if (opts.melded === 0 && total === 14) {
    if (opts.sevenPairs) {
      let ok = true;
      for (let i = 0; i < KINDS; i++) if (c[i] % 2 !== 0) ok = false;
      if (ok) out.push({ shape: 'pairs', pair: -1, sets: [] });
    }
    if (opts.orphans) {
      let pair = -1;
      let ok = true;
      for (let i = 0; i < KINDS; i++) {
        const orphan = ORPHAN_KINDS.includes(i);
        if (!orphan && c[i] > 0) ok = false;
        if (orphan && c[i] === 0) ok = false;
        if (orphan && c[i] === 2) pair = i;
        if (c[i] > 2) ok = false;
      }
      if (ok && pair >= 0) out.push({ shape: 'orphans', pair, sets: [] });
    }
  }
  return out;
}

export function isComplete(counts: readonly number[], opts: { sevenPairs: boolean; orphans: boolean; melded: number }): boolean {
  return decompositions(counts, opts).length > 0;
}

/**
 * The kinds that would complete a hand of 3n+1 concealed tiles (any kind in `present`, which lists the
 * kinds in play; a kind the hand already holds four of is skipped).
 */
export function waitingKinds(counts: readonly number[], present: readonly boolean[], opts: { sevenPairs: boolean; orphans: boolean; melded: number }): number[] {
  const out: number[] = [];
  const c = counts.slice();
  for (let k = 0; k < KINDS; k++) {
    if (!present[k] || c[k] >= 4) continue;
    c[k]++;
    if (isComplete(c, opts)) out.push(k);
    c[k]--;
  }
  return out;
}

// ------------------------------------------------------------------ shanten

function regularSearch(c: number[], i: number, sets: number, partials: number, pair: number, best: { v: number }): void {
  while (i < KINDS && c[i] === 0) i++;
  if (i >= KINDS) {
    const usable = Math.min(partials, 4 - sets);
    const s = 8 - 2 * sets - usable - pair;
    if (s < best.v) best.v = s;
    return;
  }
  // sets
  if (c[i] >= 3) {
    c[i] -= 3;
    regularSearch(c, i, sets + 1, partials, pair, best);
    c[i] += 3;
  }
  if (canChowFrom(i) && c[i + 1] > 0 && c[i + 2] > 0) {
    c[i]--; c[i + 1]--; c[i + 2]--;
    regularSearch(c, i, sets + 1, partials, pair, best);
    c[i]++; c[i + 1]++; c[i + 2]++;
  }
  // partial sets (only while there is room for them)
  if (sets + partials < 4) {
    if (c[i] >= 2) {
      c[i] -= 2;
      regularSearch(c, i, sets, partials + 1, pair, best);
      c[i] += 2;
    }
    if (i < 27 && i % 9 <= 7 && c[i + 1] > 0) {
      c[i]--; c[i + 1]--;
      regularSearch(c, i, sets, partials + 1, pair, best);
      c[i]++; c[i + 1]++;
    }
    if (canChowFrom(i) && c[i + 2] > 0) {
      c[i]--; c[i + 2]--;
      regularSearch(c, i, sets, partials + 1, pair, best);
      c[i]++; c[i + 2]++;
    }
  }
  // leave one tile of this kind as a loose tile
  c[i]--;
  regularSearch(c, i, sets, partials, pair, best);
  c[i]++;
}

/** Shanten of a standard hand: -1 complete, 0 ready, n = n tiles away. `melded` sets are already made. */
export function shantenRegular(counts: readonly number[], melded: number): number {
  const c = counts.slice();
  const best = { v: 8 };
  regularSearch(c, 0, melded, 0, 0, best);
  for (let p = 0; p < KINDS; p++) {
    if (c[p] < 2) continue;
    c[p] -= 2;
    regularSearch(c, 0, melded, 0, 1, best);
    c[p] += 2;
  }
  return best.v;
}

export function shantenPairs(counts: readonly number[]): number {
  let pairs = 0;
  let kinds = 0;
  for (let i = 0; i < KINDS; i++) {
    if (counts[i] >= 2) pairs++;
    if (counts[i] >= 1) kinds++;
  }
  return 6 - pairs + Math.max(0, 7 - kinds);
}

export function shantenOrphans(counts: readonly number[]): number {
  let kinds = 0;
  let pair = 0;
  for (const i of ORPHAN_KINDS) {
    if (counts[i] >= 1) kinds++;
    if (counts[i] >= 2) pair = 1;
  }
  return 13 - kinds - pair;
}

/** The best shanten over the shapes allowed (seven pairs / orphans only with nothing melded). */
export function shanten(counts: readonly number[], opts: { sevenPairs: boolean; orphans: boolean; melded: number }): number {
  let s = shantenRegular(counts, opts.melded);
  if (opts.melded === 0) {
    if (opts.sevenPairs) s = Math.min(s, shantenPairs(counts));
    if (opts.orphans) s = Math.min(s, shantenOrphans(counts));
  }
  return s;
}
