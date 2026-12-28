/**
 * 🌍 Name It — where each name goes on the picture when all of them are shown: near its thing, never over another
 * name. One that has no free place gets a numbered dot instead (the list beside the picture has the same numbers).
 */
import type { HuntRegion } from '../picture-hunt/types';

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

export function placeLabels(items: readonly LabelInput[], width: number, height: number, dot = 22): PlacedLabel[] {
  const taken: Rect[] = [];
  const at = (x: number, y: number, w: number, h: number): Rect => ({ x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 });
  const inside = (v: number, half: number, max: number) => Math.min(Math.max(v, half + 1), Math.max(half + 1, max - half - 1));
  // The small things first: they have the fewest places near them.
  const order = items.map((it, i) => ({ it, i, area: it.regions[0].box.w * it.regions[0].box.h })).sort((a, b) => a.area - b.area || a.i - b.i);
  const out = new Map<string, PlacedLabel>();
  for (const { it } of order) {
    const b = it.regions[0].box;
    const cx = (b.x + b.w / 2) * width;
    const cy = (b.y + b.h / 2) * height;
    const top = b.y * height;
    const bottom = (b.y + b.h) * height;
    const spots: Array<[number, number]> = [];
    for (const dx of [0, -0.25, 0.25, -0.5, 0.5]) {
      for (const y of [top, cy, bottom, top - it.h * 0.7, bottom + it.h * 0.7]) spots.push([cx + dx * Math.max(b.w * width, it.w), y]);
    }
    let placed: PlacedLabel | null = null;
    for (const [sx, sy] of spots) {
      const x = inside(sx, it.w / 2, width);
      const y = inside(sy, it.h / 2, height);
      const r = at(x, y, it.w + 2, it.h + 2);
      if (taken.some((t) => hits(t, r))) continue;
      taken.push(r);
      placed = { id: it.id, x, y, full: true };
      break;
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
    out.set(it.id, placed);
  }
  return items.map((it) => out.get(it.id)!);
}
