/**
 * A note's example sentences from the device, for a card that needs their texts before the answer side shows them: the
 * "Or say a sentence" examples (ProductionSentences.tsx) and the match of a spoken answer against an example (StudyPage).
 */
import { useEffect, useMemo, useState } from 'react';
import type { Note } from '../../types';
import { fetchNoteSentences } from '../../api/client';
import {
  cacheSentenceAudio,
  cachedSentenceTranslation,
  getNoteSentenceRows,
  getSentenceTranslation,
  putLocalNoteSentences,
} from '../../services/sentence-sets';
import type { LocalNoteSentence } from '../../db/database';
import { isContrivedSentence, naturalSentencesFirst } from '@shared/study/sentenceFocus';
import { isCardSentenceRow } from '@shared/study/cardSentence';
import { devicePinyinLine } from '../../utils/autoPinyin';

/** One of the note's sentences. */
export interface NoteSentenceRow {
  key: string;
  hanzi: string;
  pinyin: string | null;
  translation: string | null;
  audio_url: string | null;
  /** The set row's focus: a contrived one (shared/study/sentenceFocus.ts) is listed last. */
  focus?: string | null;
}

type NoteSentenceFields = Pick<Note, 'id' | 'sentence_clue' | 'sentence_clue_pinyin' | 'sentence_clue_translation' | 'sentence_clue_audio_url'>;

/**
 * The card's sentences (the answer side's list: the card's own sentence row first, then the set — one model,
 * shared/study/cardSentence.ts), read from the device — and from the server once when the device has none
 * yet. null while loading; off → []. `fetchMissingEnglish`: a row without English (many card sentences) gets
 * its line fetched once online ("Or say a sentence" shows the English).
 */
export function useNoteSentenceRows(note: NoteSentenceFields, enabled: boolean, opts: { fetchMissingEnglish?: boolean } = {}): NoteSentenceRow[] | null {
  const fetchMissingEnglish = !!opts.fetchMissingEnglish;
  const [set, setSet] = useState<NoteSentenceRow[] | null>(null);
  const [english, setEnglish] = useState<Record<string, string>>({});
  useEffect(() => {
    setSet(null);
    setEnglish({});
    if (!enabled) return;
    let live = true;
    const toRows = (rows: LocalNoteSentence[]) =>
      rows.map((s) => ({
        key: s.id,
        hanzi: s.hanzi,
        // A row written without pinyin (card sentences from MCP / older notes) gets the device's own.
        pinyin: s.pinyin?.trim() ? s.pinyin : devicePinyinLine(s.hanzi) || null,
        translation: cachedSentenceTranslation(s),
        audio_url: s.audio_url,
        focus: s.focus ?? null,
      }));
    void (async () => {
      const local = await getNoteSentenceRows(note.id, note);
      if (!live) return;
      if (!local.some((r) => !isCardSentenceRow(r)) && navigator.onLine) {
        try {
          const remote = await fetchNoteSentences(note.id);
          if (remote.length > 0) {
            await putLocalNoteSentences(note.id, remote);
            const stored = await getNoteSentenceRows(note.id, note);
            cacheSentenceAudio(stored);
            if (live) setSet(toRows(stored));
            return;
          }
        } catch {
          // offline / transient: the empty local set stands
        }
      }
      if (live) setSet(toRows(local));
    })();
    return () => {
      live = false;
    };
  }, [note.id, enabled, note.sentence_clue, note.sentence_clue_translation, note.sentence_clue_audio_url]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!enabled || !fetchMissingEnglish || !set || navigator.onLine === false) return;
    let live = true;
    for (const row of set) {
      if (row.translation?.trim() || isContrivedSentence(row.focus)) continue;
      void getSentenceTranslation({ id: row.key, translation: row.translation })
        .then((t) => { if (live) setEnglish((p) => ({ ...p, [row.key]: t })); })
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [set, enabled, fetchMissingEnglish]);

  return useMemo(() => {
    if (!enabled) return [];
    if (!set) return null;
    const rows = set.map((r) => (r.translation || !english[r.key] ? r : { ...r, translation: english[r.key] }));
    return naturalSentencesFirst(rows);
  }, [enabled, set, english]);
}
