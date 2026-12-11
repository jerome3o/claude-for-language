/**
 * 🔁 New audio on one example sentence (docs/AUDIO.md "New audio on one sentence"):
 * POST /api/sentences/:id/regenerate-audio through the REAL worker on SQLite, and `remakeSentenceClip`
 * (services/tts/remake.ts) on its own — the owner only; a fresh key swapped in through `ensureClip`, the old
 * clip deleted, the row's updated_at bumped (devices sync it); the card's own sentence (`<note>-card`) goes
 * through its note's clue clip; a busy provider leaves the clip as it was. The cost group and the hourly
 * cap are in cost-guard.test.ts.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { createSession } from '../auth';
import worker from '../../index';
import { remakeSentenceClip } from '../tts/remake';
import { clearTtsConfigCache, saveTtsConfig } from '../tts/config';
import { cloneTtsConfig, HOUSE_MINIMAX_VOICE, type TtsConfig } from '@shared/tts';
import { pickPoolVoice } from '@shared/tts/voicePool';
import type { TtsFn } from '../tts/clips';
import type { Env } from '../../types';

let db: SqliteD1;
let bucket: Map<string, Uint8Array>;
let owner: string;
let stranger: string;

const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;

function fakeBucket() {
  return {
    put: async (key: string, data: ArrayBuffer) => void bucket.set(key, new Uint8Array(data)),
    head: async (key: string) => (bucket.has(key) ? { key } : null),
    get: async (key: string) => (bucket.has(key) ? { body: bucket.get(key), arrayBuffer: async () => bucket.get(key)!.buffer } : null),
    delete: async (keys: string | string[]) => {
      for (const k of Array.isArray(keys) ? keys : [keys]) bucket.delete(k);
    },
  };
}

function env(extra: Partial<Env> = {}): Env {
  return { DB: db, E2E_TEST_MODE: 'true', MINIMAX_API_KEY: 'mm', AUDIO_BUCKET: fakeBucket(), ...extra } as unknown as Env;
}

async function call(path: string, token: string): Promise<Response> {
  const req = new Request(`http://localhost${path}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  return worker.fetch(req, env(), ctx);
}

const row = (id: string) => {
  const stmt = db.raw.prepare('SELECT audio_url, audio_provider, updated_at FROM note_sentences WHERE id = ?');
  stmt.bind([id]);
  const out = stmt.step() ? (stmt.getAsObject() as { audio_url: string | null; audio_provider: string | null; updated_at: string }) : null;
  stmt.free();
  return out;
};

beforeEach(async () => {
  clearTtsConfigCache();
  db = await createSqliteD1();
  bucket = new Map([['generated/old-s1.mp3', new Uint8Array([1])], ['generated/n1-sentence_old.mp3', new Uint8Array([2])]]);
  db.raw.run("INSERT INTO users (id, email, google_id, name, role) VALUES ('u1', 'learner@example.com', 'g-1', 'Learner', 'student')");
  db.raw.run("INSERT INTO users (id, email, google_id, name, role) VALUES ('u2', 'other@example.com', 'g-2', 'Other', 'student')");
  db.raw.run("INSERT INTO decks (id, user_id, name) VALUES ('d1', 'u1', 'Mine')");
  db.raw.run(`INSERT INTO notes (id, deck_id, hanzi, pinyin, english, sentence_clue, sentence_clue_audio_url, sentence_clue_audio_provider)
              VALUES ('n1', 'd1', '只好', 'zhǐhǎo', 'to have no choice but to', '地铁停了，我只好打车回家。', 'generated/n1-sentence_old.mp3', 'azure')`);
  db.raw.run(`INSERT INTO note_sentences (id, note_id, position, hanzi, pinyin, translation, audio_url, audio_provider, is_card, updated_at)
              VALUES ('s1', 'n1', 0, '没有咖啡了，他只好喝茶。', 'Méiyǒu kāfēi le, tā zhǐhǎo hē chá.', 'There was no coffee left, so he had to drink tea.',
                      'generated/old-s1.mp3', 'azure', 0, '2026-12-01T00:00:00.000Z')`);
  db.raw.run(`INSERT INTO note_sentences (id, note_id, position, hanzi, audio_url, audio_provider, is_card, updated_at)
              VALUES ('n1-card', 'n1', -1, '地铁停了，我只好打车回家。', 'generated/n1-sentence_old.mp3', 'azure', 1, '2026-12-01T00:00:00.000Z')`);
  owner = (await createSession(db, 'u1')).id;
  stranger = (await createSession(db, 'u2')).id;
});

describe('POST /api/sentences/:id/regenerate-audio', () => {
  it('the owner gets a new clip at once: a fresh key on the row, the old clip deleted, updated_at bumped', async () => {
    const res = await call('/api/sentences/s1/regenerate-audio', owner);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; audio_url: string };
    expect(body.status).toBe('ready');
    expect(body.audio_url).toMatch(/^generated\/s1-sentence_[0-9a-f]+-r80\.mp3$/);
    const after = row('s1')!;
    expect(after.audio_url).toBe(body.audio_url);
    expect(after.audio_provider).toBe('minimax');
    expect(after.updated_at > '2026-12-01T00:00:00.000Z').toBe(true);
    expect(bucket.has(body.audio_url)).toBe(true);
    expect(bucket.has('generated/old-s1.mp3')).toBe(false);
  });

  it('someone who is not the owner gets 404 and nothing changes', async () => {
    const res = await call('/api/sentences/s1/regenerate-audio', stranger);
    expect(res.status).toBe(404);
    expect(row('s1')!.audio_url).toBe('generated/old-s1.mp3');
    expect(bucket.has('generated/old-s1.mp3')).toBe(true);
    expect((await call('/api/sentences/nope/regenerate-audio', owner)).status).toBe(404);
  });

  it("the card's own sentence row remakes its note's clue clip; row and note stay the same clip", async () => {
    const res = await call('/api/sentences/n1-card/regenerate-audio', owner);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { audio_url: string };
    expect(body.audio_url).toMatch(/^generated\/n1-sentence_/);
    expect(row('n1-card')!.audio_url).toBe(body.audio_url);
    const stmt = db.raw.prepare("SELECT sentence_clue_audio_url FROM notes WHERE id = 'n1'");
    stmt.step();
    expect(stmt.getAsObject().sentence_clue_audio_url).toBe(body.audio_url);
    stmt.free();
    expect(bucket.has('generated/n1-sentence_old.mp3')).toBe(false);
  });
});

describe('remakeSentenceClip', () => {
  it('a busy provider: "busy" with a wait, the old clip kept', async () => {
    const busy: TtsFn = async () => ({ ok: false, permanent: false, rateLimited: true, reason: 'base_resp 1002', retryAfterMs: 15_000 });
    const out = await remakeSentenceClip(env({ E2E_TEST_MODE: undefined }), 's1', { tts: busy });
    expect(out).toEqual({ status: 'busy', retry_after_ms: 15_000 });
    expect(row('s1')!.audio_url).toBe('generated/old-s1.mp3');
    expect(bucket.has('generated/old-s1.mp3')).toBe(true);
  });

  it('a refused text: "failed", the old clip kept', async () => {
    const refused: TtsFn = async () => ({ ok: false, permanent: true, rateLimited: false, reason: 'base_resp 2013' });
    const out = await remakeSentenceClip(env({ E2E_TEST_MODE: undefined }), 's1', { tts: refused });
    expect(out).toMatchObject({ status: 'failed' });
    expect(row('s1')!.audio_url).toBe('generated/old-s1.mp3');
  });

  it('asks the maker at interactive priority, staying on the first provider when it is busy', async () => {
    const seen: unknown[] = [];
    const maker: TtsFn = async (e, _text, _key, options) => {
      seen.push(options);
      await e.AUDIO_BUCKET.put('generated/s1-sentence_new.mp3', new Uint8Array([9]).buffer);
      return { ok: true, result: { audioKey: 'generated/s1-sentence_new.mp3', provider: 'minimax', model: 'm', voice: 'v', speed: 0.6, settingsHash: null } };
    };
    const out = await remakeSentenceClip(env({ E2E_TEST_MODE: undefined }), 's1', { tts: maker });
    expect(out).toMatchObject({ status: 'ready', audio_url: 'generated/s1-sentence_new.mp3' });
    expect(seen).toEqual([expect.objectContaining({ priority: 'interactive', maxWaitMs: 8_000, stayOnBusy: true })]);
  });
});

describe('with a voice pool (docs/AUDIO.md "Voice pool")', () => {
  const M = 'Chinese (Mandarin)_';
  const POOL = [HOUSE_MINIMAX_VOICE, `${M}Kind-hearted_Antie`, `${M}Gentleman`];
  const usePool = async () => {
    await saveTtsConfig(db as unknown as D1Database, { ...cloneTtsConfig(), voice_pool: POOL.map((id) => ({ id, speed_factor: 1 })) } as TtsConfig, null);
    clearTtsConfigCache();
  };
  const voiceOf = (id: string) => {
    const stmt = db.raw.prepare('SELECT audio_voice FROM note_sentences WHERE id = ?');
    stmt.bind([id]);
    stmt.step();
    const v = stmt.getAsObject().audio_voice as string | null;
    stmt.free();
    return v;
  };
  const me = async (token: string) =>
    (await (await worker.fetch(new Request('http://localhost/api/auth/me', { headers: { Authorization: `Bearer ${token}` } }), env(), ctx)).json()) as { sentence_voice_pool?: number };

  it('/api/auth/me says how many voices (1 = the house voice only): the menu then says "· another voice"', async () => {
    expect((await me(owner)).sentence_voice_pool).toBe(1);
    await usePool();
    expect((await me(owner)).sentence_voice_pool).toBe(3);
  });

  it('the route remakes the clip in ANOTHER pool voice than the one he heard (avoidVoice), every time', async () => {
    await usePool();
    // The voice the sentence was spoken in: the pool's own pick for this text.
    const heard = pickPoolVoice(POOL.map((id) => ({ id })), '没有咖啡了，他只好喝茶。')!.id;
    db.raw.run(`UPDATE note_sentences SET audio_voice = '${heard}' WHERE id = 's1'`);
    expect((await call('/api/sentences/s1/regenerate-audio', owner)).status).toBe(200);
    const first = voiceOf('s1');
    expect(POOL).toContain(first);
    expect(first).not.toBe(heard);
    // Asked again: away from the voice it has now.
    expect((await call('/api/sentences/s1/regenerate-audio', owner)).status).toBe(200);
    expect(voiceOf('s1')).not.toBe(first);
  });
});
