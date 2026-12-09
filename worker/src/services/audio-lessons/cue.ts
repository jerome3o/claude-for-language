/**
 * The chimes a lesson file can hold (`SpeechSegment.cue`, docs/AUDIO_LESSONS.md "Say it back"): made
 * here, not by a TTS provider — a short synthesised bell, encoded like a lesson clip (24 kHz mono MPEG-2
 * Layer III, recorded-clip.ts `encodeLessonMp3`) so it joins the lesson MP3 like any other part.
 *
 * "say": two soft rising notes (A5 → E6, ~0.65 s) before a say block's prompt — "your turn" — heard in
 * the app and in podcast apps alike. The players' own sounds (the turn's chime, ding, buzz) are separate.
 */
import type { LessonCue } from '@shared/audio-lesson';
import { encodeLessonMp3 } from './recorded-clip';

const RATE = 24_000;

/** A decaying bell note (a sine plus a quiet octave) added into `out` from `startS`. */
function bell(out: Float32Array, freq: number, startS: number, durS: number, peak: number): void {
  const start = Math.round(startS * RATE);
  const n = Math.round(durS * RATE);
  const attack = Math.round(0.008 * RATE);
  for (let i = 0; i < n && start + i < out.length; i++) {
    const t = i / RATE;
    const env = (i < attack ? i / attack : 1) * Math.exp(-t * 6.5);
    const v = Math.sin(2 * Math.PI * freq * t) + 0.25 * Math.sin(2 * Math.PI * freq * 2 * t);
    out[start + i] += (peak / 1.25) * env * v;
  }
}

/** The chime's samples (24 kHz mono, −1…1). */
export function cuePcm(cue: LessonCue): Float32Array {
  switch (cue) {
    case 'say':
    default: {
      const out = new Float32Array(Math.round(0.65 * RATE));
      bell(out, 880, 0, 0.36, 0.22);
      bell(out, 1318.5, 0.16, 0.49, 0.26);
      // 15 ms fade at the end so the cut is never heard.
      const fade = Math.round(0.015 * RATE);
      for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
      return out;
    }
  }
}

/** The chime as a lesson-format MP3 part. */
export function cueMp3(cue: LessonCue): Uint8Array {
  return encodeLessonMp3(cuePcm(cue));
}
