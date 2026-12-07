/**
 * ✨ Make flashcards from a recording — the button that opens the sheet, and the "📺 From <recording> · 12:34 ›"
 * line on a card made from one (docs/REAL_VOICES.md "Flashcards from a recording").
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { parseRecordingRef, recordingSourceHref, recordingSourceLine, type RecordingSourceFields } from '@shared/recording-cards';
import { RecordingFlashcardsSheet, type RecordingCardsWhere } from './RecordingFlashcardsSheet';
import { track } from '../../services/analytics';
import './recordingCards.css';

export function RecordingCardsButton({
  src,
  title,
  where,
  label = '✨ Make flashcards from this recording',
  className = 'rc-open',
  onOpen,
}: {
  src: string;
  title?: string;
  where: RecordingCardsWhere;
  label?: string;
  className?: string;
  /** e.g. pause the video while the sheet is open. */
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => {
          onOpen?.();
          setOpen(true);
        }}
        data-testid="recording-cards-open"
      >
        {label}
      </button>
      {open && <RecordingFlashcardsSheet src={src} title={title} where={where} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Under a card's answer: where the card was made from; tap → that moment of the recording. */
export function RecordingSourceLine({ note }: { note: RecordingSourceFields }) {
  const line = recordingSourceLine(note);
  const href = recordingSourceHref(note, 'web');
  if (!line || !href) return null;
  const kind = parseRecordingRef(note.recording_ref)?.kind ?? 'video';
  return (
    <Link to={href} className="rc-card-source" lang="zh-CN" onClick={() => track('recording_cards.open_source', { kind })} data-testid="recording-source-line">
      {line} ›
    </Link>
  );
}
