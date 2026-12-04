/**
 * 🧭 Directions: the city's features (stairs, a footbridge deck, a terrace, an underpass), its props
 * (lamps, stalls, gates, a pavilion…) and the big landmarks (钟楼 / 塔 / 电视塔 / 鼓楼 / 摩天轮 /
 * 国际大厦), written into the scene's merged geometry buckets (./scene.ts). Self-made low-poly
 * shapes; signs are plain words from the scene's sign atlas.
 */
import { CELL, TOWER_HEIGHT, propYaw, type FeatureDef, type PropDef, type TowerStyle } from '@shared/directions/world';
import { GeoBuilder, rgb, shadeRgb, type RGB, type V3 } from './builder';
import type { SignSpec } from './textures';
import type { FacadeStyle } from '@shared/directions/world';

export type Bucket = 'ground' | 'paving' | 'solid' | 'glow' | 'sign' | 'water' | 'lit' | 'pool';
export type Buckets = Record<Bucket, GeoBuilder> & { facade: Record<FacadeStyle, GeoBuilder> };
export type SignFn = (pts: [V3, V3, V3, V3], s: SignSpec) => void;
/** Where a light pool goes on the ground at night (x, z, radius, colour). */
export type PoolFn = (x: number, z: number, r: number, color: RGB, y?: number) => void;

export const C = {
  stone: rgb('#b8b0a3'),
  stoneDark: rgb('#8d877c'),
  metal: rgb('#4b5563'),
  dark: rgb('#1f2937'),
  glass: rgb('#9fbfd6'),
  door: rgb('#3b3026'),
  trunk: rgb('#6b4f35'),
  leaf: rgb('#3f8f3a'),
  leaf2: rgb('#4ea04a'),
  red: rgb('#b91c1c'),
  tile: rgb('#4b5563'),
  gold: rgb('#d4a017'),
  white: rgb('#f3f4f6'),
  lamp: rgb('#fff1c2'),
  warm: rgb('#ffd98a'),
};

// ------------------------------------------------------------------ features

export function buildFeature(g: Buckets, f: FeatureDef, all: FeatureDef[]): void {
  const [x0, z0, x1, z1] = f.rect.map((v) => v * CELL) as [number, number, number, number];
  if (f.kind === 'stairs') {
    const along = f.rise === 'n' || f.rise === 's' ? 'z' : 'x';
    const len = along === 'z' ? z1 - z0 : x1 - x0;
    const rise = f.to - f.from;
    const n = Math.max(4, Math.round(Math.abs(rise) / 0.28));
    const base = Math.min(f.from, f.to) - 0.2;
    for (let k = 0; k < n; k++) {
      const top = f.from + rise * ((k + 1) / n);
      const a = (k / n) * len;
      const b = ((k + 1) / n) * len;
      let sx0 = x0, sx1 = x1, sz0 = z0, sz1 = z1;
      if (f.rise === 'e') [sx0, sx1] = [x0 + a, x0 + b];
      if (f.rise === 'w') [sx0, sx1] = [x1 - b, x1 - a];
      if (f.rise === 's') [sz0, sz1] = [z0 + a, z0 + b];
      if (f.rise === 'n') [sz0, sz1] = [z1 - b, z1 - a];
      g.solid.box(sx0, base, sz0, sx1, Math.max(base + 0.05, top), sz1, k % 2 ? C.stone : shadeRgb(C.stone, 0.93), { skip: { bottom: true } });
      // a dark nosing on every step
      g.solid.box(along === 'z' ? x0 : sx0, Math.max(base + 0.05, top) - 0.04, along === 'z' ? sz0 : z0, along === 'z' ? x1 : sx1, Math.max(base + 0.05, top) + 0.005, along === 'z' ? sz1 : z1, shadeRgb(C.stone, 0.75), { skip: { bottom: true } });
    }
    const down = Math.max(f.from, f.to) <= 0.01;
    const sides: [V3, V3][] = along === 'z' ? [[[x0, 0, z0], [x0, 0, z1]], [[x1, 0, z0], [x1, 0, z1]]] : [[[x0, 0, z0], [x1, 0, z0]], [[x0, 0, z1], [x1, 0, z1]]];
    for (const [p, q] of sides) {
      if (down) {
        const t = 0.25;
        if (along === 'z') {
          const xx = p[0] === x0 ? x0 - t : x1;
          g.solid.box(xx, Math.min(f.from, f.to) - 0.2, z0, xx + t, 1.0, z1, C.stoneDark);
        } else {
          const zz = p[2] === z0 ? z0 - t : z1;
          g.solid.box(x0, Math.min(f.from, f.to) - 0.2, zz, x1, 1.0, zz + t, C.stoneDark);
        }
      } else {
        const hAt = (pt: V3) => {
          const t = along === 'z' ? (f.rise === 's' ? (pt[2] - z0) / (z1 - z0) : (z1 - pt[2]) / (z1 - z0)) : f.rise === 'e' ? (pt[0] - x0) / (x1 - x0) : (x1 - pt[0]) / (x1 - x0);
          return f.from + rise * t;
        };
        const hp = hAt(p);
        const hq = hAt(q);
        g.solid.quad([p[0], hp, p[2]], [q[0], hq, q[2]], [q[0], hq + 1.0, q[2]], [p[0], hp + 1.0, p[2]], C.glass);
        g.solid.box(Math.min(p[0], q[0]) - 0.04, Math.min(hp, hq) + 1.0, Math.min(p[2], q[2]) - 0.04, Math.max(p[0], q[0]) + 0.04, Math.min(hp, hq) + 1.0 + 0.06, Math.max(p[2], q[2]) + 0.04, C.metal);
      }
    }
    return;
  }
  if (f.kind === 'deck') {
    g.solid.box(x0, f.h - 0.6, z0, x1, f.h, z1, rgb('#9ca3af'), { topColor: rgb('#b9b3a7') });
    const longZ = z1 - z0 >= x1 - x0;
    const t = 0.12;
    if (longZ) {
      g.solid.box(x0, f.h, z0, x0 + t, f.h + 1.1, z1, C.glass);
      g.solid.box(x1 - t, f.h, z0, x1, f.h + 1.1, z1, C.glass);
      g.solid.box(x0 - 0.05, f.h + 1.1, z0, x0 + t + 0.05, f.h + 1.18, z1, C.metal);
      g.solid.box(x1 - t - 0.05, f.h + 1.1, z0, x1 + 0.05, f.h + 1.18, z1, C.metal);
      g.glow.box(x0 - 0.02, f.h - 0.55, z0, x0, f.h - 0.15, z1, rgb('#1d4ed8'));
      g.glow.box(x1, f.h - 0.55, z0, x1 + 0.02, f.h - 0.15, z1, rgb('#1d4ed8'));
      // piers under the deck
      for (const z of [z0 + 1, z1 - 1]) g.solid.box((x0 + x1) / 2 - 0.35, 0, z - 0.35, (x0 + x1) / 2 + 0.35, f.h - 0.6, z + 0.35, rgb('#9ca3af'));
    } else {
      g.solid.box(x0, f.h, z0, x1, f.h + 1.1, z0 + t, C.glass);
      g.solid.box(x0, f.h, z1 - t, x1, f.h + 1.1, z1, C.glass);
    }
    return;
  }
  if (f.kind === 'platform') {
    const col = rgb(f.color);
    g.solid.box(x0, -0.2, z0, x1, f.h, z1, col, { topColor: rgb('#d6cfc0'), skip: { bottom: true } });
    const stairsAt = (px: number, pz: number) => all.some((s) => s.kind === 'stairs' && px >= s.rect[0] * CELL && px <= s.rect[2] * CELL && pz >= s.rect[1] * CELL && pz <= s.rect[3] * CELL);
    const t = 0.25;
    for (let x = x0; x < x1; x += CELL) {
      if (!stairsAt(x + CELL / 2, z0 - 1)) g.solid.box(x, f.h, z0, x + CELL, f.h + 0.8, z0 + t, C.stoneDark);
      if (!stairsAt(x + CELL / 2, z1 + 1)) g.solid.box(x, f.h, z1 - t, x + CELL, f.h + 0.8, z1, C.stoneDark);
    }
    for (let z = z0; z < z1; z += CELL) {
      if (!stairsAt(x0 - 1, z + CELL / 2)) g.solid.box(x0, f.h, z, x0 + t, f.h + 0.8, z + CELL, C.stoneDark);
      if (!stairsAt(x1 + 1, z + CELL / 2)) g.solid.box(x1 - t, f.h, z, x1, f.h + 0.8, z + CELL, C.stoneDark);
    }
    return;
  }
  // tunnel
  const d = f.depth;
  g.paving.floor(x0, z0, x1, z1, d, rgb('#cfcac0'), 2);
  g.solid.quad([x0, -0.45, z0], [x1, -0.45, z0], [x1, -0.45, z1], [x0, -0.45, z1], rgb('#e5e7eb'));
  const longZ = z1 - z0 >= x1 - x0;
  const t = 0.3;
  const tile = rgb('#e7e2d6');
  const stripe = rgb('#1d4ed8');
  if (longZ) {
    g.solid.box(x0 - t, d - 0.2, z0, x0, 0, z1, tile);
    g.solid.box(x1, d - 0.2, z0, x1 + t, 0, z1, tile);
    g.solid.box(x0 - 0.01, d + 1.2, z0, x0 + 0.02, d + 1.45, z1, stripe);
    g.solid.box(x1 - 0.02, d + 1.2, z0, x1 + 0.01, d + 1.45, z1, stripe);
    for (let z = z0 + 1.5; z < z1; z += 3) g.glow.box((x0 + x1) / 2 - 0.6, -0.5, z - 0.12, (x0 + x1) / 2 + 0.6, -0.46, z + 0.12, rgb('#fffbe6'));
  } else {
    g.solid.box(x0, d - 0.2, z0 - t, x1, 0, z0, tile);
    g.solid.box(x0, d - 0.2, z1, x1, 0, z1 + t, tile);
    for (let x = x0 + 1.5; x < x1; x += 3) g.glow.box(x - 0.12, -0.5, (z0 + z1) / 2 - 0.6, x + 0.12, -0.46, (z0 + z1) / 2 + 0.6, rgb('#fffbe6'));
  }
  const ends: { side: 'n' | 's' | 'e' | 'w'; open: boolean }[] = (longZ ? (['n', 's'] as const) : (['w', 'e'] as const)).map((side) => {
    const probe: [number, number] = side === 'n' ? [(x0 + x1) / 2, z0 - 0.5] : side === 's' ? [(x0 + x1) / 2, z1 + 0.5] : side === 'w' ? [x0 - 0.5, (z0 + z1) / 2] : [x1 + 0.5, (z0 + z1) / 2];
    const open = all.some((s) => s.kind === 'stairs' && probe[0] >= s.rect[0] * CELL && probe[0] <= s.rect[2] * CELL && probe[1] >= s.rect[1] * CELL && probe[1] <= s.rect[3] * CELL);
    return { side, open };
  });
  for (const e of ends) {
    const y0 = e.open ? -0.45 : d - 0.2;
    if (e.side === 'n') g.solid.box(x0, y0, z0 - t, x1, 0, z0, tile);
    if (e.side === 's') g.solid.box(x0, y0, z1, x1, 0, z1 + t, tile);
    if (e.side === 'w') g.solid.box(x0 - t, y0, z0, x0, 0, z1, tile);
    if (e.side === 'e') g.solid.box(x1, y0, z0, x1 + t, 0, z1, tile);
  }
}

// ------------------------------------------------------------------ props

/** A sign's corners in world space: centred `cx` across, `out` in front of the prop's local origin (front = +z). */
export function signPanel(x: number, z: number, yaw: number, cx: number, y0: number, out: number, halfW: number, y1: number): [V3, V3, V3, V3] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const t = (lx: number, ly: number, lz: number): V3 => [lx * c + lz * s + x, ly, -lx * s + lz * c + z];
  return [t(cx - halfW, y0, out), t(cx + halfW, y0, out), t(cx + halfW, y1, out), t(cx - halfW, y1, out)];
}

/** A lamp head (glow) + its night pool. Local frame. */
function lampHead(g: Buckets, lx: number, ly: number, lz: number): void {
  g.glow.cbox(lx, ly, lz, 0.22, 0.14, 0.22, C.lamp);
}

export function buildProp(g: Buckets, p: PropDef, sign: SignFn, pool: PoolFn): void {
  const x = p.at[0] * CELL;
  const z = p.at[1] * CELL;
  const yaw = propYaw(p.face);
  const s = g.solid;
  const glow = g.glow;
  const color = rgb(p.color ?? '#dc2626');
  // Every builder in the prop's frame (never call `sign` / `pool` in here: they take world points).
  const local = (fn: () => void, extraYaw = 0, y = 0) => inFrame(allBuilders(g), x, y, z, yaw + extraYaw, fn);
  const toWorld = (lx: number, lz: number): [number, number] => [lx * Math.cos(yaw) + lz * Math.sin(yaw) + x, -lx * Math.sin(yaw) + lz * Math.cos(yaw) + z];
  switch (p.kind) {
    case 'tree':
      local(() => tree(s, 0, 0, 1));
      return;
    case 'bigtree':
      local(() => {
        s.prism(0, 0, 0, 3.6, 0.5, 7, C.trunk, 0.4);
        s.cbox(0.6, 2.8, 0, 1.2, 0.25, 0.25, C.trunk);
        s.ball(0, 5.2, 0, 3.4, 2.2, 3.4, C.leaf);
        s.ball(1.6, 6.2, 0.8, 2.2, 1.8, 2.2, C.leaf2);
        s.ball(-1.4, 6.6, -0.8, 2.0, 1.6, 2.0, rgb('#3a7f33'));
        s.prism(0, 0, 0, 0.45, 1.6, 8, C.stone, 1.6);
        // a red ribbon round the trunk
        s.prism(0, 0, 1.6, 1.8, 0.53, 7, C.red);
      });
      return;
    case 'bench':
      local(() => {
        s.cbox(0, 0.42, 0, 0.8, 0.08, 0.22, rgb('#92400e'));
        s.cbox(0, 0.5, -0.2, 0.8, 0.45, 0.04, rgb('#92400e'));
        s.cbox(-0.7, 0, 0, 0.05, 0.42, 0.2, C.metal);
        s.cbox(0.7, 0, 0, 0.05, 0.42, 0.2, C.metal);
      });
      return;
    case 'lamp':
      local(() => {
        s.prism(0, 0, 0, 5, 0.08, 6, C.metal);
        s.cbox(0, 4.9, 0.4, 0.06, 0.06, 0.45, C.metal);
        lampHead(g, 0, 4.6, 0.8);
      });
      pool(...toWorld(0, 0.8), 5, rgb('#ffcf7a'));
      return;
    case 'traffic_light':
      local(() => {
        s.prism(0, 0, 0, 3.2, 0.1, 6, C.metal);
        s.cbox(0, 3.0, 0, 0.22, 1.1, 0.22, C.dark);
        const lamps: [string, string][] = [['#ff3b30', '#3a1a18'], ['#4a3b10', '#4a3b10'], ['#1d3a25', '#22c55e']];
        lamps.forEach(([zc, xc], i) => {
          const y = 3.85 - i * 0.33;
          glow.cbox(0, y - 0.12, 0.23, 0.12, 0.24, 0.02, rgb(zc));
          glow.cbox(0.23, y - 0.12, 0, 0.02, 0.24, 0.12, rgb(xc));
        });
        glow.cbox(0, 2.0, 0.12, 0.1, 0.22, 0.02, rgb('#22c55e'));
      });
      return;
    case 'bus_stop':
      local(() => {
        s.cbox(0, 2.5, -0.2, 1.7, 0.12, 0.7, rgb('#1e40af'));
        s.cbox(0, 0, -0.5, 1.6, 2.5, 0.05, C.glass);
        s.cbox(-1.6, 0, 0.3, 0.06, 2.5, 0.06, C.metal);
        s.cbox(1.6, 0, 0.3, 0.06, 2.5, 0.06, C.metal);
        s.cbox(0, 0.45, -0.3, 1.2, 0.06, 0.18, rgb('#92400e'));
        s.prism(2.1, 0.2, 0, 3.2, 0.05, 6, C.metal);
        // a lit advert panel at the end
        g.lit.cbox(-1.55, 0.3, -0.25, 0.03, 1.9, 0.5, rgb('#7aa6d6'));
      });
      sign(signPanel(x, z, yaw, 0, 2.66, 0.52, 1.3, 2.94), { text: '公交车站', bg: '#1e40af', fg: '#ffffff' });
      pool(...toWorld(0, -0.2), 3, rgb('#cfe3ff'));
      return;
    case 'bike':
      local(() => bikeShape(s, color), Math.PI / 2);
      return;
    case 'stall':
      local(() => {
        s.cbox(0, 0, 0, 1.4, 0.9, 0.7, rgb('#a16207'));
        for (let i = 0; i < 7; i++) s.ball(-1.1 + i * 0.37, 1.02, 0.15 - (i % 2) * 0.3, 0.16, 0.13, 0.16, rgb(['#f97316', '#facc15', '#22c55e', '#dc2626'][i % 4]));
        s.cbox(-1.35, 0, -0.65, 0.04, 2.3, 0.04, C.metal);
        s.cbox(1.35, 0, -0.65, 0.04, 2.3, 0.04, C.metal);
        s.cbox(-1.35, 0, 0.65, 0.04, 2.3, 0.04, C.metal);
        s.cbox(1.35, 0, 0.65, 0.04, 2.3, 0.04, C.metal);
        // a striped canopy
        for (let k = 0; k < 6; k++) s.box(-1.55 + k * 0.517, 2.3, -0.95, -1.55 + (k + 1) * 0.517, 2.38, 0.95, k % 2 ? color : C.white);
        // a bare bulb under the canopy
        glow.ball(0, 2.1, 0.3, 0.09, 0.11, 0.09, rgb('#fff3c4'));
        s.cbox(0, 0.9, 0.55, 1.2, 0.05, 0.12, rgb('#e5e7eb'));
      });
      if (p.text) sign(signPanel(x, z, yaw, 0, 1.75, 0.96, Math.min(1.3, 0.35 * [...p.text].length + 0.3), 2.28), { text: p.text, bg: p.color ?? '#f97316', fg: '#ffffff' });
      pool(...toWorld(0, 0.9), 3.2, rgb('#ffcf7a'));
      return;
    case 'umbrella':
      local(() => {
        s.prism(0, 0, 0, 2.2, 0.04, 6, C.metal);
        s.prism(0, 0, 2.0, 2.6, 1.6, 8, rgb(p.color ?? '#ef4444'), 0);
        s.cbox(0, 0, 0, 0.6, 0.72, 0.6, rgb('#e5e7eb'));
      });
      return;
    case 'car':
      local(() => carShape(s, glow, color));
      return;
    case 'bus':
      local(() => {
        s.cbox(0, 0.4, 0, 1.25, 2.7, 5.5, color);
        s.cbox(0, 1.6, 0, 1.27, 0.9, 5.2, rgb('#1e293b'));
        for (const [wx, wz] of [[-1.15, 3.8], [1.15, 3.8], [-1.15, -3.8], [1.15, -3.8]]) s.wheel(wx, 0.45, wz, 0.45, 0.3, C.dark);
      });
      return;
    case 'kiosk':
      local(() => {
        s.cbox(0, 0, 0, 1.1, 2.4, 1.1, rgb('#0f766e'));
        s.cbox(0, 2.4, 0, 1.35, 0.25, 1.35, rgb('#134e4a'));
        g.lit.cbox(0, 1.0, 1.11, 0.8, 0.8, 0.01, rgb('#8fb3c9'));
      });
      sign(signPanel(x, z, yaw, 0, 1.95, 1.13, 0.8, 2.35), { text: p.text ?? '报亭', bg: '#134e4a', fg: '#ffffff' });
      return;
    case 'fountain':
      local(() => {
        s.prism(0, 0, 0, 0.6, 2.4, 10, C.stone);
        g.water.prism(0, 0, 0.3, 0.55, 2.1, 10, [1, 1, 1]);
        s.prism(0, 0, 0.5, 2.0, 0.3, 8, C.stone);
        s.prism(0, 0, 2.0, 2.2, 0.9, 10, C.stone);
        glow.ball(0, 2.6, 0, 0.35, 0.5, 0.35, rgb('#bfdbfe'));
      });
      return;
    case 'statue':
      local(() => {
        s.prism(0, 0, 0, 0.3, 2.2, 8, rgb('#c084fc'), 2.2);
        s.prism(0, 0, 0.3, 0.45, 1.6, 8, rgb('#f472b6'), 1.6);
        s.cbox(0, 0, 0, 0.8, 1.2, 0.8, C.stone);
        s.cbox(0, 1.2, 0, 0.35, 1.5, 0.25, rgb('#57534e'));
        s.ball(0, 3.0, 0, 0.25, 0.3, 0.25, rgb('#57534e'));
      });
      return;
    case 'mailbox':
      local(() => {
        s.cbox(0, 0, 0, 0.3, 1.0, 0.25, rgb('#15803d'));
        s.cbox(0, 1.0, 0, 0.33, 0.12, 0.28, rgb('#166534'));
      });
      return;
    case 'toilet':
      local(() => {
        s.cbox(0, 0, 0, 2.5, 3.0, 2.0, rgb('#e5e7eb'));
        s.cbox(0, 3.0, 0, 2.7, 0.25, 2.2, rgb('#475569'));
        s.cbox(-1.2, 0, 2.01, 0.6, 2.2, 0.01, C.door);
        s.cbox(1.2, 0, 2.01, 0.6, 2.2, 0.01, C.door);
      });
      sign(signPanel(x, z, yaw, 0, 2.35, 2.03, 1.2, 2.95), { text: '公共厕所', bg: '#334155', fg: '#ffffff' });
      return;
    case 'gate': {
      const half = ((p.span ?? 2) * CELL) / 2;
      local(() => {
        const red = rgb('#b91c1c');
        s.cbox(-half, 0, 0, 0.35, 6, 0.35, red);
        s.cbox(half, 0, 0, 0.35, 6, 0.35, red);
        s.cbox(-half, 0, 0, 0.5, 0.6, 0.5, C.stone);
        s.cbox(half, 0, 0, 0.5, 0.6, 0.5, C.stone);
        s.cbox(0, 4.9, 0, half + 0.6, 0.5, 0.3, red);
        s.cbox(0, 5.4, 0, half + 1.2, 0.35, 0.8, rgb('#1f2937'));
        s.cbox(0, 5.75, 0, half + 0.4, 0.4, 0.5, rgb('#14532d'));
        s.cbox(0, 6.15, 0, half + 1.0, 0.25, 0.9, rgb('#1f2937'));
        // lanterns hanging from the beam
        for (const lx of [-half + 1, half - 1]) lantern(g, lx, 4.4, 0.25);
      });
      if (p.text) {
        sign(signPanel(x, z, yaw, 0, 3.9, 0.32, Math.min(half - 0.4, 1.6), 4.8), { text: p.text, bg: '#7f1d1d', fg: '#fde68a' });
        sign(signPanel(x, z, yaw + Math.PI, 0, 3.9, 0.32, Math.min(half - 0.4, 1.6), 4.8), { text: p.text, bg: '#7f1d1d', fg: '#fde68a' });
      }
      return;
    }
    case 'metro':
      // A canopy over the top of the stairs (local −z = down the stairs), posts in the stairwell's walls.
      local(() => {
        const blue = rgb('#1d4ed8');
        for (const lx of [-2.12, 2.12]) for (const lz of [-3.8, -0.2]) s.cbox(lx, 0, lz, 0.08, 3.1, 0.08, C.metal);
        s.box(-2.3, 3.1, -4.1, 2.3, 3.25, 0.1, C.glass);
        s.box(-2.35, 3.0, -0.05, 2.35, 3.1, 0.15, blue);
        // a sign post beside it with the metro roundel
        s.prism(-2.6, 0.4, 0, 3.4, 0.07, 6, C.metal);
      });
      sign(signPanel(x, z, yaw, 0, 3.27, 0.16, 1.5, 4.0), { text: `地铁 ${p.text ?? ''}口`, bg: '#1d4ed8', fg: '#ffffff' });
      sign(signPanel(x, z, yaw + Math.PI, 0, 3.27, 0.16, 1.5, 4.0), { text: `地铁 ${p.text ?? ''}口`, bg: '#1d4ed8', fg: '#ffffff' });
      pool(...toWorld(0, -1), 3.5, rgb('#d6e6ff'));
      return;
    case 'pavilion':
      local(() => {
        const red = rgb('#a61b1b');
        for (const lx of [-1.8, 1.8]) for (const lz of [-1.8, 1.8]) s.prism(lx, lz, 0, 3, 0.14, 8, red);
        s.box(-2.3, 0, -2.3, 2.3, 0.25, 2.3, C.stone, { skip: { bottom: true } });
        s.box(-2.0, 2.75, -2.0, 2.0, 3.05, 2.0, red);
        // a square roof with upturned corners: a 4-sided cone turned 45°
        s.withFrame(0, 0, 0, Math.PI / 4, () => {
          s.prism(0, 0, 3.05, 4.6, 3.6, 4, rgb('#2f4a3a'), 0.15);
          s.prism(0, 0, 2.95, 3.1, 3.75, 4, shadeRgb(rgb('#2f4a3a'), 0.7), 3.6);
        });
        s.ball(0, 4.8, 0, 0.2, 0.3, 0.2, C.gold);
        // benches between the posts
        s.box(-1.7, 0.25, -1.95, 1.7, 0.6, -1.65, rgb('#92400e'));
        s.box(-1.7, 0.25, 1.65, 1.7, 0.6, 1.95, rgb('#92400e'));
        lantern(g, 0, 2.3, 0);
      });
      return;
    case 'guard_booth':
      local(() => {
        s.cbox(0, 0, 0, 0.9, 2.4, 0.9, rgb('#f1f5f9'));
        g.lit.cbox(0, 1.1, 0, 0.92, 0.8, 0.92, rgb('#7f97ad'));
        s.cbox(0, 2.4, 0, 1.1, 0.2, 1.1, rgb('#475569'));
      });
      sign(signPanel(x, z, yaw, 0, 1.95, 0.93, 0.55, 2.35), { text: '门卫', bg: '#334155', fg: '#ffffff' });
      pool(x, z, 3, rgb('#d6e6ff'));
      return;
    case 'barrier': {
      const half = ((p.span ?? 2) * CELL) / 2;
      local(() => {
        s.cbox(-half + 0.3, 0, 0, 0.25, 1.0, 0.25, rgb('#e5e7eb'));
        const n = 8;
        const len = half * 2 - 1.2;
        for (let k = 0; k < n; k++) s.box(-half + 0.55 + (k * len) / n, 0.85, -0.05, -half + 0.55 + ((k + 1) * len) / n, 0.95, 0.05, k % 2 ? C.red : C.white);
      });
      return;
    }
    case 'bin':
      local(() => {
        s.cbox(-0.13, 0, 0, 0.12, 0.85, 0.2, rgb('#15803d'));
        s.cbox(0.13, 0, 0, 0.12, 0.85, 0.2, rgb('#1d4ed8'));
        s.cbox(0, 0.85, 0, 0.27, 0.08, 0.22, rgb('#374151'));
      });
      return;
    case 'planter':
      local(() => {
        s.cbox(0, 0, 0, 0.6, 0.55, 0.6, C.stone);
        s.ball(0, 0.85, 0, 0.6, 0.45, 0.6, C.leaf2);
        for (let k = 0; k < 4; k++) s.ball(-0.3 + (k % 2) * 0.6, 1.0, -0.3 + Math.floor(k / 2) * 0.6, 0.12, 0.12, 0.12, rgb(['#f472b6', '#facc15', '#f87171', '#c084fc'][k]));
      });
      return;
    case 'well':
      local(() => {
        s.prism(0, 0, 0, 0.75, 0.7, 8, C.stoneDark);
        g.water.prism(0, 0, 0.5, 0.52, 0.55, 8, [0.4, 0.5, 0.6]);
        s.cbox(-0.65, 0.75, 0, 0.06, 1.1, 0.06, C.trunk);
        s.cbox(0.65, 0.75, 0, 0.06, 1.1, 0.06, C.trunk);
        s.cbox(0, 1.8, 0, 0.75, 0.06, 0.06, C.trunk);
        s.withFrame(0, 0, 0, 0, () => s.prism(0, 0, 1.85, 2.4, 1.0, 4, C.tile, 0.05));
      });
      return;
    case 'hoop':
      local(() => {
        s.prism(0, -0.3, 0, 3.2, 0.08, 6, C.metal);
        s.cbox(0, 2.9, 0.1, 0.06, 0.06, 0.4, C.metal);
        s.cbox(0, 2.75, 0.5, 0.9, 0.6, 0.03, C.white);
        s.cbox(0, 2.75, 0.75, 0.25, 0.03, 0.25, rgb('#ea580c'));
      });
      return;
    case 'lanterns': {
      const half = ((p.span ?? 2) * CELL) / 2;
      local(() => {
        s.box(-half, 5.6, -0.02, half, 5.64, 0.02, C.dark);
        const n = Math.max(2, Math.round((half * 2) / 1.7));
        for (let k = 0; k < n; k++) lantern(g, -half + ((k + 0.5) * half * 2) / n, 5.6 - 0.15 - 0.25 * Math.sin((Math.PI * (k + 0.5)) / n), 0);
      });
      return;
    }
    case 'boat':
      local(() => {
        const hull = color;
        // a flat-bottomed wooden boat with a little awning
        s.box(-0.8, -0.95, -2.2, 0.8, -0.45, 2.2, hull);
        s.box(-0.5, -0.95, 2.2, 0.5, -0.5, 2.8, hull);
        s.box(-0.5, -0.95, -2.8, 0.5, -0.5, -2.2, hull);
        s.box(-0.75, -0.46, -1.2, 0.75, -0.4, 1.2, rgb('#7c5a3a'));
        for (const lx of [-0.7, 0.7]) for (const lz of [-1, 1]) s.cbox(lx, -0.45, lz, 0.04, 1.4, 0.04, C.trunk);
        s.box(-0.9, 0.95, -1.3, 0.9, 1.05, 1.3, rgb('#991b1b'));
      });
      return;
    case 'tower':
      local(() => buildTower(g, p.style ?? 'tv'));
      towerSigns(p.style ?? 'tv', sign, x, z, yaw);
      return;
  }
}

export function allBuilders(g: Buckets): GeoBuilder[] {
  return [g.ground, g.paving, g.solid, g.glow, g.sign, g.water, g.lit, g.pool, ...Object.values(g.facade)];
}

/** Run `fn` with every builder in the frame (x, y, z, yaw). */
export function inFrame(bs: GeoBuilder[], x: number, y: number, z: number, yaw: number, fn: () => void, i = 0): void {
  if (i >= bs.length) {
    fn();
    return;
  }
  bs[i].withFrame(x, y, z, yaw, () => inFrame(bs, x, y, z, yaw, fn, i + 1));
}

function towerSigns(style: TowerStyle, sign: SignFn, x: number, z: number, yaw: number): void {
  if (style === 'drum') sign(signPanel(x, z, yaw, 0, 6.6, 5.56, 1.7, 8.2), { text: '鼓楼', bg: '#1f2937', fg: '#fbbf24' });
  if (style === 'glass') sign(signPanel(x, z, yaw, 0, 6.4, 8.1, 3.2, 8.4), { text: '国际大厦', bg: '#0f172a', fg: '#e0f2fe' });
  if (style === 'wheel') sign(signPanel(x, z, yaw, 0, 2.3, 2.25, 1.6, 3.1), { text: '摩天轮', bg: '#0369a1', fg: '#ffffff' });
}

/** A red paper lantern with a gold tassel (glow — it shines at night). Local frame. */
export function lantern(g: Buckets, lx: number, ly: number, lz: number): void {
  g.glow.ball(lx, ly, lz, 0.26, 0.3, 0.26, rgb('#e53e2b'));
  g.glow.cbox(lx, ly + 0.26, lz, 0.12, 0.06, 0.12, C.gold);
  g.glow.cbox(lx, ly - 0.42, lz, 0.03, 0.14, 0.03, C.gold);
}

export function tree(s: GeoBuilder, tx: number, tz: number, k: number): void {
  s.prism(tx, tz, 0, 2.6 * k, 0.18 * k, 6, C.trunk);
  s.ball(tx, 3.4 * k, tz, 1.5 * k, 1.4 * k, 1.5 * k, C.leaf);
  s.ball(tx + 0.4 * k, 4.3 * k, tz - 0.2 * k, 1.0 * k, 0.9 * k, 1.0 * k, C.leaf2);
  s.ball(tx - 0.6 * k, 3.9 * k, tz + 0.4 * k, 0.9 * k, 0.8 * k, 0.9 * k, rgb('#478f3f'));
}

/** A bicycle along local z (wheels' axles along x), at the origin. */
export function bikeShape(s: GeoBuilder, color: RGB, basket = false): void {
  s.wheel(0, 0.36, 0.55, 0.34, 0.06, C.dark, 10);
  s.wheel(0, 0.36, -0.55, 0.34, 0.06, C.dark, 10);
  s.cbox(0, 0.55, 0, 0.04, 0.05, 0.5, color);
  s.cbox(0, 0.36, -0.2, 0.04, 0.4, 0.04, color);
  s.cbox(0, 0.78, -0.25, 0.12, 0.05, 0.14, C.dark);
  s.cbox(0, 0.6, 0.48, 0.03, 0.4, 0.03, color);
  s.cbox(0, 1.0, 0.48, 0.28, 0.03, 0.03, C.dark);
  s.cbox(0, 0.62, 0.15, 0.03, 0.05, 0.4, color);
  if (basket) s.cbox(0, 0.86, 0.72, 0.17, 0.14, 0.13, rgb('#e5e7eb'));
}

/** An e-scooter (电动车, the step-through kind) along local z. */
export function scooterShape(s: GeoBuilder, color: RGB): void {
  s.wheel(0, 0.28, 0.62, 0.26, 0.1, C.dark, 10);
  s.wheel(0, 0.28, -0.6, 0.26, 0.1, C.dark, 10);
  s.cbox(0, 0.26, -0.05, 0.16, 0.1, 0.55, color); // the floorboard
  s.cbox(0, 0.3, -0.5, 0.18, 0.45, 0.3, color); // the body under the seat
  s.cbox(0, 0.75, -0.42, 0.17, 0.08, 0.32, C.dark); // the seat
  s.cbox(0, 0.3, 0.5, 0.12, 0.55, 0.1, color); // the front shield
  s.cbox(0, 0.85, 0.55, 0.035, 0.3, 0.035, C.metal);
  s.cbox(0, 1.12, 0.55, 0.32, 0.035, 0.035, C.dark);
  s.cbox(0, 0.95, 0.62, 0.08, 0.06, 0.04, rgb('#fef9c3'));
  s.cbox(0, 0.6, -0.86, 0.14, 0.16, 0.15, rgb('#374151')); // a box on the back
}

export function carShape(s: GeoBuilder, glow: GeoBuilder | null, color: RGB): void {
  s.cbox(0, 0.3, 0, 0.9, 0.62, 2.1, color);
  s.cbox(0, 0.92, -0.15, 0.82, 0.55, 1.15, rgb('#334155'));
  s.cbox(0, 1.46, -0.15, 0.74, 0.03, 1.0, color);
  for (const [wx, wz] of [[-0.85, 1.35], [0.85, 1.35], [-0.85, -1.35], [0.85, -1.35]]) s.wheel(wx, 0.32, wz, 0.32, 0.22, C.dark);
  s.cbox(0, 0.32, 2.1, 0.86, 0.12, 0.04, C.dark);
  if (glow) {
    glow.cbox(-0.6, 0.6, 2.11, 0.18, 0.12, 0.01, rgb('#fff7d6'));
    glow.cbox(0.6, 0.6, 2.11, 0.18, 0.12, 0.01, rgb('#fff7d6'));
    glow.cbox(-0.65, 0.65, -2.11, 0.16, 0.1, 0.01, rgb('#ef4444'));
    glow.cbox(0.65, 0.65, -2.11, 0.16, 0.1, 0.01, rgb('#ef4444'));
  }
}

// ------------------------------------------------------------------ the big landmarks

function buildTower(g: Buckets, style: TowerStyle): void {
  const s = g.solid;
  const glow = g.glow;
  const H = TOWER_HEIGHT[style];
  if (style === 'clock') {
    const brick = rgb('#c99a6b');
    s.cbox(0, 0, 0, 3.8, 1.2, 3.8, C.stone);
    s.cbox(0, 1.2, 0, 3.4, 24.8, 3.4, brick);
    s.cbox(0, 18.5, 0, 3.6, 0.5, 3.6, C.stone);
    s.cbox(0, 26, 0, 3.7, 0.6, 3.7, C.stone);
    s.cbox(0, 26.6, 0, 3.0, 3.4, 3.0, brick);
    s.prism(0, 0, 30, H, 4.0, 4, rgb('#2f6f5e'), 0);
    for (let k = 0; k < 4; k++) {
      const ky = (k * Math.PI) / 2;
      s.withFrame(0, 0, 0, ky, () => {
        const face: V3[] = Array.from({ length: 12 }, (_, i) => {
          const a = (i / 12) * Math.PI * 2;
          return [Math.cos(a) * 2.0, 22 + Math.sin(a) * 2.0, 3.42];
        });
        glow.withFrame(0, 0, 0, ky, () => {
          for (let i = 1; i < 11; i++) glow.tri(face[0], face[i], face[i + 1], rgb('#fefce8'));
        });
        s.quad([-0.08, 22, 3.46], [0.08, 22, 3.46], [0.08, 23.6, 3.46], [-0.08, 23.6, 3.46], C.dark);
        s.quad([0, 21.92, 3.47], [1.2, 22.4, 3.47], [1.2, 22.55, 3.47], [0, 22.08, 3.47], C.dark);
      });
    }
    return;
  }
  if (style === 'pagoda') {
    const wall = rgb('#b4532a');
    const eave = rgb('#374151');
    let y = 0;
    s.cbox(0, 0, 0, 4.2, 0.6, 4.2, C.stone);
    y = 0.6;
    for (let i = 0; i < 7; i++) {
      const half = 3.6 - i * 0.38;
      const h = 4.2 - i * 0.15;
      s.cbox(0, y, 0, half, h, half, wall);
      for (const k of [0, 1, 2, 3]) s.withFrame(0, 0, 0, (k * Math.PI) / 2, () => s.quad([-0.5, y + 1.2, half + 0.02], [0.5, y + 1.2, half + 0.02], [0.5, y + 2.6, half + 0.02], [-0.5, y + 2.6, half + 0.02], C.dark));
      y += h;
      s.cbox(0, y, 0, half + 1.4, 0.35, half + 1.4, eave);
      for (const [cx, cz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) glow.ball(cx * (half + 1.2), y - 0.35, cz * (half + 1.2), 0.15, 0.2, 0.15, rgb('#e53e2b'));
      y += 0.35;
    }
    s.prism(0, 0, y, H, 0.5, 8, rgb('#a16207'), 0.05);
    glow.ball(0, y + 1.2, 0, 0.4, 0.4, 0.4, rgb('#fde047'));
    return;
  }
  if (style === 'tv') {
    s.cbox(0, 0, 0, 4, 4, 4, C.stone);
    s.prism(0, 0, 4, 50, 2.4, 10, rgb('#e5e7eb'), 1.5);
    s.prism(0, 0, 50, 52, 5.5, 14, rgb('#cbd5e1'), 5.5);
    s.prism(0, 0, 52, 56, 5.5, 14, rgb('#60a5fa'), 4.2);
    s.prism(0, 0, 56, 57, 4.2, 14, rgb('#cbd5e1'), 2.0);
    s.ball(0, 30, 0, 3.2, 3.2, 3.2, rgb('#93c5fd'));
    s.prism(0, 0, 57, H - 1, 0.7, 6, rgb('#e5e7eb'), 0.12);
    glow.ball(0, H - 0.6, 0, 0.45, 0.6, 0.45, rgb('#ef4444'));
    glow.prism(0, 0, 53, 54.2, 5.56, 14, rgb('#fef3c7'), 5.0, false);
    return;
  }
  if (style === 'drum') {
    // 鼓楼: a massive brick base with an arched gate, a two-storey timber hall, double hip roofs.
    const brick = rgb('#8f3b2b');
    const red = rgb('#a61b1b');
    const roof = rgb('#3d4b45');
    s.cbox(0, 0, 0, 7, 9, 5.5, brick);
    s.cbox(0, 9, 0, 7.3, 0.5, 5.8, C.stone);
    // the arch: a dark opening on both long sides
    for (const sz of [5.52, -5.52]) {
      const pts: V3[] = [];
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI - (i / 8) * Math.PI;
        pts.push([Math.cos(a) * 1.8, 4.2 + Math.sin(a) * 1.8, sz]);
      }
      const dark = C.dark;
      const z = sz;
      s.quad([-1.8, 0, z], [1.8, 0, z], [1.8, 4.2, z], [-1.8, 4.2, z], dark);
      for (let i = 0; i < 8; i++) s.tri([0, 4.2, z], pts[i], pts[i + 1], dark);
    }
    // the hall: columns + walls, balcony, two roofs
    s.cbox(0, 9.5, 0, 6, 0.4, 4.6, rgb('#7c5a3a'));
    s.cbox(0, 9.9, 0, 5.2, 6.5, 3.8, red);
    for (let k = -4; k <= 4; k += 2) for (const cz of [-4.2, 4.2]) s.prism(k * 1.2, cz, 9.9, 16.2, 0.25, 8, red);
    for (const cz of [-4.25, 4.25]) for (let k = -2; k <= 2; k++) glow.cbox(k * 2.1, 11.5, cz, 0.6, 2.4, 0.02, rgb('#f6c26b'));
    s.withFrame(0, 0, 0, 0, () => {
      hipRoof(s, 0, 16.2, 0, 7.6, 6.2, 2.4, roof);
      s.cbox(0, 18.4, 0, 4.4, 3.6, 3.0, red);
      hipRoof(s, 0, 22, 0, 6.4, 5.0, 4.2, roof);
    });
    s.cbox(0, 26.1, 0, 3.4, 0.5, 0.4, roof);
    s.ball(-3.4, 26.6, 0, 0.35, 0.5, 0.35, C.gold);
    s.ball(3.4, 26.6, 0, 0.35, 0.5, 0.35, C.gold);
    s.prism(0, 0, 26.6, H, 0.4, 6, C.gold, 0.1);
    // eave lanterns
    for (const [cx, cz] of [[7.4, 6], [-7.4, 6], [7.4, -6], [-7.4, -6]]) glow.ball(cx * 0.97, 15.6, cz * 0.97, 0.35, 0.45, 0.35, rgb('#e53e2b'));
    return;
  }
  if (style === 'glass') {
    // 国际大厦: a podium, a glass shaft, a setback and a lit crown.
    const f = g.facade.glass;
    const col = rgb('#c9d6e3');
    f.box(-8, 0, -8, 8, 9, 8, col, { uvScale: [8, 16], skip: { top: true, bottom: true } });
    s.box(-8.2, 9, -8.2, 8.2, 9.6, 8.2, rgb('#94a3b8'));
    f.box(-6.5, 9.6, -6.5, 6.5, 72, 6.5, col, { uvScale: [8, 16], skip: { top: true, bottom: true } });
    s.box(-6.7, 72, -6.7, 6.7, 72.6, 6.7, rgb('#94a3b8'));
    f.box(-5, 72.6, -5, 5, 88, 5, col, { uvScale: [8, 16], skip: { top: true, bottom: true } });
    s.box(-5.2, 88, -5.2, 5.2, 88.5, 5.2, rgb('#94a3b8'));
    s.prism(0, 0, 88.5, H, 0.6, 6, rgb('#cbd5e1'), 0.08);
    glow.ball(0, H - 0.3, 0, 0.5, 0.6, 0.5, rgb('#ef4444'));
    // light strips up the corners and round the crown
    for (const [cx, cz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) glow.box(cx * 6.5 - 0.08, 10, cz * 6.5 - 0.08, cx * 6.5 + 0.08, 72, cz * 6.5 + 0.08, rgb('#bfe3ff'));
    glow.box(-5.05, 85.5, -5.05, 5.05, 86.2, 5.05, rgb('#7dd3fc'));
    // the entrance
    g.lit.box(-2.5, 0, 8.01, 2.5, 3.6, 8.03, rgb('#8fb3c9'));
    return;
  }
  // wheel: the static part (legs, base, ticket hall). The wheel itself turns (./scene.ts `wheelParts`).
  const white = rgb('#f1f5f9');
  s.cbox(0, 0, 0, 4, 0.5, 3.6, C.stone);
  for (const lz of [-2.6, 2.6]) {
    for (const lx of [-3.6, 3.6]) {
      // a leg from the base to the hub (a slanted box made of quads)
      const a: V3 = [lx, 0.5, lz];
      const b: V3 = [0, WHEEL.hub, lz * 0.75];
      beam(s, a, b, 0.32, white);
    }
  }
  s.cbox(0, 0.5, 0, 2.2, 3, 2.2, rgb('#0ea5e9'));
  s.cbox(0, 3.5, 0, 2.5, 0.3, 2.5, rgb('#0369a1'));
}

/** The Ferris wheel's turning part: hub height, radius, how many cabins. */
export const WHEEL = { hub: 33, radius: 27, cabins: 16 } as const;

/** The rim, spokes and lights of the wheel in its own frame (axis along z), for a mesh that turns. */
export function wheelShape(s: GeoBuilder, lights: GeoBuilder): void {
  const R = WHEEL.radius;
  const n = 48;
  const white = rgb('#f8fafc');
  for (const z of [-1.2, 1.2]) {
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      beam(s, [Math.cos(a0) * R, Math.sin(a0) * R, z], [Math.cos(a1) * R, Math.sin(a1) * R, z], 0.28, white);
      const c = i % 3 === 0 ? rgb('#f472b6') : i % 3 === 1 ? rgb('#38bdf8') : rgb('#fde047');
      lights.cbox(Math.cos(a0) * (R + 0.2), Math.sin(a0) * (R + 0.2) - 0.12, z, 0.12, 0.24, 0.12, c);
    }
  }
  for (let i = 0; i < WHEEL.cabins; i++) {
    const a = (i / WHEEL.cabins) * Math.PI * 2;
    for (const z of [-1.2, 1.2]) beam(s, [0, 0, z * 0.6], [Math.cos(a) * R, Math.sin(a) * R, z], 0.12, rgb('#cbd5e1'));
    beam(s, [Math.cos(a) * R, Math.sin(a) * R, -1.2], [Math.cos(a) * R, Math.sin(a) * R, 1.2], 0.18, white);
  }
  s.prism(0, 0, -1.6, 1.6, 1.2, 10, rgb('#94a3b8'));
  lights.ball(0, 0, 1.7, 0.8, 0.8, 0.3, rgb('#fde047'));
}

/** One cabin (hangs below its pivot at the origin). */
export function cabinShape(s: GeoBuilder): void {
  s.cbox(0, -2.6, 0, 1.0, 1.9, 0.9, rgb('#ffffff'));
  s.cbox(0, -2.0, 0, 1.02, 0.9, 0.92, rgb('#7dd3fc'));
  s.cbox(0, -0.7, 0, 0.08, 0.7, 0.08, C.metal);
  s.cbox(0, -0.75, 0, 0.6, 0.06, 0.4, rgb('#f472b6'));
}

/** A straight beam (square section `w`) from a to b. */
export function beam(s: GeoBuilder, a: V3, b: V3, w: number, color: RGB): void {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  const u: V3 = [d[0] / len, d[1] / len, d[2] / len];
  // two directions perpendicular to the beam
  const ref: V3 = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const p = norm(cross(u, ref));
  const q = norm(cross(u, p));
  const h = w / 2;
  const corner = (o: V3, sp: number, sq: number): V3 => [o[0] + (p[0] * sp + q[0] * sq) * h, o[1] + (p[1] * sp + q[1] * sq) * h, o[2] + (p[2] * sp + q[2] * sq) * h];
  const A = [corner(a, -1, -1), corner(a, 1, -1), corner(a, 1, 1), corner(a, -1, 1)];
  const B = [corner(b, -1, -1), corner(b, 1, -1), corner(b, 1, 1), corner(b, -1, 1)];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    s.quad(A[i], A[j], B[j], B[i], color);
  }
}

function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a: V3): V3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/** A hip roof: eaves at y (half sizes hx × hz, a little overhang), rising `h` to a ridge along x. */
export function hipRoof(s: GeoBuilder, cx: number, y: number, cz: number, hx: number, hz: number, h: number, color: RGB): void {
  const ridge = Math.max(0, hx - hz);
  const top = y + h;
  const e: V3[] = [[cx - hx, y, cz + hz], [cx + hx, y, cz + hz], [cx + hx, y, cz - hz], [cx - hx, y, cz - hz]];
  const r0: V3 = [cx - ridge, top, cz];
  const r1: V3 = [cx + ridge, top, cz];
  const dark = shadeRgb(color, 0.82);
  s.quad(e[0], e[1], r1, r0, color); // south slope
  s.quad(e[2], e[3], r0, r1, dark); // north slope
  s.tri(e[1], e[2], r1, color); // east end
  s.tri(e[3], e[0], r0, dark); // west end
  s.box(cx - ridge - 0.15, top - 0.05, cz - 0.15, cx + ridge + 0.15, top + 0.25, cz + 0.15, shadeRgb(color, 0.6));
  // the eave's underside
  s.quad([cx - hx, y, cz - hz], [cx + hx, y, cz - hz], [cx + hx, y, cz + hz], [cx - hx, y, cz + hz], shadeRgb(color, 0.5));
}
