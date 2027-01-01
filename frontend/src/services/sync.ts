import type { Folder } from '@shared/folders';
import { replaceLocalFolders, syncFolders } from './folders';
import { replaceLocalBumps, syncBumps, uploadPendingBumps } from './studyBumps';
import { replaceLocalHolds, syncHolds, uploadPendingHolds } from './cardHolds';
import { replaceLocalForgets, syncForgets, uploadPendingForgets } from './cardForgets';
import { syncSentencePractice } from './sentencePractice';
import type { ApiCardForget } from '../api/cardForgets';
import { writeBurySiblings } from './burySiblings';
import { writeSkipHandwriting } from './skipHandwriting';
import { writeRevisionBoxMinutes } from './revisionBox';
import { writeStackRevisions } from './stackRevisions';
import { writeMiniGoal } from './miniGoal';
import { pushDailyPlan, writeDailyPlan } from './dailyPlan';
import type { DailyPlan } from '@shared/study/dailyPlan';
import type { ApiCardHold } from '../api/cardHolds';
import { replaceLocalRevisitEvents, uploadRevisitEvents } from './lessonLearn';
import { uploadLessonDeletes } from './lessonDeletes';
import type { ApiStudyBump } from '../api/bumps';
import type { ApiUpNext } from '../api/upNext';
import { replaceLocalUpNext, syncUpNext, uploadPendingUpNext } from './upNext';
import type { NewCardOrderInfo, StudyBudgetInfo } from '@shared/decks';
import { writeStudyBudget } from './studyBudget';
import { writeNewCardOrder } from './newCardOrder';
import { writeDayRolloverHour } from './studyDay';
import { writeSentenceStyle } from './sentenceStyle';
import { writeToneCheckMode } from './toneCheck';
import { writeListeningSpeed } from './listeningSpeed';
import {
  db,
  LocalDeck,
  LocalNote,
  LocalCard,
  updateSyncMeta,
  getSyncMeta,
  clearAllData,
  cleanupUploadedRecordings,
  getPendingRecordings,
  markRecordingUploaded,
  resetSyncTimestamps,
  addSyncLog,
  SyncLogEntry,
  removeDecksLocally,
  removeNotesLocally,
  wasRemovedLocally,
} from '../db/database';
import { Deck, Note, Card, CardType } from '../types';
import { initialCardState, DEFAULT_DECK_SETTINGS } from '@shared/scheduler';
import { API_BASE, getAuthHeaders, getAuthToken, uploadRecording, recomputeCardStates, refreshMediaTokenIfDue } from '../api/client';
import { syncReviewEvents, downloadReviewEvents, fixAllCardStates, reconcileAllEvents, processPendingReviewDeletions, recomputeCardsWithEvents, repairCardStatesIfDue } from './review-events';
import { syncReaderReviewEvents, downloadReaderReviewEvents } from './reader-study';
import { syncReadersFromServer, prefetchReaderMedia, ensureDailyReader } from './readerSync';
import { syncGrammarLessons, uploadGrammarCompletions, prefetchGrammarMedia, GRAMMAR_LESSONS_ENABLED } from './grammar-study';
import { syncCustomLessons, uploadCustomLessonCompletions, uploadLessonAttemptMedia, prefetchCustomLessonMedia } from './custom-lesson-study';
import { syncRecordingNotes } from './recording-notes';
import { syncTutorNotes } from './tutorNotes';
import { prefetchModelRecordings } from './modelRecordings';
import { syncHomework } from './homework';
import { uploadPendingCardFlags } from './cardFlags';
import { flushAudioLessonFeedback } from './audioLessonFeedback';
import { flushRecapAdds } from './wordRecap';
import { flushFeedback } from './feedback';
import { flushToneEarOutbox } from './toneEar';
import { syncMisheard } from './misheard';
import { syncContextScenes } from './contextScenes';
import { flushGeographyOutbox } from './geography';
import { flushConversationSessions } from './conversation/sessions';
import { flushInPersonAudio } from './inPerson/recording';
import { flushGameFeedbackMarks } from './gameHistory';
import { flushClaudeOutbox } from './claudeThreads';
import { applyPendingNotePrefs, uploadPendingNotePrefs } from './longTerm';
import { syncPictureHunts } from './pictureHunts';
import { closeOrphanPieces, drainCallUploads } from './calls/uploads';
import { syncSentenceSets, topUpSentenceSets } from './sentence-sets';
import { findGhostDecks } from './deckReconcile';
import { isTutorAccountCached } from './accountRole';
import { preCacheAudio } from './audioCache';
import { prefetchAllAudio } from './audioPrefetch';
import { reportClientStateIfDue } from './clientState';
import { flushAnalytics } from './analytics';
import { reportStudyTimeIfDue } from './studyTime';
import { topUpLessonImagesIfDue } from './lessonImages';
import { prefetchQueueCharsIfDue } from './charDict';
import { prefetchMcOptionsIfDue } from './mcPrefetch';
import { prefetchRealVoicesIfDue } from './realVoicesPrefetch';
import { syncBoardPagesIfDue } from './boardPages';
import { noteWordsAdded } from './noteWords';

const API_PATH = `${API_BASE}/api`;

// Progress tracking for sync operations
export interface SyncProgress {
  phase: 'starting' | 'events-up' | 'events-down' | 'recordings' | 'decks' | 'notes' | 'cards' | 'cleanup' | 'done';
  message: string;
  current?: number;
  total?: number;
}

// Extended type for deck with notes and cards (from API)
interface NoteWithCards extends Note {
  cards: Card[];
}

interface DeckWithNotesAndCards extends Deck {
  notes: NoteWithCards[];
}

// Card data from sync endpoint - only identity/structure fields, NO scheduling state!
// Scheduling state is computed from review events, not synced from server.
interface SyncCard {
  id: string;
  note_id: string;
  card_type: CardType;
  created_at: string;
  updated_at: string;
}

// API response types for sync endpoint
interface SyncChangesResponse {
  decks: Deck[];
  notes: Note[];
  cards: SyncCard[];  // Note: SyncCard, not Card - no scheduling fields
  deleted: {
    deck_ids: string[];
    note_ids: string[];
    card_ids: string[];
  };
  /** Every deck the account has, and when that list was taken (older servers omit both). */
  live_deck_ids?: string[];
  live_deck_ids_at?: string;
  server_time: string;
  /** The daily new-card budget (a tutor may have changed it; older servers omit it). */
  study_budget?: StudyBudgetInfo | null;
  /** "Order new cards by" (shared/decks/new-card-order.ts); older servers omit it. */
  new_card_order?: NewCardOrderInfo | null;
  /** "New day starts at" (0–6; shared/study/studyDay.ts). */
  day_rollover_hour?: number | null;
  /** "Example sentence style" (shared/study/sentenceStyle.ts); older servers omit it. */
  sentence_style?: string | null;
  tone_check?: string | null;
  listening_speed?: unknown;
  /** Every folder of the account (all kinds), sent whole; older servers omit it. */
  folders?: Folder[] | null;
  /** "⚡ Study it today": every active bump, sent whole (shared/decks/bumps.ts). */
  bumps?: ApiStudyBump[] | null;
  /** "Up next": the ordered list of chosen notes, sent whole (shared/decks/up-next.ts). */
  up_next?: ApiUpNext[] | null;
  /** Suspend & snooze: every active hold, sent whole (shared/decks/holds.ts). */
  card_holds?: ApiCardHold[] | null;
  /** "Forget this card": every live forget (the whole list). */
  card_forgets?: ApiCardForget[] | null;
  /** "Don't show a word's other card types on the same day" (off by default). */
  bury_siblings?: boolean | null;
  /** "Skip handwriting exercises" (shared/lesson/handwriting.ts). */
  skip_handwriting?: boolean | null;
  /** "Revision a day": minutes of Today's revision, 0 = Off (shared/study/revisionPool.ts). */
  revision_box_minutes?: number | null;
  /** "Revisions in the homework stack a day" (0 = Off; shared/homework/stack.ts). */
  stack_revisions_a_day?: number | null;
  /** 🎯 "Mini goal": every 10 / 20 / 30 cards, 0 = Off (shared/study/miniGoal.ts). */
  mini_goal?: number | null;
  /** 🗒️ Today's plan (shared/study/dailyPlan.ts). */
  daily_plan?: DailyPlan | null;
  /** The old "Done for good" / "Bring back" marks on lessons (a retire = done forever, shared/study/lessonRevision.ts). */
  revisit_events?: Array<{ id: string; item_kind: 'lesson' | 'reader'; item_id: string; action: 'retire' | 'restore'; created_at: string }> | null;
}

// Deletion tombstones (migration 0068) exist from 23 Sep 2026. A deck deleted
// while a full sync was running could be written back with the sync cursor
// already past its tombstone, leaving it on the device for good. Every device
// asks once for changes since the tombstones began, which removes such decks.
const TOMBSTONES_START = Date.UTC(2026, 8, 22);
const TOMBSTONE_REPLAY_KEY = 'sync-tombstone-replay-v1';

function hasReplayedTombstones(): boolean {
  try {
    return localStorage.getItem(TOMBSTONE_REPLAY_KEY) === '1';
  } catch {
    return true; // no storage: don't replay on every sync
  }
}

function markTombstonesReplayed(): void {
  try {
    localStorage.setItem(TOMBSTONE_REPLAY_KEY, '1');
  } catch {
    // ignore
  }
}

/**
 * Notes a /sync/changes response places in a deck that is not deleted in the
 * same response (and that are not deleted themselves).
 */
export function movedToLiveDecks(changes: Pick<SyncChangesResponse, 'notes' | 'deleted'>): Set<string> {
  const deadDecks = new Set(changes.deleted.deck_ids);
  const deadNotes = new Set(changes.deleted.note_ids);
  return new Set(changes.notes.filter(n => !deadDecks.has(n.deck_id) && !deadNotes.has(n.id)).map(n => n.id));
}

// A one-time full sync on every device (bump the key to run another): heals
// notes an incremental sync dropped before movedToLiveDecks existed.
const FULL_REFRESH_KEY = 'sync-full-refresh-v1';

function needsFullRefresh(): boolean {
  try {
    return localStorage.getItem(FULL_REFRESH_KEY) !== '1';
  } catch {
    return false; // no storage: never a full sync on every run
  }
}

function markFullRefreshed(): void {
  try {
    localStorage.setItem(FULL_REFRESH_KEY, '1');
  } catch {
    // ignore
  }
}

// Convert API types to local DB types
function deckToLocal(deck: Deck): LocalDeck {
  return {
    ...deck,
    _synced_at: Date.now(),
  };
}

function noteToLocal(note: Note): LocalNote {
  return {
    ...note,
    _synced_at: Date.now(),
  };
}

function cardToLocal(card: Card | SyncCard, deckId: string): LocalCard {
  // Get default NEW scheduling state
  // Card scheduling is computed from review events, not synced from server.
  // New cards start with default state, then fixCardState() recomputes from events.
  const defaultState = initialCardState(DEFAULT_DECK_SETTINGS);

  return {
    id: card.id,
    note_id: card.note_id,
    deck_id: deckId,
    card_type: card.card_type,
    created_at: card.created_at,
    updated_at: card.updated_at,
    _synced_at: Date.now(),
    // FSRS fields
    stability: defaultState.stability,
    difficulty: defaultState.difficulty,
    lapses: defaultState.lapses,
    // Legacy fields (will be recomputed from events if any exist)
    queue: defaultState.queue,
    learning_step: defaultState.learning_step,
    ease_factor: defaultState.ease_factor,
    interval: defaultState.interval,
    repetitions: defaultState.repetitions,
    next_review_at: defaultState.next_review_at,
    due_timestamp: defaultState.due_timestamp,
  };
}

class SyncService {
  private isSyncing = false;
  private pendingFullSync = false;
  /**
   * A background sync was asked for while one was running ("+ Add as card" → `syncSoon`): run once more when it
   * ends, so the word just added reaches this device now — not at the next periodic sync (the running one may
   * have fetched its changes before the add). The study session waits for it to put a ⚡ word next.
   */
  private syncAgain = false;
  private syncPromise: Promise<void> | null = null;
  private syncListeners: Set<(syncing: boolean) => void> = new Set();
  private progressListeners: Set<(progress: SyncProgress | null) => void> = new Set();
  private currentProgress: SyncProgress | null = null;
  private lastSyncDetails: SyncLogEntry['details'] = {};
  /** Last time syncReaders kicked off ensureDailyReader (throttle). */
  private lastDailyReaderEnsure = 0;
  private static readonly DAILY_READER_ENSURE_MS = 30 * 60 * 1000;

  private logSync(
    type: SyncLogEntry['type'],
    startTime: number,
    outcome: SyncLogEntry['outcome'],
    details: SyncLogEntry['details'] = {},
    error?: unknown,
  ): void {
    const entry: SyncLogEntry = {
      id: `sync_${startTime}_${Math.random().toString(36).slice(2, 8)}`,
      timestamp: startTime,
      type,
      outcome,
      duration_ms: Date.now() - startTime,
      details,
      ...(error ? { error_message: error instanceof Error ? error.message : String(error) } : {}),
    };
    addSyncLog(entry).catch(err => console.error('[SyncLog] Failed to save log:', err));
  }

  addSyncListener(listener: (syncing: boolean) => void) {
    this.syncListeners.add(listener);
    return () => this.syncListeners.delete(listener);
  }

  addProgressListener(listener: (progress: SyncProgress | null) => void) {
    this.progressListeners.add(listener);
    // Immediately notify with current progress
    listener(this.currentProgress);
    return () => this.progressListeners.delete(listener);
  }

  private notifySyncListeners(syncing: boolean) {
    this.isSyncing = syncing;
    this.syncListeners.forEach(listener => listener(syncing));
    if (!syncing && this.syncAgain) {
      this.syncAgain = false;
      setTimeout(() => { void this.syncInBackground(); }, 0);
    }
  }

  private notifyProgress(progress: SyncProgress | null) {
    this.currentProgress = progress;
    this.progressListeners.forEach(listener => listener(progress));
  }

  /**
   * Wait for any in-progress sync to complete
   */
  async waitForSync(): Promise<void> {
    if (this.syncPromise) {
      await this.syncPromise;
    }
  }

  /**
   * Perform a full sync - fetches all data from server
   * Called on first load or when local DB is empty
   * If a sync is already in progress, queues another sync for after it completes
   */
  async fullSync(): Promise<void> {
    if (this.isSyncing) {
      // Queue a full sync to run after current sync completes
      this.pendingFullSync = true;
      await this.waitForSync();
      // After waiting, check if we should still sync (another call might have handled it)
      if (!this.pendingFullSync) {
        return;
      }
      this.pendingFullSync = false;
    }

    this.notifySyncListeners(true);
    const startTime = Date.now();
    this.syncPromise = this._doFullSync();

    try {
      await this.syncPromise;
      this.notifyProgress({ phase: 'done', message: 'Sync complete' });
      this.logSync('full', startTime, 'success', this.lastSyncDetails);
    } catch (err) {
      console.error('[Sync] Full sync failed:', err);
      this.notifyProgress(null);
      this.logSync('full', startTime, 'error', {}, err);
      throw err;
    } finally {
      this.syncPromise = null;
      this.notifySyncListeners(false);
      // Check if another sync was requested while we were syncing
      if (this.pendingFullSync) {
        this.pendingFullSync = false;
        this.fullSync(); // Don't await - let it run
      }
    }
  }

  private async _doFullSync(): Promise<void> {
    this.lastSyncDetails = {};
    this.notifyProgress({ phase: 'decks', message: 'Fetching deck list...' });
    // The snapshot below is as of NOW, so the next incremental sync must ask
    // for everything since now — not since the end of this (possibly long)
    // sync, or a deck deleted meanwhile keeps its tombstone out of reach.
    const snapshotAt = Date.now();

    // Fetch all decks
    const decksResponse = await fetch(`${API_PATH}/decks`, {
      headers: getAuthHeaders(),
    });

    if (!decksResponse.ok) {
      throw new Error('Failed to fetch decks');
    }

    const decks: Deck[] = await decksResponse.json();
    this.notifyProgress({ phase: 'decks', message: `Loading ${decks.length} decks...`, current: 0, total: decks.length });

    // Fetch full data for each deck (includes notes AND cards)
    const fullDecks: DeckWithNotesAndCards[] = [];
    for (let i = 0; i < decks.length; i++) {
      const deck = decks[i];
      this.notifyProgress({
        phase: 'decks',
        message: `Loading deck: ${deck.name}`,
        current: i + 1,
        total: decks.length
      });

      const deckResponse = await fetch(`${API_PATH}/decks/${deck.id}`, {
        headers: getAuthHeaders(),
      });
      if (deckResponse.status === 404) {
        // Deleted between the list and this fetch — just leave it out.
        console.log('[Sync] Deck', deck.id, 'was deleted during the sync, skipping');
        continue;
      }
      if (!deckResponse.ok) {
        throw new Error(`Failed to fetch deck ${deck.id}`);
      }
      fullDecks.push(await deckResponse.json() as DeckWithNotesAndCards);
    }

    // Extract notes and cards from deck responses
    const allNotes: Note[] = [];
    const allCards: LocalCard[] = [];

    for (const deck of fullDecks) {
      for (const note of deck.notes) {
        const { cards, ...noteWithoutCards } = note;
        allNotes.push(noteWithoutCards);

        if (cards) {
          for (const card of cards) {
            allCards.push(cardToLocal(card, deck.id));
          }
        }
      }
    }

    this.lastSyncDetails.decks_synced = fullDecks.length;
    this.lastSyncDetails.notes_synced = allNotes.length;
    this.lastSyncDetails.cards_synced = allCards.length;

    this.notifyProgress({
      phase: 'notes',
      message: `Saving ${allNotes.length} notes, ${allCards.length} cards...`
    });

    // Cards this sync inserts (as NEW); recomputed from any events already on
    // the device once the transaction has committed.
    let insertedCardIds: string[] = [];

    // Sync data while preserving local card scheduling state
    await db.transaction('rw', [db.decks, db.notes, db.cards, db.syncMeta, db.pendingNotePrefs], async () => {
      // Clear and replace decks and notes (their data comes from server)
      await db.decks.clear();
      await db.notes.clear();

      // Anything deleted on this device while the sync ran stays deleted
      // (checked inside the transaction, which local removals queue behind).
      const keptDecks = fullDecks.filter(d => !wasRemovedLocally('deck', d.id));
      const keptNotes = allNotes.filter(n => !wasRemovedLocally('note', n.id) && !wasRemovedLocally('deck', n.deck_id));
      await db.decks.bulkPut(keptDecks.map(d => deckToLocal(d)));
      await db.notes.bulkPut(keptNotes.map(n => noteToLocal(n)));
      // Long-term choices not uploaded yet stay as chosen.
      await applyPendingNotePrefs();

      // For cards: only INSERT new ones, preserve existing card scheduling state
      // Card scheduling is computed from local review events, not synced from server
      const existingLocalCards = await db.cards.toArray();
      const existingCardIds = new Set(existingLocalCards.map(c => c.id));
      const localDeckByCardId = new Map(existingLocalCards.map(c => [c.id, c.deck_id]));
      const serverCardIds = new Set(allCards.map(c => c.id));

      // Delete cards that no longer exist on server
      const cardsToDelete = [...existingCardIds].filter(id => !serverCardIds.has(id));
      if (cardsToDelete.length > 0) {
        console.log('[Sync] Deleting', cardsToDelete.length, 'cards that no longer exist on server');
        await db.cards.bulkDelete(cardsToDelete);
      }

      // Only insert NEW cards (don't overwrite existing scheduling state)
      const newCards = allCards.filter(c =>
        !existingCardIds.has(c.id) && !wasRemovedLocally('deck', c.deck_id) && !wasRemovedLocally('note', c.note_id));
      if (newCards.length > 0) {
        console.log('[Sync] Inserting', newCards.length, 'new cards (preserving', existingCardIds.size - cardsToDelete.length, 'existing)');
        await db.cards.bulkPut(newCards);
        insertedCardIds = newCards.map(c => c.id);
      }

      // Update deck_id on existing cards if notes have moved between decks.
      // This only touches deck_id, not scheduling state. Compared against the
      // one local read above — a per-card get here held the write transaction
      // (and every reader, e.g. the card search) for the whole card count.
      for (const serverCard of allCards) {
        const localDeckId = localDeckByCardId.get(serverCard.id);
        if (localDeckId !== undefined && localDeckId !== serverCard.deck_id) {
          console.log('[Sync] Updating card deck_id:', serverCard.id, 'from', localDeckId, 'to', serverCard.deck_id);
          await db.cards.update(serverCard.id, { deck_id: serverCard.deck_id });
        }
      }

      await updateSyncMeta({
        id: 'sync_state',
        last_full_sync: Date.now(),
        last_incremental_sync: snapshotAt,
        user_id: null,
      });
    });

    await recomputeCardsWithEvents(insertedCardIds);

    // Folders for the grouped Decks / Library / Readers lists (never throws).
    await syncFolders();
    // "⚡ Study it today": pending bumps up, the pocket down (never throws).
    await syncBumps();
    // Suspend & snooze: pending holds up, the list down (never throws).
    await syncHolds();
    // "Forget this card": pending forgets up, the list down; changed cards replayed (never throws).
    await syncForgets();
    // "Up next": waiting changes up, the list down (never throws).
    await syncUpNext();

    // Sync graded readers (content + pages) so they can be studied offline
    this.notifyProgress({ phase: 'decks', message: 'Syncing readers...' });
    await this.syncReaders();

    // Pre-cache audio for all notes in background (don't block sync)
    const audioUrls = allNotes
      .map(n => n.audio_url)
      .filter((url): url is string => !!url);
    if (audioUrls.length > 0) {
      preCacheAudio(audioUrls).catch(err =>
        console.error('[Sync] Audio pre-cache failed:', err)
      );
    }

    // The media token for private recordings / photos (api/mediaToken.ts): refreshed when < 2 days are left.
    void refreshMediaTokenIfDue();
    // Prefetch ALL owned audio (recordings, sentence clues, everything) in
    // the background so study works fully offline. Throttled internally.
    prefetchAllAudio().catch(err =>
      console.error('[Sync] Full audio prefetch failed:', err)
    );

    // Tell the server how this device runs the app (installed? audio cached?)
    // so a tutor's setup checklist reflects reality. Throttled, never throws.
    void reportClientStateIfDue();
    // Active study time per day (docs/STUDY_SESSION.md "Time"). Throttled, never throws.
    void reportStudyTimeIfDue();
    // Usage analytics (docs/ANALYTICS.md): upload the queued events. Never throws.
    void flushAnalytics();

    // Study-state debug report (web vs Lab app due counts). Every 30 min at most.
    void import('./debugReport').then(m => m.sendDebugReportIfDue()).catch(() => {});
    // Video-call board pages, for the Lesson board offline. Every 30 min at most, never throws.
    void syncBoardPagesIfDue();
  }

  /**
   * Sync reader + grammar-lesson content and kick off the media prefetch
   * (images + TTS) in the background. Failures here never fail the outer
   * sync — this content is additive to the core deck/note/card data.
   */
  private async syncReaders(): Promise<void> {
    // The old Done-for-good marks made here before the update go up (never throws); the lesson sync
    // below recomputes every lesson's revision state from the merged history.
    await uploadRevisitEvents().catch(err => console.warn('[Sync] Revisit marks upload failed:', err));
    await uploadLessonDeletes().catch(err => console.warn('[Sync] Lesson deletes upload failed:', err));
    try {
      await syncReadersFromServer();
      prefetchReaderMedia().catch(err =>
        console.error('[Sync] Reader media prefetch failed:', err)
      );
      // Word chips for pages that don't have them yet (a few per sync, then hourly).
      void import('./readerWords')
        .then(m => m.backfillReaderWordsInSync())
        .catch(err => console.error('[Sync] Reader word chips backfill failed:', err));
    } catch (err) {
      console.error('[Sync] Reader sync failed:', err);
    }
    // Kick off today's story generation from the background sync too, not
    // just at session start — generation takes a few minutes, and a short
    // session could otherwise end before the story lands (it then silently
    // becomes tomorrow's reader). Idempotent server-side; throttled here
    // because sync runs frequently, and skipped entirely while today already
    // has a reader (ensureDailyReader's one-reader-a-day check).
    // A tutor account doesn't study: no daily story is generated for it.
    if (!isTutorAccountCached() && Date.now() - this.lastDailyReaderEnsure > SyncService.DAILY_READER_ENSURE_MS) {
      this.lastDailyReaderEnsure = Date.now();
      ensureDailyReader().catch(err =>
        console.error('[Sync] Daily reader kick-off failed:', err)
      );
    }
    // Grammar lessons are benched (GRAMMAR_LESSONS_ENABLED) — skipping the
    // sync also stops the /api/practice/upcoming call that kicks off
    // server-side exercise generation.
    if (GRAMMAR_LESSONS_ENABLED) {
      try {
        await syncGrammarLessons();
        prefetchGrammarMedia().catch(err =>
          console.error('[Sync] Grammar media prefetch failed:', err)
        );
      } catch (err) {
        console.error('[Sync] Grammar lesson sync failed:', err);
      }
    }
    try {
      await syncCustomLessons();
      prefetchCustomLessonMedia().catch(err =>
        console.error('[Sync] Custom lesson media prefetch failed:', err)
      );
      // describe_image pictures: hourly, the server writes ready ones into
      // this account's lessons / queues missing ones and pre-draws the
      // catalogue samples, whose pictures are then cached (services/lessonImages.ts).
      topUpLessonImagesIfDue().catch(err =>
        console.error('[Sync] Lesson picture top-up failed:', err)
      );
    } catch (err) {
      console.error('[Sync] Custom lesson sync failed:', err);
    }
    try {
      // Homework from the tutor: pass events up, assignments down (one-off
      // passes with due dates; docs/HOMEWORK.md). After the lessons, so a
      // freshly assigned lesson is already on the device.
      await syncHomework();
    } catch (err) {
      console.error('[Sync] Homework sync failed:', err);
    }
    try {
      // "Add to my long-term review" choices made offline (homework pass).
      const prefs = await uploadPendingNotePrefs();
      if (prefs.uploaded > 0) console.log('[Sync] Long-term choices sent:', prefs.uploaded);
    } catch (err) {
      console.error('[Sync] Long-term choice upload failed:', err);
    }
    try {
      // Cards flagged for the tutor while offline go up first, so a reply
      // can come back down with the notes below on a later sync.
      const flags = await uploadPendingCardFlags();
      if (flags.uploaded > 0) console.log('[Sync] Card flags posted:', flags.uploaded);
    } catch (err) {
      console.error('[Sync] Card flag upload failed:', err);
    }
    try {
      // 📝 Reader word recap: words switched to "Add to my long-term review" while offline.
      const recap = await flushRecapAdds();
      if (recap.sent > 0) console.log('[Sync] Reader recap words added:', recap.sent);
    } catch (err) {
      console.error('[Sync] Reader recap words failed:', err);
    }
    try {
      // "Too hard" / back a section presses in the audio-lesson player made offline (docs/AUDIO_LESSONS.md).
      const fb = await flushAudioLessonFeedback();
      if (fb.sent > 0) console.log('[Sync] Audio lesson feedback sent:', fb.sent);
    } catch (err) {
      console.error('[Sync] Audio lesson feedback upload failed:', err);
    }
    try {
      // Messages to Claude written offline (docs/CHAT.md "Claude thread view"); idempotent by client id.
      const claude = await flushClaudeOutbox();
      if (claude.sent > 0 || claude.failed > 0) console.log('[Sync] Claude messages sent:', claude.sent, 'refused:', claude.failed);
    } catch (err) {
      console.error('[Sync] Claude message upload failed:', err);
    }
    try {
      // 💬 Conversation-helper sessions saved offline (docs/CONVERSATION_HELPER.md); idempotent by client ids.
      const conv = await flushConversationSessions();
      if (conv.sent > 0) console.log('[Sync] Conversations saved:', conv.sent);
    } catch (err) {
      console.error('[Sync] Conversation upload failed:', err);
    }
    try {
      // 🤝 In-person games' recordings (docs/IN_PERSON_GAMES.md "Recording"); one PUT per game, replacing.
      const ip = await flushInPersonAudio();
      if (ip.sent > 0) console.log('[Sync] In-person recordings uploaded:', ip.sent);
    } catch (err) {
      console.error('[Sync] In-person recording upload failed:', err);
    }
    try {
      // 🎧 Tone ear answers (docs/TONES.md "Answers on the server"); idempotent by client id. Never throws.
      const tones = await flushToneEarOutbox();
      // 👂 Things you misheard: send what's new here, now and then take what's new there. Never throws.
      await syncMisheard();
      if (tones.sent > 0) console.log('[Sync] Tone ear answers uploaded:', tones.sent);
    } catch (err) {
      console.error('[Sync] Tone ear answer upload failed:', err);
    }
    try {
      // 🗺️ China map round results (docs/GEOGRAPHY.md "Progress"); idempotent by client id. Never throws.
      const geo = await flushGeographyOutbox();
      if (geo.sent > 0) console.log('[Sync] China map results uploaded:', geo.sent);
    } catch (err) {
      console.error('[Sync] China map result upload failed:', err);
    }
    try {
      // 🕘 "✓ Got it" on game feedback marked offline (docs/VIDEO_CALLS.md "Game history"); idempotent.
      const marks = await flushGameFeedbackMarks();
      if (marks.sent > 0) console.log('[Sync] Game feedback marks sent:', marks.sent);
    } catch (err) {
      console.error('[Sync] Game feedback marks failed:', err);
    }
    try {
      // In-app feedback written offline (docs/FEEDBACK.md); idempotent by client id.
      const feedback = await flushFeedback();
      if (feedback.sent > 0) console.log('[Sync] Feedback sent:', feedback.sent);
    } catch (err) {
      console.error('[Sync] Feedback upload failed:', err);
    }
    try {
      // Video-call recordings that didn't finish uploading during the call
      // (bad connection, closed tab): close pieces left open by a dead tab,
      // then push whatever is queued. The call on screen keeps its own pieces open.
      const onCall = /^\/calls\/([^/]+)\/?$/.exec(window.location.pathname)?.[1] ?? null;
      await closeOrphanPieces(onCall);
      const calls = await drainCallUploads();
      if (calls.sent > 0) console.log('[Sync] Call recording parts uploaded:', calls.sent, 'remaining:', calls.remaining);
    } catch (err) {
      console.error('[Sync] Call recording upload failed:', err);
    }
    try {
      // Tutor notes on my recordings ("second tone, not fourth") and replies
      // to my flagged cards: pulled down so the line on the card back shows
      // offline; local "seen" marks go up.
      await syncRecordingNotes();
      // Every note, seen ones too, for the Tutor notes page offline.
      await syncTutorNotes();
      // The tutor's model recordings ("▶ 明慧老师 says it") + my take beside each, so the card back
      // and the notes page play them offline (services/modelRecordings.ts).
      const [unseenNotes, allNotes] = await Promise.all([db.recordingNotes.toArray(), db.tutorNotes.toArray()]);
      prefetchModelRecordings([...unseenNotes, ...allNotes]).catch(err =>
        console.error('[Sync] Model recording prefetch failed:', err)
      );
    } catch (err) {
      console.error('[Sync] Recording notes sync failed:', err);
    }
    // The character sheet's dictionary records for the cards coming up (hourly; cheap once
    // cached), so tapping a character on the card back works offline (services/charDict.ts).
    prefetchQueueCharsIfDue().catch(err =>
      console.error('[Sync] Character dictionary prefetch failed:', err)
    );
    // Multiple-choice options of the coming typing cards, made ahead on the server and read back on the
    // next sync (services/mcPrefetch.ts), so a listen card rarely waits for its options.
    prefetchMcOptionsIfDue().catch(err =>
      console.error('[Sync] Multiple-choice prefetch failed:', err)
    );
    // 💬 Context mode's conversations, pictures and clips (docs/STUDY_SESSION.md "Context mode").
    void syncContextScenes().catch(err => console.warn('[Sync] Context scenes failed:', err));
    // 🎧 Real voices of the coming cards and the active homework: searches + the listening cards' question
    // clips kept on the device (services/realVoicesPrefetch.ts; only with the setting on).
    prefetchRealVoicesIfDue().catch(err =>
      console.error('[Sync] Real voices prefetch failed:', err)
    );
    try {
      // Sentence sets are text-only here; their audio comes down with the
      // full audio prefetch (they're in the audio manifest).
      await syncSentenceSets();
      // Then queue generation for notes that still have no set, upcoming
      // cards first, so study rarely has to wait on one. Throttled internally.
      const topUp = await topUpSentenceSets();
      if (topUp) {
        console.log('[Sync] Sentence sets queued:', topUp.queued, 'remaining:', topUp.remaining);
      }
    } catch (err) {
      console.error('[Sync] Sentence set sync failed:', err);
    }
  }

  /**
   * Perform an incremental sync - fetches only changes since last sync
   * If a sync is already in progress, waits for it then syncs again
   */
  async incrementalSync(): Promise<void> {
    if (this.isSyncing) {
      await this.waitForSync();
      if (this.isSyncing) {
        return;
      }
    }

    const syncMeta = await getSyncMeta();
    if (!syncMeta?.last_incremental_sync) {
      // No previous sync, do a full sync instead
      return this.fullSync();
    }

    this.notifySyncListeners(true);
    this.notifyProgress({ phase: 'starting', message: 'Checking for updates...' });
    const startTime = Date.now();
    const replay = !hasReplayedTombstones();
    const since = replay ? Math.min(syncMeta.last_incremental_sync, TOMBSTONES_START) : syncMeta.last_incremental_sync;
    this.syncPromise = this._doIncrementalSync(since);

    try {
      await this.syncPromise;
      if (replay) markTombstonesReplayed();
      this.logSync('incremental', startTime, 'success', this.lastSyncDetails);
    } catch (err) {
      console.error('[Sync] Incremental sync failed:', err);
      this.notifyProgress(null);
      this.logSync('incremental', startTime, 'error', {}, err);
      throw err;
    } finally {
      this.syncPromise = null;
      this.notifySyncListeners(false);
    }
  }

  private async _doIncrementalSync(since: number): Promise<void> {
    this.lastSyncDetails = {};
    this.notifyProgress({ phase: 'decks', message: 'Fetching changes...' });
    // Bumps made offline go up first, so the list that comes back already has them.
    await uploadPendingBumps();
    await uploadPendingHolds();
    await uploadPendingForgets();
    await uploadPendingUpNext();
    await pushDailyPlan();
    // Practice per example sentence (offline events, both ways); never holds the sync up.
    void syncSentencePractice().catch(err => console.warn('[Sync] Sentence practice failed:', err));
    const response = await fetch(`${API_PATH}/sync/changes?since=${since}`, {
      headers: getAuthHeaders(),
    });

    if (!response.ok) {
      if (response.status === 404) {
        // Endpoint not available, fall back to full sync
        return this.fullSync();
      }
      throw new Error('Failed to fetch sync changes');
    }

    const changes: SyncChangesResponse = await response.json();
    // The study queue and Home counts read this mirror: the tutor's numbers apply the same day.
    if (changes.study_budget) writeStudyBudget(changes.study_budget);
    // "Order new cards by": which new words come first, offline too.
    if (changes.new_card_order) writeNewCardOrder(changes.new_card_order);
    // "New day starts at": which study day it is (services/studyDay.ts), offline too.
    if ('day_rollover_hour' in changes) writeDayRolloverHour(changes);
    // "Example sentence style": shown by Settings offline (the server writes the sentences).
    if ('sentence_style' in changes) writeSentenceStyle(changes);
    // "Tone check": how spoken answers are judged, offline too.
    if ('tone_check' in changes) writeToneCheckMode(changes);
    // "Listening speed": how fast stored card clips play, offline too.
    if ('listening_speed' in changes) writeListeningSpeed(changes as { listening_speed?: unknown });
    // Folders (decks / lessons / readers): a short list, replaced whole.
    if (changes.folders) await replaceLocalFolders(changes.folders).catch(err => console.error('[Sync] Folders failed:', err));
    // "⚡ Study it today": the server's pocket, this device's pending changes on top.
    if (Array.isArray(changes.bumps)) await replaceLocalBumps(changes.bumps).catch(err => console.error('[Sync] Bumps failed:', err));
    // Suspend & snooze: the server's holds, this device's pending changes on top.
    if (Array.isArray(changes.card_holds)) await replaceLocalHolds(changes.card_holds).catch(err => console.error('[Sync] Holds failed:', err));
    if (typeof changes.bury_siblings === 'boolean') writeBurySiblings(changes.bury_siblings);
    if (typeof changes.skip_handwriting === 'boolean') writeSkipHandwriting(changes.skip_handwriting);
    if (typeof changes.revision_box_minutes === 'number') writeRevisionBoxMinutes(changes.revision_box_minutes);
    if (typeof changes.stack_revisions_a_day === 'number') writeStackRevisions(changes.stack_revisions_a_day);
    if (typeof changes.mini_goal === 'number') writeMiniGoal(changes.mini_goal);
    writeDailyPlan(changes);
    // "Forget this card": the server's forgets, this device's pending ones on top; changed cards replayed.
    if (Array.isArray(changes.card_forgets)) await replaceLocalForgets(changes.card_forgets).catch(err => console.error('[Sync] Forgets failed:', err));
    // "Up next": the server's list, unless a change made here is still waiting.
    if (Array.isArray(changes.up_next)) await replaceLocalUpNext(changes.up_next).catch(err => console.error('[Sync] Up next failed:', err));
    // The old Done-for-good marks (a retire = done forever; shared/study/lessonRevision.ts).
    if (Array.isArray(changes.revisit_events)) await replaceLocalRevisitEvents(changes.revisit_events).catch(err => console.error('[Sync] Revisit events failed:', err));
    const insertedCardIds: string[] = [];
    this.lastSyncDetails.decks_synced = changes.decks.length;
    this.lastSyncDetails.notes_synced = changes.notes.length;
    this.lastSyncDetails.cards_synced = changes.cards.length;
    const currentSyncMeta = await getSyncMeta();

    // Apply deletions first (decks take their notes and cards with them; the
    // server only tombstones decks and notes — see deleted_items). A note this
    // response places in a live deck was moved out of the deleted one first
    // (merge words into another deck, then delete the old deck): it stays, with
    // its cards — 40 Core Homework words vanished from a browser on 27 Sep.
    const spareNoteIds = movedToLiveDecks(changes);
    await removeDecksLocally(changes.deleted.deck_ids, spareNoteIds);
    await removeNotesLocally(changes.deleted.note_ids);
    if (changes.deleted.deck_ids.length || changes.deleted.note_ids.length) {
      console.log('[Sync] Removed', changes.deleted.deck_ids.length, 'deleted decks and', changes.deleted.note_ids.length, 'deleted notes');
    }
    // Decks the server no longer has but never tombstoned (deleted before
    // tombstones existed): an incremental sync would otherwise keep them forever.
    if (changes.live_deck_ids) {
      const ghosts = findGhostDecks(await db.decks.toArray(), changes.live_deck_ids, changes.live_deck_ids_at);
      if (ghosts.length > 0) {
        console.log('[Sync] Removing', ghosts.length, 'decks the server no longer has:', ghosts);
        await removeDecksLocally(ghosts, spareNoteIds);
        this.lastSyncDetails.ghost_decks_removed = ghosts.length;
      }
    }

    await db.transaction('rw', [db.decks, db.notes, db.cards, db.syncMeta, db.pendingNotePrefs], async () => {
      if (changes.deleted.card_ids.length > 0) {
        await db.cards.bulkDelete(changes.deleted.card_ids);
      }

      // A delete made on this device after the server built this response
      // must not be undone by it.
      changes.decks = changes.decks.filter(d => !wasRemovedLocally('deck', d.id));
      changes.notes = changes.notes.filter(n => !wasRemovedLocally('note', n.id) && !wasRemovedLocally('deck', n.deck_id));
      changes.cards = changes.cards.filter(c => !wasRemovedLocally('note', c.note_id));

      // Apply updates/inserts
      if (changes.decks.length > 0) {
        await db.decks.bulkPut(changes.decks.map(d => deckToLocal(d)));
      }
      if (changes.notes.length > 0) {
        await db.notes.bulkPut(changes.notes.map(n => noteToLocal(n)));
        // A note he just added counts as "his" for "A word you haven't studied" from the next sentence on.
        noteWordsAdded(changes.notes.map(n => n.hanzi ?? ''));
        await applyPendingNotePrefs();

        // When notes are updated, their deck_id may have changed (e.g., moved between decks).
        // Update deck_id on local cards to match the note's current deck_id.
        // This only touches deck_id, not scheduling state.
        for (const note of changes.notes) {
          const noteLocal = noteToLocal(note);
          const cardsForNote = await db.cards.where('note_id').equals(noteLocal.id).toArray();
          for (const card of cardsForNote) {
            if (card.deck_id !== noteLocal.deck_id) {
              console.log('[Sync] Updating card deck_id:', card.id, 'from', card.deck_id, 'to', noteLocal.deck_id);
              await db.cards.update(card.id, { deck_id: noteLocal.deck_id });
            }
          }
        }
      }
      if (changes.cards.length > 0) {
        // IMPORTANT: Only INSERT new cards, don't update existing ones!
        // Card scheduling state (queue, interval, ease_factor, etc.) is computed from
        // local review events, not synced from server. Overwriting would clobber progress.

        // Get existing card IDs to skip
        const existingCardIds = new Set(
          (await db.cards.where('id').anyOf(changes.cards.map(c => c.id)).toArray()).map(c => c.id)
        );

        // Filter to only new cards
        const newCards = changes.cards.filter(c => !existingCardIds.has(c.id));

        if (newCards.length > 0) {
          // Need to get deck_id for each card from notes
          const cardsByNote = new Map<string, SyncCard[]>();
          for (const card of newCards) {
            const existing = cardsByNote.get(card.note_id) || [];
            existing.push(card);
            cardsByNote.set(card.note_id, existing);
          }

          const noteIds = Array.from(cardsByNote.keys());
          const notes = await db.notes.where('id').anyOf(noteIds).toArray();
          const noteToDeck = new Map(notes.map(n => [n.id, n.deck_id]));

          const localCards: LocalCard[] = [];
          for (const card of newCards) {
            const deckId = noteToDeck.get(card.note_id);
            if (deckId) {
              localCards.push(cardToLocal(card, deckId));
            } else {
              console.warn('[Sync] Could not find deck_id for card:', card.id);
            }
          }

          if (localCards.length > 0) {
            console.log('[Sync] Inserting new cards only:', localCards.length, '(skipped', existingCardIds.size, 'existing)');
            await db.cards.bulkPut(localCards);
            insertedCardIds.push(...localCards.map(c => c.id));
          }
        } else {
          console.log('[Sync] All', changes.cards.length, 'cards already exist locally, skipping to preserve scheduling state');
        }
      }

      await updateSyncMeta({
        id: 'sync_state',
        last_incremental_sync: new Date(changes.server_time).getTime(),
        user_id: currentSyncMeta?.user_id || null,
        last_full_sync: currentSyncMeta?.last_full_sync || null,
      });
    });

    // New cards may already have events on this device (reviewed here or
    // downloaded earlier while the card was missing) — derive their state.
    await recomputeCardsWithEvents(insertedCardIds);

    // Pre-cache audio for new/updated notes in background
    if (changes.notes.length > 0) {
      const audioUrls = changes.notes
        .map(n => n.audio_url)
        .filter((url): url is string => !!url);
      if (audioUrls.length > 0) {
        preCacheAudio(audioUrls).catch(err =>
          console.error('[Sync] Audio pre-cache failed:', err)
        );
      }
    }

    // Sync graded readers (content + pages) so they can be studied offline
    await this.syncReaders();

    void refreshMediaTokenIfDue();
    // Prefetch ALL owned audio in the background (throttled internally)
    prefetchAllAudio().catch(err =>
      console.error('[Sync] Full audio prefetch failed:', err)
    );

    // Device report for the tutor's setup checklist (throttled, never throws).
    void reportClientStateIfDue();
    // Active study time per day (docs/STUDY_SESSION.md "Time"). Throttled, never throws.
    void reportStudyTimeIfDue();
    // Usage analytics (docs/ANALYTICS.md): upload the queued events. Never throws.
    void flushAnalytics();
    void import('./debugReport').then(m => m.sendDebugReportIfDue()).catch(() => {});
    void syncBoardPagesIfDue();
    // Chat listening mode: the setting, and the clips of recent messages so a tap plays offline (never throws).
    void import('./chatListening').then(async m => {
      await m.refreshChatListening();
      await m.prefetchChatClipsInSync();
    }).catch(() => {});
  }

  /**
   * Check if local database needs a full sync
   */
  async needsFullSync(): Promise<boolean> {
    const syncMeta = await getSyncMeta();
    if (!syncMeta?.last_full_sync) {
      return true;
    }

    // Also check if local DB is empty
    const deckCount = await db.decks.count();
    return deckCount === 0;
  }

  /**
   * Sync review events (event-sourced architecture)
   * Uploads unsynced events and downloads new events from server
   */
  async syncEvents(): Promise<{ uploaded: number; downloaded: number; recordings_uploaded: number; errors: string[] }> {
    const token = getAuthToken();

    // Push review deletions queued by Undo first, so an undone event can't
    // linger on the server and be re-downloaded later.
    const deletionResult = await processPendingReviewDeletions(token);

    // Upload unsynced events
    this.notifyProgress({ phase: 'events-up', message: 'Uploading reviews...' });
    const uploadResult = await syncReviewEvents(token);
    if (uploadResult.synced > 0) {
      this.notifyProgress({ phase: 'events-up', message: `Uploaded ${uploadResult.synced} reviews` });
    }

    // Download new events from server
    this.notifyProgress({ phase: 'events-down', message: 'Downloading reviews...' });
    const downloadResult = await downloadReviewEvents(token);
    if (downloadResult.downloaded > 0) {
      this.notifyProgress({ phase: 'events-down', message: `Downloaded ${downloadResult.downloaded} reviews` });
    }

    // Reader review events (same event-sourced model, separate endpoint)
    const readerUpload = await syncReaderReviewEvents(token);
    const readerDownload = await downloadReaderReviewEvents(token);

    // Grammar completion events (idempotent server-side by event id)
    try {
      await uploadGrammarCompletions();
    } catch (err) {
      console.error('[Sync] Grammar completion upload failed:', err);
    }

    // "Done for good" / "Bring back" on lessons and readers (idempotent by id)
    await uploadRevisitEvents().catch(err => console.error('[Sync] Revisit event upload failed:', err));
    await uploadLessonDeletes().catch(err => console.warn('[Sync] Lesson deletes upload failed:', err));

    // Custom lesson completion events (same idempotent pattern)
    try {
      await uploadCustomLessonCompletions();
      // Recordings from lesson attempts go up after their attempts.
      await uploadLessonAttemptMedia();
    } catch (err) {
      console.error('[Sync] Custom lesson completion upload failed:', err);
    }

    // Picture hunts: plays up (idempotent by id), finished hunts cached for offline play
    try {
      await syncPictureHunts();
    } catch (err) {
      console.error('[Sync] Picture hunt sync failed:', err);
    }

    // Upload pending recordings
    let recordingsUploaded = 0;
    const pendingRecordings = await getPendingRecordings();
    if (pendingRecordings.length > 0) {
      this.notifyProgress({ phase: 'recordings', message: `Uploading ${pendingRecordings.length} recording(s)...` });
      for (const recording of pendingRecordings) {
        try {
          // Look up the review event to get the card_id
          const reviewEvent = await db.reviewEvents.get(recording.id);
          if (reviewEvent) {
            await uploadRecording(reviewEvent.card_id, recording.blob);
            await markRecordingUploaded(recording.id);
            recordingsUploaded++;
            console.log('[Sync] Uploaded recording for review:', recording.id);
          } else {
            console.warn('[Sync] No review event found for recording:', recording.id);
            // Mark as uploaded anyway to prevent retrying forever
            await markRecordingUploaded(recording.id);
          }
        } catch (error) {
          console.error('[Sync] Failed to upload recording:', recording.id, error);
          // Don't mark as uploaded — will retry on next sync
        }
      }
    }

    // Clean up old uploaded recordings
    this.notifyProgress({ phase: 'cleanup', message: 'Cleaning up...' });
    await cleanupUploadedRecordings();

    return {
      uploaded: uploadResult.synced + readerUpload.synced,
      downloaded: downloadResult.downloaded + readerDownload.downloaded,
      recordings_uploaded: recordingsUploaded,
      errors: [
        ...deletionResult.errors,
        ...uploadResult.errors,
        ...downloadResult.errors,
        ...readerUpload.errors,
        ...readerDownload.errors,
      ],
    };
  }

  /**
   * Sync everything - review events + deck/note/card data
   * Called when coming online or periodically
   */
  async syncInBackground(): Promise<void> {
    if (this.isSyncing) {
      this.syncAgain = true;
      return;
    }

    const startTime = Date.now();
    const details: SyncLogEntry['details'] = {};

    try {
      if (navigator.onLine) {
        this.notifyProgress({ phase: 'starting', message: 'Starting sync...' });

        // Sync review events (event-sourced architecture)
        const eventResult = await this.syncEvents();
        details.events_uploaded = eventResult.uploaded;
        details.events_downloaded = eventResult.downloaded;
        details.recordings_uploaded = eventResult.recordings_uploaded;

        // Sync deck/note/card data. Once per refresh version a full sync instead:
        // it brings back notes an older incremental sync dropped (see
        // movedToLiveDecks) — nothing incremental ever would.
        if (needsFullRefresh()) {
          await this.fullSync();
          markFullRefreshed();
        } else {
          await this.incrementalSync();
        }
        // Merge incremental details
        Object.assign(details, this.lastSyncDetails);

        // Every card row = the replay of its events: once per repair version,
        // then daily (review-events.ts). Fixes rows an older build left drifting.
        // Skipped when the event download failed: a card whose events did not
        // arrive must not be re-derived without them (it is, next sync).
        if (eventResult.errors.length === 0) await repairCardStatesIfDue();

        this.notifyProgress({ phase: 'done', message: 'Sync complete' });
        this.logSync('background', startTime, 'success', details);
      }
    } catch (error) {
      console.error('[Sync] Background sync failed:', error);
      this.notifyProgress(null);
      this.logSync('background', startTime, 'error', details, error);
    }
  }

  /**
   * Force a fresh sync - clears local data and does full sync
   * WARNING: This deletes all local data including unsynced review events!
   */
  async forceFreshSync(): Promise<void> {
    await clearAllData();
    await this.fullSync();
  }

  /**
   * Force a full resync without losing local data.
   * Resets sync timestamps so the next sync fetches all data from server,
   * but preserves local review events and other data.
   */
  async forceFullResync(): Promise<void> {
    console.log('[SyncService] Forcing full resync (preserving local data)...');
    await resetSyncTimestamps();
    await this.fullSync();
  }

  /**
   * Comprehensive sync — the one button that does everything the scattered
   * recovery actions (Force Full Sync / Fix Card States / Reconcile Events)
   * used to do, in the right order:
   * 1. Two-way event reconciliation: ALL local events uploaded (server dedups
   *    by id — heals uploads that were lost), download cursor rewound to the
   *    epoch and the full history re-downloaded (local dedup — heals skipped
   *    events).
   * 2. Server-side card state recompute (refreshes the server's cached view).
   * 3. Regular event sync: uploads pending recordings, cleanup.
   * 4. Full deck/note/card refresh from the server.
   * 5. Local full-replay recompute of EVERY card (also drops stale
   *    checkpoints, so the corrected state sticks).
   */
  async deepSync(): Promise<{
    events_local: number;
    events_uploaded: number;
    events_orphaned: number;
    events_downloaded: number;
    recordings_uploaded: number;
    cards_recomputed: number;
    errors: string[];
  }> {
    const errors: string[] = [];
    // The sync badge only renders while isSyncing — hold it for the whole run
    this.notifySyncListeners(true);

    // Forwards fine-grained progress from the long stages to the sync badge
    const report = (phase: SyncProgress['phase']) =>
      (message: string, current?: number, total?: number) =>
        this.notifyProgress({ phase, message, current, total });

    try {
      this.notifyProgress({ phase: 'starting', message: 'Reconciling reviews with server...' });
      const reconcile = await reconcileAllEvents(getAuthToken(), report('events-up'));
      errors.push(...reconcile.errors);

      this.notifyProgress({ phase: 'events-up', message: 'Refreshing server card states...' });
      try {
        await recomputeCardStates();
      } catch (err) {
        errors.push(`Server recompute failed: ${err instanceof Error ? err.message : err}`);
      }

      // Recordings upload + cleanup (events themselves were just reconciled)
      const events = await this.syncEvents();
      errors.push(...events.errors);

      this.notifyProgress({ phase: 'decks', message: 'Refreshing decks and notes...' });
      await resetSyncTimestamps();
      await this.fullSync();
      // fullSync clears the syncing flag in its finally — re-assert for the last stage
      this.notifySyncListeners(true);

      this.notifyProgress({ phase: 'cards', message: 'Recomputing all card states...' });
      const cardFix = await fixAllCardStates(report('cards'));
      errors.push(...cardFix.errors);

      this.notifyProgress({ phase: 'done', message: 'Full sync complete' });

      return {
        events_local: reconcile.local_events,
        events_uploaded: reconcile.uploaded_to_server,
        events_orphaned: reconcile.orphaned,
        events_downloaded: reconcile.downloaded,
        recordings_uploaded: events.recordings_uploaded,
        cards_recomputed: cardFix.fixed,
        errors,
      };
    } finally {
      this.notifySyncListeners(false);
    }
  }

  get isSyncingNow(): boolean {
    return this.isSyncing;
  }

  /**
   * Fetch specific decks by ID and save them to local IndexedDB.
   * Used when the API returns decks that aren't in local cache — these decks may
   * not appear in incremental sync because their updated_at predates the last sync.
   */
  async syncSpecificDecks(deckIds: string[]): Promise<void> {
    if (deckIds.length === 0) return;
    console.log('[Sync] Fetching', deckIds.length, 'missing decks by ID');

    for (const deckId of deckIds) {
      if (wasRemovedLocally('deck', deckId)) continue;
      try {
        const response = await fetch(`${API_PATH}/decks/${deckId}`, {
          headers: getAuthHeaders(),
        });
        if (!response.ok) {
          console.warn('[Sync] Failed to fetch missing deck:', deckId, response.status);
          continue;
        }
        const deck = await response.json() as DeckWithNotesAndCards;
        if (wasRemovedLocally('deck', deckId)) continue;
        const refetchedCardIds: string[] = [];

        await db.transaction('rw', [db.decks, db.notes, db.cards, db.pendingNotePrefs], async () => {
          await db.decks.put(deckToLocal(deck));

          for (const note of deck.notes) {
            const { cards, ...noteData } = note as NoteWithCards;
            await db.notes.put(noteToLocal(noteData as Note));

            if (cards) {
              for (const card of cards) {
                const existing = await db.cards.get(card.id);
                if (!existing) {
                  await db.cards.put(cardToLocal(card, deck.id));
                  refetchedCardIds.push(card.id);
                }
              }
            }
          }
          await applyPendingNotePrefs();
        });

        // A deck that was dropped and fetched again brings its cards back as
        // NEW while their review events are still here — replay them.
        await recomputeCardsWithEvents(refetchedCardIds);
        console.log('[Sync] Saved missing deck:', deckId);
      } catch (err) {
        console.error('[Sync] Error fetching missing deck:', deckId, err);
      }
    }

    // A deck that arrived this way is usually one a tutor just shared — get
    // its audio onto the device straight away rather than on the next
    // throttled run.
    prefetchAllAudio({ force: true }).catch(err =>
      console.error('[Sync] Audio prefetch after deck fetch failed:', err)
    );
  }

  /**
   * Fix all card states by recomputing from review events.
   * Use this to recover from sync corruption where card scheduling
   * state doesn't match the review event history.
   */
  async fixAllCardStates(): Promise<{ total: number; fixed: number; errors: string[] }> {
    console.log('[SyncService] Starting card state recovery...');
    const result = await fixAllCardStates();
    console.log('[SyncService] Card state recovery complete:', result);
    return result;
  }
}

// Export singleton instance
export const syncService = new SyncService();
