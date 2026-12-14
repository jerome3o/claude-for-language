/**
 * The weekly health & security report (docs/ANALYTICS.md "Security log & weekly report").
 * Deterministic — no model: counts from the security log (shared/security/log.ts) and the
 * tables that already exist (users, access_requests, invites, crash_reports, usage_events
 * `server.ai_call`, the job tables, the TTS limiters), compared with the window before, plus
 * simple rules that flag what to look at, each with a one-line plain explanation.
 *
 * - `buildSecurityReport(env, { fromDay, toDay })` → the data (the admin route's JSON);
 * - `renderReportText` / `renderReportHtml` (report-render.ts, re-exported) → the e-mail bodies (and the MCP tool's text);
 * - `runWeeklySecurityReport(env, now)` → Monday's 07:37 UTC run of the existing hourly cron
 *   (`securityReportDue`): the 7 full UTC days before today, e-mailed to ADMIN_EMAIL once a week
 *   (claimed in app_keys; skipped in E2E_TEST_MODE / without SendGrid).
 */
import { PROBE_KINDS, addDays, utcDay, type SecurityKind } from '@shared/security/log';
import { accessRequestSpamReason } from '@shared/security/accessRequestSpam';
import type { Env } from '../../types';
import { dailyCostCap } from '../../middleware/cost-guard';
import { sendEmail } from '../email';
import { loadTtsConfig } from '../tts/config';
import { providerStatuses } from '../../routes/audio-settings';
import { LEGACY_WEB_ORIGIN } from '../hosts';
import { renderReportHtml, renderReportText, reportSubject } from './report-render';

export { renderReportHtml, renderReportText, reportSubject } from './report-render';

/**
 * No cron of its own (the Free plan caps cron triggers per account): the existing hourly cron
 * (wrangler.toml, :37) sends it on Monday in the 07 UTC hour, alongside its other jobs.
 */
export const SECURITY_REPORT_CRON = '37 * * * *';
export const SECURITY_REPORT_WEEKDAY = 1; // Monday (getUTCDay)
export const SECURITY_REPORT_HOUR_UTC = 7;

/** Is this cron run the weekly report's? (the hourly cron, Monday, 07 UTC). Pure. */
export function securityReportDue(cron: string, now: number): boolean {
  const d = new Date(now);
  return cron === SECURITY_REPORT_CRON && d.getUTCDay() === SECURITY_REPORT_WEEKDAY && d.getUTCHours() === SECURITY_REPORT_HOUR_UTC;
}

export interface ReportWindow {
  from_day: string;
  to_day: string;
  days: number;
  prev_from_day: string;
  prev_to_day: string;
}

export interface TtsProviderLine {
  id: string;
  name: string;
  available: boolean;
  problem: string | null;
  paused_until: string | null;
}

export interface ReportFlag {
  rule: string;
  severity: 'high' | 'medium' | 'info';
  message: string;
}

/** Which way is good for a key number: drives the ▲ / ▼ colour (red = worse, green = better, grey = neither). */
export type TrendBetter = 'lower' | 'higher' | 'neutral';

/** One row of the e-mail's "Key numbers" table: this window vs the one before, with a value per day of each. */
export interface TrendMetric {
  key: string;
  label: string;
  group: string;
  better: TrendBetter;
  unit: 'count' | 'usd';
  now: number;
  prev: number;
  /** One value per day of the window (oldest first); `prev_daily` the same for the window before. */
  daily: number[];
  prev_daily: number[];
}

export interface SecurityReport {
  window: ReportWindow;
  generated_at: string;
  /** The web app's address, for the e-mail's "where to look" links. */
  app_url: string;
  /** The "Key numbers" (KEY_METRICS order). */
  trends: TrendMetric[];
  health: {
    requests: { total: number; prev_total: number; by_class: Record<string, number>; errors_5xx: number; prev_errors_5xx: number; error_rate_pct: number };
    top_5xx_routes: { route: string; count: number }[];
    job_failures: { job: string; failed: number }[];
    tts: { providers: TtsProviderLine[] | null; clip_failures_waiting: number | null };
    ai: {
      spend_usd: number;
      prev_spend_usd: number;
      calls: number;
      daily_cap_usd: number | null;
      top_users: { who: string; usd: number }[];
      max_user_day: { who: string; day: string; usd: number } | null;
    };
    cost_guard_trips: { reason: string; who: string; count: number }[];
    crashes: { client: string; count: number }[];
    errors_shown: number;
    log_overflow: { kind: string; count: number }[];
  };
  accounts: {
    new_accounts: { email: string | null; name: string | null; created_at: string }[];
    sign_ins: { method: string; count: number; users: number }[];
    /** Requests seen in the window, likely bots aside (at most 20). */
    access_requests: { email: string; attempts: number; status: string; country: string | null; last_seen_at: string }[];
    /** Requests of the generated bot shape seen in the window (shared/security/accessRequestSpam.ts): counted, not listed. */
    access_requests_likely_bots: number;
    refused_sign_ins: { reason: string; count: number }[];
    invites_created: number;
    invites_used: number;
    email_code: { kind: string; count: number }[];
  };
  probing: {
    totals: { kind: string; count: number; prev: number }[];
    distinct_ips: number;
    prev_distinct_ips: number;
    top_ips: { ip: string; count: number; country: string | null; as_org: string | null; kinds: string[]; paths: string[]; is_new: boolean }[];
    top_networks: { network: string; count: number; ips: number; is_new: boolean }[];
    top_countries: { country: string; count: number }[];
    scanner_hits: { family: string; count: number; ips: number }[];
  };
  flags: ReportFlag[];
}

export interface ReportDeps {
  /** The TTS providers' state (default: the limiters' snapshots via routes/audio-settings). */
  tts?: (env: Env) => Promise<TtsProviderLine[] | null>;
  now?: number;
}

/** Thresholds of the "Things to look at" rules (exported for the tests and the docs). */
export const FLAG_RULES = {
  emailCodeFailures: 5,
  accountsPerIp: 3,
  anonymousAdminHits: 20,
  spike401Min: 50,
  spikeFactor: 2,
  inviteGuessesPerIp: 10,
  errorRatePct: 1,
  errorRateMinRequests: 200,
  mcpOauthFailures: 5,
  scannerSpikeMin: 100,
  aiCapShare: 0.8,
};

const PROBE_SQL_LIST = PROBE_KINDS.map((k) => `'${k}'`).join(', ');

/** The kinds the "Failed sign-ins" key number adds up (Google refusals, broken OAuth round trips, code exchanges, MCP, e-mail codes). */
export const FAILED_SIGNIN_KINDS: SecurityKind[] = [
  'signin.refused', 'oauth.state_mismatch', 'oauth.error', 'auth.exchange_refused', 'mcp_oauth.failed', 'email_code.verify_failed', 'email_code.locked',
];
const UNAUTHORIZED_KINDS: SecurityKind[] = ['auth.no_session', 'auth.invalid_session'];

/**
 * The e-mail's "Key numbers", in order: what each row is, its group and which way is good. The values come from
 * `buildSecurityReport` (one per-day query per source, both windows at once). A new row = a line here + its series there.
 */
export const KEY_METRICS: { key: string; label: string; group: string; better: TrendBetter; unit: 'count' | 'usd' }[] = [
  { key: 'active_users', label: 'Active people', group: 'Use & health', better: 'higher', unit: 'count' },
  { key: 'requests', label: 'Requests', group: 'Use & health', better: 'neutral', unit: 'count' },
  { key: 'errors_5xx', label: '5xx errors', group: 'Use & health', better: 'lower', unit: 'count' },
  { key: 'auth_401', label: '401s', group: 'Use & health', better: 'lower', unit: 'count' },
  { key: 'failed_jobs', label: 'Failed jobs', group: 'Use & health', better: 'lower', unit: 'count' },
  { key: 'crashes', label: 'Crashes', group: 'Use & health', better: 'lower', unit: 'count' },
  { key: 'ai_cost', label: 'AI cost', group: 'Use & health', better: 'lower', unit: 'usd' },
  { key: 'sign_ins', label: 'Sign-ins', group: 'Access & security', better: 'neutral', unit: 'count' },
  { key: 'failed_sign_ins', label: 'Failed sign-ins', group: 'Access & security', better: 'lower', unit: 'count' },
  { key: 'access_requests', label: 'Access requests', group: 'Access & security', better: 'neutral', unit: 'count' },
  { key: 'csp', label: 'CSP reports', group: 'Access & security', better: 'lower', unit: 'count' },
  { key: 'scanner_hits', label: 'Scanner hits', group: 'Access & security', better: 'lower', unit: 'count' },
];

/**
 * Hosts whose CSP blocks are known and harmless, so `csp_new_origin` never flags them (they still count in the
 * log). Each with why it is blocked on purpose — docs/ANALYTICS.md "Security log & weekly report".
 * - static.cloudflareinsights.com: Cloudflare Web Analytics' beacon, which Cloudflare Pages injects into the
 *   pages by itself when Web Analytics is on for the project. The app has its own privacy-safe analytics, so
 *   the CSP keeps blocking it; switch it off in the Cloudflare dashboard (Pages project → Metrics → Web Analytics).
 */
export const KNOWN_BENIGN_CSP_HOSTS = ['static.cloudflareinsights.com'] as const;

/** Is this CSP log row's `path_class` ("<directive> <blocked origin>") a known, harmless block? Pure. */
export function isKnownBenignCsp(pathClass: string): boolean {
  const blocked = pathClass.trim().split(/\s+/)[1] ?? '';
  let host = blocked.toLowerCase();
  try {
    host = new URL(blocked).hostname.toLowerCase();
  } catch {
    /* not a URL ('inline', 'data', 'eval'…): never a known host */
  }
  return (KNOWN_BENIGN_CSP_HOSTS as readonly string[]).includes(host);
}

/** The window ending on `toDay` (inclusive) and the same length before it. */
export function reportWindow(toDay: string, days: number): ReportWindow {
  const d = Math.max(1, Math.min(90, Math.floor(days)));
  const from = addDays(toDay, -(d - 1));
  return { from_day: from, to_day: toDay, days: d, prev_from_day: addDays(from, -d), prev_to_day: addDays(from, -1) };
}

/** `YYYY-MM-DD 00:00:00` bounds for `datetime(col)` comparisons ([from, to) of the window). */
const sqlBounds = (from: string, to: string): [string, string] => [`${from} 00:00:00`, `${addDays(to, 1)} 00:00:00`];
const isoBounds = (from: string, to: string): [string, string] => [`${from}T00:00:00.000Z`, `${addDays(to, 1)}T00:00:00.000Z`];

async function all<T>(db: D1Database, sql: string, ...params: unknown[]): Promise<T[]> {
  try {
    const res = await db.prepare(sql).bind(...params).all<T>();
    return (res.results ?? []) as T[];
  } catch (err) {
    console.warn('[security-report] query failed:', err instanceof Error ? err.message : 'unknown');
    return [];
  }
}

async function one<T>(db: D1Database, sql: string, ...params: unknown[]): Promise<T | null> {
  return (await all<T>(db, sql, ...params))[0] ?? null;
}

const num = (v: unknown): number => Number(v) || 0;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Job tables whose rows end 'failed' / 'error': [label, table, time column]. A query that fails is skipped. */
const JOB_TABLES: [string, string, string][] = [
  ['audio lessons', 'audio_lessons', 'COALESCE(updated_at, created_at)'],
  ['readers', 'graded_readers', 'created_at'],
  ['picture hunts', 'picture_hunts', 'COALESCE(updated_at, created_at)'],
  ['quests', 'quests', 'created_at'],
  ['session notes', 'tutor_note_jobs', 'COALESCE(updated_at, created_at)'],
  ['podcast episodes', 'podcast_episodes', 'COALESCE(updated_at, created_at)'],
  ['watch videos', 'watch_videos', 'COALESCE(updated_at, created_at)'],
  ['my audio', 'user_audio', 'COALESCE(updated_at, created_at)'],
  ['clips', 'clips', 'COALESCE(updated_at, created_at)'],
  ['sentence sets', 'note_sentence_jobs', 'COALESCE(updated_at, created_at)'],
  ['deck checks', 'deck_check_jobs', 'COALESCE(updated_at, created_at)'],
  ['explanation rewrites', 'explanation_rewrite_jobs', 'COALESCE(updated_at, created_at)'],
];

async function defaultTts(env: Env): Promise<TtsProviderLine[] | null> {
  try {
    const config = await loadTtsConfig(env);
    const statuses = await providerStatuses(env, config);
    return statuses
      .filter((p) => p.configured && p.enabled)
      .map((p) => ({
        id: p.id,
        name: p.name,
        available: p.available,
        problem: p.account_problem ? `${p.account_problem.code}: ${p.account_problem.message}`.slice(0, 120) : null,
        paused_until: p.account_problem?.paused_until ?? null,
      }));
  } catch (err) {
    console.warn('[security-report] TTS status unavailable:', err instanceof Error ? err.message : 'unknown');
    return null;
  }
}

export async function buildSecurityReport(env: Env, opts: { fromDay?: string; toDay: string; days?: number }, deps: ReportDeps = {}): Promise<SecurityReport> {
  const db = env.DB;
  const days = opts.days ?? (opts.fromDay ? Math.round((Date.parse(opts.toDay) - Date.parse(opts.fromDay)) / 86_400_000) + 1 : 7);
  const w = reportWindow(opts.toDay, days);
  const [from, to] = [w.from_day, w.to_day];
  const [pFrom, pTo] = [w.prev_from_day, w.prev_to_day];
  const [sFrom, sTo] = sqlBounds(from, to);
  const [iFrom, iTo] = isoBounds(from, to);
  const [ipFrom] = isoBounds(pFrom, pTo);

  // ── Per-day series (the "Key numbers"): both windows in one query per source ──
  const dayIndex = new Map<string, { prev: boolean; i: number }>();
  for (let i = 0; i < w.days; i++) {
    dayIndex.set(addDays(from, i), { prev: false, i });
    dayIndex.set(addDays(pFrom, i), { prev: true, i });
  }
  const series = new Map<string, { cur: number[]; prev: number[] }>();
  const bump = (key: string, day: string, n: number) => {
    const at = dayIndex.get(day);
    if (!at) return;
    let s = series.get(key);
    if (!s) series.set(key, (s = { cur: new Array(w.days).fill(0), prev: new Array(w.days).fill(0) }));
    (at.prev ? s.prev : s.cur)[at.i] += n;
  };
  const inWindow = (day: string) => dayIndex.get(day)?.prev === false;
  const [psFrom] = sqlBounds(pFrom, pTo);

  // The security log: requests by status class, 401s, CSP, sign-ins, failed sign-ins, scanner hits.
  const dailyKinds: SecurityKind[] = ['http.request', 'csp.violation', 'signin.success', 'probe.not_found', ...UNAUTHORIZED_KINDS, ...FAILED_SIGNIN_KINDS];
  const secDaily = await all<{ day: string; kind: string; cls: string; n: number }>(db,
    `SELECT day, kind, CASE WHEN kind IN ('http.request', 'csp.violation') THEN path_class ELSE '' END AS cls, SUM(count) AS n
       FROM security_events WHERE day BETWEEN ? AND ? AND kind IN (${dailyKinds.map(() => '?').join(', ')}) GROUP BY day, kind, cls`, pFrom, to, ...dailyKinds);
  const byClass: Record<string, number> = {};
  let prevTotal = 0;
  let prev5xx = 0;
  for (const r of secDaily) {
    const n = num(r.n);
    if (r.kind === 'http.request') {
      bump('requests', r.day, n);
      if (r.cls === '5xx') bump('errors_5xx', r.day, n);
      if (inWindow(r.day)) byClass[r.cls] = (byClass[r.cls] ?? 0) + n;
      else if (dayIndex.has(r.day)) {
        prevTotal += n;
        if (r.cls === '5xx') prev5xx += n;
      }
    } else if (r.kind === 'csp.violation') {
      if (!isKnownBenignCsp(r.cls)) bump('csp', r.day, n);
    } else if (r.kind === 'signin.success') bump('sign_ins', r.day, n);
    else if (r.kind === 'probe.not_found') bump('scanner_hits', r.day, n);
    else if ((UNAUTHORIZED_KINDS as string[]).includes(r.kind)) bump('auth_401', r.day, n);
    if ((FAILED_SIGNIN_KINDS as string[]).includes(r.kind)) bump('failed_sign_ins', r.day, n);
  }

  // ── Health ──────────────────────────────────────────────────────────
  const total = Object.values(byClass).reduce((a, b) => a + b, 0);
  const errors5xx = byClass['5xx'] ?? 0;
  const top5xx = (await all<{ route: string; n: number }>(db, `SELECT path_class AS route, SUM(count) AS n FROM security_events WHERE kind = 'http.5xx' AND day BETWEEN ? AND ? GROUP BY path_class ORDER BY n DESC, route LIMIT 5`, from, to)).map((r) => ({ route: r.route, count: num(r.n) }));

  // Failed jobs per table and day, both windows (one query per table, as before).
  const jobFailures: { job: string; failed: number }[] = [];
  for (const [label, table, col] of JOB_TABLES) {
    const rows = await all<{ day: string; n: number }>(db, `SELECT substr(datetime(${col}), 1, 10) AS day, COUNT(*) AS n FROM ${table} WHERE status IN ('failed', 'error') AND datetime(${col}) >= ? AND datetime(${col}) < ? GROUP BY day`, psFrom, sTo);
    let failed = 0;
    for (const r of rows) {
      bump('failed_jobs', r.day, num(r.n));
      if (inWindow(r.day)) failed += num(r.n);
    }
    if (failed > 0) jobFailures.push({ job: label, failed });
  }

  const tts = await (deps.tts ?? defaultTts)(env);
  const clipFailures = await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM tts_clip_failures`);

  // usage_events, one pass over both windows: active people (app events), errors shown, AI calls and cost.
  const usageDaily = await all<{ day: string; user_id: string | null; srv: number; errors: number; ai_calls: number; usd: number }>(db,
    `SELECT substr(ts, 1, 10) AS day, user_id, CASE WHEN platform = 'server' THEN 1 ELSE 0 END AS srv,
            SUM(CASE WHEN event = 'error.shown' THEN 1 ELSE 0 END) AS errors,
            SUM(CASE WHEN event = 'server.ai_call' THEN 1 ELSE 0 END) AS ai_calls,
            SUM(CASE WHEN event = 'server.ai_call' THEN COALESCE(json_extract(props, '$.cost_usd'), 0) ELSE 0 END) AS usd
       FROM usage_events WHERE ts >= ? AND ts < ? GROUP BY day, user_id, srv`, ipFrom, iTo);
  const activeNow = new Set<string>();
  const activePrev = new Set<string>();
  const activeByDay = new Map<string, Set<string>>();
  let errorsShown = 0;
  const aiTotals = { usd: 0, calls: 0 };
  const aiPrev = { usd: 0 };
  for (const r of usageDaily) {
    if (!dayIndex.has(r.day)) continue;
    const cur = inWindow(r.day);
    if (r.user_id && !num(r.srv)) {
      (cur ? activeNow : activePrev).add(r.user_id);
      if (!activeByDay.has(r.day)) activeByDay.set(r.day, new Set());
      activeByDay.get(r.day)!.add(r.user_id);
    }
    bump('ai_cost', r.day, num(r.usd));
    if (cur) {
      errorsShown += num(r.errors);
      aiTotals.usd += num(r.usd);
      aiTotals.calls += num(r.ai_calls);
    } else aiPrev.usd += num(r.usd);
  }
  for (const [day, users] of activeByDay) bump('active_users', day, users.size);
  const aiUsers = await all<{ who: string | null; usd: number }>(db,
    `SELECT COALESCE(u.email, e.user_id, 'background jobs') AS who, SUM(COALESCE(json_extract(e.props, '$.cost_usd'), 0)) AS usd
       FROM usage_events e LEFT JOIN users u ON u.id = e.user_id
      WHERE e.event = 'server.ai_call' AND e.ts >= ? AND e.ts < ? GROUP BY e.user_id ORDER BY usd DESC LIMIT 3`, iFrom, iTo);
  const aiMaxDay = await one<{ who: string | null; day: string; usd: number }>(db,
    `SELECT COALESCE(u.email, e.user_id) AS who, substr(e.ts, 1, 10) AS day, SUM(COALESCE(json_extract(e.props, '$.cost_usd'), 0)) AS usd
       FROM usage_events e LEFT JOIN users u ON u.id = e.user_id
      WHERE e.event = 'server.ai_call' AND e.ts >= ? AND e.ts < ? AND e.user_id IS NOT NULL
      GROUP BY e.user_id, day ORDER BY usd DESC LIMIT 1`, iFrom, iTo);

  const costTrips = (await all<{ reason: string; who: string | null; n: number }>(db,
    `SELECT s.path_class AS reason, COALESCE(s.email, u.email, s.user_id, s.ip) AS who, SUM(s.count) AS n
       FROM security_events s LEFT JOIN users u ON u.id = s.user_id
      WHERE s.kind = 'cost_guard.trip' AND s.day BETWEEN ? AND ? GROUP BY reason, who ORDER BY n DESC LIMIT 10`, from, to))
    .map((r) => ({ reason: r.reason, who: r.who ?? '?', count: num(r.n) }));

  const crashByClient = new Map<string, number>();
  for (const r of await all<{ client: string; day: string; n: number }>(db,
    `SELECT client, substr(datetime(created_at), 1, 10) AS day, COUNT(*) AS n FROM crash_reports WHERE datetime(created_at) >= ? AND datetime(created_at) < ? GROUP BY client, day`, psFrom, sTo)) {
    bump('crashes', r.day, num(r.n));
    if (inWindow(r.day)) crashByClient.set(r.client, (crashByClient.get(r.client) ?? 0) + num(r.n));
  }
  const crashes = [...crashByClient].map(([client, count]) => ({ client, count })).sort((a, b) => b.count - a.count || a.client.localeCompare(b.client));
  const overflow = (await all<{ kind: string; n: number }>(db, `SELECT path_class AS kind, SUM(count) AS n FROM security_events WHERE kind = 'log.overflow' AND day BETWEEN ? AND ? GROUP BY path_class ORDER BY n DESC`, from, to))
    .map((r) => ({ kind: r.kind, count: num(r.n) }));

  // ── Accounts & access ───────────────────────────────────────────────
  const newAccounts = await all<{ email: string | null; name: string | null; created_at: string }>(db,
    `SELECT email, name, created_at FROM users WHERE datetime(created_at) >= ? AND datetime(created_at) < ? ORDER BY created_at LIMIT 25`, sFrom, sTo);
  const signIns = (await all<{ method: string; n: number; users: number }>(db,
    `SELECT path_class AS method, SUM(count) AS n, COUNT(DISTINCT COALESCE(user_id, email)) AS users FROM security_events WHERE kind = 'signin.success' AND day BETWEEN ? AND ? GROUP BY path_class ORDER BY n DESC`, from, to))
    .map((r) => ({ method: r.method || 'unknown', count: num(r.n), users: num(r.users) }));
  const seenRequests = await all<{ email: string; attempts: number; status: string; last_seen_at: string; country: string | null }>(db,
    `SELECT a.email, a.attempts, a.status, a.last_seen_at,
            (SELECT s.country FROM security_events s WHERE s.email = a.email AND s.kind IN ('signin.refused', 'mcp_oauth.failed') AND s.country IS NOT NULL ORDER BY s.last_at DESC LIMIT 1) AS country
       FROM access_requests a WHERE datetime(a.last_seen_at) >= ? AND datetime(a.last_seen_at) < ? ORDER BY a.last_seen_at DESC LIMIT 500`, sFrom, sTo);
  // Likely bots (the generated address shape) are counted apart so they never crowd out a real person.
  const likelyBots = seenRequests.filter((r) => accessRequestSpamReason(r) !== null).length;
  const realRequests = seenRequests.filter((r) => accessRequestSpamReason(r) === null);
  for (const r of realRequests) bump('access_requests', String(r.last_seen_at).slice(0, 10), 1);
  for (const r of await all<{ email: string; last_seen_at: string }>(db,
    `SELECT email, last_seen_at FROM access_requests WHERE datetime(last_seen_at) >= ? AND datetime(last_seen_at) < ? LIMIT 500`, psFrom, sFrom)) {
    if (accessRequestSpamReason(r) === null) bump('access_requests', String(r.last_seen_at).slice(0, 10), 1);
  }
  const accessRequests = realRequests
    .slice(0, 20)
    .map((r) => ({ email: r.email, attempts: num(r.attempts), status: r.status, country: r.country ?? null, last_seen_at: r.last_seen_at }));
  const refused = (await all<{ reason: string; n: number }>(db,
    `SELECT CASE WHEN kind = 'mcp_oauth.failed' THEN 'mcp:' || path_class ELSE path_class END AS reason, SUM(count) AS n FROM security_events
      WHERE day BETWEEN ? AND ? AND (kind = 'signin.refused' OR (kind = 'mcp_oauth.failed' AND path_class = 'refused')) GROUP BY reason ORDER BY n DESC`, from, to))
    .map((r) => ({ reason: r.reason || 'invite_only', count: num(r.n) }));
  const invitesCreated = num((await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM invites WHERE datetime(created_at) >= ? AND datetime(created_at) < ?`, sFrom, sTo))?.n);
  const invitesUsed = num((await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM invite_redemptions WHERE datetime(redeemed_at) >= ? AND datetime(redeemed_at) < ?`, sFrom, sTo))?.n);
  const emailCode = (await all<{ kind: string; n: number }>(db, `SELECT kind, SUM(count) AS n FROM security_events WHERE kind LIKE 'email_code.%' AND day BETWEEN ? AND ? GROUP BY kind ORDER BY kind`, from, to))
    .map((r) => ({ kind: r.kind.replace('email_code.', ''), count: num(r.n) }));

  // ── Probing ─────────────────────────────────────────────────────────
  const totalsNow = await all<{ kind: string; n: number }>(db, `SELECT kind, SUM(count) AS n FROM security_events WHERE kind IN (${PROBE_SQL_LIST}) AND day BETWEEN ? AND ? GROUP BY kind`, from, to);
  const totalsPrev = await all<{ kind: string; n: number }>(db, `SELECT kind, SUM(count) AS n FROM security_events WHERE kind IN (${PROBE_SQL_LIST}) AND day BETWEEN ? AND ? GROUP BY kind`, pFrom, pTo);
  const prevMap = new Map(totalsPrev.map((r) => [r.kind, num(r.n)]));
  const totals = PROBE_KINDS.map((k) => ({ kind: k, count: num(totalsNow.find((r) => r.kind === k)?.n), prev: prevMap.get(k) ?? 0 }))
    .filter((t) => t.count > 0 || t.prev > 0)
    .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));
  const distinct = async (f: string, t: string) => num((await one<{ n: number }>(db, `SELECT COUNT(DISTINCT ip) AS n FROM security_events WHERE kind IN (${PROBE_SQL_LIST}) AND ip != '' AND user_id IS NULL AND day BETWEEN ? AND ?`, f, t))?.n);
  const distinctIps = await distinct(from, to);
  const prevDistinctIps = await distinct(pFrom, pTo);

  const ipRows = await all<{ ip: string; n: number; country: string | null; as_org: string | null; kinds: string }>(db,
    `SELECT ip, SUM(count) AS n, MAX(country) AS country, MAX(as_org) AS as_org, GROUP_CONCAT(DISTINCT kind) AS kinds
       FROM security_events WHERE kind IN (${PROBE_SQL_LIST}) AND ip != '' AND user_id IS NULL AND day BETWEEN ? AND ?
      GROUP BY ip ORDER BY n DESC, ip LIMIT 10`, from, to);
  const topIps: SecurityReport['probing']['top_ips'] = [];
  for (const r of ipRows) {
    const paths = await all<{ path: string; n: number }>(db,
      `SELECT path, SUM(count) AS n FROM security_events WHERE ip = ? AND user_id IS NULL AND kind IN (${PROBE_SQL_LIST}) AND path IS NOT NULL AND day BETWEEN ? AND ? GROUP BY path ORDER BY n DESC, path LIMIT 3`, r.ip, from, to);
    const seen = await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM security_events WHERE ip = ? AND day BETWEEN ? AND ?`, r.ip, pFrom, pTo);
    topIps.push({
      ip: r.ip,
      count: num(r.n),
      country: r.country ?? null,
      as_org: r.as_org ?? null,
      kinds: String(r.kinds ?? '').split(',').filter(Boolean).sort(),
      paths: paths.map((p) => p.path),
      is_new: num(seen?.n) === 0,
    });
  }
  const netRows = await all<{ network: string; n: number; ips: number }>(db,
    `SELECT COALESCE(as_org, CASE WHEN asn IS NOT NULL THEN 'AS' || asn END, 'unknown') AS network, SUM(count) AS n, COUNT(DISTINCT ip) AS ips
       FROM security_events WHERE kind IN (${PROBE_SQL_LIST}) AND ip != '' AND user_id IS NULL AND day BETWEEN ? AND ? GROUP BY network ORDER BY n DESC, network LIMIT 5`, from, to);
  const prevNets = new Set((await all<{ network: string }>(db,
    `SELECT DISTINCT COALESCE(as_org, CASE WHEN asn IS NOT NULL THEN 'AS' || asn END, 'unknown') AS network FROM security_events WHERE kind IN (${PROBE_SQL_LIST}) AND ip != '' AND user_id IS NULL AND day BETWEEN ? AND ?`, pFrom, pTo)).map((r) => r.network));
  const topNetworks = netRows.map((r) => ({ network: r.network, count: num(r.n), ips: num(r.ips), is_new: !prevNets.has(r.network) }));
  const topCountries = (await all<{ country: string; n: number }>(db,
    `SELECT COALESCE(country, '??') AS country, SUM(count) AS n FROM security_events WHERE kind IN (${PROBE_SQL_LIST}) AND ip != '' AND user_id IS NULL AND day BETWEEN ? AND ? GROUP BY country ORDER BY n DESC, country LIMIT 5`, from, to))
    .map((r) => ({ country: r.country, count: num(r.n) }));
  const scannerHits = (await all<{ family: string; n: number; ips: number }>(db,
    `SELECT path_class AS family, SUM(count) AS n, COUNT(DISTINCT ip) AS ips FROM security_events WHERE kind = 'probe.not_found' AND day BETWEEN ? AND ? GROUP BY path_class ORDER BY n DESC, family`, from, to))
    .map((r) => ({ family: r.family, count: num(r.n), ips: num(r.ips) }));

  const report: SecurityReport = {
    window: w,
    generated_at: new Date(deps.now ?? Date.now()).toISOString(),
    app_url: (env.FRONTEND_URL || LEGACY_WEB_ORIGIN).replace(/\/+$/, ''),
    trends: KEY_METRICS.map((m) => {
      const s = series.get(m.key) ?? { cur: new Array(w.days).fill(0), prev: new Array(w.days).fill(0) };
      const fix = (v: number) => (m.unit === 'usd' ? round2(v) : v);
      const sum = (xs: number[]) => fix(xs.reduce((a, b) => a + b, 0));
      // People are counted once per window, not once per day.
      const [now, prev] = m.key === 'active_users' ? [activeNow.size, activePrev.size] : [sum(s.cur), sum(s.prev)];
      return { ...m, now, prev, daily: s.cur.map(fix), prev_daily: s.prev.map(fix) };
    }),
    health: {
      requests: {
        total,
        prev_total: prevTotal,
        by_class: byClass,
        errors_5xx: errors5xx,
        prev_errors_5xx: prev5xx,
        error_rate_pct: total ? round2((errors5xx / total) * 100) : 0,
      },
      top_5xx_routes: top5xx,
      job_failures: jobFailures,
      tts: { providers: tts, clip_failures_waiting: clipFailures ? num(clipFailures.n) : null },
      ai: {
        spend_usd: round2(num(aiTotals?.usd)),
        prev_spend_usd: round2(num(aiPrev?.usd)),
        calls: num(aiTotals?.calls),
        daily_cap_usd: dailyCostCap(env.AI_DAILY_COST_CAP_USD),
        top_users: aiUsers.map((r) => ({ who: r.who ?? '?', usd: round2(num(r.usd)) })),
        max_user_day: aiMaxDay && num(aiMaxDay.usd) > 0 ? { who: aiMaxDay.who ?? '?', day: aiMaxDay.day, usd: round2(num(aiMaxDay.usd)) } : null,
      },
      cost_guard_trips: costTrips,
      crashes,
      errors_shown: errorsShown,
      log_overflow: overflow,
    },
    accounts: {
      new_accounts: newAccounts,
      sign_ins: signIns,
      access_requests: accessRequests,
      access_requests_likely_bots: likelyBots,
      refused_sign_ins: refused,
      invites_created: invitesCreated,
      invites_used: invitesUsed,
      email_code: emailCode,
    },
    probing: {
      totals,
      distinct_ips: distinctIps,
      prev_distinct_ips: prevDistinctIps,
      top_ips: topIps,
      top_networks: topNetworks,
      top_countries: topCountries,
      scanner_hits: scannerHits,
    },
    flags: [],
  };
  report.flags = await computeFlags(db, report);
  return report;
}

/** The "Things to look at" rules. Each fires with one plain line; ordered high → info. */
async function computeFlags(db: D1Database, r: SecurityReport): Promise<ReportFlag[]> {
  const { from_day: from, to_day: to, prev_from_day: pFrom, prev_to_day: pTo } = r.window;
  const flags: ReportFlag[] = [];
  const total = (kind: string) => r.probing.totals.find((t) => t.kind === kind) ?? { count: 0, prev: 0 };

  // E-mail codes guessed for one address.
  for (const row of await all<{ email: string; n: number }>(db,
    `SELECT email, SUM(count) AS n FROM security_events WHERE kind = 'email_code.verify_failed' AND email IS NOT NULL AND day BETWEEN ? AND ? GROUP BY email HAVING n >= ? ORDER BY n DESC LIMIT 5`,
    from, to, FLAG_RULES.emailCodeFailures)) {
    flags.push({ rule: 'email_code_failures', severity: 'high', message: `${row.email}: ${num(row.n)} wrong sign-in codes — someone may be guessing codes for this account.` });
  }
  // One IP signing in / failing as many different accounts — only when some of it FAILED (the
  // owner signing in to a few test accounts from home is not an attack).
  for (const row of await all<{ ip: string; n: number; country: string | null; as_org: string | null }>(db,
    `SELECT ip, COUNT(DISTINCT COALESCE(email, user_id)) AS n, MAX(country) AS country, MAX(as_org) AS as_org FROM security_events
      WHERE kind IN ('signin.success', 'signin.refused', 'email_code.verify_failed', 'email_code.unknown_email', 'email_code.locked', 'email_code.sent', 'mcp_oauth.failed')
        AND ip != '' AND COALESCE(email, user_id) IS NOT NULL AND day BETWEEN ? AND ?
      GROUP BY ip
     HAVING n >= ? AND SUM(CASE WHEN kind IN ('signin.refused', 'email_code.verify_failed', 'email_code.unknown_email', 'email_code.locked', 'mcp_oauth.failed') THEN 1 ELSE 0 END) > 0
      ORDER BY n DESC LIMIT 5`, from, to, FLAG_RULES.accountsPerIp)) {
    flags.push({ rule: 'ip_many_accounts', severity: 'high', message: `${row.ip} (${[row.country, row.as_org].filter(Boolean).join(', ') || 'unknown network'}) signed in or tried to as ${num(row.n)} different accounts — a shared network, or someone trying accounts.` });
  }
  // Admin routes by non-admins: high for a signed-in non-admin account, or many anonymous hits.
  const admin = total('admin.denied');
  if (admin.count > 0) {
    const who = await all<{ who: string; n: number; signed_in: number }>(db,
      `SELECT COALESCE(s.email, s.user_id, s.ip) AS who, SUM(s.count) AS n, MAX(CASE WHEN s.user_id IS NOT NULL AND COALESCE(u.is_admin, 0) = 0 THEN 1 ELSE 0 END) AS signed_in
         FROM security_events s LEFT JOIN users u ON u.id = s.user_id
        WHERE s.kind = 'admin.denied' AND s.day BETWEEN ? AND ? GROUP BY who ORDER BY n DESC LIMIT 5`, from, to);
    const accounts = who.filter((w) => num(w.signed_in) > 0);
    const anonymous = who.filter((w) => num(w.signed_in) === 0).reduce((n, w) => n + num(w.n), 0);
    const severity = accounts.length > 0 || anonymous >= FLAG_RULES.anonymousAdminHits ? 'high' : 'info';
    flags.push({ rule: 'admin_attempts', severity, message: `${admin.count} request(s) to admin routes by non-admins (${who.slice(0, 3).map((w) => `${w.who} ×${num(w.n)}`).join(', ')}) — refused, but worth knowing who.` });
  }
  // Invite tokens guessed.
  for (const row of await all<{ ip: string; n: number }>(db,
    `SELECT ip, SUM(count) AS n FROM security_events WHERE kind = 'invite.invalid' AND path_class = 'invalid' AND ip != '' AND day BETWEEN ? AND ? GROUP BY ip HAVING n >= ? ORDER BY n DESC LIMIT 3`,
    from, to, FLAG_RULES.inviteGuessesPerIp)) {
    flags.push({ rule: 'invite_guessing', severity: 'high', message: `${row.ip} tried ${num(row.n)} invite links that don't exist — guessing invite tokens (they are 32 random bytes, so it can't work, but it is someone trying).` });
  }
  // 401 spike.
  const s401 = total('auth.invalid_session').count + total('auth.no_session').count;
  const p401 = total('auth.invalid_session').prev + total('auth.no_session').prev;
  if (s401 >= FLAG_RULES.spike401Min && s401 >= FLAG_RULES.spikeFactor * Math.max(1, p401)) {
    flags.push({ rule: 'auth_401_spike', severity: 'medium', message: `401s (no or bad session) went from ${p401} to ${s401} — a signed-out app retrying, or someone trying tokens.` });
  }
  // Error rate.
  const req = r.health.requests;
  if ((req.total >= FLAG_RULES.errorRateMinRequests && req.error_rate_pct > FLAG_RULES.errorRatePct) || req.errors_5xx >= 50) {
    const top = r.health.top_5xx_routes[0];
    flags.push({ rule: 'error_rate', severity: 'medium', message: `${req.errors_5xx} server errors (${req.error_rate_pct}% of requests)${top ? `, most from ${top.route} (${top.count})` : ''} — something is failing for people.` });
  }
  // TTS provider paused.
  for (const p of r.health.tts.providers ?? []) {
    if (p.problem) flags.push({ rule: 'tts_paused', severity: 'medium', message: `${p.name} is paused (${p.problem}) — new audio waits or falls back to the next provider.` });
  }
  // Cost guard.
  const trips = r.health.cost_guard_trips.reduce((n, t) => n + t.count, 0);
  if (trips > 0) {
    flags.push({ rule: 'cost_guard', severity: 'medium', message: `The cost guard refused ${trips} request(s) (${r.health.cost_guard_trips.slice(0, 3).map((t) => `${t.who} ${t.reason} ×${t.count}`).join(', ')}) — heavy use or a runaway client.` });
  }
  const cap = r.health.ai.daily_cap_usd;
  const maxDay = r.health.ai.max_user_day;
  if (cap !== null && maxDay && maxDay.usd >= cap * FLAG_RULES.aiCapShare) {
    flags.push({ rule: 'ai_near_cap', severity: 'medium', message: `${maxDay.who} spent $${maxDay.usd.toFixed(2)} of AI on ${maxDay.day} (daily cap $${cap}) — close to the limit.` });
  }
  // MCP OAuth failures.
  const mcp = total('mcp_oauth.failed');
  if (mcp.count >= FLAG_RULES.mcpOauthFailures) {
    flags.push({ rule: 'mcp_oauth_failures', severity: 'medium', message: `${mcp.count} failed MCP (Claude connector) sign-ins — expired links, or someone without an account trying to connect.` });
  }
  // CSP: an origin blocked this week that wasn't last week (known, harmless blocks aside: KNOWN_BENIGN_CSP_HOSTS).
  const cspNow = await all<{ blocked: string; n: number }>(db, `SELECT path_class AS blocked, SUM(count) AS n FROM security_events WHERE kind = 'csp.violation' AND day BETWEEN ? AND ? GROUP BY path_class ORDER BY n DESC`, from, to);
  const cspPrev = new Set((await all<{ blocked: string }>(db, `SELECT DISTINCT path_class AS blocked FROM security_events WHERE kind = 'csp.violation' AND day BETWEEN ? AND ?`, pFrom, pTo)).map((x) => x.blocked));
  for (const c of cspNow.filter((x) => !cspPrev.has(x.blocked) && !isKnownBenignCsp(x.blocked)).slice(0, 3)) {
    flags.push({ rule: 'csp_new_origin', severity: 'medium', message: `CSP blocked something new: ${c.blocked} (${num(c.n)}×) — an origin missing from frontend/public/_headers, or an injected script / extension.` });
  }
  // Scanner spike.
  const scan = total('probe.not_found');
  if (scan.count >= FLAG_RULES.scannerSpikeMin && scan.count >= FLAG_RULES.spikeFactor * Math.max(1, scan.prev)) {
    flags.push({ rule: 'scanner_spike', severity: 'info', message: `Scanner hits on paths we don't serve went from ${scan.prev} to ${scan.count} (${r.probing.scanner_hits.slice(0, 3).map((s) => s.family).join(', ')}) — background internet noise unless one IP dominates.` });
  }
  // The log hit its cap.
  if (r.health.log_overflow.length) {
    flags.push({ rule: 'log_overflow', severity: 'medium', message: `The security log hit its daily row cap (${r.health.log_overflow.map((o) => `${o.kind} ×${o.count}`).join(', ')} not stored individually) — something was flooding.` });
  }
  // Pending access requests, crashes, job failures — worth a glance.
  const pending = r.accounts.access_requests.filter((a) => a.status === 'pending');
  if (pending.length) flags.push({ rule: 'access_requests', severity: 'info', message: `${pending.length} pending access request(s) (${pending.slice(0, 3).map((a) => a.email).join(', ')}) — approve or dismiss with admin_list_access_requests.` });
  const crashTotal = r.health.crashes.reduce((n, c) => n + c.count, 0);
  if (crashTotal) flags.push({ rule: 'crashes', severity: 'info', message: `${crashTotal} crash / freeze report(s) from the apps — see list_crash_reports / recent_errors.` });
  const jobs = r.health.job_failures.reduce((n, j) => n + j.failed, 0);
  if (jobs) flags.push({ rule: 'job_failures', severity: 'info', message: `${jobs} background job(s) failed (${r.health.job_failures.map((j) => `${j.job} ${j.failed}`).join(', ')}).` });

  const order = { high: 0, medium: 1, info: 2 } as const;
  return flags.sort((a, b) => order[a.severity] - order[b.severity]);
}

export type WeeklyReportResult = { sent: boolean; reason?: string; flags: number; subject: string };

/** The app_keys row that says this week's report went out (a retried / duplicate hour never sends twice). */
export const reportSentKey = (toDay: string) => `security_report_sent:${toDay}`;

/** The Monday run: the 7 full UTC days before today, e-mailed to ADMIN_EMAIL once. */
export async function runWeeklySecurityReport(env: Env, now: number, deps: ReportDeps & { send?: typeof sendEmail } = {}): Promise<WeeklyReportResult> {
  const toDay = addDays(utcDay(now), -1);
  const report = await buildSecurityReport(env, { toDay, days: 7 }, { ...deps, now });
  const subject = reportSubject(report);
  const base = { flags: report.flags.length, subject };
  if (env.E2E_TEST_MODE === 'true') return { ...base, sent: false, reason: 'test_mode' };
  if (!env.ADMIN_EMAIL) return { ...base, sent: false, reason: 'no_admin_email' };
  if (!env.SENDGRID_API_KEY) return { ...base, sent: false, reason: 'no_sendgrid' };
  // Claimed BEFORE sending: a second run of the same week finds the row and stops.
  const claimKey = reportSentKey(toDay);
  const claim = await env.DB.prepare('INSERT OR IGNORE INTO app_keys (name, value) VALUES (?, ?)').bind(claimKey, new Date(now).toISOString()).run();
  if (!Number(claim.meta?.changes ?? 0)) return { ...base, sent: false, reason: 'already_sent' };
  const send = deps.send ?? sendEmail;
  const ok = await send(env.SENDGRID_API_KEY, {
    to: env.ADMIN_EMAIL,
    subject,
    textContent: renderReportText(report),
    htmlContent: renderReportHtml(report),
    kind: 'security_report',
  });
  // A failed send gives the claim back, so a retried run of the same hour may try again.
  if (!ok) await env.DB.prepare('DELETE FROM app_keys WHERE name = ?').bind(claimKey).run().catch(() => {});
  return { ...base, sent: ok, ...(ok ? {} : { reason: 'send_failed' }) };
}
