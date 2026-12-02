/**
 * 💬 Conversation helper (docs/CONVERSATION_HELPER.md): Soniox real-time tokens → finished
 * utterances, each with its speaker. Pure; the Lab app's port is `core/…/conversation/ConversationSpeech.kt`
 * (parity-tested by `android-lab/parity/fixtures/conversation.ts`).
 *
 * On the table the stream is ONE microphone with speaker diarization (`enable_speaker_diarization`:
 * every token carries `speaker: "1" | "2" …`); in a video call each person is their own stream and
 * the speaker is known from the stream (the caller passes `fixedSpeaker`). Only FINAL tokens make
 * utterances; the provisional tail is kept for the faint live line.
 *
 * An utterance closes at a speaker change, an endpoint (`<end>` / `<fin>`), sentence punctuation,
 * or past UTTERANCE_MAX characters (cut at its last comma when there is one).
 */

/** An utterance longer than this is cut at its last comma (or whole). */
export const UTTERANCE_MAX = 80;

const SENTENCE_END = '。！？!?；;';
const COMMAS = '，,、';

export interface ConversationUtterance {
  /** The diarized speaker label ("1", "2"…), the stream's own label in a call, null when unknown. */
  speaker: string | null;
  text: string;
  /** Token times from the stream (ms since the stream started), -1 when Soniox sent none. */
  start_ms: number;
  end_ms: number;
}

export interface SpeechState {
  speaker: string | null;
  pending: string;
  start_ms: number;
  end_ms: number;
  /** The provisional tail of the last message (shown faintly, never used for pop-ups). */
  partial: string;
  partial_speaker: string | null;
}

export const EMPTY_SPEECH: SpeechState = { speaker: null, pending: '', start_ms: -1, end_ms: -1, partial: '', partial_speaker: null };

interface RawToken {
  text?: unknown;
  is_final?: unknown;
  speaker?: unknown;
  start_ms?: unknown;
  end_ms?: unknown;
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : -1;
}

/** Fold one Soniox message (raw JSON) into the state; utterances it finished come back in order. */
export function foldConversationSpeech(
  state: SpeechState,
  raw: string,
  fixedSpeaker: string | null = null,
): { state: SpeechState; utterances: ConversationUtterance[] } {
  let msg: { tokens?: RawToken[]; finished?: unknown };
  try {
    msg = JSON.parse(raw);
  } catch {
    return { state, utterances: [] };
  }
  if (!msg || typeof msg !== 'object') return { state, utterances: [] };
  let speaker = state.speaker;
  let pending = state.pending;
  let start = state.start_ms;
  let end = state.end_ms;
  const out: ConversationUtterance[] = [];
  const close = () => {
    const t = pending.trim();
    if (t) out.push({ speaker, text: t, start_ms: start, end_ms: end });
    pending = '';
    start = -1;
    end = -1;
  };
  let partial = '';
  let partialSpeaker: string | null = null;
  const tokens = Array.isArray(msg.tokens) ? msg.tokens : [];
  for (const tok of tokens) {
    if (!tok || typeof tok.text !== 'string') continue;
    const who = fixedSpeaker ?? (typeof tok.speaker === 'string' && tok.speaker !== '' ? tok.speaker : typeof tok.speaker === 'number' ? String(tok.speaker) : null);
    if (tok.is_final !== true) {
      if (tok.text === '<end>' || tok.text === '<fin>') continue;
      partial += tok.text;
      partialSpeaker = who;
      continue;
    }
    if (tok.text === '<end>' || tok.text === '<fin>') {
      close();
      continue;
    }
    if (who !== null && who !== speaker) {
      close();
      speaker = who;
    } else if (speaker === null && who !== null) speaker = who;
    const ts = num(tok.start_ms);
    const te = num(tok.end_ms);
    for (const ch of Array.from(tok.text)) {
      if (pending === '' && ch.trim() === '') continue;
      if (pending === '' && start < 0) start = ts;
      pending += ch;
      if (te >= 0) end = te;
      if (SENTENCE_END.includes(ch)) close();
    }
    if (Array.from(pending).length > UTTERANCE_MAX) {
      const chars = Array.from(pending);
      let cut = -1;
      for (let i = chars.length - 1; i > 0; i--) {
        if (COMMAS.includes(chars[i])) {
          cut = i + 1;
          break;
        }
      }
      if (cut <= 0) close();
      else {
        const head = chars.slice(0, cut).join('').trim();
        if (head) out.push({ speaker, text: head, start_ms: start, end_ms: end });
        pending = chars.slice(cut).join('');
        start = end;
      }
    }
  }
  if (msg.finished === true) close();
  return {
    state: { speaker, pending, start_ms: start, end_ms: end, partial, partial_speaker: partialSpeaker },
    utterances: out,
  };
}

/** The stream is closing (rotation, stop): whatever is pending is an utterance. */
export function flushConversationSpeech(state: SpeechState): { state: SpeechState; utterances: ConversationUtterance[] } {
  const t = state.pending.trim();
  return {
    state: { ...EMPTY_SPEECH, speaker: state.speaker },
    utterances: t ? [{ speaker: state.speaker, text: t, start_ms: state.start_ms, end_ms: state.end_ms }] : [],
  };
}

// ------------------------------------------------------------------ who is who

export type SpeakerRole = 'me' | 'them' | 'unknown';

/**
 * Which diarized speaker is the learner. `me` null = not known (no "say a sentence" step, or it
 * was skipped): every speaker is `unknown` and the pop-up engine treats everyone's words as
 * candidates (the documented fallback).
 */
export interface SpeakerMap {
  me: string | null;
}

export function speakerRole(speaker: string | null, map: SpeakerMap): SpeakerRole {
  if (map.me === null || speaker === null) return 'unknown';
  return speaker === map.me ? 'me' : 'them';
}

function spokenLength(text: string): number {
  let n = 0;
  for (const ch of Array.from(text)) {
    const cp = ch.codePointAt(0)!;
    if ((cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a)) n++;
  }
  return n;
}

/**
 * The "say a sentence so I know your voice" step: the speaker who said the most during it is the
 * learner (ties → the one who spoke first). Nothing heard → null (the fallback).
 */
export function pickMeSpeaker(utterances: readonly ConversationUtterance[]): string | null {
  const totals = new Map<string, number>();
  for (const u of utterances) {
    if (u.speaker === null) continue;
    totals.set(u.speaker, (totals.get(u.speaker) ?? 0) + spokenLength(u.text));
  }
  let best: string | null = null;
  let bestN = 0;
  for (const [s, n] of totals) {
    if (n > bestN) {
      best = s;
      bestN = n;
    }
  }
  return best;
}

/** "That's me" on a line: that line's speaker is the learner (null speaker → no change). */
export function markSpeakerAsMe(map: SpeakerMap, speaker: string | null): SpeakerMap {
  return speaker === null ? map : { me: speaker };
}

/**
 * "That's them" on a line said by the speaker we thought was the learner: with two speakers the
 * other one is; otherwise we no longer know (`me: null`, the fallback).
 */
export function markSpeakerAsThem(map: SpeakerMap, speaker: string | null, speakersSeen: readonly string[]): SpeakerMap {
  if (speaker === null || map.me !== speaker) return map;
  const others = [...new Set(speakersSeen)].filter((s) => s !== speaker);
  return { me: others.length === 1 ? others[0] : null };
}
