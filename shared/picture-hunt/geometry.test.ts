import { describe, expect, it } from 'vitest';
import type { HuntObject } from './types';
import { backToFront, edgeDistance2, isBig, objectAt, pointInPolygon, regionArea, regionContains } from './geometry';
import { placeLabels } from './labels';

const table: HuntObject = { id: 'table', hanzi: '桌子', pinyin: 'zhuōzi', english: 'table', alternatives: [], regions: [{ box: { x: 0.1, y: 0.4, w: 0.8, h: 0.5 } }] };
const cup: HuntObject = {
  id: 'cup', hanzi: '杯子', pinyin: 'bēizi', english: 'cup', alternatives: [],
  regions: [{ box: { x: 0.4, y: 0.3, w: 0.2, h: 0.2 }, polygon: [[0.4, 0.3], [0.6, 0.3], [0.5, 0.5]] }],
};

describe('picture hunt geometry', () => {
  it('tests points in a polygon', () => {
    expect(pointInPolygon(0.5, 0.35, cup.regions[0].polygon!)).toBe(true);
    expect(pointInPolygon(0.42, 0.48, cup.regions[0].polygon!)).toBe(false);
  });
  it('prefers the smallest region under the tap', () => {
    expect(objectAt([table, cup], 0.5, 0.42)?.id).toBe('cup');
    expect(objectAt([table, cup], 0.42, 0.48)?.id).toBe('table'); // inside the cup's box but outside its outline
    expect(objectAt([table, cup], 0.2, 0.2)).toBeNull();
    expect(objectAt([table, cup], 0.095, 0.6)?.id).toBe('table'); // just outside the edge
  });
  it('something huge never takes the taps meant for a small or thin thing on it', () => {
    const thing = (id: string, x: number, y: number, w: number, h: number, polygon?: Array<[number, number]>): HuntObject => ({ ...cup, id, regions: [{ box: { x, y, w, h }, ...(polygon ? { polygon } : {}) }] });
    const sky = thing('sky', 0, 0, 1, 0.6);
    // A rope across the whole picture: its box is as big as the sky, the rope itself is not.
    const rope = thing('rope', 0, 0, 1, 0.5, [[0, 0], [1, 0.49], [1, 0.5], [0, 0.01]]);
    const bird = thing('bird', 0.7, 0.1, 0.03, 0.02);
    const all = [sky, rope, bird];
    expect(objectAt(all, 0.5, 0.25)?.id).toBe('rope');
    expect(objectAt(all, 0.5, 0.265)?.id).toBe('rope'); // just missed it
    expect(objectAt(all, 0.74, 0.12)?.id).toBe('bird'); // just missed it
    expect(objectAt(all, 0.2, 0.5)?.id).toBe('sky');
    expect(objectAt([table, cup], 0.62, 0.42)?.id).toBe('table'); // a table isn't huge next to a big cup
    expect(regionArea(cup.regions[0])).toBeCloseTo(0.02);
    expect(isBig(sky.regions[0])).toBe(true);
    expect(isBig(rope.regions[0])).toBe(false);
    expect(backToFront([bird, rope, sky]).map((o) => o.id)).toEqual(['sky', 'rope', 'bird']);
  });
  it('labels never cover each other and stay in the picture', () => {
    const items = Array.from({ length: 24 }, (_, i) => ({ id: `o${i}`, regions: [{ box: { x: (i % 6) / 6, y: Math.floor(i / 6) / 4, w: 0.15, h: 0.2 } }], w: 60 + (i % 5) * 12, h: 20 }));
    const placed = placeLabels(items, 400, 300);
    const rect = (p: (typeof placed)[number], i: number) => ({ x0: p.x - items[i].w / 2, x1: p.x + items[i].w / 2, y0: p.y - 10, y1: p.y + 10 });
    placed.forEach((p, i) => {
      if (!p.full) return;
      const a = rect(p, i);
      expect(a.x0).toBeGreaterThanOrEqual(0);
      expect(a.x1).toBeLessThanOrEqual(400);
      placed.forEach((q, j) => {
        if (j <= i || !q.full) return;
        const b = rect(q, j);
        expect(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1).toBe(false);
      });
    });
    expect(placed.filter((p) => p.full).length).toBeGreaterThan(12);
  });
  it('a big thing’s name stays off what nobody has named yet', () => {
    const grass = { id: 'grass', regions: [{ box: { x: 0, y: 0.2, w: 1, h: 0.8 } }], w: 60, h: 20 };
    const bag = { box: { x: 0.35, y: 0.5, w: 0.3, h: 0.19 } };
    const [free] = placeLabels([grass], 400, 300);
    const [shy] = placeLabels([grass], 400, 300, 22, [bag]);
    expect(regionContains(bag, free.x / 400, free.y / 300)).toBe(true);
    expect(regionContains(bag, shy.x / 400, shy.y / 300)).toBe(false);
  });
  it('a rope’s name lies on the rope, not in the empty middle of its box', () => {
    const rope: { id: string; regions: HuntObject['regions']; w: number; h: number } = { id: 'rope', regions: [{ box: { x: 0, y: 0, w: 1, h: 0.5 }, polygon: [[0, 0], [1, 0.49], [1, 0.5], [0, 0.01]] }], w: 40, h: 20 };
    const [p] = placeLabels([rope], 400, 300);
    expect(edgeDistance2(rope.regions[0], p.x / 400, p.y / 300)).toBeLessThan(1e-6);
  });
  it('a big thing’s name goes on the thing itself, off the small things there', () => {
    // An L of sky: nothing at the middle of its box.
    const sky = { id: 'sky', regions: [{ box: { x: 0, y: 0, w: 1, h: 0.6 }, polygon: [[0, 0], [1, 0], [1, 0.2], [0.3, 0.2], [0.3, 0.6], [0, 0.6]] as Array<[number, number]> }], w: 40, h: 20 };
    const kite = { id: 'kite', regions: [{ box: { x: 0.05, y: 0.02, w: 0.2, h: 0.25 } }], w: 40, h: 20 };
    const [s, k] = placeLabels([sky, kite], 400, 300);
    expect(pointInPolygon(s.x / 400, s.y / 300, sky.regions[0].polygon)).toBe(true);
    expect(s.full && k.full).toBe(true);
    expect(s.x - 20 < 100 && s.x + 20 > 20 && s.y - 10 < 81 && s.y + 10 > 6).toBe(false);
  });
});
