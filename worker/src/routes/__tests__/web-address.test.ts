/**
 * The app's one address (services/hosts.ts, docs/ARCHITECTURE.md "Addresses") through the REAL worker, with the
 * values wrangler.toml deploys: links go out on `FRONTEND_URL` whoever makes them, while a sign-in still ends on the
 * site it started on — the original one for a copy too old to say.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import worker from '../../index';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import { createSession, encodeOAuthState } from '../../services/auth';
import type { Env } from '../../types';

const toml = readFileSync(join(__dirname, '../../../wrangler.toml'), 'utf8');
const value = (name: string) => new RegExp(`^${name} = "(.*)"$`, 'm').exec(toml)![1];
const OLD = 'https://chinese-learning-2x9.pages.dev';
const NEW = 'https://zh.jeromelanguage.com';
const CHALLENGE = 'C'.repeat(43);
const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;

let db: SqliteD1;
let session: string;
const fetchApi = (path: string, init: RequestInit = {}) => {
  const vars = Object.fromEntries(['FRONTEND_URL', 'WEB_ORIGINS', 'API_ORIGINS'].map((n) => [n, value(n)]));
  const room = { revokeGuestLinks: async () => 0 };
  return worker.fetch(
    new Request(`https://api.jeromelanguage.com${path}`, { redirect: 'manual', ...init }),
    { DB: db, E2E_TEST_MODE: 'true', GOOGLE_CLIENT_ID: 'g', CALL_ROOM: { idFromName: (n: string) => n, get: () => room }, ...vars } as unknown as Env,
    ctx,
  );
};

beforeAll(async () => {
  db = await createSqliteD1();
  db.raw.run("INSERT INTO users (id, email, google_id, name, role) VALUES ('host-1', 'host@example.com', 'g-1', 'Jordan Example', 'student')");
  db.raw.run("INSERT INTO calls (id, relationship_id, created_by, status) VALUES ('call-solo', NULL, 'host-1', 'live')");
  session = (await createSession(db, 'host-1')).id;
});

describe('links', () => {
  it('a guest call link is on the new address: from the Lab app (no Origin), the new site and the old one', async () => {
    for (const origin of [null, NEW, OLD]) {
      const res = await fetchApi('/api/calls/call-solo/guest-link', {
        method: 'POST', body: '{}', headers: { Authorization: `Bearer ${session}`, 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
      });
      expect(res.status).toBe(201);
      expect(((await res.json()) as { url: string }).url).toMatch(/^https:\/\/zh\.jeromelanguage\.com\/g#[A-Za-z0-9_-]{43}$/);
    }
  });
});

describe('sign-in ends where it started', () => {
  const landsOn = async (state: string | null) => {
    const res = await fetchApi(`/api/auth/callback?error=access_denied${state ? `&state=${encodeURIComponent(state)}` : ''}`);
    expect(res.status).toBe(302);
    return new URL(res.headers.get('Location')!).origin;
  };

  it('on either site; on the original one for a copy that doesn’t say', async () => {
    expect(await landsOn(encodeOAuthState('n', null, null, CHALLENGE, NEW))).toBe(NEW);
    expect(await landsOn(encodeOAuthState('n', null, null, CHALLENGE, OLD))).toBe(OLD);
    expect(await landsOn(encodeOAuthState('n', null, null, CHALLENGE, null))).toBe(OLD);
    expect(await landsOn(null)).toBe(OLD);
    expect(await landsOn(encodeOAuthState('n', null, null, CHALLENGE, 'https://evil.example'))).toBe(OLD);
  });

  it('a page too old for the code exchange is told to refresh the original site', async () => {
    const res = await fetchApi('/api/auth/login');
    expect(await res.text()).toContain(`href="${OLD}/"`);
  });
});
