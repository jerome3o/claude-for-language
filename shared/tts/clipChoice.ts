/**
 * 🔁 New audio → pick a voice and a speed for ONE sentence (docs/AUDIO.md "Pick the voice and speed"): the
 * long-press panel offers every curated MiniMax voice (`MINIMAX_POOL_VOICES`, not only the ticked pool) and a
 * GENERATION speed (MiniMax's scale: 0.5 – 1.0, the house card speed by default), makes a ▶ Preview, "↻ Try
 * again" for another take, and "✓ Use this" stores that very take as the sentence's clip — a per-sentence choice
 * the backfill, the voice pool and upgrades never "fix" back (a picked clip's settings hash starts with `p`,
 * worker services/tts/settings.ts `pickedClipHash`).
 *
 * The rules both apps and the worker share; the Lab app ports them (core ClipChoice.kt, parity-tested by
 * parity/fixtures/listening-speed.ts).
 */
import { MINIMAX_POOL_VOICES } from './config';

/** The generation speed slider (MiniMax's `voice_setting.speed`; 1 = its natural rate). */
export const CLIP_CHOICE_SPEED_MIN = 0.5;
export const CLIP_CHOICE_SPEED_MAX = 1;
export const CLIP_CHOICE_SPEED_STEP = 0.05;
/**
 * The slider's start when the server does not say: the default house card speed (`DEFAULT_TTS_CONFIG.card_speed`;
 * `GET /api/sentences/:id/audio-choices` sends the admin's current one).
 */
export const CLIP_CHOICE_DEFAULT_SPEED = 0.8;

/** A speed on the slider's grid (0.05 steps), two decimals, inside 0.5 – 1.0. Not a number → the default. */
export function snapClipSpeed(x: unknown): number {
  const n = typeof x === 'number' ? x : NaN;
  if (!Number.isFinite(n)) return CLIP_CHOICE_DEFAULT_SPEED;
  const clamped = Math.min(CLIP_CHOICE_SPEED_MAX, Math.max(CLIP_CHOICE_SPEED_MIN, n));
  return Number((Math.round(clamped * 20) / 20).toFixed(2));
}

/** The slider's words: "slower … natural" — where this speed sits, in plain words. */
export function clipSpeedWords(speed: number): string {
  const s = snapClipSpeed(speed);
  if (s >= 1) return 'Natural speed';
  if (s >= 0.85) return 'Nearly natural';
  if (s >= 0.7) return 'A little slow';
  if (s >= 0.6) return 'Slow';
  return 'Very slow';
}

/** The voices the panel offers (id, plain name, gender, note): the curated catalogue, house voice first. */
export function clipChoiceVoices() {
  return MINIMAX_POOL_VOICES.map((v) => ({ id: v.id, name: v.name, gender: v.gender ?? null, note: v.note ?? null }));
}

/** Body of `POST /api/sentences/:id/audio-preview` → the voice + speed to make, or why not. */
export function pickClipChoice(body: unknown): { voice: string; speed: number; problems: string[] } {
  const o = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const problems: string[] = [];
  const voice = typeof o.voice === 'string' ? o.voice.trim() : '';
  if (!MINIMAX_POOL_VOICES.some((v) => v.id === voice)) problems.push('voice must be one of the curated Mandarin voices');
  if (typeof o.speed !== 'number' || !Number.isFinite(o.speed)) problems.push('speed must be a number');
  else if (o.speed < CLIP_CHOICE_SPEED_MIN - 1e-9 || o.speed > CLIP_CHOICE_SPEED_MAX + 1e-9) problems.push('speed must be 0.5 – 1.0');
  return { voice, speed: snapClipSpeed(o.speed), problems };
}

// ---- The panel's words (both apps) ----
export const CLIP_PICK_TITLE = '🔁 New audio for this sentence';
export const CLIP_PICK_HINT = 'Pick a voice and a speed, listen, then use it.';
export const CLIP_PICK_VOICE = 'Voice';
export const CLIP_PICK_SPEED = 'Speed';
/** Marks the voice the clip has now. */
export const CLIP_PICK_NOW = 'now';
export const CLIP_PICK_PREVIEW = '▶ Preview';
export const CLIP_PICK_PLAY = '▶ Play it again';
export const CLIP_PICK_RETRY = '↻ Try again';
export const CLIP_PICK_USE = '✓ Use this';
export const CLIP_PICK_MAKING = 'Making a take…';
export const CLIP_PICK_SAVING = 'Saving…';
export const CLIP_PICK_LOADING = 'Loading voices…';
/** The take on hand was made with other settings than the chips / slider show now. */
export const CLIP_PICK_STALE = 'Changed — ▶ Preview to hear it.';
export const CLIP_PICK_READY = 'Like it? ✓ Use this — or ↻ Try again for another take.';
export const CLIP_PICK_GONE = 'That take is gone — make a new one.';
export const CLIP_PICK_CHANGED = 'The sentence changed — make a new take.';
/** With a listening speed set, every clip plays at it: the slider then changes how it's spoken, not how fast. */
export function clipPickListeningNote(targetPct: number | null): string | null {
  return targetPct === null ? null : `You hear it at your listening speed (${targetPct}% of natural speech).`;
}

/** The slider's label: "80% · A little slow". */
export function clipSpeedLabel(speed: number): string {
  return `${Math.round(snapClipSpeed(speed) * 100)}% · ${clipSpeedWords(speed)}`;
}
