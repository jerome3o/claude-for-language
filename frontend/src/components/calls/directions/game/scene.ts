/**
 * 🧭 Directions: the city as three.js meshes, built from the same data the physics uses
 * (shared/directions/). Everything of one material is merged into one geometry, so the whole city
 * is ~16 draw calls however big it is; everything made here is listed and disposed with `dispose()`.
 *
 * What makes it look like a street and not a diagram (all procedural, nothing downloaded):
 * façades by style (flats with balconies, offices, glass towers, shop rows, grey hutong brick) whose
 * windows light up at night; shop fronts with awnings and small signs on the ground floor of every
 * street-facing block; AC units, roof tanks, parapets; kerbs, edge lines, stop lines, zebra
 * crossings; street lamps and trees along the kerbs (visual only — the walker's rules never see
 * them); railings along every river bank; hutong houses with tiled roofs, red doors and lanterns;
 * a sky for day, dusk and night (stars), light pools under the lamps at night; water that moves; a
 * Ferris wheel that turns.
 */
import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Points,
  PointsMaterial,
  SphereGeometry,
  type Material,
  type Texture,
} from 'three';
import {
  CELL,
  COMPOUND_WALL,
  HUTONG_HEIGHT,
  genericHeight,
  isBuildingChar,
  propYaw,
  type CityWorld,
  type Dir,
  type FacadeStyle,
  type TimeOfDay,
} from '@shared/directions/world';
import { GeoBuilder, rgb, shadeRgb, type RGB, type V3 } from './builder';
import { FACADE_TILE, SignAtlas, facadeTextures, glowTexture, noiseTexture, pavingTexture, waterTexture, type SignSpec } from './textures';
import { C, WHEEL, buildFeature, buildProp, cabinShape, hipRoof, inFrame, lantern, tree, wheelShape, type Bucket, type Buckets } from './props';

export interface CityScene {
  root: Group;
  /** Day / dusk / night: window lights, sky, light pools (the engine sets the lights and the fog). */
  setTime(t: TimeOfDay): void;
  /** Per frame: water moves, the wheel turns. */
  update(dt: number): void;
  dispose(): void;
}

const STYLES: FacadeStyle[] = ['plain', 'flats', 'office', 'glass', 'shops', 'old'];

const G = {
  sidewalk: rgb('#d3ccc0'),
  sidewalk2: rgb('#cbc3b6'),
  road: rgb('#55585e'),
  plaza: rgb('#e0d9ce'),
  market: rgb('#b98a72'),
  market2: rgb('#a9785f'),
  alley: rgb('#a8a097'),
  path: rgb('#cbbd99'),
  grass: rgb('#6aa84f'),
  grass2: rgb('#62a047'),
  bridge: rgb('#c4bba9'),
  white: rgb('#f3f4f6'),
  yellow: rgb('#eab308'),
  kerb: rgb('#a8a29e'),
  roof: rgb('#8b8680'),
  hedge: rgb('#3f7d3a'),
  wall: rgb('#a8a29e'),
  far: rgb('#c9c3ba'),
  ac: rgb('#e5e7eb'),
  awnings: ['#b91c1c', '#1d4ed8', '#15803d', '#c2410c', '#7c3aed', '#0f766e', '#a16207'].map(rgb),
  hutongRoof: rgb('#4b5563'),
  compound: rgb('#d6d3d1'),
};

const GENERIC = ['#efe6d8', '#e4ddd3', '#f1e3d3', '#dcd6cf', '#e9e1c9', '#d8dee4', '#eadbd5', '#e2d5c3'].map(rgb);
/** Small shop signs on generic blocks: plain words, no brands. */
const SHOP_WORDS = ['理发', '面馆', '水果', '五金', '干洗', '文具', '眼镜', '花店', '包子', '茶叶', '打印', '鞋店', '烟酒', '手机'];
const SHOP_SIGN_COLORS: [string, string][] = [['#b91c1c', '#ffffff'], ['#1d4ed8', '#ffffff'], ['#15803d', '#ffffff'], ['#92400e', '#fde68a'], ['#0f172a', '#fbbf24'], ['#be185d', '#ffffff']];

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

/** The frame of a building face: origin at the face's left end (seen from outside), x along it, z outwards. */
function faceFrame(face: Dir, rect: [number, number, number, number]): { x: number; z: number; yaw: number; len: number } {
  const [x0, z0, x1, z1] = rect;
  switch (face) {
    case 's':
      return { x: x0, z: z1, yaw: 0, len: x1 - x0 };
    case 'n':
      return { x: x1, z: z0, yaw: Math.PI, len: x1 - x0 };
    case 'e':
      return { x: x1, z: z1, yaw: Math.PI / 2, len: z1 - z0 };
    case 'w':
      return { x: x0, z: z0, yaw: -Math.PI / 2, len: z1 - z0 };
  }
}

const DIRS: [Dir, number, number][] = [['n', 0, -1], ['s', 0, 1], ['e', 1, 0], ['w', -1, 0]];

export function buildCityScene(w: CityWorld, startTime: TimeOfDay = 'day'): CityScene {
  const def = w.def;
  const facade = Object.fromEntries(STYLES.map((s) => [s, new GeoBuilder()])) as Record<FacadeStyle, GeoBuilder>;
  const g: Buckets = {
    ground: new GeoBuilder(),
    paving: new GeoBuilder(),
    solid: new GeoBuilder(),
    glow: new GeoBuilder(),
    sign: new GeoBuilder(),
    water: new GeoBuilder(),
    lit: new GeoBuilder(),
    pool: new GeoBuilder(),
    facade,
  };
  const atlas = new SignAtlas();
  const sign = (pts: [V3, V3, V3, V3], s: SignSpec) => {
    const i = atlas.add(s);
    if (i < 0) return;
    g.sign.quad(pts[0], pts[1], pts[2], pts[3], [1, 1, 1], atlas.uv(i));
  };
  const pool = (x: number, z: number, r: number, color: RGB, y = 0.035) => {
    g.pool.quad([x - r, y, z + r], [x + r, y, z + r], [x + r, y, z - r], [x - r, y, z - r], color, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  };
  const cell = (x: number, z: number): string => def.grid[z]?.[x] ?? ' ';
  const roadish = (c: string) => c === 'r' || c === 'z';
  const water = (c: string) => c === '~';
  /** A land cell with water on two opposite sides is a bridge (a road or pavement over the river). */
  const bridgeAt = (x: number, z: number): boolean => {
    const c = cell(x, z);
    if (c === 'b') return true;
    if (c === '~' || c === '_' || c === ' ' || isBuildingChar(c)) return false;
    return (water(cell(x - 1, z)) && water(cell(x + 1, z))) || (water(cell(x, z - 1)) && water(cell(x, z + 1)));
  };
  const propNear = (x: number, z: number, r: number) => def.props.some((p) => Math.hypot(p.at[0] * CELL - x, p.at[1] * CELL - z) < r);
  const stairsNear = (x: number, z: number) => def.features.some((f) => f.kind === 'stairs' && x > f.rect[0] * CELL - 1 && x < f.rect[2] * CELL + 1 && z > f.rect[1] * CELL - 1 && z < f.rect[3] * CELL + 1);
  const landmarkNear = (x: number, z: number, r: number) => w.landmarks.some((l) => Math.hypot(l.x - x, l.z - z) < r);

  // ---------------------------------------------------------------- ground
  for (let cz = 0; cz < w.rows; cz++) {
    for (let cx = 0; cx < w.cols; cx++) {
      const c = cell(cx, cz);
      const x0 = cx * CELL, z0 = cz * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
      const odd = (cx + cz) % 2 === 0;
      const bridge = bridgeAt(cx, cz);
      switch (c) {
        case '.':
          g.paving.floor(x0, z0, x1, z1, 0, bridge ? G.bridge : odd ? G.sidewalk : G.sidewalk2, 2);
          break;
        case 'x':
        case 'q':
          g.paving.floor(x0, z0, x1, z1, 0, G.plaza, 2);
          break;
        case 'p':
          g.paving.floor(x0, z0, x1, z1, 0, G.plaza, 2);
          break;
        case 'n':
          g.paving.floor(x0, z0, x1, z1, 0, odd ? G.market : G.market2, 1);
          break;
        case 'r':
          g.ground.floor(x0, z0, x1, z1, 0, G.road, 4);
          break;
        case 'z': {
          g.ground.floor(x0, z0, x1, z1, 0, G.road, 4);
          const ns = cell(cx, cz - 1) === 'r' || cell(cx, cz + 1) === 'r';
          for (let k = 0; k < 4; k++) {
            if (ns) g.ground.floor(x0 + k + 0.25, z0 + 0.2, x0 + k + 0.75, z1 - 0.2, 0.012, G.white);
            else g.ground.floor(x0 + 0.2, z0 + k + 0.25, x1 - 0.2, z0 + k + 0.75, 0.012, G.white);
          }
          break;
        }
        case 'a':
          g.ground.floor(x0, z0, x1, z1, 0, G.alley, 4);
          break;
        case 'y':
          g.ground.floor(x0, z0, x1, z1, 0, G.path, 4);
          break;
        case 'g':
        case 't':
        case 'h':
          g.ground.floor(x0, z0, x1, z1, 0, odd ? G.grass : G.grass2, 4);
          break;
        case 'b':
          g.paving.floor(x0, z0, x1, z1, 0, G.bridge, 2);
          break;
        case '~':
          g.water.floor(x0, z0, x1, z1, -0.9, [1, 1, 1], 8);
          break;
        default:
          break;
      }
      if (c === 't') tree(g.solid, x0 + 2, z0 + 2, 1.1);
      if (c === 'h') {
        g.solid.box(x0, 0, z0, x1, 1.0, z1, G.hedge, { skip: { bottom: true } });
        g.solid.box(x0 + 0.1, 1.0, z0 + 0.1, x1 - 0.1, 1.12, z1 - 0.1, shadeRgb(G.hedge, 1.15), { skip: { bottom: true } });
      }
      if (c === 'x') g.solid.box(x0, 0, z0, x1, 1.2, z1, G.wall, { skip: { bottom: true } });
      if (c === 'q') {
        // a compound wall: rendered stucco with a little tiled cap
        g.solid.box(x0, 0, z0, x1, COMPOUND_WALL - 0.2, z1, G.compound, { skip: { bottom: true } });
        g.solid.box(x0 - 0.12, COMPOUND_WALL - 0.2, z0 - 0.12, x1 + 0.12, COMPOUND_WALL, z1 + 0.12, G.hutongRoof, { skip: { bottom: true } });
        g.solid.box(x0, 0, z0, x1, 0.4, z1, shadeRgb(G.compound, 0.75), { skip: { bottom: true, top: true } });
      }
      // Water: under a bridge too; canal walls where water meets land (not under a bridge).
      if (bridge && c !== '~') g.water.floor(x0, z0, x1, z1, -0.9, [1, 1, 1], 8);
      if (c === '~') {
        for (const [d, dx, dz] of DIRS) {
          const nx = cx + dx, nz = cz + dz;
          const o = cell(nx, nz);
          if (water(o) || bridgeAt(nx, nz) || o === ' ') continue;
          const top = 0;
          const bot = -1.8;
          if (d === 'n') g.solid.quad([x1, bot, z0], [x0, bot, z0], [x0, top, z0], [x1, top, z0], C.stoneDark);
          if (d === 's') g.solid.quad([x0, bot, z1], [x1, bot, z1], [x1, top, z1], [x0, top, z1], C.stoneDark);
          if (d === 'e') g.solid.quad([x1, bot, z1], [x1, bot, z0], [x1, top, z0], [x1, top, z1], C.stoneDark);
          if (d === 'w') g.solid.quad([x0, bot, z0], [x0, bot, z1], [x0, top, z1], [x0, top, z0], C.stoneDark);
        }
      }
      if (c !== '~' && !isBuildingChar(c) && c !== '_' && c !== ' ') {
        // A railing on every edge that drops into water (bridges: stone; banks: metal).
        for (const [d, dx, dz] of DIRS) {
          if (!water(cell(cx + dx, cz + dz))) continue;
          railing(g, d, x0, z0, x1, z1, bridge);
        }
        if (bridge) {
          g.solid.box(x0, -0.7, z0, x1, -0.02, z1, C.stoneDark, { skip: { top: true } });
        }
      }
    }
  }

  // Kerbs: a raised edge where a pavement meets a road (dropped at zebra crossings).
  for (let cz = 0; cz < w.rows; cz++) {
    for (let cx = 0; cx < w.cols; cx++) {
      const c = cell(cx, cz);
      if (!(c === '.' || c === 'p' || c === 'n' || c === 'x')) continue;
      const x0 = cx * CELL, z0 = cz * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
      for (const [d, dx, dz] of DIRS) {
        if (cell(cx + dx, cz + dz) !== 'r') continue;
        const t = 0.2;
        const k = G.kerb;
        if (d === 'n') g.solid.box(x0, 0, z0, x1, 0.13, z0 + t, k, { skip: { bottom: true } });
        if (d === 's') g.solid.box(x0, 0, z1 - t, x1, 0.13, z1, k, { skip: { bottom: true } });
        if (d === 'w') g.solid.box(x0, 0, z0, x0 + t, 0.13, z1, k, { skip: { bottom: true } });
        if (d === 'e') g.solid.box(x1 - t, 0, z0, x1, 0.13, z1, k, { skip: { bottom: true } });
      }
    }
  }

  // Lane lines, edge lines, stop lines. Lane lines run between the lanes of a road, along its longer run;
  // skipped where roads cross.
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
      const x0 = cx * CELL, z0 = cz * CELL;
      const junction = Math.min(h, v) > 3;
      if (!junction) {
        if (h >= v && cell(cx, cz + 1) === 'r') {
          const color = v === 2 ? G.yellow : G.white;
          g.ground.floor(x0 + (v === 2 ? 0 : 1), z0 + CELL - 0.08, x0 + (v === 2 ? CELL : 3), z0 + CELL + 0.08, 0.01, color);
          if (v === 2) g.ground.floor(x0, z0 + CELL - 0.3, x0 + CELL, z0 + CELL - 0.16, 0.01, color);
        }
        if (v > h && cell(cx + 1, cz) === 'r') {
          const color = h === 2 ? G.yellow : G.white;
          g.ground.floor(x0 + CELL - 0.08, z0 + (h === 2 ? 0 : 1), x0 + CELL + 0.08, z0 + (h === 2 ? CELL : 3), 0.01, color);
          if (h === 2) g.ground.floor(x0 + CELL - 0.3, z0, x0 + CELL - 0.16, z0 + CELL, 0.01, color);
        }
        // edge lines next to a kerb
        for (const [d, dx, dz] of DIRS) {
          const o = cell(cx + dx, cz + dz);
          if (!(o === '.' || o === 'p' || o === 'n' || o === 'x')) continue;
          if (d === 'n') g.ground.floor(x0, z0 + 0.45, x0 + CELL, z0 + 0.57, 0.01, G.white);
          if (d === 's') g.ground.floor(x0, z0 + CELL - 0.57, x0 + CELL, z0 + CELL - 0.45, 0.01, G.white);
          if (d === 'w') g.ground.floor(x0 + 0.45, z0, x0 + 0.57, z0 + CELL, 0.01, G.white);
          if (d === 'e') g.ground.floor(x0 + CELL - 0.57, z0, x0 + CELL - 0.45, z0 + CELL, 0.01, G.white);
        }
        // a stop line before a zebra crossing along the road
        for (const [d, dx, dz] of DIRS) {
          if (cell(cx + dx, cz + dz) !== 'z') continue;
          const along = d === 'e' || d === 'w' ? h : v;
          if (along < 3) continue;
          if (d === 'n') g.ground.floor(x0 + 0.2, z0 + 0.8, x0 + CELL - 0.2, z0 + 1.2, 0.011, G.white);
          if (d === 's') g.ground.floor(x0 + 0.2, z0 + CELL - 1.2, x0 + CELL - 0.2, z0 + CELL - 0.8, 0.011, G.white);
          if (d === 'w') g.ground.floor(x0 + 0.8, z0 + 0.2, x0 + 1.2, z0 + CELL - 0.2, 0.011, G.white);
          if (d === 'e') g.ground.floor(x0 + CELL - 1.2, z0 + 0.2, x0 + CELL - 0.8, z0 + CELL - 0.2, 0.011, G.white);
        }
        // a manhole cover now and then
        if (hash(`${def.id}:mh:${cx}:${cz}`) % 9 === 0) g.ground.prism(x0 + 1.4, z0 + 2.3, 0.005, 0.012, 0.35, 10, rgb('#3f3f46'));
      }
    }
  }

  // ---------------------------------------------------------------- street lamps and trees (visual only)
  for (let cz = 0; cz < w.rows; cz++) {
    for (let cx = 0; cx < w.cols; cx++) {
      if (cell(cx, cz) !== '.') continue;
      const road = DIRS.find(([, dx, dz]) => cell(cx + dx, cz + dz) === 'r');
      if (!road || bridgeAt(cx, cz)) continue;
      const [d, dx, dz] = road;
      const mx = cx * CELL + 2 + dx * 1.45;
      const mz = cz * CELL + 2 + dz * 1.45;
      const slot = (cx * 7 + cz * 13) % 3;
      if (stairsNear(mx, mz) || propNear(mx, mz, 2.2) || landmarkNear(mx, mz, 1.4)) continue;
      if (slot === 0) {
        // a lamp leaning over the road
        const yaw = d === 's' ? 0 : d === 'n' ? Math.PI : d === 'e' ? Math.PI / 2 : -Math.PI / 2;
        inFrame([g.solid, g.glow], mx, 0, mz, yaw, () => {
          g.solid.prism(0, 0, 0, 6.2, 0.09, 6, C.metal, 0.07);
          g.solid.cbox(0, 6.1, 0.7, 0.05, 0.05, 0.75, C.metal);
          g.glow.cbox(0, 5.9, 1.35, 0.25, 0.12, 0.14, C.lamp);
        });
        pool(mx + dx * 1.35, mz + dz * 1.35, 6, rgb('#ffcf7a'));
      } else if (slot === 1) {
        g.ground.box(mx - 0.6, 0, mz - 0.6, mx + 0.6, 0.03, mz + 0.6, rgb('#6b5a45'), { skip: { bottom: true } });
        tree(g.solid, mx, mz, 0.95 + (hash(`${cx}:${cz}`) % 5) * 0.06);
      }
    }
  }

  // ---------------------------------------------------------------- buildings
  const heightAt = (x: number, z: number): number => {
    const c = cell(x, z);
    if (c === '#') return genericHeight(x, z, def.id);
    if (c === 'u') return HUTONG_HEIGHT;
    if (c >= 'A' && c <= 'Z') return def.buildings[c]?.height ?? 10;
    return 0;
  };
  const genericStyle = (cx: number, cz: number): FacadeStyle => {
    const k = hash(`${def.id}:style:${Math.floor(cx / 2)}:${Math.floor(cz / 2)}`) % 10;
    return k < 4 ? 'plain' : k < 7 ? 'flats' : k < 9 ? 'shops' : 'office';
  };
  let shopWord = hash(def.id) % SHOP_WORDS.length;
  for (let cz = 0; cz < w.rows; cz++) {
    for (let cx = 0; cx < w.cols; cx++) {
      const c = cell(cx, cz);
      if (c !== '#' && c !== 'u') continue;
      const x0 = cx * CELL, z0 = cz * CELL;
      if (c === 'u') {
        hutongHouse(g, cx, cz, cell, def.id);
        continue;
      }
      const h = genericHeight(cx, cz, def.id);
      const style = genericStyle(cx, cz);
      const color = GENERIC[hash(`${def.id}:${Math.floor(cx / 2)}:${Math.floor(cz / 2)}`) % GENERIC.length];
      const hid = (nx: number, nz: number) => isBuildingChar(cell(nx, nz)) && heightAt(nx, nz) >= h;
      g.facade[style].box(x0, 0, z0, x0 + CELL, h, z0 + CELL, color, {
        uvScale: FACADE_TILE[style],
        skip: { top: true, bottom: true, n: hid(cx, cz - 1), s: hid(cx, cz + 1), e: hid(cx + 1, cz), w: hid(cx - 1, cz) },
      });
      g.solid.floor(x0, z0, x0 + CELL, z0 + CELL, h, G.roof);
      // a parapet where the roof edge is exposed
      for (const [d, dx, dz] of DIRS) {
        if (isBuildingChar(cell(cx + dx, cz + dz)) && heightAt(cx + dx, cz + dz) >= h) continue;
        const t = 0.2;
        const pc = shadeRgb(color, 0.82);
        if (d === 'n') g.solid.box(x0, h, z0, x0 + CELL, h + 0.6, z0 + t, pc);
        if (d === 's') g.solid.box(x0, h, z0 + CELL - t, x0 + CELL, h + 0.6, z0 + CELL, pc);
        if (d === 'w') g.solid.box(x0, h, z0, x0 + t, h + 0.6, z0 + CELL, pc);
        if (d === 'e') g.solid.box(x0 + CELL - t, h, z0, x0 + CELL, h + 0.6, z0 + CELL, pc);
      }
      // the faces on a street: a shop on the ground floor, AC units, balconies
      for (const [d, dx, dz] of DIRS) {
        const o = cell(cx + dx, cz + dz);
        if (isBuildingChar(o) || o === ' ' || o === '_') continue;
        const rect: [number, number, number, number] = [x0, z0, x0 + CELL, z0 + CELL];
        const onStreet = o === '.' || o === 'p' || o === 'n' || o === 'a';
        const k = hash(`${def.id}:${cx}:${cz}:${d}`);
        if (onStreet && (style === 'shops' || k % 3 === 0)) {
          const word = SHOP_WORDS[shopWord++ % SHOP_WORDS.length];
          shopFront(g, d, rect, k, h, sign, word);
        }
        wallDetails(g, d, rect, h, style, k);
      }
      // roof clutter on one cell in four
      const rk = hash(`${def.id}:roof:${cx}:${cz}`);
      if (rk % 4 === 0) {
        if (rk % 8 === 0) g.solid.prism(x0 + 2, z0 + 2, h, h + 2.2, 0.9, 8, rgb('#cbd5e1'));
        else g.solid.box(x0 + 0.8, h, z0 + 1, x0 + 2.4, h + 1.0, z0 + 2.2, G.ac);
      }
    }
  }
  for (const [letter, r] of Object.entries(w.buildingRects)) {
    const b = def.buildings[letter];
    if (!b) continue;
    const style = b.style ?? 'plain';
    const rect: [number, number, number, number] = [r[0] * CELL, r[1] * CELL, r[2] * CELL, r[3] * CELL];
    const col = rgb(b.color);
    g.facade[style].box(rect[0], 0, rect[1], rect[2], b.height, rect[3], col, { uvScale: FACADE_TILE[style], skip: { top: true, bottom: true } });
    if (style === 'old') {
      hipRoof(g.solid, (rect[0] + rect[2]) / 2, b.height - 0.3, (rect[1] + rect[3]) / 2, (rect[2] - rect[0]) / 2 + 0.5, (rect[3] - rect[1]) / 2 + 0.5, Math.min(2.4, (rect[3] - rect[1]) / 3), rgb(b.roof ?? '#4b5563'));
      g.solid.floor(rect[0], rect[1], rect[2], rect[3], b.height - 0.3, G.roof);
    } else {
      g.solid.floor(rect[0], rect[1], rect[2], rect[3], b.height, rgb(b.roof ?? '#7c7770'));
      g.solid.box(rect[0] - 0.15, b.height, rect[1] - 0.15, rect[2] + 0.15, b.height + 0.5, rect[3] + 0.15, shadeRgb(col, 0.8), { skip: { bottom: true } });
      if (b.height > 12) g.solid.box(rect[0] + 1, b.height, rect[1] + 1, rect[0] + 3.4, b.height + 2.6, rect[1] + 3, shadeRgb(col, 0.9));
    }
    const k = hash(`${def.id}:${letter}`);
    for (const d of ['n', 's', 'e', 'w'] as Dir[]) {
      if (d === b.sign?.face) continue;
      if (style !== 'old') wallDetails(g, d, rect, b.height, style, k + d.charCodeAt(0));
    }
    if (b.sign) {
      const face = b.sign.face;
      const len = face === 'n' || face === 's' ? rect[2] - rect[0] : rect[3] - rect[1];
      const door = facePanel(face, rect, 0.9, 0, 2.4, 0.04);
      g.solid.quad(door[0], door[1], door[2], door[3], style === 'old' ? rgb('#8b1e1e') : C.door);
      if (len >= 8 && style !== 'old') {
        for (const off of [-2.4, 2.4]) {
          const win = facePanel(face, rect, 1.2, 0.6, 2.4, 0.04, off);
          g.lit.quad(win[0], win[1], win[2], win[3], rgb('#8aa4bb'));
        }
      }
      const chars = [...b.sign.text].length;
      const sw = Math.min(len - 0.8, Math.max(3.2, chars * 1.15 + 1.4));
      const sh = Math.min(1.6, sw / 4);
      const sy = style === 'old' ? 2.7 : 3.0;
      sign(facePanel(face, rect, sw / 2, sy, sy + sh, 0.09), b.sign);
      // an awning over each window of a shop
      if (style === 'shops' && len >= 8) {
        const ff = faceFrame(face, rect);
        inFrame([g.solid], ff.x, 0, ff.z, ff.yaw, () => {
          for (const off of [-2.4, 2.4]) awning(g.solid, ff.len / 2 + off, 1.3, G.awnings[(k + (off > 0 ? 1 : 0)) % G.awnings.length]);
        });
      }
      if (style === 'old') {
        const ff = faceFrame(face, rect);
        inFrame([g.solid, g.glow], ff.x, 0, ff.z, ff.yaw, () => {
          lantern(g, ff.len / 2 - 1.3, 2.3, 0.35);
          lantern(g, ff.len / 2 + 1.3, 2.3, 0.35);
        });
      }
      const [dx, dz] = face === 'n' ? [0, -1] : face === 's' ? [0, 1] : face === 'e' ? [1, 0] : [-1, 0];
      const mid: [number, number] = [(rect[0] + rect[2]) / 2 + dx * ((rect[2] - rect[0]) / 2 + 1.5), (rect[1] + rect[3]) / 2 + dz * ((rect[3] - rect[1]) / 2 + 1.5)];
      pool(mid[0], mid[1], 4, rgb('#ffe2a8'));
    }
  }

  // A ring of far-off buildings beyond the edges, so the city doesn't end in nothing.
  {
    const W = w.width, D = w.depth;
    let seed = hash(def.id) || 1;
    const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 13), 1274126177) >>> 0) / 4294967296);
    const far: FacadeStyle[] = ['plain', 'flats', 'office', 'glass'];
    const place = (x0: number, z0: number, x1: number, z1: number) => {
      const h = 12 + rnd() * 34;
      const st = far[Math.floor(rnd() * far.length)];
      g.facade[st].box(x0, 0, z0, x1, h, z1, st === 'glass' ? rgb('#c9d6e3') : GENERIC[Math.floor(rnd() * GENERIC.length)], { uvScale: FACADE_TILE[st], skip: { bottom: true } });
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

  // ---------------------------------------------------------------- features + props
  for (const f of def.features) buildFeature(g, f, def.features);
  for (const p of def.props) buildProp(g, p, sign, pool);

  // ---------------------------------------------------------------- meshes
  atlas.drawWithFont();
  const textures: Texture[] = [];
  const noise = noiseTexture();
  const paving = pavingTexture();
  const ripple = waterTexture();
  const glowTex = glowTexture();
  textures.push(noise, paving, ripple, glowTex);
  const facadeMats = {} as Record<FacadeStyle, MeshLambertMaterial>;
  for (const st of STYLES) {
    const t = facadeTextures(st);
    textures.push(t.day, t.night);
    facadeMats[st] = new MeshLambertMaterial({ vertexColors: true, map: t.day, emissive: new Color('#ffffff'), emissiveMap: t.night, emissiveIntensity: 0 });
  }
  const materials: Record<Bucket, Material> = {
    ground: new MeshLambertMaterial({ vertexColors: true, map: noise }),
    paving: new MeshLambertMaterial({ vertexColors: true, map: paving }),
    solid: new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
    glow: new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }),
    sign: new MeshBasicMaterial({ map: atlas.texture, side: DoubleSide }),
    water: new MeshLambertMaterial({ color: '#3b82b6', map: ripple, transparent: true, opacity: 0.9 }),
    lit: new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }),
    pool: new MeshBasicMaterial({ vertexColors: true, map: glowTex, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, fog: false }),
  };
  const root = new Group();
  root.name = 'city';
  const geometries: BufferGeometry[] = [];
  const add = (b: GeoBuilder, m: Material, name: string) => {
    const geo = b.build();
    if (!geo) return null;
    geometries.push(geo);
    const mesh = new Mesh(geo, m);
    mesh.matrixAutoUpdate = false;
    mesh.name = name;
    root.add(mesh);
    return mesh;
  };
  (['ground', 'paving', 'solid', 'glow', 'sign', 'water', 'lit'] as Bucket[]).forEach((k) => add(g[k], materials[k], k));
  for (const st of STYLES) add(g.facade[st], facadeMats[st], `facade-${st}`);
  const poolMesh = add(g.pool, materials.pool, 'pool');
  if (poolMesh) poolMesh.renderOrder = 2;

  // The ground beyond the map: around it, never under it (the river runs below street level).
  {
    const pad = 400;
    const W = w.width, D = w.depth;
    const ground = new GeoBuilder();
    ground.floor(-pad, -pad, W + pad, 0, -0.03, G.far, 4);
    ground.floor(-pad, D, W + pad, D + pad, -0.03, G.far, 4);
    ground.floor(-pad, 0, 0, D, -0.03, G.far, 4);
    ground.floor(W, 0, W + pad, D, -0.03, G.far, 4);
    add(ground, materials.ground, 'far');
  }

  // The Ferris wheel's turning part (if this city has one).
  const extraMats: Material[] = [];
  let wheel: { group: Group; cabins: InstancedMesh; angle: number } | null = null;
  const wheelProp = def.props.find((p) => p.kind === 'tower' && p.style === 'wheel');
  if (wheelProp) {
    const frame = new GeoBuilder();
    const lights = new GeoBuilder();
    wheelShape(frame, lights);
    const cab = new GeoBuilder();
    cabinShape(cab);
    const group = new Group();
    group.position.set(wheelProp.at[0] * CELL, WHEEL.hub, wheelProp.at[1] * CELL);
    group.rotation.y = propYaw(wheelProp.face);
    const spin = new Group();
    spin.name = 'wheel-spin';
    group.add(spin);
    const fg = frame.build();
    const lg = lights.build();
    const cg = cab.build();
    if (fg) {
      geometries.push(fg);
      spin.add(new Mesh(fg, materials.solid));
    }
    if (lg) {
      geometries.push(lg);
      spin.add(new Mesh(lg, materials.glow));
    }
    const cabins = new InstancedMesh(cg ?? new BufferGeometry(), materials.solid, WHEEL.cabins);
    if (cg) geometries.push(cg);
    cabins.frustumCulled = false;
    group.add(cabins);
    root.add(group);
    wheel = { group, cabins, angle: 0 };
  }

  // The sky (vertex colours per time of day) and the stars.
  const sky = new SphereGeometry(450, 24, 12);
  geometries.push(sky);
  const skyColors: Record<TimeOfDay, [RGB, RGB]> = {
    day: [rgb('#e8f1fb'), rgb('#6ea8dc')],
    dusk: [rgb('#f7b27a'), rgb('#3b3f7a')],
    night: [rgb('#1b2540'), rgb('#05070f')],
  };
  const paintSky = (t: TimeOfDay) => {
    const pos = sky.getAttribute('position');
    const [horizon, zenith] = skyColors[t];
    const cols: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      const k = Math.pow(Math.max(0, Math.min(1, pos.getY(i) / 450)), 0.6);
      cols.push(horizon[0] + (zenith[0] - horizon[0]) * k, horizon[1] + (zenith[1] - horizon[1]) * k, horizon[2] + (zenith[2] - horizon[2]) * k);
    }
    sky.setAttribute('color', new Float32BufferAttribute(cols, 3));
  };
  const skyMat = new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false });
  extraMats.push(skyMat);
  const skyMesh = new Mesh(sky, skyMat);
  skyMesh.name = 'sky';
  skyMesh.renderOrder = -1;
  skyMesh.frustumCulled = false;
  const starGeo = new BufferGeometry();
  {
    let s = hash(`${def.id}:stars`) || 1;
    const rnd = () => ((s = Math.imul(s ^ (s >>> 13), 1274126177) >>> 0) / 4294967296);
    const pts: number[] = [];
    for (let i = 0; i < 420; i++) {
      const a = rnd() * Math.PI * 2;
      const e = 0.12 + rnd() * 1.4;
      const r = 430;
      pts.push(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r);
    }
    starGeo.setAttribute('position', new Float32BufferAttribute(pts, 3));
  }
  geometries.push(starGeo);
  const starMat = new PointsMaterial({ color: '#ffffff', size: 1.6, sizeAttenuation: false, fog: false, depthWrite: false });
  extraMats.push(starMat);
  const stars = new Points(starGeo, starMat);
  stars.frustumCulled = false;
  skyMesh.add(stars);
  root.add(skyMesh);

  const setTime = (t: TimeOfDay) => {
    paintSky(t);
    stars.visible = t === 'night';
    const glowK = t === 'night' ? 1 : t === 'dusk' ? 0.75 : 0;
    for (const m of Object.values(facadeMats)) m.emissiveIntensity = glowK;
    const pm = materials.pool as MeshBasicMaterial;
    pm.opacity = t === 'night' ? 0.55 : t === 'dusk' ? 0.32 : 0;
    if (poolMesh) poolMesh.visible = t !== 'day';
    // shop windows: dark glass by day, lit at night (the colour multiplies the vertex colour)
    if (t === 'day') (materials.lit as MeshBasicMaterial).color.setRGB(0.5, 0.56, 0.64);
    else if (t === 'dusk') (materials.lit as MeshBasicMaterial).color.setRGB(1.05, 0.95, 0.75);
    else (materials.lit as MeshBasicMaterial).color.setRGB(1.4, 1.22, 0.9);
    (materials.water as MeshLambertMaterial).color.set(t === 'night' ? '#1e3a5f' : t === 'dusk' ? '#3d6b94' : '#3b82b6');
  };
  setTime(startTime);

  const m4 = new Matrix4();
  return {
    root,
    setTime,
    update(dt: number) {
      ripple.offset.x = (ripple.offset.x + dt * 0.012) % 1;
      ripple.offset.y = (ripple.offset.y + dt * 0.006) % 1;
      if (wheel) {
        wheel.angle = (wheel.angle + dt * 0.05) % (Math.PI * 2);
        const spin = wheel.group.getObjectByName('wheel-spin');
        if (spin) spin.rotation.z = wheel.angle;
        for (let i = 0; i < WHEEL.cabins; i++) {
          const a = (i / WHEEL.cabins) * Math.PI * 2 + wheel.angle;
          m4.makeTranslation(Math.cos(a) * WHEEL.radius, Math.sin(a) * WHEEL.radius, 0);
          wheel.cabins.setMatrixAt(i, m4);
        }
        wheel.cabins.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      for (const geo of geometries) geo.dispose();
      for (const m of Object.values(materials)) m.dispose();
      for (const m of Object.values(facadeMats)) m.dispose();
      for (const m of extraMats) m.dispose();
      wheel?.cabins.dispose();
      for (const t of textures) t.dispose();
      atlas.dispose();
      root.clear();
    },
  };
}

// ------------------------------------------------------------------ pieces

/** A railing along one edge of a land cell that drops into water. */
function railing(g: Buckets, d: Dir, x0: number, z0: number, x1: number, z1: number, stone: boolean): void {
  const t = stone ? 0.2 : 0.06;
  const h = stone ? 1.0 : 1.05;
  const col = stone ? C.stone : C.metal;
  const s = g.solid;
  const seg = (ax: number, az: number, bx: number, bz: number) => {
    if (stone) {
      s.box(Math.min(ax, bx), 0, Math.min(az, bz), Math.max(ax, bx), h, Math.max(az, bz), col);
      s.box(Math.min(ax, bx) - 0.04, h, Math.min(az, bz) - 0.04, Math.max(ax, bx) + 0.04, h + 0.08, Math.max(az, bz) + 0.04, shadeRgb(col, 1.08));
      return;
    }
    s.box(Math.min(ax, bx), h - 0.06, Math.min(az, bz), Math.max(ax, bx), h, Math.max(az, bz), col);
    s.box(Math.min(ax, bx), h * 0.5 - 0.03, Math.min(az, bz), Math.max(ax, bx), h * 0.5, Math.max(az, bz), col);
    const alongX = Math.abs(bx - ax) > Math.abs(bz - az);
    for (let k = 0; k <= 2; k++) {
      const px = alongX ? ax + ((bx - ax) * k) / 2 : ax;
      const pz = alongX ? az : az + ((bz - az) * k) / 2;
      s.box(px - 0.04, 0, pz - 0.04, px + 0.04, h, pz + 0.04, col);
    }
  };
  if (d === 'n') seg(x0, z0, x1, z0 + t);
  if (d === 's') seg(x0, z1 - t, x1, z1);
  if (d === 'w') seg(x0, z0, x0 + t, z1);
  if (d === 'e') seg(x1 - t, z0, x1, z1);
}

/** A sloped awning (local frame of a face: x along it, z out), centred at `cx`, half width `hw`. */
function awning(s: GeoBuilder, cx: number, hw: number, color: RGB): void {
  s.quad([cx - hw, 3.0, 0.02], [cx + hw, 3.0, 0.02], [cx + hw, 2.55, 1.1], [cx - hw, 2.55, 1.1], color);
  s.quad([cx - hw, 2.55, 1.1], [cx + hw, 2.55, 1.1], [cx + hw, 2.3, 1.12], [cx - hw, 2.3, 1.12], shadeRgb(color, 0.8));
  for (let k = 0; k < 5; k++) {
    const a = cx - hw + (k * 2 * hw) / 5 + hw / 5 - 0.1;
    s.quad([a, 3.0, 0.03], [a + 0.2, 3.0, 0.03], [a + 0.2, 2.55, 1.11], [a, 2.55, 1.11], [0.95, 0.95, 0.95]);
  }
}

/** A ground-floor shop on a 4 m face: a lit window, a fascia with a small sign, an awning now and then. */
function shopFront(g: Buckets, d: Dir, rect: [number, number, number, number], k: number, h: number, sign: (p: [V3, V3, V3, V3], s: SignSpec) => void, word: string): void {
  if (h < 5) return;
  const ff = faceFrame(d, rect);
  inFrame([g.solid, g.lit], ff.x, 0, ff.z, ff.yaw, () => {
    g.solid.box(0.15, 0, 0, ff.len - 0.15, 0.45, 0.08, rgb('#6b7280'));
    g.lit.quad([0.4, 0.45, 0.05], [ff.len - 0.4, 0.45, 0.05], [ff.len - 0.4, 2.7, 0.05], [0.4, 2.7, 0.05], rgb(['#8fb3c9', '#9fb6a5', '#c9b38f'][k % 3]));
    g.solid.box(ff.len / 2 - 0.05, 0.45, 0.04, ff.len / 2 + 0.05, 2.7, 0.08, C.metal);
    // shelves of goods behind the glass
    for (const sy of [1.0, 1.7]) {
      g.solid.box(0.5, sy, 0.055, ff.len - 0.5, sy + 0.05, 0.07, rgb('#3f3f46'));
      for (let i = 0; i < 6; i++) {
        const gx = 0.7 + i * ((ff.len - 1.4) / 6);
        if ((k >>> (i + (sy > 1.5 ? 6 : 0))) & 1) g.solid.box(gx, sy + 0.05, 0.056, gx + 0.32, sy + 0.32, 0.068, G.awnings[(k + i) % G.awnings.length]);
      }
    }
    g.solid.box(0.1, 2.7, 0, ff.len - 0.1, 3.75, 0.16, rgb('#374151'));
    if (k % 2 === 0) awning(g.solid, ff.len / 2, ff.len / 2 - 0.3, G.awnings[k % G.awnings.length]);
  });
  const [bg, fg] = SHOP_SIGN_COLORS[k % SHOP_SIGN_COLORS.length];
  sign(facePanel(d, rect, 1.5, 2.95, 3.6, 0.17), { text: word, bg, fg });
}

/** AC units under some windows, balconies on flats (on the floors above the shop). */
function wallDetails(g: Buckets, d: Dir, rect: [number, number, number, number], h: number, style: FacadeStyle, k: number): void {
  if (style === 'glass' || style === 'old' || h < 6) return;
  const ff = faceFrame(d, rect);
  const floors = Math.floor(h / 3);
  inFrame([g.solid], ff.x, 0, ff.z, ff.yaw, () => {
    for (let f = 1; f < floors; f++) {
      const y = f * 3;
      const r = (k >>> (f % 16)) & 7;
      for (let bay = 0; bay * 4 < ff.len - 0.5; bay++) {
        const bx = bay * 4;
        if (style === 'flats' && (r + bay) % 2 === 0) {
          // a balcony: slab + railing
          g.solid.box(bx + 0.6, y - 0.05, 0, bx + 3.4, y + 0.1, 1.0, rgb('#d6d3d1'));
          g.solid.box(bx + 0.6, y + 0.1, 0.94, bx + 3.4, y + 1.05, 1.0, rgb('#cbd5e1'));
          g.solid.box(bx + 0.6, y + 0.1, 0, bx + 0.66, y + 1.05, 1.0, rgb('#cbd5e1'));
          g.solid.box(bx + 3.34, y + 0.1, 0, bx + 3.4, y + 1.05, 1.0, rgb('#cbd5e1'));
        } else if ((r + bay * 3) % 4 === 0) {
          // an AC unit on a bracket
          g.solid.box(bx + 2.3, y + 0.3, 0, bx + 3.1, y + 0.85, 0.38, G.ac);
          g.solid.box(bx + 2.38, y + 0.38, 0.381, bx + 2.68, y + 0.78, 0.39, rgb('#9ca3af'));
        }
      }
    }
  });
}

/** One hutong house cell: grey brick walls where it meets an alley, a tiled hip roof, a door / lanterns now and then. */
function hutongHouse(g: Buckets, cx: number, cz: number, cell: (x: number, z: number) => string, seed: string): void {
  const x0 = cx * CELL, z0 = cz * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
  const wallTop = HUTONG_HEIGHT - 1.0;
  const exposed = (d: Dir) => {
    const [, dx, dz] = DIRS.find((x) => x[0] === d)!;
    return !isBuildingChar(cell(cx + dx, cz + dz));
  };
  g.facade.old.box(x0, 0, z0, x1, wallTop, z1, rgb('#c9c9c6'), {
    uvScale: [4, 4.6],
    skip: { top: true, bottom: true, n: !exposed('n'), s: !exposed('s'), e: !exposed('e'), w: !exposed('w') },
  });
  const k = hash(`${seed}:u:${cx}:${cz}`);
  const tone = shadeRgb(G.hutongRoof, 0.9 + (k % 5) * 0.05);
  // the roof's ridge runs along the row of houses (along x if the neighbours east / west are houses)
  const alongX = cell(cx - 1, cz) === 'u' || cell(cx + 1, cz) === 'u' || !(cell(cx, cz - 1) === 'u' || cell(cx, cz + 1) === 'u');
  if (alongX) hipRoof(g.solid, (x0 + x1) / 2, wallTop, (z0 + z1) / 2, CELL / 2 + 0.25, CELL / 2 + 0.3, 1.0, tone);
  else {
    inFrame([g.solid], (x0 + x1) / 2, 0, (z0 + z1) / 2, Math.PI / 2, () => hipRoof(g.solid, 0, wallTop, 0, CELL / 2 + 0.25, CELL / 2 + 0.3, 1.0, tone));
  }
  for (const d of ['n', 's', 'e', 'w'] as Dir[]) {
    if (!exposed(d)) continue;
    const [, dx, dz] = DIRS.find((x) => x[0] === d)!;
    const o = cell(cx + dx, cz + dz);
    if (o !== 'a' && o !== '.' && o !== 'p' && o !== 'y') continue;
    const r = (k >>> (d.charCodeAt(0) % 8)) % 7;
    if (r > 2) continue;
    const ff = faceFrame(d, [x0, z0, x1, z1]);
    inFrame([g.solid, g.glow], ff.x, 0, ff.z, ff.yaw, () => {
      const red = r === 0 ? rgb('#7a1a14') : rgb('#5a3a22');
      // a gate: two leaves, a step, a little tiled canopy, and lanterns either side on the red ones
      g.solid.box(1.2, 0, 0, 2.8, 2.5, 0.12, red);
      g.solid.box(1.98, 0, 0.12, 2.02, 2.5, 0.13, shadeRgb(red, 0.6));
      g.solid.box(1.0, 0, 0, 3.0, 0.15, 0.45, C.stone);
      g.solid.box(0.9, 2.6, 0, 3.1, 2.75, 0.6, tone);
      for (const lx of [1.6, 2.4]) g.solid.ball(lx, 1.3, 0.15, 0.06, 0.06, 0.04, C.gold);
      if (r === 0) {
        lantern(g, 0.9, 2.25, 0.35);
        lantern(g, 3.1, 2.25, 0.35);
      }
    });
  }
}
