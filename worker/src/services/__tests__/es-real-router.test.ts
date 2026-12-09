/**
 * The route allowlist through the REAL worker (worker/src/index.ts: its own middleware and route
 * registration order) on real SQLite — not a test app. A zh session still reaches the Chinese
 * app's routes; an es session gets 403 `wrong_app` on zh routes mounted both before `/api/es`
 * (the merged-conversations middleware) and after it (relationships, decks POST), while its own
 * API and the shared sync work; a zh session is refused on `/api/es/*`.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { createSession } from '../auth';
import worker from '../../index';
import type { Env } from '../../types';

let db: SqliteD1;
let zh: string;
let es: string;

const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;

async function call(method: string, path: string, token: string, body?: unknown): Promise<Response> {
  const env = { DB: db, E2E_TEST_MODE: 'true' } as unknown as Env;
  const req = new Request(`http://localhost${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return worker.fetch(req, env, ctx);
}

beforeAll(async () => {
  db = await createSqliteD1();
  db.raw.run("INSERT INTO users (id, email, google_id, name, role) VALUES ('zh-1', 'learner@example.com', 'g-1', 'Learner', 'student')");
  db.raw.run("INSERT INTO users (id, email, app, app_email, study_lang, support_lang, google_id, name, role) VALUES ('es-1', NULL, 'es', 'learner@example.com', 'es', 'zh', 'g-1', 'Learner', 'student')");
  zh = (await createSession(db, 'zh-1')).id;
  es = (await createSession(db, 'es-1')).id;
});

describe('the real router', () => {
  it('a zh session still reaches the Chinese app\'s routes', async () => {
    for (const [method, path] of [['GET', '/api/relationships'], ['GET', '/api/decks'], ['GET', '/api/auth/me'], ['GET', '/api/sync/changes?since=0']] as const) {
      const res = await call(method, path, zh);
      expect(res.status, `${method} ${path}`).toBe(200);
    }
    // Mounted before /api/es: not refused for being the wrong app (the conversation just doesn't exist).
    const conv = await call('GET', '/api/conversations/nope/messages', zh);
    expect(conv.status).not.toBe(403);
  });

  it('an es session: 403 wrong_app on zh routes mounted before and after /api/es; its own API and the sync work', async () => {
    for (const [method, path] of [
      ['GET', '/api/conversations/nope/messages'], // the merged-conversations middleware, mounted before /api/es
      ['GET', '/api/relationships'], // after /api/es
      ['POST', '/api/decks'],
      ['GET', '/api/tutor/dashboard'],
    ] as const) {
      const res = await call(method, path, es, method === 'POST' ? { name: 'x' } : undefined);
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(await res.json()).toMatchObject({ code: 'wrong_app' });
    }
    const me = await call('GET', '/api/es/me', es);
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ id: 'es-1', app: 'es' });
    expect((await call('GET', '/api/sync/changes?since=0', es)).status).toBe(200);
  });

  it('a zh session is refused on /api/es/*', async () => {
    const res = await call('GET', '/api/es/me', zh);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'wrong_app' });
  });
});
