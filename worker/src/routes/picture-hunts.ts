/**
 * Picture hunts (看图找词) — services/picture-hunt.ts builds them on
 * picture-hunt-queue. Mounted under /api after the auth middleware; every
 * route is scoped to the caller's own hunts.
 *
 *   GET    /picture-hunts               { hunts: PictureHuntSummary[] } newest first (stale builds marked failed)
 *   POST   /picture-hunts               { prompt, deck_ids?, use_learning_words?, public? } → 202 { hunt, game? } (a generated picture)
 *   POST   /picture-hunts/upload        raw JPEG/PNG/WebP body (or multipart `picture`), ?caption=&public= → 202 { hunt, game? }
 *                                       `public` true = also a 🌍 Name It game (docs/NAME_IT.md): `game` has the link at
 *                                       once and it goes live by itself. It is the maker's yes to "anyone with the link
 *                                       can see this photo", so it is never assumed
 *   GET    /picture-hunts/:id           { hunt: PictureHunt } with objects
 *   GET    /picture-hunts/:id/image     the picture's bytes (owner only)
 *   POST   /picture-hunts/:id/retry     rebuild a failed hunt (keeps an existing picture; its failed game waits for it again)
 *   DELETE /picture-hunts/:id           the hunt, its plays, its picture and its public 🌍 Name It copy
 *   POST   /picture-hunts/plays         { plays: PictureHuntPlay[] } → { accepted, hunts } (idempotent by play id)
 */
import { Hono } from 'hono';
import { stripJpegMetadata } from '../services/image-bytes';
import { sanitizeHuntPlay } from '@shared/picture-hunt';
import type { PictureHuntPlay } from '@shared/picture-hunt';
import type { Env } from '../types';
import { applyStoredFileHeaders } from '../services/stored-file-headers';
import * as gameDb from '../db/name-it-queries';
import * as huntDb from '../db/picture-hunt-queries';
import { queueHunt, removeGame, reviveGame, startGameWithHunt } from '../services/name-it';
import { loadShare } from './name-it';
import { readPictureBytes } from '../services/profile';
import { extFor, sniffImage } from '../services/picture-hunt';

export const PICTURE_HUNT_UPLOAD_MAX_BYTES = 6 * 1024 * 1024;
const MAX_PROMPT = 300;
const MAX_PLAYS_PER_CALL = 100;

const routes = new Hono<{ Bindings: Env }>();

function userId(c: { get: (k: 'user') => { id: string } | undefined }): string | null {
  return c.get('user')?.id ?? null;
}

function keysMissing(env: Env): string | null {
  if (!env.GEMINI_API_KEY) return 'Picture hunts need the Gemini key, which is not configured on the server';
  if (!env.ANTHROPIC_API_KEY) return 'Picture hunts need the Claude key, which is not configured on the server';
  return null;
}

export { stripJpegMetadata };

routes.get('/picture-hunts', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  await huntDb.markStalePictureHunts(c.env.DB, uid);
  const rows = await huntDb.listPictureHunts(c.env.DB, uid);
  await gameDb.markStaleGames(c.env.DB, uid);
  // 🌍 Which of them are public (docs/NAME_IT.md) — so the list can say so.
  const games = await gameDb.gameStatuses(c.env.DB, uid);
  return c.json({ hunts: rows.map((row) => ({ ...huntDb.huntSummary(row), game: games.get(row.id) ?? null })) });
});

routes.post('/picture-hunts', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const missing = keysMissing(c.env);
  if (missing) return c.json({ error: missing }, 503);
  const body = await c.req.json<{ prompt?: unknown; deck_ids?: unknown; use_learning_words?: unknown; public?: unknown }>().catch(() => ({} as Record<string, unknown>));
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, MAX_PROMPT) : '';
  if (!prompt) return c.json({ error: 'Say what the picture should show, e.g. "a busy kitchen"' }, 400);
  const deckIds = Array.isArray(body.deck_ids) ? body.deck_ids.filter((d): d is string => typeof d === 'string').slice(0, 50) : [];
  // Lean toward the learner's words unless told not to: specific decks, or all of them ([] = every deck).
  const useWords = body.use_learning_words !== false;
  const id = await huntDb.createPictureHunt(c.env.DB, {
    userId: uid,
    title: prompt.slice(0, 80),
    source: 'generated',
    prompt,
    deckIds: useWords ? deckIds : null,
  });
  return c.json(await begin(c.env, c.req.raw, uid, id, body.public === true), 202);
});

/** The hunt's row is there: its game's too when one was asked for (with the link), then both are in the queue's hands. */
async function begin(env: Env, req: Request, uid: string, id: string, asGame: boolean) {
  if (asGame) await startGameWithHunt(env, uid, id);
  await queueHunt(env, id);
  const row = await huntDb.getPictureHunt(env.DB, id, uid);
  return { hunt: huntDb.huntSummary(row!), ...(asGame ? { game: await loadShare(env, req, uid, id) } : {}) };
}

routes.post('/picture-hunts/upload', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const missing = keysMissing(c.env);
  if (missing) return c.json({ error: missing }, 503);
  const declared = Number(c.req.header('Content-Length') || 0);
  if (declared > PICTURE_HUNT_UPLOAD_MAX_BYTES + 64 * 1024) return c.json({ error: 'That photo is too big (6 MB at most)' }, 413);
  let bytes: Uint8Array | null = null;
  try {
    bytes = await readPictureBytes(c.req.raw);
  } catch {
    bytes = null;
  }
  if (!bytes || bytes.length === 0) return c.json({ error: 'No photo was sent' }, 400);
  if (bytes.length > PICTURE_HUNT_UPLOAD_MAX_BYTES) return c.json({ error: 'That photo is too big (6 MB at most)' }, 413);
  const sniffed = sniffImage(bytes);
  if (!sniffed) return c.json({ error: 'Send a JPEG, PNG or WebP photo' }, 400);
  const clean = sniffed.mime === 'image/jpeg' ? stripJpegMetadata(bytes) : bytes;
  const caption = (c.req.query('caption') || '').trim().slice(0, MAX_PROMPT);

  const id = crypto.randomUUID();
  const key = huntDb.pictureHuntImageKey(id, extFor(sniffed.mime));
  await c.env.AUDIO_BUCKET.put(key, clean, { httpMetadata: { contentType: sniffed.mime } });
  await huntDb.createPictureHunt(c.env.DB, { id, userId: uid, title: caption || 'My photo', source: 'upload', prompt: caption || null, deckIds: [] });
  await huntDb.setPictureHuntImage(c.env.DB, id, key, sniffed.width || null, sniffed.height || null);
  return c.json(await begin(c.env, c.req.raw, uid, id, c.req.query('public') === 'true'), 202);
});

routes.post('/picture-hunts/plays', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const body = await c.req.json<{ plays?: unknown }>().catch(() => ({} as { plays?: unknown }));
  if (!Array.isArray(body.plays)) return c.json({ error: 'plays is required' }, 400);
  if (body.plays.length > MAX_PLAYS_PER_CALL) return c.json({ error: `At most ${MAX_PLAYS_PER_CALL} plays per call` }, 400);
  const huntIds = Array.from(new Set(body.plays
    .map((p) => (p && typeof p === 'object' ? (p as { hunt_id?: unknown }).hunt_id : null))
    .filter((h): h is string => typeof h === 'string')));
  const owned = await huntDb.ownedHuntObjectIds(c.env.DB, uid, huntIds);
  const plays: PictureHuntPlay[] = [];
  const rejected: string[] = [];
  for (const raw of body.plays) {
    const huntId = raw && typeof raw === 'object' ? (raw as { hunt_id?: unknown }).hunt_id : null;
    const ids = typeof huntId === 'string' ? owned.get(huntId) : undefined;
    const play = ids ? sanitizeHuntPlay(raw, ids) : null;
    if (play) plays.push(play);
    else if (raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'string') rejected.push((raw as { id: string }).id);
  }
  const accepted = await huntDb.recordPictureHuntPlays(c.env.DB, uid, plays);
  const hunts = [];
  for (const id of owned.keys()) {
    const row = await huntDb.getPictureHunt(c.env.DB, id, uid);
    if (row) hunts.push(huntDb.huntSummary(row));
  }
  // `rejected`: plays for hunts that no longer exist (deleted) — the client drops them.
  return c.json({ accepted, stored: plays.map((p) => p.id), rejected, hunts });
});

routes.get('/picture-hunts/:id', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  await huntDb.markStalePictureHunts(c.env.DB, uid);
  const row = await huntDb.getPictureHunt(c.env.DB, c.req.param('id'), uid);
  if (!row) return c.json({ error: 'Not found' }, 404);
  return c.json({ hunt: huntDb.huntWithObjects(row) });
});

routes.get('/picture-hunts/:id/image', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const row = await huntDb.getPictureHunt(c.env.DB, c.req.param('id'), uid);
  if (!row?.image_key) return c.json({ error: 'Not found' }, 404);
  const obj = await c.env.AUDIO_BUCKET.get(row.image_key);
  if (!obj) return c.json({ error: 'Not found' }, 404);
  const headers = new Headers();
  applyStoredFileHeaders(headers, { contentType: obj.httpMetadata?.contentType, fallbackType: 'image/jpeg' });
  // The picture never changes for a given key; private because it may be a personal photo.
  headers.set('Cache-Control', 'private, max-age=31536000, immutable');
  return new Response(obj.body, { headers });
});

routes.post('/picture-hunts/:id/retry', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  await huntDb.markStalePictureHunts(c.env.DB, uid);
  await gameDb.markStaleGames(c.env.DB, uid);
  const row = await huntDb.getPictureHunt(c.env.DB, c.req.param('id'), uid);
  if (!row) return c.json({ error: 'Not found' }, 404);
  if (row.status === 'ready') return c.json({ error: 'This hunt is already built' }, 409);
  // Two taps: it is on its way already.
  if (row.status === 'generating') return c.json({ hunt: huntDb.huntSummary(row) }, 202);
  const missing = keysMissing(c.env);
  if (missing) return c.json({ error: missing }, 503);
  await huntDb.resetPictureHuntForRetry(c.env.DB, row.id, uid);
  await reviveGame(c.env, uid, row.id);
  await queueHunt(c.env, row.id);
  const fresh = await huntDb.getPictureHunt(c.env.DB, row.id, uid);
  return c.json({ hunt: huntDb.huntSummary(fresh!) }, 202);
});

routes.delete('/picture-hunts/:id', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const row = await huntDb.getPictureHunt(c.env.DB, c.req.param('id'), uid);
  if (!row) return c.json({ ok: true });
  await removeGame(c.env, uid, row.id);
  await huntDb.deletePictureHunt(c.env.DB, row.id, uid);
  if (row.image_key) await c.env.AUDIO_BUCKET.delete(row.image_key).catch(() => {});
  return c.json({ ok: true });
});

export default routes;
