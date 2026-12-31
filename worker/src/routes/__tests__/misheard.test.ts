/**
 * 👂 Things you misheard (routes/misheard.ts + services/misheard.ts) on real SQLite with every migration: uploads are
 * idempotent, the newest version of a pair wins, a removed one stays removed, junk is refused by id, nobody sees or
 * changes anyone else's, the prepare call gives the clip's own voice only for his own sentence, and it all goes with
 * the account.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import misheard from '../misheard';
import { DELETE_STEPS } from '../../services/admin/delete-user';
import { clearTtsConfigCache } from '../../services/tts/config';
import { costGroupFor } from '../../middleware/cost-guard';
import type { MisheardAnswer, MisheardPair } from '../../../../shared/misheard';
import type { Env } from '../../types';

const T0 = Date.UTC(2026, 11, 1, 8);
const VOICE = 'Chinese (Mandarin)_Gentleman';
const pair = (id: string, over: Partial<MisheardPair> = {}): MisheardPair => ({
  id, created_at: T0, updated_at: T0, said: '他想买书。', said_pinyin: 'Tā xiǎng mǎi shū', said_english: 'He wants to buy books.',
  heard: '他想卖书。', heard_pinyin: 'Tā xiǎng mài shū', heard_english: null, note_id: 'n1', sentence_id: 's1', voice: VOICE, deleted: false, ...over,
});
const ans = (id: string, over: Partial<MisheardAnswer> = {}): MisheardAnswer => ({ id, pair_id: 'p1', answered_at: T0 + 5, played: 'said', picked: 'heard', replays: 2, where: 'practice', ...over });

function client(env: Env, userId: string) {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', async (c, next) => { c.set('user', { id: userId } as never); await next(); });
  app.route('/api', misheard);
  return async (method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api${path}`, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, env);
    return { status: res.status, json: (await res.json()) as any };
  };
}

describe('things you misheard', () => {
  let db: SqliteD1;
  let me: ReturnType<typeof client>;
  let other: ReturnType<typeof client>;
  beforeEach(async () => {
    db = await createSqliteD1();
    for (const u of ['u1', 'u2']) db.raw.run('INSERT INTO users (id, email, name) VALUES (?, ?, ?)', [u, `${u}@x.test`, u]);
    db.raw.run("INSERT INTO decks (id, user_id, name) VALUES ('d1', 'u1', 'D')");
    db.raw.run("INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('n1', 'd1', '买', 'mǎi', 'buy')");
    db.raw.run("INSERT INTO note_sentences (id, note_id, position, hanzi, pinyin, translation, audio_voice) VALUES ('s1', 'n1', 0, '他想买书。', 'x', 'y', ?)", [VOICE]);
    const env = { DB: db, E2E_TEST_MODE: 'true' } as unknown as Env;
    me = client(env, 'u1');
    other = client(env, 'u2');
  });

  it('stores pairs and answers once and hands them back', async () => {
    const body = { pairs: [pair('p1')], answers: [ans('a1'), ans('a2', { answered_at: T0 + 9, picked: 'said' })] };
    expect((await me('POST', '/me/misheard', body)).json).toEqual({ accepted: ['p1', 'a1', 'a2'], rejected: [] });
    await me('POST', '/me/misheard', body);
    expect((await me('GET', '/me/misheard')).json).toEqual({ pairs: [pair('p1')], answers: [ans('a2', { answered_at: T0 + 9, picked: 'said' }), ans('a1')] });
  });

  it('the newest version wins, and a removed pair stays removed', async () => {
    await me('POST', '/me/misheard', { pairs: [pair('p1')] });
    await me('POST', '/me/misheard', { pairs: [pair('p1', { updated_at: T0 + 10, heard_english: 'He wants to sell books.' })] });
    await me('POST', '/me/misheard', { pairs: [pair('p1', { updated_at: T0 + 5, heard_english: 'old' })] });
    expect((await me('GET', '/me/misheard')).json.pairs[0]).toMatchObject({ heard_english: 'He wants to sell books.', deleted: false });
    await me('POST', '/me/misheard', { pairs: [pair('p1', { updated_at: T0 + 20, deleted: true })] });
    await me('POST', '/me/misheard', { pairs: [pair('p1', { updated_at: T0 + 30 })] });
    expect((await me('GET', '/me/misheard')).json.pairs[0].deleted).toBe(true);
  });

  it('refuses junk by id and an empty request; an unknown voice falls back to the default', async () => {
    const r = await me('POST', '/me/misheard', { pairs: [pair('bad', { heard: '' }), pair('ok', { voice: 'evil' }), null], answers: [{ ...ans('x'), played: 'both' }] });
    expect(r.json).toEqual({ accepted: ['ok'], rejected: ['bad', 'x'] });
    expect((await me('GET', '/me/misheard')).json.pairs[0].voice).toBeNull();
    expect((await me('POST', '/me/misheard', {})).status).toBe(400);
  });

  it('keeps each person to their own', async () => {
    await me('POST', '/me/misheard', { pairs: [pair('p1')], answers: [ans('a1')] });
    await other('POST', '/me/misheard', { pairs: [pair('p1', { updated_at: T0 + 99, deleted: true })] });
    expect((await me('GET', '/me/misheard')).json.pairs[0].deleted).toBe(false);
    expect((await other('GET', '/me/misheard')).json.answers).toEqual([]);
  });

  it('prepares a comparison: the voice of his own sentence, and what the misheard one means', async () => {
    expect((await me('POST', '/me/misheard/prepare', { heard: '他想卖书。', sentence_id: 's1' })).json).toEqual({ voice: VOICE, english: '(what you heard) 他想卖书。' });
    expect((await me('POST', '/me/misheard/prepare', { heard: '他想卖书。', sentence_id: 's1', only: 'voice' })).json).toEqual({ voice: VOICE, english: null });
    expect((await me('POST', '/me/misheard/prepare', { heard: '他想卖书。', sentence_id: 's1', only: 'english' })).json.voice).toBeNull();
    expect((await other('POST', '/me/misheard/prepare', { heard: '他想卖书。', sentence_id: 's1' })).json.voice).toBeNull();
    expect((await me('POST', '/me/misheard/prepare', { heard: '好'.repeat(81) })).status).toBe(400);
    expect(costGroupFor('POST', '/api/me/misheard/prepare')).toBe('ai');
    expect(costGroupFor('POST', '/api/me/misheard')).toBeNull();
  });

  it('makes a new recording in one of the sentence voices, avoiding the ones named while there is another', async () => {
    const pool = ['Chinese (Mandarin)_Radio_Host', 'Chinese (Mandarin)_Gentleman', 'Chinese (Mandarin)_Kind-hearted_Antie'];
    await db.prepare('INSERT OR REPLACE INTO tts_settings (id, settings) VALUES (1, ?)').bind(JSON.stringify({ voice_pool: pool.map((id) => ({ id, speed_factor: 1 })) })).run();
    clearTtsConfigCache();
    const voices = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const r = await me('POST', '/me/misheard/take', { text: '他想卖书。', avoid: [pool[1]] });
      expect(r.status).toBe(200);
      expect(r.json.audio_base64.length).toBeGreaterThan(20);
      voices.add(r.json.voice);
    }
    expect([...voices].sort()).toEqual([pool[2], pool[0]].sort());
    expect((await me('POST', '/me/misheard/take', { text: '他想卖书。', avoid: pool })).status).toBe(200);
    expect((await me('POST', '/me/misheard/take', { text: ' ' })).status).toBe(400);
    expect(costGroupFor('POST', '/api/me/misheard/take')).toBe('tts');
    clearTtsConfigCache();
  });

  it('goes with the account', () => {
    expect(DELETE_STEPS.map((s) => s.label)).toEqual(expect.arrayContaining(['misheard_pairs', 'misheard_answers']));
  });
});
