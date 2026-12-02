/** API client for 💬 Conversation helper (worker routes/conversation-help.ts, docs/CONVERSATION_HELPER.md). */
import { API_BASE, getAuthHeaders, authEvents } from './client';
import type { AskKind, ConversationSession, ConversationWord } from '@shared/conversation';

export interface StruggleAnswer {
  show: boolean;
  hanzi: string;
  pinyin: string;
  english: string;
  why: string;
}

export interface ConversationSessionSummary {
  id: string;
  kind: 'table' | 'call';
  call_id: string | null;
  started_at: string;
  ended_at: string | null;
  minutes: number;
  word_count: number;
  has_transcript: boolean;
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

export function checkStruggle(body: { trigger: { kind: AskKind; target: string | null }; lines: Array<{ role: string; text: string }> }, signal?: AbortSignal): Promise<StruggleAnswer> {
  return call('/conversation-help/struggle', { method: 'POST', body: JSON.stringify(body), signal });
}

export function postConversationSession(session: ConversationSession): Promise<{ session: ConversationSession }> {
  return call('/conversation-sessions', { method: 'POST', body: JSON.stringify(session) });
}

export function listConversationSessions(callId?: string): Promise<{ sessions: ConversationSessionSummary[] }> {
  return call(`/conversation-sessions${callId ? `?call_id=${encodeURIComponent(callId)}` : ''}`);
}

export function getCallWords(callId: string): Promise<{ words: ConversationWord[] }> {
  return call(`/conversation-sessions/call-words?call_id=${encodeURIComponent(callId)}`);
}

export function getConversationSession(id: string): Promise<{ session: ConversationSession }> {
  return call(`/conversation-sessions/${encodeURIComponent(id)}`);
}

export function deleteConversationSession(id: string): Promise<{ deleted: boolean }> {
  return call(`/conversation-sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function deleteConversationWord(sessionId: string, wordId: string): Promise<{ deleted: boolean }> {
  return call(`/conversation-sessions/${encodeURIComponent(sessionId)}/words/${encodeURIComponent(wordId)}`, { method: 'DELETE' });
}

export type { ConversationWord };
