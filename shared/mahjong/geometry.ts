/**
 * 🀄 Where every tile lies on the drawn table (docs/MAHJONG.md "The table"), in a 1000 × 1000 square seen from
 * above with the viewer at the bottom. Both apps draw exactly these rectangles (web SVG `MahjongFelt`, Lab Canvas
 * `MahjongFelt.kt`, a straight port) and animate between them (`anchors`). Built only from the view (table.ts), so
 * it shows nothing the view does not.
 *
 * Each side is laid out as if it were the bottom one, then turned round the centre: right −90°, across 180°,
 * left 90°. From the edge in: a player's hand (standing backs; face up once the hand is over) with the melds at
 * their right, the flowers, the wall (two high), then the river in rows of 6 facing the middle, where the dice lie.
 */
import { riverSlots, mahjongWall, relativeSide, seatSide, seatAtSide, type MahjongWall } from './table';
import type { Tile } from './tiles';
import type { MahjongView } from './view';

export const TABLE_SIZE = 1000;
const C = TABLE_SIZE / 2;
/** The rotation of a relative side (0 bottom, 1 right, 2 across, 3 left), degrees clockwise on screen. */
export const SIDE_ANGLE = [0, -90, 180, 90];

export type TableTileKind = 'wall' | 'river' | 'hand' | 'meld' | 'flower' | 'bao';

export interface TableTile {
  key: string;
  kind: TableTileKind;
  /** The tile's face, or null for a back. */
  tile: Tile | null;
  /** Centre, in table units. */
  x: number;
  y: number;
  /** Size before turning. */
  w: number;
  h: number;
  /** Degrees (screen, clockwise). A face on the far side is turned upright so it reads. */
  rot: number;
  /** -1 = none; the seat it belongs to. */
  seat: number;
  /** Wall stacks: 0 the lower tile, 1 the upper. Standing hand tiles: 1. */
  layer: number;
  /** A hand tile standing on its side (a back seen from above). */
  standing: boolean;
  /** The newest discard. */
  highlight: boolean;
}

export interface Pt {
  x: number;
  y: number;
}

export interface TableLabel {
  seat: number;
  /** Relative side (0 me). */
  side: number;
  /** The seat-wind disc in the middle. */
  disc: Pt;
}

export interface TableGeometry {
  wall: MahjongWall;
  tiles: TableTile[];
  labels: TableLabel[];
  dice: { x: number; y: number; size: number; values: [number, number] };
  /** Points tiles fly between (animations): the live end and the back of the wall, each seat's hand. */
  anchors: { front: Pt | null; back: Pt | null; hand: Pt[] };
}

function turn(x: number, y: number, deg: number): Pt {
  const r = (deg * Math.PI) / 180;
  const dx = x - C;
  const dy = y - C;
  const c = Math.round(Math.cos(r));
  const s = Math.round(Math.sin(r));
  return { x: C + dx * c - dy * s, y: C + dx * s + dy * c };
}

export interface GeometryOptions {
  /** The seat at the bottom (my active hand). */
  viewer: number;
  /** Lay the viewer's own concealed hand on the table too (false: it is in the rack under the table). */
  showViewerHand?: boolean;
}

/** The newest discard on the table: highlighted. */
function newestDiscard(v: MahjongView): { seat: number; index: number } | null {
  const l = v.last;
  if (!l || (l.type !== 'discard' && l.type !== 'ready')) return null;
  const d = v.seat[l.seat]?.discards ?? [];
  return d.length ? { seat: l.seat, index: d.length - 1 } : null;
}

export function tableGeometry(v: MahjongView, opts: GeometryOptions): TableGeometry {
  const viewer = opts.viewer;
  const w = mahjongWall(v);
  const tiles: TableTile[] = [];
  const maxLen = Math.max(...w.side_len, 1);
  const tw = Math.min(44, 620 / maxLen);
  const tl = tw * 1.3;
  const half = Math.max((maxLen * tw) / 2 + 6, 300);
  const rim = 18;
  const over = v.phase === 'over';
  const newest = newestDiscard(v);
  const push = (t: Omit<TableTile, 'x' | 'y' | 'rot'>, bx: number, by: number, side: number, upright = false) => {
    const p = turn(bx, by, SIDE_ANGLE[side]);
    const rot = upright && side === 2 ? 0 : SIDE_ANGLE[side];
    tiles.push({ ...t, x: p.x, y: p.y, rot });
  };

  // The wall, side by side (absolute → as I see it).
  const wallPt = (absSide: number, pos: number): Pt => {
    const side = relativeSide(absSide, viewer, v.seats);
    const len = w.side_len[absSide];
    return turn(C + (len * tw) / 2 - (pos + 0.5) * tw, C + half + tl / 2, SIDE_ANGLE[side]);
  };
  for (let abs = 0; abs < 4; abs++) {
    const side = relativeSide(abs, viewer, v.seats);
    const len = w.side_len[abs];
    for (let pos = 0; pos < len; pos++) {
      const n = w.counts[abs][pos];
      for (let layer = 0; layer < n; layer++) {
        push({ key: `w-${abs}-${pos}-${layer}`, kind: 'wall', tile: null, w: tw, h: tl, seat: -1, layer, standing: false, highlight: false }, C + (len * tw) / 2 - (pos + 0.5) * tw, C + half + tl / 2, side);
      }
    }
  }

  // The 宝, set aside beside the back of the wall (face up only to a ready seat of mine).
  if (v.bao_set && w.back) {
    const p = wallPt(w.back.side, w.back.pos);
    const toward = { x: C + (p.x - C) * 0.84, y: C + (p.y - C) * 0.84 };
    tiles.push({ key: 'bao', kind: 'bao', tile: v.bao, x: toward.x, y: toward.y, w: tw, h: tl, rot: 0, seat: -1, layer: 1, standing: false, highlight: false });
  }

  // Rivers: rows of 6 facing the middle.
  const two = v.seats === 2;
  const dwBase = two ? 50 : 31;
  const rc = two ? 62 : 3 * dwBase + 12;
  const avail = half - rc - 8;
  const labels: TableLabel[] = [];
  const handAnchor: Pt[] = [];
  for (let seat = 0; seat < v.seats; seat++) {
    const s = v.seat[seat];
    const side = relativeSide(seatSide(v.seats, seat), viewer, v.seats);
    const slots = riverSlots(s.discards, s.taken);
    const rows = Math.max(1, Math.ceil(slots.length / 6));
    const dh = Math.min(dwBase * (4 / 3), avail / rows);
    const dw = dh * 0.75;
    for (const sl of slots) {
      push(
        { key: `r-${seat}-${sl.index}`, kind: 'river', tile: sl.tile, w: dw, h: dh, seat, layer: 0, standing: false, highlight: !!newest && newest.seat === seat && newest.index === sl.index },
        C - 3 * dw + (sl.col + 0.5) * dw, C + rc + (sl.row + 0.5) * dh, side, true,
      );
    }
    labels.push({ seat, side, disc: turn(C, C + rc - (two ? 24 : 26), SIDE_ANGLE[side]) });

    // The edge: hand (+ the drawn tile apart), then the melds at the player's right; flowers nearer the wall.
    const mine = v.me.includes(seat);
    const hidden = seat === viewer && !over && !opts.showViewerHand;
    const handTiles: (Tile | null)[] = over && v.result ? v.result.hands[seat] ?? [] : s.hand ?? new Array<Tile | null>(s.hand_count).fill(null);
    const faceUp = over || (mine && !!s.hand);
    const hw = faceUp ? 38 : 40;
    const hh = faceUp ? 50 : 32;
    const mw = 34;
    const mh = 45;
    const meldW = (m: { tiles: Tile[]; type: string; from: number }) => {
      const k = m.type === 'kong' ? 4 : 3;
      return (k - (m.from >= 0 ? 1 : 0)) * mw + (m.from >= 0 ? mh : 0);
    };
    const drawnGap = !hidden && !over && handTiles.length % 3 === 2 ? 10 : 0;
    const handW = hidden ? 0 : handTiles.length * hw + drawnGap;
    const meldsW = s.melds.reduce((a, m) => a + meldW(m) + 10, 0);
    const total = handW + (handW && meldsW ? 16 : 0) + meldsW;
    const room = TABLE_SIZE - 2 * rim - 120;
    const k = total > room ? room / total : 1;
    let x = hidden ? C + (TABLE_SIZE / 2 - rim - 60) - meldsW * k : C - (total * k) / 2;
    const rowY = TABLE_SIZE - rim - (Math.max(hh, mh) * k) / 2 - 4;
    handAnchor[seat] = turn(seat === viewer && hidden ? C : C - (total * k) / 2 + (handW * k) / 2, hidden ? TABLE_SIZE + 30 : rowY, SIDE_ANGLE[side]);
    if (!hidden) {
      handTiles.forEach((t, i) => {
        if (drawnGap && i === handTiles.length - 1) x += drawnGap * k;
        push(
          { key: `h-${seat}-${i}`, kind: 'hand', tile: faceUp ? t : null, w: hw * k, h: hh * k, seat, layer: 1, standing: !faceUp, highlight: false },
          x + (hw * k) / 2, rowY, side, true,
        );
        x += hw * k;
      });
      if (meldsW) x += 16 * k;
    }
    s.melds.forEach((m, mi) => {
      const kong = m.type === 'kong';
      const n = kong ? 4 : 3;
      // The claimed tile lies sideways, on the side it came from: 上家 (left) first, 对家 in the middle, 下家 last.
      let sidewaysAt = -1;
      if (m.from >= 0) {
        const fromRel = (relativeSide(seatSide(v.seats, m.from), seat, v.seats));
        sidewaysAt = fromRel === 3 ? 0 : fromRel === 2 ? 1 : n - 1;
      }
      const shown: (Tile | null)[] = m.tiles.length ? m.tiles.slice() : new Array<Tile | null>(4).fill(null);
      if (m.from >= 0 && m.claimed) {
        const ci = shown.indexOf(m.claimed);
        if (ci >= 0) shown.splice(ci, 1);
        shown.splice(sidewaysAt, 0, m.claimed);
      }
      for (let j = 0; j < n; j++) {
        const sideways = j === sidewaysAt;
        const tw2 = (sideways ? mh : mw) * k;
        const th2 = (sideways ? mw : mh) * k;
        const down = m.concealed && (j === 0 || j === 3);
        const t = down ? null : shown[j] ?? null;
        const p = turn(x + tw2 / 2, rowY + (sideways ? ((mh - mw) * k) / 2 : 0), SIDE_ANGLE[side]);
        const upright = side === 2;
        tiles.push({
          key: `m-${seat}-${mi}-${sideways ? 'c' : j}`,
          kind: 'meld', tile: t, x: p.x, y: p.y, w: sideways ? th2 : tw2, h: sideways ? tw2 : th2,
          rot: (upright ? 0 : SIDE_ANGLE[side]) + (sideways ? -90 : 0), seat, layer: 0, standing: false, highlight: false,
        });
        x += tw2;
      }
      x += 10 * k;
    });
    // Flowers: a little row between the hand and the wall, at the player's right.
    const fw = 26;
    const fh = 34;
    s.flowers.forEach((f, i) => {
      push(
        { key: `f-${seat}-${i}`, kind: 'flower', tile: f, w: fw, h: fh, seat, layer: 0, standing: false, highlight: false },
        C + (maxLen * tw) / 2 - (s.flowers.length - i - 0.5) * (fw + 2), C + half + tl + fh / 2 + 8, side, true,
      );
    });
  }

  const front = w.front ? wallPt(w.front.side, w.front.pos) : null;
  const back = w.back ? wallPt(w.back.side, w.back.pos) : null;
  return {
    wall: w,
    tiles,
    labels,
    dice: { x: C, y: C, size: two ? 30 : 34, values: w.dice },
    anchors: { front, back, hand: handAnchor },
  };
}

/** The seat sitting at relative side `side` for this viewer, or -1. */
export function seatAtRelative(v: Pick<MahjongView, 'seats'>, viewer: number, side: number): number {
  for (let abs = 0; abs < 4; abs++) if (relativeSide(abs, viewer, v.seats) === side) return seatAtSide(v.seats, abs);
  return -1;
}
