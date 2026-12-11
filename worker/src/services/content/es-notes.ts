/**
 * Spanish notes (docs/SPANISH_APP.md "Notes"): the content service's write path for the Spanish
 * app's accounts. Same tables, same three cards, same tombstones — only the card standard
 * (shared/es/standard.ts) and the side effects differ:
 *   - the note columns: `hanzi` = the Spanish text, `pinyin` = '' (only es accounts' notes may
 *     have it empty), `english` = the meaning in Chinese, `fun_facts` = the Chinese explanation,
 *     `sentence_clue` = a short Spanish sentence, `sentence_clue_translation` = its Chinese;
 *   - clips are made in an es-ES voice on the es-jobs queue (services/es/jobs.ts);
 *   - none of the Chinese app's jobs run: no sentence set, word check, AI word tags, picture,
 *     pinyin check or explanation polish.
 * Only an es account can write one, and only into its own decks.
 */
import type { Env, Deck, NoteWithCards, User } from '../../types';
import * as db from '../../db/queries';
import { trackServer } from '../analytics/server-events';
import { ContentError } from './decks';
import { newDeckSettings } from '@shared/decks';
import { appOf } from '@shared/es/app';
import { esCardTextProblems } from '@shared/es/standard';
import { CAPTURE_DECK_KEY, CAPTURE_DECK_NAME } from '@shared/es/captures';
import { enqueueEsNoteAudio } from '../es/jobs';
import type { Background } from './types';

/** What a caller gives for a Spanish note (the app's names; stored in the note columns above). */
export interface EsNoteInput {
  spanish: string;
  meaning: string;
  explanation?: string | null;
  sentence?: string | null;
  sentence_translation?: string | null;
  /** An optional English gloss (notes.english_gloss, migration 0176), shown small under the Chinese meaning. */
  english?: string | null;
}

/** The deck a Spanish note goes to when the app names none (made on first use). */
export const ES_DEFAULT_DECK_NAME = '我的西语卡片';

/** The required fields, then the HARD rules of the Spanish card standard; null = fine. */
export function esNoteInputProblem(input: Partial<EsNoteInput>): string | null {
  const problems = esCardTextProblems({
    spanish: input.spanish ?? '',
    meaning: input.meaning ?? '',
    sentence_clue: input.sentence ?? null,
    sentence_clue_translation: input.sentence_translation ?? null,
    english: input.english ?? null,
    explanation: input.explanation ?? null,
  });
  return problems.length ? problems.map((p) => p.message).join('; ') : null;
}

function clean(v: string | null | undefined): string | null {
  const t = (v ?? '').replace(/\s+/g, ' ').trim();
  return t || null;
}

/**
 * The default deck's stable key (decks.source_key, migration 0150): UNIQUE (user_id, source_key)
 * makes "create it on first use" race-safe — two first notes at once can't make two decks.
 */
export const ES_DEFAULT_DECK_KEY = 'es-default';

/**
 * One of the app's own decks: its stable key, its name, and where a new one goes in her deck queue. The queue runs
 * from the HIGHEST study_priority down (shared/decks/budget.ts `sortDecksForQueue`; `moveDeck` top = max + 1):
 * top → max + 1, bottom → min - 1.
 */
export interface EsDeckKind {
  key: string;
  name: string;
  position: 'top' | 'bottom';
}

/** Her first deck goes above anything already there (wave 1's behaviour: max + 1). */
export const ES_DEFAULT_DECK: EsDeckKind = { key: ES_DEFAULT_DECK_KEY, name: ES_DEFAULT_DECK_NAME, position: 'top' };

/**
 * 「我没说出口的话」: her captures' notes (services/es/captures). At the TOP of her deck queue — her own
 * sentences come before a course's next words.
 */
export const ES_CAPTURE_DECK: EsDeckKind = { key: CAPTURE_DECK_KEY, name: CAPTURE_DECK_NAME, position: 'top' };

/** The account's deck for new Spanish notes (made on first use, found by its key — never by name). */
export async function ensureEsDeck(d1: D1Database, userId: string, kind: EsDeckKind = ES_DEFAULT_DECK): Promise<Deck> {
  const find = () => d1
    .prepare('SELECT * FROM decks WHERE user_id = ? AND source_key = ?')
    .bind(userId, kind.key)
    .first<Deck>();
  const found = await find();
  if (found) return found;
  try {
    const range = await db.getDeckPriorityRange(d1, userId);
    const deck = await db.createDeck(d1, userId, {
      name: kind.name,
      settings: newDeckSettings(),
      study_priority: kind.position === 'top' ? range.max + 1 : range.min - 1,
      source_key: kind.key,
    });
    void trackServer('server.content_created', { kind: 'deck', count: 1, via: 'es' }, { userId });
    return deck;
  } catch (err) {
    // A racing first note made it a moment ago: use that one.
    const winner = await find();
    if (winner) return winner;
    throw err;
  }
}

/** Create one Spanish note (and its three cards) for an es account. */
export async function createEsNote(
  env: Env,
  user: Pick<User, 'id'> & { app?: string | null },
  deckId: string | null | undefined,
  input: EsNoteInput,
  opts: { bg?: Background; /** No deck id: this app deck (made on first use) instead of the default one. */ deckKind?: EsDeckKind } = {},
): Promise<{ note: NoteWithCards; deck: Deck }> {
  if (appOf(user) !== 'es') throw new ContentError('Spanish notes belong to the Spanish app', 403);
  const problem = esNoteInputProblem(input);
  if (problem) throw new ContentError(problem);
  const deck = deckId ? await db.getDeckById(env.DB, deckId, user.id) : await ensureEsDeck(env.DB, user.id, opts.deckKind);
  if (!deck) throw new ContentError('Deck not found', 404);

  const sentence = clean(input.sentence);
  const note = await db.createNote(env.DB, deck.id, {
    hanzi: clean(input.spanish)!,
    pinyin: '',
    english: clean(input.meaning)!,
    fun_facts: (input.explanation ?? '').trim() || null,
    sentence_clue: sentence,
    sentence_clue_pinyin: null,
    sentence_clue_translation: sentence ? clean(input.sentence_translation) : null,
  });
  const gloss = clean(input.english);
  if (gloss) {
    // The English gloss is the Spanish app's own column (db/queries createNote is shared with the Chinese app).
    await env.DB.prepare('UPDATE notes SET english_gloss = ? WHERE id = ?').bind(gloss, note.id).run();
    note.english_gloss = gloss;
  }
  await enqueueEsNoteAudio(env, note.id, opts.bg);
  void trackServer('server.content_created', { kind: 'note', count: 1, via: 'es' }, { env, userId: user.id });
  return { note, deck };
}
