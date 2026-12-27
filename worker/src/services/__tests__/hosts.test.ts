import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CUSTOM_API_ORIGIN,
  CUSTOM_WEB_ORIGIN,
  LEGACY_API_ORIGIN,
  LEGACY_WEB_ORIGIN,
  defaultFrontendUrl,
  googleRedirectUri,
  isKnownWebOrigin,
  knownWebOrigin,
  resolveFrontendUrl,
  signInFallbackUrl,
  webAppUrl,
} from '../hosts';
import { allowedCorsOrigin, corsExtraOrigins } from '../cors-origins';
import { encodeOAuthState, parseOAuthState } from '../auth';

const PROD = `${LEGACY_API_ORIGIN}/api/auth/login`;
const PROD_NEW = `${CUSTOM_API_ORIGIN}/api/auth/login`;
const LOCAL = 'http://localhost:8787/api/auth/login';
// What wrangler.toml [vars] holds; the code defaults are the same.
const ENV = {
  FRONTEND_URL: CUSTOM_WEB_ORIGIN,
  WEB_ORIGINS: `${LEGACY_WEB_ORIGIN},${CUSTOM_WEB_ORIGIN}`,
  API_ORIGINS: `${LEGACY_API_ORIGIN},${CUSTOM_API_ORIGIN}`,
};

describe('web origins sign-in may return to (no open redirect)', () => {
  it('accepts both web addresses, with or without config', () => {
    for (const env of [ENV, undefined, {}]) {
      expect(isKnownWebOrigin(LEGACY_WEB_ORIGIN, env, PROD)).toBe(true);
      expect(isKnownWebOrigin(CUSTOM_WEB_ORIGIN, env, PROD_NEW)).toBe(true);
      expect(isKnownWebOrigin('https://abc123.chinese-learning-2x9.pages.dev', env, PROD)).toBe(true);
    }
  });

  it('refuses everything else', () => {
    for (const o of [
      'https://evil.example',
      'https://zh.jeromelanguage.com.evil.example',
      'https://evil-zh.jeromelanguage.com',
      'http://zh.jeromelanguage.com',
      'https://es.jeromelanguage.com',
      'https://chinese-learning-2x9.pages.dev.evil.example',
      'https://evilchinese-learning-2x9.pages.dev',
      'javascript:alert(1)',
      'null',
      '',
    ]) expect(isKnownWebOrigin(o, ENV, PROD)).toBe(false);
    expect(isKnownWebOrigin(undefined, ENV, PROD)).toBe(false);
  });

  it('allows a localhost dev server only for a local (http) API', () => {
    expect(isKnownWebOrigin('http://localhost:3040', ENV, LOCAL)).toBe(true);
    expect(isKnownWebOrigin('http://127.0.0.1:5173', ENV, 'http://127.0.0.1:8840/api/auth/login')).toBe(true);
    expect(isKnownWebOrigin('http://localhost:3000', ENV, PROD)).toBe(false);
    expect(isKnownWebOrigin('http://localhost.evil.example:3000', ENV, LOCAL)).toBe(false);
  });

  it('a new address is config, not code', () => {
    const env = { ...ENV, WEB_ORIGINS: `${ENV.WEB_ORIGINS},https://es.jeromelanguage.com` };
    expect(isKnownWebOrigin('https://es.jeromelanguage.com', env, PROD)).toBe(true);
  });

  it('knownWebOrigin reduces a URL (a Referer) to its origin, or null', () => {
    expect(knownWebOrigin(`${CUSTOM_WEB_ORIGIN}/join/abc?x=1`, ENV, PROD_NEW)).toBe(CUSTOM_WEB_ORIGIN);
    expect(knownWebOrigin('https://evil.example/https://zh.jeromelanguage.com', ENV, PROD)).toBeNull();
    expect(knownWebOrigin('not a url', ENV, PROD)).toBeNull();
  });

  it('the app’s address is FRONTEND_URL, or the dev server locally', () => {
    expect(defaultFrontendUrl(ENV, PROD)).toBe(CUSTOM_WEB_ORIGIN);
    expect(defaultFrontendUrl(undefined, PROD)).toBe(CUSTOM_WEB_ORIGIN);
    expect(defaultFrontendUrl({ FRONTEND_URL: 'https://their.example/' }, PROD)).toBe('https://their.example');
    expect(webAppUrl({ FRONTEND_URL: 'https://their.example/' })).toBe('https://their.example');
    expect(defaultFrontendUrl(ENV, LOCAL)).toBe('http://localhost:3000');
  });

  it('a sign-in that doesn’t say where it started ends on the original site, whatever the app’s address is', () => {
    for (const env of [ENV, undefined, {}]) expect(signInFallbackUrl(env, PROD)).toBe(LEGACY_WEB_ORIGIN);
    expect(signInFallbackUrl({ FRONTEND_URL: 'https://their.example', WEB_ORIGINS: 'https://their.example' }, PROD)).toBe('https://their.example');
    expect(signInFallbackUrl(ENV, LOCAL)).toBe('http://localhost:3000');
  });

  it('wrangler.toml: links use the new address, and the original one stays first in WEB_ORIGINS', () => {
    const toml = readFileSync(join(__dirname, '../../../wrangler.toml'), 'utf8');
    const value = (name: string) => new RegExp(`^${name} = "(.*)"$`, 'm').exec(toml)![1];
    expect({ FRONTEND_URL: value('FRONTEND_URL'), WEB_ORIGINS: value('WEB_ORIGINS'), API_ORIGINS: value('API_ORIGINS') }).toEqual(ENV);
  });
});

describe('resolveFrontendUrl (invite / call / install links)', () => {
  const req = (headers: Record<string, string>, url = `${LEGACY_API_ORIGIN}/api/invites`) => new Request(url, { headers });

  it('is the app’s address, also from the original site', () => {
    expect(resolveFrontendUrl(req({ Origin: CUSTOM_WEB_ORIGIN }), ENV)).toBe(CUSTOM_WEB_ORIGIN);
    expect(resolveFrontendUrl(req({ Origin: LEGACY_WEB_ORIGIN }), ENV)).toBe(CUSTOM_WEB_ORIGIN);
    expect(resolveFrontendUrl(req({ Referer: `${LEGACY_WEB_ORIGIN}/connections` }), ENV)).toBe(CUSTOM_WEB_ORIGIN);
  });

  it('a preview, a dev server and another language’s site keep their own', () => {
    const preview = 'https://abc123.chinese-learning-2x9.pages.dev';
    expect(resolveFrontendUrl(req({ Origin: preview }), ENV)).toBe(preview);
    expect(resolveFrontendUrl(req({ Origin: 'http://localhost:3040' }, 'http://localhost:8787/api/invites'), ENV)).toBe('http://localhost:3040');
    const es = 'https://es.jeromelanguage.com';
    expect(resolveFrontendUrl(req({ Origin: es }), { ...ENV, WEB_ORIGINS: `${ENV.WEB_ORIGINS},${es}` })).toBe(es);
  });

  it('never echoes an unknown Origin into a link', () => {
    expect(resolveFrontendUrl(req({ Origin: 'https://evil.example' }), ENV)).toBe(CUSTOM_WEB_ORIGIN);
    expect(resolveFrontendUrl(req({ Origin: 'https://evil.example', Referer: 'https://evil.example/x' }), ENV)).toBe(CUSTOM_WEB_ORIGIN);
    // No Origin (MCP server, Lab app): the default.
    expect(resolveFrontendUrl(req({}), ENV)).toBe(CUSTOM_WEB_ORIGIN);
    expect(resolveFrontendUrl(req({}, 'http://localhost:8787/api/invites'), ENV)).toBe('http://localhost:3000');
  });
});

describe('Google redirect_uri', () => {
  it('uses the API host the sign-in started on when it is a known one', () => {
    expect(googleRedirectUri(PROD, ENV)).toBe(`${LEGACY_API_ORIGIN}/api/auth/callback`);
    expect(googleRedirectUri(PROD_NEW, ENV)).toBe('https://api.jeromelanguage.com/api/auth/callback');
    expect(googleRedirectUri(`${CUSTOM_API_ORIGIN}/api/auth/callback?code=x&state=y`, undefined)).toBe('https://api.jeromelanguage.com/api/auth/callback');
    expect(googleRedirectUri('http://localhost:8840/api/auth/login', ENV)).toBe('http://localhost:8840/api/auth/callback');
  });

  it('falls back to the original callback for any other host', () => {
    expect(googleRedirectUri('https://other.example/api/auth/login', ENV)).toBe(`${LEGACY_API_ORIGIN}/api/auth/callback`);
    expect(googleRedirectUri('https://chinese-learning-api.evil.workers.dev/api/auth/login', ENV)).toBe(`${LEGACY_API_ORIGIN}/api/auth/callback`);
    // A configured list replaces the default one.
    expect(googleRedirectUri(PROD_NEW, { API_ORIGINS: LEGACY_API_ORIGIN })).toBe(`${LEGACY_API_ORIGIN}/api/auth/callback`);
  });
});

describe('OAuth state carries the web origin', () => {
  const NONCE = '3f1c2a9e-1111-4222-8333-944455556666';
  const CHALLENGE = 'C'.repeat(43);
  const INVITE = 'x'.repeat(43);

  it('round-trips it alongside the challenge and invite', () => {
    const state = encodeOAuthState(NONCE, INVITE, null, CHALLENGE, CUSTOM_WEB_ORIGIN);
    expect(state).not.toContain('jeromelanguage.com');
    expect(state.split('.w.')[1].split('.x.')[0]).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(parseOAuthState(state)).toEqual({ nonce: NONCE, inviteToken: INVITE, native: null, challenge: CHALLENGE, webOrigin: CUSTOM_WEB_ORIGIN, app: 'zh' });
    expect(parseOAuthState(encodeOAuthState(NONCE, null, null, CHALLENGE, 'http://localhost:3040')).webOrigin).toBe('http://localhost:3040');
  });

  it('a native sign-in carries none; an old state parses as before', () => {
    const native = { client: 'lab', appNonce: 'AbCdEfGhIjKlMnOp_-12' };
    expect(encodeOAuthState(NONCE, null, native, CHALLENGE, CUSTOM_WEB_ORIGIN)).toBe(`${NONCE}.c.lab.${native.appNonce}.x.${CHALLENGE}`);
    expect(parseOAuthState(`${NONCE}.x.${CHALLENGE}`)).toEqual({ nonce: NONCE, inviteToken: null, native: null, challenge: CHALLENGE, app: 'zh' });
    expect(parseOAuthState(`${NONCE}.w.!!!.x.${CHALLENGE}`).webOrigin).toBeUndefined();
  });

  it('a forged origin in the state is still refused by the allowlist', () => {
    const { webOrigin } = parseOAuthState(encodeOAuthState(NONCE, null, null, CHALLENGE, 'https://evil.example'));
    expect(webOrigin).toBe('https://evil.example');
    expect(knownWebOrigin(webOrigin, ENV, PROD)).toBeNull();
  });
});

describe('CORS on both web addresses', () => {
  it('allows the old and new web apps and the custom-domain API / MCP hosts', () => {
    for (const o of [LEGACY_WEB_ORIGIN, CUSTOM_WEB_ORIGIN, CUSTOM_API_ORIGIN, 'https://mcp.jeromelanguage.com', LEGACY_API_ORIGIN]) {
      expect(allowedCorsOrigin(o, corsExtraOrigins(ENV))).toBe(o);
    }
    expect(allowedCorsOrigin('https://evil-zh.jeromelanguage.com', corsExtraOrigins(ENV))).toBeNull();
    expect(allowedCorsOrigin('https://zh.jeromelanguage.com.evil.example')).toBeNull();
  });

  it('WEB_ORIGINS extends CORS too', () => {
    expect(allowedCorsOrigin('https://es.jeromelanguage.com', corsExtraOrigins(ENV))).toBeNull();
    expect(allowedCorsOrigin('https://es.jeromelanguage.com', corsExtraOrigins({ WEB_ORIGINS: 'https://es.jeromelanguage.com' }))).toBe('https://es.jeromelanguage.com');
  });
});
