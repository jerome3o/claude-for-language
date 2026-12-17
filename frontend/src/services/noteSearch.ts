/**
 * The card search (the Decks tab, "Find a card"). The rule lives in shared/decks/search.ts so the
 * Lab app's port is parity-tested against the same code.
 */
export { noteMatches, noteMatchRank, searchNotes, stripTones, type SearchableNote } from '@shared/decks';
