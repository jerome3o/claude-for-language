/**
 * 🔁 New audio in a sentence's long-press menu (docs/AUDIO.md "New audio on one sentence"): one sentence at a
 * time is being remade; the sheet shows "Making new audio…", then the caller gets the new clip to play (and
 * closes the sheet). Busy / failed / the hourly cap → a line in the sheet; offline → "Needs a connection",
 * nothing asked. Used by the answer side's list (SentenceSet) and the Sentence round (Lab: SentenceNewAudio).
 */
import { useEffect, useRef, useState } from 'react';
import {
  SENTENCE_NEW_AUDIO_BUSY,
  SENTENCE_NEW_AUDIO_FAILED,
  sentenceNewAudioLabel,
} from '@shared/study/sentenceHistory';
import { readSentenceVoicePool } from '../../services/sentenceVoicePool';
import { remakeSentenceAudio } from '../../services/sentence-sets';
import { isEffectivelyOffline } from '../../services/offlineMode';
import { useNetwork } from '../../contexts/NetworkContext';
import { track } from '../../services/analytics';
import type { SentenceNewAudioControl } from './SentenceHideSheet';

export interface NewAudioRow {
  /** The note_sentences row id (the card's own sentence: `<note>-card`). */
  id: string;
  audio_url: string | null;
}

export function useSentenceNewAudio(where: 'list' | 'round', onReady: (row: NewAudioRow, url: string) => void) {
  const { isOnline } = useNetwork();
  const [state, setState] = useState<{ id: string; making: boolean; error: string | null } | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  const ready = useRef(onReady);
  ready.current = onReady;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = async (row: NewAudioRow) => {
    if (busy.current) return;
    busy.current = true;
    const started = Date.now();
    setState({ id: row.id, making: true, error: null });
    try {
      const result = await remakeSentenceAudio(row);
      const outcome = result.kind;
      track('study.sentence_new_audio', { outcome, where, ms: Date.now() - started });
      if (!mounted.current) return;
      if (result.kind === 'ready') {
        setState(null);
        ready.current(row, result.url);
        return;
      }
      const error = result.kind === 'busy'
        ? SENTENCE_NEW_AUDIO_BUSY
        : result.kind === 'limited'
          ? result.message || SENTENCE_NEW_AUDIO_FAILED
          : result.kind === 'failed'
            ? SENTENCE_NEW_AUDIO_FAILED
            : null;
      setState({ id: row.id, making: false, error });
    } finally {
      busy.current = false;
    }
  };

  /** The sheet's control for this row (undefined = no row id: no action). */
  const control = (row: NewAudioRow | null | undefined): SentenceNewAudioControl | undefined => {
    if (!row?.id) return undefined;
    const mine = state?.id === row.id ? state : null;
    return {
      making: !!mine?.making,
      offline: !isOnline || isEffectivelyOffline(),
      error: mine?.error ?? null,
      // A voice pool of 2+: the remake is spoken by another voice (docs/AUDIO.md "Voice pool").
      label: sentenceNewAudioLabel(readSentenceVoicePool()),
      onNewAudio: () => void run(row),
    };
  };

  /** Forget the last try's message (the sheet closed). */
  const reset = () => {
    if (!busy.current) setState(null);
  };

  return { control, reset };
}
