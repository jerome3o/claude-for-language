/** API client for 🎉 party games (worker routes/party.ts, docs/PARTY_GAMES.md) — the HOST's side. */
import type { BetterLine } from '@shared/party/protocol';
import { API_BASE, authEvents, getAuthHeaders } from './client';

async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API_BASE}/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (response.status === 401) {
    authEvents.onUnauthorized(path);
    throw Object.assign(new Error('Unauthorized'), { status: 401 });
  }
  const json = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw Object.assign(new Error(json.error || `HTTP ${response.status}`), { status: response.status, body: json });
  return json;
}

const id = encodeURIComponent;
export const getOpenParty = () => call<{ room: { id: string; expires_at: number } | null }>('/party').then((r) => r.room);
export const createParty = () => call<{ room: { id: string }; token: string; app_url?: string }>('/party', {});
export const newPartyLink = (room: string) => call<{ token: string; app_url?: string }>(`/party/${id(room)}/link`, {});
export const joinParty = (room: string) => call<{ ticket: string; ws_path: string }>(`/party/${id(room)}/join`, {});
export const endParty = (room: string) => call<{ ended: boolean }>(`/party/${id(room)}/end`, {});
/** 🎮 The round's command as a clip; when the voice service can't, the text for the phone's own voice. */
export async function partySpeech(room: string, round: number): Promise<{ audio_base64: string; content_type: string } | { say: string }> {
  try {
    return await call(`/party/${id(room)}/speech`, { round });
  } catch (err) {
    const say = (err as { body?: { say?: unknown } }).body?.say;
    if (typeof say === 'string') return { say };
    throw err;
  }
}
export const partyBetter = (room: string, round: number) => call<{ better: BetterLine }>(`/party/${id(room)}/better`, { round });
