/**
 * Backup clips are kept (docs/AUDIO.md "Backup clips are kept"): a backup provider's clip is
 * current WHATEVER settings it was made with, unless the upgrade is on with no window. A
 * backup's voice / speed change (Azure 0.75 → 0.5 → 0.75, Dec 2026) must never make the
 * pump remake its clips with the first provider. The first provider's own settings change
 * still remakes its clips; the upgrade window still remakes the backup clips due soon.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { backfillCounts, selectBackfill, upgradeWindowFor } from '../tts/backfill';
import { backfillFinds, clipIsCurrent, ensureClip, type TtsFn } from '../tts/clips';
import { clipSignature, settingsHash, TTS_MODEL, ttsSettings } from '../tts/settings';
import { buildStoredClipPolicy, clearTtsConfigCache, saveTtsConfig, type StoredClipPolicy } from '../tts/config';
import { runPumpTick } from '../tts/queue';
import { cloneTtsConfig, type TtsConfig } from '@shared/tts';
import type { Env } from '../../types';

const SETTINGS = ttsSettings();
const NOW = Date.parse('2026-12-03T12:00:00Z');
const DAY = 86_400_000;
const ALL = { minimax: true, azure: true, google: true };

function exec(db: SqliteD1, sql: string, ...params: unknown[]) {
  const stmt = db.raw.prepare(sql);
  stmt.run(params as never);
  stmt.free();
}

/** Production today: MiniMax first, Azure backup, upgrade OFF, no window. */
function config(o: Partial<TtsConfig> = {}, azureSpeed = 0.75): TtsConfig {
  const c = { ...cloneTtsConfig(), stored_order: ['minimax', 'azure'], upgrade_backup_clips: false, upgrade_backup_window_days: null, ...o } as TtsConfig;
  c.providers.azure.speed_factor = azureSpeed;
  return c;
}

const policyOf = (c: TtsConfig): StoredClipPolicy => buildStoredClipPolicy(c, ALL, {});

const OFF = policyOf(config());
/** The Azure hash while its speed_factor was 0.5 (yesterday). */
const STALE_AZURE = policyOf(config({}, 0.5)).hashes.azure;
/** A MiniMax clip made with another voice. */
const STALE_MINIMAX = settingsHash(TTS_MODEL, 'Chinese (Mandarin)_News_Anchor', SETTINGS.speed);

function seed(db: SqliteD1) {
  const recent = new Date(NOW - 3600_000).toISOString();
  exec(db, "INSERT INTO users (id, email, name, role, last_opened_at, time_zone, day_rollover_hour) VALUES ('jerome', 'jerome@example.com', 'J', 'student', ?, 'Europe/London', 4)", recent);
  exec(db, "INSERT INTO decks (id, user_id, name) VALUES ('d', 'jerome', 'Mine')");
}

/** A note with a word clip by `provider` carrying `hash` (null = no provenance). */
function note(db: SqliteD1, id: string, hanzi: string, provider: string, hash: string | null, o: { clue?: { provider: string; hash: string } } = {}) {
  exec(
    db,
    `INSERT INTO notes (id, deck_id, hanzi, pinyin, english, audio_url, audio_provider, audio_settings, sentence_clue, sentence_clue_audio_url, sentence_clue_audio_provider, sentence_clue_audio_settings)
     VALUES (?, 'd', ?, 'p', 'e', ?, ?, ?, ?, ?, ?, ?)`,
    id, hanzi, `generated/${id}.mp3`, provider, hash ? clipSignature({ hash }, hanzi) : null,
    o.clue ? '我们明天见。' : null, o.clue ? `generated/${id}-sentence.mp3` : null, o.clue?.provider ?? null,
    o.clue ? clipSignature({ hash: o.clue.hash }, '我们明天见。') : null,
  );
}

function sentence(db: SqliteD1, id: string, noteId: string, hanzi: string, provider: string, hash: string) {
  exec(
    db,
    `INSERT INTO note_sentences (id, note_id, position, hanzi, pinyin, translation, audio_url, audio_provider, audio_settings, is_card)
     VALUES (?, ?, 0, ?, 'p', 'e', ?, ?, ?, 0)`,
    id, noteId, hanzi, `generated/${id}.mp3`, provider, clipSignature({ hash }, hanzi),
  );
}

function card(db: SqliteD1, id: string, noteId: string, due: number) {
  exec(db, "INSERT INTO cards (id, note_id, card_type, queue, next_review_at) VALUES (?, ?, 'hanzi_to_meaning', 2, ?)", id, noteId, new Date(due).toISOString());
}

const pick = (db: SqliteD1, p: StoredClipPolicy, upgradeWindow: Awaited<ReturnType<typeof upgradeWindowFor>> = null) =>
  selectBackfill(db, { now: NOW, limit: 50, userIds: ['jerome'], acceptableHashes: p.acceptableHashes, keptStored: p.keptStored, upgradeWindow });

describe('the kept backup providers', () => {
  it('every backup is kept unless the upgrade is on with no window and the first provider answers', () => {
    expect(OFF).toMatchObject({ kept: ['azure'], keptStored: ['azure'] });
    expect(policyOf(config({ upgrade_backup_clips: true }))).toMatchObject({ kept: [], keptStored: [] });
    expect(policyOf(config({ upgrade_backup_clips: true, upgrade_backup_window_days: 5 }))).toMatchObject({ kept: ['azure'] });
    expect(buildStoredClipPolicy(config({ upgrade_backup_clips: true }), ALL, { minimax: { code: 2053 } as never })).toMatchObject({ kept: ['azure'] });
    expect(policyOf(config({ stored_order: ['minimax'] }))).toMatchObject({ kept: [] });
    // Google records 'gtts'.
    expect(policyOf(config({ stored_order: ['minimax', 'azure', 'google'] })).keptStored).toEqual(['azure', 'gtts']);
  });

  it('a backup clip with a stale backup hash is current (text unchanged); the primary keeps its own test', () => {
    const azure = { provider: 'azure', signature: clipSignature({ hash: STALE_AZURE }, '明天') };
    expect(clipIsCurrent(OFF, azure, '明天')).toBe(true);
    expect(backfillFinds({ url: 'generated/a.mp3', ...azure }, OFF)).toBe(false);
    // An edited text is still remade.
    expect(clipIsCurrent(OFF, azure, '后天')).toBe(false);
    // No provenance: never kept.
    expect(clipIsCurrent(OFF, { provider: 'azure', signature: null }, '明天')).toBe(false);
    // A MiniMax clip with another voice: not current.
    const mm = { provider: 'minimax', signature: clipSignature({ hash: STALE_MINIMAX }, '明天') };
    expect(clipIsCurrent(OFF, mm, '明天')).toBe(false);
    expect(backfillFinds({ url: 'generated/m.mp3', ...mm }, OFF)).toBe(true);
    // Upgrade on, no window: the stale Azure clip is upgraded as before.
    expect(clipIsCurrent(policyOf(config({ upgrade_backup_clips: true })), azure, '明天')).toBe(false);
  });
});

describe('the backfill with backup clips kept', () => {
  let db: SqliteD1;

  beforeEach(async () => {
    db = await createSqliteD1();
    seed(db);
    // Azure clips made under yesterday's 0.5 and today's 0.75, word + clue + sentence set.
    note(db, 'az-old', '昨天', 'azure', STALE_AZURE, { clue: { provider: 'azure', hash: STALE_AZURE } });
    sentence(db, 'az-old-s', 'az-old', '昨天下雨了。', 'azure', STALE_AZURE);
    note(db, 'az-new', '今天', 'azure', OFF.hashes.azure);
    // MiniMax clips: current, and with an old voice.
    note(db, 'mm-ok', '好', 'minimax', OFF.hashes.minimax);
    note(db, 'mm-old', '旧', 'minimax', STALE_MINIMAX);
    // An Azure clip without provenance stays old_voice.
    note(db, 'az-null', '无', 'azure', null);
  });

  it('upgrade off: no backup clip is picked or counted old_voice; the primary\'s old voice still is', async () => {
    const items = await pick(db, OFF);
    expect(items.map((i) => `${i.tier}:${i.kind}:${i.id}`).sort()).toEqual(['old_voice:word:az-null', 'old_voice:word:mm-old']);
    const counts = await backfillCounts(db, { now: NOW, settingsHash: SETTINGS.hash, acceptableHashes: OFF.acceptableHashes, keptStored: OFF.keptStored });
    expect(counts.kinds.word).toMatchObject({ total: 5, old_voice: 2, backup_kept: 2, upgrade: 0, current: 3 });
    expect(counts.kinds.clue).toMatchObject({ total: 1, old_voice: 0, backup_kept: 1, current: 1 });
    expect(counts.kinds.sentence).toMatchObject({ total: 1, old_voice: 0, backup_kept: 1, current: 1 });
    expect(counts.backlog).toBe(2);
  });

  it('upgrade on, no window: every Azure clip is old_voice (unchanged)', async () => {
    const all = policyOf(config({ upgrade_backup_clips: true }));
    const items = await pick(db, all);
    expect(items.filter((i) => i.tier === 'old_voice').map((i) => `${i.kind}:${i.id}`).sort()).toEqual(
      ['clue:az-old', 'sentence:az-old-s', 'word:az-new', 'word:az-null', 'word:az-old', 'word:mm-old'],
    );
    const counts = await backfillCounts(db, { now: NOW, settingsHash: SETTINGS.hash, acceptableHashes: all.acceptableHashes, keptStored: all.keptStored });
    expect(counts.kinds.word).toMatchObject({ old_voice: 4, backup_kept: 0 });
  });

  it('upgrade on + a window: only the backup clips in the window (any Azure settings) are upgraded; the rest are kept', async () => {
    card(db, 'c-old', 'az-old', NOW + DAY);
    card(db, 'c-new', 'az-new', NOW + 30 * DAY);
    const p = policyOf(config({ upgrade_backup_clips: true, upgrade_backup_window_days: 5 }));
    const w = await upgradeWindowFor(db, p.upgradeWindow, NOW, 'jerome@example.com');
    const items = await pick(db, p, w);
    expect(items.map((i) => `${i.tier}:${i.kind}:${i.id}`)).toEqual([
      'upgrade:word:az-old',
      'upgrade:clue:az-old',
      'upgrade:sentence:az-old-s',
      'old_voice:word:az-null',
      'old_voice:word:mm-old',
    ]);
    const counts = await backfillCounts(db, { now: NOW, settingsHash: SETTINGS.hash, acceptableHashes: p.acceptableHashes, keptStored: p.keptStored, upgradeWindow: w });
    expect(counts.kinds.word).toMatchObject({ total: 5, upgrade: 1, backup_kept: 1, old_voice: 2, current: 2 });
    expect(counts.backlog).toBe(5);
  });
});

describe('making clips with backup clips kept', () => {
  let db: SqliteD1;
  let made: string[];
  let env: Env;
  const bucket = new Set<string>();
  const tts: TtsFn = async (_e, text, keyId) => {
    made.push(text);
    const key = `generated/${keyId}_mm${made.length}.mp3`;
    bucket.add(key);
    return { ok: true, result: { audioKey: key, provider: 'minimax', model: SETTINGS.model, voice: SETTINGS.voice, speed: SETTINGS.speed } };
  };

  beforeEach(async () => {
    db = await createSqliteD1();
    seed(db);
    made = [];
    bucket.clear();
    env = {
      DB: db,
      MINIMAX_API_KEY: 'k',
      AZURE_SPEECH_KEY: 'a',
      AZURE_SPEECH_REGION: 'westeurope',
      ADMIN_EMAIL: 'jerome@example.com',
      TTS_QUEUE: { send: async () => {} },
      AUDIO_BUCKET: {
        head: async (k: string) => (bucket.has(k) ? { key: k } : null),
        delete: async (k: string) => void bucket.delete(k),
        put: async () => {},
      },
    } as unknown as Env;
    clearTtsConfigCache();
    await saveTtsConfig(db, config(), null);
  });

  it('a clip message for a stale-hash Azure clip makes nothing; an edited text is remade', async () => {
    note(db, 'az', '明天', 'azure', STALE_AZURE);
    bucket.add('generated/az.mp3');
    expect(await ensureClip(env, { kind: 'word', id: 'az' }, { priority: 'batch', tts })).toEqual({ status: 'current' });
    expect(made).toEqual([]);
    exec(db, "UPDATE notes SET hanzi = '后天' WHERE id = 'az'");
    expect(await ensureClip(env, { kind: 'word', id: 'az' }, { priority: 'batch', tts })).toEqual({ status: 'generated' });
    expect(made).toEqual(['后天']);
  });

  it('the pump leaves stale-hash Azure clips alone and remakes the MiniMax old voice', async () => {
    note(db, 'az', '明天', 'azure', STALE_AZURE);
    note(db, 'mm', '旧', 'minimax', STALE_MINIMAX);
    bucket.add('generated/az.mp3');
    bucket.add('generated/mm.mp3');
    const tick = await runPumpTick(env, { kind: 'pump', token: 't' }, tts, () => NOW);
    expect(tick).toMatchObject({ picked: 1, made: 1 });
    expect(made).toEqual(['旧']);
    expect(bucket.has('generated/az.mp3')).toBe(true);
    expect((await runPumpTick(env, { kind: 'pump', token: 't' }, tts, () => NOW)).next).toBe('done');
  });
});
