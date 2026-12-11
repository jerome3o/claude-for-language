/**
 * The ONE set of TTS settings every stored clip is made with (docs/AUDIO.md),
 * and the signature recorded with each clip so the backfill can tell a clip
 * made with an older voice, model, speed or text from a current one.
 */
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '@shared/tts/config';

/** MiniMax model for every call (stored clips, conversation lines, chat read-aloud, voice samples). */
export const TTS_MODEL = 'speech-2.8-hd';
/** Radio Host: the clear "theatre" voice Jerome's tutor likes. */
export const TTS_VOICE = 'Chinese (Mandarin)_Radio_Host';
/**
 * Slow, learner speed (MiniMax accepts 0.5–2): the default for practice / lesson clips and conversations. STORED
 * card clips use the admin's `card_speed` instead (`houseSpeed(env, config)`; 0.8 by default since Dec 2026).
 */
export const TTS_SPEED = 0.6;
/** The encode is part of the settings: a service-side default change is very audible. */
export const TTS_AUDIO_SETTING = { format: 'mp3', sample_rate: 32000, bitrate: 128000, channel: 1 } as const;

export interface TtsSettings {
  model: string;
  voice: string;
  speed: number;
  /** Short hash of everything above + the encode: `s<8 hex>`. */
  hash: string;
}

/** 32-bit FNV-1a as 8 hex chars. Deterministic everywhere, no async crypto. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  const bytes = new TextEncoder().encode(text);
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function settingsHash(model: string, voice: string, speed: number): string {
  const a = TTS_AUDIO_SETTING;
  return 's' + fnv1a(`${model}|${voice}|${speed}|${a.format}|${a.sample_rate}|${a.bitrate}|${a.channel}`);
}

/**
 * Current settings. `TTS_SPEED_OVERRIDE` (wrangler var) lets the perceived speed be
 * matched if a model change speaks faster or slower at the same number; changing it
 * changes the hash, so the backfill regenerates every clip at the new speed.
 */
export function ttsSettings(env: { TTS_SPEED_OVERRIDE?: string } = {}, voice: string = TTS_VOICE, config?: CardSpeedConfig): TtsSettings {
  const speed = houseSpeed(env, config);
  return { model: TTS_MODEL, voice, speed, hash: settingsHash(TTS_MODEL, voice, speed) };
}

/** The parts of the admin's settings (TtsConfig) the stored-clip speed reads. */
export type CardSpeedConfig = Partial<Pick<TtsConfig, 'card_speed' | 'accepted_card_speeds'>>;

/**
 * The app's speed for NEW stored clips (MiniMax's scale; other providers map it, shared/tts): `TTS_SPEED_OVERRIDE`
 * when set, else the admin's `card_speed` (docs/AUDIO.md "Card speed"; default 0.8).
 */
export function houseSpeed(env: { TTS_SPEED_OVERRIDE?: string } = {}, config?: CardSpeedConfig): number {
  const override = Number(env.TTS_SPEED_OVERRIDE);
  if (Number.isFinite(override) && override >= 0.5 && override <= 2) return override;
  const c = config?.card_speed;
  return typeof c === 'number' && Number.isFinite(c) && c >= 0.5 && c <= 2 ? c : DEFAULT_TTS_CONFIG.card_speed;
}

/**
 * Older card speeds whose clips stay current (`accepted_card_speeds` minus the speed in use; docs/AUDIO.md "Card
 * speed"): a speed change never remakes the clips made before it.
 */
export function acceptedOlderCardSpeeds(env: { TTS_SPEED_OVERRIDE?: string } = {}, config?: CardSpeedConfig): number[] {
  const now = houseSpeed(env, config);
  const list = config?.accepted_card_speeds ?? DEFAULT_TTS_CONFIG.accepted_card_speeds;
  return Array.from(new Set(list.filter((s) => Number.isFinite(s) && s >= 0.5 && s <= 2 && s !== now)));
}

/**
 * The settings hash of a stored clip made by another provider (docs/AUDIO.md
 * "Providers"): provider, voice, the rate actually sent ('own' for Azure HD
 * voices, which ignore it) and the encode. MiniMax keeps `settingsHash` above,
 * so clips made before providers existed stay current.
 */
export function otherProviderHash(provider: 'azure' | 'google', voice: string, rate: number | 'own', encode: string): string {
  return 's' + fnv1a(`${provider}|${voice}|${rate}|${encode}`);
}

/**
 * The settings hash of a clip someone PICKED for one sentence (🔁 New audio → a voice + a speed, ✓ Use this;
 * docs/AUDIO.md "Pick the voice and speed"): `p` + the hash of what made it. A signature starting with `p` is
 * current whatever the admin's voice / pool / speed / provider settings are — the backfill, the pool and upgrades
 * never "fix" it back. Only an edited text remakes it (the signature's text half must still match).
 */
export function pickedClipHash(model: string, voice: string, speed: number): string {
  const a = TTS_AUDIO_SETTING;
  return 'p' + fnv1a(`picked|${model}|${voice}|${speed}|${a.format}|${a.sample_rate}|${a.bitrate}|${a.channel}`);
}

/** Was this clip picked by hand for its sentence (`pickedClipHash`)? SQL uses `LIKE 'p%'` for the same test. */
export function isPickedSignature(signature: string | null | undefined): boolean {
  return !!signature && signature.startsWith('p');
}

/** What a stored clip records: `<settings hash>.<text hash>`. A changed text or setting = stale. */
export function clipSignature(settings: Pick<TtsSettings, 'hash'>, text: string): string {
  return `${settings.hash}.${fnv1a(text.trim())}`;
}

/** Was this clip made with the current settings (whatever its text)? SQL uses `LIKE '<hash>.%'` for the same test. */
export function signatureHasSettings(signature: string | null | undefined, settings: Pick<TtsSettings, 'hash'>): boolean {
  return !!signature && signature.startsWith(`${settings.hash}.`);
}
