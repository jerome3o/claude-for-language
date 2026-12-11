/** API client for 🤝 in-person games (worker routes/in-person.ts, docs/IN_PERSON_GAMES.md) — the HOST's side. */
import { API_BASE, authEvents, devWorkerOrigin, getAuthHeaders } from './client';
import type { ActivitySummary, GameBest, GameRoundVerdict } from '@shared/call-activities';
import type { InPersonStatus } from '@shared/in-person';

export interface InPersonGame {
  id: string;
  activity_id: string;
  kind: string;
  title: string;
  title_zh: string | null;
  emoji: string;
  guest_name: string | null;
  status: InPersonStatus;
  record: boolean;
  /** 🇨🇳 Chinese only: English costs a round a star (the host's phone listens). */
  chinese_only?: boolean;
  created_at: number;
  started_at: number | null;
  ended_at: number | null;
  expires_at: number;
  best_stars: number | null;
  summary: ActivitySummary | null;
  has_audio: boolean;
  audio_ms: number | null;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}/api${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders(), ...(init.headers as Record<string, string> | undefined) },
  });
  if (response.status === 401) {
    authEvents.onUnauthorized(path);
    throw Object.assign(new Error('Unauthorized'), { status: 401 });
  }
  if (!response.ok) {
    const e = (await response.json().catch(() => ({}))) as { error?: string };
    throw Object.assign(new Error(e.error || `HTTP ${response.status}`), { status: response.status });
  }
  return (await response.json()) as T;
}

export const listInPersonGames = () => call<{ games: InPersonGame[] }>('/in-person').then((r) => r.games);
export const getInPersonBests = () => call<{ bests: GameBest[] }>('/in-person/bests').then((r) => r.bests);
export const createInPersonGame = (activityId: string, record: boolean, chineseOnly = false) =>
  call<{ game: InPersonGame; token: string; app_url?: string }>('/in-person', { method: 'POST', body: JSON.stringify({ activity_id: activityId, record, chinese_only: chineseOnly }) });
/**
 * 🎲 Game feedback in person: a finished round from the host's phone (what its one mic heard, his typed answer, the round's
 * English) → the round's ✓ / ●. The details come after the game, in its 🕘 history.
 */
export const postInPersonGameRound = (
  id: string,
  body: { session_id: string; activity_id: string; activity_title: string; round: number; round_title: string; heard: string; english: string[] },
  signal?: AbortSignal,
) => call<{ verdict: GameRoundVerdict; waiting: number }>(`/in-person/${encodeURIComponent(id)}/game-feedback`, { method: 'POST', body: JSON.stringify(body), signal });
export const getInPersonGame = (id: string) => call<{ game: InPersonGame }>(`/in-person/${encodeURIComponent(id)}`).then((r) => r.game);
export const newInPersonLink = (id: string) => call<{ token: string; app_url?: string }>(`/in-person/${encodeURIComponent(id)}/link`, { method: 'POST' });
export const joinInPersonGame = (id: string) => call<{ ticket: string; ws_path: string }>(`/in-person/${encodeURIComponent(id)}/join`, { method: 'POST' });
export const endInPersonGame = (id: string) => call<{ game: InPersonGame }>(`/in-person/${encodeURIComponent(id)}/end`, { method: 'POST' }).then((r) => r.game);
export const deleteInPersonGame = (id: string) => call<{ deleted: boolean }>(`/in-person/${encodeURIComponent(id)}`, { method: 'DELETE' });

/** Upload the host's recording (the outbox calls this; throws with `status` on an HTTP error). */
export async function putInPersonAudio(id: string, audio: Blob, durationMs: number | null): Promise<void> {
  const q = durationMs && durationMs > 0 ? `?ms=${Math.round(durationMs)}` : '';
  const response = await fetch(`${API_BASE}/api/in-person/${encodeURIComponent(id)}/audio${q}`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': audio.type || 'application/octet-stream', ...getAuthHeaders() },
    body: audio,
  });
  if (response.status === 401) authEvents.onUnauthorized('/in-person/audio');
  if (!response.ok) {
    const e = (await response.json().catch(() => ({}))) as { error?: string };
    throw Object.assign(new Error(e.error || `HTTP ${response.status}`), { status: response.status });
  }
}

/** The kept recording (owner only), as a blob for the player. */
export async function fetchInPersonAudio(id: string): Promise<Blob> {
  const response = await fetch(`${API_BASE}/api/in-person-audio/${encodeURIComponent(id)}`, { credentials: 'include', headers: getAuthHeaders() });
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
  return response.blob();
}

/** The PlayRoom socket URL (both sides): `ws_path` + the one-minute ticket. */
export function playSocketUrl(wsPath: string, ticket: string): string {
  const base = API_BASE || (import.meta.env.DEV ? devWorkerOrigin() : window.location.origin);
  const url = new URL(wsPath, base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('ticket', ticket);
  return url.toString();
}
