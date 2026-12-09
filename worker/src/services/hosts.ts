/**
 * The app's public addresses, in ONE place (docs/ARCHITECTURE.md "Addresses").
 *
 * Two sets of hosts serve the same app, and BOTH keep working:
 * - the original ones: the web app on `chinese-learning-2x9.pages.dev`, the API on
 *   `chinese-learning-api.jeromeswannack.workers.dev` (installed PWAs, the Lab / hybrid /
 *   desktop apps and every existing link use these);
 * - the custom domain (Dec 2026): `zh.jeromelanguage.com` (web) and `api.jeromelanguage.com`
 *   (this worker, a Workers Custom Domain in wrangler.toml) — for new users, e.g. in places
 *   where *.workers.dev / *.pages.dev are unreliable.
 *
 * The lists are wrangler `[vars]` (`FRONTEND_URL`, `WEB_ORIGINS`, `API_ORIGINS`) with the
 * defaults below, so a new host (es.jeromelanguage.com later) is a config line, not code.
 * Every redirect target and every Google `redirect_uri` is checked against them: never an
 * open redirect.
 */
import type { Env } from '../types';

export const LEGACY_WEB_ORIGIN = 'https://chinese-learning-2x9.pages.dev';
export const LEGACY_API_ORIGIN = 'https://chinese-learning-api.jeromeswannack.workers.dev';
export const CUSTOM_WEB_ORIGIN = 'https://zh.jeromelanguage.com';
export const CUSTOM_API_ORIGIN = 'https://api.jeromelanguage.com';
/** `npm run dev`'s web app, where an http (local) API sends sign-ins by default. */
export const DEV_WEB_ORIGIN = 'http://localhost:3000';

const DEFAULT_WEB_ORIGINS = [LEGACY_WEB_ORIGIN, CUSTOM_WEB_ORIGIN];
const DEFAULT_API_ORIGINS = [LEGACY_API_ORIGIN, CUSTOM_API_ORIGIN];

/** Cloudflare Pages preview deployments of the web app (`<hash>.chinese-learning-2x9.pages.dev`). */
const PREVIEW_WEB_ORIGIN = /^https:\/\/[a-z0-9-]+\.chinese-learning-2x9\.pages\.dev$/;
const LOOPBACK_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

export type HostEnv = Partial<Pick<Env, 'FRONTEND_URL' | 'WEB_ORIGINS' | 'API_ORIGINS'>>;

function csv(value: string | undefined | null): string[] {
  return (value || '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
}

/** A local (http, loopback) request: `wrangler dev`, E2E. */
function isLocalRequest(requestUrl: string): boolean {
  try {
    const url = new URL(requestUrl);
    return url.protocol === 'http:' && LOOPBACK_ORIGIN.test(url.origin);
  } catch {
    return false;
  }
}

/** The web app's origins this API may send a browser back to. */
export function webOrigins(env: HostEnv | undefined): string[] {
  const configured = csv(env?.WEB_ORIGINS);
  return configured.length ? configured : DEFAULT_WEB_ORIGINS;
}

/** This API's own public origins (each must be registered as a Google redirect URI). */
export function apiOrigins(env: HostEnv | undefined): string[] {
  const configured = csv(env?.API_ORIGINS);
  return configured.length ? configured : DEFAULT_API_ORIGINS;
}

/**
 * Is `origin` a web app this API may redirect to? An exact configured origin, a Pages preview,
 * or — only when the request itself is local — a localhost dev server on any port.
 */
export function isKnownWebOrigin(origin: string | null | undefined, env: HostEnv | undefined, requestUrl: string): boolean {
  if (!origin) return false;
  if (webOrigins(env).includes(origin)) return true;
  if (PREVIEW_WEB_ORIGIN.test(origin)) return true;
  return LOOPBACK_ORIGIN.test(origin) && isLocalRequest(requestUrl);
}

/** The web app when nothing better is known: `FRONTEND_URL` (the original pages.dev site), or the dev server locally. */
export function defaultFrontendUrl(env: HostEnv | undefined, requestUrl: string): string {
  if (!requestUrl.startsWith('https')) return DEV_WEB_ORIGIN;
  return (env?.FRONTEND_URL || '').trim().replace(/\/+$/, '') || LEGACY_WEB_ORIGIN;
}

/** `value` as an origin if it is a known web app, else null. Accepts a full URL (a Referer). */
export function knownWebOrigin(value: string | null | undefined, env: HostEnv | undefined, requestUrl: string): string | null {
  if (!value) return null;
  let origin: string;
  try {
    origin = new URL(value).origin;
  } catch {
    return null;
  }
  return isKnownWebOrigin(origin, env, requestUrl) ? origin : null;
}

/**
 * Where the SPA the caller is using lives, for redirects and links it will open (invites,
 * call links). The caller's Origin (or Referer) when it is a known web app, else the default.
 * An unknown Origin is never echoed into a link.
 */
export function resolveFrontendUrl(req: Request, env: HostEnv | undefined): string {
  return knownWebOrigin(req.headers.get('Origin'), env, req.url)
    ?? knownWebOrigin(req.headers.get('Referer'), env, req.url)
    ?? defaultFrontendUrl(env, req.url);
}

export const AUTH_CALLBACK_PATH = '/api/auth/callback';

/**
 * The Google `redirect_uri` for a sign-in that reached this worker at `requestUrl`: the same
 * host when it is one of this API's known origins (each is registered in Google Cloud Console)
 * or a local dev server; otherwise the original workers.dev callback. Login and callback use
 * this one function, so the two always match.
 */
export function googleRedirectUri(requestUrl: string, env: HostEnv | undefined): string {
  const url = new URL(requestUrl);
  if (isLocalRequest(requestUrl) || apiOrigins(env).includes(url.origin)) return `${url.origin}${AUTH_CALLBACK_PATH}`;
  return `${LEGACY_API_ORIGIN}${AUTH_CALLBACK_PATH}`;
}
