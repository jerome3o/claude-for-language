/**
 * 💬 Context mode (docs/STUDY_SESSION.md "Context mode"). Mounted under /api after the auth middleware.
 *
 *   GET  /me/context-scenes?version= → { active, version, scenes | null }   the user's own; null = unchanged since `version`
 *   POST /me/context-scenes/ensure { note_ids } → { queued }   a device met listening cards without one (≤ 20 a call; only
 *        while the account's trial runs; cost guard `ai`)
 *   GET  /me/context-scenes/status → { ends_at, counts, pictures, failed }   where the writing stands (MCP)
 *   POST /me/context-scenes/prepare { note_ids?, wish? } → { upcoming, queued }   MCP: the cards of the next days now, or
 *        with note_ids (a conversation's `id`; a note's id = its first) those written again (`wish` = what was wrong); cost guard `jobs`
 */
import { Hono } from 'hono';
import { contextTrial, ensureScenes, listScenes, prepareScenes, sceneStatus, scenesComing } from '../services/context-scenes';
import type { Env } from '../types';

const contextScenes = new Hono<{ Bindings: Env }>();

contextScenes.get('/me/context-scenes', async (c) => c.json(await listScenes(c.env, c.get('user').id, c.req.query('version') ?? null)));

contextScenes.post('/me/context-scenes/ensure', async (c) => {
  const body = await c.req.json<{ note_ids?: unknown }>().catch(() => null);
  const ids = Array.isArray(body?.note_ids) ? body.note_ids.filter((x): x is string => typeof x === 'string').slice(0, 20) : [];
  if (!ids.length) return c.json({ error: 'note_ids is required' }, 400);
  const userId = c.get('user').id;
  if (!(await contextTrial(c.env, userId)).active) return c.json({ queued: 0, coming: [] });
  const queued = await ensureScenes(c.env, userId, ids, 20);
  return c.json({ queued, coming: await scenesComing(c.env.DB, userId, ids) });
});

contextScenes.get('/me/context-scenes/status', async (c) => c.json(await sceneStatus(c.env, c.get('user').id)));

contextScenes.post('/me/context-scenes/prepare', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ note_ids?: unknown; wish?: unknown }>().catch(() => null);
  if (!(await contextTrial(c.env, userId)).active) return c.json({ error: 'Context mode is not being tried out on this account right now' }, 403);
  if (!Array.isArray(body?.note_ids)) return c.json(await prepareScenes(c.env, userId));
  const ids = body.note_ids.filter((x): x is string => typeof x === 'string').slice(0, 20);
  const wish = typeof body.wish === 'string' ? body.wish.trim().slice(0, 300) : undefined;
  return c.json({ upcoming: ids.length, queued: await ensureScenes(c.env, userId, ids, 20, { again: true, wish }) });
});

export default contextScenes;
