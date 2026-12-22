/**
 * "Strong" noise cancellation as a stream: sound in, the same amount of sound out, a fixed ≈ 30 ms later
 * (docs/VIDEO_CALLS.md "Noise cancellation"). Used by the web app's AudioWorklet and, ported, by the Lab app
 * (`core/…/calls/noise/NoiseCanceller.kt`, parity-tested).
 *
 * The network (gtcrn.ts) knows 0–8 kHz in 31.25 Hz steps. Rather than resample to 16 kHz and back — which costs
 * delay and throws everything above 8 kHz away, where s / x / sh / c / q keep much of their hiss — a 32 ms window is
 * transformed at the sound's own rate: its first 257 bins ARE what the network expects. The bins above 8 kHz are
 * turned up and down with what the network did to 5–8 kHz in the same frame.
 *
 * Nothing is allocated after construction, so it can run on an audio thread.
 */

import { Gtcrn, NOISE_BINS } from './gtcrn';

/** Rates whose 32 ms window has bins exactly where the network wants them. */
export const NOISE_RATES = [16000, 32000, 48000] as const;

export function noiseRateSupported(rate: number): boolean {
  return (NOISE_RATES as readonly number[]).includes(rate);
}

/** 5–8 kHz: what decides the level above 8 kHz. */
const EDGE_FROM = 160;

/**
 * This much of the untouched sound always stays in (≈ −18 dB). Without it the network sometimes swallows whole
 * syllables in a very noisy room; with it they stay audible, and the measured share of words lost goes back to
 * what it is without cleaning, for a little less silence in the pauses (the table in docs/VIDEO_CALLS.md).
 */
const KEEP = 0.12;

const FFT = 512;

/** Complex FFT of 512 × m points (m = 1, 2, 3): m interleaved 512-point ones, then combined. In place. */
class Spectrum {
  readonly size: number;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly bit = new Uint16Array(FFT);
  private readonly pr: Float64Array;
  private readonly pi: Float64Array;

  constructor(private readonly m: number) {
    this.size = FFT * m;
    this.cos = new Float64Array(this.size);
    this.sin = new Float64Array(this.size);
    for (let i = 0; i < this.size; i++) {
      this.cos[i] = Math.cos((-2 * Math.PI * i) / this.size);
      this.sin[i] = Math.sin((-2 * Math.PI * i) / this.size);
    }
    for (let i = 0; i < FFT; i++) {
      let r = 0;
      for (let b = 0; b < 9; b++) if (i & (1 << b)) r |= 1 << (8 - b);
      this.bit[i] = r;
    }
    this.pr = new Float64Array(this.size);
    this.pi = new Float64Array(this.size);
  }

  forward(re: Float64Array, im: Float64Array): void {
    const { m, size, cos, sin, bit, pr, pi } = this;
    for (let p = 0; p < m; p++) {
      const o = p * FFT;
      for (let i = 0; i < FFT; i++) {
        pr[o + bit[i]] = re[i * m + p];
        pi[o + bit[i]] = im[i * m + p];
      }
      for (let len = 2; len <= FFT; len *= 2) {
        const half = len / 2;
        const step = size / len;
        for (let j = 0; j < half; j++) {
          const c = cos[j * step];
          const s = sin[j * step];
          for (let i = o + j; i < o + FFT; i += len) {
            const q = i + half;
            const xr = pr[q] * c - pi[q] * s;
            const xi = pr[q] * s + pi[q] * c;
            pr[q] = pr[i] - xr;
            pi[q] = pi[i] - xi;
            pr[i] += xr;
            pi[i] += xi;
          }
        }
      }
    }
    for (let k = 0; k < size; k++) {
      const b = k % FFT;
      let r = pr[b];
      let i = pi[b];
      for (let p = 1; p < m; p++) {
        const t = (p * k) % size;
        const xr = pr[p * FFT + b];
        const xi = pi[p * FFT + b];
        r += xr * cos[t] - xi * sin[t];
        i += xr * sin[t] + xi * cos[t];
      }
      re[k] = r;
      im[k] = i;
    }
  }
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

export class NoiseCanceller {
  /** Samples between a sound going in and coming out. */
  readonly delay: number;
  private readonly m: number;
  private readonly hop: number;
  private readonly net: Gtcrn;
  private readonly fft: Spectrum;
  private readonly window: Float64Array;
  /** The last two hops of input. */
  private readonly heard: Float64Array;
  private filled = 0;
  private readonly tail: Float64Array;
  private readonly out: Float32Array;
  private outRead = 0;
  private outCount = 0;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly netRe = new Float32Array(NOISE_BINS);
  private readonly netIm = new Float32Array(NOISE_BINS);

  /** `block`: how many samples each `process` call will carry (128 in an AudioWorklet, 10 ms in WebRTC). */
  constructor(weights: Float32Array, rate: number, private readonly block: number) {
    if (!noiseRateSupported(rate)) throw new Error(`noise model: ${rate} Hz is not supported`);
    this.m = rate / 16000;
    this.hop = (FFT / 2) * this.m;
    this.net = new Gtcrn(weights);
    this.fft = new Spectrum(this.m);
    const size = FFT * this.m;
    this.window = new Float64Array(size);
    for (let i = 0; i < size; i++) this.window[i] = Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    this.heard = new Float64Array(size);
    this.tail = new Float64Array(this.hop);
    this.out = new Float32Array(2 * this.hop + block);
    this.re = new Float64Array(size);
    this.im = new Float64Array(size);
    this.outCount = this.hop - gcd(this.hop, block);
    this.delay = this.hop + this.outCount;
  }

  /** Forget what was heard: nothing said before comes out after this (used on mute). */
  reset(): void {
    this.net.reset();
    this.heard.fill(0);
    this.tail.fill(0);
    this.out.fill(0);
    this.filled = 0;
    this.outRead = 0;
    this.outCount = this.delay - this.hop;
  }

  /** `block` samples in, `block` samples out (`to` may be `from`). */
  process(from: Float32Array, to: Float32Array): void {
    const { hop, heard, out, block } = this;
    for (let i = 0; i < block; i++) {
      heard[hop + this.filled] = from[i];
      if (++this.filled === hop) {
        this.frame();
        this.filled = 0;
      }
    }
    for (let i = 0; i < block; i++) {
      to[i] = out[this.outRead];
      this.outRead = (this.outRead + 1) % out.length;
    }
    this.outCount -= block;
  }

  private frame(): void {
    const { m, hop, heard, window, re, im, net, netRe, netIm, fft, tail, out } = this;
    const size = 2 * hop;
    for (let i = 0; i < size; i++) {
      re[i] = heard[i] * window[i];
      im[i] = 0;
    }
    for (let i = 0; i < hop; i++) heard[i] = heard[hop + i];
    fft.forward(re, im);
    for (let k = 0; k < NOISE_BINS; k++) {
      netRe[k] = re[k] / m;
      netIm[k] = im[k] / m;
    }
    net.process(netRe, netIm);
    let before = 1e-12;
    let after = 0;
    for (let k = 0; k < NOISE_BINS; k++) {
      const a = (1 - KEEP) * net.maskRe[k] + KEEP;
      const b = (1 - KEEP) * net.maskIm[k];
      const r = re[k] * a - im[k] * b;
      const i = im[k] * a + re[k] * b;
      if (k >= EDGE_FROM) {
        before += re[k] * re[k] + im[k] * im[k];
        after += r * r + i * i;
      }
      re[k] = r;
      im[k] = i;
    }
    const top = Math.min(1, Math.sqrt(after / before));
    for (let k = NOISE_BINS; k <= hop; k++) {
      re[k] *= top;
      im[k] *= top;
    }
    // Back to sound: the conjugate trick — the forward transform of the conjugate, over the size.
    im[0] = 0;
    im[hop] = 0;
    for (let k = 1; k < hop; k++) {
      re[size - k] = re[k];
      im[size - k] = im[k];
      im[k] = -im[k];
    }
    fft.forward(re, im);
    let w = (this.outRead + this.outCount) % out.length;
    for (let i = 0; i < hop; i++) {
      out[w] = tail[i] + (re[i] * window[i]) / size;
      tail[i] = (re[hop + i] * window[hop + i]) / size;
      w = (w + 1) % out.length;
    }
    this.outCount += hop;
  }
}
