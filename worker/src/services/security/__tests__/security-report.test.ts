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
import { buildSecurityReport, isKnownBenignCsp, renderReportHtml, renderReportText, reportSubject, runWeeklySecurityReport, securityReportDue, SECURITY_REPORT_CRON, KEY_METRICS, type TtsProviderLine } from '../report';
import { FLAG_WHERE, barHeights, formatCount, formatValue, reportStatus, sparkText, splitFlag, trendDelta } from '../report-render';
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
    // The key numbers: this week, last week and a value per day of each (30 Nov … 6 Dec; 23 … 29 Nov).
    const t = Object.fromEntries(report.trends.map((m) => [m.key, m]));
    expect(report.trends.map((m) => m.key)).toEqual(KEY_METRICS.map((m) => m.key));
    expect(t.requests).toMatchObject({ now: 1298, prev: 902, daily: [0, 0, 0, 0, 1298, 0, 0], prev_daily: [0, 0, 0, 0, 902, 0, 0] });
    expect(t.errors_5xx).toMatchObject({ now: 18, prev: 2, better: 'lower' });
    expect(t.auth_401).toMatchObject({ now: 60, prev: 10, daily: [0, 0, 0, 0, 0, 0, 60], prev_daily: [0, 0, 0, 0, 0, 10, 0] });
    expect(t.failed_sign_ins).toMatchObject({ now: 9, prev: 0 }); // 2 refused + 6 wrong codes + 1 MCP
    expect(t.sign_ins).toMatchObject({ now: 9, prev: 0 });
    expect(t.csp).toMatchObject({ now: 4, prev: 1 }); // the Cloudflare beacon's 4 are left out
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
    expect(text).toContain('STATUS: 11 things need attention (4 high · 7 medium · 4 FYI)');
    expect(text).toContain('1. [high] victim@example.com: 6 wrong sign-in codes\n   Why: someone may be guessing codes for this account.\n   Look: MCP security_events { kind: "email_code." }');
    expect(text).toContain('- 401s: 60 (last week 10) ▲ 500% (worse)   ·····▁· | ······█');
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
    expect(reportStatus(report)).toEqual({ level: 'high', title: '11 things need attention', detail: '4 high · 7 medium · 4 FYI' });
    expect(reportStatus({ ...report, flags: report.flags.filter((f) => f.severity === 'info') })).toEqual({ level: 'quiet', title: 'All quiet', detail: 'Nothing needs action this week · 4 FYI' });
    expect(reportStatus({ ...report, flags: report.flags.filter((f) => f.rule === 'cost_guard') })).toMatchObject({ level: 'medium', title: '1 thing needs attention' });
  });
});
