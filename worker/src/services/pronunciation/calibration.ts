/**
 * Tone check calibration (docs/STUDY_SESSION.md "Tone check" → "Calibration"; shared/pronunciation/toneCheck.ts).
 *
 * Azure Pronunciation Assessment gives no tone score for zh-CN, so Fussy's tone lines can only be set from how
 * NATIVE-LIKE audio scores. This admin job takes a sample of our own MiniMax clips (the notes' word clips and their
 * example-sentence clips), spread across tone patterns — 4th-4th runs and neutral tones included — and scores each
 * through the SAME Azure path a live take uses (pronunciation/azure.ts). Each result is a `pronunciation_assessments`
 * row with `source = 'native'`, so it counts against the shared F0 guards like any other call; `tone_check_stats`
 * (`toneCheckStats` below) then compares native scores with real takes per tone, position and what follows, and
 * suggests each line at ≈ the 5th percentile of native scores.
 *
 * The stored clips are MP3, which Azure's short-audio REST API does not take (WAV / Ogg-Opus only) and a Worker cannot
 * decode — so each sampled clip's text is rendered again with the clip's own MiniMax voice and model at the house
 * speed as 16 kHz mono WAV (`SynthRequest.wav16k`), through `callProviderTTS` (the TTS limiter, batch priority): the
 * same voice the learner hears, lossless. A clip that fails to render is skipped (counted in `failed_n`).
 *
 * Budget: a run never takes the month past CALIBRATION_MONTH_SHARE of the Azure budget — refused up front when its
 * estimate would, stopped (status 'stopped') when the next clip would. Pacing: the shared 18-a-minute guard; when the
 * minute is full the consumer re-sends its message with a delay (one message per run, never a retry count).
 */
import type { Env } from '../../types';
import type { CharScore } from '@shared/recordings/queue';
import { toneCheckSyllables, toneContextOf, fussyToneLine, judgeToneCheck, FUSSY_FINAL_SCORE, FUSSY_TONE_LINES, FUSSY_TONE_SCORE, NORMAL_CHAR_SCORE, type ToneContext } from '@shared/pronunciation/toneCheck';
import { syllableTone } from '@shared/pinyin/toneChange';
import { hanChars } from '@shared/pinyin/wordSyllables';
import { callProviderTTS } from '../audio';
import { houseSpeed, TTS_MODEL, TTS_VOICE } from '../tts/settings';
import { assessPronunciation, azureConfig, AzureError, AZURE_PA_MAX_MS, type AzureConfig, type PronunciationResult } from './azure';
import { toAzureAudio, type AzureAudio } from './audio-convert';
import { AZURE_MONTHLY_BUDGET_MS, AZURE_REQUESTS_PER_MINUTE, azureUsage, sha256Hex } from './budget';

export const DEFAULT_CALIBRATION_SAMPLE = 200;
export const MAX_CALIBRATION_SAMPLE = 300;
/** A run never takes the month's Azure audio past this share of the budget. */
export const CALIBRATION_MONTH_SHARE = 0.6;
/** Clips scored per queue delivery before it hands over to a fresh message. */
const CLIPS_PER_DELIVERY = 12;

export interface CalibrationClip {
  kind: 'word' | 'sentence';
  /** notes.id / note_sentences.id */
  id: string;
  text: string;
  /** Expected tone per Han character (1–4, 5 = neutral) — from the note's pinyin. */
  tones: number[];
  voice: string | null;
  model: string | null;
}

export interface CalibrationCandidate {
  kind: 'word' | 'sentence';
  id: string;
  text: string;
  pinyin: string | null;
  voice: string | null;
  model: string | null;
}

/** The (tone, what follows) cells one clip covers, e.g. "4|before_4th". */
export function clipCells(tones: readonly number[]): string[] {
  return tones.map((t, i) => `${t}|${toneContextOf(tones[i + 1] ?? null)}`);
}

/** A candidate with its tones lined up from its pinyin, or null (no pinyin / it doesn't line up / too long). */
export function toCalibrationClip(c: CalibrationCandidate): CalibrationClip | null {
  const text = (c.text ?? '').trim();
  const chars = hanChars(text);
  if (!c.pinyin || chars.length === 0 || chars.length > 30) return null;
  const syls = toneCheckSyllables(text, c.pinyin);
  if (syls.some((s) => !s)) return null;
  return { kind: c.kind, id: c.id, text, tones: syls.map((s) => syllableTone(s as string)), voice: c.voice, model: c.model };
}

/**
 * Pick `n` clips spread across tone patterns: words and sentences alternately, each time the clip that adds most to
 * the (tone × what follows) cells seen least so far — so rare cells (a 3rd before a neutral, a 4th-4th run) fill
 * up as well as common ones. Same text once. Deterministic for a given candidate order.
 */
export function pickCalibrationSample(candidates: readonly CalibrationCandidate[], n: number): CalibrationClip[] {
  const seen = new Set<string>();
  const pool: Record<'word' | 'sentence', CalibrationClip[]> = { word: [], sentence: [] };
  for (const c of candidates) {
    const clip = toCalibrationClip(c);
    if (!clip || seen.has(clip.text)) continue;
    seen.add(clip.text);
    pool[clip.kind].push(clip);
  }
  const counts = new Map<string, number>();
  const out: CalibrationClip[] = [];
  let turn: 'word' | 'sentence' = 'word';
  while (out.length < n && (pool.word.length || pool.sentence.length)) {
    const from = pool[turn].length ? pool[turn] : pool[turn === 'word' ? 'sentence' : 'word'];
    let best = 0;
    let bestGain = -1;
    for (let i = 0; i < from.length; i++) {
      const cells = clipCells(from[i].tones);
      let gain = 0;
      for (const cell of new Set(cells)) gain += 1 / (1 + (counts.get(cell) ?? 0));
      gain /= Math.sqrt(cells.length); // a long sentence shouldn't win just by being long
      if (gain > bestGain) {
        bestGain = gain;
        best = i;
      }
    }
    const [clip] = from.splice(best, 1);
    for (const cell of clipCells(clip.tones)) counts.set(cell, (counts.get(cell) ?? 0) + 1);
    out.push(clip);
    turn = turn === 'word' ? 'sentence' : 'word';
  }
  return out;
}

/** Rough audio length of a clip at the house speed (for the up-front budget estimate). */
export function estimateClipMs(clip: Pick<CalibrationClip, 'tones'>): number {
  return 600 + clip.tones.length * 450;
}

async function loadCandidates(db: D1Database): Promise<CalibrationCandidate[]> {
  const words = await db
    .prepare(
      `SELECT 'word' AS kind, id, hanzi AS text, pinyin, audio_voice AS voice, audio_model AS model FROM notes
        WHERE audio_provider = 'minimax' AND audio_url IS NOT NULL AND length(hanzi) BETWEEN 1 AND 8
        ORDER BY RANDOM() LIMIT 1500`
    )
    .all<CalibrationCandidate>();
  const sentences = await db
    .prepare(
      `SELECT 'sentence' AS kind, id, hanzi AS text, pinyin, audio_voice AS voice, audio_model AS model FROM note_sentences
        WHERE audio_provider = 'minimax' AND audio_url IS NOT NULL AND length(hanzi) BETWEEN 4 AND 30
        ORDER BY RANDOM() LIMIT 1500`
    )
    .all<CalibrationCandidate>();
  return [...(words.results ?? []), ...(sentences.results ?? [])];
}

export interface CalibrationPlan {
  sample_size: number;
  words: number;
  sentences: number;
  /** Characters per (tone, what follows) cell in the sample. */
  cells: Record<string, number>;
  estimated_audio_ms: number;
  month_audio_ms: number;
  month_budget_ms: number;
  /** The share of the month's budget used once the run is done (estimate). */
  month_share_after: number;
  /** Set when the run would take the month past CALIBRATION_MONTH_SHARE (nothing is started). */
  skipped: string | null;
}

export function planOf(sample: readonly CalibrationClip[], monthMs: number): CalibrationPlan {
  const cells: Record<string, number> = {};
  for (const c of sample) for (const cell of clipCells(c.tones)) cells[cell] = (cells[cell] ?? 0) + 1;
  const est = sample.reduce((a, c) => a + estimateClipMs(c), 0);
  const after = (monthMs + est) / AZURE_MONTHLY_BUDGET_MS;
  return {
    sample_size: sample.length,
    words: sample.filter((c) => c.kind === 'word').length,
    sentences: sample.filter((c) => c.kind === 'sentence').length,
    cells,
    estimated_audio_ms: est,
    month_audio_ms: monthMs,
    month_budget_ms: AZURE_MONTHLY_BUDGET_MS,
    month_share_after: Math.round(after * 1000) / 1000,
    skipped:
      after > CALIBRATION_MONTH_SHARE
        ? `Skipped: this run (≈ ${Math.round(est / 60000)} min of audio) would take this month's Azure audio to ${Math.round(after * 100)}% of the budget — over the ${Math.round(CALIBRATION_MONTH_SHARE * 100)}% a calibration may use. Try a smaller sample or next month.`
        : null,
  };
}

export type CalibrationMessage = { kind: 'tone_calibration'; runId: string };

/**
 * Start a run (or, `dryRun`, only plan it): pick the sample, check the budget, store the run and queue it.
 * Returns the plan and the run id (null when dry or skipped).
 */
export async function startCalibration(
  env: Env,
  adminId: string,
  opts: { sample?: number; dryRun?: boolean; now?: Date; candidates?: CalibrationCandidate[] }
): Promise<{ plan: CalibrationPlan; run_id: string | null; sample_preview: Array<Pick<CalibrationClip, 'kind' | 'text' | 'tones'>> }> {
  const n = Math.max(1, Math.min(MAX_CALIBRATION_SAMPLE, Math.round(opts.sample ?? DEFAULT_CALIBRATION_SAMPLE)));
  const sample = pickCalibrationSample(opts.candidates ?? (await loadCandidates(env.DB)), n);
  const usage = await azureUsage(env.DB, opts.now ?? new Date());
  const plan = planOf(sample, usage.month_ms);
  const preview = sample.slice(0, 12).map((c) => ({ kind: c.kind, text: c.text, tones: c.tones }));
  if (opts.dryRun || plan.skipped || sample.length === 0) return { plan, run_id: null, sample_preview: preview };
  const id = `tcal_${crypto.randomUUID()}`;
  await env.DB.prepare(`INSERT INTO tone_calibration_runs (id, created_by, status, sample) VALUES (?, ?, 'queued', ?)`)
    .bind(id, adminId, JSON.stringify(sample))
    .run();
  if (env.RECORDING_CHECK_QUEUE && env.E2E_TEST_MODE !== 'true') await env.RECORDING_CHECK_QUEUE.send({ kind: 'tone_calibration', runId: id });
  return { plan, run_id: id, sample_preview: preview };
}

interface RunRow {
  id: string;
  created_by: string;
  status: string;
  sample: string;
  next_index: number;
  scored_n: number;
  failed_n: number;
  note: string | null;
  created_at: string;
  finished_at: string | null;
}

export interface CalibrationDeps {
  /** Render a clip as 16 kHz WAV (default: MiniMax through callProviderTTS). */
  render?: (env: Env, clip: CalibrationClip) => Promise<{ ok: true; bytes: Uint8Array } | { ok: false; retryAfterMs?: number; reason: string }>;
  assess?: (cfg: AzureConfig, audio: AzureAudio, reference: string) => Promise<PronunciationResult>;
  now?: () => Date;
  /** Re-send the run's message after a delay (default: the recording-check queue). */
  requeue?: (runId: string, delaySeconds: number) => Promise<void>;
}

async function renderWithMiniMax(env: Env, clip: CalibrationClip): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; retryAfterMs?: number; reason: string }> {
  const voice = clip.voice && !/^(zh-|en-|cmn-)/i.test(clip.voice) ? clip.voice : TTS_VOICE;
  const out = await callProviderTTS(
    env,
    'minimax',
    { text: clip.text, voice, rate: houseSpeed(env), model: clip.model && /^speech-/.test(clip.model) ? clip.model : TTS_MODEL, wav16k: true },
    { priority: 'batch' }
  );
  if (out.ok) return { ok: true, bytes: out.bytes };
  return { ok: false, retryAfterMs: out.rateLimited ? out.retryAfterMs ?? 60_000 : undefined, reason: out.reason };
}

/** Work through a run for one queue delivery. Returns what happened (logged by the consumer). */
export async function runCalibration(env: Env, runId: string, deps: CalibrationDeps = {}): Promise<string> {
  const db = env.DB;
  const run = await db.prepare(`SELECT * FROM tone_calibration_runs WHERE id = ?`).bind(runId).first<RunRow>();
  if (!run) return 'gone';
  if (run.status === 'done' || run.status === 'stopped' || run.status === 'failed') return run.status;
  const cfg = azureConfig(env);
  const finish = async (status: string, note: string | null) => {
    await db.prepare(`UPDATE tone_calibration_runs SET status = ?, note = COALESCE(?, note), finished_at = datetime('now') WHERE id = ?`).bind(status, note, runId).run();
    return status;
  };
  if (!cfg) return finish('failed', 'Azure Speech is not configured');
  let sample: CalibrationClip[];
  try {
    sample = JSON.parse(run.sample) as CalibrationClip[];
  } catch {
    return finish('failed', 'unreadable sample');
  }
  const now = deps.now ?? (() => new Date());
  const render = deps.render ?? renderWithMiniMax;
  const assess = deps.assess ?? ((c, a, r) => assessPronunciation(c, a, r));
  const requeue =
    deps.requeue ??
    (async (id: string, delaySeconds: number) => {
      await env.RECORDING_CHECK_QUEUE?.send({ kind: 'tone_calibration', runId: id }, { delaySeconds });
    });
  await db.prepare(`UPDATE tone_calibration_runs SET status = 'running' WHERE id = ?`).bind(runId).run();

  let index = run.next_index;
  let scored = run.scored_n;
  let failed = run.failed_n;
  const save = () => db.prepare(`UPDATE tone_calibration_runs SET next_index = ?, scored_n = ?, failed_n = ? WHERE id = ?`).bind(index, scored, failed, runId).run();

  for (let done = 0; index < sample.length && done < CLIPS_PER_DELIVERY; done++) {
    const clip = sample[index];
    const usage = await azureUsage(db, now());
    if (usage.month_ms + estimateClipMs(clip) > CALIBRATION_MONTH_SHARE * AZURE_MONTHLY_BUDGET_MS) {
      await save();
      return finish('stopped', `Stopped at ${index} of ${sample.length}: the month's Azure audio reached ${Math.round(CALIBRATION_MONTH_SHARE * 100)}% of the budget.`);
    }
    if (usage.last_minute >= AZURE_REQUESTS_PER_MINUTE) {
      await save();
      await requeue(runId, 30);
      return 'paced';
    }
    const rendered = await render(env, clip);
    if (!rendered.ok) {
      if (rendered.retryAfterMs != null) {
        await save();
        await requeue(runId, Math.max(10, Math.min(900, Math.round(rendered.retryAfterMs / 1000))));
        return 'tts_rate_limited';
      }
      failed++;
      index++;
      continue;
    }
    const audio = toAzureAudio(rendered.bytes);
    if ('unsupported' in audio || audio.durationMs > AZURE_PA_MAX_MS || audio.durationMs < 200) {
      failed++;
      index++;
      continue;
    }
    const id = crypto.randomUUID();
    const t = now();
    await db
      .prepare(
        `INSERT INTO pronunciation_assessments (id, user_id, audio_sha256, reference, status, audio_ms, scored_at, source, expected_tones, calibration_run_id, clip_kind)
         VALUES (?, ?, ?, ?, 'scoring', ?, ?, 'native', ?, ?, ?)`
      )
      .bind(id, run.created_by, await sha256Hex(audio.body), clip.text, audio.durationMs, t.toISOString(), clip.tones.join(' '), runId, clip.kind)
      .run();
    try {
      const r = await assess(cfg, audio, clip.text);
      await db
        .prepare(`UPDATE pronunciation_assessments SET status = 'done', recognition = ?, score = ?, fluency = ?, completeness = ?, char_scores = ? WHERE id = ?`)
        .bind(r.status, r.score, r.fluency, r.completeness, JSON.stringify(r.char_scores), id)
        .run();
      scored++;
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
      if (err instanceof AzureError && err.kind === 'rate_limited') {
        await db.prepare(`UPDATE pronunciation_assessments SET status = 'failed', scored_at = NULL, audio_ms = NULL, error = ? WHERE id = ?`).bind(message, id).run();
        await save();
        await requeue(runId, 60);
        return 'azure_busy';
      }
      await db.prepare(`UPDATE pronunciation_assessments SET status = 'failed', error = ? WHERE id = ?`).bind(message, id).run();
      if (err instanceof AzureError && err.kind === 'auth') {
        await save();
        return finish('failed', 'Azure refused the key');
      }
      failed++;
    }
    index++;
  }
  await save();
  if (index >= sample.length) return finish('done', null);
  await requeue(runId, 1);
  return 'continued';
}

export async function calibrationRunView(db: D1Database, runId?: string | null) {
  const row = runId
    ? await db.prepare(`SELECT * FROM tone_calibration_runs WHERE id = ?`).bind(runId).first<RunRow>()
    : await db.prepare(`SELECT * FROM tone_calibration_runs ORDER BY created_at DESC LIMIT 1`).first<RunRow>();
  if (!row) return null;
  let size = 0;
  try {
    size = (JSON.parse(row.sample) as unknown[]).length;
  } catch {
    size = 0;
  }
  return { id: row.id, status: row.status, sample_size: size, next_index: row.next_index, scored_n: row.scored_n, failed_n: row.failed_n, note: row.note, created_at: row.created_at, finished_at: row.finished_at };
}

// ---------------- Stats ----------------

export interface Dist {
  n: number;
  p5: number | null;
  p10: number | null;
  p25: number | null;
  median: number | null;
  mean: number | null;
}

/** Nearest-rank percentile of sorted values. */
export function percentile(sorted: readonly number[], p: number): number | null {
  if (!sorted.length) return null;
  const k = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[k];
}

export function dist(values: readonly number[]): Dist {
  const s = [...values].sort((a, b) => a - b);
  const r = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);
  return {
    n: s.length,
    p5: r(percentile(s, 5)),
    p10: r(percentile(s, 10)),
    p25: r(percentile(s, 25)),
    median: r(percentile(s, 50)),
    mean: s.length ? r(s.reduce((a, b) => a + b, 0) / s.length) : null,
  };
}

export type Position = 'single' | 'first' | 'middle' | 'last';

/** One scored character, ready to group. */
export interface ScoredChar {
  tone: number | null;
  next: ToneContext;
  position: Position;
  score: number;
  final: number | null;
  toneSuspect: boolean;
}

/** A stored row's characters, with each one's expected tone (stored tones, else Azure's lexicon). */
export function scoredChars(charScores: readonly CharScore[], expectedTones: string | null): ScoredChar[] {
  const kept = charScores.filter((c) => c.error !== 'Insertion');
  const stored = (expectedTones ?? '').trim() ? (expectedTones as string).trim().split(/\s+/).map(Number) : null;
  const aligned = stored && stored.length === kept.length ? stored : null;
  const tones = kept.map((c, i) => {
    const t = aligned?.[i] || c.final_tone || 0;
    return t >= 1 && t <= 5 ? t : null;
  });
  const out: ScoredChar[] = [];
  kept.forEach((c, i) => {
    if (c.error === 'Omission' || c.score == null) return;
    const position: Position = kept.length === 1 ? 'single' : i === 0 ? 'first' : i === kept.length - 1 ? 'last' : 'middle';
    out.push({ tone: tones[i], next: toneContextOf(tones[i + 1] ?? null), position, score: c.score, final: c.final_score ?? null, toneSuspect: !!c.tone_suspect });
  });
  return out;
}

export interface SideStats {
  rows: number;
  chars: number;
  by_tone: Record<string, Dist>;
  by_position: Record<string, Dist>;
  /** tone × what follows: "4|before_4th" … */
  by_tone_context: Record<string, Dist>;
  /** The final phoneme's score per tone (when Azure gave phonemes). */
  final_by_tone: Record<string, Dist>;
  /** Share of characters the CURRENT Fussy rule flags as `tone`, and of rows that would fail Fussy. */
  fussy_tone_flag_rate: number | null;
  fussy_fail_rate: number | null;
}

function groupDist(chars: readonly ScoredChar[], key: (c: ScoredChar) => string | null, value: (c: ScoredChar) => number | null = (c) => c.score): Record<string, Dist> {
  const m = new Map<string, number[]>();
  for (const c of chars) {
    const k = key(c);
    const v = value(c);
    if (k == null || v == null) continue;
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(v);
  }
  return Object.fromEntries([...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, dist(v)]));
}

export interface StatsRow {
  char_scores: string | null;
  expected_tones: string | null;
  recognition: string | null;
}

export function sideStats(rows: readonly StatsRow[]): SideStats {
  const all: ScoredChar[] = [];
  let flagged = 0;
  let judgedChars = 0;
  let failed = 0;
  let judged = 0;
  for (const row of rows) {
    let cs: CharScore[];
    try {
      cs = JSON.parse(row.char_scores ?? '[]') as CharScore[];
    } catch {
      continue;
    }
    const chars = scoredChars(cs, row.expected_tones);
    all.push(...chars);
    const tones = (row.expected_tones ?? '').trim() ? (row.expected_tones as string).trim().split(/\s+/).map(Number) : null;
    const result = judgeToneCheck({ status: row.recognition ?? 'Success', char_scores: cs }, 'fussy', tones);
    if (result) {
      judged++;
      if (!result.pass) failed++;
      judgedChars += result.chars.length;
      flagged += result.chars.filter((c) => c.issue === 'tone').length;
    }
  }
  const toneKey = (c: ScoredChar) => (c.tone == null ? 'unknown' : String(c.tone));
  return {
    rows: rows.length,
    chars: all.length,
    by_tone: groupDist(all, toneKey),
    by_position: groupDist(all, (c) => c.position),
    by_tone_context: groupDist(all, (c) => `${toneKey(c)}|${c.next}`),
    final_by_tone: groupDist(all, toneKey, (c) => c.final),
    fussy_tone_flag_rate: judgedChars ? Math.round((flagged / judgedChars) * 1000) / 1000 : null,
    fussy_fail_rate: judged ? Math.round((failed / judged) * 1000) / 1000 : null,
  };
}

/** At least this many native characters in a cell before a line is suggested for it. */
export const MIN_CELL_FOR_LINE = 20;

/**
 * Lines from native clips: per tone 1–4 × what follows, the 5th percentile of syllable scores (floored), never
 * under the Normal line; the final's line likewise from native finals on toned syllables. null where there is too
 * little data. The Dec 2026 run's suggestion is what `FUSSY_TONE_LINES` / `FUSSY_FINAL_SCORE` now hold.
 */
export function suggestLines(native: readonly ScoredChar[]) {
  const contexts: ToneContext[] = ['default', 'before_4th', 'before_neutral'];
  const lines: Record<string, Array<number | null>> = {};
  for (const ctx of contexts) {
    lines[ctx] = [1, 2, 3, 4].map((tone) => {
      const xs = native.filter((c) => c.tone === tone && c.next === ctx).map((c) => c.score).sort((a, b) => a - b);
      if (xs.length < MIN_CELL_FOR_LINE) return null;
      return Math.max(NORMAL_CHAR_SCORE, Math.floor(percentile(xs, 5) as number));
    });
  }
  const finals = native.filter((c) => c.tone != null && c.tone <= 4 && c.final != null).map((c) => c.final as number).sort((a, b) => a - b);
  return {
    lines,
    final_line: finals.length >= MIN_CELL_FOR_LINE ? Math.floor(percentile(finals, 5) as number) : null,
    method: 'the 5th percentile of native (MiniMax) syllable scores per tone × what follows (≥ 20 characters a cell), floored, never under the Normal line (80); final_line = the 5th percentile of native finals on toned syllables',
  };
}

export async function toneCheckStats(db: D1Database, opts: { since?: string | null; userId?: string | null; runId?: string | null } = {}) {
  const since = opts.since ?? new Date(Date.now() - 90 * 86_400_000).toISOString();
  const nativeRows = await db
    .prepare(
      `SELECT char_scores, expected_tones, recognition FROM pronunciation_assessments
        WHERE source = 'native' AND status = 'done' ${opts.runId ? 'AND calibration_run_id = ?' : ''} ORDER BY created_at DESC LIMIT 2000`
    )
    .bind(...(opts.runId ? [opts.runId] : []))
    .all<StatsRow>();
  const takeRows = await db
    .prepare(
      `SELECT char_scores, expected_tones, recognition FROM pronunciation_assessments
        WHERE source IS NULL AND status = 'done' AND created_at >= ? ${opts.userId ? 'AND user_id = ?' : ''} ORDER BY created_at DESC LIMIT 5000`
    )
    .bind(since, ...(opts.userId ? [opts.userId] : []))
    .all<StatsRow>();
  const native = nativeRows.results ?? [];
  const takes = takeRows.results ?? [];
  const nativeChars: ScoredChar[] = [];
  for (const r of native) {
    try {
      nativeChars.push(...scoredChars(JSON.parse(r.char_scores ?? '[]') as CharScore[], r.expected_tones));
    } catch {
      /* skip */
    }
  }
  return {
    current: { fussy_tone_lines: FUSSY_TONE_LINES, fussy_tone_score: FUSSY_TONE_SCORE, fussy_final_score: FUSSY_FINAL_SCORE, normal_char_score: NORMAL_CHAR_SCORE, example_line_4_before_4th: fussyToneLine(4, 4) },
    native: { ...sideStats(native), suggested: suggestLines(nativeChars) },
    takes: { since, user: opts.userId ?? null, ...sideStats(takes) },
    latest_run: await calibrationRunView(db, opts.runId ?? null),
  };
}
