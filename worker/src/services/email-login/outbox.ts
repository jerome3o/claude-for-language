/**
 * E2E only (E2E_TEST_MODE === 'true'): the sign-in code that WOULD have been e-mailed, kept in this
 * isolate's memory so `POST /api/test/email-code` (routes/test-auth.ts, local + E2E only) can hand it
 * to a spec. Nothing is ever put here outside test mode (services/email-login/index.ts checks first).
 */
const outbox = new Map<string, { code: string; at: number }>();

export function e2eOutboxPut(email: string, code: string): void {
  if (outbox.size > 1000) outbox.clear();
  outbox.set(email, { code, at: Date.now() });
}

/** The last code "sent" to this address (null = none). */
export function e2eOutboxTake(email: string): { code: string; at: number } | null {
  return outbox.get(email) ?? null;
}

/** Tests only. */
export function e2eOutboxClear(): void {
  outbox.clear();
}
