/**
 * The live tone check (POST /api/pronunciation/assess; services/pronunciation/live-assess.ts) against real SQLite with
 * every migration: the per-character answer, the E2E stand-in first, the shared Azure F0 guards, the fallbacks
 * (not configured, unsupported audio, Azure busy / failing) and the background check reusing a live result.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { pronunciationRoutes } from '../../routes/pronunciation';
import { AzureError, parseAzureResult, type PronunciationResult } from '../pronunciation/azure';
import { AZURE_MONTHLY_BUDGET_MS, AZURE_REQUESTS_PER_MINUTE, azureUsage } from '../pronunciation/budget';
import { runRecordingCheck } from '../recording-checks';
import { getToneCheckMode } from '../pronunciation/setting';
import type { LiveAssessDeps } from '../pronunciation/live-assess';
import type { Env } from '../../types';

const FIX = path.resolve(__dirname, '../pronunciation/__fixtures__');
const WEBM = new Uint8Array(fs.readFileSync(path.join(FIX, 'take-live.webm')));

/** 只有 with 只 a little off by its tone (81: under Fussy's 82 for a 3rd tone, over Normal's 80). */
const ZHIYOU = {
  RecognitionStatus: 'Success',
  NBest: [
    {
      Display: '只有。',
      AccuracyScore: 90,
      Words: [
        {
          Word: '只有',
          AccuracyScore: 90,
          ErrorType: 'None',
          Syllables: [
            { Syllable: 'zhi3', Grapheme: '只', AccuracyScore: 81, Offset: 100, Duration: 300 },
            { Syllable: 'you3', Grapheme: '有', AccuracyScore: 97, Offset: 400, Duration: 300 },
          ],
          Phonemes: [
            { Phoneme: 'zh', AccuracyScore: 98, Offset: 100, Duration: 100 },
            { Phoneme: 'iii 3', AccuracyScore: 70, Offset: 200, Duration: 200 },
            { Phoneme: 'y', AccuracyScore: 98, Offset: 400, Duration: 100 },
            { Phoneme: 'ou 3', AccuracyScore: 96, Offset: 500, Duration: 200 },
          ],
        },
      ],
    },
  ],
};

let db: SqliteD1;
let env: Env;

function exec(sql: string, ...params: unknown[]) {
  db.raw.run(sql, params as never);
}

function post(fields: Record<string, string | Blob>, deps: LiveAssessDeps, user = 'u1') {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', async (c, next) => {
    c.set('user', { id: user } as never);
    await next();
  });
  app.route('/api', pronunciationRoutes(deps));
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return app.request('/api/pronunciation/assess', { method: 'POST', body: form }, env);
}

const take = (bytes: Uint8Array = WEBM) => new Blob([bytes.slice()], { type: 'audio/webm' });
const azure = (json: unknown = ZHIYOU) => vi.fn(async (_c: unknown, _a: unknown, ref: string): Promise<PronunciationResult> => parseAzureResult(json as never, ref));

beforeEach(async () => {
  db = await createSqliteD1();
  env = { DB: db, AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'uksouth' } as unknown as Env;
  exec("INSERT INTO users (id, email, name) VALUES ('u1', 'a@x.test', 'A')");
});

describe('POST /api/pronunciation/assess', () => {
  it('scores each character and judges it under the mode (fussy by default)', async () => {
    const assess = azure();
    const res = await post({ file: take(), reference: '只有' }, { assess });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { checked: boolean; mode: string; result: { pass: boolean; chars: Array<{ char: string; issue: string | null }> } };
    expect(json.checked).toBe(true);
    expect(json.mode).toBe('fussy');
    expect(json.result.pass).toBe(false);
    expect(json.result.chars).toEqual([
      { char: '只', score: 81, issue: 'tone', line: 82, tone: 3, initial_score: 98, final_score: 70 },
      { char: '有', score: 97, issue: null, line: 82, tone: 3, initial_score: 98, final_score: 96 },
    ]);
    expect(assess).toHaveBeenCalledTimes(1);
    const row = db.rows<Record<string, unknown>>('SELECT * FROM pronunciation_assessments')[0];
    expect(row).toMatchObject({ user_id: 'u1', reference: '只有', status: 'done', recognition: 'Success' });
    expect(Number(row.audio_ms)).toBeGreaterThan(1900);
    expect(String(row.audio_sha256)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a neutral tone (the card’s `tones`) is never a tone problem; the tones are stored', async () => {
    // 只 at 81 with a weak final, but the device says the expected syllable is neutral (5): not a tone flag.
    const res = await post({ file: take(), reference: '只有', tones: '5 3' }, { assess: azure() });
    const json = (await res.json()) as { result: { pass: boolean; chars: Array<{ issue: string | null; tone: number; line: number }> } };
    expect(json.result.pass).toBe(true);
    expect(json.result.chars[0]).toMatchObject({ issue: null, tone: 5, line: 80 });
    expect(db.rows<{ expected_tones: string; source: string | null }>('SELECT expected_tones, source FROM pronunciation_assessments')[0]).toEqual({ expected_tones: '5 3', source: null });
    // Malformed tones are ignored (Azure's own lexicon decides).
    const bad = (await (await post({ file: take(new Uint8Array([...WEBM, 0])), reference: '只有', tones: '5' }, { assess: azure() })).json()) as { result: { pass: boolean } };
    expect(bad.result.pass).toBe(false);
  });

  it('normal passes the same take; the account setting is the default mode', async () => {
    const res = await post({ file: take(), reference: '只有', mode: 'normal' }, { assess: azure() });
    expect(((await res.json()) as { result: { pass: boolean } }).result.pass).toBe(true);
    exec("UPDATE users SET tone_check = 'normal' WHERE id = 'u1'");
    expect(await getToneCheckMode(db, 'u1')).toBe('normal');
  });

  it('the same take again is answered from the stored result (no second Azure call)', async () => {
    const assess = azure();
    await post({ file: take(), reference: '只有' }, { assess });
    const again = (await (await post({ file: take(), reference: '只有' }, { assess })).json()) as { checked: boolean };
    expect(again.checked).toBe(true);
    expect(assess).toHaveBeenCalledTimes(1);
  });

  it('the E2E stand-in comes first: a pass, Azure never called', async () => {
    env = { ...env, E2E_TEST_MODE: 'true' } as Env;
    const assess = azure();
    const json = (await (await post({ file: take(), reference: '只有' }, { assess })).json()) as { result: { pass: boolean } };
    expect(json.result.pass).toBe(true);
    expect(assess).not.toHaveBeenCalled();
    expect(db.rows('SELECT * FROM pronunciation_assessments')).toEqual([]);
  });

  it('refuses a request without a Chinese reference or a take', async () => {
    expect((await post({ file: take(), reference: 'hello' }, {})).status).toBe(400);
    expect((await post({ reference: '只有' }, {})).status).toBe(400);
    expect((await post({ file: take(), reference: '只'.repeat(61) }, {})).status).toBe(400);
  });

  it('falls back with a reason: not configured, unsupported audio', async () => {
    env = { ...env, AZURE_SPEECH_KEY: undefined } as Env;
    expect(await (await post({ file: take(), reference: '只有' }, { assess: azure() })).json()).toEqual({ checked: false, reason: 'not_configured' });
    env = { ...env, AZURE_SPEECH_KEY: 'k' } as Env;
    const mp4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0]);
    expect(await (await post({ file: take(mp4), reference: '只有' }, { assess: azure() })).json()).toEqual({ checked: false, reason: 'unsupported_audio' });
  });

  it('counts against the SAME F0 guards as the background check', async () => {
    db.raw.exec('PRAGMA foreign_keys = OFF');
    const now = new Date();
    for (let i = 0; i < AZURE_REQUESTS_PER_MINUTE; i++) {
      exec("INSERT INTO recording_checks (review_event_id, user_id, status, scored_at, audio_ms) VALUES (?, 'u1', 'done', ?, 1000)", `ev-${i}`, new Date(now.getTime() - 20_000).toISOString());
    }
    const assess = azure();
    expect(await (await post({ file: take(), reference: '只有' }, { assess })).json()).toEqual({ checked: false, reason: 'busy' });
    exec('UPDATE recording_checks SET scored_at = ?', new Date(now.getTime() - 120_000).toISOString());
    exec("UPDATE recording_checks SET audio_ms = ? WHERE review_event_id = 'ev-0'", AZURE_MONTHLY_BUDGET_MS);
    if (now.getUTCDate() === 1 && now.getUTCHours() === 0 && now.getUTCMinutes() < 3) return; // the month just turned over
    expect(await (await post({ file: take(), reference: '只有' }, { assess })).json()).toEqual({ checked: false, reason: 'over_budget' });
    expect(assess).not.toHaveBeenCalled();
    // …and a live check counts for the background one.
    exec('DELETE FROM recording_checks');
    await post({ file: take(), reference: '只有' }, { assess });
    const usage = await azureUsage(db, new Date());
    expect(usage.last_minute).toBe(1);
    expect(usage.month_ms).toBeGreaterThan(1900);
  });

  it('Azure busy frees the slot; a failure is a reason, never an error status', async () => {
    const limited = async () => { throw new AzureError('rate_limited', 'azure http 429'); };
    expect(await (await post({ file: take(), reference: '只有' }, { assess: limited })).json()).toEqual({ checked: false, reason: 'busy' });
    expect(db.rows('SELECT scored_at, audio_ms FROM pronunciation_assessments')[0]).toEqual({ scored_at: null, audio_ms: null });
    const broken = async () => { throw new AzureError('server', 'azure http 503'); };
    const res = await post({ file: take(), reference: '只有' }, { assess: broken });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ checked: false, reason: 'failed' });
  });
});

describe('the background check reuses a live result', () => {
  it('same bytes + same reference → no second Azure call', async () => {
    exec("INSERT INTO decks (id, user_id, name) VALUES ('d', 'u1', 'Deck')");
    exec("INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('n', 'd', '只有', 'zhǐyǒu', 'only')");
    exec("INSERT INTO cards (id, note_id, card_type) VALUES ('c', 'n', 'meaning_to_hanzi')");
    exec("INSERT INTO review_events (id, card_id, user_id, rating, reviewed_at, recording_url) VALUES ('ev', 'c', 'u1', 2, '2026-12-01T10:00:00Z', 'recordings/ev.webm')");
    await post({ file: take(), reference: '只有' }, { assess: azure() });
    env = { ...env, AUDIO_BUCKET: { get: async () => ({ arrayBuffer: async () => WEBM.slice().buffer }) } } as unknown as Env;
    const assess = vi.fn();
    const transcribe = async () => ({ text: '只有', language: 'zh', provider: 'whisper' as const, failed: [] });
    expect(await runRecordingCheck(env, 'ev', { transcribe, assess })).toBe('done');
    expect(assess).not.toHaveBeenCalled();
    const row = db.rows<Record<string, unknown>>("SELECT * FROM recording_checks WHERE review_event_id = 'ev'")[0];
    expect(row.score).toBe(90);
    expect(JSON.parse(String(row.char_scores))[0]).toMatchObject({ char: '只', score: 81, tone_suspect: true });
    // Not counted twice: the reused row spends no audio of its own.
    expect(row.audio_ms).toBeNull();
    expect(row.scored_at).toBeNull();
  });
});
