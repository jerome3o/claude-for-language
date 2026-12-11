/**
 * Tone check calibration (services/pronunciation/calibration.ts): the sample spread across tone patterns, the budget
 * refusal, a run through the shared Azure path (rows with source 'native', paced, resumable), the stats per tone /
 * position / context and the suggested lines — against real SQLite with every migration.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import {
  CALIBRATION_MONTH_SHARE,
  clipCells,
  dist,
  percentile,
  pickCalibrationSample,
  planOf,
  runCalibration,
  scoredChars,
  sideStats,
  startCalibration,
  suggestLines,
  toneCheckStats,
  type CalibrationCandidate,
  type ScoredChar,
} from '../pronunciation/calibration';
import { AZURE_MONTHLY_BUDGET_MS, AZURE_REQUESTS_PER_MINUTE } from '../pronunciation/budget';
import type { PronunciationResult } from '../pronunciation/azure';
import { costGroupFor } from '../../middleware/cost-guard';
import toneCheckAdminRoutes from '../../routes/tone-check-admin';
import type { Env } from '../../types';

const FIX = path.resolve(__dirname, '../pronunciation/__fixtures__');
const WAV = new Uint8Array(fs.readFileSync(path.join(FIX, 'take-22k-stereo.wav')));

const CANDIDATES: CalibrationCandidate[] = [
  { kind: 'word', id: 'n1', text: '睡觉', pinyin: 'shuìjiào', voice: null, model: null },
  { kind: 'word', id: 'n2', text: '地方', pinyin: 'dìfang', voice: null, model: null },
  { kind: 'word', id: 'n3', text: '你好', pinyin: 'nǐ hǎo', voice: null, model: null },
  { kind: 'word', id: 'n4', text: '生日', pinyin: 'shēngrì', voice: null, model: null },
  { kind: 'word', id: 'n5', text: '银行', pinyin: 'yin2 hang2', voice: null, model: null }, // tone numbers: skipped
  { kind: 'word', id: 'n6', text: '睡觉', pinyin: 'shuìjiào', voice: null, model: null }, // same text: once
  { kind: 'sentence', id: 's1', text: '牛舍是牛睡觉的地方。', pinyin: 'Niúshè shì niú shuìjiào de dìfang.', voice: 'Chinese (Mandarin)_Radio_Host', model: 'speech-2.8-hd' },
  { kind: 'sentence', id: 's2', text: '我们一起吃饭吧。', pinyin: 'Wǒmen yìqǐ chīfàn ba.', voice: null, model: null },
  { kind: 'sentence', id: 's3', text: '他不是老师。', pinyin: 'Tā bú shì lǎoshī.', voice: null, model: null },
];

describe('the sample', () => {
  it('lines tones up from the pinyin, skips what doesn’t line up, alternates words and sentences', () => {
    const s = pickCalibrationSample(CANDIDATES, 20);
    expect(s.map((c) => c.id).sort()).toEqual(['n1', 'n2', 'n3', 'n4', 's1', 's2', 's3']);
    expect(s[0].kind).toBe('word');
    expect(s[1].kind).toBe('sentence');
    const shuijiao = s.find((c) => c.id === 'n1')!;
    expect(shuijiao.tones).toEqual([4, 4]);
    expect(s.find((c) => c.id === 's1')!.tones).toEqual([2, 4, 4, 2, 4, 4, 5, 4, 5]);
    expect(s.find((c) => c.id === 'n4')!.tones).toEqual([1, 4]); // shēng|rì, not shēngr|ì
    expect(clipCells([4, 4, 5])).toEqual(['4|before_4th', '4|before_neutral', '5|default']);
  });
  it('prefers clips that fill cells it has not seen', () => {
    const many: CalibrationCandidate[] = [
      ...Array.from({ length: 10 }, (_, i) => ({ kind: 'word' as const, id: `w${i}`, text: `${'一二三四五六七八九十'[i]}个`, pinyin: 'gè gè', voice: null, model: null })),
      { kind: 'word', id: 'de', text: '的地方', pinyin: 'de dìfang', voice: null, model: null },
    ];
    // "X个" lines up only where the hanzi has 2 chars and pinyin 2 syllables — all do; 的地方 adds neutral cells.
    const s = pickCalibrationSample(many, 2);
    expect(s.map((c) => c.id)).toContain('de');
  });
  it('plans the budget and refuses a run over the month’s share', () => {
    const s = pickCalibrationSample(CANDIDATES, 20);
    const ok = planOf(s, 0);
    expect(ok.skipped).toBeNull();
    expect(ok.words + ok.sentences).toBe(s.length);
    expect(ok.cells['4|before_4th']).toBeGreaterThan(0);
    const over = planOf(s, CALIBRATION_MONTH_SHARE * AZURE_MONTHLY_BUDGET_MS);
    expect(over.skipped).toMatch(/Skipped/);
  });
});

describe('the stats', () => {
  it('percentiles', () => {
    expect(percentile([], 5)).toBeNull();
    const xs = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(xs, 5)).toBe(5);
    expect(dist([90, 80, 70])).toMatchObject({ n: 3, median: 80, p5: 70, mean: 80 });
  });
  it('reads each character’s tone (stored, else Azure’s lexicon), position and what follows', () => {
    const chars = scoredChars(
      [
        { char: '睡', score: 82, error: 'None', tone_suspect: true, final_score: 77, final_tone: 4 },
        { char: '觉', score: 85, error: 'None', final_tone: 4 },
        { char: '的', score: 80, error: 'None', final_tone: 5 },
        { char: '呢', score: 30, error: 'Insertion' },
        { char: '地', score: null, error: 'Omission' },
      ],
      null
    );
    expect(chars).toEqual([
      { tone: 4, next: 'before_4th', position: 'first', score: 82, final: 77, toneSuspect: true },
      { tone: 4, next: 'before_neutral', position: 'middle', score: 85, final: null, toneSuspect: false },
      { tone: 5, next: 'default', position: 'middle', score: 80, final: null, toneSuspect: false },
    ]);
  });
  it('suggests a line per tone × context at the native 5th percentile (never under 80), null with too little data', () => {
    const native: ScoredChar[] = Array.from({ length: 40 }, (_, i) => ({ tone: 4, next: 'before_4th' as const, position: 'middle' as const, score: 78 + i * 0.5, final: 70 + i * 0.5, toneSuspect: true }));
    const s = suggestLines(native);
    expect(s.lines.before_4th[3]).toBe(80); // p5 = 78.5 → floored 78 → never under 80
    expect(s.lines.default[0]).toBeNull();
    expect(s.final_line).toBe(70);
    const high = native.map((c) => ({ ...c, score: c.score + 6 }));
    expect(suggestLines(high).lines.before_4th[3]).toBe(84);
  });
  it('rates how often the current Fussy rule fails a side', () => {
    const row = (score: number, final: number) => ({
      recognition: 'Success',
      expected_tones: '2 4',
      char_scores: JSON.stringify([{ char: '学', score, error: 'None', tone_suspect: true, final_score: final }, { char: '校', score: 95, error: 'None' }]),
    });
    // 学 (2nd) before a 4th: its line is 87, and the final's 76 — 85 with a final of 77 passes, of 60 fails.
    const s = sideStats([row(85, 77), row(85, 60)]);
    expect(s.rows).toBe(2);
    expect(s.fussy_fail_rate).toBe(0.5);
    expect(s.fussy_tone_flag_rate).toBe(0.25);
    expect(s.by_tone['2'].n).toBe(2);
    expect(s.by_tone['4'].n).toBe(2);
  });
});

let db: SqliteD1;
let env: Env;
const exec = (sql: string, ...params: unknown[]) => db.raw.run(sql, params as never);

/** Azure's answer for a clip: every syllable 88 with its final weakest (≈ native), tones from the reference. */
function nativeAzure(reference: string): PronunciationResult {
  const chars = Array.from(reference).filter((ch) => /\p{Script=Han}/u.test(ch));
  return {
    score: 88,
    fluency: 90,
    completeness: 100,
    recognized: reference,
    char_scores: chars.map((char) => ({ char, score: 88, error: 'None' as const, tone_suspect: true, initial_score: 95, final_score: 84 })),
    status: 'Success',
  };
}

beforeEach(async () => {
  db = await createSqliteD1();
  env = { DB: db, AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'uksouth' } as unknown as Env;
  exec("INSERT INTO users (id, email, name) VALUES ('admin', 'admin@x.test', 'Admin')");
});

describe('a run', () => {
  it('scores each clip through the Azure path as a native row, then reports the stats', async () => {
    const { run_id, plan } = await startCalibration(env, 'admin', { sample: 5, candidates: CANDIDATES });
    expect(plan.sample_size).toBe(5);
    expect(run_id).toMatch(/^tcal_/);
    const render = vi.fn(async () => ({ ok: true as const, bytes: WAV }));
    const assess = vi.fn(async (_c: unknown, _a: unknown, ref: string) => nativeAzure(ref));
    const requeue = vi.fn(async () => {});
    expect(await runCalibration(env, run_id!, { render, assess, requeue })).toBe('done');
    expect(assess).toHaveBeenCalledTimes(5);
    const rows = db.rows<{ source: string; status: string; expected_tones: string; clip_kind: string; user_id: string; audio_ms: number }>(
      "SELECT source, status, expected_tones, clip_kind, user_id, audio_ms FROM pronunciation_assessments"
    );
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r.source === 'native' && r.status === 'done' && r.user_id === 'admin' && r.audio_ms > 0)).toBe(true);
    const stats = await toneCheckStats(db, {});
    expect(stats.native.rows).toBe(5);
    expect(stats.native.fussy_fail_rate).toBe(0); // ≈ native clips pass the shipped rule
    expect(stats.takes.rows).toBe(0);
    expect(stats.latest_run).toMatchObject({ id: run_id, status: 'done', scored_n: 5 });
    // Native rows never answer a learner's live take.
    expect(db.rows("SELECT * FROM pronunciation_assessments WHERE source IS NULL")).toEqual([]);
  });

  it('paces itself on the shared per-minute guard and resumes where it stopped', async () => {
    const { run_id } = await startCalibration(env, 'admin', { sample: 3, candidates: CANDIDATES });
    db.raw.exec('PRAGMA foreign_keys = OFF');
    const now = new Date();
    for (let i = 0; i < AZURE_REQUESTS_PER_MINUTE; i++) {
      exec("INSERT INTO recording_checks (review_event_id, user_id, status, scored_at, audio_ms) VALUES (?, 'u', 'done', ?, 1000)", `ev-${i}`, new Date(now.getTime() - 10_000).toISOString());
    }
    const requeue = vi.fn(async () => {});
    const assess = vi.fn(async (_c: unknown, _a: unknown, ref: string) => nativeAzure(ref));
    const render = async () => ({ ok: true as const, bytes: WAV });
    expect(await runCalibration(env, run_id!, { render, assess, requeue })).toBe('paced');
    expect(requeue).toHaveBeenCalledWith(run_id, 30);
    expect(assess).not.toHaveBeenCalled();
    exec('DELETE FROM recording_checks');
    expect(await runCalibration(env, run_id!, { render, assess, requeue })).toBe('done');
    expect(assess).toHaveBeenCalledTimes(3);
  });

  it('stops at the month’s share; skips a clip that won’t render; waits out a TTS rate limit', async () => {
    const { run_id } = await startCalibration(env, 'admin', { sample: 3, candidates: CANDIDATES });
    let n = 0;
    const render = async () => (++n === 1 ? { ok: false as const, reason: 'permanent' } : n === 2 ? { ok: false as const, reason: 'limiter', retryAfterMs: 5000 } : { ok: true as const, bytes: WAV });
    const requeue = vi.fn(async () => {});
    const assess = vi.fn(async (_c: unknown, _a: unknown, ref: string) => nativeAzure(ref));
    expect(await runCalibration(env, run_id!, { render, assess, requeue })).toBe('tts_rate_limited');
    expect(requeue).toHaveBeenCalledWith(run_id, 10);
    db.raw.exec('PRAGMA foreign_keys = OFF');
    exec("INSERT INTO recording_checks (review_event_id, user_id, status, scored_at, audio_ms) VALUES ('big', 'u', 'done', ?, ?)", new Date(Date.now() - 3_600_000).toISOString(), Math.ceil(CALIBRATION_MONTH_SHARE * AZURE_MONTHLY_BUDGET_MS));
    const now = new Date();
    if (now.getUTCDate() === 1 && now.getUTCHours() === 0) return; // the month just turned over
    expect(await runCalibration(env, run_id!, { render, assess, requeue })).toBe('stopped');
    expect(db.rows<{ status: string; failed_n: number; note: string }>('SELECT status, failed_n, note FROM tone_calibration_runs')[0]).toMatchObject({ status: 'stopped', failed_n: 1 });
  });
});

describe('the admin routes', () => {
  function app(user: { id: string; role?: string }) {
    const a = new Hono<{ Bindings: Env }>();
    a.use('/api/*', async (c, next) => {
      c.set('user', { id: user.id, role: user.role ?? 'user', email: `${user.id}@x.test`, is_admin: user.role === 'admin' } as never);
      await next();
    });
    a.route('/api', toneCheckAdminRoutes);
    return a;
  }
  it('are admin only; a dry run plans without starting anything', async () => {
    exec("INSERT INTO users (id, email, name) VALUES ('u1', 'u1@x.test', 'U')");
    const denied = await app({ id: 'u1' }).request('/api/admin/tone-check/stats', {}, env);
    expect(denied.status).toBe(403);
    const dry = await app({ id: 'admin', role: 'admin' }).request(
      '/api/admin/tone-check/calibrate',
      { method: 'POST', body: JSON.stringify({ sample: 10, dry_run: true }), headers: { 'Content-Type': 'application/json' } },
      env
    );
    expect(dry.status).toBe(200);
    expect(await dry.json()).toMatchObject({ dry_run: true, run_id: null });
    expect(db.rows('SELECT * FROM tone_calibration_runs')).toEqual([]);
    const stats = await app({ id: 'admin', role: 'admin' }).request('/api/admin/tone-check/stats?since=30d', {}, env);
    expect(stats.status).toBe(200);
    expect(await stats.json()).toMatchObject({ native: { rows: 0 }, takes: { rows: 0 } });
  });
  it('the job counts against the jobs cost guard', () => {
    expect(costGroupFor('POST', '/api/admin/tone-check/calibrate')).toBe('jobs');
    expect(costGroupFor('GET', '/api/admin/tone-check/stats')).toBeNull();
  });
});
