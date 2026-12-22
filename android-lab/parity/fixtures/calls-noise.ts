/**
 * Video calls, 🎧 noise cancellation (shared/calls/noise): the setting's words and rules, and the canceller
 * itself — a made-up voice in hiss through every rate and block size, sampled.
 * Writes calls-noise.json; checked by core/…/calls/CallsNoiseParityTest.kt.
 */
import { existsSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { NoiseCanceller } from '../../../shared/calls/noise/canceller';
import {
  NOISE_HINTS,
  NOISE_LABELS,
  NOISE_MODES,
  NOISE_SCOPE_NOTE,
  NOISE_TITLE,
  noiseFallbackNote,
  noiseLogLine,
  noiseModeOf,
  type NoiseFallback,
  type NoiseStatus,
} from '../../../shared/calls/noise/mode';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

let root = OUT;
while (!existsSync(join(root, 'android-lab', 'parity')) && dirname(root) !== root) root = dirname(root);
const file = readFileSync(join(root, 'shared/data/noise/gtcrn.bin'));
const weights = new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));

/** The input, one sample at a time — CallsNoiseParityTest.kt has the same line by line. */
function input(rate: number, n: number): Float32Array {
  const x = new Float32Array(n);
  let s = 11;
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    const t = i / rate;
    let v = 0;
    for (let h = 1; h <= 12; h++) v += Math.sin(2 * Math.PI * 150 * h * t) / h;
    x[i] = 0.05 * v * Math.max(0, Math.sin(2 * Math.PI * 1.5 * t)) + (0.02 * s) / 2147483648;
  }
  return x;
}

const fallbacks: NoiseFallback[] = ['load', 'suspended', 'slow', 'crashed', 'unsupported'];
const statuses: NoiseStatus[] = [
  { wanted: 'standard', active: 'standard', starting: false, fallback: null },
  { wanted: 'strong', active: 'standard', starting: true, fallback: null },
  { wanted: 'strong', active: 'strong', starting: false, fallback: null },
  ...fallbacks.map((fallback): NoiseStatus => ({ wanted: 'strong', active: 'standard', starting: false, fallback })),
];

const streams = [[48000, 480], [48000, 128], [32000, 320], [16000, 160]].map(([rate, block]) => {
  const x = input(rate, Math.floor(rate / block) * block);
  const n = new NoiseCanceller(weights, rate, block);
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i += block) n.process(x.subarray(i, i + block), y.subarray(i, i + block));
  const every = 97;
  return { rate, block, delay: n.delay, every, out: Array.from({ length: Math.floor(y.length / every) }, (_, i) => Number(y[i * every].toFixed(7))) };
});

writeFileSync(
  join(OUT, 'calls-noise.json'),
  JSON.stringify({
    title: NOISE_TITLE,
    scope: NOISE_SCOPE_NOTE,
    modes: NOISE_MODES.map((m) => ({ wire: m, label: NOISE_LABELS[m], hint: NOISE_HINTS[m] })),
    parsed: [null, '', 'off', 'STRONG', 'strong', 'standard'].map((stored) => ({ stored, mode: noiseModeOf(stored) })),
    fallbacks: fallbacks.map((f) => ({ wire: f, note: noiseFallbackNote(f) })),
    logs: statuses.map((s) => ({ ...s, line: noiseLogLine(s) })),
    streams,
  }),
);
