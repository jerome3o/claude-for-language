/**
 * The MCP server's lines in the security log (docs/ANALYTICS.md "Security log & weekly report";
 * rows and SQL in shared/security/log.ts — the same table the API worker writes). One kind,
 * `mcp_oauth.failed`, with the reason as path_class:
 *   refused       — a Google account with no app account (sign-up is invite-only) — e-mail kept
 *   state_invalid — the Google callback without this browser's binding cookie / an expired step
 *   bad_request   — an /authorize request the provider refused
 *   google_failed — Google's token exchange / userinfo failed
 * Never throws, never blocks the page: the write goes to waitUntil.
 */
import { buildSecurityRow, writeSecurityRow } from '../../../shared/security/log';
import type { Env } from '../types.js';

export type McpOAuthFailure = 'refused' | 'state_invalid' | 'bad_request' | 'google_failed';

interface HonoLike {
  env: Pick<Env, 'DB'>;
  req: { raw: Request };
  executionCtx?: { waitUntil(p: Promise<unknown>): void };
}

export function recordMcpOAuthFailure(c: HonoLike, reason: McpOAuthFailure, email?: string | null): void {
  try {
    const req = c.req.raw;
    const cf = ((req as unknown as { cf?: Record<string, unknown> }).cf ?? {}) as Record<string, unknown>;
    const row = buildSecurityRow({
      kind: 'mcp_oauth.failed',
      at: Date.now(),
      ip: req.headers.get('CF-Connecting-IP'),
      country: typeof cf.country === 'string' ? cf.country : null,
      asn: typeof cf.asn === 'number' ? cf.asn : null,
      asOrg: typeof cf.asOrganization === 'string' ? cf.asOrganization : null,
      userAgent: req.headers.get('User-Agent'),
      method: req.method,
      path: new URL(req.url).pathname,
      pathClass: reason,
      email: email ?? null,
      app: 'mcp',
    });
    const write = writeSecurityRow(c.env.DB, row).catch((err) => {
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
