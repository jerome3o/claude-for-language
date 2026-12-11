/**
 * 🔁 New audio → pick a voice + a speed for one sentence (docs/AUDIO.md "Pick the voice and speed") through the REAL
 * worker on SQLite, and the card speed going 0.6 → 0.8 (docs/AUDIO.md "Card speed"):
 * - a preview is NOT the sentence's clip (the row keeps playing its old one); ↻ Try again discards the take it replaces;
 * - ✓ Use this stores that exact take (no provider call), with a picked signature the backfill never "fixes" back,
 *   and a student's copy sharing the old clip moves with it;
 * - owner only; a take is this user's and this sentence's only; an edited sentence refuses an old take;
 * - the old 0.6 clips stay current at the 0.8 card speed (nothing in the backlog), new clips are made at 0.8;
 * - "Listening speed" round-trips through PUT /api/profile/listening-speed, /api/auth/me and /api/sync/changes.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { createSession } from '../auth';
import worker from '../../index';
import { previewSentenceClip, useSentencePreview, type PreviewMaker } from '../tts/remake';
import { buildStoredClipPolicy, clearTtsConfigCache } from '../tts/config';
import { backfillCounts, selectBackfill } from '../tts/backfill';
import { backfillFinds, clipIsCurrent, ensureClip, type TtsFn } from '../tts/clips';
import { clipSignature, pickedClipHash, settingsHash, TTS_MODEL } from '../tts/settings';
import { cloneTtsConfig, DEFAULT_TTS_CONFIG, HOUSE_MINIMAX_VOICE, MINIMAX_POOL_VOICES } from '@shared/tts';
import { loadTtsConfig } from '../tts/config';
import type { Env } from '../../types';

let db: SqliteD1;
let bucket: Map<string, { data: Uint8Array; meta?: Record<string, string> }>;
let owner: string;
let stranger: string;

const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
const AUNTIE = 'Chinese (Mandarin)_Kind-hearted_Antie';
/** Removed by ear (Dec 2026): no longer a chip, but its clips keep playing. */
const NEWS_ANCHOR = 'Chinese (Mandarin)_News_Anchor';
const TEXT = '没有咖啡了，他只好喝茶。';

function fakeBucket() {
  return {
    put: async (key: string, data: ArrayBuffer, opts?: { customMetadata?: Record<string, string> }) =>
      void bucket.set(key, { data: new Uint8Array(data), meta: opts?.customMetadata }),
    head: async (key: string) => (bucket.has(key) ? { key, customMetadata: bucket.get(key)!.meta } : null),
    get: async (key: string) => (bucket.has(key) ? { body: bucket.get(key)!.data, arrayBuffer: async () => bucket.get(key)!.data.buffer } : null),
    delete: async (keys: string | string[]) => {
      for (const k of Array.isArray(keys) ? keys : [keys]) bucket.delete(k);
    },
  };
}

function env(extra: Partial<Env> = {}): Env {
  return { DB: db, E2E_TEST_MODE: 'true', MINIMAX_API_KEY: 'mm', AUDIO_BUCKET: fakeBucket(), ...extra } as unknown as Env;
}

async function req(method: string, path: string, token: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return worker.fetch(new Request(`http://localhost${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env(), ctx);
}

function one<T>(sql: string, ...params: unknown[]): T | null {
  const stmt = db.raw.prepare(sql);
  stmt.bind(params as never);
  const out = stmt.step() ? (stmt.getAsObject() as T) : null;
  stmt.free();
  return out;
}

const row = (id: string) => one<{ audio_url: string | null; audio_provider: string | null; audio_voice: string | null; audio_settings: string | null }>(
  'SELECT audio_url, audio_provider, audio_voice, audio_settings FROM note_sentences WHERE id = ?', id);

beforeEach(async () => {
  clearTtsConfigCache();
  db = await createSqliteD1();
  bucket = new Map([['generated/old-s1.mp3', { data: new Uint8Array([1]) }]]);
  db.raw.run("INSERT INTO users (id, email, google_id, name, role) VALUES ('u1', 'learner@example.com', 'g-1', 'Learner', 'student')");
  db.raw.run("INSERT INTO users (id, email, google_id, name, role) VALUES ('u2', 'other@example.com', 'g-2', 'Other', 'student')");
  db.raw.run("INSERT INTO decks (id, user_id, name) VALUES ('d1', 'u1', 'Mine')");
  db.raw.run("INSERT INTO decks (id, user_id, name) VALUES ('d2', 'u2', 'Copy')");
  db.raw.run(`INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('n1', 'd1', '只好', 'zhǐhǎo', 'to have no choice but to')`);
  db.raw.run(`INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('n2', 'd2', '只好', 'zhǐhǎo', 'to have no choice but to')`);
  db.raw.run(`INSERT INTO note_sentences (id, note_id, position, hanzi, audio_url, audio_provider, audio_voice, is_card, updated_at)
              VALUES ('s1', 'n1', 0, '${TEXT}', 'generated/old-s1.mp3', 'minimax', '${HOUSE_MINIMAX_VOICE}', 0, '2026-12-01T00:00:00.000Z')`);
  // Another account's row sharing the same clip (a copy).
  db.raw.run(`INSERT INTO note_sentences (id, note_id, position, hanzi, audio_url, audio_provider, is_card, updated_at)
              VALUES ('s2', 'n2', 0, '${TEXT}', 'generated/old-s1.mp3', 'minimax', 0, '2026-12-01T00:00:00.000Z')`);
  owner = (await createSession(db, 'u1')).id;
  stranger = (await createSession(db, 'u2')).id;
});

describe('pick the voice and speed of one sentence', () => {
  it('choices: every curated voice, the current one, the slider starting at the card speed (0.8)', async () => {
    const res = await req('GET', '/api/sentences/s1/audio-choices', owner);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { voices: Array<{ id: string }>; current_voice: string; current_speed: number; speed: number; min_speed: number; max_speed: number };
    expect(body.voices.map((v) => v.id)).toEqual(MINIMAX_POOL_VOICES.map((v) => v.id));
    expect(body).toMatchObject({ current_voice: HOUSE_MINIMAX_VOICE, current_speed: 0.6, speed: 0.8, min_speed: 0.5, max_speed: 1 });
    expect((await req('GET', '/api/sentences/s1/audio-choices', stranger)).status).toBe(404);
  });

  it('a preview is not the clip; Try again drops the take it replaces; Use this stores that exact take', async () => {
    const p1 = (await (await req('POST', '/api/sentences/s1/audio-preview', owner, { voice: AUNTIE, speed: 0.75 })).json()) as { status: string; preview_key: string };
    expect(p1).toMatchObject({ status: 'ready', voice: AUNTIE, speed: 0.75 });
    expect(p1.preview_key).toMatch(/^generated\/s1-sentence_[0-9a-f]+-r75\.mp3$/);
    expect(bucket.has(p1.preview_key)).toBe(true);
    // Not stored as the sentence's clip.
    expect(row('s1')!.audio_url).toBe('generated/old-s1.mp3');

    const p2 = (await (await req('POST', '/api/sentences/s1/audio-preview', owner, { voice: AUNTIE, speed: 0.75, discard: p1.preview_key })).json()) as { preview_key: string };
    expect(p2.preview_key).not.toBe(p1.preview_key);
    expect(bucket.has(p1.preview_key)).toBe(false);

    const used = await req('POST', '/api/sentences/s1/audio-preview/use', owner, { preview_key: p2.preview_key });
    expect(used.status).toBe(200);
    expect(await used.json()).toEqual({ status: 'ready', audio_url: p2.preview_key });
    const after = row('s1')!;
    expect(after).toMatchObject({ audio_url: p2.preview_key, audio_provider: 'minimax', audio_voice: AUNTIE });
    expect(after.audio_settings).toBe(clipSignature({ hash: pickedClipHash(TTS_MODEL, AUNTIE, 0.75) }, TEXT));
    // The copy sharing the old clip moved with it; the old object is gone.
    expect(row('s2')!.audio_url).toBe(p2.preview_key);
    expect(bucket.has('generated/old-s1.mp3')).toBe(false);
  });

  it('a picked clip stays current: never in the backlog, never remade by a clip message — until the text changes', async () => {
    const p = await previewSentenceClip(env(), 'u1', 's1', { voice: AUNTIE, speed: 0.9 });
    expect(p.status).toBe('ready');
    const key = (p as { preview_key: string }).preview_key;
    expect(await useSentencePreview(env(), 'u1', 's1', key)).toEqual({ status: 'ready', audio_url: key });
    const policy = buildStoredClipPolicy(cloneTtsConfig(), { minimax: true, azure: true, google: true }, {});
    const signature = row('s1')!.audio_settings!;
    expect(clipIsCurrent(policy, { signature, provider: 'minimax' }, TEXT)).toBe(true);
    expect(backfillFinds({ url: key, signature, provider: 'minimax' }, policy)).toBe(false);
    const picked = await selectBackfill(db as unknown as D1Database, { now: Date.now(), limit: 50, userIds: [], acceptableHashes: policy.acceptableHashes, keptStored: policy.keptStored });
    expect(picked.map((x) => x.id)).not.toContain('s1');
    const counts = await backfillCounts(db as unknown as D1Database, { now: Date.now(), settingsHash: policy.hashes.minimax, acceptableHashes: policy.acceptableHashes, keptStored: policy.keptStored });
    expect(counts.kinds.sentence.old_voice).toBe(0);
    // A plain clip message (the pump, ensure-audio): left alone.
    let made = 0;
    const maker: TtsFn = async () => {
      made++;
      return { ok: false, permanent: true, rateLimited: false, reason: 'should not be called' };
    };
    expect(await ensureClip(env({ E2E_TEST_MODE: undefined }), { kind: 'sentence', id: 's1' }, { priority: 'batch', tts: maker, policy })).toEqual({ status: 'current' });
    expect(made).toBe(0);
    // An edited text is remade.
    expect(clipIsCurrent(policy, { signature, provider: 'minimax' }, '没有茶了。')).toBe(false);
  });

  it('a take is only its maker’s, for its sentence; an edited sentence refuses an old take', async () => {
    const p = (await previewSentenceClip(env(), 'u1', 's1', { voice: AUNTIE, speed: 0.8 })) as { preview_key: string };
    // Another user (their own copy s2) cannot use it.
    expect((await req('POST', '/api/sentences/s2/audio-preview/use', stranger, { preview_key: p.preview_key })).status).toBe(404);
    expect((await req('POST', '/api/sentences/s1/audio-preview/use', stranger, { preview_key: p.preview_key })).status).toBe(404);
    // Nor discard it.
    await req('POST', '/api/sentences/s2/audio-preview/discard', stranger, { preview_key: p.preview_key });
    expect(bucket.has(p.preview_key)).toBe(true);
    db.raw.run(`UPDATE note_sentences SET hanzi = '没有茶了，他只好喝咖啡。' WHERE id = 's1'`);
    const res = await req('POST', '/api/sentences/s1/audio-preview/use', owner, { preview_key: p.preview_key });
    expect(res.status).toBe(409);
    expect(row('s1')!.audio_url).toBe('generated/old-s1.mp3');
    // Discarding his own take deletes it.
    expect(await (await req('POST', '/api/sentences/s1/audio-preview/discard', owner, { preview_key: p.preview_key })).json()).toEqual({ discarded: true });
    expect(bucket.has(p.preview_key)).toBe(false);
  });

  it('bad choices are refused; a busy MiniMax answers 503 / busy and stores nothing', async () => {
    expect((await req('POST', '/api/sentences/s1/audio-preview', owner, { voice: 'Cantonese_X', speed: 0.8 })).status).toBe(400);
    expect((await req('POST', '/api/sentences/s1/audio-preview', owner, { voice: AUNTIE, speed: 1.4 })).status).toBe(400);
    const busy: PreviewMaker = async () => ({ ok: false, rateLimited: true, retryAfterMs: 12_000, reason: 'limiter' });
    const before = bucket.size;
    expect(await previewSentenceClip(env(), 'u1', 's1', { voice: AUNTIE, speed: 0.8 }, { make: busy })).toEqual({ status: 'busy', retry_after_ms: 12_000 });
    expect(bucket.size).toBe(before);
  });

  it("the card's own sentence picks its note's clue clip", async () => {
    db.raw.run(`UPDATE notes SET sentence_clue = '地铁停了，我只好打车回家。', sentence_clue_audio_url = 'generated/n1-sentence_old.mp3' WHERE id = 'n1'`);
    db.raw.run(`INSERT INTO note_sentences (id, note_id, position, hanzi, audio_url, is_card, updated_at)
                VALUES ('n1-card', 'n1', -1, '地铁停了，我只好打车回家。', 'generated/n1-sentence_old.mp3', 1, '2026-12-01T00:00:00.000Z')`);
    bucket.set('generated/n1-sentence_old.mp3', { data: new Uint8Array([2]) });
    const p = (await previewSentenceClip(env(), 'u1', 'n1-card', { voice: AUNTIE, speed: 0.7 })) as { preview_key: string };
    expect(p.preview_key).toMatch(/^generated\/n1-sentence_[0-9a-f]+-r70\.mp3$/);
    expect(await useSentencePreview(env(), 'u1', 'n1-card', p.preview_key)).toEqual({ status: 'ready', audio_url: p.preview_key });
    expect(one<{ u: string }>("SELECT sentence_clue_audio_url AS u FROM notes WHERE id = 'n1'")!.u).toBe(p.preview_key);
    expect(row('n1-card')!.audio_url).toBe(p.preview_key);
  });
});

describe('voices removed by ear (News Anchor, Mature Woman — Dec 2026)', () => {
  it('are no chip and refused as a preview; a sentence whose clip is in one shows no voice as "now"', async () => {
    const choices = (await (await req('GET', '/api/sentences/s1/audio-choices', owner)).json()) as { voices: Array<{ id: string }> };
    for (const id of [NEWS_ANCHOR, 'Chinese (Mandarin)_Mature_Woman']) {
      expect(choices.voices.map((v) => v.id)).not.toContain(id);
      expect((await req('POST', '/api/sentences/s1/audio-preview', owner, { voice: id, speed: 0.8 })).status).toBe(400);
    }
    db.raw.run(`UPDATE note_sentences SET audio_voice = '${NEWS_ANCHOR}' WHERE id = 's1'`);
    const body = (await (await req('GET', '/api/sentences/s1/audio-choices', owner)).json()) as { current_voice: string | null };
    expect(body.current_voice).toBeNull();
  });

  it('a clip he picked in one keeps playing: still current, never remade', async () => {
    const signature = clipSignature({ hash: pickedClipHash(TTS_MODEL, NEWS_ANCHOR, 0.75) }, TEXT);
    db.raw.run(`UPDATE note_sentences SET audio_voice = '${NEWS_ANCHOR}', audio_settings = '${signature}' WHERE id = 's1'`);
    const policy = buildStoredClipPolicy(cloneTtsConfig(), { minimax: true, azure: true, google: true }, {});
    expect(clipIsCurrent(policy, { signature, provider: 'minimax' }, TEXT)).toBe(true);
    expect(backfillFinds({ url: 'generated/old-s1.mp3', signature, provider: 'minimax' }, policy)).toBe(false);
    expect(row('s1')!.audio_url).toBe('generated/old-s1.mp3');
  });

  it("the stored settings still naming News Anchor as MiniMax's female voice read as the new default; no clip turns stale", async () => {
    const PROD_POOL = ['Radio_Host', 'Male_Announcer', 'Gentleman', 'Sincere_Adult', 'Reliable_Executive', 'Gentle_Youth', 'Kind-hearted_Antie', 'Warm-HeartedAunt']
      .map((n) => ({ id: `Chinese (Mandarin)_${n}`, speed_factor: 1 }));
    const stored = { ...cloneTtsConfig(), voice_pool: PROD_POOL };
    stored.providers.minimax.voices.female = NEWS_ANCHOR;
    db.raw.run('INSERT INTO tts_settings (id, settings) VALUES (1, ?)', [JSON.stringify(stored)] as never);
    clearTtsConfigCache();
    const config = await loadTtsConfig(env());
    expect(config.providers.minimax.voices.female).toBe(AUNTIE);
    expect(config.voice_pool).toEqual(PROD_POOL);
    // The female role voice is in no stored clip's hash: the acceptable hashes are exactly those of the stored row.
    const configured = { minimax: true, azure: true, google: true };
    const asStored = buildStoredClipPolicy({ ...stored, providers: { ...stored.providers, minimax: { ...stored.providers.minimax, voices: { ...stored.providers.minimax.voices } } } }, configured, {});
    const asRead = buildStoredClipPolicy(config, configured, {});
    expect([...asRead.acceptableHashes].sort()).toEqual([...asStored.acceptableHashes].sort());
    expect(asRead.hashes).toEqual(asStored.hashes);
    expect(DEFAULT_TTS_CONFIG.providers.minimax.voices.female).toBe(AUNTIE);
  });

  it('/api/practice/tts still serves one (an older app, a stored Dates item); a made-up voice is refused', async () => {
    const ok = await req('POST', '/api/practice/tts', owner, { text: '你好', voice_id: NEWS_ANCHOR });
    expect(ok.status).not.toBe(400);
    const conv = await req('POST', '/api/practice/tts', owner, { text: '你好', voice_id: NEWS_ANCHOR, kind: 'conversation' });
    expect(conv.status).not.toBe(400);
    expect((await req('POST', '/api/practice/tts', owner, { text: '你好', voice_id: 'Chinese (Mandarin)_Made_Up' })).status).toBe(400);
  });
});

describe('the card speed (0.6 → 0.8): older clips stay current', () => {
  it('a 0.6 clip in the house voice or a pool voice is current; the backlog is unchanged; a new clip is made at 0.8', async () => {
    const policy = buildStoredClipPolicy(
      { ...cloneTtsConfig(), voice_pool: [{ id: HOUSE_MINIMAX_VOICE, speed_factor: 1 }, { id: AUNTIE, speed_factor: 1 }] },
      { minimax: true, azure: true, google: true },
      {},
    );
    expect(policy.hashes.minimax).toBe(settingsHash(TTS_MODEL, HOUSE_MINIMAX_VOICE, 0.8));
    const old = clipSignature({ hash: settingsHash(TTS_MODEL, HOUSE_MINIMAX_VOICE, 0.6) }, TEXT);
    const oldPool = clipSignature({ hash: settingsHash(TTS_MODEL, AUNTIE, 0.6) }, TEXT);
    db.raw.run(`UPDATE note_sentences SET audio_settings = '${old}' WHERE id = 's1'`);
    db.raw.run(`UPDATE note_sentences SET audio_settings = '${oldPool}' WHERE id = 's2'`);
    expect(clipIsCurrent(policy, { signature: old, provider: 'minimax' }, TEXT)).toBe(true);
    expect(clipIsCurrent(policy, { signature: oldPool, provider: 'minimax' }, TEXT)).toBe(true);
    const counts = await backfillCounts(db as unknown as D1Database, { now: Date.now(), settingsHash: policy.hashes.minimax, acceptableHashes: policy.acceptableHashes, keptStored: policy.keptStored });
    expect(counts.kinds.sentence).toMatchObject({ missing: 0, old_voice: 0, google: 0 });
    // Another speed (neither 0.8 nor an accepted one) is still old.
    const other = clipSignature({ hash: settingsHash(TTS_MODEL, HOUSE_MINIMAX_VOICE, 0.7) }, TEXT);
    expect(clipIsCurrent(policy, { signature: other, provider: 'minimax' }, TEXT)).toBe(false);
    // Without the accepted speed the 0.6 clips would be remade (the rule is what keeps them).
    const strict = buildStoredClipPolicy({ ...cloneTtsConfig(), accepted_card_speeds: [] }, { minimax: true, azure: true, google: true }, {});
    expect(clipIsCurrent(strict, { signature: old, provider: 'minimax' }, TEXT)).toBe(false);
  });
});

describe('Listening speed (PUT /api/profile/listening-speed)', () => {
  it('stores, validates, and travels in /api/auth/me and /api/sync/changes', async () => {
    const me = async () => ((await (await req('GET', '/api/auth/me', owner)).json()) as { listening_speed: unknown }).listening_speed;
    expect(await me()).toEqual({ target: null, ramp: false, ramp_max: 0.85, ramp_from: null });
    const put = await req('PUT', '/api/profile/listening-speed', owner, { listening_speed: { target: 0.7, ramp: true, ramp_max: 0.8, ramp_from: '2026-12-11' } });
    expect(put.status).toBe(200);
    expect(await put.json()).toEqual({ listening_speed: { target: 0.7, ramp: true, ramp_max: 0.8, ramp_from: '2026-12-11' }, is_default: false });
    expect(await me()).toEqual({ target: 0.7, ramp: true, ramp_max: 0.8, ramp_from: '2026-12-11' });
    const sync = (await (await req('GET', '/api/sync/changes?since=1970-01-01T00:00:00.000Z', owner)).json()) as { listening_speed: unknown };
    expect(sync.listening_speed).toEqual({ target: 0.7, ramp: true, ramp_max: 0.8, ramp_from: '2026-12-11' });
    expect((await req('PUT', '/api/profile/listening-speed', owner, { listening_speed: { target: 'fast' } })).status).toBe(400);
    expect(await (await req('PUT', '/api/profile/listening-speed', owner, { listening_speed: null })).json()).toMatchObject({ is_default: true });
    expect(await me()).toEqual({ target: null, ramp: false, ramp_max: 0.85, ramp_from: null });
  });
});
