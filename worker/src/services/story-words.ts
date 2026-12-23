/**
 * Which words a graded reader is written with (docs/READERS.md "Known words or the level's words").
 *
 * - `known`: only words the learner has learned (plus today's due words / the lesson's words) — how
 *   every story was written until Dec 2026, and still is for anyone with enough of them.
 * - `level`: common everyday words of the chosen level, the few known ones first — for a new account,
 *   which used to be refused ("deck_ids is required", "Not enough learned vocabulary").
 */
import type { StoryGenerationMessage, VocabularyItem } from '../types';
import * as db from '../db/queries';
import type { ReaderWord } from '@shared/reader/words';

export type StoryWordMode = 'known' | 'level';

/**
 * Learned words a story needs before it can be written from them alone.
 *
 * A reader is 6–10 pages of ~15–45 characters: roughly 120–150 running words, of which about 50–60 are
 * different. Some are particles the prompt always allows, so ~40–50 must come from the list — and on a topic the
 * learner chose, only some of what they know fits at all. A list about twice that long, 100, is where a natural
 * story starts to be possible; for scale, HSK 1 is 150 words and is where published graded readers begin.
 */
export const MIN_KNOWN_STORY_WORDS = 100;
/** The old floor. Someone with plenty of words who picks a small deck still gets a story from just that deck. */
export const MIN_PICKED_STORY_WORDS = 5;

export function countWords(words: readonly VocabularyItem[]): number {
  return new Set(words.map((w) => w.hanzi.trim()).filter(Boolean)).size;
}

/**
 * THE rule. `storyWords` = what a known-words story would be written from (the picked decks' learned words, or
 * learned + due words); `learnedWords` = everything the learner has learned. The daily story never changes mode:
 * it has its own floor (`startDailyReader`) and is built around the tutor's lesson notes.
 */
export function storyWordMode(input: { storyWords: number; learnedWords: number; daily?: boolean }): StoryWordMode {
  if (input.daily) return 'known';
  if (input.storyWords >= MIN_KNOWN_STORY_WORDS) return 'known';
  if (input.learnedWords >= MIN_KNOWN_STORY_WORDS && input.storyWords >= MIN_PICKED_STORY_WORDS) return 'known';
  return 'level';
}

/**
 * `deck_ids` of a generate request: missing, null or empty = every deck (`undefined`). The apps send the decks
 * on the device, which is an empty list on a new account and on a device that hasn't synced yet.
 */
export function pickStoryDecks(value: unknown): { deckIds: string[] | undefined } | { error: string } {
  if (value === undefined || value === null) return { deckIds: undefined };
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string' || !id)) {
    return { error: 'The decks for this story could not be read. Pick them again, or leave them out to use all your words.' };
  }
  return { deckIds: value.length ? (value as string[]) : undefined };
}

/**
 * A failed reader is retried the way it was asked for. A story from due words (or a clip's words) has no source
 * decks but always has words; no decks AND no words is a new account's story, which has nothing to target.
 */
export function retriesAsDueWords(reader: { source_deck_ids: string[]; vocabulary_used: VocabularyItem[] }, daily: boolean): boolean {
  return daily || (reader.source_deck_ids.length === 0 && reader.vocabulary_used.length > 0);
}

export interface StoryWords {
  mode: StoryWordMode;
  /** known: the words the story may use. level: the words the learner already knows (may be empty). */
  vocabulary: VocabularyItem[];
  /** Due words / a clip's words to weave in where they fit. */
  targetVocabulary?: VocabularyItem[];
}

/** The words of a queued story, from its reader row (`vocabulary_used`) and what the learner knows today. */
export async function resolveStoryWords(
  d1: D1Database,
  reader: { user_id: string; vocabulary_used: VocabularyItem[] },
  message: Pick<StoryGenerationMessage, 'mode' | 'anchorLessonNotes'>,
): Promise<StoryWords> {
  // `anchorLessonNotes` is set for the daily story and its retries, and for nothing else.
  const daily = Boolean(message.anchorLessonNotes);
  if (message.mode === 'due_cards') {
    // vocabulary_used holds the TARGET words. The story itself may use everything the learner has learned,
    // so it stays natural instead of contorting around ~30 words.
    const targets = reader.vocabulary_used;
    const learned = await db.getLearnedVocabulary(d1, reader.user_id);
    const seen = new Set(learned.map((v) => v.hanzi));
    const all = [...learned, ...targets.filter((v) => !seen.has(v.hanzi))];
    const mode = storyWordMode({ storyWords: countWords(all), learnedWords: countWords(learned), daily });
    return { mode, vocabulary: mode === 'level' ? learned : all, targetVocabulary: targets };
  }
  const words = reader.vocabulary_used;
  const storyWords = countWords(words);
  const learnedWords = daily || storyWords >= MIN_KNOWN_STORY_WORDS
    ? storyWords
    : countWords(await db.getLearnedVocabulary(d1, reader.user_id));
  return { mode: storyWordMode({ storyWords, learnedWords, daily }), vocabulary: words };
}

/**
 * The glossary of a level story (`vocabulary_used`: the readers list's count, the Markdown / print glossary, the
 * Quizlet CSV, the Anki export): the words the story really uses, from its word chips, in reading order. A
 * known-words story keeps the list it was written from.
 */
export function storyGlossary(pages: ReadonlyArray<{ words: readonly ReaderWord[] }>): VocabularyItem[] {
  const out = new Map<string, VocabularyItem>();
  for (const page of pages) {
    for (const w of page.words) {
      if (!/\p{Script=Han}/u.test(w.text) || !w.pinyin.trim() || !w.gloss.trim() || out.has(w.text)) continue;
      out.set(w.text, { hanzi: w.text, pinyin: w.pinyin, english: w.gloss });
    }
  }
  return [...out.values()];
}
