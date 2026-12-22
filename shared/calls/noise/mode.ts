/**
 * 🎧 Noise cancellation for my own microphone in a video call (docs/VIDEO_CALLS.md "Noise cancellation").
 *
 * - `standard` — what the browser / phone does by itself (its echo cancelling, noise suppression and level).
 * - `strong`   — the same, then a small neural network on this device (./canceller.ts).
 *
 * Only what the OTHER person hears goes through it. My recording, its transcript, the word pop-ups, the games'
 * English check and the structure listener keep the standard sound.
 *
 * The rules and every word shown, for the web call page and the Lab app (`core/…/calls/noise/NoiseMode.kt`,
 * parity-tested by parity/fixtures/calls-noise.ts).
 */

export type NoiseMode = 'standard' | 'strong';

export const NOISE_MODES: readonly NoiseMode[] = ['standard', 'strong'];
export const DEFAULT_NOISE_MODE: NoiseMode = 'standard';

/** A remembered value (localStorage / SharedPreferences) — anything unknown is Standard. */
export function noiseModeOf(stored: unknown): NoiseMode {
  return stored === 'strong' ? 'strong' : DEFAULT_NOISE_MODE;
}

/**
 * Why Strong isn't running although it was chosen (the mic goes on with Standard):
 * `load` the files didn't arrive or didn't start · `suspended` the system paused the audio engine ·
 * `slow` this device can't keep up · `crashed` the network threw · `unsupported` no way to run it here.
 */
export type NoiseFallback = 'load' | 'suspended' | 'slow' | 'crashed' | 'unsupported';

export interface NoiseStatus {
  /** What was chosen. */
  wanted: NoiseMode;
  /** What the other person hears now. */
  active: NoiseMode;
  /** Strong was chosen and is on its way (they hear Standard until then). */
  starting: boolean;
  fallback: NoiseFallback | null;
}

export const NOISE_OFF_STATUS: NoiseStatus = { wanted: 'standard', active: 'standard', starting: false, fallback: null };

export const NOISE_TITLE = 'Noise cancellation';
export const NOISE_LABELS: Record<NoiseMode, string> = { standard: 'Standard', strong: 'Strong' };
export const NOISE_HINTS: Record<NoiseMode, string> = {
  standard: 'Light clean-up that is always on.',
  strong: 'Turns down fans, traffic and general background noise. It can’t remove other people talking near you: there a headset helps more, and Standard may even be clearer.',
};
export const NOISE_SCOPE_NOTE = 'Changes only what the other person hears. Your recording and transcript stay as they are.';

export function noiseFallbackNote(reason: NoiseFallback): string {
  switch (reason) {
    case 'load':
      return 'Strong noise cancellation couldn’t start, so your mic is on Standard. Everyone can still hear you.';
    case 'slow':
      return 'This device is too busy for strong noise cancellation, so your mic is on Standard.';
    case 'unsupported':
      return 'Strong noise cancellation doesn’t work here, so your mic is on Standard.';
    default:
      return 'Strong noise cancellation stopped, so your mic is on Standard. Everyone can still hear you.';
  }
}

/** The connection-log line for what the other person hears now (null while Strong is still starting). */
export function noiseLogLine(s: NoiseStatus): string | null {
  if (s.starting) return null;
  if (s.fallback) return `noise cancellation: standard (strong fell back: ${s.fallback})`;
  return `noise cancellation: ${s.active}`;
}
