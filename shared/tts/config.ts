/**
 * TTS providers and the admin's audio settings (docs/AUDIO.md "Providers").
 *
 * Three providers can speak: MiniMax (the house voice), Azure Speech (the
 * permanent backup) and Google (live playback only, unless an admin puts it in
 * the stored order). The admin page (/admin/audio) and the MCP tools
 * `audio_settings_get` / `audio_settings_update` edit ONE `TtsConfig`, stored in
 * D1 (`tts_settings`, migration 0107) and read by the worker
 * (`services/tts/config.ts`, cached briefly). Defaults = the behaviour before
 * providers existed: MiniMax only for stored clips, Google as the live fallback.
 *
 * Pure: validation + the voice catalogues + speed mapping, shared by the worker
 * and the admin page.
 */

export type TtsProviderId = 'minimax' | 'azure' | 'google';
export const TTS_PROVIDERS: readonly TtsProviderId[] = ['minimax', 'azure', 'google'];
export const TTS_PROVIDER_NAMES: Record<TtsProviderId, string> = { minimax: 'MiniMax', azure: 'Azure Speech', google: 'Google' };

/** What a clip is spoken for: the app's own voice, or a speaker of a gender (chat / conversations). */
export type TtsVoiceRole = 'default' | 'female' | 'male';
export const TTS_VOICE_ROLES: readonly TtsVoiceRole[] = ['default', 'female', 'male'];

export interface TtsProviderConfig {
  enabled: boolean;
  /** Hard cap on requests per minute; the limiter learns the real rate below it. */
  max_rpm: number;
  voices: Record<TtsVoiceRole, string>;
  /**
   * How the app's speed (0.6 cards, 0.9 conversations; MiniMax's scale) maps to
   * this provider: rate = 1 + (speed − 1) × factor. 1 = the same number.
   */
  speed_factor: number;
  /**
   * The provider's own rate for conversation lines (1 = its natural pace) when
   * the learner hasn't picked a speed — conversations are a listening exercise,
   * clearly slower than native but still natural (shared/tts/conversation.ts).
   */
  conversation_rate: number;
}

export interface TtsConfig {
  /** Providers tried, in order, for clips that are KEPT (R2 + both apps' caches). */
  stored_order: TtsProviderId[];
  /** Providers tried, in order, for live playback nobody keeps (chat read-aloud fallback, role-play replies). */
  live_order: TtsProviderId[];
  /** When the first stored provider is available again, the backfill remakes clips a backup provider made. */
  upgrade_backup_clips: boolean;
  /**
   * With `upgrade_backup_clips`: only remake the backup clips of notes that come up
   * within this many days (a card due by the end of the owner's study day + N days,
   * ⚡ bumped, Up next, open homework) — the rest keep their backup clip (still current).
   * 1–60; null = no limit (every backup clip is remade). docs/AUDIO.md "Upgrade window".
   */
  upgrade_backup_window_days: number | null;
  /**
   * The MiniMax voices new stored SENTENCE clips (sentence sets, card sentence clues) are spread
   * over, picked by ear on /admin/audio (docs/AUDIO.md "Voice pool"). The house voice
   * (`providers.minimax.voices.default`) is always in it (`effectiveVoicePool`); a clip made in any
   * pool voice on the current model counts as current, so adding a voice never remakes a clip.
   * Default: just the house voice (= one voice, as before).
   */
  voice_pool: TtsPoolVoice[];
  /**
   * The speed NEW stored clips (word, card sentence, sentence-set rows) are made at, on MiniMax's scale (1 = its
   * natural rate; other providers map it through their `speed_factor`). 0.5–1.0. Default 0.8 since Dec 2026 ("faster
   * generation also changes the way they speak"); 0.6 before. docs/AUDIO.md "Card speed".
   */
  card_speed: number;
  /**
   * Older card speeds whose clips stay CURRENT (never remade by the backfill) while new clips are made at
   * `card_speed`: the house voice, every pool voice and each provider's default voice at these speeds count too.
   * Default [0.6] — the ~165k clips made before the change. At most 4. docs/AUDIO.md "Card speed".
   */
  accepted_card_speeds: number[];
  providers: Record<TtsProviderId, TtsProviderConfig>;
}

/** One voice of the pool: a MiniMax voice id and how its pace compares with the card speed. */
export interface TtsPoolVoice {
  id: string;
  /** Card speed × this (0.8–1.2; 1 = the card speed): evens out a voice that speaks noticeably faster or slower. */
  speed_factor: number;
}

export interface TtsVoiceOption {
  id: string;
  name: string;
  gender: 'female' | 'male';
  note?: string;
  /** Azure HD voices take no <prosody>: they speak at their own pace (speed ignored). */
  fixed_rate?: boolean;
}

/**
 * MiniMax voices taken OUT of the app by ear (Jerome, Dec 2026, after trying them in the 🔁 New audio picker): never
 * offered again — not a pool voice, not a role voice, not a conversation / chat / lesson voice, not a card voice —
 * and refused by every settings write. Kept here (not just deleted) so they are not re-added later:
 * `voicePoolExclusion` reports the reason (`audio_minimax_voices` → `excluded`). Clips already made in them keep
 * playing: stored clips play by R2 key, a picked take stays current (`p…` hash), `/api/practice/tts` still serves
 * an old request for one (an older app / a stored item) as it is. A stored setting that still names one is read as
 * the default (`parseStoredTtsConfig`). docs/AUDIO.md "Voices removed by ear".
 */
export const REMOVED_MINIMAX_VOICES: ReadonlyArray<{ id: string; name: string; gender: 'female' | 'male'; reason: string }> = [
  { id: 'Chinese (Mandarin)_News_Anchor', name: 'News Anchor', gender: 'female', reason: 'removed by ear (Dec 2026): sounds Cantonese' },
  { id: 'Chinese (Mandarin)_Mature_Woman', name: 'Mature Woman', gender: 'female', reason: 'removed by ear (Dec 2026): sounds weird' },
];

/** Why this voice was removed from the app (null = it wasn't). */
export function removedVoiceReason(id: string): string | null {
  return REMOVED_MINIMAX_VOICES.find((v) => v.id === id)?.reason ?? null;
}

/** The MiniMax voices offered per role (the full lesson catalogue stays in shared/lesson/voices.ts). */
export const MINIMAX_VOICES: readonly TtsVoiceOption[] = [
  { id: 'Chinese (Mandarin)_Radio_Host', name: 'Radio Host', gender: 'male', note: 'The app’s voice since Oct 2026' },
  { id: 'Chinese (Mandarin)_Kind-hearted_Antie', name: 'Kind-hearted Auntie', gender: 'female', note: 'The female voice since Dec 2026' },
  { id: 'presenter_female', name: 'Presenter (female)', gender: 'female' },
  { id: 'audiobook_female_1', name: 'Audiobook narrator (female)', gender: 'female' },
  { id: 'Chinese (Mandarin)_Male_Announcer', name: 'Male Announcer', gender: 'male' },
  { id: 'presenter_male', name: 'Presenter (male)', gender: 'male' },
  { id: 'audiobook_male_1', name: 'Audiobook narrator (male)', gender: 'male' },
];

/** The house voice every word clip is spoken in (and the pool's first voice). */
export const HOUSE_MINIMAX_VOICE = 'Chinese (Mandarin)_Radio_Host';

/**
 * MiniMax's `female` role voice (a female speaker another provider's voice is mapped to; the admin's samples).
 * Kind-hearted Auntie since Dec 2026 (News Anchor before: removed by ear). Never a stored clip's voice, so
 * changing it remakes nothing.
 */
export const DEFAULT_MINIMAX_FEMALE_VOICE = 'Chinese (Mandarin)_Kind-hearted_Antie';

/**
 * The MiniMax voices that may go in the voice pool (docs/AUDIO.md "Voice pool"): MiniMax's own
 * "Chinese (Mandarin)_" system voices (platform.minimax.io → System voice IDs; the admin's
 * `GET /api/admin/audio/minimax-voices` lists them live), kept to adult, neutral, clear standard
 * Mandarin speakers. Left out (Dec 2026): Cantonese and every regional / accented voice
 * (HK Flight Attendant, Southern Young Man), children and teens (every "Boy" / "Girl" voice,
 * Cute Spirit), elderly caricatures (Humorous Elder, Kind-hearted Elder, Gentle Senior),
 * sweet / soft / breathy female voices (Sweet Lady, Soft Girl, Warm Bestie, Wise Women) and
 * character / performance voices (Lyrical Voice, Stubborn Friend, Unrestrained Young Man, Arrogant
 * Miss); and, by ear, the voices in `REMOVED_MINIMAX_VOICES` (News Anchor, Mature Woman).
 * `voicePoolExclusion` (shared/tts/voicePool.ts) is the rule; a test keeps this list clean.
 */
export const MINIMAX_POOL_VOICES: readonly TtsVoiceOption[] = [
  { id: HOUSE_MINIMAX_VOICE, name: 'Radio Host', gender: 'male', note: 'The house voice: every clip until now' },
  { id: 'Chinese (Mandarin)_Male_Announcer', name: 'Male Announcer', gender: 'male', note: 'Announcer, crisp and neutral' },
  { id: 'Chinese (Mandarin)_Gentleman', name: 'Gentleman', gender: 'male', note: 'Formal, clear adult man' },
  { id: 'Chinese (Mandarin)_Sincere_Adult', name: 'Sincere Adult', gender: 'male', note: 'Plain, friendly adult man' },
  { id: 'Chinese (Mandarin)_Reliable_Executive', name: 'Reliable Executive', gender: 'male', note: 'Steady, businesslike man' },
  { id: 'Chinese (Mandarin)_Gentle_Youth', name: 'Gentle Youth', gender: 'male', note: 'Calm young adult man' },
  { id: 'Chinese (Mandarin)_Kind-hearted_Antie', name: 'Kind-hearted Auntie', gender: 'female', note: 'Friendly middle-aged woman' },
  { id: 'Chinese (Mandarin)_Warm-HeartedAunt', name: 'Warm-hearted Aunt', gender: 'female', note: 'Friendly middle-aged woman' },
];

/** At most this many voices in the pool (each adds a settings hash to the "current" test). */
export const VOICE_POOL_MAX = 12;
/** A pool voice's speed factor: 0.8–1.2 (1 = the card speed). */
export const POOL_SPEED_FACTOR_MIN = 0.8;
export const POOL_SPEED_FACTOR_MAX = 1.2;

/**
 * Azure zh-CN voices (learn.microsoft.com language-support + high-definition-voices,
 * Oct 2026). The HD (DragonHD / DragonHDFlash) voices exist only in some regions
 * (eastus, westeurope, southeastasia…) and ignore <prosody rate>.
 */
export const AZURE_VOICES: readonly TtsVoiceOption[] = [
  { id: 'zh-CN-XiaoxiaoNeural', name: 'Xiaoxiao 晓晓', gender: 'female', note: 'Clear, warm — the usual default' },
  { id: 'zh-CN-XiaochenNeural', name: 'Xiaochen 晓辰', gender: 'female', note: 'Casual, relaxed' },
  { id: 'zh-CN-XiaoyiNeural', name: 'Xiaoyi 晓伊', gender: 'female', note: 'Young, lively' },
  { id: 'zh-CN-YunxiNeural', name: 'Yunxi 云希', gender: 'male', note: 'Young man, clear' },
  { id: 'zh-CN-YunjianNeural', name: 'Yunjian 云健', gender: 'male', note: 'Adult man, energetic' },
  { id: 'zh-CN-YunyangNeural', name: 'Yunyang 云扬', gender: 'male', note: 'Newsreader' },
  { id: 'zh-CN-Xiaoxiao:DragonHDFlashLatestNeural', name: 'Xiaoxiao HD Flash', gender: 'female', note: 'HD — some regions only; own pace', fixed_rate: true },
  { id: 'zh-CN-Xiaochen:DragonHDFlashLatestNeural', name: 'Xiaochen HD Flash', gender: 'female', note: 'HD — some regions only; own pace', fixed_rate: true },
  { id: 'zh-CN-Yunxi:DragonHDFlashLatestNeural', name: 'Yunxi HD Flash', gender: 'male', note: 'HD — some regions only; own pace', fixed_rate: true },
  { id: 'zh-cn-Xiaochen:DragonHDLatestNeural', name: 'Xiaochen Dragon HD', gender: 'female', note: 'HD — some regions only; own pace', fixed_rate: true },
  { id: 'zh-cn-Yunfan:DragonHDLatestNeural', name: 'Yunfan Dragon HD', gender: 'male', note: 'HD — some regions only; own pace', fixed_rate: true },
];

export const GOOGLE_VOICES: readonly TtsVoiceOption[] = [
  { id: 'cmn-CN-Wavenet-C', name: 'Wavenet C', gender: 'female', note: 'The old fallback voice' },
  { id: 'cmn-CN-Wavenet-A', name: 'Wavenet A', gender: 'female' },
  { id: 'cmn-CN-Wavenet-B', name: 'Wavenet B', gender: 'male' },
  { id: 'cmn-CN-Wavenet-D', name: 'Wavenet D', gender: 'male' },
];

export const TTS_VOICE_CATALOGUE: Record<TtsProviderId, readonly TtsVoiceOption[]> = {
  minimax: MINIMAX_VOICES,
  azure: AZURE_VOICES,
  google: GOOGLE_VOICES,
};

/** A voice outside the catalogue is allowed when it looks like the provider's own ids. */
const VOICE_PATTERN: Record<TtsProviderId, RegExp> = {
  minimax: /^[A-Za-z0-9 ()_\-.]{2,80}$/,
  azure: /^[a-z]{2,3}-[A-Za-z]{2,4}-[A-Za-z0-9]+(:[A-Za-z0-9]+)?Neural$/,
  google: /^[a-z]{2,3}-[A-Z]{2}-[A-Za-z0-9-]+$/,
};

export function isFixedRateVoice(provider: TtsProviderId, voice: string): boolean {
  return provider === 'azure' && voice.includes(':');
}

/**
 * Each provider's speaking-rate range (1 = its natural pace) and the part of it
 * that still sounds natural for Mandarin (docs/AUDIO.md "Conversation speed"):
 * - MiniMax `voice_setting.speed` accepts 0.5–2; the model re-synthesises at
 *   the pace (no time-stretch), still clean at 0.5 (card clips are 0.6).
 * - Azure `<prosody rate>` accepts 0.5–2× (x-slow = 0.5, slow = 0.64); neural
 *   zh-CN voices drag and smear syllables below ~0.6.
 * - Google `speakingRate` accepts 0.25–4; WaveNet sounds robotic below ~0.6.
 * Above ~1.2 none of them is useful for a learner.
 */
export const PROVIDER_RATE_RANGE: Record<TtsProviderId, { min: number; max: number; good_min: number; good_max: number }> = {
  minimax: { min: 0.5, max: 2, good_min: 0.5, good_max: 1.2 },
  azure: { min: 0.5, max: 2, good_min: 0.6, good_max: 1.2 },
  google: { min: 0.25, max: 4, good_min: 0.6, good_max: 1.2 },
};

/**
 * The phone's / browser's own Chinese voice (Web Speech `utterance.rate`,
 * Android `TextToSpeech.setSpeechRate`; 1 = its natural pace), used only when
 * no generated clip can be had (offline, or none made yet). The card clips'
 * 0.6 is MiniMax's scale; a native-rate voice gets the same slow-but-natural
 * pace at 0.7 — what Azure's mapping gives too (`providerRate(azure, 0.6)`).
 * At the engine default 1.0 the Pixel's voice (Google's TTS engine) read new
 * example sentences far too fast (Oct 2026). Lab: `ChatVoice.DEVICE_SPEECH_RATE`, parity-tested.
 */
export const DEVICE_SPEECH_RATE = 0.7;

/** Azure F0 (free) allows 20 requests / 60 s: start well below it. */
export const AZURE_DEFAULT_MAX_RPM = 15;
export const RPM_LIMIT = 600;
/** `card_speed`: what new stored clips may be made at (MiniMax's scale). */
export const CARD_SPEED_MIN = 0.5;
export const CARD_SPEED_MAX = 1;
/** The card speed before Dec 2026: every clip made then (and its key carries no `-r…` rate). */
export const LEGACY_CARD_SPEED = 0.6;
export const ACCEPTED_CARD_SPEEDS_MAX = 4;
/** `upgrade_backup_window_days`: 1–60 days (null = no limit). */
export const UPGRADE_WINDOW_MIN_DAYS = 1;
export const UPGRADE_WINDOW_MAX_DAYS = 60;

export const DEFAULT_TTS_CONFIG: TtsConfig = {
  stored_order: ['minimax'],
  live_order: ['minimax', 'google'],
  upgrade_backup_clips: true,
  upgrade_backup_window_days: null,
  voice_pool: [{ id: HOUSE_MINIMAX_VOICE, speed_factor: 1 }],
  card_speed: 0.8,
  accepted_card_speeds: [LEGACY_CARD_SPEED],
  providers: {
    minimax: {
      enabled: true,
      max_rpm: 55,
      voices: { default: HOUSE_MINIMAX_VOICE, female: DEFAULT_MINIMAX_FEMALE_VOICE, male: 'Chinese (Mandarin)_Male_Announcer' },
      speed_factor: 1,
      conversation_rate: 0.85,
    },
    azure: {
      enabled: true,
      max_rpm: AZURE_DEFAULT_MAX_RPM,
      voices: { default: 'zh-CN-XiaoxiaoNeural', female: 'zh-CN-XiaoxiaoNeural', male: 'zh-CN-YunxiNeural' },
      // MiniMax 0.6 is slow but not half speed: 0.6 → 0.7 (−30 %), 0.8 → 0.85 (−15 %, the card speed since Dec 2026), 0.9 → 0.925.
      speed_factor: 0.75,
      // Azure's natural pace is brisk: 0.925 (the old 0.9 × factor) was "way too fast".
      conversation_rate: 0.75,
    },
    google: {
      enabled: true,
      max_rpm: 60,
      voices: { default: 'cmn-CN-Wavenet-C', female: 'cmn-CN-Wavenet-C', male: 'cmn-CN-Wavenet-B' },
      speed_factor: 1,
      conversation_rate: 0.8,
    },
  },
};

export function cloneTtsConfig(c: TtsConfig = DEFAULT_TTS_CONFIG): TtsConfig {
  return JSON.parse(JSON.stringify(c)) as TtsConfig;
}

/** The app's speed → this provider's rate (clamped 0.5–2, rounded to 0.01). */
export function providerRate(provider: TtsProviderConfig, speed: number): number {
  const factor = Number.isFinite(provider.speed_factor) ? provider.speed_factor : 1;
  const rate = 1 + (speed - 1) * factor;
  return Math.round(Math.min(2, Math.max(0.5, rate)) * 100) / 100;
}

/** Azure SSML `rate` attribute for a multiplier: 0.7 → "-30%". */
export function azureRateAttr(rate: number): string {
  const pct = Math.round((rate - 1) * 100);
  return `${pct >= 0 ? '+' : ''}${pct}%`;
}

function isProvider(v: unknown): v is TtsProviderId {
  return v === 'minimax' || v === 'azure' || v === 'google';
}

function pickOrder(v: unknown, label: string, problems: string[]): TtsProviderId[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) {
    problems.push(`${label} must be a list of providers`);
    return undefined;
  }
  const out: TtsProviderId[] = [];
  const before = problems.length;
  for (const p of v) {
    if (!isProvider(p)) problems.push(`${label}: unknown provider "${String(p)}"`);
    else if (out.includes(p)) problems.push(`${label}: ${p} is listed twice`);
    else out.push(p);
  }
  if (out.length === 0) problems.push(`${label} needs at least one provider`);
  return problems.length === before ? out : undefined;
}

/**
 * Merge a (partial) update into `base`, validated. Unknown keys are ignored;
 * every problem is reported (the page shows them, the API answers 400).
 * Orders may name a disabled / unconfigured provider: it is skipped at run time.
 */
export function mergeTtsConfig(base: TtsConfig, input: unknown): { config: TtsConfig; problems: string[] } {
  const problems: string[] = [];
  const config = cloneTtsConfig(base);
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { config, problems: ['settings must be an object'] };
  }
  const o = input as Record<string, unknown>;
  const stored = pickOrder(o.stored_order, 'stored_order', problems);
  if (stored) config.stored_order = stored;
  const live = pickOrder(o.live_order, 'live_order', problems);
  if (live) config.live_order = live;
  if (o.upgrade_backup_clips !== undefined) {
    if (typeof o.upgrade_backup_clips !== 'boolean') problems.push('upgrade_backup_clips must be true or false');
    else config.upgrade_backup_clips = o.upgrade_backup_clips;
  }
  if (o.upgrade_backup_window_days !== undefined) {
    const n = o.upgrade_backup_window_days;
    if (n === null) config.upgrade_backup_window_days = null;
    else if (typeof n !== 'number' || !Number.isInteger(n) || n < UPGRADE_WINDOW_MIN_DAYS || n > UPGRADE_WINDOW_MAX_DAYS) {
      problems.push(`upgrade_backup_window_days must be a whole number of days ${UPGRADE_WINDOW_MIN_DAYS}–${UPGRADE_WINDOW_MAX_DAYS}, or null for no limit`);
    } else config.upgrade_backup_window_days = n;
  }
  if (o.providers !== undefined) {
    if (o.providers === null || typeof o.providers !== 'object') problems.push('providers must be an object');
    else {
      for (const [id, raw] of Object.entries(o.providers as Record<string, unknown>)) {
        if (!isProvider(id)) {
          problems.push(`providers: unknown provider "${id}"`);
          continue;
        }
        if (raw === null || typeof raw !== 'object') {
          problems.push(`providers.${id} must be an object`);
          continue;
        }
        const p = raw as Record<string, unknown>;
        const target = config.providers[id];
        if (p.enabled !== undefined) {
          if (typeof p.enabled !== 'boolean') problems.push(`providers.${id}.enabled must be true or false`);
          else target.enabled = p.enabled;
        }
        if (p.max_rpm !== undefined) {
          const n = Number(p.max_rpm);
          if (typeof p.max_rpm !== 'number' || !Number.isInteger(n) || n < 1 || n > RPM_LIMIT) problems.push(`providers.${id}.max_rpm must be a whole number 1–${RPM_LIMIT}`);
          else target.max_rpm = n;
        }
        if (p.speed_factor !== undefined) {
          const n = Number(p.speed_factor);
          if (typeof p.speed_factor !== 'number' || !Number.isFinite(n) || n < 0 || n > 2) problems.push(`providers.${id}.speed_factor must be between 0 and 2`);
          else target.speed_factor = Math.round(n * 100) / 100;
        }
        if (p.conversation_rate !== undefined) {
          const n = Number(p.conversation_rate);
          const r = PROVIDER_RATE_RANGE[id];
          if (typeof p.conversation_rate !== 'number' || !Number.isFinite(n) || n < r.good_min || n > r.good_max) {
            problems.push(`providers.${id}.conversation_rate must be between ${r.good_min} and ${r.good_max}`);
          } else target.conversation_rate = Math.round(n * 100) / 100;
        }
        if (p.voices !== undefined) {
          if (p.voices === null || typeof p.voices !== 'object') problems.push(`providers.${id}.voices must be an object`);
          else {
            for (const [role, voice] of Object.entries(p.voices as Record<string, unknown>)) {
              if (!(TTS_VOICE_ROLES as readonly string[]).includes(role)) {
                problems.push(`providers.${id}.voices: unknown role "${role}"`);
                continue;
              }
              const v = typeof voice === 'string' ? voice.trim() : '';
              const known = TTS_VOICE_CATALOGUE[id].some((x) => x.id === v);
              const removed = removedVoiceReason(v);
              if (removed) problems.push(`providers.${id}.voices.${role}: "${v}" was ${removed}`);
              else if (!v || (!known && !VOICE_PATTERN[id].test(v))) problems.push(`providers.${id}.voices.${role}: "${String(voice)}" is not a ${TTS_PROVIDER_NAMES[id]} voice`);
              else target.voices[role as TtsVoiceRole] = v;
            }
          }
        }
      }
    }
  }
  if (o.voice_pool !== undefined) {
    const pool = pickVoicePool(o.voice_pool, config.providers.minimax.voices.default, problems);
    if (pool) config.voice_pool = pool;
  }
  if (o.card_speed !== undefined) {
    const n = o.card_speed;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < CARD_SPEED_MIN || n > CARD_SPEED_MAX) {
      problems.push(`card_speed must be between ${CARD_SPEED_MIN} and ${CARD_SPEED_MAX} (MiniMax's scale)`);
    } else config.card_speed = Math.round(n * 100) / 100;
  }
  if (o.accepted_card_speeds !== undefined) {
    const v = o.accepted_card_speeds;
    if (!Array.isArray(v) || v.length > ACCEPTED_CARD_SPEEDS_MAX || v.some((n) => typeof n !== 'number' || !Number.isFinite(n) || n < 0.5 || n > 2)) {
      problems.push(`accepted_card_speeds must be a list of at most ${ACCEPTED_CARD_SPEEDS_MAX} speeds, each 0.5–2`);
    } else config.accepted_card_speeds = Array.from(new Set((v as number[]).map((n) => Math.round(n * 100) / 100)));
  }
  return { config, problems };
}

/**
 * Validate a voice pool: a list of `{ id, speed_factor? }` (or bare ids), each a curated pool voice
 * (`MINIMAX_POOL_VOICES`) or the house voice, at most `VOICE_POOL_MAX`, no repeats.
 */
function pickVoicePool(v: unknown, house: string, problems: string[]): TtsPoolVoice[] | undefined {
  if (!Array.isArray(v)) {
    problems.push('voice_pool must be a list of voices');
    return undefined;
  }
  const before = problems.length;
  const out: TtsPoolVoice[] = [];
  for (const raw of v) {
    const entry = typeof raw === 'string' ? { id: raw } : raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
    const id = entry && typeof entry.id === 'string' ? entry.id.trim() : '';
    if (!id) {
      problems.push('voice_pool: every entry needs a voice id');
      continue;
    }
    const removed = removedVoiceReason(id);
    if (removed) {
      problems.push(`voice_pool: "${id}" was ${removed}`);
      continue;
    }
    if (id !== house && !MINIMAX_POOL_VOICES.some((x) => x.id === id)) {
      problems.push(`voice_pool: "${id}" is not one of the curated Mandarin voices`);
      continue;
    }
    if (out.some((x) => x.id === id)) {
      problems.push(`voice_pool: "${id}" is listed twice`);
      continue;
    }
    let factor = 1;
    if (entry!.speed_factor !== undefined) {
      const n = entry!.speed_factor;
      if (typeof n !== 'number' || !Number.isFinite(n) || n < POOL_SPEED_FACTOR_MIN || n > POOL_SPEED_FACTOR_MAX) {
        problems.push(`voice_pool: "${id}" speed_factor must be between ${POOL_SPEED_FACTOR_MIN} and ${POOL_SPEED_FACTOR_MAX}`);
        continue;
      }
      factor = Math.round(n * 100) / 100;
    }
    out.push({ id, speed_factor: factor });
  }
  if (out.length > VOICE_POOL_MAX) problems.push(`voice_pool: at most ${VOICE_POOL_MAX} voices`);
  return problems.length === before ? out : undefined;
}

/**
 * A stored row may still name a voice removed since it was saved (`REMOVED_MINIMAX_VOICES`; production had
 * `female: News Anchor` explicitly): drop it so the default takes its place — a role voice → the default for that
 * role, a pool entry → left out (the rest of the pool kept, so no other pool voice's clips turn stale).
 */
function withoutRemovedVoices(stored: unknown): unknown {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return stored;
  const o = { ...(stored as Record<string, unknown>) };
  if (Array.isArray(o.voice_pool)) {
    o.voice_pool = o.voice_pool.filter((e) => {
      const id = typeof e === 'string' ? e : e && typeof e === 'object' ? (e as { id?: unknown }).id : null;
      return !(typeof id === 'string' && removedVoiceReason(id.trim()));
    });
  }
  if (o.providers && typeof o.providers === 'object' && !Array.isArray(o.providers)) {
    const providers = { ...(o.providers as Record<string, unknown>) };
    for (const [pid, raw] of Object.entries(providers)) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const p = { ...(raw as Record<string, unknown>) };
      if (p.voices && typeof p.voices === 'object' && !Array.isArray(p.voices)) {
        p.voices = Object.fromEntries(
          Object.entries(p.voices as Record<string, unknown>).filter(([, v]) => !(typeof v === 'string' && removedVoiceReason(v.trim()))),
        );
      }
      providers[pid] = p;
    }
    o.providers = providers;
  }
  return o;
}

/** A stored row → a usable config (bad or missing parts fall back to the defaults, never throw). */
export function parseStoredTtsConfig(raw: string | null | undefined): TtsConfig {
  if (!raw) return cloneTtsConfig();
  try {
    const { config, problems } = mergeTtsConfig(DEFAULT_TTS_CONFIG, withoutRemovedVoices(JSON.parse(raw)));
    if (problems.length) console.warn('[tts-config] stored settings had problems (defaults used for those parts):', problems);
    return config;
  } catch {
    return cloneTtsConfig();
  }
}

/** Which providers an order actually tries: enabled + configured, in order. */
export function usableOrder(order: readonly TtsProviderId[], config: TtsConfig, configured: Record<TtsProviderId, boolean>): TtsProviderId[] {
  return order.filter((p) => config.providers[p]?.enabled && configured[p]);
}
