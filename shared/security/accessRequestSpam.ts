/**
 * Access requests that look like automated sign-ups (docs/AUTH.md "Invite-only sign-up" → "Likely bots").
 *
 * Since late Nov 2026 a steady trickle of Google sign-ins with no invite has come from addresses of one
 * generated shape: `<first name><last name>.<5 digits>@gmail.com`, a plausible full name, one attempt each
 * (Google does verify these addresses: they are real, freshly made accounts). A request of that shape is a
 * "likely bot": it is still stored and listed (separately, never deleted, never dismissed automatically),
 * but the admin is not pinged for it and the weekly report counts it apart. Deliberately narrow — a person
 * caught by it still shows up under "Likely bots" and can be approved like any other request.
 *
 * Pure; used by the worker (the sign-in ping, GET /api/admin/access-requests, the weekly report).
 */
export type AccessRequestSpamReason = 'generated_address';

/** Explanations for the admin page / MCP / report. */
export const ACCESS_REQUEST_SPAM_LABEL: Record<AccessRequestSpamReason, string> = {
  generated_address: 'address of a generated shape (name.12345@gmail.com)',
};

const GOOGLE_MAIL = new Set(['gmail.com', 'googlemail.com']);
/** letters, a dot, exactly five digits: the generated local part. */
const GENERATED_LOCAL = /^[a-z]{4,}\.\d{5}$/;

/** Why this request looks automated, or null. */
export function accessRequestSpamReason(req: { email: string | null | undefined }): AccessRequestSpamReason | null {
  const email = (req.email ?? '').trim().toLowerCase();
  const at = email.lastIndexOf('@');
  if (at <= 0) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (GOOGLE_MAIL.has(domain) && GENERATED_LOCAL.test(local)) return 'generated_address';
  return null;
}
