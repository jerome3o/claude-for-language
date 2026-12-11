/**
 * The voice pool (docs/AUDIO.md "Voice pool"): several plain, standard-Mandarin MiniMax voices
 * that new stored SENTENCE clips are spread over, so example sentences are not all in one voice.
 * Word clips keep the house voice.
 *
 * Pure: the curation rule (what may never be in the pool), the effective pool (house voice
 * always in), and the deterministic per-sentence pick. Used by the worker (ensureClip, the admin
 * routes) and the admin page.
 */
import {
  HOUSE_MINIMAX_VOICE,
  MINIMAX_POOL_VOICES,
  MINIMAX_VOICES,
  POOL_SPEED_FACTOR_MAX,
  POOL_SPEED_FACTOR_MIN,
  REMOVED_MINIMAX_VOICES,
  removedVoiceReason,
  type TtsConfig,
  type TtsPoolVoice,
} from './config';

// ---------------------------------------------------------------- curation

/**
 * Voices judged by ear / by MiniMax's notes whose names give nothing away
 * (shared/lesson/voices.ts has the same reading for conversations).
 */
export const VOICE_POOL_DENYLIST: Readonly<Record<string, string>> = {
  'Chinese (Mandarin)_Wise_Women': 'soft, intimate delivery',
  'Chinese (Mandarin)_HK_Flight_Attendant': 'Hong Kong accent',
};

/**
 * What keeps a voice out of the pool (Jerome, Dec 2026: "I only want Mandarin ones… keep them
 * normal"). Matched against the voice id, its name and MiniMax's description, split into words
 * ("IntellectualGirl" → "Intellectual Girl").
 */
export const VOICE_POOL_EXCLUSIONS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /\bcantonese\b|粤语|粵語/i, reason: 'Cantonese' },
  { pattern: /\b(dialects?|regional|accent|accented)\b|方言|口音/i, reason: 'a dialect or non-standard accent' },
  {
    pattern: /\b(hk|hong kong|taiwan|taiwanese|southern|northern|northeast(ern)?|dongbei|sichuan(ese)?|shanghai(nese)?|hokkien|wu|minnan)\b|台湾|台灣|东北|四川|港/i,
    reason: 'a regional speaker',
  },
  { pattern: /\b(child|children|kids?|boys?|girls?|baby|little|teen|teenage|teenager|loli)\b|童|萝莉|少女|少年/i, reason: 'a child, teen or "girl" voice' },
  { pattern: /\b(elder|elderly|senior|grandpa|grandma|grandfather|grandmother|old man|old woman)\b|爷爷|奶奶|老人/i, reason: 'an elderly voice' },
  {
    pattern: /\b(cartoon|anime|spirit|cute|lovely|sweet|flirty|flirt|flirtatious|seductive|sexy|sultry|whisper|whispering|whispery|asmr|soft|breathy|bashful|bestie|intimate|lyrical|humorous|comic|funny)\b|撒娇|甜美|御姐|性感|嗲/i,
    reason: 'a cute, sweet, soft or performance style',
  },
  {
    pattern: /\b(role|roleplay|character|arrogant|stubborn|unrestrained|playful|domineering|villain|princess|queen|king|warrior|robot|monster|narrator of tales)\b|角色/i,
    reason: 'a character / role voice',
  },
];

/** "Chinese (Mandarin)_Warm-HeartedAunt" → "Chinese Mandarin Warm Hearted Aunt". */
export function voiceWords(text: string): string {
  return text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-()/,.;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Why this voice may not be in the pool (null = it may). Only "Chinese (Mandarin)_" voices are standard Mandarin. */
export function voicePoolExclusion(voice: { id: string; name?: string | null; description?: string | readonly string[] | null; note?: string | null }): string | null {
  if (!voice.id.startsWith('Chinese (Mandarin)_')) return 'not one of MiniMax’s "Chinese (Mandarin)" voices';
  const removed = removedVoiceReason(voice.id);
  if (removed) return removed;
  const denied = VOICE_POOL_DENYLIST[voice.id];
  if (denied) return denied;
  const description = Array.isArray(voice.description) ? voice.description.join(' ') : (voice.description ?? '');
  const text = voiceWords([voice.id.slice('Chinese (Mandarin)_'.length), voice.name ?? '', description, voice.note ?? ''].join(' '));
  for (const rule of VOICE_POOL_EXCLUSIONS) if (rule.pattern.test(text)) return rule.reason;
  return null;
}

// ---------------------------------------------------------------- the pool

export type PoolGender = 'female' | 'male';

/** A pool voice's gender: the curated catalogue, else the MiniMax role catalogue, else its id. */
export function poolVoiceGender(id: string): PoolGender {
  const known = MINIMAX_POOL_VOICES.find((v) => v.id === id) ?? MINIMAX_VOICES.find((v) => v.id === id) ?? REMOVED_MINIMAX_VOICES.find((v) => v.id === id);
  if (known) return known.gender;
  return /female|woman|women|lady|aunt|antie|girl/i.test(id) ? 'female' : 'male';
}

export function poolVoiceName(id: string): string {
  return MINIMAX_POOL_VOICES.find((v) => v.id === id)?.name ?? MINIMAX_VOICES.find((v) => v.id === id)?.name ?? REMOVED_MINIMAX_VOICES.find((v) => v.id === id)?.name ?? id.replace(/^Chinese \(Mandarin\)_/, '').replace(/_/g, ' ');
}

/**
 * The pool as it is used: the house voice (MiniMax's `default`) first — always in, whatever is
 * stored —, then the stored voices in their order, each once, factors clamped.
 */
export function effectiveVoicePool(config: Pick<TtsConfig, 'voice_pool' | 'providers'>): TtsPoolVoice[] {
  const house = config.providers.minimax.voices.default || HOUSE_MINIMAX_VOICE;
  const stored = Array.isArray(config.voice_pool) ? config.voice_pool : [];
  const clamp = (n: unknown) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.min(POOL_SPEED_FACTOR_MAX, Math.max(POOL_SPEED_FACTOR_MIN, Math.round(n * 100) / 100)) : 1;
  const out: TtsPoolVoice[] = [{ id: house, speed_factor: clamp(stored.find((v) => v.id === house)?.speed_factor ?? 1) }];
  for (const v of stored) {
    if (!v || typeof v.id !== 'string' || out.some((x) => x.id === v.id)) continue;
    out.push({ id: v.id, speed_factor: clamp(v.speed_factor) });
  }
  return out;
}

/** The MiniMax speed a pool voice speaks card clips at: the card speed × its factor (0.5–2, 2 decimals). */
export function poolVoiceSpeed(cardSpeed: number, voice: Pick<TtsPoolVoice, 'speed_factor'>): number {
  const s = cardSpeed * (Number.isFinite(voice.speed_factor) ? voice.speed_factor : 1);
  return Math.round(Math.min(2, Math.max(0.5, s)) * 100) / 100;
}

/** 32-bit FNV-1a: the same text always gives the same number, on every runtime. */
export function poolHash(text: string): number {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(text)) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * The pool voice one sentence is spoken in: deterministic per `key` (the sentence text), so the
 * same sentence keeps its voice — a tutor's note and every student copy, a remade clip. When the
 * candidates have both genders, half the sentences go to each (a male-heavy pool still sounds
 * balanced); then a voice of that gender. `avoid` = a voice not to pick (🔁 New audio · another
 * voice), ignored when it is the only one.
 */
export function pickPoolVoice<T extends Pick<TtsPoolVoice, 'id'>>(pool: readonly T[], key: string, opts: { avoid?: string | null } = {}): T | null {
  if (pool.length === 0) return null;
  const candidates = opts.avoid && pool.some((v) => v.id !== opts.avoid) ? pool.filter((v) => v.id !== opts.avoid) : [...pool];
  const h = poolHash(key.trim());
  const female = candidates.filter((v) => poolVoiceGender(v.id) === 'female');
  const male = candidates.filter((v) => poolVoiceGender(v.id) === 'male');
  if (female.length && male.length) {
    const side = h % 2 === 0 ? female : male;
    return side[Math.floor(h / 2) % side.length];
  }
  return candidates[h % candidates.length];
}
