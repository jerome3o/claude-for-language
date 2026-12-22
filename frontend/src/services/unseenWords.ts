/**
 * "Has a word you haven't studied" (shared/study/unseenWords.ts; docs/STUDY_SESSION.md "A word you haven't
 * studied"): what the rule reads on the device, loaded ONCE per page — the seen set (the shimmer's: Han characters
 * of every note with a reviewed card, kept up to date as he rates, services/newCharacters.ts), the words he has (every
 * note, any state — services/noteWords.ts, kept up to date as notes arrive), the device segmenter,
 * the word-frequency list and the word-tag lexicon (all precached chunks: offline like the rest of study). After
 * the first load every card works out its sentences in well under a millisecond each.
 *
 * Not loaded is NOT "nothing seen": while the kit is loading (undefined) or couldn't be had (null) nothing is
 * flagged — a failure never flags every word (the seen set, the note words and the segmenter are all required).
 */
import { useEffect, useState } from 'react';
import { segmentTexts } from '@shared/chinese/segment';
import { unseenWordLexicon, type UnseenWordContext, type UnseenWordLexicon } from '@shared/study/unseenWords';
import { loadSeenCharacters } from './newCharacters';
import { loadNoteWords } from './noteWords';
import { loadSegmenter } from './chineseSegmenter';
import { loadWordFrequency } from './wordFrequency';
import { loadWordTagLexicon } from './wordTags';

/** Everything but the card's own word (`unseenContext` adds it). */
export type UnseenWordsKit = Omit<UnseenWordContext, 'cardWord'>;

let kit: UnseenWordsKit | null = null;
let loading: Promise<UnseenWordsKit | null> | null = null;

/** The kit, loading it the first time; null when the seen set, the note words or the segmenter can't be had (tried again next time). */
export function loadUnseenWords(): Promise<UnseenWordsKit | null> {
  if (kit) return Promise.resolve(kit);
  if (!loading) {
    loading = Promise.all([
      loadSeenCharacters(),
      loadNoteWords(),
      loadSegmenter(),
      loadWordFrequency().catch(() => null),
      loadWordTagLexicon().catch(() => null),
    ])
      .then(([seen, have, dict, freq, tags]) => {
        if (!seen || !have || !dict) {
          loading = null;
          return null;
        }
        const lexicon: UnseenWordLexicon = unseenWordLexicon(dict, freq?.words ?? null, tags);
        kit = { seen, have, lexicon, segment: (text) => segmentTexts(text, dict) };
        return kit;
      })
      .catch((err) => {
        console.warn('[unseenWords] unavailable, nothing flagged', err);
        loading = null;
        return null;
      });
  }
  return loading;
}

/** The kit if already loaded (no waiting). */
export function peekUnseenWords(): UnseenWordsKit | null {
  return kit;
}

/** The rule's context for one card. */
export function unseenContext(k: UnseenWordsKit, cardWord: string | null | undefined): UnseenWordContext {
  return { ...k, cardWord: cardWord ?? '' };
}

/** The kit for a component: undefined while loading, null when unavailable (or `enabled` is false). */
export function useUnseenWords(enabled = true): UnseenWordsKit | null | undefined {
  const [state, setState] = useState<UnseenWordsKit | null | undefined>(() => (enabled ? kit ?? undefined : null));
  useEffect(() => {
    if (!enabled) {
      setState(null);
      return;
    }
    if (kit) {
      setState(kit);
      return;
    }
    let live = true;
    void loadUnseenWords().then((k) => {
      if (live) setState(k);
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  return state;
}

/** Tests only. */
export function resetUnseenWordsForTests(): void {
  kit = null;
  loading = null;
}
