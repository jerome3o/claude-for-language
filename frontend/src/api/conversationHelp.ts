/** API client for 💬 Conversation helper (worker routes/conversation-help.ts, docs/CONVERSATION_HELPER.md). */
import { API_BASE, getAuthHeaders, authEvents } from './client';
import type { AskKind, ConversationSession, ConversationWord, FindWordKind, JevSearchingChoice } from '@shared/conversation';
import type { ProposedChatCard } from '../types';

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
  has_audio?: boolean;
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

export interface SearchingAnswer {
  outcome: JevSearchingChoice | null;
  p_yes: number;
  ms: number;
  reason?: 'unavailable' | 'failed';
}

export interface FoundWord {
  found: boolean;
  hanzi: string;
  pinyin: string;
  english: string;
  confidence: number;
  source: 'dictionary' | 'model' | 'none';
}

/** "Is he searching for a word?" — one Jev question (docs/CONVERSATION_HELPER.md "Finding the word"). */
export function checkSearching(body: { lines: Array<{ role: string; text: string }> }, signal?: AbortSignal): Promise<SearchingAnswer> {
  return call('/conversation-help/searching', { method: 'POST', body: JSON.stringify(body), signal });
}

/** The word he is looking for: the dictionary first, else one small model call. */
export function findConversationWord(body: { trigger: { kind: FindWordKind; target: string | null }; lines: Array<{ role: string; text: string }> }, signal?: AbortSignal): Promise<FoundWord> {
  return call('/conversation-help/find-word', { method: 'POST', body: JSON.stringify(body), signal });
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

/** "🎙 Keep the audio": the recording, after the session itself was posted (raw body; ≤ 60 MB). */
export async function putConversationAudio(id: string, audio: Blob): Promise<void> {
  const response = await fetch(`${API_BASE}/api/conversation-sessions/${encodeURIComponent(id)}/audio`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': audio.type || 'application/octet-stream', ...getAuthHeaders() },
    body: audio,
  });
  if (response.status === 401) authEvents.onUnauthorized('/conversation-sessions/audio');
  if (!response.ok) {
    const e = (await response.json().catch(() => ({}))) as { error?: string };
    throw Object.assign(new Error(e.error || `HTTP ${response.status}`), { status: response.status });
  }
}

/** "Make flashcards from this conversation": the chat's proposals, for popped words (source_message_id = word id). */
export function proposeConversationFlashcards(body: { session_id?: string; call_id?: string; word_ids?: string[] }): Promise<{ cards: ProposedChatCard[] }> {
  return call('/conversation-sessions/flashcards/propose', { method: 'POST', body: JSON.stringify(body) });
}

/** Link the notes just made to the words (and the kept audio's moment) they came from. */
export function linkConversationNotes(links: Array<{ note_id: string; word_id: string }>): Promise<{ linked: number }> {
  return call('/conversation-sessions/links', { method: 'POST', body: JSON.stringify({ links }) });
}

export type { ConversationWord };
