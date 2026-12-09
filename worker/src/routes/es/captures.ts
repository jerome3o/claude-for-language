/**
 * 「我没说出口的话」What I couldn't say — mounted at /api/es/captures (docs/SPANISH_APP.md "What I couldn't
 * say"). Behind the es router's gate (an es account only). Every row is the caller's own: a capture is
 * her own words and is never shown to anyone else.
 *
 *   GET    /api/es/captures                → { captures: [{ id, text, source, captured_at, status, spanish,
 *                                              meaning, explanation, note_id, audio_url, used_at, error }] }
 *                                              newest first (at most 300)
 *   POST   /api/es/captures                { id, text, source?, captured_at? } (JSON), or multipart with
 *                                              `audio` (said in Chinese, no text yet: transcribed here) →
 *                                              201 { capture } (200 when this id was uploaded already).
 *                                              Queues the es-jobs `capture` job: Claude's Spanish version →
 *                                              a note in "我没说出口的话" → its speaking card bumped
 *   POST   /api/es/captures/transcribe      multipart `audio` → { text } (Mandarin; the audio is not kept)
 *   PUT    /api/es/captures/:id/used        { used: boolean, used_at? } → { capture } (✓ 用上了)
 *   POST   /api/es/captures/:id/retry       a failed one → pending again, queued → { capture }
 *   DELETE /api/es/captures/:id             → { deleted: true } (the card made from it stays)
 *
 * Cost guard: POST /, /transcribe and /:id/retry are in the `ai` group (costGroupFor).
 */
import { Hono } from 'hono';
import type { Env } from '../../types';
import { captureTextProblem, captureTime, cleanCaptureText, isCaptureId, parseCaptureSource } from '@shared/es/captures';
import { enqueueEsCapture } from '../../services/es/jobs';
import { deleteCapture, getCaptureOut, getCaptureRow, insertCapture, listCaptures, resetFailedCapture, setCaptureUsed } from '../../services/es/captures/store';
import { audioFrom, MAX_CAPTURE_AUDIO_BYTES, transcribeCaptureAudio } from '../../services/es/captures/transcribe';
import { trackServer } from '../../services/analytics/server-events';

const captures = new Hono<{ Bindings: Env }>();

/** The request's background context, when there is one (route tests run without it). */
function background(c: { executionCtx: ExecutionContext }): ExecutionContext | undefined {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

const TRANSCRIBE_FAILED = '没听清，请再说一遍或直接打字。';

captures.get('/', async (c) => {
  const user = c.get('user');
  c.header('Cache-Control', 'no-store');
  return c.json({ captures: await listCaptures(c.env.DB, user.id) });
});

captures.post('/transcribe', async (c) => {
  const form = await c.req.formData().catch(() => null);
  const audio = form ? await audioFrom(form) : null;
  if (!audio || audio.bytes.byteLength === 0) return c.json({ error: 'audio is required' }, 400);
  if (audio.bytes.byteLength > MAX_CAPTURE_AUDIO_BYTES) return c.json({ error: '录音太长了。' }, 413);
  try {
    const text = await transcribeCaptureAudio(c.env, audio.bytes, audio.mime);
    if (!text) return c.json({ error: TRANSCRIBE_FAILED, retryable: true }, 422);
    return c.json({ text });
  } catch (err) {
    console.error('[es-captures] transcription failed:', err instanceof Error ? err.message : err);
    return c.json({ error: TRANSCRIBE_FAILED, retryable: true }, 502);
  }
});

captures.post('/', async (c) => {
  const user = c.get('user');
  const isForm = (c.req.header('Content-Type') ?? '').toLowerCase().startsWith('multipart/');
  let id: unknown;
  let text: unknown;
  let source: unknown;
  let capturedAt: unknown;
  let audio: { bytes: Uint8Array; mime: string } | null = null;
  if (isForm) {
    const form = await c.req.formData().catch(() => null);
    if (!form) return c.json({ error: 'A form body is required' }, 400);
    id = form.get('id');
    text = form.get('text');
    source = form.get('source') ?? 'spoken';
    capturedAt = form.get('captured_at');
    audio = await audioFrom(form);
  } else {
    const body = await c.req.json<Record<string, unknown>>().catch(() => null);
    if (!body) return c.json({ error: 'A JSON body is required' }, 400);
    ({ id, text, source, captured_at: capturedAt } = body);
  }
  if (!isCaptureId(id)) return c.json({ error: 'A capture id (the device\'s UUID) is required' }, 400);

  // A retried upload: the stored one, nothing queued again. Another account's id is never revealed.
  const existing = await getCaptureRow(c.env.DB, id);
  if (existing) {
    if (existing.user_id !== user.id) return c.json({ error: 'This id is taken' }, 409);
    return c.json({ capture: await getCaptureOut(c.env.DB, user.id, id) }, 200);
  }

  let words = cleanCaptureText(text);
  if (!words && audio) {
    if (audio.bytes.byteLength > MAX_CAPTURE_AUDIO_BYTES) return c.json({ error: '录音太长了。' }, 413);
    try {
      words = await transcribeCaptureAudio(c.env, audio.bytes, audio.mime);
    } catch (err) {
      console.error('[es-captures] transcription failed:', err instanceof Error ? err.message : err);
      return c.json({ error: TRANSCRIBE_FAILED, retryable: true }, 502);
    }
    // Nothing heard: the device keeps it and asks her to type it.
    if (!words) return c.json({ error: TRANSCRIBE_FAILED, retryable: false, code: 'nothing_heard' }, 422);
  }
  const problem = captureTextProblem(words);
  if (problem) return c.json({ error: problem }, 400);

  const capture = {
    id,
    userId: user.id,
    text: words,
    source: audio ? ('spoken' as const) : parseCaptureSource(source),
    capturedAt: captureTime(typeof capturedAt === 'string' ? capturedAt : undefined),
  };
  if (!(await insertCapture(c.env.DB, capture))) {
    // Raced with its own retry.
    const again = await getCaptureOut(c.env.DB, user.id, id);
    return again ? c.json({ capture: again }, 200) : c.json({ error: 'This id is taken' }, 409);
  }
  await enqueueEsCapture(c.env, id, background(c));
  void trackServer('es.capture_created', { source: capture.source }, { env: c.env, userId: user.id });
  return c.json({ capture: await getCaptureOut(c.env.DB, user.id, id) }, 201);
});

captures.put('/:id/used', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json<{ used?: unknown; used_at?: unknown }>().catch(() => ({} as { used?: unknown; used_at?: unknown }));
  if (typeof body.used !== 'boolean') return c.json({ error: '`used` (true / false) is required' }, 400);
  const usedAt = body.used ? captureTime(typeof body.used_at === 'string' ? body.used_at : undefined) : null;
  if (!(await setCaptureUsed(c.env.DB, user.id, id, usedAt))) return c.json({ error: 'Not found' }, 404);
  return c.json({ capture: await getCaptureOut(c.env.DB, user.id, id) });
});

captures.post('/:id/retry', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  if (!(await resetFailedCapture(c.env.DB, user.id, id))) {
    const current = await getCaptureOut(c.env.DB, user.id, id);
    if (!current) return c.json({ error: 'Not found' }, 404);
    // Not failed (pending or ready already): nothing to do.
    return c.json({ capture: current });
  }
  await enqueueEsCapture(c.env, id, background(c));
  return c.json({ capture: await getCaptureOut(c.env.DB, user.id, id) });
});

captures.delete('/:id', async (c) => {
  const user = c.get('user');
  if (!(await deleteCapture(c.env.DB, user.id, c.req.param('id')))) return c.json({ error: 'Not found' }, 404);
  return c.json({ deleted: true });
});

export default captures;
