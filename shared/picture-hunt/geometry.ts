/**
 * Hit-testing and label placement for a hunt's regions (normalised 0..1
 * coordinates). Pure; the Lab app's port is parity-tested against this file.
 */
import type { HuntRegion } from './types';

/** Ray-casting point-in-polygon. */
export function pointInPolygon(x: number, y: number, polygon: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function regionContains(region: HuntRegion, x: number, y: number): boolean {
  const { box } = region;
  if (x < box.x || y < box.y || x > box.x + box.w || y > box.y + box.h) return false;
  return region.polygon && region.polygon.length >= 3 ? pointInPolygon(x, y, region.polygon) : true;
}

/** How much of the picture a region takes: its outline's area, or its box's. */
export function regionArea(region: HuntRegion): number {
  const p = region.polygon;
  if (!p || p.length < 3) return region.box.w * region.box.h;
  let sum = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) sum += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return Math.abs(sum) / 2;
}

/** Squared distance from a point to the segment a–b. */
function segmentDistance2(x: number, y: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len > 0 ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / len)) : 0;
  const ex = a[0] + t * dx - x;
  const ey = a[1] + t * dy - y;
  return ex * ex + ey * ey;
}

/** Squared distance from a point to a region's edge (its outline's, or its box's), whichever side it is on. */
export function edgeDistance2(region: HuntRegion, x: number, y: number): number {
  const { x: l, y: t, w, h } = region.box;
  const p: Array<[number, number]> = region.polygon && region.polygon.length >= 3 ? region.polygon : [[l, t], [l + w, t], [l + w, t + h], [l, t + h]];
  let best = Infinity;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) best = Math.min(best, segmentDistance2(x, y, p[j], p[i]));
  return best;
}

/** A thing this many times smaller than the one under the finger is taken when the finger only just missed it. */
const MUCH_SMALLER = 8;

/**
 * The object under a tap: the smallest region containing the point wins (a cup
 * on a table is the cup). Things are thin and fingers are not, so a near miss
 * (within `slop` of the outline) of something much smaller than what is there
 * is that: the sky behind a rope never takes the rope's taps. When nothing is
 * under the point, whatever box is within `slop` counts.
 */
export function objectAt<T extends { regions: HuntRegion[] }>(objects: readonly T[], x: number, y: number, slop = 0.02): T | null {
  let best: { obj: T; area: number } | null = null;
  for (const obj of objects) {
    for (const region of obj.regions) {
      if (!regionContains(region, x, y)) continue;
      const area = regionArea(region);
      if (!best || area < best.area) best = { obj, area };
    }
  }
  if (best) {
    let missed: { obj: T; d: number } | null = null;
    for (const obj of objects) {
      for (const region of obj.regions) {
        if (regionArea(region) * MUCH_SMALLER > best.area) continue;
        const d = edgeDistance2(region, x, y);
        if (d <= slop * slop && (!missed || d < missed.d)) missed = { obj, d };
      }
    }
    return missed?.obj ?? best.obj;
  }
  let near: { obj: T; d: number } | null = null;
  for (const obj of objects) {
    for (const { box } of obj.regions) {
      const dx = Math.max(box.x - x, 0, x - (box.x + box.w));
      const dy = Math.max(box.y - y, 0, y - (box.y + box.h));
      const d = Math.hypot(dx, dy);
      if (d <= slop && (!near || d < near.d)) near = { obj, d };
    }
  }
  return near?.obj ?? null;
}

/** Big things first, so what is drawn later (the small ones) lies on top. */
export function backToFront<T extends { regions: HuntRegion[] }>(objects: readonly T[]): T[] {
  const area = objects.map((o) => Math.max(...o.regions.map(regionArea)));
  return objects.map((o, i) => ({ o, i })).sort((a, b) => area[b.i] - area[a.i] || a.i - b.i).map(({ o }) => o);
}

/** Drawn as an outline only: a colour over this much of the picture would hide what is on it. */
export function isBig(region: HuntRegion): boolean {
  return regionArea(region) > 0.12;
}
