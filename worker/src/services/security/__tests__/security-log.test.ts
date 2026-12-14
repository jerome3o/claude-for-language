/**
 * The security log (docs/ANALYTICS.md "Security log & weekly report"): the helper never throws,
 * aggregation + coalescing + the daily row cap, redaction, retention, and every instrumented
 * path recording the right kind — against real SQLite with every migration.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from '../../__tests__/sqlite-d1';
import { authMiddleware, adminMiddleware } from '../../../middleware/auth';
import { costGuard, resetCostGuard } from '../../../middleware/cost-guard';
import { securityLog, classifyResponse, serverErrorClass } from '../middleware';
import { pruneSecurityEvents, recordFromContext, recordSecurityEvent, resetSecurityLog } from '../log';
import cspReport from '../../../routes/csp-report';
import authSession from '../../../routes/auth-session';
import securityRoutes from '../../../routes/security';
import { buildSecurityRow, classifyProbePath, redactPath, sanitizeDetail, writeSecurityRow, SECURITY_COALESCE_MS, SecurityLogWriter, type SecurityDb } from '@shared/security/log';
import type { Env } from '../../../types';

const NOW = Date.parse('2026-12-03T12:00:00Z');

type Row = { kind: string; ip: string; path_class: string; count: number; path: string | null; email: string | null; user_id: string | null; country: string | null; user_agent: string | null; detail: string | null; status: number | null; app: string | null };

let db: SqliteD1;

function ctx() {
  const promises: Promise<unknown>[] = [];
  return { promises, waitUntil: (p: Promise<unknown>) => void promises.push(p), passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext & { promises: Promise<unknown>[] };
}

const rows = (kind?: string) => db.rows<Row>(`SELECT * FROM security_events WHERE kind != 'log.rows' ${kind ? 'AND kind = ?' : ''} ORDER BY id`, kind ? [kind] : []);

/** A D1 wrapper that counts statements (how many queries one hit costs). */
function counting(inner: SqliteD1) {
  const sql: string[] = [];
  const wrapped = { prepare: (q: string) => { sql.push(q); return inner.prepare(q); } } as unknown as D1Database & SecurityDb;
  return { db: wrapped, sql };
}

function req(path: string, init: RequestInit & { ip?: string; country?: string; asOrg?: string } = {}) {
  const headers = new Headers(init.headers);
  headers.set('CF-Connecting-IP', init.ip ?? '203.0.113.7');
  if (!headers.has('User-Agent')) headers.set('User-Agent', 'Mozilla/5.0 (X11; Linux x86_64) zgrab/0.x');
  const r = new Request(`https://api.example${path}`, { ...init, headers });
  Object.defineProperty(r, 'cf', { value: { country: init.country ?? 'NL', asn: 64500, asOrganization: init.asOrg ?? 'Example Hosting BV' } });
  return r;
}

beforeEach(async () => {
  db = await createSqliteD1();
  resetSecurityLog();
  resetCostGuard();
  db.raw.run("INSERT INTO users (id, email, name, role, is_admin) VALUES ('admin-1', 'admin@x.test', 'Admin', 'student', 1)");
  db.raw.run("INSERT INTO users (id, email, name, role) VALUES ('stu-1', 'student@x.test', 'Student', 'student')");
  const exp = new Date(Date.now() + 25 * 86_400_000).toISOString();
  db.raw.run(`INSERT INTO auth_sessions (id, user_id, expires_at) VALUES ('tok-admin', 'admin-1', '${exp}'), ('tok-stu', 'stu-1', '${exp}')`);
});

describe('recordSecurityEvent', () => {
  it('never throws: no env, no DB, a DB that throws, a ctx that throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => recordSecurityEvent(undefined, undefined, { kind: 'auth.no_session' })).not.toThrow();
    expect(() => recordSecurityEvent({}, null, { kind: 'auth.no_session' })).not.toThrow();
    const broken = { prepare: () => { throw new Error('D1 down'); } } as unknown as D1Database;
    const c = ctx();
    expect(() => recordSecurityEvent({ DB: broken }, c, { kind: 'signin.refused', email: 'a@b.test' })).not.toThrow();
    await Promise.all(c.promises); // the write's failure is swallowed, not rejected
    const badCtx = { waitUntil: () => { throw new Error('no ctx'); } };
    expect(() => recordSecurityEvent({ DB: db }, badCtx, { kind: 'signin.refused', email: 'a@b.test' })).not.toThrow();
    expect(() => recordSecurityEvent({ DB: db }, null, { kind: null as never })).not.toThrow();
    warn.mockRestore();
  });

  it('keeps ip, country, network and a truncated user agent from the request; never the query string or a token', async () => {
    const c = ctx();
    const long = `Mozilla/5.0 ${'x'.repeat(400)}`;
    recordSecurityEvent({ DB: db }, c, {
      kind: 'invite.invalid',
      pathClass: 'invalid',
      request: req('/api/invites/Zx9_qT3vLm8kP2rW4yB6nD1fH5jK7sA0/public?invite=secret', { headers: { 'User-Agent': long } }),
      detail: { reason: 'unknown', token: 'secret-token', code: '123456', attempts: 2, nested: { a: 1 } },
    }, { now: NOW });
    await Promise.all(c.promises);
    const [r] = rows('invite.invalid');
    expect(r).toMatchObject({ ip: '203.0.113.7', country: 'NL', path: '/api/invites/:id/public', app: 'zh' });
    expect(r.user_agent!.length).toBe(160);
    expect(JSON.parse(r.detail!)).toEqual({ reason: 'unknown', attempts: 2 });
    expect(JSON.stringify(rows())).not.toContain('secret');
  });

  it('aggregates hits into one row per day + kind + ip + class + subject', async () => {
    const c = ctx();
    for (let i = 0; i < 3; i++) recordSecurityEvent({ DB: db }, c, { kind: 'signin.refused', pathClass: 'invite_only', email: 'Stranger@Example.com', request: req('/api/auth/callback') }, { now: NOW + i });
    recordSecurityEvent({ DB: db }, c, { kind: 'signin.refused', pathClass: 'invite_only', email: 'other@example.com', request: req('/api/auth/callback') }, { now: NOW });
    recordSecurityEvent({ DB: db }, c, { kind: 'signin.refused', pathClass: 'invite_only', email: 'stranger@example.com', request: req('/api/auth/callback') }, { now: NOW + 86_400_000 });
    for (const p of c.promises) await p; // in order: the upserts see each other
    const r = db.rows<{ day: string; email: string; count: number }>("SELECT day, email, count FROM security_events WHERE kind = 'signin.refused' ORDER BY day, email");
    expect(r).toEqual([
      { day: '2026-12-03', email: 'other@example.com', count: 1 },
      { day: '2026-12-03', email: 'stranger@example.com', count: 3 },
      { day: '2026-12-04', email: 'stranger@example.com', count: 1 },
    ]);
  });

  it('coalesces high-volume kinds: one write per aggregate per 10 s, the held-back hits ride on the next', async () => {
    const c = ctx();
    const hit = (t: number) => recordSecurityEvent({ DB: db }, c, { kind: 'probe.not_found', pathClass: 'wordpress', request: req('/wp-login.php') }, { now: t });
    hit(NOW);
    for (let i = 1; i <= 50; i++) hit(NOW + i * 10);
    expect(c.promises.length).toBe(1); // 51 hits, one write so far
    await Promise.all(c.promises);
    expect(rows('probe.not_found')[0].count).toBe(1);
    hit(NOW + SECURITY_COALESCE_MS + 1);
    await Promise.all(c.promises);
    expect(c.promises.length).toBe(2);
    expect(rows('probe.not_found')[0].count).toBe(52);
  });

  it('coalesces EVERY anonymous kind: a loop of admin / invite / OAuth failures is one write per 10 s, not one per request', async () => {
    const { db: counted, sql } = counting(db);
    const c = ctx();
    for (let i = 0; i < 100; i++) {
      for (const kind of ['admin.denied', 'invite.invalid', 'oauth.error', 'oauth.state_mismatch', 'auth.exchange_refused', 'cost_guard.trip'] as const) {
        recordSecurityEvent({ DB: counted }, c, { kind, pathClass: 'x', request: req('/api/admin/users') }, { now: NOW + i * 50 });
      }
    }
    await Promise.all(c.promises);
    expect(c.promises.length).toBe(6); // one write per kind for 600 hits
    expect(sql.length).toBeLessThanOrEqual(6 * 5); // ≤ 5 statements a new aggregate (parallel first rows of a day re-claim), never 600
    // sign-ins and e-mail codes stay immediate
    const before = c.promises.length;
    for (let i = 0; i < 3; i++) recordSecurityEvent({ DB: counted }, c, { kind: 'email_code.verify_failed', email: 'v@x.test', request: req('/api/auth/email/verify') }, { now: NOW + 6000 + i });
    expect(c.promises.length - before).toBe(3);
  });

  it('flushes held-back hits on a later call once their window passed (no hits lost to an idle aggregate)', async () => {
    const c = ctx();
    for (let i = 0; i < 5; i++) recordSecurityEvent({ DB: db }, c, { kind: 'auth.no_session', pathClass: '/api/decks', request: req('/api/decks') }, { now: NOW + i });
    // A different aggregate, 11 s later: the sweep writes the 4 held-back hits too.
    recordSecurityEvent({ DB: db }, c, { kind: 'probe.not_found', pathClass: 'php', request: req('/x.php') }, { now: NOW + 11_000 });
    for (const p of c.promises) await p;
    expect(rows('auth.no_session')[0].count).toBe(5);
    expect(rows('probe.not_found')[0].count).toBe(1);
  });

  it('caps the path classes one anonymous IP can invent per kind per day', () => {
    const w = new SecurityLogWriter({ maxClassesPerIp: 3, windowMs: 0 });
    const classes = [0, 1, 2, 3, 4].map((i) => w.take(buildSecurityRow({ kind: 'csp.violation', at: NOW, ip: '203.0.113.9', pathClass: `script-src https://o${i}.example` }), NOW)[0].row.path_class);
    expect(classes.slice(3)).toEqual(['(many)', '(many)']);
    // A signed-in user's rows are not folded.
    expect(w.take(buildSecurityRow({ kind: 'csp.violation', at: NOW, ip: '203.0.113.9', userId: 'stu-1', pathClass: 'img-src https://o9.example' }), NOW)[0].row.path_class).toBe('img-src https://o9.example');
  });

  it('caps rows per day: past the cap only the day\'s log.overflow row counts', async () => {
    const day = '2026-12-03';
    for (let i = 0; i < 4; i++) {
      await writeSecurityRow(db, buildSecurityRow({ kind: 'probe.not_found', at: NOW, ip: `198.51.100.${i}`, pathClass: 'php' }), 1, 3);
    }
    await writeSecurityRow(db, buildSecurityRow({ kind: 'probe.not_found', at: NOW, ip: '198.51.100.9', pathClass: 'php' }), 5, 3);
    // An existing aggregate still counts past the cap.
    expect(await writeSecurityRow(db, buildSecurityRow({ kind: 'probe.not_found', at: NOW, ip: '198.51.100.0', pathClass: 'php' }), 1, 3)).toBe('updated');
    const r = db.rows<{ kind: string; ip: string; path_class: string; count: number }>('SELECT kind, ip, path_class, count FROM security_events WHERE day = ? ORDER BY id', [day]);
    expect(r.filter((x) => x.kind === 'probe.not_found').length).toBe(3);
    expect(r.find((x) => x.kind === 'log.overflow')).toEqual({ kind: 'log.overflow', ip: '', path_class: 'probe.not_found', count: 6 });
    expect(r.find((x) => x.ip === '198.51.100.0')!.count).toBe(2);
    expect(r.find((x) => x.kind === 'log.rows')!.count).toBe(3); // the day's budget counter, no COUNT(*)
  });

  it('a day found full is remembered: a new key past the cap costs 2 statements (update miss + overflow)', async () => {
    const full = new Set<string>();
    for (let i = 0; i < 2; i++) await writeSecurityRow(db, buildSecurityRow({ kind: 'probe.not_found', at: NOW, ip: `198.51.100.${i}` }), 1, 2, full);
    expect(await writeSecurityRow(db, buildSecurityRow({ kind: 'probe.not_found', at: NOW, ip: '198.51.100.7' }), 1, 2, full)).toBe('overflow');
    expect(full.has('2026-12-03')).toBe(true);
    const { db: counted, sql } = counting(db);
    expect(await writeSecurityRow(counted, buildSecurityRow({ kind: 'probe.not_found', at: NOW, ip: '198.51.100.8' }), 1, 2, full)).toBe('overflow');
    expect(sql.length).toBe(2);
    expect(sql.join(' ')).not.toMatch(/COUNT\(\*\)/);
  });

  it('retention: the daily prune deletes days older than 90', async () => {
    for (const daysAgo of [0, 89, 90, 91, 200]) {
      await writeSecurityRow(db, buildSecurityRow({ kind: 'auth.no_session', at: NOW - daysAgo * 86_400_000, ip: `ip-${daysAgo}` }));
    }
    expect(await pruneSecurityEvents(db, NOW)).toBe(4); // 2 rows + their days' budget counters
    expect(db.rows<{ ip: string }>("SELECT ip FROM security_events WHERE kind != 'log.rows' ORDER BY ip").map((r) => r.ip)).toEqual(['ip-0', 'ip-89', 'ip-90']);
  });

  it('redacts ids / tokens / e-mails in paths and classifies scanner paths', () => {
    expect(redactPath('/api/podcast/aB3dE5fG7hJ9kL1mN3pQ5rS7/feed.xml?x=1')).toBe('/api/podcast/:id/feed.xml');
    expect(redactPath('/api/users/someone@example.com')).toBe('/api/users/:email');
    expect(redactPath('/api/decks/3f1c2a4e-1b2c-4d5e-8f90-123456789abc')).toBe('/api/decks/:id');
    expect(redactPath('/wp-login.php')).toBe('/wp-login.php');
    expect(classifyProbePath('/wp-admin/setup-config.php')).toBe('wordpress');
    expect(classifyProbePath('/.env')).toBe('dotenv');
    expect(classifyProbePath('/api/.env.production')).toBe('dotenv');
    expect(classifyProbePath('/.git/config')).toBe('vcs');
    expect(classifyProbePath('/phpmyadmin/index.php')).toBe('phpmyadmin');
    expect(classifyProbePath('/admin/login')).toBe('admin_panel');
    expect(classifyProbePath('/cgi-bin/luci')).toBe('cgi');
    expect(classifyProbePath('/backup.sql')).toBe('backup');
    expect(classifyProbePath('/..%2f..%2fetc/passwd')).toBe('traversal');
    expect(classifyProbePath('/api/decks')).toBeNull();
    expect(sanitizeDetail({ verifier: 'x', session_id: 'y', ok: true })).toBe('{"ok":true}');
  });
});

describe('the status-based middleware', () => {
  function makeApp() {
    const app = new Hono<{ Bindings: Env }>();
    app.use('*', securityLog);
    app.use('/api/*', authMiddleware);
    app.get('/api/decks', (c) => c.json([]));
    app.get('/api/decks/:id', (c) => c.json({ error: 'Not your deck' }, 403));
    app.get('/api/limited', (c) => c.json({ error: 'slow down' }, 429));
    app.post('/api/boom', (c) => c.json({ error: 'boom' }, 500));
    app.get('/api/throws', () => {
      throw new Error('D1_ERROR: too many SQL variables at offset 412: SQLITE_ERROR');
    });
    app.get('/api/admin/thing', adminMiddleware, (c) => c.json({ ok: true }));
    app.get('/api/invites/:id/public', (c) => c.json({ error: 'Invite not found' }, 404));
    app.get('/api/handled', (c) => {
      recordFromContext(c, { kind: 'signin.refused', pathClass: 'invite_only', email: 'x@y.test' });
      return c.json({ error: 'no' }, 403);
    });
    app.get('*', (c) => c.text('API server running', 200));
    const env = { DB: db } as unknown as Env;
    return async (path: string, init: RequestInit & { ip?: string; token?: string } = {}) => {
      const c = ctx();
      const headers = new Headers(init.headers);
      if (init.token) headers.set('Authorization', `Bearer ${init.token}`);
      const res = await app.fetch(req(path, { ...init, headers, ip: init.ip }), env, c);
      for (const p of c.promises) await p;
      return res;
    };
  }

  it('records each refused / probing request as the right kind, plus the request + 5xx counters', async () => {
    const call = makeApp();
    expect((await call('/wp-login.php')).status).toBe(200); // the catch-all answers, it is still a probe
    await call('/.env', { method: 'POST' });
    await call('/api/nonexistent');
    await call('/api/decks');
    await call('/api/decks', { token: 'not-a-session' });
    await call('/api/decks', { token: 'tok-stu' });
    await call('/api/decks/d1', { token: 'tok-stu' });
    await call('/api/limited', { token: 'tok-stu' });
    await call('/api/boom', { method: 'POST', token: 'tok-stu' });
    await call('/api/admin/thing', { token: 'tok-stu' });
    await call('/api/admin/thing', { token: 'tok-admin' });
    await call('/api/invites/Zx9_qT3vLm8kP2rW4yB6nD1fH5jK7sA0/public');
    await call('/api/handled', { token: 'tok-stu' });
    await call('/api/auth/me');
    await call('/favicon.ico');

    const got = db.rows<{ kind: string; path_class: string; count: number; user_id: string | null; email: string | null; path: string | null }>(
      "SELECT kind, path_class, count, user_id, email, path FROM security_events WHERE kind NOT LIKE 'http.%' AND kind != 'log.rows' ORDER BY kind, path_class");
    expect(got.map((r) => [r.kind, r.path_class, r.count])).toEqual([
      ['access.forbidden', '/api/decks/:id', 1],
      ['admin.denied', '/api/admin/thing', 1],
      ['auth.invalid_session', '/api/decks', 1],
      ['auth.no_session', '/api/decks', 1],
      ['invite.invalid', 'invalid', 1],
      ['probe.not_found', 'api_unknown', 1],
      ['probe.not_found', 'dotenv', 1],
      ['probe.not_found', 'wordpress', 1],
      ['rate.limited', '/api/limited', 1],
      ['signin.refused', 'invite_only', 1], // the handler's own event; the middleware adds no access.forbidden
    ]);
    expect(got.find((r) => r.kind === 'admin.denied')).toMatchObject({ user_id: 'stu-1', email: 'student@x.test' });
    expect(got.find((r) => r.kind === 'invite.invalid')!.path).toBe('/api/invites/:id/public');
    const health = db.rows<{ kind: string; path_class: string; count: number; ip: string }>("SELECT kind, path_class, count, ip FROM security_events WHERE kind LIKE 'http.%' ORDER BY kind, path_class");
    expect(health.find((r) => r.kind === 'http.5xx')).toMatchObject({ path_class: 'POST /api/boom', count: 1, ip: '' });
    // http.request is coalesced per isolate: the first hit of each class is written at once.
    expect(health.filter((r) => r.kind === 'http.request').map((r) => r.path_class).sort()).toEqual(['2xx', '4xx', '5xx']);
  });

  it('a handler that threw: its 5xx row says what it threw (no data)', async () => {
    const call = makeApp();
    expect((await call('/api/throws', { token: 'tok-stu' })).status).toBe(500);
    await call('/api/boom', { method: 'POST', token: 'tok-stu' });
    const rows = db.rows<{ path_class: string; detail: string | null }>("SELECT path_class, detail FROM security_events WHERE kind = 'http.5xx' ORDER BY path_class");
    expect(rows).toEqual([
      { path_class: 'GET /api/throws', detail: JSON.stringify({ error: 'Error: D1_ERROR: too many SQL variables at offset #: SQLITE_ERROR' }) },
      { path_class: 'POST /api/boom', detail: null }, // answered 500 itself: nothing thrown
    ]);
  });

  it('serverErrorClass keeps the kind of error and drops anything that could be data', () => {
    expect(serverErrorClass(null)).toBeNull();
    expect(serverErrorClass(new TypeError("Cannot read properties of undefined (reading 'hanzi')"))).toBe('TypeError: Cannot read properties of undefined (reading <q>)');
    expect(serverErrorClass(new Error('no such note 3f2b1c9a-1111-4a2b-9c3d-123456789abc for a@b.test at https://x.test/a?t=1'))).toBe('Error: no such note <id> for <email> at <url>');
    expect(serverErrorClass(new Error('bad hanzi 我去银行'))).toBe('Error: bad hanzi …');
    expect(serverErrorClass(new Error('x'.repeat(200)))!.length).toBe(80);
  });

  it('classifyResponse leaves ordinary traffic alone', () => {
    const base = { method: 'GET', path: '/api/decks', route: '/api/decks', status: 200, hasBearer: true };
    expect(classifyResponse(base)).toBeNull();
    expect(classifyResponse({ ...base, status: 404, route: '/api/decks/:id', path: '/api/decks/x' })).toBeNull();
    expect(classifyResponse({ ...base, method: 'OPTIONS', route: 'unmatched', status: 404 })).toBeNull();
    expect(classifyResponse({ ...base, path: '/api/auth/me', route: '/api/auth/me', status: 401, hasBearer: false })).toBeNull();
    expect(classifyResponse({ ...base, path: '/api/podcast/x/feed.xml', route: '/api/podcast/:token/feed.xml', status: 404, hasBearer: false })).toEqual({ kind: 'token.invalid', pathClass: '/api/podcast/:token/feed.xml' });
    expect(classifyResponse({ ...base, path: '/api/audio/x', route: '/api/audio/*', status: 403, hasBearer: false })).toEqual({ kind: 'token.invalid', pathClass: '/api/audio/*' });
    // 🤝 A wrong / old in-person guest link.
    expect(classifyResponse({ ...base, method: 'POST', path: '/api/play/join', route: '/api/play/join', status: 404, hasBearer: false })).toEqual({ kind: 'token.invalid', pathClass: '/api/play/join' });
    expect(classifyResponse({ ...base, method: 'POST', path: '/api/play/join', route: '/api/play/join', status: 200, hasBearer: false })).toBeNull();
    expect(classifyResponse({ ...base, path: '/api/invites/x/redeem', route: '/api/invites/:id/redeem', status: 410 })).toEqual({ kind: 'invite.invalid', pathClass: 'unusable' });
  });
});

describe('instrumented handlers', () => {
  it('the cost guard records its refusals as cost_guard.trip (and no second rate.limited)', async () => {
    const app = new Hono<{ Bindings: Env }>();
    app.use('*', securityLog);
    app.use('/api/*', async (c, next) => {
      c.set('user', { id: 'stu-1', email: 'student@x.test', is_admin: 0 } as never);
      await next();
    });
    app.use('/api/*', costGuard);
    app.post('/api/readers/generate', (c) => c.json({ ok: true }));
    const env = { DB: db } as unknown as Env;
    let last = 0;
    for (let i = 0; i < 12; i++) {
      const c = ctx();
      last = (await app.fetch(req('/api/readers/generate', { method: 'POST' }), env, c)).status;
      for (const p of c.promises) await p;
    }
    expect(last).toBe(429);
    const r = db.rows<{ kind: string; path_class: string; count: number; email: string }>("SELECT kind, path_class, count, email FROM security_events WHERE kind NOT LIKE 'http.%' AND kind != 'log.rows'");
    // Two refusals within 10 s: the first is written, the second held for the aggregate's next write.
    expect(r).toEqual([{ kind: 'cost_guard.trip', path_class: 'per_minute:jobs', count: 1, email: 'student@x.test' }]);
  });

  it('CSP reports become csp.violation aggregates (directive + blocked origin)', async () => {
    const c = ctx();
    const body = JSON.stringify({ 'csp-report': { 'effective-directive': 'script-src-elem', 'blocked-uri': 'https://evil.example/x.js?k=secret', 'document-uri': 'https://app.example/study?x=1' } });
    expect((await cspReport.fetch(req('/csp-report', { method: 'POST', body }), { DB: db } as unknown as Env, c)).status).toBe(204);
    await Promise.all(c.promises);
    expect(rows('csp.violation').map((r) => [r.path_class, r.path, r.count])).toEqual([['script-src-elem https://evil.example', '/study', 1]]);
  });

  it('a crafted batch of 20 CSP reports records ONE row', async () => {
    const c = ctx();
    const batch = Array.from({ length: 20 }, (_, i) => ({ 'csp-report': { 'effective-directive': 'img-src', 'blocked-uri': `https://o${i}.example/x.png`, 'document-uri': 'https://app.example/' } }));
    expect((await cspReport.fetch(req('/csp-report', { method: 'POST', body: JSON.stringify(batch), ip: '203.0.113.66' }), { DB: db } as unknown as Env, c)).status).toBe(204);
    await Promise.all(c.promises);
    expect(rows('csp.violation').filter((r) => r.ip === '203.0.113.66').map((r) => r.path_class)).toEqual(['img-src https://o0.example']);
  });

  it('a refused code exchange is auth.exchange_refused with the reason', async () => {
    const c = ctx();
    const res = await authSession.fetch(req('/auth/exchange', { method: 'POST', body: JSON.stringify({ code: 'nope', verifier: 'x'.repeat(43) }), headers: { 'Content-Type': 'application/json' } }), { DB: db } as unknown as Env, c);
    expect(res.status).toBe(400);
    await Promise.all(c.promises);
    const [r] = rows('auth.exchange_refused');
    expect(r.path_class).toMatch(/invalid_code|invalid_request/);
    expect(JSON.stringify(rows())).not.toContain('xxxxxxxx');
  });
});

describe('admin routes', () => {
  function makeApp(userId: string) {
    const app = new Hono<{ Bindings: Env }>();
    app.use('/api/*', async (c, next) => {
      c.set('user', db.rows<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', [userId])[0] as never);
      await next();
    });
    app.route('/api', securityRoutes);
    return (path: string, init?: RequestInit) => app.request(path, init, { DB: db, E2E_TEST_MODE: 'true' } as unknown as Env);
  }

  it('are admin only', async () => {
    for (const path of ['/api/admin/security/report', '/api/admin/security/events']) {
      expect((await makeApp('stu-1')(path)).status).toBe(403);
    }
    expect((await makeApp('stu-1')('/api/admin/security/report/send', { method: 'POST' })).status).toBe(403);
  });

  it('serve the report (json / text) and the raw rows to an admin, filtered', async () => {
    await writeSecurityRow(db, buildSecurityRow({ kind: 'signin.refused', at: Date.now(), ip: '203.0.113.99', email: 'stranger@example.com', pathClass: 'invite_only' }));
    await writeSecurityRow(db, buildSecurityRow({ kind: 'probe.not_found', at: Date.now(), ip: '203.0.113.7', pathClass: 'wordpress', path: '/wp-login.php' }), 40);
    const call = makeApp('admin-1');
    const json = (await (await call('/api/admin/security/report?days=7')).json()) as { text: string; subject: string; probing: { top_ips: { ip: string }[] } };
    expect(json.text).toContain('\nPROBING\n');
    expect(json.probing.top_ips.map((i) => i.ip)).toEqual(['203.0.113.7', '203.0.113.99']);
    const text = await (await call('/api/admin/security/report?format=text')).text();
    expect(text).toContain('wordpress 40');
    const ev = (await (await call('/api/admin/security/events?kind=signin.')).json()) as { events: { kind: string; email: string }[] };
    expect(ev.events).toEqual([expect.objectContaining({ kind: 'signin.refused', email: 'stranger@example.com' })]);
    expect((await call('/api/admin/security/events?kind=bogus')).status).toBe(400);
    expect(((await (await call('/api/admin/security/events?ip=203.0.113.7')).json()) as { count: number }).count).toBe(1);
  });
});
