/**
 * 🧭 Directions: ambient life — people walking the pavements, alleys and market streets, cars,
 * buses and delivery scooters driving the roads (on the right), stopping at red lights and for the
 * walker. Ambience only: each screen runs its own (the two players needn't agree), nothing here
 * touches the walker's movement rules — he walks through people (they stop and step aside), cars
 * stop for him. Cheap by design: a handful of instanced meshes (one draw call each), capped counts,
 * a few multiplications per figure per frame; the engine doesn't call `update` while paused.
 */
import {
  BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  type Material,
} from 'three';
import { CELL, type CityWorld } from '@shared/directions/world';
import { GeoBuilder, rgb, type RGB } from './builder';
import { C, carShape, scooterShape } from './props';

export interface Person {
  x: number;
  z: number;
  yaw: number;
}

export interface Life {
  root: Group;
  update(dt: number, t: number, walker: { x: number; y: number; z: number }): void;
  /** The nearest person within `max` metres of (x, z) (to ask the way), or null. */
  nearestPerson(x: number, z: number, max: number): Person | null;
  /** That person stops and looks at the walker for a few seconds (`now` in the same clock as `update`'s t). */
  attend(p: Person, now: number): void;
  counts: { people: number; vehicles: number };
  dispose(): void;
}

// ------------------------------------------------------------------ people

const SHIRTS = ['#ef4444', '#3b82f6', '#f8fafc', '#111827', '#f59e0b', '#10b981', '#8b5cf6', '#ec4899', '#64748b', '#0ea5e9', '#a3e635', '#f97316'];
const PANTS = ['#1f2937', '#374151', '#1e3a8a', '#44403c', '#0f172a', '#78716c'];
const WALKABLE = new Set(['.', 'p', 'n', 'a', 'y', 'z', 'b']);

interface Walker {
  ax: number; az: number; bx: number; bz: number;
  cx: number; cz: number; px: number; pz: number;
  t: number; len: number; speed: number; off: number;
  phase: number; idle: boolean; pause: number; yaw: number;
  x: number; z: number;
}

function personParts(): { torso: GeoBuilder; head: GeoBuilder; leg: GeoBuilder } {
  const torso = new GeoBuilder();
  torso.cbox(0, 0.88, 0, 0.21, 0.62, 0.13, [1, 1, 1]);
  torso.cbox(-0.27, 0.95, 0, 0.06, 0.52, 0.07, [1, 1, 1]);
  torso.cbox(0.27, 0.95, 0, 0.06, 0.52, 0.07, [1, 1, 1]);
  const head = new GeoBuilder();
  head.cbox(0, 1.5, 0, 0.06, 0.08, 0.06, rgb('#e0b08a'));
  head.cbox(0, 1.57, 0, 0.12, 0.2, 0.13, rgb('#e0b08a'));
  head.cbox(0, 1.72, -0.01, 0.13, 0.08, 0.14, rgb('#1c1917'));
  head.cbox(-0.27, 0.86, 0, 0.055, 0.08, 0.06, rgb('#e0b08a'));
  head.cbox(0.27, 0.86, 0, 0.055, 0.08, 0.06, rgb('#e0b08a'));
  const leg = new GeoBuilder();
  leg.cbox(0, -0.9, 0, 0.08, 0.88, 0.09, [1, 1, 1]);
  leg.cbox(0, -0.9, 0.04, 0.085, 0.07, 0.13, rgb('#262626'));
  return { torso, head, leg };
}

// ------------------------------------------------------------------ traffic

interface Lane {
  /** Start and end in world metres along the lane's axis. */
  a: number;
  b: number;
  /** +1 / −1: the direction of travel along the axis. */
  dir: 1 | -1;
  axis: 'x' | 'z';
  /** The lane's centre line on the other axis. */
  line: number;
  /** Junction spans [from, to] along the axis (cars stop before them on red). */
  junctions: [number, number][];
}

type Kind = 'car' | 'bus' | 'scooter';
interface Vehicle {
  lane: Lane;
  kind: Kind;
  s: number; // position along the axis
  speed: number;
  v: number;
  color: number;
  hidden: number;
  slot: number;
}

const CAR_COLORS = ['#f8fafc', '#e5e7eb', '#111827', '#9ca3af', '#dc2626', '#1d4ed8', '#334155', '#f59e0b', '#0f766e', '#7c2d12'];
const LEN: Record<Kind, number> = { car: 4.3, bus: 11, scooter: 1.8 };

function findLanes(w: CityWorld): Lane[] {
  const grid = w.def.grid;
  const cell = (x: number, z: number) => grid[z]?.[x] ?? ' ';
  const road = (c: string) => c === 'r' || c === 'z';
  const lanes: Lane[] = [];
  const scan = (axis: 'x' | 'z') => {
    const outer = axis === 'x' ? w.rows : w.cols;
    const inner = axis === 'x' ? w.cols : w.rows;
    const at = (o: number, i: number) => (axis === 'x' ? cell(i, o) : cell(o, i));
    for (let o = 0; o < outer; o++) {
      let i = 0;
      while (i < inner) {
        if (!road(at(o, i))) {
          i++;
          continue;
        }
        let j = i;
        while (j < inner && road(at(o, j))) j++;
        const len = j - i;
        if (len >= 6) {
          // Which side of the road is this row / column? Count the cells whose neighbour on each side is not road.
          let before = 0;
          let after = 0;
          for (let k = i; k < j; k++) {
            if (!road(at(o - 1, k))) before++;
            if (!road(at(o + 1, k))) after++;
          }
          const half = len * 0.5;
          // Drive on the right: along +x, the right is +z (south); along +z (south), the right is −x (west).
          let dir: 1 | -1 | 0 = 0;
          if (axis === 'x') dir = after > half ? 1 : before > half ? -1 : 0;
          else dir = before > half ? 1 : after > half ? -1 : 0;
          if (dir !== 0) {
            const junctions: [number, number][] = [];
            let k = i;
            while (k < j) {
              const cross = road(at(o - 1, k)) && road(at(o + 1, k));
              if (!cross) {
                k++;
                continue;
              }
              let m = k;
              while (m < j && road(at(o - 1, m)) && road(at(o + 1, m))) m++;
              if (m - k >= 2) junctions.push([k * CELL, m * CELL]);
              k = m;
            }
            lanes.push({ a: i * CELL, b: j * CELL, dir, axis, line: o * CELL + CELL / 2, junctions });
          }
        }
        i = j;
      }
    }
  };
  scan('x');
  scan('z');
  return lanes;
}

/** Red or green for traffic along an axis: one cycle for the whole city (26 s). */
function green(axis: 'x' | 'z', t: number): boolean {
  const k = t % 26;
  return axis === 'x' ? k < 11 : k >= 13 && k < 24;
}

// ------------------------------------------------------------------ build

export function buildLife(w: CityWorld): Life {
  let seed = 2166136261;
  for (const ch of `${w.def.id}:life`) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619) >>> 0;
  const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 13), 1274126177) >>> 0) / 4294967296);
  const grid = w.def.grid;
  const cell = (x: number, z: number) => grid[z]?.[x] ?? ' ';
  const walkable = (x: number, z: number) => WALKABLE.has(cell(x, z));

  const root = new Group();
  root.name = 'life';
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const meshes: InstancedMesh[] = [];
  const mk = (b: GeoBuilder, mat: Material, n: number, colors: boolean): InstancedMesh => {
    const geo = b.build() ?? new BufferGeometry();
    geometries.push(geo);
    const m = new InstancedMesh(geo, mat, Math.max(1, n));
    m.count = n;
    m.frustumCulled = false;
    if (colors) for (let i = 0; i < n; i++) m.setColorAt(i, new Color(1, 1, 1));
    meshes.push(m);
    root.add(m);
    return m;
  };
  const lambert = new MeshLambertMaterial({ vertexColors: true });
  const basic = new MeshBasicMaterial({ vertexColors: true });
  materials.push(lambert, basic);

  // ---- people
  const cells: [number, number][] = [];
  for (let z = 0; z < w.rows; z++) for (let x = 0; x < w.cols; x++) if (walkable(x, z) && cell(x, z) !== 'z') cells.push([x, z]);
  const nPeople = Math.max(10, Math.min(56, Math.round(cells.length / 9)));
  const people: Walker[] = [];
  const nbrs = (x: number, z: number) => ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dz]) => [x + dx, z + dz] as [number, number]).filter(([a, b]) => walkable(a, b));
  for (let i = 0; i < nPeople && cells.length; i++) {
    const [cx, cz] = cells[Math.floor(rnd() * cells.length)];
    const p: Walker = {
      ax: 0, az: 0, bx: 0, bz: 0, cx, cz, px: cx, pz: cz, t: 0, len: 1, speed: 1.0 + rnd() * 0.6, off: (rnd() - 0.5) * 2.2,
      phase: rnd() * 10, idle: rnd() < 0.14, pause: 0, yaw: rnd() * Math.PI * 2, x: cx * CELL + 2, z: cz * CELL + 2,
    };
    p.ax = p.bx = p.x;
    p.az = p.bz = p.z;
    pickNext(p, true);
    p.t = rnd() * p.len;
    people.push(p);
  }
  function pickNext(p: Walker, first = false) {
    const options = nbrs(p.cx, p.cz);
    let choice = options.filter(([a, b]) => a !== p.px || b !== p.pz);
    if (choice.length === 0) choice = options;
    if (choice.length === 0) {
      p.idle = true;
      return;
    }
    // Keep going straight more often than turning.
    const dx = p.cx - p.px;
    const dz = p.cz - p.pz;
    const straight = choice.find(([a, b]) => a - p.cx === dx && b - p.cz === dz);
    const [nx, nz] = straight && rnd() < 0.6 ? straight : choice[Math.floor(rnd() * choice.length)];
    const ux = nx - p.cx;
    const uz = nz - p.cz;
    // Walk on a lateral offset (people don't all walk down the middle).
    const ox = -uz * p.off;
    const oz = ux * p.off;
    p.ax = first ? p.cx * CELL + 2 + ox : p.bx;
    p.az = first ? p.cz * CELL + 2 + oz : p.bz;
    p.bx = nx * CELL + 2 + ox;
    p.bz = nz * CELL + 2 + oz;
    // stay inside narrow cells: clamp the offset in a 4 m alley
    p.len = Math.max(0.5, Math.hypot(p.bx - p.ax, p.bz - p.az));
    p.t = 0;
    p.px = p.cx;
    p.pz = p.cz;
    p.cx = nx;
    p.cz = nz;
  }
  const parts = personParts();
  const torso = mk(parts.torso, lambert, people.length, true);
  const heads = mk(parts.head, lambert, people.length, false);
  const legL = mk(parts.leg, lambert, people.length, true);
  const legR = mk(parts.leg, lambert, people.length, true);
  people.forEach((_, i) => {
    torso.setColorAt(i, new Color(SHIRTS[Math.floor(rnd() * SHIRTS.length)]));
    const pc = new Color(PANTS[Math.floor(rnd() * PANTS.length)]);
    legL.setColorAt(i, pc);
    legR.setColorAt(i, pc);
  });
  for (const m of [torso, legL, legR]) if (m.instanceColor) m.instanceColor.needsUpdate = true;

  // ---- traffic
  const lanes = findLanes(w);
  const vehicles: Vehicle[] = [];
  const total = lanes.reduce((s, l) => s + (l.b - l.a), 0);
  const nVehicles = Math.min(22, Math.round(total / 32));
  const longest = [...lanes].sort((p, q) => q.b - q.a - (p.b - p.a));
  let busCount = 0;
  for (let i = 0; i < nVehicles && lanes.length; i++) {
    const lane = lanes[i % lanes.length];
    const bus = busCount < 2 && lane === longest[busCount] && lane.b - lane.a >= 90;
    const kind: Kind = bus ? 'bus' : rnd() < 0.28 ? 'scooter' : 'car';
    if (bus) busCount++;
    const speed = kind === 'bus' ? 6.5 : kind === 'scooter' ? 5.5 + rnd() * 2 : 7.5 + rnd() * 3;
    const s = lane.a + rnd() * (lane.b - lane.a);
    vehicles.push({ lane, kind, s, speed, v: speed, color: Math.floor(rnd() * CAR_COLORS.length), hidden: 0, slot: 0 });
  }
  const byKind = (k: Kind) => vehicles.filter((v) => v.kind === k);
  const cars = byKind('car');
  const buses = byKind('bus');
  const scooters = byKind('scooter');
  cars.forEach((v, i) => (v.slot = i));
  buses.forEach((v, i) => (v.slot = i));
  scooters.forEach((v, i) => (v.slot = i));
  const carBody = new GeoBuilder();
  carBody.cbox(0, 0.3, 0, 0.9, 0.62, 2.1, [1, 1, 1]);
  carBody.cbox(0, 1.46, -0.15, 0.74, 0.03, 1.0, [1, 1, 1]);
  const carLights = new GeoBuilder();
  carShape(new GeoBuilder(), carLights, [1, 1, 1]);
  const carBodyM = mk(carBody, lambert, cars.length, true);
  const carRestM = mk(carParts(), lambert, cars.length, false);
  const carLightM = mk(carLights, basic, cars.length, false);
  cars.forEach((v) => carBodyM.setColorAt(v.slot, new Color(CAR_COLORS[v.color])));
  if (carBodyM.instanceColor) carBodyM.instanceColor.needsUpdate = true;
  const busB = new GeoBuilder();
  busB.cbox(0, 0.4, 0, 1.25, 2.7, 5.5, rgb('#16a34a'));
  busB.cbox(0, 1.6, 0, 1.27, 0.9, 5.2, rgb('#1e293b'));
  busB.cbox(0, 3.1, 0, 1.2, 0.1, 5.3, rgb('#f8fafc'));
  for (const [wx, wz] of [[-1.15, 3.8], [1.15, 3.8], [-1.15, -3.8], [1.15, -3.8]]) busB.wheel(wx, 0.45, wz, 0.45, 0.3, C.dark);
  const busL = new GeoBuilder();
  busL.cbox(-0.8, 0.8, 5.51, 0.22, 0.14, 0.01, rgb('#fff7d6'));
  busL.cbox(0.8, 0.8, 5.51, 0.22, 0.14, 0.01, rgb('#fff7d6'));
  busL.cbox(0, 2.75, 5.51, 0.9, 0.18, 0.01, rgb('#fbbf24'));
  const busM = mk(busB, lambert, buses.length, false);
  const busLM = mk(busL, basic, buses.length, false);
  const sc = new GeoBuilder();
  scooterShape(sc, rgb('#e2e8f0'));
  rider(sc);
  const scM = mk(sc, lambert, scooters.length, false);

  // ---- per frame
  const obj = new Object3D();
  const m4 = new Matrix4();
  const hip = new Matrix4();
  const swing = new Matrix4();
  const place = (m: InstancedMesh, i: number, x: number, y: number, z: number, yaw: number, scale = 1) => {
    obj.position.set(x, y, z);
    obj.rotation.set(0, yaw, 0);
    obj.scale.setScalar(scale);
    obj.updateMatrix();
    m.setMatrixAt(i, obj.matrix);
  };
  const attentive = new Map<Walker, number>();

  function update(dt: number, t: number, me: { x: number; y: number; z: number }) {
    const d = Math.min(0.1, Math.max(0, dt));
    // people
    people.forEach((p, i) => {
      const toMe = Math.hypot(p.x - me.x, p.z - me.z);
      const near = toMe < 1.1 && Math.abs(me.y) < 1.5;
      const att = attentive.get(p);
      let moving = !p.idle && p.pause <= 0 && !near && !(att && att > t);
      if (p.pause > 0) p.pause -= d;
      if (moving) {
        p.t += p.speed * d;
        if (p.t >= p.len) {
          pickNext(p);
          if (rnd() < 0.04) p.pause = 2 + rnd() * 4;
        }
        const k = Math.min(1, p.t / p.len);
        p.x = p.ax + (p.bx - p.ax) * k;
        p.z = p.az + (p.bz - p.az) * k;
        const want = Math.atan2(p.bx - p.ax, p.bz - p.az); // a figure's front is its local +z
        p.yaw = turnTo(p.yaw, want, d * 6);
      } else if (near) {
        // step aside from the walker
        const ax = (p.x - me.x) / (toMe || 1);
        const az = (p.z - me.z) / (toMe || 1);
        p.x += ax * d * 0.6;
        p.z += az * d * 0.6;
        moving = false;
      }
      if (att && att > t) p.yaw = turnTo(p.yaw, Math.atan2(me.x - p.x, me.z - p.z), d * 8);
      const sw = moving ? Math.sin(t * p.speed * 5.2 + p.phase) * 0.5 : 0;
      place(torso, i, p.x, 0, p.z, p.yaw);
      place(heads, i, p.x, 0, p.z, p.yaw);
      for (const [m, side, sgn] of [[legL, -0.1, 1], [legR, 0.1, -1]] as const) {
        obj.position.set(p.x, 0, p.z);
        obj.rotation.set(0, p.yaw, 0);
        obj.scale.setScalar(1);
        obj.updateMatrix();
        hip.makeTranslation(side, 0.9, 0);
        swing.makeRotationX(sw * sgn);
        m4.copy(obj.matrix).multiply(hip).multiply(swing);
        m.setMatrixAt(i, m4);
      }
    });
    for (const m of [torso, heads, legL, legR]) m.instanceMatrix.needsUpdate = true;

    // traffic
    for (const v of vehicles) {
      const L = v.lane;
      const len = LEN[v.kind];
      const front = v.s + (L.dir * len) / 2;
      let target = v.speed;
      // the car ahead in the same lane
      for (const o of vehicles) {
        if (o === v || o.lane !== L || o.hidden > 0) continue;
        const gap = (o.s - v.s) * L.dir - (LEN[o.kind] + len) / 2;
        if (gap > -0.5 && gap < 6) target = Math.min(target, Math.max(0, (gap - 2) * 1.5));
      }
      // red light: stop before the junction
      if (!green(L.axis, t)) {
        for (const [j0, j1] of L.junctions) {
          const entry = L.dir > 0 ? j0 : j1;
          const dist = (entry - front) * L.dir;
          if (dist > 0.3 && dist < 9) target = Math.min(target, Math.max(0, (dist - 1.2) * 1.2));
        }
      }
      // the walker in the lane ahead
      const lx = L.axis === 'x' ? me.x : me.z;
      const lat = L.axis === 'x' ? me.z : me.x;
      const ahead = (lx - front) * L.dir;
      if (Math.abs(me.y) < 1.5 && Math.abs(lat - laneLine(v)) < 1.7 && ahead > -len && ahead < 9) target = Math.min(target, Math.max(0, (ahead - 1.5) * 1.5));
      v.v += Math.max(-8 * d, Math.min(3 * d, target - v.v));
      if (v.v < 0) v.v = 0;
      if (v.hidden > 0) {
        v.hidden -= d;
        if (v.hidden <= 0) {
          // back in at the start when it is clear
          const start = L.dir > 0 ? L.a - 2 : L.b + 2;
          const clear = vehicles.every((o) => o === v || o.lane !== L || Math.abs(o.s - start) > 10);
          if (clear) v.s = start;
          else v.hidden = 1;
        }
      } else {
        v.s += v.v * d * L.dir;
        if ((L.dir > 0 && v.s > L.b + 2) || (L.dir < 0 && v.s < L.a - 2)) v.hidden = 1 + rnd() * 3;
      }
      const edge = Math.min(v.s - (L.a - 2), L.b + 2 - v.s);
      const scale = v.hidden > 0 ? 0 : Math.max(0, Math.min(1, edge / 3));
      const x = L.axis === 'x' ? v.s : laneLine(v);
      const z = L.axis === 'x' ? laneLine(v) : v.s;
      const yaw = L.axis === 'x' ? (L.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : L.dir > 0 ? 0 : Math.PI;
      if (v.kind === 'car') {
        place(carBodyM, v.slot, x, 0, z, yaw, scale);
        place(carRestM, v.slot, x, 0, z, yaw, scale);
        place(carLightM, v.slot, x, 0, z, yaw, scale);
      } else if (v.kind === 'bus') {
        place(busM, v.slot, x, 0, z, yaw, scale);
        place(busLM, v.slot, x, 0, z, yaw, scale);
      } else place(scM, v.slot, x, 0, z, yaw, scale);
    }
    for (const m of [carBodyM, carRestM, carLightM, busM, busLM, scM]) m.instanceMatrix.needsUpdate = true;
  }
  /** Cars keep to the middle of their lane, scooters to its right-hand edge. */
  function laneLine(v: Vehicle): number {
    const right = v.kind === 'scooter' ? 1.1 : 0;
    // right of travel: along +x → +z; along −x → −z; along +z → −x; along −z → +x
    if (v.lane.axis === 'x') return v.lane.line + right * v.lane.dir;
    return v.lane.line - right * v.lane.dir;
  }

  update(0, 0, { x: -1e4, y: 0, z: -1e4 });

  return {
    root,
    update,
    counts: { people: people.length, vehicles: vehicles.length },
    nearestPerson(x, z, max) {
      let best: Walker | null = null;
      let bd = max;
      for (const p of people) {
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
      return best;
    },
    attend(p, now) {
      const w = people.find((q) => q === p);
      if (w) attentive.set(w, now + 4);
    },
    dispose() {
      for (const m of meshes) m.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      root.clear();
    },
  };
}

function turnTo(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, k);
}

/** A car's parts but its body (the body is a separate, tinted instanced mesh): cabin glass, wheels, bumper. */
function carParts(): GeoBuilder {
  const r = new GeoBuilder();
  r.cbox(0, 0.92, -0.15, 0.82, 0.55, 1.15, rgb('#334155'));
  for (const [wx, wz] of [[-0.85, 1.35], [0.85, 1.35], [-0.85, -1.35], [0.85, -1.35]]) r.wheel(wx, 0.32, wz, 0.32, 0.22, C.dark);
  r.cbox(0, 0.32, 2.1, 0.86, 0.12, 0.04, C.dark);
  return r;
}

/** A rider on a scooter (sitting), with a delivery box behind. */
function rider(s: GeoBuilder): void {
  const jacket: RGB = rgb('#facc15');
  s.cbox(0, 0.85, -0.3, 0.2, 0.5, 0.13, jacket);
  s.cbox(-0.24, 1.05, 0.0, 0.05, 0.05, 0.3, jacket);
  s.cbox(0.24, 1.05, 0.0, 0.05, 0.05, 0.3, jacket);
  s.cbox(0, 1.45, -0.28, 0.13, 0.15, 0.14, rgb('#facc15'));
  s.cbox(-0.11, 0.62, -0.05, 0.07, 0.07, 0.28, rgb('#1f2937'));
  s.cbox(0.11, 0.62, -0.05, 0.07, 0.07, 0.28, rgb('#1f2937'));
  s.cbox(0, 0.78, -0.95, 0.24, 0.3, 0.24, rgb('#facc15'));
}
