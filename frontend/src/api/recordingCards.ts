/** API client for ✨ Make flashcards from a recording (worker routes/recording-cards.ts, docs/REAL_VOICES.md "Flashcards from a recording"). */
import { API_BASE, getAuthHeaders, authEvents } from './client';
import type { RecordingCardsAdded, RecordingCardsJob } from '@shared/recording-cards';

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

/** The suggestions for a recording (`video:<id>` / `upload:<id>` / `podcast:<id>`): the last ones, or a new job (`fresh`). */
export async function startRecordingCards(src: string, fresh = false): Promise<RecordingCardsJob> {
  return (await call<{ job: RecordingCardsJob }>('/recording-cards', { method: 'POST', body: JSON.stringify({ src, fresh }) })).job;
}

export async function getRecordingCards(id: string): Promise<RecordingCardsJob> {
  return (await call<{ job: RecordingCardsJob }>(`/recording-cards/${encodeURIComponent(id)}`)).job;
}

export async function addRecordingCards(id: string, body: { item_ids: string[]; deck_id?: string; deck_name?: string }): Promise<RecordingCardsAdded> {
  return call<RecordingCardsAdded>(`/recording-cards/${encodeURIComponent(id)}/add`, { method: 'POST', body: JSON.stringify(body) });
}
