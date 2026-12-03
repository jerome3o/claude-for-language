/**
 * 💬 Conversation helper — what is saved (docs/CONVERSATION_HELPER.md "Saving"): one SESSION per
 * conversation (on the table, or a video call) and the WORDS it popped. Never the audio; the
 * transcript only when the learner turned on "Keep the transcript". The device writes the session
 * whole to `POST /api/conversation-sessions` (idempotent by the client ids), so an offline outbox
 * can post it as often as it likes.
 */
import type { PopupReason } from './popups';
import type { SpeakerRole } from './speech';

export type ConversationKind = 'table' | 'call';

export interface ConversationWord {
  /** Client id. */
  id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  /** The utterance it was heard in. */
  sentence: string;
  speaker_role: SpeakerRole;
  reason: PopupReason;
  /** ISO time it popped. */
  at: string;
}

export interface ConversationLine {
  role: SpeakerRole;
  text: string;
  at: string;
  /**
   * Where the line is in the kept audio (ms from the recording's start; "🎙 Keep the audio" only):
   * the clips of Real voices and the flashcards' links need them. Absent = no audio.
   */
  start_ms?: number;
  end_ms?: number;
}

export interface ConversationSession {
  /** Client id. */
  id: string;
  kind: ConversationKind;
  call_id: string | null;
  started_at: string;
  ended_at: string | null;
  /** Rounded up, from started → ended. */
  minutes: number;
  words: ConversationWord[];
  /** Only with "Keep the transcript" on; otherwise null. */
  transcript: ConversationLine[] | null;
  /** Server only: the kept recording is stored ("🎙 Keep the audio"). */
  has_audio?: boolean;
}

export const CONVERSATION_LIMITS = {
  words: 300,
  hanzi_chars: 12,
  text_chars: 400,
  transcript_lines: 2000,
} as const;

/**
 * "🎙 Keep the audio" — per device, off by default: the conversation is recorded and kept privately in
 * the learner's account (R2 `conversation-audio/<user>/<session>.<ext>`), so its words can be heard
 * again on the cards made from it (Real voices, kind `conversation`). Turning it on keeps the
 * transcript too (with its times).
 */
export const KEEP_AUDIO_KEY = 'conversation-keep-audio-v1';
export const KEEP_AUDIO_NOTE = 'Ask before recording — the audio is kept privately in your account.';
/** The longest kept recording uploaded (bytes): ~3 h of the web's 32 kbit/s Opus, ~2 h of the Lab's AAC. */
export const MAX_CONVERSATION_AUDIO_BYTES = 60 * 1024 * 1024;

/** "Keep the transcript" — per device, off by default. */
export const KEEP_TRANSCRIPT_KEY = 'conversation-keep-transcript-v1';
/** The pop-up ding — per device, on by default. */
export const DING_KEY = 'conversation-ding-v1';
/** 🔔 Word pop-ups in a video call — per device, off by default. */
export const CALL_POPUPS_KEY = 'call-word-popups-v1';

/** The call ⋯ menu item (docs/CONVERSATION_HELPER.md "In a video call"). */
export function callPopupsLabel(on: boolean): string {
  return on ? '🔔 Word pop-ups: on' : '🔕 Word pop-ups: off';
}

export function storedSwitch(stored: string | null, fallback: boolean): boolean {
  if (stored === 'on') return true;
  if (stored === 'off') return false;
  return fallback;
}

/**
 * The pop-up's ding: one short, quiet two-note tone (synthesised like the call chimes, shared/calls/chime.ts
 * `ChimeTone`: freq Hz, start ms, length ms, peak gain) — softer than a call chime, so it doesn't stop the
 * conversation.
 */
export const DING_TONES: ReadonlyArray<{ freq: number; at: number; ms: number; gain: number }> = [
  { freq: 1046.5, at: 0, ms: 260, gain: 0.07 },
  { freq: 1318.51, at: 90, ms: 420, gain: 0.06 },
];

export const CONSENT_NOTE = 'Tell the people you’re talking with that the app is listening.';

export function sessionMinutes(startedAt: string, endedAt: string | null): number {
  const a = Date.parse(startedAt);
  const b = endedAt ? Date.parse(endedAt) : NaN;
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 0;
  return Math.max(1, Math.ceil((b - a) / 60_000));
}

const ROLES: readonly SpeakerRole[] = ['me', 'them', 'unknown'];
const REASONS: readonly PopupReason[] = ['unknown', 'asked', 'english_word', 'searching'];
const ID = /^[A-Za-z0-9_-]{6,64}$/;

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
function iso(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** Reads a POSTed session; a string = the 400 reason. */
export function pickConversationSession(body: unknown): ConversationSession | string {
  if (!body || typeof body !== 'object') return 'A JSON body is required';
  const b = body as Record<string, unknown>;
  const id = typeof b.id === 'string' ? b.id : '';
  if (!ID.test(id)) return 'id must be a client id';
  const kind = b.kind === 'call' ? 'call' : b.kind === 'table' ? 'table' : null;
  if (!kind) return 'kind must be table or call';
  const callId = kind === 'call' ? str(b.call_id, 64) : '';
  if (kind === 'call' && !callId) return 'call_id is required for a call';
  const started = iso(b.started_at);
  if (!started) return 'started_at must be a time';
  const ended = b.ended_at == null ? null : iso(b.ended_at);
  const rawWords = Array.isArray(b.words) ? b.words : [];
  if (rawWords.length > CONVERSATION_LIMITS.words) return `At most ${CONVERSATION_LIMITS.words} words`;
  const words: ConversationWord[] = [];
  for (const w of rawWords) {
    if (!w || typeof w !== 'object') continue;
    const o = w as Record<string, unknown>;
    const wid = typeof o.id === 'string' ? o.id : '';
    const hanzi = str(o.hanzi, CONVERSATION_LIMITS.hanzi_chars);
    const at = iso(o.at);
    if (!ID.test(wid) || !hanzi || !at) continue;
    words.push({
      id: wid,
      hanzi,
      pinyin: str(o.pinyin, 80),
      english: str(o.english, 200),
      sentence: str(o.sentence, CONVERSATION_LIMITS.text_chars),
      speaker_role: ROLES.includes(o.speaker_role as SpeakerRole) ? (o.speaker_role as SpeakerRole) : 'unknown',
      reason: REASONS.includes(o.reason as PopupReason) ? (o.reason as PopupReason) : 'unknown',
      at,
    });
  }
  let transcript: ConversationLine[] | null = null;
  if (Array.isArray(b.transcript)) {
    transcript = [];
    for (const l of b.transcript.slice(-CONVERSATION_LIMITS.transcript_lines)) {
      if (!l || typeof l !== 'object') continue;
      const o = l as Record<string, unknown>;
      const text = str(o.text, CONVERSATION_LIMITS.text_chars);
      const at = iso(o.at);
      if (!text || !at) continue;
      const line: ConversationLine = { role: ROLES.includes(o.role as SpeakerRole) ? (o.role as SpeakerRole) : 'unknown', text, at };
      const s = typeof o.start_ms === 'number' && Number.isFinite(o.start_ms) ? Math.round(o.start_ms) : -1;
      const e = typeof o.end_ms === 'number' && Number.isFinite(o.end_ms) ? Math.round(o.end_ms) : -1;
      if (s >= 0 && e > s) {
        line.start_ms = s;
        line.end_ms = e;
      }
      transcript.push(line);
    }
  }
  return {
    id,
    kind,
    call_id: kind === 'call' ? callId : null,
    started_at: started,
    ended_at: ended,
    minutes: sessionMinutes(started, ended),
    words,
    transcript,
  };
}

/**
 * The kept audio's lines as Real voices segments (timed lines only, in time order; the other person's
 * speaker label is "them", mine "me").
 */
export function conversationAudioSegments(lines: readonly ConversationLine[]): Array<{ i: number; start_ms: number; end_ms: number; text: string; speaker: string }> {
  return lines
    .filter((l) => typeof l.start_ms === 'number' && typeof l.end_ms === 'number' && l.end_ms > l.start_ms && l.text.trim() !== '')
    .sort((a, b) => (a.start_ms ?? 0) - (b.start_ms ?? 0))
    .map((l, i) => ({ i, start_ms: l.start_ms!, end_ms: l.end_ms!, text: l.text, speaker: l.role === 'me' ? 'me' : 'them' }));
}

/**
 * Where a popped word was said in the kept audio: the timed line it was heard in (the other
 * person's first), else any timed line containing it. Null = no audio / not found.
 */
export function wordAudioWindow(word: Pick<ConversationWord, 'hanzi' | 'sentence'>, lines: readonly ConversationLine[]): { start_ms: number; end_ms: number } | null {
  const timed = lines.filter((l) => typeof l.start_ms === 'number' && typeof l.end_ms === 'number');
  const pick =
    timed.find((l) => l.text === word.sentence && l.role === 'them') ??
    timed.find((l) => l.text === word.sentence) ??
    timed.find((l) => l.role !== 'me' && l.text.includes(word.hanzi)) ??
    timed.find((l) => l.text.includes(word.hanzi));
  return pick ? { start_ms: pick.start_ms!, end_ms: pick.end_ms! } : null;
}

/** "3 Dec · 12 min · 5 words" */
export function sessionTitle(s: Pick<ConversationSession, 'kind' | 'started_at' | 'minutes'> & { word_count: number }): string {
  const d = new Date(s.started_at);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const date = Number.isFinite(d.getTime()) ? `${d.getDate()} ${months[d.getMonth()]}` : '';
  const parts = [s.kind === 'call' ? `📹 ${date}` : date];
  if (s.minutes > 0) parts.push(`${s.minutes} min`);
  parts.push(`${s.word_count} word${s.word_count === 1 ? '' : 's'}`);
  return parts.filter(Boolean).join(' · ');
}
