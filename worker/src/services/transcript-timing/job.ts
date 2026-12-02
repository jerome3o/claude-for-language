/**
 * Checking a transcript's timing (docs/PODCASTS.md / docs/WATCH.md "Checking the timing"): an
 * ADMIN job on audio-lesson-queue (`{ kind: 'timing_check', checkId }`), resumable — the row's
 * `result_json` is the checkpoint, every delivery checks what is left and re-enqueues itself.
 *
 * For a sample of lines spread evenly over the episode / video (compare.ts `pickSamples`):
 * - podcast: the line's audio is CUT out of the R2 copy the app plays (whole MP3 frames from
 *   `start_ms` to `end_ms`, no padding; mp3-index.ts) and transcribed again (Soniox async, else
 *   Workers AI Whisper) → `heard` + `similarity`; then a wider window around where the line is
 *   expected (±4 s, then ±20 s, centred on the offset found so far) with token times → `offset_ms`
 *   (where the stored words are actually heard). Also the file's facts (VBR? Xing table?) and, per
 *   sample, how far a player that seeks by bitrate arithmetic would land (`seek_error_ms`).
 * - video: Gemini reads exactly [start, end] of the public YouTube URL (`video_metadata` offsets —
 *   we never download YouTube media) → `heard`; then a ±5 s window with timestamps → `offset_ms`.
 * The summary fits a line through the offsets: aligned / constant offset / drifting / unreliable.
 */
import type { Env } from '../../types';
import { geminiGenerateContent, GeminiError, GEMINI_FLASH_MODELS, leastThinking, type FetchLike } from '../gemini';
import { sonioxAsyncTokens } from '../calls/transcribe';
import { bytesToBase64 } from '../audio';
import { parseSegments, getEpisode } from '../podcasts/store';
import { getVideo, parseLines } from '../watch/store';
import { parseGeminiWatchLines, youtubeWatchUrl } from '@shared/watch';
import {
  estimateOffset,
  hanOnly,
  heardChars,
  pickSamples,
  summarizeTiming,
  textSimilarity,
  type HeardToken,
  type TimingSample,
  type TimingSummary,
} from './compare';
import { clipRange, describeMp3, indexMp3, NotMp3Error, seekErrorMs, type Mp3Index } from './mp3-index';

export type TimingKind = 'podcast' | 'video';
export type TimingCheckStatus = 'queued' | 'running' | 'done' | 'failed';

export interface TimingCheckMessage {
  kind: 'timing_check';
  checkId: string;
}

export interface TimingCheckRow {
  id: string;
  kind: TimingKind;
  target_id: string;
  samples: number;
  status: TimingCheckStatus;
  progress: string | null;
  attempts: number;
  result_json: string | null;
  error: string | null;
  requested_by: string | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
}

/** A sample of a podcast also says where a bitrate-arithmetic seek would land (ms, + = audio later than reported). */
export type CheckSample = TimingSample & { seek_error_ms?: { cbr: number; toc: number | null } };

export interface TimingResult {
  kind: TimingKind;
  target_id: string;
  title: string | null;
  duration_ms: number | null;
  /** Who re-transcribed: soniox | whisper | gemini | fake. */
  provider: string | null;
  /** The indices picked (segment / line `i`). */
  picked: number[];
  samples: CheckSample[];
  /** Podcasts: the MP3's facts (VBR, Xing table, bitrates, what a CBR player thinks the length is). */
  file?: ReturnType<typeof describeMp3> | { format: string; note: string } | null;
  /** Podcasts: the worst seek error of a bitrate-arithmetic / Xing-table player over the samples. */
  player_seek?: { cbr_max_abs_ms: number; cbr_at_end_ms: number; toc_max_abs_ms: number | null; note: string } | null;
  summary?: TimingSummary;
}

export const DEFAULT_SAMPLES = 12;
export const MAX_SAMPLES = 40;
const SOFT_DEADLINE_MS = 3 * 60 * 1000;
const MAX_ATTEMPTS = 3;
/** The offset search windows (ms each side of where the line is expected). */
export const NEAR_WINDOW_MS = 4000;
export const FAR_WINDOW_MS = 20_000;
export const VIDEO_WINDOW_MS = 5000;

// ---------------------------------------------------------------- D1

export async function createTimingCheck(db: D1Database, kind: TimingKind, targetId: string, samples: number, userId: string | null): Promise<TimingCheckRow> {
  const id = `ttc_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  await db
    .prepare(`INSERT INTO transcript_timing_checks (id, kind, target_id, samples, status, progress, requested_by) VALUES (?, ?, ?, ?, 'queued', 'Waiting to start…', ?)`)
    .bind(id, kind, targetId, samples, userId)
    .run();
  return (await getTimingCheck(db, id))!;
}

export async function getTimingCheck(db: D1Database, id: string): Promise<TimingCheckRow | null> {
  return (await db.prepare('SELECT * FROM transcript_timing_checks WHERE id = ?').bind(id).first<TimingCheckRow>()) ?? null;
}

export async function listTimingChecks(db: D1Database, filter: { kind?: TimingKind; targetId?: string; limit?: number } = {}): Promise<TimingCheckRow[]> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (filter.kind) {
    where.push('kind = ?');
    binds.push(filter.kind);
  }
  if (filter.targetId) {
    where.push('target_id = ?');
    binds.push(filter.targetId);
  }
  const sql = `SELECT * FROM transcript_timing_checks ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC, id DESC LIMIT ?`;
  const res = await db.prepare(sql).bind(...binds, Math.min(100, filter.limit ?? 20)).all<TimingCheckRow>();
  return res.results ?? [];
}

async function updateCheck(db: D1Database, id: string, fields: Partial<Omit<TimingCheckRow, 'id'>>): Promise<void> {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  await db
    .prepare(`UPDATE transcript_timing_checks SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
    .bind(...keys.map((k) => (fields as Record<string, unknown>)[k] ?? null), id)
    .run();
}

export function parseResult(raw: string | null): TimingResult | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as TimingResult;
  } catch {
    return null;
  }
}

/** The check as the API / MCP tool returns it. */
export function timingCheckView(row: TimingCheckRow): Record<string, unknown> {
  const r = parseResult(row.result_json);
  return {
    id: row.id,
    kind: row.kind,
    target_id: row.target_id,
    status: row.status,
    progress: row.progress,
    error: row.error,
    samples_requested: row.samples,
    created_at: row.created_at,
    finished_at: row.finished_at,
    title: r?.title ?? null,
    duration_ms: r?.duration_ms ?? null,
    provider: r?.provider ?? null,
    summary: r?.summary ?? null,
    file: r?.file ?? null,
    player_seek: r?.player_seek ?? null,
    samples: r?.samples ?? [],
  };
}

// ---------------------------------------------------------------- the re-transcribers

/** One cut of audio → what was heard, with token times in ms FROM THE START OF THE CUT when the provider gives them. */
export type ClipTranscriber = (bytes: Uint8Array, mime: string, clip: { startMs: number; endMs: number }) => Promise<{ text: string; tokens: HeardToken[] | null }>;

/** A Watch video's clip: exactly what is said in [startMs, endMs] / the lines of a window with their times (absolute ms). */
export interface VideoClipReader {
  name: string;
  exact(videoId: string, startMs: number, endMs: number): Promise<string>;
  timed(videoId: string, startMs: number, endMs: number): Promise<Array<{ start_ms: number; end_ms: number; zh: string }>>;
}

export function sonioxClipTranscriber(apiKey: string): ClipTranscriber {
  return async (bytes, mime) => {
    const tokens = await sonioxAsyncTokens(apiKey, bytes, mime, { filename: 'clip.mp3', pollMs: { first: 500, later: 1500 } });
    const heard = tokens.filter((t) => typeof t?.text === 'string' && Number.isFinite(t.start_ms));
    return { text: heard.map((t) => t.text).join('').trim(), tokens: heard.map((t) => ({ text: t.text, start_ms: t.start_ms, end_ms: t.end_ms })) };
  };
}

/** Workers AI Whisper: its segments' times only (each segment's characters spread over it), so offsets are coarse. */
export function whisperClipTranscriber(env: Pick<Env, 'AI'>): ClipTranscriber {
  return async (bytes) => {
    const res = (await env.AI.run('@cf/openai/whisper-large-v3-turbo' as never, {
      audio: bytesToBase64(bytes),
      language: 'zh',
      initial_prompt: '以下是普通话的句子，用简体字。',
      condition_on_previous_text: false,
    } as never)) as { text?: string; segments?: Array<{ start?: number; end?: number; text?: string }> };
    const segs = (res.segments ?? []).filter((s) => (s.text ?? '').trim());
    return {
      text: (res.text ?? segs.map((s) => s.text).join('')).trim(),
      tokens: segs.length ? segs.map((s) => ({ text: s.text ?? '', start_ms: (Number(s.start) || 0) * 1000, end_ms: (Number(s.end) || Number(s.start) || 0) * 1000 })) : null,
    };
  };
}

const VERIFY_LINES_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: { start: { type: 'STRING' }, end: { type: 'STRING' }, zh: { type: 'STRING' } },
    required: ['start', 'end', 'zh'],
    propertyOrdering: ['start', 'end', 'zh'],
  },
};

function clock(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
}

/** Gemini reading the public YouTube URL at clipping offsets (sub-second), 2 frames a second. */
export function geminiVideoClipReader(apiKey: string, fetchImpl?: FetchLike): VideoClipReader {
  let fpsOk = true;
  const call = async (videoId: string, startMs: number, endMs: number, prompt: string, schema: unknown): Promise<string> => {
    const run = async (withFps: boolean) => {
      const meta: Record<string, unknown> = { start_offset: `${(Math.max(0, startMs) / 1000).toFixed(1)}s`, end_offset: `${(endMs / 1000).toFixed(1)}s` };
      if (withFps) meta.fps = 2;
      return geminiGenerateContent<{ candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }>({
        apiKey,
        models: GEMINI_FLASH_MODELS,
        fetch: fetchImpl,
        label: 'transcript timing check',
        body: (m) => {
          const thinkingConfig = leastThinking(m);
          return {
            contents: [{ parts: [{ file_data: { file_uri: youtubeWatchUrl(videoId) }, video_metadata: meta }, { text: prompt }] }],
            generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: schema, mediaResolution: 'MEDIA_RESOLUTION_LOW', maxOutputTokens: 4096, ...(thinkingConfig ? { thinkingConfig } : {}) },
          };
        },
      });
    };
    let out;
    try {
      out = await run(fpsOk);
    } catch (err) {
      if (fpsOk && err instanceof GeminiError && err.status === 400 && /fps/i.test(err.googleMessage)) {
        fpsOk = false;
        out = await run(false);
      } else throw err;
    }
    return out.data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  };
  return {
    name: 'gemini',
    async exact(videoId, startMs, endMs) {
      const prompt = `This is a short clip (${clock(startMs)}–${clock(endMs)}) of a Chinese TV drama on YouTube. Write exactly the Chinese that is spoken in THIS clip — or, when the video shows burned-in Chinese subtitles, the subtitle text shown while it plays. Only what is in the clip: if a line is cut off at the clip's start or end, write only the part inside the clip; nothing before or after it. Simplified characters, no pinyin, no translation. If nothing is said, return an empty string.`;
      const text = await call(videoId, startMs, endMs, prompt, { type: 'OBJECT', properties: { zh: { type: 'STRING' } }, required: ['zh'] });
      try {
        const v = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '')) as { zh?: unknown };
        return typeof v.zh === 'string' ? v.zh : '';
      } catch {
        return text;
      }
    },
    async timed(videoId, startMs, endMs) {
      const prompt = `This is the part of a Chinese TV drama on YouTube from ${clock(startMs)} to ${clock(endMs)} (times of the whole video). List every line of dialogue in it with exact times: start, end as "MM:SS.s" counted from the START OF THE WHOLE VIDEO (not from the start of this part), to a tenth of a second — when the line is SPOKEN (the audio), not when a subtitle appears. zh = the line in simplified Chinese (copy burned-in subtitles when there are any). No pinyin, no translation.`;
      const text = await call(videoId, startMs, endMs, prompt, VERIFY_LINES_SCHEMA);
      return parseGeminiWatchLines(text, { start_ms: Math.max(0, startMs), end_ms: endMs });
    },
  };
}

/**
 * E2E_TEST_MODE / tests: "hears" the stored lines at their own times shifted by `offsetAt(ms)`
 * (an injected constant offset or drift), from the cut's real start / end.
 */
export function standInClipTranscriber(lines: ReadonlyArray<{ start_ms: number; end_ms: number; text: string }>, offsetAt: (ms: number) => number = () => 0): ClipTranscriber {
  return async (_bytes, _mime, clip) => {
    const tokens: HeardToken[] = [];
    for (const l of lines) {
      // Like Soniox: each character a token, punctuation takes no time.
      const chars = [...l.text];
      const spoken = chars.filter((ch) => hanOnly(ch)).length;
      const step = (l.end_ms - l.start_ms) / Math.max(1, spoken);
      let k = 0;
      for (const ch of chars) {
        const isHan = !!hanOnly(ch);
        const at = l.start_ms + step * k;
        const heardAt = at + offsetAt(at);
        const len = isHan ? step : 0;
        if (heardAt >= clip.startMs && heardAt + len <= clip.endMs + 1) tokens.push({ text: ch, start_ms: heardAt - clip.startMs, end_ms: heardAt - clip.startMs + len });
        if (isHan) k++;
      }
    }
    tokens.sort((a, b) => a.start_ms - b.start_ms);
    return { text: tokens.map((t) => t.text).join(''), tokens };
  };
}

export function standInVideoReader(lines: ReadonlyArray<{ start_ms: number; end_ms: number; zh: string }>, offsetAt: (ms: number) => number = () => 0): VideoClipReader {
  const t = standInClipTranscriber(lines.map((l) => ({ ...l, text: l.zh })), offsetAt);
  return {
    name: 'fake',
    async exact(_v, startMs, endMs) {
      return (await t(new Uint8Array(), 'video', { startMs, endMs })).text;
    },
    async timed(_v, startMs, endMs) {
      const heard = await t(new Uint8Array(), 'video', { startMs, endMs });
      return (heard.tokens ?? []).map((k) => ({ start_ms: startMs + k.start_ms, end_ms: startMs + k.end_ms, zh: k.text }));
    },
  };
}

// ---------------------------------------------------------------- the job

export interface TimingJobDeps {
  /** Podcasts: the re-transcriber (default Soniox, else Whisper; the stand-in in E2E mode). */
  transcriber?: ClipTranscriber | null;
  transcriberName?: string;
  /** Videos: the clip reader (default Gemini; the stand-in in E2E mode). */
  videoReader?: VideoClipReader | null;
  requeue?: (msg: TimingCheckMessage, delaySeconds: number) => Promise<void>;
  now?: () => number;
}

export type TimingJobOutcome = 'done' | 'continue' | 'waiting' | 'failed' | 'skipped';

function reason(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).replace(/\s+/g, ' ').slice(0, 300) || 'unknown error';
}

/** Where the next sample's wider window is centred: the latest offsets' trend (or 0). */
export function predictedOffset(done: readonly TimingSample[], atMs: number): number {
  const pts = done.filter((s) => typeof s.offset_ms === 'number').sort((a, b) => a.start_ms - b.start_ms);
  if (!pts.length) return 0;
  const last = pts[pts.length - 1];
  if (pts.length < 2) return last.offset_ms as number;
  const prev = pts[pts.length - 2];
  const dt = last.start_ms - prev.start_ms;
  if (dt <= 0) return last.offset_ms as number;
  const slope = ((last.offset_ms as number) - (prev.offset_ms as number)) / dt;
  return Math.round((last.offset_ms as number) + slope * (atMs - last.start_ms));
}

/** Run what is left of one timing check. Never throws for a check failure (written to the row). */
export async function runTimingCheckJob(env: Env, checkId: string, deps: TimingJobDeps = {}): Promise<TimingJobOutcome> {
  const now = deps.now ?? Date.now;
  const started = now();
  const requeue = deps.requeue ?? (async (msg, delaySeconds) => {
    await env.AUDIO_LESSON_QUEUE.send(msg as never, delaySeconds > 0 ? { delaySeconds } : undefined);
  });
  const row = await getTimingCheck(env.DB, checkId);
  if (!row || row.status === 'done' || row.status === 'failed') return 'skipped';
  const again = async (delaySeconds: number): Promise<TimingJobOutcome> => {
    await requeue({ kind: 'timing_check', checkId }, delaySeconds);
    return delaySeconds > 0 ? 'waiting' : 'continue';
  };
  const fail = async (err: unknown, permanent = false): Promise<TimingJobOutcome> => {
    const attempts = row.attempts + 1;
    const why = reason(err);
    console.error(`[timing-check] ${checkId} failed (attempt ${attempts}):`, why);
    if (permanent || attempts >= MAX_ATTEMPTS) {
      await updateCheck(env.DB, checkId, { status: 'failed', error: why, attempts, progress: null, finished_at: new Date(now()).toISOString() });
      return 'failed';
    }
    await updateCheck(env.DB, checkId, { attempts, error: why });
    return again(30 * attempts);
  };
  const fake = env.E2E_TEST_MODE === 'true';
  let result = parseResult(row.result_json);
  const save = async (r: TimingResult, progress: string) => {
    await updateCheck(env.DB, checkId, { status: 'running', result_json: JSON.stringify(r), progress, error: null });
  };

  try {
    if (row.kind === 'podcast') {
      const ep = await getEpisode(env.DB, row.target_id);
      if (!ep) return fail(new Error('No such podcast episode'), true);
      const segments = parseSegments(ep.segments_json);
      if (!segments.length) return fail(new Error('This episode has no segments yet'), true);
      if (!ep.audio_key) return fail(new Error("This episode's audio copy is gone (deleted from storage)"), true);
      const transcriber =
        deps.transcriber !== undefined
          ? deps.transcriber
          : fake
            ? standInClipTranscriber(segments)
            : (env.SONIOX_API_KEY || '').trim()
              ? sonioxClipTranscriber(env.SONIOX_API_KEY!.trim())
              : env.AI
                ? whisperClipTranscriber(env)
                : null;
      const providerName = deps.transcriberName ?? (deps.transcriber !== undefined ? 'custom' : fake ? 'fake' : (env.SONIOX_API_KEY || '').trim() ? 'soniox' : 'whisper');
      if (!transcriber) return fail(new Error('No transcription provider is configured (SONIOX_API_KEY or Workers AI)'), true);
      if (ep.audio_mime && !/mpeg|mp3/i.test(ep.audio_mime) && !/\.mp3$/.test(ep.audio_key)) {
        return fail(new Error(`Only MP3 episodes can be cut and checked (this one is ${ep.audio_mime}); see docs/PODCASTS.md "Checking the timing"`), true);
      }
      if (!result) {
        result = { kind: 'podcast', target_id: ep.id, title: ep.title, duration_ms: ep.duration_ms, provider: providerName, picked: pickSamples(segments, row.samples), samples: [] };
      }
      await updateCheck(env.DB, checkId, { status: 'running', progress: 'Reading the audio file…' });
      const obj = await env.AUDIO_BUCKET.get(ep.audio_key);
      if (!obj) return fail(new Error("The episode's audio copy is missing from storage"), true);
      let ix: Mp3Index;
      try {
        ix = await indexMp3(obj.body);
      } catch (err) {
        if (err instanceof NotMp3Error) return fail(err, true);
        throw err;
      }
      result.file = describeMp3(ix);
      const mime = ep.audio_mime || 'audio/mpeg';
      const cut = async (startMs: number, endMs: number) => {
        const range = clipRange(ix, startMs, endMs);
        const part = await env.AUDIO_BUCKET.get(ep.audio_key!, { range: { offset: range.byteStart, length: range.byteEnd - range.byteStart } });
        if (!part) throw new Error('The audio copy went missing');
        return { range, bytes: new Uint8Array(await part.arrayBuffer()) };
      };
      for (const i of result.picked) {
        if (result.samples.some((s) => s.index === i)) continue;
        if (now() - started > SOFT_DEADLINE_MS) {
          await save(result, `Checked ${result.samples.length} of ${result.picked.length}…`);
          return again(0);
        }
        const seg = segments[i];
        const sample: CheckSample = { index: i, start_ms: seg.start_ms, end_ms: seg.end_ms, stored: seg.text, heard: null, similarity: null, offset_ms: null, offset_coverage: null, window: null, seek_error_ms: seekErrorMs(ix, seg.start_ms) };
        try {
          const exact = await cut(seg.start_ms, seg.end_ms);
          const heard = await transcriber(exact.bytes, mime, { startMs: exact.range.startMs, endMs: exact.range.endMs });
          sample.heard = heard.text;
          sample.similarity = Math.round(textSimilarity(seg.text, heard.text) * 100) / 100;
          const centre = predictedOffset(result.samples, seg.start_ms);
          for (const pad of [NEAR_WINDOW_MS, FAR_WINDOW_MS]) {
            const w = await cut(Math.max(0, seg.start_ms + centre - pad), seg.end_ms + centre + pad);
            const wide = await transcriber(w.bytes, mime, { startMs: w.range.startMs, endMs: w.range.endMs });
            sample.window = [Math.round(w.range.startMs), Math.round(w.range.endMs)];
            if (!wide.tokens) break;
            const est = estimateOffset(seg, heardChars(wide.tokens.map((t) => ({ ...t, start_ms: t.start_ms + w.range.startMs, end_ms: t.end_ms + w.range.startMs }))));
            sample.offset_coverage = Math.round(est.coverage * 100) / 100;
            if (est.offset_ms !== null) {
              sample.offset_ms = est.offset_ms;
              break;
            }
          }
        } catch (err) {
          sample.error = reason(err);
        }
        result.samples.push(sample);
        result.samples.sort((a, b) => a.start_ms - b.start_ms);
        await save(result, `Checked ${result.samples.length} of ${result.picked.length}…`);
      }
      result.player_seek = playerSeekSummary(result.samples, ix);
    } else {
      const v = await getVideo(env.DB, row.target_id);
      if (!v) return fail(new Error('No such Watch video'), true);
      const lines = parseLines(v.lines_json);
      if (!lines.length) return fail(new Error('This video has no transcript lines yet'), true);
      const reader =
        deps.videoReader !== undefined ? deps.videoReader : fake ? standInVideoReader(lines) : (env.GEMINI_API_KEY || '').trim() ? geminiVideoClipReader(env.GEMINI_API_KEY!.trim()) : null;
      if (!reader) return fail(new Error('GEMINI_API_KEY is not configured'), true);
      if (!result) {
        result = {
          kind: 'video',
          target_id: v.id,
          title: v.title,
          duration_ms: v.duration_ms,
          provider: reader.name,
          picked: pickSamples(lines.map((l) => ({ start_ms: l.start_ms, text: l.zh })), row.samples),
          samples: [],
        };
      }
      for (const i of result.picked) {
        if (result.samples.some((s) => s.index === i)) continue;
        if (now() - started > SOFT_DEADLINE_MS) {
          await save(result, `Checked ${result.samples.length} of ${result.picked.length}…`);
          return again(0);
        }
        const line = lines[i];
        const sample: CheckSample = { index: i, start_ms: line.start_ms, end_ms: line.end_ms, stored: line.zh, heard: null, similarity: null, offset_ms: null, offset_coverage: null, window: null };
        try {
          sample.heard = await reader.exact(v.id, line.start_ms, line.end_ms);
          sample.similarity = Math.round(textSimilarity(line.zh, sample.heard) * 100) / 100;
          const centre = predictedOffset(result.samples, line.start_ms);
          const w: [number, number] = [Math.max(0, line.start_ms + centre - VIDEO_WINDOW_MS), line.end_ms + centre + VIDEO_WINDOW_MS];
          const timed = await reader.timed(v.id, w[0], w[1]);
          sample.window = w;
          const est = estimateOffset({ start_ms: line.start_ms, end_ms: line.end_ms, text: line.zh }, heardChars(timed.map((l) => ({ text: l.zh, start_ms: l.start_ms, end_ms: l.end_ms }))));
          sample.offset_coverage = Math.round(est.coverage * 100) / 100;
          sample.offset_ms = est.offset_ms;
        } catch (err) {
          sample.error = reason(err);
        }
        result.samples.push(sample);
        result.samples.sort((a, b) => a.start_ms - b.start_ms);
        await save(result, `Checked ${result.samples.length} of ${result.picked.length}…`);
      }
    }
  } catch (err) {
    if (result) await updateCheck(env.DB, checkId, { result_json: JSON.stringify(result) });
    return fail(err);
  }

  result.summary = summarizeTiming(result.samples);
  await updateCheck(env.DB, checkId, { status: 'done', result_json: JSON.stringify(result), progress: null, error: null, finished_at: new Date(now()).toISOString() });
  console.log(`[timing-check] ${checkId} ${row.kind} ${row.target_id}: ${result.summary.verdict} (${result.summary.explanation})`);
  return 'done';
}

function playerSeekSummary(samples: readonly CheckSample[], ix: Mp3Index): TimingResult['player_seek'] {
  const cbr = samples.map((s) => s.seek_error_ms?.cbr ?? 0);
  const toc = samples.map((s) => s.seek_error_ms?.toc).filter((x): x is number => typeof x === 'number');
  const end = seekErrorMs(ix, Math.max(0, ix.offsets.length * ix.frameMs - 5000));
  const cbrMax = cbr.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  const tocMax = toc.length ? toc.reduce((m, x) => Math.max(m, Math.abs(x)), 0) : null;
  const note = ix.xing?.toc
    ? `A player seeking by the Xing table lands up to ${tocMax ?? 0} ms off at the samples; the Lab player indexes the frames and lands exactly.`
    : `A player seeking by bitrate arithmetic (Android MediaPlayer on an MP3 with no seek table) lands up to ${cbrMax} ms off at the samples and ${end.cbr} ms near the end (+ = the speech is ahead of the text); the Lab player indexes the frames and lands exactly.`;
  return { cbr_max_abs_ms: cbrMax, cbr_at_end_ms: end.cbr, toc_max_abs_ms: tocMax, note };
}
