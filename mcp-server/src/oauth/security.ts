/**
 * The MCP server's lines in the security log (docs/ANALYTICS.md "Security log & weekly report";
 * rows and SQL in shared/security/log.ts — the same table the API worker writes). One kind,
 * `mcp_oauth.failed`, with the reason as path_class:
 *   refused       — a Google account with no app account (sign-up is invite-only) — e-mail kept
 *   state_invalid — the Google callback without this browser's binding cookie / an expired step
 *   bad_request   — an /authorize request the provider refused
 *   google_failed — Google's token exchange / userinfo failed
 * Never throws, never blocks the page: the write goes to waitUntil. Coalesced like the worker's
 * (`SecurityLogWriter`): a loop of failed attempts is at most one write per aggregate every 10 s.
 */
import { SecurityLogWriter, buildSecurityRow } from '../../../shared/security/log';
import type { Env, McpApp } from '../types.js';

export type McpOAuthFailure = 'refused' | 'state_invalid' | 'bad_request' | 'google_failed';

interface HonoLike {
  env: Pick<Env, 'DB'>;
  req: { raw: Request };
  executionCtx?: { waitUntil(p: Promise<unknown>): void };
}

/** Per isolate. */
let writer = new SecurityLogWriter();

/** Tests. */
export function resetMcpSecurityLog(): void {
  writer = new SecurityLogWriter();
}

/**
 * `app`: which connector — 'mcp' (the Chinese app's `/mcp`, as before) or 'mcp-es' (the Spanish app's
 * `/es/mcp`); null = not known yet (a request refused before its resource was read).
 */
export function recordMcpOAuthFailure(c: HonoLike, reason: McpOAuthFailure, email?: string | null, app: McpApp | null = null, now = Date.now()): void {
  try {
    const req = c.req.raw;
    const cf = ((req as unknown as { cf?: Record<string, unknown> }).cf ?? {}) as Record<string, unknown>;
    const row = buildSecurityRow({
      kind: 'mcp_oauth.failed',
      at: now,
      ip: req.headers.get('CF-Connecting-IP'),
      country: typeof cf.country === 'string' ? cf.country : null,
      asn: typeof cf.asn === 'number' ? cf.asn : null,
      asOrg: typeof cf.asOrganization === 'string' ? cf.asOrganization : null,
      userAgent: req.headers.get('User-Agent'),
      method: req.method,
      path: new URL(req.url).pathname,
      pathClass: reason,
      email: email ?? null,
      app: app === 'es' ? 'mcp-es' : 'mcp',
    });
    const writes = writer.take(row, now);
    if (!writes.length) return;
    const write = writer.write(c.env.DB, writes, (err) => {
      console.warn('[mcp security-log] write failed:', err instanceof Error ? err.message : 'unknown');
    });
    let ctx: HonoLike['executionCtx'];
    try {
      ctx = c.executionCtx;
    } catch {
      ctx = undefined;
    }
    ctx?.waitUntil(write);
  } catch {
    // never throw
  }
}
