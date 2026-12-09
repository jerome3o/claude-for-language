/**
 * The weekly health & security report (docs/ANALYTICS.md "Security log & weekly report").
 * Deterministic — no model: counts from the security log (shared/security/log.ts) and the
 * tables that already exist (users, access_requests, invites, crash_reports, usage_events
 * `server.ai_call`, the job tables, the TTS limiters), compared with the window before, plus
 * simple rules that flag what to look at, each with a one-line plain explanation.
 *
 * - `buildSecurityReport(env, { fromDay, toDay })` → the data (the admin route's JSON);
 * - `renderReportText` / `renderReportHtml` → the e-mail bodies (and the MCP tool's text);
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

export interface SecurityReport {
  window: ReportWindow;
  generated_at: string;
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
  const [ipFrom, ipTo] = isoBounds(pFrom, pTo);

  const kindSum = async (kinds: SecurityKind[], f: string, t: string): Promise<number> => {
    const r = await one<{ n: number }>(db, `SELECT COALESCE(SUM(count), 0) AS n FROM security_events WHERE day BETWEEN ? AND ? AND kind IN (${kinds.map(() => '?').join(', ')})`, f, t, ...kinds);
    return num(r?.n);
  };

  // ── Health ──────────────────────────────────────────────────────────
  const reqRows = await all<{ path_class: string; n: number }>(db, `SELECT path_class, SUM(count) AS n FROM security_events WHERE kind = 'http.request' AND day BETWEEN ? AND ? GROUP BY path_class`, from, to);
  const byClass: Record<string, number> = {};
  for (const r of reqRows) byClass[r.path_class] = num(r.n);
  const total = Object.values(byClass).reduce((a, b) => a + b, 0);
  const prevTotal = await kindSum(['http.request'], pFrom, pTo);
  const errors5xx = byClass['5xx'] ?? 0;
  const prev5xx = num((await one<{ n: number }>(db, `SELECT COALESCE(SUM(count), 0) AS n FROM security_events WHERE kind = 'http.request' AND path_class = '5xx' AND day BETWEEN ? AND ?`, pFrom, pTo))?.n);
  const top5xx = (await all<{ route: string; n: number }>(db, `SELECT path_class AS route, SUM(count) AS n FROM security_events WHERE kind = 'http.5xx' AND day BETWEEN ? AND ? GROUP BY path_class ORDER BY n DESC, route LIMIT 5`, from, to)).map((r) => ({ route: r.route, count: num(r.n) }));

  const jobFailures: { job: string; failed: number }[] = [];
  for (const [label, table, col] of JOB_TABLES) {
    const r = await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM ${table} WHERE status IN ('failed', 'error') AND datetime(${col}) >= ? AND datetime(${col}) < ?`, sFrom, sTo);
    if (num(r?.n) > 0) jobFailures.push({ job: label, failed: num(r?.n) });
  }

  const tts = await (deps.tts ?? defaultTts)(env);
  const clipFailures = await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM tts_clip_failures`);

  const aiTotals = await one<{ usd: number; calls: number }>(db,
    `SELECT COALESCE(SUM(COALESCE(json_extract(props, '$.cost_usd'), 0)), 0) AS usd, COUNT(*) AS calls FROM usage_events WHERE event = 'server.ai_call' AND ts >= ? AND ts < ?`, iFrom, iTo);
  const aiPrev = await one<{ usd: number }>(db,
    `SELECT COALESCE(SUM(COALESCE(json_extract(props, '$.cost_usd'), 0)), 0) AS usd FROM usage_events WHERE event = 'server.ai_call' AND ts >= ? AND ts < ?`, ipFrom, ipTo);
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

  const crashes = (await all<{ client: string; n: number }>(db,
    `SELECT client, COUNT(*) AS n FROM crash_reports WHERE datetime(created_at) >= ? AND datetime(created_at) < ? GROUP BY client ORDER BY n DESC`, sFrom, sTo))
    .map((r) => ({ client: r.client, count: num(r.n) }));
  const errorsShown = num((await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM usage_events WHERE event = 'error.shown' AND ts >= ? AND ts < ?`, iFrom, iTo))?.n);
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
  const accessRequests = seenRequests
    .filter((r) => accessRequestSpamReason(r) === null)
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

// ── Rendering ──────────────────────────────────────────────────────────

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 1000) / 10}%` : '–');
const delta = (now: number, prev: number) => (prev === now ? '=' : now > prev ? `↑ from ${prev}` : `↓ from ${prev}`);
const usd = (n: number) => `$${n.toFixed(2)}`;

/** The report's sections as plain lines: [title, lines][] (the text and the HTML render the same content). */
export function reportSections(r: SecurityReport): { title: string; lines: string[] }[] {
  const h = r.health;
  const a = r.accounts;
  const p = r.probing;
  const req = h.requests;

  const health: string[] = [
    `Requests: ${req.total} (${delta(req.total, req.prev_total)}) · 4xx ${req.by_class['4xx'] ?? 0} · 5xx ${req.errors_5xx} (${pct(req.errors_5xx, req.total)}, ${delta(req.errors_5xx, req.prev_errors_5xx)})`,
  ];
  if (h.top_5xx_routes.length) health.push(`Top erroring routes: ${h.top_5xx_routes.map((x) => `${x.route} ${x.count}`).join(' · ')}`);
  health.push(h.job_failures.length ? `Failed background jobs: ${h.job_failures.map((j) => `${j.job} ${j.failed}`).join(' · ')}` : 'Failed background jobs: none');
  if (h.tts.providers === null) health.push('TTS: status unavailable');
  else {
    health.push(`TTS: ${h.tts.providers.length ? h.tts.providers.map((t) => `${t.name} ${t.problem ? `PAUSED (${t.problem}${t.paused_until ? `, until ${t.paused_until.slice(0, 16).replace('T', ' ')} UTC` : ''})` : t.available ? 'ok' : 'unavailable'}`).join(' · ') : 'no provider configured'}${h.tts.clip_failures_waiting ? ` · ${h.tts.clip_failures_waiting} clips waiting to retry` : ''}`);
  }
  const ai = h.ai;
  health.push(`AI spend: ${usd(ai.spend_usd)} over ${ai.calls} calls (previous ${usd(ai.prev_spend_usd)})${ai.top_users.length ? ` · top: ${ai.top_users.map((u) => `${u.who} ${usd(u.usd)}`).join(', ')}` : ''}`);
  health.push(`AI cap: ${ai.daily_cap_usd === null ? 'off' : `${usd(ai.daily_cap_usd)} per person a day`}${ai.max_user_day ? ` · highest day ${usd(ai.max_user_day.usd)} (${ai.max_user_day.who}, ${ai.max_user_day.day})` : ''} · cost-guard refusals ${h.cost_guard_trips.reduce((n, t) => n + t.count, 0)}`);
  health.push(`Crash reports: ${h.crashes.length ? h.crashes.map((c) => `${c.client} ${c.count}`).join(' · ') : 'none'} · errors shown to people: ${h.errors_shown}`);
  if (h.log_overflow.length) health.push(`Security log over its daily cap: ${h.log_overflow.map((o) => `${o.kind} ${o.count}`).join(' · ')}`);

  const accounts: string[] = [
    `New accounts: ${a.new_accounts.length ? a.new_accounts.map((u) => u.email ?? u.name ?? '?').join(', ') : 'none'}`,
    `Sign-ins: ${a.sign_ins.length ? a.sign_ins.map((s) => `${s.method} ${s.count} (${s.users} ${s.users === 1 ? 'person' : 'people'})`).join(' · ') : 'none recorded'}`,
    `Refused sign-ins: ${a.refused_sign_ins.length ? a.refused_sign_ins.map((x) => `${x.reason} ${x.count}`).join(' · ') : 'none'}`,
  ];
  if (a.access_requests.length) {
    accounts.push(`Access requests: ${a.access_requests.map((x) => `${x.email} (${x.country ?? '??'}, ${x.attempts}×, ${x.status})`).join(' · ')}`);
  } else accounts.push('Access requests: none');
  if (a.access_requests_likely_bots) {
    accounts.push(`Likely bot sign-ups (generated name.12345@gmail.com addresses, not pinged, listed apart on the admin page): ${a.access_requests_likely_bots}`);
  }
  accounts.push(`Invites: ${a.invites_created} created · ${a.invites_used} used`);
  if (a.email_code.length) accounts.push(`E-mail codes: ${a.email_code.map((e) => `${e.kind} ${e.count}`).join(' · ')}`);

  const probing: string[] = [];
  probing.push(p.totals.length ? `By kind: ${p.totals.map((t) => `${t.kind} ${t.count} (${delta(t.count, t.prev)})`).join(' · ')}` : 'Nothing refused or probed.');
  probing.push(`Distinct IPs: ${p.distinct_ips} (${delta(p.distinct_ips, p.prev_distinct_ips)})`);
  for (const ip of p.top_ips) {
    probing.push(`${ip.is_new ? '[new] ' : ''}${ip.ip} — ${ip.count} hits · ${[ip.country, ip.as_org].filter(Boolean).join(', ') || 'unknown network'} · ${ip.kinds.join(', ')}${ip.paths.length ? ` · ${ip.paths.join(' ')}` : ''}`);
  }
  if (p.top_networks.length) probing.push(`Networks: ${p.top_networks.map((n) => `${n.is_new ? '[new] ' : ''}${n.network} ${n.count} (${n.ips} IP${n.ips === 1 ? '' : 's'})`).join(' · ')}`);
  if (p.top_countries.length) probing.push(`Countries: ${p.top_countries.map((c) => `${c.country} ${c.count}`).join(' · ')}`);
  if (p.scanner_hits.length) probing.push(`Scanner paths: ${p.scanner_hits.map((s) => `${s.family} ${s.count} (${s.ips} IP${s.ips === 1 ? '' : 's'})`).join(' · ')}`);

  const look = r.flags.length ? r.flags.map((f) => `[${f.severity}] ${f.message}`) : ['Nothing unusual.'];
  const more = [
    'MCP: security_report { days } · security_events { kind, ip, email, days } · admin_list_access_requests · recent_errors · list_crash_reports · ai_usage · audio_backfill_status',
    'API: GET /api/admin/security/report?days=7 · GET /api/admin/security/events?ip=…',
  ];
  return [
    { title: 'Things to look at', lines: look },
    { title: 'Health', lines: health },
    { title: 'Accounts & access', lines: accounts },
    { title: 'Probing', lines: probing },
    { title: 'Detail', lines: more },
  ];
}

const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function reportSubject(r: SecurityReport): string {
  const serious = r.flags.filter((f) => f.severity !== 'info').length;
  const head = serious ? `${serious} thing${serious === 1 ? '' : 's'} to look at` : 'all quiet';
  return `Health & security: ${head} (${fmtDay(r.window.from_day)} – ${fmtDay(r.window.to_day)})`;
}

export function renderReportText(r: SecurityReport): string {
  const out = [
    `Health & security report — ${r.window.from_day} to ${r.window.to_day} (${r.window.days} day${r.window.days === 1 ? '' : 's'}, UTC; compared with the ${r.window.days} days before)`,
    'Counts from the security log are approximate (hits are batched per server instance; a few can be lost).',
  ];
  for (const s of reportSections(r)) {
    out.push('', `## ${s.title}`, ...s.lines.map((l) => `- ${l}`));
  }
  return out.join('\n');
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function renderReportHtml(r: SecurityReport): string {
  const color = { high: '#b42318', medium: '#b54708', info: '#475467' } as const;
  const parts: string[] = [
    '<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;line-height:1.45;color:#1d2939;max-width:720px">',
    `<h2 style="font-size:18px;margin:0 0 4px">Health &amp; security report</h2>`,
    `<p style="margin:0 0 12px;color:#475467">${esc(r.window.from_day)} to ${esc(r.window.to_day)} (${r.window.days} days, UTC) · compared with the ${r.window.days} days before · counts are approximate</p>`,
  ];
  for (const s of reportSections(r)) {
    parts.push(`<h3 style="font-size:15px;margin:16px 0 6px">${esc(s.title)}</h3><ul style="margin:0;padding-left:18px">`);
    for (const line of s.lines) {
      const m = /^\[(high|medium|info)\] (.*)$/.exec(line);
      parts.push(m
        ? `<li><strong style="color:${color[m[1] as keyof typeof color]}">${m[1]}</strong> ${esc(m[2])}</li>`
        : `<li>${esc(line)}</li>`);
    }
    parts.push('</ul>');
  }
  parts.push('<p style="margin-top:16px;color:#667085;font-size:12px">Admin only — IPs and e-mails from the security log (kept 90 days). docs/ANALYTICS.md "Security log &amp; weekly report".</p></div>');
  return parts.join('\n');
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
