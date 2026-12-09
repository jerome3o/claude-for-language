/**
 * Sign in with an e-mail code (docs/AUTH.md "Sign in with an e-mail code") — the rules every app and the
 * worker share. Google sign-in is blocked in mainland China; this is the alternative.
 *
 *   1. `POST /api/auth/email/start { email, challenge, invite?, app? }` → ALWAYS `{ ok: true, message }`
 *      (the same neutral answer whether or not the address may sign in: no account enumeration).
 *      A 6-digit code is e-mailed only when the address is admitted (the same gate as Google sign-in).
 *   2. `POST /api/auth/email/verify { email, code, challenge, app? }` → `{ code: <one-time code>, path }`.
 *   3. `POST /api/auth/exchange { code, verifier }` → the session — the SAME exchange Google sign-in ends
 *      with, so sessions, renewal, the signed-out state and the account-switch rules are identical.
 *
 * Pure (no DOM, no crypto). The Lab app's port is android-lab/app/…/data/EmailSignIn.kt.
 */

export const EMAIL_START_PATH = '/api/auth/email/start';
export const EMAIL_VERIFY_PATH = '/api/auth/email/verify';

/** Digits in a code. */
export const EMAIL_CODE_LENGTH = 6;
/** A code lives this long. */
export const EMAIL_CODE_TTL_MS = 10 * 60 * 1000;
/** Wrong tries a code survives; the 5th wrong one kills it. */
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
/** The sign-in screen offers "Send a new code" after this long. */
export const EMAIL_RESEND_AFTER_MS = 60 * 1000;

/** The one answer `start` gives, admitted or not. */
export const EMAIL_START_NEUTRAL_MESSAGE =
  "If this address can sign in, we've sent a code to it. It can take a minute to arrive — check your spam folder too.";

/**
 * Which app's account the address is looked up in (docs/SPANISH_APP.md "Accounts": one account per
 * (e-mail, app)). 'zh' = this app (web, Lab); 'es' = the Spanish app for Chinese speakers.
 */
export type SignInApp = 'zh' | 'es';
export const DEFAULT_SIGN_IN_APP: SignInApp = 'zh';
/** Apps this server signs in with an e-mail code. */
export const EMAIL_SIGN_IN_APPS: readonly SignInApp[] = ['zh', 'es'];

/** The address as typed, trimmed and lower-cased. The ONLY form the server compares or stores. */
export function normalizeSignInEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

/** Special-use / reserved top-level domains (RFC 2606, RFC 6761, RFC 6762): no real mailbox lives there. */
export const RESERVED_EMAIL_TLDS: readonly string[] = ['local', 'test', 'invalid', 'example', 'localhost'];

/**
 * A plausible address after normalising: one `@`, something on both sides, a dot in the domain,
 * no spaces / control characters / quotes / angle brackets, ≤ 254 characters.
 * Deliberately simple: the mailbox proves itself by receiving the code.
 */
export function isPlausibleEmail(email: string): boolean {
  if (!email || email.length > 254) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f"<>(),;:\\[\]]/.test(email)) return false;
  const at = email.indexOf('@');
  if (at < 1 || at !== email.lastIndexOf('@')) return false;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length > 64 || domain.length < 3) return false;
  if (!domain.includes('.') || domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) return false;
  // A reserved TLD (claude@system.local is the built-in Claude account): nobody reads that mailbox.
  if (RESERVED_EMAIL_TLDS.includes(domain.slice(domain.lastIndexOf('.') + 1))) return false;
  return true;
}

/** What a person typed into the code field, as the 6 digits (spaces / dashes dropped), or null. */
export function cleanEmailCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[\s-]/g, '');
  return new RegExp(`^\\d{${EMAIL_CODE_LENGTH}}$`).test(digits) ? digits : null;
}

/** `app` from a request: absent → the default; anything this server doesn't sign in with → null. */
export function parseSignInApp(raw: unknown): SignInApp | null {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_SIGN_IN_APP;
  return typeof raw === 'string' && (EMAIL_SIGN_IN_APPS as readonly string[]).includes(raw) ? (raw as SignInApp) : null;
}

/** Why `verify` refused (its `reason`). */
export type EmailVerifyReason = 'invalid_request' | 'invalid_code' | 'invite_only' | 'rate_limited' | 'unavailable';

/** A refusal as a sentence for the sign-in screen (web + Lab say the same). */
export function emailSignInErrorMessage(reason: string | null | undefined): string {
  switch (reason) {
    case 'invalid_request':
      return 'Check the e-mail address and try again.';
    case 'invalid_code':
      return "That code didn't work. Check the latest e-mail, or send a new code.";
    case 'invite_only':
      return "This address can't sign in yet. Ask your tutor for their invite link.";
    case 'rate_limited':
      return 'Too many tries for now. Please wait a few minutes and try again.';
    case 'network':
      return "Couldn't reach the server — check your connection and try again.";
    case 'unavailable':
    default:
      return 'Signing in with an e-mail code isn’t working right now. Please try again later.';
  }
}

/** Seconds left before "Send a new code" (0 = now). */
export function resendSecondsLeft(sentAtMs: number | null, nowMs: number): number {
  if (sentAtMs == null) return 0;
  return Math.max(0, Math.ceil((sentAtMs + EMAIL_RESEND_AFTER_MS - nowMs) / 1000));
}
