/**
 * 「我没说出口的话」What I couldn't say (docs/SPANISH_APP.md) on real SQLite with every migration: a capture is
 * stored for HER account only, es-jobs asks Claude (the E2E stand-in first) for its Spanish version, makes the
 * note through the content service in "我没说出口的话" and bumps its speaking card; ✓ 用上了 is stored; a
 * failure is retried then `failed` (重试 re-queues); the cost guard and the es allowlist cover the routes.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { createSession } from '../auth';
import { authMiddleware } from '../../middleware/auth';
import esRoutes from '../../routes/es';
import { runEsJob, type EsJobMessage } from '../es/jobs';
import { runCaptureJob, CAPTURE_FAILED_MESSAGE } from '../es/captures/job';
import { fakeCaptureAnswer, validateCaptureAnswer, StructuredCallError } from '../es/captures/write';
import { FAKE_CAPTURE_TRANSCRIPT } from '../es/captures/transcribe';
import { appRouteAllowed } from '../es/app-guard';
import { costGroupFor } from '../../middleware/cost-guard';
import { captureTextProblem, captureTime, CAPTURE_DECK_KEY, CAPTURE_DECK_NAME, CAPTURE_MAX_CHARS, isCaptureId } from '@shared/es/captures';
import { sortDecksForQueue } from '@shared/decks';
import { ensureEsDeck, ES_DEFAULT_DECK_KEY } from '../content/es-notes';
import type { Env } from '../../types';

let db: SqliteD1;
let sent: EsJobMessage[];

function exec(sql: string, ...params: unknown[]) {
  db.raw.run(sql, params as never);
}

const bucket = () => {
  const objects = new Map<string, Uint8Array>();
  return {
    objects,
    head: async (k: string) => (objects.has(k) ? { key: k } : null),
    put: async (k: string, v: ArrayBuffer) => { objects.set(k, new Uint8Array(v)); return { key: k }; },
    get: async () => null,
    delete: async (k: string) => { objects.delete(k); },
  };
};

function envFor(extra: Partial<Env> = {}): Env {
  return {
    DB: db,
    AUDIO_BUCKET: bucket(),
    E2E_TEST_MODE: 'true',
    ES_JOBS: { send: async (m: EsJobMessage) => { sent.push(m); } } as unknown as Queue,
    ...extra,
  } as unknown as Env;
}

function appFor(extra: Partial<Env> = {}) {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', authMiddleware);
  app.route('/api/es', esRoutes);
  const env = envFor(extra);
  return (path: string, token: string, init: RequestInit = {}) => {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (!(init.body instanceof FormData)) headers['Content-Type'] = 'application/json';
    return app.request(path, { ...init, headers: { ...headers, ...((init.headers as Record<string, string>) ?? {}) } }, env);
  };
}

const ID = '7f3c2a10-5b1e-4d0c-9a77-0c1d2e3f4a5b';
const ID2 = '0b9e8d7c-6a5f-4e3d-2c1b-a09f8e7d6c5b';

beforeEach(async () => {
  db = await createSqliteD1();
  sent = [];
  exec("INSERT INTO users (id, email, app, app_email, study_lang, support_lang, name, role) VALUES ('es-1', NULL, 'es', 'learner@example.com', 'es', 'zh', 'Learner', 'student')");
  exec("INSERT INTO users (id, email, app, app_email, study_lang, support_lang, name, role) VALUES ('es-2', NULL, 'es', 'other@example.com', 'es', 'zh', 'Other', 'student')");
  exec("INSERT INTO users (id, email, name, role) VALUES ('zh-1', 'learner@example.com', 'Learner', 'student')");
  // She already has a deck (her course): the captures' deck goes above it.
  exec("INSERT INTO decks (id, user_id, name, study_priority, source_key) VALUES ('d-course', 'es-1', '我的西语卡片', 0, 'es-default')");
});

async function session(id = 'es-1') {
  return (await createSession(db, id)).id;
}

async function captureNow(token: string, body: Record<string, unknown>) {
  return appFor()('/api/es/captures', token, { method: 'POST', body: JSON.stringify(body) });
}

describe('POST /api/es/captures → es-jobs → a speaking card first in her next session', () => {
  it('stores her words, queues the job; the job writes the Spanish version, the note in 我没说出口的话 and the bump', async () => {
    const token = await session();
    const res = await captureNow(token, { id: ID, text: '想跟药剂师说  我对青霉素过敏', source: 'typed', captured_at: '2026-12-08T18:30:00.000Z' });
    expect(res.status).toBe(201);
    const { capture } = (await res.json()) as { capture: Record<string, unknown> };
    expect(capture).toMatchObject({ id: ID, text: '想跟药剂师说 我对青霉素过敏', source: 'typed', status: 'pending', captured_at: '2026-12-08T18:30:00.000Z', spanish: null });
    expect(sent).toEqual([{ kind: 'capture', capture_id: ID }]);

    expect(await runEsJob(envFor(), sent[0])).toEqual({ status: 'done' });
    const row = db.rows<Record<string, string | number | null>>('SELECT * FROM es_captures WHERE id = ?', [ID])[0];
    const stand = fakeCaptureAnswer('想跟药剂师说 我对青霉素过敏');
    expect(row).toMatchObject({ status: 'ready', spanish: stand.spanish, meaning: stand.meaning, attempts: 1, error: null });

    // The note: the content service's Spanish note (3 cards, no pinyin) in her captures deck…
    const note = db.rows<Record<string, string>>('SELECT n.*, d.name AS deck_name, d.source_key FROM notes n JOIN decks d ON d.id = n.deck_id WHERE n.id = ?', [row.note_id as string])[0];
    expect(note).toMatchObject({ hanzi: stand.spanish, pinyin: '', english: stand.meaning, fun_facts: stand.explanation, deck_name: CAPTURE_DECK_NAME, source_key: CAPTURE_DECK_KEY });
    // …FIRST in her deck queue (the queue's own order: shared/decks sortDecksForQueue), above her course.
    const decks = db.rows<{ id: string; source_key: string; study_priority: number; created_at: string }>("SELECT id, source_key, study_priority, created_at FROM decks WHERE user_id = 'es-1'");
    const order = sortDecksForQueue(decks.map((d) => ({ key: d.source_key, priority: d.study_priority, createdAt: d.created_at }))).map((d) => d.key);
    expect(order).toEqual([CAPTURE_DECK_KEY, 'es-default']);
    expect(db.rows('SELECT card_type FROM cards WHERE note_id = ? ORDER BY card_type', [row.note_id])).toHaveLength(3);
    // Its es-ES clips are queued like any Spanish note's.
    expect(sent).toContainEqual({ kind: 'note_audio', note_id: row.note_id });

    // The speaking card is bumped (card-level: only meaning_to_hanzi).
    expect(db.rows('SELECT user_id, note_id, card_types, done_at, cleared_at FROM study_bumps')).toEqual([
      { user_id: 'es-1', note_id: row.note_id, card_types: '["meaning_to_hanzi"]', done_at: null, cleared_at: null },
    ]);

    // The list now has it ready.
    const list = (await (await appFor()('/api/es/captures', token)).json()) as { captures: Array<Record<string, unknown>> };
    expect(list.captures).toHaveLength(1);
    expect(list.captures[0]).toMatchObject({ id: ID, status: 'ready', spanish: stand.spanish, note_id: row.note_id, used_at: null });
  });

  it('a second capture reuses the deck; a re-run of a done job makes nothing new', async () => {
    const token = await session();
    await captureNow(token, { id: ID, text: '我想问房东暖气什么时候能修好' });
    await captureNow(token, { id: ID2, text: '我想说我已经预约了' });
    for (const m of [...sent]) await runEsJob(envFor(), m);
    expect(db.rows('SELECT COUNT(*) AS n FROM decks WHERE user_id = ? AND source_key = ?', ['es-1', CAPTURE_DECK_KEY])).toEqual([{ n: 1 }]);
    expect(db.rows("SELECT COUNT(*) AS n FROM es_captures WHERE status = 'ready'")).toEqual([{ n: 2 }]);
    const notesBefore = db.rows('SELECT COUNT(*) AS n FROM notes');
    expect(await runCaptureJob(envFor(), ID)).toEqual({ status: 'dropped' });
    expect(db.rows('SELECT COUNT(*) AS n FROM notes')).toEqual(notesBefore);
  });

  it('the same upload twice is one capture (offline outbox retry): 200, nothing queued again', async () => {
    const token = await session();
    expect((await captureNow(token, { id: ID, text: '我想说我迟到了' })).status).toBe(201);
    const again = await captureNow(token, { id: ID, text: '我想说我迟到了' });
    expect(again.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(db.rows('SELECT COUNT(*) AS n FROM es_captures')).toEqual([{ n: 1 }]);
  });

  it('refuses an empty / too long text and a missing id; a capture time in the future becomes now', async () => {
    const token = await session();
    expect((await captureNow(token, { id: ID, text: '   ' })).status).toBe(400);
    expect((await captureNow(token, { id: ID, text: '长'.repeat(CAPTURE_MAX_CHARS + 1) })).status).toBe(400);
    expect((await captureNow(token, { text: '我想说谢谢' })).status).toBe(400);
    expect(sent).toEqual([]);
    const res = await captureNow(token, { id: ID, text: '我想说谢谢', captured_at: '2099-01-01T00:00:00Z' });
    const { capture } = (await res.json()) as { capture: { captured_at: string } };
    expect(Date.parse(capture.captured_at)).toBeLessThanOrEqual(Date.now());
  });

  it('said aloud: a multipart upload with only the audio is transcribed (Mandarin; the E2E stand-in first)', async () => {
    const token = await session();
    const form = new FormData();
    form.set('id', ID);
    form.set('captured_at', '2026-12-08T09:00:00Z');
    form.set('audio', new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/mp4' }), 'take.m4a');
    const res = await appFor()('/api/es/captures', token, { method: 'POST', body: form });
    expect(res.status).toBe(201);
    expect(((await res.json()) as { capture: unknown }).capture).toMatchObject({ text: FAKE_CAPTURE_TRANSCRIPT, source: 'spoken' });
    // The audio is not kept anywhere.
    expect(db.rows('SELECT text, source FROM es_captures')).toEqual([{ text: FAKE_CAPTURE_TRANSCRIPT, source: 'spoken' }]);
  });

  it('POST /transcribe: what she said, as text she can edit before saving', async () => {
    const token = await session();
    const form = new FormData();
    form.set('audio', new Blob([new Uint8Array([9, 9, 9])], { type: 'audio/mp4' }), 'take.m4a');
    const res = await appFor()('/api/es/captures/transcribe', token, { method: 'POST', body: form });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: FAKE_CAPTURE_TRANSCRIPT });
    const empty = await appFor()('/api/es/captures/transcribe', token, { method: 'POST', body: new FormData() });
    expect(empty.status).toBe(400);
  });
});

describe('her words stay hers', () => {
  it('another account sees none of them and can change none; a reused id from another account is refused', async () => {
    const mine = await session('es-1');
    const theirs = await session('es-2');
    await captureNow(mine, { id: ID, text: '我想说我对花粉过敏' });
    const call = appFor();
    expect(((await (await call('/api/es/captures', theirs)).json()) as { captures: unknown[] }).captures).toEqual([]);
    expect((await call(`/api/es/captures/${ID}/used`, theirs, { method: 'PUT', body: JSON.stringify({ used: true }) })).status).toBe(404);
    expect((await call(`/api/es/captures/${ID}/retry`, theirs, { method: 'POST' })).status).toBe(404);
    expect((await call(`/api/es/captures/${ID}`, theirs, { method: 'DELETE' })).status).toBe(404);
    const steal = await call('/api/es/captures', theirs, { method: 'POST', body: JSON.stringify({ id: ID, text: '别的' }) });
    expect(steal.status).toBe(409);
    expect(JSON.stringify(await steal.json())).not.toContain('花粉');
    expect(db.rows('SELECT user_id, used_at FROM es_captures')).toEqual([{ user_id: 'es-1', used_at: null }]);
  });

  it('a Chinese-app session is refused (403 wrong_app)', async () => {
    const zh = await session('zh-1');
    const res = await appFor()('/api/es/captures', zh);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'wrong_app' });
  });

  it('DELETE removes her words; the card she got from them stays in her deck', async () => {
    const token = await session();
    await captureNow(token, { id: ID, text: '我想说我已经付过钱了' });
    await runEsJob(envFor(), sent[0]);
    const noteId = db.rows<{ note_id: string }>('SELECT note_id FROM es_captures')[0].note_id;
    expect((await appFor()(`/api/es/captures/${ID}`, token, { method: 'DELETE' })).status).toBe(200);
    expect(db.rows('SELECT COUNT(*) AS n FROM es_captures')).toEqual([{ n: 0 }]);
    expect(db.rows('SELECT id FROM notes WHERE id = ?', [noteId])).toHaveLength(1);
  });
});

describe('✓ 用上了', () => {
  it('stores when she used it, and can be taken back', async () => {
    const token = await session();
    await captureNow(token, { id: ID, text: '我想说可以刷卡吗' });
    const call = appFor();
    const used = await call(`/api/es/captures/${ID}/used`, token, { method: 'PUT', body: JSON.stringify({ used: true, used_at: '2026-12-09T12:00:00Z' }) });
    expect(used.status).toBe(200);
    expect(((await used.json()) as { capture: unknown }).capture).toMatchObject({ used_at: '2026-12-09T12:00:00.000Z' });
    const undo = await call(`/api/es/captures/${ID}/used`, token, { method: 'PUT', body: JSON.stringify({ used: false }) });
    expect(((await undo.json()) as { capture: unknown }).capture).toMatchObject({ used_at: null });
    expect((await call(`/api/es/captures/${ID}/used`, token, { method: 'PUT', body: JSON.stringify({}) })).status).toBe(400);
  });
});

describe('when Claude fails', () => {
  async function pending() {
    const token = await session();
    await captureNow(token, { id: ID, text: '我想说我的居留卡丢了' });
    return token;
  }

  it('a retryable failure comes back (with a growing wait), then the capture is failed after the last attempt', async () => {
    await pending();
    const writer = async () => { throw new StructuredCallError('overloaded', true); };
    expect(await runCaptureJob(envFor(), ID, { writer })).toEqual({ status: 'retry', delaySeconds: 30 });
    expect(await runCaptureJob(envFor(), ID, { writer })).toEqual({ status: 'retry', delaySeconds: 60 });
    expect(await runCaptureJob(envFor(), ID, { writer })).toMatchObject({ status: 'failed' });
    expect(db.rows('SELECT status, error, note_id FROM es_captures')).toEqual([{ status: 'failed', error: CAPTURE_FAILED_MESSAGE, note_id: null }]);
    expect(db.rows('SELECT COUNT(*) AS n FROM study_bumps')).toEqual([{ n: 0 }]);
  });

  it('a declined answer fails at once; 重试 puts it back on the queue and it then succeeds', async () => {
    const token = await pending();
    sent = [];
    const declined = async () => { throw new StructuredCallError('declined', false); };
    expect(await runCaptureJob(envFor(), ID, { writer: declined })).toMatchObject({ status: 'failed' });
    const retry = await appFor()(`/api/es/captures/${ID}/retry`, token, { method: 'POST' });
    expect(retry.status).toBe(200);
    expect(((await retry.json()) as { capture: unknown }).capture).toMatchObject({ status: 'pending', error: null });
    expect(sent).toEqual([{ kind: 'capture', capture_id: ID }]);
    expect(await runEsJob(envFor(), sent[0])).toEqual({ status: 'done' });
    expect(db.rows('SELECT status FROM es_captures')).toEqual([{ status: 'ready' }]);
  });

  it('a capture of a Chinese-app account (or gone) is dropped', async () => {
    exec("INSERT INTO es_captures (id, user_id, text, captured_at) VALUES ('zh-cap-0001', 'zh-1', '你好', '2026-12-01T00:00:00Z')");
    expect(await runCaptureJob(envFor(), 'zh-cap-0001')).toEqual({ status: 'dropped' });
    expect(await runCaptureJob(envFor(), 'gone-0000001')).toEqual({ status: 'dropped' });
  });
});

describe('Claude\'s answer is checked against the Spanish card standard', () => {
  const good = { spanish: 'Soy alérgica a la penicilina.', meaning: '我对青霉素过敏', explanation: 'ser alérgico a = 对……过敏（女性用 alérgica）。' };
  it('accepts a clean sentence', () => {
    expect(validateCaptureAnswer(good)).toEqual(good);
  });
  it('refuses alternatives, Chinese in the Spanish, an English prompt, an empty or non-Chinese explanation, an essay', () => {
    expect(() => validateCaptureAnswer({ ...good, spanish: 'Soy alérgico/alérgica a la penicilina.' })).toThrow();
    expect(() => validateCaptureAnswer({ ...good, spanish: 'Soy 过敏.' })).toThrow();
    expect(() => validateCaptureAnswer({ ...good, meaning: 'I am allergic' })).toThrow();
    expect(() => validateCaptureAnswer({ ...good, explanation: '' })).toThrow();
    expect(() => validateCaptureAnswer({ ...good, explanation: 'Use ser.' })).toThrow();
    expect(() => validateCaptureAnswer({ ...good, spanish: 'Hola, '.repeat(40) + 'vale.' })).toThrow();
  });
});

describe('shared rules, cost guard, allowlist', () => {
  it('text, id and time rules', () => {
    expect(captureTextProblem('')).not.toBeNull();
    expect(captureTextProblem('我想说谢谢')).toBeNull();
    expect(isCaptureId(ID)).toBe(true);
    expect(isCaptureId('../../x')).toBe(false);
    expect(captureTime('2026-12-01T10:00:00Z', Date.parse('2026-12-09T00:00:00Z'))).toBe('2026-12-01T10:00:00.000Z');
    expect(captureTime('nonsense', Date.parse('2026-12-09T00:00:00Z'))).toBe('2026-12-09T00:00:00.000Z');
  });

  it('the costly routes are in the ai group; reading, ✓ and delete are not', () => {
    expect(costGroupFor('POST', '/api/es/captures')).toBe('ai');
    expect(costGroupFor('POST', '/api/es/captures/transcribe')).toBe('ai');
    expect(costGroupFor('POST', `/api/es/captures/${ID}/retry`)).toBe('ai');
    expect(costGroupFor('GET', '/api/es/captures')).toBeNull();
    expect(costGroupFor('PUT', `/api/es/captures/${ID}/used`)).toBeNull();
    expect(costGroupFor('DELETE', `/api/es/captures/${ID}`)).toBeNull();
  });

  it('an es account may use them (under /api/es); the bumps they make sync through /api/me/bumps', () => {
    for (const [m, p] of [['GET', '/api/es/captures'], ['POST', '/api/es/captures'], ['PUT', `/api/es/captures/${ID}/used`], ['GET', '/api/me/bumps']] as const) {
      expect(appRouteAllowed('es', m, p)).toBe(true);
    }
  });
});

describe('her first deck keeps wave 1\'s place; the captures deck goes first', () => {
  it('a new default deck goes above what is there (unchanged), the captures deck above that', async () => {
    exec("DELETE FROM decks WHERE user_id = 'es-1'");
    exec("INSERT INTO decks (id, user_id, name, study_priority) VALUES ('d-tutor', 'es-1', 'Clase', 5)");
    const first = await ensureEsDeck(db, 'es-1');
    expect(first.study_priority).toBe(6);
    const token = await session();
    await captureNow(token, { id: ID, text: '我想说谢谢' });
    await runEsJob(envFor(), sent[0]);
    const decks = db.rows<{ source_key: string | null; study_priority: number; created_at: string }>("SELECT source_key, study_priority, created_at FROM decks WHERE user_id = 'es-1'");
    const order = sortDecksForQueue(decks.map((d) => ({ key: d.source_key ?? 'tutor', priority: d.study_priority, createdAt: d.created_at }))).map((d) => d.key);
    expect(order).toEqual([CAPTURE_DECK_KEY, ES_DEFAULT_DECK_KEY, 'tutor']);
  });
});

describe('a capture never stays pending for good', () => {
  const age = (id: string) => exec("UPDATE es_captures SET updated_at = datetime('now', '-11 minutes') WHERE id = ?", id);

  it('the enqueue failed after the insert: the phone\'s re-upload of a stuck pending one queues it again (a fresh one is left alone)', async () => {
    const token = await session();
    const failing = appFor({ ES_JOBS: { send: async () => { throw new Error('queue down'); } } as unknown as Queue });
    expect((await failing('/api/es/captures', token, { method: 'POST', body: JSON.stringify({ id: ID, text: '我想说我丢了钥匙' }) })).status).toBe(500);
    expect(db.rows('SELECT status FROM es_captures')).toEqual([{ status: 'pending' }]);
    // Re-sent at once: still fresh — nothing queued twice.
    expect((await captureNow(token, { id: ID, text: '我想说我丢了钥匙' })).status).toBe(200);
    expect(sent).toEqual([]);
    age(ID);
    expect((await captureNow(token, { id: ID, text: '我想说我丢了钥匙' })).status).toBe(200);
    expect(sent).toEqual([{ kind: 'capture', capture_id: ID }]);
    expect(await runEsJob(envFor(), sent[0])).toEqual({ status: 'done' });
  });

  it('重试 takes a stuck pending one (not a moving one) and shows its age', async () => {
    const token = await session();
    await captureNow(token, { id: ID, text: '我想说我丢了钥匙' });
    sent = [];
    const fresh = await appFor()(`/api/es/captures/${ID}/retry`, token, { method: 'POST' });
    expect(fresh.status).toBe(200);
    expect(sent).toEqual([]);
    age(ID);
    const list = (await (await appFor()('/api/es/captures', token)).json()) as { captures: Array<{ updated_at: string }> };
    expect(Date.parse(list.captures[0].updated_at.replace(' ', 'T') + 'Z')).toBeLessThan(Date.now() - 10 * 60_000);
    await appFor()(`/api/es/captures/${ID}/retry`, token, { method: 'POST' });
    expect(sent).toEqual([{ kind: 'capture', capture_id: ID }]);
  });

  it('a run that crashes after the model call is released and re-run (one note); the last crash marks it failed', async () => {
    await captureNow(await session(), { id: ID, text: '我想说我丢了钥匙' });
    const boom = async () => { throw new Error('D1 hiccup'); };
    await expect(runCaptureJob(envFor(), ID, { afterNote: boom })).rejects.toThrow('D1 hiccup');
    expect(db.rows('SELECT status, claimed_at, attempts FROM es_captures')).toEqual([{ status: 'pending', claimed_at: null, attempts: 1 }]);
    // The run died between making the note and linking it: the re-run finds that note, never a second one.
    exec('UPDATE es_captures SET note_id = NULL');
    expect(await runCaptureJob(envFor(), ID)).toEqual({ status: 'done' });
    expect(db.rows(`SELECT COUNT(*) AS n FROM notes n JOIN decks d ON d.id = n.deck_id WHERE d.source_key = '${CAPTURE_DECK_KEY}'`)).toEqual([{ n: 1 }]);
    expect(db.rows('SELECT status FROM es_captures')).toEqual([{ status: 'ready' }]);
    expect(db.rows('SELECT COUNT(*) AS n FROM study_bumps')).toEqual([{ n: 1 }]);

    await captureNow(await session(), { id: ID2, text: '我想说门坏了' });
    await expect(runCaptureJob(envFor(), ID2, { afterNote: boom })).rejects.toThrow();
    await expect(runCaptureJob(envFor(), ID2, { afterNote: boom })).rejects.toThrow();
    expect(await runCaptureJob(envFor(), ID2, { afterNote: boom })).toEqual({ status: 'failed', reason: 'crashed' });
    expect(db.rows('SELECT status, error FROM es_captures WHERE id = ?', [ID2])).toEqual([{ status: 'failed', error: CAPTURE_FAILED_MESSAGE }]);
  });

  it('a duplicate message while a run holds the row is dropped', async () => {
    await captureNow(await session(), { id: ID, text: '我想说我丢了钥匙' });
    exec("UPDATE es_captures SET claimed_at = datetime('now')");
    expect(await runCaptureJob(envFor(), ID)).toEqual({ status: 'dropped' });
    expect(db.rows('SELECT COUNT(*) AS n FROM notes')).toEqual([{ n: 0 }]);
    // A holder that died long ago no longer blocks it.
    exec("UPDATE es_captures SET claimed_at = datetime('now', '-11 minutes')");
    expect(await runCaptureJob(envFor(), ID)).toEqual({ status: 'done' });
  });

  it('重试 of a failed one with a refused answer asks Claude again (the answer is dropped when no note was made)', async () => {
    const token = await session();
    await captureNow(token, { id: ID, text: '我想说我丢了钥匙' });
    exec("UPDATE es_captures SET status = 'failed', spanish = 'Mal / malo', meaning = '坏', explanation = '解释'");
    await appFor()(`/api/es/captures/${ID}/retry`, token, { method: 'POST' });
    expect(db.rows('SELECT status, spanish, meaning, explanation FROM es_captures')).toEqual([{ status: 'pending', spanish: null, meaning: null, explanation: null }]);
  });
});

describe('uploads and totals', () => {
  it('refuses a non-audio file and an announced oversized body before reading it', async () => {
    const token = await session();
    const form = new FormData();
    form.set('audio', new Blob([new Uint8Array([1, 2])], { type: 'text/html' }), 'x.html');
    expect((await appFor()('/api/es/captures/transcribe', token, { method: 'POST', body: form })).status).toBe(415);
    const big = await appFor()('/api/es/captures/transcribe', token, { method: 'POST', body: new FormData(), headers: { 'Content-Length': String(50 * 1024 * 1024) } });
    expect(big.status).toBe(413);
  });

  it('every ✓ comes with the list, uncapped (the count and the streak never stop at the list\'s 300)', async () => {
    const token = await session();
    for (let i = 0; i < 305; i++) {
      exec("INSERT INTO es_captures (id, user_id, text, captured_at, status, used_at) VALUES (?, 'es-1', '我想说', ?, 'ready', ?)", `cap-${String(i).padStart(4, '0')}`, `2026-0${1 + (i % 9)}-01T10:00:00.000Z`, '2026-11-01T10:00:00.000Z');
    }
    const body = (await (await appFor()('/api/es/captures', token)).json()) as { captures: unknown[]; used: unknown[] };
    expect(body.captures).toHaveLength(300);
    expect(body.used).toHaveLength(305);
  });
});
