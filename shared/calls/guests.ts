/**
 * 🔗 Guest links for video calls (docs/VIDEO_CALLS.md "Guest links").
 *
 * The host (a signed-in user) makes a link for ONE of his own solo calls; someone with no
 * account opens it (`/g#<token>`), types a name, waits in a lobby, and the host admits or
 * declines them. These are the pure rules both the worker (routes, the CallRoom) and the
 * apps follow:
 *
 * - the link's state: active | expired | revoked | full (`guestLinkState`);
 * - names: plain text, trimmed, ≤ GUEST_NAME_MAX characters (`sanitizeGuestName`);
 * - how many people a link admits (`clampMaxGuests`: 1–4, default 1) — the call itself stays
 *   two people, so guests come in one at a time;
 * - what a guest's socket may send (`guestMaySend`) and receive (`guestMayReceive`) in the room,
 *   and which board pages a guest sees (`guestVisiblePageIds`: only pages made in this call);
 * - who may be admitted (`admitProblem`).
 *
 * The token itself is a bearer secret: ≥ 128 bits from the CSPRNG (GUEST_TOKEN_BYTES), only its
 * SHA-256 is stored, it travels in the link's FRAGMENT (never sent to a server by the browser)
 * and then only in a POST body. It is never logged or put in analytics.
 */

/** A link works this long after it was made, at most. */
export const GUEST_LINK_TTL_MS = 2 * 60 * 60 * 1000;
/** How many people a link admits, by default and at most (one at a time: the call holds two). */
export const DEFAULT_MAX_GUESTS = 1;
export const MAX_MAX_GUESTS = 4;
/** A guest's display name: plain text, at most this many characters. */
export const GUEST_NAME_MAX = 40;
/** Random bytes in a link's token / a guest's credential (256 bits; ≥ 128 required). */
export const GUEST_TOKEN_BYTES = 32;
/** Lobby entries one link may make (a declined guest may try again — but not for ever). */
export const MAX_GUEST_JOINS_PER_LINK = 20;
/** The guest credential's prefix (`Authorization: Bearer gc_…`) — never a session token. */
export const GUEST_CREDENTIAL_PREFIX = 'gc_';
/** A guest's id in the room (`userId` of its socket): never a real user id. */
export const GUEST_USER_PREFIX = 'guest:';

export type GuestLinkState = 'active' | 'expired' | 'revoked' | 'full';

export interface GuestLinkLike {
  expires_at: number;
  revoked_at: number | null;
  max_guests: number;
  admitted_count: number;
}

/** What a link is right now. Revoked wins over expired, expired over full. */
export function guestLinkState(link: GuestLinkLike, now: number): GuestLinkState {
  if (link.revoked_at !== null && link.revoked_at !== undefined) return 'revoked';
  if (!(link.expires_at > now)) return 'expired';
  if (link.admitted_count >= link.max_guests) return 'full';
  return 'active';
}

/** 1–4 (whole numbers); anything else → the default 1. */
export function clampMaxGuests(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_MAX_GUESTS;
  return Math.min(MAX_MAX_GUESTS, Math.max(1, Math.floor(n)));
}

// Control characters, zero-width / bidi controls and the BOM: a name is shown as plain text, and
// these could reorder or hide what the host reads ("Admit <name>").
// eslint-disable-next-line no-control-regex
const HIDDEN_CHARS = /[\u0000-\u001f\u007f-\u009f­؜ᅟᅠ឴឵᠎​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ￰-￻]/g;

/**
 * A guest's display name: hidden / control characters dropped, white space collapsed, trimmed,
 * at most GUEST_NAME_MAX characters (code points, never half a surrogate pair). Empty → null.
 * Always shown as plain text (React text, Compose Text) — never HTML.
 */
export function sanitizeGuestName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.slice(0, 1000).replace(HIDDEN_CHARS, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  const chars = Array.from(cleaned);
  const capped = chars.length > GUEST_NAME_MAX ? chars.slice(0, GUEST_NAME_MAX).join('').trim() : cleaned;
  return capped || null;
}

/** The host's first name for the guest's page ("Waiting for Jerome to let you in"). */
export function hostFirstName(name: string | null | undefined): string {
  const first = (name ?? '').trim().split(/\s+/)[0] ?? '';
  return sanitizeGuestName(first) ?? 'the host';
}

export function guestUserId(guestId: string): string {
  return `${GUEST_USER_PREFIX}${guestId}`;
}

export function isGuestUserId(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith(GUEST_USER_PREFIX);
}

/** The guest page's address: the token rides in the fragment, which browsers never send to a server. */
export function guestLinkUrl(appOrigin: string, token: string): string {
  return `${appOrigin.replace(/\/+$/, '')}/g#${token}`;
}

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{22,128}$/;

/** A string shaped like a link token (base64url, ≥ 128 bits). Says nothing about whether it works. */
export function isGuestTokenShaped(token: unknown): token is string {
  return typeof token === 'string' && TOKEN_SHAPE.test(token);
}

/** The token from the guest page's fragment (`#<token>`), else null. */
export function guestTokenFromHash(hash: string | null | undefined): string | null {
  const t = (hash ?? '').replace(/^#/, '').trim();
  return isGuestTokenShaped(t) ? t : null;
}

/** The credential from an `Authorization` header (`Bearer gc_…`), else null. */
export function guestCredentialFrom(header: string | null | undefined): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec((header ?? '').trim());
  if (!m || !m[1].startsWith(GUEST_CREDENTIAL_PREFIX)) return null;
  const secret = m[1].slice(GUEST_CREDENTIAL_PREFIX.length);
  return isGuestTokenShaped(secret) ? m[1] : null;
}

/**
 * Room messages a guest's socket may send once it is in the call — exactly what the /g page uses:
 * signalling, its media state, chat, and the text board (typing, its caret, turning to a page it may
 * see). Everything else is dropped: the drawing board and drawings on a shared screen (the guest page
 * has neither; an `annot_clear` would wipe the host's), activities, the lesson's goals / checklist,
 * materials, the timer, the shared view, "show", ending the call for everyone, board page management,
 * diagnostics, guest controls. In the lobby only `ping` and `leave` count (GUEST_LOBBY_MESSAGES).
 */
export const GUEST_IN_CALL_MESSAGES: ReadonlySet<string> = new Set([
  'signal',
  'state',
  'chat',
  'text',
  'text_cursor',
  'page_open',
  'ping',
  'leave',
]);
export const GUEST_LOBBY_MESSAGES: ReadonlySet<string> = new Set(['ping', 'leave']);

export function guestMaySend(type: unknown, inCall: boolean): boolean {
  if (typeof type !== 'string') return false;
  return (inCall ? GUEST_IN_CALL_MESSAGES : GUEST_LOBBY_MESSAGES).has(type);
}

/**
 * Room messages never sent to a guest: the host's lesson data (activities and their poses, goals,
 * the checklist, materials, "shown" / the shared view, the timer) and the host-only guest list.
 */
export const GUEST_BLOCKED_SERVER_MESSAGES: ReadonlySet<string> = new Set([
  'activity',
  'pose',
  'goals',
  'lesson_plan',
  'material',
  'material_annots',
  'shown',
  'view',
  'timer',
  'guests',
  'share_stopped',
]);

/** Page-scoped messages: a guest gets them only for a page it may see. */
const PAGE_MESSAGES: ReadonlySet<string> = new Set(['page_doc', 'page_view', 'page_preview', 'page_summon', 'page_items', 'text', 'text_cursor']);

/**
 * May this server message reach a guest? `visible` = the board pages it may see. Drawing messages
 * on a material (a `target`) are the host's material — never.
 */
export function guestMayReceive(msg: { type: string; page?: unknown; target?: unknown }, visible: ReadonlySet<string>): boolean {
  if (GUEST_BLOCKED_SERVER_MESSAGES.has(msg.type)) return false;
  if (msg.type.startsWith('annot') && msg.target) return false;
  if (PAGE_MESSAGES.has(msg.type) && typeof msg.page === 'string' && !visible.has(msg.page)) return false;
  return true;
}

/**
 * The board pages a guest sees: only pages MADE in this call (the host's board keeps every
 * earlier call's writing — never the guest's to read). Oldest first, as the strip shows them.
 */
export function guestVisiblePageIds(pages: ReadonlyArray<{ id: string; call_id?: string | null }>, callId: string): string[] {
  if (!callId) return [];
  return pages.filter((p) => p.call_id === callId).map((p) => p.id);
}

/** Why a waiting guest can't be admitted now (null = they can). */
export type AdmitProblem = 'not_host' | 'host_away' | 'call_full' | 'expired' | 'revoked' | 'full' | 'gone';

export function admitProblem(opts: {
  /** The one asking is the call's host. */
  byHost: boolean;
  /** The host has a socket in the call right now. */
  hostPresent: boolean;
  /** People in the call besides the host (other guests already in it). */
  othersInCall: number;
  /** The guest's link right now (`seated` guests already hold a seat: `full` doesn't stop them). */
  link: GuestLinkState;
  seated: boolean;
  /** The guest's socket is still there, waiting. */
  waiting: boolean;
  /** Most people a call holds (MAX_CALL_PEERS). */
  capacity: number;
}): AdmitProblem | null {
  if (!opts.byHost) return 'not_host';
  if (!opts.waiting) return 'gone';
  if (!opts.hostPresent) return 'host_away';
  if (opts.link === 'revoked') return 'revoked';
  if (opts.link === 'expired') return 'expired';
  if (opts.link === 'full' && !opts.seated) return 'full';
  if (1 + opts.othersInCall >= opts.capacity) return 'call_full';
  return null;
}

/** What the guest's page shows for each state of its seat. */
export type GuestStatus = 'waiting' | 'host_away' | 'declined' | 'removed' | 'expired' | 'revoked' | 'full' | 'ended' | 'invalid';

/** Close codes of a guest's socket the guest page treats as final (no reconnect). */
export const GUEST_CLOSE_CODES: Readonly<Record<'declined' | 'removed' | 'expired' | 'revoked' | 'ended', number>> = {
  declined: 4011,
  removed: 4012,
  expired: 4013,
  revoked: 4014,
  ended: 4015,
};

export function guestStatusForClose(code: number): GuestStatus | null {
  for (const [status, c] of Object.entries(GUEST_CLOSE_CODES)) if (c === code) return status as GuestStatus;
  return null;
}

/** The guest page's words for a final state (`host` = the host's first name). */
export function guestStatusMessage(status: GuestStatus, host: string): { title: string; body: string } {
  switch (status) {
    case 'waiting':
      return { title: `Waiting for ${host} to let you in`, body: 'Stay on this page — the call opens as soon as they admit you.' };
    case 'host_away':
      return { title: `${host} has lost connection`, body: 'Stay on this page — you’ll be back in the call when they return.' };
    case 'declined':
      return { title: `${host} didn’t let you in`, body: 'If this is a mistake, ask them for a new link.' };
    case 'removed':
      return { title: `${host} removed you from the call`, body: 'You can close this page.' };
    case 'expired':
      return { title: 'This link has expired', body: `Call links work for two hours. Ask ${host === 'the host' ? 'the person who sent it' : host} for a new one.` };
    case 'revoked':
      return { title: 'This link has been turned off', body: 'Ask the person who sent it for a new one.' };
    case 'full':
      return { title: 'This link has been used', body: 'It has let in as many people as it can. Ask the person who sent it for a new one.' };
    case 'ended':
      return { title: 'The call has ended', body: 'Thanks for joining. You can close this page.' };
    case 'invalid':
    default:
      return { title: 'This link doesn’t work', body: 'Check you opened the whole link, or ask the person who sent it for a new one.' };
  }
}

/** One guest as the host's apps see it (room message `guests`). */
export interface GuestEntry {
  /** The guest's id (its room user id is `guest:<id>`). */
  id: string;
  name: string;
  /** waiting = in the lobby; in_call = admitted and in the call; held = admitted, waiting for room in the call. */
  status: 'waiting' | 'in_call' | 'held';
  /** Epoch ms the socket arrived. */
  since: number;
  /** The host made an app invite for them (shown on their page). */
  invited?: boolean;
}

/** The host's words when an admit can't happen. */
export function admitProblemMessage(problem: AdmitProblem, guest: string): string {
  switch (problem) {
    case 'call_full':
      return `The call holds two people — remove the other guest before admitting ${guest}.`;
    case 'full':
      return `The link has let in as many people as it can — make a new link to admit ${guest}.`;
    case 'expired':
      return 'The link has expired — make a new one.';
    case 'revoked':
      return 'The link was turned off — make a new one.';
    case 'host_away':
      return 'Join the call first.';
    case 'gone':
      return `${guest} has left the lobby.`;
    case 'not_host':
    default:
      return 'Only the host can let people in.';
  }
}

/** The status words of the host's guest list (Lab CallGuests.statusLabel). */
export function guestStatusLabel(status: GuestEntry['status']): string {
  return status === 'waiting' ? 'waiting' : status === 'in_call' ? 'in the call' : 'waiting for room';
}

/** The host's prompt: "<name> is waiting" (+N more), or null when nobody is (Lab CallGuests.waitingLine). */
export function guestWaitingLine(guests: ReadonlyArray<GuestEntry>): string | null {
  const waiting = guests.filter((g) => g.status === 'waiting');
  if (waiting.length === 0) return null;
  return `${waiting[0].name} is waiting${waiting.length > 1 ? ` (+${waiting.length - 1})` : ''}`;
}
