/**
 * The status-based half of the security log (docs/ANALYTICS.md "Security log & weekly report"):
 * mounted on every request (`app.use('*')`, right after the request log), it looks at the
 * response AFTER the handler ran and records
 * - the health counters: every request by status class, every 5xx by route pattern;
 * - at most one security kind: a request for a route that does not exist (`probe.not_found`,
 *   classified by scanner family), a bad signed link / feed token, an invite token that does
 *   not work, a 401 / 403 on /api/admin/*, a 401 (no / bad session), a 403, a 429.
 * A handler that already wrote a more specific event (cost guard, sign-in) sets
 * `securityRecorded` and is skipped here. Never throws; the write is in waitUntil.
 */
import type { Context, MiddlewareHandler, Next } from 'hono';
import { classifyProbePath, isBenignPath, statusClass, type SecurityKind } from '@shared/security/log';
import { routePattern } from '../analytics/request-log';
import { recordSecurityEvent, securityCtx } from './log';

/** Public routes whose credential is a token / signature in the URL (signed media, feeds, unsubscribe). */
const TOKEN_ROUTE = /^\/api\/(audio|podcast|podcast-source|user-audio-source|user-audio-media|user-video-media|conversation-audio|email)\//;
/** The podcast feed answers 404 to a wrong token (it never says whether a feed exists). */
const FEED_ROUTE = /^\/api\/podcast\/:token\//;

export interface Classified {
  kind: SecurityKind;
  pathClass: string;
}

/**
 * Which security kind a finished request is (null = nothing to record). Pure.
 * `route` = the matched route pattern ('*' = only the SPA catch-all, 'unmatched' = nothing).
 */
export function classifyResponse(input: { method: string; path: string; route: string; status: number; hasBearer: boolean }): Classified | null {
  const { method, path, route, status, hasBearer } = input;
  if (method === 'OPTIONS') return null;
  // A route nothing serves (the catch-all `app.get('*')` answers any GET with 200, so it counts too).
  if (route === 'unmatched' || route === '*') {
    if (isBenignPath(path)) return null;
    // `api_unknown` with a user id is usually an old app build calling an endpoint that is gone.
    const family = classifyProbePath(path) ?? (path.startsWith('/api/') ? 'api_unknown' : 'other');
    return { kind: 'probe.not_found', pathClass: family };
  }
  if (TOKEN_ROUTE.test(route) && (status === 401 || status === 403 || (status === 404 && FEED_ROUTE.test(route)))) {
    return { kind: 'token.invalid', pathClass: route };
  }
  // 🤝 The in-person guest link: a wrong / old / ended token (docs/IN_PERSON_GAMES.md).
  if (route === '/api/play/join' && status === 404) return { kind: 'token.invalid', pathClass: route };
  // 🎉 …and the party games' (docs/PARTY_GAMES.md).
  if (route === '/api/party/join' && status === 404) return { kind: 'token.invalid', pathClass: route };
  // 🔗 A video-call guest link / credential that doesn't work (docs/VIDEO_CALLS.md "Guest links").
  if ((route === '/api/guest-calls/peek' || route === '/api/guest-calls/join') && status === 404) return { kind: 'token.invalid', pathClass: route };
  if (route.startsWith('/api/guest-calls/') && status === 401) return { kind: 'token.invalid', pathClass: route };
  if (route === '/api/invites/:id/public' && status === 404) return { kind: 'invite.invalid', pathClass: 'invalid' };
  if (route === '/api/invites/:id/redeem' && (status === 404 || status === 410 || status === 403)) {
    return { kind: 'invite.invalid', pathClass: status === 404 ? 'invalid' : status === 410 ? 'unusable' : 'email_mismatch' };
  }
  if (/^\/api\/admin(\/|$)/.test(path) && (status === 401 || status === 403)) return { kind: 'admin.denied', pathClass: route };
  if (status === 401) {
    // The web app asks /api/auth/me signed out all the time: only a REJECTED token counts there.
    if (!hasBearer) return path === '/api/auth/me' ? null : { kind: 'auth.no_session', pathClass: route };
    return { kind: 'auth.invalid_session', pathClass: route };
  }
  if (status === 403) return { kind: 'access.forbidden', pathClass: route };
  if (status === 429) return { kind: 'rate.limited', pathClass: route };
  return null;
}

/**
 * What a thrown error was, for the http.5xx row's detail (`{ error }`), so the weekly report can say WHY a
 * route failed — Dec 2026's had 150 server errors and no way to tell them apart without the Workers logs.
 * The error's name and message with everything that could be data taken out: quoted text, numbers, ids,
 * e-mail addresses and URLs; anything not plain ASCII (learner text) dropped. At most 80 characters.
 */
export function serverErrorClass(err: unknown): string | null {
  if (!err) return null;
  const name = err instanceof Error ? err.name || 'Error' : typeof err;
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return `${name}: ${cleanErrorText(String(message))}`.slice(0, 80);
}

/**
 * An error message with everything that could be data taken out (quoted text, numbers, ids, e-mail addresses,
 * URLs; anything not plain ASCII — learner text — becomes "…"). Pure; also used by the weekly report for the
 * stored error texts of failed background jobs.
 */
export function cleanErrorText(message: string): string {
  return String(message)
    .replace(/https?:\/\/\S+/g, '<url>')
    .replace(/[^\s"'<>@]+@[^\s"'<>@]+/g, '<email>')
    .replace(/"[^"]*"|'[^']*'|`[^`]*`|“[^”]*”|「[^」]*」/g, '<q>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\b\d+\b/g, '#')
    .replace(/[^\x20-\x7e]+/g, '…')
    .replace(/\s+/g, ' ')
    .trim();
}

export const securityLog: MiddlewareHandler = async (c: Context, next: Next) => {
  await next();
  try {
    const status = c.res.status;
    const route = routePattern(c);
    const ctx = securityCtx(c);
    const env = c.env as { DB?: D1Database } | undefined;
    const user = c.get('user') as { id?: string; email?: string | null } | undefined;
    recordSecurityEvent(env, ctx, { kind: 'http.request', ip: '', pathClass: statusClass(status), request: null, path: null });
    if (status >= 500) {
      // A handler that threw (Hono's default 500): what it threw, so the report can say why.
      const error = serverErrorClass(c.error);
      recordSecurityEvent(env, ctx, { kind: 'http.5xx', ip: '', pathClass: `${c.req.method} ${route}`, request: null, path: null, status, detail: error ? { error } : null });
    }
    if (c.get('securityRecorded')) return;
    const found = classifyResponse({
      method: c.req.method,
      path: c.req.path,
      route,
      status,
      hasBearer: (c.req.header('Authorization') ?? '').startsWith('Bearer '),
    });
    if (!found) return;
    recordSecurityEvent(env, ctx, {
      kind: found.kind,
      pathClass: found.pathClass,
      request: c.req.raw,
      status,
      userId: user?.id ?? null,
      email: found.kind === 'admin.denied' ? user?.email ?? null : null,
    });
  } catch {
    // the security log must never break a response
  }
};
