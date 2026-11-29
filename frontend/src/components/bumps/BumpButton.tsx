import { useEffect, useState } from 'react';
import { bumpedTypesLabel, type BumpSource } from '@shared/decks';
import { bumpNotes, clearBump, findExistingNotes, useBumps, type BumpOutcome } from '../../services/studyBumps';
import { BumpHoldHint, useBumpPicker } from './BumpPicker';
import './bumps.css';

/**
 * "⚡ Study today" for notes the learner already has (shared/decks/bumps.ts): one tap follows the ONE
 * "Study it today" rule (shared/decks/study-today.ts — an unstarted word's listening card, a started
 * word's listening card, the whole note without one). Shows "⚡ Listening card today ✓" / "⚡ Today ✓"
 * once they're in the pocket (tap again to take them out when `removable`). Offline-first.
 * A LONG PRESS (right-click / Shift+F10) opens "Hold ⚡ to choose the card" (BumpPicker): which card types.
 */
export function BumpButton(props: {
  noteIds: string[];
  source: BumpSource;
  label?: string;
  /** Small chip style (rows, lists) instead of a full button. */
  compact?: boolean;
  /** A second tap takes the word out of today's pocket. */
  removable?: boolean;
  className?: string;
  /** Spellings for the "⚡ 想到 is first in today's study" line when a note isn't on the device yet. */
  hanziById?: Map<string, string>;
  /**
   * The notes were just made on this device ("+ Add as card") and may not be synced down yet: a tap plans
   * them as unstarted words (their listening card with "Start new words by ear") instead of sending a
   * whole-note bump for the server to plan.
   */
  justCreated?: boolean;
  /** The toast line and what the tap did (its `link` = the toast's "Open ›"). */
  onBumped?: (message: string, outcome: BumpOutcome) => void;
  /** Show the quiet "Hold ⚡ to choose the card" line under it (the first few app sessions). Default: full buttons only. */
  holdHint?: boolean;
}) {
  const { noteIds, source, compact, removable, className, onBumped, hanziById, justCreated } = props;
  const bumps = useBumps();
  const [busy, setBusy] = useState(false);
  const inPocket = noteIds.length > 0 && noteIds.every((id) => bumps.has(id));
  const fromTutor = noteIds.map((id) => bumps.get(id)?.bumped_by_name).find(Boolean);
  const { holdProps, swallowClick, picker } = useBumpPicker({
    noteIds, source, hanziById, justCreated, onSaved: (m, out) => m && onBumped?.(m, out),
  });

  async function onClick(e: React.MouseEvent) {
    e.stopPropagation();
    if (swallowClick()) return;
    if (busy || noteIds.length === 0 || (inPocket && !removable)) return;
    setBusy(true);
    try {
      if (inPocket) {
        if (removable) for (const id of noteIds) await clearBump(id, source);
      } else {
        const out = await bumpNotes(noteIds, source, hanziById, justCreated ? { justCreated: new Set(noteIds) } : undefined);
        onBumped?.(out.message, out);
      }
    } finally {
      setBusy(false);
    }
  }

  const text = inPocket
    ? fromTutor ? `⚡ From ${fromTutor}` : noteIds.length === 1 ? bumpedTypesLabel(bumps.get(noteIds[0])?.card_types) : '⚡ Today ✓'
    : props.label ?? '⚡ Study today';
  const hold = ' · hold to choose the card';
  const button = (
    <button
      type="button"
      className={`bump-btn${compact ? ' bump-btn--compact' : ''}${inPocket ? ' bump-btn--on' : ''}${className ? ` ${className}` : ''}`}
      onClick={onClick}
      {...holdProps}
      // Never `disabled` while in the pocket: a long press still opens the picker.
      disabled={busy || noteIds.length === 0}
      aria-pressed={inPocket}
      data-testid="bump-button"
      title={(inPocket ? (removable ? 'In today’s study — tap to take it out' : 'Comes first in today’s study') : 'Put it first in today’s study') + hold}
    >
      {text}
    </button>
  );
  const showHint = props.holdHint ?? !compact;
  return (
    <>
      {showHint ? (
        <span className="bump-btn-wrap">
          {button}
          <BumpHoldHint />
        </span>
      ) : (
        button
      )}
      {picker}
    </>
  );
}

/** The small "⚡" badge on a study card from the pocket. */
export function BumpBadge({ fromName }: { fromName?: string | null }) {
  return (
    <span className="bump-badge" title="You bumped this card to the front of today’s study">
      ⚡ {fromName ? `from ${fromName}` : 'Today'}
    </span>
  );
}

/**
 * "⚡ today" for a word by its hanzi (rows that know only the text: Make flashcards'
 * "Already in your decks", Paste a list's "Already in deck"). Renders nothing when
 * the device has no note with that hanzi.
 */
export function BumpByHanzi(props: { hanzi: string; source: BumpSource; label?: string; onBumped?: (message: string, outcome: BumpOutcome) => void }) {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    findExistingNotes(props.hanzi)
      .then((hits) => live && setIds(hits.map((h) => h.note.id)))
      .catch(() => live && setIds([]));
    return () => {
      live = false;
    };
  }, [props.hanzi]);
  if (ids.length === 0) return null;
  return <BumpButton noteIds={ids} source={props.source} compact label={props.label ?? '⚡ today'} onBumped={props.onBumped} />;
}
