/**
 * 💬 Context mode (docs/STUDY_SESSION.md "Context mode"). Mounted under /api after the auth middleware.
 *
 *   GET  /me/context-scenes?version= → { active, version, scenes | null }   the user's own; null = unchanged since `version`
 *   POST /me/context-scenes/ensure { note_ids } → { queued }   a device met listening cards without one (≤ 20 a call; only
 *        while the account's trial runs; cost guard `ai`)
 */
import { Hono } from 'hono';
import { contextTrial, ensureScenes, listScenes } from '../services/context-scenes';
import type { Env } from '../types';

const contextScenes = new Hono<{ Bindings: Env }>();

contextScenes.get('/me/context-scenes', async (c) => c.json(await listScenes(c.env, c.get('user').id, c.req.query('version') ?? null)));

contextScenes.post('/me/context-scenes/ensure', async (c) => {
  const body = await c.req.json<{ note_ids?: unknown }>().catch(() => null);
  const ids = Array.isArray(body?.note_ids) ? body.note_ids.filter((x): x is string => typeof x === 'string').slice(0, 20) : [];
  if (!ids.length) return c.json({ error: 'note_ids is required' }, 400);
  const userId = c.get('user').id;
  if (!(await contextTrial(c.env, userId)).active) return c.json({ queued: 0 });
  return c.json({ queued: await ensureScenes(c.env, userId, ids, 20) });
});

export default contextScenes;
