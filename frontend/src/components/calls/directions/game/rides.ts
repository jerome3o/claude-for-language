/**
 * 🧭 Directions: the city's shared bikes (共享单车) and e-scooters (电动车). The walker gets on one
 * with E (or F) when he's next to it and off again anywhere; it stays where he left it until the
 * next round, when every ride goes back to where it was parked. Each screen keeps its own: the
 * guide's "his view" shows the ride under him from the pose's ride number (a `ghost`), not these.
 */
import { BufferGeometry, Group, Mesh, MeshLambertMaterial } from 'three';
import { CELL, RIDE, yawOf, type CityWorld, type RideDef, type RideKind } from '@shared/directions/world';
import { GeoBuilder, rgb } from './builder';
import { bikeShape, scooterShape } from './props';

export interface Ride {
  def: RideDef;
  x: number;
  z: number;
  yaw: number;
  mesh: Group;
}

function shape(kind: RideKind, color: string): BufferGeometry | null {
  const b = new GeoBuilder();
  if (kind === 'bike') bikeShape(b, rgb(color), true);
  else scooterShape(b, rgb(color));
  return b.build();
}

export class Rides {
  readonly root = new Group();
  readonly list: Ride[] = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly material = new MeshLambertMaterial({ vertexColors: true });
  /** The guide's ghost rides (one per kind), shown under his pose. */
  private readonly ghosts: Record<RideKind, Group>;

  constructor(w: CityWorld) {
    this.root.name = 'rides';
    for (const def of w.def.rides ?? []) {
      const mesh = this.meshFor(def.kind, def.color ?? (def.kind === 'bike' ? '#facc15' : '#e2e8f0'));
      const r: Ride = { def, x: 0, z: 0, yaw: 0, mesh };
      this.list.push(r);
      this.root.add(mesh);
    }
    this.ghosts = { bike: this.meshFor('bike', '#facc15'), scooter: this.meshFor('scooter', '#e2e8f0') };
    for (const g of Object.values(this.ghosts)) {
      g.visible = false;
      this.root.add(g);
    }
    this.reset();
  }

  private meshFor(kind: RideKind, color: string): Group {
    const geo = shape(kind, color);
    const g = new Group();
    if (geo) {
      this.geometries.push(geo);
      g.add(new Mesh(geo, this.material));
    }
    return g;
  }

  /** Everything back where it was parked (a new round). */
  reset(): void {
    for (const r of this.list) this.park(r, r.def.at[0] * CELL, r.def.at[1] * CELL, yawOf(r.def.face ?? 'n'));
  }

  park(r: Ride, x: number, z: number, yaw: number, y = 0): void {
    r.x = x;
    r.z = z;
    r.yaw = yaw;
    // the shape is built along +z; a ride facing yaw (camera convention: 0 = north / −z) turns by yaw + π
    r.mesh.position.set(x, y, z);
    r.mesh.rotation.set(0, yaw + Math.PI, 0);
  }

  /** The nearest parked ride within reach of (x, z), skipping the one being ridden. */
  nearest(x: number, z: number, skip: Ride | null): Ride | null {
    let best: Ride | null = null;
    let bd: number = RIDE.reach;
    for (const r of this.list) {
      if (r === skip) continue;
      const d = Math.hypot(r.x - x, r.z - z);
      if (d < bd) {
        bd = d;
        best = r;
      }
    }
    return best;
  }

  /** The guide's view: show the walker's ride (from his pose) under him, or nothing. */
  ghost(kind: RideKind | null, x: number, y: number, z: number, yaw: number): void {
    for (const [k, g] of Object.entries(this.ghosts) as [RideKind, Group][]) {
      g.visible = k === kind;
      if (k === kind) {
        g.position.set(x, y, z);
        g.rotation.set(0, yaw + Math.PI, 0);
      }
    }
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
    this.root.clear();
  }
}
