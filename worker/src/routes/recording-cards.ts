/**
 * ✨ Make flashcards from a recording (docs/REAL_VOICES.md "Flashcards from a recording"). Mounted under /api
 * after auth:
 * - POST /recording-cards { src, fresh? }        → 202 { job } (src = 'video:<id>' | 'upload:<id>' | 'podcast:<id>';
 *                                                   the last suggestions are reused unless `fresh`; cost guard `jobs`)
 * - GET  /recording-cards/:id                    → { job } (poll while queued / running)
 * - POST /recording-cards/:id/add { item_ids, deck_id? | deck_name? } → 201 RecordingCardsAdded (cost guard `ai`)
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { ContentError } from '../services/content';
import {
  addRecordingCards,
  getRecordingCardsJob,
  parseAddRequest,
  RecordingCardsError,
  startRecordingCards,
} from '../services/recording-cards';

const routes = new Hono<{ Bindings: Env }>();

routes.post('/recording-cards', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const body = (await c.req.json().catch(() => null)) as { src?: unknown; fresh?: unknown } | null;
  const src = typeof body?.src === 'string' ? body.src : '';
  if (!src) return c.json({ error: 'src is required' }, 400);
  try {
    const job = await startRecordingCards(c.env, user.id, src, { fresh: body?.fresh === true });
    return c.json({ job }, 202);
  } catch (error) {
    if (error instanceof RecordingCardsError) return c.json({ error: error.message }, error.status);
    throw error;
  }
});

routes.get('/recording-cards/:id', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const job = await getRecordingCardsJob(c.env.DB, user.id, c.req.param('id'));
  if (!job) return c.json({ error: 'Not found' }, 404);
  return c.json({ job });
});

routes.post('/recording-cards/:id/add', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const req = parseAddRequest(await c.req.json().catch(() => null));
  if (typeof req === 'string') return c.json({ error: req }, 400);
  try {
    return c.json(await addRecordingCards(c.env, user.id, c.req.param('id'), req, c.executionCtx), 201);
  } catch (error) {
    if (error instanceof RecordingCardsError) return c.json({ error: error.message }, error.status);
    if (error instanceof ContentError) return c.json({ error: error.message }, error.status);
    throw error;
  }
});

export default routes;
