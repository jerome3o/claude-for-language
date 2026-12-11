/**
 * The admin's audio settings at run time (docs/AUDIO.md "Providers"): read from
 * D1 (`tts_settings`, one row) and cached per isolate for a short while, plus
 * the decisions that follow from them:
 * - `providerVoice`: which voice + rate a provider speaks a request in (a
 *   MiniMax catalogue voice is mapped by its gender through another provider's
 *   voices);
 * - `storedClipPolicy`: which providers' clips count as CURRENT for stored
 *   clips — the first usable provider's always; the backups' too while it is
 *   unavailable (account paused) or when "upgrade backup clips" is off, and then
 *   whatever settings a backup made them with (`kept`: a backup's voice / speed
 *   change never remakes its clips) — and, with an upgrade window, which backup
 *   clips the backfill still remakes (only those of notes due within the window;
 *   docs/AUDIO.md "Upgrade window", "Backup clips are kept").
 */
import type { Env } from '../../types';
import {
  DEFAULT_TTS_CONFIG,
  cloneTtsConfig,
  isFixedRateVoice,
  parseStoredTtsConfig,
  providerRate,
  REMOVED_MINIMAX_VOICES,
  usableOrder,
  clampConversationRate,
  conversationVoiceGender,
  conversationVoiceProvider,
  deliveryParams,
  type ConversationDelivery,
  type TtsConfig,
  type TtsProviderId,
  type TtsVoiceRole,
} from '@shared/tts';
import { conversationVoice } from '@shared/lesson/voices';
import { effectiveVoicePool, poolVoiceSpeed } from '@shared/tts/voicePool';
import { configuredProviders, AZURE_OUTPUT_FORMAT, TTS_PROVIDER_IMPLS } from './providers';
import { acceptedOlderCardSpeeds, houseSpeed, otherProviderHash, settingsHash, TTS_MODEL } from './settings';
import type { AccountProblem } from './account';
import { forgetKnownAccountPauses } from './known-pauses';

export const TTS_CONFIG_CACHE_MS = 30_000;

let cached: { at: number; config: TtsConfig } | null = null;

/** Tests / a save: forget the cached settings (this isolate). */
export function clearTtsConfigCache(): void {
  cached = null;
  cachedAccounts = null;
  forgetKnownAccountPauses();
}

export async function loadTtsConfig(env: Pick<Env, 'DB'>, now = Date.now()): Promise<TtsConfig> {
  if (cached && now - cached.at < TTS_CONFIG_CACHE_MS) return cached.config;
  let config: TtsConfig;
  try {
    const row = env.DB ? await env.DB.prepare('SELECT settings FROM tts_settings WHERE id = 1').first<{ settings: string }>() : null;
    config = parseStoredTtsConfig(row?.settings ?? null);
  } catch {
    // No table yet (a migration not applied) or a blip: the defaults = today's behaviour.
    config = cloneTtsConfig(DEFAULT_TTS_CONFIG);
  }
  cached = { at: now, config };
  return config;
}

export async function saveTtsConfig(db: D1Database, config: TtsConfig, userId: string | null): Promise<void> {
  await db
    .prepare(
      `INSERT INTO tts_settings (id, settings, updated_at, updated_by) VALUES (1, ?, datetime('now'), ?)
       ON CONFLICT(id) DO UPDATE SET settings = excluded.settings, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    )
    .bind(JSON.stringify(config), userId)
    .run();
  clearTtsConfigCache();
}

export async function ttsSettingsUpdatedAt(db: D1Database): Promise<{ updated_at: string | null; updated_by: string | null }> {
  try {
    const row = await db.prepare('SELECT updated_at, updated_by FROM tts_settings WHERE id = 1').first<{ updated_at: string; updated_by: string | null }>();
    return { updated_at: row?.updated_at ?? null, updated_by: row?.updated_by ?? null };
  } catch {
    return { updated_at: null, updated_by: null };
  }
}

// ---------- Voices ----------

/** The role a requested MiniMax voice plays: the app's own voice, or a speaker of a gender. */
export function voiceRole(requested: string | undefined, config: TtsConfig): TtsVoiceRole {
  if (!requested || requested === config.providers.minimax.voices.default) return 'default';
  const known = conversationVoice(requested)?.gender ?? REMOVED_MINIMAX_VOICES.find((v) => v.id === requested)?.gender;
  return known ?? (/female/i.test(requested) ? 'female' : /male/i.test(requested) ? 'male' : 'default');
}

/**
 * The voice + rate `provider` speaks a request in. MiniMax keeps a requested
 * catalogue voice as it is (and its speed); another provider maps it through
 * its voice for that role, and its rate through `speed_factor`.
 */
export function providerVoice(
  provider: TtsProviderId,
  config: TtsConfig,
  req: { voiceId?: string; speed: number },
): { voice: string; rate: number } {
  if (provider === 'minimax') return { voice: req.voiceId ?? config.providers.minimax.voices.default, rate: req.speed };
  const p = config.providers[provider];
  const voice = p.voices[voiceRole(req.voiceId, config)];
  return { voice, rate: providerRate(p, req.speed) };
}

/**
 * The voice, rate and style `provider` speaks a CONVERSATION line in
 * (docs/AUDIO.md "Conversation audio"). The device resolves the voice in the
 * active provider's own catalogue (shared/lesson/conversationAudio.ts); a
 * voice of another provider — a fallback, or a clip asked for before the
 * provider changed — is mapped through this provider's voice for its gender.
 * The rate is the provider's own (clamped to its natural-sounding range);
 * `speed` undefined = the provider's admin `conversation_rate`.
 */
export function conversationProviderVoice(
  provider: TtsProviderId,
  config: TtsConfig,
  req: { voiceId?: string; speed?: number; delivery?: ConversationDelivery },
): { voice: string; rate: number; style?: string; emotion?: string } {
  const p = config.providers[provider];
  let voice: string;
  // A voice removed by ear is still spoken as it is by MiniMax for an older app's request (its clip is cached).
  const removed = !!req.voiceId && REMOVED_MINIMAX_VOICES.some((v) => v.id === req.voiceId);
  if (req.voiceId && (conversationVoiceProvider(req.voiceId) === provider || (removed && provider === 'minimax'))) voice = req.voiceId;
  else {
    const gender = (req.voiceId && conversationVoiceGender(req.voiceId)) || voiceRole(req.voiceId, config);
    voice = p.voices[gender === 'female' || gender === 'male' ? gender : 'default'];
  }
  const rate = clampConversationRate(provider, req.speed ?? p.conversation_rate);
  const params = deliveryParams(provider, voice, req.delivery ?? 'natural');
  return { voice, rate, style: params?.azure_style, emotion: params?.minimax_emotion };
}

/** The provider conversation clips come from now: the first stored provider, the next while it is paused. */
export function activeConversationProvider(policy: Pick<StoredClipPolicy, 'order' | 'primaryUnavailable'>): TtsProviderId {
  if (!policy.order.length) return 'minimax';
  return policy.primaryUnavailable && policy.order[1] ? policy.order[1] : policy.order[0];
}

/**
 * The settings hash of a stored clip `provider` makes with its default voice at the house speed (or at `speed`:
 * an older card speed whose clips stay current, docs/AUDIO.md "Card speed").
 */
export function storedClipHash(provider: TtsProviderId, config: TtsConfig, env: { TTS_SPEED_OVERRIDE?: string } = {}, at?: number): string {
  const speed = at ?? houseSpeed(env, config);
  if (provider === 'minimax') return settingsHash(TTS_MODEL, config.providers.minimax.voices.default, speed);
  const { voice, rate } = providerVoice(provider, config, { speed });
  const fixed = isFixedRateVoice(provider, voice);
  return otherProviderHash(provider, voice, fixed ? 'own' : rate, provider === 'azure' ? AZURE_OUTPUT_FORMAT : 'mp3-24k');
}

// ---------- The voice pool (docs/AUDIO.md "Voice pool") ----------

/** A pool voice as stored clips use it: its MiniMax speed at the house speed, and its settings hash. */
export interface PoolVoiceSpec {
  id: string;
  speed_factor: number;
  speed: number;
  hash: string;
}

/**
 * The effective pool (house voice first, always in) with each voice's speed and stored-clip
 * settings hash — `settingsHash(model, voice, speed)`, the house voice's own formula, so the house
 * voice's hash is exactly `storedClipHash('minimax')` and no existing clip changes.
 */
export function voicePoolSpecs(config: TtsConfig, env: { TTS_SPEED_OVERRIDE?: string } = {}, at?: number): PoolVoiceSpec[] {
  const speed = at ?? houseSpeed(env, config);
  return effectiveVoicePool(config).map((v) => {
    const s = poolVoiceSpeed(speed, v);
    return { id: v.id, speed_factor: v.speed_factor, speed: s, hash: settingsHash(TTS_MODEL, v.id, s) };
  });
}

// ---------- Which providers are available ----------

let cachedAccounts: { at: number; problems: Partial<Record<TtsProviderId, AccountProblem | null>> } | null = null;

/** Account problems per provider (the limiter DOs), cached like the config. A failed lookup = fine. */
export async function providerAccountProblems(env: Env, now = Date.now()): Promise<Partial<Record<TtsProviderId, AccountProblem | null>>> {
  if (cachedAccounts && now - cachedAccounts.at < TTS_CONFIG_CACHE_MS) return cachedAccounts.problems;
  const problems: Partial<Record<TtsProviderId, AccountProblem | null>> = {};
  if (env.TTS_LIMITER) {
    await Promise.all(
      (['minimax', 'azure', 'google'] as const).map(async (p) => {
        try {
          problems[p] = await env.TTS_LIMITER!.get(env.TTS_LIMITER!.idFromName(p)).accountStatus();
        } catch {
          problems[p] = null;
        }
      }),
    );
  }
  cachedAccounts = { at: now, problems };
  return problems;
}

export interface StoredClipPolicy {
  /** Providers tried for stored clips, in order (enabled + configured). */
  order: TtsProviderId[];
  primary: TtsProviderId | null;
  /** The first provider is account-paused (no credit / bad key). */
  primaryUnavailable: boolean;
  /** Providers whose clips (made with their current settings) count as current. */
  acceptable: TtsProviderId[];
  hashes: Record<TtsProviderId, string>;
  /** The hashes of `acceptable` — the backfill's "current" test. */
  acceptableHashes: string[];
  /**
   * Backup providers whose clips count as current WHATEVER settings hash they carry
   * (docs/AUDIO.md "Backup clips are kept"): a backup's voice / speed / model change never
   * remakes its clips — not with the first provider, not with the backup itself. Every backup
   * of the stored order, unless the upgrade is on with no window and the first provider is
   * available (then every backup clip is upgraded). A clip without provenance (NULL
   * signature: before providers, a custom voice) is never kept.
   */
  kept: TtsProviderId[];
  /** `kept` as the `audio_provider` columns record it ('gtts' for Google). */
  keptStored: string[];
  /**
   * The upgrade window (docs/AUDIO.md "Upgrade window"): upgrade on, the first provider
   * available and `upgrade_backup_window_days` set. The backups' clips then count as current
   * everywhere (they are in `acceptable`) and the backfill remakes only those of notes that
   * come up within `days` (its `upgrade` tier, whatever settings they were made with) —
   * `hashes` are the backups' current settings hashes, `stored` their `audio_provider` values.
   * Null = no window (upgrade everything, or nothing).
   */
  upgradeWindow: UpgradeWindowPolicy | null;
  /**
   * The voice pool (docs/AUDIO.md "Voice pool"): new sentence clips pick one of these MiniMax
   * voices. A MiniMax clip in ANY pool voice counts as current (its hash is in
   * `acceptableHashes` with the house voice's) — so adding a voice never makes a clip stale.
   */
  pool: PoolVoiceSpec[];
  /**
   * Every MiniMax hash that is current: the house voice and each pool voice at the card speed AND at every older
   * accepted card speed (docs/AUDIO.md "Card speed": 0.6 clips stay current while new ones are made at 0.8).
   */
  minimaxHashes?: string[];
}

export interface UpgradeWindowPolicy {
  days: number;
  providers: TtsProviderId[];
  hashes: string[];
  stored: string[];
}

/** What the `audio_provider` columns record for these providers. */
export function storedProviderValues(providers: readonly TtsProviderId[]): string[] {
  return providers.map((p) => TTS_PROVIDER_IMPLS[p].stored);
}

/** Pure: which providers' clips are current. */
export function acceptableProviders(order: TtsProviderId[], upgradeBackupClips: boolean, primaryUnavailable: boolean): TtsProviderId[] {
  if (order.length === 0) return [];
  if (!upgradeBackupClips || primaryUnavailable) return [...order];
  return [order[0]];
}

export function buildStoredClipPolicy(
  config: TtsConfig,
  configured: Record<TtsProviderId, boolean>,
  accountProblems: Partial<Record<TtsProviderId, AccountProblem | null>>,
  env: { TTS_SPEED_OVERRIDE?: string } = {},
): StoredClipPolicy {
  const order = usableOrder(config.stored_order, config, configured);
  const primary = order[0] ?? null;
  const primaryUnavailable = !!(primary && accountProblems[primary]);
  const hashes = {
    minimax: storedClipHash('minimax', config, env),
    azure: storedClipHash('azure', config, env),
    google: storedClipHash('google', config, env),
  };
  const days = config.upgrade_backup_window_days;
  const windowed = config.upgrade_backup_clips && !primaryUnavailable && order.length > 1 && typeof days === 'number' && days > 0;
  // A window: backup clips stay current (as with upgrade off); the backfill upgrades only those due soon.
  const acceptable = windowed ? [...order] : acceptableProviders(order, config.upgrade_backup_clips, primaryUnavailable);
  // MiniMax's clips are current in the house voice AND in every other pool voice (adding a voice
  // to the pool never makes a clip stale; docs/AUDIO.md "Voice pool").
  const pool = voicePoolSpecs(config, env);
  // Older card speeds (docs/AUDIO.md "Card speed"): clips made at them stay current — the house voice, every pool
  // voice and each backup's default voice — so changing the speed never remakes a clip.
  const older = acceptedOlderCardSpeeds(env, config);
  const olderMinimax = older.flatMap((at) => [storedClipHash('minimax', config, env, at), ...voicePoolSpecs(config, env, at).map((v) => v.hash)]);
  const minimaxHashes = Array.from(new Set([hashes.minimax, ...pool.map((v) => v.hash), ...olderMinimax]));
  const hashesFor = (p: TtsProviderId) =>
    p === 'minimax' ? minimaxHashes : Array.from(new Set([hashes[p], ...older.map((at) => storedClipHash(p, config, env, at))]));
  // Nothing usable: judge clips against MiniMax's settings (the counts stay meaningful).
  const acceptableHashes = acceptable.length ? acceptable.flatMap(hashesFor) : minimaxHashes;
  const backups = order.slice(1).filter((p) => hashes[p] !== hashes[order[0]]);
  const upgradeWindow = windowed && backups.length
    ? {
        days: days as number,
        providers: backups,
        // The backups' hashes at the card speed and every older accepted one (never one the first provider also has).
        hashes: Array.from(new Set(backups.flatMap(hashesFor))).filter((h) => !hashesFor(order[0]).includes(h)),
        stored: storedProviderValues(backups),
      }
    : null;
  // Upgrade every backup clip (on, no window, the first provider answering): none kept.
  // Otherwise a backup's clips are current whatever its settings were (a speed change on the
  // stand-in never costs a remake).
  const upgradeAll = config.upgrade_backup_clips && !primaryUnavailable && !windowed;
  const kept = upgradeAll ? [] : order.slice(1);
  return { order, primary, primaryUnavailable, acceptable, hashes, acceptableHashes, kept, keptStored: storedProviderValues(kept), upgradeWindow, pool, minimaxHashes };
}

/**
 * The policy a clip picked by the backfill's `upgrade` tier is made under: the backups' clips
 * are NOT current for it (so `ensureClip` remakes it with the first provider, and a student's
 * copy makes its tutor's clip once and shares it). Without a window: the policy itself.
 */
export function upgradeClipPolicy(policy: StoredClipPolicy): StoredClipPolicy {
  const w = policy.upgradeWindow;
  if (!w) return policy;
  const acceptable = policy.acceptable.filter((p) => !w.providers.includes(p));
  const acceptableHashes = policy.acceptableHashes.filter((h) => !w.hashes.includes(h));
  const kept = policy.kept.filter((p) => !w.providers.includes(p));
  return {
    ...policy,
    acceptable,
    acceptableHashes: acceptableHashes.length ? acceptableHashes : policy.minimaxHashes ?? [policy.hashes.minimax, ...policy.pool.map((v) => v.hash).filter((h) => h !== policy.hashes.minimax)],
    kept,
    keptStored: storedProviderValues(kept),
    upgradeWindow: null,
  };
}

export async function storedClipPolicy(env: Env): Promise<StoredClipPolicy> {
  const config = await loadTtsConfig(env);
  const problems = await providerAccountProblems(env);
  return buildStoredClipPolicy(config, configuredProviders(env), problems, env);
}
