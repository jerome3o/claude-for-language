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

  /**
   * What the rider sees of his ride (camera space: it hangs from the camera, looking down −z): the
   * handlebars and the top of the basket / the scooter's dashboard at the bottom of the view.
   */
  handlebars(): Record<RideKind, Group> {
    const make = (kind: RideKind): Group => {
      const b = new GeoBuilder();
      const dark = rgb('#1f2937');
      // y down, −z ahead: the bar sits just above the bottom of the view
      if (kind === 'bike') {
        b.box(-0.32, -0.47, -0.8, 0.32, -0.45, -0.78, rgb('#9ca3af'));
        b.box(-0.36, -0.475, -0.805, -0.25, -0.445, -0.775, dark);
        b.box(0.25, -0.475, -0.805, 0.36, -0.445, -0.775, dark);
        b.box(-0.018, -0.7, -0.82, 0.018, -0.46, -0.79, rgb('#facc15'));
        b.box(-0.2, -0.75, -1.12, 0.2, -0.58, -0.84, rgb('#e5e7eb'));
        b.box(-0.18, -0.59, -1.1, 0.18, -0.58, -0.86, rgb('#6b7280'));
        b.ball(0.17, -0.44, -0.79, 0.02, 0.015, 0.02, rgb('#d1d5db'));
      } else {
        b.box(-0.38, -0.47, -0.8, 0.38, -0.45, -0.78, rgb('#6b7280'));
        b.box(-0.42, -0.48, -0.805, -0.3, -0.44, -0.775, dark);
        b.box(0.3, -0.48, -0.805, 0.42, -0.44, -0.775, dark);
        b.box(-0.13, -0.56, -0.86, 0.13, -0.45, -0.77, rgb('#e2e8f0'));
        b.box(-0.07, -0.5, -0.772, 0.07, -0.465, -0.768, rgb('#22d3ee'));
        for (const x of [-0.32, 0.32]) {
          b.box(x - 0.006, -0.45, -0.8, x + 0.006, -0.3, -0.79, dark);
          b.box(x - 0.05, -0.31, -0.805, x + 0.05, -0.26, -0.795, rgb('#94a3b8'));
        }
        b.box(-0.26, -0.78, -1.12, 0.26, -0.58, -0.84, rgb('#e2e8f0'));
      }
      const geo = b.build();
      const g = new Group();
      if (geo) {
        this.geometries.push(geo);
        const m = new Mesh(geo, this.material);
        m.renderOrder = 5;
        g.add(m);
      }
      g.visible = false;
      return g;
    };
    return { bike: make('bike'), scooter: make('scooter') };
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
    this.root.clear();
  }
}
