/**
 * The Spanish app's accounts (docs/SPANISH_APP.md "Accounts") on real SQLite with every migration:
 * an account is (e-mail, app). A zh sign-in still finds the same zh account; an es sign-in with the
 * same e-mail gets a different es account, only when an es invite (or ADMIN_EMAIL) admits it; the
 * migration keeps every existing row (and cascades nothing); sessions of one app are refused by
 * the other app's routes.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, applyMigrationsFrom, type SqliteD1 } from './sqlite-d1';
import { signInGoogleUser } from '../google-sign-in';
import {
  authAppFor,
  createSession,
  encodeOAuthState,
  findExistingUser,
  getSessionWithUser,
  parseNativeAuthClient,
  parseOAuthState,
  type GoogleUserInfo,
} from '../auth';
import { authMiddleware } from '../../middleware/auth';
import esRoutes from '../../routes/es';
import invitesRoutes from '../../routes/invites';
import esSamplesRoutes from '../../routes/es/samples';
import { createInvite } from '../../db/invite-queries';
import { resolveUserRef } from '../admin/inspect';
import { deletionBlockers, getAccountSummary } from '../admin/delete-user';
import { ensureEsDeck } from '../content/es-notes';
import type { Env } from '../../types';

let db: SqliteD1;

const google = (over: Partial<GoogleUserInfo> = {}): GoogleUserInfo => ({
  id: 'g-1',
  email: 'learner@example.com',
  verified_email: true,
  name: 'Learner',
  picture: 'https://example.com/p.png',
  ...over,
});

function exec(sql: string, ...params: unknown[]) {
  db.raw.run(sql, params as never);
}

const base = { inviteToken: null, adminEmail: 'admin@example.com', isAdminEmail: false, emailVerified: true };

beforeEach(async () => {
  db = await createSqliteD1();
  // The person's existing Chinese-app account (made before the Spanish app existed).
  exec("INSERT INTO users (id, email, google_id, name, role) VALUES ('zh-1', 'learner@example.com', 'g-1', 'Learner', 'student')");
  exec("INSERT INTO users (id, email, google_id, name, role, is_admin) VALUES ('admin', 'admin@example.com', 'g-admin', 'Admin', 'tutor', 1)");
});

describe('migration 0172', () => {
  it('existing rows are the Chinese app\'s; nothing they own is touched', async () => {
    const fresh = await createSqliteD1({ stopBefore: '0172' });
    fresh.raw.run("INSERT INTO users (id, email, google_id, name, role) VALUES ('u1', 'a@example.com', 'g-a', 'A', 'student')");
    fresh.raw.run("INSERT INTO decks (id, user_id, name) VALUES ('d1', 'u1', 'Deck')");
    fresh.raw.run("INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('n1', 'd1', '你好', 'nǐ hǎo', 'hello')");
    fresh.raw.run("INSERT INTO access_requests (id, email, name, attempts, status) VALUES ('r1', 'b@example.com', 'B', 3, 'dismissed')");
    fresh.raw.run("INSERT INTO invites (id, created_by, email) VALUES ('inv-1', 'u1', 'c@example.com')");
    fresh.raw.exec('PRAGMA foreign_keys = ON');
    applyMigrationsFrom(fresh, '0172');
    expect(fresh.rows("SELECT id, app, app_email FROM users WHERE id = 'u1'")).toEqual([{ id: 'u1', app: 'zh', app_email: null }]);
    expect(fresh.rows("SELECT COUNT(*) AS n FROM users WHERE app != 'zh'")).toEqual([{ n: 0 }]);
    expect(fresh.rows('SELECT COUNT(*) AS n FROM notes')).toEqual([{ n: 1 }]);
    expect(fresh.rows('SELECT id, email, app, attempts, status FROM access_requests')).toEqual([
      { id: 'r1', email: 'b@example.com', app: 'zh', attempts: 3, status: 'dismissed' },
    ]);
    expect(fresh.rows('SELECT app FROM invites')).toEqual([{ app: 'zh' }]);
  });

  it('one row per (google_id, app) and per (app_email, app); users.email stays unique', () => {
    exec("INSERT INTO users (id, email, app, app_email, google_id, role) VALUES ('es-1', NULL, 'es', 'learner@example.com', 'g-1', 'student')");
    expect(() => exec("INSERT INTO users (id, email, app, app_email, google_id, role) VALUES ('es-2', NULL, 'es', 'other@example.com', 'g-1', 'student')")).toThrow(/UNIQUE/);
    expect(() => exec("INSERT INTO users (id, email, app, app_email, google_id, role) VALUES ('es-3', NULL, 'es', 'learner@example.com', 'g-9', 'student')")).toThrow(/UNIQUE/);
    expect(() => exec("INSERT INTO users (id, email, google_id, role) VALUES ('zh-2', 'x@example.com', 'g-1', 'student')")).toThrow(/UNIQUE/);
    expect(() => exec("INSERT INTO users (id, email, role) VALUES ('zh-3', 'learner@example.com', 'student')")).toThrow(/UNIQUE/);
  });

  it('access requests: one per (email, app)', () => {
    exec("INSERT INTO access_requests (id, email) VALUES ('a', 'p@example.com')");
    exec("INSERT INTO access_requests (id, email, app) VALUES ('b', 'p@example.com', 'es')");
    expect(() => exec("INSERT INTO access_requests (id, email, app) VALUES ('c', 'p@example.com', 'es')")).toThrow(/UNIQUE/);
  });
});

describe('Google sign-in per app', () => {
  it('a zh sign-in still finds the same zh account (by google id, and by e-mail)', async () => {
    const out = await signInGoogleUser(db, google(), { ...base, app: 'zh' });
    expect(out).toMatchObject({ kind: 'signed_in', isNewUser: false });
    if (out.kind !== 'signed_in') return;
    expect(out.user.id).toBe('zh-1');
    expect(out.user.email).toBe('learner@example.com');
    const byEmail = await findExistingUser(db, google({ id: 'g-new' }), 'zh');
    expect(byEmail?.id).toBe('zh-1');
  });

  it('an es sign-in without an es invite makes NO account and records an es access request', async () => {
    const out = await signInGoogleUser(db, google(), { ...base, app: 'es' });
    expect(out).toEqual({ kind: 'refused', params: { signup: 'invite_only' }, firstAccessRequest: true });
    expect(db.rows("SELECT COUNT(*) AS n FROM users WHERE app = 'es'")).toEqual([{ n: 0 }]);
    expect(db.rows('SELECT email, app FROM access_requests')).toEqual([{ email: 'learner@example.com', app: 'es' }]);
  });

  it('a zh invite (or a tutor\'s pending invitation) never admits an es account', async () => {
    await createInvite(db, { created_by: 'admin', email: 'learner@example.com' });
    exec("INSERT INTO pending_invitations (id, inviter_id, recipient_email, inviter_role, status, expires_at) VALUES ('pi', 'admin', 'learner@example.com', 'tutor', 'pending', datetime('now', '+7 days'))");
    const out = await signInGoogleUser(db, google(), { ...base, app: 'es' });
    expect(out.kind).toBe('refused');
  });

  it('an es invite admits a NEW es account for the same e-mail; the zh account is untouched', async () => {
    await createInvite(db, { created_by: 'admin', email: 'learner@example.com', app: 'es' });
    const out = await signInGoogleUser(db, google(), { ...base, app: 'es' });
    expect(out).toMatchObject({ kind: 'signed_in', isNewUser: true });
    if (out.kind !== 'signed_in') return;
    expect(out.user.id).not.toBe('zh-1');
    expect(out.user.app).toBe('es');
    expect(out.user.email).toBe('learner@example.com'); // shown from app_email
    expect(db.rows('SELECT email, app_email, study_lang, support_lang FROM users WHERE id = ?', [out.user.id])).toEqual([
      { email: null, app_email: 'learner@example.com', study_lang: 'es', support_lang: 'zh' },
    ]);
    expect(db.rows("SELECT email, app FROM users WHERE id = 'zh-1'")).toEqual([{ email: 'learner@example.com', app: 'zh' }]);
    expect(db.rows('SELECT use_count FROM invites')).toEqual([{ use_count: 1 }]);

    // Signing in again to each app finds that app's account.
    const esAgain = await signInGoogleUser(db, google(), { ...base, app: 'es' });
    expect(esAgain).toMatchObject({ kind: 'signed_in', isNewUser: false });
    if (esAgain.kind === 'signed_in') expect(esAgain.user.id).toBe(out.user.id);
    const zhAgain = await signInGoogleUser(db, google(), { ...base, app: 'zh' });
    if (zhAgain.kind === 'signed_in') expect(zhAgain.user.id).toBe('zh-1');
    expect(zhAgain.kind).toBe('signed_in');
    // The es touch wrote the address to app_email, never users.email (the zh row holds it).
    expect(db.rows("SELECT COUNT(*) AS n FROM users WHERE email = 'learner@example.com'")).toEqual([{ n: 1 }]);
  });

  it('an es invite does not admit a zh account', async () => {
    await createInvite(db, { created_by: 'admin', email: 'new@example.com', app: 'es' });
    const out = await signInGoogleUser(db, google({ id: 'g-new', email: 'new@example.com' }), { ...base, app: 'zh' });
    expect(out.kind).toBe('refused');
    expect(db.rows("SELECT app FROM access_requests WHERE email = 'new@example.com'")).toEqual([{ app: 'zh' }]);
  });

  it('an es invite link (token) admits an es account; a zh link does not', async () => {
    const zhLink = await createInvite(db, { created_by: 'admin' });
    expect((await signInGoogleUser(db, google({ id: 'g-5', email: 'five@example.com' }), { ...base, app: 'es', inviteToken: zhLink.id })).kind).toBe('refused');
    const esLink = await createInvite(db, { created_by: 'admin', app: 'es' });
    const out = await signInGoogleUser(db, google({ id: 'g-5', email: 'five@example.com' }), { ...base, app: 'es', inviteToken: esLink.id });
    expect(out).toMatchObject({ kind: 'signed_in', isNewUser: true });
  });

  it('ADMIN_EMAIL is admitted to the Spanish app as a separate account', async () => {
    const out = await signInGoogleUser(db, google({ id: 'g-admin', email: 'admin@example.com' }), { ...base, app: 'es', isAdminEmail: true });
    expect(out).toMatchObject({ kind: 'signed_in', isNewUser: true });
    if (out.kind === 'signed_in') {
      expect(out.user.id).not.toBe('admin');
      expect(out.user.is_admin).toBe(1);
    }
  });

  it('an unverified address never matches an es account or invite', async () => {
    await createInvite(db, { created_by: 'admin', email: 'learner@example.com', app: 'es' });
    const out = await signInGoogleUser(db, google({ id: 'g-other', verified_email: false }), { ...base, app: 'es', emailVerified: false });
    expect(out.kind).toBe('refused');
  });
});

describe('the OAuth state and the login parameters', () => {
  const native = parseNativeAuthClient('es', 'n'.repeat(20));
  const lab = parseNativeAuthClient('lab', 'n'.repeat(20));

  it('app=es only from the Spanish app\'s client; nothing = the Chinese app as before', () => {
    expect(authAppFor(undefined, null)).toBe('zh');
    expect(authAppFor(undefined, lab)).toBe('zh');
    expect(authAppFor('es', native)).toBe('es');
    expect(authAppFor(undefined, native)).toBe('es');
    expect(authAppFor('es', null)).toBeNull();
    expect(authAppFor('es', lab)).toBeNull();
    expect(authAppFor('zh', native)).toBeNull();
    expect(authAppFor('fr', null)).toBeNull();
  });

  it('the state carries the app; a zh state is byte-identical to before', () => {
    const challenge = 'c'.repeat(43);
    const zh = encodeOAuthState('nonce', 'i'.repeat(43), lab, challenge);
    expect(zh).toBe(`nonce.c.lab.${'n'.repeat(20)}.x.${challenge}.i.${'i'.repeat(43)}`);
    expect(parseOAuthState(zh)).toMatchObject({ app: 'zh', native: lab, challenge });
    const es = encodeOAuthState('nonce', null, native, challenge, null, 'es');
    expect(parseOAuthState(es)).toEqual({ nonce: 'nonce', inviteToken: null, native, challenge, app: 'es' });
    expect(parseOAuthState('nonce.a.fr.x.' + challenge).app).toBeNull();
  });
});

// ------------------------------------------------------------------ routes

const bucket = () => {
  const objects = new Map<string, Uint8Array>();
  return {
    objects,
    head: async (k: string) => (objects.has(k) ? { key: k } : null),
    put: async (k: string, v: ArrayBuffer) => { objects.set(k, new Uint8Array(v)); return { key: k }; },
    get: async (k: string) => (objects.has(k) ? { body: objects.get(k) } : null),
    delete: async (k: string) => { objects.delete(k); },
  };
};

function appFor(env: Partial<Env>) {
  const app = new Hono<{ Bindings: Env }>();
  app.route('/api/es-voice-samples', esSamplesRoutes);
  app.use('/api/*', authMiddleware);
  app.route('/api/es', esRoutes);
  app.route('/api', invitesRoutes);
  // Stand-ins for zh-only routes and the shared sync route.
  app.get('/api/relationships', (c) => c.json({ ok: true }));
  app.post('/api/calls', (c) => c.json({ ok: true }));
  app.get('/api/sync/changes', (c) => c.json({ ok: true, user: c.get('user').id }));
  app.post('/api/reviews', (c) => c.json({ ok: true }));
  const full = { DB: db, AUDIO_BUCKET: bucket(), E2E_TEST_MODE: 'true', ...env } as unknown as Env;
  return (path: string, token: string | null, init: RequestInit = {}) =>
    app.request(path, { ...init, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json', ...(init.headers ?? {}) } }, full);
}

async function esAccount(id = 'es-1', extra = ''): Promise<string> {
  exec(`INSERT INTO users (id, email, app, app_email, study_lang, support_lang, google_id, name, role${extra ? ', is_admin' : ''}) VALUES (?, NULL, 'es', 'learner@example.com', 'es', 'zh', 'g-1', 'Learner', 'student'${extra ? ', 1' : ''})`, id);
  return (await createSession(db, id)).id;
}

describe('a session works only in its own app', () => {
  it('a zh session is refused by /api/es/*; an es session gets its account', async () => {
    const zh = (await createSession(db, 'zh-1')).id;
    const es = await esAccount();
    const call = appFor({});
    const refused = await call('/api/es/me', zh);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: 'wrong_app' });
    const me = await call('/api/es/me', es);
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ id: 'es-1', email: 'learner@example.com', app: 'es', study_lang: 'es', support_lang: 'zh', voice: 'es-ES-ElviraNeural' });
  });

  it('an es session is refused on zh-only routes outside the allowlist, allowed on the sync', async () => {
    const es = await esAccount();
    const call = appFor({});
    for (const [method, path] of [['GET', '/api/relationships'], ['POST', '/api/calls'], ['GET', '/api/invites']] as const) {
      const res = await call(path, es, { method });
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(await res.json()).toMatchObject({ code: 'wrong_app' });
    }
    expect((await call('/api/sync/changes', es)).status).toBe(200);
    expect((await call('/api/reviews', es, { method: 'POST', body: '{}' })).status).toBe(200);
  });

  it('a zh session passes every route as before', async () => {
    const zh = (await createSession(db, 'zh-1')).id;
    const call = appFor({});
    expect((await call('/api/relationships', zh)).status).toBe(200);
    expect((await call('/api/sync/changes', zh)).status).toBe(200);
  });

  it('the session user of an es account shows its address as email', async () => {
    const es = await esAccount();
    const found = await getSessionWithUser(db, es);
    expect(found?.user.email).toBe('learner@example.com');
    expect(found?.user.app).toBe('es');
  });

  it('voice samples: any admin (zh or es), nobody else; made once (E2E stand-in, no provider call)', async () => {
    const admin = (await createSession(db, 'admin')).id;
    const zh = (await createSession(db, 'zh-1')).id;
    const b = bucket();
    const call = appFor({ AUDIO_BUCKET: b as unknown as R2Bucket });
    expect((await call('/api/es/voices/samples', zh)).status).toBe(403);
    const res = await call('/api/es/voices/samples', admin);
    expect(res.status).toBe(200);
    const body = await res.json() as { text: string; samples: Array<{ voice: string; url: string | null }> };
    expect(body.samples.map((s) => s.voice)).toEqual(['es-ES-ElviraNeural', 'es-ES-AlvaroNeural', 'es-ES-XimenaNeural']);
    expect(body.samples.map((s) => s.url)).toEqual(['Elvira', 'Alvaro', 'Ximena'].map((v) => `http://localhost/api/es-voice-samples/es-ES-${v}Neural.mp3`));
    expect([...b.objects.keys()].sort()).toEqual([
      'es-voice-samples/v1/es-ES-AlvaroNeural.mp3', 'es-voice-samples/v1/es-ES-ElviraNeural.mp3', 'es-voice-samples/v1/es-ES-XimenaNeural.mp3',
    ]);
    // The links play without a session; only the three voices are served.
    const mp3 = await call('/api/es-voice-samples/es-ES-ElviraNeural.mp3', null);
    expect(mp3.status).toBe(200);
    expect(mp3.headers.get('Content-Type')).toBe('audio/mpeg');
    expect((await call('/api/es-voice-samples/..%2Fgenerated%2Fx.mp3', null)).status).toBe(404);
    expect((await call('/api/es-voice-samples/zh-CN-XiaoxiaoNeural.mp3', null)).status).toBe(404);
  });
});

describe('POST /api/es/notes', () => {
  it('Claude (the E2E stand-in) fills the empty fields; the note is stored with 3 cards, no pinyin, and its clips are queued on es-jobs', async () => {
    const es = await esAccount();
    const sent: unknown[] = [];
    const call = appFor({ ES_JOBS: { send: async (m: unknown) => { sent.push(m); } } as unknown as Queue });
    const res = await call('/api/es/notes', es, { method: 'POST', body: JSON.stringify({ spanish: 'el móvil' }) });
    expect(res.status).toBe(201);
    const body = await res.json() as { note: { id: string; hanzi: string; pinyin: string; english: string; cards: unknown[] }; deck: { name: string }; filled: boolean };
    expect(body.filled).toBe(true);
    expect(body.note).toMatchObject({ hanzi: 'el móvil', pinyin: '', english: '（测试）释义' });
    expect(body.note.cards).toHaveLength(3);
    expect(body.deck.name).toBe('我的西语卡片');
    expect(sent).toEqual([{ kind: 'note_audio', note_id: body.note.id }]);
    // No Chinese-app job was queued for it (no sentence set, word check, word tags).
    expect(db.rows('SELECT COUNT(*) AS n FROM note_sentences WHERE note_id = ? AND is_card = 0', [body.note.id])).toEqual([{ n: 0 }]);
  });

  it('keeps what she typed; refuses a card that breaks the standard before calling Claude', async () => {
    const es = await esAccount();
    const call = appFor({ ES_JOBS: { send: async () => {} } as unknown as Queue });
    const ok = await call('/api/es/notes', es, { method: 'POST', body: JSON.stringify({ spanish: 'el piso', meaning: '公寓', explanation: '阳性名词。', sentence: 'Busco un piso.', sentence_translation: '我在找公寓。' }) });
    expect(ok.status).toBe(201);
    expect(((await ok.json()) as { filled: boolean }).filled).toBe(false);
    const bad = await call('/api/es/notes', es, { method: 'POST', body: JSON.stringify({ spanish: '公寓' }) });
    expect(bad.status).toBe(400);
    const badMeaning = await call('/api/es/notes', es, { method: 'POST', body: JSON.stringify({ spanish: 'el piso', meaning: 'flat' }) });
    expect(badMeaning.status).toBe(400);
  });

  it('a zh session cannot write a Spanish note', async () => {
    const zh = (await createSession(db, 'zh-1')).id;
    const res = await appFor({})('/api/es/notes', zh, { method: 'POST', body: JSON.stringify({ spanish: 'el piso', meaning: '公寓' }) });
    expect(res.status).toBe(403);
  });
});

describe('invites for the Spanish app', () => {
  it('only the admin makes one; it is e-mail bound and has no /join link', async () => {
    exec("INSERT INTO users (id, email, name, role, can_invite) VALUES ('tutor', 'tutor@example.com', 'Tutor', 'tutor', 1)");
    const tutor = (await createSession(db, 'tutor')).id;
    const admin = (await createSession(db, 'admin')).id;
    const call = appFor({});
    expect((await call('/api/invites', tutor, { method: 'POST', body: JSON.stringify({ email: 'x@example.com', app: 'es' }) })).status).toBe(403);
    expect((await call('/api/invites', admin, { method: 'POST', body: JSON.stringify({ app: 'es' }) })).status).toBe(400);
    const res = await call('/api/invites', admin, { method: 'POST', body: JSON.stringify({ email: 'X@example.com', app: 'es' }) });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ app: 'es', email: 'x@example.com', url: null, inviter_role: null });
  });

  it('a zh account cannot redeem an es invite', async () => {
    const invite = await createInvite(db, { created_by: 'admin', app: 'es' });
    const zh = (await createSession(db, 'zh-1')).id;
    const res = await appFor({})(`/api/invites/${invite.id}/redeem`, zh, { method: 'POST' });
    expect(res.status).toBe(403);
  });
});

describe('the default Spanish deck', () => {
  it('two first notes at once make ONE deck', async () => {
    await esAccount();
    const [a, b, c] = await Promise.all([ensureEsDeck(db, 'es-1'), ensureEsDeck(db, 'es-1'), ensureEsDeck(db, 'es-1')]);
    expect(new Set([a.id, b.id, c.id]).size).toBe(1);
    expect(db.rows("SELECT name, source_key FROM decks WHERE user_id = 'es-1'")).toEqual([{ name: '我的西语卡片', source_key: 'es-default' }]);
  });
});

describe('admin lookups', () => {
  it('ADMIN_EMAIL protects the admin\'s zh account only; the same person\'s es account may be deleted', async () => {
    exec("INSERT INTO users (id, email, app, app_email, google_id, name, role) VALUES ('es-admin', NULL, 'es', 'admin@example.com', 'g-admin', 'Admin', 'student')");
    const guard = { actorId: 'someone-else', adminEmail: 'admin@example.com' };
    const zhAdmin = (await getAccountSummary(db, 'admin'))!;
    expect(deletionBlockers({ ...zhAdmin, is_admin: 0 }, guard).join(' ')).toContain('ADMIN_EMAIL');
    const esAdmin = (await getAccountSummary(db, 'es-admin'))!;
    expect(esAdmin.email).toBe('admin@example.com');
    expect(deletionBlockers(esAdmin, guard)).toEqual([]);
  });

  it('an e-mail is the zh account; es:<email> the Spanish one', async () => {
    await esAccount();
    expect((await resolveUserRef(db, 'Learner@example.com'))?.id).toBe('zh-1');
    expect(await resolveUserRef(db, 'es:learner@example.com')).toEqual({ id: 'es-1', email: 'learner@example.com', name: 'Learner' });
    expect((await resolveUserRef(db, 'es-1'))?.email).toBe('learner@example.com');
  });
});
