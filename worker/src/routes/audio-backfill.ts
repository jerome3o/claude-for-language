/**
 * Admin: the audio backlog (docs/AUDIO.md "Backfill"). Behind adminMiddleware;
 * the MCP admin tools `audio_backfill_status` / `audio_backfill_run` /
 * `audio_tts_compare` call these.
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { adminMiddleware } from '../middleware/auth';
import {
  backfillCounts,
  etaMinutes,
  priorityUserIds,
  selectBackfill,
  throughputPerMinute,
  upgradeWindowCounts,
  upgradeWindowFor,
  type UpgradeWindowCounts,
} from '../services/tts/backfill';
import { LIMITER_NAME } from '../services/tts/limiter';
import { enqueueClip, startPump } from '../services/tts/queue';
import { TTS_MODEL, ttsSettings } from '../services/tts/settings';
import { loadTtsConfig, storedClipPolicy, storedProviderValues, type StoredClipPolicy, type UpgradeWindowPolicy } from '../services/tts/config';
import { TTS_PROVIDER_NAMES, UPGRADE_WINDOW_MAX_DAYS, UPGRADE_WINDOW_MIN_DAYS, type TtsProviderId } from '@shared/tts';
import { providerStatuses } from './audio-settings';
import { limiterConfig } from '../services/tts/bucket';
import { callMiniMaxTTS, forgetKnownAccountPauses } from '../services/audio';
import type { LimiterSnapshot } from '../durable/tts-limiter';
import { accountFailureCondition, resetAccountFailures } from '../services/tts/account';
import type { AccountProblem } from '../services/tts/account';
import { isRerenderFormat, queueRerenders, RERENDER_FORMATS, rerenderFlag, type QueueRerendersResult } from '../services/audio-lessons/rerender';

function accountProblemView(p: AccountProblem | null | undefined, now: number) {
  if (!p) return null;
  return {
    code: p.code,
    message: p.message,
    since: new Date(p.since).toISOString(),
    last_error_at: new Date(p.lastAt).toISOString(),
    errors_in_a_row: p.streak,
    paused_until: p.pausedUntil > now ? new Date(p.pausedUntil).toISOString() : null,
    probing: p.probeAt !== null,
    hint: 'Every MiniMax call is paused (no clip loses attempts); a probe call retries after the pause. Fix the account (credit attached to the API key), then audio_retry_failed to probe at once.',
  };
}

/** Failure rows that are waiting because of the account (the clips a recovery retries). */
async function accountFailureCount(db: D1Database, now: number): Promise<number> {
  const cond = accountFailureCondition();
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM tts_clip_failures WHERE ${cond.sql} AND next_attempt_at > ?`)
    .bind(...cond.params, new Date(now).toISOString())
    .first<{ n: number }>();
  return row?.n ?? 0;
}

const routes = new Hono<{ Bindings: Env }>();
routes.use('/admin/audio/*', adminMiddleware);
routes.use('/admin/audio-lessons/*', adminMiddleware);

async function snapshot(env: Env): Promise<LimiterSnapshot | null> {
  if (!env.TTS_LIMITER) return null;
  try {
    return await env.TTS_LIMITER.get(env.TTS_LIMITER.idFromName(LIMITER_NAME)).snapshot();
  } catch (err) {
    console.error('[audio-backfill] limiter snapshot failed', err);
    return null;
  }
}

/**
 * The backup clips a window of `days` would remake — the backups of the stored order (as
 * `buildStoredClipPolicy` would make them with upgrade on and that window). Null = no backup.
 */
export function previewWindow(policy: Pick<StoredClipPolicy, 'order' | 'hashes'>, days: number): UpgradeWindowPolicy | null {
  const first = policy.order[0];
  const backups = policy.order.slice(1).filter((p) => policy.hashes[p] !== policy.hashes[first]);
  return backups.length ? { days, providers: backups, hashes: backups.map((p) => policy.hashes[p]), stored: storedProviderValues(backups) } : null;
}

/** `?upgrade_window_preview_days=` → 1–60, else null. */
export function previewDays(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= UPGRADE_WINDOW_MIN_DAYS && n <= UPGRADE_WINDOW_MAX_DAYS ? n : null;
}

/** The window's cost scope, as `audio_backfill_status` shows it. */
export function upgradeWindowView(
  counts: UpgradeWindowCounts,
  providers: TtsProviderId[],
  primary: TtsProviderId | null,
  perMinute: number,
  now: number,
  preview: boolean,
) {
  const eta = etaMinutes(counts.clips, perMinute);
  const n = (x: number) => x.toLocaleString('en-US');
  const etaText = eta === null ? '' : eta === 0 ? '' : ` (~${eta < 90 ? `${eta} min` : `${Math.round(eta / 6) / 10} h`} at the current rate)`;
  return {
    days: counts.days,
    providers,
    clips: counts.clips,
    kept_backup_clips: counts.kept,
    by_kind: counts.by_kind,
    eta_minutes: eta,
    eta_at: eta === null ? null : new Date(now + eta * 60_000).toISOString(),
    preview,
    summary:
      `${preview ? 'preview — ' : ''}upgrade window: ${counts.days} day${counts.days === 1 ? '' : 's'} → ${n(counts.clips)} clip${counts.clips === 1 ? '' : 's'} ` +
      `to remake with ${primary ? TTS_PROVIDER_NAMES[primary] : 'the first provider'}${etaText}; ${n(counts.kept)} ${providers.map((p) => TTS_PROVIDER_NAMES[p]).join(' / ')} clips kept`,
  };
}

routes.get('/admin/audio/backfill', async (c) => {
  const now = Date.now();
  const config = await loadTtsConfig(c.env);
  const settings = ttsSettings(c.env, config.providers.minimax.voices.default, config);
  const policy = await storedClipPolicy(c.env);
  const upgradeWindow = await upgradeWindowFor(c.env.DB, policy.upgradeWindow, now, c.env.ADMIN_EMAIL);
  // Read-only "what would a window of N days cost?" (whatever the settings are now).
  const previewN = previewDays(c.req.query('upgrade_window_preview_days'));
  const preview = previewN ? previewWindow(policy, previewN) : null;
  const [counts, limiter, accountWaiting, providers, previewCounts] = await Promise.all([
    backfillCounts(c.env.DB, { now, settingsHash: settings.hash, acceptableHashes: policy.acceptableHashes, keptStored: policy.keptStored, upgradeWindow }),
    snapshot(c.env),
    accountFailureCount(c.env.DB, now).catch(() => null),
    providerStatuses(c.env, config, now),
    preview ? upgradeWindowFor(c.env.DB, preview, now, c.env.ADMIN_EMAIL).then((w) => (w ? upgradeWindowCounts(c.env.DB, w) : null)) : Promise.resolve(null),
  ]);
  // The learned (AIMD) rate, not the env cap: that is what the backlog drains at.
  const cfg = limiterConfig(limiter?.learned_rpm ?? 8, !!limiter?.night_until);
  const sum = (k: 'interactive' | 'batch' | 'ok' | 'failed' | 'rateLimited' | 'denied') =>
    (limiter?.minutes ?? []).reduce((n, m) => n + m[k], 0);
  const throughput = throughputPerMinute(limiter?.minutes ?? [], now, Math.round(cfg.rpm * cfg.batchShare));
  const eta = etaMinutes(counts.backlog, throughput.per_minute);
  // What the batch share of the learned rate alone would give (no measurement needed).
  const learnedBatchPerMinute = Math.round(cfg.rpm * cfg.batchShare * 10) / 10;
  const etaLearned = etaMinutes(counts.backlog, learnedBatchPerMinute);
  return c.json({
    // First, so it can't be missed: null = MiniMax answers normally.
    account_problem: accountProblemView(limiter?.account_problem, now),
    // MiniMax has no balance / usage API for pay-as-you-go keys (only the Token Plan's
    // /v1/token_plan/remains, which refuses PAYG keys): check the console.
    account: { balance: null, balance_api: false, note: 'MiniMax publishes no balance API for pay-as-you-go keys — see platform.minimax.io → Billing.' },
    clips_waiting_on_account_errors: accountWaiting,
    // Per provider (docs/AUDIO.md "Providers"): configured / enabled / account / learned rate / last success + error.
    providers,
    stored_clips: {
      order: policy.order,
      primary: policy.primary,
      primary_unavailable: policy.primaryUnavailable,
      current_providers: policy.acceptable,
      // docs/AUDIO.md "Backup clips are kept": these providers' clips are current whatever settings made them.
      kept_backup_providers: policy.kept,
      upgrade_backup_clips: config.upgrade_backup_clips,
      upgrade_backup_window_days: config.upgrade_backup_window_days,
      live_order: config.live_order,
    },
    // docs/AUDIO.md "Upgrade window": the backup clips the backfill remakes (notes due within N days) and the ones it keeps.
    upgrade_window:
      counts.upgrade_window && policy.upgradeWindow
        ? upgradeWindowView(counts.upgrade_window, policy.upgradeWindow.providers, policy.primary, throughput.per_minute, now, false)
        : null,
    ...(previewN
      ? {
          upgrade_window_preview:
            previewCounts && preview
              ? upgradeWindowView(previewCounts, preview.providers, policy.primary, throughput.per_minute, now, true)
              : { days: previewN, clips: 0, summary: 'No backup provider in the stored order: nothing to upgrade.' },
        }
      : {}),
    settings: { model: settings.model, voice: settings.voice, speed: settings.speed, hash: settings.hash },
    backlog: counts.backlog,
    kinds: counts.kinds,
    by_voice: counts.by_voice,
    failures: counts.failures,
    limiter: limiter
      ? {
          rpm: limiter.rpm,
          learned_rpm: limiter.learned_rpm,
          rpm_floor: limiter.rpm_floor,
          rpm_cap: limiter.rpm_cap,
          last_rate_limited_at: limiter.last_rate_limited_at ? new Date(limiter.last_rate_limited_at).toISOString() : null,
          rpm_history: limiter.rpm_history.slice(-10).map((h) => ({ ...h, at: new Date(h.at).toISOString() })),
          burst: limiter.burst,
          batch_share: limiter.batch_share,
          night: !!limiter.night_until,
          night_until: limiter.night_until ? new Date(limiter.night_until).toISOString() : null,
          tokens: limiter.tokens,
          blocked_until: limiter.blocked_until ? new Date(limiter.blocked_until).toISOString() : null,
          pump_running: !!limiter.pump_lease_until,
          last_hour: {
            interactive: sum('interactive'),
            batch: sum('batch'),
            ok: sum('ok'),
            failed: sum('failed'),
            rate_limited: sum('rateLimited'),
            denied: sum('denied'),
          },
        }
      : null,
    throughput,
    eta_minutes: eta,
    eta_at: eta === null ? null : new Date(now + eta * 60_000).toISOString(),
    eta_at_learned_rpm: {
      batch_per_minute: learnedBatchPerMinute,
      eta_minutes: etaLearned,
      eta_at: etaLearned === null ? null : new Date(now + etaLearned * 60_000).toISOString(),
    },
  });
});

/** `{ limit? }`: start the pump; with a limit, also queue the next `limit` backlog clips now (≤ 500). */
routes.post('/admin/audio/backfill/run', async (c) => {
  let limit = 0;
  try {
    const body = await c.req.json<{ limit?: number }>();
    if (typeof body?.limit === 'number' && Number.isFinite(body.limit)) limit = Math.max(0, Math.min(500, Math.round(body.limit)));
  } catch {
    // No body: just the pump
  }
  const policy = await storedClipPolicy(c.env);
  if (policy.order.length === 0) return c.json({ error: 'No TTS provider is configured and enabled for stored clips (/admin/audio)' }, 503);
  let queued = 0;
  if (limit > 0) {
    const now = Date.now();
    const items = await selectBackfill(c.env.DB, {
      now,
      limit,
      userIds: await priorityUserIds(c.env.DB, c.env.ADMIN_EMAIL, now),
      acceptableHashes: policy.acceptableHashes,
      keptStored: policy.keptStored,
      upgradeWindow: await upgradeWindowFor(c.env.DB, policy.upgradeWindow, now, c.env.ADMIN_EMAIL),
    });
    for (const item of items) {
      if (await enqueueClip(c.env, { kind: item.kind, id: item.id }, { priority: 'batch', upgrade: item.tier === 'upgrade' })) queued++;
    }
  }
  await startPump(c.env);
  return c.json({ pump_started: true, queued });
});

/**
 * `{ error_code? }`: clips waiting out a failure are due again now (attempts → 0)
 * — those that failed with that code (a base_resp number or HTTP status), with
 * any account error (no code), or every failure (`'all'`). Also ends a running
 * account pause so the next call probes MiniMax, and starts the pump.
 */
routes.post('/admin/audio/retry-failed', async (c) => {
  let code: number | string | null = null;
  try {
    const body = await c.req.json<{ error_code?: number | string | null }>();
    if (typeof body?.error_code === 'number' || (typeof body?.error_code === 'string' && body.error_code.trim())) code = body.error_code;
  } catch {
    // No body: account errors
  }
  if (typeof code === 'string' && !/^(all|(http\s+)?\d{3,5})$/i.test(code.trim())) {
    return c.json({ error: 'error_code: a MiniMax code (2053), an HTTP status, or "all"' }, 400);
  }
  const now = Date.now();
  let reset: number;
  if (typeof code === 'string' && code.trim().toLowerCase() === 'all') {
    const res = await c.env.DB
      .prepare("UPDATE tts_clip_failures SET attempts = 0, next_attempt_at = ?, updated_at = datetime('now')")
      .bind(new Date(now).toISOString())
      .run();
    reset = res.meta?.changes ?? 0;
  } else {
    reset = await resetAccountFailures(c.env.DB, { code, now });
  }
  let probing = false;
  // This isolate's remembered pauses go too (other isolates forget theirs within KNOWN_PAUSE_MAX_MS).
  forgetKnownAccountPauses();
  if (c.env.TTS_LIMITER) {
    // Every provider's pause ends: the next call to each probes it.
    for (const name of [LIMITER_NAME, 'azure', 'google']) {
      try {
        probing = (await c.env.TTS_LIMITER.get(c.env.TTS_LIMITER.idFromName(name)).probeAccountNow()) || probing;
      } catch (err) {
        console.error('[audio-backfill] probe failed', name, err);
      }
    }
  }
  const canPump = (await storedClipPolicy(c.env)).order.length > 0;
  if (canPump) await startPump(c.env);
  return c.json({ reset, error_code: code ?? 'account errors', account_probe_now: probing, pump_started: canPump });
});

/** MP3 duration at the pinned 128 kbps CBR encode. */
function seconds(bytes: number): number {
  return Math.round((bytes * 8 * 100) / 128_000) / 100;
}

/**
 * Calibration: the same sentence at the house voice and speed with the old and
 * the current model, with durations — does the new model speak at the same
 * perceived speed? (4 MiniMax calls at interactive priority.)
 */
routes.post('/admin/audio/compare', async (c) => {
  let text = '我今天早上七点起床，然后去公园跑步。';
  try {
    const body = await c.req.json<{ text?: string }>();
    if (typeof body?.text === 'string' && body.text.trim()) text = body.text.trim().slice(0, 200);
  } catch {
    // default text
  }
  const settings = ttsSettings(c.env, undefined, await loadTtsConfig(c.env));
  const out: Array<{ model: string; speed: number; seconds: number | null; error?: string }> = [];
  for (const model of ['speech-02-hd', TTS_MODEL]) {
    for (const speed of [settings.speed, 1]) {
      const r = await callMiniMaxTTS(c.env, text, speed, settings.voice, { priority: 'interactive', model });
      out.push(r.ok ? { model, speed, seconds: seconds(r.bytes.byteLength) } : { model, speed, seconds: null, error: r.reason });
    }
  }
  return c.json({ text, voice: settings.voice, results: out });
});

/**
 * Re-render every READY story / sleep lesson still in an older layout (docs/AUDIO_LESSONS.md "Story" →
 * "Re-rendering"): `{ format: 'story' | 'sleep' | 'all' (default), dry_run? (default true) }` → the
 * lessons (id, format, title, chunks / words, duration now and about how long after) and, unless a dry
 * run, one audio-lesson-queue message each. Nothing is translated or spoken again; ids, titles,
 * companions and listens stay; the file gets a new version. Safe to repeat (an up-to-date lesson is
 * skipped). `once` = the cron's one-time run per format.
 */
routes.post('/admin/audio-lessons/rerender', async (c) => {
  let body: { format?: unknown; dry_run?: unknown; limit?: unknown } = {};
  try {
    body = await c.req.json();
  } catch {
    // defaults
  }
  const format = body.format ?? 'all';
  if (format !== 'all' && !isRerenderFormat(format)) return c.json({ error: 'format: "story", "sleep" or "all" (dialogue lessons have no new layout)' }, 400);
  const formats = format === 'all' ? RERENDER_FORMATS : [format];
  const dryRun = body.dry_run !== false;
  const limit = typeof body.limit === 'number' && body.limit > 0 ? Math.min(500, Math.floor(body.limit)) : 500;
  const results: QueueRerendersResult[] = [];
  for (const f of formats) results.push(await queueRerenders(c.env, f, { dryRun, limit }));
  const once: Record<string, unknown> = {};
  for (const f of formats) {
    const row = await c.env.DB.prepare('SELECT value, created_at FROM app_keys WHERE name = ?').bind(rerenderFlag(f)).first<{ value: string; created_at: string }>().catch(() => null);
    once[f] = row ? { ...JSON.parse(row.value), created_at: row.created_at } : null;
  }
  return c.json({
    format,
    dry_run: dryRun,
    count: results.reduce((n, r) => n + r.count, 0),
    queued: results.reduce((n, r) => n + r.queued, 0),
    by_format: Object.fromEntries(results.map((r) => [r.format, { count: r.count, queued: r.queued }])),
    lessons: results.flatMap((r) => r.lessons),
    once,
  });
});

export default routes;
