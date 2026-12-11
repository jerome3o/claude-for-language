/**
 * The OAuth 2.1 authorization server and the two MCP endpoints it protects.
 *
 * One worker, one issuer per origin, TWO protected resources (docs/MCP.md "Two connectors"):
 *   - `<origin>/mcp`     — the Chinese app's account (every connector made before Dec 2026 points here);
 *   - `<origin>/es/mcp`  — the Spanish app's account (西语口语) of the same Google e-mail.
 * Every grant and access token is bound to exactly one of them (RFC 8707: the client names the
 * resource it connects to; the library stores it as the token's audience), so a Chinese-app token
 * is refused at `/es/mcp` and a Spanish one at `/mcp`. The sign-in (oauth/handler.ts) resolves the
 * account of the app the request's resource names, and the grant's props carry that app; the
 * handlers check it again (`requireLiveUser`).
 *
 * Unchanged for the Chinese connector:
 * - the canonical resource is `<origin>/mcp`, so it follows `wrangler dev`'s localhost origin and
 *   production's hosts; a request that omits `resource` gets it (`defaultResource`), and grants
 *   made before resource binding bind to it (`legacyGrantResource`);
 * - /authorize, /token, /register, the metadata documents and the Google /callback stay where they
 *   were; S256 PKCE only; /register accepts only Claude's and loopback redirect URIs
 *   (redirect-policy.ts).
 * - A grant whose user no longer exists in D1 (an admin deleted the account), or made before the
 *   account's last "Sign out of all devices" (users.mcp_revoked_at), is refused on every MCP request
 *   and revoked; a refresh for it fails with invalid_grant.
 */
import {
  OAuthAuthorizationServer,
  OAuthError,
  OAuthResourceServer,
  type OAuthHelpers,
} from '@cloudflare/workers-oauth-provider';
import type { Env, McpApp, Props } from '../types.js';
import { checkClientRegistration } from './redirect-policy.js';
import { grantStatus } from './users.js';

type FetchHandler = { fetch: (request: Request, env: Env, ctx: ExecutionContext) => Response | Promise<Response> };

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Each app's MCP endpoint path. The Chinese one is the original `/mcp`. */
export const MCP_PATHS: Record<McpApp, string> = { zh: '/mcp', es: '/es/mcp' };

/** `<origin>` of a request, lowercase; https unless the host is a loopback one (the issuer). */
export function canonicalOrigin(requestUrl: string): string {
  const url = new URL(requestUrl);
  const host = url.host.toLowerCase();
  const protocol = LOOPBACK.has(url.hostname.toLowerCase()) ? url.protocol : 'https:';
  return `${protocol}//${host}`;
}

/** `<origin>/mcp` (or `<origin>/es/mcp` for the Spanish app), lowercase; https unless loopback. */
export function canonicalResource(requestUrl: string, app: McpApp = 'zh'): string {
  return `${canonicalOrigin(requestUrl)}${MCP_PATHS[app]}`;
}

/** Which app a (canonical) resource names: `/es/mcp` = the Spanish app; anything else = the Chinese app. */
export function appForResource(resource: string | null | undefined): McpApp {
  if (!resource) return 'zh';
  try {
    return new URL(resource).pathname === MCP_PATHS.es ? 'es' : 'zh';
  } catch {
    return 'zh';
  }
}

/** The app a grant's props belong to (a grant made before the Spanish connector existed = zh). */
export function appOfProps(props: Partial<Props> | undefined | null): McpApp {
  return props?.app === 'es' ? 'es' : 'zh';
}

/** Revoke the user's grants — all of them, or only those made before `before` (epoch ms). */
async function revokeGrants(helpers: OAuthHelpers | undefined, userId: string, before?: number): Promise<void> {
  if (!helpers) return;
  try {
    let cursor: string | undefined;
    do {
      const page = await helpers.listUserGrants(userId, { cursor });
      for (const grant of page.items) {
        if (before === undefined || grant.createdAt * 1000 < before) await helpers.revokeGrant(grant.id, userId);
      }
      cursor = page.cursor;
    } while (cursor);
  } catch (err) {
    console.error('[mcp oauth] Failed to revoke grants:', err instanceof Error ? err.message : 'unknown');
  }
}

function invalidToken(description: string): Response {
  return new Response(JSON.stringify({ error: 'invalid_token', error_description: description }), {
    status: 401,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'WWW-Authenticate': `Bearer error="invalid_token", error_description="${description}"`,
    },
  });
}

/**
 * The account behind the token must still exist, belong to this endpoint's app, and the grant must
 * be newer than its last "Sign out of all devices"; otherwise 401 and the stale grants are revoked.
 */
export function requireLiveUser(app: McpApp, handler: FetchHandler, helpersFor: (env: Env) => OAuthHelpers | undefined = () => undefined): FetchHandler {
  return {
    async fetch(request, env, ctx) {
      const props = (ctx as ExecutionContext & { props?: Partial<Props> }).props;
      const userId = props?.userId;
      // Belt and braces: the token's audience already names this endpoint's app.
      if (appOfProps(props) !== app) return invalidToken('This connection belongs to the other app - connect again');
      const status = await grantStatus(env.DB, userId, props?.grantedAt, app);
      if (status.kind === 'live') return handler.fetch(request, env, ctx);
      if (status.kind === 'wrong_app') return invalidToken('This connection belongs to the other app - connect again');
      const helpers = helpersFor(env);
      if (status.kind === 'gone') {
        if (userId) ctx.waitUntil(revokeGrants(helpers, userId));
        return invalidToken('This account no longer exists');
      }
      if (userId) ctx.waitUntil(revokeGrants(helpers, userId, status.revokedAt));
      return invalidToken('Signed out of all devices - connect again');
    },
  };
}

const RESOURCE_NAMES: Record<McpApp, string | undefined> = {
  zh: undefined,
  es: '西语口语 · Spanish app',
};

/** Paths the application (oauth/handler.ts) serves itself: the sign-in pages and the health checks. */
const APP_PATHS = new Set(['/authorize', '/callback', '/', '/health']);

/** Is `pathname` the endpoint `base` or below it (`/mcp`, `/mcp/…`; never `/mcpx`)? */
function under(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

const PRM_PREFIX = '/.well-known/oauth-protected-resource';

export interface McpOAuthProvider {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response>;
}

/**
 * The authorization server for one origin + its two resource servers, behind one fetch():
 *   /mcp…, its metadata             → the Chinese app's MCP server (token audience `<origin>/mcp`)
 *   /es/mcp…, its metadata          → the Spanish app's MCP server (token audience `<origin>/es/mcp`)
 *   /authorize, /callback, /, /health → the sign-in pages (`defaultHandler`, with `env.OAUTH_PROVIDER`)
 *   anything else                   → the authorization server (metadata, /token, /register), else the pages' 404
 */
export function createOAuthProvider(origin: string, handlers: Record<McpApp, FetchHandler>, defaultHandler: FetchHandler): McpOAuthProvider {
  const resources: Record<McpApp, string> = { zh: `${origin}${MCP_PATHS.zh}`, es: `${origin}${MCP_PATHS.es}` };
  const authorizationServer = new OAuthAuthorizationServer<Env>({
    issuer: origin,
    resources: [resources.zh, resources.es],
    // Clients that don't name a resource (older ones), and grants made before resource binding,
    // are the Chinese app's — exactly what this server did before the Spanish connector.
    defaultResource: resources.zh,
    legacyGrantResource: resources.zh,
    authorizeEndpoint: '/authorize',
    tokenEndpoint: '/token',
    clientRegistrationEndpoint: '/register',
    clientRegistrationCallback: ({ clientMetadata }) => checkClientRegistration(clientMetadata),
    tokenExchangeCallback: async ({ userId, props, env }) => {
      const p = props as Partial<Props> | undefined;
      const status = await grantStatus(env.DB, userId, p?.grantedAt, appOfProps(p));
      if (status.kind === 'gone') throw new OAuthError('invalid_grant', { description: 'This account no longer exists' });
      if (status.kind === 'wrong_app') throw new OAuthError('invalid_grant', { description: 'This connection belongs to the other app - connect again' });
      if (status.kind === 'revoked') throw new OAuthError('invalid_grant', { description: 'Signed out of all devices - connect again' });
    },
    onError: ({ status, code, internal }) => {
      // The stable reason only — never the token, the request body or upstream text.
      if (status !== 401) console.warn('[mcp oauth]', status, code, internal?.category, internal?.reason);
    },
  });
  const helpersFor = (env: Env): OAuthHelpers => authorizationServer.getOAuthApi(env);

  const resourceServer = (app: McpApp) => new OAuthResourceServer<Env, Props>({
    resourceMetadata: {
      resource: resources[app],
      authorization_servers: [origin],
      ...(RESOURCE_NAMES[app] ? { resource_name: RESOURCE_NAMES[app] } : {}),
    },
    handler: requireLiveUser(app, handlers[app], helpersFor),
    validateToken: (env) => (resource, token) => authorizationServer.validateToken<Props>(resource, token, env),
  });
  const servers: Record<McpApp, OAuthResourceServer<Env, Props>> = { zh: resourceServer('zh'), es: resourceServer('es') };

  return {
    async fetch(request, env, ctx) {
      const { pathname } = new URL(request.url);
      // The Spanish endpoint first: `/es/mcp` is not under `/mcp`, but keep the order explicit.
      if (under(pathname, MCP_PATHS.es) || pathname === `${PRM_PREFIX}${MCP_PATHS.es}`) return servers.es.fetch(request, env, ctx);
      if (under(pathname, MCP_PATHS.zh) || pathname === `${PRM_PREFIX}${MCP_PATHS.zh}`) return servers.zh.fetch(request, env, ctx);
      // The sign-in pages get the helpers as the combined provider gave them (a copy of env, so one
      // origin's helpers never leak into another origin's requests in the same isolate).
      const pagesEnv = { ...env, OAUTH_PROVIDER: helpersFor(env) } as Env;
      if (APP_PATHS.has(pathname)) return defaultHandler.fetch(request, pagesEnv, ctx);
      const res = await authorizationServer.fetch(request, env, ctx);
      if (res.status === 404 && !pathname.startsWith(PRM_PREFIX)) return defaultHandler.fetch(request, pagesEnv, ctx);
      return res;
    },
  };
}

/** One provider per origin (production has two hosts; `wrangler dev` another). */
export function providerCache(handlers: Record<McpApp, FetchHandler>, defaultHandler: FetchHandler) {
  const providers = new Map<string, McpOAuthProvider>();
  return (requestUrl: string): McpOAuthProvider => {
    const origin = canonicalOrigin(requestUrl);
    let provider = providers.get(origin);
    if (!provider) {
      if (providers.size > 16) providers.clear();
      provider = createOAuthProvider(origin, handlers, defaultHandler);
      providers.set(origin, provider);
    }
    return provider;
  };
}
