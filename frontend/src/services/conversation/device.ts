/**
 * 💬 Conversation helper — what the device knows (docs/CONVERSATION_HELPER.md): the word lists, the
 * learner's own cards and the dictionaries, loaded once when listening starts, so every pop-up
 * decision is made offline in well under a millisecond.
 */
import { noteKey } from '@shared/progress/known';
import { wordFacts, wordStatusIndex, type WordFacts, type WordStatus } from '@shared/conversation';
import { db } from '../../db/database';
import { loadSegmenter, segmentNow } from '../chineseSegmenter';
import { loadWordFrequency } from '../wordFrequency';
import { lookupWords } from '../wordDict';
import { lookupChar } from '../charDict';
import { autoPinyin } from '../../utils/autoPinyin';
import { loadWordTagLexicon } from '../wordTags';
import { hskLevel } from '@shared/cards/word-tags';

export interface ConversationLexicon {
  segment: (text: string) => string[];
  facts: (word: string) => WordFacts;
  describe: (word: string) => Promise<{ pinyin: string; english: string }>;
  /** Notes of a spelling (for ⚡ / Up next afterwards). */
  statuses: ReadonlyMap<string, WordStatus>;
}

export async function loadConversationLexicon(): Promise<ConversationLexicon> {
  const [dict, freq, tags] = await Promise.all([loadSegmenter(), loadWordFrequency(), loadWordTagLexicon().catch(() => null)]);
  const deckIds = new Set((await db.decks.toArray()).map((d) => d.id));
  const notes = (await db.notes.toArray()).filter((n) => deckIds.has(n.deck_id));
  const cards = await db.cards.toArray();
  const statuses = wordStatusIndex(
    notes.map((n) => ({ id: n.id, hanzi: n.hanzi ?? '' })),
    cards.map((c) => ({ note_id: c.note_id, queue: c.queue, stability: c.stability ?? 0 })),
  );
  const ranks: ReadonlyMap<string, number> = freq?.words ?? new Map();
  const inDictionary = (w: string) => !!dict?.costs.has(w);
  return {
    statuses,
    segment: (text) => (segmentNow(text) ?? []).map((w) => w.text),
    facts: (w) => wordFacts(w, statuses, ranks, inDictionary, (x) => hskLevel(tags, x)),
    describe: async (word) => {
      const fallbackPinyin = autoPinyin(word).replace(/\s+/g, '');
      if ([...word].length === 1) {
        const c = await lookupChar(word).catch(() => null);
        if (c?.status === 'ok') return { pinyin: c.record.readings[0]?.pinyin ?? fallbackPinyin, english: c.record.meaning };
        return { pinyin: fallbackPinyin, english: '' };
      }
      const hit = (await lookupWords([word]).catch(() => new Map())).get(word);
      if (hit?.status === 'ok') return { pinyin: hit.record.pinyin, english: hit.record.english };
      return { pinyin: fallbackPinyin, english: '' };
    },
  };
}

/** The learner's notes with this spelling (any live deck), for ⚡ Study it today / Up next. */
export async function notesForWord(hanzi: string): Promise<Array<{ id: string; deck_id: string }>> {
  const key = noteKey(hanzi);
  const deckIds = new Set((await db.decks.toArray()).map((d) => d.id));
  return (await db.notes.filter((n) => deckIds.has(n.deck_id) && noteKey(n.hanzi ?? '') === key).toArray()).map((n) => ({ id: n.id, deck_id: n.deck_id }));
}
