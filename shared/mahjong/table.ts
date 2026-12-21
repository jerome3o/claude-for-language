/**
 * 🀄 The physical table (docs/MAHJONG.md "The table"): where the wall stands and how much of it is left, the dice,
 * the rivers in rows of 6, and what just happened between two views (a draw, a discard, a 碰 …) — the pure model
 * both apps draw and animate from. Lab port: core/…/mahjong/MahjongTable.kt (parity-tested).
 *
 * Everything here is computed from a `MahjongView` ALONE — from what every player at the table can see — so it can
 * never tell anyone more than the view does:
 * - the dice come from the game's public id and the hand number (never the seed or the wall order);
 * - the wall's shape comes from the tile count (the rules), the wall's COUNT and the public tiles taken from the
 *   back (a replacement for every flower and every kong, and the 宝 once one is set aside);
 * - the events come from the public parts of two views (rivers, melds, flowers, 听, wins, `last`), never a hand.
 * Two people at the same table therefore get the very same wall, dice and events (tested in table.test.ts).
 *
 * Sides: an ABSOLUTE side is where a seat sits, counted in turn order (counter-clockwise seen from above): 2 seats
 * → seat 0 at side 0, seat 1 across at side 2 (sides 1 and 3 are walls with nobody behind them); 4 seats → seat n at
 * side n. A RELATIVE side is how one player sees it: 0 = me at the bottom, 1 = right (下家), 2 = across, 3 = left.
 * Along a side, `pos` 0 is the end at that side's owner's RIGHT; going up in `pos` is clockwise round the table.
 */
import { tileCount } from './rules';
import { hash32 } from './rng';
import type { Tile } from './tiles';
import type { MahjongView } from './view';

// ------------------------------------------------------------------ sides

/** Where a seat sits (absolute side 0–3). */
export function seatSide(seats: number, seat: number): number {
  return seats === 2 ? (seat === 0 ? 0 : 2) : ((seat % 4) + 4) % 4;
}

/** How the player at `viewerSeat` sees absolute side `side`: 0 bottom (me), 1 right, 2 across, 3 left. */
export function relativeSide(side: number, viewerSeat: number, seats: number): number {
  return (((side - seatSide(seats, viewerSeat)) % 4) + 4) % 4;
}

/** The seat sitting at absolute side `side`, or -1 (a 2-seat table's empty sides). */
export function seatAtSide(seats: number, side: number): number {
  if (seats === 2) return side === 0 ? 0 : side === 2 ? 1 : -1;
  return side;
}

// ------------------------------------------------------------------ dice

/** The two dice of a hand (1–6 each): from the game's public id and the hand number only. */
export function mahjongDice(id: string, handNo: number): [number, number] {
  const h = hash32(`${id}:${handNo}:dice`);
  return [(h % 6) + 1, (Math.floor(h / 6) % 6) + 1];
}

// ------------------------------------------------------------------ the wall

export interface MahjongWall {
  dice: [number, number];
  /** Tiles in the set (the rules). */
  total: number;
  /** Stacks on each absolute side (two tiles high). */
  side_len: number[];
  /** Tiles still standing per stack: `counts[side][pos]`, 0–2. */
  counts: number[][];
  /** The absolute side the dice broke the wall on, and the first stack of the live wall there. */
  break_side: number;
  break_pos: number;
  /** Tiles drawn from the live end so far, and taken from the back (replacements, the 宝). */
  front_taken: number;
  back_taken: number;
  /** The stack the next draw comes from, and the next replacement (null once the wall is empty). */
  front: { side: number; pos: number } | null;
  back: { side: number; pos: number } | null;
}

/** The sides in clockwise order round the table (the order the wall is drawn in). */
const CLOCKWISE = [0, 3, 2, 1];

/** Stacks per absolute side: the set laid out as evenly as it goes, the extra stacks on sides 0 and 2. */
export function wallSideLengths(total: number): number[] {
  const stacks = Math.floor(total / 2);
  const base = Math.floor(stacks / 4);
  const extra = stacks - base * 4;
  const out = [base, base, base, base];
  const order = [0, 2, 1, 3];
  for (let i = 0; i < extra; i++) out[order[i]]++;
  return out;
}

/** Public tiles that came off the back of the wall: one per flower, one per kong, the 宝. */
export function backTaken(v: Pick<MahjongView, 'seat' | 'bao_set'>): number {
  let n = v.bao_set ? 1 : 0;
  for (const s of v.seat) {
    n += s.flowers.length;
    for (const m of s.melds) if (m.type === 'kong') n++;
  }
  return n;
}

/** The wall as it stands now — from the view alone (see the file's head). */
export function mahjongWall(v: Pick<MahjongView, 'id' | 'hand_no' | 'rules' | 'seats' | 'dealer' | 'wall_count' | 'seat' | 'bao_set'>): MahjongWall {
  const dice = mahjongDice(v.id, v.hand_no);
  const total = tileCount(v.rules);
  const sideLen = wallSideLengths(total);
  const ring: { side: number; pos: number }[] = [];
  for (const side of CLOCKWISE) for (let p = 0; p < sideLen[side]; p++) ring.push({ side, pos: p });
  const n = ring.length;
  const sum = dice[0] + dice[1];
  // Count counter-clockwise from the dealer (the dealer is 1), then `sum` stacks in from that wall's right end.
  const breakSide = (seatSide(v.seats, v.dealer) + sum - 1) % 4;
  const sideStart = ring.findIndex((r) => r.side === breakSide);
  const start = n === 0 ? 0 : (sideStart + sum) % n;
  const taken = Math.max(0, Math.min(total, total - Math.max(0, v.wall_count)));
  const back = Math.min(taken, backTaken(v));
  const front = taken - back;
  const counts = sideLen.map((len) => new Array<number>(len).fill(0));
  let frontAt: { side: number; pos: number } | null = null;
  let backAt: { side: number; pos: number } | null = null;
  for (let o = 0; o < n; o++) {
    const fromFront = Math.max(0, Math.min(2, front - 2 * o));
    const fromBack = Math.max(0, Math.min(2, back - 2 * (n - 1 - o)));
    const left = Math.max(0, 2 - fromFront - fromBack);
    const at = ring[(start + o) % n];
    counts[at.side][at.pos] = left;
    if (left > 0 && !frontAt) frontAt = { side: at.side, pos: at.pos };
  }
  for (let o = n - 1; o >= 0; o--) {
    const at = ring[(start + o) % n];
    if (counts[at.side][at.pos] > 0) {
      backAt = { side: at.side, pos: at.pos };
      break;
    }
  }
  const brk = ring[start] ?? { side: 0, pos: 0 };
  return {
    dice,
    total,
    side_len: sideLen,
    counts,
    break_side: brk.side,
    break_pos: brk.pos,
    front_taken: front,
    back_taken: back,
    front: frontAt,
    back: backAt,
  };
}

/** Tiles standing in the wall (equals the view's `wall_count` unless the view is inconsistent). */
export function wallStanding(w: MahjongWall): number {
  return w.counts.reduce((a, side) => a + side.reduce((b, c) => b + c, 0), 0);
}

// ------------------------------------------------------------------ the rivers

export const RIVER_ROW = 6;

export interface RiverSlot {
  tile: Tile;
  /** Index into the seat's `discards`. */
  index: number;
  row: number;
  col: number;
}

/** A river in rows of 6, oldest first; a claimed discard has gone into the claimer's meld, so it is left out. */
export function riverSlots(discards: readonly Tile[], taken: readonly number[], perRow: number = RIVER_ROW): RiverSlot[] {
  const out: RiverSlot[] = [];
  let k = 0;
  discards.forEach((tile, index) => {
    if (taken.includes(index)) return;
    out.push({ tile, index, row: Math.floor(k / perRow), col: k % perRow });
    k++;
  });
  return out;
}

// ------------------------------------------------------------------ what just happened

export type MahjongTableEventType = 'deal' | 'draw' | 'discard' | 'chow' | 'pung' | 'kong' | 'flower' | 'ready' | 'win' | 'draw_game';

export interface MahjongTableEvent {
  type: MahjongTableEventType;
  seat: number;
  /** The public tile (a discard, the claimed tile, an added kong's tile, a flower, the winning tile); null for a draw or a hidden kong. */
  tile: Tile | null;
  /** The seat a claimed tile / the winning discard came from (-1 = none / self-drawn). */
  from: number;
  /** A discard: its index in the river. A meld: its index in the seat's melds. Otherwise -1. */
  index: number;
  /** A draw from the back of the wall (a kong's or a flower's replacement). */
  back: boolean;
  /** A hidden kong (暗杠). */
  concealed: boolean;
  /** A kong made by adding a tile to a pung (加杠). */
  added: boolean;
  /** A discard that declared 听. */
  ready: boolean;
  /** A win: self-drawn (自摸). */
  self_draw: boolean;
}

function ev(type: MahjongTableEventType, seat: number, extra: Partial<MahjongTableEvent> = {}): MahjongTableEvent {
  return { type, seat, tile: null, from: -1, index: -1, back: false, concealed: false, added: false, ready: false, self_draw: false, ...extra };
}

/** Tiles in `next` and not in `prev` (multisets), in `next`'s order. */
function added(prev: readonly Tile[], next: readonly Tile[]): Tile[] {
  const left = prev.slice();
  const out: Tile[] = [];
  for (const t of next) {
    const i = left.indexOf(t);
    if (i >= 0) left.splice(i, 1);
    else out.push(t);
  }
  return out;
}

type EventView = Pick<MahjongView, 'id' | 'hand_no' | 'v' | 'dealer' | 'wall_count' | 'phase' | 'seat' | 'last' | 'wins' | 'result'>;

/**
 * What happened between two views of the same table, in the order it happened: discards, then claims (melds),
 * flowers, a draw, a 听, wins, a drawn game. A new game or hand is one `deal`. Public parts only.
 */
export function tableEvents(prev: EventView | null, next: EventView): MahjongTableEvent[] {
  if (!prev || prev.id !== next.id || prev.hand_no !== next.hand_no) return [ev('deal', next.dealer)];
  if (next.v <= prev.v) return [];
  const out: MahjongTableEvent[] = [];
  const n = Math.min(prev.seat.length, next.seat.length);
  for (let s = 0; s < n; s++) {
    const p = prev.seat[s];
    const q = next.seat[s];
    for (let i = p.discards.length; i < q.discards.length; i++) {
      const declared = q.ready && !p.ready && i === q.discards.length - 1;
      out.push(ev('discard', s, { tile: q.discards[i], index: i, ready: declared }));
    }
  }
  const melded = new Set<number>();
  for (let s = 0; s < n; s++) {
    const p = prev.seat[s];
    const q = next.seat[s];
    q.melds.forEach((m, i) => {
      const was = p.melds[i];
      if (!was) {
        melded.add(s);
        out.push(ev(m.type, s, { tile: m.concealed ? null : m.claimed, from: m.from, index: i, concealed: m.concealed }));
      } else if (was.type === 'pung' && m.type === 'kong') {
        melded.add(s);
        out.push(ev('kong', s, { tile: m.tiles[0] ?? null, from: m.from, index: i, added: true }));
      }
    });
  }
  const flowered = new Set<number>();
  for (let s = 0; s < n; s++) {
    for (const f of added(prev.seat[s].flowers, next.seat[s].flowers)) {
      flowered.add(s);
      out.push(ev('flower', s, { tile: f }));
    }
  }
  const l = next.last;
  if (l && l.type === 'draw' && next.wall_count < prev.wall_count) {
    out.push(ev('draw', l.seat, { back: melded.has(l.seat) || flowered.has(l.seat) }));
  }
  for (let s = 0; s < n; s++) {
    const declaredWithDiscard = out.some((e) => e.type === 'discard' && e.seat === s && e.ready);
    if (next.seat[s].ready && !prev.seat[s].ready && !declaredWithDiscard) out.push(ev('ready', s));
  }
  for (let i = prev.wins.length; i < next.wins.length; i++) {
    const w = next.wins[i];
    out.push(ev('win', w.seat, { tile: w.tile, from: w.self_draw ? -1 : w.from, self_draw: w.self_draw }));
  }
  if (next.phase === 'over' && prev.phase !== 'over' && next.result && next.result.outcome === 'draw') out.push(ev('draw_game', next.last?.seat ?? next.dealer));
  return out;
}
