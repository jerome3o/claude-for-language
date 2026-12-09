/**
 * The Spanish app's server side, beyond accounts (docs/SPANISH_APP.md): its clips are made in an
 * es-ES voice on its own queue (the E2E stand-in checked first), the Chinese app's background jobs
 * skip its notes, speech recognition is hinted Spanish, the route allowlist, the cost guard.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { runEsJob, handleEsJobsBatch, type EsJobMessage } from '../es/jobs';
import { speakSpanish } from '../es/tts';
import { selectBackfill } from '../tts/backfill';
import { zhDeckOwnerSql } from '../es/scope';
import { appRouteAllowed } from '../es/app-guard';
import { costGroupFor } from '../../middleware/cost-guard';
import { mintLiveSession } from '../live-transcription';
import { takeProviders } from '../take-transcription';
import type { Env } from '../../types';

let db: SqliteD1;

function exec(sql: string, ...params: unknown[]) {
  db.raw.run(sql, params as never);
}

function bucket() {
  const objects = new Map<string, Uint8Array>();
  return {
    objects,
    head: async (k: string) => (objects.has(k) ? { key: k } : null),
    put: async (k: string, v: ArrayBuffer) => { objects.set(k, new Uint8Array(v)); return { key: k }; },
    get: async () => null,
    delete: async (k: string) => { objects.delete(k); },
  };
}

beforeEach(async () => {
  db = await createSqliteD1();
  exec("INSERT INTO users (id, email, role) VALUES ('zh-1', 'a@example.com', 'student')");
  exec("INSERT INTO users (id, email, app, app_email, role, es_voice) VALUES ('es-1', NULL, 'es', 'a@example.com', 'student', 'es-ES-AlvaroNeural')");
  exec("INSERT INTO decks (id, user_id, name) VALUES ('dz', 'zh-1', 'Chinese'), ('de', 'es-1', 'Spanish')");
  exec("INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('nz', 'dz', '你好', 'nǐ hǎo', 'hello')");
  exec("INSERT INTO notes (id, deck_id, hanzi, pinyin, english, sentence_clue, sentence_clue_translation) VALUES ('ne', 'de', 'el piso', '', '公寓', 'Busco un piso.', '我在找公寓。')");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('es-jobs: a Spanish note\'s clips', () => {
  it('E2E stand-in first: the word and the sentence get clips in the account\'s es-ES voice, no provider call', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const b = bucket();
    const env = { DB: db, AUDIO_BUCKET: b, E2E_TEST_MODE: 'true', AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'westeurope' } as unknown as Env;
    expect(await runEsJob(env, { kind: 'note_audio', note_id: 'ne' })).toEqual({ status: 'done' });
    const row = db.rows<Record<string, string>>('SELECT audio_url, audio_provider, audio_voice, sentence_clue_audio_url, sentence_clue_audio_voice FROM notes WHERE id = ?', ['ne'])[0];
    expect(row.audio_url).toMatch(/^generated\/ne_[0-9a-f]+\.mp3$/);
    expect(row.audio_provider).toBe('azure');
    expect(row.audio_voice).toBe('es-ES-AlvaroNeural');
    expect(row.sentence_clue_audio_url).toMatch(/^generated\/ne-sentence/);
    expect(row.sentence_clue_audio_voice).toBe('es-ES-AlvaroNeural');
    expect(b.objects.size).toBe(2);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a Chinese-app note is never touched by es-jobs', async () => {
    const env = { DB: db, AUDIO_BUCKET: bucket(), E2E_TEST_MODE: 'true' } as unknown as Env;
    expect(await runEsJob(env, { kind: 'note_audio', note_id: 'nz' })).toEqual({ status: 'dropped' });
    expect(await runEsJob(env, { kind: 'note_audio', note_id: 'gone' })).toEqual({ status: 'dropped' });
    expect(db.rows('SELECT audio_url FROM notes WHERE id = ?', ['nz'])).toEqual([{ audio_url: null }]);
  });

  it('the consumer acks a done message and never throws into the batch', async () => {
    const acked: string[] = [];
    const retried: string[] = [];
    const msg = (id: string) => ({ body: { kind: 'note_audio', note_id: id } as EsJobMessage, attempts: 1, ack: () => acked.push(id), retry: () => retried.push(id) });
    const env = { DB: db, AUDIO_BUCKET: bucket(), E2E_TEST_MODE: 'true' } as unknown as Env;
    await handleEsJobsBatch({ messages: [msg('ne'), msg('nz')] } as unknown as MessageBatch<EsJobMessage>, env);
    expect(acked).toEqual(['ne', 'nz']);
    expect(retried).toEqual([]);
  });
});

describe('Spanish TTS voice selection (the real provider path)', () => {
  it('Azure is asked for the chosen es-ES voice in es-ES SSML', async () => {
    const calls: Array<{ url: string; body: string }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body) });
      return new Response(new Uint8Array([0xff, 0xf3, 0x00, 0x00]), { status: 200 });
    });
    const env = { DB: db, AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'westeurope' } as unknown as Env;
    const out = await speakSpanish(env, 'Buenos días.', 'es-ES-AlvaroNeural');
    expect(out).toMatchObject({ ok: true, voice: 'es-ES-AlvaroNeural' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('westeurope');
    expect(calls[0].body).toContain('xml:lang="es-ES"');
    expect(calls[0].body).toContain('name="es-ES-AlvaroNeural"');
    expect(calls[0].body).toContain('Buenos días.');
  });

  it('an unknown voice falls back to Elvira; no Azure key = not configured (never another provider)', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      calls.push(String(init.body));
      return new Response(new Uint8Array([1]), { status: 200 });
    });
    await speakSpanish({ DB: db, AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'r' } as unknown as Env, 'Hola', 'zh-CN-XiaoxiaoNeural');
    expect(calls[0]).toContain('name="es-ES-ElviraNeural"');
    const none = await speakSpanish({ DB: db, MINIMAX_API_KEY: 'm', GOOGLE_TTS_API_KEY: 'g' } as unknown as Env, 'Hola', 'es-ES-ElviraNeural');
    expect(none).toMatchObject({ ok: false, reason: 'not configured' });
    expect(calls).toHaveLength(1);
  });
});

describe('the Chinese app\'s jobs skip Spanish notes', () => {
  it('the stored-clip backfill (Mandarin voice) never picks an es account\'s note', async () => {
    const picked = await selectBackfill(db, { now: Date.now(), limit: 50, userIds: ['zh-1', 'es-1'], acceptableHashes: ['h'] });
    expect(picked.map((p) => p.id)).toContain('nz');
    expect(picked.map((p) => p.id)).not.toContain('ne');
  });

  it('the "owned by a Chinese-app account" clause (word tags) keeps zh notes only', () => {
    const rows = db.rows(`SELECT n.id FROM notes n JOIN decks d ON d.id = n.deck_id WHERE ${zhDeckOwnerSql('d')} ORDER BY n.id`);
    expect(rows).toEqual([{ id: 'nz' }]);
  });
});

describe('speech recognition for an es account', () => {
  it('a live session is hinted Spanish then Mandarin when asked; Mandarin + English by default', async () => {
    const f = async () => new Response(JSON.stringify({ api_key: 'temp', expires_at: '2030-01-01T00:00:00Z' }), { status: 201 });
    const es = await mintLiveSession({ SONIOX_API_KEY: 'k' }, 'u', f as unknown as typeof fetch, 'take', ['es', 'zh']);
    expect(es).toMatchObject({ provider: 'soniox', language_hints: ['es', 'zh'] });
    const zh = await mintLiveSession({ SONIOX_API_KEY: 'k' }, 'u', f as unknown as typeof fetch);
    expect(zh).toMatchObject({ language_hints: ['zh', 'en'] });
  });

  it('an uploaded Spanish take: Soniox with Spanish hints, no Mandarin-prompted Gemini fallback', () => {
    const env = { SONIOX_API_KEY: 'k', GEMINI_API_KEY: 'g' } as unknown as Env;
    expect(Object.keys(takeProviders(env, 'es')).sort()).toEqual(['soniox']);
    expect(Object.keys(takeProviders(env)).sort()).toEqual(['gemini', 'soniox']);
  });
});

describe('the route allowlist and the cost guard', () => {
  it('an es account: its API, the sync, recordings, transcription, feedback, reports, analytics — nothing else', () => {
    const ok: Array<[string, string]> = [
      ['GET', '/api/es/me'], ['POST', '/api/es/notes'], ['GET', '/api/sync/changes'], ['POST', '/api/reviews'], ['GET', '/api/reviews'],
      ['DELETE', '/api/reviews/e1'], ['GET', '/api/decks'], ['GET', '/api/decks/d1'], ['POST', '/api/me/card-holds'], ['GET', '/api/me/bumps'],
      ['POST', '/api/audio/upload'], ['POST', '/api/transcribe/live'], ['POST', '/api/feedback'], ['POST', '/api/debug/reports'],
      ['POST', '/api/debug/crash'], ['POST', '/api/me/usage-events'], ['GET', '/api/auth/me'], ['PUT', '/api/profile/day-rollover'],
    ];
    for (const [m, p] of ok) expect(appRouteAllowed('es', m, p), `${m} ${p}`).toBe(true);
    const refused: Array<[string, string]> = [
      ['GET', '/api/relationships'], ['POST', '/api/relationships'], ['POST', '/api/calls'], ['GET', '/api/conversations'],
      ['POST', '/api/me/homework'], ['POST', '/api/decks'], ['PUT', '/api/notes/n1'], ['POST', '/api/decks/d1/notes'],
      ['GET', '/api/tutor/dashboard'], ['POST', '/api/invites'], ['GET', '/api/admin/users'], ['POST', '/api/claude/threads'],
      ['GET', '/api/readers'], ['DELETE', '/api/decks/d1'], ['GET', '/api/esx'],
    ];
    for (const [m, p] of refused) expect(appRouteAllowed('es', m, p), `${m} ${p}`).toBe(false);
  });

  it('a zh account may call every route (nothing changed)', () => {
    for (const p of ['/api/relationships', '/api/es/me', '/api/anything']) expect(appRouteAllowed('zh', 'POST', p)).toBe(true);
  });

  it('a new Spanish note is a costly AI call', () => {
    expect(costGroupFor('POST', '/api/es/notes')).toBe('ai');
    expect(costGroupFor('GET', '/api/es/me')).toBeNull();
    // The voice samples make TTS the first time: rate-limited like the other TTS route.
    expect(costGroupFor('GET', '/api/es/voices/samples')).toBe('tts');
  });
});
