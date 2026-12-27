/**
 * Shared types for the MCP server. `Env` is the Worker's bindings; `Props`
 * is what the OAuth layer hands the McpAgent after Google sign-in.
 */

export interface Env {
  DB: D1Database;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  COOKIE_ENCRYPTION_KEY: string;
  ENVIRONMENT: string;
  /** The main API's address in production (wrangler.toml `[vars]`). */
  API_URL?: string;
  OAUTH_KV: KVNamespace;
  /** The Spanish app's MCP agent (docs/MCP.md "Two connectors"); absent in unit tests. */
  MCP_ES_OBJECT?: DurableObjectNamespace;
}

/**
 * Which app's account a connection acts on (docs/MCP.md "Two connectors"): `/mcp` = the Chinese
 * app ('zh', as always), `/es/mcp` = the Spanish app ('es', 西语口语). Same ids as shared/es/app.ts.
 */
export type McpApp = 'zh' | 'es';

/** Props passed to the MCP server after authentication */
export type Props = {
  userId: string;
  userEmail: string | null;
  userName: string | null;
  /** When this grant was made (epoch ms); "Sign out of all devices" revokes older ones. Absent on old grants. */
  grantedAt?: number;
  /**
   * The app whose account this grant acts on ('es' = the Spanish app's, made through `/es/mcp`).
   * Absent on every grant made before the Spanish connector = the Chinese app.
   */
  app?: McpApp;
};

/** Base URL of the main API worker (same D1, all the business logic). */
export function apiBaseUrl(env: Env): string {
  if (env.ENVIRONMENT !== 'production') return 'http://localhost:8787';
  return (env.API_URL || 'https://chinese-learning-api.jeromeswannack.workers.dev').replace(/\/+$/, '');
}
