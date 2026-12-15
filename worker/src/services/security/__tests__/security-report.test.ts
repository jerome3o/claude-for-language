/**
 * The weekly health & security report (docs/ANALYTICS.md "Security log & weekly report"):
 * built from a seeded week (security log + users, access requests, invites, crash reports,
 * AI calls, a failed job), every section snapshotted, each anomaly rule checked, and the
 * Monday cron — it sends only outside test mode and runs nothing else.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createSqliteD1, type SqliteD1 } from '../../__tests__/sqlite-d1';
import { buildSecurityReport, crashKind, cspDisplay, isHarmlessAccountAttempt, isKnownBenignCsp, renderReportHtml, renderReportText, reportSubject, runWeeklySecurityReport, securityReportDue, SECURITY_REPORT_CRON, KEY_METRICS, type TtsProviderLine } from '../report';
import { FLAG_WHERE, barHeights, formatCount, formatValue, reportStatus, sparkText, splitFlag, trendDelta } from '../report-render';
import { buildSecurityRow, writeSecurityRow, type SecurityKind } from '@shared/security/log';
import { cleanErrorText } from '../middleware';
import type { Env } from '../../../types';

// Monday 7 Dec 2026, 07:10 UTC: the report covers Mon 30 Nov – Sun 6 Dec, compared with 23–29 Nov.
const NOW = Date.parse('2026-12-07T07:10:00Z');
const DAY = 86_400_000;
const at = (daysAgo: number, hour = 12) => Date.parse('2026-12-07T00:00:00Z') - daysAgo * DAY + hour * 3_600_000;

let db: SqliteD1;
const PAUSED: TtsProviderLine[] = [
  { id: 'minimax', name: 'MiniMax', available: false, problem: '1008: insufficient balance', paused_until: '2026-12-07T08:00:00.000Z' },
  { id: 'azure', name: 'Azure Speech', available: true, problem: null, paused_until: null },
];

async function ev(kind: SecurityKind, daysAgo: number, count: number, o: { ip?: string; country?: string; asn?: number; asOrg?: string; userAgent?: string; path?: string; pathClass?: string; email?: string; userId?: string; status?: number; detail?: Record<string, unknown> } = {}) {
  await writeSecurityRow(db, buildSecurityRow({ kind, at: at(daysAgo), ...o }), count);
}

async function seed() {
  const run = (sql: string) => db.raw.run(sql);
  run("INSERT INTO users (id, email, name, role, is_admin, created_at) VALUES ('admin-1', 'admin@x.test', 'Admin', 'student', 1, '2026-01-01 00:00:00')");
  run("INSERT INTO users (id, email, name, role, created_at) VALUES ('stu-1', 'student@x.test', 'Student', 'student', '2026-12-02 10:00:00')");
  run("INSERT INTO access_requests (id, email, name, first_seen_at, last_seen_at, attempts, status) VALUES ('ar1', 'stranger@example.com', 'Stranger', '2026-12-03 09:00:00', '2026-12-04 09:00:00', 2, 'pending')");
  // Two likely bots (the generated address shape): counted apart, never listed or flagged.
  run("INSERT INTO access_requests (id, email, name, first_seen_at, last_seen_at, attempts, status) VALUES ('ar2', 'alexmorgan.12345@gmail.com', 'Alex Morgan', '2026-12-05 03:00:00', '2026-12-05 03:00:00', 1, 'pending')");
  run("INSERT INTO access_requests (id, email, name, first_seen_at, last_seen_at, attempts, status) VALUES ('ar3', 'samlee.54321@gmail.com', 'Sam Lee', '2026-12-05 03:05:00', '2026-12-05 03:05:00', 1, 'pending')");
  run("INSERT INTO invites (id, created_by, max_uses, use_count, created_at) VALUES ('inv-a', 'admin-1', 1, 1, '2026-12-01 08:00:00'), ('inv-b', 'admin-1', 5, 0, '2026-12-05 08:00:00'), ('inv-old', 'admin-1', 1, 0, '2026-11-10 08:00:00')");
  run("INSERT INTO invite_redemptions (invite_id, user_id, redeemed_at) VALUES ('inv-a', 'stu-1', '2026-12-02 10:00:00')");
  // Two real crashes (an uncaught exception, an ANR exit record) and two system kills older Lab builds still send.
  run(`INSERT INTO crash_reports (id, user_id, client, source, reason, created_at) VALUES
    ('c1', 'stu-1', 'lab', 'uncaught', NULL, '2026-12-03 20:00:00'), ('c2', 'stu-1', 'lab', 'exit_info', 'anr', '2026-12-04 20:00:00'),
    ('c3', 'stu-1', 'lab', 'exit_info', 'low_memory', '2026-12-04 21:00:00'), ('c4', 'stu-1', 'lab', 'exit_info', 'freezer', '2026-12-05 21:00:00')`);
  run("INSERT INTO audio_lessons (id, user_id, title, status, created_at, updated_at) VALUES ('al1', 'stu-1', 'Lesson', 'failed', '2026-12-02 10:00:00', '2026-12-02 10:05:00')");
  const ai = (id: string, user: string | null, ts: string, cost: number) =>
    run(`INSERT INTO usage_events (id, user_id, ts, received_at, platform, event, props) VALUES ('${id}', ${user ? `'${user}'` : 'NULL'}, '${ts}', '${ts}', 'server', 'server.ai_call', '{"cost_usd":${cost}}')`);
  ai('a1', 'stu-1', '2026-12-03T10:00:00.000Z', 8.5);
  ai('a2', 'admin-1', '2026-12-04T10:00:00.000Z', 1.25);
  ai('a3', null, '2026-12-05T10:00:00.000Z', 0.4);
  ai('a0', 'stu-1', '2026-11-25T10:00:00.000Z', 3);
  run("INSERT INTO usage_events (id, user_id, ts, received_at, platform, event, props) VALUES ('e1', 'stu-1', '2026-12-03T11:00:00.000Z', '2026-12-03T11:00:00.000Z', 'lab', 'error.shown', '{}')");

  // Health counters.
  await ev('http.request', 3, 1200, { pathClass: '2xx' });
  await ev('http.request', 3, 80, { pathClass: '4xx' });
  await ev('http.request', 3, 18, { pathClass: '5xx' });
  await ev('http.request', 10, 900, { pathClass: '2xx' });
  await ev('http.request', 10, 2, { pathClass: '5xx' });
  await ev('http.5xx', 3, 12, { pathClass: 'POST /api/readers/generate', detail: { error: 'Error: D1_ERROR: too many SQL variables at offset #' } });
  await ev('http.5xx', 4, 6, { pathClass: 'GET /api/decks/:id' });
  // A WordPress / .env scanner, new this week.
  const scanner = { ip: '203.0.113.7', country: 'NL', asOrg: 'Example Hosting BV' };
  await ev('probe.not_found', 2, 140, { ...scanner, pathClass: 'wordpress', path: '/wp-login.php' });
  await ev('probe.not_found', 2, 25, { ...scanner, pathClass: 'dotenv', path: '/.env' });
  // A client with a dead session, also seen last week, guessing invite links too.
  const cloud = { ip: '198.51.100.23', country: 'US', asOrg: 'Example Cloud' };
  await ev('auth.invalid_session', 1, 60, { ...cloud, pathClass: '/api/sync/changes', path: '/api/sync/changes' });
  await ev('invite.invalid', 1, 12, { ...cloud, pathClass: 'invalid', path: '/api/invites/:id/public' });
  await ev('auth.invalid_session', 9, 10, { ...cloud, pathClass: '/api/sync/changes', path: '/api/sync/changes' });
  // A student poking at admin routes.
  await ev('admin.denied', 5, 3, { ip: '192.0.2.44', country: 'GB', asOrg: 'Example Broadband', pathClass: '/api/admin/users', path: '/api/admin/users', userId: 'stu-1', email: 'student@x.test' });
  // Sign-ins, refused sign-ins, e-mail codes.
  await ev('signin.success', 4, 5, { ip: '192.0.2.10', country: 'GB', pathClass: 'google:web', userId: 'admin-1', email: 'admin@x.test' });
  await ev('signin.success', 3, 3, { ip: '192.0.2.10', country: 'GB', pathClass: 'google:lab', userId: 'admin-1', email: 'admin@x.test' });
  await ev('signin.success', 4, 1, { ip: '192.0.2.44', country: 'GB', pathClass: 'google:web', userId: 'stu-1', email: 'student@x.test' });
  await ev('signin.refused', 3, 2, { ip: '203.0.113.99', country: 'BR', asOrg: 'Example Mobile', pathClass: 'invite_only', email: 'stranger@example.com' });
  const guesser = { ip: '203.0.113.50', country: 'VN', asOrg: 'Example Datacenter' };
  await ev('email_code.verify_failed', 2, 6, { ...guesser, pathClass: 'wrong_code', email: 'victim@example.com' });
  await ev('email_code.sent', 2, 2, { ...guesser, email: 'victim@example.com' });
  for (const e of ['a@example.com', 'b@example.com', 'c@example.com']) await ev('email_code.unknown_email', 2, 1, { ...guesser, email: e });
  await ev('mcp_oauth.failed', 2, 1, { ip: '203.0.113.99', country: 'BR', pathClass: 'refused', email: 'stranger@example.com' });
  // Cost guard, CSP (one origin old, one new), a day over the row cap.
  await ev('cost_guard.trip', 3, 4, { ip: '192.0.2.44', pathClass: 'per_minute:ai', userId: 'stu-1', email: 'student@x.test' });
  await ev('csp.violation', 2, 3, { ip: '192.0.2.10', pathClass: 'script-src-elem https://evil.example', path: '/study' });
  await ev('csp.violation', 2, 1, { ip: '192.0.2.44', pathClass: 'script-src-elem https://evil.example', path: '/study' });
  await ev('csp.violation', 2, 1, { ip: '192.0.2.10', pathClass: 'img-src data', path: '/study' });
  await ev('csp.violation', 9, 1, { ip: '192.0.2.10', pathClass: 'img-src data', path: '/study' });
  // Cloudflare Web Analytics' beacon, injected by Pages: known and harmless, never "new" (KNOWN_BENIGN_CSP_HOSTS).
  await ev('csp.violation', 2, 4, { ip: '192.0.2.10', pathClass: 'script-src-elem https://static.cloudflareinsights.com', path: '/' });
  await ev('log.overflow', 2, 37, { pathClass: 'probe.not_found' });
  // Known traffic (shared/security/knownTraffic.ts): counted on its own line, left out of every number and flag above.
  // Google Play's pre-launch robot — the Lab app's okhttp from Google's network — typing made-up addresses into
  // e-mail-code sign-in (no code ever existed: no_live_code); one IP, three addresses.
  const robot = { ip: '66.102.8.10', country: 'US', asn: 15169, asOrg: 'Google LLC', userAgent: 'okhttp/4.12.0' };
  for (const email of ['test@example.com', 'robot1@example.com', 'robot2@example.com']) {
    await ev('email_code.unknown_email', 1, 2, { ...robot, pathClass: 'invite_only', email });
    await ev('email_code.verify_failed', 1, 3, { ...robot, pathClass: 'no_live_code', email });
  }
  run("INSERT INTO access_requests (id, email, name, first_seen_at, last_seen_at, attempts, status, email_unverified) VALUES ('ar4', 'test@example.com', NULL, '2026-12-06 07:00:00', '2026-12-06 07:40:00', 2, 'pending', 1)");
  // A CI runner's unit tests reaching production with placeholder ids (HappyDOM from Microsoft's network): 401s.
  const ci = { ip: '20.42.73.5', country: 'US', asn: 8075, asOrg: 'Microsoft Corporation', userAgent: 'Mozilla/5.0 (X11; Linux x64) AppleWebKit/537.36 (KHTML, like Gecko) HappyDOM/20.6.0' };
  await ev('auth.no_session', 3, 80, { ...ci, pathClass: '/api/notes/:id/audio', path: '/api/notes/n1/audio' });
  await ev('auth.no_session', 10, 5, { ...ci, pathClass: '/api/notes/:id/audio', path: '/api/notes/n1/audio' });
}

const env = (extra: Partial<Env> = {}) => ({ DB: db, AI_DAILY_COST_CAP_USD: '10', ...extra }) as unknown as Env;

beforeEach(async () => {
  db = await createSqliteD1();
  await seed();
});

describe('isKnownBenignCsp', () => {
  it('only the listed hosts, by exact host', () => {
    expect(isKnownBenignCsp('script-src-elem https://static.cloudflareinsights.com')).toBe(true);
    expect(isKnownBenignCsp('script-src https://static.cloudflareinsights.com/beacon.min.js')).toBe(true);
    expect(isKnownBenignCsp('script-src-elem https://static.cloudflareinsights.com.evil.example')).toBe(false);
    expect(isKnownBenignCsp('script-src-elem https://evil.example')).toBe(false);
    expect(isKnownBenignCsp('script-src-elem inline')).toBe(false);
    expect(isKnownBenignCsp('img-src')).toBe(false);
  });
});

describe('buildSecurityReport', () => {
  it('builds every section from the seeded week (snapshot of the text the admin gets)', async () => {
    const report = await buildSecurityReport(env(), { toDay: '2026-12-06', days: 7 }, { tts: async () => PAUSED, now: NOW });
    expect(report.window).toEqual({ from_day: '2026-11-30', to_day: '2026-12-06', days: 7, prev_from_day: '2026-11-23', prev_to_day: '2026-11-29' });
    expect(report.health.requests).toEqual({ total: 1298, prev_total: 902, by_class: { '2xx': 1200, '4xx': 80, '5xx': 18 }, errors_5xx: 18, prev_errors_5xx: 2, error_rate_pct: 1.39 });
    // Each top 5xx route with the error class it threw (detail.error); a route without one says nothing.
    expect(report.health.top_5xx_routes).toEqual([
      { route: 'POST /api/readers/generate', count: 12, error: 'Error: D1_ERROR: too many SQL variables at offset #' },
      { route: 'GET /api/decks/:id', count: 6, error: null },
    ]);
    // Real crashes only; the system kills counted apart.
    expect(report.health.crashes).toEqual([{ client: 'lab', count: 2 }]);
    expect(report.health.system_kills).toEqual([{ reason: 'freezer', count: 1 }, { reason: 'low_memory', count: 1 }]);
    expect(report.health.job_failures).toEqual([{ job: 'audio lessons', failed: 1 }]);
    expect(report.health.ai).toMatchObject({ spend_usd: 10.15, prev_spend_usd: 3, calls: 3, daily_cap_usd: 10, max_user_day: { who: 'student@x.test', day: '2026-12-03', usd: 8.5 } });
    expect(report.accounts.new_accounts.map((u) => u.email)).toEqual(['student@x.test']);
    expect(report.accounts.sign_ins).toEqual([{ method: 'google:web', count: 6, users: 2 }, { method: 'google:lab', count: 3, users: 1 }]);
    expect(report.accounts.access_requests).toEqual([{ email: 'stranger@example.com', attempts: 2, status: 'pending', country: 'BR', last_seen_at: '2026-12-04 09:00:00' }]);
    expect(report.accounts.access_requests_likely_bots).toBe(2);
    expect(report.accounts.access_requests_robot_typed).toBe(1); // test@example.com, typed only by Play's robot
    // Known traffic, per source — and none of it in the numbers above (401s 60, failed sign-ins 9, the top IPs).
    expect(report.known_traffic).toEqual([
      { source: 'play_prelaunch_robot', label: "Google Play's pre-launch robot", count: 15, prev: 0, ips: 1, networks: ['Google LLC'], kinds: [{ kind: 'email_code.verify_failed', count: 9 }, { kind: 'email_code.unknown_email', count: 6 }] },
      { source: 'ci_runner', label: 'CI test runners', count: 80, prev: 5, ips: 1, networks: ['Microsoft Corporation'], kinds: [{ kind: 'auth.no_session', count: 80 }] },
    ]);
    expect(report.probing.top_ips.map((i) => i.ip)).not.toContain('66.102.8.10');
    expect(report.probing.top_ips.map((i) => i.ip)).not.toContain('20.42.73.5');
    expect(report.accounts.email_code).toEqual([{ kind: 'sent', count: 2 }, { kind: 'unknown_email', count: 3 }, { kind: 'verify_failed', count: 6 }]);
    expect(report.baseline).toEqual({ security_log_since: '2026-11-27', prev_has_security_log: true });
    expect(report.trends.every((m) => !m.no_baseline)).toBe(true);
    expect(report.accounts).toMatchObject({ invites_created: 2, invites_used: 1 });
    expect(report.probing.top_ips[0]).toMatchObject({ ip: '203.0.113.7', count: 165, country: 'NL', is_new: true, paths: ['/wp-login.php', '/.env'] });
    expect(report.probing.top_ips.find((i) => i.ip === '198.51.100.23')).toMatchObject({ count: 72, is_new: false, kinds: ['auth.invalid_session', 'invite.invalid'] });
    // The key numbers: this week, last week and a value per day of each (30 Nov … 6 Dec; 23 … 29 Nov).
    const t = Object.fromEntries(report.trends.map((m) => [m.key, m]));
    expect(report.trends.map((m) => m.key)).toEqual(KEY_METRICS.map((m) => m.key));
    expect(t.requests).toMatchObject({ now: 1298, prev: 902, daily: [0, 0, 0, 0, 1298, 0, 0], prev_daily: [0, 0, 0, 0, 902, 0, 0] });
    expect(t.errors_5xx).toMatchObject({ now: 18, prev: 2, better: 'lower' });
    expect(t.auth_401).toMatchObject({ now: 60, prev: 10, daily: [0, 0, 0, 0, 0, 0, 60], prev_daily: [0, 0, 0, 0, 0, 10, 0] });
    expect(t.failed_sign_ins).toMatchObject({ now: 9, prev: 0 }); // 2 refused + 6 wrong codes + 1 MCP
    expect(t.sign_ins).toMatchObject({ now: 9, prev: 0 });
    expect(t.csp).toMatchObject({ now: 5, prev: 1 }); // the Cloudflare beacon's 4 are left out
    expect(t.scanner_hits).toMatchObject({ now: 165, prev: 0 });
    expect(t.failed_jobs).toMatchObject({ now: 1, prev: 0, daily: [0, 0, 1, 0, 0, 0, 0] });
    expect(t.crashes).toMatchObject({ now: 2, prev: 0 });
    expect(t.access_requests).toMatchObject({ now: 1, prev: 0 }); // the two bots are not counted
    expect(t.ai_cost).toMatchObject({ now: 10.15, prev: 3, unit: 'usd', daily: [0, 0, 0, 8.5, 1.25, 0.4, 0] });
    expect(t.active_users).toMatchObject({ now: 1, prev: 0, better: 'higher' });
    expect(report.app_url).toBe('https://chinese-learning-2x9.pages.dev');
    expect(renderReportText(report)).toMatchSnapshot();
  });

  it('flags each anomaly with a plain one-line reason', async () => {
    const report = await buildSecurityReport(env(), { toDay: '2026-12-06', days: 7 }, { tts: async () => PAUSED, now: NOW });
    const rules = report.flags.map((f) => f.rule);
    expect(rules).toEqual([
      'email_code_failures', 'ip_many_accounts', 'admin_attempts', 'invite_guessing',
      'auth_401_spike', 'error_rate', 'tts_paused', 'cost_guard', 'ai_near_cap', 'csp_new_origin', 'log_overflow',
      'scanner_spike', 'access_requests', 'crashes', 'system_kills', 'job_failures', 'known_traffic',
    ]);
    const msg = (rule: string) => report.flags.find((f) => f.rule === rule)!.message;
    expect(msg('email_code_failures')).toContain('victim@example.com: 6 wrong sign-in codes');
    expect(msg('ip_many_accounts')).toContain('203.0.113.50 (VN, Example Datacenter)');
    expect(msg('admin_attempts')).toContain('student@x.test ×3');
    // Hosts without their scheme, so a mail client never makes the blocked host a link.
    expect(msg('csp_new_origin')).toContain('CSP blocked something new: script-src-elem evil.example (4×)');
    expect(msg('csp_new_origin')).not.toContain('https://');
    expect(msg('error_rate')).toContain('most from POST /api/readers/generate (12, Error: D1_ERROR: too many SQL variables at offset #)');
    expect(msg('system_kills')).toBe('2 system kill(s), not crashes (freezer 1, low_memory 1) — Android ending the app in the background; older Lab builds still report them.');
    expect(msg('csp_new_origin')).not.toContain('img-src data');
    expect(report.flags.filter((f) => f.rule === 'csp_new_origin').map((f) => f.message).join(' ')).not.toContain('cloudflareinsights');
    expect(msg('auth_401_spike')).toContain('went from 10 to 60');
    expect(msg('access_requests')).toBe('1 pending access request(s) (stranger@example.com) — approve or dismiss with admin_list_access_requests.');
    expect(msg('known_traffic')).toBe("Known traffic, left out of the numbers: Google Play's pre-launch robot ×15 (e-mail sign-in tries), CI test runners ×80 (401s) — our own testing or Google's, not an attacker.");
    expect(report.flags.find((f) => f.rule === 'known_traffic')?.severity).toBe('info');
    expect(reportSubject(report)).toBe('Health & security: 11 things to look at (30 Nov – 6 Dec)');
  });

  it('less noise: the owner signing in to his test accounts, a few anonymous admin probes and signed-in rows are not alarms', async () => {
    db = await createSqliteD1();
    db.raw.run("INSERT INTO users (id, email, name, role, is_admin) VALUES ('admin-1', 'admin@x.test', 'Admin', 'student', 1)");
    const home = { ip: '192.0.2.10', country: 'GB' };
    for (const [id, email] of [['admin-1', 'admin@x.test'], ['t1', 'test1@x.test'], ['t2', 'test2@x.test']]) {
      await ev('signin.success', 2, 1, { ...home, pathClass: 'google:web', userId: id, email });
    }
    await ev('admin.denied', 2, 4, { ip: '203.0.113.200', pathClass: '/api/admin/users', path: '/api/admin/users' });
    await ev('access.forbidden', 2, 30, { ...home, pathClass: '/api/decks/:id', path: '/api/decks/:id', userId: 't1' });
    const report = await buildSecurityReport(env(), { toDay: '2026-12-06', days: 7 }, { tts: async () => [], now: NOW });
    expect(report.flags.map((f) => [f.rule, f.severity])).toEqual([['admin_attempts', 'info']]);
    // Signed-in rows stay in the totals but not in the top IPs.
    expect(report.probing.totals.find((t) => t.kind === 'access.forbidden')?.count).toBe(30);
    expect(report.probing.top_ips.map((i) => i.ip)).toEqual(['203.0.113.200']);
    // One failed attempt among the accounts makes it an alarm.
    await ev('signin.refused', 2, 1, { ...home, pathClass: 'invite_only', email: 'stranger@example.com' });
    const again = await buildSecurityReport(env(), { toDay: '2026-12-06', days: 7 }, { tts: async () => [], now: NOW });
    expect(again.flags.find((f) => f.rule === 'ip_many_accounts')).toMatchObject({ severity: 'high' });
  });

  it('a quiet week says so', async () => {
    const quiet = await createSqliteD1();
    db = quiet;
    const report = await buildSecurityReport(env(), { toDay: '2026-12-06', days: 7 }, { tts: async () => [], now: NOW });
    expect(report.flags).toEqual([]);
    expect(reportSubject(report)).toBe('Health & security: all quiet (30 Nov – 6 Dec)');
    expect(renderReportText(report)).toContain('STATUS: All quiet (Nothing needs action this week)');
    expect(renderReportText(report)).not.toContain('NEEDS ACTION');
    const html = renderReportHtml(report);
    expect(html).toContain('All quiet');
    expect(html).not.toContain('Needs action');
    // Quiet items collapse to one "all quiet" row each.
    expect(html).toContain('none in 0 requests');
    expect(html).toContain('nothing refused or probed');
  });

  it('renders HTML with everything escaped', async () => {
    await ev('probe.not_found', 2, 1, { ip: '<script>alert(1)</script>', pathClass: 'other', path: '/<img src=x>' });
    const report = await buildSecurityReport(env(), { toDay: '2026-12-06', days: 7 }, { tts: async () => PAUSED, now: NOW });
    const html = renderReportHtml(report);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<img src=x>');
    expect(html).toContain('/&lt;img src=x&gt;');
  });

  it('renders Gmail-safe HTML: the headline first, key numbers with bars, links to where to look', async () => {
    const report = await buildSecurityReport(env(), { toDay: '2026-12-06', days: 7 }, { tts: async () => PAUSED, now: NOW });
    const html = renderReportHtml(report);
    // Order: status, then the action list, then the key numbers, then the details.
    const at = (s: string) => html.indexOf(s);
    expect(at('11 things need attention')).toBeGreaterThan(0);
    expect(at('11 things need attention')).toBeLessThan(at('>Needs action<'));
    expect(at('>Needs action<')).toBeLessThan(at('>FYI<'));
    expect(at('>FYI<')).toBeLessThan(at('>Key numbers<'));
    expect(at('>Key numbers<')).toBeLessThan(at('Accounts &amp; access'));
    // No script, no SVG, no external images or stylesheets — Gmail strips or blocks them.
    expect(html).not.toMatch(/<script|<svg|<img|<link|url\(/i);
    // Links to where to look: an app page for access requests / TTS, the MCP tool otherwise.
    expect(html).toContain('href="https://chinese-learning-2x9.pages.dev/admin/audio"');
    expect(html).toContain('href="https://chinese-learning-2x9.pages.dev/admin"');
    expect(html).toContain('security_events { kind: &quot;email_code.&quot; }');
    // Key numbers: 401s went from 10 to 60 (red ▲), and 14 bars a row (last week then this week).
    expect(html).toMatch(/>401s<\/td><td[^>]*>60<\/td><td[^>]*>10<\/td><td[^>]*><span style="color:#c4320a[^"]*">▲&nbsp;500%<\/span>/);
    const row = html.slice(at('>5xx errors<'), at('>401s<'));
    expect((row.match(/<div style="width:4px;height:/g) ?? []).length).toBe(14);
    // Far below Gmail's ~100 KB clipping point.
    expect(html.length).toBeLessThan(80_000);
    expect(row).toContain('title="Fri 4 Dec: 18"');
    // Every line in the action list says severity first.
    expect(html).toContain('text-transform:uppercase;color:#c4320a">high</span>');
  });

  it('the plain text has the same structure: status, action list with where to look, key numbers with a sparkline', async () => {
    const report = await buildSecurityReport(env(), { toDay: '2026-12-06', days: 7 }, { tts: async () => PAUSED, now: NOW });
    const text = renderReportText(report);
    expect(text).toContain('STATUS: 11 things need attention (4 high · 7 medium · 6 FYI)');
    expect(text).toContain('1. [high] victim@example.com: 6 wrong sign-in codes\n   Why: someone may be guessing codes for this account.\n   Look: MCP security_events { kind: "email_code." }');
    expect(text).toContain('- 401s: 60 (last week 10) ▲ 500% (worse)   ·····▁· | ······█');
  });
});

describe('not crying wolf: known traffic, real code guesses, robot-typed requests, no baseline', () => {
  const ROBOT = { country: 'US', asn: 15169, asOrg: 'Google LLC', userAgent: 'okhttp/4.12.0' };
  const CI = { country: 'US', asn: 8075, asOrg: 'Microsoft Corporation', userAgent: 'okhttp/4.12.0' };
  const BROWSER = 'Mozilla/5.0 (Linux; Android 14; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Mobile Safari/537.36';
  const build = () => buildSecurityReport(env(), { toDay: '2026-12-06', days: 7 }, { tts: async () => [], now: NOW });
  /** A fresh database with one health counter last week, so the window before has security-log data. */
  async function fresh() {
    db = await createSqliteD1();
    await ev('http.request', 10, 100, { pathClass: '2xx' });
  }

  it('e-mail code failures count only real guesses (wrong_code), never no_live_code', async () => {
    await fresh();
    const net = { ip: '203.0.113.60', country: 'FR', asOrg: 'Example ISP', userAgent: BROWSER };
    await ev('email_code.verify_failed', 2, 9, { ...net, pathClass: 'no_live_code', email: 'nobody@example.com' });
    await ev('email_code.verify_failed', 2, 4, { ...net, pathClass: 'wrong_code', email: 'someone@example.com' });
    await ev('email_code.verify_failed', 2, 3, { ...net, pathClass: 'no_live_code', email: 'someone@example.com' });
    expect((await build()).flags.filter((f) => f.rule === 'email_code_failures')).toEqual([]);
    await ev('email_code.verify_failed', 3, 1, { ...net, pathClass: 'wrong_code', email: 'someone@example.com' });
    const report = await build();
    expect(report.flags.filter((f) => f.rule === 'email_code_failures').map((f) => [f.severity, f.message])).toEqual([
      ['high', 'someone@example.com: 5 wrong sign-in codes — someone may be guessing codes for this account.'],
    ]);
    expect(isHarmlessAccountAttempt('email_code.verify_failed', 'no_live_code')).toBe(true);
    expect(isHarmlessAccountAttempt('email_code.verify_failed', 'wrong_code')).toBe(false);
    expect(isHarmlessAccountAttempt('email_code.unknown_email', 'invite_only')).toBe(true);
    expect(isHarmlessAccountAttempt('signin.refused', 'invite_only')).toBe(false);
  });

  it('one IP typing only unknown addresses / no live code, with no success, is an FYI — not high', async () => {
    await fresh();
    const net = { ip: '203.0.113.61', country: 'DE', asOrg: 'Example Hosting', userAgent: BROWSER };
    for (const email of ['x1@example.com', 'x2@example.com', 'x3@example.com', 'x4@example.com']) {
      await ev('email_code.unknown_email', 2, 1, { ...net, pathClass: 'invite_only', email });
      await ev('email_code.verify_failed', 2, 1, { ...net, pathClass: 'no_live_code', email });
    }
    const flag = (await build()).flags.find((f) => f.rule === 'ip_many_accounts');
    expect(flag).toEqual({ rule: 'ip_many_accounts', severity: 'info', message: '203.0.113.61 (DE, Example Hosting) tried 4 addresses at e-mail sign-in, none with an account or a live code — nothing to guess, nobody got in.' });
    // A code really sent to one of the accounts from there (or a wrong code, or a success) makes it high again.
    await ev('email_code.sent', 2, 1, { ...net, email: 'x5@example.com' });
    expect((await build()).flags.find((f) => f.rule === 'ip_many_accounts')).toMatchObject({ severity: 'high' });
  });

  it("known traffic is counted on its own line and left out of the 401 spike, the IP / failed sign-in flags and the key numbers — a browser on the same networks never is", async () => {
    await fresh();
    // Play's robot: three addresses from one Google IP; CI runners: 401s from Azure, 300 of them.
    for (const email of ['test@example.com', 'a@example.com', 'b@example.com']) {
      await ev('email_code.unknown_email', 2, 2, { ...ROBOT, ip: '66.102.8.20', pathClass: 'invite_only', email });
      await ev('email_code.verify_failed', 2, 4, { ...ROBOT, ip: '66.102.8.20', pathClass: 'no_live_code', email });
    }
    await ev('email_code.rate_limited', 2, 2, { ...ROBOT, ip: '66.102.8.21', pathClass: 'ip_hour' });
    await ev('auth.no_session', 3, 300, { ...CI, ip: '20.42.73.6', pathClass: '/api/notes/:id/audio', path: '/api/notes/n1/audio' });
    await ev('auth.invalid_session', 3, 40, { ...CI, ip: '20.42.73.7', userAgent: 'node', pathClass: '/api/sync/changes', path: '/api/sync/changes' });
    let report = await build();
    expect(report.flags.map((f) => [f.rule, f.severity])).toEqual([['known_traffic', 'info']]);
    expect(report.known_traffic.map((k) => [k.source, k.count, k.ips])).toEqual([['play_prelaunch_robot', 20, 2], ['ci_runner', 340, 2]]);
    expect(report.flags[0].message).toBe("Known traffic, left out of the numbers: Google Play's pre-launch robot ×20 (e-mail sign-in tries), CI test runners ×340 (401s) — our own testing or Google's, not an attacker.");
    const t = Object.fromEntries(report.trends.map((m) => [m.key, m]));
    expect(t.auth_401.now).toBe(0);
    expect(t.failed_sign_ins.now).toBe(0);
    expect(report.probing.totals).toEqual([]);
    expect(report.probing.top_ips).toEqual([]);
    expect(report.accounts.email_code).toEqual([]);
    const text = renderReportText(report);
    expect(text).toContain("- Known traffic: not counted above (network + user agent, shared/security/knownTraffic.ts)\n    Google Play's pre-launch robot 20 (2 IPs, Google LLC · e-mail sign-in tries · last week 0)\n    CI test runners 340 (2 IPs, Microsoft Corporation · 401s · last week 0)");
    expect(text).toContain('nothing refused or probed (known traffic aside)');
    expect(renderReportHtml(report)).toContain('Known traffic, left out of the numbers');

    // The same networks with a browser's user agent — a person on Google Fi, a VPN on Azure — count as before.
    await ev('auth.no_session', 3, 200, { ...CI, ip: '20.42.73.8', userAgent: BROWSER, pathClass: '/api/sync/changes', path: '/api/sync/changes' });
    for (const email of ['p1@example.com', 'p2@example.com', 'p3@example.com']) {
      await ev('email_code.verify_failed', 2, 2, { ...ROBOT, ip: '66.102.8.30', userAgent: BROWSER, pathClass: 'wrong_code', email });
    }
    report = await build();
    expect(report.flags.map((f) => [f.rule, f.severity])).toEqual([['ip_many_accounts', 'high'], ['auth_401_spike', 'medium'], ['known_traffic', 'info']]);
    expect(report.flags.find((f) => f.rule === 'auth_401_spike')?.message).toContain('went from 0 to 200');
    expect(report.trends.find((m) => m.key === 'failed_sign_ins')?.now).toBe(6);
    expect(report.known_traffic.map((k) => k.count)).toEqual([20, 340]);
  });

  it('access requests: unverified addresses typed only by the robot are counted apart; only real ones raise the pending flag', async () => {
    await fresh();
    const req = (id: string, email: string, unverified: 0 | 1) =>
      db.raw.run(`INSERT INTO access_requests (id, email, first_seen_at, last_seen_at, attempts, status, email_unverified) VALUES ('${id}', '${email}', '2026-12-04 08:00:00', '2026-12-04 08:00:00', 1, 'pending', ${unverified})`);
    // Typed by Play's robot only: robot-typed.
    req('r1', 'test@example.com', 1);
    await ev('email_code.unknown_email', 2, 2, { ...ROBOT, ip: '66.102.8.40', pathClass: 'invite_only', email: 'test@example.com' });
    // Typed by the robot AND from an ordinary network: a person may have typed it too — listed.
    req('r2', 'shared@example.com', 1);
    await ev('email_code.unknown_email', 2, 1, { ...ROBOT, ip: '66.102.8.40', pathClass: 'invite_only', email: 'shared@example.com' });
    await ev('email_code.unknown_email', 2, 1, { ip: '198.51.100.70', country: 'GB', asOrg: 'Example Broadband', userAgent: BROWSER, pathClass: 'invite_only', email: 'shared@example.com' });
    // Unverified, typed from an ordinary network: listed.
    req('r3', 'typed@example.com', 1);
    // A Google sign-in refusal (verified by Google): listed, whatever the robot did.
    req('r4', 'verified@example.com', 0);
    // The generated bot shape: counted apart as before.
    req('r5', 'jordanlee.24680@gmail.com', 0);
    const report = await build();
    expect(report.accounts.access_requests.map((a) => a.email).sort()).toEqual(['shared@example.com', 'typed@example.com', 'verified@example.com']);
    expect(report.accounts).toMatchObject({ access_requests_robot_typed: 1, access_requests_likely_bots: 1 });
    expect(report.trends.find((m) => m.key === 'access_requests')?.now).toBe(3);
    expect(report.flags.find((f) => f.rule === 'access_requests')?.message).toMatch(/^3 pending access request\(s\)/);
    expect(report.flags.find((f) => f.rule === 'access_requests')?.message).not.toContain('test@example.com');
    expect(renderReportText(report)).toContain("- Likely bots: 1 generated name.12345@gmail.com sign-up (not pinged, listed apart on the admin page) · 1 unverified address typed only by known traffic (Play's pre-launch robot)");
  });

  it('no security-log data last week: "no data last week", never "new" or a spike', async () => {
    db = await createSqliteD1();
    // The log starts this week (4 Dec): a 401 burst, a scanner, a CSP block — all would be "up from 0".
    await ev('http.request', 3, 500, { pathClass: '2xx' });
    await ev('auth.invalid_session', 3, 80, { ip: '198.51.100.80', country: 'US', asOrg: 'Example Cloud', userAgent: BROWSER, pathClass: '/api/sync/changes', path: '/api/sync/changes' });
    await ev('probe.not_found', 2, 150, { ip: '203.0.113.90', country: 'NL', asOrg: 'Example Hosting BV', pathClass: 'wordpress', path: '/wp-login.php' });
    await ev('csp.violation', 2, 2, { ip: '192.0.2.10', pathClass: 'script-src-elem https://evil.example', path: '/study' });
    await ev('csp.violation', 2, 1, { ip: '192.0.2.11', pathClass: 'script-src-elem https://evil.example', path: '/study' });
    // An app number with last week's data still compares as before.
    db.raw.run("INSERT INTO users (id, email, name, role) VALUES ('stu-9', 'learner@x.test', 'Learner', 'student')");
    db.raw.run("INSERT INTO crash_reports (id, user_id, client, source, created_at) VALUES ('c9', 'stu-9', 'lab', 'uncaught', '2026-11-25 20:00:00')");
    const report = await build();
    expect(report.baseline).toEqual({ security_log_since: '2026-12-04', prev_has_security_log: false });
    expect(report.flags.map((f) => [f.rule, f.severity])).toEqual([['csp_new_origin', 'info']]);
    expect(report.flags[0].message).toContain('no log data last week');
    const t = Object.fromEntries(report.trends.map((m) => [m.key, m]));
    expect(['requests', 'errors_5xx', 'auth_401', 'sign_ins', 'failed_sign_ins', 'csp', 'scanner_hits'].every((k) => t[k].no_baseline)).toBe(true);
    expect(['active_users', 'failed_jobs', 'crashes', 'ai_cost', 'access_requests'].some((k) => t[k].no_baseline)).toBe(false);
    expect(report.probing.top_ips.every((i) => !i.is_new)).toBe(true);
    expect(report.probing.top_networks.every((n) => !n.is_new)).toBe(true);
    expect(trendDelta(80, 0, 'lower', true)).toEqual({ arrow: '', text: 'no data last week', tone: 'neutral' });
    expect(trendDelta(0, 0, 'lower', true)).toEqual({ arrow: '', text: '–', tone: 'neutral' });
    const text = renderReportText(report);
    expect(text).toContain('("no data last week": the security log started on 4 Dec, so its numbers have nothing to compare with)');
    expect(text).toContain('- 401s: 80 (no data last week)   ');
    expect(text).toContain('- Crashes: 0 (last week 1) ▼ 100% (better)');
    expect(text).toContain('auth.invalid_session 80 (no data last week)');
    expect(text).not.toMatch(/401s[^\n]*new/);
    const html = renderReportHtml(report);
    expect(html).toMatch(/>401s<\/td><td[^>]*>80<\/td><td[^>]*>–<\/td><td[^>]*><span[^>]*>no data<br>last week<\/span>/);
    expect(html).not.toContain('>NEW<');
  });
});

describe('counting what is really wrong: crashes, server-error causes, CSP, sentence jobs, audio lessons', () => {
  const build = () => buildSecurityReport(env(), { toDay: '2026-12-06', days: 7 }, { tts: async () => [], now: NOW });
  /** A fresh database with one health counter last week (so the window before has security-log data) and one learner. */
  async function fresh() {
    db = await createSqliteD1();
    await ev('http.request', 10, 100, { pathClass: '2xx' });
    db.raw.run("INSERT INTO users (id, email, name, role) VALUES ('stu-1', 'learner@x.test', 'Learner', 'student')");
  }

  it('crashes: only uncaught exceptions, freezes and crash / native crash / ANR exit records; system kills counted apart', async () => {
    expect(crashKind('uncaught', null)).toBe('crash');
    expect(crashKind('freeze', null)).toBe('crash');
    for (const r of ['crash', 'crash_native', 'anr', 'ANR', 'initialization_failure', 'excessive_resource_usage']) expect(crashKind('exit_info', r), r).toBe('crash');
    for (const r of ['low_memory', 'signaled', 'other', 'freezer']) expect(crashKind('exit_info', r), r).toBe('system_kill');
    expect(crashKind('last_crash_screen', null)).toBe('other'); // a crash the person sent on again
    expect(crashKind('exit_info', 'reason_42')).toBe('other');
    await fresh();
    db.raw.run(`INSERT INTO crash_reports (id, user_id, client, source, reason, created_at) VALUES
      ('a', 'stu-1', 'lab', 'exit_info', 'crash_native', '2026-12-02 10:00:00'),
      ('b', 'stu-1', 'lab', 'exit_info', 'low_memory', '2026-12-02 11:00:00'),
      ('c', 'stu-1', 'lab', 'exit_info', 'low_memory', '2026-12-03 11:00:00'),
      ('d', 'stu-1', 'lab', 'exit_info', 'signaled', '2026-12-03 12:00:00'),
      ('e', 'stu-1', 'lab', 'last_crash_screen', NULL, '2026-12-03 13:00:00')`);
    let report = await build();
    expect(report.trends.find((m) => m.key === 'crashes')).toMatchObject({ now: 1, daily: [0, 0, 1, 0, 0, 0, 0] });
    expect(report.health.crashes).toEqual([{ client: 'lab', count: 1 }]);
    expect(report.health.system_kills).toEqual([{ reason: 'low_memory', count: 2 }, { reason: 'signaled', count: 1 }]);
    expect(report.flags.map((f) => [f.rule, f.severity])).toEqual([['crashes', 'info'], ['system_kills', 'info']]);
    expect(report.flags[0].message).toMatch(/^1 crash/);
    expect(renderReportText(report)).toContain('- Crashes & errors: lab 1 · 0 errors shown to people · 3 system kills (not crashes: low_memory 2, signaled 1)');
    // Only system kills: no crash flag, no crash in the key number.
    db.raw.run("DELETE FROM crash_reports WHERE id = 'a'");
    report = await build();
    expect(report.trends.find((m) => m.key === 'crashes')?.now).toBe(0);
    expect(report.flags.map((f) => f.rule)).toEqual(['system_kills']);
    expect(renderReportText(report)).toContain('- Crashes & errors: no crashes · 0 errors shown to people · 3 system kills');
  });

  it('the person closing a frozen Lab app is counted apart: never a crash, its own FYI line', async () => {
    expect(crashKind('exit_info', 'user_closed_frozen')).toBe('user_close');
    expect(crashKind('exit_info', 'user_closed')).toBe('user_close');
    expect(crashKind('freeze', null)).toBe('crash'); // the freeze itself (main blocked / UI held) still is one
    await fresh();
    db.raw.run(`INSERT INTO crash_reports (id, user_id, client, source, reason, created_at) VALUES
      ('f', 'stu-1', 'lab', 'freeze', NULL, '2026-12-02 10:00:00'),
      ('g', 'stu-1', 'lab', 'exit_info', 'user_closed_frozen', '2026-12-02 10:01:00'),
      ('h', 'stu-1', 'lab', 'exit_info', 'user_closed_frozen', '2026-12-04 10:01:00'),
      ('i', 'stu-1', 'lab', 'exit_info', 'user_closed', '2026-12-05 10:01:00')`);
    const report = await build();
    expect(report.health.crashes).toEqual([{ client: 'lab', count: 1 }]);
    expect(report.trends.find((m) => m.key === 'crashes')?.now).toBe(1);
    expect(report.health.user_closes).toEqual([{ reason: 'user_closed_frozen', count: 2 }, { reason: 'user_closed', count: 1 }]);
    expect(report.flags.map((f) => f.rule)).toEqual(['crashes', 'user_closes']);
    expect(report.flags[1].message).toMatch(/^3 time\(s\) the Lab app was closed by the person while frozen/);
    expect(renderReportText(report)).toContain('closed by the person 3× while frozen / right after leaving (not crashes: user_closed_frozen 2, user_closed 1)');
  });

  it('server errors: each top route shows the error class it threw', async () => {
    await fresh();
    await ev('http.request', 3, 300, { pathClass: '2xx' });
    await ev('http.request', 3, 9, { pathClass: '5xx' });
    await ev('http.5xx', 4, 3, { pathClass: 'GET /api/sentences/changes', detail: { error: 'Error: D1_ERROR: string or blob too big' } });
    await ev('http.5xx', 3, 4, { pathClass: 'GET /api/sentences/changes', detail: { error: 'Error: Worker exceeded memory limit' } });
    await ev('http.5xx', 3, 2, { pathClass: 'POST /api/messages/:id/words' });
    const report = await build();
    expect(report.health.top_5xx_routes).toEqual([
      { route: 'GET /api/sentences/changes', count: 7, error: 'Error: Worker exceeded memory limit' }, // the latest
      { route: 'POST /api/messages/:id/words', count: 2, error: null },
    ]);
    expect(renderReportText(report)).toContain('    GET /api/sentences/changes 7 (Error: Worker exceeded memory limit)\n    POST /api/messages/:id/words 2\n');
  });

  it('CSP: eruda is harmless; a blocked host from one browser is an FYI, from two people a flag; hosts shown without a scheme', async () => {
    expect(isKnownBenignCsp('script-src eval via eruda')).toBe(true);
    expect(isKnownBenignCsp('script-src inline via main')).toBe(false);
    expect(cspDisplay('font-src https://at.example-cdn.test')).toBe('font-src at.example-cdn.test');
    expect(cspDisplay('script-src-elem https://evil.example/x.js')).toBe('script-src-elem evil.example/x.js');
    expect(cspDisplay('img-src data')).toBe('img-src data');
    await fresh();
    await ev('csp.violation', 2, 9, { ip: '192.0.2.10', pathClass: 'script-src eval via eruda', path: '/study' });
    // One browser with two extension hosts.
    await ev('csp.violation', 2, 5, { ip: '198.51.100.5', pathClass: 'font-src https://at.example-cdn.test', path: '/chats' });
    await ev('csp.violation', 2, 5, { ip: '198.51.100.5', pathClass: 'font-src https://cdn.example-ext.test', path: '/chats' });
    let report = await build();
    expect(report.trends.find((m) => m.key === 'csp')?.now).toBe(10); // eruda left out
    expect(report.flags).toEqual([{ rule: 'csp_one_browser', severity: 'info', message: 'CSP blocked 2 host(s) for one browser only (at.example-cdn.test, cdn.example-ext.test) — usually a browser extension; flagged once a second person or IP hits it.' }]);
    // A second IP hits one of them, and a keyword block of our own bundle: both flagged.
    await ev('csp.violation', 3, 1, { ip: '203.0.113.5', pathClass: 'font-src https://at.example-cdn.test', path: '/' });
    await ev('csp.violation', 3, 1, { ip: '198.51.100.5', pathClass: 'script-src inline via main', path: '/' });
    report = await build();
    expect(report.flags.map((f) => [f.rule, f.severity, f.message.split(' — ')[0]])).toEqual([
      ['csp_new_origin', 'medium', 'CSP blocked something new: font-src at.example-cdn.test (6×)'],
      ['csp_new_origin', 'medium', 'CSP blocked something new: script-src inline via main (1×)'],
      ['csp_one_browser', 'info', 'CSP blocked 1 host(s) for one browser only (cdn.example-ext.test)'],
    ]);
    const html = renderReportHtml(report);
    expect(html).not.toContain('https://at.example-cdn.test');
  });

  it('sentence-set jobs: failed only after 3 tries, top-ups apart, the error texts listed without learner content', async () => {
    await fresh();
    db.raw.run("INSERT INTO decks (id, user_id, name) VALUES ('d1', 'stu-1', 'HSK 3')");
    const notes = ['n1', 'n2', 'n3', 'n4', 'n5'];
    db.raw.run(`INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ${notes.map((n) => `('${n}', 'd1', '银行', 'yínháng', 'bank')`).join(', ')}`);
    // n4 already has a set: its failure is a top-up.
    db.raw.run("INSERT INTO note_sentences (id, note_id, position, hanzi, pinyin, translation, is_card) VALUES ('s4', 'n4', 0, '我去银行。', 'Wǒ qù yínháng.', 'I go to the bank.', 0)");
    const job = (note: string, attempts: number, error: string) =>
      db.raw.run(`INSERT INTO note_sentence_jobs (note_id, status, attempts, error, created_at, updated_at) VALUES ('${note}', 'error', ${attempts}, '${error.replace(/'/g, "''")}', '2026-12-03 10:00:00', '2026-12-03 10:00:00')`);
    job('n1', 1, 'Reply was cut off at 4000 tokens'); // will retry by itself
    job('n2', 3, 'Reply was cut off at 4000 tokens');
    job('n3', 4, 'Sentence 2 does not contain "银行": 我去了。');
    job('n4', 3, 'Reply was cut off at 4000 tokens');
    db.raw.run("INSERT INTO note_sentence_jobs (note_id, status, attempts, created_at, updated_at) VALUES ('n5', 'done', 5, '2026-12-03 10:00:00', '2026-12-03 10:00:00')");
    const report = await build();
    expect(report.health.job_failures).toEqual([{ job: 'sentence sets', failed: 2 }, { job: 'sentence top-ups', failed: 1 }]);
    expect(report.trends.find((m) => m.key === 'failed_jobs')?.now).toBe(3);
    expect(report.health.sentence_job_errors).toEqual([
      { error: 'Reply was cut off at # tokens', count: 2 },
      { error: 'Sentence # does not contain <q>: …', count: 1 },
    ]);
    const text = renderReportText(report);
    expect(text).toContain('- Sentence errors: why sentence-set jobs gave up (3 tries)\n    Reply was cut off at # tokens 2\n    Sentence # does not contain <q>: … 1');
    expect(text).not.toContain('银行');
    expect(cleanErrorText('Bad "我去银行" for note 1b2c3d4e-0000-4000-8000-000000000000 at https://x.test/a')).toBe('Bad <q> for note <id> at <url>');
  });

  it('audio lessons: a failure that a later ready lesson from the same source replaced is not counted', async () => {
    await fresh();
    const lesson = (id: string, status: string, created: string, input: string | null, format: string | null = 'dialogue') =>
      db.raw.run(`INSERT INTO audio_lessons (id, user_id, title, status, format, input_json, created_at, updated_at) VALUES ('${id}', 'stu-1', 'Lesson', '${status}', ${format ? `'${format}'` : 'NULL'}, ${input ? `'${input}'` : 'NULL'}, '${created}', '${created}')`);
    const recap = (call: string) => JSON.stringify({ source: { call_id: call, label: 'Recap of the 1 Dec lesson' } });
    lesson('f1', 'failed', '2026-12-02 10:00:00', recap('call-1')); // replaced by r1 (same call)
    lesson('r1', 'ready', '2026-12-02 11:00:00', recap('call-1'));
    lesson('f2', 'failed', '2026-12-02 10:00:00', JSON.stringify({ description: 'ordering coffee' })); // replaced by the same request
    lesson('r2', 'ready', '2026-12-03 09:00:00', JSON.stringify({ description: 'ordering coffee' }));
    lesson('f3', 'failed', '2026-12-03 10:00:00', recap('call-2')); // a ready lesson of ANOTHER call does not replace it
    lesson('r3', 'ready', '2026-12-03 11:00:00', recap('call-3'));
    lesson('r4', 'ready', '2026-12-01 09:00:00', JSON.stringify({ description: 'at the bank' })); // ready BEFORE: does not replace
    lesson('f4', 'failed', '2026-12-04 10:00:00', JSON.stringify({ description: 'at the bank' }));
    const report = await build();
    expect(report.health.job_failures).toEqual([{ job: 'audio lessons', failed: 2 }]);
    expect(report.trends.find((m) => m.key === 'failed_jobs')?.daily).toEqual([0, 0, 0, 1, 1, 0, 0]);
  });
});

describe('the Monday cron', () => {
  it('adds no cron trigger: the existing hourly one runs it on Monday in the 07 UTC hour', () => {
    const toml = fs.readFileSync(path.resolve(__dirname, '../../../../wrangler.toml'), 'utf8');
    const crons = JSON.parse(/crons\s*=\s*(\[[^\]]*\])/.exec(toml)![1]) as string[];
    expect(crons).toEqual(['17 3 * * *', '0 23 * * *', '0 0 * * *', '37 * * * *']);
    expect(crons).toContain(SECURITY_REPORT_CRON);
    expect(securityReportDue('37 * * * *', Date.parse('2026-12-07T07:37:00Z'))).toBe(true);
    expect(securityReportDue('37 * * * *', Date.parse('2026-12-07T08:37:00Z'))).toBe(false);
    expect(securityReportDue('37 * * * *', Date.parse('2026-12-08T07:37:00Z'))).toBe(false);
    expect(securityReportDue('17 3 * * *', Date.parse('2026-12-07T07:37:00Z'))).toBe(false);
  });

  it('e-mails the last 7 full days to ADMIN_EMAIL, and never in test mode', async () => {
    const send = vi.fn(async () => true);
    const tts = async () => PAUSED;
    expect(await runWeeklySecurityReport(env({ E2E_TEST_MODE: 'true', ADMIN_EMAIL: 'admin@x.test', SENDGRID_API_KEY: 'k' } as Partial<Env>), NOW, { send, tts }))
      .toMatchObject({ sent: false, reason: 'test_mode' });
    expect(await runWeeklySecurityReport(env({ ADMIN_EMAIL: 'admin@x.test' } as Partial<Env>), NOW, { send, tts })).toMatchObject({ sent: false, reason: 'no_sendgrid' });
    expect(send).not.toHaveBeenCalled();
    const res = await runWeeklySecurityReport(env({ ADMIN_EMAIL: 'admin@x.test', SENDGRID_API_KEY: 'k' } as Partial<Env>), NOW, { send, tts });
    expect(res).toMatchObject({ sent: true, flags: 17 });
    const [key, params] = send.mock.calls[0] as unknown as [string, { to: string; subject: string; textContent: string; htmlContent: string; kind: string }];
    expect(key).toBe('k');
    expect(params).toMatchObject({ to: 'admin@x.test', kind: 'security_report', subject: 'Health & security: 11 things to look at (30 Nov – 6 Dec)' });
    expect(params.textContent).toContain('30 Nov – 6 Dec 2026');
    expect(params.htmlContent).toContain('Key numbers');
    // A retried / duplicate run of the same week sends nothing.
    expect(await runWeeklySecurityReport(env({ ADMIN_EMAIL: 'admin@x.test', SENDGRID_API_KEY: 'k' } as Partial<Env>), NOW + 60_000, { send, tts })).toMatchObject({ sent: false, reason: 'already_sent' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('a failed send gives the week back (a retried hour may try again)', async () => {
    const tts = async () => PAUSED;
    const fail = vi.fn(async () => false);
    expect(await runWeeklySecurityReport(env({ ADMIN_EMAIL: 'admin@x.test', SENDGRID_API_KEY: 'k' } as Partial<Env>), NOW, { send: fail, tts })).toMatchObject({ sent: false, reason: 'send_failed' });
    const ok = vi.fn(async () => true);
    expect(await runWeeklySecurityReport(env({ ADMIN_EMAIL: 'admin@x.test', SENDGRID_API_KEY: 'k' } as Partial<Env>), NOW, { send: ok, tts })).toMatchObject({ sent: true });
  });

  it('scheduled(): the hourly run on Monday 07:37 UTC runs the report; other hours / days do not', async () => {
    const worker = (await import('../../../index')).default;
    const run = async (at: number) => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const waits: Promise<unknown>[] = [];
      const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p.catch(() => {})), passThroughOnException: () => {} } as unknown as ExecutionContext;
      await worker.scheduled({ cron: SECURITY_REPORT_CRON, scheduledTime: at } as ScheduledEvent, env({ E2E_TEST_MODE: 'true' } as Partial<Env>), ctx);
      await Promise.all(waits);
      const lines = log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('"job":"security_report"')).map((l) => JSON.parse(l));
      log.mockRestore();
      err.mockRestore();
      warn.mockRestore();
      return lines;
    };
    expect(await run(Date.parse('2026-12-07T07:37:00Z'))).toEqual([expect.objectContaining({ job: 'security_report', sent: false, reason: 'test_mode' })]);
    expect(await run(Date.parse('2026-12-07T08:37:00Z'))).toEqual([]);
    expect(await run(Date.parse('2026-12-08T07:37:00Z'))).toEqual([]);
  }, 180_000);
});

describe('the e-mail\'s pure helpers', () => {
  it('trendDelta: arrow, short text and red / green by which way is good', () => {
    expect(trendDelta(60, 10, 'lower')).toEqual({ arrow: '▲', text: '500%', tone: 'bad' });
    expect(trendDelta(5, 10, 'lower')).toEqual({ arrow: '▼', text: '50%', tone: 'good' });
    expect(trendDelta(12, 10, 'higher')).toEqual({ arrow: '▲', text: '20%', tone: 'good' });
    expect(trendDelta(8, 10, 'higher')).toEqual({ arrow: '▼', text: '20%', tone: 'bad' });
    expect(trendDelta(1400, 1000, 'neutral')).toEqual({ arrow: '▲', text: '40%', tone: 'neutral' });
    // Zero last week: "new", never Infinity %.
    expect(trendDelta(3, 0, 'lower')).toEqual({ arrow: '▲', text: 'new', tone: 'bad' });
    expect(trendDelta(0, 4, 'lower')).toEqual({ arrow: '▼', text: '100%', tone: 'good' });
    // Both zero / unchanged.
    expect(trendDelta(0, 0, 'lower')).toEqual({ arrow: '', text: '–', tone: 'neutral' });
    expect(trendDelta(7, 7, 'lower')).toEqual({ arrow: '', text: 'same', tone: 'neutral' });
    // Very large and very small changes stay short.
    expect(trendDelta(5_000_000, 10, 'lower').text).toBe('>999%');
    expect(trendDelta(100_001, 100_000, 'lower').text).toBe('<1%');
    // Not a number counts as zero.
    expect(trendDelta(Number.NaN, 0, 'lower')).toEqual({ arrow: '', text: '–', tone: 'neutral' });
  });

  it('barHeights: one scale, tallest = max, small values still visible, all-zero stays flat', () => {
    expect(barHeights([0, 5, 10], 20)).toEqual([0, 10, 20]);
    expect(barHeights([0, 0, 0], 20)).toEqual([0, 0, 0]);
    expect(barHeights([], 20)).toEqual([]);
    // A huge day does not hide a tiny one (min 2px), and the scale holds for very large numbers.
    expect(barHeights([1, 1_000_000_000], 22)).toEqual([2, 22]);
    expect(barHeights([250_000, 500_000, 1_000_000], 20)).toEqual([5, 10, 20]);
    expect(barHeights([-3, Number.NaN, Infinity, 4], 10)).toEqual([0, 0, 0, 10]);
  });

  it('sparkText and the number formats', () => {
    expect(sparkText([0, 1, 4, 8])).toBe('·▁▄█');
    expect(sparkText([0, 0])).toBe('··');
    expect(formatCount(1298)).toBe('1,298');
    expect(formatCount(12_345)).toBe('12.3k');
    expect(formatCount(4_500_000)).toBe('4.5M');
    expect(formatCount(2_000_000_000)).toBe('2B');
    expect(formatValue(10.149, 'usd')).toBe('$10.15');
    expect(formatValue(12_500, 'usd')).toBe('$12.5k');
  });

  it('every flag rule has somewhere to look, and the headline counts only what needs action', async () => {
    const report = await buildSecurityReport(env(), { toDay: '2026-12-06', days: 7 }, { tts: async () => PAUSED, now: NOW });
    for (const f of report.flags) expect(FLAG_WHERE[f.rule], f.rule).toBeDefined();
    expect(splitFlag('a — b — c')).toEqual({ head: 'a', why: 'b — c' });
    expect(reportStatus(report)).toEqual({ level: 'high', title: '11 things need attention', detail: '4 high · 7 medium · 6 FYI' });
    expect(reportStatus({ ...report, flags: report.flags.filter((f) => f.severity === 'info') })).toEqual({ level: 'quiet', title: 'All quiet', detail: 'Nothing needs action this week · 6 FYI' });
    expect(reportStatus({ ...report, flags: report.flags.filter((f) => f.rule === 'cost_guard') })).toMatchObject({ level: 'medium', title: '1 thing needs attention' });
  });
});
