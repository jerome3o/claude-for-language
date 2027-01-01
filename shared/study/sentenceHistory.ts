/**
 * Practice per example sentence (docs/STUDY_SESSION.md "Sentence practice history"): every 🎤 take on a
 * sentence on the answer side's rows is an EVENT (sentence, mode, result, when), and "Stop showing this
 * sentence" / "Show again" are events too. Like reviews, the events are the truth: uploaded idempotently by
 * client id (`sentence_practice_events`, migration 0138), and each device folds them into per-sentence stats
 * with `sentenceStats` — which rows are hidden, and which he has heard before (listenContext.ts).
 *
 * Pure; the Lab app's port (core `SentenceHistory.kt`) is parity-tested (parity/fixtures/sentence-history.ts).
 */
import type { SentencePractiseMode } from './sentencePractise';
import { canonicalSentenceKey, cardSentenceId } from './cardSentence';

/**
 * The modes a take on a sentence is recorded in: read (the Chinese up, read aloud) and translate (the
 * English up, said in Chinese) — the rows' 🎤 — and listen (the clip only, its meaning given in English:
 * written by apps until Jan 2027; stored events still fold).
 */
export type SentencePracticeMode = SentencePractiseMode | 'listen';
export const SENTENCE_PRACTICE_MODES: readonly SentencePracticeMode[] = ['read', 'translate', 'listen'];

/**
 * A sentence's key within its note = its row id; the card's own sentence is the row `<note>-card`
 * (cardSentence.ts). Events written before migration 0154 carry `clue` for it: folded as the card row.
 */

/** Why a sentence was taken out of rotation (the chips in the sheet). */
export const SENTENCE_HIDE_REASONS = ['weird', 'wrong', 'not_useful', 'too_rare'] as const;
export type SentenceHideReason = (typeof SENTENCE_HIDE_REASONS)[number];
export const SENTENCE_HIDE_REASON_LABEL: Record<SentenceHideReason, string> = {
  weird: '🤔 Weird',
  wrong: '❌ Wrong',
  not_useful: '🗑 Not useful',
  too_rare: '🦄 Too rare',
};

export type SentencePracticeResult = 'right' | 'close' | 'wrong';
/**
 * attempt = a judged 🎤 take; hide / unhide = "Stop showing this sentence" / "Show again"; heard = played on a
 * listening card's "Listen in context" question (mode `listen_context`, no result; once per sentence per
 * showing) — so every device knows how often and how lately each sentence was heard there, and the next showing
 * picks fresh ones (listenContext.ts `pickListenRows`). A heard sentence is NOT "practised".
 */
export type SentencePracticeKind = 'attempt' | 'hide' | 'unhide' | 'heard';
/** The mode of a `heard` event. */
export const LISTEN_CONTEXT_MODE = 'listen_context';

export interface SentencePracticeEvent {
  /** Client id (idempotent upload). */
  id: string;
  note_id: string;
  sentence_key: string;
  kind: SentencePracticeKind;
  /** attempt: read | translate | listen; heard: `listen_context` */
  mode?: SentencePracticeMode | typeof LISTEN_CONTEXT_MODE | null;
  /** attempt only */
  result?: SentencePracticeResult | null;
  /** hide only */
  reason?: SentenceHideReason | null;
  /** ISO time on the device. */
  at: string;
}

export interface ModeStats {
  attempts: number;
  rights: number;
  /** Takes judged close or wrong. */
  misses: number;
  /** The last attempt (ISO), null = never. */
  last_at: string | null;
}

export interface SentenceStats {
  read: ModeStats;
  translate: ModeStats;
  /** Understood by ear (older events only). */
  listen: ModeStats;
  /** Out of rotation (the last hide / unhide event decides). */
  hidden: { at: string; reason: SentenceHideReason | null } | null;
  /** Played on a listening card's "Listen in context" question: how many showings, the last (ISO). */
  heard?: HeardStats;
}

export interface HeardStats {
  count: number;
  last_at: string | null;
}

const emptyMode = (): ModeStats => ({ attempts: 0, rights: 0, misses: 0, last_at: null });
export const emptyHeard = (): HeardStats => ({ count: 0, last_at: null });
export const emptySentenceStats = (): SentenceStats => ({ read: emptyMode(), translate: emptyMode(), listen: emptyMode(), hidden: null, heard: emptyHeard() });

/** The key a row of the card's list has in the history: its id (an older build's `clue:<noteId>` → `<noteId>-card`). */
export function sentenceHistoryKey(rowKey: string): string {
  return rowKey.startsWith('clue:') ? cardSentenceId(rowKey.slice('clue:'.length)) : rowKey;
}

const isValidMode = (m: unknown): m is SentencePracticeMode => m === 'read' || m === 'translate' || m === 'listen';
const isValidResult = (r: unknown): r is SentencePracticeResult => r === 'right' || r === 'close' || r === 'wrong';

/** Event order: by time, then id (so both apps fold the same events the same way). */
function byTime(a: SentencePracticeEvent, b: SentencePracticeEvent): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * One note's events → stats per sentence key (duplicate ids count once; unknown kinds / modes /
 * results are ignored). The last hide / unhide decides whether the sentence is hidden.
 */
export function sentenceStats(events: readonly SentencePracticeEvent[], noteId: string): Map<string, SentenceStats> {
  const out = new Map<string, SentenceStats>();
  const seen = new Set<string>();
  const mine = events.filter((e) => e.note_id === noteId).slice().sort(byTime);
  for (const e of mine) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    // An older event's `clue` key is the card row's (cardSentence.ts).
    const key = canonicalSentenceKey(e.sentence_key, noteId);
    let s = out.get(key);
    if (e.kind === 'attempt') {
      if (!isValidMode(e.mode) || !isValidResult(e.result)) continue;
      if (!s) out.set(key, (s = emptySentenceStats()));
      const m = s[e.mode];
      m.attempts++;
      if (e.result === 'right') m.rights++;
      else m.misses++;
      if (m.last_at == null || e.at > m.last_at) m.last_at = e.at;
    } else if (e.kind === 'hide') {
      if (!s) out.set(key, (s = emptySentenceStats()));
      const reason = (SENTENCE_HIDE_REASONS as readonly string[]).includes(e.reason ?? '') ? (e.reason as SentenceHideReason) : null;
      s.hidden = { at: e.at, reason };
    } else if (e.kind === 'unhide') {
      if (!s) out.set(key, (s = emptySentenceStats()));
      s.hidden = null;
    } else if (e.kind === 'heard') {
      if (!s) out.set(key, (s = emptySentenceStats()));
      const h = (s.heard ??= emptyHeard());
      h.count++;
      if (h.last_at == null || e.at > h.last_at) h.last_at = e.at;
    }
  }
  return out;
}

/** The buffer of fresh sentences a word keeps waiting. */
export const SENTENCE_FRESH_BUFFER = 8;
/** One top-up makes between these many sentences (the server clamps too). */
export const SENTENCE_TOPUP_MIN = 3;
export const SENTENCE_TOPUP_MAX = 8;

/** How many sentences one top-up should make with `fresh` fresh ones left: back up to the buffer. */
export function freshTopUpCount(fresh: number): number {
  const f = Math.max(0, Math.floor(fresh));
  return Math.min(SENTENCE_TOPUP_MAX, Math.max(SENTENCE_TOPUP_MIN, SENTENCE_FRESH_BUFFER - f));
}

/**
 * Why a word asks for more sentences: "Listen in context" is short of fresh ones (listenContext.ts
 * `listenTopUpWant`); 'few' = too few left in rotation (asked by older apps; the server still takes it).
 */
export type MoreSentencesReason = 'few' | 'fresh';

/** A word asks for more at most this often (one top-up in flight; the new rows arrive with a sync). */
export const SENTENCE_TOPUP_RETRY_MS = 10 * 60_000;

export const SENTENCE_HIDE_TITLE = 'Stop showing this sentence';
export const SENTENCE_HIDE_HINT = 'It won’t come up again. Why?';
export const SENTENCE_HIDDEN_TOAST = 'Sentence hidden';
export const SENTENCE_SHOW_AGAIN = 'Show again';

/**
 * 🔁 New audio, in the same long-press menu (docs/AUDIO.md "New audio on one sentence"; Lab: core
 * SentenceHistory.NEW_AUDIO…): the sentence's clip made again now by the first stored-clip provider, then played.
 */
export const SENTENCE_NEW_AUDIO = '🔁 New audio';
/** With a voice pool of 2+ voices (docs/AUDIO.md "Voice pool") the remake is spoken by ANOTHER voice — and says so. */
export const SENTENCE_NEW_AUDIO_OTHER_VOICE = '🔁 New audio · another voice';
/** The action's label for a voice pool of `poolSize` voices (`/api/auth/me` `sentence_voice_pool`; null = unknown). */
export function sentenceNewAudioLabel(poolSize: number | null | undefined): string {
  return typeof poolSize === 'number' && poolSize >= 2 ? SENTENCE_NEW_AUDIO_OTHER_VOICE : SENTENCE_NEW_AUDIO;
}
export const SENTENCE_NEW_AUDIO_HINT = 'Sounds wrong? Pick a voice and a speed and make it again.';
export const SENTENCE_NEW_AUDIO_MAKING = 'Making new audio…';
export const SENTENCE_NEW_AUDIO_OFFLINE = 'Needs a connection';
export const SENTENCE_NEW_AUDIO_BUSY = 'The voice is busy — try again in a minute.';
export const SENTENCE_NEW_AUDIO_FAILED = 'Couldn’t make new audio — try again later.';

/** The list's ⋯: "Show hidden (2)". */
export function showHiddenLabel(count: number): string {
  return `Show hidden (${count})`;
}
