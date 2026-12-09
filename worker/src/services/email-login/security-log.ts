/**
 * Security events of e-mail-code sign-in — a STAND-IN with exactly the signature of the security log's
 * `recordSecurityEvent(env, ctx, { kind, request, email, pathClass, status, detail })`
 * (`worker/src/services/security/log.ts`, PR #890, branch claude/security-weekly-report, which already
 * defines the `email_code.*` kinds).
 *
 * TODO(security-log): when #890 is on main, replace the import in services/email-login/index.ts with
 * `import { recordSecurityEvent } from '../security/log'` and delete this file. Nothing else changes.
 *
 * Until then each event is ONE structured log line (kind + pathClass + status only — never the address,
 * the IP, the code, the challenge or the invite token) and the last events are kept for tests.
 */
export type EmailCodeSecurityKind =
  | 'email_code.sent'
  | 'email_code.verify_failed'
  | 'email_code.locked'
  | 'email_code.rate_limited'
  | 'email_code.unknown_email';

/** The fields of #890's `SecurityEventInput` this feature uses (same names, same types). */
export interface SecurityEventInput {
  kind: EmailCodeSecurityKind;
  /** The request: the real log reads CF-Connecting-IP / country / ASN / user agent / path from it. */
  request?: Request | null;
  /** The aggregate's subject ("wrong codes for one e-mail", "one IP, many accounts"). */
  email?: string | null;
  userId?: string | null;
  pathClass?: string | null;
  status?: number | null;
  app?: string | null;
  detail?: Record<string, unknown> | null;
}

export interface WaitUntilCtx {
  waitUntil(promise: Promise<unknown>): void;
}

/** Test hook: the events recorded in this isolate. */
export const recordedSecurityEvents: SecurityEventInput[] = [];

export function recordSecurityEvent(_env: unknown, _ctx: WaitUntilCtx | null | undefined, event: SecurityEventInput): void {
  try {
    if (recordedSecurityEvents.length > 200) recordedSecurityEvents.splice(0, recordedSecurityEvents.length);
    recordedSecurityEvents.push(event);
    console.log(JSON.stringify({ type: 'security', kind: event.kind, path_class: event.pathClass ?? null, status: event.status ?? null }));
  } catch {
    /* logging must never break sign-in */
  }
}
