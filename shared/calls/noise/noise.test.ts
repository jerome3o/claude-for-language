import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import golden from './gtcrn.golden.json';
import { Gtcrn, NOISE_BINS } from './gtcrn';
import { NoiseCanceller, noiseRateSupported } from './canceller';
import { DEFAULT_NOISE_MODE, NOISE_HINTS, NOISE_OFF_STATUS, noiseFallbackNote, noiseLogLine, noiseModeOf } from './mode';

const file = readFileSync(resolve(__dirname, '../../data/noise/gtcrn.bin'));
const weights = new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));

/** A repeatable random number in −1 … 1. */
function noise(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return s / 2147483648;
  };
}

/** A stand-in for a voice: a 140 Hz buzz with two resonances, opening and closing four times a second. */
function voice(rate: number, seconds: number): Float32Array {
  const out = new Float32Array(rate * seconds);
  const y = [[0, 0], [0, 0]];
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const pulse = (t * 140) % 1 < 140 / rate ? 1 : 0;
    let v = 0;
    [700, 1200].forEach((f, k) => {
      const r = Math.exp((-Math.PI * 90) / rate);
      const next = pulse + 2 * r * Math.cos((2 * Math.PI * f) / rate) * y[k][0] - r * r * y[k][1];
      y[k][1] = y[k][0];
      y[k][0] = next;
      v += next;
    });
    out[i] = 0.02 * v * Math.max(0, Math.sin(2 * Math.PI * 2 * t));
  }
  return out;
}

const rms = (x: Float32Array, from = 0, to = x.length) => {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / (to - from));
};

function run(x: Float32Array, rate: number, block: number, n = new NoiseCanceller(weights, rate, block)): Float32Array {
  const y = new Float32Array(x.length);
  for (let i = 0; i + block <= x.length; i += block) n.process(x.subarray(i, i + block), y.subarray(i, i + block));
  return y;
}

describe('the network', () => {
  it('answers what the published model answers', () => {
    const net = new Gtcrn(weights);
    const re = new Float32Array(NOISE_BINS);
    const im = new Float32Array(NOISE_BINS);
    let checked = 0;
    for (let t = 0; t < 40; t++) {
      for (let k = 0; k < NOISE_BINS; k++) {
        const loud = (3 / (1 + k / 24)) * (0.2 + Math.abs(Math.sin(t * 0.31)));
        re[k] = loud * Math.sin(k * 0.7 + t * 1.3);
        im[k] = loud * Math.cos(k * 1.1 - t * 0.9);
      }
      net.process(re, im);
      const want = (golden as Record<string, number[]>)[t];
      if (!want) continue;
      for (let k = 0; k < NOISE_BINS; k++) {
        expect(Math.abs(re[k] * net.maskRe[k] - im[k] * net.maskIm[k] - want[2 * k])).toBeLessThan(2e-5);
        expect(Math.abs(im[k] * net.maskRe[k] + re[k] * net.maskIm[k] - want[2 * k + 1])).toBeLessThan(2e-5);
        checked++;
      }
    }
    expect(checked).toBe(3 * NOISE_BINS);
  });

  it('refuses a file that is not the model', () => {
    expect(() => new Gtcrn(new Float32Array(10))).toThrow(/expected 23537/);
  });
});

describe('the canceller', () => {
  it.each([[48000, 128], [48000, 480], [32000, 320], [16000, 160]])('%i Hz in blocks of %i: ≤ 30 ms late, noise down, the voice kept', (rate, block) => {
    const n = new NoiseCanceller(weights, rate, block);
    expect((n.delay / rate) * 1000).toBeLessThanOrEqual(30);
    // 3 s of voice-like sound, then the same length of hiss alone, hiss under both.
    const v = voice(rate, 2);
    const hiss = noise(3);
    const x = new Float32Array(v.length * 2);
    for (let i = 0; i < x.length; i++) x[i] = (i < v.length ? 0 : v[i - v.length]) + 0.01 * hiss();
    const y = run(x, rate, block, n);
    const settled = rate;
    expect(20 * Math.log10(rms(y, settled, v.length) / rms(x, settled, v.length))).toBeLessThan(-14);
    expect(rms(y, v.length)).toBeGreaterThan(rms(y, settled, v.length) * 2);
    expect(y.every(Number.isFinite)).toBe(true);
  });

  it('keeps time: what goes in comes out `delay` later', () => {
    const v = voice(48000, 2);
    const n = new NoiseCanceller(weights, 48000, 128);
    const y = run(v, 48000, 128, n);
    let best = 0;
    let at = -1;
    for (let lag = 1200; lag <= 1600; lag++) {
      let s = 0;
      for (let i = 0; i + lag < y.length; i += 3) s += v[i] * y[i + lag];
      if (s > best) [best, at] = [s, lag];
    }
    expect(Math.abs(at - n.delay)).toBeLessThanOrEqual(4);
  });

  it('silence in is silence out, and reset() leaves nothing of what was said', () => {
    const n = new NoiseCanceller(weights, 48000, 128);
    expect(rms(run(new Float32Array(48000), 48000, 128, n))).toBe(0);
    run(voice(48000, 1).map((x) => x + 0.1), 48000, 128, n);
    n.reset();
    expect(rms(run(new Float32Array(9600), 48000, 128, n))).toBe(0);
  });

  it('supports only rates whose bins fit', () => {
    expect([8000, 16000, 32000, 44100, 48000].filter(noiseRateSupported)).toEqual([16000, 32000, 48000]);
    expect(() => new NoiseCanceller(weights, 44100, 128)).toThrow(/44100/);
  });
});

describe('the setting', () => {
  it('is Standard unless Strong was chosen', () => {
    expect(DEFAULT_NOISE_MODE).toBe('standard');
    expect([undefined, null, '', 'off', 'STRONG', 'strong', 'standard'].map(noiseModeOf)).toEqual(['standard', 'standard', 'standard', 'standard', 'standard', 'strong', 'standard']);
  });
  it('says what it can’t do', () => {
    expect(NOISE_HINTS.strong).toContain('can’t remove other people talking');
  });
  it('writes one log line per state, none while starting', () => {
    expect(noiseLogLine(NOISE_OFF_STATUS)).toBe('noise cancellation: standard');
    expect(noiseLogLine({ wanted: 'strong', active: 'standard', starting: true, fallback: null })).toBeNull();
    expect(noiseLogLine({ wanted: 'strong', active: 'strong', starting: false, fallback: null })).toBe('noise cancellation: strong');
    expect(noiseLogLine({ wanted: 'strong', active: 'standard', starting: false, fallback: 'slow' })).toBe('noise cancellation: standard (strong fell back: slow)');
    for (const r of ['load', 'suspended', 'slow', 'crashed', 'unsupported'] as const) expect(noiseFallbackNote(r)).toContain('your mic is on Standard');
  });
});
