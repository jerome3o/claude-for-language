/**
 * 我的常见错误 — error tracking, mounted at /api/es/errors (docs/SPANISH_APP.md "我的常见错误"). Behind the es
 * router's gate (an es account only); every row is the caller's own.
 *
 *   GET  /api/es/errors               → { types: [{ tag, total, recent, weekly: [8 numbers, oldest first],
 *                                         with_cards }] (every tag of shared/es/errors.ts, in its order),
 *                                         total, weeks }
 *   GET  /api/es/errors/:tag          → { tag, items: [{ id, source, source_id, said, better, meaning, why,
 *                                         note_id, created_at }] } — her mistakes of that kind, newest first (≤ 50)
 *   POST /api/es/errors/:tag/review   → { note_ids, made, failed } — "专项练习": her newest mistakes of that
 *                                         kind as speaking cards (made now when needed), bumped to today
 *
 * Cost guard: POST /:tag/review is in the `ai` group (it makes notes through the content service; their clips
 * are TTS on es-jobs).
 */
import { Hono } from 'hono';
import type { Env, User } from '../../types';
import { esErrorTagOrNull, ES_ERROR_WEEKS } from '@shared/es/errors';
import { esErrorItems, esErrorStats } from '../../services/es/errors/store';
import { startFocusReview } from '../../services/es/errors/review';

const errors = new Hono<{ Bindings: Env }>();

/** The request's background context, when there is one (route tests run without it). */
function background(c: { executionCtx: ExecutionContext }): ExecutionContext | undefined {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

errors.get('/', async (c) => {
  const user = c.get('user') as User;
  c.header('Cache-Control', 'no-store');
  const types = await esErrorStats(c.env.DB, user.id);
  return c.json({ types, total: types.reduce((n, t) => n + t.total, 0), weeks: ES_ERROR_WEEKS });
});

errors.get('/:tag', async (c) => {
  const user = c.get('user') as User;
  const tag = esErrorTagOrNull(c.req.param('tag'));
  if (!tag) return c.json({ error: 'Not found' }, 404);
  c.header('Cache-Control', 'no-store');
  return c.json({ tag, items: await esErrorItems(c.env.DB, user.id, tag) });
});

errors.post('/:tag/review', async (c) => {
  const user = c.get('user') as User;
  const tag = esErrorTagOrNull(c.req.param('tag'));
  if (!tag) return c.json({ error: 'Not found' }, 404);
  const result = await startFocusReview(c.env, user, tag, background(c));
  return c.json(result);
});

export default errors;
