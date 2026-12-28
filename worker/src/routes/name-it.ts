/**
 * 🌍 Name It (docs/NAME_IT.md): a picture hunt as a public game for friends.
 *
 * The hunt's owner (signed in; mounted under /api after the auth middleware):
 *   GET    /picture-hunts/:id/game   { game: NameItShare | null }
 *   POST   /picture-hunts/:id/game   { object_ids, public: true } → 202 { game } — make it public (cost guard `jobs`);
 *                                    `public: true` is the maker's yes to "anyone with the link can see this photo"
 *   DELETE /picture-hunts/:id/game   turn the link off: the public copy is deleted → { game }
 *
 * Public (`mountNameItPublic`, before the auth middleware) — no model call, no write, ever:
 *   GET    /api/name-it/:id          the NameItGame JSON
 *   GET    /api/name-it/:id/picture  its picture
 * Both may be kept for NAME_IT_CACHE_SECONDS; a link that is off, unknown or not ready is one and the same 404.
 */
import { Hono } from 'hono';
import { NAME_IT_CACHE_SECONDS } from '@shared/name-it';
import type { Env } from '../types';
import * as gameDb from '../db/name-it-queries';
import * as huntDb from '../db/picture-hunt-queries';
import { resolveFrontendUrl } from '../services/hosts';
import { PUBLIC_ID, publishGame, shareOf, turnOffGame } from '../services/name-it';
import { applyStoredFileHeaders } from '../services/stored-file-headers';

const routes = new Hono<{ Bindings: Env }>();

routes.get('/picture-hunts/:id/game', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  if (!(await huntDb.getPictureHunt(c.env.DB, c.req.param('id'), user.id))) return c.json({ error: 'Not found' }, 404);
  await gameDb.markStaleGames(c.env.DB, user.id);
  const row = await gameDb.getGame(c.env.DB, c.req.param('id'), user.id);
  return c.json({ game: row ? shareOf(row, resolveFrontendUrl(c.req.raw, c.env)) : null });
});

routes.post('/picture-hunts/:id/game', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const body = (await c.req.json().catch(() => null)) as { object_ids?: unknown; public?: unknown } | null;
  if (body?.public !== true) return c.json({ error: 'Making this public needs a yes: anyone with the link can see the photo' }, 400);
  const ids = Array.isArray(body.object_ids) ? body.object_ids.filter((x): x is string => typeof x === 'string').slice(0, 100) : [];
  const r = await publishGame(c.env, user.id, c.req.param('id'), ids);
  if (!r.ok) return c.json({ error: r.error }, r.status);
  const row = await gameDb.getGame(c.env.DB, c.req.param('id'), user.id);
  return c.json({ game: shareOf(row!, resolveFrontendUrl(c.req.raw, c.env)) }, 202);
});

routes.delete('/picture-hunts/:id/game', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  await turnOffGame(c.env, user.id, c.req.param('id'));
  const row = await gameDb.getGame(c.env.DB, c.req.param('id'), user.id);
  return c.json({ game: row ? shareOf(row, resolveFrontendUrl(c.req.raw, c.env)) : null });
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
    c.header('Cache-Control', cache);
    c.header('Content-Type', 'application/json; charset=utf-8');
    return c.body(game.payload);
  });

  app.get('/api/name-it/:id/picture', async (c) => {
    c.header('X-Robots-Tag', 'noindex');
    const game = await find(c.env, c.req.param('id'));
    const file = game ? await c.env.AUDIO_BUCKET.get(game.image_key) : null;
    if (!file) {
      c.header('Cache-Control', 'no-store');
      return c.json(GONE, 404);
    }
    const headers = new Headers({ 'Cache-Control': cache, 'X-Robots-Tag': 'noindex' });
    applyStoredFileHeaders(headers, { contentType: file.httpMetadata?.contentType, fallbackType: 'image/jpeg' });
    return new Response(file.body, { headers });
  });
}
