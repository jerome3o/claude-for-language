/**
 * 🧭 Directions: the city as three.js meshes, built from the same data the physics uses
 * (shared/directions/). Everything of one material is merged into one geometry, so the whole city
 * is ~7 draw calls; everything made here is listed and disposed with `dispose()`.
 */
import {
  BackSide,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  SphereGeometry,
  type Material,
  type Texture,
} from 'three';
import {
  CELL,
  TOWER_HEIGHT,
  genericHeight,
  isBuildingChar,
  propYaw,
  type CityWorld,
  type Dir,
  type FeatureDef,
  type PropDef,
} from '@shared/directions/world';
import { GeoBuilder, rgb, shadeRgb, type V3 } from './builder';
import { SignAtlas, facadeTexture, type SignSpec } from './textures';

export interface CityScene {
  root: Group;
  dispose(): void;
}

type Bucket = 'ground' | 'facade' | 'solid' | 'glow' | 'sign' | 'water';

const C = {
  sidewalk: rgb('#cfc8bd'),
  sidewalk2: rgb('#c7bfb2'),
  road: rgb('#4a4d52'),
  plaza: rgb('#ddd6cb'),
  alley: rgb('#a39a8c'),
  grass: rgb('#6aa84f'),
  grass2: rgb('#62a047'),
  bridge: rgb('#b5aa98'),
  white: rgb('#f3f4f6'),
  yellow: rgb('#eab308'),
  stone: rgb('#b8b0a3'),
  stoneDark: rgb('#8d877c'),
  roof: rgb('#8b8680'),
  hedge: rgb('#3f7d3a'),
  wall: rgb('#a8a29e'),
  trunk: rgb('#6b4f35'),
  leaf: rgb('#3f8f3a'),
  leaf2: rgb('#4ea04a'),
  metal: rgb('#4b5563'),
  dark: rgb('#1f2937'),
  glass: rgb('#9fbfd6'),
  door: rgb('#3b3026'),
  far: rgb('#c9c3ba'),
};

const GENERIC = ['#efe6d8', '#e4ddd3', '#f1e3d3', '#dcd6cf', '#e9e1c9', '#d8dee4', '#eadbd5', '#e2d5c3'].map(rgb);

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}

/** The 4 corners (bottom-left, bottom-right, top-right, top-left seen from outside) of a panel on a building face. */
function facePanel(face: Dir, rect: [number, number, number, number], halfW: number, y0: number, y1: number, out = 0.06, along = 0): [V3, V3, V3, V3] {
  const [x0, z0, x1, z1] = rect;
  const cx = (x0 + x1) / 2 + (face === 'n' || face === 's' ? along : 0);
  const cz = (z0 + z1) / 2 + (face === 'e' || face === 'w' ? along : 0);
  switch (face) {
    case 's':
      return [[cx - halfW, y0, z1 + out], [cx + halfW, y0, z1 + out], [cx + halfW, y1, z1 + out], [cx - halfW, y1, z1 + out]];
    case 'n':
      return [[cx + halfW, y0, z0 - out], [cx - halfW, y0, z0 - out], [cx - halfW, y1, z0 - out], [cx + halfW, y1, z0 - out]];
    case 'e':
      return [[x1 + out, y0, cz + halfW], [x1 + out, y0, cz - halfW], [x1 + out, y1, cz - halfW], [x1 + out, y1, cz + halfW]];
    case 'w':
      return [[x0 - out, y0, cz - halfW], [x0 - out, y0, cz + halfW], [x0 - out, y1, cz + halfW], [x0 - out, y1, cz - halfW]];
  }
}

export function buildCityScene(w: CityWorld): CityScene {
  const def = w.def;
  const g: Record<Bucket, GeoBuilder> = {
    ground: new GeoBuilder(),
    facade: new GeoBuilder(),
    solid: new GeoBuilder(),
    glow: new GeoBuilder(),
    sign: new GeoBuilder(),
    water: new GeoBuilder(),
  };
  const atlas = new SignAtlas();
  const sign = (pts: [V3, V3, V3, V3], s: SignSpec) => {
    const i = atlas.add(s);
    if (i < 0) return;
    g.sign.quad(pts[0], pts[1], pts[2], pts[3], [1, 1, 1], atlas.uv(i));
  };
  const cell = (x: number, z: number): string => def.grid[z]?.[x] ?? ' ';
  const roadish = (c: string) => c === 'r' || c === 'z';

  // ---------------------------------------------------------------- ground
  for (let cz = 0; cz < w.rows; cz++) {
    for (let cx = 0; cx < w.cols; cx++) {
      const c = cell(cx, cz);
      const x0 = cx * CELL, z0 = cz * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
      const odd = (cx + cz) % 2 === 0;
      switch (c) {
        case '.':
          g.ground.floor(x0, z0, x1, z1, 0, odd ? C.sidewalk : C.sidewalk2);
          break;
        case 'r':
          g.ground.floor(x0, z0, x1, z1, 0, C.road);
          break;
        case 'z': {
          g.ground.floor(x0, z0, x1, z1, 0, C.road);
          // N–S road (road above / below): bars run along z, spaced in x; else along x, spaced in z.
          const ns = cell(cx, cz - 1) === 'r' || cell(cx, cz + 1) === 'r';
          for (let k = 0; k < 4; k++) {
            if (ns) g.ground.floor(x0 + k + 0.25, z0 + 0.2, x0 + k + 0.75, z1 - 0.2, 0.012, C.white);
            else g.ground.floor(x0 + 0.2, z0 + k + 0.25, x1 - 0.2, z0 + k + 0.75, 0.012, C.white);
          }
          break;
        }
        case 'p':
          g.ground.floor(x0, z0, x1, z1, 0, C.plaza);
          break;
        case 'a':
          g.ground.floor(x0, z0, x1, z1, 0, C.alley);
          break;
        case 'g':
        case 't':
        case 'h':
          g.ground.floor(x0, z0, x1, z1, 0, odd ? C.grass : C.grass2);
          break;
        case 'b':
          g.ground.floor(x0, z0, x1, z1, 0, C.bridge);
          break;
        case 'x':
          g.ground.floor(x0, z0, x1, z1, 0, C.plaza);
          break;
        case '~':
          g.water.floor(x0, z0, x1, z1, -0.9, [0, 0, 0]);
          break;
        default:
          break;
      }
      if (c === 't') {
        g.solid.prism(x0 + 2, z0 + 2, 0, 2.6, 0.2, 6, C.trunk);
        g.solid.ball(x0 + 2, 3.6, z0 + 2, 1.7, 1.6, 1.7, C.leaf);
        g.solid.ball(x0 + 2, 4.6, z0 + 2, 1.1, 1.0, 1.1, C.leaf2);
      }
      if (c === 'h') g.solid.box(x0, 0, z0, x1, 1.1, z1, C.hedge, { skip: { bottom: true } });
      if (c === 'x') g.solid.box(x0, 0, z0, x1, 1.2, z1, C.wall, { skip: { bottom: true } });
      // Canal walls and bridge sides.
      if (c === '~' || c === 'b') {
        const nb: [Dir, number, number][] = [['n', cx, cz - 1], ['s', cx, cz + 1], ['e', cx + 1, cz], ['w', cx - 1, cz]];
        for (const [d, nx, nz] of nb) {
          const o = cell(nx, nz);
          if (c === '~' && o !== '~') {
            // A stone wall from the water up to the ground, facing into the canal.
            const top = 0;
            const bot = -1.8;
            if (d === 'n') g.solid.quad([x1, bot, z0], [x0, bot, z0], [x0, top, z0], [x1, top, z0], C.stoneDark);
            if (d === 's') g.solid.quad([x0, bot, z1], [x1, bot, z1], [x1, top, z1], [x0, top, z1], C.stoneDark);
            if (d === 'e') g.solid.quad([x1, bot, z1], [x1, bot, z0], [x1, top, z0], [x1, top, z1], C.stoneDark);
            if (d === 'w') g.solid.quad([x0, bot, z0], [x0, bot, z1], [x0, top, z1], [x0, top, z0], C.stoneDark);
          }
          if (c === 'b' && o === '~') {
            // Railing on the bridge's edge + the slab's side.
            const t = 0.18;
            if (d === 'n') g.solid.box(x0, 0, z0, x1, 1.0, z0 + t, C.stone);
            if (d === 's') g.solid.box(x0, 0, z1 - t, x1, 1.0, z1, C.stone);
            if (d === 'e') g.solid.box(x1 - t, 0, z0, x1, 1.0, z1, C.stone);
            if (d === 'w') g.solid.box(x0, 0, z0, x0 + t, 1.0, z1, C.stone);
            g.solid.box(x0, -0.6, z0, x1, 0, z1, C.stoneDark, { skip: { top: true } });
          }
        }
      }
    }
  }

  // Lane lines: between the lanes of a road, along its longer run; skipped where roads cross.
  const run = (cx: number, cz: number, dx: number, dz: number) => {
    let n = 1;
    for (let k = 1; roadish(cell(cx + dx * k, cz + dz * k)); k++) n++;
    for (let k = 1; roadish(cell(cx - dx * k, cz - dz * k)); k++) n++;
    return n;
  };
  for (let cz = 0; cz < w.rows; cz++) {
    for (let cx = 0; cx < w.cols; cx++) {
      if (cell(cx, cz) !== 'r') continue;
      const h = run(cx, cz, 1, 0);
      const v = run(cx, cz, 0, 1);
      if (Math.min(h, v) > 3) continue; // an intersection
      const x0 = cx * CELL, z0 = cz * CELL;
      if (h >= v && cell(cx, cz + 1) === 'r') {
        const color = v === 2 ? C.yellow : C.white;
        g.ground.floor(x0 + (v === 2 ? 0 : 1), z0 + CELL - 0.08, x0 + (v === 2 ? CELL : 3), z0 + CELL + 0.08, 0.01, color);
      }
      if (v > h && cell(cx + 1, cz) === 'r') {
        const color = h === 2 ? C.yellow : C.white;
        g.ground.floor(x0 + CELL - 0.08, z0 + (h === 2 ? 0 : 1), x0 + CELL + 0.08, z0 + (h === 2 ? CELL : 3), 0.01, color);
      }
    }
  }

  // ---------------------------------------------------------------- buildings
  const heightAt = (x: number, z: number): number => {
    const c = cell(x, z);
    if (c === '#') return genericHeight(x, z, def.id);
    if (c >= 'A' && c <= 'Z') return def.buildings[c]?.height ?? 10;
    return 0;
  };
  for (let cz = 0; cz < w.rows; cz++) {
    for (let cx = 0; cx < w.cols; cx++) {
      if (cell(cx, cz) !== '#') continue;
      const h = genericHeight(cx, cz, def.id);
      const color = GENERIC[hash(`${def.id}:${Math.floor(cx / 2)}:${Math.floor(cz / 2)}`) % GENERIC.length];
      const x0 = cx * CELL, z0 = cz * CELL;
      const hid = (nx: number, nz: number) => isBuildingChar(cell(nx, nz)) && heightAt(nx, nz) >= h;
      g.facade.box(x0, 0, z0, x0 + CELL, h, z0 + CELL, color, {
        uvScale: [8, 12],
        skip: { top: true, bottom: true, n: hid(cx, cz - 1), s: hid(cx, cz + 1), e: hid(cx + 1, cz), w: hid(cx - 1, cz) },
      });
      g.solid.floor(x0, z0, x0 + CELL, z0 + CELL, h, C.roof);
    }
  }
  for (const [letter, r] of Object.entries(w.buildingRects)) {
    const b = def.buildings[letter];
    if (!b) continue;
    const rect: [number, number, number, number] = [r[0] * CELL, r[1] * CELL, r[2] * CELL, r[3] * CELL];
    g.facade.box(rect[0], 0, rect[1], rect[2], b.height, rect[3], rgb(b.color), { uvScale: [8, 12], skip: { top: true, bottom: true } });
    g.solid.floor(rect[0], rect[1], rect[2], rect[3], b.height, rgb(b.roof ?? '#7c7770'));
    g.solid.box(rect[0] - 0.15, b.height, rect[1] - 0.15, rect[2] + 0.15, b.height + 0.5, rect[3] + 0.15, shadeRgb(rgb(b.color), 0.8), { skip: { bottom: true } });
    if (b.sign) {
      const face = b.sign.face;
      const len = face === 'n' || face === 's' ? rect[2] - rect[0] : rect[3] - rect[1];
      // The shop front: a door, windows either side, the sign over it.
      const door = facePanel(face, rect, 0.9, 0, 2.4, 0.04);
      g.solid.quad(door[0], door[1], door[2], door[3], C.door);
      if (len >= 8) {
        for (const off of [-2.4, 2.4]) {
          const win = facePanel(face, rect, 1.2, 0.6, 2.4, 0.04, off);
          g.solid.quad(win[0], win[1], win[2], win[3], C.glass);
        }
      }
      const chars = [...b.sign.text].length;
      const sw = Math.min(len - 0.8, Math.max(3.2, chars * 1.15 + 1.4));
      const sh = Math.min(1.6, sw / 4);
      sign(facePanel(face, rect, sw / 2, 3.0, 3.0 + sh, 0.09), b.sign);
    }
  }

  // A ring of far-off buildings beyond the edges, so the city doesn't end in nothing.
  {
    const W = w.width, D = w.depth;
    let seed = hash(def.id) || 1;
    const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 13), 1274126177) >>> 0) / 4294967296);
    const place = (x0: number, z0: number, x1: number, z1: number) => {
      const h = 10 + rnd() * 26;
      g.facade.box(x0, 0, z0, x1, h, z1, GENERIC[Math.floor(rnd() * GENERIC.length)], { uvScale: [8, 12], skip: { bottom: true } });
    };
    for (let x = -24; x < W + 24; x += 12) {
      place(x, -30 - rnd() * 6, x + 10, -14);
      place(x, D + 14, x + 10, D + 30 + rnd() * 6);
    }
    for (let z = -12; z < D + 12; z += 12) {
      place(-30 - rnd() * 6, z, -14, z + 10);
      place(W + 14, z, W + 30 + rnd() * 6, z + 10);
    }
  }

  // ---------------------------------------------------------------- features
  for (const f of def.features) buildFeature(g, f, def.features);

  // ---------------------------------------------------------------- props
  for (const p of def.props) buildProp(g, p, sign);

  // ---------------------------------------------------------------- meshes
  atlas.drawWithFont();
  const facadeTex = facadeTexture();
  const textures: Texture[] = [facadeTex];
  const materials: Record<Bucket, Material> = {
    ground: new MeshLambertMaterial({ vertexColors: true }),
    facade: new MeshLambertMaterial({ vertexColors: true, map: facadeTex }),
    solid: new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
    glow: new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }),
    sign: new MeshBasicMaterial({ map: atlas.texture, side: DoubleSide }),
    water: new MeshLambertMaterial({ color: '#3b82b6', transparent: true, opacity: 0.88 }),
  };
  const root = new Group();
  root.name = 'city';
  const geometries: BufferGeometry[] = [];
  (Object.keys(g) as Bucket[]).forEach((k) => {
    const geo = g[k].build();
    if (!geo) return;
    geometries.push(geo);
    const m = new Mesh(geo, materials[k]);
    m.matrixAutoUpdate = false;
    m.name = k;
    root.add(m);
  });

  // The ground beyond the map, and the sky.
  {
    const pad = 400;
    const ground = new GeoBuilder();
    ground.floor(-pad, -pad, w.width + pad, w.depth + pad, -0.03, C.far);
    const geo = ground.build()!;
    geometries.push(geo);
    const m = new Mesh(geo, materials.ground);
    m.matrixAutoUpdate = false;
    root.add(m);
  }
  const sky = new SphereGeometry(450, 24, 12);
  {
    const pos = sky.getAttribute('position');
    const cols: number[] = [];
    const horizon = rgb('#e8f1fb');
    const zenith = rgb('#6ea8dc');
    for (let i = 0; i < pos.count; i++) {
      const t = Math.max(0, Math.min(1, pos.getY(i) / 450));
      const k = Math.pow(t, 0.6);
      cols.push(horizon[0] + (zenith[0] - horizon[0]) * k, horizon[1] + (zenith[1] - horizon[1]) * k, horizon[2] + (zenith[2] - horizon[2]) * k);
    }
    sky.setAttribute('color', new Float32BufferAttribute(cols, 3));
  }
  geometries.push(sky);
  const skyMat = new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false });
  const skyMesh = new Mesh(sky, skyMat);
  skyMesh.name = 'sky';
  skyMesh.renderOrder = -1;
  skyMesh.frustumCulled = false;
  root.add(skyMesh);

  return {
    root,
    dispose() {
      for (const geo of geometries) geo.dispose();
      for (const m of Object.values(materials)) m.dispose();
      skyMat.dispose();
      for (const t of textures) t.dispose();
      atlas.dispose();
      root.clear();
    },
  };
}

// ------------------------------------------------------------------ features

function buildFeature(g: Record<Bucket, GeoBuilder>, f: FeatureDef, all: FeatureDef[]): void {
  const [x0, z0, x1, z1] = f.rect.map((v) => v * CELL) as [number, number, number, number];
  if (f.kind === 'stairs') {
    const along = f.rise === 'n' || f.rise === 's' ? 'z' : 'x';
    const len = along === 'z' ? z1 - z0 : x1 - x0;
    const rise = f.to - f.from;
    const n = Math.max(4, Math.round(Math.abs(rise) / 0.28));
    const base = Math.min(f.from, f.to) - 0.2;
    for (let k = 0; k < n; k++) {
      // Step k counted from the LOW end of the ramp (from) upward.
      const top = f.from + rise * ((k + 1) / n);
      const a = (k / n) * len;
      const b = ((k + 1) / n) * len;
      let sx0 = x0, sx1 = x1, sz0 = z0, sz1 = z1;
      if (f.rise === 'e') [sx0, sx1] = [x0 + a, x0 + b];
      if (f.rise === 'w') [sx0, sx1] = [x1 - b, x1 - a];
      if (f.rise === 's') [sz0, sz1] = [z0 + a, z0 + b];
      if (f.rise === 'n') [sz0, sz1] = [z1 - b, z1 - a];
      g.solid.box(sx0, base, sz0, sx1, Math.max(base + 0.05, top), sz1, k % 2 ? C.stone : shadeRgb(C.stone, 0.93), { skip: { bottom: true } });
    }
    const down = Math.max(f.from, f.to) <= 0.01;
    // Side walls: a stairwell's walls (from its floor up to a railing above the street) or a staircase's handrails.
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
        // A sloped glass handrail panel from the low end to the high end.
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
    } else {
      g.solid.box(x0, f.h, z0, x1, f.h + 1.1, z0 + t, C.glass);
      g.solid.box(x0, f.h, z1 - t, x1, f.h + 1.1, z1, C.glass);
    }
    // A blue band so it reads as a footbridge from the street.
    if (longZ) {
      g.glow.box(x0 - 0.02, f.h - 0.55, z0, x0, f.h - 0.15, z1, rgb('#1d4ed8'));
      g.glow.box(x1, f.h - 0.55, z0, x1 + 0.02, f.h - 0.15, z1, rgb('#1d4ed8'));
    }
    return;
  }
  if (f.kind === 'platform') {
    const col = rgb(f.color);
    g.solid.box(x0, -0.2, z0, x1, f.h, z1, col, { topColor: rgb('#d6cfc0'), skip: { bottom: true } });
    // A low balustrade round the edge, open where stairs come up.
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
  g.solid.floor(x0, z0, x1, z1, d, rgb('#a3a3a3'));
  g.solid.quad([x0, -0.45, z0], [x1, -0.45, z0], [x1, -0.45, z1], [x0, -0.45, z1], rgb('#e5e7eb'));
  const longZ = z1 - z0 >= x1 - x0;
  const t = 0.3;
  const tile = rgb('#e7e2d6');
  if (longZ) {
    g.solid.box(x0 - t, d - 0.2, z0, x0, 0, z1, tile);
    g.solid.box(x1, d - 0.2, z0, x1 + t, 0, z1, tile);
    for (let z = z0 + 1.5; z < z1; z += 3) g.glow.box((x0 + x1) / 2 - 0.6, -0.5, z - 0.12, (x0 + x1) / 2 + 0.6, -0.46, z + 0.12, rgb('#fffbe6'));
  } else {
    g.solid.box(x0, d - 0.2, z0 - t, x1, 0, z0, tile);
    g.solid.box(x0, d - 0.2, z1, x1, 0, z1 + t, tile);
    for (let x = x0 + 1.5; x < x1; x += 3) g.glow.box(x - 0.12, -0.5, (z0 + z1) / 2 - 0.6, x + 0.12, -0.46, (z0 + z1) / 2 + 0.6, rgb('#fffbe6'));
  }
  // Ends: a wall unless stairs come down there (then a lintel over the opening).
  const ends: { side: Dir; open: boolean }[] = (longZ ? (['n', 's'] as Dir[]) : (['w', 'e'] as Dir[])).map((side) => {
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

function buildProp(g: Record<Bucket, GeoBuilder>, p: PropDef, sign: (pts: [V3, V3, V3, V3], s: SignSpec) => void): void {
  const x = p.at[0] * CELL;
  const z = p.at[1] * CELL;
  const yaw = propYaw(p.face);
  const s = g.solid;
  const glow = g.glow;
  const color = rgb(p.color ?? '#dc2626');
  const local = (fn: () => void, extraYaw = 0) => {
    s.withFrame(x, 0, z, yaw + extraYaw, () => glow.withFrame(x, 0, z, yaw + extraYaw, () => g.sign.withFrame(x, 0, z, yaw + extraYaw, fn)));
  };
  switch (p.kind) {
    case 'tree':
      local(() => {
        s.prism(0, 0, 0, 2.6, 0.18, 6, C.trunk);
        s.ball(0, 3.4, 0, 1.5, 1.4, 1.5, C.leaf);
        s.ball(0, 4.3, 0, 1.0, 0.9, 1.0, C.leaf2);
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
        glow.cbox(0, 4.65, 0.8, 0.22, 0.2, 0.22, rgb('#fff7d6'));
      });
      return;
    case 'traffic_light':
      local(() => {
        s.prism(0, 0, 0, 3.2, 0.1, 6, C.metal);
        s.cbox(0, 3.0, 0, 0.22, 1.1, 0.22, C.dark);
        // Facing +z: red lit; facing +x: green lit (the cross traffic).
        const lamps: [string, string][] = [['#ff3b30', '#3a1a18'], ['#4a3b10', '#4a3b10'], ['#1d3a25', '#22c55e']];
        lamps.forEach(([zc, xc], i) => {
          const y = 3.85 - i * 0.33;
          glow.cbox(0, y - 0.12, 0.23, 0.12, 0.24, 0.02, rgb(zc));
          glow.cbox(0.23, y - 0.12, 0, 0.02, 0.24, 0.12, rgb(xc));
        });
        // A little walker light at eye height.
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
        // The stop's sign, on a pole beside it.
        s.prism(2.1, 0.2, 0, 3.2, 0.05, 6, C.metal);
      });
      sign(signPanel(x, z, yaw, 0, 2.66, 0.52, 1.3, 2.94), { text: '公交车站', bg: '#1e40af', fg: '#ffffff' });
      return;
    case 'bike':
      // Built along z (wheels' axles along x), turned so its length lies along the prop's local x.
      local(() => {
        s.wheel(0, 0.36, 0.55, 0.34, 0.06, C.dark);
        s.wheel(0, 0.36, -0.55, 0.34, 0.06, C.dark);
        s.cbox(0, 0.55, 0, 0.04, 0.05, 0.5, color);
        s.cbox(0, 0.36, -0.2, 0.04, 0.4, 0.04, color);
        s.cbox(0, 0.78, -0.25, 0.12, 0.05, 0.14, C.dark);
        s.cbox(0, 0.6, 0.48, 0.03, 0.4, 0.03, color);
        s.cbox(0, 1.0, 0.48, 0.28, 0.03, 0.03, C.dark);
        s.cbox(0, 0.62, 0.15, 0.03, 0.05, 0.4, color);
      }, Math.PI / 2);
      return;
    case 'stall':
      local(() => {
        s.cbox(0, 0, 0, 1.4, 0.9, 0.7, rgb('#a16207'));
        for (let i = 0; i < 7; i++) s.ball(-1.1 + i * 0.37, 1.02, 0.15 - (i % 2) * 0.3, 0.16, 0.13, 0.16, rgb(['#f97316', '#facc15', '#22c55e', '#dc2626'][i % 4]));
        s.cbox(-1.35, 0, -0.65, 0.04, 2.3, 0.04, C.metal);
        s.cbox(1.35, 0, -0.65, 0.04, 2.3, 0.04, C.metal);
        s.cbox(0, 2.3, 0, 1.55, 0.08, 0.95, color);
      });
      if (p.text) sign(signPanel(x, z, yaw, 0, 1.92, 0.96, 0.6, 2.3), { text: p.text, bg: p.color ?? '#f97316', fg: '#ffffff' });
      return;
    case 'umbrella':
      local(() => {
        s.prism(0, 0, 0, 2.2, 0.04, 6, C.metal);
        s.prism(0, 0, 2.0, 2.6, 1.6, 8, rgb(p.color ?? '#ef4444'), 0);
      });
      return;
    case 'car':
      local(() => {
        s.cbox(0, 0.3, 0, 0.9, 0.65, 2.1, color);
        s.cbox(0, 0.95, -0.15, 0.8, 0.55, 1.15, rgb('#334155'));
        for (const [wx, wz] of [[-0.85, 1.35], [0.85, 1.35], [-0.85, -1.35], [0.85, -1.35]]) s.wheel(wx, 0.32, wz, 0.32, 0.22, C.dark);
        glow.cbox(-0.6, 0.6, 2.11, 0.18, 0.12, 0.01, rgb('#fff7d6'));
        glow.cbox(0.6, 0.6, 2.11, 0.18, 0.12, 0.01, rgb('#fff7d6'));
      });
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
        s.cbox(0, 1.0, 1.11, 0.8, 0.8, 0.01, C.glass);
      });
      sign(signPanel(x, z, yaw, 0, 1.95, 1.13, 0.8, 2.35), { text: '报亭', bg: '#134e4a', fg: '#ffffff' });
      return;
    case 'fountain':
      local(() => {
        s.prism(0, 0, 0, 0.6, 2.4, 10, C.stone);
        g.water.prism(0, 0, 0.3, 0.55, 2.1, 10, [0, 0, 0]);
        s.prism(0, 0, 0.5, 2.0, 0.3, 8, C.stone);
        s.prism(0, 0, 2.0, 2.2, 0.9, 10, C.stone);
        glow.ball(0, 2.6, 0, 0.35, 0.5, 0.35, rgb('#bfdbfe'));
      });
      return;
    case 'statue':
      local(() => {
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
        s.cbox(0, 4.9, 0, half + 0.6, 0.5, 0.3, red);
        s.cbox(0, 5.4, 0, half + 1.2, 0.35, 0.8, rgb('#1f2937'));
        s.cbox(0, 5.75, 0, half + 0.4, 0.4, 0.5, rgb('#14532d'));
      });
      if (p.text) {
        sign(signPanel(x, z, yaw, 0, 3.9, 0.32, Math.min(half - 0.4, 1.6), 4.8), { text: p.text, bg: '#7f1d1d', fg: '#fde68a' });
        sign(signPanel(x, z, yaw + Math.PI, 0, 3.9, 0.32, Math.min(half - 0.4, 1.6), 4.8), { text: p.text, bg: '#7f1d1d', fg: '#fde68a' });
      }
      return;
    }
    case 'tower':
      local(() => buildTower(g, p.style ?? 'tv'));
      return;
  }
}

/** A sign's corners in world space: centred `cx` across, `out` in front of the prop's local origin (front = +z). */
function signPanel(x: number, z: number, yaw: number, cx: number, y0: number, out: number, halfW: number, y1: number): [V3, V3, V3, V3] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const t = (lx: number, ly: number, lz: number): V3 => [lx * c + lz * s + x, ly, -lx * s + lz * c + z];
  return [t(cx - halfW, y0, out), t(cx + halfW, y0, out), t(cx + halfW, y1, out), t(cx - halfW, y1, out)];
}

function buildTower(g: Record<Bucket, GeoBuilder>, style: 'clock' | 'pagoda' | 'tv'): void {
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
    // Four clock faces with their hands at ten past ten.
    for (let k = 0; k < 4; k++) {
      const yaw = (k * Math.PI) / 2;
      s.withFrame(0, 0, 0, yaw, () => {
        const face: V3[] = Array.from({ length: 12 }, (_, i) => {
          const a = (i / 12) * Math.PI * 2;
          return [Math.cos(a) * 2.0, 22 + Math.sin(a) * 2.0, 3.42];
        });
        glow.withFrame(0, 0, 0, yaw, () => {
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
      // Windows on each side.
      for (const k of [0, 1, 2, 3]) s.withFrame(0, 0, 0, (k * Math.PI) / 2, () => s.quad([-0.5, y + 1.2, half + 0.02], [0.5, y + 1.2, half + 0.02], [0.5, y + 2.6, half + 0.02], [-0.5, y + 2.6, half + 0.02], C.dark));
      y += h;
      s.cbox(0, y, 0, half + 1.4, 0.35, half + 1.4, eave);
      y += 0.35;
    }
    s.prism(0, 0, y, H, 0.5, 8, rgb('#a16207'), 0.05);
    glow.ball(0, y + 1.2, 0, 0.4, 0.4, 0.4, rgb('#fde047'));
    return;
  }
  // tv
  s.cbox(0, 0, 0, 4, 4, 4, C.stone);
  s.prism(0, 0, 4, 50, 2.4, 10, rgb('#e5e7eb'), 1.5);
  s.prism(0, 0, 50, 52, 5.5, 14, rgb('#cbd5e1'), 5.5);
  s.prism(0, 0, 52, 56, 5.5, 14, rgb('#60a5fa'), 4.2);
  s.prism(0, 0, 56, 57, 4.2, 14, rgb('#cbd5e1'), 2.0);
  s.ball(0, 30, 0, 3.2, 3.2, 3.2, rgb('#93c5fd'));
  s.prism(0, 0, 57, H - 1, 0.7, 6, rgb('#e5e7eb'), 0.12);
  glow.ball(0, H - 0.6, 0, 0.45, 0.6, 0.45, rgb('#ef4444'));
}
