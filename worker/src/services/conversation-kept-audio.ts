/**
 * 💬 Conversation helper — "🎙 Keep the audio" and flashcards from a conversation
 * (docs/CONVERSATION_HELPER.md "Kept audio and flashcards").
 *
 * - The kept recording of a table conversation: `PUT /api/conversation-sessions/:id/audio` stores it
 *   privately (R2 `conversation-audio/<user>/<session>.<ext>`, person-made, never collected) and queues
 *   its Real voices index (kind `conversation`, owner only, played by seeking the owner-only route
 *   `/api/conversation-audio/:id`). Its segments are the session's kept transcript lines with their
 *   times in the recording (`conversationAudioSegments`).
 * - Flashcards: `proposeConversationFlashcards` — the chat's "Make flashcards" writer (same prompt rules,
 *   tool, normaliser and explanation polish: services/chat/flashcards.ts), fed the popped words with the
 *   sentences they were heard in. The notes the learner adds are linked back to the session and the
 *   word's place in the audio (`conversation_note_links`), and Real voices plays that conversation's
 *   clips FIRST for those words (`preferredConversationSources`, the hook in real-voices/search.ts).
 */
import type Anthropic from '@anthropic-ai/sdk';
import {
  MAX_CONVERSATION_AUDIO_BYTES,
  conversationAudioSegments,
  wordAudioWindow,
  type ConversationLine,
  type ConversationWord,
} from '@shared/conversation';
import { normalizeHanziAnswer } from '@shared/lesson/answer-check';
import { CARD_STANDARD } from '@shared/cards/standard';
import type { Env } from '../types';
import { sniffAudio } from './pronunciation/audio-convert';
import { backfillGuardSql, deleteSource, sourceRef, type BackfillGuard } from './real-voices/store';
import { structuredCall } from './structured-call';
import { polishExplanations } from './explanation-rewrite';
import {
  knownHanziOf,
  normalizeProposedCards,
  PROPOSE_MODEL,
  proposeFlashcardsTool,
  type ProposedCard,
} from './chat/flashcards';
import { callWords, ConversationSessionError, getSession } from './conversation-help';

export const CONVERSATION_AUDIO_PREFIX = 'conversation-audio/';

const EXT: Record<string, { ext: string; mime: string }> = {
  webm: { ext: 'webm', mime: 'audio/webm' },
  ogg: { ext: 'ogg', mime: 'audio/ogg' },
  mp4: { ext: 'm4a', mime: 'audio/mp4' },
  wav: { ext: 'wav', mime: 'audio/wav' },
};

interface AudioRow {
  user_id: string;
  audio_key: string | null;
  audio_mime: string | null;
  started_at: string;
  transcript_json: string | null;
}

async function audioRow(db: D1Database, id: string): Promise<AudioRow | null> {
  return db.prepare('SELECT user_id, audio_key, audio_mime, started_at, transcript_json FROM conversation_sessions WHERE id = ?').bind(id).first<AudioRow>();
}

/** Store the kept recording (the session must be posted first). Returns the R2 key. */
export async function storeConversationAudio(
  env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>,
  userId: string,
  sessionId: string,
  bytes: Uint8Array,
): Promise<{ key: string; mime: string; bytes: number }> {
  const row = await audioRow(env.DB, sessionId);
  if (!row || row.user_id !== userId) throw new ConversationSessionError('Conversation not found', 404);
  if (bytes.byteLength === 0) throw new ConversationSessionError('No audio', 400);
  if (bytes.byteLength > MAX_CONVERSATION_AUDIO_BYTES) throw new ConversationSessionError('The recording is too long to keep', 413);
  const kind = EXT[sniffAudio(bytes)];
  if (!kind) throw new ConversationSessionError('Not an audio file this app records (webm, ogg, m4a, wav)', 415);
  const key = `${CONVERSATION_AUDIO_PREFIX}${userId}/${sessionId}.${kind.ext}`;
  if (row.audio_key && row.audio_key !== key) await env.AUDIO_BUCKET.delete(row.audio_key).catch(() => undefined);
  await env.AUDIO_BUCKET.put(key, bytes, { httpMetadata: { contentType: kind.mime } });
  await env.DB.prepare('UPDATE conversation_sessions SET audio_key = ?, audio_mime = ?, audio_bytes = ?, updated_at = ? WHERE id = ?')
    .bind(key, kind.mime, bytes.byteLength, new Date().toISOString(), sessionId)
    .run();
  return { key, mime: kind.mime, bytes: bytes.byteLength };
}

/** The owner-only media route's row (null = not theirs / no audio). */
export async function conversationAudioFor(db: D1Database, userId: string, sessionId: string): Promise<{ key: string; mime: string } | null> {
  const row = await audioRow(db, sessionId);
  if (!row || row.user_id !== userId || !row.audio_key) return null;
  return { key: row.audio_key, mime: row.audio_mime ?? 'audio/webm' };
}

function parseLines(json: string | null): ConversationLine[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? (v as ConversationLine[]) : [];
  } catch {
    return [];
  }
}

/** Real voices adapter (services/real-voices/job.ts SOURCE_ADAPTERS.conversation). */
export async function conversationIndexInput(db: D1Database, sessionId: string) {
  const row = await audioRow(db, sessionId);
  if (!row || !row.audio_key) return null;
  const segments = conversationAudioSegments(parseLines(row.transcript_json));
  if (segments.length === 0) return null;
  const d = new Date(row.started_at);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const date = Number.isFinite(d.getTime()) ? `${d.getUTCDate()} ${months[d.getUTCMonth()]}` : '';
  return {
    kind: 'conversation' as const,
    source_id: sessionId,
    owner_id: row.user_id,
    title: `💬 From your conversation${date ? ` · ${date}` : ''}`,
    label: 'Conversation helper',
    playable: 'seek' as const,
    media_path: `/api/conversation-audio/${encodeURIComponent(sessionId)}`,
    audio_key: row.audio_key,
    audio_mime: row.audio_mime,
    duration_ms: segments.length ? segments[segments.length - 1].end_ms : null,
    segments: segments.map((s) => ({ ...s, pinyin: null, english: null, char_times: null })),
    frames: null,
  };
}

/** Sessions with kept audio not indexed at the current version (the Real voices backfill). */
export async function pendingConversationSources(db: D1Database, version: number, limit: number, guard?: BackfillGuard): Promise<string[]> {
  const g = backfillGuardSql("'conversation:' || t.id", version, guard);
  const rows = await db
    .prepare(
      `SELECT t.id FROM conversation_sessions t
         LEFT JOIN real_audio_sources s ON s.ref = 'conversation:' || t.id
        WHERE t.audio_key IS NOT NULL AND t.transcript_json IS NOT NULL AND (s.rid IS NULL OR s.status != 'ready' OR s.index_version < ?)${g.sql}
        ORDER BY t.started_at LIMIT ?`,
    )
    .bind(version, ...g.binds, limit)
    .all<{ id: string }>();
  return (rows.results ?? []).map((r) => r.id);
}

// ------------------------------------------------------------------ flashcards

const SYSTEM = `You make flashcards for a learner of Chinese from words that came up in a real spoken conversation (speech recognition, so expect small errors).
For each listed word, write ONE card for the word as it was meant in that conversation — the word itself, not the whole sentence. Skip a word only when it is clearly a mis-hearing or a name.
Give each card a sentence_clue: prefer the sentence it was heard in when it is a short, natural, correct sentence containing the word exactly; otherwise write a short natural one. Include its pinyin and translation.
Set "source" to the number (#n) of the word the card is for.

${CARD_STANDARD}`;

export const MAX_PROPOSE_WORDS = 40;

export interface ConversationProposeRequest {
  session_id: string | null;
  call_id: string | null;
  word_ids: string[] | null;
}

/** The request body → a clean request, or a string saying what is wrong. */
export function parseConversationPropose(body: unknown): ConversationProposeRequest | string {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const session_id = typeof b.session_id === 'string' && b.session_id ? b.session_id : null;
  const call_id = typeof b.call_id === 'string' && b.call_id ? b.call_id : null;
  if (!session_id && !call_id) return 'session_id or call_id is required';
  let word_ids: string[] | null = null;
  if (b.word_ids !== undefined && b.word_ids !== null) {
    if (!Array.isArray(b.word_ids) || b.word_ids.some((x) => typeof x !== 'string' || !x || x.length > 100)) return 'word_ids must be a list of word ids';
    word_ids = [...new Set(b.word_ids as string[])];
    if (word_ids.length > MAX_PROPOSE_WORDS) return `Pick at most ${MAX_PROPOSE_WORDS} words`;
    if (word_ids.length === 0) word_ids = null;
  }
  return { session_id, call_id, word_ids };
}

/**
 * Propose cards for a conversation's popped words (the chosen ones, else all; a session or every
 * session of a call). `source_message_id` on each card = the word id it was made for (the client
 * links the notes it adds with it). Throws ConversationSessionError / StructuredCallError.
 */
export async function proposeConversationFlashcards(
  env: Pick<Env, 'DB' | 'ANTHROPIC_API_KEY'> & Partial<Env>,
  userId: string,
  req: ConversationProposeRequest,
  opts: { client?: Pick<Anthropic, 'messages'>; fake?: boolean } = {},
): Promise<{ cards: ProposedCard[] }> {
  let all: ConversationWord[];
  if (req.session_id) {
    const session = await getSession(env.DB, userId, req.session_id);
    if (!session) throw new ConversationSessionError('Conversation not found', 404);
    all = session.words;
  } else {
    all = await callWords(env.DB, userId, req.call_id!);
  }
  const words = (req.word_ids ? all.filter((w) => req.word_ids!.includes(w.id)) : all).slice(0, MAX_PROPOSE_WORDS);
  if (words.length === 0) throw new ConversationSessionError('There are no words to make cards from', 400);
  const ids = words.map((w) => w.id);
  let cards: Array<Omit<ProposedCard, 'already_have'>>;
  if (opts.fake) {
    cards = words.map(fakeCard);
  } else {
    if (!env.ANTHROPIC_API_KEY && !opts.client) throw new ConversationSessionError('AI is not configured', 503);
    const list = words
      .map((w, i) => `#${i + 1} ${w.hanzi}${w.pinyin ? ` (${w.pinyin})` : ''}${w.english ? ` — ${w.english}` : ''}\n   heard in: ${w.sentence || '(no sentence)'}`)
      .join('\n');
    cards = await structuredCall({
      apiKey: env.ANTHROPIC_API_KEY ?? '',
      model: PROPOSE_MODEL,
      system: SYSTEM,
      user: `Words from the conversation:\n${list}`,
      tool: proposeFlashcardsTool(),
      maxTokens: 6000,
      attempts: 2,
      timeoutMs: 60_000,
      client: opts.client,
      validate: (input) => normalizeProposedCards(input, ids),
    });
    if (!opts.client) cards = await polishExplanations(env as Env, cards);
  }
  const known = await knownHanziOf(env.DB, userId);
  return { cards: cards.map((c) => ({ ...c, already_have: known.has(normalizeHanziAnswer(c.hanzi)) })) };
}

/** E2E_TEST_MODE: one plain card per word, the sentence it was heard in as the clue when it holds the word. */
export function fakeCard(w: ConversationWord): Omit<ProposedCard, 'already_have'> {
  const clue = w.sentence && w.sentence !== w.hanzi && w.sentence.includes(w.hanzi) && Array.from(w.sentence).length <= 40 ? w.sentence : '';
  return {
    hanzi: w.hanzi,
    pinyin: w.pinyin || w.hanzi,
    english: w.english || 'a word from the conversation',
    fun_facts: `${w.hanzi}: heard in a conversation.`,
    source_message_id: w.id,
    ...(clue ? { sentence_clue: clue } : {}),
  };
}

// ------------------------------------------------------------------ links

export interface LinkInput {
  note_id: string;
  word_id: string;
}

export function parseLinks(body: unknown): LinkInput[] | string {
  const list = (body as { links?: unknown } | null)?.links;
  if (!Array.isArray(list) || list.length === 0 || list.length > 100) return 'links must be a list of 1–100 { note_id, word_id }';
  const out: LinkInput[] = [];
  for (const l of list) {
    const o = (l ?? {}) as Record<string, unknown>;
    if (typeof o.note_id !== 'string' || !o.note_id || typeof o.word_id !== 'string' || !o.word_id) return 'each link needs note_id and word_id';
    out.push({ note_id: o.note_id, word_id: o.word_id });
  }
  return out;
}

/**
 * Link notes made from popped words back to their conversation (+ where in its kept audio the word
 * was said, when there is one). Only the caller's notes and words; idempotent per session + note.
 */
export async function linkConversationNotes(db: D1Database, userId: string, links: LinkInput[]): Promise<number> {
  if (!links.length) return 0;
  const q = (n: number) => Array.from({ length: n }, () => '?').join(',');
  const noteIds = [...new Set(links.map((l) => l.note_id))];
  const wordIds = [...new Set(links.map((l) => l.word_id))];
  const noteRows = await db
    .prepare(`SELECT n.id FROM notes n JOIN decks d ON d.id = n.deck_id WHERE d.user_id = ? AND n.id IN (${q(noteIds.length)})`)
    .bind(userId, ...noteIds)
    .all<{ id: string }>();
  const notes = new Set((noteRows.results ?? []).map((r) => r.id));
  const wordRows = await db
    .prepare(`SELECT id, session_id, hanzi, sentence FROM conversation_words WHERE user_id = ? AND id IN (${q(wordIds.length)})`)
    .bind(userId, ...wordIds)
    .all<{ id: string; session_id: string; hanzi: string; sentence: string }>();
  const words = new Map((wordRows.results ?? []).map((r) => [r.id, r]));
  const sessionIds = [...new Set([...words.values()].map((w) => w.session_id))];
  const lines = new Map<string, ConversationLine[]>();
  if (sessionIds.length) {
    const rows = await db
      .prepare(`SELECT id, transcript_json FROM conversation_sessions WHERE user_id = ? AND id IN (${q(sessionIds.length)})`)
      .bind(userId, ...sessionIds)
      .all<{ id: string; transcript_json: string | null }>();
    for (const r of rows.results ?? []) lines.set(r.id, parseLines(r.transcript_json));
  }
  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  for (const l of links) {
    const w = words.get(l.word_id);
    if (!w || !notes.has(l.note_id)) continue;
    const win = wordAudioWindow(w, lines.get(w.session_id) ?? []);
    stmts.push(
      db
        .prepare(
          `INSERT INTO conversation_note_links (id, user_id, session_id, word_id, note_id, hanzi, start_ms, end_ms, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
        )
        .bind(`${w.session_id}:${l.note_id}`, userId, w.session_id, w.id, l.note_id, normalizeHanziAnswer(w.hanzi), win?.start_ms ?? null, win?.end_ms ?? null, now),
    );
  }
  if (stmts.length) await db.batch(stmts);
  return stmts.length;
}

/**
 * The Real voices ranking hook: the conversation sources a word's cards were made from (by the learner's
 * links), as source refs — their clips are played first, the other person's voice preferred.
 */
export async function preferredConversationSources(db: D1Database, userId: string, query: string): Promise<Set<string>> {
  const key = normalizeHanziAnswer(query);
  if (!key) return new Set();
  const rows = await db
    .prepare(
      `SELECT DISTINCT l.session_id FROM conversation_note_links l JOIN conversation_sessions s ON s.id = l.session_id
        WHERE l.user_id = ? AND l.hanzi = ? AND s.audio_key IS NOT NULL LIMIT 5`,
    )
    .bind(userId, key)
    .all<{ session_id: string }>()
    .catch(() => ({ results: [] as Array<{ session_id: string }> }));
  return new Set((rows.results ?? []).map((r) => `conversation:${r.session_id}`));
}

/** Delete a session's kept audio (and its Real voices source — the caller drops the index). */
export async function deleteConversationAudio(env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>, userId: string, sessionId: string): Promise<void> {
  const row = await audioRow(env.DB, sessionId);
  if (row?.user_id !== userId) return;
  if (row.audio_key) await env.AUDIO_BUCKET.delete(row.audio_key).catch(() => undefined);
  await env.DB.prepare('DELETE FROM conversation_note_links WHERE session_id = ? AND user_id = ?').bind(sessionId, userId).run();
  await deleteSource(env.DB, sourceRef('conversation', sessionId)).catch(() => undefined);
}
