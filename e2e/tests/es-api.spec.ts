import { test, expect, APIRequestContext } from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';

/**
 * The Spanish app's server side (docs/SPANISH_APP.md), end to end against the real worker + local D1:
 * separate accounts per (e-mail, app), the es sign-in's code exchange, the route allowlist both ways,
 * a Spanish note made through /api/es/notes (Claude's E2E stand-in) arriving through the unchanged sync.
 * API only — the Spanish app is a native Android app.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST' | 'PUT'; token?: string; data?: unknown } = {}) {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
    maxRedirects: 0,
  });
  return { status: res.status(), body: (await res.json().catch(() => null)) as T, headers: res.headers() };
}

const b64url = (buf: Buffer) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

test('one e-mail, two apps: separate accounts, and each session only works in its own app', async ({ request }) => {
  const email = `es-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const zh = await api<{ session_token: string; user: { id: string } }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Learner' } });
  const es = await api<{ session_token: string; user: { id: string } }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Learner', app: 'es' } });
  expect(es.body.user.id).not.toBe(zh.body.user.id);

  // The same e-mail again finds the same account in each app.
  const zhAgain = await api<{ user: { id: string } }>(request, '/api/test/auth', { method: 'POST', data: { email } });
  expect(zhAgain.body.user.id).toBe(zh.body.user.id);

  const meEs = await api<{ id: string; app: string; study_lang: string; support_lang: string; email: string }>(request, '/api/es/me', { token: es.body.session_token });
  expect(meEs.status).toBe(200);
  expect(meEs.body).toMatchObject({ id: es.body.user.id, app: 'es', study_lang: 'es', support_lang: 'zh', email });

  // zh session → /api/es/* refused; es session → zh-only routes refused, the sync allowed.
  expect((await api(request, '/api/es/me', { token: zh.body.session_token })).status).toBe(403);
  expect((await api(request, '/api/relationships', { token: es.body.session_token })).status).toBe(403);
  expect((await api(request, '/api/conversations', { token: es.body.session_token })).status).toBe(403);
  expect((await api(request, '/api/sync/changes?since=0', { token: es.body.session_token })).status).toBe(200);
  // The zh account is unchanged.
  expect((await api(request, '/api/relationships', { token: zh.body.session_token })).status).toBe(200);
});

test('a Spanish note: Claude fills it, the content service stores it, the sync brings it down', async ({ request }) => {
  const email = `es-note-${Date.now()}@test.e2e`;
  const es = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, app: 'es' } });
  const created = await api<{ note: { id: string; hanzi: string; pinyin: string; english: string; cards: unknown[] }; filled: boolean }>(
    request, '/api/es/notes', { method: 'POST', token: es.body.session_token, data: { spanish: 'la cita previa' } });
  expect(created.status).toBe(201);
  expect(created.body.filled).toBe(true);
  expect(created.body.note).toMatchObject({ hanzi: 'la cita previa', pinyin: '' });
  expect(created.body.note.cards).toHaveLength(3);

  const bad = await api(request, '/api/es/notes', { method: 'POST', token: es.body.session_token, data: { spanish: '预约' } });
  expect(bad.status).toBe(400);

  const sync = await api<{ notes: Array<{ id: string; hanzi: string }>; cards: unknown[] }>(request, '/api/sync/changes?since=0', { token: es.body.session_token });
  expect(sync.status).toBe(200);
  expect(sync.body.notes.map((n) => n.hanzi)).toEqual(['la cita previa']);
  expect(sync.body.cards).toHaveLength(3);
});

test('the Spanish app signs in with the same code exchange, for its own account', async ({ request }) => {
  const email = `es-signin-${Date.now()}@test.e2e`;
  const es = await api<{ user: { id: string } }>(request, '/api/test/auth', { method: 'POST', data: { email, app: 'es' } });
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash('sha256').update(verifier).digest());

  // Login: off to Google with the app in the state; app=es from a non-Spanish client is refused.
  const login = await request.fetch(`${API}/api/auth/login?challenge=${challenge}&client=es&nonce=${'n'.repeat(20)}&app=es`, { maxRedirects: 0 });
  expect(login.status()).toBe(302);
  const state = new URL(login.headers()['location']).searchParams.get('state') ?? '';
  expect(state).toContain('.c.es.');
  expect(state).toContain('.a.es');
  expect((await request.fetch(`${API}/api/auth/login?challenge=${challenge}&app=es`, { maxRedirects: 0 })).status()).toBe(400);

  const minted = await api<{ code: string }>(request, '/api/test/auth-code', { method: 'POST', data: { email, challenge, client: 'es', app: 'es' } });
  const exchanged = await api<{ session_token: string }>(request, '/api/auth/exchange', { method: 'POST', data: { code: minted.body.code, verifier } });
  expect(exchanged.status).toBe(200);
  const me = await api<{ id: string; app: string }>(request, '/api/es/me', { token: exchanged.body.session_token });
  expect(me.body).toMatchObject({ id: es.body.user.id, app: 'es' });
});
