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
import { buildSecurityReport, isKnownBenignCsp, renderReportHtml, renderReportText, reportSubject, runWeeklySecurityReport, securityReportDue, SECURITY_REPORT_CRON, type TtsProviderLine } from '../report';
import { buildSecurityRow, writeSecurityRow, type SecurityKind } from '@shared/security/log';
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

async function ev(kind: SecurityKind, daysAgo: number, count: number, o: { ip?: string; country?: string; asOrg?: string; path?: string; pathClass?: string; email?: string; userId?: string; status?: number } = {}) {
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
  run("INSERT INTO crash_reports (id, user_id, client, source, created_at) VALUES ('c1', 'stu-1', 'lab', 'crash', '2026-12-03 20:00:00'), ('c2', 'stu-1', 'lab', 'anr', '2026-12-04 20:00:00')");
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
  await ev('http.5xx', 3, 12, { pathClass: 'POST /api/readers/generate' });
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
  await ev('csp.violation', 2, 1, { ip: '192.0.2.10', pathClass: 'img-src data', path: '/study' });
  await ev('csp.violation', 9, 1, { ip: '192.0.2.10', pathClass: 'img-src data', path: '/study' });
  // Cloudflare Web Analytics' beacon, injected by Pages: known and harmless, never "new" (KNOWN_BENIGN_CSP_HOSTS).
  await ev('csp.violation', 2, 4, { ip: '192.0.2.10', pathClass: 'script-src-elem https://static.cloudflareinsights.com', path: '/' });
  await ev('log.overflow', 2, 37, { pathClass: 'probe.not_found' });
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
    expect(report.health.top_5xx_routes[0]).toEqual({ route: 'POST /api/readers/generate', count: 12 });
    expect(report.health.job_failures).toEqual([{ job: 'audio lessons', failed: 1 }]);
    expect(report.health.ai).toMatchObject({ spend_usd: 10.15, prev_spend_usd: 3, calls: 3, daily_cap_usd: 10, max_user_day: { who: 'student@x.test', day: '2026-12-03', usd: 8.5 } });
    expect(report.accounts.new_accounts.map((u) => u.email)).toEqual(['student@x.test']);
    expect(report.accounts.sign_ins).toEqual([{ method: 'google:web', count: 6, users: 2 }, { method: 'google:lab', count: 3, users: 1 }]);
    expect(report.accounts.access_requests).toEqual([{ email: 'stranger@example.com', attempts: 2, status: 'pending', country: 'BR', last_seen_at: '2026-12-04 09:00:00' }]);
    expect(report.accounts.access_requests_likely_bots).toBe(2);
    expect(report.accounts).toMatchObject({ invites_created: 2, invites_used: 1 });
    expect(report.probing.top_ips[0]).toMatchObject({ ip: '203.0.113.7', count: 165, country: 'NL', is_new: true, paths: ['/wp-login.php', '/.env'] });
    expect(report.probing.top_ips.find((i) => i.ip === '198.51.100.23')).toMatchObject({ count: 72, is_new: false, kinds: ['auth.invalid_session', 'invite.invalid'] });
    expect(renderReportText(report)).toMatchSnapshot();
  });

  it('flags each anomaly with a plain one-line reason', async () => {
    const report = await buildSecurityReport(env(), { toDay: '2026-12-06', days: 7 }, { tts: async () => PAUSED, now: NOW });
    const rules = report.flags.map((f) => f.rule);
    expect(rules).toEqual([
      'email_code_failures', 'ip_many_accounts', 'admin_attempts', 'invite_guessing',
      'auth_401_spike', 'error_rate', 'tts_paused', 'cost_guard', 'ai_near_cap', 'csp_new_origin', 'log_overflow',
      'scanner_spike', 'access_requests', 'crashes', 'job_failures',
    ]);
    const msg = (rule: string) => report.flags.find((f) => f.rule === rule)!.message;
    expect(msg('email_code_failures')).toContain('victim@example.com: 6 wrong sign-in codes');
    expect(msg('ip_many_accounts')).toContain('203.0.113.50 (VN, Example Datacenter)');
    expect(msg('admin_attempts')).toContain('student@x.test ×3');
    expect(msg('csp_new_origin')).toContain('https://evil.example');
    expect(msg('csp_new_origin')).not.toContain('img-src data');
    expect(report.flags.filter((f) => f.rule === 'csp_new_origin').map((f) => f.message).join(' ')).not.toContain('cloudflareinsights');
    expect(msg('auth_401_spike')).toContain('went from 10 to 60');
    expect(msg('access_requests')).toBe('1 pending access request(s) (stranger@example.com) — approve or dismiss with admin_list_access_requests.');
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
    expect(renderReportText(report)).toContain('- Nothing unusual.');
  });

  it('renders HTML with everything escaped', async () => {
    await ev('probe.not_found', 2, 1, { ip: '<script>alert(1)</script>', pathClass: 'other', path: '/<img src=x>' });
    const report = await buildSecurityReport(env(), { toDay: '2026-12-06', days: 7 }, { tts: async () => PAUSED, now: NOW });
    const html = renderReportHtml(report);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<strong style="color:#b42318">high</strong>');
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
    expect(res).toMatchObject({ sent: true, flags: 15 });
    const [key, params] = send.mock.calls[0] as unknown as [string, { to: string; subject: string; textContent: string; htmlContent: string; kind: string }];
    expect(key).toBe('k');
    expect(params).toMatchObject({ to: 'admin@x.test', kind: 'security_report', subject: 'Health & security: 11 things to look at (30 Nov – 6 Dec)' });
    expect(params.textContent).toContain('2026-11-30 to 2026-12-06');
    expect(params.htmlContent).toContain('<h3');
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
