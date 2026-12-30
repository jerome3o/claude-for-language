/**
 * 🌍 Name It (docs/NAME_IT.md): a picture hunt as a public game for friends.
 *
 * The hunt's owner (signed in; mounted under /api after the auth middleware):
 *   GET    /picture-hunts/:id/game   { game: NameItShare | null }
 *   POST   /picture-hunts/:id/game   { public: true, object_ids? } → 202 { game } — make it public, or try again after a
 *                                    failure (cost guard `jobs`); the link is in the answer. `public: true` is the maker's
 *                                    yes to "anyone with the link can see this photo"; no `object_ids` = everything in it
 *   PATCH  /picture-hunts/:id/game   { object_ids } → { game } — other things in the live game, same link, no model call
 *   DELETE /picture-hunts/:id/game   turn the link off: the public copy is deleted → { game }
 *
 * Public (`mountNameItPublic`, before the auth middleware) — no model call, no write, ever:
 *   GET    /api/name-it/:id          the NameItGame JSON; 202 { state: 'making' | 'failed' } and nothing else before that
 *   GET    /api/name-it/:id/picture  its picture (only once it is ready)
 * A ready game may be kept for NAME_IT_CACHE_SECONDS, a waiting one for NAME_IT_WAIT_CACHE_SECONDS. A link that is off or
 * unknown is one and the same 404, never kept.
 */
import { Hono } from 'hono';
import { NAME_IT_CACHE_SECONDS, NAME_IT_WAIT_CACHE_SECONDS } from '@shared/name-it';
import type { NameItShare, NameItWaiting } from '@shared/name-it';
import type { Env } from '../types';
import * as gameDb from '../db/name-it-queries';
import * as huntDb from '../db/picture-hunt-queries';
import { resolveFrontendUrl } from '../services/hosts';
import { PUBLIC_ID, changeThings, publishGame, shareOf, turnOffGame } from '../services/name-it';
import { applyStoredFileHeaders } from '../services/stored-file-headers';

const routes = new Hono<{ Bindings: Env }>();

/** The maker's view of a hunt's game (null = none was made), after giving up on jobs that never came back. */
export async function loadShare(env: Env, req: Request, userId: string, huntId: string): Promise<NameItShare | null> {
  await huntDb.markStalePictureHunts(env.DB, userId);
  await gameDb.markStaleGames(env.DB, userId);
  const [hunt, row] = await Promise.all([huntDb.getPictureHunt(env.DB, huntId, userId), gameDb.getGame(env.DB, huntId, userId)]);
  return hunt && row ? shareOf(row, hunt, resolveFrontendUrl(req, env)) : null;
}

const idsOf = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string').slice(0, 200) : []);

routes.get('/picture-hunts/:id/game', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  if (!(await huntDb.getPictureHunt(c.env.DB, c.req.param('id'), user.id))) return c.json({ error: 'Not found' }, 404);
  return c.json({ game: await loadShare(c.env, c.req.raw, user.id, c.req.param('id')) });
});

routes.post('/picture-hunts/:id/game', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const body = (await c.req.json().catch(() => null)) as { object_ids?: unknown; public?: unknown } | null;
  if (body?.public !== true) return c.json({ error: 'Making this public needs a yes: anyone with the link can see the photo' }, 400);
  const r = await publishGame(c.env, user.id, c.req.param('id'), body.object_ids == null ? null : idsOf(body.object_ids));
  if (!r.ok) return c.json({ error: r.error }, r.status);
  return c.json({ game: await loadShare(c.env, c.req.raw, user.id, c.req.param('id')) }, 202);
});

routes.patch('/picture-hunts/:id/game', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const body = (await c.req.json().catch(() => null)) as { object_ids?: unknown } | null;
  const r = await changeThings(c.env, user.id, c.req.param('id'), idsOf(body?.object_ids));
  if (!r.ok) return c.json({ error: r.error }, r.status);
  return c.json({ game: await loadShare(c.env, c.req.raw, user.id, c.req.param('id')) });
});

routes.delete('/picture-hunts/:id/game', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  await turnOffGame(c.env, user.id, c.req.param('id'));
  return c.json({ game: await loadShare(c.env, c.req.raw, user.id, c.req.param('id')) });
});

export default routes;

const GONE = { error: 'This game isn’t here any more' };

export function mountNameItPublic(app: Hono<{ Bindings: Env }>): void {
  const find = async (env: Env, id: string) => (PUBLIC_ID.test(id) ? gameDb.getPublicGame(env.DB, id) : null);
  const cache = `public, max-age=${NAME_IT_CACHE_SECONDS}, must-revalidate`;

  app.get('/api/name-it/:id', async (c) => {
    c.header('X-Robots-Tag', 'noindex');
    const game = await find(c.env, c.req.param('id'));
    if (!game) {
      c.header('Cache-Control', 'no-store');
      return c.json(GONE, 404);
    }
    if (game.state !== 'ready') {
      c.header('Cache-Control', `public, max-age=${NAME_IT_WAIT_CACHE_SECONDS}`);
      return c.json({ state: game.state } satisfies NameItWaiting, 202);
    }
    c.header('Cache-Control', cache);
    c.header('Content-Type', 'application/json; charset=utf-8');
    return c.body(game.payload);
  });

  app.get('/api/name-it/:id/picture', async (c) => {
    c.header('X-Robots-Tag', 'noindex');
    const game = await find(c.env, c.req.param('id'));
    const file = game?.state === 'ready' ? await c.env.AUDIO_BUCKET.get(game.image_key) : null;
    if (!file) {
      c.header('Cache-Control', 'no-store');
      return c.json(GONE, 404);
    }
    const headers = new Headers({ 'Cache-Control': cache, 'X-Robots-Tag': 'noindex' });
    applyStoredFileHeaders(headers, { contentType: file.httpMetadata?.contentType, fallbackType: 'image/jpeg' });
    return new Response(file.body, { headers });
  });
}
