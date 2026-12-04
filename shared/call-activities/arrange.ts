/**
 * Arrange the room (摆一摆) — the rules (docs/VIDEO_CALLS.md "In-call activities → Arrange the room").
 * The guide (b) sees the target layout, the arranger (a) places the pieces from a tray; the call room
 * runs `stepArrange` (via the engine's `reduceActivity`) on every move and broadcasts the board.
 *
 * Board units: ARRANGE_BOARD_W (100) wide, `spec.room.h` high, (0, 0) top-left; a piece's position is
 * its CENTRE, in whole units. Scoring a piece (`arrangeVerdict`): in the tray → missing; further than
 * `spec.tolerance` from its spot (centre to centre) → far; on it where it belongs under it (or the other
 * way round) → not_under / not_on; a piece that `turns` facing another way → turned; else right.
 * Copies (`same`, 两把椅子) look alike, so `arrangeVerdicts` scores them as a set: the copies on the board
 * are matched to their spots the way that gets the most right.
 *
 * Pure and parity-tested: the Lab app's `ArrangeRoom.kt` is a port (android-lab/parity/fixtures/call-activities.ts).
 */

import type {
  ActivityAction,
  ActivityRoundResult,
  ActivitySession,
  ActivitySummary,
  ArrangeFixture,
  ArrangePiece,
  ArrangePos,
  ArrangeSpec,
  ArrangeTarget,
} from './types';

/** The board's width in units (its height is the spec's `room.h`). */
export const ARRANGE_BOARD_W = 100;
/** Which ways a piece can face (clockwise degrees; 0 = facing the top of the board). */
export const ARRANGE_ROTATIONS = [0, 90, 180, 270] as const;
/** The slanting ways a piece that `tilts` can also face (斜着放). */
export const ARRANGE_TILTS = [45, 135, 225, 315] as const;
/** At most this many copies of one thing (`same`) in a round (they are matched up by trying every order). */
export const ARRANGE_MAX_COPIES = 4;
/** The longest piece id a move may name. */
export const ARRANGE_MAX_ID = 40;
/** The room accepts at most this many moves a second from one device (a burst of this many, refilled per second). */
export const ARRANGE_MOVES_PER_SECOND = 10;
/** How often a device sends a piece's position while it is being dragged (ms). */
export const ARRANGE_LIVE_MS = 150;

export type ArrangeVerdict = 'right' | 'missing' | 'far' | 'not_under' | 'not_on' | 'turned';

/** Why a piece is wrong, in a few words (the reveal, the summary). */
export const ARRANGE_REASON: Record<Exclude<ArrangeVerdict, 'right'>, string> = {
  missing: 'not placed',
  far: 'in the wrong place',
  not_under: 'on it, not under it',
  not_on: 'under it, not on it',
  turned: 'facing the wrong way',
};

const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** Whole board units (half up — the board never has negatives). */
export const arrangeUnit = (v: number) => Math.floor(v + 0.5);

export function arrangePiece(spec: ArrangeSpec, id: string): ArrangePiece | null {
  return spec.pieces.find((p) => p.id === id) ?? null;
}

/** May `piece` face `r` degrees? 0 always; 90 / 180 / 270 if it turns; 45° steps too if it also tilts. */
export function arrangeRotationOk(piece: ArrangePiece | null | undefined, r: number): boolean {
  if (r === 0) return true;
  if (piece?.turns !== true) return false;
  return (ARRANGE_ROTATIONS as readonly number[]).includes(r) || (piece.tilts === true && (ARRANGE_TILTS as readonly number[]).includes(r));
}

/** How far ⟳ Turn turns a piece: 45° for one that tilts, else 90°. */
export const arrangeTurnStep = (piece: ArrangePiece | null | undefined) => (piece?.tilts === true ? 45 : 90);

/** Where ⟳ Turn takes a piece facing r (a symmetric one goes round half a turn: 0 → 90 → 0). */
export const arrangeNextTurn = (piece: ArrangePiece | null | undefined, r: number) =>
  (r + arrangeTurnStep(piece)) % (piece?.symmetric === true ? 180 : 360);

/** The upright box a w × h thing takes up when facing r (90 / 270 swap the sides; a slant is (w + h)·√½ square). */
export function arrangeBounds(w: number, h: number, r: number): { w: number; h: number } {
  if (r === 90 || r === 270) return { w: h, h: w };
  if (r % 90 !== 0) {
    const s = (w + h) * Math.SQRT1_2;
    return { w: s, h: s };
  }
  return { w, h };
}

/** The pieces of round `round`, in the order of its targets. */
export function arrangeRoundPieces(spec: ArrangeSpec, round: number): ArrangePiece[] {
  const out: ArrangePiece[] = [];
  for (const t of spec.rounds[round]?.targets ?? []) {
    const p = arrangePiece(spec, t.piece);
    if (p) out.push(p);
  }
  return out;
}

/** Does fixture `f` cover the point (its rectangle, turned by `r`; edges included)? */
export function fixtureContains(f: ArrangeFixture, x: number, y: number): boolean {
  const sideways = f.r === 90 || f.r === 270;
  const w = sideways ? f.h : f.w;
  const h = sideways ? f.w : f.h;
  return 2 * Math.abs(x - f.x) <= w && 2 * Math.abs(y - f.y) <= h;
}

/** The fixture a piece at (x, y) could go UNDER (top-down scenes only; the last drawn — topmost — wins), or null. */
export function underFixtureAt(spec: ArrangeSpec, x: number, y: number): ArrangeFixture | null {
  if (spec.view !== 'top') return null;
  for (let i = spec.fixtures.length - 1; i >= 0; i--) {
    const f = spec.fixtures[i];
    if (f.under === true && fixtureContains(f, x, y)) return f;
  }
  return null;
}

/** How one piece scores against its target (`pos` undefined = still in the tray). */
export function arrangeVerdict(spec: ArrangeSpec, t: ArrangeTarget, pos: ArrangePos | undefined): ArrangeVerdict {
  if (!pos) return 'missing';
  const dx = pos.x - t.x;
  const dy = pos.y - t.y;
  if (dx * dx + dy * dy > spec.tolerance * spec.tolerance) return 'far';
  const wantUnder = t.under === true;
  if (wantUnder && pos.under !== true) return 'not_under';
  if (!wantUnder && pos.under === true) return 'not_on';
  const pc = arrangePiece(spec, t.piece);
  if (pc?.turns === true) {
    const d = (pos.r ?? 0) - (t.r ?? 0);
    if (pc.symmetric === true ? d % 180 !== 0 : d !== 0) return 'turned';
  }
  return 'right';
}

/** Every order of 0 … n-1, in lexicographic order (the identity first). */
function orders(n: number): number[][] {
  if (n <= 0) return [[]];
  const out: number[][] = [];
  const cur: number[] = [];
  const used: boolean[] = new Array(n).fill(false);
  const walk = () => {
    if (cur.length === n) {
      out.push([...cur]);
      return;
    }
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      used[i] = true;
      cur.push(i);
      walk();
      cur.pop();
      used[i] = false;
    }
  };
  walk();
  return out;
}

/** How good a copy's verdict is when matching copies to spots: right, then on the spot but turned / on / under, then the rest. */
const copyScore = (v: ArrangeVerdict) => (v === 'right' ? ARRANGE_MAX_COPIES + 1 : v === 'missing' || v === 'far' ? 0 : 1);

/**
 * Every spot of round `round` scored against the board, in target order: `piece` is the thing scored on that
 * spot — its own piece, except for copies (`same`): their pieces on the board are matched to their spots the
 * way that scores best (`copyScore`: most right, then most nearly right; ties: the first order, i.e. each on
 * its own spot), so swapping two identical chairs is still right and a ringed copy is the one really wrong.
 */
export function arrangeVerdicts(spec: ArrangeSpec, round: number, board: Record<string, ArrangePos> | undefined): { piece: string; verdict: ArrangeVerdict }[] {
  const b = board ?? {};
  const at = (id: string) => (hasOwn(b, id) ? b[id] : undefined);
  const targets = spec.rounds[round]?.targets ?? [];
  const out = targets.map((t) => ({ piece: t.piece, verdict: arrangeVerdict(spec, t, at(t.piece)) }));
  const groups = new Map<string, number[]>();
  targets.forEach((t, i) => {
    const key = arrangePiece(spec, t.piece)?.same;
    if (key) groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  for (const idx of groups.values()) {
    if (idx.length < 2 || idx.length > ARRANGE_MAX_COPIES) continue;
    let best: { piece: string; verdict: ArrangeVerdict }[] = [];
    let bestScore = -1;
    for (const order of orders(idx.length)) {
      const vs = idx.map((ti, k) => {
        const id = targets[idx[order[k]]].piece;
        return { piece: id, verdict: arrangeVerdict(spec, targets[ti], at(id)) };
      });
      const score = vs.reduce((n, v) => n + copyScore(v.verdict), 0);
      if (score > bestScore) {
        best = vs;
        bestScore = score;
      }
    }
    idx.forEach((ti, k) => {
      out[ti] = best[k];
    });
  }
  return out;
}

/** One line per piece for the result: "杯子 (bēizi) ✓" / "鞋 (xié) ✗ on it, not under it — 把鞋放在床下面。". */
export function arrangeDetail(spec: ArrangeSpec, round: number, verdicts: { piece: string; verdict: ArrangeVerdict }[]): string[] {
  const targets = spec.rounds[round]?.targets ?? [];
  return verdicts.map((v, i) => {
    const p = arrangePiece(spec, v.piece);
    const name = p ? `${p.hanzi} (${p.pinyin})` : v.piece;
    if (v.verdict === 'right') return `${name} ✓`;
    const say = targets[i]?.say.hanzi ?? '';
    return `${name} ✗ ${ARRANGE_REASON[v.verdict]}${say ? ` — ${say}` : ''}`;
  });
}

/** Pieces right / pieces checked over the session's scored rounds (skipped rounds don't count). */
export function arrangeTally(results: readonly ActivityRoundResult[]): { right: number; total: number } {
  let right = 0;
  let total = 0;
  for (const r of results) {
    if (r.skipped || typeof r.items_total !== 'number') continue;
    right += r.items_right ?? 0;
    total += r.items_total;
  }
  return { right, total };
}

/** The position words the checked rounds used (hanzi, first use first, each once). */
export function arrangeWordsUsed(spec: ArrangeSpec, results: readonly ActivityRoundResult[]): string[] {
  const out: string[] = [];
  for (const r of results) {
    if (r.skipped) continue;
    for (const w of spec.rounds[r.round]?.words ?? []) if (!out.includes(w)) out.push(w);
  }
  return out;
}

/** The `arrange` block of the summary (the review page, the homework agent). */
export function arrangeSummary(s: Pick<ActivitySession, 'results'> & { spec: ArrangeSpec }): NonNullable<ActivitySummary['arrange']> {
  const t = arrangeTally(s.results);
  return {
    scene: s.spec.scene,
    rounds: s.results.filter((r) => !r.skipped && typeof r.items_total === 'number').length,
    items_right: t.right,
    items_total: t.total,
    words: arrangeWordsUsed(s.spec, s.results),
  };
}

const sameSpot = (a: ArrangePos, b: ArrangePos) => a.x === b.x && a.y === b.y && a.r === b.r && a.under === b.under;

/**
 * The arrange actions (after the engine's shared controls and `mayAct`): `arrange_move` / `arrange_remove`
 * by the arranger while the round plays, `reveal` (Check) by either. Every value is checked — an unknown
 * piece, a coordinate off the board, a way to face it can't, "under" where nothing can be under, a move
 * to where it already is: refused (null).
 */
export function stepArrange(s: ActivitySession, spec: ArrangeSpec, action: ActivityAction): ActivitySession | null {
  const d = s.data;
  const board = d.board ?? {};
  const inRound = (id: unknown): id is string =>
    typeof id === 'string' && id.length <= ARRANGE_MAX_ID && (spec.rounds[s.round]?.targets ?? []).some((t) => t.piece === id);
  switch (action.type) {
    case 'arrange_move': {
      if (s.phase !== 'play' || !inRound(action.item)) return null;
      const { x, y } = action;
      if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
      if (x < 0 || x > ARRANGE_BOARD_W || y < 0 || y > spec.room.h) return null;
      const r = action.r === undefined ? 0 : action.r;
      if (typeof r !== 'number' || !arrangeRotationOk(arrangePiece(spec, action.item), r)) return null;
      const under = action.under === undefined ? false : action.under;
      if (typeof under !== 'boolean') return null;
      const pos: ArrangePos = { x: arrangeUnit(x), y: arrangeUnit(y), r, under };
      if (under && !underFixtureAt(spec, pos.x, pos.y)) return null;
      if (hasOwn(board, action.item) && sameSpot(board[action.item], pos)) return null;
      return { ...s, data: { ...d, board: { ...board, [action.item]: pos } } };
    }
    case 'arrange_remove': {
      if (s.phase !== 'play' || !inRound(action.item) || !hasOwn(board, action.item)) return null;
      const next: Record<string, ArrangePos> = {};
      for (const [k, v] of Object.entries(board)) if (k !== action.item) next[k] = v;
      return { ...s, data: { ...d, board: next } };
    }
    case 'reveal': {
      if (s.phase !== 'play') return null;
      const verdicts = arrangeVerdicts(spec, s.round, board);
      const right = verdicts.filter((v) => v.verdict === 'right').length;
      const wrong = verdicts.filter((v) => v.verdict !== 'right').map((v) => v.piece);
      const result: ActivityRoundResult = {
        round: s.round,
        correct: right === verdicts.length,
        answer: `${right}/${verdicts.length}`,
        detail: arrangeDetail(spec, s.round, verdicts),
        by: s.roles.a,
        items_right: right,
        items_total: verdicts.length,
      };
      return {
        ...s,
        phase: 'reveal',
        data: { ...d, wrong },
        results: [...s.results.filter((x) => x.round !== s.round), result].sort((x, y) => x.round - y.round),
      };
    }
    default:
      return null;
  }
}

/** Problems with an arrange spec (empty = fine) — `validateActivitySpec` calls it. */
export function validateArrangeSpec(spec: ArrangeSpec): string[] {
  const p: string[] = [];
  const H = spec.room?.h;
  if (typeof H !== 'number' || H <= 0) p.push('room.h must be a positive number');
  if (!(spec.tolerance > 0)) p.push('tolerance must be positive');
  if (spec.view !== 'top' && spec.view !== 'front') p.push('view must be top or front');
  const ids = new Set<string>();
  for (const f of spec.fixtures) {
    if (!f.id || ids.has(f.id)) p.push(`fixture id "${f.id}" is empty or repeated`);
    ids.add(f.id);
    if (f.under && spec.view !== 'top') p.push(`fixture ${f.id}: nothing goes under things in a front view`);
  }
  const pieceIds = new Set<string>();
  const firstCopy = new Map<string, ArrangePiece>();
  for (const pc of spec.pieces) {
    if (!pc.id || pc.id.length > ARRANGE_MAX_ID || pieceIds.has(pc.id) || ids.has(pc.id)) p.push(`piece id "${pc.id}" is empty, too long or repeated`);
    pieceIds.add(pc.id);
    if (pc.tilts && !pc.turns) p.push(`piece ${pc.id}: only a piece that turns can tilt`);
    if (pc.symmetric && !pc.turns) p.push(`piece ${pc.id}: only a piece that turns can be symmetric`);
    if (pc.same) {
      const first = firstCopy.get(pc.same);
      if (!first) firstCopy.set(pc.same, pc);
      else if (first.hanzi !== pc.hanzi || first.shape !== pc.shape || first.w !== pc.w || first.h !== pc.h || !first.turns !== !pc.turns || !first.tilts !== !pc.tilts || !first.symmetric !== !pc.symmetric) {
        p.push(`piece ${pc.id}: copies of ${pc.same} must look alike (hanzi, shape, size, turns, tilts, symmetric)`);
      }
    }
  }
  if (spec.rounds.length === 0) p.push('arrange needs rounds');
  const words = new Set(spec.words.map((w) => w.hanzi));
  spec.rounds.forEach((rd, ri) => {
    const seen = new Set<string>();
    const copies = new Map<string, number>();
    if (rd.targets.length === 0) p.push(`round ${ri + 1} has no pieces`);
    for (const t of rd.targets) {
      const where = `round ${ri + 1} ${t.piece}`;
      const pc = arrangePiece(spec, t.piece);
      if (!pc) p.push(`${where}: no such piece`);
      if (seen.has(t.piece)) p.push(`${where}: twice in one round`);
      seen.add(t.piece);
      if (!Number.isInteger(t.x) || !Number.isInteger(t.y) || t.x < 0 || t.x > ARRANGE_BOARD_W || t.y < 0 || t.y > H) p.push(`${where}: spot off the board`);
      const r = t.r ?? 0;
      if (!(ARRANGE_ROTATIONS as readonly number[]).includes(r) && !(ARRANGE_TILTS as readonly number[]).includes(r)) p.push(`${where}: r must be a multiple of 45 from 0 to 315`);
      else if (r !== 0 && pc && !pc.turns) p.push(`${where}: only a piece that turns can face another way`);
      else if (pc && !arrangeRotationOk(pc, r)) p.push(`${where}: only a piece that tilts can stand slanting`);
      if (pc?.same) copies.set(pc.same, (copies.get(pc.same) ?? 0) + 1);
      if (t.under && !underFixtureAt(spec, t.x, t.y)) p.push(`${where}: under, but nothing there to be under`);
      if (!t.say?.hanzi) p.push(`${where}: needs a sentence to say`);
    }
    for (const [key, n] of copies) if (n > ARRANGE_MAX_COPIES) p.push(`round ${ri + 1}: more than ${ARRANGE_MAX_COPIES} copies of ${key}`);
    for (const w of rd.words) if (!words.has(w)) p.push(`round ${ri + 1}: word ${w} is not in the word list`);
  });
  return p;
}
