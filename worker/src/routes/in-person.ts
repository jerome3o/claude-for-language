/**
 * 🤝 In-person games (docs/IN_PERSON_GAMES.md).
 *
 * The host (signed in, auth middleware):
 *   GET    /in-person                     → { games: InPersonGameView[] } (his last 30, newest first)
 *   GET    /in-person/bests               → { bests: GameBest[] } (his best per game — the picker's ★)
 *   POST   /in-person { activity_id, record } → { game, token, app_url } — the guest link is `<app_url>/play#<token>`
 *                                             (the token is shown once; only its hash is stored)
 *   GET    /in-person/:id                 → { game }
 *   POST   /in-person/:id/link            → { token, app_url } — a new link (the old one stops working)
 *   POST   /in-person/:id/join            → { ticket, ws_path } — a one-minute ticket for the PlayRoom socket
 *   POST   /in-person/:id/end             → { game } — ends it (the guest page is told and closed)
 *   PUT    /in-person/:id/audio?ms=       raw webm / ogg / m4a / wav (≤ 60 MB) → { game } — the host's recording
 *   POST   /in-person/:id/audio           the same as multipart (`file`, `ms`) — the Lab app's upload queue
 *   DELETE /in-person/:id                 → { deleted } — the game and its recording
 *
 * Public (before the auth middleware — `mountPlayPublic`):
 *   POST   /api/play/join { token, }      → { ticket, ws_path, game } — the guest page, by the link's token
 *                                           (in the BODY, never a URL); rate-limited per IP (PLAY_RATE_LIMITER)
 *   GET    /api/play/:id/ws?ticket=       WebSocket into the PlayRoom (host or guest, by the ticket)
 *   GET|HEAD /api/in-person-audio/:id     the recording — to its owner only (media token `?mt=` or Bearer)
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { createJoinTicket, verifyJoinTicket } from '../services/calls/ticket';
import { forwardableHeaders } from '../services/http/trusted-headers';
import { listGameBests } from '../services/calls/game-bests';
import {
  InPersonError,
  createInPersonGame,
  deleteInPersonGame,
  gameForToken,
  gameInfoOf,
  getRow,
  hostFirstName,
  inPersonAudioFor,
  listInPersonGames,
  requireOwnGame,
  rotateToken,
  storeInPersonAudio,
  viewOf,
} from '../services/in-person';
import { allowRequest } from '../services/podcast-feed';
import { verifyMediaToken } from '../services/media-signing';
import { getSessionWithUser } from '../services/auth';
import { serveAudio } from './podcasts';
import { trackServer } from '../services/analytics/server-events';
import { resolveFrontendUrl } from '../services/hosts';

const inPerson = new Hono<{ Bindings: Env }>();

/** The ticket's "call" id: a play ticket can never open a call room (call ids are plain uuids) or another game. */
const ticketScope = (gameId: string) => `play:${gameId}`;
const wsPath = (gameId: string) => `/api/play/${gameId}/ws`;

function fail(c: { json: (b: unknown, s: number) => Response }, error: unknown): Response {
  if (error instanceof InPersonError) return c.json({ error: error.message }, error.status);
  throw error;
}

inPerson.get('/in-person', async (c) => {
  return c.json({ games: await listInPersonGames(c.env.DB, c.get('user').id) });
});

inPerson.get('/in-person/bests', async (c) => {
  return c.json({ bests: await listGameBests(c.env.DB, c.get('user').id) });
});

inPerson.post('/in-person', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { activity_id?: unknown; record?: unknown } | null;
  try {
    const user = c.get('user');
    const { row, token } = await createInPersonGame(c.env.DB, user.id, body?.activity_id, body?.record !== false);
    void trackServer('server.in_person_created', { activity_kind: row.kind, record: row.record === 1 }, { env: c.env, userId: user.id });
    return c.json({ game: viewOf(row), token, app_url: resolveFrontendUrl(c.req.raw, c.env) });
  } catch (error) {
    return fail(c, error);
  }
});

inPerson.get('/in-person/:id', async (c) => {
  try {
    return c.json({ game: viewOf(await requireOwnGame(c.env.DB, c.get('user').id, c.req.param('id'))) });
  } catch (error) {
    return fail(c, error);
  }
});

inPerson.post('/in-person/:id/link', async (c) => {
  try {
    return c.json({ token: await rotateToken(c.env.DB, c.get('user').id, c.req.param('id')), app_url: resolveFrontendUrl(c.req.raw, c.env) });
  } catch (error) {
    return fail(c, error);
  }
});

inPerson.post('/in-person/:id/join', async (c) => {
  try {
    const user = c.get('user');
    const row = await requireOwnGame(c.env.DB, user.id, c.req.param('id'));
    if (!c.env.PLAY_ROOM) return c.json({ error: 'In-person games are not set up on this server' }, 503);
    return c.json({ ticket: await createJoinTicket(c.env, ticketScope(row.id), `host:${user.id}`), ws_path: wsPath(row.id) });
  } catch (error) {
    return fail(c, error);
  }
});

inPerson.post('/in-person/:id/end', async (c) => {
  try {
    const user = c.get('user');
    const row = await requireOwnGame(c.env.DB, user.id, c.req.param('id'));
    if (c.env.PLAY_ROOM) await c.env.PLAY_ROOM.get(c.env.PLAY_ROOM.idFromName(row.id)).end();
    return c.json({ game: viewOf((await getRow(c.env.DB, row.id)) ?? row) });
  } catch (error) {
    return fail(c, error);
  }
});

inPerson.put('/in-person/:id/audio', async (c) => {
  try {
    const user = c.get('user');
    const id = c.req.param('id');
    const ms = Number(c.req.query('ms'));
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const stored = await storeInPersonAudio(c.env, user.id, id, bytes, Number.isFinite(ms) ? ms : null);
    void trackServer('server.in_person_audio_kept', { bytes: stored.bytes }, { env: c.env, userId: user.id });
    return c.json({ game: viewOf((await getRow(c.env.DB, id))!) });
  } catch (error) {
    return fail(c, error);
  }
});

// The Lab app's upload queue sends files as multipart POSTs (`file` + `ms`): the same store.
inPerson.post('/in-person/:id/audio', async (c) => {
  try {
    const user = c.get('user');
    const id = c.req.param('id');
    const form = await c.req.formData().catch(() => null);
    const file = form?.get('file');
    if (!file || typeof file === 'string') return c.json({ error: 'No audio' }, 400);
    const ms = Number(form?.get('ms'));
    const stored = await storeInPersonAudio(c.env, user.id, id, new Uint8Array(await (file as Blob).arrayBuffer()), Number.isFinite(ms) ? ms : null);
    void trackServer('server.in_person_audio_kept', { bytes: stored.bytes }, { env: c.env, userId: user.id });
    return c.json({ game: viewOf((await getRow(c.env.DB, id))!) });
  } catch (error) {
    return fail(c, error);
  }
});

inPerson.delete('/in-person/:id', async (c) => {
  try {
    const user = c.get('user');
    const row = await requireOwnGame(c.env.DB, user.id, c.req.param('id'));
    if (c.env.PLAY_ROOM) await c.env.PLAY_ROOM.get(c.env.PLAY_ROOM.idFromName(row.id)).end().catch(() => undefined);
    await deleteInPersonGame(c.env, user.id, row.id);
    return c.json({ deleted: true });
  } catch (error) {
    return fail(c, error);
  }
});

export default inPerson;

/** The public routes: the guest's join, the socket (both sides), the owner-only recording. BEFORE the auth middleware. */
export function mountPlayPublic(app: Hono<{ Bindings: Env }>): void {
  app.post('/api/play/join', async (c) => {
    // Per IP: a guess at a 256-bit token is hopeless anyway; this keeps a flood off D1.
    const ip = c.req.header('CF-Connecting-IP') ?? 'unknown';
    if (!(await allowRequest({ PODCAST_RATE_LIMITER: c.env.PLAY_RATE_LIMITER }, `play:${ip}`))) return c.json({ error: 'Too many tries — wait a minute' }, 429);
    const raw = await c.req.text().catch(() => '');
    if (raw.length > 1000) return c.json({ error: 'Bad request' }, 400);
    let token: unknown = null;
    try {
      token = (JSON.parse(raw || '{}') as { token?: unknown }).token;
    } catch {
      return c.json({ error: 'Bad request' }, 400);
    }
    const row = await gameForToken(c.env.DB, token);
    // One answer for "no such link" and "it has ended": the page says the game is over / the link is old.
    if (!row) return c.json({ error: 'This game has ended or the link is old — ask for a new one.' }, 404);
    if (!c.env.PLAY_ROOM) return c.json({ error: 'In-person games are not set up on this server' }, 503);
    const game = gameInfoOf(row, await hostFirstName(c.env.DB, row.host_id));
    if (!game) return c.json({ error: 'This game is no longer available' }, 404);
    return c.json({ ticket: await createJoinTicket(c.env, ticketScope(row.id), 'guest'), ws_path: wsPath(row.id), game });
  });

  app.get('/api/play/:id/ws', async (c) => {
    if (c.req.header('Upgrade') !== 'websocket') return c.json({ error: 'Expected a WebSocket' }, 426);
    if (!c.env.PLAY_ROOM) return c.json({ error: 'In-person games are not set up on this server' }, 503);
    const gameId = c.req.param('id');
    if (!/^[\w-]{1,64}$/.test(gameId)) return c.json({ error: 'Not found' }, 404);
    const claims = await verifyJoinTicket(c.env, c.req.query('ticket'), ticketScope(gameId));
    if (!claims) return c.json({ error: 'Unauthorized' }, 401);
    let side: 'host' | 'guest';
    if (claims.userId === 'guest') side = 'guest';
    else if (claims.userId.startsWith('host:')) {
      // The ticket was minted for the game's own host (POST /in-person/:id/join checked it); check again.
      const row = await getRow(c.env.DB, gameId);
      if (!row || `host:${row.host_id}` !== claims.userId) return c.json({ error: 'Unauthorized' }, 401);
      side = 'host';
    } else return c.json({ error: 'Unauthorized' }, 401);
    const headers = forwardableHeaders(c.req.raw.headers);
    headers.set('X-Game-Id', gameId);
    headers.set('X-Play-Side', side);
    const stub = c.env.PLAY_ROOM.get(c.env.PLAY_ROOM.idFromName(gameId));
    return stub.fetch(new Request(c.req.raw.url, { headers }));
  });

  app.on(['GET', 'HEAD'], '/api/in-person-audio/:id', async (c) => {
    let userId = await verifyMediaToken(c.env, c.req.query('mt'));
    if (!userId) {
      const bearer = (c.req.header('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
      if (bearer) userId = (await getSessionWithUser(c.env.DB, bearer))?.user.id ?? null;
    }
    const audio = userId ? await inPersonAudioFor(c.env.DB, userId, c.req.param('id')) : null;
    if (!audio) return new Response('Not found', { status: 404 });
    return serveAudio(c, audio.key, audio.mime, audio.key.split('/').pop() ?? 'audio');
  });
}
