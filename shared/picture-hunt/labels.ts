/**
 * Where each name goes on the picture when many are shown: near its thing, never over another name, and a big thing's
 * name (the sky's, the grass's) somewhere on it with room, not over the small things there. One that has no free place
 * gets a dot instead (the list beside the picture has the names). Used by the picture hunt and 🌍 Name It; the Lab app's
 * port is parity-tested against this file.
 */
import { edgeDistance2, regionArea, regionContains } from './geometry';
import type { HuntRegion } from './types';

export interface LabelInput {
  id: string;
  regions: HuntRegion[];
  /** The label's size in pixels. */
  w: number;
  h: number;
}

export interface PlacedLabel {
  id: string;
  /** The centre, in pixels. */
  x: number;
  y: number;
  /** false = only the dot fits here. */
  full: boolean;
}

interface Rect { x0: number; y0: number; x1: number; y1: number }
const hits = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** From this share of the picture on, a name goes on the thing itself instead of at its edge. */
const BIG = 0.06;
const GRID = 9;

/** Points on the region itself, the roomiest first (rounded, so equal ones keep their order everywhere). */
function pointsOn(region: HuntRegion): Array<[number, number]> {
  const { box } = region;
  const points: Array<{ at: [number, number]; room: number; i: number }> = [];
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      const x = box.x + (box.w * (col + 0.5)) / GRID;
      const y = box.y + (box.h * (row + 0.5)) / GRID;
      if (regionContains(region, x, y)) points.push({ at: [x, y], room: Math.floor(edgeDistance2(region, x, y) * 2000), i: row * GRID + col });
    }
  }
  return points.sort((a, b) => b.room - a.room || a.i - b.i).map((p) => p.at);
}

/** Along the outline, its longest lines first: a rope's or a path's own box is mostly not the rope. */
function pointsAlong(p: Array<[number, number]>): Array<[number, number]> {
  const lines = p.map((b, i) => {
    const a = p[(i + p.length - 1) % p.length];
    return { a, b, i, len: (b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]) };
  });
  lines.sort((x, y) => y.len - x.len || x.i - y.i);
  return lines.slice(0, 4).flatMap(({ a, b }) => [0.5, 0.25, 0.75].map((t): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]));
}

/** `others` = things without a name on the picture (not found yet): a big thing's name stays off those too. */
export function placeLabels(items: readonly LabelInput[], width: number, height: number, dot = 22, others: readonly HuntRegion[] = []): PlacedLabel[] {
  const taken: Rect[] = [];
  const at = (x: number, y: number, w: number, h: number): Rect => ({ x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 });
  const inside = (v: number, half: number, max: number) => Math.min(Math.max(v, half + 1), Math.max(half + 1, max - half - 1));
  // The small things first: they have the fewest places near them.
  const order = items.map((it, i) => ({ it, i, area: regionArea(it.regions[0]) })).sort((a, b) => a.area - b.area || a.i - b.i);
  // Where the smaller things are, for the names of the big ones to stay off: all of them, else at least the small ones.
  const pixels = ({ box: b }: HuntRegion): Rect => ({ x0: b.x * width, y0: b.y * height, x1: (b.x + b.w) * width, y1: (b.y + b.h) * height });
  const small: Rect[] = others.filter((r) => regionArea(r) <= BIG).map(pixels);
  const smaller = [...small];
  const out = new Map<string, PlacedLabel>();
  for (const { it, area } of order) {
    const b = it.regions[0].box;
    const big = area > BIG;
    const outline = it.regions[0].polygon;
    const loose = !!outline && outline.length >= 3 && area < 0.4 * b.w * b.h;
    const on = loose && !big ? pointsAlong(outline) : big || outline ? pointsOn(it.regions[0]) : [];
    const start = (big || loose) && on.length > 0;
    const cx = (start ? on[0][0] : b.x + b.w / 2) * width;
    const cy = (start ? on[0][1] : b.y + b.h / 2) * height;
    const top = b.y * height;
    const bottom = (b.y + b.h) * height;
    const spots: Array<[number, number]> = [];
    const addOn = () => { for (const [x, y] of on) spots.push([x * width, y * height]); };
    if (start) addOn();
    else {
      for (const dx of [0, -0.25, 0.25, -0.5, 0.5]) {
        for (const y of [top, cy, bottom, top - it.h * 0.7, bottom + it.h * 0.7]) spots.push([cx + dx * Math.max(b.w * width, it.w), y]);
        if (dx === 0) addOn();
      }
    }
    let placed: PlacedLabel | null = null;
    for (const avoid of big ? [smaller, small, []] : [[]]) {
      for (const [sx, sy] of spots) {
        const x = inside(sx, it.w / 2, width);
        const y = inside(sy, it.h / 2, height);
        const r = at(x, y, it.w + 2, it.h + 2);
        if (taken.some((t) => hits(t, r)) || avoid.some((t) => hits(t, r))) continue;
        taken.push(r);
        placed = { id: it.id, x, y, full: true };
        break;
      }
      if (placed) break;
    }
    if (!placed) {
      let x = inside(cx, dot / 2, width);
      let y = inside(cy, dot / 2, height);
      for (const [ox, oy] of [[0, 0], [0, -1], [1, 0], [-1, 0], [0, 1], [1, -1], [-1, 1], [1, 1], [-1, -1]]) {
        const tx = inside(cx + ox * dot, dot / 2, width);
        const ty = inside(cy + oy * dot, dot / 2, height);
        if (taken.some((t) => hits(t, at(tx, ty, dot, dot)))) continue;
        x = tx;
        y = ty;
        break;
      }
      taken.push(at(x, y, dot, dot));
      placed = { id: it.id, x, y, full: false };
    }
    smaller.push(...it.regions.map(pixels));
    if (!big) small.push(...it.regions.map(pixels));
    out.set(it.id, placed);
  }
  return items.map((it) => out.get(it.id)!);
}
