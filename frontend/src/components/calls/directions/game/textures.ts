/**
 * Canvas textures for the city (made here, nothing downloaded, no brands):
 *
 * - **façades**, one per style (plain, flats, office, glass, shops, old grey brick), each with a NIGHT
 *   twin (the same windows, only the lit ones, black elsewhere) used as the emissive map — so at night
 *   the same buildings light up window by window;
 * - **ground**: asphalt / grass noise and paving tiles (near white: the vertex colour tints them);
 * - **water**: a soft ripple that the scene scrolls;
 * - ONE atlas holding every sign (plain Chinese words), redrawn once the Chinese font is in.
 *
 * Each is owned by the scene that made it and disposed with it.
 */
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import type { FacadeStyle } from '@shared/directions/world';

const FONT_STACK = '"Noto Sans SC Variable", "Noto Sans SC", "Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", sans-serif';

function canvas(w: number, h: number): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext('2d') };
}

function seeded(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function tex(c: HTMLCanvasElement, repeat = true): CanvasTexture {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** How many metres one façade tile covers (u across, v up): the scene's UV scale per style. */
export const FACADE_TILE: Record<FacadeStyle, [number, number]> = {
  plain: [8, 12],
  flats: [8, 12],
  office: [8, 12],
  glass: [8, 16],
  shops: [8, 12],
  old: [4, 4.6],
};

export interface FacadeTextures {
  day: CanvasTexture;
  night: CanvasTexture;
}

const WARM = ['#ffe8a8', '#ffd98a', '#fff1c9', '#ffcf7a'];
const COOL = ['#e8f1ff', '#d6e6ff', '#f4f7ff'];

/** A façade style's day texture and its night (lit windows) twin. */
export function facadeTextures(style: FacadeStyle): FacadeTextures {
  const S = 256;
  const d = canvas(S, S);
  const n = canvas(S, S);
  const a = d.ctx;
  const b = n.ctx;
  const rnd = seeded({ plain: 7, flats: 11, office: 13, glass: 17, shops: 19, old: 23 }[style]);
  if (a && b) {
    b.fillStyle = '#000';
    b.fillRect(0, 0, S, S);
    const lit = (x: number, y: number, w: number, h: number, p: number, cool = false) => {
      if (rnd() > p) return;
      const pal = cool ? COOL : WARM;
      b.fillStyle = pal[Math.floor(rnd() * pal.length)];
      b.fillRect(x, y, w, h);
      // a curtain half drawn
      if (rnd() > 0.6) {
        b.fillStyle = 'rgba(0,0,0,0.45)';
        b.fillRect(x, y, w * (0.3 + rnd() * 0.3), h);
      }
    };
    if (style === 'old') {
      // Grey brick, a lattice window: 4 m × 4.6 m.
      a.fillStyle = '#d9d9d6';
      a.fillRect(0, 0, S, S);
      for (let row = 0; row < 32; row++) {
        const y = row * 8;
        for (let col = -1; col < 17; col++) {
          const x = col * 16 + (row % 2 ? 8 : 0);
          const v = 200 + Math.floor(rnd() * 40);
          a.fillStyle = `rgb(${v},${v},${v + 4})`;
          a.fillRect(x + 1, y + 1, 14, 6);
        }
      }
      // base course of darker stone
      a.fillStyle = '#9b9b98';
      a.fillRect(0, S - 30, S, 30);
      // lattice window
      const wx = 78, wy = 70, ww = 100, wh = 86;
      a.fillStyle = '#5b3a22';
      a.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
      a.fillStyle = '#e9dcc0';
      a.fillRect(wx, wy, ww, wh);
      a.strokeStyle = '#5b3a22';
      a.lineWidth = 3;
      for (let k = 1; k < 5; k++) {
        a.beginPath();
        a.moveTo(wx + (ww * k) / 5, wy);
        a.lineTo(wx + (ww * k) / 5, wy + wh);
        a.stroke();
      }
      for (let k = 1; k < 4; k++) {
        a.beginPath();
        a.moveTo(wx, wy + (wh * k) / 4);
        a.lineTo(wx + ww, wy + (wh * k) / 4);
        a.stroke();
      }
      b.fillStyle = '#ffc56b';
      b.fillRect(wx, wy, ww, wh);
      b.fillStyle = 'rgba(0,0,0,0.6)';
      for (let k = 1; k < 5; k++) b.fillRect(wx + (ww * k) / 5 - 1.5, wy, 3, wh);
      for (let k = 1; k < 4; k++) b.fillRect(wx, wy + (wh * k) / 4 - 1.5, ww, 3);
    } else if (style === 'glass') {
      // Curtain wall: 6 × 4 panels, sky reflected (lighter at the top of each panel).
      const cols = 6;
      const rows = 4;
      const pw = S / cols;
      const ph = S / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const g = a.createLinearGradient(0, r * ph, 0, (r + 1) * ph);
          const k = rnd();
          g.addColorStop(0, k > 0.5 ? '#b9d3ea' : '#a9c6e0');
          g.addColorStop(1, k > 0.5 ? '#6f8fae' : '#5f7f9f');
          a.fillStyle = g;
          a.fillRect(c * pw, r * ph, pw, ph);
          lit(c * pw + 2, r * ph + 2, pw - 4, ph - 4, 0.55, true);
        }
      }
      a.fillStyle = '#d7dde3';
      for (let c = 0; c <= cols; c++) a.fillRect(c * pw - 1.5, 0, 3, S);
      for (let r = 0; r <= rows; r++) a.fillRect(0, r * ph - 3, S, 6);
    } else if (style === 'office') {
      a.fillStyle = '#f2efe9';
      a.fillRect(0, 0, S, S);
      for (let f = 0; f < 4; f++) {
        const y = f * 64 + 16;
        const g = a.createLinearGradient(0, y, 0, y + 34);
        g.addColorStop(0, '#9cb6cf');
        g.addColorStop(1, '#4e6a86');
        a.fillStyle = g;
        a.fillRect(0, y, S, 34);
        a.fillStyle = '#c9ced4';
        for (let k = 0; k <= 8; k++) a.fillRect(k * 32 - 1, y, 2, 34);
        for (let k = 0; k < 8; k++) lit(k * 32 + 1, y + 1, 30, 32, 0.45, true);
      }
    } else {
      // plain / flats / shops: a light wall, 4 floors × 4 bays.
      a.fillStyle = '#f4f1ea';
      a.fillRect(0, 0, S, S);
      for (let floor = 0; floor < 4; floor++) {
        for (let col = 0; col < 4; col++) {
          const x = col * 64 + 12;
          const y = floor * 64 + 14;
          const flats = style === 'flats';
          const w = flats ? (col % 2 ? 44 : 36) : 40;
          const h = flats && col % 2 ? 42 : 34;
          const k = rnd();
          a.fillStyle = '#3c4f63';
          a.fillRect(x - 2, y - 2, w + 4, h + 4);
          a.fillStyle = k > 0.82 ? '#7e95ab' : k > 0.4 ? '#5d7389' : '#43566b';
          a.fillRect(x, y, w, h);
          a.fillStyle = 'rgba(255,255,255,0.22)';
          a.fillRect(x, y, w, 5);
          a.fillStyle = '#e7e3da';
          a.fillRect(x + w / 2 - 1, y, 2, h);
          a.fillStyle = '#d6d0c4';
          a.fillRect(x - 4, y + h, w + 8, 4);
          lit(x, y, w, h, flats ? 0.55 : 0.4);
          if (flats && col % 2) {
            // a balcony railing painted over the lower part, laundry now and then
            a.fillStyle = '#cfd5db';
            a.fillRect(x - 4, y + h - 14, w + 8, 3);
            for (let r = 0; r < 7; r++) a.fillRect(x - 3 + r * 8, y + h - 14, 2, 14);
            if (rnd() > 0.5) {
              a.fillStyle = ['#ef4444', '#3b82f6', '#f59e0b', '#ffffff'][Math.floor(rnd() * 4)];
              a.fillRect(x + 6, y + 6, 10, 14);
            }
          }
        }
        a.fillStyle = 'rgba(0,0,0,0.07)';
        a.fillRect(0, floor * 64 + 62, S, 2);
      }
      if (style === 'shops') {
        // vertical sign boards now and then (no words — the real signs are geometry)
        a.fillStyle = '#b91c1c';
        a.fillRect(4, 20, 8, 90);
        a.fillStyle = '#1d4ed8';
        a.fillRect(132, 150, 8, 80);
        b.fillStyle = '#ff6b6b';
        b.fillRect(4, 20, 8, 90);
        b.fillStyle = '#6b8cff';
        b.fillRect(132, 150, 8, 80);
      }
    }
  }
  return { day: tex(d.c), night: tex(n.c) };
}

/** Near-white noise (asphalt, grass, stone): tinted by the vertex colour. One tile = 4 m. */
export function noiseTexture(): CanvasTexture {
  const S = 128;
  const { c, ctx } = canvas(S, S);
  if (ctx) {
    const img = ctx.createImageData(S, S);
    const rnd = seeded(31);
    for (let i = 0; i < S * S; i++) {
      const v = 214 + Math.floor(rnd() * 41);
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    // a few cracks / patches
    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 1;
    for (let k = 0; k < 6; k++) {
      ctx.beginPath();
      let x = rnd() * S;
      let y = rnd() * S;
      ctx.moveTo(x, y);
      for (let j = 0; j < 5; j++) {
        x += (rnd() - 0.5) * 20;
        y += (rnd() - 0.5) * 20;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  return tex(c);
}

/** Paving: 0.5 m square tiles with grout (one tile of the texture = 2 m). */
export function pavingTexture(): CanvasTexture {
  const S = 128;
  const { c, ctx } = canvas(S, S);
  if (ctx) {
    ctx.fillStyle = '#bdb8ae';
    ctx.fillRect(0, 0, S, S);
    const rnd = seeded(41);
    const n = 4;
    const t = S / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = 228 + Math.floor(rnd() * 26);
        ctx.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
        ctx.fillRect(x * t + 1.5, y * t + 1.5, t - 3, t - 3);
      }
    }
  }
  return tex(c);
}

/** Water ripples (scrolled by the scene). */
export function waterTexture(): CanvasTexture {
  const S = 128;
  const { c, ctx } = canvas(S, S);
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, S, S);
    const rnd = seeded(53);
    ctx.strokeStyle = 'rgba(40,70,110,0.18)';
    ctx.lineWidth = 2;
    for (let k = 0; k < 26; k++) {
      const x = rnd() * S;
      const y = rnd() * S;
      ctx.beginPath();
      ctx.ellipse(x, y, 10 + rnd() * 18, 2 + rnd() * 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  return tex(c);
}

/** A soft round glow (the light under a street lamp at night; a lantern's halo). */
export function glowTexture(): CanvasTexture {
  const S = 64;
  const { c, ctx } = canvas(S, S);
  if (ctx) {
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
  }
  return tex(c, false);
}

export interface SignSpec {
  text: string;
  bg: string;
  fg: string;
}

export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 16;
const SLOT_W = 512;
const SLOT_H = 128;

/** All the signs in one texture; `uv(i)` is slot i's rectangle. Redrawn once the Chinese font has loaded. */
export class SignAtlas {
  readonly texture: CanvasTexture;
  private readonly specs: SignSpec[] = [];
  private readonly c: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private disposed = false;

  constructor() {
    const { c, ctx } = canvas(SLOT_W * ATLAS_COLS, SLOT_H * ATLAS_ROWS);
    this.c = c;
    this.ctx = ctx;
    this.texture = new CanvasTexture(c);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 4;
  }

  /** Slot index for a sign (the same text + colours share a slot); −1 when the atlas is full. */
  add(s: SignSpec): number {
    const i = this.specs.findIndex((x) => x.text === s.text && x.bg === s.bg && x.fg === s.fg);
    if (i >= 0) return i;
    if (this.specs.length >= ATLAS_COLS * ATLAS_ROWS) return -1;
    this.specs.push(s);
    return this.specs.length - 1;
  }

  uv(i: number): [[number, number], [number, number], [number, number], [number, number]] {
    const col = i % ATLAS_COLS;
    const row = Math.floor(i / ATLAS_COLS);
    const u0 = col / ATLAS_COLS + 0.002;
    const u1 = (col + 1) / ATLAS_COLS - 0.002;
    const v1 = 1 - row / ATLAS_ROWS - 0.001;
    const v0 = 1 - (row + 1) / ATLAS_ROWS + 0.001;
    // a b c d = bottom-left, bottom-right, top-right, top-left
    return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  }

  draw(): void {
    const ctx = this.ctx;
    if (!ctx || this.disposed) return;
    ctx.clearRect(0, 0, this.c.width, this.c.height);
    this.specs.forEach((s, i) => {
      const x = (i % ATLAS_COLS) * SLOT_W;
      const y = Math.floor(i / ATLAS_COLS) * SLOT_H;
      const g = ctx.createLinearGradient(0, y, 0, y + SLOT_H);
      g.addColorStop(0, s.bg);
      g.addColorStop(1, shade(s.bg, 0.78));
      ctx.fillStyle = g;
      ctx.fillRect(x, y, SLOT_W, SLOT_H);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 6;
      ctx.strokeRect(x + 8, y + 8, SLOT_W - 16, SLOT_H - 16);
      let size = 84;
      ctx.font = `700 ${size}px ${FONT_STACK}`;
      const w = ctx.measureText(s.text).width;
      if (w > SLOT_W - 60) {
        size = Math.floor((size * (SLOT_W - 60)) / w);
        ctx.font = `700 ${size}px ${FONT_STACK}`;
      }
      ctx.fillStyle = s.fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 6;
      ctx.fillText(s.text, x + SLOT_W / 2, y + SLOT_H / 2 + 4);
      ctx.shadowBlur = 0;
    });
    this.texture.needsUpdate = true;
  }

  /** Draw now with whatever font is there, again once Noto Sans SC's slices for these words are in. */
  drawWithFont(): void {
    this.draw();
    const text = this.specs.map((s) => s.text).join('');
    if (typeof document === 'undefined' || !document.fonts || !text) return;
    void document.fonts
      .load(`700 84px "Noto Sans SC Variable"`, text)
      .then(() => this.draw())
      .catch(() => undefined);
  }

  dispose(): void {
    this.disposed = true;
    this.texture.dispose();
  }
}

function shade(hex: string, f: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = Math.round(((n >> 16) & 255) * f);
  const g = Math.round(((n >> 8) & 255) * f);
  const b = Math.round((n & 255) * f);
  return `rgb(${r},${g},${b})`;
}
