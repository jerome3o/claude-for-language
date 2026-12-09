/**
 * The security log (docs/ANALYTICS.md "Security log & weekly report"): what the worker and the
 * MCP server write to the admin-only D1 table `security_events` (migration 0173) — refused
 * sign-ins, bad session tokens, 401 / 403 / 404 probes, rate limits, cost-guard trips, CSP
 * violations, invite and OAuth failures — and the per-day request / 5xx counters the weekly
 * health report reads.
 *
 * Pure (plus one SQL writer over a structural D1 interface), so the worker
 * (`worker/src/services/security/log.ts` — `recordSecurityEvent`) and the MCP server
 * (`mcp-server/src/oauth/security.ts`) write the same rows.
 *
 * NOT the analytics catalogue: this log carries IPs and e-mails, so it is admin-only, kept 90
 * days, and never holds codes, tokens, cookies, request bodies or full user agents.
 *
 * Every row is an AGGREGATE: one row per (UTC day, kind, ip, path class, subject) with a
 * `count`, so a scanner's 10,000 hits are one row, not 10,000. A day holds at most
 * `SECURITY_MAX_ROWS_PER_DAY` rows; past that, hits only bump that day's `log.overflow` row
 * (path_class = the kind that overflowed).
 */

export const SECURITY_KINDS = [
  // Health counters (ip '' — not per visitor): every request by status class, 5xx by route.
  'http.request',
  'http.5xx',
  // A 401 from the API: no session at all / a session token that is invalid or expired.
  'auth.no_session',
  'auth.invalid_session',
  // A 403 (not yours / not allowed in this app) and any 401 / 403 on /api/admin/* (non-admins).
  'access.forbidden',
  'admin.denied',
  // A request for a route that does not exist (path_class = the scanner family: wordpress, dotenv, vcs…).
  'probe.not_found',
  // A 429 from any limiter (cost-guard refusals are `cost_guard.trip` instead).
  'rate.limited',
  'cost_guard.trip',
  // A Content-Security-Policy violation report (path_class = "directive blocked-origin").
  'csp.violation',
  // Google sign-in: success (path_class = method:client), refused (not invited; = an access request).
  'signin.success',
  'signin.refused',
  // OAuth round trip: state cookie mismatch; Google error / missing params / failure.
  'oauth.state_mismatch',
  'oauth.error',
  // POST /api/auth/exchange refused (path_class = reason: invalid_code, expired, nonce_mismatch…).
  'auth.exchange_refused',
  // An invite token that is unknown / used / expired / revoked / for another e-mail.
  'invite.invalid',
  // A signed link / feed token / media token that is wrong or expired.
  'token.invalid',
  // The MCP server's OAuth (path_class = refused | state_invalid | bad_request | google_failed).
  'mcp_oauth.failed',
  // E-mail code sign-in (written by the e-mail-code login, docs/AUTH.md).
  'email_code.sent',
  'email_code.verify_failed',
  'email_code.locked',
  'email_code.rate_limited',
  'email_code.unknown_email',
  // The day's row cap was reached; path_class = the kind whose rows were dropped.
  'log.overflow',
] as const;

export type SecurityKind = (typeof SECURITY_KINDS)[number];

/** The kinds that count as someone poking at the service (the report's "Probing" section). */
export const PROBE_KINDS: readonly SecurityKind[] = [
  'auth.no_session',
  'auth.invalid_session',
  'access.forbidden',
  'admin.denied',
  'probe.not_found',
  'rate.limited',
  'invite.invalid',
  'token.invalid',
  'signin.refused',
  'oauth.state_mismatch',
  'auth.exchange_refused',
  'mcp_oauth.failed',
  'email_code.verify_failed',
  'email_code.unknown_email',
  'email_code.locked',
];

/**
 * High-volume kinds: an isolate writes one of these at most once per key every
 * `SECURITY_COALESCE_MS` and adds the hits it held back to the next write. Every other kind
 * (sign-ins, admin attempts, invite / OAuth failures, cost-guard trips, e-mail codes) is
 * written at once.
 */
export const COALESCED_KINDS: ReadonlySet<SecurityKind> = new Set<SecurityKind>([
  'http.request',
  'http.5xx',
  'auth.no_session',
  'auth.invalid_session',
  'access.forbidden',
  'probe.not_found',
  'rate.limited',
  'csp.violation',
  'token.invalid',
]);

export const SECURITY_MAX_ROWS_PER_DAY = 5000;
export const SECURITY_RETENTION_DAYS = 90;
export const SECURITY_COALESCE_MS = 10_000;
export const SECURITY_UA_MAX = 160;
const PATH_MAX = 120;
const DETAIL_MAX = 500;

/** Detail keys that could carry a secret are never stored, whatever the caller passes. */
const FORBIDDEN_DETAIL_KEYS = /(code|token|secret|password|passcode|cookie|verifier|challenge|session|authorization|otp|pin|body)/i;

export interface SecurityRow {
  day: string;
  kind: SecurityKind;
  ip: string;
  path_class: string;
  /** e-mail, else user id, else '' — part of the aggregate key. */
  subject: string;
  at: string;
  country: string | null;
  asn: number | null;
  as_org: string | null;
  user_agent: string | null;
  method: string | null;
  path: string | null;
  status: number | null;
  user_id: string | null;
  email: string | null;
  app: string | null;
  detail: string | null;
}

export interface SecurityRowInput {
  kind: SecurityKind;
  at: number;
  ip?: string | null;
  country?: string | null;
  asn?: number | null;
  asOrg?: string | null;
  userAgent?: string | null;
  method?: string | null;
  path?: string | null;
  pathClass?: string | null;
  status?: number | null;
  userId?: string | null;
  email?: string | null;
  app?: string | null;
  detail?: Record<string, unknown> | null;
}

export const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** `2026-12-07` + n days → `2026-12-0x`. */
export function addDays(day: string, n: number): string {
  return utcDay(Date.parse(`${day}T00:00:00.000Z`) + n * 86_400_000);
}

export function truncateUa(ua: string | null | undefined): string | null {
  if (!ua) return null;
  const clean = ua.replace(/[\u0000-\u001f]/g, ' ').trim();
  return clean ? clean.slice(0, SECURITY_UA_MAX) : null;
}

/**
 * The path as it may be stored: no query string, at most 120 characters, and every segment
 * that could be a token or an id (long runs of letters / digits / `-_`, e-mail addresses)
 * replaced — an invite token in `/api/invites/<token>/public` is a bearer secret.
 */
export function redactPath(path: string | null | undefined): string | null {
  if (!path) return null;
  let p = path.split(/[?#]/)[0];
  try {
    p = decodeURIComponent(p);
  } catch {
    // keep it encoded
  }
  const segs = p.split('/').map((s) => {
    if (s.includes('@')) return ':email';
    if (s.length >= 16 && /^[A-Za-z0-9_.~=+-]+$/.test(s) && /\d/.test(s)) return ':id';
    if (s.length >= 24 && /^[A-Za-z0-9_=+-]+$/.test(s)) return ':id';
    return s;
  });
  return segs.join('/').replace(/[\u0000-\u001f]/g, '').slice(0, PATH_MAX);
}

/** Scanner families for paths nothing here serves; null = not a known scanner path. */
const SCANNER_PATTERNS: [string, RegExp][] = [
  ['traversal', /(\.\.\/|\.\.\\|%2e%2e|\/etc\/passwd|\/proc\/self|win\.ini)/i],
  ['wordpress', /(\/wp-|\/wordpress|xmlrpc\.php|\/wp\/)/i],
  ['dotenv', /(^|\/)\.env(\.|$|\/)|\/env\.(js|json)$|\/config\.(json|ya?ml|php)$|\/settings\.py$/i],
  ['vcs', /(^|\/)\.(git|svn|hg|bzr|DS_Store)(\/|$)/i],
  ['cloud_creds', /(^|\/)\.(aws|ssh|docker|kube|npmrc|htpasswd|htaccess)|id_rsa|credentials(\.json)?$/i],
  ['phpmyadmin', /(phpmyadmin|\/pma\/|myadmin|adminer|\/mysql)/i],
  ['php', /\.php\d?($|\/)/i],
  ['admin_panel', /^\/(admin|administrator|manager|console|dashboard|panel|cpanel|webadmin|login\.(aspx|jsp|html?)|owa|ecp|remote|vpn|global-protect|sslvpn|portal)(\/|$|\.)/i],
  ['java_actuator', /(\/actuator|\/jolokia|\/solr|\/struts|\/jmx-console|\/invoker|\.action$|\.do$)/i],
  ['cgi', /(\/cgi-bin|\/boaform|\/HNAP1|\/GponForm|\/shell|\/setup\.cgi|\.cgi$|\/goform)/i],
  ['backup', /\.(sql|bak|old|orig|swp|backup|tar|tgz|gz|zip|rar|7z|db|sqlite3?)$/i],
  ['debug', /(\/server-status|\/server-info|\/debug|\/telescope|\/_profiler|\/phpinfo|\/info\.php|\/trace\.axd|\/elmah)/i],
];

export function classifyProbePath(path: string | null | undefined): string | null {
  if (!path) return null;
  let p = path.split(/[?#]/)[0];
  try {
    p = decodeURIComponent(p);
  } catch {
    // keep it encoded (the %2e%2e pattern still matches)
  }
  for (const [name, re] of SCANNER_PATTERNS) if (re.test(p)) return name;
  return null;
}

/** Paths browsers and crawlers ask for on their own: not probing. */
export function isBenignPath(path: string): boolean {
  return (
    path === '/' ||
    path === '/favicon.ico' ||
    path === '/robots.txt' ||
    path === '/sitemap.xml' ||
    path.startsWith('/.well-known/') ||
    /^\/apple-touch-icon[\w-]*\.png$/.test(path)
  );
}

/** Which app a request belongs to ('es' for the Spanish app's `/api/es/*`, else 'zh'). */
export function appOfPath(path: string | null | undefined): string {
  return path && /^\/api\/es(\/|$)/.test(path) ? 'es' : 'zh';
}

export function statusClass(status: number): string {
  if (status >= 500) return '5xx';
  if (status >= 400) return '4xx';
  if (status >= 300) return '3xx';
  return '2xx';
}

/** Small, primitive-only detail JSON with nothing secret-looking; null when empty. */
export function sanitizeDetail(detail: Record<string, unknown> | null | undefined): string | null {
  if (!detail || typeof detail !== 'object') return null;
  const out: Record<string, string | number | boolean | null> = {};
  let n = 0;
  for (const [k, v] of Object.entries(detail)) {
    if (n >= 10) break;
    if (FORBIDDEN_DETAIL_KEYS.test(k) || k.length > 40) continue;
    if (v === null || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'string') out[k] = v.replace(/[\u0000-\u001f]/g, ' ').slice(0, 80);
    else continue;
    n++;
  }
  if (!n) return null;
  const json = JSON.stringify(out);
  return json.length > DETAIL_MAX ? json.slice(0, DETAIL_MAX) : json;
}

const short = (v: string | null | undefined, max: number): string | null => (v ? String(v).slice(0, max) : null);

export function normalizeEmail(email: string | null | undefined): string | null {
  if (!email || typeof email !== 'string') return null;
  const e = email.trim().toLowerCase();
  return e ? e.slice(0, 254) : null;
}

export function buildSecurityRow(input: SecurityRowInput): SecurityRow {
  const email = normalizeEmail(input.email);
  const userId = short(input.userId, 64);
  return {
    day: utcDay(input.at),
    kind: input.kind,
    ip: short(input.ip, 64) ?? '',
    path_class: short(input.pathClass, 120) ?? '',
    subject: email ?? userId ?? '',
    at: new Date(input.at).toISOString(),
    country: short(input.country, 8),
    asn: typeof input.asn === 'number' && Number.isFinite(input.asn) ? input.asn : null,
    as_org: short(input.asOrg, 80),
    user_agent: truncateUa(input.userAgent),
    method: short(input.method, 10),
    path: redactPath(input.path),
    status: typeof input.status === 'number' ? input.status : null,
    user_id: userId,
    email,
    app: short(input.app ?? appOfPath(input.path), 8),
    detail: sanitizeDetail(input.detail),
  };
}

export const aggKeyOf = (r: Pick<SecurityRow, 'day' | 'kind' | 'ip' | 'path_class' | 'subject'>): string =>
  [r.day, r.kind, r.ip, r.path_class, r.subject].join('|');

/** The bits of D1 the writer needs (structural, so the MCP server and tests can pass theirs). */
export interface SecurityDb {
  prepare(sql: string): { bind(...values: unknown[]): { run(): Promise<{ meta?: { changes?: number } } | unknown> } };
}

const changesOf = (r: unknown): number => Number((r as { meta?: { changes?: number } } | null)?.meta?.changes ?? 0);

/**
 * Add `count` hits of `row` to its aggregate: bump the existing row, else insert one if the
 * day is under its cap, else bump the day's `log.overflow` row. Throws on a D1 error (the
 * callers swallow it).
 */
export async function writeSecurityRow(
  db: SecurityDb,
  row: SecurityRow,
  count = 1,
  maxRowsPerDay = SECURITY_MAX_ROWS_PER_DAY,
): Promise<'updated' | 'inserted' | 'overflow'> {
  const key = aggKeyOf(row);
  const updated = await db
    .prepare(
      `UPDATE security_events SET count = count + ?, last_at = ?,
         path = COALESCE(?, path), status = COALESCE(?, status), user_agent = COALESCE(?, user_agent),
         detail = COALESCE(?, detail), country = COALESCE(?, country), as_org = COALESCE(?, as_org), asn = COALESCE(?, asn)
       WHERE agg_key = ?`,
    )
    .bind(count, row.at, row.path, row.status, row.user_agent, row.detail, row.country, row.as_org, row.asn, key)
    .run();
  if (changesOf(updated) > 0) return 'updated';
  const inserted = await db
    .prepare(
      `INSERT INTO security_events
         (agg_key, day, kind, ip, path_class, count, occurred_at, last_at, country, asn, as_org, user_agent,
          method, path, status, user_id, email, app, detail)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) FROM security_events WHERE day = ?) < ?
       ON CONFLICT(agg_key) DO UPDATE SET count = security_events.count + excluded.count, last_at = excluded.last_at`,
    )
    .bind(
      key, row.day, row.kind, row.ip, row.path_class, count, row.at, row.at, row.country, row.asn, row.as_org,
      row.user_agent, row.method, row.path, row.status, row.user_id, row.email, row.app, row.detail,
      row.day, maxRowsPerDay,
    )
    .run();
  if (changesOf(inserted) > 0) return 'inserted';
  const overflowKey = aggKeyOf({ day: row.day, kind: 'log.overflow', ip: '', path_class: row.kind, subject: '' });
  await db
    .prepare(
      `INSERT INTO security_events (agg_key, day, kind, ip, path_class, count, occurred_at, last_at)
       VALUES (?, ?, 'log.overflow', '', ?, ?, ?, ?)
       ON CONFLICT(agg_key) DO UPDATE SET count = security_events.count + excluded.count, last_at = excluded.last_at`,
    )
    .bind(overflowKey, row.day, row.kind, count, row.at, row.at)
    .run();
  return 'overflow';
}
