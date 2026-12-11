/**
 * The voice pool (docs/AUDIO.md "Voice pool"): new stored SENTENCE clips pick a MiniMax voice from
 * the admin's pool; word clips keep the house voice. The critical rule: putting voices in the pool
 * must NOT make any existing clip stale (100k+ clips) — a MiniMax clip in ANY pool voice on the
 * current model is current.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { backfillCounts, selectBackfill } from '../tts/backfill';
import { backfillFinds, clipIsCurrent, ensureClip, poolVoiceFor, type TtsFn } from '../tts/clips';
import { clipSignature, settingsHash, TTS_MODEL, ttsSettings } from '../tts/settings';
import { buildStoredClipPolicy, clearTtsConfigCache, saveTtsConfig, storedClipHash, voicePoolSpecs, type StoredClipPolicy } from '../tts/config';
import { cloneTtsConfig, HOUSE_MINIMAX_VOICE, type TtsConfig } from '@shared/tts';
import type { TTSOptions } from '../audio';
import { listMiniMaxSystemVoices } from '../tts/providers';
import type { Env } from '../../types';

const M = 'Chinese (Mandarin)_';
const SETTINGS = ttsSettings();
const NOW = Date.parse('2026-12-10T12:00:00Z');
const ALL = { minimax: true, azure: true, google: true };

function exec(db: SqliteD1, sql: string, ...params: unknown[]) {
  const stmt = db.raw.prepare(sql);
  stmt.run(params as never);
  stmt.free();
}

function config(pool: Array<string | { id: string; speed_factor: number }> = [HOUSE_MINIMAX_VOICE], o: Partial<TtsConfig> = {}): TtsConfig {
  return {
    ...cloneTtsConfig(),
    stored_order: ['minimax', 'azure'],
    upgrade_backup_clips: false,
    ...o,
    voice_pool: pool.map((v) => (typeof v === 'string' ? { id: v, speed_factor: 1 } : v)),
  } as TtsConfig;
}

const policyOf = (c: TtsConfig): StoredClipPolicy => buildStoredClipPolicy(c, ALL, {});
const HOUSE_ONLY = policyOf(config());
const BIG_POOL = policyOf(config([HOUSE_MINIMAX_VOICE, `${M}Kind-hearted_Antie`, `${M}Gentleman`, `${M}Warm-HeartedAunt`, { id: `${M}Sincere_Adult`, speed_factor: 0.9 }]));

function seed(db: SqliteD1) {
  exec(db, "INSERT INTO users (id, email, name, role, last_opened_at) VALUES ('jerome', 'jerome@example.com', 'J', 'student', ?)", new Date(NOW - 3600_000).toISOString());
  exec(db, "INSERT INTO decks (id, user_id, name) VALUES ('d', 'jerome', 'Mine')");
}

function note(db: SqliteD1, id: string, hanzi: string, hash: string | null, clue?: { text: string; hash: string | null }) {
  exec(
    db,
    `INSERT INTO notes (id, deck_id, hanzi, pinyin, english, audio_url, audio_provider, audio_settings, sentence_clue, sentence_clue_audio_url, sentence_clue_audio_provider, sentence_clue_audio_settings)
     VALUES (?, 'd', ?, 'p', 'e', ?, 'minimax', ?, ?, ?, ?, ?)`,
    id, hanzi, `generated/${id}.mp3`, hash ? clipSignature({ hash }, hanzi) : null,
    clue?.text ?? null, clue && clue.hash ? `generated/${id}-sentence.mp3` : null, clue && clue.hash ? 'minimax' : null,
    clue && clue.hash ? clipSignature({ hash: clue.hash }, clue.text) : null,
  );
}

function sentence(db: SqliteD1, id: string, noteId: string, hanzi: string, hash: string | null) {
  exec(
    db,
    `INSERT INTO note_sentences (id, note_id, position, hanzi, pinyin, translation, audio_url, audio_provider, audio_settings, is_card)
     VALUES (?, ?, 0, ?, 'p', 'e', ?, ?, ?, 0)`,
    id, noteId, hanzi, hash ? `generated/${id}.mp3` : null, hash ? 'minimax' : null, hash ? clipSignature({ hash }, hanzi) : null,
  );
}

describe('the pool in the stored-clip policy', () => {
  it('the house voice hash is unchanged and first; pool voices add their own hashes', () => {
    expect(HOUSE_ONLY.hashes.minimax).toBe(SETTINGS.hash);
    // + the clips made at the older card speed (0.6; docs/AUDIO.md "Card speed") stay current.
    const house06 = settingsHash(TTS_MODEL, HOUSE_MINIMAX_VOICE, 0.6);
    expect(HOUSE_ONLY.acceptableHashes).toEqual([SETTINGS.hash, house06, HOUSE_ONLY.hashes.azure, storedClipHash('azure', config(), {}, 0.6)]);
    expect(BIG_POOL.hashes.minimax).toBe(SETTINGS.hash);
    expect(BIG_POOL.pool.map((v) => v.id)).toEqual([HOUSE_MINIMAX_VOICE, `${M}Kind-hearted_Antie`, `${M}Gentleman`, `${M}Warm-HeartedAunt`, `${M}Sincere_Adult`]);
    expect(BIG_POOL.pool[0].hash).toBe(SETTINGS.hash);
    expect(BIG_POOL.acceptableHashes).toContain(settingsHash(TTS_MODEL, `${M}Kind-hearted_Antie`, SETTINGS.speed));
    // A speed factor goes into the voice's speed (and so its hash).
    expect(BIG_POOL.pool[4]).toMatchObject({ speed: 0.72, hash: settingsHash(TTS_MODEL, `${M}Sincere_Adult`, 0.72) });
    // Every pool voice at the older card speed too (0.6 × its factor).
    expect(BIG_POOL.acceptableHashes).toContain(settingsHash(TTS_MODEL, `${M}Sincere_Adult`, 0.54));
    expect(BIG_POOL.acceptableHashes).toContain(settingsHash(TTS_MODEL, `${M}Kind-hearted_Antie`, 0.6));
    expect(BIG_POOL.acceptableHashes).toHaveLength(12);
  });

  it('voicePoolSpecs follows TTS_SPEED_OVERRIDE like the house voice', () => {
    expect(voicePoolSpecs(config([HOUSE_MINIMAX_VOICE]), { TTS_SPEED_OVERRIDE: '0.7' })[0]).toMatchObject({ speed: 0.7, hash: settingsHash(TTS_MODEL, HOUSE_MINIMAX_VOICE, 0.7) });
  });
});

describe('adding voices to the pool makes NO clip stale', () => {
  let db: SqliteD1;

  beforeEach(async () => {
    db = await createSqliteD1();
    seed(db);
    // Every clip as production has them today: the house voice on the current model.
    for (let i = 0; i < 6; i++) {
      note(db, `n${i}`, `词${i}`, SETTINGS.hash, { text: `这是第${i}个句子。`, hash: SETTINGS.hash });
      sentence(db, `s${i}`, `n${i}`, `我们第${i}次见面。`, SETTINGS.hash);
    }
  });

  it('every house-voice clip stays current, is never picked, and the backlog stays 0', async () => {
    for (const p of [HOUSE_ONLY, BIG_POOL]) {
      const row = { url: 'generated/n0.mp3', provider: 'minimax', signature: clipSignature({ hash: SETTINGS.hash }, '这是第0个句子。') };
      expect(clipIsCurrent(p, row, '这是第0个句子。')).toBe(true);
      expect(backfillFinds(row, p)).toBe(false);
      const items = await selectBackfill(db, { now: NOW, limit: 100, userIds: ['jerome'], acceptableHashes: p.acceptableHashes, keptStored: p.keptStored });
      expect(items).toEqual([]);
      const counts = await backfillCounts(db, { now: NOW, settingsHash: SETTINGS.hash, acceptableHashes: p.acceptableHashes, keptStored: p.keptStored });
      expect(counts.backlog).toBe(0);
      expect(counts.kinds.sentence).toMatchObject({ total: 6, current: 6, old_voice: 0 });
      expect(counts.kinds.clue).toMatchObject({ total: 6, current: 6, old_voice: 0 });
    }
  });

  it('a clip in any pool voice is current; once its voice leaves the pool it is old_voice', async () => {
    const anchor = settingsHash(TTS_MODEL, `${M}Kind-hearted_Antie`, SETTINGS.speed);
    sentence(db, 's-anchor', 'n0', '今天天气很好。', anchor);
    expect((await backfillCounts(db, { now: NOW, settingsHash: SETTINGS.hash, acceptableHashes: BIG_POOL.acceptableHashes, keptStored: BIG_POOL.keptStored })).backlog).toBe(0);
    expect(clipIsCurrent(BIG_POOL, { provider: 'minimax', signature: clipSignature({ hash: anchor }, '今天天气很好。') }, '今天天气很好。')).toBe(true);
    const counts = await backfillCounts(db, { now: NOW, settingsHash: SETTINGS.hash, acceptableHashes: HOUSE_ONLY.acceptableHashes, keptStored: HOUSE_ONLY.keptStored });
    expect(counts.kinds.sentence.old_voice).toBe(1);
  });

  it('a voice outside the pool (or another model) is still not current', () => {
    const other = settingsHash(TTS_MODEL, `${M}Gentle_Youth`, SETTINGS.speed);
    const oldModel = settingsHash('speech-02-hd', HOUSE_MINIMAX_VOICE, SETTINGS.speed);
    for (const h of [other, oldModel]) expect(clipIsCurrent(BIG_POOL, { provider: 'minimax', signature: clipSignature({ hash: h }, '你好') }, '你好')).toBe(false);
  });
});

describe('which voice a new clip is made in', () => {
  it('words: always the house voice; sentences: a pool voice, the same every time for the same text', () => {
    expect(poolVoiceFor('word', '你好', BIG_POOL)).toBeNull();
    expect(poolVoiceFor('sentence', '我们明天见。', HOUSE_ONLY)).toBeNull();
    const a = poolVoiceFor('sentence', '我们明天见。', BIG_POOL)!;
    expect(poolVoiceFor('clue', '我们明天见。', BIG_POOL)).toEqual(a);
    expect(BIG_POOL.pool.some((v) => v.id === a.voice && v.hash === a.hash && v.speed === a.speed)).toBe(true);
    expect(poolVoiceFor('sentence', '我们明天见。', BIG_POOL, a.voice)!.voice).not.toBe(a.voice);
  });
});

describe('ensureClip with a pool', () => {
  let db: SqliteD1;
  let env: Env;
  let calls: Array<{ text: string; options: TTSOptions }>;
  const bucket = new Set<string>();
  const tts: TtsFn = async (_e, text, keyId, options) => {
    calls.push({ text, options });
    const key = `generated/${keyId}_${calls.length}.mp3`;
    bucket.add(key);
    const voice = options.poolVoice?.voice ?? SETTINGS.voice;
    const speed = options.poolVoice?.speed ?? SETTINGS.speed;
    return { ok: true, result: { audioKey: key, provider: 'minimax', model: TTS_MODEL, voice, speed, settingsHash: options.poolVoice?.hash ?? SETTINGS.hash } };
  };

  beforeEach(async () => {
    db = await createSqliteD1();
    seed(db);
    calls = [];
    bucket.clear();
    env = {
      DB: db,
      MINIMAX_API_KEY: 'k',
      TTS_QUEUE: { send: async () => {} },
      AUDIO_BUCKET: { head: async (k: string) => (bucket.has(k) ? { key: k } : null), delete: async (k: string) => void bucket.delete(k), put: async () => {} },
    } as unknown as Env;
    clearTtsConfigCache();
    await saveTtsConfig(db, config([HOUSE_MINIMAX_VOICE, `${M}Kind-hearted_Antie`, `${M}Gentleman`, `${M}Warm-HeartedAunt`]), null);
    note(db, 'n', '见面', null, { text: '我们明天见面吧。', hash: null });
    sentence(db, 's', 'n', '他每天早上跑步。', null);
  });

  it('a missing sentence clip is made in its pool voice, then counts as current; a word in the house voice', async () => {
    expect(await ensureClip(env, { kind: 'sentence', id: 's' }, { priority: 'batch', tts })).toEqual({ status: 'generated' });
    expect(await ensureClip(env, { kind: 'clue', id: 'n' }, { priority: 'batch', tts })).toEqual({ status: 'generated' });
    exec(db, "UPDATE notes SET audio_url = NULL, audio_settings = NULL WHERE id = 'n'");
    expect(await ensureClip(env, { kind: 'word', id: 'n' }, { priority: 'batch', tts })).toEqual({ status: 'generated' });
    const policy = buildStoredClipPolicy(config([HOUSE_MINIMAX_VOICE, `${M}Kind-hearted_Antie`, `${M}Gentleman`, `${M}Warm-HeartedAunt`]), { minimax: true, azure: false, google: false }, {});
    expect(calls[0].options.poolVoice).toEqual(poolVoiceFor('sentence', '他每天早上跑步。', policy));
    expect(calls[1].options.poolVoice).toEqual(poolVoiceFor('clue', '我们明天见面吧。', policy));
    expect(calls[2].options.poolVoice).toBeUndefined();
    const row = db.raw.exec("SELECT audio_voice, audio_settings FROM note_sentences WHERE id = 's'")[0].values[0];
    expect(row[0]).toBe(calls[0].options.poolVoice!.voice);
    // Made → current: a second ask makes nothing.
    expect(await ensureClip(env, { kind: 'sentence', id: 's' }, { priority: 'batch', tts })).toEqual({ status: 'current' });
    expect(calls).toHaveLength(3);
  });

  it('a forced remake with avoidVoice switches to another pool voice', async () => {
    await ensureClip(env, { kind: 'sentence', id: 's' }, { priority: 'batch', tts });
    const first = calls[0].options.poolVoice!.voice;
    await ensureClip(env, { kind: 'sentence', id: 's' }, { priority: 'interactive', tts, force: true, avoidVoice: first });
    expect(calls[1].options.poolVoice!.voice).not.toBe(first);
  });
});

describe("MiniMax's voice list (Get Voice API)", () => {
  it('asks for system voices with the key in the header only, and reads the answer', async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({
        system_voice: [
          { voice_id: `${M}News_Anchor`, voice_name: 'News Anchor', description: ['Professional female anchor'] },
          { voice_id: 'Cantonese_GentleLady', voice_name: 'Gentle Lady', description: 'Cantonese' },
          { voice_name: 'no id' },
        ],
        base_resp: { status_code: 0, status_msg: 'success' },
      }), { status: 200 });
    }) as unknown as typeof fetch;
    const out = await listMiniMaxSystemVoices({ MINIMAX_API_KEY: 'secret-key' } as Env, fetcher);
    expect(out).toEqual({ ok: true, voices: [
      { voice_id: `${M}News_Anchor`, voice_name: 'News Anchor', description: ['Professional female anchor'] },
      { voice_id: 'Cantonese_GentleLady', voice_name: 'Gentle Lady', description: ['Cantonese'] },
    ] });
    expect(seen[0].url).toBe('https://api.minimax.io/v1/get_voice');
    expect(JSON.parse(String(seen[0].init.body))).toEqual({ voice_type: 'system' });
    expect((seen[0].init.headers as Record<string, string>).Authorization).toBe('Bearer secret-key');
  });

  it('errors never carry the key', async () => {
    const bad = (async () => new Response('nope', { status: 401 })) as unknown as typeof fetch;
    expect(await listMiniMaxSystemVoices({ MINIMAX_API_KEY: 'secret-key' } as Env, bad)).toEqual({ ok: false, error: 'http 401' });
    expect(await listMiniMaxSystemVoices({} as Env, bad)).toEqual({ ok: false, error: 'not configured' });
  });
});
