/**
 * `recordSecurityEvent` — THE way the worker writes the security log (docs/ANALYTICS.md
 * "Security log & weekly report"; rows, kinds and the SQL in shared/security/log.ts).
 *
 * STABLE API (other features call it — e.g. the e-mail-code sign-in):
 *
 *   recordSecurityEvent(env, ctx, {
 *     kind: 'email_code.verify_failed',   // a SecurityKind
 *     request: c.req.raw,                 // ip / country / ASN / user agent / method / path come from it
 *     email: 'someone@example.com',       // or userId — the aggregate's subject
 *     pathClass: 'wrong_code',            // optional sub-kind (a reason, a route…)
 *     status: 400,                        // optional
 *     detail: { attempts: 3 },            // optional, primitives only; secret-looking keys are dropped
 *   });
 *
 * - NEVER throws and never blocks the response: the D1 write goes to `ctx.waitUntil` (or runs
 *   detached when there is no ctx); every failure is swallowed (one console.warn).
 * - Never pass codes, tokens, cookies, verifiers or request bodies — the row has no place for
 *   them and `sanitizeDetail` drops such keys anyway.
 * - High-volume kinds (`COALESCED_KINDS`) are written at most once per aggregate every 10 s per
 *   isolate; the hits held back ride on the next write (counts are approximate by design).
 *
 * In a Hono handler: `recordSecurityEvent(c.env, securityCtx(c), { kind, request: c.req.raw, … })`,
 * or `recordFromContext(c, { kind, … })`.
 */
import type { Context } from 'hono';
import {
  COALESCED_KINDS,
  SECURITY_COALESCE_MS,
  SECURITY_MAX_ROWS_PER_DAY,
  SECURITY_RETENTION_DAYS,
  addDays,
  aggKeyOf,
  buildSecurityRow,
  utcDay,
  writeSecurityRow,
  type SecurityKind,
  type SecurityRow,
} from '@shared/security/log';

export type { SecurityKind } from '@shared/security/log';

export interface SecurityEventInput {
  kind: SecurityKind;
  /** The request: CF-Connecting-IP, cf.country / asn / asOrganization, User-Agent, method, path. */
  request?: Request | null;
  /** Overrides for what `request` would give (e.g. the path a CSP report was about). */
  ip?: string | null;
  path?: string | null;
  method?: string | null;
  status?: number | null;
  pathClass?: string | null;
  userId?: string | null;
  email?: string | null;
  app?: string | null;
  detail?: Record<string, unknown> | null;
}

export interface WaitUntilCtx {
  waitUntil(promise: Promise<unknown>): void;
}

type LogEnv = { DB?: D1Database } | null | undefined;

interface RecordOptions {
  now?: number;
  maxRowsPerDay?: number;
}

/** Per isolate: when each high-volume aggregate was last written + the hits held back since. */
const held = new Map<string, { lastWriteAt: number; pending: number }>();

/** Tests: forget the held-back counts. */
export function resetSecurityLog(): void {
  held.clear();
}

/** The request facts the log keeps (Cloudflare's `cf` object is absent in dev / tests). */
export function requestFacts(req: Request | null | undefined): {
  ip: string | null; country: string | null; asn: number | null; asOrg: string | null; userAgent: string | null; method: string | null; path: string | null;
} {
  if (!req) return { ip: null, country: null, asn: null, asOrg: null, userAgent: null, method: null, path: null };
  const cf = ((req as unknown as { cf?: Record<string, unknown> }).cf ?? {}) as Record<string, unknown>;
  let path: string | null = null;
  try {
    path = new URL(req.url).pathname;
  } catch {
    path = null;
  }
  return {
    ip: req.headers.get('CF-Connecting-IP') || req.headers.get('X-Real-IP') || null,
    country: typeof cf.country === 'string' ? cf.country : null,
    asn: typeof cf.asn === 'number' ? cf.asn : null,
    asOrg: typeof cf.asOrganization === 'string' ? cf.asOrganization : null,
    userAgent: req.headers.get('User-Agent'),
    method: req.method,
    path,
  };
}

/**
 * The row to write now with how many hits, or null when this hit is held back (a high-volume
 * aggregate written less than `SECURITY_COALESCE_MS` ago in this isolate).
 */
function takeHits(row: SecurityRow, now: number): number | null {
  if (!COALESCED_KINDS.has(row.kind)) return 1;
  const key = aggKeyOf(row);
  const h = held.get(key);
  if (h && now - h.lastWriteAt < SECURITY_COALESCE_MS) {
    h.pending += 1;
    return null;
  }
  const count = 1 + (h?.pending ?? 0);
  if (held.size > 2000) held.clear();
  held.set(key, { lastWriteAt: now, pending: 0 });
  return count;
}

export function recordSecurityEvent(env: LogEnv, ctx: WaitUntilCtx | null | undefined, event: SecurityEventInput, opts: RecordOptions = {}): void {
  try {
    const db = env?.DB;
    if (!db || !event?.kind) return;
    const now = opts.now ?? Date.now();
    const facts = requestFacts(event.request);
    const row = buildSecurityRow({
      kind: event.kind,
      at: now,
      ip: event.ip ?? facts.ip,
      country: facts.country,
      asn: facts.asn,
      asOrg: facts.asOrg,
      userAgent: facts.userAgent,
      method: event.method ?? facts.method,
      path: event.path ?? facts.path,
      pathClass: event.pathClass,
      status: event.status,
      userId: event.userId,
      email: event.email,
      app: event.app,
      detail: event.detail,
    });
    const count = takeHits(row, now);
    if (count === null) return;
    const write = writeSecurityRow(db, row, count, opts.maxRowsPerDay ?? SECURITY_MAX_ROWS_PER_DAY).catch((err) => {
      console.warn('[security-log] write failed:', err instanceof Error ? err.message : 'unknown');
    });
    if (ctx) {
      try {
        ctx.waitUntil(write);
      } catch {
        // no execution context: the write runs detached
      }
    }
  } catch (err) {
    try {
      console.warn('[security-log] record failed:', err instanceof Error ? err.message : 'unknown');
    } catch {
      // never throw
    }
  }
}

/** Hono's `c.executionCtx` throws when there is none (tests): this returns null instead. */
export function securityCtx(c: Context): WaitUntilCtx | null {
  try {
    return c.executionCtx;
  } catch {
    return null;
  }
}

/** `recordSecurityEvent` from a Hono handler / middleware (request, env and ctx from `c`). */
export function recordFromContext(c: Context, event: Omit<SecurityEventInput, 'request'> & { request?: Request | null }): void {
  try {
    const user = c.get('user') as { id?: string; email?: string | null } | undefined;
    recordSecurityEvent(c.env as LogEnv, securityCtx(c), {
      request: c.req.raw,
      userId: user?.id ?? null,
      ...event,
    });
    // The status-based middleware (services/security/middleware.ts) skips a request already logged.
    c.set('securityRecorded', true);
  } catch {
    // never throw
  }
}

/** Retention: delete days older than 90 (the daily cron). Returns rows deleted. */
export async function pruneSecurityEvents(db: D1Database, now: number, days = SECURITY_RETENTION_DAYS): Promise<number> {
  const cutoff = addDays(utcDay(now), -days);
  const res = await db.prepare('DELETE FROM security_events WHERE day < ?').bind(cutoff).run();
  return Number(res.meta?.changes ?? 0);
}

declare module 'hono' {
  interface ContextVariableMap {
    /** Set once a handler wrote this request's security event (the middleware then adds none). */
    securityRecorded: boolean;
  }
}
