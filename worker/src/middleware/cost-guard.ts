/**
 * Per-user limits on the endpoints that cost money (security review M4, docs/ANALYTICS.md
 * "Cost guard"). Two checks, after sign-in:
 *
 * 1. RATE LIMITS by group, keyed by user id — Workers rate-limit bindings (wrangler.toml)
 *    when present, else a per-isolate fixed window with the same numbers (dev, tests):
 *    - `ai`   — model calls a person waits for (Ask Claude, Coach, Explain, transcription,
 *               answer checks, /api/ai/*, idioms, phone-practice persona chats): 60 a minute;
 *    - `tts`  — /api/practice/tts, /api/party/:id/speech (mostly R2 hits; the TTS limiter paces real calls): 600 a minute;
 *               also 🔁 New audio (POST /api/sentences/:id/regenerate-audio: a real provider call every
 *               time; its voice + speed picker's /audio-preview and /audio-preview/use), which on top has its own cap of CLIP_REMAKE_PER_HOUR an hour (a stuck finger can't
 *               remake a thousand clips; the hour in D1);
 *    - `jobs` — POSTs that start background generation (audio lessons, readers, picture
 *               hunts and their 🌍 Name It games, quests, podcast episodes, 📺 Watch transcripts, session notes / homework drafts, meme-review
 *               lessons, clips: generate / retry / learn-more): 10 a
 *               minute and 30 an hour (the hour in D1: the bindings only count 10 s / 60 s);
 *    - `email` — POST /api/auth/email/start (sends a sign-in code e-mail): public, so keyed by IP,
 *               5 a minute (`emailCostGuard`, called by the route; D1 limits in services/email-login).
 *    - `guest` — 🔗 a video-call guest (no account): POST /api/guest-calls/join (per IP) and
 *               /api/guest-calls/ice-servers (TURN credentials, per seat): 10 a minute (`guestCostGuard`).
 * 2. A DAILY AI COST CAP per user (`AI_DAILY_COST_CAP_USD`, default $10; "0" / "off" turns
 *    it off) from the `server.ai_call` accounting in usage_events (services/analytics/
 *    ai-usage.ts), on the `ai` and `jobs` groups. Admins are exempt. Calls of users who
 *    opted out of usage data are not recorded, so the cap can't see them.
 *
 * Over a limit → 429 with a readable `error` (both apps show it as is), `code`, and
 * Retry-After. Generous on purpose: normal study and teaching never come near.
 */
import type { Context, Next } from 'hono';
import type { Env } from '../types';
import type { RateLimiterBinding } from '../services/podcast-feed';
import { recordFromContext } from '../services/security/log';

export type CostGroup = 'ai' | 'tts' | 'jobs' | 'email' | 'guest';

export const COST_LIMITS: Record<CostGroup, { perMinute: number; perHour?: number }> = {
  ai: { perMinute: 60 },
  tts: { perMinute: 600 },
  jobs: { perMinute: 10, perHour: 30 },
  // E-mail sign-in codes (POST /api/auth/email/start, public — before sign-in, so keyed by IP; the
  // route calls `emailCostGuard`). Each start may send an e-mail. The real limits (per address, per
  // IP an hour, global a day) are in D1: services/email-login EMAIL_LOGIN_LIMITS.
  email: { perMinute: 5 },
  // 🔗 Guest links for video calls (docs/VIDEO_CALLS.md "Guest links"): public, so keyed by the guest's seat / IP (the
  // routes call `guestCostGuard`). Joining a lobby (a D1 row) and TURN credentials (a Cloudflare Realtime call; relayed
  // media is billed) — only after the host let the guest in.
  guest: { perMinute: 10 },
};

/** 🔁 New audio: at most this many clip remakes per user an hour (on top of the `tts` group's minute). */
export const CLIP_REMAKE_PER_HOUR = 30;

const CLIP_REMAKE_PATHS: RegExp[] = [
  /^\/api\/sentences\/[^/]+\/regenerate-audio$/,
  // 🔁 New audio → pick a voice + speed (docs/AUDIO.md "Pick the voice and speed"): each ▶ Preview / ↻ Try again is a
  // real MiniMax call; ✓ Use this is counted too (one pick = preview + use). Discarding a take is free.
  /^\/api\/sentences\/[^/]+\/audio-preview$/,
  /^\/api\/sentences\/[^/]+\/audio-preview\/use$/,
];

/** A request that remakes a stored clip with a real provider call (its own hourly cap). Pure. */
export function isClipRemake(method: string, path: string): boolean {
  return method.toUpperCase() === 'POST' && CLIP_REMAKE_PATHS.some((re) => re.test(path));
}

export const DEFAULT_DAILY_AI_COST_CAP_USD = 10;
/** How long one isolate trusts a user's spend total before asking D1 again. */
export const COST_CACHE_MS = 60_000;

const AI_PATHS: RegExp[] = [
  /^\/api\/ai\//,
  /^\/api\/sentence(\/|$)/,
  /^\/api\/sentences\/explain-text$/,
  /^\/api\/sentences\/[^/]+\/explain$/,
  /^\/api\/coach\//,
  // Claude threads (docs/CHAT.md "Claude threads"): new chats, messages, retries.
  /^\/api\/claude\/threads(\/|$)/,
  /^\/api\/transcribe(\/|$)/,
  // The live tone check of a spoken answer (one Azure Pronunciation Assessment; F0 limits kept in services/pronunciation/budget.ts).
  /^\/api\/pronunciation\/assess$/,
  /^\/api\/notes\/[^/]+\/ask$/,
  // Multiple-choice options (services/multiple-choice.ts): one small model call per note — on a card, or
  // ahead of study from the sync (≤ 20 notes a call, one call per sync). `ai`, not `jobs`: the sync's
  // calls must never use up the 30-an-hour job budget of audio lessons / readers.
  /^\/api\/notes\/[^/]+\/generate-multiple-choice$/,
  /^\/api\/notes\/multiple-choice\/prefetch$/,
  // 🎧 Tone ear (docs/TONES.md): opening it queues a few groups' sentence frames (one small call each, capped per day).
  // `ai`, not `jobs`, for the same reason: opening a practice page must not use up the job budget.
  /^\/api\/tone-ear\/sentences$/,
  // 👂 Things you misheard (docs/TONES.md): what the misheard sentence means, one small call per comparison.
  /^\/api\/me\/misheard\/prepare$/,
  // 💬 Context mode (docs/STUDY_SESSION.md): a conversation written for a listening card that has none.
  /^\/api\/me\/context-scenes\/ensure$/,
  // 🗺️ China map Round 3 (docs/GEOGRAPHY.md): one small check of what he said about a place.
  /^\/api\/geography\/fact-check$/,
  /^\/api\/lessons\/answer-check(\/|$)/,
  /^\/api\/lessons\/choice-correction$/,
  /^\/api\/lessons\/sentence-feedback$/,
  /^\/api\/lessons\/sentence-fix$/,
  // Instant feedback (docs/INSTANT_FEEDBACK.md): one Jev request (~$0.0001) — counted like any model call.
  /^\/api\/instant-feedback$/,
  // A tapped pill's 1–2 line reason (one small model call, cached per answer + pill).
  /^\/api\/instant-feedback\/explain$/,
  // Say it back, a "respond" turn's answer judged by meaning (one Jev request; one small Claude call when unsure).
  /^\/api\/audio-lessons\/[^/]+\/say\/\d+\/judge$/,
  // "You said" in English (docs/STUDY_SESSION.md "You said in English"): one small model call per new sentence (cached
  // for everyone); a model call also counts against the per-user hourly cap YOU_SAID_EN_PER_HOUR (the route's own).
  /^\/api\/you-said\/english$/,
  /^\/api\/idioms$/,
  /^\/api\/phone\/persona-reply$/,
  // 💬 Conversation helper: the struggle check (one small model call, only after he asked twice).
  /^\/api\/conversation-help\/struggle$/,
  // …"is he searching for a word?" (one Jev request, ~$0.0001) and the word search (dictionary, else one small call).
  /^\/api\/conversation-help\/searching$/,
  /^\/api\/conversation-help\/find-word$/,
  // …and "Make flashcards from this conversation" (one structuredCall, like the chat's).
  /^\/api\/conversation-sessions\/flashcards\/propose$/,
  // ✨ Cards from a recording: adding the ticked suggestions (notes → TTS, sentence sets, word checks).
  /^\/api\/recording-cards\/[^/]+\/add$/,
  // ＋ Add tab (docs/ADD_TAB.md): photo → Chinese lines (a Gemini vision call). English → words is /api/ai/*.
  /^\/api\/ocr\/words$/,
  // 🎯 Structures in a video call: is the structure really used in what he said (one small model call)?
  /^\/api\/calls\/[^/]+\/goals\/check$/,
  // 🎲 Game feedback: a round's instant read (one Jev request, ~$0.0001) and the later batched model call it queues.
  /^\/api\/calls\/[^/]+\/game-feedback$/,
  // …and the same from the host's phone in a 🤝 in-person game (the after-game feedback lands in his game history).
  /^\/api\/in-person\/[^/]+\/game-feedback$/,
  // 🎉 Party games: what he said in a round + one better way to say it (one small call, once a round, his phone only).
  /^\/api\/party\/[^/]+\/better$/,
  // The Spanish app (docs/SPANISH_APP.md): a new Spanish note — Claude fills its empty fields (one
  // structured call), then its es-ES clips are made on es-jobs.
  /^\/api\/es\/notes$/,
  // …and her Claude's cards in bulk (MCP es_add_cards; ≤ 50 notes a call, each one's es-ES clips on es-jobs).
  /^\/api\/es\/notes\/batch$/,
  // 情景对话 (routes/es/roleplay.ts): a new role-play (Claude's opening line + its es-ES clip), each
  // spoken turn (a Claude line + its clip), "结束" (the correction summary).
  /^\/api\/es\/roleplay$/,
  /^\/api\/es\/roleplay\/[^/]+\/(turns|end)$/,
  // "＋ 加成口语卡片": a correction made into a note (Claude fills its example sentence).
  /^\/api\/es\/roleplay\/[^/]+\/corrections\/\d+\/card$/,
  // 「我没说出口的话」: a new capture (es-jobs asks Claude for its Spanish version; a spoken one is transcribed
  // first), a 重试, and transcribing what she said.
  /^\/api\/es\/captures$/,
  /^\/api\/es\/captures\/transcribe$/,
  /^\/api\/es\/captures\/[^/]+\/retry$/,
  // 一分钟独白 (routes/es/monologue.ts): a new recording (transcribed when the phone had no text, then Claude's
  // feedback), a 重试, and "＋ 加成口语卡片" (Claude fills its example sentence).
  /^\/api\/es\/monologue$/,
  /^\/api\/es\/monologue\/[^/]+\/retry$/,
  /^\/api\/es\/monologue\/[^/]+\/corrections\/\d+\/card$/,
  // 我的常见错误 → 专项练习: her corrections made into notes (their es-ES clips on es-jobs).
  /^\/api\/es\/errors\/[^/]+\/review$/,
];

const JOB_PATHS: RegExp[] = [
  // 💬 Context mode: the next days' conversations now, or some written again (services/context-scenes.ts).
  /^\/api\/me\/context-scenes\/prepare$/,
  /^\/api\/audio-lessons$/,
  /^\/api\/audio-lessons\/[^/]+\/(companion-lesson|retry)$/,
  /^\/api\/readers\/generate$/,
  // ＋ Add tab: "🎯 Mini lesson" — Claude writes a lesson in the background (services/lesson-requests.ts).
  /^\/api\/custom-lessons\/generate$/,
  /^\/api\/readers\/[^/]+\/retry$/,
  /^\/api\/picture-hunts$/,
  /^\/api\/picture-hunts\/upload$/,
  /^\/api\/picture-hunts\/[^/]+\/retry$/,
  // 🌍 Name It: making a hunt public asks Claude for its names in six languages (services/name-it).
  /^\/api\/picture-hunts\/[^/]+\/game$/,
  /^\/api\/quests$/,
  /^\/api\/quests\/[^/]+\/retry$/,
  /^\/api\/podcasts\/episodes$/,
  /^\/api\/podcasts\/episodes\/[^/]+\/(retry|lesson)$/,
  // 📺 Watch (docs/WATCH.md): a video's transcript (Gemini reads it, Claude translates it).
  /^\/api\/watch\/videos$/,
  // 🎧 My audio: a new upload (it will be transcribed) and a retry.
  /^\/api\/my-audio$/,
  /^\/api\/my-audio\/[^/]+\/retry$/,
  /^\/api\/watch\/videos\/[^/]+\/retry$/,
  // ✨ Make flashcards from a recording (docs/REAL_VOICES.md): one long Claude call on a queue.
  /^\/api\/recording-cards$/,
  /^\/api\/relationships\/[^/]+\/session-notes$/,
  /^\/api\/relationships\/[^/]+\/session-notes\/[^/]+\/retry$/,
  /^\/api\/calls\/[^/]+\/homework$/,
  /^\/api\/relationships\/[^/]+\/lesson-notes$/,
  /^\/api\/relationships\/[^/]+\/lesson-notes\/[^/]+\/draft$/,
  /^\/api\/relationships\/[^/]+\/homework-drafts\/[^/]+\/messages$/,
  /^\/api\/meme-review\/[^/]+\/lesson$/,
  /^\/api\/clips\/generate$/,
  // Rewriting card explanations: a dry run rewrites a sample, applying starts a job (services/explanation-rewrite.ts).
  /^\/api\/me\/notes\/rewrite-explanations$/,
  // Admin: putting clause commas back into stored sentences (services/sentence-commas/job.ts) — Claude batches + new clips.
  /^\/api\/admin\/sentence-commas\/runs$/,
  // Tone check calibration (admin): a job rendering ~200 MiniMax clips and scoring them with Azure.
  /^\/api\/admin\/tone-check\/calibrate$/,
  /^\/api\/clips\/[^/]+\/(learn-more|retry)$/,
];

/** Which costly group a request belongs to (null = not limited). Reads never count. Pure. */
export function costGroupFor(method: string, path: string): CostGroup | null {
  const m = method.toUpperCase();
  // The one costly read: the Spanish app's voice samples (admin; TTS the first time; docs/SPANISH_APP.md).
  if (m === 'GET' && path === '/api/es/voices/samples') return 'tts';
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return null;
  if (path === '/api/practice/tts') return 'tts';
  // 👂 Things you misheard: a new recording per question (docs/TONES.md), always a real call; the TTS limiter paces it.
  if (path === '/api/me/misheard/take') return 'tts';
  // 🎉 Party games: his phone speaks the family's command (the practice TTS, mostly R2 hits; docs/PARTY_GAMES.md).
  if (/^\/api\/party\/[^/]+\/speech$/.test(path)) return 'tts';
  if (isClipRemake(m, path)) return 'tts';
  // The admin's voice-pool ▶ (docs/AUDIO.md "Voice pool"): one MiniMax call the first time per voice + speed, then R2.
  if (path === '/api/admin/audio/pool-sample') return 'tts';
  if (path === '/api/auth/email/start') return 'email';
  if (path === '/api/guest-calls/join' || path === '/api/guest-calls/ice-servers') return 'guest';
  // Turning a public game's link off is never refused, however much was started before.
  // Nor is taking a thing out of it (no model call).
  if ((m === 'DELETE' || m === 'PATCH') && /^\/api\/picture-hunts\/[^/]+\/game$/.test(path)) return null;
  if (JOB_PATHS.some((re) => re.test(path))) return 'jobs';
  if (AI_PATHS.some((re) => re.test(path))) return 'ai';
  return null;
}

/** `AI_DAILY_COST_CAP_USD` → dollars, or null = no cap. */
export function dailyCostCap(raw: string | undefined): number | null {
  if (raw === undefined || raw === null || raw.trim() === '') return DEFAULT_DAILY_AI_COST_CAP_USD;
  const v = raw.trim().toLowerCase();
  if (v === 'off' || v === 'none') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return DEFAULT_DAILY_AI_COST_CAP_USD;
  return n > 0 ? n : null;
}

export function secondsUntilUtcMidnight(now: number): number {
  const d = new Date(now);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now) / 1000));
}

export function clipRemakeLimitMessage(): string {
  return `You've made new audio ${CLIP_REMAKE_PER_HOUR} times in the last hour — please wait a little before making more.`;
}

export function rateLimitMessage(group: CostGroup, window: 'minute' | 'hour'): string {
  if (window === 'hour') {
    return `You've started ${COST_LIMITS.jobs.perHour} generations in the last hour — please wait a little before starting another.`;
  }
  if (group === 'tts') return 'Too many audio requests in a minute — wait a moment and try again.';
  if (group === 'email') return 'Too many sign-in codes asked for at once — please wait a minute and try again.';
  if (group === 'guest') return 'Too many tries — wait a minute and try again.';
  if (group === 'jobs') return "You're starting a lot of things at once — please wait a minute and try again.";
  return "You're asking Claude very quickly — please wait a minute and try again.";
}

export function dailyCapMessage(capUsd: number): string {
  const cap = Number.isInteger(capUsd) ? `$${capUsd}` : `$${capUsd.toFixed(2)}`;
  return `You've reached today's AI limit (${cap} a day). It resets at midnight UTC — studying and everything else still work.`;
}

// ---------- counting ----------

type GuardEnv = Pick<Env, 'DB' | 'ADMIN_EMAIL' | 'E2E_TEST_MODE' | 'AI_DAILY_COST_CAP_USD' | 'AI_RATE_LIMITER' | 'TTS_RATE_LIMITER' | 'JOB_RATE_LIMITER' | 'GUEST_CALL_RATE_LIMITER'>;

const windows = new Map<string, { start: number; count: number }>();

/** Tests: forget the in-memory windows and the cached spend. */
export function resetCostGuard(): void {
  windows.clear();
  spend.clear();
}

function memoryAllow(key: string, limit: number, periodMs: number, now: number): boolean {
  const w = windows.get(key);
  if (!w || now - w.start >= periodMs) {
    if (windows.size > 10_000) windows.clear();
    windows.set(key, { start: now, count: 1 });
    return true;
  }
  w.count += 1;
  return w.count <= limit;
}

function bindingFor(env: GuardEnv, group: CostGroup): RateLimiterBinding | undefined {
  if (group === 'email') return undefined; // per-isolate window; D1 holds the real e-mail limits
  if (group === 'guest') return env.GUEST_CALL_RATE_LIMITER;
  return group === 'ai' ? env.AI_RATE_LIMITER : group === 'tts' ? env.TTS_RATE_LIMITER : env.JOB_RATE_LIMITER;
}

export async function allowPerMinute(env: GuardEnv, group: CostGroup, userId: string, now = Date.now()): Promise<boolean> {
  const key = `${group}:${userId}`;
  const binding = bindingFor(env, group);
  if (binding) {
    try {
      return (await binding.limit({ key })).success;
    } catch {
      // the limiter failing must not take the feature down — fall back to memory
    }
  }
  return memoryAllow(`m:${key}`, COST_LIMITS[group].perMinute, 60_000, now);
}

/** Jobs an hour: a fixed-window counter in D1 (one row per user). Fails open. */
export async function allowPerHour(env: GuardEnv, userId: string, now = Date.now()): Promise<boolean> {
  return allowHourlyCounter(env, `jobs:${userId}`, COST_LIMITS.jobs.perHour!, now);
}

/** 🔁 New audio an hour per user (CLIP_REMAKE_PER_HOUR), the same D1 counter. Fails open. */
export async function allowClipRemake(env: GuardEnv, userId: string, now = Date.now()): Promise<boolean> {
  return allowHourlyCounter(env, `clip_remake:${userId}`, CLIP_REMAKE_PER_HOUR, now);
}

/**
 * "You said" in English: at most this many model calls per user an hour (a cached sentence doesn't count). A study
 * session asks once per spoken sentence, in the background; this only stops a runaway client.
 */
export const YOU_SAID_EN_PER_HOUR = 300;

/** One more "You said" English model call for this user this hour? The same D1 counter. Fails open. */
export async function allowYouSaidEnglish(env: GuardEnv, userId: string, now = Date.now()): Promise<boolean> {
  if (env.E2E_TEST_MODE === 'true') return true;
  return allowHourlyCounter(env, `you_said_en:${userId}`, YOU_SAID_EN_PER_HOUR, now);
}

/** A fixed-window hourly counter in D1 (`rate_limit_counters`, one row per key). Fails open to memory. */
export async function allowHourlyCounter(env: GuardEnv, key: string, limit: number, now: number): Promise<boolean> {
  const window = Math.floor(now / 3_600_000);
  try {
    const row = await env.DB.prepare(
      `INSERT INTO rate_limit_counters (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN rate_limit_counters.window_start = excluded.window_start THEN rate_limit_counters.count + 1 ELSE 1 END,
         window_start = excluded.window_start
       RETURNING count`,
    )
      .bind(key, window)
      .first<{ count: number }>();
    return (row?.count ?? 1) <= limit;
  } catch (err) {
    console.warn('[cost-guard] hourly counter unavailable:', err instanceof Error ? err.message : err);
    return memoryAllow(`h:${key}`, limit, 3_600_000, now);
  }
}

const spend = new Map<string, { at: number; usd: number }>();

/** The user's estimated AI spend since UTC midnight (usage_events `server.ai_call`), cached a minute. */
export async function aiSpendToday(db: D1Database, userId: string, now = Date.now()): Promise<number> {
  const cached = spend.get(userId);
  if (cached && now - cached.at < COST_CACHE_MS) return cached.usd;
  const d = new Date(now);
  const since = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
  let usd = 0;
  try {
    const row = await db
      .prepare(
        `SELECT COALESCE(SUM(COALESCE(json_extract(props, '$.cost_usd'), 0)), 0) AS usd
           FROM usage_events WHERE user_id = ? AND ts >= ? AND event = 'server.ai_call'`,
      )
      .bind(userId, since)
      .first<{ usd: number }>();
    usd = Number(row?.usd) || 0;
  } catch (err) {
    console.warn('[cost-guard] spend lookup failed:', err instanceof Error ? err.message : err);
  }
  if (spend.size > 5_000) spend.clear();
  spend.set(userId, { at: now, usd });
  return usd;
}

function tooMany(c: Context, body: { error: string; code: string; retry_after: number }, trip: { reason: string; group: CostGroup; userId: string | null; email?: string | null }) {
  // The security log (docs/ANALYTICS.md "Security log & weekly report"): one `cost_guard.trip` per refusal.
  recordFromContext(c, { kind: 'cost_guard.trip', pathClass: `${trip.reason}:${trip.group}`, status: 429, userId: trip.userId, email: trip.email ?? null });
  c.header('Retry-After', String(body.retry_after));
  return c.json(body, 429);
}

/**
 * The `email` group, for the public sign-in route (no user yet: keyed by the caller's IP — the caller
 * passes `ipRateKey(ip)`, i.e. an IPv6 address by its /64).
 * null = go on; else the 429 to answer. E2E_TEST_MODE and a request without an IP (local) pass.
 */
export async function emailCostGuard(c: Context<{ Bindings: Env }>, ip: string | null, now = Date.now()): Promise<Response | null> {
  if (costGroupFor(c.req.method, c.req.path) !== 'email') return null;
  if ((c.env as GuardEnv).E2E_TEST_MODE === 'true' || !ip) return null;
  if (await allowPerMinute(c.env as GuardEnv, 'email', `ip:${ip}`, now)) return null;
  console.warn(JSON.stringify({ type: 'cost_guard', reason: 'per_minute', group: 'email' }));
  return tooMany(c, { error: rateLimitMessage('email', 'minute'), code: 'rate_limited', retry_after: 60 }, { reason: 'per_minute', group: 'email', userId: null });
}

/**
 * The `guest` group, for the public guest-call routes (no user: keyed by the guest's seat or IP — `key`).
 * null = go on; else the 429. E2E_TEST_MODE passes.
 */
export async function guestCostGuard(c: Context<{ Bindings: Env }>, key: string, now = Date.now()): Promise<Response | null> {
  if (costGroupFor(c.req.method, c.req.path) !== 'guest') return null;
  if ((c.env as GuardEnv).E2E_TEST_MODE === 'true') return null;
  if (await allowPerMinute(c.env as GuardEnv, 'guest', key, now)) return null;
  console.warn(JSON.stringify({ type: 'cost_guard', reason: 'per_minute', group: 'guest' }));
  return tooMany(c, { error: rateLimitMessage('guest', 'minute'), code: 'rate_limited', retry_after: 60 }, { reason: 'per_minute', group: 'guest', userId: null });
}

/** The middleware (mounted after authMiddleware on /api/*). */
export async function costGuard(c: Context<{ Bindings: Env }>, next: Next): Promise<Response | void> {
  const group = costGroupFor(c.req.method, c.req.path);
  // `email` / `guest` are public routes, guarded by themselves before sign-in (emailCostGuard / guestCostGuard).
  if (!group || group === 'email' || group === 'guest') return next();
  const env = c.env as GuardEnv;
  if (env.E2E_TEST_MODE === 'true') return next();
  const user = c.get('user') as { id?: string; email?: string | null; is_admin?: number | boolean } | undefined;
  if (!user?.id) return next();
  const now = Date.now();

  if (!(await allowPerMinute(env, group, user.id, now))) {
    console.warn(JSON.stringify({ type: 'cost_guard', reason: 'per_minute', group, user_id: user.id }));
    return tooMany(c, { error: rateLimitMessage(group, 'minute'), code: 'rate_limited', retry_after: 60 }, { reason: 'per_minute', group, userId: user.id, email: user.email });
  }
  if (group === 'jobs' && !(await allowPerHour(env, user.id, now))) {
    console.warn(JSON.stringify({ type: 'cost_guard', reason: 'per_hour', group, user_id: user.id }));
    return tooMany(c, { error: rateLimitMessage(group, 'hour'), code: 'rate_limited', retry_after: 3600 - Math.floor((now % 3_600_000) / 1000) }, { reason: 'per_hour', group, userId: user.id, email: user.email });
  }

  if (isClipRemake(c.req.method, c.req.path) && !(await allowClipRemake(env, user.id, now))) {
    console.warn(JSON.stringify({ type: 'cost_guard', reason: 'clip_remake_hour', group, user_id: user.id }));
    return tooMany(c, { error: clipRemakeLimitMessage(), code: 'rate_limited', retry_after: 3600 - Math.floor((now % 3_600_000) / 1000) }, { reason: 'clip_remake_hour', group, userId: user.id, email: user.email });
  }

  const isAdmin = !!user.is_admin || (!!env.ADMIN_EMAIL && !!user.email && user.email.toLowerCase() === env.ADMIN_EMAIL.toLowerCase());
  const cap = dailyCostCap(env.AI_DAILY_COST_CAP_USD);
  if (group !== 'tts' && cap !== null && !isAdmin && env.DB) {
    const usd = await aiSpendToday(env.DB, user.id, now);
    if (usd >= cap) {
      console.warn(JSON.stringify({ type: 'cost_guard', reason: 'daily_ai_cap', group, user_id: user.id, cost_usd: Math.round(usd * 100) / 100, cap_usd: cap }));
      return tooMany(c, { error: dailyCapMessage(cap), code: 'daily_ai_limit', retry_after: secondsUntilUtcMidnight(now) }, { reason: 'daily_ai_cap', group, userId: user.id, email: user.email });
    }
  }
  return next();
}
