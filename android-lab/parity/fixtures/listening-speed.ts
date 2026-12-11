/**
 * "Listening speed" (shared/study/listeningSpeed.ts) and the per-sentence voice + speed picker's slider
 * (shared/tts/clipChoice.ts). Writes listening-speed.json; core ListeningSpeedParityTest asserts ListeningSpeed.kt /
 * ClipChoice match exactly.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  changeListeningSpeed,
  clipRateFromKey,
  dayKeysBetween,
  effectiveListeningTarget,
  isDefaultListeningSpeed,
  listeningPercent,
  listeningSpeedStepNote,
  listeningSpeedWords,
  nextListeningStep,
  normalizeListeningSpeed,
  playbackRateForClip,
  snapListeningTarget,
  type ListeningSpeed,
} from '../../../shared/study/listeningSpeed';
import { clipPickListeningNote, clipSpeedLabel, clipSpeedWords, snapClipSpeed } from '../../../shared/tts/clipChoice';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: listening-speed <out-dir>');
mkdirSync(OUT, { recursive: true });

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = rng(918);
const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

const dayKey = (base: string, plus: number) => {
  const d = new Date(Date.parse(`${base}T00:00:00Z`) + plus * 86_400_000);
  return d.toISOString().slice(0, 10);
};

// ---- stored values → a setting ----
const raws: Array<string | null> = [
  null, '', 'null', '{bad', '[]', '1', '"x"', '{}',
  '{"target":0.7}', '{"target":"0.75"}', '{"target":"fast"}', '{"target":0.634}', '{"target":0.3}', '{"target":9}',
  '{"target":0.7,"ramp":true,"ramp_from":"2026-12-01"}', '{"target":0.7,"ramp":"true","ramp_from":"2026-12-01"}',
  '{"target":null,"ramp":true,"ramp_from":"2026-12-01"}', '{"target":0.6,"ramp":true,"ramp_max":0.9,"ramp_from":"2026-02-30"}',
  '{"target":0.6,"ramp":true,"ramp_max":"0.95","ramp_from":"2026-13-01"}', '{"target":0.6,"ramp":true,"ramp_max":2,"ramp_from":"2026-01-00"}',
  '{"target":0.6,"ramp":true,"ramp_from":2026}', '{"target":0.55,"ramp":false,"ramp_max":0.85}',
];
const normalize = raws.map((raw) => ({ raw, value: normalizeListeningSpeed(raw), isDefault: isDefaultListeningSpeed(normalizeListeningSpeed(raw)) }));
const snaps = [0.5, 0.6, 0.634, 0.635, 0.6349999, 0.6 + 0.03, 0.3, 9, -1, 1, 0.999, 0.995, 0.725, 0.885].map((x) => ({ x, value: snapListeningTarget(x) }));

// ---- days, the ramp, the next step, changes ----
const days = [] as unknown[];
const ramps = [] as unknown[];
const changes = [] as unknown[];
const BASES = ['2026-01-28', '2026-02-27', '2026-12-01', '2027-03-30', '2024-02-29'];
for (let i = 0; i < 250; i++) {
  const from = pick(BASES);
  const today = dayKey(from, int(-20, 400));
  days.push({ from, to: today, value: dayKeysBetween(from, today) });
  const s: ListeningSpeed = {
    target: r() < 0.15 ? null : snapListeningTarget(0.5 + r() * 0.5),
    ramp: r() < 0.8,
    ramp_max: snapListeningTarget(0.5 + r() * 0.5) as number,
    ramp_from: r() < 0.9 ? from : null,
  };
  ramps.push({ s, today, effective: effectiveListeningTarget(s, today), next: nextListeningStep(s, today) });
  const change = pick([
    { target: snapListeningTarget(0.5 + r() * 0.5) as number },
    { target: null },
    { ramp: true },
    { ramp: false },
    { ramp_max: 0.5 + r() * 0.5 },
    { target: 0.5 + r() * 0.5, ramp: true, ramp_max: 0.5 + r() * 0.5 },
    {},
  ] as Array<{ target?: number | null; ramp?: boolean; ramp_max?: number }>);
  changes.push({ s, today, change, value: changeListeningSpeed(s, today, change) });
}
days.push({ from: 'x', to: '2026-12-01', value: dayKeysBetween('x', '2026-12-01') });

// ---- words, notes ----
const targets = [null, 0.5, 0.6, 0.63, 0.655, 0.7, 0.85, 0.99, 0.995, 1];
const words = targets.map((t) => ({ t, words: listeningSpeedWords(t), percent: t === null ? null : listeningPercent(t) }));
const notes = [] as unknown[];
for (const e of [null, 0.6, 0.63, 0.66]) for (const seen of [null, 0.6, 0.63, 0.7]) notes.push({ e, seen, note: listeningSpeedStepNote(e, seen) });

// ---- clip keys → rates → playback rates ----
const keys = [
  null, '', 'generated/n1_ab12.mp3', 'generated/n1_ab12-r80.mp3', '/api/audio/generated/n1_ab12-r75.mp3',
  'https://x.example/api/audio/generated/s1-sentence_9f-r55.mp3?t=1', 'generated/n1-r80_ab12.mp3', 'generated/n1_ab12-r200.mp3',
  'generated/n1_ab12-r40.mp3', 'generated/n1_ab12-r250.mp3', 'generated/n1_ab12-r5.mp3', 'recordings/n1/r1.webm', 'avatars/u1.png',
];
const clips = [] as unknown[];
for (const key of keys) {
  for (const t of [null, 0.5, 0.6, 0.65, 0.73, 0.8, 1]) clips.push({ key, t, rate: clipRateFromKey(key), playback: playbackRateForClip(key, t) });
}

// ---- the picker's slider ----
const speeds = [null, 0.1, 0.5, 0.52, 0.55, 0.575, 0.6, 0.62, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 0.97, 1, 3].map((x) => ({
  x,
  snap: snapClipSpeed(x),
  words: clipSpeedWords(x ?? NaN),
  label: clipSpeedLabel(x ?? NaN),
}));
const pickNotes = [null, 60, 73].map((p) => ({ p, note: clipPickListeningNote(p) }));

writeFileSync(join(OUT, 'listening-speed.json'), JSON.stringify({ normalize, snaps, days, ramps, changes, words, notes, clips, speeds, pickNotes }));
