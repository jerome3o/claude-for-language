/**
 * The upgrade window (docs/AUDIO.md "Upgrade window") against a real SQLite with every
 * migration: with "upgrade backup clips" on and a window of N days, the backfill remakes a
 * backup provider's clips only for notes that come up within the window (cards due by the end of
 * the owner's study day + N days, ⚡ bumped, Up next, open one-off homework), soonest due first;
 * every other backup clip stays current. A student's copy that is due makes its tutor's clip
 * once and shares it; the Azure clip is replaced only once the new clip exists.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import {
  backfillCounts,
  selectBackfill,
  upgradeWindowCounts,
  upgradeWindowCutoffMs,
  upgradeWindowFor,
  upgradeWindowSpec,
} from '../tts/backfill';
import { ensureClip, type TtsFn } from '../tts/clips';
import { clipSignature, ttsSettings } from '../tts/settings';
import { buildStoredClipPolicy, clearTtsConfigCache, saveTtsConfig, storedClipHash, upgradeClipPolicy, type StoredClipPolicy } from '../tts/config';
import { handleClipMessage, runPumpTick } from '../tts/queue';
import { previewDays, previewWindow, upgradeWindowView } from '../../routes/audio-backfill';
import { cloneTtsConfig, type TtsConfig } from '@shared/tts';
import type { Env } from '../../types';

const SETTINGS = ttsSettings();
// Thursday 3 Dec 2026, 12:00 UTC (London = UTC in winter; the study day turns over at 4 am).
const NOW = Date.parse('2026-12-03T12:00:00Z');
const DAY = 86_400_000;
const ALL = { minimax: true, azure: true, google: true };

function exec(db: SqliteD1, sql: string, ...params: unknown[]) {
  const stmt = db.raw.prepare(sql);
  stmt.run(params as never);
  stmt.free();
}

function config(o: Partial<TtsConfig> = {}): TtsConfig {
  return { ...cloneTtsConfig(), stored_order: ['minimax', 'azure'], upgrade_backup_clips: true, upgrade_backup_window_days: 5, ...o };
}

function policyOf(c: TtsConfig = config()): StoredClipPolicy {
  return buildStoredClipPolicy(c, ALL, {});
}

function seed(db: SqliteD1) {
  const recent = new Date(NOW - 3600_000).toISOString();
  exec(db, "INSERT INTO users (id, email, name, role, last_opened_at, time_zone, day_rollover_hour) VALUES ('jerome', 'jerome@example.com', 'J', 'student', ?, 'Europe/London', 4)", recent);
  exec(db, "INSERT INTO users (id, email, name, role, last_opened_at) VALUES ('tutor', 'mh@example.com', 'MH', 'tutor', ?)", recent);
  exec(db, "INSERT INTO users (id, email, name, role, last_opened_at) VALUES ('idle', 'idle@example.com', 'I', 'student', '2026-01-01T00:00:00Z')");
  exec(db, "INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel', 'jerome', 'tutor', 'student', 'active')");
  exec(db, "INSERT INTO decks (id, user_id, name) VALUES ('j-own', 'jerome', 'Mine')");
  exec(db, "INSERT INTO decks (id, user_id, name) VALUES ('t-deck', 'tutor', 'Lesson 8')");
  exec(db, "INSERT INTO decks (id, user_id, name) VALUES ('j-copy', 'jerome', 'Lesson 8 (from tutor)')");
  exec(db, "INSERT INTO decks (id, user_id, name) VALUES ('j-hw', 'jerome', 'Homework words')");
  exec(db, "INSERT INTO decks (id, user_id, name) VALUES ('idle-deck', 'idle', 'Old')");
  exec(db, "INSERT INTO shared_decks (id, relationship_id, source_deck_id, target_deck_id) VALUES ('share', 'rel', 't-deck', 'j-copy')");
}

/** A note whose word clip Azure made (current Azure settings) unless `minimax`. */
function note(db: SqliteD1, policy: StoredClipPolicy, id: string, deck: string, hanzi: string, o: { minimax?: boolean; key?: string; clue?: string } = {}) {
  const hash = o.minimax ? policy.hashes.minimax : policy.hashes.azure;
  exec(
    db,
    `INSERT INTO notes (id, deck_id, hanzi, pinyin, english, audio_url, audio_provider, audio_settings, sentence_clue, sentence_clue_audio_url, sentence_clue_audio_provider, sentence_clue_audio_settings)
     VALUES (?, ?, ?, 'p', 'e', ?, ?, ?, ?, ?, ?, ?)`,
    id, deck, hanzi, o.key ?? `generated/${id}.mp3`, o.minimax ? 'minimax' : 'azure', clipSignature({ hash }, hanzi),
    o.clue ?? null, o.clue ? `generated/${id}-sentence.mp3` : null, o.clue ? 'azure' : null, o.clue ? clipSignature({ hash }, o.clue) : null,
  );
}

function card(db: SqliteD1, id: string, noteId: string, due: number | null, queue = 2) {
  exec(db, "INSERT INTO cards (id, note_id, card_type, queue, next_review_at) VALUES (?, ?, 'hanzi_to_meaning', ?, ?)", id, noteId, queue, due === null ? null : new Date(due).toISOString());
}

describe('the upgrade window policy', () => {
  it('upgrade on + a window: backup clips stay current everywhere; the window names the backups to remake', () => {
    const p = policyOf();
    expect(p.acceptable).toEqual(['minimax', 'azure']);
    // Each at the card speed and the older accepted one (0.6; docs/AUDIO.md "Card speed").
    const minimax06 = storedClipHash('minimax', config(), {}, 0.6);
    const azure06 = storedClipHash('azure', config(), {}, 0.6);
    expect(p.acceptableHashes).toEqual([p.hashes.minimax, minimax06, p.hashes.azure, azure06]);
    expect(p.upgradeWindow).toEqual({ days: 5, providers: ['azure'], hashes: [p.hashes.azure, azure06], stored: ['azure'] });
    expect(p).toMatchObject({ kept: ['azure'], keptStored: ['azure'] });
    // The upgrade tier's clips are made under the strict policy: Azure (at any accepted speed) is not current for them.
    const strict = upgradeClipPolicy(p);
    expect(strict).toMatchObject({ acceptable: ['minimax'], acceptableHashes: [p.hashes.minimax, minimax06], kept: [], keptStored: [], upgradeWindow: null });
  });

  it('no window = the old behaviour; upgrade off, a paused first provider or no backup = no window', () => {
    expect(policyOf(config({ upgrade_backup_window_days: null }))).toMatchObject({ acceptable: ['minimax'], upgradeWindow: null });
    expect(policyOf(config({ upgrade_backup_clips: false }))).toMatchObject({ acceptable: ['minimax', 'azure'], upgradeWindow: null });
    const paused = buildStoredClipPolicy(config(), ALL, { minimax: { code: 2053 } as never });
    expect(paused).toMatchObject({ primaryUnavailable: true, acceptable: ['minimax', 'azure'], upgradeWindow: null });
    expect(policyOf(config({ stored_order: ['minimax'] }))).toMatchObject({ acceptable: ['minimax'], upgradeWindow: null });
    // Without a window the strict policy is the policy itself.
    const plain = policyOf(config({ upgrade_backup_window_days: null }));
    expect(upgradeClipPolicy(plain)).toBe(plain);
  });

  it("the owner's cutoff: the end of today's study day (rollover + time zone) + N days", () => {
    // London, 4 am rollover: today's study day ends 4 Dec 04:00 UTC → + 5 days = 9 Dec 03:59:59.999.
    expect(new Date(upgradeWindowCutoffMs({ time_zone: 'Europe/London', day_rollover_hour: 4 }, NOW, 5)).toISOString()).toBe('2026-12-09T03:59:59.999Z');
    // 01:30 London is still "yesterday" (the 2nd): its day ends 3 Dec 04:00.
    const late = Date.parse('2026-12-03T01:30:00Z');
    expect(new Date(upgradeWindowCutoffMs({ time_zone: 'Europe/London', day_rollover_hour: 4 }, late, 1)).toISOString()).toBe('2026-12-04T03:59:59.999Z');
    // No zone: UTC, midnight rollover.
    expect(new Date(upgradeWindowCutoffMs({ day_rollover_hour: 0 }, NOW, 1)).toISOString()).toBe('2026-12-04T23:59:59.999Z');
  });
});

describe('selecting backup clips within the window', () => {
  let db: SqliteD1;
  const policy = policyOf();

  beforeEach(async () => {
    db = await createSqliteD1();
    seed(db);
  });

  async function window(days = 5) {
    return upgradeWindowSpec(db, { now: NOW, days, stored: policy.upgradeWindow!.stored, adminEmail: 'jerome@example.com' });
  }

  function seedMix() {
    note(db, policy, 'overdue', 'j-own', '昨天');
    card(db, 'c-overdue', 'overdue', NOW - DAY);
    note(db, policy, 'soon', 'j-own', '后天', { clue: '我们后天见。' });
    card(db, 'c-soon', 'soon', NOW + 2 * DAY);
    note(db, policy, 'later', 'j-own', '下个月');
    card(db, 'c-later', 'later', NOW + 10 * DAY);
    note(db, policy, 'fresh', 'j-own', '新');
    card(db, 'c-fresh', 'fresh', null, 0);
    note(db, policy, 'suspended', 'j-own', '停');
    card(db, 'c-susp', 'suspended', NOW + DAY);
    exec(db, "INSERT INTO card_holds (id, user_id, card_id, kind, created_at) VALUES ('h1', 'jerome', 'c-susp', 'suspend', ?)", new Date(NOW - DAY).toISOString());
    note(db, policy, 'bumped', 'j-own', '快');
    card(db, 'c-bumped', 'bumped', NOW + 20 * DAY);
    exec(db, "INSERT INTO study_bumps (id, user_id, note_id, created_at) VALUES ('b1', 'jerome', 'bumped', ?)", new Date(NOW - 60_000).toISOString());
    note(db, policy, 'upnext', 'j-own', '下一个');
    card(db, 'c-upnext', 'upnext', null, 0);
    exec(db, "INSERT INTO up_next (id, user_id, note_id, position, created_at) VALUES ('u1', 'jerome', 'upnext', 0, ?)", new Date(NOW).toISOString());
    note(db, policy, 'homework', 'j-hw', '作业');
    note(db, policy, 'homework-other', 'j-hw', '别的作业');
    exec(
      db,
      `INSERT INTO assignments (id, relationship_id, tutor_id, student_id, kind, target_id, title, mode, due_date, item_ids, status)
       VALUES ('a1', 'rel', 'tutor', 'jerome', 'deck', 'j-hw', 'Words', 'one_off', '2026-12-05', '["homework"]', 'active')`,
    );
    note(db, policy, 'idle-due', 'idle-deck', '旧');
    card(db, 'c-idle', 'idle-due', NOW + DAY);
    note(db, policy, 'made', 'j-own', '好', { minimax: true });
    card(db, 'c-made', 'made', NOW + DAY);
  }

  it('picks the backup clips of notes coming up within the window, soonest due first', async () => {
    seedMix();
    const items = await selectBackfill(db, { now: NOW, limit: 50, userIds: [], acceptableHashes: policy.acceptableHashes, upgradeWindow: await window() });
    expect(items.map((i) => `${i.tier}:${i.kind}:${i.id}`)).toEqual([
      'upgrade:word:overdue',
      // ⚡ bumped and Up next: today
      'upgrade:word:bumped',
      'upgrade:word:upnext',
      // homework due 5 Dec, the card in 2 days (5 Dec 12:00)
      'upgrade:word:homework',
      'upgrade:word:soon',
      'upgrade:clue:soon',
    ]);
  });

  it('nothing outside the window: due later, new, suspended, inactive accounts, other homework, MiniMax clips', async () => {
    seedMix();
    const ids = (await selectBackfill(db, { now: NOW, limit: 50, userIds: [], acceptableHashes: policy.acceptableHashes, upgradeWindow: await window() })).map((i) => i.id);
    for (const id of ['later', 'fresh', 'suspended', 'idle-due', 'homework-other', 'made']) expect(ids).not.toContain(id);
    // Without a window (upgrade on, no limit) every Azure clip is old_voice instead.
    const all = await selectBackfill(db, { now: NOW, limit: 50, userIds: [], acceptableHashes: policyOf(config({ upgrade_backup_window_days: null })).acceptableHashes });
    expect(all.filter((i) => i.tier === 'old_voice' && i.kind === 'word')).toHaveLength(10);
  });

  it('a wider window takes in more; days passing bring newly due notes in', async () => {
    seedMix();
    const wide = (await selectBackfill(db, { now: NOW, limit: 50, userIds: [], acceptableHashes: policy.acceptableHashes, upgradeWindow: await window(14) })).map((i) => i.id);
    expect(wide).toContain('later');
    const later = NOW + 7 * DAY;
    const spec = await upgradeWindowSpec(db, { now: later, days: 5, stored: policy.upgradeWindow!.stored, adminEmail: 'jerome@example.com' });
    const ids = (await selectBackfill(db, { now: later, limit: 50, userIds: [], acceptableHashes: policy.acceptableHashes, upgradeWindow: spec })).map((i) => i.id);
    expect(ids).toContain('later');
  });

  it("a student's copy due within the window is picked even when the tutor's note is not", async () => {
    note(db, policy, 't1', 't-deck', '刮风', { key: 'generated/shared.mp3' });
    note(db, policy, 's1', 'j-copy', '刮风', { key: 'generated/shared.mp3' });
    card(db, 'c-s1', 's1', NOW + DAY);
    const items = await selectBackfill(db, { now: NOW, limit: 50, userIds: [], acceptableHashes: policy.acceptableHashes, upgradeWindow: await window() });
    expect(items.map((i) => i.id)).toEqual(['s1']);
  });

  it('counts: backup clips to remake vs kept, in the backlog and per kind', async () => {
    seedMix();
    const w = await window();
    const counts = await upgradeWindowCounts(db, w);
    expect(counts).toMatchObject({ days: 5, clips: 6, kept: 5, by_kind: { word: { clips: 5, kept: 5 }, clue: { clips: 1, kept: 0 } } });
    const full = await backfillCounts(db, { now: NOW, settingsHash: SETTINGS.hash, acceptableHashes: policy.acceptableHashes, upgradeWindow: w });
    expect(full.kinds.word).toMatchObject({ total: 11, upgrade: 5, backup_kept: 5, old_voice: 0, current: 6 });
    expect(full.backlog).toBe(6);
    expect(full.upgrade_window).toEqual(counts);
    // No window: no upgrade numbers.
    const none = await backfillCounts(db, { now: NOW, settingsHash: SETTINGS.hash, acceptableHashes: policy.acceptableHashes });
    expect(none.upgrade_window).toBeNull();
    expect(none.backlog).toBe(0);
  });

  it('the status view and the read-only preview', async () => {
    seedMix();
    expect(previewDays('5')).toBe(5);
    for (const bad of [undefined, '', '0', '61', '2.5', 'x']) expect(previewDays(bad)).toBeNull();
    const preview = previewWindow(policyOf(config({ upgrade_backup_clips: false, upgrade_backup_window_days: null })), 5);
    expect(preview).toEqual({ days: 5, providers: ['azure'], hashes: [policy.hashes.azure], stored: ['azure'] });
    expect(previewWindow(policyOf(config({ stored_order: ['minimax'] })), 5)).toBeNull();
    const counts = await upgradeWindowCounts(db, (await upgradeWindowFor(db, preview, NOW, 'jerome@example.com'))!);
    const view = upgradeWindowView({ ...counts, clips: 3120, kept: 120_000 }, ['azure'], 'minimax', 26, NOW, true);
    expect(view).toMatchObject({ days: 5, clips: 3120, kept_backup_clips: 120_000, eta_minutes: 120, preview: true });
    expect(view.summary).toBe('preview — upgrade window: 5 days → 3,120 clips to remake with MiniMax (~2 h at the current rate); 120,000 Azure Speech clips kept');
  });
});

describe('making the window clips (pump, queue, shared copies)', () => {
  let db: SqliteD1;
  let bucket: Set<string>;
  let sent: Array<{ body: unknown; opts?: { delaySeconds?: number } }>;
  let env: Env;
  let made: string[];
  const policy = policyOf();
  const tts: TtsFn = async (_e, text, keyId) => {
    made.push(text);
    const key = `generated/${keyId}_mm${made.length}.mp3`;
    bucket.add(key);
    return { ok: true, result: { audioKey: key, provider: 'minimax', model: SETTINGS.model, voice: SETTINGS.voice, speed: SETTINGS.speed } };
  };
  const word = (id: string) => db.rows<{ audio_url: string; audio_provider: string; audio_settings: string }>('SELECT audio_url, audio_provider, audio_settings FROM notes WHERE id = ?', [id])[0];

  beforeEach(async () => {
    db = await createSqliteD1();
    seed(db);
    bucket = new Set();
    sent = [];
    made = [];
    env = {
      DB: db,
      MINIMAX_API_KEY: 'k',
      AZURE_SPEECH_KEY: 'a',
      AZURE_SPEECH_REGION: 'westeurope',
      ADMIN_EMAIL: 'jerome@example.com',
      TTS_QUEUE: { send: async (body: unknown, opts?: { delaySeconds?: number }) => void sent.push({ body, opts }) },
      AUDIO_BUCKET: {
        head: async (k: string) => (bucket.has(k) ? { key: k } : null),
        delete: async (k: string) => void bucket.delete(k),
        put: async () => {},
      },
    } as unknown as Env;
    await saveTtsConfig(db, config(), null);
  });

  it('the pump remakes the due Azure clip with MiniMax and keeps the rest; the Azure clip goes only after', async () => {
    note(db, policy, 'due', 'j-own', '明天');
    card(db, 'c1', 'due', NOW + DAY);
    note(db, policy, 'later', 'j-own', '下个月');
    card(db, 'c2', 'later', NOW + 30 * DAY);
    bucket.add('generated/due.mp3');
    bucket.add('generated/later.mp3');
    const tick = await runPumpTick(env, { kind: 'pump', token: 't' }, tts, () => NOW);
    expect(tick).toMatchObject({ picked: 1, made: 1, next: 'again' });
    expect(made).toEqual(['明天']);
    expect(word('due')).toMatchObject({ audio_provider: 'minimax', audio_settings: clipSignature({ hash: policy.hashes.minimax }, '明天') });
    expect(bucket.has('generated/due.mp3')).toBe(false);
    expect(bucket.has(word('due').audio_url)).toBe(true);
    // The other Azure clip is untouched and still current.
    expect(word('later')).toMatchObject({ audio_url: 'generated/later.mp3', audio_provider: 'azure' });
    expect(bucket.has('generated/later.mp3')).toBe(true);
    // Nothing left in the window.
    expect((await runPumpTick(env, { kind: 'pump', token: 't' }, tts, () => NOW)).next).toBe('done');
  });

  it('a failed MiniMax call keeps the Azure clip', async () => {
    note(db, policy, 'due', 'j-own', '明天');
    card(db, 'c1', 'due', NOW + DAY);
    bucket.add('generated/due.mp3');
    const failing: TtsFn = async () => ({ ok: false, permanent: false, rateLimited: false, reason: 'http 500' });
    await runPumpTick(env, { kind: 'pump', token: 't' }, failing, () => NOW);
    expect(word('due')).toMatchObject({ audio_url: 'generated/due.mp3', audio_provider: 'azure' });
    expect(bucket.has('generated/due.mp3')).toBe(true);
  });

  it("a student's copy makes the tutor's clip once and both share it", async () => {
    note(db, policy, 't1', 't-deck', '刮风', { key: 'generated/shared.mp3' });
    note(db, policy, 's1', 'j-copy', '刮风', { key: 'generated/shared.mp3' });
    card(db, 'c-s1', 's1', NOW + DAY);
    bucket.add('generated/shared.mp3');
    const result = await ensureClip(env, { kind: 'word', id: 's1' }, { priority: 'batch', tts, policy: upgradeClipPolicy(policy) });
    expect(result).toEqual({ status: 'copied' });
    expect(made).toEqual(['刮风']);
    expect(word('t1').audio_url).toBe(word('s1').audio_url);
    expect(word('s1').audio_provider).toBe('minimax');
    expect(bucket.has('generated/shared.mp3')).toBe(false);
  });

  it('under the normal policy the Azure clip is current (a stray clip message makes nothing); an upgrade message remakes it', async () => {
    note(db, policy, 'due', 'j-own', '明天');
    bucket.add('generated/due.mp3');
    expect(await handleClipMessage(env, { kind: 'clip', target: { kind: 'word', id: 'due' }, priority: 'batch' }, tts)).toMatchObject({ status: 'current' });
    expect(made).toEqual([]);
    clearTtsConfigCache();
    expect(await handleClipMessage(env, { kind: 'clip', target: { kind: 'word', id: 'due' }, priority: 'batch', upgrade: true }, tts)).toMatchObject({ status: 'generated' });
    expect(made).toEqual(['明天']);
  });
});
