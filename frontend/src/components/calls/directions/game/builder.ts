/**
 * A tiny geometry builder for the city: every quad / box / prism of one material goes into ONE
 * BufferGeometry (one draw call per material for the whole city). Points can be placed in a local
 * frame (a prop's position + yaw). Flat shading (a normal per face) — the low-poly look, cheap.
 */
import { BufferGeometry, Color, Float32BufferAttribute } from 'three';

export type V3 = [number, number, number];
export type RGB = [number, number, number];

const colorCache = new Map<string, RGB>();
/** sRGB hex → the renderer's linear working space (cached). */
export function rgb(hex: string): RGB {
  const hit = colorCache.get(hex);
  if (hit) return hit;
  const c = new Color(hex);
  const out: RGB = [c.r, c.g, c.b];
  colorCache.set(hex, out);
  return out;
}

export function shadeRgb(c: RGB, f: number): RGB {
  return [Math.min(1, c[0] * f), Math.min(1, c[1] * f), Math.min(1, c[2] * f)];
}

interface Frame {
  cos: number;
  sin: number;
  tx: number;
  ty: number;
  tz: number;
}

export interface BoxOpts {
  /** Faces to leave out. */
  skip?: Partial<Record<'top' | 'bottom' | 'n' | 's' | 'e' | 'w', boolean>>;
  /** Side faces get UVs in metres / (u, v) — a repeating texture (facades). */
  uvScale?: [number, number];
  topColor?: RGB;
}

export class GeoBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private uv: number[] = [];
  /** Nested local frames, outermost first. */
  private frames: Frame[] = [];

  get empty(): boolean {
    return this.pos.length === 0;
  }

  /** Run `fn` with points relative to (x, y, z) turned by `yaw` (three.js rotation.y), inside any outer frame. */
  withFrame(x: number, y: number, z: number, yaw: number, fn: () => void): void {
    this.frames.push({ cos: Math.cos(yaw), sin: Math.sin(yaw), tx: x, ty: y, tz: z });
    try {
      fn();
    } finally {
      this.frames.pop();
    }
  }

  private tf(p0: V3): V3 {
    let p = p0;
    for (let i = this.frames.length - 1; i >= 0; i--) {
      const f = this.frames[i];
      p = [p[0] * f.cos + p[2] * f.sin + f.tx, p[1] + f.ty, -p[0] * f.sin + p[2] * f.cos + f.tz];
    }
    return p;
  }

  tri(a0: V3, b0: V3, c0: V3, color: RGB, uvs?: [number, number][]): void {
    const a = this.tf(a0);
    const b = this.tf(b0);
    const c = this.tf(c0);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(color[0], color[1], color[2]);
    }
    if (uvs) for (const t of uvs) this.uv.push(t[0], t[1]);
    else this.uv.push(0, 0, 0, 0, 0, 0);
  }

  /** a, b, c, d counter-clockwise seen from the front. */
  quad(a: V3, b: V3, c: V3, d: V3, color: RGB, uvs?: [[number, number], [number, number], [number, number], [number, number]]): void {
    if (uvs) {
      this.tri(a, b, c, color, [uvs[0], uvs[1], uvs[2]]);
      this.tri(a, c, d, color, [uvs[0], uvs[2], uvs[3]]);
    } else {
      this.tri(a, b, c, color);
      this.tri(a, c, d, color);
    }
  }

  /** A flat rectangle on the ground (y), facing up; `uvScale` = metres per texture tile (world-aligned UVs). */
  floor(x0: number, z0: number, x1: number, z1: number, y: number, color: RGB, uvScale?: number): void {
    if (uvScale) {
      const s = uvScale;
      this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], color, [[x0 / s, -z1 / s], [x1 / s, -z1 / s], [x1 / s, -z0 / s], [x0 / s, -z0 / s]]);
    } else this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], color);
  }

  /** Number of triangles so far (diagnostics). */
  get triangles(): number {
    return this.pos.length / 9;
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: RGB, o: BoxOpts = {}): void {
    const sk = o.skip ?? {};
    const uvs = (h0: number, h1: number): [[number, number], [number, number], [number, number], [number, number]] | undefined => {
      if (!o.uvScale) return undefined;
      const [su, sv] = o.uvScale;
      return [[h0 / su, y0 / sv], [h1 / su, y0 / sv], [h1 / su, y1 / sv], [h0 / su, y1 / sv]];
    };
    const top = o.topColor ?? color;
    if (!sk.s) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, uvs(x0, x1));
    if (!sk.n) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, uvs(x1, x0));
    if (!sk.e) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, uvs(z1, z0));
    if (!sk.w) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, uvs(z0, z1));
    if (!sk.top) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top);
    if (!sk.bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color);
  }

  /** A box centred on (cx, cz) in the current frame: half sizes. */
  cbox(cx: number, y0: number, cz: number, hx: number, h: number, hz: number, color: RGB, o: BoxOpts = {}): void {
    this.box(cx - hx, y0, cz - hz, cx + hx, y0 + h, cz + hz, color, o);
  }

  /** An upright n-sided prism (a cylinder / cone when rTop differs). */
  prism(cx: number, cz: number, y0: number, y1: number, r: number, sides: number, color: RGB, rTop = r, caps = true): void {
    const ring = (rr: number, y: number): V3[] => Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      return [cx + Math.cos(a) * rr, y, cz + Math.sin(a) * rr];
    });
    const lo = ring(r, y0);
    const hi = ring(rTop, y1);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.quad(lo[j], lo[i], hi[i], hi[j], color);
    }
    if (caps && rTop > 0) for (let i = 1; i < sides - 1; i++) this.tri(hi[0], hi[i + 1], hi[i], color);
  }

  /** A low-poly ball (an octahedron) — tree crowns, lamp heads. */
  ball(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, color: RGB): void {
    const t: V3 = [cx, cy + ry, cz];
    const b: V3 = [cx, cy - ry, cz];
    const ring: V3[] = [[cx + rx, cy, cz], [cx, cy, cz - rz], [cx - rx, cy, cz], [cx, cy, cz + rz]];
    for (let i = 0; i < 4; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % 4];
      this.tri(p, q, t, color);
      this.tri(q, p, b, color);
    }
  }

  /** A wheel / disc standing up, its axis along local x. */
  wheel(cx: number, cy: number, cz: number, r: number, w: number, color: RGB, sides = 8): void {
    const pts = (x: number): V3[] => Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      return [x, cy + Math.sin(a) * r, cz + Math.cos(a) * r];
    });
    const L = pts(cx - w / 2);
    const R = pts(cx + w / 2);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.quad(L[i], L[j], R[j], R[i], color);
    }
    for (let i = 1; i < sides - 1; i++) {
      this.tri(R[0], R[i], R[i + 1], color);
      this.tri(L[0], L[i + 1], L[i], color);
    }
  }

  build(): BufferGeometry | null {
    if (this.pos.length === 0) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}
