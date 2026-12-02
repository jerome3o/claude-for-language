/**
 * 🎧 Real voices — "My audio" (docs/REAL_VOICES.md "My audio"): a learner's own audio files.
 * Signed in (mounted under /api after auth):
 * - GET    /my-audio                         → { items, transcription_available }
 * - POST   /my-audio { title?, label?, filename, mime?, bytes } → 201 { item } (an R2 multipart upload; cost guard `jobs`)
 * - GET    /my-audio/:id                     → { item } (`parts_done` for resuming)
 * - PUT    /my-audio/:id/parts/:n            raw body = part n (1-based, `part_size` bytes, the last one the rest)
 * - POST   /my-audio/:id/complete            → { item } (queued for transcription)
 * - PATCH  /my-audio/:id { title?, label? }  → { item }
 * - POST   /my-audio/:id/retry               → 202 { item } (a failed one, from its stage; cost guard `jobs`)
 * - DELETE /my-audio/:id                     → { deleted }
 * Public (before auth):
 * - GET|HEAD /api/user-audio-source/:id?exp=&sig=  the transcription service's signed link
 * - GET|HEAD /api/user-audio-media/:id?mt=         the file for its owner (media token or Bearer), Range → 206
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { verifySource } from '../services/podcasts/source-url';
import { isFakeMode, transcriptionAvailable } from '../services/podcasts/job';
import { verifyMediaToken } from '../services/media-signing';
import { getSessionWithUser } from '../services/auth';
import { serveAudio } from './podcasts';
import { sourceRef } from '../services/real-voices/store';
import {
  completeUpload,
  deleteUserAudio,
  getUserAudio,
  listUserAudio,
  partsDone,
  putPart,
  resetFailedUserAudio,
  runUserAudioJob,
  startUpload,
  updateUserAudio,
  userAudioView,
  UserAudioError,
  type UserAudioMessage,
} from '../services/user-audio';

const routes = new Hono<{ Bindings: Env }>();

async function mine(c: { env: Env; get: (k: 'user') => { id: string } }, id: string) {
  const row = await getUserAudio(c.env.DB, id);
  return row && row.user_id === c.get('user').id ? row : null;
}

function fail(c: { json: (b: unknown, s: number) => Response }, err: unknown): Response {
  if (err instanceof UserAudioError) return c.json({ error: err.message }, err.status);
  throw err;
}

routes.get('/my-audio', async (c) => {
  const rows = await listUserAudio(c.env.DB, c.get('user').id);
  return c.json({ items: rows.map((r) => userAudioView(r)), transcription_available: transcriptionAvailable(c.env) });
});

routes.post('/my-audio', async (c) => {
  if (!transcriptionAvailable(c.env)) return c.json({ error: 'Transcription is not set up on the server yet' }, 503);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  try {
    const row = await startUpload(c.env, c.get('user').id, body);
    return c.json({ item: userAudioView(row) }, 201);
  } catch (err) {
    return fail(c, err);
  }
});

routes.get('/my-audio/:id', async (c) => {
  const row = await mine(c, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  const parts = row.status === 'uploading' ? (await partsDone(c.env.DB, row.id)).map((p) => p.n) : [];
  return c.json({ item: userAudioView(row, parts) });
});

routes.put('/my-audio/:id/parts/:n', async (c) => {
  const row = await mine(c, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  try {
    return c.json({ part: await putPart(c.env, row, Number(c.req.param('n')), await c.req.arrayBuffer()) });
  } catch (err) {
    return fail(c, err);
  }
});

routes.post('/my-audio/:id/complete', async (c) => {
  const row = await mine(c, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  try {
    const item = userAudioView(await completeUpload(c.env, row));
    // E2E_TEST_MODE: the stand-in transcription runs right here (no queue consumer needed).
    if (isFakeMode(c.env)) c.executionCtx.waitUntil(runUserAudioJob(c.env, row.id, { requeue: async () => {} }).then(() => undefined));
    return c.json({ item });
  } catch (err) {
    return fail(c, err);
  }
});

routes.patch('/my-audio/:id', async (c) => {
  const row = await mine(c, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  const body = await c.req.json<{ title?: unknown; label?: unknown }>().catch(() => ({} as { title?: unknown; label?: unknown }));
  const fields: { title?: string; label?: string | null } = {};
  if (typeof body.title === 'string' && body.title.trim()) fields.title = body.title.trim().slice(0, 200);
  if (body.label === null || typeof body.label === 'string') fields.label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 120) : null;
  await updateUserAudio(c.env.DB, row.id, fields);
  // The index carries the title / label: keep it in step.
  if (row.status === 'ready') {
    await c.env.DB.prepare('UPDATE real_audio_sources SET title = COALESCE(?, title), label = ? WHERE ref = ?')
      .bind(fields.title ?? null, fields.label === undefined ? row.label : fields.label, sourceRef('upload', row.id)).run();
  }
  return c.json({ item: userAudioView((await getUserAudio(c.env.DB, row.id))!) });
});

routes.post('/my-audio/:id/retry', async (c) => {
  const row = await mine(c, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  if (row.status !== 'failed') return c.json({ error: 'Only a failed file can be retried' }, 409);
  await resetFailedUserAudio(c.env.DB, row);
  await c.env.AUDIO_LESSON_QUEUE.send({ kind: 'user_audio', audioId: row.id } satisfies UserAudioMessage as never);
  return c.json({ item: userAudioView((await getUserAudio(c.env.DB, row.id))!) }, 202);
});

routes.delete('/my-audio/:id', async (c) => {
  const row = await mine(c, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  await deleteUserAudio(c.env, row);
  return c.json({ deleted: true });
});

export default routes;

/** GET|HEAD /api/user-audio-source/:id?exp=&sig= — for the transcription service only (signed, expiring). */
export const userAudioSourcePublic = new Hono<{ Bindings: Env }>();
userAudioSourcePublic.on(['GET', 'HEAD'], '/:id', async (c) => {
  const id = c.req.param('id');
  if (!c.env.SESSION_SECRET || !(await verifySource(c.env.SESSION_SECRET, id, c.req.query('exp'), c.req.query('sig')))) return new Response('Not found', { status: 404 });
  const row = await getUserAudio(c.env.DB, id);
  if (!row || row.status === 'uploading') return new Response('Not found', { status: 404 });
  return serveAudio(c, row.audio_key, row.mime, row.audio_key.split('/').pop() ?? 'audio');
});

/**
 * GET|HEAD /api/user-audio-media/:id?mt= — the whole file for its OWNER only, with Range: the web
 * plays a file it can't cut (an .m4a) in an <audio> element by seeking (a media element can't send
 * a Bearer header, so the media token rides in the URL); the Lab app sends its Bearer.
 */
export const userAudioMediaPublic = new Hono<{ Bindings: Env }>();
userAudioMediaPublic.on(['GET', 'HEAD'], '/:id', async (c) => {
  let userId = await verifyMediaToken(c.env, c.req.query('mt'));
  if (!userId) {
    const bearer = (c.req.header('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (bearer) userId = (await getSessionWithUser(c.env.DB, bearer))?.user.id ?? null;
  }
  const row = userId ? await getUserAudio(c.env.DB, c.req.param('id')) : null;
  if (!row || row.user_id !== userId || row.status === 'uploading') return new Response('Not found', { status: 404 });
  return serveAudio(c, row.audio_key, row.mime, row.audio_key.split('/').pop() ?? 'audio');
});
