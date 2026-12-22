/**
 * The noise-cancelling network of "Strong" (docs/VIDEO_CALLS.md "Noise cancellation"): GTCRN
 * (Rong et al. 2024, MIT — shared/data/noise/GTCRN-LICENSE.txt), 23.5k weights, written out by hand so that it runs
 * anywhere with no runtime: the web app's AudioWorklet and, ported line by line, the Lab app
 * (`core/…/calls/noise/Gtcrn.kt`, parity-tested). `gtcrn.test.ts` checks it against the published ONNX model's
 * own output.
 *
 * One call = one 16 ms frame of a 257-bin spectrum (32 ms √Hann window, 31.25 Hz per bin, 0–8 kHz); it answers a
 * complex mask for those bins. It is causal — nothing after the frame is needed — and allocates nothing per frame.
 *
 * Weights: shared/data/noise/gtcrn.bin (little-endian float32), made from the official `gtcrn_simple.onnx` by
 * scripts/build-noise-model.py, which folds the batch norms away and turns the decoder's transposed convolutions
 * into plain ones. This file reads them in the same order.
 */

export const NOISE_BINS = 257;
/** Numbers in gtcrn.bin — anything else is not our model. */
export const NOISE_WEIGHTS = 23537;

const LOW = 65; // the first bins go in one by one …
const BANDS = 64; // … the other 192 as 64 bands on the ear's (ERB) scale
const W1 = LOW + BANDS; // 129
const W2 = 65;
const W3 = 33;
const CH = 16;
const HALF = 8;

class Reader {
  private at = 0;
  constructor(private readonly all: Float32Array) {}
  take(n: number): Float32Array {
    const out = this.all.slice(this.at, this.at + n);
    this.at += n;
    return out;
  }
  one(): number {
    return this.all[this.at++];
  }
}

const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

/** One GRU direction: gates in ONNX order (update, reset, candidate); the reset gate acts after the recurrent product. */
class Gru {
  readonly w: Float32Array;
  readonly r: Float32Array;
  readonly wb: Float32Array;
  readonly rb: Float32Array;
  private readonly next: Float32Array;
  constructor(rd: Reader, readonly input: number, readonly hidden: number) {
    this.w = rd.take(3 * hidden * input);
    this.r = rd.take(3 * hidden * hidden);
    this.wb = rd.take(3 * hidden);
    this.rb = rd.take(3 * hidden);
    this.next = new Float32Array(hidden);
  }
  /** h[ho…] ← one step on x[xo…]. */
  step(x: Float32Array, xo: number, h: Float32Array, ho: number): void {
    const { w, r, wb, rb, input, hidden, next } = this;
    for (let i = 0; i < hidden; i++) {
      let z = wb[i] + rb[i];
      let g = wb[hidden + i] + rb[hidden + i];
      let c = wb[2 * hidden + i];
      let cr = rb[2 * hidden + i];
      const wz = i * input;
      const wg = (hidden + i) * input;
      const wc = (2 * hidden + i) * input;
      for (let j = 0; j < input; j++) {
        const v = x[xo + j];
        z += w[wz + j] * v;
        g += w[wg + j] * v;
        c += w[wc + j] * v;
      }
      const rz = i * hidden;
      const rg = (hidden + i) * hidden;
      const rc = (2 * hidden + i) * hidden;
      for (let j = 0; j < hidden; j++) {
        const v = h[ho + j];
        z += r[rz + j] * v;
        g += r[rg + j] * v;
        cr += r[rc + j] * v;
      }
      z = sigmoid(z);
      next[i] = (1 - z) * Math.tanh(c + sigmoid(g) * cr) + z * h[ho + i];
    }
    for (let i = 0; i < hidden; i++) h[ho + i] = next[i];
  }
}

/** y = M x + b, `rows` × `cols`. */
class Dense {
  readonly m: Float32Array;
  readonly b: Float32Array;
  constructor(rd: Reader, readonly rows: number, readonly cols: number) {
    this.m = rd.take(rows * cols);
    this.b = rd.take(rows);
  }
  apply(x: Float32Array, xo: number, y: Float32Array, yo: number): void {
    const { m, b, rows, cols } = this;
    for (let i = 0; i < rows; i++) {
      let s = b[i];
      const o = i * cols;
      for (let j = 0; j < cols; j++) s += m[o + j] * x[xo + j];
      y[yo + i] = s;
    }
  }
}

function prelu(y: Float32Array, n: number, slope: number): void {
  for (let i = 0; i < n; i++) if (y[i] < 0) y[i] *= slope;
}

/** Channels × width, kernel 5 along the frequency axis, stride 2 — down (encoder) or up (decoder). */
class Conv5 {
  readonly k: Float32Array;
  readonly b: Float32Array;
  constructor(rd: Reader, readonly out: number, readonly inp: number, readonly groups: number) {
    this.k = rd.take(out * (inp / groups) * 5);
    this.b = rd.take(out);
  }
  down(x: Float32Array, wx: number, y: Float32Array, wy: number): void {
    const { k, b, out, inp, groups } = this;
    const gi = inp / groups;
    const go = out / groups;
    for (let o = 0; o < out; o++) {
      const first = Math.floor(o / go) * gi;
      const yo = o * wy;
      for (let f = 0; f < wy; f++) y[yo + f] = b[o];
      for (let c = 0; c < gi; c++) {
        const xo = (first + c) * wx;
        const ko = (o * gi + c) * 5;
        const k0 = k[ko], k1 = k[ko + 1], k2 = k[ko + 2], k3 = k[ko + 3], k4 = k[ko + 4];
        y[yo] += k2 * x[xo] + k3 * x[xo + 1] + k4 * x[xo + 2];
        for (let f = 1; f < wy - 1; f++) {
          const p = xo + 2 * f;
          y[yo + f] += k0 * x[p - 2] + k1 * x[p - 1] + k2 * x[p] + k3 * x[p + 1] + k4 * x[p + 2];
        }
        const p = xo + 2 * (wy - 1);
        y[yo + wy - 1] += k0 * x[p - 2] + k1 * x[p - 1] + k2 * x[p];
      }
    }
  }
  up(x: Float32Array, wx: number, y: Float32Array, wy: number): void {
    const { k, b, out, inp, groups } = this;
    const gi = inp / groups;
    const go = out / groups;
    for (let o = 0; o < out; o++) {
      const first = Math.floor(o / go) * gi;
      const yo = o * wy;
      for (let f = 0; f < wy; f++) y[yo + f] = b[o];
      for (let c = 0; c < gi; c++) {
        const xo = (first + c) * wx;
        const ko = (o * gi + c) * 5;
        for (let f = 0; f < wx; f++) {
          const v = x[xo + f];
          const p = 2 * f - 2;
          for (let j = 0; j < 5; j++) {
            const q = p + j;
            if (q >= 0 && q < wy) y[yo + q] += k[ko + j] * v;
          }
        }
      }
    }
  }
}

/** Every output channel from every input channel, one frequency at a time. */
class Conv1 {
  readonly k: Float32Array;
  readonly b: Float32Array;
  constructor(rd: Reader, readonly out: number, readonly inp: number) {
    this.k = rd.take(out * inp);
    this.b = rd.take(out);
  }
  apply(x: Float32Array, y: Float32Array, w: number): void {
    const { k, b, out, inp } = this;
    for (let o = 0; o < out; o++) {
      const yo = o * w;
      for (let f = 0; f < w; f++) y[yo + f] = b[o];
      // Four inputs at a time (there are 16 or 24): a quarter of the trips to y.
      for (let c = 0; c < inp; c += 4) {
        const ko = o * inp + c;
        const g0 = k[ko], g1 = k[ko + 1], g2 = k[ko + 2], g3 = k[ko + 3];
        const x0 = c * w, x1 = x0 + w, x2 = x1 + w, x3 = x2 + w;
        for (let f = 0; f < w; f++) y[yo + f] += g0 * x[x0 + f] + g1 * x[x1 + f] + g2 * x[x2 + f] + g3 * x[x3 + f];
      }
    }
  }
}

/** Each channel followed by its left and right neighbours along the frequency axis (3× the channels). */
function neighbours(x: Float32Array, channels: number, w: number, y: Float32Array): void {
  for (let c = 0; c < channels; c++) {
    const xo = c * w;
    const yo = c * 3 * w;
    y[yo] = 0;
    for (let f = 1; f < w; f++) y[yo + f] = x[xo + f - 1];
    for (let f = 0; f < w; f++) y[yo + w + f] = x[xo + f];
    for (let f = 0; f < w - 1; f++) y[yo + 2 * w + f] = x[xo + f + 1];
    y[yo + 3 * w - 1] = 0;
  }
}

/** Half the channels go through a small convolution that looks back in time, weighted by how loud they have been. */
class TimeBlock {
  private readonly in1: Conv1;
  private readonly slope1: number;
  private readonly depth: Float32Array;
  private readonly depthBias: Float32Array;
  private readonly slope2: number;
  private readonly in2: Conv1;
  private readonly gru: Gru;
  private readonly att: Dense;
  /** The last 2 × dilation frames, as a ring. */
  private readonly past: Float32Array;
  private pos = 0;
  private readonly h = new Float32Array(2 * HALF);
  private readonly near = new Float32Array(3 * HALF * W3);
  private readonly a = new Float32Array(CH * W3);
  private readonly d = new Float32Array(CH * W3);
  private readonly e = new Float32Array(HALF * W3);
  private readonly loud = new Float32Array(HALF);
  private readonly gain = new Float32Array(HALF);

  constructor(rd: Reader, private readonly dilation: number) {
    this.in1 = new Conv1(rd, CH, 3 * HALF);
    this.slope1 = rd.one();
    this.depth = rd.take(CH * 9);
    this.depthBias = rd.take(CH);
    this.slope2 = rd.one();
    this.in2 = new Conv1(rd, HALF, CH);
    this.gru = new Gru(rd, HALF, 2 * HALF);
    this.att = new Dense(rd, HALF, 2 * HALF);
    this.past = new Float32Array(2 * dilation * CH * W3);
  }

  reset(): void {
    this.past.fill(0);
    this.h.fill(0);
    this.pos = 0;
  }

  apply(x: Float32Array, y: Float32Array): void {
    const { near, a, d, e, depth, past, dilation, loud, gain } = this;
    const frame = CH * W3;
    neighbours(x, HALF, W3, near);
    this.in1.apply(near, a, W3);
    prelu(a, frame, this.slope1);
    // Rows of the kernel: 2 × dilation frames ago, dilation ago, now.
    const oldest = this.pos * frame;
    const middle = ((this.pos + dilation) % (2 * dilation)) * frame;
    for (let c = 0; c < CH; c++) {
      const o = c * W3;
      const k = c * 9;
      for (let f = 0; f < W3; f++) d[o + f] = this.depthBias[c];
      this.row(past, oldest + o, d, o, depth, k);
      this.row(past, middle + o, d, o, depth, k + 3);
      this.row(a, o, d, o, depth, k + 6);
    }
    for (let i = 0; i < frame; i++) past[oldest + i] = a[i];
    this.pos = (this.pos + 1) % (2 * dilation);
    prelu(d, frame, this.slope2);
    this.in2.apply(d, e, W3);
    for (let c = 0; c < HALF; c++) {
      let s = 0;
      for (let f = 0; f < W3; f++) s += e[c * W3 + f] * e[c * W3 + f];
      loud[c] = s / W3;
    }
    this.gru.step(loud, 0, this.h, 0);
    this.att.apply(this.h, 0, gain, 0);
    for (let c = 0; c < HALF; c++) {
      const g = sigmoid(gain[c]);
      for (let f = 0; f < W3; f++) {
        y[2 * c * W3 + f] = e[c * W3 + f] * g;
        y[(2 * c + 1) * W3 + f] = x[(HALF + c) * W3 + f];
      }
    }
  }

  private row(x: Float32Array, xo: number, y: Float32Array, yo: number, k: Float32Array, ko: number): void {
    const k0 = k[ko], k1 = k[ko + 1], k2 = k[ko + 2];
    y[yo] += k1 * x[xo] + k2 * x[xo + 1];
    for (let f = 1; f < W3 - 1; f++) y[yo + f] += k0 * x[xo + f - 1] + k1 * x[xo + f] + k2 * x[xo + f + 1];
    y[yo + W3 - 1] += k0 * x[xo + W3 - 2] + k1 * x[xo + W3 - 1];
  }
}

/** Looks along the frequencies (both ways), then along time (one memory per frequency). Data is width × channels. */
class DualPath {
  private readonly across: Gru[];
  private readonly acrossOut: Dense;
  private readonly norm1: { w: Float32Array; b: Float32Array };
  private readonly along: Gru[];
  private readonly alongOut: Dense;
  private readonly norm2: { w: Float32Array; b: Float32Array };
  private readonly memory = new Float32Array(W3 * CH);
  private readonly t = new Float32Array(W3 * CH);
  private readonly u = new Float32Array(W3 * CH);
  private readonly h = new Float32Array(4);

  constructor(rd: Reader) {
    this.across = [0, 1, 2, 3].map(() => new Gru(rd, HALF, 4));
    this.acrossOut = new Dense(rd, CH, CH);
    this.norm1 = { w: rd.take(W3 * CH), b: rd.take(W3 * CH) };
    this.along = [0, 1].map(() => new Gru(rd, HALF, HALF));
    this.alongOut = new Dense(rd, CH, CH);
    this.norm2 = { w: rd.take(W3 * CH), b: rd.take(W3 * CH) };
  }

  reset(): void {
    this.memory.fill(0);
  }

  apply(x: Float32Array): void {
    const { t, u, h, memory } = this;
    for (let g = 0; g < 4; g++) {
      const gru = this.across[g];
      const half = g < 2 ? 0 : HALF;
      const back = g % 2 === 1;
      h.fill(0);
      for (let i = 0; i < W3; i++) {
        const f = back ? W3 - 1 - i : i;
        gru.step(x, f * CH + half, h, 0);
        for (let j = 0; j < 4; j++) t[f * CH + g * 4 + j] = h[j];
      }
    }
    for (let f = 0; f < W3; f++) this.acrossOut.apply(t, f * CH, u, f * CH);
    this.addNormed(x, u, this.norm1);
    for (let f = 0; f < W3; f++) {
      this.along[0].step(x, f * CH, memory, f * CH);
      this.along[1].step(x, f * CH + HALF, memory, f * CH + HALF);
      this.alongOut.apply(memory, f * CH, u, f * CH);
    }
    this.addNormed(x, u, this.norm2);
  }

  /** x += layerNorm(u). */
  private addNormed(x: Float32Array, u: Float32Array, n: { w: Float32Array; b: Float32Array }): void {
    const size = W3 * CH;
    let mean = 0;
    for (let i = 0; i < size; i++) mean += u[i];
    mean /= size;
    let v = 0;
    for (let i = 0; i < size; i++) v += (u[i] - mean) * (u[i] - mean);
    const inv = 1 / Math.sqrt(v / size + 1e-8);
    for (let i = 0; i < size; i++) x[i] += (u[i] - mean) * inv * n.w[i] + n.b[i];
  }
}

export class Gtcrn {
  /** The answer of the last `process`: a complex factor per bin. */
  readonly maskRe = new Float32Array(NOISE_BINS);
  readonly maskIm = new Float32Array(NOISE_BINS);

  private readonly ranges: Float32Array;
  private readonly bandW: Float32Array;
  private readonly down1: Conv5;
  private readonly slope1: number;
  private readonly down2: Conv5;
  private readonly slope2: number;
  private readonly enc: TimeBlock[];
  private readonly paths: DualPath[];
  private readonly dec: TimeBlock[];
  private readonly up1: Conv5;
  private readonly slope3: number;
  private readonly up2: Conv5;

  private readonly bands = new Float32Array(3 * W1);
  private readonly near = new Float32Array(9 * W1);
  private readonly e1 = new Float32Array(CH * W2);
  private readonly e2 = new Float32Array(CH * W3);
  private readonly eb = [0, 1, 2].map(() => new Float32Array(CH * W3));
  private readonly turned = new Float32Array(W3 * CH);
  private readonly d = new Float32Array(CH * W3);
  private readonly s = new Float32Array(CH * W3);
  private readonly u1 = new Float32Array(CH * W2);
  private readonly u2 = new Float32Array(2 * W1);

  constructor(weights: Float32Array) {
    if (weights.length !== NOISE_WEIGHTS) throw new Error(`noise model: ${weights.length} weights, expected ${NOISE_WEIGHTS}`);
    const rd = new Reader(weights);
    this.ranges = rd.take(2 * BANDS);
    let n = 0;
    for (let b = 0; b < BANDS; b++) n += this.ranges[2 * b + 1];
    this.bandW = rd.take(n);
    this.down1 = new Conv5(rd, CH, 9, 1);
    this.slope1 = rd.one();
    this.down2 = new Conv5(rd, CH, CH, 2);
    this.slope2 = rd.one();
    this.enc = [1, 2, 5].map((dil) => new TimeBlock(rd, dil));
    this.paths = [0, 1].map(() => new DualPath(rd));
    this.dec = [5, 2, 1].map((dil) => new TimeBlock(rd, dil));
    this.up1 = new Conv5(rd, CH, CH, 2);
    this.slope3 = rd.one();
    this.up2 = new Conv5(rd, 2, CH, 1);
  }

  /** Forget everything heard so far. */
  reset(): void {
    for (const b of this.enc) b.reset();
    for (const p of this.paths) p.reset();
    for (const b of this.dec) b.reset();
  }

  process(re: Float32Array, im: Float32Array): void {
    const { bands, near, e1, e2, eb, turned, d, s, u1, u2, ranges, bandW } = this;
    for (let f = 0; f < LOW; f++) {
      bands[f] = Math.sqrt(re[f] * re[f] + im[f] * im[f] + 1e-12);
      bands[W1 + f] = re[f];
      bands[2 * W1 + f] = im[f];
    }
    for (let b = 0, w = 0; b < BANDS; b++) {
      const from = LOW + ranges[2 * b];
      const len = ranges[2 * b + 1];
      let m = 0, r = 0, i = 0;
      for (let j = 0; j < len; j++, w++) {
        const x = re[from + j], y = im[from + j], g = bandW[w];
        m += g * Math.sqrt(x * x + y * y + 1e-12);
        r += g * x;
        i += g * y;
      }
      bands[LOW + b] = m;
      bands[W1 + LOW + b] = r;
      bands[2 * W1 + LOW + b] = i;
    }
    neighbours(bands, 3, W1, near);
    this.down1.down(near, W1, e1, W2);
    prelu(e1, CH * W2, this.slope1);
    this.down2.down(e1, W2, e2, W3);
    prelu(e2, CH * W3, this.slope2);
    this.enc[0].apply(e2, eb[0]);
    this.enc[1].apply(eb[0], eb[1]);
    this.enc[2].apply(eb[1], eb[2]);

    for (let c = 0; c < CH; c++) for (let f = 0; f < W3; f++) turned[f * CH + c] = eb[2][c * W3 + f];
    this.paths[0].apply(turned);
    this.paths[1].apply(turned);
    for (let c = 0; c < CH; c++) for (let f = 0; f < W3; f++) d[c * W3 + f] = turned[f * CH + c];

    const n3 = CH * W3;
    for (let b = 0; b < 3; b++) {
      const skip = eb[2 - b];
      for (let i = 0; i < n3; i++) s[i] = d[i] + skip[i];
      this.dec[b].apply(s, d);
    }
    for (let i = 0; i < n3; i++) s[i] = d[i] + e2[i];
    this.up1.up(s, W3, u1, W2);
    prelu(u1, CH * W2, this.slope3);
    for (let i = 0; i < CH * W2; i++) u1[i] += e1[i];
    this.up2.up(u1, W2, u2, W1);
    for (let i = 0; i < 2 * W1; i++) u2[i] = Math.tanh(u2[i]);

    const { maskRe, maskIm } = this;
    maskRe.fill(0);
    maskIm.fill(0);
    for (let f = 0; f < LOW; f++) {
      maskRe[f] = u2[f];
      maskIm[f] = u2[W1 + f];
    }
    for (let b = 0, w = 0; b < BANDS; b++) {
      const from = LOW + ranges[2 * b];
      const len = ranges[2 * b + 1];
      const r = u2[LOW + b];
      const i = u2[W1 + LOW + b];
      for (let j = 0; j < len; j++, w++) {
        maskRe[from + j] += bandW[w] * r;
        maskIm[from + j] += bandW[w] * i;
      }
    }
  }
}
