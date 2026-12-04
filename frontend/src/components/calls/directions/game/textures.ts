/**
 * Canvas textures for the city (made here, nothing downloaded, no brands): a window facade that
 * repeats every 8 m × 12 m (tinted per building by vertex colour), and ONE atlas holding every shop
 * sign (plain Chinese words). Each is owned by the scene that made it and disposed with it.
 */
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

const FONT_STACK = '"Noto Sans SC Variable", "Noto Sans SC", "Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", sans-serif';

function canvas(w: number, h: number): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext('2d') };
}

/** Light wall with a grid of windows: 4 floors × 4 windows per tile. */
export function facadeTexture(): CanvasTexture {
  const { c, ctx } = canvas(256, 256);
  if (ctx) {
    ctx.fillStyle = '#f4f1ea';
    ctx.fillRect(0, 0, 256, 256);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let floor = 0; floor < 4; floor++) {
      for (let col = 0; col < 4; col++) {
        const x = col * 64 + 12;
        const y = floor * 64 + 14;
        const lit = rnd();
        ctx.fillStyle = lit > 0.82 ? '#f6e7b0' : lit > 0.4 ? '#5d7389' : '#43566b';
        ctx.fillRect(x, y, 40, 34);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(x, y, 40, 6);
        ctx.fillStyle = '#d6d0c4';
        ctx.fillRect(x - 3, y + 34, 46, 4);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.06)';
      ctx.fillRect(0, floor * 64 + 62, 256, 2);
    }
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export interface SignSpec {
  text: string;
  bg: string;
  fg: string;
}

export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 8;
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
    const v1 = 1 - row / ATLAS_ROWS - 0.002;
    const v0 = 1 - (row + 1) / ATLAS_ROWS + 0.002;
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
      ctx.fillStyle = s.bg;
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
      ctx.fillText(s.text, x + SLOT_W / 2, y + SLOT_H / 2 + 4);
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
