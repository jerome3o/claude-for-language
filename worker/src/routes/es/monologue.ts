/**
 * 一分钟独白 — the one-minute monologue, mounted at /api/es/monologue (docs/SPANISH_APP.md "一分钟独白").
 * Behind the es router's gate (an es account only). Every row is the caller's own: her voice and her words are
 * never shown to anyone else.
 *
 *   GET    /api/es/monologue                → { monologues: [summary…] } newest first (≤ 200): id, topic_id,
 *                                              study_day, recorded_at, duration_ms, status, error, fluency,
 *                                              corrections (count), has_audio
 *   POST   /api/es/monologue                multipart: id, topic_id, study_day, recorded_at, duration_ms,
 *                                              transcript? (the phone's live text), unsure? (JSON array), `audio`
 *                                              (the take: WAV) → 201 { monologue } once analysed (200 for an id
 *                                              already analysed; 202 { monologue } while another request
 *                                              analyses it; 503/502 { error, retryable, monologue } when it
 *                                              could not be — the recording is kept, 重试 later)
 *   GET    /api/es/monologue/:id            → { monologue } (+ transcript, unsure, feedback, added)
 *   GET    /api/es/monologue/:id/audio      → the recording (owner only; never through /api/audio/*)
 *   POST   /api/es/monologue/:id/retry      a failed (or stuck) one analysed again → { monologue }
 *   POST   /api/es/monologue/:id/corrections/:i/card → 201 { note_id, deck } | 200 { note_id, already: true }
 *                                              — "＋ 加成口语卡片": correction i as a Spanish note, ONCE (claimed)
 *   DELETE /api/es/monologue/:id            → { deleted: true } (the recording and its corrections go; cards stay)
 *
 * Cost guard: POST /, /:id/retry and /:id/corrections/:i/card are in the `ai` group (costGroupFor).
 */
import { Hono, type Context } from 'hono';
import type { Env, User } from '../../types';
import {
  esMonologueTopic,
  esPcmFromWav,
  esStudyDayOrNull,
  isEsMonologueId,
  parseStoredEsFluency,
  parseStoredEsMonologueFeedback,
  ES_MONOLOGUE_MAX_BYTES,
  ES_MONOLOGUE_MAX_MS,
  ES_MONOLOGUE_TEXT_MAX,
} from '@shared/es/monologue';
import { cleanEsRolePlayUnsure } from '@shared/es/roleplay';
import { captureTime } from '@shared/es/captures';
import { sniffAudio } from '../../services/chat/media';
import { applyStoredFileHeaders } from '../../services/stored-file-headers';
import { trackServer } from '../../services/analytics/server-events';
import { analyzeEsMonologue } from '../../services/es/monologue/analyze';
import {
  claimEsMonologue,
  deleteEsMonologueRow,
  esMonologueKey,
  getEsMonologue,
  getEsMonologueAny,
  insertEsMonologue,
  listEsMonologues,
  type EsMonologueRow,
} from '../../services/es/monologue/store';
import { claimEsCorrectionCard, deleteEsCorrectionsOf, esCorrectionCards, esCorrectionId, getEsCorrection, releaseEsCorrectionCard, setEsCorrectionNote } from '../../services/es/errors/store';
import { EsCardError, makeCorrectionCard } from '../../services/es/roleplay/card';

type Ctx = Context<{ Bindings: Env }>;

const monologue = new Hono<{ Bindings: Env }>();

/** The request's background context, when there is one (route tests run without it). */
function background(c: Ctx): ExecutionContext | undefined {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

function summaryOf(row: EsMonologueRow) {
  const feedback = parseStoredEsMonologueFeedback(row.feedback_json);
  return {
    id: row.id,
    topic_id: row.topic_id,
    study_day: row.study_day,
    recorded_at: row.recorded_at,
    duration_ms: row.duration_ms,
    status: row.status,
    error: row.error,
    fluency: parseStoredEsFluency(row.fluency_json),
    corrections: feedback?.corrections.length ?? 0,
    has_audio: !!row.audio_key,
  };
}

async function detailOf(db: D1Database, row: EsMonologueRow) {
  let unsure: string[] = [];
  try {
    const v = row.unsure_json ? (JSON.parse(row.unsure_json) as unknown) : null;
    if (Array.isArray(v)) unsure = v.filter((x): x is string => typeof x === 'string');
  } catch {
    /* none */
  }
  return {
    ...summaryOf(row),
    transcript: row.transcript ?? '',
    unsure,
    feedback: parseStoredEsMonologueFeedback(row.feedback_json),
    added: await esCorrectionCards(db, row.user_id, row.id),
  };
}

/** A body announced bigger than an upload may be is refused before it is read. */
function tooBig(c: Ctx): boolean {
  const n = Number(c.req.header('Content-Length') ?? '');
  return Number.isFinite(n) && n > ES_MONOLOGUE_MAX_BYTES + 64 * 1024;
}

const TOO_LONG = '录音太长了。';

/** Runs the analysis when this request may (claimed), and answers with the row as it then is. */
async function analyseAndAnswer(c: Ctx, user: User, row: EsMonologueRow, audio: Uint8Array | null, created: boolean) {
  const token = await claimEsMonologue(c.env.DB, user.id, row.id);
  if (!token) {
    // Another request is analysing it (a double upload): the app reads it again in a moment.
    const now = (await getEsMonologue(c.env.DB, user.id, row.id)) ?? row;
    if (now.status === 'ready') return c.json({ monologue: await detailOf(c.env.DB, now) }, 200);
    return c.json({ monologue: await detailOf(c.env.DB, now) }, 202);
  }
  const result = await analyzeEsMonologue(c.env, row, token, { audio });
  const now = (await getEsMonologue(c.env.DB, user.id, row.id)) ?? row;
  const body = await detailOf(c.env.DB, now);
  void trackServer('es.monologue_analyzed', { outcome: result.ok ? 'ready' : 'failed', corrections: body.corrections, transcribed: !row.transcript }, { env: c.env, userId: user.id });
  if (!result.ok) return c.json({ error: result.error, retryable: result.retryable, monologue: body }, result.status);
  return c.json({ monologue: body }, created ? 201 : 200);
}

monologue.get('/', async (c) => {
  const user = c.get('user') as User;
  c.header('Cache-Control', 'no-store');
  const rows = await listEsMonologues(c.env.DB, user.id);
  return c.json({ monologues: rows.map(summaryOf) });
});

monologue.post('/', async (c) => {
  const user = c.get('user') as User;
  if (tooBig(c)) return c.json({ error: TOO_LONG }, 413);
  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: 'A form body is required' }, 400);
  const id = form.get('id');
  if (!isEsMonologueId(id)) return c.json({ error: 'A recording id (the phone\'s UUID) is required' }, 400);

  // A retried upload: the stored one (analysed again only if it failed). Another account's id is never revealed.
  const existing = await getEsMonologueAny(c.env.DB, id);
  if (existing && existing.user_id !== user.id) return c.json({ error: 'This id is taken' }, 409);
  if (existing?.status === 'ready') return c.json({ monologue: await detailOf(c.env.DB, existing) }, 200);
  if (existing && existing.audio_key) return analyseAndAnswer(c, user, existing, null, false);

  const topic = esMonologueTopic(form.get('topic_id'));
  if (!topic) return c.json({ error: 'Unknown topic', code: 'unknown_topic' }, 400);
  const day = esStudyDayOrNull(form.get('study_day'));
  if (!day) return c.json({ error: 'study_day must be YYYY-MM-DD' }, 400);
  const durationMs = Math.round(Number(form.get('duration_ms') ?? 0));
  if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > ES_MONOLOGUE_MAX_MS + 5_000) return c.json({ error: 'duration_ms is out of range' }, 400);

  const file = form.get('audio') as unknown;
  if (!file || typeof file !== 'object' || !('arrayBuffer' in file)) return c.json({ error: 'audio is required' }, 400);
  const bytes = new Uint8Array(await (file as Blob).arrayBuffer());
  if (bytes.byteLength === 0) return c.json({ error: 'audio is required' }, 400);
  if (bytes.byteLength > ES_MONOLOGUE_MAX_BYTES) return c.json({ error: TOO_LONG }, 413);
  // The type stored is the one the bytes show, never the one the form claims: only the recorder's WAV (16-bit PCM),
  // and only as long as a monologue can be — and about as long as the phone says.
  const pcm = sniffAudio(bytes) === 'audio/wav' ? esPcmFromWav(bytes) : null;
  if (!pcm) return c.json({ error: 'Unsupported audio type (a 16-bit PCM WAV is expected)' }, 415);
  const audioMs = Math.round((pcm.samples.length * 1000) / pcm.sampleRate);
  if (audioMs > ES_MONOLOGUE_MAX_MS + 5_000) return c.json({ error: TOO_LONG }, 413);
  if (Math.abs(audioMs - durationMs) > Math.max(2_000, durationMs * 0.1)) return c.json({ error: 'duration_ms does not match the recording', code: 'bad_duration' }, 400);
  const mime = 'audio/wav';

  const rawText = form.get('transcript');
  const transcript = typeof rawText === 'string' ? rawText.replace(/\s+/g, ' ').trim().slice(0, ES_MONOLOGUE_TEXT_MAX) : '';
  let unsureRaw: unknown = [];
  try {
    const u = form.get('unsure');
    unsureRaw = typeof u === 'string' && u ? JSON.parse(u) : [];
  } catch {
    unsureRaw = [];
  }
  const unsure = transcript ? cleanEsRolePlayUnsure(unsureRaw, transcript) : [];

  const key = esMonologueKey(user.id, id, 'wav');
  await c.env.AUDIO_BUCKET.put(key, bytes, { httpMetadata: { contentType: mime } });
  const dropAudio = () => c.env.AUDIO_BUCKET.delete(key).catch(() => undefined);
  try {
    await insertEsMonologue(c.env.DB, {
    id,
    user_id: user.id,
    topic_id: topic.id,
    study_day: day,
    recorded_at: captureTime(form.get('recorded_at')),
    duration_ms: durationMs,
    audio_key: key,
    audio_mime: mime,
    transcript: transcript || null,
    unsure_json: unsure.length ? JSON.stringify(unsure) : null,
    });
  } catch (err) {
    // Nothing points at the recording: it goes (never an orphan in R2).
    await dropAudio();
    throw err;
  }
  const row = await getEsMonologue(c.env.DB, user.id, id);
  // Not inserted (another account took the id meanwhile — its key is under ITS user, never this one): the recording goes.
  if (!row) {
    await dropAudio();
    return c.json({ error: 'This id is taken' }, 409);
  }
  return analyseAndAnswer(c, user, row, bytes, true);
});

monologue.get('/:id', async (c) => {
  const user = c.get('user') as User;
  c.header('Cache-Control', 'no-store');
  const row = await getEsMonologue(c.env.DB, user.id, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  return c.json({ monologue: await detailOf(c.env.DB, row) });
});

monologue.get('/:id/audio', async (c) => {
  const user = c.get('user') as User;
  const row = await getEsMonologue(c.env.DB, user.id, c.req.param('id'));
  if (!row?.audio_key) return c.json({ error: 'Not found' }, 404);
  const obj = await c.env.AUDIO_BUCKET.get(row.audio_key);
  if (!obj) return c.json({ error: 'Not found' }, 404);
  const headers = new Headers();
  applyStoredFileHeaders(headers, { contentType: obj.httpMetadata?.contentType ?? row.audio_mime, fallbackType: 'audio/wav' });
  headers.set('Cache-Control', 'private, max-age=3600');
  headers.set('Content-Length', String(obj.size));
  return new Response(obj.body, { headers });
});

monologue.post('/:id/retry', async (c) => {
  const user = c.get('user') as User;
  const row = await getEsMonologue(c.env.DB, user.id, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  if (row.status === 'ready') return c.json({ monologue: await detailOf(c.env.DB, row) });
  return analyseAndAnswer(c, user, row, null, false);
});

monologue.post('/:id/corrections/:index/card', async (c) => {
  const user = c.get('user') as User;
  const row = await getEsMonologue(c.env.DB, user.id, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  const index = Number(c.req.param('index'));
  if (!Number.isInteger(index) || index < 0) return c.json({ error: 'No such correction', code: 'no_correction' }, 404);
  const cid = esCorrectionId('monologue', row.id, index);
  const correction = await getEsCorrection(c.env.DB, user.id, cid);
  if (!correction) return c.json({ error: 'No such correction', code: 'no_correction' }, 404);
  if (correction.note_id) return c.json({ note_id: correction.note_id, already: true });
  // Claimed once: a double tap / a retry after a lost answer gets the card already made.
  if (!(await claimEsCorrectionCard(c.env.DB, user.id, cid))) {
    const now = await getEsCorrection(c.env.DB, user.id, cid);
    return c.json({ note_id: now?.note_id ?? null, already: true });
  }
  try {
    const { noteId, deck } = await makeCorrectionCard(c.env, user, correction, background(c));
    await setEsCorrectionNote(c.env.DB, user.id, cid, noteId);
    return c.json({ note_id: noteId, deck }, 201);
  } catch (err) {
    await releaseEsCorrectionCard(c.env.DB, user.id, cid);
    if (err instanceof EsCardError) return c.json({ error: err.message, retryable: err.retryable }, err.status);
    throw err;
  }
});

monologue.delete('/:id', async (c) => {
  const user = c.get('user') as User;
  const row = await getEsMonologue(c.env.DB, user.id, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  if (row.audio_key) await c.env.AUDIO_BUCKET.delete(row.audio_key);
  await deleteEsCorrectionsOf(c.env.DB, user.id, row.id);
  await deleteEsMonologueRow(c.env.DB, user.id, row.id);
  return c.json({ deleted: true });
});

export default monologue;
