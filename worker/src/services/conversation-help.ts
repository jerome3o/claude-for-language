/**
 * 💬 Conversation helper (docs/CONVERSATION_HELPER.md): the worker's half.
 *
 * - `struggleCheck` — the ONE model call of the feature, made only when the device's rules
 *   (shared/conversation/struggle.ts) say he has asked about something twice: the small model,
 *   thinking off, a forced `decide` tool, a high bar ("show" only when a single word or short phrase
 *   would clearly unblock him). E2E_TEST_MODE answers with `fakeStruggleCheck` first.
 * - the session store: `saveSession` (idempotent by the client ids — the device's outbox may post a
 *   session as often as it likes), `listSessions`, `getSession`, `deleteSession`.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { pinyin as toPinyin } from 'pinyin-pro';
import { applyYiBuToneChanges } from '@shared/pinyin/toneChange';
import { isHanCodePoint } from '@shared/progress/known';
import type { AskKind, ConversationKind, ConversationLine, ConversationSession, ConversationWord } from '@shared/conversation';
import { DEFAULT_FALLBACK_MODEL, structuredCall } from './structured-call';

export const STRUGGLE_MODEL = DEFAULT_FALLBACK_MODEL;

const KINDS: readonly AskKind[] = ['what_means', 'how_say', 'repeat', 'not_understood', 'english_word'];

export interface StruggleRequest {
  trigger: { kind: AskKind; target: string | null };
  lines: Array<{ role: 'me' | 'them' | 'unknown'; text: string }>;
}

export interface StruggleAnswer {
  show: boolean;
  hanzi: string;
  pinyin: string;
  english: string;
  why: string;
}

/** Reads a request body; a string = the 400 reason. */
export function parseStruggleRequest(body: unknown): StruggleRequest | string {
  if (!body || typeof body !== 'object') return 'A JSON body is required';
  const b = body as Record<string, unknown>;
  const t = (b.trigger ?? {}) as Record<string, unknown>;
  const kind = KINDS.includes(t.kind as AskKind) ? (t.kind as AskKind) : null;
  if (!kind) return 'trigger.kind is required';
  const target = typeof t.target === 'string' && t.target.trim() ? t.target.trim().slice(0, 40) : null;
  if (!Array.isArray(b.lines)) return 'lines must be a list';
  const lines = b.lines
    .filter((l): l is Record<string, unknown> => !!l && typeof l === 'object')
    .map((l) => ({
      role: (l.role === 'me' || l.role === 'them' ? l.role : 'unknown') as 'me' | 'them' | 'unknown',
      text: typeof l.text === 'string' ? l.text.replace(/\s+/g, ' ').trim().slice(0, 300) : '',
    }))
    .filter((l) => l.text)
    .slice(-12);
  if (lines.length === 0) return 'Send the last lines of the conversation';
  return { trigger: { kind, target }, lines };
}

const SYSTEM = `You help an English-speaking learner of Mandarin during a live spoken conversation. Speech recognition gives you the last half-minute: "Me" is the learner, "Them" the person they are talking with ("Someone" = not sure who).
The learner's own rules on the device noticed they are stuck — asking twice what something means, how to say something, or using an English word inside their Chinese. Decide whether ONE Chinese word or short phrase, shown big on their screen, would clearly unblock them.
Set show=true only when you are confident which word they need: the Chinese word they keep asking about (from the other person's speech), or the Chinese for the English word they are missing. Otherwise show=false: when it's unclear, when they have already understood, when the transcript is too garbled, or when it's just conversation.
hanzi: simplified Chinese, the single form as it would appear on a flashcard, no punctuation (≤ 8 characters). pinyin: tone marks, spaces between words. english: one short meaning in this context. why: one short line for the learner ("You asked what 报销 means twice").`;

const DECIDE_TOOL = {
  name: 'decide',
  description: 'Whether to show the learner one Chinese word now.',
  input_schema: {
    type: 'object' as const,
    properties: {
      show: { type: 'boolean' },
      hanzi: { type: 'string' },
      pinyin: { type: 'string' },
      english: { type: 'string' },
      why: { type: 'string' },
    },
    required: ['show', 'hanzi', 'pinyin', 'english', 'why'],
  },
};

function hanOnly(s: string): string {
  return Array.from(s).filter((ch) => isHanCodePoint(ch.codePointAt(0)!)).join('');
}

/** Cleans the model's answer; a word that isn't 1–8 Han characters means "don't show". */
export function normalizeStruggleAnswer(raw: unknown): StruggleAnswer {
  const o = (raw ?? {}) as Record<string, unknown>;
  const s = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const hanzi = hanOnly(s(o.hanzi, 16));
  const show = o.show === true && hanzi.length > 0 && Array.from(hanzi).length <= 8;
  if (!show) return { show: false, hanzi: '', pinyin: '', english: '', why: s(o.why, 160) };
  const given = s(o.pinyin, 80);
  // A word's syllables run together (银行 yínháng), as on a card.
  const base = given || toPinyin(hanzi, { toneType: 'symbol' }).replace(/\s+/g, '');
  return { show: true, hanzi, pinyin: applyYiBuToneChanges(hanzi, base), english: s(o.english, 120), why: s(o.why, 160) };
}

function userTurn(req: StruggleRequest): string {
  const who = (r: string) => (r === 'me' ? 'Me' : r === 'them' ? 'Them' : 'Someone');
  const lines = req.lines.map((l) => `${who(l.role)}: ${l.text}`).join('\n');
  const t = req.trigger;
  const what = t.target ? `${t.kind.replace('_', ' ')} — about "${t.target}"` : t.kind.replace('_', ' ');
  return `What the device noticed: ${what}.\n\nTranscript (oldest first):\n${lines}`;
}

const FAKE_WORDS: Record<string, [string, string, string]> = {
  receipt: ['发票', 'fāpiào', 'receipt (invoice)'],
  apple: ['苹果', 'píngguǒ', 'apple'],
  tired: ['累', 'lèi', 'tired'],
};

/**
 * The E2E stand-in: deterministic. "随便" anywhere → don't show; an English target from the table →
 * its Chinese; a Chinese target → that word; nothing named → don't show.
 */
export function fakeStruggleCheck(req: StruggleRequest): StruggleAnswer {
  if (req.lines.some((l) => l.text.includes('随便'))) return { show: false, hanzi: '', pinyin: '', english: '', why: 'Just conversation.' };
  const t = req.trigger.target;
  if (!t) return { show: false, hanzi: '', pinyin: '', english: '', why: 'Not sure which word.' };
  const fake = FAKE_WORDS[t.toLowerCase()];
  if (fake) return { show: true, hanzi: fake[0], pinyin: fake[1], english: fake[2], why: `You were looking for the word for "${t}".` };
  const hanzi = hanOnly(t);
  if (!hanzi) return { show: false, hanzi: '', pinyin: '', english: '', why: 'Not sure which word.' };
  return normalizeStruggleAnswer({ show: true, hanzi, pinyin: '', english: `(meaning of ${hanzi})`, why: `You asked about ${hanzi} twice.` });
}

export interface StruggleDeps {
  apiKey?: string;
  fake?: boolean;
  client?: Pick<Anthropic, 'messages'>;
}

export async function struggleCheck(req: StruggleRequest, deps: StruggleDeps): Promise<StruggleAnswer & { fake?: boolean }> {
  if (deps.fake) return { ...fakeStruggleCheck(req), fake: true };
  if (!deps.apiKey && !deps.client) throw new Error('AI is not configured');
  return structuredCall({
    apiKey: deps.apiKey ?? 'test',
    model: STRUGGLE_MODEL,
    fallbackModel: null,
    system: SYSTEM,
    user: userTurn(req),
    tool: DECIDE_TOOL,
    maxTokens: 300,
    attempts: 2,
    timeoutMs: 12_000,
    maxRetries: 0,
    validate: normalizeStruggleAnswer,
    client: deps.client,
  });
}

// ------------------------------------------------------------------ sessions

interface SessionRow {
  id: string;
  user_id: string;
  kind: ConversationKind;
  call_id: string | null;
  started_at: string;
  ended_at: string | null;
  minutes: number;
  transcript_json: string | null;
  audio_key?: string | null;
  created_at: string;
  updated_at: string;
}

interface WordRow {
  id: string;
  session_id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  sentence: string;
  speaker_role: ConversationWord['speaker_role'];
  reason: ConversationWord['reason'];
  at: string;
}

export interface SessionSummary {
  id: string;
  kind: ConversationKind;
  call_id: string | null;
  started_at: string;
  ended_at: string | null;
  minutes: number;
  word_count: number;
  has_transcript: boolean;
  has_audio: boolean;
}

export class ConversationSessionError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function wordOf(r: WordRow): ConversationWord {
  return { id: r.id, hanzi: r.hanzi, pinyin: r.pinyin, english: r.english, sentence: r.sentence, speaker_role: r.speaker_role, reason: r.reason, at: r.at };
}

function sessionOf(r: SessionRow, words: WordRow[]): ConversationSession {
  let transcript: ConversationLine[] | null = null;
  if (r.transcript_json) {
    try {
      transcript = JSON.parse(r.transcript_json) as ConversationLine[];
    } catch {
      transcript = null;
    }
  }
  return { id: r.id, kind: r.kind, call_id: r.call_id, started_at: r.started_at, ended_at: r.ended_at, minutes: r.minutes, words: words.map(wordOf), transcript, has_audio: !!r.audio_key };
}

/**
 * Upsert the session (the owner's only: another user's id is a 404) and insert its words that
 * aren't stored yet. A word deleted by hand stays deleted only until the device posts it again —
 * the device deletes it from its own copy too.
 */
export async function saveSession(db: D1Database, userId: string, s: ConversationSession): Promise<ConversationSession> {
  const existing = await db.prepare('SELECT user_id FROM conversation_sessions WHERE id = ?').bind(s.id).first<{ user_id: string }>();
  if (existing && existing.user_id !== userId) throw new ConversationSessionError('Conversation not found', 404);
  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO conversation_sessions (id, user_id, kind, call_id, started_at, ended_at, minutes, transcript_json, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)
         ON CONFLICT(id) DO UPDATE SET ended_at = COALESCE(excluded.ended_at, conversation_sessions.ended_at),
           minutes = MAX(conversation_sessions.minutes, excluded.minutes),
           transcript_json = COALESCE(excluded.transcript_json, conversation_sessions.transcript_json),
           updated_at = excluded.updated_at`,
      )
      .bind(s.id, userId, s.kind, s.call_id, s.started_at, s.ended_at, s.minutes, s.transcript ? JSON.stringify(s.transcript) : null, now),
  ];
  for (const w of s.words) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO conversation_words (id, session_id, user_id, hanzi, pinyin, english, sentence, speaker_role, reason, at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET pinyin = CASE WHEN excluded.pinyin != '' THEN excluded.pinyin ELSE conversation_words.pinyin END,
             english = CASE WHEN excluded.english != '' THEN excluded.english ELSE conversation_words.english END
           WHERE conversation_words.user_id = excluded.user_id`,
        )
        .bind(w.id, s.id, userId, w.hanzi, w.pinyin, w.english, w.sentence, w.speaker_role, w.reason, w.at),
    );
  }
  await db.batch(stmts);
  return (await getSession(db, userId, s.id))!;
}

export async function listSessions(db: D1Database, userId: string, opts: { callId?: string | null; limit?: number } = {}): Promise<SessionSummary[]> {
  const limit = Math.max(1, Math.min(200, opts.limit ?? 50));
  const where = opts.callId ? 'AND s.call_id = ?2' : '';
  const stmt = db.prepare(
    `SELECT s.id, s.kind, s.call_id, s.started_at, s.ended_at, s.minutes, s.transcript_json IS NOT NULL AS has_transcript, s.audio_key IS NOT NULL AS has_audio,
            (SELECT COUNT(*) FROM conversation_words w WHERE w.session_id = s.id) AS word_count
       FROM conversation_sessions s WHERE s.user_id = ?1 ${where}
      ORDER BY s.started_at DESC LIMIT ${limit}`,
  );
  const { results } = await (opts.callId ? stmt.bind(userId, opts.callId) : stmt.bind(userId)).all<Omit<SessionSummary, 'has_transcript' | 'has_audio'> & { has_transcript: number; has_audio: number }>();
  return (results ?? []).map((r) => ({ ...r, has_transcript: !!r.has_transcript, has_audio: !!r.has_audio, word_count: Number(r.word_count) || 0 }));
}

export async function getSession(db: D1Database, userId: string, id: string): Promise<ConversationSession | null> {
  const row = await db.prepare('SELECT * FROM conversation_sessions WHERE id = ? AND user_id = ?').bind(id, userId).first<SessionRow>();
  if (!row) return null;
  const { results } = await db.prepare('SELECT * FROM conversation_words WHERE session_id = ? AND user_id = ? ORDER BY at, id').bind(id, userId).all<WordRow>();
  return sessionOf(row, results ?? []);
}

/** The words of every session of a call (a call may have several: rejoins). */
export async function callWords(db: D1Database, userId: string, callId: string): Promise<ConversationWord[]> {
  const { results } = await db
    .prepare(
      `SELECT w.* FROM conversation_words w JOIN conversation_sessions s ON s.id = w.session_id
        WHERE s.user_id = ? AND s.call_id = ? ORDER BY w.at, w.id`,
    )
    .bind(userId, callId)
    .all<WordRow>();
  const seen = new Set<string>();
  return (results ?? []).map(wordOf).filter((w) => (seen.has(w.hanzi) ? false : (seen.add(w.hanzi), true)));
}

export async function deleteSession(db: D1Database, userId: string, id: string): Promise<boolean> {
  const res = await db.batch([
    db.prepare('DELETE FROM conversation_note_links WHERE session_id = ? AND user_id = ?').bind(id, userId),
    db.prepare('DELETE FROM conversation_words WHERE session_id = ? AND user_id = ?').bind(id, userId),
    db.prepare('DELETE FROM conversation_sessions WHERE id = ? AND user_id = ?').bind(id, userId),
  ]);
  return Number(res[2]?.meta?.changes ?? 0) > 0;
}

export async function deleteWord(db: D1Database, userId: string, sessionId: string, wordId: string): Promise<boolean> {
  const res = await db.prepare('DELETE FROM conversation_words WHERE id = ? AND session_id = ? AND user_id = ?').bind(wordId, sessionId, userId).run();
  return Number(res.meta?.changes ?? 0) > 0;
}
