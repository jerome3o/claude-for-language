/**
 * 🔁 New audio in a sentence's long-press menu (docs/AUDIO.md "Pick the voice and speed"): the button opens the
 * voice + speed picker in the same sheet (`SentenceAudioPicker`) for one sentence at a time; once a take is used,
 * the caller gets the new clip to play (and closes the sheet). Offline → the button is off, "Needs a connection".
 * Used by the answer side's list (SentenceSet) and the Sentence round (Lab: SentenceNewAudio / SentenceAudioPicker).
 */
import { useState } from 'react';
import { SENTENCE_NEW_AUDIO } from '@shared/study/sentenceHistory';
import { isEffectivelyOffline } from '../../services/offlineMode';
import { useNetwork } from '../../contexts/NetworkContext';
import type { SentenceNewAudioControl } from './SentenceHideSheet';

export interface NewAudioRow {
  /** The note_sentences row id (the card's own sentence: `<note>-card`). */
  id: string;
  audio_url: string | null;
}

export function useSentenceNewAudio(where: 'list' | 'round', onReady: (row: NewAudioRow, url: string) => void) {
  const { isOnline } = useNetwork();
  const [picking, setPicking] = useState<string | null>(null);

  /** The sheet's control for this row (undefined = no row id: no action). */
  const control = (row: NewAudioRow | null | undefined): SentenceNewAudioControl | undefined => {
    if (!row?.id) return undefined;
    const offline = !isOnline || isEffectivelyOffline();
    return {
      making: false,
      offline,
      error: null,
      label: SENTENCE_NEW_AUDIO,
      onNewAudio: () => {
        if (!offline) setPicking(row.id);
      },
      picker: picking === row.id
        ? {
          sentenceId: row.id,
          audioUrl: row.audio_url,
          where,
          offline,
          onUsed: (url: string) => {
            setPicking(null);
            onReady(row, url);
          },
          onBack: () => setPicking(null),
        }
        : null,
    };
  };

  /** The sheet closed: the picker goes with it. */
  const reset = () => setPicking(null);

  return { control, reset };
}
