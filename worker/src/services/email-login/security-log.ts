/**
 * Security events of e-mail-code sign-in — the call sites for the security-event log + weekly report
 * (being built on branch claude/security-weekly-report, likely `recordSecurityEvent(env, …)`).
 *
 * TODO(security-log): when that helper lands, call it from here (one place) and drop the console line.
 * Until then each event is ONE structured log line for Workers Observability.
 *
 * Events: email_code.sent · email_code.verify_failed · email_code.locked · email_code.rate_limited ·
 * email_code.unknown_email. Props are enums / booleans only — never the address, the code, the IP,
 * the invite token or the challenge.
 */
export type EmailCodeSecurityEvent =
  | 'email_code.sent'
  | 'email_code.verify_failed'
  | 'email_code.locked'
  | 'email_code.rate_limited'
  | 'email_code.unknown_email';

/** Test hook: the events recorded in this isolate (tests only read it). */
export const recordedSecurityEvents: Array<{ event: EmailCodeSecurityEvent; props: Record<string, string | boolean> }> = [];

export function recordSecurityEvent(
  _env: unknown,
  event: EmailCodeSecurityEvent,
  props: Record<string, string | boolean>,
): void {
  if (recordedSecurityEvents.length > 200) recordedSecurityEvents.splice(0, recordedSecurityEvents.length);
  recordedSecurityEvents.push({ event, props });
  try {
    console.log(JSON.stringify({ type: 'security', event, ...props }));
  } catch {
    /* logging must never break sign-in */
  }
}
