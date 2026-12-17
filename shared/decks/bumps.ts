/**
 * "Study it today" — the bump pocket (study_bumps). A learner (or Claude, for
 * them) bumps a note they already have; its cards are guaranteed in today's session and
 * come early — MIXED with the day's reviews, at least half the picks (`mixBumpedCard`;
 * learning cards due now still go first).
 * Shared by the web app (frontend/src/db/database.ts → selectStudyQueue) and the
 * native Lab app (android-lab/core Bumps.kt, parity-tested through
 * android-lab/parity/fixtures/study-queue.ts). Pure: callers feed it rows.
 *
 * Which cards of a bumped note (`bumpPocket`), cards never reviewed since the bump:
 *   - every NEW card — introduced today even when the daily budget is spent (an
 *     explicit request: it never takes from, nor is blocked by, the deck queue's
 *     budget; once reviewed it counts toward introduced-today like any new card);
 *   - every card already due by the cutoff — just moved to the front;
 *   - plus ONE early review — the most important card that is not due yet
 *     (hanzi_to_meaning, then meaning_to_hanzi, then audio_to_hanzi) — unless the
 *     note already has a due card in the pocket, or a card that was in circulation
 *     before the bump (first review earlier than the bump) has been reviewed since.
 *     ts-fsrs schedules an early review from the real elapsed time, so the rating
 *     counts normally;
 *   - at most MAX_BUMPED_CARDS_PER_NOTE, in card-type order.
 * A bump is DONE when its pocket is empty (each bumped card reviewed since the bump);
 * an unfinished bump carries over to the next day.
 *
 * A CARD-LEVEL bump (`card_types`, study_bumps.card_types — "⋯ → Practise this word other
 * ways…" on the study card, shared/decks/other-card-types.ts) puts ONLY those card types of the
 * note in the pocket: each one not reviewed since the bump, whatever its state (a NEW card is
 * introduced over the budget, a due card moves to the front, a started card not due yet gets
 * its one early review). Done when every chosen card has been reviewed since the bump; from its
 * first review the card follows FSRS like any other.
 */

import type { QueueCardInput } from './study-queue';

export const MAX_BUMPED_CARDS_PER_NOTE = 3;

/** Card types in the order the pocket prefers them. */
export const BUMP_CARD_TYPE_ORDER = ['hanzi_to_meaning', 'meaning_to_hanzi', 'audio_to_hanzi'] as const;

/** Where a bump came from (analytics + the API's `source`). */
export const BUMP_SOURCES = [
  'coach',
  'coach_chat',
  'ask_claude',
  'chat',
  'chat_discuss',
  'reader',
  'picture_hunt',
  'paste_list',
  'breakdown',
  'card_hub',
  'char_sheet',
  'explorer',
  'idioms',
  'conversation',
  'homework_pass',
  'deck',
  'up_next',
  'study_card',
  'card_search',
  'mcp',
  'tutor',
  'other',
] as const;
export type BumpSource = (typeof BUMP_SOURCES)[number];

export function normalizeBumpSource(s: unknown): BumpSource {
  return typeof s === 'string' && (BUMP_SOURCES as readonly string[]).includes(s) ? (s as BumpSource) : 'other';
}

/** An active bump (not cleared by hand). */
export interface QueueBump {
  note_id: string;
  /** When it was bumped (epoch ms). Reviews at or after this cover a card. */
  created_ms: number;
  /**
   * A card-level bump: only these card types of the note (card-type order). Absent / null /
   * empty = the whole note (the rule above).
   */
  card_types?: readonly string[] | null;
}

/**
 * A `card_types` value as stored: the known card types, each once, in card-type order;
 * null when nothing usable is left (= the whole note).
 */
export function normalizeBumpCardTypes(types: unknown): string[] | null {
  if (!Array.isArray(types)) return null;
  const out = (BUMP_CARD_TYPE_ORDER as readonly string[]).filter(t => types.includes(t));
  return out.length ? out : null;
}

/** What a new bump request does to a note ('add' = no active bump: insert / re-open). */
export interface BumpMerge {
  action: 'add' | 'already' | 'replace';
  /** The bump's card types afterwards (null = the whole note). */
  card_types: string[] | null;
}

/**
 * A bump request meets the note's ACTIVE bump (`existing`: undefined = none, null = a
 * whole-note bump, a list = a card-level bump). `stillOpen` = the existing card types whose
 * card has not been reviewed since that bump (the device knows; the server passes []
 * and takes the device's merged list as it is).
 *   - none → add the request as it is;
 *   - a whole-note bump already covers the note → already;
 *   - card-level + a whole-note request → replace with the whole note (a fresh bump);
 *   - card-level + card-level → replace with (still open ∪ requested), re-dated to now by the
 *     caller, so a type finished since the old bump never comes back; already when nothing new.
 */
export function mergeBumpCardTypes(
  existing: readonly string[] | null | undefined,
  stillOpen: readonly string[],
  incoming: readonly string[] | null | undefined
): BumpMerge {
  const want = normalizeBumpCardTypes(incoming);
  if (existing === undefined) return { action: 'add', card_types: want };
  const have = normalizeBumpCardTypes(existing);
  if (have === null) return { action: 'already', card_types: null };
  if (want === null) return { action: 'replace', card_types: null };
  const open = normalizeBumpCardTypes(stillOpen) ?? [];
  if (want.every(t => open.includes(t))) return { action: 'already', card_types: have };
  return { action: 'replace', card_types: normalizeBumpCardTypes([...open, ...want]) };
}

export interface QueueBumps {
  bumps: ReadonlyArray<QueueBump>;
  /** card id → its latest review (epoch ms); absent = never reviewed. Only the bumped notes' cards are needed. */
  lastReviewMs: ReadonlyMap<string, number>;
  /** card id → its first-ever review (epoch ms); absent = never reviewed. */
  firstReviewMs: ReadonlyMap<string, number>;
}

export interface BumpPocket<C extends QueueCardInput> {
  /** The pocket's cards, bumps oldest first, card-type order within a note. */
  cards: C[];
  /** Bumped notes that still have cards in the pocket (oldest bump first). */
  activeNoteIds: string[];
  /** Bumped notes whose every bumped card has been reviewed since the bump. */
  doneNoteIds: string[];
}

const typeRank = (t: string) => {
  const i = (BUMP_CARD_TYPE_ORDER as readonly string[]).indexOf(t);
  return i < 0 ? BUMP_CARD_TYPE_ORDER.length : i;
};
const byType = (a: QueueCardInput, b: QueueCardInput) =>
  typeRank(a.card_type) - typeRank(b.card_type) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const isDue = (c: QueueCardInput, cutoffMs: number) => c.queue !== 0 && (c.due_ms === null || c.due_ms <= cutoffMs);

/** The cards one bumped note puts in the pocket (empty = done). `noteCards` = every card of the note. */
export function bumpedCardsForNote<C extends QueueCardInput>(
  noteCards: ReadonlyArray<C>,
  bump: QueueBump,
  lastReviewMs: ReadonlyMap<string, number>,
  firstReviewMs: ReadonlyMap<string, number>,
  cutoffMs: number
): C[] {
  const sorted = [...noteCards].sort(byType);
  const reviewedSince = (c: C) => {
    const last = lastReviewMs.get(c.id);
    return last !== undefined && last >= bump.created_ms;
  };
  const chosen = normalizeBumpCardTypes(bump.card_types);
  if (chosen) {
    // Card-level: exactly the chosen cards still to review, whatever their state.
    return sorted.filter(c => chosen.includes(c.card_type) && !reviewedSince(c)).slice(0, MAX_BUMPED_CARDS_PER_NOTE);
  }
  const open = sorted.filter(c => !reviewedSince(c));
  const picks = open.filter(c => c.queue === 0 || isDue(c, cutoffMs));
  const earlyUsed =
    picks.some(c => c.queue !== 0) ||
    sorted.some(c => {
      if (!reviewedSince(c)) return false;
      const first = firstReviewMs.get(c.id);
      return first !== undefined && first < bump.created_ms;
    });
  if (!earlyUsed) {
    const early = open.find(c => c.queue !== 0 && !isDue(c, cutoffMs));
    if (early) picks.push(early);
  }
  return picks.sort(byType).slice(0, MAX_BUMPED_CARDS_PER_NOTE);
}

/**
 * The pocket over a card list (callers pass the cards in scope — a one-deck
 * session passes that deck's). A bump whose note has no card in `cards` is
 * neither active nor done here (its deck is out of scope or not on the device).
 */
export function bumpPocket<C extends QueueCardInput>(
  cards: ReadonlyArray<C>,
  bumps: QueueBumps | null | undefined,
  cutoffMs: number
): BumpPocket<C> {
  const out: BumpPocket<C> = { cards: [], activeNoteIds: [], doneNoteIds: [] };
  if (!bumps || bumps.bumps.length === 0) return out;
  const wanted = new Set(bumps.bumps.map(b => b.note_id));
  const byNote = new Map<string, C[]>();
  for (const c of cards) {
    if (!wanted.has(c.note_id)) continue;
    const list = byNote.get(c.note_id);
    if (list) list.push(c);
    else byNote.set(c.note_id, [c]);
  }
  const order = [...bumps.bumps].sort(
    (a, b) => a.created_ms - b.created_ms || (a.note_id < b.note_id ? -1 : a.note_id > b.note_id ? 1 : 0)
  );
  const seen = new Set<string>();
  for (const bump of order) {
    if (seen.has(bump.note_id)) continue;
    seen.add(bump.note_id);
    const noteCards = byNote.get(bump.note_id);
    if (!noteCards || noteCards.length === 0) continue;
    const picks = bumpedCardsForNote(noteCards, bump, bumps.lastReviewMs, bumps.firstReviewMs, cutoffMs);
    if (picks.length === 0) out.doneNoteIds.push(bump.note_id);
    else {
      out.activeNoteIds.push(bump.note_id);
      out.cards.push(...picks);
    }
  }
  return out;
}

/**
 * The NEW cards that wait while their note's bump is open: an UNSTARTED note (no card reviewed)
 * with cards in the pocket — a card-level bump, e.g. the homework pass's ⚡ that puts only the
 * listening card there (shared/homework/pass-bump.ts) — feeds no new-card pool and no Up next
 * slot today. Its other NEW cards come once the bumped card is reviewed: the note is then started
 * and they are ordinary secondary (purple) cards, within the daily budget. (A whole-note bump of
 * an unstarted note already holds every NEW card, so nothing waits.) `cards` = the cards in
 * scope; `pocketCards` = the pocket over them; `reviewed` = notes with a reviewed card.
 */
export function pocketSiblingIds<C extends QueueCardInput>(
  cards: ReadonlyArray<C>,
  pocketCards: ReadonlyArray<C>,
  reviewed: ReadonlySet<string>
): Set<string> {
  const out = new Set<string>();
  if (pocketCards.length === 0) return out;
  const inPocket = new Set(pocketCards.map(c => c.id));
  const notes = new Set(pocketCards.filter(c => !reviewed.has(c.note_id)).map(c => c.note_id));
  if (notes.size === 0) return out;
  for (const c of cards) if (c.queue === 0 && notes.has(c.note_id) && !inPocket.has(c.id)) out.add(c.id);
  return out;
}

/**
 * A card that is bumped this session waits until its note is out of the last
 * BUMP_SIBLING_GAP rated notes: added from its sibling's ⋯ menu, it comes up a few cards
 * later, never straight after the sibling. (The session's recent-notes filter — the last 5
 * rated notes — already spaces it out while anything else is available; this keeps the gap
 * when nothing else is.)
 */
export const BUMP_SIBLING_GAP = 3;

/**
 * The bumped card to show first, if any: the first of `candidates` (queue order) that is in
 * `bumpedCardIds` and whose note is not among the last BUMP_SIBLING_GAP of `recentNoteIds`
 * (oldest first, as the session keeps them). Null = no bumped card jumps the queue now.
 */
export function pickBumpedCard<C extends { id: string; note_id: string }>(
  candidates: ReadonlyArray<C>,
  bumpedCardIds: ReadonlySet<string> | null | undefined,
  recentNoteIds: ReadonlyArray<string>
): C | null {
  if (!bumpedCardIds || bumpedCardIds.size === 0) return null;
  const tooRecent = new Set(recentNoteIds.slice(-BUMP_SIBLING_GAP));
  return candidates.find(c => bumpedCardIds.has(c.id) && !tooRecent.has(c.note_id)) ?? null;
}

/**
 * While ⚡ pocket cards remain they get at least this share of the session's picks (after
 * learning cards due now), the reviews and the regular new cards the rest — so a big pocket is
 * MIXED with the day's reviews instead of starving them (Nov 2026: ~36 bumped words left only
 * blue / purple ⚡ cards on screen while 85 green reviews waited).
 */
export const BUMP_MIN_SHARE = 0.5;

/**
 * The chance the next pick is a ⚡ pocket card: max(BUMP_MIN_SHARE, its proportional share)
 * — `bumped` / (`bumped` + `others`) —, 1 when nothing else is mixable, 0 without a pocket.
 */
export function bumpPickChance(bumped: number, others: number): number {
  if (bumped <= 0) return 0;
  if (others <= 0) return 1;
  return Math.max(BUMP_MIN_SHARE, bumped / (bumped + others));
}

/**
 * The session's ⚡ step, called AFTER learning cards due now (those keep their priority): the
 * bumped card `pickBumpedCard` offers, shown with probability `bumpPickChance(pocket cards
 * here, the other NEW / REVIEW cards here)` — one `random()` draw, made only when both kinds
 * are on offer. Null = show the regular new / review mix now (without the pocket cards, so the
 * share is exactly that chance). The sibling gap is pickBumpedCard's.
 */
export function mixBumpedCard<C extends { id: string; note_id: string; queue: number }>(
  candidates: ReadonlyArray<C>,
  bumpedCardIds: ReadonlySet<string> | null | undefined,
  recentNoteIds: ReadonlyArray<string>,
  random: () => number
): C | null {
  const card = pickBumpedCard(candidates, bumpedCardIds, recentNoteIds);
  if (!card || !bumpedCardIds) return null;
  let bumped = 0;
  let others = 0;
  for (const c of candidates) {
    if (bumpedCardIds.has(c.id)) bumped++;
    else if (c.queue === 0 || c.queue === 2) others++;
  }
  if (others === 0) return card;
  return random() < bumpPickChance(bumped, others) ? card : null;
}

/** Home's line: "⚡ 2 bumped for today" ('' when none). */
export function bumpedLabel(count: number): string {
  return count > 0 ? `⚡ ${count} bumped for today` : '';
}

/** Toast / reply after bumping. */
export function bumpedMessage(hanzi: string[], alreadyBumped = 0): string {
  const n = hanzi.length;
  if (n === 0) return alreadyBumped > 0 ? 'Already in today’s pocket ⚡' : 'Nothing to bump';
  const shown = n === 1 ? hanzi[0] : n === 2 ? `${hanzi[0]} and ${hanzi[1]}` : `${hanzi[0]}, ${hanzi[1]} and ${n - 2} more`;
  return `⚡ ${shown} will come first in today’s study`;
}
