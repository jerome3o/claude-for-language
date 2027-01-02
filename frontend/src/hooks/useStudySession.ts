/**
 * useStudySession - Manages study session state with a local queue
 *
 * This hook preloads due cards into a local queue and manages transitions
 * imperatively rather than reactively. This eliminates the cascade of
 * re-renders that happened with the previous useLiveQuery-based approach.
 */

import { askForScenes, scenesWaiting } from '../services/contextScenes';
import { primeSeenCharacters } from '../services/newCharacters';
import { primeNoteWords } from '../services/noteWords';
import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import { liveQuery } from 'dexie';
import {
  db,
  LocalCard,
  LocalReader,
  LocalGrammarLesson,
  getStudyQueue,
  loadHeldCardIds,
  getStudyCutoff,
  bumpTimeMs,
  queueInput,
  createLocalReviewEvent,
  getCardReplayEvents,
  storePendingRecording,
  deleteCardCheckpoint,
  addPendingReviewDeletion,
} from '../db/database';
import {
  deckSettingsFromDb,
  DeckSettings,
  DEFAULT_DECK_SETTINGS,
  getIntervalPreview,
} from '../services/anki-scheduler';
import { computeCardState, type ComputedCardState, type ReviewEvent } from '@shared/scheduler';
import type { MiniGoalRating } from '@shared/study/miniGoal';
import { recomputeCardFromEvents } from '../services/review-events';
import {
  getDueReaders,
  recordReaderFinish,
} from '../services/reader-study';
import { getTodaysGrammarLesson, completeGrammarLesson, syncGrammarLessons, grammarGenerationPending, prefetchGrammarMedia, GRAMMAR_LESSONS_ENABLED } from '../services/grammar-study';
import { ensureDailyReader, syncReadersFromServer, prefetchReaderMedia } from '../services/readerSync';
import { ensureSentenceSetForNote } from '../services/sentence-sets';
import { readBurySiblings } from '../services/burySiblings';
import { markDailyActivity, getLocalDateString } from '../api/client';
import { READ_CARD_TYPE, RESUME_POINT_VERSION, resumeCardId, studyScope, countSessionCards, type StudyResumePoint } from '@shared/study';
import { publishSessionCounts } from '../services/sessionCounts';
import { studyToday } from '../services/studyDay';
import { bumpedCardsForNote, isLeadCard, mixBumpedCard, splitFreshCards, freshNotes, freshStatus, pruneFreshReviews, FRESH_MAX_WAIT_MS, EAR_LEAD_CARD_TYPE, type FreshMark, type FreshReview, type LeadCardsArg } from '@shared/decks';
import { clearResumePoint, hydrateResumeTake, loadResumePoint, loadUndoSnapshot, saveUndoSnapshot } from '../services/studyResume';
import { syncService } from '../services/sync';
import { Rating, CardQueue, CardWithNote, Note, IntervalPreview, QueueCounts, Deck } from '../types';
import { track } from '../services/analytics';

// Helper: Pick a random element from an array
function pickRandom<T>(arr: T[]): T | null {
  if (arr.length === 0) return null;
  return arr[Math.floor(Math.random() * arr.length)];
}

// Helper: Pick a new card using priority tiers:
//   1. Unreviewed note + its lead card: hanzi_to_meaning (user sees hanzi first for a brand-new
//      word), audio_to_hanzi with "Start new words by ear", or meaning_to_hanzi for a word made
//      of characters he knows (shared/decks/lead-card.ts)
//   2. Unreviewed note (any type)
//   3. Reviewed note + hanzi_to_meaning (audio_to_hanzi with "Start new words by ear")
//   4. Any new card (fallback)
export function pickPrioritizedNewCard(newCards: LocalCard[], reviewedNoteIds: Set<string>, leadCards?: LeadCardsArg, newWordsByEar = false): LocalCard | null {
  if (newCards.length === 0) return null;
  const tier1 = newCards.filter(c => !reviewedNoteIds.has(c.note_id) && isLeadCard(c, leadCards));
  if (tier1.length > 0) return pickRandom(tier1);
  const tier2 = newCards.filter(c => !reviewedNoteIds.has(c.note_id));
  if (tier2.length > 0) return pickRandom(tier2);
  const tier3 = newCards.filter(c => c.card_type === (newWordsByEar ? EAR_LEAD_CARD_TYPE : 'hanzi_to_meaning'));
  if (tier3.length > 0) return pickRandom(tier3);
  return pickRandom(newCards);
}

// Helper: Weighted random selection for learning cards
function pickWeightedLearningCard(cards: LocalCard[], now: number): LocalCard | null {
  if (cards.length === 0) return null;
  if (cards.length === 1) return cards[0];

  const weights = cards.map(card => {
    const overdueMs = Math.max(0, now - (card.due_timestamp || now));
    const overdueMinutes = overdueMs / 60000;
    return 1 + overdueMinutes;
  });

  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  let random = Math.random() * totalWeight;

  for (let i = 0; i < cards.length; i++) {
    random -= weights[i];
    if (random <= 0) {
      return cards[i];
    }
  }

  return cards[cards.length - 1];
}


/**
 * True last-review time for FSRS elapsed_days credit.
 *
 * card.updated_at must NOT be used here: syncs and state fixes bump it, so an
 * 85-days-overdue card can look freshly reviewed — FSRS then sees ~0 elapsed
 * days and gives no overdue stability bonus (intervals come out far too short).
 *
 * Cards written before last_reviewed_at existed fall back to due − interval,
 * which is exactly when the last review happened for a normally scheduled card.
 */
function getCardLastReviewTime(card: LocalCard): string | null {
  if (card.last_reviewed_at) return card.last_reviewed_at;
  if (card.queue !== CardQueue.NEW && card.due_timestamp && card.interval > 0) {
    return new Date(card.due_timestamp - card.interval * 86_400_000).toISOString();
  }
  return null;
}

// Get interval preview locally (also used by the tutor-notes practice)
export function getIntervalPreviewLocal(rating: Rating, card: LocalCard, settings: DeckSettings): IntervalPreview {
  return getIntervalPreview(
    rating,
    card.queue,
    card.learning_step,
    card.ease_factor,
    card.interval,
    card.repetitions,
    settings,
    card.stability,
    card.difficulty,
    card.lapses,
    getCardLastReviewTime(card)
  );
}

// The next thing to study: a card, a graded reader, or a grammar lesson.
// (Mini lessons are no longer mixed into the session — Oct 2026, Jerome: "go all in on
// homework/assignments": they are done from Home's homework / to-do card and the Mini Lessons
// page, docs/STUDY_SESSION.md "Mini lessons".)
type NextStudyItem =
  | { card: LocalCard }
  | { reader: LocalReader }
  | { grammar: LocalGrammarLesson };

/**
 * Synchronously select the next study item from the card queue and the reader
 * queue (pure function).
 *
 * Cards keep their existing priorities. Graded readers come at the VERY
 * END of the session (Jerome's preference): they're only offered once no card
 * is available — the story is the reward after the drilling is done. Today's
 * grammar lesson comes after the readers, closing out the session — though
 * grammar is currently benched (GRAMMAR_LESSONS_ENABLED = false in
 * grammar-study.ts), so grammarLesson arrives as null and this branch is
 * dormant until the feature gets its revamp.
 *
 * Exported for tests.
 */
export function selectNextItem(
  queue: LocalCard[],
  readerQueue: LocalReader[],
  grammarLesson: LocalGrammarLesson | null,
  recentNoteIds: string[],
  reviewedNoteIds: Set<string>,
  lastRatedCardId?: string,
  lastRatedReaderId?: string,
  /** "⚡ Study it today" pocket cards (shared/decks/bumps.ts): after learning due now, mixed with the reviews — at least half the picks. */
  bumpedCardIds?: ReadonlySet<string>,
  /** Which card each unseen note starts with (shared/decks/lead-card.ts; a Set = the notes starting with meaning_to_hanzi). */
  leadCards?: LeadCardsArg,
  /** "Start new words by ear": a started word's listening card before its other new cards. */
  newWordsByEar = false,
  /** The random source of the ⚡ / new / review draws (tests inject a seeded one). */
  random: () => number = Math.random,
  /**
   * Fresh words (shared/decks/fresh-cards.ts `freshNotes`: note id → mark): a word he has just seen — bumped ⚡ or
   * added — waits until 8 other cards (or 5 min) have gone by; its NEW / REVIEW cards are picked only when nothing
   * else is left (oldest mark first). Jerome, Nov 2026: "I just looked at it, so I get it straight away."
   */
  freshNoteIds?: ReadonlyMap<string, number>,
): NextStudyItem | null {
  const { ready, waiting } = splitFreshCards(queue, freshNoteIds);
  const card = selectNextCard(ready, waiting, recentNoteIds, reviewedNoteIds, lastRatedCardId, bumpedCardIds, leadCards, newWordsByEar, random);
  if (card) return { card };
  return selectNextExtra(readerQueue, grammarLesson, lastRatedReaderId);
}

/**
 * The cards part of selectNextItem: `queue` = the cards that may come now, `waiting` = the fresh ones
 * (splitFreshCards), shown only when nothing else is left — before the card just rated comes round again.
 */
function selectNextCard(
  queue: LocalCard[],
  waiting: LocalCard[],
  recentNoteIds: string[],
  reviewedNoteIds: Set<string>,
  lastRatedCardId: string | undefined,
  bumpedCardIds: ReadonlySet<string> | undefined,
  leadCards: LeadCardsArg | undefined,
  newWordsByEar: boolean,
  random: () => number,
): LocalCard | null {
  // The fresh words' turn (nothing else left): the word marked first, its card chosen the usual way (lead card…).
  const fromWaiting = (): LocalCard | null => {
    if (waiting.length === 0) return null;
    const word = waiting.filter(c => c.note_id === waiting[0].note_id);
    return selectNextCard(word, [], [], reviewedNoteIds, lastRatedCardId, bumpedCardIds, leadCards, newWordsByEar, random) ?? waiting[0];
  };
  if (queue.length === 0) return fromWaiting();
  const now = Date.now();

  // Filter out recently studied notes (except learning cards)
  const availableCards = queue.filter(card => {
    if (card.queue === CardQueue.LEARNING || card.queue === CardQueue.RELEARNING) {
      return true;
    }
    return !recentNoteIds.includes(card.note_id);
  });

  const cardsToChooseFrom = availableCards.length > 0 ? availableCards : queue;

  // Priority 1: Learning cards due NOW
  const learningDue = cardsToChooseFrom.filter(c =>
    (c.queue === CardQueue.LEARNING || c.queue === CardQueue.RELEARNING) &&
    c.due_timestamp && c.due_timestamp <= now
  );

  if (learningDue.length > 0) {
    const card = pickWeightedLearningCard(learningDue, now);
    if (card) return card;
  }

  // Priority 2a: bumped cards ("⚡ Study it today"), in queue order, MIXED with the reviews:
  // at least half the picks while any remain (shared/decks/bumps.ts mixBumpedCard — Nov 2026,
  // a big pocket used to come strictly first and starve the day's reviews). The recent-notes
  // filter still spaces out a word's sibling cards, and a bumped card never jumps the queue
  // within BUMP_SIBLING_GAP cards of its sibling (pickBumpedCard).
  const bumped = mixBumpedCard(cardsToChooseFrom, bumpedCardIds, recentNoteIds, random);
  if (bumped) return bumped;

  // Priority 2b: Mix new and review cards proportionally — without the pocket's cards (their
  // share was drawn above), unless nothing else is left.
  const isBumped = (c: LocalCard) => !!bumpedCardIds?.has(c.id);
  let newCards = cardsToChooseFrom.filter(c => c.queue === CardQueue.NEW && !isBumped(c));
  let reviewCards = cardsToChooseFrom.filter(c => c.queue === CardQueue.REVIEW && !isBumped(c));
  if (newCards.length + reviewCards.length === 0) {
    newCards = cardsToChooseFrom.filter(c => c.queue === CardQueue.NEW);
    reviewCards = cardsToChooseFrom.filter(c => c.queue === CardQueue.REVIEW);
  }
  const totalMixable = newCards.length + reviewCards.length;

  if (totalMixable > 0) {
    const newProbability = newCards.length / totalMixable;
    const roll = random();

    if (roll < newProbability && newCards.length > 0) {
      const card = pickPrioritizedNewCard(newCards, reviewedNoteIds, leadCards, newWordsByEar);
      if (card) return card;
    }
    if (reviewCards.length > 0) {
      const card = pickRandom(reviewCards);
      if (card) return card;
    }
    if (newCards.length > 0) {
      const card = pickPrioritizedNewCard(newCards, reviewedNoteIds, leadCards, newWordsByEar);
      if (card) return card;
    }
  }

  // Priority 3: Learning cards on cooldown but due today — show immediately
  // User preference: drill all cards in one sitting, show same card right away if needed
  const studyCutoff = getStudyCutoff();
  const cooldownCards = cardsToChooseFrom.filter(c =>
    (c.queue === CardQueue.LEARNING || c.queue === CardQueue.RELEARNING) &&
    (!c.due_timestamp || c.due_timestamp <= studyCutoff.ts)
  );
  if (cooldownCards.length > 0) {
    cooldownCards.sort((a, b) => (a.due_timestamp || 0) - (b.due_timestamp || 0));
    // Prefer a different card from the one just rated, if alternatives exist — a fresh word
    // (fresh-cards.ts) before the card just rated comes round again.
    const other = cooldownCards.find(c => c.id !== lastRatedCardId);
    if (other) return other;
    return fromWaiting() ?? cooldownCards[0];
  }

  return fromWaiting();
}

/** Priority 4–5 of selectNextItem: once no card is left, graded readers, then today's grammar lesson. */
function selectNextExtra(
  readerQueue: LocalReader[],
  grammarLesson: LocalGrammarLesson | null,
  lastRatedReaderId: string | undefined,
): NextStudyItem | null {
  const now = Date.now();
  const studyCutoff = getStudyCutoff();
  // Priority 4: All cards done — graded readers close out the session.
  // Learning readers whose timer expired first, then new/review readers,
  // then learning readers still on cooldown but due today.
  const learningReadersDue = readerQueue.filter(r =>
    (r.queue === CardQueue.LEARNING || r.queue === CardQueue.RELEARNING) &&
    r.due_timestamp && r.due_timestamp <= now
  );
  if (learningReadersDue.length > 0) {
    const other = learningReadersDue.find(r => r.id !== lastRatedReaderId);
    return { reader: other ?? learningReadersDue[0] };
  }

  const freshReaders = readerQueue.filter(r =>
    r.queue === CardQueue.NEW || r.queue === CardQueue.REVIEW
  );
  if (freshReaders.length > 0) {
    const reader = pickRandom(freshReaders);
    if (reader) return { reader };
  }

  const cooldownReaders = readerQueue.filter(r =>
    (r.queue === CardQueue.LEARNING || r.queue === CardQueue.RELEARNING) &&
    (!r.due_timestamp || r.due_timestamp <= studyCutoff.ts)
  );
  if (cooldownReaders.length > 0) {
    cooldownReaders.sort((a, b) => (a.due_timestamp || 0) - (b.due_timestamp || 0));
    const other = cooldownReaders.find(r => r.id !== lastRatedReaderId);
    return { reader: other ?? cooldownReaders[0] };
  }

  // Priority 5: Cards and readers done — today's grammar lesson closes out
  // the session.
  if (grammarLesson) {
    return { grammar: grammarLesson };
  }

  return null;
}

/**
 * Fresh words at a queue load (shared/decks/fresh-cards.ts), from what is stored so it survives a restart: the
 * learner's own bumps (not the tutor's: he hasn't seen those words) and the notes created of the queue's unstarted
 * NEW cards, both within FRESH_MAX_WAIT_MS, and the ratings of that window (review events → their card's note).
 */
async function loadFreshInputs(
  dueCards: LocalCard[],
  reviewedNoteIds: ReadonlySet<string>,
  bumps: ReadonlyArray<{ note_id: string; created_at: string; bumped_by_name: string | null; pending?: string | null }>,
): Promise<{ marks: Map<string, number>; reviews: Array<FreshReview & { id: string }> }> {
  const now = Date.now();
  const marks = new Map<string, number>();
  const mark = (noteId: string, ms: number) => {
    if (!Number.isFinite(ms) || now - ms >= FRESH_MAX_WAIT_MS) return;
    if (ms > (marks.get(noteId) ?? -Infinity)) marks.set(noteId, ms);
  };
  for (const b of bumps) if (!b.bumped_by_name && b.pending !== 'clear') mark(b.note_id, bumpTimeMs(b.created_at));
  const unstarted = [...new Set(dueCards.filter((c) => c.queue === CardQueue.NEW && !reviewedNoteIds.has(c.note_id)).map((c) => c.note_id))];
  if (unstarted.length > 0) {
    for (const n of await db.notes.bulkGet(unstarted)) if (n?.created_at) mark(n.id, bumpTimeMs(n.created_at));
  }
  const reviews: Array<FreshReview & { id: string }> = [];
  try {
    // reviewed_at is ISO here; a server-format row ('YYYY-MM-DD HH:MM:SS') sorts below an ISO time of its own day,
    // so the index is read from a day earlier and the window applied after parsing.
    const from = new Date(now - FRESH_MAX_WAIT_MS - 86_400_000).toISOString();
    const events = (await db.reviewEvents.where('reviewed_at').aboveOrEqual(from).toArray())
      .filter((e) => (e as { _synced?: number })._synced !== -1)
      .map((e) => ({ id: e.id, card_id: e.card_id, at_ms: bumpTimeMs(e.reviewed_at) }))
      .filter((e) => Number.isFinite(e.at_ms) && now - e.at_ms < FRESH_MAX_WAIT_MS);
    if (events.length > 0) {
      const cards = await db.cards.bulkGet([...new Set(events.map((e) => e.card_id))]);
      const noteOf = new Map(cards.filter((c): c is LocalCard => !!c).map((c) => [c.id, c.note_id]));
      for (const e of events) {
        const note_id = noteOf.get(e.card_id);
        if (note_id) reviews.push({ id: e.id, note_id, at_ms: e.at_ms });
      }
    }
  } catch (err) {
    console.warn('[useStudySession] reading the recent reviews for fresh words failed:', err);
  }
  return { marks, reviews };
}

/** What a rating led to (`rateCard`). */
export interface RateOutcome {
  /** Something comes next (a card, the story, a lesson); false = today's queue ran dry with this rating. */
  more: boolean;
  /** The rating with the card's derived due after it — the 🎯 mini goal's "finished for the day" (shared/study/miniGoal.ts). */
  rating: MiniGoalRating;
}

export interface SessionStats {
  totalReviews: number;
  correctCount: number;
  againCount: number;
  cardsRatedAgainMultiple: Set<string>;
  timeStarted: number;
}

interface UseStudySessionOptions {
  deckId?: string;
  bonusNewCards?: number;
  enabled?: boolean;
  /** false = the day's graded reader is not part of the session (the app's own study page: it is a step of Today's plan, docs/DAILY_PLAN.md). */
  readers?: boolean;
}

// Combined state for the current study item to ensure atomic updates.
// Exactly one of card (with note/deck) or reader is set at a time.
interface CurrentItemState {
  card: LocalCard | null;
  note: Note | null;
  deck: Deck | null;
  reader?: LocalReader | null;
  grammar?: LocalGrammarLesson | null;
}

// Snapshot taken just before a rating is applied so the last review can be
// undone: restores the in-memory session state and the card's IndexedDB row.
interface UndoSnapshot {
  eventId: string;
  card: LocalCard; // full card row BEFORE the review
  note: Note;
  deck: Deck | null;
  queue: LocalCard[]; // in-memory queue BEFORE the review
  recentNoteIds: string[];
  sessionStats: SessionStats;
  noteWasReviewed: boolean; // reviewedNoteIds membership before the review
  prevAgainCount: number; // againCountByNote value before the review
  /** A listening card's sentences as this showing offered them: ↺ brings them back in the same order (only ↺; every other showing picks afresh). */
  listenShown?: string[];
  /** The hook mount that took it: a snapshot kept from an earlier visit to Study restores into today's rebuilt queue. */
  mountId: string;
}

export function useStudySession(options: UseStudySessionOptions = {}) {
  const { deckId, bonusNewCards = 0, enabled = true, readers = true } = options;

  // Local queue state
  const [queue, setQueue] = useState<LocalCard[]>([]);
  // Due graded readers, interleaved with cards. Readers aren't deck-scoped,
  // so they only join "All Decks" sessions (no deckId filter).
  const [readerQueue, setReaderQueue] = useState<LocalReader[]>([]);
  // Monotonic counter — incremented every time a new card is shown (even same ID)
  const [cardVersion, setCardVersion] = useState(0);
  const [currentCardState, setCurrentCardState] = useState<CurrentItemState>({
    card: null,
    note: null,
    deck: null,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [recentNoteIds, setRecentNoteIds] = useState<string[]>([]);
  const [hasMoreNewCards, setHasMoreNewCards] = useState(false);
  // True while today's graded reader is being generated in the background —
  // shown as a placeholder count until it lands at the end of the session.
  const [dailyReaderPending, setDailyReaderPending] = useState(false);
  // Today's grammar lesson (offline, precomputed); null once completed today
  const [grammarLesson, setGrammarLesson] = useState<LocalGrammarLesson | null>(null);
  // True while the server is still generating today's lesson exercises —
  // shown as a placeholder count and polled until the lesson lands.
  const [grammarPending, setGrammarPending] = useState(false);

  // Session stats tracking
  const [sessionStats, setSessionStats] = useState<SessionStats>({
    totalReviews: 0,
    correctCount: 0,
    againCount: 0,
    cardsRatedAgainMultiple: new Set(),
    timeStarted: Date.now(),
  });
  const againCountByNoteRef = useRef<Map<string, number>>(new Map());

  // Track if we've initialized
  const initializedRef = useRef(false);
  const deckIdRef = useRef(deckId);
  const bonusNewCardsRef = useRef(bonusNewCards);

  // Track pending background DB writes so we can await them before fallback queries
  const pendingWritesRef = useRef<Promise<void>[]>([]);

  // Note IDs with at least one reviewed card — used to prioritize unreviewed notes in new card selection
  const reviewedNoteIdsRef = useRef<Set<string>>(new Set());

  // "⚡ Study it today" pocket cards still to show this session (shown first; a card
  // leaves once rated). From the queue load (shared/decks/bumps.ts).
  const bumpedCardIdsRef = useRef<Set<string>>(new Set());
  // Which card each unseen note starts with when not hanzi_to_meaning ("by ear" / known characters,
  // shared/decks/lead-card.ts), and whether started words' listening cards come first.
  const leadCardsRef = useRef<LeadCardsArg>(new Map());
  const newWordsByEarRef = useRef(false);
  const [bumpedCardIds, setBumpedCardIds] = useState<ReadonlySet<string>>(new Set());
  // Bumps handled so far: note id → the bump time already taken into account (every bump in the pocket when
  // the queue loaded, then each one handled by takeSessionBumps).
  const seenBumpsRef = useRef<Map<string, number>>(new Map());
  // Fresh words (shared/decks/fresh-cards.ts): when each note was last bumped by the learner / created, and the
  // ratings of the last few minutes (from the review events at load, then each rating) — a word he has just
  // seen waits until 8 other cards (or 5 min) have gone by. `freshShownRef` = notes whose wait was reported.
  const freshMarksRef = useRef<Map<string, number>>(new Map());
  const freshReviewsRef = useRef<Array<FreshReview & { id: string }>>([]);
  const freshShownRef = useRef<Set<string>>(new Set());
  const markFresh = useCallback((noteId: string, sinceMs: number) => {
    if (!Number.isFinite(sinceMs) || Date.now() - sinceMs >= FRESH_MAX_WAIT_MS) return;
    if (sinceMs > (freshMarksRef.current.get(noteId) ?? -Infinity)) {
      freshMarksRef.current.set(noteId, sinceMs);
      freshShownRef.current.delete(noteId);
    }
  }, []);
  /** The fresh notes right now, and with Context mode on the new words still waiting for their conversation (selectNextItem's `freshNoteIds`). */
  const freshNow = useCallback(() => {
    const marks: FreshMark[] = [...freshMarksRef.current].map(([note_id, since_ms]) => ({ note_id, since_ms }));
    return new Map([...scenesWaiting(), ...freshNotes(marks, freshReviewsRef.current, Date.now())]);
  }, []);

  // Single-level undo (like Anki): snapshot of the state before the last rating. Kept for
  // the day across visits to Study (services/studyResume.ts) — leaving doesn't end anything.
  const scope = studyScope(deckId);
  const mountIdRef = useRef(crypto.randomUUID());
  const undoSnapshotRef = useRef<UndoSnapshot | null>(loadUndoSnapshot<UndoSnapshot>(scope));
  const [canUndo, setCanUndoState] = useState(() => undoSnapshotRef.current != null);
  const setCanUndo = useCallback((v: boolean) => {
    setCanUndoState(v);
    saveUndoSnapshot(scope, v ? undoSnapshotRef.current : null);
  }, [scope]);

  // Resume (shared/study/resume.ts): the card that was on screen when Study was left is
  // shown first again — revealed, with its answer — while it is still due today. Checked
  // once per queue load; `resume` is handed to that card's first render only.
  const resumeTriedRef = useRef(false);
  // The card to resume, decided once: the first-item effect can fire twice while the first
  // pick is still loading its note, and both picks must land on this card.
  const resumeTargetRef = useRef<{ point: StudyResumePoint; cardId: string } | null>(null);
  const [resume, setResume] = useState<StudyResumePoint | null>(null);

  // Re-entrancy guard for the async reader rating flow
  const ratingReaderRef = useRef(false);

  // Load initial queue
  const loadQueue = useCallback(async () => {
    if (!enabled) return;
    setIsLoading(true);
    try {
      const load = () => Promise.all([
        // One pass over the cards table for due cards, counts and reviewed notes.
        getStudyQueue(deckId, bonusNewCards),
        deckId || !readers ? Promise.resolve([]) : getDueReaders(),
        deckId || !GRAMMAR_LESSONS_ENABLED ? Promise.resolve(null) : getTodaysGrammarLesson(),
        // The pocket as the queue saw it: bumps made from now on are "during the session" (bump-next.ts).
        db.studyBumps.toArray(),
      ]);
      // A failed load used to fall through to an empty queue — "All Done" while
      // Home counted cards. Try once more before giving up.
      const [{ dueCards, counts, reviewedNoteIds: reviewedIds, bumpedCardIds: bumpedIds, leadCards, newWordsByEar, seenCharacters, noteWords }, dueReaders, todaysGrammar, bumpsAtLoad] = await load().catch(err => {
        console.warn('[useStudySession] Queue load failed, retrying once:', err);
        return new Promise<Awaited<ReturnType<typeof load>>>((resolve, reject) => setTimeout(() => load().then(resolve, reject), 300));
      });
      setQueue(dueCards);
      setReaderQueue(dueReaders);
      setGrammarLesson(todaysGrammar);
      setHasMoreNewCards(counts.hasMoreNew);
      reviewedNoteIdsRef.current = reviewedIds;
      bumpedCardIdsRef.current = new Set(bumpedIds);
      setBumpedCardIds(new Set(bumpedIds));
      seenBumpsRef.current = new Map(bumpsAtLoad.map((b) => [b.note_id, bumpTimeMs(b.created_at)]));
      const freshAtLoad = await loadFreshInputs(dueCards, reviewedIds, bumpsAtLoad);
      freshMarksRef.current = freshAtLoad.marks;
      freshReviewsRef.current = freshAtLoad.reviews;
      freshShownRef.current = new Set();
      await askForScenes(dueCards);
      leadCardsRef.current = leadCards ?? new Map();
      newWordsByEarRef.current = !!newWordsByEar;
      // The new-character shimmer reads the same seen set (services/newCharacters.ts).
      if (seenCharacters) primeSeenCharacters(seenCharacters);
      // …and "A word you haven't studied" the words of every note (services/noteWords.ts).
      if (noteWords) primeNoteWords(noteWords);
      initializedRef.current = true;

      // Make sure today has a graded reader (all-decks sessions only). Runs
      // in the background; if one starts generating, a placeholder count is
      // shown and polling picks it up when it's ready.
      if (!deckId) {
        // Actively refresh the grammar lesson cache too — the background
        // sync may not have run yet (fresh app load), and the first upcoming
        // call is also what kicks off server-side exercise generation.
        if (navigator.onLine) {
          if (GRAMMAR_LESSONS_ENABLED) {
            syncGrammarLessons()
              .then(async () => {
                const lesson = await getTodaysGrammarLesson();
                if (lesson) {
                  setGrammarLesson(lesson);
                  setGrammarPending(false);
                } else {
                  setGrammarPending(await grammarGenerationPending());
                }
              })
              .catch(err => console.error('[useStudySession] Grammar lesson refresh failed:', err));
          }
        }

        ensureDailyReader()
          .then(async pending => {
            // Written for later: Today's plan offers it.
            if (!readers) return;
            setDailyReaderPending(pending);
            if (!pending) {
              // ensureDailyReader may have synced a ready-but-not-local
              // reader — refresh the queue so it joins this session.
              const fresh = await getDueReaders();
              setReaderQueue(fresh);
            }
          })
          .catch(err => console.error('[useStudySession] ensureDailyReader failed:', err));
      }
    } catch (error) {
      console.error('[useStudySession] Failed to load queue:', error);
    } finally {
      setIsLoading(false);
    }
  }, [deckId, bonusNewCards, enabled, readers]);

  // Initialize on mount or when deckId/bonusNewCards changes
  useEffect(() => {
    if (!enabled) return;

    // Reload if deckId or bonusNewCards changed
    if (initializedRef.current &&
        (deckIdRef.current !== deckId || bonusNewCardsRef.current !== bonusNewCards)) {
      console.log('[useStudySession] Options changed, reloading queue');
      initializedRef.current = false;
    }

    deckIdRef.current = deckId;
    bonusNewCardsRef.current = bonusNewCards;

    if (!initializedRef.current) {
      loadQueue();
    }
  }, [deckId, bonusNewCards, enabled, loadQueue]);

  // Find a learning/relearning card in IndexedDB that's due today. Used when
  // the in-memory queue runs dry — learning cards on cooldown are shown
  // immediately rather than making the user wait out the timer.
  const findDelayedLearningCard = useCallback(async (excludeNoteId?: string): Promise<LocalCard | null> => {
    const collection = deckId
      ? db.cards.where('deck_id').equals(deckId)
      : db.cards.toCollection();
    // Suspended / snoozed cards stay out (shared/decks/holds.ts).
    const held = await loadHeldCardIds();
    const delayed = await collection
      .filter(c =>
        (c.queue === CardQueue.LEARNING || c.queue === CardQueue.RELEARNING) &&
        (!excludeNoteId || c.note_id !== excludeNoteId) &&
        !held.has(c.id)
      )
      .toArray();
    if (delayed.length === 0) return null;

    const studyCutoff = getStudyCutoff();
    const dueToday = delayed.filter(c => !c.due_timestamp || c.due_timestamp <= studyCutoff.ts);
    if (dueToday.length === 0) return null;

    dueToday.sort((a, b) => (a.due_timestamp || 0) - (b.due_timestamp || 0));
    return dueToday[0];
  }, [deckId]);

  // Optional state updates applied atomically with a card/reader transition
  interface QueueUpdates {
    queue?: LocalCard[];
    recentNoteIds?: string[];
    readerQueue?: LocalReader[];
  }

  const applyQueueUpdates = useCallback((updates?: QueueUpdates) => {
    if (updates?.queue) setQueue(updates.queue);
    if (updates?.recentNoteIds) setRecentNoteIds(updates.recentNoteIds);
    if (updates?.readerQueue) setReaderQueue(updates.readerQueue);
  }, []);

  // Load a card's note+deck and show it. Returns false if the note is missing
  // (orphaned card) — the caller should fall back to something else.
  const presentCard = useCallback(async (card: LocalCard, updates?: QueueUpdates): Promise<boolean> => {
    const [note, deck] = await Promise.all([
      db.notes.get(card.note_id),
      db.decks.get(card.deck_id),
    ]);
    if (!note) return false;

    // A word that was fresh (fresh-cards.ts) shown for the first time since: how long it waited, and why it came.
    const mark = freshMarksRef.current.get(card.note_id);
    if (mark !== undefined && !freshShownRef.current.has(card.note_id)) {
      freshShownRef.current.add(card.note_id);
      const status = freshStatus({ note_id: card.note_id, since_ms: mark }, freshReviewsRef.current, Date.now());
      track('study.fresh_card_shown', { waited: status.waited, why: status.why ?? 'nothing_else', card_type: card.card_type });
    }

    applyQueueUpdates(updates);
    setCardVersion(v => v + 1);
    setCurrentCardState({ card, note, deck: deck || null });
    return true;
  }, [applyQueueUpdates]);

  const presentReader = useCallback((reader: LocalReader, updates?: QueueUpdates) => {
    applyQueueUpdates(updates);
    setCardVersion(v => v + 1);
    setCurrentCardState({ card: null, note: null, deck: null, reader });
  }, [applyQueueUpdates]);

  const presentGrammar = useCallback((grammar: LocalGrammarLesson, updates?: QueueUpdates) => {
    applyQueueUpdates(updates);
    setCardVersion(v => v + 1);
    setCurrentCardState({ card: null, note: null, deck: null, grammar });
  }, [applyQueueUpdates]);

  const presentNothing = useCallback((updates?: QueueUpdates) => {
    applyQueueUpdates(updates);
    setCurrentCardState({ card: null, note: null, deck: null });
  }, [applyQueueUpdates]);

  // Show whatever selectNextItem picked. Returns false only when a card's
  // note is missing (orphaned card) — the caller falls back to something else.
  const presentSelection = useCallback(async (selection: NextStudyItem, updates?: QueueUpdates): Promise<boolean> => {
    if ('reader' in selection) {
      presentReader(selection.reader, updates);
      return true;
    }
    if ('grammar' in selection) {
      presentGrammar(selection.grammar, updates);
      return true;
    }
    return presentCard(selection.card, updates);
  }, [presentReader, presentGrammar, presentCard]);

  // Track a pending background DB write so fallback queries can await it
  const trackWrite = useCallback((write: Promise<unknown>) => {
    const tracked: Promise<void> = write
      .then(() => undefined, () => undefined)
      .then(() => {
        pendingWritesRef.current = pendingWritesRef.current.filter(p => p !== tracked);
      });
    pendingWritesRef.current.push(tracked);
  }, []);

  /** Resolves once every review written so far is in IndexedDB (today's counts read them). */
  const flushWrites = useCallback(() => Promise.all(pendingWritesRef.current).then(() => undefined), []);

  // Persist a review event (+ optional recording) and kick off a background
  // sync. Shared by every card-rating path. The recording shares the event
  // id — recording upload looks its event up by id.
  const persistReviewEvent = useCallback(async (
    reviewId: string,
    cardId: string,
    rating: Rating,
    reviewedAt: string,
    timeSpentMs?: number,
    userAnswer?: string,
    recordingBlob?: Blob,
  ): Promise<void> => {
    await createLocalReviewEvent({
      id: reviewId,
      card_id: cardId,
      rating,
      time_spent_ms: timeSpentMs || null,
      user_answer: userAnswer || null,
      reviewed_at: reviewedAt,
      _synced: 0,
    });
    if (recordingBlob) {
      await storePendingRecording({
        id: reviewId,
        blob: recordingBlob,
        uploaded: false,
        created_at: reviewedAt,
      });
    }
    if (navigator.onLine) {
      syncService.syncEvents().catch(console.error);
    }
  }, []);

  // A NEW card being introduced counts against the primary (blue) quota, or
  // the secondary (purple) quota if its note already has a reviewed card.

  // Review history per card for this session: loaded from IndexedDB the first
  // time a card is rated, then extended in memory, so a card re-rated before
  // its previous event reached IndexedDB still replays its full history.
  const sessionEventsRef = useRef(new Map<string, ReviewEvent[]>());
  const replayWithRating = useCallback(async (cardId: string, event: ReviewEvent): Promise<ComputedCardState> => {
    let history = sessionEventsRef.current.get(cardId);
    if (!history) {
      // Reviews + "Forget this card" resets (a forget = back to NEW).
      history = await getCardReplayEvents(cardId);
    }
    const next = [...history.filter(e => e.id !== event.id), event];
    sessionEventsRef.current.set(cardId, next);
    return computeCardState(next, DEFAULT_DECK_SETTINGS);
  }, []);

  // Select the next item from the queues (async version for fallback cases)
  const selectNextCard = useCallback(async () => {
    if (!resumeTriedRef.current) {
      resumeTriedRef.current = true;
      const point = loadResumePoint();
      const id = resumeCardId(point, getLocalDateString(), scope, queue.map(c => c.id));
      if (point && id) resumeTargetRef.current = { point, cardId: id };
    }
    const target = resumeTargetRef.current;
    const resumeCard = target ? queue.find(c => c.id === target.cardId) : undefined;
    if (target && resumeCard) {
      // After a reload a read card's take is only in IndexedDB: back into memory before the card mounts.
      if (resumeCard.card_type === READ_CARD_TYPE) await hydrateResumeTake(resumeCard.id);
      setResume(target.point); // before the card renders: it reads the point on mount
      if (await presentCard(resumeCard)) return;
      resumeTargetRef.current = null;
      setResume(null);
    }
    const selection = selectNextItem(queue, readerQueue, grammarLesson, recentNoteIds, reviewedNoteIdsRef.current, undefined, undefined, bumpedCardIdsRef.current, leadCardsRef.current, newWordsByEarRef.current, undefined, freshNow());

    if (selection && await presentSelection(selection)) return;

    // Queues empty — check for delayed learning cards in IndexedDB
    const delayed = await findDelayedLearningCard();
    if (delayed && await presentCard(delayed)) return;

    console.log('[useStudySession] No cards available');
    presentNothing();
  }, [queue, readerQueue, grammarLesson, recentNoteIds, presentCard, presentSelection, presentNothing, findDelayedLearningCard, scope]);

  // Select first item when queue loads
  useEffect(() => {
    const nothingShown = !currentCardState.card && !currentCardState.reader && !currentCardState.grammar;
    if (!isLoading && (queue.length > 0 || readerQueue.length > 0 || grammarLesson) && nothingShown) {
      selectNextCard();
    }
  }, [isLoading, queue.length, readerQueue.length, grammarLesson, currentCardState.card, currentCardState.reader, currentCardState.grammar, selectNextCard]);

  // While today's grammar exercises are generating server-side, poll until
  // they land, then slot the lesson in at the end of the session.
  useEffect(() => {
    if (!GRAMMAR_LESSONS_ENABLED || !grammarPending || !enabled) return;

    const POLL_MS = 30_000;
    const interval = setInterval(async () => {
      if (!navigator.onLine) return;
      try {
        await syncGrammarLessons();
        const lesson = await getTodaysGrammarLesson();
        if (lesson) {
          setGrammarLesson(lesson);
          setGrammarPending(false);
          prefetchGrammarMedia().catch(() => {});
        } else if (!(await grammarGenerationPending())) {
          setGrammarPending(false);
        }
      } catch (err) {
        console.error('[useStudySession] Grammar lesson poll failed:', err);
      }
    }, POLL_MS);
    return () => clearInterval(interval);
  }, [grammarPending, enabled]);

  // While today's reader is generating, poll sync until it lands, then slot
  // it into the session (it shows up at the end, after the cards).
  useEffect(() => {
    if (!dailyReaderPending || !enabled) return;

    const POLL_MS = 20_000;
    const interval = setInterval(async () => {
      if (!navigator.onLine) return;
      try {
        await syncReadersFromServer();
        const fresh = await getDueReaders();
        if (fresh.some(r => r.queue === CardQueue.NEW)) {
          setReaderQueue(fresh);
          setDailyReaderPending(false);
          prefetchReaderMedia().catch(() => {});
        }
      } catch (err) {
        console.error('[useStudySession] Daily reader poll failed:', err);
      }
    }, POLL_MS);
    return () => clearInterval(interval);
  }, [dailyReaderPending, enabled]);

  // Submit review mutation
  const reviewMutation = useMutation({
    mutationFn: async ({
      reviewId,
      cardId,
      rating,
      timeSpentMs,
      userAnswer,
      sessionId: _sessionId,
      recordingBlob,
      reviewedAt,
    }: {
      reviewId: string;
      cardId: string;
      rating: Rating;
      reviewedAt: string;
      timeSpentMs?: number;
      userAnswer?: string;
      sessionId?: string;
      recordingBlob?: Blob;
    }) => {
      const card = await db.cards.get(cardId);
      if (!card) throw new Error('Card not found');

      // Event-sourced (CLAUDE.md): store the event, then the card's state is the
      // replay of its whole history — never an incremental update of the stored
      // row, which drifted from the replay by whole days (27 Sep debug report).
      await persistReviewEvent(reviewId, cardId, rating, reviewedAt, timeSpentMs, userAnswer, recordingBlob);
      const result = await recomputeCardFromEvents(cardId);

      return {
        cardId,
        newQueue: result?.queue ?? card.queue,
        newDueTimestamp: result?.due_timestamp ?? null,
        interval: result?.interval ?? card.interval,
      };
    },
  });

  // Rate the current card and transition to next
  const rateCard = useCallback(async (rating: Rating, timeSpentMs: number, userAnswer?: string, recordingBlob?: Blob): Promise<RateOutcome | null> => {
    // Resolves `more` = true when something comes next (a card, the story, a lesson), false when today's queue ran dry
    // with this rating (the session-end celebration's moment — the 🎯 mini goal stays quiet), and the rating with the
    // card's derived due after it (the mini goal's "finished for the day"); null when nothing was rated.
    const currentCard = currentCardState.card;
    const currentNote = currentCardState.note;
    const currentDeck = currentCardState.deck;

    if (!currentCard || !currentNote) return null;

    const cardId = currentCard.id;
    const noteId = currentCard.note_id;
    const reviewId = crypto.randomUUID();

    console.log('[useStudySession] Rating card', { cardId, rating });

    // Failing a card is a strong signal you want more of this word. Start its
    // sentence set now (if it hasn't got one) so it's ready when the card
    // comes back — Again reschedules it about a minute out. Fire-and-forget:
    // this must not hold up the transition to the next card.
    if (rating === 0) {
      void ensureSentenceSetForNote(noteId);
    }

    // The card is answered: nothing to resume on it any more.
    const shown = loadResumePoint();
    const listenShown = shown?.card_id === cardId ? shown.listen_shown : undefined;
    clearResumePoint(cardId);
    resumeTargetRef.current = null;
    setResume(null);

    // Snapshot everything the review is about to change, so Undo can restore it
    undoSnapshotRef.current = {
      mountId: mountIdRef.current,
      eventId: reviewId,
      card: { ...currentCard },
      note: currentNote,
      deck: currentDeck,
      queue,
      recentNoteIds,
      sessionStats,
      noteWasReviewed: reviewedNoteIdsRef.current.has(noteId),
      prevAgainCount: againCountByNoteRef.current.get(noteId) || 0,
      listenShown,
    };
    setCanUndo(true);

    // Update session stats
    setSessionStats(prev => {
      const isCorrect = rating === 2 || rating === 3; // Good or Easy
      const isAgain = rating === 0;

      // Track again counts per note for leech detection
      const newAgainMultiple = new Set(prev.cardsRatedAgainMultiple);
      if (isAgain) {
        const count = (againCountByNoteRef.current.get(noteId) || 0) + 1;
        againCountByNoteRef.current.set(noteId, count);
        if (count >= 2) {
          newAgainMultiple.add(noteId);
        }
      }

      return {
        ...prev,
        totalReviews: prev.totalReviews + 1,
        correctCount: prev.correctCount + (isCorrect ? 1 : 0),
        againCount: prev.againCount + (isAgain ? 1 : 0),
        cardsRatedAgainMultiple: newAgainMultiple,
      };
    });

    // The card's next state = replay of its review history plus this rating
    // (the same computeCardState every device and the server use).
    const reviewedAt = new Date().toISOString();
    const result = await replayWithRating(cardId, { id: reviewId, card_id: cardId, rating, reviewed_at: reviewedAt });
    const rated: MiniGoalRating = { id: reviewId, card_id: cardId, reviewed_at_ms: Date.parse(reviewedAt), due_ms: result.due_timestamp };

    // Build the new queue. "Don't show a word's other card types on the same day" (holds.ts):
    // the word's NEW / REVIEW siblings wait until tomorrow — not for a ⚡ bumped word.
    const wasBumped = bumpedCardIdsRef.current.has(cardId) || queue.some(c => c.note_id === noteId && bumpedCardIdsRef.current.has(c.id));
    const burySiblings = readBurySiblings() && !wasBumped;
    const newQueue = queue.filter(c =>
      c.id !== cardId &&
      !(burySiblings && c.note_id === noteId && (c.queue === CardQueue.NEW || c.queue === CardQueue.REVIEW))
    );

    // If card is still in learning, add it back with updated state
    if (result.queue === CardQueue.LEARNING || result.queue === CardQueue.RELEARNING) {
      const updatedCard: LocalCard = {
        ...currentCard,
        queue: result.queue,
        learning_step: result.learning_step,
        ease_factor: result.ease_factor,
        interval: result.interval,
        repetitions: result.repetitions,
        due_timestamp: result.due_timestamp,
        stability: result.stability,
        difficulty: result.difficulty,
        lapses: result.lapses,
        next_review_at: result.next_review_at,
        last_reviewed_at: reviewedAt,
      };
      newQueue.push(updatedCard);
    }

    // Update recent notes for variety filtering
    const newRecentNoteIds = [...recentNoteIds.slice(-4), noteId];

    // The rated card is no longer NEW, so its note is now "in circulation" —
    // its remaining NEW siblings count as secondary cards from here on.
    reviewedNoteIdsRef.current.add(noteId);

    // Fresh words count the cards rated since they were seen (fresh-cards.ts).
    freshReviewsRef.current = pruneFreshReviews([...freshReviewsRef.current, { id: reviewId, note_id: noteId, at_ms: Date.parse(reviewedAt) }], Date.now());
    // A bumped card is done with once rated (shared/decks/bumps.ts).
    if (bumpedCardIdsRef.current.delete(cardId)) {
      setBumpedCardIds(new Set(bumpedCardIdsRef.current));
      track('study.bump_studied', { card_type: currentCard.card_type, queue: currentCard.queue });
    }

    const updates = { queue: newQueue, recentNoteIds: newRecentNoteIds };

    // Select the next item synchronously from the new queues
    const selection = selectNextItem(newQueue, readerQueue, grammarLesson, newRecentNoteIds, reviewedNoteIdsRef.current, cardId, undefined, bumpedCardIdsRef.current, leadCardsRef.current, newWordsByEarRef.current, undefined, freshNow());

    let presented = false;
    if (selection) {
      presented = await presentSelection(selection, updates);
    }

    if (presented) {
      // Submit review in background (don't await), tracked so a later rating
      // that needs to query IndexedDB can await it first.
      trackWrite(reviewMutation.mutateAsync({
        reviewId,
        cardId,
        rating,
        timeSpentMs,
        userAnswer,
        recordingBlob,
        reviewedAt,
      }));
      return { more: true, rating: rated };
    }

    // Nothing in the queues — fall back to delayed learning cards in
    // IndexedDB. First await pending background writes so the query sees all
    // state, then write this card's new state inline (reviewMutation isn't
    // used on this path), otherwise the query would find this card still in
    // its old LEARNING state.
    if (pendingWritesRef.current.length > 0) {
      console.log('[useStudySession] Awaiting', pendingWritesRef.current.length, 'pending DB writes before fallback query');
      await Promise.all(pendingWritesRef.current);
      pendingWritesRef.current = [];
    }

    await db.cards.update(cardId, {
      queue: result.queue,
      learning_step: result.learning_step,
      ease_factor: result.ease_factor,
      interval: result.interval,
      repetitions: result.repetitions,
      next_review_at: result.next_review_at,
      due_timestamp: result.due_timestamp,
      stability: result.stability,
      difficulty: result.difficulty,
      lapses: result.lapses,
      last_reviewed_at: reviewedAt,
      updated_at: reviewedAt,
    });

    // Show a delayed learning card immediately — even if it's the same card
    // just rated (user preference: drill all cards in one sitting without
    // waiting for cooldowns)
    const delayed = await findDelayedLearningCard();
    if (delayed && await presentCard(delayed, updates)) {
      trackWrite(persistReviewEvent(reviewId, cardId, rating, reviewedAt, timeSpentMs, userAnswer, recordingBlob));
      return { more: true, rating: rated };
    }

    // No delayed learning cards - session is truly done
    console.log('[useStudySession] No cards available - session complete');
    presentNothing(updates);
    trackWrite(persistReviewEvent(reviewId, cardId, rating, reviewedAt, timeSpentMs, userAnswer, recordingBlob));
    return { more: false, rating: rated };
  }, [currentCardState, queue, readerQueue, grammarLesson, recentNoteIds, sessionStats, reviewMutation, presentCard, presentSelection, presentNothing, trackWrite, persistReviewEvent, findDelayedLearningCard]);

  // Finish the current reader (Finish, or listened to the end) and move on. A
  // story is read once and never comes back (shared/study/daily-reader.ts);
  // finishes aren't undoable, so one drops any pending card undo snapshot.
  const finishReader = useCallback(async (timeSpentMs: number) => {
    const reader = currentCardState.reader;
    if (!reader) return;
    // Guard against double-taps while the async review write is in flight
    if (ratingReaderRef.current) return;
    ratingReaderRef.current = true;

    undoSnapshotRef.current = null;
    setCanUndo(false);

    setSessionStats(prev => ({
      ...prev,
      totalReviews: prev.totalReviews + 1,
      correctCount: prev.correctCount + 1,
    }));

    try {
      // Read once: the story never comes back (shared/study/daily-reader.ts).
      await recordReaderFinish(reader.id, timeSpentMs);

      // Reading a story in-session counts as the day's reader activity
      // (streaks) — best effort, offline reviews just skip it.
      if (navigator.onLine) {
        markDailyActivity('reader', reader.id).catch(() => {});
      }

      const newReaderQueue = readerQueue.filter(r => r.id !== reader.id);

      if (navigator.onLine) {
        syncService.syncEvents().catch(console.error);
      }

      const updates = { readerQueue: newReaderQueue };
      const selection = selectNextItem(queue, newReaderQueue, grammarLesson, recentNoteIds, reviewedNoteIdsRef.current, undefined, reader.id, bumpedCardIdsRef.current, leadCardsRef.current, newWordsByEarRef.current, undefined, freshNow());
      if (selection && await presentSelection(selection, updates)) return;

      const delayed = await findDelayedLearningCard();
      if (delayed && await presentCard(delayed, updates)) return;

      presentNothing(updates);
    } finally {
      ratingReaderRef.current = false;
    }
  }, [currentCardState, queue, readerQueue, grammarLesson, recentNoteIds, presentCard, presentSelection, presentNothing, findDelayedLearningCard]);

  // Complete the current grammar lesson: record the completion event
  // (synced up in the background) and advance — this is the session's last
  // item, so the next selection is usually the All Done screen.
  const completeGrammar = useCallback(async (correct: number, total: number) => {
    const grammar = currentCardState.grammar;
    if (!grammar) return;

    try {
      await completeGrammarLesson(grammar.grammar_point_id, correct, total);
    } catch (err) {
      console.error('[useStudySession] Failed to record grammar completion:', err);
    }
    setGrammarLesson(null);

    if (navigator.onLine) {
      syncService.syncEvents().catch(console.error);
    }

    const selection = selectNextItem(queue, readerQueue, null, recentNoteIds, reviewedNoteIdsRef.current, undefined, undefined, bumpedCardIdsRef.current, leadCardsRef.current, newWordsByEarRef.current, undefined, freshNow());
    if (selection && await presentSelection(selection)) return;

    const delayed = await findDelayedLearningCard();
    if (delayed && await presentCard(delayed)) return;

    presentNothing();
  }, [currentCardState, queue, readerQueue, recentNoteIds, presentCard, presentSelection, presentNothing, findDelayedLearningCard]);

  // Undo the last rating (single-level, like Anki). Deletes the review event
  // locally and queues its deletion on the server, restores the card's
  // previous scheduling state, and brings the card back as the current card.
  // Resolves the undone review's id (the 🎯 mini goal takes it back off), null when there was nothing to undo.
  const undoLastReview = useCallback(async (): Promise<string | null> => {
    const snap = undoSnapshotRef.current;
    if (!snap) return null;
    undoSnapshotRef.current = null;
    setCanUndo(false);

    console.log('[useStudySession] Undoing last review', { cardId: snap.card.id, eventId: snap.eventId });

    // Wait for the review's background writes to land before reverting them
    if (pendingWritesRef.current.length > 0) {
      await Promise.all(pendingWritesRef.current);
      pendingWritesRef.current = [];
    }

    const cardId = snap.card.id;
    const noteId = snap.card.note_id;

    // Remove the event and any recording tied to it, then restore the card
    // row. A checkpoint may have been written at this review — drop it (it's
    // a pure cache, recreated on the next review).
    await db.reviewEvents.delete(snap.eventId);
    sessionEventsRef.current.delete(cardId); // re-read the history on the next rating
    freshReviewsRef.current = freshReviewsRef.current.filter((r) => r.id !== snap.eventId);
    await db.pendingRecordings.delete(snap.eventId);
    await deleteCardCheckpoint(cardId);
    await db.cards.put(snap.card);

    // The event may already be on the server (sync runs right after rating):
    // queue a server-side deletion. Sync pushes it, and event downloads skip
    // the id until the server confirms, so the review can't be resurrected.
    await addPendingReviewDeletion(snap.eventId);
    if (navigator.onLine) {
      syncService.syncEvents().catch(console.error);
    }

    // Restore in-memory session state
    if (!snap.noteWasReviewed) {
      reviewedNoteIdsRef.current.delete(noteId);
    }
    if (snap.prevAgainCount > 0) {
      againCountByNoteRef.current.set(noteId, snap.prevAgainCount);
    } else {
      againCountByNoteRef.current.delete(noteId);
    }
    clearResumePoint();
    resumeTargetRef.current = null;
    // Unanswered again, but a listening card's sentences stay where they were: he goes back to check one.
    setResume(snap.listenShown?.length
      ? { v: RESUME_POINT_VERSION, day: getLocalDateString(), scope, card_id: cardId, revealed: false, answer: '', elapsed_ms: 0, listen_shown: snap.listenShown }
      : null);
    if (snap.mountId === mountIdRef.current) {
      setSessionStats(snap.sessionStats);
      setQueue(snap.queue);
      setRecentNoteIds(snap.recentNoteIds);
    } else {
      // Taken on an earlier visit to Study: today's queue was rebuilt since — put the card
      // back into it rather than restoring the old queue.
      setQueue(prev => [...prev.filter(c => c.id !== cardId), snap.card]);
    }
    setCardVersion(v => v + 1);
    setCurrentCardState({ card: snap.card, note: snap.note, deck: snap.deck });
    return snap.eventId;
  }, [setCanUndo, scope]);

  // Derive counts directly from the in-memory queues so the header updates in
  // the same render as the card transition (no DB round-trip). Due readers
  // count in the bucket matching their queue state.
  const counts: QueueCounts = useMemo(() => {
    let n = 0, s = 0, l = 0, r = 0;
    for (const c of queue) {
      if (c.queue === CardQueue.NEW) {
        if (reviewedNoteIdsRef.current.has(c.note_id)) s++;
        else n++;
      }
      else if (c.queue === CardQueue.LEARNING || c.queue === CardQueue.RELEARNING) l++;
      else if (c.queue === CardQueue.REVIEW) r++;
    }
    for (const reader of readerQueue) {
      if (reader.queue === CardQueue.NEW) n++;
      else if (reader.queue === CardQueue.LEARNING || reader.queue === CardQueue.RELEARNING) l++;
      else r++;
    }
    // Placeholder for today's still-generating reader — it will arrive as a
    // NEW (blue) item, so count it there while it's being written.
    if (dailyReaderPending) n++;
    // Today's grammar lesson: blue if it's a brand-new pattern, green if
    // it's a repeat round of one still being learned. A lesson still being
    // generated counts as a blue placeholder.
    if (grammarLesson) {
      if (grammarLesson.status === 'new') n++;
      else r++;
    } else if (grammarPending) {
      n++;
    }
    return { new: n, secondaryNew: s, learning: l, review: r };
  }, [queue, readerQueue, dailyReaderPending, grammarLesson, grammarPending]);

  // Home paints these the moment Study is left (0 after "All done") instead of the counts it
  // worked out before the session; its own recount replaces them once done
  // (shared/study/homeCounts.ts, services/sessionCounts.ts).
  useEffect(() => {
    if (!enabled || isLoading) return;
    const { byDeck } = countSessionCards(queue, reviewedNoteIdsRef.current);
    const bumpedNotes = new Set(queue.filter(c => bumpedCardIds.has(c.id)).map(c => c.note_id)).size;
    const at = Date.now();
    publishSessionCounts({ day: studyToday(at), at, deckId: deckId ?? null, remaining: counts, byDeck, bumpedNotes });
  }, [enabled, isLoading, counts, queue, bumpedCardIds, deckId]);

  // Every card in today's queue (the ⋯ menu's other-card tiles: "New · in today's queue").
  const queueCardIds = useMemo<ReadonlySet<string>>(() => new Set(queue.map(c => c.id)), [queue]);

  const { card: currentCard, note: currentNote, deck: currentDeck } = currentCardState;
  const currentReader = currentCardState.reader ?? null;
  const currentGrammar = currentCardState.grammar ?? null;

  // Whether the current card is a "secondary" new card (purple): NEW, but its
  // note already has a reviewed card. Used to highlight the right header count.
  const currentCardIsSecondaryNew =
    !!currentCard &&
    currentCard.queue === CardQueue.NEW &&
    reviewedNoteIdsRef.current.has(currentCard.note_id);

  const intervalPreviews: Record<Rating, IntervalPreview> | null =
    currentCard && currentDeck ? {
      0: getIntervalPreviewLocal(0, currentCard, deckSettingsFromDb(currentDeck)),
      1: getIntervalPreviewLocal(1, currentCard, deckSettingsFromDb(currentDeck)),
      2: getIntervalPreviewLocal(2, currentCard, deckSettingsFromDb(currentDeck)),
      3: getIntervalPreviewLocal(3, currentCard, deckSettingsFromDb(currentDeck)),
    } : currentCard ? {
      0: getIntervalPreviewLocal(0, currentCard, DEFAULT_DECK_SETTINGS),
      1: getIntervalPreviewLocal(1, currentCard, DEFAULT_DECK_SETTINGS),
      2: getIntervalPreviewLocal(2, currentCard, DEFAULT_DECK_SETTINGS),
      3: getIntervalPreviewLocal(3, currentCard, DEFAULT_DECK_SETTINGS),
    } : null;

  const cardWithNote: CardWithNote | null = currentCard && currentNote ? {
    ...currentCard,
    note: currentNote,
  } : null;

  // Remove a deleted note's cards from the session and advance to the next card.
  // Call this after deleting a note from IndexedDB so the in-memory queue stays
  // consistent and we don't try to display a card whose note no longer exists.
  const removeNoteFromSession = useCallback(async (noteId: string) => {
    // The deleted note's cards can't be restored — drop any undo for them
    if (undoSnapshotRef.current?.card.note_id === noteId) {
      undoSnapshotRef.current = null;
      setCanUndo(false);
    }

    const newQueue = queue.filter(c => c.note_id !== noteId);
    const newRecentNoteIds = recentNoteIds.filter(id => id !== noteId);
    const updates = { queue: newQueue, recentNoteIds: newRecentNoteIds };

    const selection = selectNextItem(newQueue, readerQueue, grammarLesson, newRecentNoteIds, reviewedNoteIdsRef.current, undefined, undefined, bumpedCardIdsRef.current, leadCardsRef.current, newWordsByEarRef.current, undefined, freshNow());
    if (selection && await presentSelection(selection, updates)) return;

    // Nothing in the queues — check for delayed learning cards in IndexedDB
    const delayed = await findDelayedLearningCard(noteId);
    if (delayed && await presentCard(delayed, updates)) return;

    // Session is complete
    presentNothing(updates);
  }, [queue, readerQueue, grammarLesson, recentNoteIds, presentCard, presentSelection, presentNothing, findDelayedLearningCard]);

  // Suspend / snooze (shared/decks/holds.ts): take these cards out of the session and move on
  // when the one on screen is among them. Call after the hold is written to IndexedDB.
  const removeCardsFromSession = useCallback(async (cardIds: string[]) => {
    const ids = new Set(cardIds);
    if (undoSnapshotRef.current && ids.has(undoSnapshotRef.current.card.id)) {
      undoSnapshotRef.current = null;
      setCanUndo(false);
    }
    for (const id of ids) bumpedCardIdsRef.current.delete(id);
    setBumpedCardIds(new Set(bumpedCardIdsRef.current));
    // A forgotten card replays from its forget from now on: drop the cached history.
    for (const id of ids) sessionEventsRef.current.delete(id);
    const newQueue = queue.filter(c => !ids.has(c.id));
    // A held NEW card frees its budget slot: the next new card comes into today's session.
    if (queue.some(c => ids.has(c.id) && c.queue === CardQueue.NEW)) {
      try {
        const fresh = await getStudyQueue(deckId, bonusNewCards);
        const have = new Set(newQueue.map(c => c.id));
        for (const c of fresh.dueCards) if (c.queue === CardQueue.NEW && !have.has(c.id) && !ids.has(c.id)) newQueue.push(c);
      } catch (err) {
        console.warn('[useStudySession] refilling the freed new-card slot failed:', err);
      }
    }
    const updates = { queue: newQueue, recentNoteIds };
    const onScreen = currentCardState.card?.id;
    if (!onScreen || !ids.has(onScreen)) {
      applyQueueUpdates(updates);
      return;
    }
    const selection = selectNextItem(newQueue, readerQueue, grammarLesson, recentNoteIds, reviewedNoteIdsRef.current, undefined, undefined, bumpedCardIdsRef.current, leadCardsRef.current, newWordsByEarRef.current, undefined, freshNow());
    if (selection && await presentSelection(selection, updates)) return;
    const delayed = await findDelayedLearningCard();
    if (delayed && !ids.has(delayed.id) && await presentCard(delayed, updates)) return;
    presentNothing(updates);
  }, [queue, readerQueue, grammarLesson, recentNoteIds, currentCardState, applyQueueUpdates, presentCard, presentSelection, presentNothing, findDelayedLearningCard, setCanUndo, deckId, bonusNewCards]);
  /**
   * "Practise this word other ways…" (shared/decks/other-card-types.ts): cards just put in the
   * ⚡ pocket by a card-level bump join THIS session at once — first in line once their note
   * is out of the recent notes, i.e. a few cards after the sibling on screen. Cards outside the
   * session's deck scope, or already in the queue, are only marked bumped.
   */
  const addBumpedCards = useCallback(async (cardIds: string[]) => {
    const rows = (await db.cards.bulkGet(cardIds)).filter((c): c is LocalCard => !!c && (!deckId || c.deck_id === deckId));
    if (rows.length === 0) return;
    // He just looked at the word: it waits like any fresh word (fresh-cards.ts).
    const at = Date.now();
    for (const c of rows) {
      bumpedCardIdsRef.current.add(c.id);
      markFresh(c.note_id, at);
    }
    await askForScenes(rows);
    setBumpedCardIds(new Set(bumpedCardIdsRef.current));
    setQueue(prev => {
      const have = new Set(prev.map(c => c.id));
      const extra = rows.filter(c => !have.has(c.id));
      return extra.length ? [...prev, ...extra] : prev;
    });
  }, [deckId, markFresh]);

  // "⚡ Study it today" DURING the session: every bump row written while the session is open — the sentence
  // breakdown → explorer → "+ Add as card" → ⚡, the explorer's / a word sheet's ⚡, the long-press picker, Ask
  // Claude's bump_cards (synced down) — puts its cards in THIS session's ⚡ mix, and the word is FRESH
  // (shared/decks/fresh-cards.ts — Jerome, Nov 2026: "add a card / Study today → it immediately comes up" is what
  // he doesn't want): it waits until 8 other cards (or 5 min) have gone by. A word just added has no cards on
  // this device until the sync brings them: it waits for that sync. "Practise this word other ways…" (source
  // study_card) adds its cards itself (addBumpedCards).
  const takeSessionBumps = useCallback(async () => {
    if (!initializedRef.current) return;
    const all = (await db.studyBumps.toArray()).filter((b) => b.pending !== 'clear');
    // His own bumps mark the word fresh (the tutor's don't: he hasn't seen those).
    for (const b of all) if (!b.bumped_by_name) markFresh(b.note_id, bumpTimeMs(b.created_at));
    const rows = all.filter((b) => b.source !== 'study_card');
    const fresh = rows.filter((b) => bumpTimeMs(b.created_at) > (seenBumpsRef.current.get(b.note_id) ?? -Infinity) + 1000);
    if (fresh.length === 0) return;
    fresh.sort((a, b) => bumpTimeMs(a.created_at) - bumpTimeMs(b.created_at));
    const cutoff = getStudyCutoff().ts;
    const addCards: LocalCard[] = [];
    let changed = false;
    for (const row of fresh) {
      const cards = await db.cards.where('note_id').equals(row.note_id).toArray();
      if (cards.length === 0) continue; // not on this device yet: the next sync brings it
      seenBumpsRef.current.set(row.note_id, bumpTimeMs(row.created_at));
      if (deckId && cards[0].deck_id !== deckId) continue;
      const last = new Map<string, number>();
      const first = new Map<string, number>();
      await db.reviewEvents.where('card_id').anyOf(cards.map((c) => c.id)).each((e) => {
        if ((e as { _synced?: number })._synced === -1) return;
        const ms = Date.parse(e.reviewed_at);
        if (!Number.isFinite(ms)) return;
        if (ms > (last.get(e.card_id) ?? -Infinity)) last.set(e.card_id, ms);
        if (ms < (first.get(e.card_id) ?? Infinity)) first.set(e.card_id, ms);
      });
      const held = await loadHeldCardIds();
      const pocketIds = new Set(
        bumpedCardsForNote(cards.map(queueInput), { note_id: row.note_id, created_ms: bumpTimeMs(row.created_at), card_types: row.card_types ?? null }, last, first, cutoff)
          .map((c) => c.id),
      );
      const pocket = cards.filter((c) => pocketIds.has(c.id) && !held.has(c.id));
      for (const c of pocket) {
        bumpedCardIdsRef.current.add(c.id);
        addCards.push(c);
      }
      changed = changed || pocket.length > 0;
    }
    if (!changed) return;
    await askForScenes(addCards);
    setBumpedCardIds(new Set(bumpedCardIdsRef.current));
    setQueue((prev) => {
      const have = new Set(prev.map((c) => c.id));
      const extra = addCards.filter((c) => !have.has(c.id));
      return extra.length ? [...prev, ...extra] : prev;
    });
  }, [deckId, markFresh]);
  useEffect(() => {
    if (!enabled) return;
    const sub = liveQuery(() => db.studyBumps.toArray()).subscribe({ next: () => { void takeSessionBumps(); }, error: () => undefined });
    const unsubscribe = syncService.addSyncListener((syncing) => {
      if (!syncing) void takeSessionBumps();
    });
    return () => {
      sub.unsubscribe();
      unsubscribe();
    };
  }, [enabled, takeSessionBumps]);

  // Undo of "Forget this card": the cards are back as they were — those due today rejoin the session.
  const restoreCardsToSession = useCallback(async (cardIds: string[]) => {
    for (const id of cardIds) sessionEventsRef.current.delete(id);
    const cutoff = getStudyCutoff().ts;
    const rows = (await db.cards.bulkGet(cardIds)).filter((c): c is LocalCard =>
      !!c && (!deckId || c.deck_id === deckId) && c.queue !== CardQueue.NEW && (c.due_timestamp ?? 0) <= cutoff);
    if (rows.length === 0) return;
    setQueue(prev => {
      const have = new Set(prev.map(c => c.id));
      const extra = rows.filter(c => !have.has(c.id));
      return extra.length ? [...prev, ...extra] : prev;
    });
  }, [deckId]);

  // Reload queue (for "Study More" button)
  const reloadQueue = useCallback(() => {
    initializedRef.current = false;
    setRecentNoteIds([]);
    loadQueue();
  }, [loadQueue]);

  // Study opened before the device has its words (a new device's first sync, or Study opened
  // while a sync runs): the queue was built from what was on the device — often nothing — and
  // never looked again, so "Nothing due right now" stayed up after the cards and their review
  // events had arrived. While this visit shows nothing and has no review yet, every finished
  // sync builds the queue again. Never once a card is on screen or one was rated.
  const emptyAndUntouchedRef = useRef(false);
  emptyAndUntouchedRef.current = enabled && !isLoading
    && !currentCardState.card && !currentCardState.reader && !currentCardState.grammar
    && queue.length === 0 && readerQueue.length === 0 && !grammarLesson
    && sessionStats.totalReviews === 0;
  useEffect(() => {
    if (!enabled) return;
    const unsubscribe = syncService.addSyncListener(syncing => {
      if (!syncing && emptyAndUntouchedRef.current) reloadQueue();
    });
    return () => { unsubscribe(); };
  }, [enabled, reloadQueue]);

  // Update the current note (e.g., after regenerating audio)
  const updateCurrentNote = useCallback((updatedNote: Partial<Note>) => {
    setCurrentCardState(prev => {
      if (!prev.note) return prev;
      // Guard against stale async updates from a previous card: if the update
      // carries an explicit note id that doesn't match the current note, ignore it.
      // This happens when background generation (fun facts, sentence clue, etc.)
      // resolves after the user has already moved on to the next card.
      if (updatedNote.id && updatedNote.id !== prev.note.id) return prev;
      return {
        ...prev,
        note: { ...prev.note, ...updatedNote },
      };
    });
  }, []);

  return {
    // State
    isLoading,
    currentCard: cardWithNote,
    currentReader,
    currentGrammar,
    currentCardIsSecondaryNew,
    cardVersion,
    counts,
    dailyReaderPending,
    grammarPending,
    intervalPreviews,
    hasMoreNewCards,
    isRating: reviewMutation.isPending,
    sessionStats,
    canUndo,
    /** "⚡ Study it today" pocket cards still to show (the card badge reads it). */
    bumpedCardIds,
    /** Every card in today's queue (the ⋯ menu's other-card tiles). */
    queueCardIds,
    /** The resume point of the card on screen, for its first render only (null otherwise). */
    resume,

    // Actions
    /** Resolves once every review written so far is in IndexedDB (today's counts read them). */
    flushWrites,
    rateCard,
    finishReader,
    completeGrammar,
    undoLastReview,
    reloadQueue,
    addBumpedCards,
    selectNextCard,
    removeNoteFromSession,
    removeCardsFromSession,
    restoreCardsToSession,
    updateCurrentNote,
  };
}
