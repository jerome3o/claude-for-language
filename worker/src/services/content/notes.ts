/**
 * Notes: the semantic operations every caller uses (routes, Ask Claude and
 * coach tools, imports, the starter deck, tutor copies, the MCP server via the
 * API). Persistence is db/queries; this layer adds the side effects that used
 * to be wired differently on every path: cards, TTS, clue audio, sentence
 * sets, shared-copy propagation, tombstones, R2 clean-up.
 */
import type { Env, Note, NoteWithCards } from '../../types';
import * as db from '../../db/queries';
import { trackServer } from '../analytics/server-events';
import { ContentError } from './decks';
import {
  deleteUnreferencedAudio,
  enqueueNoteAudio,
  enqueueSentenceSet,
  ensureSentenceClueAudio,
  generateNoteAudioNow,
} from './audio';
import type { Background, CreateNoteOptions, NoteInput, NotePatch, UpdateNoteOptions } from './types';
import { dropStaleIssues, queueNoteCheck } from '../card-check';
import { clearWordTags, queueWordTags } from '../word-tags-ai';
import { deleteUnreferencedNoteImages, illustrateNewNotes } from '../note-images';
import { cardTextProblems, sentenceScriptProblem } from '@shared/cards';
import { toLongTermPref } from '@shared/decks/long-term';

/**
 * Trim and check a note before it is stored: the required fields, then the
 * HARD rules of the card standard (shared/cards). Returns the reason it is
 * unusable, else null.
 */
export function noteInputProblem(input: Partial<NoteInput>): string | null {
  if (!input.hanzi?.trim()) return 'hanzi is required';
  if (!input.pinyin?.trim()) return 'pinyin is required';
  if (!input.english?.trim()) return 'english is required';
  const problems = cardTextProblems({ hanzi: input.hanzi.trim(), pinyin: input.pinyin, sentence_clue: input.sentence_clue });
  if (problems.length) return problems.map(p => p.message).join('; ');
  // The example sentence is Chinese characters only (shared/cards/sentenceScript.ts): a stray foreign word is read aloud.
  return input.sentence_clue ? sentenceScriptProblem(input.sentence_clue, { word: input.hanzi }) : null;
}

function cleanInput(input: NoteInput): NoteInput {
  const t = (v: string | null | undefined) => (v === undefined ? undefined : v === null ? null : v.trim() || null);
  return {
    hanzi: input.hanzi.trim(),
    pinyin: input.pinyin.trim(),
    english: input.english.trim(),
    fun_facts: t(input.fun_facts),
    context: t(input.context),
    sentence_clue: t(input.sentence_clue),
    sentence_clue_pinyin: t(input.sentence_clue_pinyin),
    sentence_clue_translation: t(input.sentence_clue_translation),
    alternatives: input.alternatives,
    // Never from the caller: a note's clips are made by the server (ensureClip). A client-chosen
    // key here, deleted with the note, deleted ANY object in R2 (security audit, Nov 2026).
  };
}

async function runNoteEffects(env: Env, noteId: string, hasClue: boolean, options: CreateNoteOptions): Promise<void> {
  const audio = options.audio ?? 'background';
  const bg = options.bg;
  const later = (p: Promise<unknown>) => (bg ? bg.waitUntil(p) : p);

  if (audio === 'await') {
    await generateNoteAudioNow(env, noteId);
  } else if (audio === 'background') {
    await later(generateNoteAudioNow(env, noteId).catch(err => console.error('[content] audio failed for', noteId, err)));
  } else if (audio === 'queue') {
    await enqueueNoteAudio(env, noteId);
  } else if (audio === 'none' && hasClue) {
    // The caller made the word clip; the sentence still needs one.
    await later(ensureSentenceClueAudio(env, noteId).catch(() => false));
  }

  if (options.sentences ?? true) {
    await later(enqueueSentenceSet(env, noteId));
  }
}

/** Create one note in a deck the user owns, with its cards and side effects. */
export async function createNote(
  env: Env,
  userId: string,
  deckId: string,
  input: NoteInput,
  options: CreateNoteOptions = {}
): Promise<NoteWithCards> {
  const deck = await db.getDeckById(env.DB, deckId, userId);
  if (!deck) throw new ContentError('Deck not found', 404);
  const problem = noteInputProblem(input);
  if (problem) throw new ContentError(problem);
  const clean = cleanInput(input);
  const note = await db.createNote(env.DB, deckId, clean);
  await runNoteEffects(env, note.id, !!clean.sentence_clue, options);
  if (options.check ?? true) {
    await queueNoteCheck(env, userId, [note.id], options.bg);
    await queueWordTags(env, userId, [note.id], options.bg, 'create');
  }
  // A deck with "Illustrate new cards" on draws the new card's picture (shared/cards/note-image.ts).
  if ((deck as { illustrate_new?: number | null }).illustrate_new) {
    const p = illustrateNewNotes(env, userId, deckId, [note.id]);
    if (options.bg) options.bg.waitUntil(p); else await p;
  }
  void trackServer('server.content_created', { kind: 'note', count: 1 }, { env, userId });
  return note;
}

export interface CreateNotesResult {
  created: NoteWithCards[];
  failed: Array<{ index: number; hanzi: string; error: string }>;
}

/**
 * Create many notes in one deck. Each row is validated and stored on its own
 * so one bad line never sinks the batch; failures come back by index. Audio
 * defaults to the queue, which is the only mode that survives a big batch.
 */
export async function createNotes(
  env: Env,
  userId: string,
  deckId: string,
  inputs: NoteInput[],
  options: CreateNoteOptions = {}
): Promise<CreateNotesResult> {
  const deck = await db.getDeckById(env.DB, deckId, userId);
  if (!deck) throw new ContentError('Deck not found', 404);
  const result: CreateNotesResult = { created: [], failed: [] };
  const opts = { audio: 'queue' as const, ...options };
  for (let i = 0; i < inputs.length; i++) {
    const input = inputs[i];
    const problem = noteInputProblem(input ?? {});
    if (problem) {
      result.failed.push({ index: i, hanzi: input?.hanzi ?? '', error: problem });
      continue;
    }
    try {
      const clean = cleanInput(input);
      const note = await db.createNote(env.DB, deckId, clean);
      await runNoteEffects(env, note.id, !!clean.sentence_clue, opts);
      result.created.push(note);
    } catch (err) {
      result.failed.push({ index: i, hanzi: input.hanzi, error: err instanceof Error ? err.message : String(err) });
    }
  }
  if (result.created.length && (options.check ?? true)) {
    await queueNoteCheck(env, userId, result.created.map(n => n.id), options.bg);
    await queueWordTags(env, userId, result.created.map(n => n.id), options.bg, 'create');
  }
  if (result.created.length && (deck as { illustrate_new?: number | null }).illustrate_new) {
    const p = illustrateNewNotes(env, userId, deckId, result.created.map(n => n.id));
    if (options.bg) options.bg.waitUntil(p); else await p;
  }
  if (result.created.length) void trackServer('server.content_created', { kind: 'note', count: result.created.length }, { env, userId });
  return result;
}

/**
 * Edit a note the user owns. A changed example sentence gets a new clip; a
 * changed word gets a new word clip (the old one said something else).
 */
export async function updateNote(
  env: Env,
  userId: string,
  noteId: string,
  patch: NotePatch,
  bg?: Background,
  options: UpdateNoteOptions = {}
): Promise<Note | null> {
  const before = await db.getNoteById(env.DB, noteId, userId);
  if (!before) return null;
  for (const key of ['hanzi', 'pinyin', 'english'] as const) {
    if (patch[key] !== undefined && !patch[key]!.trim()) throw new ContentError(`${key} cannot be empty`);
  }
  const problems = cardTextProblems({ hanzi: patch.hanzi?.trim(), pinyin: patch.pinyin, sentence_clue: patch.sentence_clue });
  if (problems.length) throw new ContentError(problems.map(p => p.message).join('; '));
  // A NEW example sentence must be Chinese characters only (an unchanged old one never blocks another edit).
  if (patch.sentence_clue && patch.sentence_clue.trim() !== (before.sentence_clue ?? '').trim()) {
    const script = sentenceScriptProblem(patch.sentence_clue, { word: patch.hanzi ?? before.hanzi });
    if (script) throw new ContentError(script);
  }

  const note = await db.updateNote(env.DB, noteId, {
    hanzi: patch.hanzi?.trim(),
    pinyin: patch.pinyin?.trim(),
    english: patch.english?.trim(),
    funFacts: patch.fun_facts ?? undefined,
    sentenceClue: patch.sentence_clue ?? undefined,
    sentenceCluePinyin: patch.sentence_clue_pinyin ?? undefined,
    sentenceClueTranslation: patch.sentence_clue_translation ?? undefined,
    pinyinOnly: patch.pinyin_only,
    alternatives: patch.alternatives,
  });
  if (!note) return null;

  const later = (p: Promise<unknown>) => (bg ? bg.waitUntil(p) : p);
  const wordChanged = note.hanzi !== before.hanzi || note.pinyin !== before.pinyin || note.english !== before.english;
  if (wordChanged) {
    await dropStaleIssues(env.DB, { id: noteId, hanzi: note.hanzi, pinyin: note.pinyin, english: note.english, check_issues: before.check_issues });
    if (options.check ?? true) await queueNoteCheck(env, userId, [noteId], bg);
  }
  // The AI word tags are about the word in this meaning: a new hanzi / English re-tags it.
  if (note.hanzi !== before.hanzi || note.english !== before.english) {
    await clearWordTags(env.DB, noteId);
    if (options.check ?? true) await queueWordTags(env, userId, [noteId], bg, 'edit');
  }
  const hanziChanged = patch.hanzi !== undefined && note.hanzi !== before.hanzi;
  // (sentence_clue_audio_url is never taken from a patch: the server makes the clue's clip.)
  const clueChanged =
    !!note.sentence_clue &&
    note.sentence_clue !== before.sentence_clue;
  if (options.audio === false) {
    // A bulk edit of other fields: no clip work (a changed hanzi / clue never comes this way).
  } else if (hanziChanged) {
    await later(generateNoteAudioNow(env, noteId, { force: true }).catch(err => console.error('[content] audio failed for', noteId, err)));
  } else if (clueChanged || (note.sentence_clue && !note.sentence_clue_audio_url)) {
    await later(ensureSentenceClueAudio(env, noteId, { force: clueChanged }).catch(() => false));
  }
  return note;
}

/**
 * The learner's "Add to my long-term review" choice for one word (shared/decks/long-term.ts):
 * true / 1 = opted in, false / 0 = opted out, null = follow the deck. Idempotent (a replay of
 * the same choice is harmless). Throws ContentError on a value that is none of those.
 */
export async function setNoteLongTerm(
  env: Env,
  userId: string,
  noteId: string,
  value: unknown
): Promise<{ id: string; long_term: 0 | 1 | null; long_term_at: string } | null> {
  if (value !== null && value !== true && value !== false && value !== 0 && value !== 1) {
    throw new ContentError('long_term must be true, false or null');
  }
  const pref = toLongTermPref(value);
  return setNoteLongTermPref(env.DB, userId, noteId, pref);
}

/** The same write with a validated choice (the "⚡ Study it today" rule's long-term opt-in, services/study-bumps.ts). */
export async function setNoteLongTermPref(
  d1: D1Database,
  userId: string,
  noteId: string,
  pref: 0 | 1 | null
): Promise<{ id: string; long_term: 0 | 1 | null; long_term_at: string } | null> {
  return db.setNoteLongTerm(d1, userId, noteId, pref);
}

/** Delete a note the user owns: row + cards, tombstone, and clips nothing else uses. */
export async function deleteNote(env: Env, userId: string, noteId: string, bg?: Background): Promise<boolean> {
  const note = await db.getNoteById(env.DB, noteId, userId);
  if (!note) return false;
  const sentences = await env.DB
    .prepare('SELECT audio_url FROM note_sentences WHERE note_id = ? AND audio_url IS NOT NULL')
    .bind(noteId)
    .all<{ audio_url: string }>();
  const keys = [note.audio_url, note.sentence_clue_audio_url, ...(sentences.results || []).map(s => s.audio_url)];
  await db.deleteNote(env.DB, noteId, userId);
  const cleanup = Promise.all([
    deleteUnreferencedAudio(env, keys),
    deleteUnreferencedNoteImages(env, [note.image_key]),
  ]).catch(err => console.error('[deleteNote] audio cleanup failed', err));
  if (bg) bg.waitUntil(cleanup); else await cleanup;
  return true;
}

/** Move notes between the user's own decks; scheduling and history travel with them. */
export async function moveNotes(d1: D1Database, userId: string, noteIds: string[], targetDeckId: string): Promise<string[]> {
  try {
    return await db.moveNotes(d1, userId, noteIds, targetDeckId);
  } catch (err) {
    if (err instanceof Error && err.message === 'Target deck not found') throw new ContentError(err.message, 404);
    throw err;
  }
}

/**
 * Which recorded lesson these notes were made from (notes.source_call_id; a student's copy keeps
 * it): 🎧 Real voices plays that lesson's moments first on these cards (docs/REAL_VOICES.md "Lessons").
 * Provenance only — `updated_at` is not touched.
 */
export async function setNotesSourceCall(db: D1Database, noteIds: string[], callId: string | null | undefined): Promise<void> {
  if (!callId || !noteIds.length) return;
  for (let k = 0; k < noteIds.length; k += 90) {
    const part = noteIds.slice(k, k + 90);
    await db.prepare(`UPDATE notes SET source_call_id = ? WHERE id IN (${part.map(() => '?').join(', ')})`).bind(callId, ...part).run();
  }
}

/**
 * ✨ Which recording these notes were made from (notes.recording_ref = a Real voices source ref,
 * `recording_at_ms` = the line each came from, `recording_title` = the recording's title then): the card
 * says "📺 From <title> · 12:34 ›" and 🎧 Real voices plays that recording first on it (docs/REAL_VOICES.md
 * "Flashcards from a recording"). Written right after the notes are made, so their first sync carries it.
 * Never copied to anyone else's copy of the note (an upload is its owner's alone).
 */
export async function setNotesSourceRecording(
  db: D1Database,
  notes: ReadonlyArray<{ id: string; at_ms: number | null }>,
  ref: string,
  title: string | null,
): Promise<void> {
  if (!notes.length || !ref) return;
  const stmts = notes.map((n) =>
    db
      .prepare('UPDATE notes SET recording_ref = ?, recording_at_ms = ?, recording_title = ? WHERE id = ?')
      .bind(ref, n.at_ms === null ? null : Math.max(0, Math.round(n.at_ms)), title, n.id),
  );
  for (let k = 0; k < stmts.length; k += 50) await db.batch(stmts.slice(k, k + 50));
}

/**
 * A recording is gone (an upload deleted): its notes forget it — the title of an owner-only file leaves the
 * cards too. `updated_at` moves so every device's next sync drops the line.
 */
export async function clearNotesSourceRecording(db: D1Database, ref: string): Promise<void> {
  if (!ref) return;
  await db
    .prepare("UPDATE notes SET recording_ref = NULL, recording_at_ms = NULL, recording_title = NULL, updated_at = datetime('now') WHERE recording_ref = ?")
    .bind(ref)
    .run();
}
