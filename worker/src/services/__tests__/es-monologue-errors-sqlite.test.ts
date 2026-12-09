/**
 * 一分钟独白 + 我的常见错误 (docs/SPANISH_APP.md) on real SQLite with every migration, behind the real auth
 * middleware: a recording is kept (R2, owner only), analysed once (her live text or a transcription here — the E2E
 * stand-ins first), its fluency computed from the WAV, Claude's feedback (stand-in) stored with its error tags;
 * "＋ 加成口语卡片" makes one note however often it is tapped; role-play summaries are counted too; 我的常见错误
 * counts her mistakes by tag over time and 专项练习 bumps their speaking cards to today; deleting a monologue (or
 * the account) removes the recording; the cost guard and the es allowlist cover the routes.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { createSession } from '../auth';
import { authMiddleware } from '../../middleware/auth';
import esRoutes from '../../routes/es';
import { appRouteAllowed } from '../es/app-guard';
import { costGroupFor } from '../../middleware/cost-guard';
import { analyzeEsMonologue, FAKE_MONOLOGUE_TRANSCRIPT, MONOLOGUE_FAILED_FEEDBACK } from '../es/monologue/analyze';
import { fakeEsMonologueFeedback } from '../es/monologue/feedback';
import { claimEsMonologue, getEsMonologue } from '../es/monologue/store';
import { StructuredCallError } from '../structured-call';
import { mediaAccessOf } from '@shared/media/access';
import { prefixFor } from '../admin/storage-cleanup';
import { deleteUserAccount } from '../admin/delete-user';
import type { Env } from '../../types';

let db: SqliteD1;
let objects: Map<string, { bytes: Uint8Array; type?: string }>;

function exec(sql: string, ...params: unknown[]) {
  db.raw.run(sql, params as never);
}

const bucket = () => ({
  head: async (k: string) => (objects.has(k) ? { key: k } : null),
  put: async (k: string, v: Uint8Array, opts?: { httpMetadata?: { contentType?: string } }) => {
    objects.set(k, { bytes: new Uint8Array(v), type: opts?.httpMetadata?.contentType });
    return { key: k };
  },
  get: async (k: string) => {
    const o = objects.get(k);
    if (!o) return null;
    return { size: o.bytes.byteLength, body: new Blob([o.bytes]).stream(), httpMetadata: { contentType: o.type }, arrayBuffer: async () => o.bytes.slice().buffer };
  },
  delete: async (k: string | string[]) => {
    for (const key of Array.isArray(k) ? k : [k]) objects.delete(key);
  },
});

function envFor(extra: Partial<Env> = {}): Env {
  return { DB: db, AUDIO_BUCKET: bucket(), E2E_TEST_MODE: 'true', ES_JOBS: { send: async () => undefined }, ...extra } as unknown as Env;
}

function appFor(extra: Partial<Env> = {}) {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', authMiddleware);
  app.route('/api/es', esRoutes);
  const env = envFor(extra);
  return async (path: string, token: string, init: { method?: string; body?: unknown; form?: FormData } = {}) => {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await app.request(path, { method: init.method ?? (init.form ? 'POST' : 'GET'), headers, body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined) }, env);
    const type = res.headers.get('Content-Type') ?? '';
    return { status: res.status, headers: res.headers, body: (type.includes('json') ? await res.json() : await res.arrayBuffer()) as any };
  };
}

const RATE = 16_000;

/** A take: [ms, amplitude] segments of a tone / silence, as the recorder's WAV. */
function wavOf(segments: Array<[number, number]>): Uint8Array {
  const n = segments.reduce((t, [ms]) => t + (RATE * ms) / 1000, 0);
  const bytes = new Uint8Array(44 + n * 2);
  const v = new DataView(bytes.buffer);
  const put = (at: number, s: string) => [...s].forEach((ch, i) => (bytes[at + i] = ch.charCodeAt(0)));
  put(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); put(8, 'WAVE'); put(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); put(36, 'data'); v.setUint32(40, n * 2, true);
  let at = 0;
  for (const [ms, amp] of segments) {
    for (let i = 0; i < (RATE * ms) / 1000; i++) v.setInt16(44 + (at + i) * 2, Math.round(Math.sin(i / 10) * amp * 32767), true);
    at += (RATE * ms) / 1000;
  }
  return bytes;
}

/** 30 s of talking with two long pauses. */
const TAKE = wavOf([[500, 0], [9000, 0.5], [1500, 0], [9000, 0.5], [2000, 0], [8500, 0.5], [500, 0]]);
const SAID = 'El fin de semana fui a la playa con mi amigas. Eh, comimos paella y estuve muy bien el sábado.';

function upload(id: string, extra: Record<string, string> = {}, audio: Uint8Array = TAKE) {
  const form = new FormData();
  form.set('id', id);
  form.set('topic_id', 'weekend');
  form.set('study_day', '2026-12-07');
  form.set('recorded_at', '2026-12-07T19:30:00Z');
  form.set('duration_ms', '31000');
  for (const [k, v] of Object.entries(extra)) form.set(k, v);
  form.set('audio', new Blob([audio], { type: 'audio/wav' }), 'take.wav');
  return form;
}

const ID = '1c0ffee0-aaaa-4bbb-8ccc-000000000001';
const ID2 = '1c0ffee0-aaaa-4bbb-8ccc-000000000002';

beforeEach(async () => {
  db = await createSqliteD1();
  objects = new Map();
  exec("INSERT INTO users (id, email, app, app_email, study_lang, support_lang, name, role) VALUES ('es-1', NULL, 'es', 'learner@example.com', 'es', 'zh', 'Learner', 'student')");
  exec("INSERT INTO users (id, email, app, app_email, study_lang, support_lang, name, role) VALUES ('es-2', NULL, 'es', 'other@example.com', 'es', 'zh', 'Other', 'student')");
  exec("INSERT INTO users (id, email, name, role) VALUES ('zh-1', 'learner@example.com', 'Learner', 'student')");
  exec("INSERT INTO decks (id, user_id, name, source_key) VALUES ('d-es', 'es-1', '我的西语卡片', 'es-default')");
});

const session = async (id = 'es-1') => (await createSession(db, id)).id;

describe('一分钟独白 /api/es/monologue', () => {
  it('upload → the recording kept, fluency computed from the WAV, feedback with tags, corrections counted; a resend is the same', async () => {
    const es = await session();
    const call = appFor();
    const res = await call('/api/es/monologue', es, { form: upload(ID, { transcript: SAID, unsure: JSON.stringify(['mi amigas', 'not in her text']) }) });
    expect(res.status).toBe(201);
    const m = res.body.monologue;
    expect(m).toMatchObject({ id: ID, topic_id: 'weekend', study_day: '2026-12-07', status: 'ready', has_audio: true, transcript: SAID, unsure: ['mi amigas'] });
    // Fluency: computed — 19 words (the "Eh" left out), 1 filler, 2 pauses (the 1.5 s and the 2 s), from her first sound to her last.
    expect(m.fluency).toMatchObject({ words: 19, fillers: 1, pauses: 2, longest_pause_ms: 2000, duration_ms: 31000 });
    expect(m.fluency.speech_ms).toBeGreaterThan(29_000);
    expect(m.fluency.wpm).toBe(Math.round((19 * 60_000) / m.fluency.speech_ms));
    expect(m.feedback).toEqual(fakeEsMonologueFeedback(SAID));
    expect(m.feedback.corrections[0].tag).toBe('gender_agreement');
    // Kept in R2 under the owner-only prefix, as the bytes show it.
    const key = `es-monologue/es-1/${ID}.wav`;
    expect(objects.get(key)?.type).toBe('audio/wav');
    expect(mediaAccessOf(key)).toBe('none');
    expect(prefixFor(key)?.prefix).toBe('es-monologue/');
    // Every correction stored once; her own words count, the phrase she didn't use doesn't.
    expect(db.rows('SELECT item_index, tag, counted, created_at FROM es_corrections ORDER BY item_index')).toEqual([
      { item_index: 0, tag: 'gender_agreement', counted: 1, created_at: '2026-12-07 19:30:00' },
      { item_index: 1, tag: 'other', counted: 1, created_at: '2026-12-07 19:30:00' },
      { item_index: 2, tag: 'other', counted: 0, created_at: '2026-12-07 19:30:00' },
    ]);

    const again = await call('/api/es/monologue', es, { form: upload(ID, { transcript: 'something else' }) });
    expect(again.status).toBe(200);
    expect(again.body.monologue.transcript).toBe(SAID);
    expect(db.rows('SELECT COUNT(*) AS n FROM es_corrections')).toEqual([{ n: 3 }]);

    const list = await call('/api/es/monologue', es);
    expect(list.body.monologues).toHaveLength(1);
    expect(list.body.monologues[0]).toMatchObject({ id: ID, status: 'ready', corrections: 3, has_audio: true });
    expect(list.body.monologues[0].fluency.words).toBe(19);

    // Her recording back: hers only.
    const audio = await call(`/api/es/monologue/${ID}/audio`, es);
    expect(audio.status).toBe(200);
    expect(audio.headers.get('Content-Type')).toBe('audio/wav');
    expect(new Uint8Array(audio.body).byteLength).toBe(TAKE.byteLength);
    const other = await session('es-2');
    expect((await call(`/api/es/monologue/${ID}/audio`, other)).status).toBe(404);
    expect((await call(`/api/es/monologue/${ID}`, other)).status).toBe(404);
    expect((await call('/api/es/monologue', other, { form: upload(ID, { transcript: SAID }) })).status).toBe(409);
    expect((await call('/api/es/monologue', await session('zh-1'))).status).toBe(403);
  });

  it('no text from the phone → transcribed here (stand-in); a silent / bad / unknown upload is refused or answered without a model', async () => {
    const es = await session();
    const call = appFor();
    const res = await call('/api/es/monologue', es, { form: upload(ID) });
    expect(res.status).toBe(201);
    expect(res.body.monologue.transcript).toBe(FAKE_MONOLOGUE_TRANSCRIPT);

    expect((await call('/api/es/monologue', es, { form: upload(ID2, { topic_id: 'nope' }) })).status).toBe(400);
    expect((await call('/api/es/monologue', es, { form: upload(ID2, { study_day: 'today' }) })).status).toBe(400);
    expect((await call('/api/es/monologue', es, { form: upload(ID2, { duration_ms: '600000' }) })).status).toBe(400);
    expect((await call('/api/es/monologue', es, { form: upload(ID2, {}, new TextEncoder().encode('<html>not audio at all</html>')) })).status).toBe(415);
    expect((await call('/api/es/monologue', es, { form: upload('bad id!') })).status).toBe(400);
  });

  it('a model failure keeps the recording and what was heard: 503 + failed; 重试 asks Claude again only', async () => {
    const es = await session();
    const call = appFor();
    // The upload with a failing model (the analysis directly: the stand-in is first in the route).
    exec("INSERT INTO es_monologues (id, user_id, topic_id, study_day, recorded_at, duration_ms, audio_key, audio_mime, transcript) VALUES (?, 'es-1', 'plato', '2026-12-08', '2026-12-08T20:00:00Z', 31000, ?, 'audio/wav', ?)", ID, `es-monologue/es-1/${ID}.wav`, SAID);
    objects.set(`es-monologue/es-1/${ID}.wav`, { bytes: TAKE, type: 'audio/wav' });
    const row = (await getEsMonologue(db, 'es-1', ID))!;
    const token = (await claimEsMonologue(db, 'es-1', ID))!;
    // Claimed: a second claim (a resend while this runs) gets nothing.
    expect(await claimEsMonologue(db, 'es-1', ID)).toBeNull();
    const failed = await analyzeEsMonologue(envFor(), row, token, { feedback: async () => { throw new StructuredCallError('busy', true); } });
    expect(failed).toEqual({ ok: false, status: 503, retryable: true, error: MONOLOGUE_FAILED_FEEDBACK });
    const stored = (await getEsMonologue(db, 'es-1', ID))!;
    expect(stored).toMatchObject({ status: 'failed', error: MONOLOGUE_FAILED_FEEDBACK, transcript: SAID });
    expect(JSON.parse(stored.fluency_json!).pauses).toBe(2);
    expect(db.rows('SELECT COUNT(*) AS n FROM es_corrections')).toEqual([{ n: 0 }]);

    const retry = await call(`/api/es/monologue/${ID}/retry`, es, { method: 'POST' });
    expect(retry.status).toBe(200);
    expect(retry.body.monologue).toMatchObject({ status: 'ready', error: null });
    expect(retry.body.monologue.feedback.corrections).toHaveLength(3);
  });

  it('＋ 加成口语卡片: one note per correction, however often tapped; deleting the monologue removes the recording, the card stays', async () => {
    const es = await session();
    const call = appFor();
    await call('/api/es/monologue', es, { form: upload(ID, { transcript: SAID }) });
    const card = await call(`/api/es/monologue/${ID}/corrections/0/card`, es, { method: 'POST' });
    expect(card.status).toBe(201);
    const noteId = card.body.note_id as string;
    expect(db.rows('SELECT hanzi, english FROM notes WHERE id = ?', [noteId])).toEqual([{ hanzi: 'Fui a la playa con mis amigas', english: '我和朋友们去了海滩' }]);
    const twice = await call(`/api/es/monologue/${ID}/corrections/0/card`, es, { method: 'POST' });
    expect(twice.body).toEqual({ note_id: noteId, already: true });
    expect((await call(`/api/es/monologue/${ID}/corrections/9/card`, es, { method: 'POST' })).status).toBe(404);
    expect((await call(`/api/es/monologue/${ID}`, es)).body.monologue.added).toEqual([0]);

    expect((await call(`/api/es/monologue/${ID}`, es, { method: 'DELETE' })).body).toEqual({ deleted: true });
    expect(objects.size).toBe(0);
    expect(db.rows('SELECT COUNT(*) AS n FROM es_monologues')).toEqual([{ n: 0 }]);
    expect(db.rows('SELECT COUNT(*) AS n FROM es_corrections')).toEqual([{ n: 0 }]);
    expect(db.rows('SELECT COUNT(*) AS n FROM notes WHERE id = ?', [noteId])).toEqual([{ n: 1 }]);
  });

  it('account deletion removes her monologues, corrections and recordings', async () => {
    const es = await session();
    const call = appFor();
    await call('/api/es/monologue', es, { form: upload(ID, { transcript: SAID }) });
    expect(objects.size).toBe(1);
    await deleteUserAccount(envFor(), 'es-1', { actorId: 'zh-1', confirmEmail: 'learner@example.com' });
    expect(db.rows('SELECT COUNT(*) AS n FROM es_monologues')).toEqual([{ n: 0 }]);
    expect(db.rows('SELECT COUNT(*) AS n FROM es_corrections')).toEqual([{ n: 0 }]);
    expect(objects.size).toBe(0);
  });
});

describe('我的常见错误 /api/es/errors', () => {
  it('counts her mistakes by tag over time, lists them, and 专项练习 makes / reuses their speaking cards and bumps them to today', async () => {
    const es = await session();
    const call = appFor();
    await call('/api/es/monologue', es, { form: upload(ID, { transcript: SAID }) });
    // A role-play's 结束 is counted too (its summary's corrections, with their tags).
    const start = await call('/api/es/roleplay', es, { method: 'POST', body: { scenario_id: 'farmacia' } });
    const rp = start.body.conversation.id as string;
    await call(`/api/es/roleplay/${rp}/turns`, es, { method: 'POST', body: { text: 'Quiero pedir cita con mi médico.' } });
    await call(`/api/es/roleplay/${rp}/end`, es, { method: 'POST' });
    expect(db.rows("SELECT tag, counted FROM es_corrections WHERE source = 'roleplay' ORDER BY item_index")).toEqual([
      { tag: 'verb_tense', counted: 1 },
      { tag: 'other', counted: 0 },
    ]);
    // The role-play card made from correction 0 is linked to its row.
    const rpCard = await call(`/api/es/roleplay/${rp}/corrections/0/card`, es, { method: 'POST' });
    expect(db.rows("SELECT note_id FROM es_corrections WHERE id = ?", [`roleplay:${rp}:0`])).toEqual([{ note_id: rpCard.body.note_id }]);

    const stats = await call('/api/es/errors', es);
    expect(stats.status).toBe(200);
    expect(stats.body.weeks).toBe(8);
    expect(stats.body.types.map((t: { tag: string }) => t.tag)).toEqual(['ser_estar', 'por_para', 'articles', 'gender_agreement', 'verb_tense', 'preposition', 'other']);
    const by = Object.fromEntries(stats.body.types.map((t: { tag: string }) => [t.tag, t]));
    expect(by.gender_agreement).toMatchObject({ total: 1, with_cards: 0 });
    expect(by.verb_tense).toMatchObject({ total: 1, recent: 1, with_cards: 1 });
    expect(by.verb_tense.weekly).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(by.other.total).toBe(1);
    expect(stats.body.total).toBe(3);

    const items = await call('/api/es/errors/gender_agreement', es);
    expect(items.body.items).toHaveLength(1);
    expect(items.body.items[0]).toMatchObject({ source: 'monologue', source_id: ID, better: 'Fui a la playa con mis amigas', note_id: null });
    expect((await call('/api/es/errors/spelling', es)).status).toBe(404);

    // 专项练习: the card is made (no model: no example sentence), its speaking card bumped to today.
    const review = await call('/api/es/errors/gender_agreement/review', es, { method: 'POST' });
    expect(review.status).toBe(200);
    expect(review.body).toMatchObject({ made: 1, failed: 0 });
    const [noteId] = review.body.note_ids as string[];
    expect(db.rows('SELECT note_id, card_types, cleared_at, done_at FROM study_bumps WHERE user_id = ?', ['es-1'])).toEqual([
      { note_id: noteId, card_types: '["meaning_to_hanzi"]', cleared_at: null, done_at: null },
    ]);
    // Again: the same card, nothing new made.
    const again = await call('/api/es/errors/gender_agreement/review', es, { method: 'POST' });
    expect(again.body).toEqual({ note_ids: [noteId], made: 0, failed: 0 });
    // The role-play's card is reused as it is.
    expect((await call('/api/es/errors/verb_tense/review', es, { method: 'POST' })).body).toEqual({ note_ids: [rpCard.body.note_id], made: 0, failed: 0 });
    // A kind with no mistakes: an empty practice.
    expect((await call('/api/es/errors/por_para/review', es, { method: 'POST' })).body).toEqual({ note_ids: [], made: 0, failed: 0 });
    // Her card deleted → never made again behind her back.
    exec('DELETE FROM cards WHERE note_id = ?', noteId);
    exec('DELETE FROM notes WHERE id = ?', noteId);
    expect((await call('/api/es/errors/gender_agreement/review', es, { method: 'POST' })).body.note_ids).toEqual([]);

    // Another account sees none of it.
    const other = await call('/api/es/errors', await session('es-2'));
    expect(other.body.total).toBe(0);
    expect((await call('/api/es/errors', await session('zh-1'))).status).toBe(403);
  });
});

describe('cost guard and the es allowlist', () => {
  it('the costly POSTs are in the ai group; reads are free; every route is under /api/es', () => {
    expect(costGroupFor('POST', '/api/es/monologue')).toBe('ai');
    expect(costGroupFor('POST', `/api/es/monologue/${ID}/retry`)).toBe('ai');
    expect(costGroupFor('POST', `/api/es/monologue/${ID}/corrections/2/card`)).toBe('ai');
    expect(costGroupFor('POST', '/api/es/errors/ser_estar/review')).toBe('ai');
    expect(costGroupFor('GET', '/api/es/monologue')).toBeNull();
    expect(costGroupFor('GET', `/api/es/monologue/${ID}/audio`)).toBeNull();
    expect(costGroupFor('DELETE', `/api/es/monologue/${ID}`)).toBeNull();
    expect(costGroupFor('GET', '/api/es/errors')).toBeNull();
    expect(appRouteAllowed('es', 'POST', '/api/es/monologue')).toBe(true);
    expect(appRouteAllowed('es', 'GET', '/api/es/errors/articles')).toBe(true);
  });
});

describe('review fixes', () => {
  it('a run that lost its claim writes nothing (no corrections, not ready); a re-claim shows pending again', async () => {
    const es = await session();
    exec("INSERT INTO es_monologues (id, user_id, topic_id, study_day, recorded_at, duration_ms, audio_key, audio_mime, transcript, status, error) VALUES (?, 'es-1', 'plato', '2026-12-08', '2026-12-08T20:00:00Z', 31000, ?, 'audio/wav', ?, 'failed', 'old')", ID, `es-monologue/es-1/${ID}.wav`, SAID);
    objects.set(`es-monologue/es-1/${ID}.wav`, { bytes: TAKE, type: 'audio/wav' });
    const row = (await getEsMonologue(db, 'es-1', ID))!;
    const stale = (await claimEsMonologue(db, 'es-1', ID))!;
    expect(await getEsMonologue(db, 'es-1', ID)).toMatchObject({ status: 'pending', error: null });
    // The claim expired and another run took it.
    exec("UPDATE es_monologues SET claimed_at = datetime('now', '-301 seconds') WHERE id = ?", ID);
    const fresh = (await claimEsMonologue(db, 'es-1', ID))!;
    expect(fresh).not.toBe(stale);
    expect(await analyzeEsMonologue(envFor(), row, stale)).toEqual({ ok: true });
    expect(db.rows('SELECT COUNT(*) AS n FROM es_corrections')).toEqual([{ n: 0 }]);
    expect((await getEsMonologue(db, 'es-1', ID))!.status).toBe('pending');
    // The live run writes its result.
    expect(await analyzeEsMonologue(envFor(), row, fresh)).toEqual({ ok: true });
    expect((await getEsMonologue(db, 'es-1', ID))!.status).toBe('ready');
    expect(db.rows('SELECT COUNT(*) AS n FROM es_corrections')).toEqual([{ n: 3 }]);
    // Deleted mid-analysis: a late run leaves no orphan corrections.
    const call = appFor();
    exec("UPDATE es_monologues SET status = 'failed' WHERE id = ?", ID);
    const late = (await claimEsMonologue(db, 'es-1', ID))!;
    await call(`/api/es/monologue/${ID}`, es, { method: 'DELETE' });
    expect(await analyzeEsMonologue(envFor(), row, late)).toEqual({ ok: true });
    expect(db.rows('SELECT COUNT(*) AS n FROM es_corrections')).toEqual([{ n: 0 }]);
  });

  it('only a WAV as long as she says (≤ 80 s) is taken; a refused insert leaves no recording behind', async () => {
    const es = await session();
    const call = appFor();
    expect((await call('/api/es/monologue', es, { form: upload(ID, { duration_ms: '60000' }) })).status).toBe(400);
    expect((await call('/api/es/monologue', es, { form: upload(ID, { duration_ms: '75000' }, wavOf([[90_000, 0.3]])) })).status).toBe(413);
    // An ID3 / MP3 is refused (only the recorder's WAV).
    const mp3 = new Uint8Array(64);
    mp3.set([0x49, 0x44, 0x33]);
    expect((await call('/api/es/monologue', es, { form: upload(ID, {}, mp3) })).status).toBe(415);
    expect(objects.size).toBe(0);
    // Another account's id: 409, and nothing left in R2 for this one.
    exec("INSERT INTO es_monologues (id, user_id, topic_id, study_day, recorded_at, duration_ms) VALUES (?, 'es-2', 'plato', '2026-12-08', '2026-12-08T20:00:00Z', 31000)", ID2);
    expect((await call('/api/es/monologue', es, { form: upload(ID2, { transcript: SAID }) })).status).toBe(409);
    expect(objects.size).toBe(0);
  });

  it('a correction counts only when its words are in what she said', async () => {
    const es = await session();
    const call = appFor();
    // The stand-in's second item ("estuve muy bien el sábado") is not in this transcript.
    await call('/api/es/monologue', es, { form: upload(ID, { transcript: 'El fin de semana fui a la playa con mi amigas.' }) });
    expect(db.rows('SELECT item_index, counted FROM es_corrections ORDER BY item_index')).toEqual([
      { item_index: 0, counted: 1 },
      { item_index: 1, counted: 0 },
      { item_index: 2, counted: 0 },
    ]);
  });

  it('专项练习 again after the cards were practised bumps them again; a role-play card is never made twice', async () => {
    const es = await session();
    const call = appFor();
    await call('/api/es/monologue', es, { form: upload(ID, { transcript: SAID }) });
    const first = await call('/api/es/errors/gender_agreement/review', es, { method: 'POST' });
    const [noteId] = first.body.note_ids as string[];
    // She practised it: the bump is done.
    exec("UPDATE study_bumps SET done_at = datetime('now') WHERE note_id = ?", noteId);
    expect(db.rows('SELECT COUNT(*) AS n FROM study_bumps WHERE note_id = ? AND done_at IS NULL', [noteId])).toEqual([{ n: 0 }]);
    const second = await call('/api/es/errors/gender_agreement/review', es, { method: 'POST' });
    expect(second.body.note_ids).toEqual([noteId]);
    expect(db.rows('SELECT COUNT(*) AS n FROM study_bumps WHERE note_id = ? AND done_at IS NULL AND cleared_at IS NULL', [noteId])).toEqual([{ n: 1 }]);

    // A role-play correction practised first: its "＋ 加成口语卡片" then finds the same card.
    const start = await call('/api/es/roleplay', es, { method: 'POST', body: { scenario_id: 'farmacia' } });
    const rp = start.body.conversation.id as string;
    await call(`/api/es/roleplay/${rp}/turns`, es, { method: 'POST', body: { text: 'Quiero pedir cita con mi médico.' } });
    await call(`/api/es/roleplay/${rp}/end`, es, { method: 'POST' });
    const practice = await call('/api/es/errors/verb_tense/review', es, { method: 'POST' });
    expect(practice.body.made).toBe(1);
    const card = await call(`/api/es/roleplay/${rp}/corrections/0/card`, es, { method: 'POST' });
    expect(card.body).toEqual({ note_id: practice.body.note_ids[0], already: true });
    expect(db.rows("SELECT COUNT(*) AS n FROM notes WHERE hanzi = 'Quería pedir cita con mi médico de cabecera'")).toEqual([{ n: 1 }]);
  });
});
