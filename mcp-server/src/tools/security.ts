/**
 * Security & health tools (docs/ANALYTICS.md "Security log & weekly report"), ADMIN ONLY:
 * the weekly report on demand and the raw security-log rows behind it. Both call the main
 * API as the signed-in user; its adminMiddleware answers 403 to anyone else
 * (worker/src/routes/security.ts).
 */
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { guard, jsonResult, textResult } from './context.js';

export function registerSecurityTools(ctx: ToolContext): void {
  const { server, api } = ctx;

  server.tool(
    'security_report',
    'ADMIN ONLY. The health & security report (the same one e-mailed every Monday) for the last `days` days, today included (default 7): "Things to look at" (rules that flag anomalies, each with a one-line explanation), Health (requests, 5xx rate + top erroring routes, failed background jobs, TTS providers, AI spend vs the daily cap, crash reports), Accounts & access (new accounts, sign-ins by method, access requests with country, refused sign-ins, invites) and Probing (top IPs / networks / countries by refused, 401, 403, unknown-route and 429 hits with the paths they tried, scanner paths, what is new compared with the period before). Plain text.',
    { days: z.number().int().min(1).max(90).optional().describe('How many days back, today included (default 7).') },
    async ({ days }) =>
      guard(async () => {
        const report = await api.get<{ text: string }>('/api/admin/security/report', { days: days ?? 7 });
        return textResult(report.text);
      })
  );

  server.tool(
    'security_events',
    'ADMIN ONLY. Raw rows of the security log behind security_report, newest first: one row per day + kind + IP + path class + account, with a hit `count`, country, network (as_org / asn), truncated user agent, the latest path (ids / tokens redacted), status, user id / e-mail when known and a small detail. Filter by `kind` (e.g. "signin.refused", "probe.not_found", or a prefix like "email_code." / "auth.*"), `ip` or `email`. Kept 90 days.',
    {
      kind: z.string().min(1).max(40).optional(),
      ip: z.string().min(1).max(64).optional(),
      email: z.string().min(3).max(254).optional(),
      days: z.number().int().min(1).max(90).optional(),
      limit: z.number().int().min(1).max(500).optional(),
    },
    async ({ kind, ip, email, days, limit }) =>
      guard(async () => jsonResult(await api.get('/api/admin/security/events', { kind, ip, email, days, limit })))
  );
}
