/**
 * 🧭 Directions (city walk) — the world model (docs/VIDEO_CALLS.md "In-call activities → Directions").
 *
 * A city is DATA (./cities.ts): a grid of 4 m cells (roads, pavements, buildings, water…) plus a few
 * features the grid can't say (stairs, a footbridge deck, a raised terrace, an underground passage),
 * props (traffic lights, bikes, stalls…), landmarks and the rounds' start points. `compileCity` turns
 * it into what both the game and the tests use:
 *
 * - **surfaces**: rectangles you can stand on, flat or a ramp (stairs), each with a height;
 * - **solids**: boxes you can't walk through (buildings, walls, poles, tree trunks, parked cars);
 * - a spatial index over both (one bucket per cell), so a query looks at a handful of shapes.
 *
 * Movement (`moveWalker`) is deliberately simple and can't go wrong in the ways a physics engine can:
 * the walker is a 0.3 m circle that always stands ON a surface. A step is taken only if there is a
 * surface under the new spot no more than a stair-step above the feet and no more than `maxDrop`
 * below (so you can't walk off a footbridge or into a stairwell from the side, and can never fall
 * through the world), and nothing solid is in the way at body height. A blocked step slides along
 * the wall (x then z). The same function drives the game and the reachability test, so "every
 * target can be reached from every start" is proven against the real rules.
 *
 * Coordinates: x east, z SOUTH (the map's "down"), y up; cell (cx, cz) covers
 * [cx·4, cx·4+4) × [cz·4, cz·4+4). Yaw: 0 = facing north (−z), +π/2 = facing west (three.js camera
 * convention: rotation.y).
 */

export const CELL = 4;

export type Dir = 'n' | 'e' | 's' | 'w';
export type CityLevel = 'easy' | 'medium' | 'hard' | 'expert';

/** The light a city is played in by default (the 3D view has a ☀ / 🌙 switch; ambience only). */
export type TimeOfDay = 'day' | 'dusk' | 'night';

/** A named building: every cell with its letter (one rectangle). */
export interface BuildingDef {
  color: string;
  height: number;
  /** The shop sign over its door (Chinese, drawn on a canvas — no brands). */
  sign?: { text: string; face: Dir; bg: string; fg: string };
  roof?: string;
  /** How its walls look in 3D (default `plain`): glass offices, shop fronts, flats with balconies… */
  style?: FacadeStyle;
}

/** A building's façade in 3D (ambience only). */
export type FacadeStyle = 'plain' | 'office' | 'glass' | 'shops' | 'flats' | 'old';

export type FeatureDef =
  /** Stairs: a ramp over `rect` (cells, end exclusive) whose height goes from `from` to `to` in direction `rise`. */
  | { kind: 'stairs'; rect: [number, number, number, number]; rise: Dir; from: number; to: number }
  /** A footbridge deck at height `h` (you can walk under it). */
  | { kind: 'deck'; rect: [number, number, number, number]; h: number }
  /** A raised terrace (solid down to the ground) at height `h`. */
  | { kind: 'platform'; rect: [number, number, number, number]; h: number; color: string }
  /** An underground passage: floor at `depth` (negative), roofed at street level. */
  | { kind: 'tunnel'; rect: [number, number, number, number]; depth: number };

export type PropKind =
  | 'tree' | 'bench' | 'lamp' | 'traffic_light' | 'bus_stop' | 'bike' | 'stall' | 'car' | 'bus'
  | 'kiosk' | 'fountain' | 'statue' | 'mailbox' | 'gate' | 'tower' | 'toilet' | 'umbrella'
  /** A metro entrance canopy over a stairwell (visual: its posts stand in the stairwell's walls), `text` = the exit (A / B…). */
  | 'metro'
  /** A park pavilion (亭子): four posts, a curved roof; you can walk in. */
  | 'pavilion'
  /** A gatekeeper's booth (门卫) and a car barrier arm (visual). */
  | 'guard_booth' | 'barrier'
  | 'bin' | 'planter' | 'well' | 'hoop'
  /** A string of red lanterns across the street (visual). */
  | 'lanterns'
  /** A small boat on the water (visual). */
  | 'boat'
  /** A big old tree (大槐树) in a square. */
  | 'bigtree';

export type TowerStyle = 'clock' | 'pagoda' | 'tv' | 'drum' | 'wheel' | 'glass';

/** How tall each big landmark is drawn (m) — taller than everything else, so it is seen from most places. */
export const TOWER_HEIGHT: Record<TowerStyle, number> = { clock: 34, pagoda: 38, tv: 78, drum: 32, wheel: 62, glass: 96 };
/** Half the width of each big landmark's solid footprint (m). */
export const TOWER_FOOT: Record<TowerStyle, number> = { clock: 4, pagoda: 4, tv: 4, drum: 7, wheel: 4, glass: 8 };

export interface PropDef {
  kind: PropKind;
  /** Cell coordinates (fractions allowed): the prop's centre. */
  at: [number, number];
  /** Which way it faces (its front): multiples of 90°. */
  face?: Dir;
  color?: string;
  /** stall / kiosk / gate: the words on it. */
  text?: string;
  /** tower: its style. */
  style?: TowerStyle;
  /** gate / lanterns: width across the street (cells). */
  span?: number;
}

export type LandmarkIcon =
  | 'shop' | 'bank' | 'metro' | 'park' | 'light' | 'bridge' | 'hospital' | 'book' | 'cafe' | 'food' | 'bus'
  | 'temple' | 'tree' | 'bike' | 'toilet' | 'fruit' | 'tea' | 'school' | 'tower' | 'tunnel' | 'stairs'
  | 'cinema' | 'hotel' | 'post' | 'fountain' | 'gate' | 'pharmacy' | 'market' | 'water'
  | 'roundabout' | 'wheel' | 'pavilion' | 'library' | 'pier' | 'parking' | 'milktea' | 'stall' | 'home'
  | 'kindergarten' | 'parcel' | 'basketball' | 'noodles' | 'hotpot' | 'duck' | 'bar' | 'barber' | 'repair'
  | 'well' | 'lake' | 'drum' | 'skyscraper' | 'gym';

export interface LandmarkDef {
  id: string;
  zh: string;
  pinyin: string;
  en: string;
  icon: LandmarkIcon;
  /** Where it is: a cell position (fractions allowed) … */
  at?: [number, number];
  /** … or a building letter: the spot in front of its sign. */
  building?: string;
  /** Floor height there (a footbridge deck, an underground passage). */
  y?: number;
  /** Reach radius in metres (default 3). */
  radius?: number;
  /** Shown on the guide's map (default true). */
  label?: boolean;
}

/** Something the walker can ride (E to get on / off): a shared bike (共享单车) or an e-scooter (电动车). */
export type RideKind = 'bike' | 'scooter';
export interface RideDef {
  id: string;
  kind: RideKind;
  /** Cell position (fractions allowed), on flat ground. */
  at: [number, number];
  /** Which way it points. */
  face?: Dir;
  color?: string;
}

/** Riding: speeds (m/s; Shift = fast), the eye height, how close you must be to get on. */
export const RIDE = {
  bike: { speed: 7, fast: 10, eye: 1.72 },
  scooter: { speed: 9.5, fast: 13, eye: 1.68 },
  reach: 2.4,
} as const;

/** The walker's mode in a pose (its 6th number): 0 walking, 1 on a bike, 2 on an e-scooter. */
export const RIDE_CODE: Record<'walk' | RideKind, number> = { walk: 0, bike: 1, scooter: 2 };

export interface SpawnDef {
  id: string;
  at: [number, number];
  face: Dir;
}

/** One round: get from `start` to `target` ("去银行"). */
export interface PlaceDef {
  target: string;
  start: string;
  zh: string;
  pinyin: string;
  en: string;
}

export interface CityDef {
  id: string;
  level: CityLevel;
  name_zh: string;
  name_pinyin: string;
  name_en: string;
  /** One line for the picker. */
  summary: string;
  /**
   * Rows north → south, one character per cell:
   * `.` pavement · `r` road · `z` zebra crossing · `p` plaza · `a` alley · `g` grass · `t` tree on grass ·
   * `n` pedestrian / market street · `y` park path · `~` water · `b` bridge over water (a road or
   * pavement with water on both sides is a bridge too) · `x` low wall · `h` hedge · `q` compound wall
   * (2.6 m, can't be seen over) · `_` no ground (a stairwell) · `#` a building · `u` a one-storey
   * hutong house · `A`–`Z` a named building (see `buildings`).
   */
  grid: string[];
  buildings: Record<string, BuildingDef>;
  features: FeatureDef[];
  props: PropDef[];
  landmarks: LandmarkDef[];
  spawns: SpawnDef[];
  places: PlaceDef[];
  /** The big landmark seen from most places (朝着塔走): a landmark id, also a `tower` prop. */
  beacon: string;
  /**
   * The share of the walkable city the big landmark must be seen from (tested; default 0.6). Lower only
   * where the city's point is that you can't (a hutong's walls).
   */
  beaconSeen?: number;
  /** Bikes / e-scooters to ride. */
  rides?: RideDef[];
  /** The default light (day unless said). */
  time?: TimeOfDay;
}

// ------------------------------------------------------------------ compiled world

export interface Surface {
  x0: number; z0: number; x1: number; z1: number;
  /** Height at the low end / everywhere when flat. */
  from: number;
  to: number;
  /** Ramp direction (null = flat at `from`). */
  rise: Dir | null;
  /** Solid down to `base` (stairs, a terrace): blocks from the side. */
  solid: boolean;
  base: number;
}

export interface Solid {
  x0: number; y0: number; z0: number; x1: number; y1: number; z1: number;
}

export interface Landmark {
  id: string;
  zh: string;
  pinyin: string;
  en: string;
  icon: LandmarkIcon;
  x: number;
  z: number;
  y: number;
  radius: number;
  label: boolean;
}

export interface Spawn {
  id: string;
  x: number;
  z: number;
  yaw: number;
}

export interface CityWorld {
  def: CityDef;
  width: number;
  depth: number;
  surfaces: Surface[];
  solids: Solid[];
  landmarks: Landmark[];
  spawns: Spawn[];
  /** Per cell: indices of the surfaces / solids touching it. */
  cellSurfaces: number[][];
  cellSolids: number[][];
  cols: number;
  rows: number;
  /** Named building rectangles (cells, end exclusive). */
  buildingRects: Record<string, [number, number, number, number]>;
}

export const WALKER = {
  radius: 0.3,
  /** The highest step up you can take. */
  step: 0.45,
  /** The furthest step down (more = an edge you can't walk off). */
  maxDrop: 1.0,
  bodyLow: 0.4,
  bodyHigh: 1.75,
  eye: 1.6,
  /** m/s walking / running (Shift). */
  walk: 4.2,
  run: 7.5,
  /** Largest single move inside `moveWalker`. */
  subStep: 0.2,
} as const;

export const yawOf = (d: Dir): number => (d === 'n' ? 0 : d === 'w' ? Math.PI / 2 : d === 's' ? Math.PI : -Math.PI / 2);

/** Generic `#` building height: seeded per 2×2 block so neighbours line up. */
export function genericHeight(cx: number, cz: number, seed: string): number {
  let h = 2166136261;
  const s = `${seed}:${Math.floor(cx / 2)}:${Math.floor(cz / 2)}`;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return 7 + (h % 5) * 2.5; // 7 … 17 m
}

export const isBuildingChar = (c: string) => c === '#' || c === 'u' || (c >= 'A' && c <= 'Z');
/** Cells you stand on at street level. */
const GROUND_CHARS = new Set(['.', 'r', 'z', 'p', 'a', 'g', 't', 'b', 'x', 'h', 'n', 'y', 'q']);
/** A hutong house's height (m): one storey + its roof ridge. */
export const HUTONG_HEIGHT = 4.6;
/** A compound wall's height (m). */
export const COMPOUND_WALL = 2.6;

/** Solids of a prop in its own frame (facing south / +z), metres: [x0, y0, z0, x1, y1, z1]. */
export const PROP_SOLIDS: Record<PropKind, [number, number, number, number, number, number][]> = {
  tree: [[-0.25, 0, -0.25, 0.25, 3, 0.25]],
  bench: [[-0.8, 0, -0.25, 0.8, 0.5, 0.25]],
  lamp: [[-0.1, 0, -0.1, 0.1, 5, 0.1]],
  traffic_light: [[-0.12, 0, -0.12, 0.12, 4, 0.12]],
  bus_stop: [[-1.6, 0, -0.55, 1.6, 2.6, 0.15]],
  bike: [[-0.9, 0, -0.2, 0.9, 1.0, 0.2]],
  stall: [[-1.4, 0, -0.7, 1.4, 1.0, 0.7]],
  car: [[-0.9, 0, -2.1, 0.9, 1.5, 2.1]],
  bus: [[-1.25, 0, -5.5, 1.25, 3.2, 5.5]],
  kiosk: [[-1.1, 0, -1.1, 1.1, 2.8, 1.1]],
  fountain: [[-2.4, 0, -2.4, 2.4, 0.7, 2.4]],
  statue: [[-0.8, 0, -0.8, 0.8, 3.5, 0.8]],
  mailbox: [[-0.3, 0, -0.25, 0.3, 1.2, 0.25]],
  gate: [], // pillars added per span
  tower: [[-4, 0, -4, 4, 60, 4]], // per style: TOWER_FOOT
  toilet: [[-2.5, 0, -2, 2.5, 3, 2]],
  umbrella: [[-0.08, 0, -0.08, 0.08, 2.2, 0.08]],
  metro: [],
  pavilion: [[-1.95, 0, -1.95, -1.65, 3, -1.65], [1.65, 0, -1.95, 1.95, 3, -1.65], [-1.95, 0, 1.65, -1.65, 3, 1.95], [1.65, 0, 1.65, 1.95, 3, 1.95]],
  guard_booth: [[-0.9, 0, -0.9, 0.9, 2.6, 0.9]],
  barrier: [],
  bin: [[-0.25, 0, -0.25, 0.25, 1, 0.25]],
  planter: [[-0.6, 0, -0.6, 0.6, 0.6, 0.6]],
  well: [[-0.7, 0, -0.7, 0.7, 0.8, 0.7]],
  hoop: [[-0.15, 0, -0.15, 0.15, 3.2, 0.15]],
  lanterns: [],
  boat: [],
  bigtree: [[-0.5, 0, -0.5, 0.5, 4, 0.5]],
};

/** A prop's solids in world metres. */
export function propSolids(p: PropDef): Solid[] {
  const cx = p.at[0] * CELL;
  const cz = p.at[1] * CELL;
  const local = p.kind === 'gate'
    ? (() => {
        const half = ((p.span ?? 2) * CELL) / 2;
        return [[-half - 0.35, 0, -0.35, -half + 0.35, 6, 0.35], [half - 0.35, 0, -0.35, half + 0.35, 6, 0.35]] as [number, number, number, number, number, number][];
      })()
    : p.kind === 'tower'
      ? (() => {
          const style = p.style ?? 'tv';
          const f = TOWER_FOOT[style];
          return [[-f, 0, -f, f, Math.max(60, TOWER_HEIGHT[style]), f]] as [number, number, number, number, number, number][];
        })()
      : PROP_SOLIDS[p.kind];
  return local.map(([x0, y0, z0, x1, y1, z1]) => {
    const [ax, az] = rotateLocal(x0, z0, p.face);
    const [bx, bz] = rotateLocal(x1, z1, p.face);
    return { x0: cx + Math.min(ax, bx), y0, z0: cz + Math.min(az, bz), x1: cx + Math.max(ax, bx), y1, z1: cz + Math.max(az, bz) };
  });
}

/** A prop's local point (its front facing +z / south) turned to face `face`. */
export function rotateLocal(x: number, z: number, face: Dir | undefined): [number, number] {
  switch (face) {
    case 'n': return [-x, -z];
    case 'e': return [z, -x];
    case 'w': return [-z, x];
    default: return [x, z];
  }
}

/** The yaw (three.js rotation.y) that turns a prop's local frame (front +z) to face `face`. */
export function propYaw(face: Dir | undefined): number {
  switch (face) {
    case 'n': return Math.PI;
    case 'e': return Math.PI / 2;
    case 'w': return -Math.PI / 2;
    default: return 0;
  }
}

function rectOf(cells: [number, number][]): [number, number, number, number] {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of cells) {
    x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x + 1); z1 = Math.max(z1, z + 1);
  }
  return [x0, z0, x1, z1];
}

/** Where a landmark that names a building stands: 2.5 m out from the middle of its sign's face. */
function doorSpot(rect: [number, number, number, number], face: Dir): [number, number] {
  const [x0, z0, x1, z1] = rect.map((v) => v * CELL) as [number, number, number, number];
  const mx = (x0 + x1) / 2;
  const mz = (z0 + z1) / 2;
  if (face === 'n') return [mx, z0 - 2.5];
  if (face === 's') return [mx, z1 + 2.5];
  if (face === 'e') return [x1 + 2.5, mz];
  return [x0 - 2.5, mz];
}

export function compileCity(def: CityDef): CityWorld {
  const rows = def.grid.length;
  const cols = Math.max(...def.grid.map((r) => r.length));
  const surfaces: Surface[] = [];
  const solids: Solid[] = [];
  const letterCells: Record<string, [number, number][]> = {};

  for (let cz = 0; cz < rows; cz++) {
    const row = def.grid[cz];
    for (let cx = 0; cx < cols; cx++) {
      const c = row[cx] ?? ' ';
      const x0 = cx * CELL, z0 = cz * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
      if (GROUND_CHARS.has(c)) surfaces.push({ x0, z0, x1, z1, from: 0, to: 0, rise: null, solid: false, base: 0 });
      if (c === 'x' || c === 'h' || c === 'q') solids.push({ x0, y0: 0, z0, x1, y1: c === 'h' ? 1.1 : c === 'q' ? COMPOUND_WALL : 1.2, z1 });
      if (c === 'u') solids.push({ x0, y0: -6, z0, x1, y1: HUTONG_HEIGHT, z1 });
      if (c === 't') solids.push({ x0: x0 + 1.7, y0: 0, z0: z0 + 1.7, x1: x0 + 2.3, y1: 3, z1: z0 + 2.3 });
      if (c === '#') solids.push({ x0, y0: -6, z0, x1, y1: genericHeight(cx, cz, def.id), z1 });
      if (c >= 'A' && c <= 'Z') (letterCells[c] ??= []).push([cx, cz]);
    }
  }

  const buildingRects: Record<string, [number, number, number, number]> = {};
  for (const [letter, cells] of Object.entries(letterCells)) {
    const rect = rectOf(cells);
    buildingRects[letter] = rect;
    const b = def.buildings[letter];
    solids.push({ x0: rect[0] * CELL, y0: -6, z0: rect[1] * CELL, x1: rect[2] * CELL, y1: b?.height ?? 10, z1: rect[3] * CELL });
  }

  for (const f of def.features) {
    const [x0, z0, x1, z1] = f.rect.map((v) => v * CELL) as [number, number, number, number];
    if (f.kind === 'stairs') surfaces.push({ x0, z0, x1, z1, from: f.from, to: f.to, rise: f.rise, solid: true, base: Math.min(f.from, f.to) - 0.2 });
    else if (f.kind === 'deck') surfaces.push({ x0, z0, x1, z1, from: f.h, to: f.h, rise: null, solid: false, base: f.h - 0.5 });
    else if (f.kind === 'platform') surfaces.push({ x0, z0, x1, z1, from: f.h, to: f.h, rise: null, solid: true, base: -0.2 });
    else if (f.kind === 'tunnel') surfaces.push({ x0, z0, x1, z1, from: f.depth, to: f.depth, rise: null, solid: false, base: f.depth });
  }

  for (const p of def.props) {
    if (p.kind === 'tower') {
      const s = propSolids(p)[0];
      solids.push(s);
    } else solids.push(...propSolids(p));
  }

  const landmarks: Landmark[] = def.landmarks.map((l) => {
    let x = (l.at?.[0] ?? 0) * CELL;
    let z = (l.at?.[1] ?? 0) * CELL;
    if (l.building) {
      const rect = buildingRects[l.building];
      const face = def.buildings[l.building]?.sign?.face ?? 's';
      if (rect) [x, z] = doorSpot(rect, face);
    }
    return { id: l.id, zh: l.zh, pinyin: l.pinyin, en: l.en, icon: l.icon, x, z, y: l.y ?? 0, radius: l.radius ?? 3, label: l.label !== false };
  });
  const spawns: Spawn[] = def.spawns.map((s) => ({ id: s.id, x: s.at[0] * CELL, z: s.at[1] * CELL, yaw: yawOf(s.face) }));

  const cellSurfaces: number[][] = Array.from({ length: rows * cols }, () => []);
  const cellSolids: number[][] = Array.from({ length: rows * cols }, () => []);
  const bucket = (list: number[][], i: number, x0: number, z0: number, x1: number, z1: number, pad: number) => {
    const a = Math.max(0, Math.floor((x0 - pad) / CELL));
    const b = Math.min(cols - 1, Math.floor((x1 + pad) / CELL));
    const c = Math.max(0, Math.floor((z0 - pad) / CELL));
    const d = Math.min(rows - 1, Math.floor((z1 + pad) / CELL));
    for (let cz = c; cz <= d; cz++) for (let cx = a; cx <= b; cx++) list[cz * cols + cx].push(i);
  };
  surfaces.forEach((s, i) => bucket(cellSurfaces, i, s.x0, s.z0, s.x1, s.z1, WALKER.radius + 0.01));
  solids.forEach((s, i) => bucket(cellSolids, i, s.x0, s.z0, s.x1, s.z1, WALKER.radius + 0.01));

  return { def, width: cols * CELL, depth: rows * CELL, surfaces, solids, landmarks, spawns, cellSurfaces, cellSolids, cols, rows, buildingRects };
}

// ------------------------------------------------------------------ queries

export function surfaceHeight(s: Surface, x: number, z: number): number {
  if (!s.rise || s.from === s.to) return s.from;
  let t: number;
  if (s.rise === 'e') t = (x - s.x0) / (s.x1 - s.x0);
  else if (s.rise === 'w') t = (s.x1 - x) / (s.x1 - s.x0);
  else if (s.rise === 's') t = (z - s.z0) / (s.z1 - s.z0);
  else t = (s.z1 - z) / (s.z1 - s.z0);
  t = Math.min(1, Math.max(0, t));
  return s.from + (s.to - s.from) * t;
}

function cellIndex(w: CityWorld, x: number, z: number): number {
  const cx = Math.floor(x / CELL);
  const cz = Math.floor(z / CELL);
  if (cx < 0 || cz < 0 || cx >= w.cols || cz >= w.rows) return -1;
  return cz * w.cols + cx;
}

/** The floor under (x, z) for someone whose feet are at `y`: the highest surface no more than a step up (null = none). */
export function groundAt(w: CityWorld, x: number, z: number, y: number): number | null {
  const i = cellIndex(w, x, z);
  if (i < 0) return null;
  let best: number | null = null;
  for (const si of w.cellSurfaces[i]) {
    const s = w.surfaces[si];
    if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
    const h = surfaceHeight(s, x, z);
    if (h <= y + WALKER.step && (best === null || h > best)) best = h;
  }
  return best;
}

/** Is a walker standing at (x, g, z) inside something solid? */
export function blockedAt(w: CityWorld, x: number, z: number, g: number): boolean {
  const i = cellIndex(w, x, z);
  if (i < 0) return true;
  const r = WALKER.radius;
  const lo = g + WALKER.bodyLow;
  const hi = g + WALKER.bodyHigh;
  for (const bi of w.cellSolids[i]) {
    const b = w.solids[bi];
    if (b.y1 <= lo || b.y0 >= hi) continue;
    const nx = Math.min(Math.max(x, b.x0), b.x1);
    const nz = Math.min(Math.max(z, b.z0), b.z1);
    if ((x - nx) ** 2 + (z - nz) ** 2 < r * r) return true;
  }
  for (const si of w.cellSurfaces[i]) {
    const s = w.surfaces[si];
    if (!s.solid) continue;
    const nx = Math.min(Math.max(x, s.x0), s.x1);
    const nz = Math.min(Math.max(z, s.z0), s.z1);
    if ((x - nx) ** 2 + (z - nz) ** 2 >= r * r) continue;
    const h = surfaceHeight(s, nx, nz);
    if (h > g + WALKER.step && s.base < hi) return true;
  }
  return false;
}

export interface WalkerPos {
  x: number;
  y: number;
  z: number;
}

export interface MoveOpts {
  /** On a bike / e-scooter: stairs are a wall (get off to take them). */
  ride?: boolean;
}

/** Is (x, z) on (or within the walker's radius of) a flight of stairs? */
export function onStairs(w: CityWorld, x: number, z: number): boolean {
  const i = cellIndex(w, x, z);
  if (i < 0) return false;
  const r = WALKER.radius;
  for (const si of w.cellSurfaces[i]) {
    const s = w.surfaces[si];
    if (!s.rise || s.from === s.to) continue;
    if (x > s.x0 - r && x < s.x1 + r && z > s.z0 - r && z < s.z1 + r) return true;
  }
  return false;
}

/** One small step to (nx, nz): the new position, or null when it isn't allowed. */
export function tryStep(w: CityWorld, p: WalkerPos, nx: number, nz: number, opts?: MoveOpts): WalkerPos | null {
  if (!Number.isFinite(nx) || !Number.isFinite(nz)) return null;
  if (opts?.ride && onStairs(w, nx, nz)) return null;
  const g = groundAt(w, nx, nz, p.y);
  if (g === null || g < p.y - WALKER.maxDrop) return null;
  if (blockedAt(w, nx, nz, g)) return null;
  // Keep the whole body over a floor: never stand on the very lip of a stairwell or a deck
  // (the camera would look through the wall beside it).
  const r = WALKER.radius;
  for (const [ox, oz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
    const e = groundAt(w, nx + ox, nz + oz, g);
    if (e === null || e < g - WALKER.maxDrop) return null;
  }
  return { x: nx, y: g, z: nz };
}

/** Move by (dx, dz) metres: small steps, sliding along walls. Never leaves a surface. */
export function moveWalker(w: CityWorld, p: WalkerPos, dx: number, dz: number, opts?: MoveOpts): WalkerPos {
  const dist = Math.hypot(dx, dz);
  if (!(dist > 0) || !Number.isFinite(dist)) return p;
  const n = Math.min(400, Math.ceil(dist / WALKER.subStep));
  const sx = dx / n;
  const sz = dz / n;
  let cur = p;
  for (let k = 0; k < n; k++) {
    const next = tryStep(w, cur, cur.x + sx, cur.z + sz, opts) ?? (sx !== 0 ? tryStep(w, cur, cur.x + sx, cur.z, opts) : null) ?? (sz !== 0 ? tryStep(w, cur, cur.x, cur.z + sz, opts) : null);
    if (!next) break;
    cur = next;
  }
  return cur;
}

/** Where a spawn puts the walker (on its ground). */
export function spawnPos(w: CityWorld, s: Spawn): WalkerPos {
  return { x: s.x, y: groundAt(w, s.x, s.z, 0.5) ?? 0, z: s.z };
}

/** Is a position within reach of a landmark? (on its level: a deck / a passage counts only there) */
export function atLandmark(l: Pick<Landmark, 'x' | 'z' | 'y' | 'radius'>, p: WalkerPos): boolean {
  return Math.hypot(p.x - l.x, p.z - l.z) <= l.radius && Math.abs(p.y - l.y) <= 1.6;
}

/** Can the walker stand here? (a spawn / a reset point) */
export function standable(w: CityWorld, x: number, z: number, y = 0): boolean {
  const g = groundAt(w, x, z, y + 0.5);
  return g !== null && tryStep(w, { x, y: g, z }, x, z) !== null;
}

// ------------------------------------------------------------------ the guide's notes

const DIR_ZH: Record<string, { zh: string; pinyin: string }> = {
  n: { zh: '北边', pinyin: 'běibian' },
  s: { zh: '南边', pinyin: 'nánbian' },
  e: { zh: '东边', pinyin: 'dōngbian' },
  w: { zh: '西边', pinyin: 'xībian' },
  ne: { zh: '东北边', pinyin: 'dōngběibian' },
  nw: { zh: '西北边', pinyin: 'xīběibian' },
  se: { zh: '东南边', pinyin: 'dōngnánbian' },
  sw: { zh: '西南边', pinyin: 'xīnánbian' },
};

/** Compass direction from `from` to `to` (8 ways), as a key of DIR_ZH. */
export function compassDir(from: { x: number; z: number }, to: { x: number; z: number }): string {
  const ang = Math.atan2(to.x - from.x, -(to.z - from.z)); // 0 = north, clockwise
  const k = Math.round(ang / (Math.PI / 4));
  return ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw', 'n'][(k + 8) % 8];
}

export interface NearbyNote {
  landmark: Landmark;
  /** Where the landmark is seen FROM the target: 北边 … */
  dir: { zh: string; pinyin: string; key: string };
  meters: number;
}

/** "What's around" the target for the guide: the nearest labelled landmarks, with a compass word and distance. */
export function nearbyNotes(w: CityWorld, targetId: string, max = 4): NearbyNote[] {
  const t = w.landmarks.find((l) => l.id === targetId);
  if (!t) return [];
  return w.landmarks
    .filter((l) => l.id !== t.id && l.label)
    .map((l) => ({ landmark: l, meters: Math.round(Math.hypot(l.x - t.x, l.z - t.z)) }))
    .filter((n) => n.meters > 0)
    .sort((a, b) => a.meters - b.meters)
    .slice(0, max)
    .map((n) => {
      const key = compassDir(t, n.landmark);
      return { ...n, dir: { ...DIR_ZH[key], key } };
    });
}

/** The walker's heading as a Chinese compass word (北 / 东北 …) for the HUD. */
export function headingZh(yaw: number): string {
  const facing = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
  const key = compassDir({ x: 0, z: 0 }, facing);
  return DIR_ZH[key].zh.replace('边', '');
}

// ------------------------------------------------------------------ the big landmark

/** Does the straight line a→b pass through a solid (the box `skip` excepted)? */
export function lineBlocked(w: CityWorld, a: [number, number, number], b: [number, number, number], skip?: Solid): boolean {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  for (const s of w.solids) {
    if (s === skip) continue;
    let t0 = 0;
    let t1 = 1;
    const lo = [s.x0, s.y0, s.z0];
    const hi = [s.x1, s.y1, s.z1];
    let hit = true;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-9) {
        if (a[k] < lo[k] || a[k] > hi[k]) {
          hit = false;
          break;
        }
      } else {
        let ta = (lo[k] - a[k]) / d[k];
        let tb = (hi[k] - a[k]) / d[k];
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta);
        t1 = Math.min(t1, tb);
        if (t0 > t1) {
          hit = false;
          break;
        }
      }
    }
    if (hit) return true;
  }
  return false;
}

/** The big landmark's top (where the eye looks for it) and its own solid. */
export function beaconTop(w: CityWorld): { point: [number, number, number]; solid: Solid | undefined } | null {
  const p = w.def.props.find((x) => x.kind === 'tower');
  if (!p) return null;
  const x = p.at[0] * CELL;
  const z = p.at[1] * CELL;
  const solid = w.solids.find((s) => s.x0 <= x && s.x1 >= x && s.z0 <= z && s.z1 >= z && s.y1 >= 50);
  return { point: [x, TOWER_HEIGHT[p.style ?? 'tv'] * 0.9, z], solid };
}

/** Can someone standing at `p` see the top of the big landmark? */
export function seesBeacon(w: CityWorld, p: WalkerPos): boolean {
  const top = beaconTop(w);
  if (!top) return false;
  return !lineBlocked(w, [p.x, p.y + WALKER.eye, p.z], top.point, top.solid);
}
