/**
 * Sign in with an e-mail code (docs/AUTH.md "Sign in with an e-mail code"; shared/auth/emailSignIn.ts).
 * Google sign-in is blocked in mainland China; this is the alternative, behind the SAME invite-only gate
 * (services/signup.ts) and ending in the SAME one-time code + PKCE exchange (services/auth.ts), so a
 * session made this way is indistinguishable from a Google one.
 *
 * start  — validate, rate-limit (per IP, per address — every start counts, admitted or not, so a 429
 *          says nothing about the address), answer the neutral sentence, and only THEN (in the
 *          background, so the answer's timing says nothing either) decide admission and e-mail a code.
 * verify — rate-limit, take one try atomically, compare the HMAC in constant time, delete the code
 *          (single use), then find / create the account exactly like the Google callback and hand back
 *          a one-time code for POST /api/auth/exchange.
 *
 * Never logged: the code, the address, the invite token, the challenge.
 */
import type { Env, User } from '../../types';
import {
  EMAIL_CODE_LENGTH,
  EMAIL_CODE_MAX_ATTEMPTS,
  EMAIL_CODE_TTL_MS,
  type SignInApp,
} from '@shared/auth/emailSignIn';
import { createAuthCode, withAccountEmail } from '../auth';
import { APP_LANGUAGES } from '@shared/es/app';
import { resolveSignup, redeemInvite, type SignupResolution } from '../signup';
import { claimInviteUse, isPlausibleInviteToken, markAccessRequestApprovedByEmail, normalizeEmail } from '../../db/invite-queries';
import { notifyAccessRequest } from '../notifications';
import { sendEmail } from '../email';
import { loginCodeEmail } from './mail';
import { e2eOutboxPut } from './outbox';
import { recordSecurityEvent, type WaitUntilCtx } from '../security/log';
import { PROTECTED_USER_IDS } from '../admin/delete-user';
import { ipRateKey } from './ip';

export type EmailLoginEnv = Pick<Env, 'DB' | 'SESSION_SECRET' | 'GOOGLE_CLIENT_SECRET' | 'E2E_TEST_MODE' | 'SENDGRID_API_KEY' | 'ADMIN_EMAIL' | 'NTFY_TOPIC'>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Every limit, in one place (tested). Generous for a person, useless for a script. */
export const EMAIL_LOGIN_LIMITS = {
  /** Starts for one address (admitted or not): 3 per 15 minutes, 10 a day. */
  startsPerEmail15m: 3,
  startsPerEmailDay: 10,
  /** Starts from one IP: 10 an hour. */
  startsPerIpHour: 10,
  /** Verify calls from one IP: 30 an hour. */
  verifiesPerIpHour: 30,
  /**
   * Verify calls for one address: 10 a day, reserved BEFORE the code is looked at (so parallel guesses
   * can't race past it), then that address can't verify until tomorrow.
   */
  verifiesPerEmailDay: 10,
  /** Codes e-mailed to EXISTING accounts (and ADMIN_EMAIL) in total: 1000 a day — their own bucket, so new sign-ups can't use it up. */
  sendsExistingDay: 1000,
  /** Codes e-mailed for NEW accounts (an invite link / e-mail-bound invite / pending invitation): 100 a day in total. */
  sendsNewDay: 100,
  /** Codes e-mailed through one /join invite link: 20 a day (a forwarded link can't mail strangers at scale). */
  sendsPerInviteDay: 20,
  /** New access requests made from e-mail starts (typed, unproven addresses): 50 a day. */
  accessRequestsGlobalDay: 50,
} as const;

// ------------------------------------------------------------------ hashing

function secretFor(env: Pick<Env, 'SESSION_SECRET' | 'GOOGLE_CLIENT_SECRET' | 'E2E_TEST_MODE'>): string {
  if (env.SESSION_SECRET) return `email-login-code:${env.SESSION_SECRET}`;
  if (env.GOOGLE_CLIENT_SECRET) return `email-login-code:${env.GOOGLE_CLIENT_SECRET}`;
  if (env.E2E_TEST_MODE === 'true') return 'dev-only-email-login-code-secret';
  throw new Error('SESSION_SECRET is not set');
}

function hex(bytes: ArrayBuffer | Uint8Array): string {
  return Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
}

/** HMAC-SHA256(secret, salt ‖ address ‖ app ‖ challenge ‖ code). The code alone is never stored. */
export async function hashLoginCode(
  env: Pick<Env, 'SESSION_SECRET' | 'GOOGLE_CLIENT_SECRET' | 'E2E_TEST_MODE'>,
  parts: { salt: string; email: string; app: SignInApp; challenge: string; code: string },
): Promise<string> {
  return hmacHex(secretFor(env), ['v1', parts.salt, parts.email, parts.app, parts.challenge, parts.code].join('\n'));
}

/** SHA-256 of the address, for rate-limit keys (the address itself is never a key). */
async function addressKey(email: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`email-login:${email}`))).slice(0, 32);
}

/** Constant-time compare of two hex strings. */
export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** A uniformly random 6-digit code from the CSPRNG (rejection sampling: no modulo bias). */
export function generateLoginCode(random: (buf: Uint32Array) => Uint32Array = (b) => crypto.getRandomValues(b)): string {
  const range = 10 ** EMAIL_CODE_LENGTH;
  const limit = Math.floor(0x1_0000_0000 / range) * range;
  const buf = new Uint32Array(1);
  for (;;) {
    const n = random(buf)[0];
    if (n < limit) return String(n % range).padStart(EMAIL_CODE_LENGTH, '0');
  }
}

function randomSalt(): string {
  return hex(crypto.getRandomValues(new Uint8Array(16)));
}

// ------------------------------------------------------------------ rate limits

/** Count one hit in a fixed window; true = still within `limit`. Fails CLOSED (throws) on a DB error. */
export async function hitRateLimit(db: D1Database, key: string, windowMs: number, limit: number, nowMs: number): Promise<boolean> {
  const windowStart = Math.floor(nowMs / windowMs) * windowMs;
  const row = await db
    .prepare(
      `INSERT INTO auth_rate_limits (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN auth_rate_limits.window_start = excluded.window_start THEN auth_rate_limits.count + 1 ELSE 1 END,
         window_start = excluded.window_start
       RETURNING count`,
    )
    .bind(key, windowStart)
    .first<{ count: number }>();
  return (row?.count ?? 1) <= limit;
}

/** The daily cron: windows long gone, and codes past their expiry. */
export async function cleanupEmailLogin(db: D1Database, nowMs: number = Date.now()): Promise<{ codes: number; limits: number }> {
  const codes = await db.prepare('DELETE FROM email_login_codes WHERE expires_at <= ?').bind(nowMs).run();
  const limits = await db.prepare('DELETE FROM auth_rate_limits WHERE window_start < ?').bind(nowMs - 2 * DAY).run();
  return { codes: codes.meta?.changes ?? 0, limits: limits.meta?.changes ?? 0 };
}

// ------------------------------------------------------------------ accounts

/**
 * The account for an address IN ONE APP (docs/SPANISH_APP.md "Accounts": one account per (e-mail, app)).
 * A zh row keeps its address in `users.email` — matched case-insensitively (Google keeps the case it
 * was given), an exact match first; an es row keeps it, lower-cased, in `users.app_email` (its `email`
 * is NULL). An e-mail code proves this exact address, so it can only ever reach the row of this app that
 * carries it — never another app's account, never a Google account with a different address.
 */
export async function findUserByEmail(db: D1Database, email: string, app: SignInApp): Promise<User | null> {
  if (app === 'es') {
    const es = await db.prepare("SELECT * FROM users WHERE app_email = ? AND app = 'es'").bind(email).first<User>();
    return es ? withAccountEmail(es) : null;
  }
  return db
    .prepare("SELECT * FROM users WHERE lower(email) = ?1 AND app = 'zh' ORDER BY (email = ?1) DESC, created_at ASC LIMIT 1")
    .bind(email)
    .first<User>();
}

/**
 * Accounts that are never signed in to with an e-mail code: the built-in system accounts (the Claude
 * tutor `claude-ai` — `claude@system.local`, a mailbox nobody reads — and `default`). A code to them
 * would be guessable in silence. Refused at start (nothing sent) AND at verify.
 */
export function mayUseEmailCode(user: Pick<User, 'id'>): boolean {
  return !(PROTECTED_USER_IDS as readonly string[]).includes(user.id);
}

function isAdminAddress(env: Pick<Env, 'ADMIN_EMAIL'>, email: string): boolean {
  return !!env.ADMIN_EMAIL && normalizeEmail(env.ADMIN_EMAIL) === email;
}

/** Who may get a code: an existing account, else exactly the Google sign-up gate (services/signup.ts). */
export type EmailAdmission =
  | { admitted: true; existing: User | null; resolution: SignupResolution | null }
  | { admitted: false; resolution: SignupResolution; system?: boolean };

export async function emailAdmission(
  env: Pick<EmailLoginEnv, 'DB' | 'ADMIN_EMAIL'>,
  email: string,
  app: SignInApp,
  inviteToken: string | null,
): Promise<EmailAdmission> {
  const existing = await findUserByEmail(env.DB, email, app);
  if (existing && !mayUseEmailCode(existing)) return { admitted: false, resolution: { kind: 'denied', reason: 'invite_only' }, system: true };
  if (existing) return { admitted: true, existing, resolution: null };
  // The mailbox proves the address (only its owner can read the code), so it counts as verified —
  // for THIS address only.
  const resolution = await resolveSignup(env.DB, { email }, { inviteToken, adminEmail: env.ADMIN_EMAIL, emailVerified: true, app });
  if (resolution.kind === 'denied') return { admitted: false, resolution };
  return { admitted: true, existing: null, resolution };
}

// ------------------------------------------------------------------ security log

type SecurityEvent = Parameters<typeof recordSecurityEvent>[2];

/** One call per event: the address is the aggregate's subject, the request gives IP / country / UA. */
function securityLogger(env: EmailLoginEnv, input: { email: string; app: SignInApp; security?: SecurityContext }) {
  return (kind: SecurityEvent['kind'], extra: Omit<SecurityEvent, 'kind'> = {}) =>
    recordSecurityEvent(env, input.security?.ctx, { kind, request: input.security?.request ?? null, email: input.email, app: input.app, ...extra });
}

// ------------------------------------------------------------------ start

/** What the security log needs from the request (services/security/log.ts reads ip / country / UA from it). */
export interface SecurityContext {
  request?: Request | null;
  ctx?: WaitUntilCtx | null;
}

export interface StartInput {
  email: string;
  challenge: string;
  app: SignInApp;
  inviteToken: string | null;
  ip: string | null;
  security?: SecurityContext;
}

export type StartOutcome =
  | { ok: true; work: Promise<void> }
  | { ok: false; reason: 'rate_limited'; retryAfterSec: number };

/**
 * The rate limits a start must pass (all checked before anything else, every one counted whether or
 * not the address may sign in), then the background work. The caller answers the neutral sentence for
 * `ok: true` and hands `work` to waitUntil (awaited under E2E_TEST_MODE so specs can read the code).
 */
export async function startEmailLogin(env: EmailLoginEnv, input: StartInput, nowMs: number = Date.now()): Promise<StartOutcome> {
  const db = env.DB;
  // Locally (wrangler dev / E2E) there is no CF-Connecting-IP: no per-IP limit there. Cloudflare
  // always sets it in production and overwrites anything a client sends.
  const log = securityLogger(env, input);
  if (input.ip && !(await hitRateLimit(db, `email_start:ip:${ipRateKey(input.ip)}`, HOUR, EMAIL_LOGIN_LIMITS.startsPerIpHour, nowMs))) {
    log('email_code.rate_limited', { pathClass: 'ip_hour', status: 429, detail: { step: 'start' } });
    return { ok: false, reason: 'rate_limited', retryAfterSec: retryAfter(HOUR, nowMs) };
  }
  const who = await addressKey(input.email);
  if (!(await hitRateLimit(db, `email_start:15m:${who}`, 15 * MINUTE, EMAIL_LOGIN_LIMITS.startsPerEmail15m, nowMs))) {
    log('email_code.rate_limited', { pathClass: 'email_15m', status: 429, detail: { step: 'start' } });
    return { ok: false, reason: 'rate_limited', retryAfterSec: retryAfter(15 * MINUTE, nowMs) };
  }
  if (!(await hitRateLimit(db, `email_start:day:${who}`, DAY, EMAIL_LOGIN_LIMITS.startsPerEmailDay, nowMs))) {
    log('email_code.rate_limited', { pathClass: 'email_day', status: 429, detail: { step: 'start' } });
    return { ok: false, reason: 'rate_limited', retryAfterSec: retryAfter(DAY, nowMs) };
  }
  return { ok: true, work: admitAndSend(env, input, nowMs) };
}

/**
 * The daily send budgets, so no one kind of admission can starve another: existing accounts (and the
 * admin) have their own big bucket — they are bounded per address anyway; NEW accounts share a small
 * one; and a /join link (which admits ANY address) gets its own cap per link on top. Returns the bucket
 * that is full (nothing is sent), or null.
 */
async function takeSendBucket(db: D1Database, admission: Extract<EmailAdmission, { admitted: true }>, inviteToken: string | null, nowMs: number): Promise<string | null> {
  const resolution = admission.resolution;
  if (admission.existing || resolution?.kind === 'admin') {
    return (await hitRateLimit(db, 'email_send:existing:day', DAY, EMAIL_LOGIN_LIMITS.sendsExistingDay, nowMs)) ? null : 'existing_day';
  }
  if (resolution?.kind === 'invite' && resolution.source === 'token' && inviteToken) {
    const link = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`email-login-invite:${inviteToken}`))).slice(0, 32);
    if (!(await hitRateLimit(db, `email_send:invite:${link}:day`, DAY, EMAIL_LOGIN_LIMITS.sendsPerInviteDay, nowMs))) return 'invite_day';
  }
  return (await hitRateLimit(db, 'email_send:new:day', DAY, EMAIL_LOGIN_LIMITS.sendsNewDay, nowMs)) ? null : 'new_day';
}

function retryAfter(windowMs: number, nowMs: number): number {
  return Math.max(1, Math.ceil((windowMs - (nowMs % windowMs)) / 1000));
}

/** Decide admission; record an access request, or store a fresh code and e-mail it. Never throws. */
async function admitAndSend(env: EmailLoginEnv, input: StartInput, nowMs: number): Promise<void> {
  const log = securityLogger(env, input);
  try {
    const admission = await emailAdmission(env, input.email, input.app, input.inviteToken);
    if (!admission.admitted) {
      // A system account is no person: no access request either.
      if (!admission.system) await noteAccessRequest(env, input.email, input.app, nowMs);
      log('email_code.unknown_email', { pathClass: admission.system ? 'system_account' : admission.resolution.kind === 'denied' ? admission.resolution.reason : 'denied', detail: { step: 'start' } });
      return;
    }
    const bucket = await takeSendBucket(env.DB, admission, input.inviteToken, nowMs);
    if (bucket) {
      log('email_code.rate_limited', { pathClass: bucket, detail: { step: 'send' } });
      console.warn(JSON.stringify({ type: 'auth', event: 'email_code_send_cap', bucket }));
      return;
    }
    const code = generateLoginCode();
    const salt = randomSalt();
    const codeHash = await hashLoginCode(env, { salt, email: input.email, app: input.app, challenge: input.challenge, code });
    // One live code per (address, app): this REPLACES the previous one, which dies with it.
    await env.DB
      .prepare(
        `INSERT INTO email_login_codes (email, app, code_hash, salt, challenge, invite_id, attempts, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
         ON CONFLICT(email, app) DO UPDATE SET
           code_hash = excluded.code_hash, salt = excluded.salt, challenge = excluded.challenge,
           invite_id = excluded.invite_id, attempts = 0, created_at = excluded.created_at, expires_at = excluded.expires_at`,
      )
      .bind(input.email, input.app, codeHash, salt, input.challenge, input.inviteToken, nowMs, nowMs + EMAIL_CODE_TTL_MS)
      .run();

    // E2E is hermetic: checked FIRST — nothing is sent; the spec reads the code from the test outbox.
    if (env.E2E_TEST_MODE === 'true') {
      e2eOutboxPut(input.email, code);
    } else if (env.SENDGRID_API_KEY) {
      const mail = loginCodeEmail(code);
      const sent = await sendEmail(env.SENDGRID_API_KEY, { kind: 'login_code', to: input.email, ...mail });
      if (!sent) console.warn(JSON.stringify({ type: 'auth', event: 'email_code_send_failed' }));
    } else {
      console.warn(JSON.stringify({ type: 'auth', event: 'email_code_no_sendgrid' }));
    }
    log('email_code.sent', { userId: admission.existing?.id ?? null, detail: { existing: !!admission.existing } });
  } catch (err) {
    console.error('[email-login] start failed:', err instanceof Error ? err.message : err);
  }
}

/**
 * The address isn't admitted: remember it for the admin (one row per (address, app); repeats bump
 * `attempts`). A typed address proves nothing, so:
 * - a NEW row is tagged `email_unverified = 1` (the admin page shows it was only typed) and new rows from
 *   here are capped per day, with at most one admin ping a day;
 * - an existing row is only counted — never flipped from approved back to pending, never renamed
 *   (that is what an uninvited GOOGLE sign-in, whose address Google vouches for, may do).
 */
async function noteAccessRequest(env: EmailLoginEnv, email: string, app: SignInApp, nowMs: number): Promise<void> {
  const known = await env.DB.prepare('SELECT id FROM access_requests WHERE email = ? AND app = ?').bind(email, app).first<{ id: string }>();
  if (known) {
    await env.DB.prepare("UPDATE access_requests SET attempts = attempts + 1, last_seen_at = datetime('now') WHERE id = ?").bind(known.id).run();
    return;
  }
  if (!(await hitRateLimit(env.DB, 'email_access:global:day', DAY, EMAIL_LOGIN_LIMITS.accessRequestsGlobalDay, nowMs))) return;
  const inserted = await env.DB
    .prepare('INSERT OR IGNORE INTO access_requests (id, email, app, email_unverified) VALUES (?, ?, ?, 1)')
    .bind(crypto.randomUUID(), email, app)
    .run();
  const isFirst = (inserted.meta?.changes ?? 0) > 0;
  if (isFirst && env.NTFY_TOPIC && env.E2E_TEST_MODE !== 'true' && (await hitRateLimit(env.DB, 'email_access_ping:global:day', DAY, 1, nowMs))) {
    await notifyAccessRequest(env.NTFY_TOPIC, { email }, app).catch(() => {});
  }
}

// ------------------------------------------------------------------ verify

export interface VerifyInput {
  email: string;
  code: string;
  challenge: string;
  app: SignInApp;
  client: string;
  ip: string | null;
  security?: SecurityContext;
}

export type VerifyOutcome =
  | { ok: true; authCode: string; user: User; isNewUser: boolean; path: string }
  | { ok: false; reason: 'invalid_code' | 'invite_only'; status: 400 | 403 }
  | { ok: false; reason: 'rate_limited'; status: 429; retryAfterSec: number };

/** Side effects the Google callback runs after a sign-in (pending invitations, Claude, ntfy). */
export type AfterSignIn = (user: User, isNewUser: boolean) => void;

export async function verifyEmailLogin(
  env: EmailLoginEnv,
  input: VerifyInput,
  afterSignIn: AfterSignIn,
  nowMs: number = Date.now(),
): Promise<VerifyOutcome> {
  const db = env.DB;
  const log = securityLogger(env, input);
  if (input.ip && !(await hitRateLimit(db, `email_verify:ip:${ipRateKey(input.ip)}`, HOUR, EMAIL_LOGIN_LIMITS.verifiesPerIpHour, nowMs))) {
    log('email_code.rate_limited', { pathClass: 'ip_hour', status: 429, detail: { step: 'verify' } });
    return { ok: false, reason: 'rate_limited', status: 429, retryAfterSec: retryAfter(HOUR, nowMs) };
  }
  // Reserve this try for the address FIRST, in one atomic statement: every verify counts (right, wrong,
  // no code), so parallel guesses can't race past the daily cap — and an unknown address counts alike.
  const who = await addressKey(input.email);
  if (!(await hitRateLimit(db, `email_verify:day:${who}`, DAY, EMAIL_LOGIN_LIMITS.verifiesPerEmailDay, nowMs))) {
    log('email_code.rate_limited', { pathClass: 'email_day', status: 429, detail: { step: 'verify' } });
    return { ok: false, reason: 'rate_limited', status: 429, retryAfterSec: retryAfter(DAY, nowMs) };
  }
  const fail = (why: string): VerifyOutcome => {
    log('email_code.verify_failed', { pathClass: why, status: 400 });
    return { ok: false, reason: 'invalid_code', status: 400 };
  };

  // Take one try BEFORE comparing, atomically: racing guesses can't exceed the limit.
  const row = await db
    .prepare(
      `UPDATE email_login_codes SET attempts = attempts + 1
       WHERE email = ? AND app = ? AND attempts < ? AND expires_at > ?
       RETURNING code_hash, salt, invite_id, attempts`,
    )
    .bind(input.email, input.app, EMAIL_CODE_MAX_ATTEMPTS, nowMs)
    .first<{ code_hash: string; salt: string; invite_id: string | null; attempts: number }>();
  if (!row) return fail('no_live_code');

  const tried = await hashLoginCode(env, { salt: row.salt, email: input.email, app: input.app, challenge: input.challenge, code: input.code });
  if (!safeEqualHex(tried, row.code_hash)) {
    // Every wrong try runs the same statement (no timing difference): it deletes THIS code only once
    // its tries are used up — the 5th wrong one kills it (a newer code may already exist).
    const dead = await db
      .prepare('DELETE FROM email_login_codes WHERE email = ? AND app = ? AND code_hash = ? AND attempts >= ?')
      .bind(input.email, input.app, row.code_hash, EMAIL_CODE_MAX_ATTEMPTS)
      .run();
    if ((dead.meta?.changes ?? 0) > 0) log('email_code.locked', { status: 400 });
    return fail('wrong_code');
  }
  // Single use: the DELETE that reads it is the claim — of two racing correct verifies, one wins.
  const claimed = await db
    .prepare('DELETE FROM email_login_codes WHERE email = ? AND app = ? AND code_hash = ? RETURNING invite_id')
    .bind(input.email, input.app, row.code_hash)
    .first<{ invite_id: string | null }>();
  if (!claimed) return fail('raced');

  const inviteToken = isPlausibleInviteToken(claimed.invite_id) ? claimed.invite_id : null;
  const isAdmin = isAdminAddress(env, input.email);
  let user: User;
  let isNewUser = false;
  let path = '';
  const existing = await findUserByEmail(db, input.email, input.app);
  if (existing && !mayUseEmailCode(existing)) return fail('system_account'); // never e-mailed a code; defence in depth
  if (existing) {
    await db
      .prepare(`UPDATE users SET last_login_at = datetime('now'), is_admin = CASE WHEN ? = 1 THEN 1 ELSE is_admin END WHERE id = ?`)
      .bind(isAdmin ? 1 : 0, existing.id)
      .run();
    const fresh = await db.prepare('SELECT * FROM users WHERE id = ?').bind(existing.id).first<User>();
    user = fresh ? withAccountEmail(fresh) : existing;
    // Like Google: an existing account is never connected by a /join link alone — it lands back on
    // the join page, where "Accept as <name>" is an explicit choice. (The Spanish app has no /join.)
    if (inviteToken && input.app === 'zh') path = `/join/${encodeURIComponent(inviteToken)}`;
  } else {
    // Re-decided now: an invite may have been revoked / used up in the last 10 minutes.
    const resolution = await resolveSignup(db, { email: input.email }, { inviteToken, adminEmail: env.ADMIN_EMAIL, emailVerified: true, app: input.app });
    if (resolution.kind === 'denied') {
      log('email_code.unknown_email', { pathClass: resolution.reason, status: 403, detail: { step: 'verify' } });
      return { ok: false, reason: 'invite_only', status: 403 };
    }
    // The invite's use is taken BEFORE the account exists, atomically (two people, one last use).
    if (resolution.kind === 'invite' && !(await claimInviteUse(db, resolution.invite.id))) {
      return { ok: false, reason: 'invite_only', status: 403 };
    }
    user = await createEmailUser(db, input.email, isAdmin, input.app);
    isNewUser = true;
    if (resolution.kind === 'invite') {
      await redeemInvite(db, user, resolution.invite, { useClaimed: true }).catch((err) => {
        console.error('[email-login] redeem invite failed:', err instanceof Error ? err.message : err);
      });
    }
    await markAccessRequestApprovedByEmail(db, input.email, input.app).catch(() => {});
  }
  afterSignIn(user, isNewUser);
  const authCode = await createAuthCode(db, user.id, input.challenge, input.client, nowMs);
  return { ok: true, authCode, user, isNewUser, path };
}

/**
 * A brand-new account for a proven address, in one app (no Google id; a later Google sign-in with the
 * same verified address links it). A zh row keeps the address in `email`; an es row in `app_email`
 * with `email` NULL and the Spanish app's languages — exactly like `createUser` (services/auth.ts).
 */
export async function createEmailUser(db: D1Database, email: string, isAdmin: boolean, app: SignInApp = 'zh'): Promise<User> {
  const id = crypto.randomUUID();
  if (app === 'es') {
    await db
      .prepare(`INSERT INTO users (id, email, app, app_email, study_lang, support_lang, role, is_admin, last_login_at)
                VALUES (?, NULL, 'es', ?, ?, ?, 'student', ?, datetime('now'))`)
      .bind(id, email, APP_LANGUAGES.es.study_lang, APP_LANGUAGES.es.support_lang, isAdmin ? 1 : 0)
      .run();
  } else {
    await db
      .prepare(`INSERT INTO users (id, email, role, is_admin, last_login_at) VALUES (?, ?, 'student', ?, datetime('now'))`)
      .bind(id, email, isAdmin ? 1 : 0)
      .run();
  }
  return withAccountEmail((await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<User>())!);
}
