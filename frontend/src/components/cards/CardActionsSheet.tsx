import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useQueryClient } from '@tanstack/react-query';
import { itemForText } from '@shared/explorer/stack';
import { db } from '../../db/database';
import type { CardWithNote } from '../../types';
import { track } from '../../services/analytics';
import { syncService } from '../../services/sync';
import { BumpPicker } from '../bumps/BumpPicker';
import CardEditModal from '../CardEditModal';
import { useExplorer } from '../explorer/ExplorerContext';
import { UpNextButton } from '../upNext/UpNextButton';
import { cardWithNote } from './cardWithNote';
import './CardActionsSheet.css';

/** Where the sheet was opened (analytics `where`). */
export type CardActionsWhere = 'home' | 'decks' | 'add';

/**
 * A card he found (Find a card on Home, the Decks search, "You already have this card" on ＋ Add):
 * the card on top, then the "⚡ Study it today" rows of the ⚡ picker (shared/decks/bump-picker.ts —
 * which card(s), each with its state on the device), then ✏️ Edit card · 🔍 Explore · ↑ Up next.
 * Jerome: "instead of the edit card ability, something like the pop-up menu in the card view where you
 * can say I want this bumped up, study it today, and which version of the card". Offline: the bump is
 * the device's ⚡ pocket (services/studyBumps.ts), never a review event.
 */
export function CardActionsSheet({ noteId, where, onClose, onMessage }: {
  noteId: string;
  where: CardActionsWhere;
  onClose: () => void;
  /** The confirmation line ("⚡ Listening card of 走一步看一步 added to today"). */
  onMessage?: (message: string) => void;
}) {
  const explorer = useExplorer();
  const queryClient = useQueryClient();
  const note = useLiveQuery(() => db.notes.get(noteId), [noteId]);
  const deckName = useLiveQuery(async () => (note ? (await db.decks.get(note.deck_id))?.name ?? null : null), [note?.deck_id]);
  const [editing, setEditing] = useState<CardWithNote | null>(null);
  const opened = useRef(false);

  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    track('card_search.result_action', { action: 'open', where });
  }, [where]);

  async function edit() {
    const n = await db.notes.get(noteId);
    const cards = n ? await db.cards.where('note_id').equals(noteId).toArray() : [];
    if (!n || cards.length === 0) return;
    track('card_search.result_action', { action: 'edit', where });
    setEditing(cardWithNote(cards[0], n));
  }

  function explore() {
    const item = note ? itemForText(note.hanzi, { pinyin: note.pinyin || undefined, gloss: note.english || undefined }) : null;
    if (!item) return;
    track('card_search.result_action', { action: 'explore', where });
    onClose();
    explorer.open(item, { source: 'card_search' });
  }

  if (editing) {
    return (
      <CardEditModal
        card={editing}
        onClose={() => setEditing(null)}
        onSave={() => {
          track('deck.note_edit', { where: where === 'decks' ? 'search' : 'card_search' });
          setEditing(null);
          syncService.incrementalSync();
        }}
        onDeleteCard={() => {
          setEditing(null);
          onClose();
          queryClient.invalidateQueries({ queryKey: ['deck'] });
        }}
      />
    );
  }

  const header = (
    <div className="card-actions-head" data-testid="card-actions-head">
      <div className="card-actions-hanzi" lang="zh">{note?.hanzi ?? ''}</div>
      {note?.pinyin && <div className="card-actions-pinyin">{note.pinyin}</div>}
      {note?.english && <div className="card-actions-english">{note.english}</div>}
      {deckName && <div className="card-actions-deck">in {deckName}</div>}
    </div>
  );
  const extra = (
    <div className="card-actions-more" role="group" aria-label="More">
      <button type="button" className="card-actions-btn" onClick={() => void edit()} data-testid="card-actions-edit">
        ✏️ Edit card
      </button>
      <button type="button" className="card-actions-btn" onClick={explore} disabled={!note} data-testid="card-actions-explore">
        🔍 Explore
      </button>
      <UpNextButton
        noteId={noteId}
        source="search"
        removable
        className="card-actions-btn"
        onDone={(m) => {
          track('card_search.result_action', { action: 'up_next', where });
          onMessage?.(m);
        }}
      />
    </div>
  );
  return (
    <BumpPicker
      noteIds={[noteId]}
      source="card_search"
      via="sheet"
      header={header}
      extra={extra}
      testId="card-actions"
      onClose={onClose}
      onSaved={(m) => {
        track('card_search.result_action', { action: 'bump', where });
        if (m) onMessage?.(m);
      }}
    />
  );
}
