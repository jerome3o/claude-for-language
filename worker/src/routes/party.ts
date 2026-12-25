/**
 * 🎉 Party games with family (docs/PARTY_GAMES.md).
 *
 * The host (signed in, auth middleware):
 *   GET    /party                 → { room: { id, expires_at } | null } — his open room
 *   POST   /party                 → { room, token, app_url } — a new room (an older open one is closed); the guest link is
 *                                   `<app_url>/party#<token>`, shown once (only its hash is stored)
 *   POST   /party/:id/link        → { token, app_url } — a new link (phones already in stay in)
 *   POST   /party/:id/join        → { ticket, ws_path } — a one-minute ticket for the room's socket
 *   POST   /party/:id/speech { round } → { audio_base64, content_type } — 🎮 the round's command, spoken (cost guard `tts`);
 *                                   503 { say } when the voice service can't: the phone's own voice says it
 *   POST   /party/:id/better { round } → { better } — 🎬 what he said + one better way (cost guard `ai`, once a round)
 *   POST   /party/:id/end         → { ended: true } — everyone is told, everything in the room is deleted
 *
 * Public (before the auth middleware — `mountPartyPublic`):
 *   POST   /api/party/join { token } | { room, key } → { ticket, ws_path, room, host_name } — a guest page, by the link's
 *                                   token (new) or its own seat key (back again); both in the BODY, never a URL
 *   GET    /api/party/:id/ws?ticket=  WebSocket into the PartyRoom
 *
 * A guest can cause no paid call: the voice, the live transcript and the "better way" are asked for by the HOST's phone,
 * once a round, each behind the cost guard.
 */
import { Hono, type Context } from 'hono';
import type { Env } from '../types';
import { createJoinTicket, verifyJoinTicket } from '../services/calls/ticket';
import { forwardableHeaders } from '../services/http/trusted-headers';
import { hostFirstName } from '../services/in-person';
import { allowRequest } from '../services/podcast-feed';
import { trackServer } from '../services/analytics/server-events';
import { resolveFrontendUrl } from '../services/hosts';
import { cachedConversationTTS } from '../services/tts-cache';
import { fakeClip } from '../services/audio-lessons/fake';
import { bytesToBase64 } from '../services/audio';
import { StructuredCallError } from '../services/structured-call';
import { betterWay } from '../services/party/better';
import { createParty, getPartyRow, markPartyEnded, openPartyOf, ownPartyRow, partyForToken, partyLinkMark, partyOpen, rotatePartyToken, type PartyRoomRow } from '../services/party/rooms';
import { isPartySecret } from '@shared/party';

const party = new Hono<{ Bindings: Env }>();

/** A party ticket can't open a call, an in-person game or another room. */
const scope = (id: string) => `party:${id}`;
const wsPath = (id: string) => `/api/party/${id}/ws`;
const stubOf = (env: Env, id: string) => env.PARTY_ROOM!.get(env.PARTY_ROOM!.idFromName(id));
const NOT_SET_UP = { error: 'Party games are not set up on this server' };

type C = Context<{ Bindings: Env }>;

/** His own room that is still open, or the answer to give instead. */
async function openRoom(c: C): Promise<PartyRoomRow | Response> {
  const row = await ownPartyRow(c.env.DB, c.get('user').id, c.req.param('id') ?? '');
  if (!row) return c.json({ error: 'Party not found' }, 404);
  if (!partyOpen(row)) return c.json({ error: 'This party is over' }, 410);
  if (!c.env.PARTY_ROOM) return c.json(NOT_SET_UP, 503);
  return row;
}

async function endRoom(env: Env, id: string): Promise<void> {
  // The row first: whatever happens in the room, the link is dead.
  await markPartyEnded(env.DB, id);
  await stubOf(env, id).end().catch((err: unknown) => console.error('[party] room end failed:', err));
}

async function roundOf(c: C): Promise<number | null> {
  const body = (await c.req.json().catch(() => null)) as { round?: unknown } | null;
  return typeof body?.round === 'number' && Number.isInteger(body.round) && body.round > 0 && body.round < 1000 ? body.round : null;
}

party.get('/party', async (c) => {
  const row = await openPartyOf(c.env.DB, c.get('user').id);
  return c.json({ room: row ? { id: row.id, expires_at: row.expires_at } : null });
});

party.post('/party', async (c) => {
  if (!c.env.PARTY_ROOM) return c.json(NOT_SET_UP, 503);
  const user = c.get('user');
  for (let old = await openPartyOf(c.env.DB, user.id), i = 0; old && i < 5; old = await openPartyOf(c.env.DB, user.id), i++) await endRoom(c.env, old.id);
  const { row, token } = await createParty(c.env.DB, user.id);
  void trackServer('server.party_created', {}, { env: c.env, userId: user.id });
  return c.json({ room: { id: row.id, expires_at: row.expires_at }, token, app_url: resolveFrontendUrl(c.req.raw, c.env) });
});

party.post('/party/:id/link', async (c) => {
  const row = await openRoom(c);
  if (row instanceof Response) return row;
  const token = await rotatePartyToken(c.env.DB, row.id);
  // Pages that came by the old link and haven't taken a seat yet: they need the new one.
  await stubOf(c.env, row.id).linkReplaced().catch((err: unknown) => console.error('[party] link change failed:', err));
  return c.json({ token, app_url: resolveFrontendUrl(c.req.raw, c.env) });
});

party.post('/party/:id/join', async (c) => {
  const row = await openRoom(c);
  if (row instanceof Response) return row;
  return c.json({ ticket: await createJoinTicket(c.env, scope(row.id), `host:${row.host_id}`), ws_path: wsPath(row.id) });
});

party.post('/party/:id/speech', async (c) => {
  const row = await openRoom(c);
  if (row instanceof Response) return row;
  const round = await roundOf(c);
  if (round === null) return c.json({ error: 'round is required' }, 400);
  const text = await stubOf(c.env, row.id).speech(round);
  if (!text) return c.json({ error: 'Nothing to say yet' }, 409);
  c.header('Cache-Control', 'no-store');
  // Hermetic E2E: a silent clip, checked first.
  if (c.env.E2E_TEST_MODE === 'true') return c.json({ audio_base64: bytesToBase64(fakeClip(text, 1)), content_type: 'audio/mpeg' });
  // The practice TTS (/api/practice/tts): cache first, then the stored provider order. The curated grammar makes a
  // finite set of sentences and never holds a name, so a clip is made once for everyone.
  const clip = await cachedConversationTTS(c.env, text).catch((err: unknown) => {
    console.error('[party] speech failed:', err instanceof Error ? err.message : err);
    return null;
  });
  if (!clip) return c.json({ error: 'No voice right now', say: text }, 503);
  return c.json({ audio_base64: clip.audioBase64, content_type: clip.contentType });
});

party.post('/party/:id/better', async (c) => {
  const row = await openRoom(c);
  if (row instanceof Response) return row;
  const round = await roundOf(c);
  if (round === null) return c.json({ error: 'round is required' }, 400);
  const room = stubOf(c.env, row.id);
  const said = await room.said(round);
  if (!said) return c.json({ error: 'Nothing was said in that round' }, 409);
  if (said.better) return c.json({ better: said.better });
  const fake = c.env.E2E_TEST_MODE === 'true';
  if (!fake && !c.env.ANTHROPIC_API_KEY) return c.json({ error: 'This needs Claude, which isn’t set up on this server.' }, 503);
  try {
    const better = await betterWay({ zh: said.zh, en: said.en, lines: said.lines }, { apiKey: c.env.ANTHROPIC_API_KEY, fake });
    await room.keepBetter(round, better);
    return c.json({ better });
  } catch (error) {
    console.error('[party] better way failed:', error instanceof Error ? error.message : error);
    await room.keepBetter(round, null).catch(() => undefined);
    const retryable = !(error instanceof StructuredCallError) || error.retryable;
    return c.json({ error: 'No answer right now.', retryable }, retryable ? 503 : 502);
  }
});

party.post('/party/:id/end', async (c) => {
  const row = await ownPartyRow(c.env.DB, c.get('user').id, c.req.param('id'));
  if (!row) return c.json({ error: 'Party not found' }, 404);
  if (c.env.PARTY_ROOM) await endRoom(c.env, row.id);
  else await markPartyEnded(c.env.DB, row.id);
  return c.json({ ended: true });
});

export default party;

/** The guest page's routes and the socket (both sides). BEFORE the auth middleware. */
export function mountPartyPublic(app: Hono<{ Bindings: Env }>): void {
  app.post('/api/party/join', async (c) => {
    if (Number(c.req.header('Content-Length')) > 1000) return c.json({ error: 'Bad request' }, 413);
    const raw = await c.req.text().catch(() => '');
    if (raw.length > 1000) return c.json({ error: 'Bad request' }, 413);
    let body: { token?: unknown; room?: unknown; key?: unknown };
    try {
      body = (JSON.parse(raw || '{}') ?? {}) as typeof body;
    } catch {
      return c.json({ error: 'Bad request' }, 400);
    }
    const back = typeof body.room === 'string' && isPartySecret(body.key);
    // A whole family is one IP address, and phones that lock come back again and again: their own budget.
    const ip = c.req.header('CF-Connecting-IP') ?? 'unknown';
    if (!(await allowRequest({ PODCAST_RATE_LIMITER: c.env.PLAY_RATE_LIMITER }, `${back ? 'party-back' : 'party'}:${ip}`))) return c.json({ error: 'Too many tries — wait a minute' }, 429);
    if (!c.env.PARTY_ROOM) return c.json(NOT_SET_UP, 503);
    let row: PartyRoomRow | null;
    if (back) {
      row = await getPartyRow(c.env.DB, body.room as string);
      if (row && (!partyOpen(row) || !(await stubOf(c.env, row.id).hasSeat(body.key as string)))) row = null;
    } else row = await partyForToken(c.env.DB, body.token);
    // One answer for "no such link", "it's over" and "that seat is gone". (The security log counts it as token.invalid.)
    if (!row) return c.json({ error: 'Or this link is an old one. Ask for the QR code and scan it again.' }, 404);
    return c.json({ ticket: await createJoinTicket(c.env, scope(row.id), back ? 'back' : `new:${partyLinkMark(row)}`), ws_path: wsPath(row.id), room: row.id, host_name: await hostFirstName(c.env.DB, row.host_id) });
  });

  app.get('/api/party/:id/ws', async (c) => {
    if (c.req.header('Upgrade') !== 'websocket') return c.json({ error: 'Expected a WebSocket' }, 426);
    if (!c.env.PARTY_ROOM) return c.json(NOT_SET_UP, 503);
    const id = c.req.param('id');
    if (!/^[\w-]{1,64}$/.test(id)) return c.json({ error: 'Not found' }, 404);
    const claims = await verifyJoinTicket(c.env, c.req.query('ticket'), scope(id));
    if (!claims) return c.json({ error: 'Unauthorized' }, 401);
    const host = claims.userId.startsWith('host:');
    // A new seat only by the link as it is now: a ticket outlives a replaced link by up to a minute.
    const fresh = claims.userId.startsWith('new:');
    if (host || fresh) {
      const row = await getPartyRow(c.env.DB, id);
      if (!row || (host ? `host:${row.host_id}` : `new:${partyLinkMark(row)}`) !== claims.userId) return c.json({ error: 'Unauthorized' }, 401);
    } else if (claims.userId !== 'back') return c.json({ error: 'Unauthorized' }, 401);
    const headers = forwardableHeaders(c.req.raw.headers);
    headers.set('X-Party-Id', id);
    headers.set('X-Party-Side', host ? 'host' : 'guest');
    headers.set('X-Party-New', fresh ? '1' : '0');
    return stubOf(c.env, id).fetch(new Request(c.req.raw.url, { headers }));
  });
}
