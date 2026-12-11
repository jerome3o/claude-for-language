/**
 * The MCP server's OAuth flow end to end, in Node, against the real
 * @cloudflare/workers-oauth-provider with an in-memory KV and a fake D1:
 * approval page before Google, browser-bound handles / state, remembered
 * approvals, S256-only PKCE, the /register redirect policy, invite-only
 * sign-in (no user is ever created), the verified-email rule, and deleted
 * accounts losing access.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OAuthProvider from '@cloudflare/workers-oauth-provider';
import { createOAuthApp } from '../handler.js';
import { appForResource, canonicalOrigin, canonicalResource, createOAuthProvider } from '../provider.js';
import { clearLiveUserCache } from '../users.js';
import type { Env, McpApp, Props } from '../../types.js';

// ---------- fakes ----------

class MemoryKV {
  store = new Map<string, { value: string; metadata?: unknown }>();
  async get(key: string, opts?: unknown) {
    const entry = this.store.get(key);
    if (!entry) return null;
    const type = typeof opts === 'string' ? opts : (opts as { type?: string } | undefined)?.type;
    return type === 'json' ? JSON.parse(entry.value) : entry.value;
  }
  async put(key: string, value: string, opts?: { metadata?: unknown }) {
    this.store.set(key, { value, metadata: opts?.metadata });
  }
  async delete(key: string) {
    this.store.delete(key);
  }
  async list(opts: { prefix?: string } = {}) {
    const keys = [...this.store.entries()]
      .filter(([k]) => !opts.prefix || k.startsWith(opts.prefix))
      .map(([name, e]) => ({ name, metadata: e.metadata }));
    return { keys, list_complete: true, cacheStatus: null };
  }
}

interface UserRow { id: string; email: string | null; name: string | null; google_id: string | null; mcp_revoked_at?: number | null; app?: 'zh' | 'es'; app_email?: string | null }

/** The app a query is scoped to (`app = 'es'` / `app = 'zh'` in its SQL), or null = any. */
function sqlApp(sql: string): 'zh' | 'es' | null {
  return /app = 'es'/.test(sql) ? 'es' : /app = 'zh'/.test(sql) ? 'zh' : null;
}

class FakeD1 {
  users: UserRow[] = [];
  accessRequests: Array<{ id: string; email: string; status: string; attempts: number; app: string; email_unverified?: number }> = [];
  /** The security log's writes (shared/security/log.ts): each statement's bound values. */
  security: unknown[][] = [];
  sql: string[] = [];
  prepare(sql: string) {
    const db = this;
    let args: unknown[] = [];
    const stmt = {
      bind(...a: unknown[]) { args = a; return stmt; },
      async first<T>(): Promise<T | null> {
        db.sql.push(sql);
        const app = sqlApp(sql);
        const inApp = db.users.filter((u) => !app || (u.app ?? 'zh') === app);
        // The Spanish account's address is app_email (its email column is NULL), reported AS email.
        const shape = (u: UserRow | undefined) => (u ? (/app_email AS email/.test(sql) ? { id: u.id, email: u.app_email ?? null, name: u.name } : u) as T : null);
        if (/FROM users WHERE google_id = \?/.test(sql)) return shape(inApp.find((u) => u.google_id === args[0]));
        if (/FROM users WHERE email = \?/.test(sql)) return shape(inApp.find((u) => u.email === args[0]));
        if (/FROM users WHERE app_email = \?/.test(sql)) return shape(inApp.find((u) => u.app_email === args[0]));
        if (/FROM users WHERE id = \?/.test(sql)) return (db.users.find((u) => u.id === args[0]) as T) ?? null;
        if (/FROM access_requests WHERE email = \?/.test(sql)) return (db.accessRequests.find((r) => r.email === args[0] && (!app || r.app === app)) as T) ?? null;
        throw new Error(`unexpected first(): ${sql}`);
      },
      async run() {
        db.sql.push(sql);
        if (/^\s*INSERT INTO access_requests/.test(sql)) {
          db.accessRequests.push({ id: String(args[0]), email: String(args[1]), app: String(args[2]), status: 'pending', attempts: 1, email_unverified: Number(args[5]) });
        } else if (/UPDATE access_requests/.test(sql)) {
          // The verified update sets name, picture, status (id last); the unverified one only counts (id only).
          const row = db.accessRequests.find((r) => r.id === args[args.length - 1]);
          if (row) { row.attempts += 1; if (args.length === 4) row.status = String(args[2]); }
        } else if (/security_events/.test(sql)) {
          db.security.push(args);
          // D1 reports changes: an UPDATE of a missing aggregate changes nothing; the inserts land.
          return { success: true, meta: { changes: /^\s*UPDATE/.test(sql) ? 0 : 1 } };
        } else if (/UPDATE users SET/.test(sql)) {
          const row = db.users.find((u) => u.id === args[args.length - 1]);
          if (row) row.google_id = String(args[0]);
        } else {
          throw new Error(`unexpected run(): ${sql}`);
        }
        return { success: true };
      },
    };
    return stmt;
  }
}

// ---------- helpers ----------

const ORIGIN = 'http://localhost:8788';
const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function s256(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

/** Node's Headers has getSetCookie(); the workers types don't declare it. */
function setCookies(headers: Headers): string[] {
  return (headers as unknown as { getSetCookie(): string[] }).getSetCookie();
}

/** Cookie jar: name=value from Set-Cookie headers (Max-Age=0 removes). */
class Jar {
  cookies = new Map<string, string>();
  take(res: Response) {
    for (const line of setCookies(res.headers)) {
      const [pair] = line.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      if (/Max-Age=0\b/i.test(line) || value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
  header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

let kv: MemoryKV;
let db: FakeD1;
let env: Env;
let mcpCalls: number;
/** Which MCP server answered, with the props it got (the Spanish one is `/es/mcp`). */
let served: Array<{ app: McpApp; props: Props }>;
let googleUser: Record<string, unknown>;

const ctx = () => ({ waitUntil: () => {}, passThroughOnException: () => {}, props: undefined }) as unknown as ExecutionContext;

const mcpServer = (app: McpApp) => ({
  fetch: async (_r: Request, _e: Env, c: ExecutionContext) => {
    mcpCalls += 1;
    served.push({ app, props: (c as unknown as { props: Props }).props });
    return new Response(`${app} mcp ok`);
  },
});

function provider() {
  return createOAuthProvider(
    canonicalOrigin(ORIGIN),
    { zh: mcpServer('zh'), es: mcpServer('es') },
    createOAuthApp() as unknown as { fetch: (r: Request, e: Env, c: ExecutionContext) => Promise<Response> },
  );
}

async function call(path: string, init: RequestInit & { jar?: Jar } = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.jar && init.jar.cookies.size) headers.set('Cookie', init.jar.header());
  const res = await provider().fetch(new Request(new URL(path, ORIGIN), { ...init, headers, redirect: 'manual' }), env, ctx());
  init.jar?.take(res);
  return res;
}

async function register(redirectUris: string[], name = 'Claude') {
  return call('/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: name, redirect_uris: redirectUris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }),
  });
}

async function authorizeUrl(clientId: string, verifier: string, method = 'S256', redirectUri = CLAUDE_CALLBACK, resource: string | null = `${ORIGIN}/mcp`) {
  const challenge = method === 'S256' ? await s256(verifier) : verifier;
  const q = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: redirectUri, state: 'client-state-1',
    code_challenge: challenge, code_challenge_method: method, scope: '',
    ...(resource ? { resource } : {}),
  });
  return `/authorize?${q}`;
}

function handleFrom(html: string): string {
  const m = /name="handle" value="([^"]+)"/.exec(html);
  if (!m) throw new Error('no handle in page');
  return m[1];
}

function form(fields: Record<string, string>): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() };
}

/** Register Claude, open /authorize, approve → returns the Google redirect + state. */
async function approveFlow(jar: Jar, resource: string | null = `${ORIGIN}/mcp`) {
  const reg = await register([CLAUDE_CALLBACK]);
  const client = (await reg.json()) as { client_id: string };
  const verifier = 'v'.repeat(50);
  const page = await call(await authorizeUrl(client.client_id, verifier, 'S256', CLAUDE_CALLBACK, resource), { jar });
  const approve = await call('/authorize', { ...form({ handle: handleFrom(await page.text()), decision: 'approve' }), jar });
  const google = new URL(approve.headers.get('Location')!);
  return { client, verifier, approve, google, state: google.searchParams.get('state')! };
}

beforeEach(() => {
  kv = new MemoryKV();
  db = new FakeD1();
  db.users.push({ id: 'user-1', email: 'jerome@example.com', name: 'Jerome', google_id: 'g-jerome' });
  mcpCalls = 0;
  served = [];
  env = {
    DB: db as unknown as D1Database,
    OAUTH_KV: kv as unknown as KVNamespace,
    GOOGLE_CLIENT_ID: 'google-client',
    GOOGLE_CLIENT_SECRET: 'google-secret',
    COOKIE_ENCRYPTION_KEY: 'k'.repeat(64),
    ENVIRONMENT: 'test',
  };
  googleUser = { id: 'g-jerome', email: 'jerome@example.com', verified_email: true, name: 'Jerome', picture: null };
  clearLiveUserCache();
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith('https://oauth2.googleapis.com/token')) return Response.json({ access_token: 'google-at' });
    if (url.startsWith('https://www.googleapis.com/oauth2/v2/userinfo')) return Response.json(googleUser);
    throw new Error(`unexpected fetch ${url}`);
  }));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------- tests ----------

describe('metadata and registration', () => {
  it('advertises S256 only and the /mcp resource', async () => {
    const meta = (await (await call('/.well-known/oauth-authorization-server')).json()) as Record<string, unknown>;
    expect(meta.code_challenge_methods_supported).toEqual(['S256']);
    const prm = (await (await call('/.well-known/oauth-protected-resource/mcp')).json()) as Record<string, unknown>;
    expect(prm.resource).toBe(`${ORIGIN}/mcp`);
  });

  it('accepts Claude and loopback redirect URIs, refuses anything else', async () => {
    expect((await register([CLAUDE_CALLBACK])).status).toBe(201);
    expect((await register(['https://claude.com/api/mcp/auth_callback'])).status).toBe(201);
    expect((await register(['http://localhost:3334/oauth/callback'])).status).toBe(201);
    expect((await register(['http://127.0.0.1:51234/callback'])).status).toBe(201);
    const evil = await register(['https://evil.example/callback']);
    expect(evil.status).toBe(400);
    expect(((await evil.json()) as { error: string }).error).toBe('invalid_redirect_uri');
    expect((await register([CLAUDE_CALLBACK, 'https://evil.example/cb'])).status).toBe(400);
    expect((await register(['https://claude.ai.evil.example/cb'])).status).toBe(400);
  });
});

describe('approval page', () => {
  it('shows the client and where access goes before anything else, with a browser-bound handle', async () => {
    const client = (await (await register([CLAUDE_CALLBACK], '<script>alert(1)</script>Claude')).json()) as { client_id: string };
    const jar = new Jar();
    const res = await call(await authorizeUrl(client.client_id, 'v'.repeat(50)), { jar });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('wants to access your Chinese Learning account');
    expect(html).toContain('claude.ai');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&#60;script&#62;');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    const cookie = setCookies(res.headers).find((c: string) => c.startsWith('__Host-oauth-consent'));
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refuses plain PKCE', async () => {
    const client = (await (await register([CLAUDE_CALLBACK])).json()) as { client_id: string };
    const res = await call(await authorizeUrl(client.client_id, 'v'.repeat(50), 'plain'));
    expect(res.status).toBe(302);
    const back = new URL(res.headers.get('Location')!);
    expect(`${back.origin}${back.pathname}`).toBe(CLAUDE_CALLBACK);
    expect(back.searchParams.get('error')).toBe('invalid_request');
  });

  it('refuses an approval posted without the consent cookie (CSRF)', async () => {
    const client = (await (await register([CLAUDE_CALLBACK])).json()) as { client_id: string };
    const page = await call(await authorizeUrl(client.client_id, 'v'.repeat(50)), { jar: new Jar() });
    const res = await call('/authorize', form({ handle: handleFrom(await page.text()), decision: 'approve' }));
    expect(res.status).toBe(400);
    expect(res.headers.get('Location')).toBeNull();
  });

  it('Cancel goes back to the client with access_denied', async () => {
    const client = (await (await register([CLAUDE_CALLBACK])).json()) as { client_id: string };
    const jar = new Jar();
    const page = await call(await authorizeUrl(client.client_id, 'v'.repeat(50)), { jar });
    const res = await call('/authorize', { ...form({ handle: handleFrom(await page.text()), decision: 'deny' }), jar });
    expect(res.status).toBe(302);
    const back = new URL(res.headers.get('Location')!);
    expect(`${back.origin}${back.pathname}`).toBe(CLAUDE_CALLBACK);
    expect(back.searchParams.get('error')).toBe('access_denied');
    expect(back.searchParams.get('state')).toBe('client-state-1');
  });

  it('Approve goes to Google with a state, and the approval is remembered (one click next time)', async () => {
    const jar = new Jar();
    const { approve, google, state, client } = await approveFlow(jar);
    expect(approve.status).toBe(302);
    expect(google.origin).toBe('https://accounts.google.com');
    expect(state).toBeTruthy();
    expect(jar.cookies.has('__Host-oauth-approvals')).toBe(true);

    const again = await call(await authorizeUrl(client.client_id, 'w'.repeat(50)), { jar });
    expect(again.status).toBe(302);
    expect(new URL(again.headers.get('Location')!).origin).toBe('https://accounts.google.com');

    // Another client is asked again even in the same browser.
    const other = (await (await register([CLAUDE_CALLBACK], 'Other')).json()) as { client_id: string };
    expect((await call(await authorizeUrl(other.client_id, 'x'.repeat(50)), { jar })).status).toBe(200);
  });

  it('a forged approvals cookie is ignored', async () => {
    const client = (await (await register([CLAUDE_CALLBACK])).json()) as { client_id: string };
    const jar = new Jar();
    jar.cookies.set('__Host-oauth-approvals', 'W10.forged');
    expect((await call(await authorizeUrl(client.client_id, 'v'.repeat(50)), { jar })).status).toBe(200);
  });
});

describe('callback', () => {
  it('refuses a state without the browser cookie (login CSRF / replay)', async () => {
    const { state } = await approveFlow(new Jar());
    const res = await call(`/callback?state=${encodeURIComponent(state)}&code=abc`);
    expect(res.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('an existing user gets a code for the client, exchangeable with the S256 verifier', async () => {
    const jar = new Jar();
    const { state, verifier, client } = await approveFlow(jar);
    const res = await call(`/callback?state=${encodeURIComponent(state)}&code=google-code`, { jar });
    expect(res.status).toBe(302);
    const back = new URL(res.headers.get('Location')!);
    expect(`${back.origin}${back.pathname}`).toBe(CLAUDE_CALLBACK);
    expect(back.searchParams.get('state')).toBe('client-state-1');
    const code = back.searchParams.get('code')!;

    const token = await call('/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: CLAUDE_CALLBACK, code_verifier: verifier, resource: `${ORIGIN}/mcp` }).toString(),
    });
    expect(token.status).toBe(200);
    const tokens = (await token.json()) as { access_token: string; refresh_token: string };

    const mcp = await call('/mcp', { method: 'POST', headers: { Authorization: `Bearer ${tokens.access_token}` }, body: '{}' });
    expect(mcp.status).toBe(200);
    expect(mcpCalls).toBe(1);

    // The admin deletes the account: the token stops working and refresh is refused.
    db.users = [];
    clearLiveUserCache();
    const gone = await call('/mcp', { method: 'POST', headers: { Authorization: `Bearer ${tokens.access_token}` }, body: '{}' });
    expect(gone.status).toBe(401);
    expect(mcpCalls).toBe(1);
    const refresh = await call('/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id, resource: `${ORIGIN}/mcp` }).toString(),
    });
    expect(refresh.status).toBe(400);
    expect(((await refresh.json()) as { error: string }).error).toBe('invalid_grant');
  });

  it('"Sign out of all devices" in the app disconnects Claude: older grants refused, refresh refused; a grant made after it works', async () => {
    db.users[0].mcp_revoked_at = Date.now() - 60_000; // an earlier sign-out everywhere: this new grant is newer
    const jar = new Jar();
    const { state, verifier, client } = await approveFlow(jar);
    const res = await call(`/callback?state=${encodeURIComponent(state)}&code=google-code`, { jar });
    expect(res.status).toBe(302);
    const back = new URL(res.headers.get('Location')!);
    expect(`${back.origin}${back.pathname}`).toBe(CLAUDE_CALLBACK);
    expect(back.searchParams.get('state')).toBe('client-state-1');
    const code = back.searchParams.get('code')!;

    const token = await call('/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: CLAUDE_CALLBACK, code_verifier: verifier, resource: `${ORIGIN}/mcp` }).toString(),
    });
    expect(token.status).toBe(200);
    const tokens = (await token.json()) as { access_token: string; refresh_token: string };

    const mcp = await call('/mcp', { method: 'POST', headers: { Authorization: `Bearer ${tokens.access_token}` }, body: '{}' });
    expect(mcp.status).toBe(200);
    expect(mcpCalls).toBe(1);

    // The user presses "Sign out of all devices" in the app (POST /api/auth/logout-all).
    db.users[0].mcp_revoked_at = Date.now() + 1;
    clearLiveUserCache();
    const out = await call('/mcp', { method: 'POST', headers: { Authorization: `Bearer ${tokens.access_token}` }, body: '{}' });
    expect(out.status).toBe(401);
    expect(mcpCalls).toBe(1);
    const refresh = await call('/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id, resource: `${ORIGIN}/mcp` }).toString(),
    });
    expect(refresh.status).toBe(400);
    expect(((await refresh.json()) as { error: string }).error).toBe('invalid_grant');
  });

  it('a Google account with no app account is refused, recorded as an access request, never inserted', async () => {
    googleUser = { id: 'g-stranger', email: 'Stranger@Example.com', verified_email: true, name: 'Stranger' };
    const jar = new Jar();
    const { state } = await approveFlow(jar);
    const res = await call(`/callback?state=${encodeURIComponent(state)}&code=google-code`, { jar });
    expect(res.status).toBe(403);
    expect(await res.text()).toContain('Sign up in the app first');
    expect(db.accessRequests).toEqual([expect.objectContaining({ email: 'stranger@example.com', status: 'pending' })]);
    expect(db.sql.some((s) => /INSERT INTO users/i.test(s))).toBe(false);
    expect(db.users).toHaveLength(1);
    // …and lands in the admin's security log as mcp_oauth.failed / refused with the e-mail.
    await new Promise((r) => setTimeout(r, 0));
    expect(db.security.some((a) => a.includes('mcp_oauth.failed') && a.includes('refused') && a.includes('stranger@example.com'))).toBe(true);
  });

  it('matches an existing account by email only when Google says the email is verified', async () => {
    googleUser = { id: 'g-new-id', email: 'jerome@example.com', verified_email: false, name: 'Jerome' };
    let jar = new Jar();
    let flow = await approveFlow(jar);
    expect((await call(`/callback?state=${encodeURIComponent(flow.state)}&code=c`, { jar })).status).toBe(403);
    expect(db.users[0].google_id).toBe('g-jerome');

    googleUser = { ...googleUser, verified_email: true };
    jar = new Jar();
    flow = await approveFlow(jar);
    expect((await call(`/callback?state=${encodeURIComponent(flow.state)}&code=c`, { jar })).status).toBe(302);
    expect(db.users[0].google_id).toBe('g-new-id');
  });

  it("doesn't echo Google's error body", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('secret upstream detail', { status: 400 })));
    const jar = new Jar();
    const { state } = await approveFlow(jar);
    const res = await call(`/callback?state=${encodeURIComponent(state)}&code=c`, { jar });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain('secret upstream detail');
  });

  it('Google sign-in declined → back to the client with access_denied', async () => {
    const jar = new Jar();
    const { state } = await approveFlow(jar);
    const res = await call(`/callback?state=${encodeURIComponent(state)}&error=access_denied`, { jar });
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get('Location')!).searchParams.get('error')).toBe('access_denied');
  });
});

describe('canonicalResource', () => {
  it('is <origin>/mcp, https except on loopback', () => {
    expect(canonicalResource('https://chinese-learning-mcp.jeromeswannack.workers.dev/authorize?x=1')).toBe('https://chinese-learning-mcp.jeromeswannack.workers.dev/mcp');
    expect(canonicalResource('http://localhost:8788/mcp')).toBe('http://localhost:8788/mcp');
    expect(canonicalResource('http://Example.workers.dev/mcp')).toBe('https://example.workers.dev/mcp');
  });
});

// ---------- the Spanish connector (/es/mcp): docs/MCP.md "Two connectors" ----------

const ES_RESOURCE = `${ORIGIN}/es/mcp`;
const ZH_RESOURCE = `${ORIGIN}/mcp`;

async function tokenFor(jar: Jar, resource: string | null, tokenResource: string | null = resource) {
  const { state, verifier, client } = await approveFlow(jar, resource);
  const res = await call(`/callback?state=${encodeURIComponent(state)}&code=google-code`, { jar });
  if (res.status !== 302) return { status: res.status, html: await res.text() } as const;
  const code = new URL(res.headers.get('Location')!).searchParams.get('code')!;
  const token = await call('/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: CLAUDE_CALLBACK, code_verifier: verifier, ...(tokenResource ? { resource: tokenResource } : {}) }).toString(),
  });
  const body = (await token.json()) as { access_token: string; refresh_token: string; resource?: string };
  return { status: token.status, client, ...body } as const;
}

const mcp = (path: string, token: string) => call(path, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: '{}' });

async function refreshWith(refreshToken: string, clientId: string) {
  return call('/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId }).toString(),
  });
}

describe('the Spanish connector (/es/mcp)', () => {
  beforeEach(() => {
    // The same Google account also has a Spanish-app account (users.app = 'es', email NULL, app_email set).
    db.users.push({ id: 'es-1', email: null, app: 'es', app_email: 'jerome@example.com', name: 'Jerome', google_id: 'g-jerome' });
  });

  it('publishes its own resource; the authorization server lists both; /mcp metadata is unchanged', async () => {
    const meta = (await (await call('/.well-known/oauth-authorization-server')).json()) as Record<string, unknown>;
    expect(meta.issuer).toBe(ORIGIN);
    expect(meta.token_endpoint).toBe(`${ORIGIN}/token`);
    expect(meta.authorization_endpoint).toBe(`${ORIGIN}/authorize`);
    expect(meta.registration_endpoint).toBe(`${ORIGIN}/register`);
    expect(meta.protected_resources).toEqual([ZH_RESOURCE, ES_RESOURCE]);
    const es = (await (await call('/.well-known/oauth-protected-resource/es/mcp')).json()) as Record<string, unknown>;
    expect(es).toMatchObject({ resource: ES_RESOURCE, authorization_servers: [ORIGIN] });
    const zh = (await (await call('/.well-known/oauth-protected-resource/mcp')).json()) as Record<string, unknown>;
    expect(zh).toEqual({ resource: ZH_RESOURCE, authorization_servers: [ORIGIN], bearer_methods_supported: ['header'] });
    // An unauthenticated call is pointed at its own metadata.
    const challenge = await call('/es/mcp', { method: 'POST', body: '{}' });
    expect(challenge.status).toBe(401);
    expect(challenge.headers.get('WWW-Authenticate')).toContain('/.well-known/oauth-protected-resource/es/mcp');
    expect((await call('/mcp', { method: 'POST', body: '{}' })).headers.get('WWW-Authenticate')).toContain('/.well-known/oauth-protected-resource/mcp"');
  });

  it('the approval page names the Spanish-app account, in Chinese', async () => {
    const client = (await (await register([CLAUDE_CALLBACK])).json()) as { client_id: string };
    const html = await (await call(await authorizeUrl(client.client_id, 'v'.repeat(50), 'S256', CLAUDE_CALLBACK, ES_RESOURCE), { jar: new Jar() })).text();
    expect(html).toContain('想连接你的「西语口语」账号');
    expect(html).toContain('西语口语 · Spanish app');
    expect(html).not.toContain('Chinese Learning account');
  });

  it('signs in as the SPANISH account of the same Google e-mail; its token works on /es/mcp only', async () => {
    const t = await tokenFor(new Jar(), ES_RESOURCE);
    expect(t.status).toBe(200);
    if (!('access_token' in t)) throw new Error('no token');
    expect(t.resource).toBe(ES_RESOURCE);
    expect((await mcp('/es/mcp', t.access_token)).status).toBe(200);
    expect(served).toEqual([{ app: 'es', props: expect.objectContaining({ userId: 'es-1', userEmail: 'jerome@example.com', app: 'es' }) }]);
    // …never on the Chinese endpoint.
    expect((await mcp('/mcp', t.access_token)).status).toBe(401);
    expect(served).toHaveLength(1);
    // A refresh stays a Spanish-account token.
    const refresh = await refreshWith(t.refresh_token, t.client.client_id);
    expect(refresh.status).toBe(200);
    const again = (await refresh.json()) as { access_token: string };
    expect((await mcp('/es/mcp', again.access_token)).status).toBe(200);
    expect((await mcp('/mcp', again.access_token)).status).toBe(401);
  });

  it('the Chinese connector still signs in as the Chinese account; its token is refused on /es/mcp', async () => {
    const t = await tokenFor(new Jar(), ZH_RESOURCE);
    if (!('access_token' in t)) throw new Error('no token');
    expect((await mcp('/mcp', t.access_token)).status).toBe(200);
    expect(served).toEqual([{ app: 'zh', props: expect.objectContaining({ userId: 'user-1' }) }]);
    expect(served[0].props.app).toBeUndefined();
    expect((await mcp('/es/mcp', t.access_token)).status).toBe(401);
    expect(served).toHaveLength(1);
  });

  it('a client that names no resource gets the Chinese account, as before', async () => {
    const t = await tokenFor(new Jar(), null);
    if (!('access_token' in t)) throw new Error('no token');
    expect(t.resource).toBe(ZH_RESOURCE);
    expect((await mcp('/mcp', t.access_token)).status).toBe(200);
    expect(served[0]).toMatchObject({ app: 'zh', props: { userId: 'user-1' } });
  });

  it('no Spanish account → refused (never created), an es access request; the Chinese account is not a fallback', async () => {
    db.users = db.users.filter((u) => u.app !== 'es');
    const t = await tokenFor(new Jar(), ES_RESOURCE);
    expect(t.status).toBe(403);
    expect('html' in t && t.html).toContain('还没有「西语口语」账号');
    expect(db.accessRequests).toEqual([expect.objectContaining({ email: 'jerome@example.com', app: 'es' })]);
    expect(db.sql.some((s) => /INSERT INTO users/i.test(s))).toBe(false);
    expect(served).toEqual([]);
  });

  it('matches the Spanish account by its address only when Google verified it', async () => {
    googleUser = { id: 'g-other', email: 'Jerome@Example.com', verified_email: false, name: 'Jerome' };
    expect((await tokenFor(new Jar(), ES_RESOURCE)).status).toBe(403);
    googleUser = { ...googleUser, verified_email: true };
    const t = await tokenFor(new Jar(), ES_RESOURCE);
    if (!('access_token' in t)) throw new Error('no token');
    expect((await mcp('/es/mcp', t.access_token)).status).toBe(200);
    expect(served[0].props.userId).toBe('es-1');
  });

  it('"Sign out of all devices" in the Spanish app disconnects the Spanish connector', async () => {
    const t = await tokenFor(new Jar(), ES_RESOURCE);
    if (!('access_token' in t)) throw new Error('no token');
    expect((await mcp('/es/mcp', t.access_token)).status).toBe(200);
    db.users.find((u) => u.id === 'es-1')!.mcp_revoked_at = Date.now() + 1;
    clearLiveUserCache();
    expect((await mcp('/es/mcp', t.access_token)).status).toBe(401);
    const refresh = await refreshWith(t.refresh_token, t.client.client_id);
    expect(((await refresh.json()) as { error: string }).error).toBe('invalid_grant');
  });
});

describe('connectors made before the Spanish one keep working', () => {
  it('a token and refresh token issued by the previous single-resource provider still work on /mcp (and only there)', async () => {
    // The provider as it was: one resource, the combined OAuthProvider, its default handler completing the sign-in.
    type Helpers = import('@cloudflare/workers-oauth-provider').OAuthHelpers;
    const legacy = new OAuthProvider<Env>({
      apiHandlers: { '/mcp': { fetch: async () => new Response('legacy') } },
      defaultHandler: {
        fetch: async (req: Request, e: Env & { OAUTH_PROVIDER?: Helpers }) => {
          const request = await e.OAUTH_PROVIDER!.parseAuthRequest(req);
          const { redirectTo } = await e.OAUTH_PROVIDER!.completeAuthorization({
            request, userId: 'user-1', metadata: {}, scope: request.scope,
            props: { userId: 'user-1', userEmail: 'jerome@example.com', userName: 'Jerome', grantedAt: Date.now() } satisfies Props,
          });
          return new Response(null, { status: 302, headers: { Location: redirectTo } });
        },
      } as unknown as { fetch: (r: Request, e: Env) => Promise<Response> },
      authorizeEndpoint: '/authorize',
      tokenEndpoint: '/token',
      clientRegistrationEndpoint: '/register',
      resourceMetadata: { resource: canonicalResource(ORIGIN) },
    });
    const legacyCall = (path: string, init: RequestInit = {}) => legacy.fetch(new Request(new URL(path, ORIGIN), { ...init, redirect: 'manual' }), env, ctx());
    const client = (await (await legacyCall('/register', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_name: 'Claude', redirect_uris: [CLAUDE_CALLBACK], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }),
    })).json()) as { client_id: string };
    const verifier = 'l'.repeat(50);
    const auth = await legacyCall(await authorizeUrl(client.client_id, verifier));
    const code = new URL(auth.headers.get('Location')!).searchParams.get('code')!;
    const tokens = (await (await legacyCall('/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: CLAUDE_CALLBACK, code_verifier: verifier }).toString(),
    })).json()) as { access_token: string; refresh_token: string };
    expect(tokens.access_token).toBeTruthy();

    // The new provider, same KV: the old token is the Chinese account's, on /mcp only.
    expect((await mcp('/mcp', tokens.access_token)).status).toBe(200);
    expect(served).toEqual([{ app: 'zh', props: expect.objectContaining({ userId: 'user-1' }) }]);
    expect((await mcp('/es/mcp', tokens.access_token)).status).toBe(401);
    const refresh = await refreshWith(tokens.refresh_token, client.client_id);
    expect(refresh.status).toBe(200);
    const again = (await refresh.json()) as { access_token: string; resource?: string };
    expect(again.resource).toBe(ZH_RESOURCE);
    expect((await mcp('/mcp', again.access_token)).status).toBe(200);
  });
});

// ---------- tokens minted directly (no Google): any origin, any props ----------

type Helpers = import('@cloudflare/workers-oauth-provider').OAuthHelpers;

/**
 * The real provider for `origin`, whose sign-in page completes at once with `props` (the test's
 * stand-in for Google + findMcpUser), so a test can mint a token for any host, resource and props.
 */
function mintingProvider(origin: string, props: Partial<Props> & { userId: string }) {
  return createOAuthProvider(origin, { zh: mcpServer('zh'), es: mcpServer('es') }, {
    fetch: async (req: Request, e: Env) => {
      const helpers = (e as Env & { OAUTH_PROVIDER: Helpers }).OAUTH_PROVIDER;
      const request = await helpers.parseAuthRequest(req);
      const { redirectTo } = await helpers.completeAuthorization({ request, userId: props.userId, metadata: {}, scope: request.scope, props });
      return new Response(null, { status: 302, headers: { Location: redirectTo } });
    },
  });
}

async function mint(origin: string, resourcePath: '/mcp' | '/es/mcp', props: Partial<Props> & { userId: string }) {
  const p = mintingProvider(origin, props);
  const at = (path: string, init: RequestInit = {}) => p.fetch(new Request(new URL(path, origin), { ...init, redirect: 'manual' }), env, ctx());
  const client = (await (await at('/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: [CLAUDE_CALLBACK], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }),
  })).json()) as { client_id: string };
  const verifier = 'm'.repeat(50);
  const q = new URLSearchParams({
    response_type: 'code', client_id: client.client_id, redirect_uri: CLAUDE_CALLBACK, state: 's',
    code_challenge: await s256(verifier), code_challenge_method: 'S256', scope: '', resource: `${origin}${resourcePath}`,
  });
  const code = new URL((await at(`/authorize?${q}`)).headers.get('Location')!).searchParams.get('code')!;
  const tokens = (await (await at('/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: CLAUDE_CALLBACK, code_verifier: verifier }).toString(),
  })).json()) as { access_token: string; refresh_token: string; resource?: string; error?: string; error_description?: string };
  return { ...tokens, clientId: client.client_id, at };
}

/** Call an MCP endpoint on `origin` through the real (Google) provider. */
async function mcpAt(origin: string, path: string, token: string) {
  const p = createOAuthProvider(canonicalOrigin(origin), { zh: mcpServer('zh'), es: mcpServer('es') }, createOAuthApp() as unknown as { fetch: (r: Request, e: Env, c: ExecutionContext) => Promise<Response> });
  return p.fetch(new Request(new URL(path, origin), { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: '{}' }), env, ctx());
}

describe('belt and braces: the grant\'s app, the endpoint and the account row must agree', () => {
  beforeEach(() => {
    db.users.push({ id: 'es-1', email: null, app: 'es', app_email: 'jerome@example.com', name: 'Jerome', google_id: 'g-jerome' });
  });
  const grantKeys = () => [...kv.store.keys()].filter((k) => k.startsWith('grant:'));

  it('an /es/mcp grant whose props lack the app: refused at the code exchange (Spanish row) or at the endpoint (Chinese row)', async () => {
    // The Spanish account with no app in the grant: the token exchange already refuses it.
    const refused = await mint(ORIGIN, '/es/mcp', { userId: 'es-1', userEmail: 'jerome@example.com', userName: 'Jerome' });
    expect(refused.access_token).toBeUndefined();
    expect(refused).toMatchObject({ error: 'invalid_grant', error_description: expect.stringContaining('other app') });
    // A Chinese account's grant (no app) bound to /es/mcp: the endpoint refuses it (props.app must be 'es').
    const t = await mint(ORIGIN, '/es/mcp', { userId: 'user-1', userEmail: 'jerome@example.com', userName: 'Jerome' });
    expect(t.access_token).toBeTruthy();
    const res = await mcp('/es/mcp', t.access_token);
    expect(res.status).toBe(401);
    expect(await res.text()).toContain('other app');
    expect((await mcp('/mcp', t.access_token)).status).toBe(401); // and its audience keeps it off /mcp
    expect(served).toEqual([]);
  });

  it('a Spanish grant on a row that is (now) a Chinese account → wrong_app: 401, the grants are NOT revoked; refresh refused', async () => {
    const t = await mint(ORIGIN, '/es/mcp', { userId: 'es-1', app: 'es', userEmail: 'jerome@example.com', userName: 'Jerome' });
    expect((await mcp('/es/mcp', t.access_token)).status).toBe(200);
    const before = grantKeys();
    db.users.find((u) => u.id === 'es-1')!.app = 'zh';
    clearLiveUserCache();
    const res = await mcp('/es/mcp', t.access_token);
    expect(res.status).toBe(401);
    expect(await res.text()).toContain('other app');
    await new Promise((r) => setTimeout(r, 0));
    expect(grantKeys()).toEqual(before);
    const refresh = await refreshWith(t.refresh_token, t.clientId);
    expect(((await refresh.json()) as { error: string }).error).toBe('invalid_grant');
    expect(served).toHaveLength(1);
  });

  it('a Chinese grant on a row that is a Spanish account is refused the same way', async () => {
    const t = await mint(ORIGIN, '/mcp', { userId: 'es-1', userEmail: 'jerome@example.com', userName: 'Jerome' });
    const res = await mcp('/mcp', t.access_token);
    expect(res.status).toBe(401);
    expect(served).toEqual([]);
  });

  it('a Chinese-endpoint token claiming app es is refused', async () => {
    const t = await mint(ORIGIN, '/mcp', { userId: 'user-1', app: 'es', userEmail: 'jerome@example.com', userName: 'Jerome' });
    expect((await mcp('/mcp', t.access_token)).status).toBe(401);
    expect(served).toEqual([]);
  });
});

describe('a token is good on the host it was made on only', () => {
  const WORKERS_DEV = 'https://chinese-learning-mcp.jeromeswannack.workers.dev';
  const CUSTOM = 'https://mcp.jeromelanguage.com';

  it('workers.dev tokens are refused on mcp.jeromelanguage.com and vice versa, for both connectors', async () => {
    db.users.push({ id: 'es-1', email: null, app: 'es', app_email: 'jerome@example.com', name: 'Jerome', google_id: 'g-jerome' });
    const zhDev = await mint(WORKERS_DEV, '/mcp', { userId: 'user-1', userEmail: 'jerome@example.com', userName: 'Jerome' });
    const esCustom = await mint(CUSTOM, '/es/mcp', { userId: 'es-1', app: 'es', userEmail: 'jerome@example.com', userName: 'Jerome' });
    expect((await mcpAt(WORKERS_DEV, '/mcp', zhDev.access_token)).status).toBe(200);
    expect((await mcpAt(CUSTOM, '/mcp', zhDev.access_token)).status).toBe(401);
    expect((await mcpAt(CUSTOM, '/es/mcp', esCustom.access_token)).status).toBe(200);
    expect((await mcpAt(WORKERS_DEV, '/es/mcp', esCustom.access_token)).status).toBe(401);
    expect(served.map((s) => s.app)).toEqual(['zh', 'es']);
    // A refresh on the other host is refused too (its issuer never issued that grant's audience).
    const crossRefresh = await mintingProvider(CUSTOM, { userId: 'user-1' }).fetch(new Request(`${CUSTOM}/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: zhDev.refresh_token, client_id: zhDev.clientId }).toString(),
    }), env, ctx());
    expect(crossRefresh.status).toBe(400);
  });
});

describe('grants from before resource binding (pre-1.x: no stored resource / audience)', () => {
  it('stay the Chinese account\'s on /mcp; refused on /es/mcp; a refresh binds them to /mcp', async () => {
    const t = await mint(ORIGIN, '/mcp', { userId: 'user-1', userEmail: 'jerome@example.com', userName: 'Jerome' });
    // Make the stored grant and token look like a pre-1.x one: no resource, no audience.
    let stripped = 0;
    for (const [key, entry] of kv.store) {
      if (!key.startsWith('grant:') && !key.startsWith('token:')) continue;
      const value = JSON.parse(entry.value) as Record<string, unknown>;
      if ('resource' in value) { delete value.resource; stripped += 1; }
      if ('audience' in value) { delete value.audience; stripped += 1; }
      kv.store.set(key, { ...entry, value: JSON.stringify(value) });
    }
    expect(stripped).toBeGreaterThanOrEqual(2);
    expect((await mcp('/mcp', t.access_token)).status).toBe(200);
    expect((await mcp('/es/mcp', t.access_token)).status).toBe(401);
    // Asking to move it to the Spanish resource is refused; a plain refresh binds it to /mcp.
    const retarget = await call('/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: t.clientId, resource: ES_RESOURCE }).toString(),
    });
    expect(retarget.status).toBe(400);
    const refresh = await refreshWith(t.refresh_token, t.clientId);
    expect(refresh.status).toBe(200);
    const again = (await refresh.json()) as { access_token: string; resource?: string };
    expect(again.resource).toBe(ZH_RESOURCE);
    expect((await mcp('/mcp', again.access_token)).status).toBe(200);
    expect((await mcp('/es/mcp', again.access_token)).status).toBe(401);
    expect(served.map((s) => s.app)).toEqual(['zh', 'zh']);
  });
});

describe('access requests from the MCP sign-in', () => {
  it('an address Google did not verify is tagged email_unverified and never renames or re-opens a row', async () => {
    googleUser = { id: 'g-new', email: 'Someone@Example.com', verified_email: false, name: 'Someone' };
    await tokenFor(new Jar(), ES_RESOURCE);
    expect(db.accessRequests).toEqual([expect.objectContaining({ email: 'someone@example.com', app: 'es', email_unverified: 1 })]);
    db.accessRequests[0].status = 'approved';
    await tokenFor(new Jar(), ES_RESOURCE);
    expect(db.accessRequests[0]).toMatchObject({ status: 'approved', attempts: 2 });
    // A verified one is not tagged, and in the security log it is the Spanish connector's.
    googleUser = { id: 'g-v', email: 'verified@example.com', verified_email: true, name: 'V' };
    await tokenFor(new Jar(), ZH_RESOURCE);
    expect(db.accessRequests[1]).toMatchObject({ email: 'verified@example.com', app: 'zh', email_unverified: 0 });
    await new Promise((r) => setTimeout(r, 0));
    expect(db.security.some((a) => a.includes('mcp_oauth.failed') && a.includes('mcp-es'))).toBe(true);
  });
});

describe('appForResource', () => {
  it('/es/mcp is the Spanish app; everything else the Chinese app', () => {
    expect(appForResource(`${ORIGIN}/es/mcp`)).toBe('es');
    expect(appForResource('https://mcp.jeromelanguage.com/es/mcp')).toBe('es');
    expect(appForResource(`${ORIGIN}/mcp`)).toBe('zh');
    expect(appForResource(undefined)).toBe('zh');
    expect(appForResource('not a url')).toBe('zh');
    expect(canonicalResource('https://MCP.jeromelanguage.com/x', 'es')).toBe('https://mcp.jeromelanguage.com/es/mcp');
  });
});
