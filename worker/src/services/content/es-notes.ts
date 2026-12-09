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
import { ContentError, createDeck } from './decks';
import { appOf } from '@shared/es/app';
import { esCardTextProblems } from '@shared/es/standard';
import { enqueueEsNoteAudio } from '../es/jobs';
import type { Background } from './types';

/** What a caller gives for a Spanish note (the app's names; stored in the note columns above). */
export interface EsNoteInput {
  spanish: string;
  meaning: string;
  explanation?: string | null;
  sentence?: string | null;
  sentence_translation?: string | null;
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
  });
  return problems.length ? problems.map((p) => p.message).join('; ') : null;
}

function clean(v: string | null | undefined): string | null {
  const t = (v ?? '').replace(/\s+/g, ' ').trim();
  return t || null;
}

/** The account's deck for new Spanish notes: the one it made first, else a new one. */
export async function ensureEsDeck(d1: D1Database, userId: string): Promise<Deck> {
  const first = await d1
    .prepare('SELECT * FROM decks WHERE user_id = ? ORDER BY created_at ASC, id ASC LIMIT 1')
    .bind(userId)
    .first<Deck>();
  if (first) return first;
  return createDeck(d1, userId, { name: ES_DEFAULT_DECK_NAME });
}

/** Create one Spanish note (and its three cards) for an es account. */
export async function createEsNote(
  env: Env,
  user: Pick<User, 'id'> & { app?: string | null },
  deckId: string | null | undefined,
  input: EsNoteInput,
  opts: { bg?: Background } = {},
): Promise<{ note: NoteWithCards; deck: Deck }> {
  if (appOf(user) !== 'es') throw new ContentError('Spanish notes belong to the Spanish app', 403);
  const problem = esNoteInputProblem(input);
  if (problem) throw new ContentError(problem);
  const deck = deckId ? await db.getDeckById(env.DB, deckId, user.id) : await ensureEsDeck(env.DB, user.id);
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
  await enqueueEsNoteAudio(env, note.id, opts.bg);
  void trackServer('server.content_created', { kind: 'note', count: 1, via: 'es' }, { env, userId: user.id });
  return { note, deck };
}
