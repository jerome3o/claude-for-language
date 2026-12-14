/**
 * Sign in with an e-mail code (routes/auth-email.ts, services/email-login, docs/AUTH.md). Real SQLite.
 * Every rule: the neutral answer (admitted or not), the gate (existing account, e-mail-bound invite,
 * pending invitation, ADMIN_EMAIL, an invite token — claimed atomically), the code (CSPRNG, HMAC only,
 * 10 minutes, single use, 5 tries, a new start kills the old one, bound to the challenge), the limits
 * (per address, per IP, failures, global), the cost guard, and the hand-off to the SAME /api/auth/exchange.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The security log (services/security/log.ts): what this feature records, captured.
const recordedSecurityEvents = vi.hoisted(() => [] as SecurityEventInput[]);
vi.mock('../../services/security/log', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/security/log')>();
  return { ...actual, recordSecurityEvent: (_env: unknown, _ctx: unknown, event: SecurityEventInput) => { recordedSecurityEvents.push(event); } };
});
import { Hono } from 'hono';
import authEmail from '../auth-email';
import authSession from '../auth-session';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import { authChallengeFor } from '../../services/auth';
import { e2eOutboxClear, e2eOutboxTake } from '../../services/email-login/outbox';
import type { SecurityEventInput } from '../../services/security/log';
import { ipRateKey } from '../../services/email-login/ip';
import {
  EMAIL_LOGIN_LIMITS,
  generateLoginCode,
  hashLoginCode,
  safeEqualHex,
} from '../../services/email-login';
import { costGroupFor, resetCostGuard } from '../../middleware/cost-guard';
import { EMAIL_START_NEUTRAL_MESSAGE } from '@shared/auth/emailSignIn';
import type { Env } from '../../types';

/** Every answer these routes give, loosely. */
type J = { ok?: boolean; message?: string; code: string; path: string; reason: string; error: string; session_token: string };

const VERIFIER = 'v'.repeat(43);
const OTHER_VERIFIER = 'w'.repeat(43);
let CHALLENGE = '';
let OTHER_CHALLENGE = '';

let db: SqliteD1;
let env: Env;
let fetchCalls: Array<{ url: string; body: string }>;

function exec(sql: string, ...params: unknown[]) {
  const stmt = db.raw.prepare(sql);
  stmt.run(params as never);
  stmt.free();
}

function makeApp() {
  const a = new Hono<{ Bindings: Env }>();
  a.route('/api', authEmail);
  a.route('/api', authSession);
  return a;
}

function post(path: string, body: unknown, opts: { ip?: string; e?: Env } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.ip) headers['CF-Connecting-IP'] = opts.ip;
  return makeApp().request(path, { method: 'POST', headers, body: JSON.stringify(body) }, opts.e ?? env);
}

const start = (email: string, extra: Record<string, unknown> = {}, ip?: string) =>
  post('/api/auth/email/start', { email, challenge: CHALLENGE, ...extra }, { ip });
const verify = (email: string, code: string, extra: Record<string, unknown> = {}, ip?: string) =>
  post('/api/auth/email/verify', { email, code, challenge: CHALLENGE, ...extra }, { ip });

function sentCode(email: string): string {
  const sent = e2eOutboxTake(email);
  if (!sent) throw new Error(`no code sent to ${email}`);
  return sent.code;
}

function wrong(code: string): string {
  return code === '000000' ? '000001' : '000000';
}

function codeRows() {
  return db.rows<{ email: string; code_hash: string; attempts: number; challenge: string; invite_id: string | null }>('SELECT * FROM email_login_codes');
}

beforeEach(async () => {
  CHALLENGE = await authChallengeFor(VERIFIER);
  OTHER_CHALLENGE = await authChallengeFor(OTHER_VERIFIER);
  resetCostGuard();
  e2eOutboxClear();
  recordedSecurityEvents.splice(0);
  db = await createSqliteD1();
  exec("INSERT INTO users (id, email, name, role, google_id) VALUES ('u-mei', 'Mei@Example.com', 'Mei', 'student', 'g-mei')");
  exec("INSERT INTO users (id, email, name, role, can_invite) VALUES ('tutor', 'tutor@example.com', 'Tutor', 'tutor', 1)");
  env = { DB: db, E2E_TEST_MODE: 'true', SESSION_SECRET: 'test-secret', ADMIN_EMAIL: 'boss@example.com' } as unknown as Env;
  fetchCalls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    fetchCalls.push({ url: String(url), body: String(init?.body ?? '') });
    return new Response('{}', { status: 202 });
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('start: the same neutral answer, admitted or not', () => {
  it('an existing account gets a code; an unknown address gets nothing — and both answers are identical', async () => {
    const admitted = await start('  MEI@example.com ');
    const unknown = await start('stranger@example.com');
    expect(admitted.status).toBe(200);
    expect(unknown.status).toBe(200);
    const a = await admitted.json<J>();
    const u = await unknown.json<J>();
    expect(a).toEqual(u);
    expect(a).toEqual({ ok: true, message: EMAIL_START_NEUTRAL_MESSAGE });
    expect(admitted.headers.get('Cache-Control')).toBe('no-store');

    expect(e2eOutboxTake('mei@example.com')?.code).toMatch(/^\d{6}$/);
    expect(e2eOutboxTake('stranger@example.com')).toBeNull();
    expect(codeRows().map((r) => r.email)).toEqual(['mei@example.com']);
    // The unknown address is noted for the admin like an uninvited Google sign-in.
    expect(db.rows('SELECT email, attempts, status FROM access_requests')).toEqual([{ email: 'stranger@example.com', attempts: 1, status: 'pending' }]);
    expect(recordedSecurityEvents.map((e) => e.kind)).toEqual(['email_code.sent', 'email_code.unknown_email']);
    // The security log's subject is the address (its rules: wrong codes for one e-mail, one IP many accounts),
    // and the request rides along for the IP / country.
    expect(recordedSecurityEvents.map((e) => e.email)).toEqual(['mei@example.com', 'stranger@example.com']);
    expect(recordedSecurityEvents.every((e) => e.request instanceof Request)).toBe(true);
  });

  it('only the hash is stored: HMAC with the secret, a salt, the address, the app and the challenge', async () => {
    await start('mei@example.com');
    const code = sentCode('mei@example.com');
    const [row] = db.rows<{ code_hash: string; salt: string }>('SELECT code_hash, salt FROM email_login_codes');
    expect(row.code_hash).not.toContain(code);
    expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.salt).toMatch(/^[0-9a-f]{32}$/);
    const again = await hashLoginCode(env, { salt: row.salt, email: 'mei@example.com', app: 'zh', challenge: CHALLENGE, code });
    expect(safeEqualHex(again, row.code_hash)).toBe(true);
    // Another secret gives another hash (a leaked table alone can't be brute-forced offline).
    const otherSecret = await hashLoginCode({ SESSION_SECRET: 'x' } as Env, { salt: row.salt, email: 'mei@example.com', app: 'zh', challenge: CHALLENGE, code });
    expect(otherSecret).not.toBe(row.code_hash);
  });

  it('refuses malformed input with 400 (no address checks involved) and an app this server does not sign in', async () => {
    expect((await start('not-an-email')).status).toBe(400);
    expect((await post('/api/auth/email/start', { email: 'mei@example.com', challenge: 'short' })).status).toBe(400);
    expect((await start('mei@example.com', { app: 'xx' })).status).toBe(400);
    expect((await start('mei@example.com', { app: 'zh' })).status).toBe(200);
    expect((await post('/api/auth/email/start', 'nonsense')).status).toBe(400);
  });

  it('a new start kills the previous code', async () => {
    await start('mei@example.com');
    const first = sentCode('mei@example.com');
    await start('mei@example.com');
    const second = sentCode('mei@example.com');
    expect(codeRows()).toHaveLength(1);
    if (first !== second) {
      expect((await verify('mei@example.com', first)).status).toBe(400);
    }
    expect((await verify('mei@example.com', second)).status).toBe(200);
  });

  it('sends a real e-mail outside test mode (bilingual, the code, 10 minutes), and keeps nothing in the test outbox', async () => {
    env = { ...env, E2E_TEST_MODE: undefined, SENDGRID_API_KEY: 'sg-key' } as unknown as Env;
    const res = await post('/api/auth/email/start', { email: 'mei@example.com', challenge: CHALLENGE }, { e: env });
    expect(res.status).toBe(200);
    // Background work ran (no execution context in tests: awaited).
    const mail = fetchCalls.find((c) => c.url.includes('sendgrid'));
    expect(mail).toBeTruthy();
    const payload = JSON.parse(mail!.body);
    expect(payload.personalizations[0].to[0].email).toBe('mei@example.com');
    // Links are never rewritten into SendGrid's click-tracking redirects (services/email.ts).
    expect(payload.tracking_settings).toEqual({ click_tracking: { enable: false, enable_text: false } });
    expect(payload.subject).toContain('登录验证码');
    const text: string = payload.content[0].value;
    expect(text).toMatch(/\d{3} \d{3}/);
    expect(text).toContain('10 minutes');
    expect(text).toContain('10 分钟');
    expect(text).toContain('Ignore this e-mail');
    expect(text).not.toMatch(/https?:\/\//); // no links in a sign-in e-mail
    expect(e2eOutboxTake('mei@example.com')).toBeNull();
  });

  it('an unknown address: the access request is deduped and the admin is pinged at most once a day', async () => {
    env = { ...env, E2E_TEST_MODE: undefined, NTFY_TOPIC: 'topic', SENDGRID_API_KEY: 'sg' } as unknown as Env;
    for (const who of ['a1@example.com', 'a1@example.com', 'a2@example.com', 'a3@example.com']) {
      expect((await post('/api/auth/email/start', { email: who, challenge: CHALLENGE }, { e: env })).status).toBe(200);
    }
    expect(db.rows('SELECT email, attempts FROM access_requests ORDER BY email')).toEqual([
      { email: 'a1@example.com', attempts: 2 },
      { email: 'a2@example.com', attempts: 1 },
      { email: 'a3@example.com', attempts: 1 },
    ]);
    expect(fetchCalls.filter((c) => c.url.includes('ntfy'))).toHaveLength(1);
    expect(fetchCalls.filter((c) => c.url.includes('sendgrid'))).toHaveLength(0);
    // Typed, never proven: tagged so the admin page can say so.
    expect(db.rows('SELECT DISTINCT email_unverified FROM access_requests')).toEqual([{ email_unverified: 1 }]);
  });

  it('a typed address never turns an approved access request back to pending (nor renames it)', async () => {
    exec("INSERT INTO access_requests (id, email, app, name, status) VALUES ('r1', 'approved@example.com', 'zh', 'Wang Fang', 'approved')");
    await start('approved@example.com');
    expect(db.rows("SELECT status, name, attempts, email_unverified FROM access_requests WHERE id = 'r1'")).toEqual([
      { status: 'approved', name: 'Wang Fang', attempts: 2, email_unverified: 0 },
    ]);
  });

  it('new access requests from typed addresses are capped per day', async () => {
    const cap = EMAIL_LOGIN_LIMITS.accessRequestsGlobalDay;
    exec('INSERT INTO auth_rate_limits (key, window_start, count) VALUES (?, ?, ?)', 'email_access:global:day', Math.floor(Date.now() / 86_400_000) * 86_400_000, cap);
    expect((await start('late@example.com')).status).toBe(200);
    expect(db.rows('SELECT email FROM access_requests')).toEqual([]);
  });
});

describe('who is admitted: the same gate as Google sign-in', () => {
  it('never a system account: the built-in Claude tutor (claude@system.local) and any reserved TLD', async () => {
    // claude-ai is seeded by migration 0011 with claude@system.local — a mailbox nobody reads.
    expect(db.rows("SELECT email FROM users WHERE id = 'claude-ai'")).toEqual([{ email: 'claude@system.local' }]);
    for (const who of ['claude@system.local', 'someone@host.test', 'x@a.invalid', 'x@b.example', 'x@c.localhost']) {
      expect((await start(who)).status, who).toBe(400);
    }
    // Even under another, non-reserved address, a protected account is refused — at start and at verify.
    exec("UPDATE users SET email = 'claude@claude-tutor.com' WHERE id = 'claude-ai'");
    expect((await start('claude@claude-tutor.com')).status).toBe(200);
    expect(e2eOutboxTake('claude@claude-tutor.com')).toBeNull();
    expect(codeRows()).toEqual([]);
    expect(db.rows("SELECT * FROM access_requests WHERE email = 'claude@claude-tutor.com'")).toEqual([]);
    expect(recordedSecurityEvents.at(-1)).toMatchObject({ kind: 'email_code.unknown_email', pathClass: 'system_account' });
    // A code planted for it (it can't be got by e-mail) still signs nobody in.
    const salt = 'ab'.repeat(16);
    const hash = await hashLoginCode(env, { salt, email: 'claude@claude-tutor.com', app: 'zh', challenge: CHALLENGE, code: '135790' });
    exec('INSERT INTO email_login_codes (email, app, code_hash, salt, challenge, attempts, created_at, expires_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)',
      'claude@claude-tutor.com', 'zh', hash, salt, CHALLENGE, Date.now(), Date.now() + 600_000);
    const res = await verify('claude@claude-tutor.com', '135790');
    expect(res.status).toBe(400);
    expect(db.rows("SELECT COUNT(*) AS n FROM auth_codes")).toEqual([{ n: 0 }]);
  });

  it('an account Google never verified the address of is not reachable by an e-mail code (no pre-hijack)', async () => {
    // A Google sign-in with an UNVERIFIED address no longer stores it (services/auth.ts createUser) …
    const { createUser } = await import('../../services/auth');
    const made = await createUser(db, { id: 'g-attacker', email: 'victim@example.com', verified_email: false, name: 'X', picture: '' }, false);
    expect(made.email).toBeNull();
    // … so the address's real owner, signing in with a code, never lands in that account.
    await start('victim@example.com');
    expect(e2eOutboxTake('victim@example.com')).toBeNull();
    // A verified one is stored as before.
    const ok = await createUser(db, { id: 'g-ok', email: 'real@example.com', verified_email: true, name: 'Y', picture: '' }, false);
    expect(ok.email).toBe('real@example.com');
  });

  it('ADMIN_EMAIL, an e-mail-bound invite and a pending invitation get a code; the admin account is made an admin', async () => {
    exec("INSERT INTO invites (id, created_by, email, max_uses) VALUES (?, 'tutor', 'bound@example.com', 1)", 'b'.repeat(43));
    exec("INSERT INTO pending_invitations (id, inviter_id, recipient_email, inviter_role, status, expires_at) VALUES ('p1', 'tutor', 'pending@example.com', 'tutor', 'pending', datetime('now', '+7 days'))");
    for (const who of ['boss@example.com', 'bound@example.com', 'pending@example.com']) {
      await start(who);
      expect(e2eOutboxTake(who), who).not.toBeNull();
    }
    const res = await verify('boss@example.com', sentCode('boss@example.com'));
    expect(res.status).toBe(200);
    expect(db.rows("SELECT is_admin, google_id FROM users WHERE email = 'boss@example.com'")).toEqual([{ is_admin: 1, google_id: null }]);
  });

  it('an invite TOKEN admits a new address; the use is claimed atomically at verify and the invite redeemed', async () => {
    const token = 'T'.repeat(43);
    exec("INSERT INTO invites (id, created_by, inviter_role, max_uses) VALUES (?, 'tutor', 'tutor', 1)", token);
    await start('newbie@example.com', { invite: token });
    const res = await verify('newbie@example.com', sentCode('newbie@example.com'));
    expect(res.status).toBe(200);
    expect((await res.json<J>()).path).toBe('');
    const [user] = db.rows<{ id: string }>("SELECT id FROM users WHERE email = 'newbie@example.com'");
    expect(user).toBeTruthy();
    expect(db.rows('SELECT use_count FROM invites WHERE id = ?', [token])).toEqual([{ use_count: 1 }]);
    expect(db.rows('SELECT user_id FROM invite_redemptions')).toEqual([{ user_id: user.id }]);
    expect(db.rows("SELECT status FROM tutor_relationships WHERE recipient_id = ?", [user.id])).toEqual([{ status: 'active' }]);
  });

  it('two people racing for the last use of a link: only one account is made', async () => {
    const token = 'R'.repeat(43);
    exec("INSERT INTO invites (id, created_by, max_uses) VALUES (?, 'tutor', 1)", token);
    await start('one@example.com', { invite: token });
    await start('two@example.com', { invite: token });
    const [a, b] = await Promise.all([
      verify('one@example.com', sentCode('one@example.com')),
      verify('two@example.com', sentCode('two@example.com')),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 403]);
    const refused = a.status === 403 ? a : b;
    expect((await refused.json<J>()).reason).toBe('invite_only');
    expect(db.rows("SELECT email FROM users WHERE email IN ('one@example.com', 'two@example.com')")).toHaveLength(1);
    expect(db.rows('SELECT use_count FROM invites WHERE id = ?', [token])).toEqual([{ use_count: 1 }]);
  });

  it('a link bound to another address sends nothing (and is noted as an access request)', async () => {
    const token = 'M'.repeat(43);
    exec("INSERT INTO invites (id, created_by, email, max_uses) VALUES (?, 'tutor', 'right@example.com', 1)", token);
    expect((await start('wrong@example.com', { invite: token })).status).toBe(200);
    expect(e2eOutboxTake('wrong@example.com')).toBeNull();
    expect(db.rows('SELECT email FROM access_requests')).toEqual([{ email: 'wrong@example.com' }]);
  });

  it('an existing account from a /join link is NOT connected by the link: it lands back on the join page', async () => {
    const token = 'J'.repeat(43);
    exec("INSERT INTO invites (id, created_by, inviter_role, max_uses) VALUES (?, 'tutor', 'tutor', 1)", token);
    await start('mei@example.com', { invite: token });
    const res = await verify('mei@example.com', sentCode('mei@example.com'));
    expect((await res.json<J>()).path).toBe(`/join/${token}`);
    expect(db.rows('SELECT use_count FROM invites')).toEqual([{ use_count: 0 }]);
    expect(db.rows('SELECT * FROM invite_redemptions')).toEqual([]);
  });

  it('a code proves only its own address: it reaches the row with that address, never another Google account', async () => {
    await start('mei@example.com');
    const res = await verify('mei@example.com', sentCode('mei@example.com'));
    const { code } = await res.json<J>();
    const ex = await post('/api/auth/exchange', { code, verifier: VERIFIER });
    const { session_token } = await ex.json<J>();
    expect(db.rows('SELECT user_id FROM auth_sessions WHERE id = ?', [session_token])).toEqual([{ user_id: 'u-mei' }]);
    // The Google account keeps its google_id and its stored address untouched.
    expect(db.rows("SELECT email, google_id FROM users WHERE id = 'u-mei'")).toEqual([{ email: 'Mei@Example.com', google_id: 'g-mei' }]);
  });

  it('an invite revoked between start and verify: no account', async () => {
    const token = 'V'.repeat(43);
    exec("INSERT INTO invites (id, created_by, max_uses) VALUES (?, 'tutor', 5)", token);
    await start('late@example.com', { invite: token });
    exec("UPDATE invites SET revoked_at = datetime('now') WHERE id = ?", token);
    const res = await verify('late@example.com', sentCode('late@example.com'));
    expect(res.status).toBe(403);
    expect((await res.json<J>()).reason).toBe('invite_only');
    expect(db.rows("SELECT id FROM users WHERE email = 'late@example.com'")).toEqual([]);
  });
});

describe('accounts per app (docs/SPANISH_APP.md "Accounts")', () => {
  it('a zh account does not admit the same address to the Spanish app: nothing sent, an es access request', async () => {
    expect((await start('mei@example.com', { app: 'es' })).status).toBe(200);
    expect(e2eOutboxTake('mei@example.com')).toBeNull();
    expect(db.rows("SELECT email, app FROM access_requests")).toEqual([{ email: 'mei@example.com', app: 'es' }]);
  });

  it('an es invite admits an es account: email NULL, the address in app_email, the zh row untouched; only the es client', async () => {
    exec("INSERT INTO invites (id, created_by, email, max_uses, app) VALUES (?, 'tutor', 'mei@example.com', 1, 'es')", 'E'.repeat(43));
    await start('mei@example.com', { app: 'es' });
    const code = sentCode('mei@example.com');
    // The es account is signed in only by the Spanish app's client, and a zh sign-in never by it.
    expect((await verify('mei@example.com', code, { app: 'es', client: 'lab' })).status).toBe(400);
    expect((await verify('mei@example.com', code, { client: 'es' })).status).toBe(400);
    // A zh verify can't use the es code (one code per (address, app)).
    expect((await verify('mei@example.com', code)).status).toBe(400);
    const res = await verify('mei@example.com', code, { app: 'es', client: 'es' });
    expect(res.status).toBe(200);
    const { code: one } = await res.json<J>();
    const ex = await post('/api/auth/exchange', { code: one, verifier: VERIFIER });
    const { session_token } = await ex.json<J>();
    const [row] = db.rows<{ id: string; email: string | null; app: string; app_email: string; study_lang: string; google_id: string | null }>(
      'SELECT u.id, u.email, u.app, u.app_email, u.study_lang, u.google_id FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?', [session_token]);
    expect(row).toMatchObject({ email: null, app: 'es', app_email: 'mei@example.com', study_lang: 'es', google_id: null });
    expect(row.id).not.toBe('u-mei');
    expect(db.rows("SELECT email, app FROM users WHERE id = 'u-mei'")).toEqual([{ email: 'Mei@Example.com', app: 'zh' }]);
    // Next time the es address finds that es account (and the zh one still signs in as zh).
    await start('mei@example.com', { app: 'es' });
    const again = await verify('mei@example.com', sentCode('mei@example.com'), { app: 'es', client: 'es' });
    const ex2 = await post('/api/auth/exchange', { code: (await again.json<J>()).code, verifier: VERIFIER });
    const s2 = (await ex2.json<J>()).session_token;
    expect(db.rows('SELECT user_id FROM auth_sessions WHERE id = ?', [s2])).toEqual([{ user_id: row.id }]);
  });

  it('a zh /join link never makes an es account', async () => {
    const token = 'Z'.repeat(43);
    exec("INSERT INTO invites (id, created_by, max_uses) VALUES (?, 'tutor', 5)", token);
    await start('nobody@example.com', { app: 'es', invite: token });
    expect(e2eOutboxTake('nobody@example.com')).toBeNull();
  });
});

describe('verify: the code', () => {
  it('ends in the SAME exchange: a one-time code in the body (never a session token, never a URL), traded with the verifier', async () => {
    await start('mei@example.com');
    const res = await verify('mei@example.com', sentCode('mei@example.com'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Location')).toBeNull();
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = await res.json<J>();
    expect(Object.keys(body).sort()).toEqual(['code', 'path']);
    expect(body.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // The wrong verifier burns it; the right one gets the session.
    const bad = await post('/api/auth/exchange', { code: body.code, verifier: OTHER_VERIFIER });
    expect((await bad.json<J>()).reason).toBe('nonce_mismatch');
    await start('mei@example.com');
    const body2 = await (await verify('mei@example.com', sentCode('mei@example.com'))).json<J>();
    const ok = await post('/api/auth/exchange', { code: body2.code, verifier: VERIFIER });
    expect(ok.status).toBe(200);
    expect((await ok.json<J>()).session_token).toBeTruthy();
  });

  it('accepts the code with spaces, and from any casing of the address', async () => {
    await start('mei@example.com');
    const code = sentCode('mei@example.com');
    expect((await verify(' MEI@EXAMPLE.COM', `${code.slice(0, 3)} ${code.slice(3)}`)).status).toBe(200);
  });

  it('single use', async () => {
    await start('mei@example.com');
    const code = sentCode('mei@example.com');
    expect((await verify('mei@example.com', code)).status).toBe(200);
    const again = await verify('mei@example.com', code);
    expect(again.status).toBe(400);
    expect((await again.json<J>()).reason).toBe('invalid_code');
  });

  it('two racing correct verifies: one wins', async () => {
    await start('mei@example.com');
    const code = sentCode('mei@example.com');
    const [a, b] = await Promise.all([verify('mei@example.com', code), verify('mei@example.com', code)]);
    expect([a.status, b.status].sort()).toEqual([200, 400]);
  });

  it('expires after 10 minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T10:00:00Z'));
    await start('mei@example.com');
    const code = sentCode('mei@example.com');
    vi.setSystemTime(new Date('2026-12-09T10:10:01Z'));
    const res = await verify('mei@example.com', code);
    expect(res.status).toBe(400);
    expect((await res.json<J>()).reason).toBe('invalid_code');
  });

  it('still works at 9 minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T10:00:00Z'));
    await start('mei@example.com');
    const code = sentCode('mei@example.com');
    vi.setSystemTime(new Date('2026-12-09T10:09:00Z'));
    expect((await verify('mei@example.com', code)).status).toBe(200);
  });

  it('5 wrong tries kill the code: the right one then fails too', async () => {
    await start('mei@example.com');
    const code = sentCode('mei@example.com');
    for (let i = 0; i < 5; i++) expect((await verify('mei@example.com', wrong(code))).status).toBe(400);
    expect(codeRows()).toEqual([]);
    expect((await verify('mei@example.com', code)).status).toBe(400);
    expect(recordedSecurityEvents.filter((e) => e.kind === 'email_code.locked')).toHaveLength(1);
    expect(recordedSecurityEvents.filter((e) => e.kind === 'email_code.verify_failed' && e.email === 'mei@example.com')).toHaveLength(6);
  });

  it('4 wrong tries, then the right one: in', async () => {
    await start('mei@example.com');
    const code = sentCode('mei@example.com');
    for (let i = 0; i < 4; i++) await verify('mei@example.com', wrong(code));
    expect((await verify('mei@example.com', code)).status).toBe(200);
  });

  it('is bound to the challenge of the app that asked: another challenge is a wrong try', async () => {
    await start('mei@example.com');
    const code = sentCode('mei@example.com');
    const res = await verify('mei@example.com', code, { challenge: OTHER_CHALLENGE });
    expect(res.status).toBe(400);
    expect(codeRows()[0].attempts).toBe(1);
  });

  it('an address that never got a code answers exactly like a wrong code', async () => {
    await start('mei@example.com');
    const code = sentCode('mei@example.com');
    const unknown = await verify('stranger@example.com', code);
    const bad = await verify('mei@example.com', wrong(code));
    expect(unknown.status).toBe(bad.status);
    expect(await unknown.json<J>()).toEqual(await bad.json<J>());
  });

  it('refuses a malformed code without spending a try', async () => {
    await start('mei@example.com');
    expect((await verify('mei@example.com', '12345')).status).toBe(400);
    expect((await verify('mei@example.com', 'abcdef')).status).toBe(400);
    expect(codeRows()[0].attempts).toBe(0);
  });
});

describe('rate limits (429, calm, counted the same whether or not the address may sign in)', () => {
  it(`per address: ${EMAIL_LOGIN_LIMITS.startsPerEmail15m} starts per 15 minutes — admitted or not`, async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T10:00:00Z'));
    for (const who of ['mei@example.com', 'nobody@example.com']) {
      for (let i = 0; i < EMAIL_LOGIN_LIMITS.startsPerEmail15m; i++) expect((await start(who)).status).toBe(200);
      const res = await start(who);
      expect(res.status).toBe(429);
      expect(res.headers.get('Retry-After')).toBeTruthy();
      const body = await res.json<J>();
      expect(body.reason).toBe('rate_limited');
      expect(body.error).toMatch(/wait/i);
    }
    vi.setSystemTime(new Date('2026-12-09T10:15:00Z'));
    expect((await start('mei@example.com')).status).toBe(200);
  });

  it(`per address: ${EMAIL_LOGIN_LIMITS.startsPerEmailDay} starts a day`, async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    let t = Date.parse('2026-12-09T00:00:00Z');
    let ok = 0;
    for (let i = 0; i < 20; i++) {
      vi.setSystemTime(new Date(t));
      if ((await start('mei@example.com')).status === 200) ok++;
      t += 16 * 60_000; // a new 15-minute window each time
    }
    expect(ok).toBe(EMAIL_LOGIN_LIMITS.startsPerEmailDay);
  });

  it(`per IP: ${EMAIL_LOGIN_LIMITS.startsPerIpHour} starts an hour (any addresses)`, async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T10:00:00Z'));
    for (let i = 0; i < EMAIL_LOGIN_LIMITS.startsPerIpHour; i++) expect((await start(`p${i}@example.com`, {}, '203.0.113.9')).status).toBe(200);
    expect((await start('p99@example.com', {}, '203.0.113.9')).status).toBe(429);
    expect((await start('p99@example.com', {}, '203.0.113.10')).status).toBe(200);
    expect(recordedSecurityEvents.some((e) => e.kind === 'email_code.rate_limited' && e.pathClass === 'ip_hour' && e.status === 429)).toBe(true);
  });

  it('IPv6 is limited by its /64 (rotating the last 64 bits does not help); IPv4 by the address', async () => {
    expect(ipRateKey('203.0.113.9')).toBe('203.0.113.9');
    expect(ipRateKey('2001:db8:85a3:12::1')).toBe('2001:db8:85a3:12::/64');
    expect(ipRateKey('2001:0db8:85a3:0012:ffff:aaaa:bbbb:cccc')).toBe('2001:db8:85a3:12::/64');
    expect(ipRateKey('2001:db8::')).toBe('2001:db8:0:0::/64');
    expect(ipRateKey('::ffff:192.0.2.1')).toBe('0:0:0:0::/64');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T10:00:00Z'));
    for (let i = 0; i < EMAIL_LOGIN_LIMITS.startsPerIpHour; i++) {
      expect((await start(`six${i}@example.com`, {}, `2001:db8:85a3:12:${(i + 1).toString(16)}::1`)).status).toBe(200);
    }
    expect((await start('six99@example.com', {}, '2001:db8:85a3:12:dead:beef:1:2')).status).toBe(429);
    expect((await start('six99@example.com', {}, '2001:db8:85a3:13::1')).status).toBe(200);
  });

  it(`per IP: ${EMAIL_LOGIN_LIMITS.verifiesPerIpHour} verifies an hour`, async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T10:00:00Z'));
    for (let i = 0; i < EMAIL_LOGIN_LIMITS.verifiesPerIpHour; i++) {
      expect((await verify(`v${i}@example.com`, '123456', {}, '198.51.100.7')).status).toBe(400);
    }
    expect((await verify('v99@example.com', '123456', {}, '198.51.100.7')).status).toBe(429);
  });

  it(`per address: ${EMAIL_LOGIN_LIMITS.verifiesPerEmailDay} verifies a day (right, wrong or no code alike), then none until tomorrow`, async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    let t = Date.parse('2026-12-09T00:00:00Z');
    let code = '';
    for (let i = 0; i < EMAIL_LOGIN_LIMITS.verifiesPerEmailDay; i++) {
      if (i % 4 === 0) {
        vi.setSystemTime(new Date((t += 16 * 60_000)));
        await start('mei@example.com');
        code = sentCode('mei@example.com');
      }
      expect((await verify('mei@example.com', wrong(code))).status).toBe(400);
    }
    vi.setSystemTime(new Date((t += 16 * 60_000)));
    await start('mei@example.com');
    const res = await verify('mei@example.com', sentCode('mei@example.com'));
    expect(res.status).toBe(429);
    // An address that never had a code is counted the same (no enumeration through the cap).
    for (let i = 0; i < EMAIL_LOGIN_LIMITS.verifiesPerEmailDay; i++) await verify('ghost@example.com', '123456');
    expect((await verify('ghost@example.com', '123456')).status).toBe(429);
    vi.setSystemTime(new Date('2026-12-10T01:00:00Z'));
    await start('mei@example.com');
    expect((await verify('mei@example.com', sentCode('mei@example.com'))).status).toBe(200);
  });

  it('parallel guesses can not race past the per-address cap (the try is reserved before the code is read)', async () => {
    const guesses = 40;
    const results = await Promise.all(Array.from({ length: guesses }, (_, i) => verify('mei@example.com', String(100000 + i))));
    const counted = results.filter((r) => r.status !== 429).length;
    expect(counted).toBe(EMAIL_LOGIN_LIMITS.verifiesPerEmailDay);
    expect(db.rows("SELECT count FROM auth_rate_limits WHERE key LIKE 'email_verify:day:%'")).toEqual([{ count: guesses }]);
  });

  const today = () => Math.floor(Date.now() / 86_400_000) * 86_400_000;

  it('separate send buckets: new sign-ups filling theirs never stop codes to existing accounts — the answer is unchanged', async () => {
    const token = 'N'.repeat(43);
    exec("INSERT INTO invites (id, created_by, max_uses) VALUES (?, 'tutor', 1000)", token);
    exec('INSERT INTO auth_rate_limits (key, window_start, count) VALUES (?, ?, ?)', 'email_send:new:day', today(), EMAIL_LOGIN_LIMITS.sendsNewDay);
    const res = await start('newcomer@example.com', { invite: token });
    expect(await res.json<J>()).toEqual({ ok: true, message: EMAIL_START_NEUTRAL_MESSAGE });
    expect(e2eOutboxTake('newcomer@example.com')).toBeNull();
    expect(recordedSecurityEvents.at(-1)).toMatchObject({ kind: 'email_code.rate_limited', pathClass: 'new_day' });
    // An existing account still gets its code.
    await start('mei@example.com');
    expect(e2eOutboxTake('mei@example.com')).not.toBeNull();
    // Its own bucket full: nothing sent, same answer.
    exec('INSERT OR REPLACE INTO auth_rate_limits (key, window_start, count) VALUES (?, ?, ?)', 'email_send:existing:day', today(), EMAIL_LOGIN_LIMITS.sendsExistingDay);
    e2eOutboxClear();
    const again = await start('mei@example.com');
    expect(await again.json<J>()).toEqual({ ok: true, message: EMAIL_START_NEUTRAL_MESSAGE });
    expect(e2eOutboxTake('mei@example.com')).toBeNull();
  });

  it(`one /join link mails at most ${EMAIL_LOGIN_LIMITS.sendsPerInviteDay} codes a day (a forwarded link can't mail strangers at scale)`, async () => {
    const token = 'F'.repeat(43);
    exec("INSERT INTO invites (id, created_by, max_uses) VALUES (?, 'tutor', 1000)", token);
    let sent = 0;
    for (let i = 0; i < EMAIL_LOGIN_LIMITS.sendsPerInviteDay + 5; i++) {
      const who = `stranger${i}@example.com`;
      expect((await start(who, { invite: token })).status).toBe(200);
      if (e2eOutboxTake(who)) sent++;
    }
    expect(sent).toBe(EMAIL_LOGIN_LIMITS.sendsPerInviteDay);
    // Another link and existing accounts are unaffected.
    const other = 'G'.repeat(43);
    exec("INSERT INTO invites (id, created_by, max_uses) VALUES (?, 'tutor', 10)", other);
    await start('friend@example.com', { invite: other });
    expect(e2eOutboxTake('friend@example.com')).not.toBeNull();
    await start('mei@example.com', { invite: token });
    expect(e2eOutboxTake('mei@example.com')).not.toBeNull();
  });
});

describe('cost guard', () => {
  it('start is in the `email` group; verify and reads are not', () => {
    expect(costGroupFor('POST', '/api/auth/email/start')).toBe('email');
    expect(costGroupFor('POST', '/api/auth/email/verify')).toBeNull();
    expect(costGroupFor('GET', '/api/auth/email/start')).toBeNull();
  });

  it('5 starts a minute per IP outside test mode, then 429', async () => {
    env = { ...env, E2E_TEST_MODE: undefined } as unknown as Env;
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      statuses.push((await post('/api/auth/email/start', { email: `c${i}@example.com`, challenge: CHALLENGE }, { ip: '192.0.2.1', e: env })).status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    // IPv6: one /64 is one caller.
    resetCostGuard();
    const v6: number[] = [];
    for (let i = 0; i < 6; i++) {
      v6.push((await post('/api/auth/email/start', { email: `d${i}@example.com`, challenge: CHALLENGE }, { ip: `2001:db8:1:2::${i + 1}`, e: env })).status);
    }
    expect(v6).toEqual([200, 200, 200, 200, 200, 429]);
  });
});

describe('the code generator', () => {
  it('6 digits, leading zeros kept, rejection-sampled (no modulo bias)', () => {
    const seq = [0xffff_ffff, 42];
    let i = 0;
    const code = generateLoginCode((b) => { b[0] = seq[i++]; return b; });
    expect(code).toBe('000042');
    expect(i).toBe(2); // the first draw was above the unbiased range and was thrown away
    const seen = new Set(Array.from({ length: 50 }, () => generateLoginCode()));
    for (const c of seen) expect(c).toMatch(/^\d{6}$/);
    expect(seen.size).toBeGreaterThan(40);
  });
});
