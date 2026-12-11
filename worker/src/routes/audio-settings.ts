/**
 * Admin: which TTS provider speaks, in what order, in which voices
 * (docs/AUDIO.md "Providers"). Behind adminMiddleware; the admin page
 * (/admin/audio) and the MCP tools `audio_settings_get` / `audio_settings_update`
 * call these.
 *
 * - GET  /api/admin/audio/settings → { settings, defaults, catalogue, providers[], effective }
 * - PUT  /api/admin/audio/settings   { …partial settings } → the same (400 + problems)
 * - POST /api/admin/audio/sample     { provider, voice?, text?, speed? } → { audio_base64, content_type, … }
 * - GET  /api/admin/audio/minimax-voices → MiniMax's own "Chinese (Mandarin)_" system voices (Get Voice API), each
 *        marked curated / in the pool / excluded and why (docs/AUDIO.md "Voice pool")
 * - POST /api/admin/audio/pool-sample  { voice, speed_factor? } → the pool sample sentence in that voice at the card
 *        speed, made once (MiniMax, limiter, interactive) and kept in R2 `voice-samples/pool-v1/…`
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { adminMiddleware } from '../middleware/auth';
import {
  DEFAULT_TTS_CONFIG,
  MINIMAX_POOL_VOICES,
  POOL_SPEED_FACTOR_MAX,
  POOL_SPEED_FACTOR_MIN,
  TTS_PROVIDERS,
  TTS_PROVIDER_NAMES,
  TTS_VOICE_CATALOGUE,
  isFixedRateVoice,
  mergeTtsConfig,
  providerRate,
  usableOrder,
  type TtsConfig,
  type TtsProviderId,
} from '@shared/tts';
import { effectiveVoicePool, poolVoiceSpeed, voicePoolExclusion } from '@shared/tts/voicePool';
import { buildStoredClipPolicy, voicePoolSpecs, loadTtsConfig, saveTtsConfig, ttsSettingsUpdatedAt, clearTtsConfigCache } from '../services/tts/config';
import { configuredProviders, listAzureVoices, listMiniMaxSystemVoices, type MiniMaxSystemVoice } from '../services/tts/providers';
import { fakeClip } from '../services/audio-lessons/fake';
import { limiterStub } from '../services/tts/limiter';
import { bytesToBase64, callProviderTTS } from '../services/audio';
import { houseSpeed } from '../services/tts/settings';
import type { LimiterSnapshot } from '../durable/tts-limiter';
import type { AccountProblem } from '../services/tts/account';

const routes = new Hono<{ Bindings: Env }>();
routes.use('/admin/audio/*', adminMiddleware);

export const SAMPLE_TEXT = '你好！我们今天学习新的生词。';
/** The ONE everyday sentence every pool voice is auditioned with (same line → a fair comparison). */
export const POOL_SAMPLE_TEXT = '我们明天早上一起去公园散步吧。';
/** Bump when POOL_SAMPLE_TEXT or the model changes, so the kept samples are made again. */
export const POOL_SAMPLE_VERSION = 1;

export function poolSampleKey(voice: string, speed: number): string {
  return `voice-samples/pool-v${POOL_SAMPLE_VERSION}/${voice.replace(/[^A-Za-z0-9_-]+/g, '_')}-${speed}.mp3`;
}

function iso(ms: number | null | undefined): string | null {
  return ms ? new Date(ms).toISOString() : null;
}

function accountView(p: AccountProblem | null | undefined, now: number) {
  if (!p) return null;
  return {
    code: p.code,
    message: p.message,
    since: iso(p.since),
    errors_in_a_row: p.streak,
    paused_until: p.pausedUntil > now ? iso(p.pausedUntil) : null,
    probing: p.probeAt !== null,
  };
}

export interface ProviderStatus {
  id: TtsProviderId;
  name: string;
  configured: boolean;
  /** What's missing when not configured (secret names only, never values). */
  missing: string[];
  enabled: boolean;
  /** Configured + enabled + not account-paused. */
  available: boolean;
  account_problem: ReturnType<typeof accountView>;
  learned_rpm: number | null;
  rpm_cap: number | null;
  last_rate_limited_at: string | null;
  last_success_at: string | null;
  last_error: { at: string | null; reason: string } | null;
  last_hour: { ok: number; failed: number; rate_limited: number; denied: number } | null;
  region?: string | null;
}

function missingSecrets(env: Env, id: TtsProviderId): string[] {
  if (id === 'minimax') return env.MINIMAX_API_KEY ? [] : ['MINIMAX_API_KEY'];
  if (id === 'google') return env.GOOGLE_TTS_API_KEY ? [] : ['GOOGLE_TTS_API_KEY'];
  return [...(env.AZURE_SPEECH_KEY ? [] : ['AZURE_SPEECH_KEY']), ...(env.AZURE_SPEECH_REGION ? [] : ['AZURE_SPEECH_REGION'])];
}

async function snapshotOf(env: Env, id: TtsProviderId, config: TtsConfig): Promise<LimiterSnapshot | null> {
  const stub = limiterStub(env, id);
  if (!stub) return null;
  try {
    return await stub.snapshot({ provider: id, maxRpm: config.providers[id].max_rpm });
  } catch (err) {
    console.error('[audio-settings] snapshot failed', id, err);
    return null;
  }
}

/** Per-provider state for the admin page and `audio_backfill_status`. */
export async function providerStatuses(env: Env, config: TtsConfig, now = Date.now()): Promise<ProviderStatus[]> {
  const configured = configuredProviders(env);
  return Promise.all(
    TTS_PROVIDERS.map(async (id) => {
      const snap = await snapshotOf(env, id, config);
      const hour = snap?.minutes ?? [];
      const sum = (k: 'ok' | 'failed' | 'rateLimited' | 'denied') => hour.reduce((n, m) => n + m[k], 0);
      const enabled = config.providers[id].enabled;
      return {
        id,
        name: TTS_PROVIDER_NAMES[id],
        configured: configured[id],
        missing: missingSecrets(env, id),
        enabled,
        available: configured[id] && enabled && !snap?.account_problem,
        account_problem: accountView(snap?.account_problem, now),
        learned_rpm: snap?.learned_rpm ?? null,
        rpm_cap: snap?.rpm_cap ?? null,
        last_rate_limited_at: iso(snap?.last_rate_limited_at),
        last_success_at: iso(snap?.last_ok_at),
        last_error: snap?.last_error ? { at: iso(snap.last_error.at), reason: snap.last_error.reason } : null,
        last_hour: snap ? { ok: sum('ok'), failed: sum('failed'), rate_limited: sum('rateLimited'), denied: sum('denied') } : null,
        ...(id === 'azure' ? { region: env.AZURE_SPEECH_REGION ?? null } : {}),
      } satisfies ProviderStatus;
    }),
  );
}

async function settingsView(env: Env) {
  const now = Date.now();
  const config = await loadTtsConfig(env, now);
  const providers = await providerStatuses(env, config, now);
  const configured = configuredProviders(env);
  const problems = Object.fromEntries(providers.map((p) => [p.id, p.account_problem ? ({ code: p.account_problem.code } as unknown as AccountProblem) : null]));
  const policy = buildStoredClipPolicy(config, configured, problems, env);
  const meta = await ttsSettingsUpdatedAt(env.DB);
  const speed = houseSpeed(env, config);
  return {
    settings: config,
    defaults: DEFAULT_TTS_CONFIG,
    catalogue: TTS_VOICE_CATALOGUE,
    providers,
    effective: {
      // What actually runs now: the order minus disabled / unconfigured providers.
      stored_order: policy.order,
      live_order: usableOrder(config.live_order, config, configured),
      stored_primary: policy.primary,
      primary_unavailable: policy.primaryUnavailable,
      current_providers: policy.acceptable,
      // docs/AUDIO.md "Upgrade window": null = no window (every backup clip is remade, or none).
      upgrade_window: policy.upgradeWindow ? { days: policy.upgradeWindow.days, providers: policy.upgradeWindow.providers } : null,
      // The rate each provider speaks the card speed (0.6) and conversations (its own conversation_rate) at.
      rates: Object.fromEntries(
        TTS_PROVIDERS.map((id) => [id, { cards: id === 'minimax' ? speed : providerRate(config.providers[id], speed), conversations: config.providers[id].conversation_rate }]),
      ),
    },
    // docs/AUDIO.md "Voice pool": the curated voices, and the pool as it runs (house voice first, speed + hash).
    voice_pool: {
      catalogue: MINIMAX_POOL_VOICES,
      effective: voicePoolSpecs(config, env),
      sample_text: POOL_SAMPLE_TEXT,
    },
    updated_at: meta.updated_at,
    updated_by: meta.updated_by,
  };
}


routes.get('/admin/audio/settings', async (c) => {
  const view = await settingsView(c.env);
  // Optional: the zh-CN voices Azure offers in this region (also proves the key works; read-only).
  if (c.req.query('azure_voices') === '1') {
    return c.json({ ...view, azure_region_voices: await listAzureVoices(c.env) });
  }
  return c.json(view);
});

routes.put('/admin/audio/settings', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'JSON body required', problems: ['settings must be an object'] }, 400);
  }
  // `{ reset: true }` = back to the defaults.
  if (body && typeof body === 'object' && (body as { reset?: unknown }).reset === true) {
    await saveTtsConfig(c.env.DB, DEFAULT_TTS_CONFIG, c.get('user')?.id ?? null);
    return c.json(await settingsView(c.env));
  }
  clearTtsConfigCache();
  const current = await loadTtsConfig(c.env);
  const { config, problems } = mergeTtsConfig(current, body);
  if (problems.length) return c.json({ error: problems[0], problems }, 400);
  await saveTtsConfig(c.env.DB, config, c.get('user')?.id ?? null);
  // A changed max RPM reaches the limiter with the next call; push it now so the status shows it.
  await Promise.all(
    TTS_PROVIDERS.map((id) => limiterStub(c.env, id)?.snapshot({ provider: id, maxRpm: config.providers[id].max_rpm }).catch(() => null)),
  );
  console.log(JSON.stringify({ type: 'tts_settings', event: 'updated', stored_order: config.stored_order, live_order: config.live_order, upgrade: config.upgrade_backup_clips, upgrade_window_days: config.upgrade_backup_window_days, voice_pool: config.voice_pool.length }));
  return c.json(await settingsView(c.env));
});

/**
 * ▶ on the admin page: one voice of one provider saying `text` at the card
 * speed (or `speed`), through that provider's limiter (interactive). Nothing is
 * kept.
 */
routes.post('/admin/audio/sample', async (c) => {
  let body: { provider?: unknown; voice?: unknown; text?: unknown; speed?: unknown; role?: unknown };
  try {
    body = await c.req.json();
  } catch {
    body = {};
  }
  const provider = body.provider;
  if (provider !== 'minimax' && provider !== 'azure' && provider !== 'google') return c.json({ error: 'provider must be minimax, azure or google' }, 400);
  const config = await loadTtsConfig(c.env);
  const p = config.providers[provider];
  const role = body.role === 'female' || body.role === 'male' ? body.role : 'default';
  const voice = typeof body.voice === 'string' && body.voice.trim() ? body.voice.trim().slice(0, 120) : p.voices[role];
  const { problems } = mergeTtsConfig(config, { providers: { [provider]: { voices: { default: voice } } } });
  if (problems.length) return c.json({ error: problems[0] }, 400);
  const text = typeof body.text === 'string' && body.text.trim() ? body.text.trim().slice(0, 200) : SAMPLE_TEXT;
  const appSpeed = typeof body.speed === 'number' && body.speed >= 0.5 && body.speed <= 2 ? body.speed : houseSpeed(c.env, config);
  const rate = provider === 'minimax' ? appSpeed : providerRate(p, appSpeed);
  if (!configuredProviders(c.env)[provider]) {
    return c.json({ error: `${TTS_PROVIDER_NAMES[provider]} is not configured (${missingSecrets(c.env, provider).join(', ')})` }, 503);
  }
  const out = await callProviderTTS(c.env, provider, { text, voice, rate }, { priority: 'interactive', maxRpm: p.max_rpm });
  if (!out.ok) {
    return c.json({ error: out.account ? `${TTS_PROVIDER_NAMES[provider]} account problem: ${out.reason}` : out.reason, rate_limited: out.rateLimited, retry_after_ms: out.retryAfterMs ?? null }, out.rateLimited ? 503 : 502);
  }
  return c.json({
    audio_base64: bytesToBase64(out.bytes),
    content_type: out.mime,
    provider,
    voice,
    rate: isFixedRateVoice(provider, voice) ? null : rate,
    bytes: out.bytes.byteLength,
  });
});

/** E2E stand-in for MiniMax's voice list (checked FIRST under E2E_TEST_MODE): a few real ids, kept and left out. */
const E2E_MINIMAX_VOICES: MiniMaxSystemVoice[] = [
  ...MINIMAX_POOL_VOICES.map((v) => ({ voice_id: v.id, voice_name: v.name, description: v.note ? [v.note] : [] })),
  // Removed by ear (REMOVED_MINIMAX_VOICES): still in MiniMax's list, shown as excluded with the reason.
  { voice_id: 'Chinese (Mandarin)_News_Anchor', voice_name: 'News Anchor', description: ['Professional female anchor'] },
  { voice_id: 'Chinese (Mandarin)_Mature_Woman', voice_name: 'Mature Woman', description: ['A mature woman'] },
  { voice_id: 'Chinese (Mandarin)_Sweet_Lady', voice_name: 'Sweet Lady', description: ['A sweet young lady'] },
  { voice_id: 'Chinese (Mandarin)_Crisp_Girl', voice_name: 'Crisp Girl', description: ['A lively teenage girl'] },
  { voice_id: 'Chinese (Mandarin)_HK_Flight_Attendant', voice_name: 'HK Flight Attendant', description: ['A flight attendant'] },
  { voice_id: 'Chinese (Mandarin)_Southern_Young_Man', voice_name: 'Southern Young Man', description: ['A young man from the south'] },
  { voice_id: 'Cantonese_ProfessionalHost (F)', voice_name: 'Professional Host (F)', description: ['Cantonese'] },
];

/**
 * MiniMax's Mandarin system voices, live (Get Voice API — no TTS, no cost): each with MiniMax's own
 * description, whether it is curated (`MINIMAX_POOL_VOICES`), in the pool, and — when the curation
 * rule keeps it out — why. `missing_from_minimax`: curated ids MiniMax no longer lists.
 */
routes.get('/admin/audio/minimax-voices', async (c) => {
  const listed = c.env.E2E_TEST_MODE === 'true'
    ? { ok: true as const, voices: E2E_MINIMAX_VOICES }
    : await listMiniMaxSystemVoices(c.env);
  if (!listed.ok) return c.json({ error: `Couldn't list MiniMax voices: ${listed.error}` }, listed.error === 'not configured' ? 503 : 502);
  const config = await loadTtsConfig(c.env);
  const pool = new Set(effectiveVoicePool(config).map((v) => v.id));
  const curated = new Set(MINIMAX_POOL_VOICES.map((v) => v.id));
  const mandarin = listed.voices.filter((v) => v.voice_id.startsWith('Chinese (Mandarin)_'));
  const voices = mandarin.map((v) => ({
    ...v,
    curated: curated.has(v.voice_id),
    in_pool: pool.has(v.voice_id),
    excluded: voicePoolExclusion({ id: v.voice_id, name: v.voice_name, description: v.description }),
  }));
  return c.json({
    voices,
    total_system_voices: listed.voices.length,
    other_languages: listed.voices.length - mandarin.length,
    missing_from_minimax: [...curated].filter((id) => !mandarin.some((v) => v.voice_id === id)),
  });
});

/**
 * ▶ next to a pool voice: the ONE pool sample sentence in that voice at the card speed (× the
 * factor given), made once with MiniMax (`callProviderTTS`: limiter, interactive) and kept in R2,
 * so playing it again costs nothing. Cost-guard group `tts`.
 */
routes.post('/admin/audio/pool-sample', async (c) => {
  const body = await c.req.json<{ voice?: unknown; speed_factor?: unknown }>().catch(() => ({} as { voice?: unknown; speed_factor?: unknown }));
  const config = await loadTtsConfig(c.env);
  const house = config.providers.minimax.voices.default;
  const voice = typeof body.voice === 'string' ? body.voice.trim() : '';
  if (!voice || (voice !== house && !MINIMAX_POOL_VOICES.some((v) => v.id === voice))) return c.json({ error: 'voice must be one of the curated Mandarin voices' }, 400);
  const factor = body.speed_factor === undefined ? 1 : body.speed_factor;
  if (typeof factor !== 'number' || !Number.isFinite(factor) || factor < POOL_SPEED_FACTOR_MIN || factor > POOL_SPEED_FACTOR_MAX) {
    return c.json({ error: `speed_factor must be between ${POOL_SPEED_FACTOR_MIN} and ${POOL_SPEED_FACTOR_MAX}` }, 400);
  }
  const speed = poolVoiceSpeed(houseSpeed(c.env, config), { speed_factor: factor });
  if (c.env.E2E_TEST_MODE === 'true') {
    return c.json({ audio_base64: bytesToBase64(fakeClip(POOL_SAMPLE_TEXT, speed)), content_type: 'audio/mpeg', voice, speed, text: POOL_SAMPLE_TEXT, cached: false });
  }
  const key = poolSampleKey(voice, speed);
  const stored = await c.env.AUDIO_BUCKET.get(key).catch(() => null);
  if (stored) {
    const bytes = new Uint8Array(await stored.arrayBuffer());
    return c.json({ audio_base64: bytesToBase64(bytes), content_type: 'audio/mpeg', voice, speed, text: POOL_SAMPLE_TEXT, cached: true });
  }
  if (!configuredProviders(c.env).minimax) return c.json({ error: 'MiniMax is not configured (MINIMAX_API_KEY)' }, 503);
  const out = await callProviderTTS(c.env, 'minimax', { text: POOL_SAMPLE_TEXT, voice, rate: speed }, { priority: 'interactive', maxRpm: config.providers.minimax.max_rpm });
  if (!out.ok) {
    return c.json({ error: out.account ? `MiniMax account problem: ${out.reason}` : out.reason, rate_limited: out.rateLimited, retry_after_ms: out.retryAfterMs ?? null }, out.rateLimited ? 503 : 502);
  }
  await c.env.AUDIO_BUCKET.put(key, out.bytes, { httpMetadata: { contentType: out.mime } });
  return c.json({ audio_base64: bytesToBase64(out.bytes), content_type: out.mime, voice, speed, text: POOL_SAMPLE_TEXT, cached: false });
});

export default routes;
