/**
 * 💬 Conversation helper — the sessions on this device (docs/CONVERSATION_HELPER.md "Saving"): an
 * own IndexedDB (`conversation-helper`) holding every session whole, with a `pending` flag while the
 * server hasn't got the latest copy. `POST /api/conversation-sessions` is idempotent by the client
 * ids, so the outbox simply posts a pending session again until it lands (on `online`, after a
 * session ends and in every sync). "🎙 Keep the audio": the recording waits in `audio` and is PUT
 * once its session is on the server (then dropped from the device).
 */
import Dexie, { type Table } from 'dexie';
import {
  DING_KEY,
  KEEP_AUDIO_KEY,
  KEEP_TRANSCRIPT_KEY,
  storedSwitch,
  type ConversationSession,
  type ConversationWord,
} from '@shared/conversation';
import {
  deleteConversationSession,
  deleteConversationWord,
  getCallWords,
  getConversationSession,
  listConversationSessions,
  postConversationSession,
  putConversationAudio,
  type ConversationSessionSummary,
} from '../../api/conversationHelp';

export interface LocalConversation {
  id: string;
  session: ConversationSession;
  pending: 0 | 1;
  updated_at: number;
}

/** A kept recording waiting to be uploaded (its session id). */
export interface LocalConversationAudio {
  id: string;
  blob: Blob;
  created_at: number;
}

class ConversationDb extends Dexie {
  sessions!: Table<LocalConversation, string>;
  audio!: Table<LocalConversationAudio, string>;
  constructor() {
    super('conversation-helper');
    this.version(1).stores({ sessions: 'id, updated_at, pending' });
    this.version(2).stores({ sessions: 'id, updated_at, pending', audio: 'id, created_at' });
  }
}

let dbi: ConversationDb | null = null;
function cdb(): ConversationDb {
  return (dbi ??= new ConversationDb());
}

export async function saveLocalSession(session: ConversationSession, pending = true): Promise<void> {
  await cdb().sessions.put({ id: session.id, session, pending: pending ? 1 : 0, updated_at: Date.now() });
}

export async function getLocalSession(id: string): Promise<ConversationSession | null> {
  return (await cdb().sessions.get(id).catch(() => undefined))?.session ?? null;
}

/** Keep a session's recording on the device until it is uploaded. */
export async function saveLocalAudio(id: string, blob: Blob): Promise<void> {
  if (blob.size === 0) return;
  await cdb().audio.put({ id, blob, created_at: Date.now() });
}

export async function pendingAudioIds(): Promise<string[]> {
  return cdb().audio.toCollection().primaryKeys().catch(() => [] as string[]);
}

let flushing: Promise<{ sent: number }> | null = null;

/** Post every pending session (idempotent). */
export function flushConversationSessions(): Promise<{ sent: number }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return Promise.resolve({ sent: 0 });
  flushing ??= (async () => {
    let sent = 0;
    try {
      const rows = await cdb().sessions.where('pending').equals(1).toArray();
      for (const row of rows) {
        try {
          await postConversationSession(row.session);
          const now = await cdb().sessions.get(row.id);
          // Only clear the flag when nothing changed meanwhile.
          if (now && now.updated_at === row.updated_at) await cdb().sessions.update(row.id, { pending: 0 });
          sent++;
        } catch (err) {
          const status = (err as { status?: number } | null)?.status;
          if (status === 400 || status === 404) await cdb().sessions.update(row.id, { pending: 0 });
        }
      }
      // Kept recordings whose session is on the server now.
      const audio = await cdb().audio.toArray().catch(() => [] as LocalConversationAudio[]);
      for (const a of audio) {
        const s = await cdb().sessions.get(a.id);
        if (s?.pending === 1) continue;
        try {
          await putConversationAudio(a.id, a.blob);
          await cdb().audio.delete(a.id);
          sent++;
        } catch (err) {
          const status = (err as { status?: number } | null)?.status;
          // Gone / refused for good (too long, not audio): don't retry forever.
          if (status === 404 || status === 413 || status === 415 || status === 400) await cdb().audio.delete(a.id);
        }
      }
    } finally {
      flushing = null;
    }
    return { sent };
  })();
  return flushing;
}

export interface ConversationListItem extends ConversationSessionSummary {
  /** Not on the server yet. */
  pending: boolean;
}

/** Past conversations: the server's list merged with this device's (offline: the device's only). */
export async function listConversations(): Promise<ConversationListItem[]> {
  const local = await cdb().sessions.toArray().catch(() => [] as LocalConversation[]);
  const byId = new Map<string, ConversationListItem>();
  for (const l of local) {
    const s = l.session;
    byId.set(s.id, { id: s.id, kind: s.kind, call_id: s.call_id, started_at: s.started_at, ended_at: s.ended_at, minutes: s.minutes, word_count: s.words.length, has_transcript: !!s.transcript, has_audio: !!s.has_audio, pending: l.pending === 1 });
  }
  try {
    const { sessions } = await listConversationSessions();
    for (const s of sessions) if (!byId.get(s.id)?.pending) byId.set(s.id, { ...s, pending: false });
  } catch {
    /* offline: the device's list */
  }
  return [...byId.values()].sort((a, b) => b.started_at.localeCompare(a.started_at));
}

/** One conversation: this device's copy first, else the server's (kept for next time). */
export async function loadConversation(id: string): Promise<ConversationSession | null> {
  const local = await getLocalSession(id);
  if (local) return local;
  try {
    const { session } = await getConversationSession(id);
    await saveLocalSession(session, false);
    return session;
  } catch {
    return null;
  }
}

/** A call's popped words (the review page): the server's, plus this device's not yet uploaded; once per word. */
export async function loadCallWords(callId: string): Promise<ConversationWord[]> {
  const local = (await cdb().sessions.toArray().catch(() => [] as LocalConversation[])).filter((l) => l.session.call_id === callId);
  let server: ConversationWord[] = [];
  try {
    server = (await getCallWords(callId)).words;
  } catch {
    /* offline: this device's */
  }
  const out: ConversationWord[] = [];
  for (const w of [...server, ...local.flatMap((l) => l.session.words)]) if (!out.some((x) => x.hanzi === w.hanzi)) out.push(w);
  return out;
}

export async function removeConversation(id: string): Promise<void> {
  await cdb().sessions.delete(id).catch(() => undefined);
  await cdb().audio.delete(id).catch(() => undefined);
  await deleteConversationSession(id).catch(() => undefined);
}

export async function removeConversationWord(sessionId: string, wordId: string): Promise<ConversationSession | null> {
  const row = await cdb().sessions.get(sessionId).catch(() => undefined);
  let session = row?.session ?? null;
  if (row && session) {
    session = { ...session, words: session.words.filter((w) => w.id !== wordId) };
    await cdb().sessions.put({ ...row, session, updated_at: Date.now() });
  }
  await deleteConversationWord(sessionId, wordId).catch(() => undefined);
  return session;
}

function readSwitch(key: string, fallback: boolean): boolean {
  try {
    return storedSwitch(localStorage.getItem(key), fallback);
  } catch {
    return fallback;
  }
}
function writeSwitch(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? 'on' : 'off');
  } catch {
    /* private mode */
  }
}

export const loadDing = () => readSwitch(DING_KEY, true);
export const saveDing = (on: boolean) => writeSwitch(DING_KEY, on);
export const loadKeepTranscript = () => readSwitch(KEEP_TRANSCRIPT_KEY, false);
export const saveKeepTranscript = (on: boolean) => writeSwitch(KEEP_TRANSCRIPT_KEY, on);
export const loadKeepAudio = () => readSwitch(KEEP_AUDIO_KEY, false);
export const saveKeepAudio = (on: boolean) => writeSwitch(KEEP_AUDIO_KEY, on);
