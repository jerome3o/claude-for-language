/**
 * The Spanish learner's library for her own Claude (docs/SPANISH_APP.md "Her Claude"; MCP `/es/mcp`)
 * on real SQLite with every migration: cards in bulk with an English gloss and a duplicate check,
 * es-ES clips queued on es-jobs in her voice, her decks, search (accents / case / articles ignored),
 * "study these today" as ⚡ bumps — whole note for review, the 中文 → 西语 card for speaking — and
 * every route only for an es session.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { createSession } from '../auth';
import { authMiddleware } from '../../middleware/auth';
import esRoutes from '../../routes/es';
import { runEsJob, type EsJobMessage } from '../es/jobs';
import { listActiveBumps } from '../study-bumps';
import { costGroupFor } from '../../middleware/cost-guard';
import { appRouteAllowed } from '../es/app-guard';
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

function appFor(env: Partial<Env> = {}) {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', authMiddleware);
  app.route('/api/es', esRoutes);
  const full = { DB: db, AUDIO_BUCKET: bucket(), E2E_TEST_MODE: 'true', ES_JOBS: { send: async (m: EsJobMessage) => { sent.push(m); } }, ...env } as unknown as Env;
  return (path: string, token: string, init: RequestInit = {}) =>
    app.request(path, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } }, full);
}

const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

let es: string;
let zh: string;

beforeEach(async () => {
  db = await createSqliteD1();
  sent = [];
  exec("INSERT INTO users (id, email, google_id, name, role) VALUES ('zh-1', 'learner@example.com', 'g-1', 'Learner', 'student')");
  exec("INSERT INTO users (id, email, app, app_email, study_lang, support_lang, google_id, name, role, es_voice) VALUES ('es-1', NULL, 'es', 'learner@example.com', 'es', 'zh', 'g-1', 'Learner', 'student', 'es-ES-XimenaNeural')");
  exec("INSERT INTO users (id, email, app, app_email, google_id, name, role) VALUES ('es-2', NULL, 'es', 'other@example.com', 'g-2', 'Other', 'student')");
  // What she already has: a deck with two notes (one studied), and another learner's deck.
  exec("INSERT INTO decks (id, user_id, name, study_priority) VALUES ('d-mine', 'es-1', 'Trámites', 1), ('d-other', 'es-2', 'Otra', 1)");
  exec("INSERT INTO notes (id, deck_id, hanzi, pinyin, english, english_gloss) VALUES ('n-piso', 'd-mine', 'el piso', '', '公寓', 'flat'), ('n-cita', 'd-mine', 'la cita previa', '', '预约', NULL), ('n-x', 'd-other', 'el móvil', '', '手机', NULL)");
  for (const note of ['n-piso', 'n-cita', 'n-x']) {
    for (const t of ['hanzi_to_meaning', 'meaning_to_hanzi', 'audio_to_hanzi']) exec('INSERT INTO cards (id, note_id, card_type) VALUES (?, ?, ?)', `${note}-${t}`, note, t);
  }
  exec("UPDATE cards SET queue = 2 WHERE id = 'n-piso-hanzi_to_meaning'");
  es = (await createSession(db, 'es-1')).id;
  zh = (await createSession(db, 'zh-1')).id;
});

describe('POST /api/es/notes/batch', () => {
  const cards = [
    { spanish: 'empadronarse', meaning: '登记户籍', english: 'to register at the town hall', explanation: '自反动词。', sentence: 'Mañana voy a empadronarme.', sentence_translation: '我明天去登记户籍。' },
    { spanish: 'Piso', meaning: '公寓' }, // she has "el piso": skipped
    { spanish: 'la cíta previa', meaning: '预约' }, // accents / case: skipped
    { spanish: 'el ordenador', meaning: '电脑', english: 'computer' },
    { spanish: 'El ordenador', meaning: '电脑' }, // repeated in the batch
    { spanish: 'el abono', meaning: 'pass' }, // the meaning must be Chinese
    { spanish: 'vale', meaning: '好的', english: '好的' }, // the English gloss must not be Chinese
  ];

  it('adds the clean new cards to her default deck with the English gloss, no pinyin, 3 cards each, and queues their es-ES clips', async () => {
    const res = await appFor()('/api/es/notes/batch', es, post({ cards }));
    expect(res.status).toBe(201);
    const body = await res.json() as {
      deck: { name: string; created: boolean };
      created: Array<{ index: number; note_id: string; spanish: string }>;
      skipped: Array<{ index: number; reason: string; existing?: { note_id: string; deck_name: string } }>;
      failed: Array<{ index: number; error: string }>;
    };
    expect(body.deck.name).toBe('我的西语卡片');
    expect(body.created.map((c) => [c.index, c.spanish])).toEqual([[0, 'empadronarse'], [3, 'el ordenador']]);
    expect(body.skipped).toEqual([
      expect.objectContaining({ index: 1, reason: 'already_have', existing: expect.objectContaining({ note_id: 'n-piso', deck_name: 'Trámites' }) }),
      expect.objectContaining({ index: 2, reason: 'already_have', existing: expect.objectContaining({ note_id: 'n-cita' }) }),
      expect.objectContaining({ index: 4, reason: 'repeated_in_batch' }),
    ]);
    expect(body.failed.map((f) => f.index)).toEqual([5, 6]);
    expect(body.failed[0].error).toMatch(/Chinese/);
    expect(body.failed[1].error).toMatch(/English gloss/);

    const id = body.created[0].note_id;
    expect(db.rows('SELECT hanzi, pinyin, english, english_gloss, fun_facts, sentence_clue, sentence_clue_translation FROM notes WHERE id = ?', [id])).toEqual([{
      hanzi: 'empadronarse', pinyin: '', english: '登记户籍', english_gloss: 'to register at the town hall', fun_facts: '自反动词。',
      sentence_clue: 'Mañana voy a empadronarme.', sentence_clue_translation: '我明天去登记户籍。',
    }]);
    expect(db.rows<{ card_type: string }>('SELECT card_type FROM cards WHERE note_id = ? ORDER BY card_type', [id]).map((r) => r.card_type))
      .toEqual(['audio_to_hanzi', 'hanzi_to_meaning', 'meaning_to_hanzi']);
    expect(sent).toEqual(body.created.map((c) => ({ kind: 'note_audio', note_id: c.note_id })));
  });

  it('the queued clips are made in HER es-ES voice (the E2E stand-in, no provider call)', async () => {
    const res = await appFor()('/api/es/notes/batch', es, post({ cards: [cards[0]] }));
    const id = ((await res.json()) as { created: Array<{ note_id: string }> }).created[0].note_id;
    const env = { DB: db, AUDIO_BUCKET: bucket(), E2E_TEST_MODE: 'true' } as unknown as Env;
    expect(await runEsJob(env, sent[0])).toEqual({ status: 'done' });
    expect(db.rows('SELECT audio_provider, audio_voice, sentence_clue_audio_voice FROM notes WHERE id = ?', [id])).toEqual([
      { audio_provider: 'azure', audio_voice: 'es-ES-XimenaNeural', sentence_clue_audio_voice: 'es-ES-XimenaNeural' },
    ]);
  });

  it('deck_name: into her deck of that name (made once), deck_id: only her own deck; skip_duplicates: false keeps a duplicate', async () => {
    const call = appFor();
    const a = await (await call('/api/es/notes/batch', es, post({ deck_name: 'Médico', cards: [{ spanish: 'la receta', meaning: '处方' }] }))).json() as { deck: { id: string; created: boolean } };
    expect(a.deck.created).toBe(true);
    const b = await (await call('/api/es/notes/batch', es, post({ deck_name: ' médico ', cards: [{ spanish: 'la tarjeta sanitaria', meaning: '医保卡' }] }))).json() as { deck: { id: string; created: boolean } };
    expect(b.deck).toMatchObject({ id: a.deck.id, created: false });
    expect(db.rows("SELECT COUNT(*) AS n FROM decks WHERE user_id = 'es-1' AND name = 'Médico'")).toEqual([{ n: 1 }]);

    expect((await call('/api/es/notes/batch', es, post({ deck_id: 'd-other', cards: [{ spanish: 'la receta', meaning: '处方' }] }))).status).toBe(404);
    const dup = await (await call('/api/es/notes/batch', es, post({ deck_id: 'd-mine', skip_duplicates: false, cards: [{ spanish: 'el piso', meaning: '公寓' }] }))).json() as { created: unknown[] };
    expect(dup.created).toHaveLength(1);
  });

  it('el = un but never el = la: "la capital" is a new card next to "el capital"; over-long fields are refused', async () => {
    const call = appFor();
    exec("INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('n-cap', 'd-mine', 'el capital', '', '资本')");
    const body = await (await call('/api/es/notes/batch', es, post({ cards: [
      { spanish: 'la capital', meaning: '首都' },
      { spanish: 'un capital', meaning: '资本' },
      { spanish: 'el tren', meaning: '火车', sentence: `${'Muy largo '.repeat(31)}.` },
      { spanish: 'el billete', meaning: '车票', explanation: '票'.repeat(2001) },
    ] }))).json() as { created: Array<{ spanish: string }>; skipped: Array<{ index: number; existing?: { note_id: string } }>; failed: Array<{ index: number; error: string }> };
    expect(body.created.map((c) => c.spanish)).toEqual(['la capital']);
    expect(body.skipped).toEqual([expect.objectContaining({ index: 1, existing: expect.objectContaining({ note_id: 'n-cap' }) })]);
    expect(body.failed.map((f) => f.index)).toEqual([2, 3]);
    expect(body.failed[0].error).toMatch(/example sentence is \d+ characters — at most 300/);
    expect(body.failed[1].error).toMatch(/explanation is 2001 characters — at most 2000/);
    // The single-note route has the same caps.
    expect((await call('/api/es/notes', es, post({ spanish: 'el billete', meaning: '车票', explanation: '票'.repeat(2001) }))).status).toBe(400);
  });

  it('refuses an empty or too big batch, and a Chinese-app session', async () => {
    const call = appFor();
    expect((await call('/api/es/notes/batch', es, post({ cards: [] }))).status).toBe(400);
    const many = Array.from({ length: 51 }, (_, i) => ({ spanish: `palabra${i}`, meaning: '词' }));
    const big = await call('/api/es/notes/batch', es, post({ cards: many }));
    expect(big.status).toBe(400);
    expect(((await big.json()) as { error: string }).error).toMatch(/At most 50/);
    const wrong = await call('/api/es/notes/batch', zh, post({ cards: [{ spanish: 'la receta', meaning: '处方' }] }));
    expect(wrong.status).toBe(403);
    expect(await wrong.json()).toMatchObject({ code: 'wrong_app' });
    expect(db.rows("SELECT COUNT(*) AS n FROM notes n JOIN decks d ON d.id = n.deck_id WHERE d.user_id = 'zh-1'")).toEqual([{ n: 0 }]);
  });
});

describe('POST /api/es/notes with an English gloss', () => {
  it('stores it; Chinese in it is refused before anything is written', async () => {
    const call = appFor();
    const ok = await call('/api/es/notes', es, post({ spanish: 'el abono', meaning: '交通月票', english: 'travel pass', explanation: '阳性名词。', sentence: 'Necesito renovar el abono.', sentence_translation: '我需要续交通月票。' }));
    expect(ok.status).toBe(201);
    const note = ((await ok.json()) as { note: { id: string; english_gloss: string } }).note;
    expect(note.english_gloss).toBe('travel pass');
    expect(db.rows('SELECT english_gloss FROM notes WHERE id = ?', [note.id])).toEqual([{ english_gloss: 'travel pass' }]);
    const bad = await call('/api/es/notes', es, post({ spanish: 'el abono', meaning: '交通月票', english: '月票' }));
    expect(bad.status).toBe(400);
  });
});

describe('her decks and notes', () => {
  it('GET /api/es/decks: her decks only, with counts; POST /api/es/decks makes one, a second time returns it', async () => {
    const call = appFor();
    const made = await call('/api/es/decks', es, post({ name: 'Trabajo', description: '工作用语' }));
    expect(made.status).toBe(201);
    const again = await call('/api/es/decks', es, post({ name: 'trabajo' }));
    expect(again.status).toBe(200);
    expect(((await again.json()) as { created: boolean }).created).toBe(false);
    expect((await call('/api/es/decks', es, post({ name: '  ' }))).status).toBe(400);
    const list = await (await call('/api/es/decks', es)).json() as { decks: Array<{ name: string; note_count: number; new_notes: number; is_default: boolean }> };
    expect(list.decks.map((d) => d.name).sort()).toEqual(['Trabajo', 'Trámites']);
    expect(list.decks.find((d) => d.name === 'Trámites')).toMatchObject({ note_count: 2, new_notes: 1, is_default: false });
  });

  it('GET /api/es/notes: search ignores accents, case and searches the meaning and the English gloss; her notes only', async () => {
    const call = appFor();
    const search = async (q: string) => ((await (await call(`/api/es/notes?q=${encodeURIComponent(q)}`, es)).json()) as { matched: number; notes: Array<{ id: string; status: string; english: string | null }> });
    expect((await search('CITA')).notes.map((n) => n.id)).toEqual(['n-cita']);
    expect((await search('公寓')).notes.map((n) => n.id)).toEqual(['n-piso']);
    expect((await search('flat')).notes).toEqual([expect.objectContaining({ id: 'n-piso', status: 'review', english: 'flat' })]);
    expect((await search('móvil')).matched).toBe(0); // another learner's note
    const all = await (await call('/api/es/notes?deck_id=d-mine&limit=1', es)).json() as { total: number; matched: number; notes: unknown[] };
    expect(all).toMatchObject({ total: 2, matched: 2 });
    expect(all.notes).toHaveLength(1);
    expect((await call('/api/es/notes?deck_id=d-other', es)).status).toBe(404);
  });
});

describe('POST /api/es/study-today (⚡ first in today\'s session)', () => {
  it('review = the whole note; speaking = only the 中文 → 西语 card; by Spanish text, ids or a deck', async () => {
    const call = appFor();
    const r = await call('/api/es/study-today', es, post({ spanish: ['Piso', 'el desconocido'], kind: 'review' }));
    expect(r.status).toBe(200);
    const review = await r.json() as { kind: string; added: Array<{ note_id: string }>; not_found_spanish: string[] };
    expect(review.kind).toBe('review');
    expect(review.added.map((a) => a.note_id)).toEqual(['n-piso']);
    expect(review.not_found_spanish).toEqual(['el desconocido']);

    const s = await (await call('/api/es/study-today', es, post({ note_ids: ['n-cita'], kind: 'speaking' }))).json() as { added: unknown[] };
    expect(s.added).toHaveLength(1);
    const bumps = await listActiveBumps(db, 'es-1');
    expect(bumps.map((b) => [b.note_id, b.card_types ?? null, b.source])).toEqual([
      ['n-piso', null, 'mcp'],
      ['n-cita', ['meaning_to_hanzi'], 'mcp'],
    ]);

    const deck = await (await call('/api/es/study-today', es, post({ deck_id: 'd-mine' }))).json() as { kind: string; already: unknown[]; added: unknown[] };
    expect(deck.kind).toBe('review');
    expect(deck.already.length + deck.added.length).toBe(2);
  });

  it('never another learner\'s notes; nothing given = 400; more than 50 = 400', async () => {
    const call = appFor();
    const other = await (await call('/api/es/study-today', es, post({ note_ids: ['n-x'] }))).json() as { added: unknown[]; not_found: string[] };
    expect(other.added).toEqual([]);
    expect(other.not_found).toEqual(['n-x']);
    expect(await listActiveBumps(db, 'es-2')).toEqual([]);
    expect((await call('/api/es/study-today', es, post({}))).status).toBe(400);
    expect((await call('/api/es/study-today', es, post({ note_ids: ['n-piso'], kind: 'homework' }))).status).toBe(400);
    expect((await call('/api/es/study-today', es, post({ note_ids: Array.from({ length: 51 }, (_, i) => `n${i}`) }))).status).toBe(400);
    expect((await call('/api/es/study-today', zh, post({ note_ids: ['n-piso'] }))).status).toBe(403);
  });
});

describe('guards', () => {
  it('the batch is in the ai cost group; the library routes are on the es allowlist (and /api/me/bumps for the list)', () => {
    expect(costGroupFor('POST', '/api/es/notes/batch')).toBe('ai');
    expect(costGroupFor('GET', '/api/es/notes')).toBeNull();
    for (const [m, p] of [['GET', '/api/es/decks'], ['POST', '/api/es/decks'], ['GET', '/api/es/notes'], ['POST', '/api/es/notes/batch'], ['POST', '/api/es/study-today'], ['GET', '/api/me/bumps'], ['DELETE', '/api/me/bumps/n-1']] as const) {
      expect(appRouteAllowed('es', m, p), `${m} ${p}`).toBe(true);
    }
  });
});
