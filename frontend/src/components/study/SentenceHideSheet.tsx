/**
 * The long-press menu of an example sentence (docs/STUDY_SESSION.md "Sentence practice history"; words in
 * shared/study/sentenceHistory.ts): long-press or ⋯ on a sentence — in the Sentence round or the answer side's
 * list — opens this sheet.
 *
 * - **👂 I heard something else** (when the caller passes `misheard`; docs/TONES.md "Things you misheard"): compare the
 *   sentence with what he heard, in the same voice — it takes the sheet over.
 * - **🔁 New audio** (when the caller passes `newAudio`; docs/AUDIO.md "Pick the voice and speed"): opens the voice +
 *   speed picker in this sheet (`SentenceAudioPicker`): ▶ Preview, ↻ Try again, ✓ Use this — then the new clip
 *   plays. Offline the button is off with "Needs a connection".
 * - **🙈 Stop showing this sentence**: a reason chip (weird / wrong / not useful / too rare) hides it for him at
 *   once (an event, offline-first). The caller shows the Undo toast.
 */
import { useEffect, useState } from 'react';
import {
  SENTENCE_HIDE_HINT,
  SENTENCE_HIDE_REASONS,
  SENTENCE_HIDE_REASON_LABEL,
  SENTENCE_HIDE_TITLE,
  SENTENCE_NEW_AUDIO,
  SENTENCE_NEW_AUDIO_HINT,
  SENTENCE_NEW_AUDIO_MAKING,
  SENTENCE_NEW_AUDIO_OFFLINE,
  type SentenceHideReason,
} from '@shared/study/sentenceHistory';
import { SentenceAudioPicker } from './SentenceAudioPicker';
import { MisheardSheet } from '../misheard/MisheardCompare';
import type { MisheardSentence } from '../../services/misheard';
import '../cardControls/cardControls.css';
import './SentenceRound.css';

/** The 🔁 New audio row's state, kept by the caller (`useSentenceNewAudio`). */
export interface SentenceNewAudioControl {
  /** Making it now (the button shows "Making new audio…"). */
  making: boolean;
  /** No connection: the button is off, "Needs a connection". */
  offline: boolean;
  /** The last try's problem, in words (busy / failed / the hourly cap). */
  error?: string | null;
  /** The button's words ("🔁 New audio"). */
  label?: string;
  /** Opens the voice + speed picker (docs/AUDIO.md "Pick the voice and speed"). */
  onNewAudio: () => void;
  /** The picker, when open: it takes the sheet over (the menu comes back with Back). */
  picker?: SentenceAudioPickerProps | null;
}

type SentenceAudioPickerProps = Parameters<typeof SentenceAudioPicker>[0];

export function SentenceHideSheet({ hanzi, translation, onHide, onClose, newAudio, misheard }: {
  hanzi: string;
  translation?: string | null;
  onHide: (reason: SentenceHideReason) => void;
  onClose: () => void;
  newAudio?: SentenceNewAudioControl;
  /** 👂 I heard something else: the sentence to compare, and where the menu was opened. */
  misheard?: { sentence: MisheardSentence; from: 'list' | 'round' };
}) {
  const [comparing, setComparing] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  if (comparing && misheard) return <MisheardSheet sentence={misheard.sentence} from={misheard.from} onClose={onClose} />;
  const misheardButton = misheard && (
    <button type="button" className="btn btn-secondary btn-block sentence-new-audio-btn sentence-misheard-btn" onClick={() => setComparing(true)} data-testid="sentence-misheard">
      👂 I heard something else
    </button>
  );
  const sentence = (
    <>
      <p className="sentence-hide-sentence" lang="zh-CN">{hanzi}</p>
      {translation && <p className="sentence-hide-en">{translation}</p>}
    </>
  );
  return (
    <>
      <div className="cc-backdrop" onClick={onClose} role="presentation" />
      <div className="cc-sheet" role="dialog" aria-label={newAudio ? 'Sentence actions' : SENTENCE_HIDE_TITLE} data-testid="sentence-hide-sheet">
        <div className="cc-grip" aria-hidden="true" />
        {newAudio?.picker ? (
          <>
            {sentence}
            <SentenceAudioPicker {...newAudio.picker} />
          </>
        ) : (<>
        {newAudio ? (
          <>
            {sentence}
            {misheardButton}
            <div className="sentence-new-audio">
              <button
                type="button"
                className="btn btn-secondary btn-block sentence-new-audio-btn"
                onClick={newAudio.onNewAudio}
                disabled={newAudio.making || newAudio.offline}
                aria-busy={newAudio.making}
                data-testid="sentence-new-audio"
              >
                {newAudio.making ? (
                  <>
                    <span className="sentence-new-audio-spinner" aria-hidden="true" /> {SENTENCE_NEW_AUDIO_MAKING}
                  </>
                ) : newAudio.label ?? SENTENCE_NEW_AUDIO}
              </button>
              <p
                className={`sentence-new-audio-note${newAudio.error && !newAudio.offline ? ' is-error' : ''}`}
                role={newAudio.error ? 'status' : undefined}
                data-testid="sentence-new-audio-note"
              >
                {newAudio.offline ? SENTENCE_NEW_AUDIO_OFFLINE : newAudio.error || SENTENCE_NEW_AUDIO_HINT}
              </p>
            </div>
            <div className="cc-title sentence-hide-section"><span aria-hidden="true">🙈</span> {SENTENCE_HIDE_TITLE}</div>
          </>
        ) : (
          <>
            <div className="cc-title"><span aria-hidden="true">🙈</span> {SENTENCE_HIDE_TITLE}</div>
            {sentence}
            {misheardButton}
          </>
        )}
        <p className="cc-explain">{SENTENCE_HIDE_HINT}</p>
        <div className="sentence-hide-reasons">
          {SENTENCE_HIDE_REASONS.map((r) => (
            <button key={r} type="button" className="sentence-hide-reason" onClick={() => onHide(r)} data-testid={`sentence-hide-${r}`}>
              {SENTENCE_HIDE_REASON_LABEL[r]}
            </button>
          ))}
        </div>
        <div className="sheet-footer">
          <button type="button" className="btn btn-secondary btn-block" onClick={onClose}>Cancel</button>
        </div>
        </>)}
      </div>
    </>
  );
}
