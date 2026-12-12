/**
 * 🔗 Guest links for video calls (worker routes/guest-calls.ts, docs/VIDEO_CALLS.md "Guest links").
 *
 * Host side (signed in): make / read / turn off the call's link, invite a guest to the app.
 * Guest side (no account, the /g page): peek, join the lobby, room tickets, TURN once let in, /me.
 * The guest calls never carry the session (`credentials: 'omit'`, no session header): only the link's
 * token in a POST body, then the guest credential in the Authorization header.
 */
import { API_BASE, getAuthHeaders, authEvents } from './client';
import type { GuestLinkState, GuestStatus } from '@shared/calls';
import type { CallJoinInfo } from '../types/calls';

const API_PATH = `${API_BASE}/api`;

export interface GuestLinkInfo {
  id: string;
  call_id: string;
  max_guests: number;
  admitted_count: number;
  created_at: number;
  expires_at: number;
  revoked_at: number | null;
  state: GuestLinkState;
}

export interface CallGuestRow {
  id: string;
  display_name: string;
  status: 'waiting' | 'admitted' | 'declined' | 'removed';
  created_at: number;
  admitted_at: number | null;
  invited: boolean;
}

export interface GuestLinkStatus {
  link: GuestLinkInfo | null;
  guests: CallGuestRow[];
  can_invite: boolean;
  /** Guest links are for the host's own solo calls. */
  allowed: boolean;
}

async function hostRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_PATH}${url}`, {
    ...options,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders(), ...(options?.headers as Record<string, string> | undefined) },
  });
  if (response.status === 401) {
    authEvents.onUnauthorized();
    throw new Error('Unauthorized');
  }
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { error?: string };
    throw Object.assign(new Error(error.error || `HTTP ${response.status}`), { status: response.status });
  }
  return response.json() as Promise<T>;
}

export const getGuestLink = (callId: string) => hostRequest<GuestLinkStatus>(`/calls/${encodeURIComponent(callId)}/guest-link`);

/** A new link (the call's previous one stops working). `url` carries the token — shown once, never stored by the server. */
export const createGuestLink = (callId: string, maxGuests: number) =>
  hostRequest<{ link: GuestLinkInfo; url: string }>(`/calls/${encodeURIComponent(callId)}/guest-link`, { method: 'POST', body: JSON.stringify({ max_guests: maxGuests }) });

export const revokeGuestLink = (callId: string) => hostRequest<{ revoked: number }>(`/calls/${encodeURIComponent(callId)}/guest-link`, { method: 'DELETE' });

export const inviteGuestToApp = (callId: string, guestId: string) =>
  hostRequest<{ url: string; delivered: boolean }>(`/calls/${encodeURIComponent(callId)}/guests/${encodeURIComponent(guestId)}/invite`, { method: 'POST' });

// ---------------------------------------------------------------- the guest page

export class GuestApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason: GuestStatus | null,
    readonly host: string | null,
  ) {
    super(message);
  }
}

async function guestRequest<T>(path: string, init: { method: 'GET' | 'POST'; body?: unknown; credential?: string }): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (init.credential) headers.Authorization = `Bearer ${init.credential}`;
  let response: Response;
  try {
    response = await fetch(`${API_PATH}${path}`, {
      method: init.method,
      credentials: 'omit',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new GuestApiError('You’re offline — connect to the internet and try again.', 0, null, null);
  }
  const body = (await response.json().catch(() => ({}))) as { error?: string; reason?: string; host?: string } & Record<string, unknown>;
  if (!response.ok) {
    const reason = (body.reason as GuestStatus | undefined) ?? (response.status === 404 || response.status === 401 ? 'invalid' : null);
    throw new GuestApiError(body.error || `HTTP ${response.status}`, response.status, reason, body.host ?? null);
  }
  return body as T;
}

export const peekGuestCall = (token: string) => guestRequest<{ host: string; expires_at: number }>('/guest-calls/peek', { method: 'POST', body: { token } });

export interface GuestLobby {
  credential: string;
  guest_id: string;
  call_id: string;
  host: string;
  name: string;
  expires_at: number;
}

export const joinGuestCall = (token: string, name: string) => guestRequest<GuestLobby>('/guest-calls/join', { method: 'POST', body: { token, name } });

/** A one-minute ticket for the room socket (each connect asks again). */
export async function guestTicket(credential: string): Promise<CallJoinInfo> {
  const t = await guestRequest<{ ticket: string; ws_path: string }>('/guest-calls/ticket', { method: 'POST', credential });
  return { ticket: t.ticket, ws_path: t.ws_path, ice_servers: [], turn: false };
}

/** STUN + TURN — only while this guest is in the call; the credentials live ≤ 30 min (`ttl_s`), so the page refreshes them. */
export const guestIceServers = (credential: string) =>
  guestRequest<{ ice_servers: RTCIceServer[]; turn: boolean; ttl_s?: number }>('/guest-calls/ice-servers', { method: 'POST', credential });

export const guestMe = (credential: string) =>
  guestRequest<{ status: string; host: string; expires_at: number; invite_url: string | null }>('/guest-calls/me', { method: 'GET', credential });
