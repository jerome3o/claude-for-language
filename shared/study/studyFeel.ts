/**
 * What an answer feels like (docs/STUDY_SESSION.md "A right answer you can see"; Jerome: "when I get it right …
 * there's no satisfying haptics — I find myself quite dependent on it") — the study card, mini lessons, the
 * homework stack and the small games share these:
 * - success — an answer judged right: a firm double buzz + a rising chime;
 * - round_right — one of several (an example sentence row, a practice take, a place on the map): the same, a touch lighter;
 * - round_done — the last one of a set: a longer celebration;
 * - nearly — ≈ close: one short tick; miss — ✗ wrong: a low double thud.
 * Lab: core `StudyFeel.kt`, parity-tested (android-lab/parity/fixtures/study-feel.ts).
 */
export type StudyFeel = 'success' | 'round_right' | 'round_done' | 'nearly' | 'miss';

/** A judged 🎤 take on an example sentence row → its feel (nothing heard / failed → none). */
export function sentenceTakeFeel(result: 'right' | 'close' | 'wrong' | 'failed' | 'empty'): StudyFeel | null {
  if (result === 'right') return 'round_right';
  if (result === 'close') return 'nearly';
  if (result === 'wrong') return 'miss';
  return null;
}

/**
 * The web's vibration pattern per feel (navigator.vibrate: on / off ms; Android Chrome / the installed
 * PWA). Pulses of 35 ms and more: shorter ones (the 10 ms ticks elsewhere) are barely felt on a Pixel.
 * The Lab app composes its own primitives per feel (fx/Haptics: success / celebrate / tick / wrong).
 */
export const STUDY_FEEL_VIBRATION: Record<StudyFeel, readonly number[]> = {
  success: [40, 70, 60],
  round_right: [35, 60, 50],
  round_done: [40, 60, 40, 60, 110],
  nearly: [25],
  miss: [30, 80, 30],
};
