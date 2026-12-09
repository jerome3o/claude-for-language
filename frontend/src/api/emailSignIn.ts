/**
 * Sign in with an e-mail code — the two public calls (shared/auth/emailSignIn.ts, worker routes/auth-email.ts).
 * No session is sent (there is none yet). Every refusal comes back as `{ reason }` for
 * `emailSignInErrorMessage`; a failed fetch is `network`.
 */
import { EMAIL_START_PATH, EMAIL_VERIFY_PATH } from '@shared/auth/emailSignIn';
import { API_BASE } from './client';

export type EmailStartResult = { ok: true; message: string } | { ok: false; reason: string };
export type EmailVerifyResult = { ok: true; code: string; path: string } | { ok: false; reason: string };

async function postJson(path: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> } | null> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: ((await res.json().catch(() => ({}))) ?? {}) as Record<string, unknown> };
  } catch {
    return null;
  }
}

function reasonOf(r: { status: number; body: Record<string, unknown> }): string {
  if (typeof r.body.reason === 'string') return r.body.reason;
  return r.status === 429 ? 'rate_limited' : 'unavailable';
}

export async function startEmailSignIn(input: { email: string; challenge: string; invite?: string | null }): Promise<EmailStartResult> {
  const r = await postJson(EMAIL_START_PATH, { email: input.email, challenge: input.challenge, ...(input.invite ? { invite: input.invite } : {}) });
  if (!r) return { ok: false, reason: 'network' };
  if (r.status === 200 && r.body.ok === true) return { ok: true, message: String(r.body.message ?? '') };
  return { ok: false, reason: reasonOf(r) };
}

export async function verifyEmailSignIn(input: { email: string; code: string; challenge: string }): Promise<EmailVerifyResult> {
  const r = await postJson(EMAIL_VERIFY_PATH, { email: input.email, code: input.code, challenge: input.challenge, client: 'web' });
  if (!r) return { ok: false, reason: 'network' };
  if (r.status === 200 && typeof r.body.code === 'string') return { ok: true, code: r.body.code, path: typeof r.body.path === 'string' ? r.body.path : '' };
  return { ok: false, reason: reasonOf(r) };
}
