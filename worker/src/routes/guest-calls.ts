/**
 * 🔗 Guest links for video calls (docs/VIDEO_CALLS.md "Guest links").
 *
 * The host (signed in — mounted after the auth middleware, `guestLinkRoutes`):
 *   GET    /calls/:id/guest-link                 → { link | null, guests } — the link that still works (never its token)
 *                                                  and the call's guests (names + status, for the invite button)
 *   POST   /calls/:id/guest-link { max_guests }  → 201 { link, url } — a new link (the token is in `url`'s fragment and
 *                                                  is shown ONCE; only its hash is kept); the call's previous link is
 *                                                  turned off and its guests disconnected
 *   DELETE /calls/:id/guest-link                 → { revoked } — turn it off now: its guests are disconnected
 *   POST   /calls/:id/guests/:guestId/invite     → 201 { url, delivered } — an app invite for a guest who was in the call
 *                                                  (the normal invite flow: needs can_invite; one use, 14 days); it shows
 *                                                  on that guest's page only
 *
 * The guest (NO account — public, before the auth middleware, `mountGuestCallPublic`):
 *   POST   /guest-calls/peek { token }           → { host, expires_at } | 404 / 410 { error, reason, host? }
 *   POST   /guest-calls/join { token, name }     → { credential, guest_id, call_id, host, name, expires_at } — into the lobby
 *   POST   /guest-calls/ticket                   Bearer gc_… → { ticket, ws_path } — a one-minute ticket for the room socket
 *   POST   /guest-calls/ice-servers              Bearer gc_… → { ice_servers, turn } — ONLY once the host let them in
 *                                                  (TURN costs money: cost guard `guest`)
 *   GET    /guest-calls/me                       Bearer gc_… → { status, host, expires_at, invite_url }
 *   GET    /guest-calls/:callId/ws?ticket=       the CallRoom socket for that guest (lobby first)
 *
 * The link's token rides in the guest page's URL FRAGMENT (`/g#<token>`, never sent to a server) and then only
 * in POST bodies; the credential only in the Authorization header. Neither is ever logged, nor put in
 * analytics or error reports. Join attempts are rate-limited per IP and per token (GUEST_CALL_RATE_LIMITER).
 */
import { Hono, type Context } from 'hono';
import type { Env } from '../types';
import {
  GuestLinkError,
  createGuestLink,
  currentGuestLink,
  guestForCredential,
  guestSeatById,
  joinGuestLobby,
  listCallGuests,
  peekGuestLink,
  revokeCallLinks,
  seatProblem,
  sha256Hex,
  type GuestSeat,
} from '../services/calls/guest-links';
import { GUEST_USER_PREFIX, guestCredentialFrom, guestUserId, guestLinkUrl, isGuestTokenShaped, isGuestUserId, sanitizeInstance } from '@shared/calls';
import { createJoinTicket, verifyJoinTicket } from '../services/calls/ticket';
import { getIceServers } from '../services/calls/ice';
import { forwardableHeaders } from '../services/http/trusted-headers';
import { resolveFrontendUrl } from '../services/hosts';
import { allowRequest } from '../services/podcast-feed';
import { guestCostGuard } from '../middleware/cost-guard';
import { trackServer } from '../services/analytics/server-events';
import { createInvite, userMayInvite } from '../db/invite-queries';

const guestLinks = new Hono<{ Bindings: Env }>();

function fail(c: Context, error: unknown): Response {
  if (error instanceof GuestLinkError) {
    const host = (error as GuestLinkError & { host?: string }).host;
    return c.json({ error: error.message, ...(error.reason ? { reason: error.reason } : {}), ...(host ? { host } : {}) }, error.status);
  }
  console.error('[guest-calls]', error instanceof Error ? error.message : 'failed');
  return c.json({ error: 'Something went wrong' }, 500);
}

const room = (env: Env, callId: string) => env.CALL_ROOM!.get(env.CALL_ROOM!.idFromName(callId));

/** Disconnect the guests of links that were just turned off (best effort: the room also refuses them by itself). */
async function disconnectLinks(env: Env, callId: string, linkIds: string[]): Promise<void> {
  if (!env.CALL_ROOM || linkIds.length === 0) return;
  try {
    await room(env, callId).revokeGuestLinks(callId, linkIds);
  } catch (err) {
    console.error('[guest-calls] room revoke failed:', err instanceof Error ? err.message : 'failed');
  }
}

guestLinks.get('/calls/:id/guest-link', async (c) => {
  try {
    const user = c.get('user');
    const callId = c.req.param('id');
    const call = await c.env.DB.prepare('SELECT created_by, relationship_id FROM calls WHERE id = ?').bind(callId).first<{ created_by: string; relationship_id: string | null }>();
    if (!call || call.created_by !== user.id) return c.json({ error: 'Call not found' }, 404);
    return c.json({
      link: await currentGuestLink(c.env.DB, user.id, callId),
      guests: await listCallGuests(c.env.DB, callId),
      can_invite: userMayInvite(user),
      allowed: !call.relationship_id,
    });
  } catch (error) {
    return fail(c, error);
  }
});

guestLinks.post('/calls/:id/guest-link', async (c) => {
  try {
    if (!c.env.CALL_ROOM) return c.json({ error: 'Video calls are not set up on this server' }, 503);
    const user = c.get('user');
    const callId = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as { max_guests?: unknown };
    const { link, token, revoked } = await createGuestLink(c.env.DB, user.id, callId, body.max_guests);
    await disconnectLinks(c.env, callId, revoked);
    // The token is in this answer once (the fragment of `url`); only its hash is kept.
    return c.json({ link, url: guestLinkUrl(resolveFrontendUrl(c.req.raw, c.env), token) }, 201);
  } catch (error) {
    return fail(c, error);
  }
});

guestLinks.delete('/calls/:id/guest-link', async (c) => {
  try {
    const user = c.get('user');
    const callId = c.req.param('id');
    const call = await c.env.DB.prepare('SELECT created_by FROM calls WHERE id = ?').bind(callId).first<{ created_by: string }>();
    if (!call || call.created_by !== user.id) return c.json({ error: 'Call not found' }, 404);
    const revoked = await revokeCallLinks(c.env.DB, user.id, callId);
    await disconnectLinks(c.env, callId, revoked);
    return c.json({ revoked: revoked.length });
  } catch (error) {
    return fail(c, error);
  }
});

/** "Invite <name> to the app": the existing invite flow (can_invite, one use), shown to that guest only. */
guestLinks.post('/calls/:id/guests/:guestId/invite', async (c) => {
  try {
    const user = c.get('user');
    if (!userMayInvite(user)) return c.json({ error: 'Only approved inviters can invite new people — ask the admin to enable this for you.' }, 403);
    const callId = c.req.param('id');
    const guestId = c.req.param('guestId');
    const call = await c.env.DB.prepare('SELECT created_by FROM calls WHERE id = ?').bind(callId).first<{ created_by: string }>();
    if (!call || call.created_by !== user.id) return c.json({ error: 'Call not found' }, 404);
    const guest = await c.env.DB
      .prepare(`SELECT id, display_name, status, invite_id FROM call_guests WHERE id = ? AND call_id = ? AND status IN ('admitted', 'removed') AND admitted_at IS NOT NULL`)
      .bind(guestId, callId)
      .first<{ id: string; display_name: string; status: string; invite_id: string | null }>();
    if (!guest) return c.json({ error: 'Only someone who was in the call can be invited from here' }, 404);
    const frontend = resolveFrontendUrl(c.req.raw, c.env);
    let inviteId = guest.invite_id;
    if (!inviteId) {
      const invite = await createInvite(c.env.DB, {
        created_by: user.id,
        email: null,
        inviter_role: null,
        share_deck_ids: [],
        max_uses: 1,
        expires_in_days: 14,
        note: `Video call guest: ${guest.display_name}`.slice(0, 200),
        welcome_message: null,
      });
      inviteId = invite.id;
      await c.env.DB.prepare('UPDATE call_guests SET invite_id = ? WHERE id = ?').bind(inviteId, guest.id).run();
    }
    const url = `${frontend}/join/${inviteId}`;
    let delivered = false;
    if (c.env.CALL_ROOM) delivered = await room(c.env, callId).guestInvite(callId, guest.id, url).catch(() => false);
    return c.json({ url, delivered }, 201);
  } catch (error) {
    return fail(c, error);
  }
});

export default guestLinks;

// ---------------------------------------------------------------- the guest's side (public)

function clientIp(c: Context): string {
  return c.req.header('CF-Connecting-IP') ?? 'unknown';
}

/** Per IP, and per token (whatever IPs it comes from): a guess at a 256-bit token is hopeless; this keeps floods off D1. */
async function rateLimited(c: Context<{ Bindings: Env }>, token?: string): Promise<boolean> {
  const limiter = { PODCAST_RATE_LIMITER: c.env.GUEST_CALL_RATE_LIMITER };
  if (!(await allowRequest(limiter, `gcall:ip:${clientIp(c)}`))) return true;
  if (token && isGuestTokenShaped(token) && !(await allowRequest(limiter, `gcall:tok:${(await sha256Hex(token)).slice(0, 24)}`))) return true;
  return false;
}

async function smallJson(c: Context): Promise<Record<string, unknown> | null> {
  const n = Number(c.req.header('Content-Length'));
  if (Number.isFinite(n) && n > 2000) return null;
  const raw = await c.req.text().catch(() => '');
  if (raw.length > 2000) return null;
  try {
    const v = JSON.parse(raw || '{}') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const TOO_MANY = { error: 'Too many tries — wait a minute and try again.' };

/** The guest behind the request's `Authorization: Bearer gc_…`, if that credential still works. */
async function seatFor(c: Context<{ Bindings: Env }>): Promise<{ seat: GuestSeat } | { response: Response }> {
  const credential = guestCredentialFrom(c.req.header('Authorization'));
  const seat = credential ? await guestForCredential(c.env.DB, credential) : null;
  if (!seat) return { response: c.json({ error: 'This link doesn’t work', reason: 'invalid' }, 401) };
  const problem = seatProblem(seat);
  if (problem) return { response: c.json({ error: problem.message, reason: problem.reason, host: seat.host }, problem.status) };
  return { seat };
}

const ticketScope = (callId: string) => `guest-call:${callId}`;

export function mountGuestCallPublic(app: Hono<{ Bindings: Env }>): void {
  app.post('/api/guest-calls/peek', async (c) => {
    const body = await smallJson(c);
    if (!body) return c.json({ error: 'Bad request' }, 400);
    if (await rateLimited(c, body.token as string)) return c.json(TOO_MANY, 429);
    try {
      return c.json(await peekGuestLink(c.env.DB, body.token));
    } catch (error) {
      return fail(c, error);
    }
  });

  app.post('/api/guest-calls/join', async (c) => {
    const body = await smallJson(c);
    if (!body) return c.json({ error: 'Bad request' }, 400);
    if (await rateLimited(c, body.token as string)) return c.json(TOO_MANY, 429);
    const guarded = await guestCostGuard(c, `ip:${clientIp(c)}`);
    if (guarded) return guarded;
    try {
      const lobby = await joinGuestLobby(c.env.DB, body.token, body.name);
      const host = await c.env.DB.prepare('SELECT host_id, max_guests FROM call_guest_links l JOIN call_guests g ON g.link_id = l.id WHERE g.id = ?').bind(lobby.guest_id).first<{ host_id: string; max_guests: number }>();
      if (host) void trackServer('server.call_guest_joined', { max_guests: host.max_guests }, { env: c.env, userId: host.host_id });
      return c.json(lobby, 201);
    } catch (error) {
      return fail(c, error);
    }
  });

  app.post('/api/guest-calls/ticket', async (c) => {
    if (!c.env.CALL_ROOM) return c.json({ error: 'Video calls are not set up on this server' }, 503);
    if (await rateLimited(c)) return c.json(TOO_MANY, 429);
    const got = await seatFor(c);
    if ('response' in got) return got.response;
    const { guest } = got.seat;
    return c.json({ ticket: await createJoinTicket(c.env, ticketScope(guest.call_id), guestUserId(guest.id)), ws_path: `/api/guest-calls/${guest.call_id}/ws`, call_id: guest.call_id });
  });

  // TURN credentials (and STUN) — only to a guest the host let in: nobody in the lobby relays media through our TURN.
  app.post('/api/guest-calls/ice-servers', async (c) => {
    const got = await seatFor(c);
    if ('response' in got) return got.response;
    const { guest } = got.seat;
    if (guest.status !== 'admitted') return c.json({ error: 'Wait to be let in' }, 403);
    const guarded = await guestCostGuard(c, `guest:${guest.id}`);
    if (guarded) return guarded;
    const ice = await getIceServers(c.env);
    return c.json({ ice_servers: ice.iceServers, turn: ice.turn });
  });

  app.get('/api/guest-calls/me', async (c) => {
    const credential = guestCredentialFrom(c.req.header('Authorization'));
    const seat = credential ? await guestForCredential(c.env.DB, credential) : null;
    if (!seat) return c.json({ error: 'This link doesn’t work', reason: 'invalid' }, 401);
    const problem = seatProblem(seat);
    // After the call ended the guest's page may still ask for its invite (until the link's own end).
    if (problem && problem.reason !== 'ended') return c.json({ error: problem.message, reason: problem.reason, host: seat.host }, problem.status);
    return c.json({
      status: problem ? 'ended' : seat.guest.status,
      host: seat.host,
      expires_at: seat.link.expires_at,
      invite_url: seat.guest.invite_id ? `${resolveFrontendUrl(c.req.raw, c.env)}/join/${seat.guest.invite_id}` : null,
    });
  });

  app.get('/api/guest-calls/:callId/ws', async (c) => {
    if (c.req.header('Upgrade') !== 'websocket') return c.json({ error: 'Expected a WebSocket' }, 426);
    if (!c.env.CALL_ROOM) return c.json({ error: 'Video calls are not set up on this server' }, 503);
    const callId = c.req.param('callId');
    if (!/^[\w-]{1,64}$/.test(callId)) return c.json({ error: 'Not found' }, 404);
    const claims = await verifyJoinTicket(c.env, c.req.query('ticket'), ticketScope(callId));
    if (!claims || !isGuestUserId(claims.userId)) return c.json({ error: 'Unauthorized' }, 401);
    // The seat again (the ticket is a minute old at most; the link may have been turned off since).
    const seat = await guestSeatById(c.env.DB, claims.userId.slice(GUEST_USER_PREFIX.length), callId);
    if (!seat) return c.json({ error: 'Unauthorized' }, 401);
    const problem = seatProblem(seat);
    if (problem) return c.json({ error: problem.message, reason: problem.reason }, problem.status);
    const headers = forwardableHeaders(c.req.raw.headers);
    headers.set('X-Call-Id', callId);
    headers.set('X-User-Id', claims.userId);
    headers.set('X-Guest-Id', seat.guest.id);
    headers.set('X-Guest-Link', seat.link.id);
    headers.set('X-Guest-Exp', String(seat.link.expires_at));
    headers.set('X-Guest-Name', encodeURIComponent(seat.guest.display_name));
    headers.set('X-Guest-Host', encodeURIComponent(seat.host));
    headers.set('X-Guest-Seated', seat.guest.status === 'admitted' ? '1' : '0');
    const instance = sanitizeInstance(c.req.query('instance'));
    if (instance) headers.set('X-Instance', instance);
    return room(c.env, callId).fetch(new Request(c.req.raw.url, { headers }));
  });
}
