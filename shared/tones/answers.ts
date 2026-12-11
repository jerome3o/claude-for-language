/**
 * 🎧 Tone ear answers as they go to the server (docs/TONES.md "Answers on the server"): every answer the device
 * keeps (`ToneResult`, the newest 300 that steer later rounds) also becomes a `ToneEarAnswer` in an offline outbox,
 * uploaded by background sync to `POST /api/me/tone-ear/answers` (idempotent by id; D1 `tone_ear_answers`) so Claude
 * can read them through the MCP tool `get_my_tone_ear_results`. Lab: core/…/tones/ToneEarAnswers.kt (parity-tested).
 */
import { toneWord } from './mates';
import type { ToneMode, ToneNote, ToneQuestion, ToneQuestionKind, ToneResult, ToneStrength } from './types';

/** A choice offered, as stored with the answer. */
export interface ToneAnswerChoice {
  note_id: string | null;
  hanzi: string;
  pinyin: string;
}

/** One answer on the wire / in D1 (snake_case, like the other `/api/me` logs). */
export interface ToneEarAnswer {
  /** Client id (a UUID; a pre-sync answer keeps its stored id, else `legacy-<hash of its content>`). */
  id: string;
  /** ms since the epoch (the device's clock). */
  answered_at: number;
  /** The round's mode; null for an answer kept on the device before answers were synced. */
  mode: ToneMode | null;
  kind: ToneQuestionKind;
  item_key: string;
  /** The note whose clip played (Which word? / Which tones?) or whose word filled the sentence. */
  note_id: string | null;
  group_key: string | null;
  strength: ToneStrength | null;
  hanzi: string | null;
  /** The right pinyin. */
  pinyin: string;
  english: string | null;
  /** In a sentence: the filled sentence that played, and its pinyin. */
  sentence: string | null;
  sentence_pinyin: string | null;
  /** The choices offered, in order (null when not known: a pre-sync answer). */
  choices: ToneAnswerChoice[] | null;
  picked_pinyin: string;
  picked_hanzi: string | null;
  picked_note_id: string | null;
  right: boolean;
  /** A missed question asked again later in the round. */
  retry: boolean | null;
  /** ▶ Replay taps before answering (the first play doesn't count). */
  replays: number | null;
  /** 🐢 0.75× was used before answering. */
  slow: boolean | null;
  /** From the question showing to the tap. */
  ms_to_answer: number | null;
  round_id: string | null;
  seed: number | null;
  /** The device's UTC offset in minutes at the time (east positive) — the days in the MCP summary are his local days. */
  tz_offset_min: number | null;
  client: 'web' | 'lab' | null;
  /** Kept on the device before answers were synced (uploaded once after the update). */
  legacy: boolean;
}

/** Upload batch cap (POST /api/me/tone-ear/answers). */
export const TONE_ANSWERS_MAX_PER_REQUEST = 500;

/** Same syllables and the same tones (case, spaces and apostrophes don't matter). */
export function sameToneWord(a: string, b: string): boolean {
  const x = toneWord(a);
  const y = toneWord(b);
  if (!x || !y || x.syllables.length !== y.syllables.length) return false;
  return x.syllables.every((s, i) => s === y.syllables[i] && x.tones[i] === y.tones[i]);
}

/**
 * The word he picked: the choice's own note, else (a Which tones? pinyin, or a pre-sync answer that only kept the
 * pinyin) the first of his notes — among the group's words when the group is known — with those syllables and
 * tones, not the answer itself. A right answer picked the answer. Null when none is his.
 */
export function tonePickedNote(
  p: { right: boolean; answerNoteId: string | null; pickedNoteId: string | null; pickedPinyin: string; groupKey: string | null },
  notes: readonly ToneNote[],
): ToneNote | null {
  if (p.pickedNoteId) return notes.find((n) => n.id === p.pickedNoteId) ?? null;
  if (p.right) return p.answerNoteId ? notes.find((n) => n.id === p.answerNoteId) ?? null : null;
  const inGroup = p.groupKey ? new Set(p.groupKey.split('|')) : null;
  for (const n of notes) {
    if (n.id === p.answerNoteId) continue;
    if (inGroup && !inGroup.has(n.hanzi)) continue;
    if (sameToneWord(n.pinyin, p.pickedPinyin)) return n;
  }
  return null;
}

export interface ToneAnswerContext {
  id: string;
  at: number;
  mode: ToneMode;
  roundId: string;
  seed: number;
  client: 'web' | 'lab';
  replays: number;
  slow: boolean;
  /** ms from the question showing to the tap; null when unknown. */
  ms: number | null;
  tzOffsetMin: number | null;
}

/** The answer to upload for a tap on choice `picked` (its `ToneResult` is `toneResultOf` with the same id + time). */
export function toneAnswerOf(q: ToneQuestion, picked: number, ctx: ToneAnswerContext, notes: readonly ToneNote[] = []): ToneEarAnswer {
  const choice = q.choices[picked];
  const right = picked === q.correct;
  const pickedPinyin = choice ? choice.pinyin : '';
  const own = choice && choice.noteId
    ? { id: choice.noteId, hanzi: choice.hanzi }
    : tonePickedNote({ right, answerNoteId: q.answer.noteId, pickedNoteId: null, pickedPinyin, groupKey: q.groupKey }, notes);
  return {
    id: ctx.id,
    answered_at: ctx.at,
    mode: ctx.mode,
    kind: q.kind,
    item_key: q.itemKey,
    note_id: q.answer.noteId,
    group_key: q.groupKey,
    strength: q.strength,
    hanzi: q.answer.hanzi || null,
    pinyin: q.answer.pinyin,
    english: q.answer.english || null,
    sentence: q.sentence ? q.sentence.hanzi : null,
    sentence_pinyin: q.sentence ? q.sentence.pinyin : null,
    choices: q.choices.map((c) => ({ note_id: c.noteId, hanzi: c.hanzi, pinyin: c.pinyin })),
    picked_pinyin: pickedPinyin,
    picked_hanzi: own ? own.hanzi : choice && choice.hanzi ? choice.hanzi : null,
    picked_note_id: own ? own.id : null,
    right,
    retry: q.retry,
    replays: Math.max(0, Math.floor(ctx.replays)),
    slow: ctx.slow,
    ms_to_answer: ctx.ms === null || !Number.isFinite(ctx.ms) ? null : Math.max(0, Math.round(ctx.ms)),
    round_id: ctx.roundId,
    seed: ctx.seed,
    tz_offset_min: ctx.tzOffsetMin,
    client: ctx.client,
    legacy: false,
  };
}

/** FNV-1a over UTF-16 code units, 32 bits, from `basis` — the same on the Lab (Kotlin chars are UTF-16 too). */
function fnv1a(s: string, basis: number): number {
  let h = basis >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** 16 hex characters from two FNV-1a passes — a stable id for content that has none. */
export function toneContentHash(s: string): string {
  const a = fnv1a(s, 0x811c9dc5).toString(16).padStart(8, '0');
  const b = fnv1a(s, 0x01000193 ^ 0x5bd1e995).toString(16).padStart(8, '0');
  return a + b;
}

/** A pre-sync answer's id: its stored id, else one derived from its content (re-running the upload dedupes). */
export function toneLegacyAnswerId(r: ToneResult): string {
  if (r.id && r.id.trim()) return r.id.trim();
  return `legacy-${toneContentHash([r.at, r.kind, r.itemKey, r.noteId, r.groupKey ?? '', r.right ? 1 : 0, r.answer, r.picked].join('|'))}`;
}

/**
 * An answer kept on the device before answers were synced, for the one-time upload: what the result has, plus the
 * answer's and the picked word's hanzi from his notes on the device (`tonePickedNote`). No mode, choices or timings.
 */
export function toneLegacyAnswer(r: ToneResult, notes: readonly ToneNote[], client: 'web' | 'lab'): ToneEarAnswer {
  const answerNote = r.noteId ? notes.find((n) => n.id === r.noteId) ?? null : null;
  const picked = tonePickedNote({ right: r.right, answerNoteId: r.noteId || null, pickedNoteId: null, pickedPinyin: r.picked, groupKey: r.groupKey }, notes);
  return {
    id: toneLegacyAnswerId(r),
    answered_at: r.at,
    mode: null,
    kind: r.kind,
    item_key: r.itemKey,
    note_id: r.noteId || null,
    group_key: r.groupKey,
    strength: null,
    hanzi: answerNote ? answerNote.hanzi : null,
    pinyin: r.answer,
    english: answerNote ? answerNote.english : null,
    sentence: null,
    sentence_pinyin: null,
    choices: null,
    picked_pinyin: r.picked,
    picked_hanzi: picked ? picked.hanzi : null,
    picked_note_id: picked ? picked.id : null,
    right: r.right,
    retry: null,
    replays: null,
    slow: null,
    ms_to_answer: null,
    round_id: null,
    seed: null,
    tz_offset_min: null,
    client,
    legacy: true,
  };
}
