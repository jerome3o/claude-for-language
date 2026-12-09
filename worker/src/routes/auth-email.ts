/**
 * Sign in with an e-mail code (docs/AUTH.md "Sign in with an e-mail code", services/email-login):
 * - POST /api/auth/email/start  `{ email, challenge, invite?, app? }` → ALWAYS 200 `{ ok, message }` with
 *   the same neutral sentence (or 429 when a limit is hit — counted the same whether or not the address
 *   may sign in); the code is e-mailed in the background only to an admitted address.
 * - POST /api/auth/email/verify `{ email, code, challenge, app?, client? }` → `{ code, path }`: a one-time
 *   code for POST /api/auth/exchange (with the verifier this app kept). 400 `reason` invalid_request |
 *   invalid_code, 403 invite_only, 429 rate_limited.
 *
 * Mounted before the auth middleware (public). Never logs the address, the code or the challenge.
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env, User } from '../types';
import { parseAuthChallenge } from '../services/auth';
import { isPlausibleInviteToken } from '../db/invite-queries';
import { startEmailLogin, verifyEmailLogin } from '../services/email-login';
import { emailCostGuard } from '../middleware/cost-guard';
import { ipRateKey } from '../services/email-login/ip';
import { notifyNewUser } from '../services/notifications';
import { ensureClaudeRelationship, processPendingInvitations } from '../services/relationships';
import {
  EMAIL_START_NEUTRAL_MESSAGE,
  cleanEmailCode,
  emailSignInErrorMessage,
  isPlausibleEmail,
  normalizeSignInEmail,
  parseSignInApp,
} from '@shared/auth/emailSignIn';

const app = new Hono<{ Bindings: Env }>();

const NO_STORE = { 'Cache-Control': 'no-store' };

/** Cloudflare's client IP (it overwrites anything a client sends). Absent locally. */
function clientIp(c: Context<{ Bindings: Env }>): string | null {
  const ip = c.req.header('CF-Connecting-IP')?.trim();
  return ip && ip.length <= 64 ? ip : null;
}

function refuse(c: Context<{ Bindings: Env }>, status: 400 | 403 | 429 | 503, reason: string, retryAfterSec?: number) {
  const headers: Record<string, string> = { ...NO_STORE };
  if (retryAfterSec) headers['Retry-After'] = String(retryAfterSec);
  return c.json({ error: emailSignInErrorMessage(reason), reason }, status, headers);
}

/** Hono's executionCtx throws without one (unit tests): null then. */
function executionCtxOf(c: Context<{ Bindings: Env }>): { waitUntil(p: Promise<unknown>): void } | null {
  try {
    return c.executionCtx;
  } catch {
    return null;
  }
}

/** Run background work: awaited in E2E (a spec reads the code right after), else after the response. */
function runAfter(c: Context<{ Bindings: Env }>, work: Promise<unknown>): Promise<unknown> | null {
  if (c.env.E2E_TEST_MODE === 'true') return work;
  try {
    c.executionCtx.waitUntil(work);
  } catch {
    return work; // no execution context (unit tests): await it
  }
  return null;
}

app.post('/auth/email/start', async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  const email = normalizeSignInEmail(body?.email);
  const challenge = parseAuthChallenge(typeof body?.challenge === 'string' ? body.challenge : null);
  const signInApp = parseSignInApp(body?.app);
  if (!isPlausibleEmail(email) || !challenge || !signInApp) return refuse(c, 400, 'invalid_request');
  const invite = isPlausibleInviteToken(body?.invite) ? body.invite : null;
  const ip = clientIp(c);

  const guarded = await emailCostGuard(c, ip ? ipRateKey(ip) : null);
  if (guarded) return guarded;

  let outcome;
  try {
    outcome = await startEmailLogin(c.env, { email, challenge, app: signInApp, inviteToken: invite, ip, security: { request: c.req.raw, ctx: executionCtxOf(c) } });
  } catch (err) {
    console.error('[email-login] start refused:', err instanceof Error ? err.message : err);
    return refuse(c, 503, 'unavailable');
  }
  if (!outcome.ok) return refuse(c, 429, 'rate_limited', outcome.retryAfterSec);
  const waiting = runAfter(c, outcome.work);
  if (waiting) await waiting;
  return c.json({ ok: true, message: EMAIL_START_NEUTRAL_MESSAGE }, 200, NO_STORE);
});

app.post('/auth/email/verify', async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  const email = normalizeSignInEmail(body?.email);
  const code = cleanEmailCode(body?.code);
  const challenge = parseAuthChallenge(typeof body?.challenge === 'string' ? body.challenge : null);
  const signInApp = parseSignInApp(body?.app);
  if (!isPlausibleEmail(email) || !code || !challenge || !signInApp) return refuse(c, 400, 'invalid_request');
  const client = body?.client === 'lab' || body?.client === 'desktop' || body?.client === 'es' ? body.client : 'web';
  // The Spanish app's own client signs in to es accounts only, and nothing else does (authAppFor).
  if ((client === 'es') !== (signInApp === 'es')) return refuse(c, 400, 'invalid_request');

  const background: Promise<unknown>[] = [];
  const afterSignIn = (user: User, isNewUser: boolean) => {
    // What the Google callback runs after a sign-in (index.ts /api/auth/callback).
    if (isNewUser && c.env.NTFY_TOPIC && c.env.E2E_TEST_MODE !== 'true') background.push(notifyNewUser(c.env.NTFY_TOPIC, user).catch(() => {}));
    // The Chinese app's tutoring (relationships, the Claude tutor) is not part of the Spanish app.
    if (signInApp !== 'zh') return;
    background.push(processPendingInvitations(c.env.DB, user).catch((err) => console.error('[email-login] pending invitations failed:', err)));
    background.push(ensureClaudeRelationship(c.env.DB, user.id).catch((err) => console.error('[email-login] Claude relationship failed:', err)));
  };

  let outcome;
  try {
    outcome = await verifyEmailLogin(c.env, { email, code, challenge, app: signInApp, client, ip: clientIp(c), security: { request: c.req.raw, ctx: executionCtxOf(c) } }, afterSignIn);
  } catch (err) {
    console.error('[email-login] verify failed:', err instanceof Error ? err.message : err);
    return refuse(c, 503, 'unavailable');
  }
  if (!outcome.ok) return refuse(c, outcome.status, outcome.reason, outcome.status === 429 ? outcome.retryAfterSec : undefined);
  const waiting = runAfter(c, Promise.all(background));
  if (waiting) await waiting;
  console.log(JSON.stringify({ type: 'auth', event: 'email_code_signed_in', user_id: outcome.user.id, new_user: outcome.isNewUser, client }));
  return c.json({ code: outcome.authCode, path: outcome.path }, 200, NO_STORE);
});

export default app;
