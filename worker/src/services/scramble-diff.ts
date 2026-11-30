/**
 * What a learner's word order (scramble) did differently from the lesson's expected order, computed — so the
 * word-order check (answer-check.ts `scrambleCheckUserTurn`) never has to work out the direction of a move itself.
 *
 * Jerome (Nov 2026) built 饭快做好了先你们坐吧 for "The food is almost ready; you all sit down first." (expected
 * 饭快做好了你们先坐吧). ✗ was right, but Claude's reason was "先 must come before the subject, not after the verb
 * phrase." — the rule BACKWARDS: he had put 先 before the subject; it belongs after it (你们先坐吧).
 *
 * The rule: each learner tile is matched to the expected tile with the same text (the k-th 的 to the k-th 的); the
 * tiles that keep their relative order form the longest increasing run (most tiles kept, then most characters
 * kept — so a short adverb like 先 is the one that moved, not 你们); every other tile MOVED. For each moved tile, the
 * kept tiles it crossed ("先 is BEFORE 你们 in the learner's order, AFTER it in the expected order") and its
 * neighbours in both orders.
 *
 * Server-only (the check's prompt and its guard): no device reads it, so there is no Lab port.
 */

export interface ScrambleMove {
  /** The moved tile. */
  tile: string;
  /** Its place (0-based) in the learner's / the expected order. */
  learnerIndex: number;
  expectedIndex: number;
  /** Kept tiles the move crossed: `after` = the tile belongs AFTER it (he put it before), `before` = the reverse. */
  crossed: Array<{ tile: string; belongs: 'after' | 'before'; expectedIndex: number; learnerIndex: number }>;
  /** A short piece of each order around the move, e.g. 先你们坐吧 (his) / 你们先坐吧 (expected). */
  learnerFragment: string;
  expectedFragment: string;
}

export interface ScrambleOrderDiff {
  moves: ScrambleMove[];
}

const join = (tiles: readonly string[]) => tiles.join('');

/** Learner tile i → the index of the same tile in the expected order (k-th occurrence to k-th); null if not the same tiles. */
function matchTiles(learner: readonly string[], expected: readonly string[]): number[] | null {
  if (learner.length !== expected.length) return null;
  const free = new Map<string, number[]>();
  expected.forEach((t, i) => free.set(t, [...(free.get(t) ?? []), i]));
  const out: number[] = [];
  for (const t of learner) {
    const slots = free.get(t);
    if (!slots?.length) return null;
    out.push(slots.shift()!);
  }
  return out;
}

/** The kept tiles (learner indexes): the longest increasing run of expected indexes — most tiles, then most characters. */
function keptTiles(perm: readonly number[], learner: readonly string[]): Set<number> {
  const n = perm.length;
  const count = new Array<number>(n).fill(1);
  const chars = learner.map((t) => [...t].length);
  const prev = new Array<number>(n).fill(-1);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if (perm[j] >= perm[i]) continue;
      const c = count[j] + 1;
      const w = chars[j] + [...learner[i]].length;
      if (c > count[i] || (c === count[i] && w > chars[i])) {
        count[i] = c;
        chars[i] = w;
        prev[i] = j;
      }
    }
  }
  let best = -1;
  for (let i = 0; i < n; i++) {
    if (best < 0 || count[i] > count[best] || (count[i] === count[best] && chars[i] > chars[best])) best = i;
  }
  const kept = new Set<number>();
  for (let i = best; i >= 0; i = prev[i]) kept.add(i);
  return kept;
}

/**
 * The tiles from a to b (inclusive) — two side by side get one more on the right (else the left), enough to read the
 * move in context (你们先 → 你们先坐吧); a span over 4 tiles is cut to the moved tile and its right neighbour.
 */
function fragment(tiles: readonly string[], a: number, b: number): string {
  let lo = Math.min(a, b);
  let hi = Math.max(a, b);
  if (hi - lo > 3) {
    lo = a;
    hi = a;
  }
  if (hi - lo < 2) {
    if (hi + 1 < tiles.length) hi += 1;
    else if (lo > 0) lo -= 1;
  }
  return join(tiles.slice(lo, hi + 1));
}

/**
 * The learner's order vs the expected one, both as tile lists. Null when they aren't the same tiles; no moves when the
 * orders are the same.
 */
export function scrambleOrderDiff(learnerTiles: readonly string[], expectedTiles: readonly string[]): ScrambleOrderDiff | null {
  const perm = matchTiles(learnerTiles, expectedTiles);
  if (!perm) return null;
  const kept = keptTiles(perm, learnerTiles);
  const learnerAt = new Array<number>(perm.length);
  perm.forEach((e, l) => { learnerAt[e] = l; });
  const moves: ScrambleMove[] = [];
  perm.forEach((e, l) => {
    if (kept.has(l)) return;
    const crossed: ScrambleMove['crossed'] = [];
    kept.forEach((k) => {
      const ke = perm[k];
      if (k < l && ke > e) crossed.push({ tile: learnerTiles[k], belongs: 'before', expectedIndex: ke, learnerIndex: k });
      if (k > l && ke < e) crossed.push({ tile: learnerTiles[k], belongs: 'after', expectedIndex: ke, learnerIndex: k });
    });
    crossed.sort((a, b) => Math.abs(a.expectedIndex - e) - Math.abs(b.expectedIndex - e));
    const near = crossed[0];
    moves.push({
      tile: learnerTiles[l],
      learnerIndex: l,
      expectedIndex: e,
      crossed,
      learnerFragment: near ? fragment(learnerTiles, l, near.learnerIndex) : fragment(learnerTiles, l, l),
      expectedFragment: near ? fragment(expectedTiles, e, near.expectedIndex) : fragment(expectedTiles, e, e),
    });
  });
  return { moves };
}

const listTiles = (tiles: string[]) => tiles.join(', ');

/** Mark a tile inside the full order: 饭 快 做好 了 [先] 你们 坐吧. */
function marked(tiles: readonly string[], at: number): string {
  return tiles.map((t, i) => (i === at ? `[${t}]` : t)).join(' ');
}

/**
 * The diff as plain facts for the model, one line per moved tile ('' when nothing moved), e.g.
 * "先: in the learner's order it comes BEFORE 你们 (饭 快 做好 了 [先] 你们 坐吧); in the expected order it comes AFTER 你们
 * (饭 快 做好 了 你们 [先] 坐吧). Theirs: 先你们坐吧 — expected: 你们先坐吧."
 */
export function describeScrambleDiff(diff: ScrambleOrderDiff, learnerTiles: readonly string[], expectedTiles: readonly string[]): string {
  return diff.moves.map((m) => {
    const after = m.crossed.filter((c) => c.belongs === 'after').map((c) => c.tile);
    const before = m.crossed.filter((c) => c.belongs === 'before').map((c) => c.tile);
    const mine: string[] = [];
    const theirs: string[] = [];
    if (after.length) {
      mine.push(`BEFORE ${listTiles(after)}`);
      theirs.push(`AFTER ${listTiles(after)}`);
    }
    if (before.length) {
      mine.push(`AFTER ${listTiles(before)}`);
      theirs.push(`BEFORE ${listTiles(before)}`);
    }
    const where = mine.length
      ? `in the learner's order it comes ${mine.join(' and ')} (${marked(learnerTiles, m.learnerIndex)}); in the expected order it comes ${theirs.join(' and ')} (${marked(expectedTiles, m.expectedIndex)}).`
      : `the learner's order: ${marked(learnerTiles, m.learnerIndex)}; the expected order: ${marked(expectedTiles, m.expectedIndex)}.`;
    return `- ${m.tile}: ${where} Theirs: ${m.learnerFragment} — expected: ${m.expectedFragment}.`;
  }).join('\n');
}

/**
 * A reason built from the diff alone, when the model's can't be trusted: "先 goes after 你们: 你们先坐吧, not 先你们坐吧."
 * '' when nothing moved.
 */
export function scrambleDiffHeadline(diff: ScrambleOrderDiff): string {
  const m = diff.moves[0];
  if (!m) return '';
  const near = m.crossed[0];
  if (!near) return `${m.tile} goes here: ${m.expectedFragment}, not ${m.learnerFragment}.`;
  return `${m.tile} goes ${near.belongs} ${near.tile}: ${m.expectedFragment}, not ${m.learnerFragment}.`;
}

const hanOnly = (s: string) => s.replace(/[^\p{Script=Han}]/gu, '');

/**
 * Does a "not right" reason quote the expected order where it differs from the learner's? True when the line holds
 * a piece of the expected sentence (≥ 2 characters) that is NOT in the learner's sentence — e.g. 你们先 — so it states
 * where the tile belongs, not where he already put it. An inverted reason ("先 must come before the subject", or one
 * quoting 先你们 as the target) holds none.
 */
export function quotesExpectedDifference(line: string, learnerTiles: readonly string[], expectedTiles: readonly string[]): boolean {
  const text = hanOnly(line);
  const mine = hanOnly(join(learnerTiles));
  const expected = hanOnly(join(expectedTiles));
  if (!text || !expected) return false;
  for (let a = 0; a < expected.length; a++) {
    for (let b = a + 2; b <= expected.length; b++) {
      const piece = expected.slice(a, b);
      if (mine.includes(piece)) continue;
      if (text.includes(piece)) return true;
      // A longer piece holds this one, so it is not in the line either.
      break;
    }
  }
  return false;
}
