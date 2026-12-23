import {
  Deck,
  Note,
  Card,
  StudySession,
  CardReview,
  NoteWithCards,
  DeckWithNotes,
  CardWithNote,
  CardQueue,
  QueueCounts,
  Rating,
  GradedReader,
  ReaderPage,
  GradedReaderWithPages,
  VocabularyItem,
  DifficultyLevel,
  NoteAudioRecording,
  AppNotification,
  NotificationType,
  CoachConversation,
  CoachMessage,
  NoteSentence,
} from '../types';
import { syncCardSentences } from './card-sentence';
import { generateId, CARD_TYPES } from '../services/cards';
import { noteCopyValues } from '../services/note-copy';
import { parseReaderWords } from '@shared/reader/words';
import { CONTRIVED_SENTENCE_FOCUSES } from '@shared/study/sentenceFocus';
import { inStudyDaySql, inStudyDaySqlParams } from '@shared/study/studyDay';
import { loadUserStudyDaySql } from '../services/study-day';
import { serverStudyQueue } from '../services/study-queue';
import { MASTERED_CARD_SQL } from '@shared/progress/cardSql';
import { DECK_SETTING_KEYS, DEFAULT_STUDY_BUDGET, moveInOrder, sortDecksForQueue, studyBudgetInfo, type DeckSettings as DeckSettingsRow, type QueueMove, type StudyBudget, type StudyBudgetInfo, type StudyBudgetRow, type StudyBudgetUpdate } from '@shared/decks';
import { DeckSettings, DEFAULT_DECK_SETTINGS, parseLearningSteps, SchedulerResult } from '../services/anki-scheduler';
import type { GrammarPoint } from '../services/practice';
import { touchThreadStatement } from '../services/claude-agent/store';

// Default for new cards per day (not part of FSRS scheduling)
const DEFAULT_NEW_CARDS_PER_DAY = 30;

// ============ Review Events (Event-Sourced Architecture) ============

export interface ReviewEvent {
  id: string;
  card_id: string;
  user_id: string;
  rating: Rating;
  time_spent_ms: number | null;
  user_answer: string | null;
  recording_url: string | null;
  reviewed_at: string;
  created_at: string;
  // Snapshot for debugging (not used for computation)
  snapshot_queue: number | null;
  snapshot_ease: number | null;
  snapshot_interval: number | null;
  snapshot_next_review_at: string | null;
}

export interface CardCheckpoint {
  card_id: string;
  checkpoint_at: string;
  event_count: number;
  queue: number;
  learning_step: number;
  ease_factor: number;
  interval: number;
  repetitions: number;
  next_review_at: string | null;
  due_timestamp: number | null;
  updated_at: string;
}

/**
 * Create a review event (for dual-write during migration)
 */
export async function createReviewEvent(
  db: D1Database,
  cardId: string,
  userId: string,
  rating: Rating,
  reviewedAt: string,
  timeSpentMs?: number,
  userAnswer?: string,
  recordingUrl?: string,
  snapshot?: {
    queue: number;
    ease_factor: number;
    interval: number;
    next_review_at: string | null;
  }
): Promise<ReviewEvent> {
  const id = generateId();

  await db.prepare(`
    INSERT INTO review_events (
      id, card_id, user_id, rating, time_spent_ms, user_answer, recording_url, reviewed_at,
      snapshot_queue, snapshot_ease, snapshot_interval, snapshot_next_review_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    cardId,
    userId,
    rating,
    timeSpentMs || null,
    userAnswer || null,
    recordingUrl || null,
    reviewedAt,
    snapshot?.queue ?? null,
    snapshot?.ease_factor ?? null,
    snapshot?.interval ?? null,
    snapshot?.next_review_at ?? null
  ).run();

  const event = await db.prepare('SELECT * FROM review_events WHERE id = ?')
    .bind(id)
    .first<ReviewEvent>();

  if (!event) throw new Error('Failed to create review event');
  return event;
}

/**
 * Create multiple review events in a batch (for sync upload)
 */
export async function createReviewEventsBatch(
  db: D1Database,
  events: Array<{
    id: string;
    card_id: string;
    user_id: string;
    rating: Rating;
    reviewed_at: string;
    time_spent_ms?: number;
    user_answer?: string;
    recording_url?: string;
  }>
): Promise<{ created: number; skipped: number }> {
  let created = 0;
  let skipped = 0;

  // INSERT OR IGNORE via db.batch: one D1 call per chunk instead of two
  // queries per event, so large reconcile uploads stay under the Workers
  // subrequest cap. Duplicates are skipped by the primary key (changes = 0).
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO review_events (
      id, card_id, user_id, rating, time_spent_ms, user_answer, recording_url, reviewed_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const CHUNK_SIZE = 100;
  for (let i = 0; i < events.length; i += CHUNK_SIZE) {
    const chunk = events.slice(i, i + CHUNK_SIZE);
    try {
      const results = await db.batch(chunk.map(event =>
        stmt.bind(
          event.id,
          event.card_id,
          event.user_id,
          event.rating,
          event.time_spent_ms || null,
          event.user_answer || null,
          event.recording_url || null,
          event.reviewed_at
        )
      ));
      for (const r of results) {
        if (r.meta.changes > 0) {
          created++;
        } else {
          skipped++;
        }
      }
    } catch (err) {
      console.error('[createReviewEventsBatch] Batch insert failed at offset', i, err);
      skipped += chunk.length;
    }
  }

  return { created, skipped };
}

/**
 * Get review events for a user since a given timestamp
 */
export async function getReviewEventsSince(
  db: D1Database,
  userId: string,
  since: string,
  limit: number = 1000,
  afterId: string = ''
): Promise<ReviewEvent[]> {
  // Tuple cursor (created_at, id): batch uploads insert many events with the
  // same created_at second, so a plain created_at > ? cursor would skip events
  // that share the second at a page boundary.
  const result = await db.prepare(`
    SELECT * FROM review_events
    WHERE user_id = ? AND (created_at > ? OR (created_at = ? AND id > ?))
    ORDER BY created_at ASC, id ASC
    LIMIT ?
  `).bind(userId, since, since, afterId, limit).all<ReviewEvent>();

  return result.results;
}

// ============ Reader Review Events ============

// Readers follow the same event-sourced FSRS model as cards, in their own
// table (review_events.card_id has a FK to cards).
export interface ReaderReviewEvent {
  id: string;
  reader_id: string;
  user_id: string;
  rating: Rating;
  time_spent_ms: number | null;
  reviewed_at: string;
  created_at: string;
}

/**
 * Batch-insert reader review events, deduplicating by id.
 * Mirrors createReviewEventsBatch: INSERT OR IGNORE via db.batch.
 */
export async function createReaderReviewEventsBatch(
  db: D1Database,
  events: Array<{
    id: string;
    reader_id: string;
    user_id: string;
    rating: Rating;
    reviewed_at: string;
    time_spent_ms?: number | null;
  }>
): Promise<{ created: number; skipped: number }> {
  let created = 0;
  let skipped = 0;

  const stmt = db.prepare(`
    INSERT OR IGNORE INTO reader_review_events (
      id, reader_id, user_id, rating, time_spent_ms, reviewed_at
    )
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const CHUNK_SIZE = 100;
  for (let i = 0; i < events.length; i += CHUNK_SIZE) {
    const chunk = events.slice(i, i + CHUNK_SIZE);
    try {
      const results = await db.batch(chunk.map(event =>
        stmt.bind(
          event.id,
          event.reader_id,
          event.user_id,
          event.rating,
          event.time_spent_ms ?? null,
          event.reviewed_at
        )
      ));
      for (const r of results) {
        if (r.meta.changes > 0) created++;
        else skipped++;
      }
    } catch (err) {
      console.error('[createReaderReviewEventsBatch] Batch insert failed at offset', i, err);
      skipped += chunk.length;
    }
  }

  return { created, skipped };
}

/**
 * Page through a user's reader review events for sync.
 * Same tuple cursor (created_at, id) as getReviewEventsSince.
 */
export async function getReaderReviewEventsSince(
  db: D1Database,
  userId: string,
  since: string,
  limit: number = 1000,
  afterId: string = ''
): Promise<ReaderReviewEvent[]> {
  const result = await db.prepare(`
    SELECT * FROM reader_review_events
    WHERE user_id = ? AND (created_at > ? OR (created_at = ? AND id > ?))
    ORDER BY created_at ASC, id ASC
    LIMIT ?
  `).bind(userId, since, since, afterId, limit).all<ReaderReviewEvent>();

  return result.results;
}

/**
 * Get review events for a specific card
 */
export async function getCardReviewEvents(
  db: D1Database,
  cardId: string,
  userId: string
): Promise<ReviewEvent[]> {
  const result = await db.prepare(`
    SELECT * FROM review_events
    WHERE card_id = ? AND user_id = ?
    ORDER BY reviewed_at ASC
  `).bind(cardId, userId).all<ReviewEvent>();

  return result.results;
}

/**
 * Get or create a card checkpoint
 */
export async function getCardCheckpoint(
  db: D1Database,
  cardId: string
): Promise<CardCheckpoint | null> {
  return db.prepare('SELECT * FROM card_checkpoints WHERE card_id = ?')
    .bind(cardId)
    .first<CardCheckpoint>();
}

/**
 * Update or create a card checkpoint
 */
export async function upsertCardCheckpoint(
  db: D1Database,
  checkpoint: Omit<CardCheckpoint, 'updated_at'>
): Promise<void> {
  await db.prepare(`
    INSERT INTO card_checkpoints (
      card_id, checkpoint_at, event_count, queue, learning_step,
      ease_factor, interval, repetitions, next_review_at, due_timestamp
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(card_id) DO UPDATE SET
      checkpoint_at = excluded.checkpoint_at,
      event_count = excluded.event_count,
      queue = excluded.queue,
      learning_step = excluded.learning_step,
      ease_factor = excluded.ease_factor,
      interval = excluded.interval,
      repetitions = excluded.repetitions,
      next_review_at = excluded.next_review_at,
      due_timestamp = excluded.due_timestamp,
      updated_at = datetime('now')
  `).bind(
    checkpoint.card_id,
    checkpoint.checkpoint_at,
    checkpoint.event_count,
    checkpoint.queue,
    checkpoint.learning_step,
    checkpoint.ease_factor,
    checkpoint.interval,
    checkpoint.repetitions,
    checkpoint.next_review_at,
    checkpoint.due_timestamp
  ).run();
}

/**
 * Get sync metadata for a user
 */
export async function getSyncMetadata(
  db: D1Database,
  userId: string
): Promise<{ last_event_at: string | null; last_sync_at: string | null } | null> {
  return db.prepare('SELECT last_event_at, last_sync_at FROM sync_metadata WHERE user_id = ?')
    .bind(userId)
    .first();
}

/**
 * Update sync metadata for a user
 */
export async function updateSyncMetadata(
  db: D1Database,
  userId: string,
  lastEventAt: string
): Promise<void> {
  await db.prepare(`
    INSERT INTO sync_metadata (user_id, last_event_at, last_sync_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET
      last_event_at = excluded.last_event_at,
      last_sync_at = datetime('now')
  `).bind(userId, lastEventAt).run();
}

// ============ Decks ============

export async function getAllDecks(db: D1Database, userId: string): Promise<Deck[]> {
  const result = await db
    .prepare('SELECT * FROM decks WHERE user_id = ? ORDER BY updated_at DESC')
    .bind(userId)
    .all<Deck>();
  return result.results;
}

/** The user's source deck for a key (migration 0150), or null. */
export async function getSourceDeck(db: D1Database, userId: string, key: string): Promise<Deck | null> {
  return db
    .prepare('SELECT * FROM decks WHERE user_id = ? AND source_key = ?')
    .bind(userId, key)
    .first<Deck>();
}

export async function getDeckById(db: D1Database, id: string, userId: string): Promise<Deck | null> {
  return db
    .prepare('SELECT * FROM decks WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .first<Deck>();
}

export async function getDeckWithNotes(db: D1Database, id: string, userId: string): Promise<DeckWithNotes | null> {
  const deck = await getDeckById(db, id, userId);
  if (!deck) return null;

  const notes = await db
    .prepare('SELECT * FROM notes WHERE deck_id = ? ORDER BY created_at DESC')
    .bind(id)
    .all<Note>();

  return { ...deck, notes: notes.results };
}

// Extended type for notes with cards included
export interface NoteWithCardsInDeck extends Note {
  cards: Card[];
}

export interface DeckWithNotesAndCards extends Deck {
  notes: NoteWithCardsInDeck[];
}

export async function getDeckWithNotesAndCards(db: D1Database, id: string, userId: string): Promise<DeckWithNotesAndCards | null> {
  const deck = await getDeckById(db, id, userId);
  if (!deck) return null;

  const notes = await db
    .prepare('SELECT * FROM notes WHERE deck_id = ? ORDER BY created_at DESC')
    .bind(id)
    .all<Note>();

  // Get all cards for all notes (batch to avoid SQLite parameter limit of 999)
  const noteIds = notes.results.map(n => n.id);
  console.log(`[getDeckWithNotesAndCards] Fetching cards for ${noteIds.length} notes (batched)`);
  if (noteIds.length === 0) {
    return { ...deck, notes: [] };
  }

  // Batch queries to stay under D1's parameter limit (lower than standard SQLite's 999)
  const BATCH_SIZE = 100;
  const allCards: Card[] = [];

  for (let i = 0; i < noteIds.length; i += BATCH_SIZE) {
    const batch = noteIds.slice(i, i + BATCH_SIZE);
    const placeholders = batch.map(() => '?').join(',');
    const cards = await db
      .prepare(`SELECT * FROM cards WHERE note_id IN (${placeholders})`)
      .bind(...batch)
      .all<Card>();
    allCards.push(...cards.results);
  }

  // Group cards by note_id
  const cardsByNoteId: Record<string, Card[]> = {};
  for (const card of allCards) {
    if (!cardsByNoteId[card.note_id]) {
      cardsByNoteId[card.note_id] = [];
    }
    cardsByNoteId[card.note_id].push(card);
  }

  // Attach cards to notes
  const notesWithCards: NoteWithCardsInDeck[] = notes.results.map(note => ({
    ...note,
    cards: cardsByNoteId[note.id] || [],
  }));

  return { ...deck, notes: notesWithCards };
}

/**
 * Insert a deck row. `settings` must be complete: the content service
 * (services/content) is the only caller and fills it from the shared
 * DEFAULT_DECK_SETTINGS, so the D1 column defaults never decide a new deck.
 */
export async function createDeck(
  db: D1Database,
  userId: string,
  input: { name: string; description?: string | null; settings: DeckSettingsRow; study_priority: number; source_key?: string | null }
): Promise<Deck> {
  const id = generateId();
  const columns = ['id', 'user_id', 'name', 'description', 'study_priority', ...DECK_SETTING_KEYS];
  const values: (string | number | null)[] = [id, userId, input.name, input.description || null, input.study_priority, ...DECK_SETTING_KEYS.map(k => input.settings[k])];
  if (input.source_key) {
    // A source deck (migration 0150): UNIQUE (user_id, source_key) — a racing second insert fails.
    columns.push('source_key');
    values.push(input.source_key);
  }
  await db
    .prepare(`INSERT INTO decks (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
    .bind(...values)
    .run();

  const deck = await db
    .prepare('SELECT * FROM decks WHERE id = ?')
    .bind(id)
    .first<Deck>();
  if (!deck) throw new Error('Failed to create deck');
  return deck;
}

// ============ Deck queue order (study_priority: higher goes first) ============

export async function getDeckPriorityRange(db: D1Database, userId: string): Promise<{ min: number; max: number }> {
  const row = await db
    .prepare('SELECT COALESCE(MIN(study_priority), 0) AS lo, COALESCE(MAX(study_priority), 0) AS hi FROM decks WHERE user_id = ?')
    .bind(userId)
    .first<{ lo: number; hi: number }>();
  return { min: row?.lo ?? 0, max: row?.hi ?? 0 };
}

/** Put one of the user's decks at the top or bottom of their queue. Returns false if not theirs. */
export async function moveDeck(db: D1Database, userId: string, deckId: string, to: 'top' | 'bottom'): Promise<boolean> {
  const owned = await getDeckById(db, deckId, userId);
  if (!owned) return false;
  const range = await getDeckPriorityRange(db, userId);
  const priority = to === 'top' ? range.max + 1 : range.min - 1;
  await db
    .prepare("UPDATE decks SET study_priority = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
    .bind(priority, deckId, userId)
    .run();
  return true;
}

/**
 * Set the whole queue order: the first id gets the highest priority. Decks
 * not mentioned keep their priority (they sort after the ones given only if
 * they were already lower). Ignores ids that are not the user's.
 */
export async function reorderDecks(db: D1Database, userId: string, orderedIds: string[]): Promise<number> {
  if (orderedIds.length === 0) return 0;
  const statements = orderedIds.map((id, i) =>
    db
      .prepare("UPDATE decks SET study_priority = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
      .bind(orderedIds.length - i, id, userId)
  );
  const results = await db.batch(statements);
  return results.reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
}

export interface DeckQueueRow {
  id: string;
  name: string;
  study_priority: number;
  created_at: string;
}

/** The user's decks in study order (first = studied first). */
export async function listDeckQueue(db: D1Database, userId: string): Promise<DeckQueueRow[]> {
  const res = await db
    .prepare('SELECT id, name, COALESCE(study_priority, 0) AS study_priority, created_at FROM decks WHERE user_id = ?')
    .bind(userId)
    .all<DeckQueueRow>();
  const rows = res.results || [];
  return sortDecksForQueue(rows.map((d) => ({ d, priority: d.study_priority, createdAt: d.created_at }))).map((x) => x.d);
}

/**
 * Move one deck within the user's queue (top / up / down / bottom) and
 * return its new 1-based position. Null when the deck is not theirs.
 */
export async function moveDeckInQueue(
  db: D1Database,
  userId: string,
  deckId: string,
  to: QueueMove
): Promise<{ position: number; total: number } | null> {
  const queue = await listDeckQueue(db, userId);
  const ids = queue.map((d) => d.id);
  if (!ids.includes(deckId)) return null;
  const next = moveInOrder(ids, deckId, to);
  if (next !== ids) await reorderDecks(db, userId, next);
  return { position: next.indexOf(deckId) + 1, total: next.length };
}

// ============ Per-learner daily new-card budget ============

export async function getStudyBudget(db: D1Database, userId: string): Promise<StudyBudget> {
  const row = await db
    .prepare('SELECT new_cards_per_day, secondary_cards_per_day FROM users WHERE id = ?')
    .bind(userId)
    .first<{ new_cards_per_day: number | null; secondary_cards_per_day: number | null }>();
  return {
    new_cards_per_day: row?.new_cards_per_day ?? DEFAULT_STUDY_BUDGET.new_cards_per_day,
    secondary_cards_per_day: row?.secondary_cards_per_day ?? DEFAULT_STUDY_BUDGET.secondary_cards_per_day,
  };
}

/**
 * Change the budget (a number sets it, null resets it to the default, a missing key
 * leaves it) and record who did it: the learner themselves or their tutor.
 */
export async function setStudyBudget(db: D1Database, userId: string, update: StudyBudgetUpdate, setBy: string = userId): Promise<StudyBudgetInfo> {
  const sets: string[] = [];
  const values: (number | null | string)[] = [];
  if (update.new_cards_per_day !== undefined) { sets.push('new_cards_per_day = ?'); values.push(update.new_cards_per_day); }
  if (update.secondary_cards_per_day !== undefined) { sets.push('secondary_cards_per_day = ?'); values.push(update.secondary_cards_per_day); }
  if (update.pause_new_when_reviews_over !== undefined) { sets.push('pause_new_when_reviews_over = ?'); values.push(update.pause_new_when_reviews_over); }
  if (sets.length) {
    sets.push('study_budget_set_by = ?', 'study_budget_set_at = ?');
    values.push(setBy, new Date().toISOString());
    await db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...values, userId).run();
  }
  return getStudyBudgetInfo(db, userId);
}

/** The budget with who set it (shared/decks/tutor-budget.ts) — /auth/me, /sync/changes, the tutor's views. */
export async function getStudyBudgetInfo(db: D1Database, userId: string): Promise<StudyBudgetInfo> {
  const row = await db
    .prepare(
      `SELECT u.new_cards_per_day, u.secondary_cards_per_day, u.study_budget_set_by, u.study_budget_set_at,
              u.pause_new_when_reviews_over, s.name AS study_budget_set_by_name
       FROM users u LEFT JOIN users s ON s.id = u.study_budget_set_by
       WHERE u.id = ?`
    )
    .bind(userId)
    .first<StudyBudgetRow>();
  return studyBudgetInfo(row, userId);
}

export async function updateDeck(
  db: D1Database,
  id: string,
  userId: string,
  name?: string,
  description?: string
): Promise<Deck | null> {
  // Verify ownership first
  const existing = await getDeckById(db, id, userId);
  if (!existing) return null;

  const updates: string[] = [];
  const values: (string | null)[] = [];

  if (name !== undefined) {
    updates.push('name = ?');
    values.push(name);
  }
  if (description !== undefined) {
    updates.push('description = ?');
    values.push(description);
  }

  if (updates.length === 0) {
    return existing;
  }

  updates.push("updated_at = datetime('now')");
  values.push(id);

  await db
    .prepare(`UPDATE decks SET ${updates.join(', ')} WHERE id = ?`)
    .bind(...values)
    .run();

  return getDeckById(db, id, userId);
}

export async function deleteDeck(db: D1Database, id: string, userId: string): Promise<void> {
  // Only delete if user owns the deck
  const owned = await db.prepare('SELECT id FROM decks WHERE id = ? AND user_id = ?').bind(id, userId).first<{ id: string }>();
  if (!owned) return;
  const noteIds = (await db.prepare('SELECT id FROM notes WHERE deck_id = ?').bind(id).all<{ id: string }>()).results?.map(n => n.id) ?? [];
  await db.prepare('DELETE FROM decks WHERE id = ? AND user_id = ?').bind(id, userId).run();
  await recordDeletedItems(db, userId, 'deck', [id]);
  await recordDeletedItems(db, userId, 'note', noteIds);
}

// ============ Audio follows shared copies ============

/**
 * When a note's TTS clip arrives after the deck was already shared, the
 * student's copy (same hanzi, no clip yet) gets the same key. R2 keys are
 * shared between copies exactly as shareDeck does at share time, so a tutor
 * tool never has to wait for audio before sharing.
 */
export async function propagateNoteAudioToSharedCopies(db: D1Database, noteId: string): Promise<number> {
  const note = await db
    .prepare('SELECT id, deck_id, hanzi, audio_url, audio_provider, audio_voice, audio_model, audio_settings FROM notes WHERE id = ?')
    .bind(noteId)
    .first<{ id: string; deck_id: string; hanzi: string; audio_url: string | null; audio_provider: string | null; audio_voice: string | null; audio_model: string | null; audio_settings: string | null }>();
  if (!note?.audio_url) return 0;
  const shares = await db
    .prepare('SELECT target_deck_id FROM shared_decks WHERE source_deck_id = ?')
    .bind(note.deck_id)
    .all<{ target_deck_id: string }>();
  let updated = 0;
  for (const share of shares.results || []) {
    const res = await db
      .prepare("UPDATE notes SET audio_url = ?, audio_provider = ?, audio_voice = ?, audio_model = ?, audio_settings = ?, updated_at = datetime('now') WHERE deck_id = ? AND hanzi = ? AND audio_url IS NULL")
      .bind(note.audio_url, note.audio_provider, note.audio_voice, note.audio_model, note.audio_settings, share.target_deck_id, note.hanzi.trim())
      .run();
    updated += res.meta?.changes ?? 0;
  }
  return updated;
}

/** A tutor's note that a student's copy was made from, with its clips. */
export interface SharedSourceClips {
  audio_url: string | null;
  audio_provider: string | null;
  sentence_clue: string | null;
  sentence_clue_audio_url: string | null;
  sentence_clue_audio_provider: string | null;
}

/**
 * The source notes of a copy: notes with the same hanzi in every deck this deck was
 * copied from (`shared_decks.target_deck_id`). Empty for a deck that is nobody's copy.
 */
export async function findSharedSourceClips(db: D1Database, deckId: string, hanzi: string): Promise<SharedSourceClips[]> {
  const res = await db
    .prepare(
      `SELECT n.audio_url, n.audio_provider, n.sentence_clue, n.sentence_clue_audio_url, n.sentence_clue_audio_provider
         FROM shared_decks s JOIN notes n ON n.deck_id = s.source_deck_id
        WHERE s.target_deck_id = ? AND TRIM(n.hanzi) = ?
          AND (n.audio_url IS NOT NULL OR n.sentence_clue_audio_url IS NOT NULL)
        LIMIT 5`,
    )
    .bind(deckId, hanzi)
    .all<SharedSourceClips>();
  return res.results || [];
}

// ============ Deletion tombstones (offline clients drop these on sync) ============

export type DeletedItemKind = 'deck' | 'note';

/** Remember that these decks/notes are gone so /api/sync/changes can tell every device. */
export async function recordDeletedItems(db: D1Database, userId: string, kind: DeletedItemKind, itemIds: string[]): Promise<void> {
  if (itemIds.length === 0) return;
  const stmt = db.prepare('INSERT INTO deleted_items (id, user_id, kind, item_id) VALUES (?, ?, ?, ?)');
  // D1 batches are limited in size; 50 rows per batch keeps a big deck comfortable.
  for (let i = 0; i < itemIds.length; i += 50) {
    await db.batch(itemIds.slice(i, i + 50).map(itemId => stmt.bind(generateId(), userId, kind, itemId)));
  }
}

/**
 * Ids deleted since a SQLite datetime string ('YYYY-MM-DD HH:MM:SS'), grouped by kind.
 * Inclusive: `deleted_at` has whole seconds, so a tombstone written in the same second as
 * the caller's cursor must still be returned (re-sending one is harmless).
 */
export async function getDeletedItemsSince(
  db: D1Database,
  userId: string,
  sinceDate: string
): Promise<{ deck_ids: string[]; note_ids: string[] }> {
  const rows = await db
    .prepare('SELECT kind, item_id FROM deleted_items WHERE user_id = ? AND deleted_at >= ?')
    .bind(userId, sinceDate)
    .all<{ kind: DeletedItemKind; item_id: string }>();
  const deck_ids = new Set<string>();
  const note_ids = new Set<string>();
  for (const r of rows.results || []) (r.kind === 'deck' ? deck_ids : note_ids).add(r.item_id);
  return { deck_ids: [...deck_ids], note_ids: [...note_ids] };
}

// ============ Notes ============

export async function getNoteById(db: D1Database, id: string, userId?: string): Promise<Note | null> {
  if (userId) {
    // Verify the note belongs to a deck owned by the user
    return db
      .prepare(`
        SELECT n.* FROM notes n
        JOIN decks d ON n.deck_id = d.id
        WHERE n.id = ? AND d.user_id = ?
      `)
      .bind(id, userId)
      .first<Note>();
  }
  return db.prepare('SELECT * FROM notes WHERE id = ?').bind(id).first<Note>();
}

export async function getNoteWithCards(db: D1Database, id: string, userId: string): Promise<NoteWithCards | null> {
  const note = await getNoteById(db, id, userId);
  if (!note) return null;

  const cards = await db
    .prepare('SELECT * FROM cards WHERE note_id = ?')
    .bind(id)
    .all<Card>();

  return { ...note, cards: cards.results };
}

/** The columns a caller may set when inserting a note. Everything else is generated. */
export interface NoteRowInput {
  hanzi: string;
  pinyin: string;
  english: string;
  audio_url?: string | null;
  audio_provider?: 'minimax' | 'azure' | 'gtts' | null;
  fun_facts?: string | null;
  context?: string | null;
  sentence_clue?: string | null;
  sentence_clue_pinyin?: string | null;
  sentence_clue_translation?: string | null;
  alternatives?: string | null;
}

/** The three cards every note has. The ONE place card rows are generated. */
export async function insertCardsForNote(db: D1Database, noteId: string): Promise<void> {
  await db.batch(
    CARD_TYPES.map((cardType) =>
      db.prepare('INSERT INTO cards (id, note_id, card_type) VALUES (?, ?, ?)').bind(generateId(), noteId, cardType)
    )
  );
}

async function touchDeck(db: D1Database, deckId: string): Promise<void> {
  await db.prepare("UPDATE decks SET updated_at = datetime('now') WHERE id = ?").bind(deckId).run();
}

/**
 * Insert a note with its three cards and bump the deck. No side effects (TTS,
 * sentence sets) — those belong to services/content, which is the only caller.
 */
export async function createNote(db: D1Database, deckId: string, input: NoteRowInput): Promise<NoteWithCards> {
  const noteId = generateId();
  await db
    .prepare(
      'INSERT INTO notes (id, deck_id, hanzi, pinyin, english, audio_url, audio_provider, fun_facts, context, sentence_clue, sentence_clue_pinyin, sentence_clue_translation, alternatives) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .bind(
      noteId, deckId, input.hanzi, input.pinyin, input.english,
      input.audio_url ?? null, input.audio_provider ?? null, input.fun_facts || null, input.context || null,
      input.sentence_clue || null, input.sentence_clue_pinyin || null, input.sentence_clue_translation || null,
      input.alternatives ?? null,
    )
    .run();
  await insertCardsForNote(db, noteId);
  await touchDeck(db, deckId);
  // The card sentence is also the note's first example sentence row (db/card-sentence.ts).
  if (input.sentence_clue?.trim()) await syncCardSentences(db, [noteId]);

  const note = await db.prepare('SELECT * FROM notes WHERE id = ?').bind(noteId).first<Note>();
  const cards = await db.prepare('SELECT * FROM cards WHERE note_id = ?').bind(noteId).all<Card>();
  if (!note) throw new Error('Failed to create note');
  return { ...note, cards: cards.results };
}

/**
 * Copy a note (word, clips, sentence, alternatives…) into another deck with
 * fresh cards. The R2 clips are shared between the copies, which is why deletes
 * go through deleteUnreferencedAudio. Used for tutor → student copies.
 */
/**
 * Notes changed since a sync cursor (`/api/sync/changes`): edited (updated_at), given a
 * long-term choice (long_term_at), a word check (check_at), AI word tags (word_tags_at) or a
 * picture (image_at) — the last four deliberately leave updated_at alone.
 */
export async function getNotesChangedSince(db: D1Database, userId: string, sinceDate: string) {
  return db
    .prepare(
      `SELECT n.* FROM notes n
        JOIN decks d ON n.deck_id = d.id
       WHERE d.user_id = ? AND (n.updated_at >= ? OR n.long_term_at >= ? OR n.check_at >= ? OR n.word_tags_at >= ? OR n.image_at >= ?)`
    )
    .bind(userId, sinceDate, sinceDate, sinceDate, sinceDate, sinceDate)
    .all<Record<string, unknown>>();
}

/**
 * The learner's "long-term review" choice on one of THEIR notes (migration 0096). Touches
 * only long_term / long_term_at — never updated_at, so the copy does not look edited to
 * copyFieldChanges. Returns null when the note is not the user's.
 */
export async function setNoteLongTerm(
  db: D1Database,
  userId: string,
  noteId: string,
  longTerm: 0 | 1 | null
): Promise<{ id: string; long_term: 0 | 1 | null; long_term_at: string } | null> {
  const row = await db
    .prepare(
      `UPDATE notes SET long_term = ?, long_term_at = datetime('now')
        WHERE id = ? AND deck_id IN (SELECT id FROM decks WHERE user_id = ?)
        RETURNING id, long_term, long_term_at`
    )
    .bind(longTerm, noteId, userId)
    .first<{ id: string; long_term: 0 | 1 | null; long_term_at: string }>();
  return row ?? null;
}

export async function insertNoteCopy(db: D1Database, targetDeckId: string, note: Record<string, unknown>): Promise<string> {
  const newNoteId = generateId();
  await db
    .prepare(
      'INSERT INTO notes (id, deck_id, hanzi, pinyin, english, audio_url, audio_provider, fun_facts, context, sentence_clue, sentence_clue_pinyin, sentence_clue_translation, sentence_clue_audio_url, sentence_clue_audio_provider, alternatives, multiple_choice_options, pinyin_only) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .bind(...noteCopyValues(newNoteId, targetDeckId, note))
    .run();
  // The copy shares the source's clips, so it shares their provenance (docs/AUDIO.md).
  const prov = ['audio_voice', 'audio_model', 'audio_settings', 'sentence_clue_audio_voice', 'sentence_clue_audio_model', 'sentence_clue_audio_settings'];
  if (prov.some((k) => note[k] != null)) {
    await db
      .prepare(`UPDATE notes SET ${prov.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
      .bind(...prov.map((k) => (note[k] as string | null | undefined) ?? null), newNoteId)
      .run();
  }
  // The recorded lesson it was made from (🎧 Real voices plays it first on the student's card too).
  if (typeof note.source_call_id === 'string' && note.source_call_id) {
    await db.prepare('UPDATE notes SET source_call_id = ? WHERE id = ?').bind(note.source_call_id, newNoteId).run();
  }
  // The AI word tags are about the word, so the copy shares them (shared/cards/word-tags-ai.ts).
  if (note.word_tags != null) {
    await db.prepare("UPDATE notes SET word_tags = ?, word_tags_at = datetime('now') WHERE id = ?").bind(note.word_tags as string, newNoteId).run();
  }
  // The picture too (shared/cards/note-image.ts): the same R2 key, deleted only when unreferenced.
  // A picture still being drawn is waited for by hash, so the copy gets it when it is drawn.
  if (note.image_key != null || note.image_status === 'pending') {
    await db
      .prepare("UPDATE notes SET image_key = ?, image_source = ?, image_status = ?, image_hash = ?, image_at = datetime('now') WHERE id = ?")
      .bind((note.image_key as string | null) ?? null, (note.image_source as string | null) ?? null, note.image_status === 'pending' ? 'pending' : null, (note.image_hash as string | null) ?? null, newNoteId)
      .run();
  }
  await insertCardsForNote(db, newNoteId);
  // The copy's card sentence row (same text, same shared clip).
  if (typeof note.sentence_clue === 'string' && note.sentence_clue.trim()) await syncCardSentences(db, [newNoteId]);
  return newNoteId;
}

/**
 * Move notes the user owns into one of their decks. Cards keep their ids and
 * scheduling; both the old and the new decks are bumped so every device
 * re-syncs them. Returns the ids actually moved.
 */
export async function moveNotes(db: D1Database, userId: string, noteIds: string[], targetDeckId: string): Promise<string[]> {
  const target = await getDeckById(db, targetDeckId, userId);
  if (!target) throw new Error('Target deck not found');
  if (noteIds.length === 0) return [];
  const placeholders = noteIds.map(() => '?').join(', ');
  const owned = await db
    .prepare(`SELECT n.id, n.deck_id FROM notes n JOIN decks d ON d.id = n.deck_id WHERE d.user_id = ? AND n.id IN (${placeholders})`)
    .bind(userId, ...noteIds)
    .all<{ id: string; deck_id: string }>();
  const rows = owned.results || [];
  if (rows.length === 0) return [];
  await db
    .prepare(`UPDATE notes SET deck_id = ?, updated_at = datetime('now') WHERE id IN (${rows.map(() => '?').join(', ')})`)
    .bind(targetDeckId, ...rows.map(r => r.id))
    .run();
  const touched = new Set<string>([targetDeckId, ...rows.map(r => r.deck_id)]);
  for (const deckId of touched) await touchDeck(db, deckId);
  return rows.map(r => r.id);
}

export async function updateNote(
  db: D1Database,
  id: string,
  userIdOrUpdates?: string | {
    hanzi?: string;
    pinyin?: string;
    english?: string;
    audioUrl?: string;
    audioProvider?: 'minimax' | 'azure' | 'gtts';
    funFacts?: string;
    sentenceClue?: string;
    sentenceCluePinyin?: string;
    sentenceClueTranslation?: string;
    sentenceClueAudioUrl?: string;
    sentenceClueAudioProvider?: 'minimax' | 'azure' | 'gtts';
    multipleChoiceOptions?: string;
    pinyinOnly?: number;
    alternatives?: string | null;
  },
  updates?: {
    hanzi?: string;
    pinyin?: string;
    english?: string;
    audioUrl?: string;
    audioProvider?: 'minimax' | 'azure' | 'gtts';
    funFacts?: string;
    sentenceClue?: string;
    sentenceCluePinyin?: string;
    sentenceClueTranslation?: string;
    sentenceClueAudioUrl?: string;
    sentenceClueAudioProvider?: 'minimax' | 'azure' | 'gtts';
    multipleChoiceOptions?: string;
    pinyinOnly?: number;
    alternatives?: string | null;
  }
): Promise<Note | null> {
  // Handle overloaded function signature
  let userId: string | undefined;
  let actualUpdates: {
    hanzi?: string;
    pinyin?: string;
    english?: string;
    audioUrl?: string;
    audioProvider?: 'minimax' | 'azure' | 'gtts';
    funFacts?: string;
    sentenceClue?: string;
    sentenceCluePinyin?: string;
    sentenceClueTranslation?: string;
    sentenceClueAudioUrl?: string;
    sentenceClueAudioProvider?: 'minimax' | 'azure' | 'gtts';
    multipleChoiceOptions?: string;
    pinyinOnly?: number;
    alternatives?: string | null;
  };

  if (typeof userIdOrUpdates === 'string') {
    userId = userIdOrUpdates;
    actualUpdates = updates || {};
  } else {
    actualUpdates = userIdOrUpdates || {};
  }

  // Verify ownership if userId provided
  if (userId) {
    const existing = await getNoteById(db, id, userId);
    if (!existing) return null;
  }

  const fields: string[] = [];
  const values: (string | null)[] = [];

  if (actualUpdates.hanzi !== undefined) {
    fields.push('hanzi = ?');
    values.push(actualUpdates.hanzi);
  }
  if (actualUpdates.pinyin !== undefined) {
    fields.push('pinyin = ?');
    values.push(actualUpdates.pinyin);
  }
  if (actualUpdates.english !== undefined) {
    fields.push('english = ?');
    values.push(actualUpdates.english);
  }
  if (actualUpdates.audioUrl !== undefined) {
    fields.push('audio_url = ?');
    values.push(actualUpdates.audioUrl);
  }
  if (actualUpdates.audioProvider !== undefined) {
    fields.push('audio_provider = ?');
    values.push(actualUpdates.audioProvider);
  }
  if (actualUpdates.funFacts !== undefined) {
    fields.push('fun_facts = ?');
    values.push(actualUpdates.funFacts);
  }
  if (actualUpdates.sentenceClue !== undefined) {
    fields.push('sentence_clue = ?');
    values.push(actualUpdates.sentenceClue);
  }
  if (actualUpdates.sentenceCluePinyin !== undefined) {
    fields.push('sentence_clue_pinyin = ?');
    values.push(actualUpdates.sentenceCluePinyin);
  }
  if (actualUpdates.sentenceClueTranslation !== undefined) {
    fields.push('sentence_clue_translation = ?');
    values.push(actualUpdates.sentenceClueTranslation);
  }
  if (actualUpdates.sentenceClueAudioUrl !== undefined) {
    fields.push('sentence_clue_audio_url = ?');
    values.push(actualUpdates.sentenceClueAudioUrl);
  }
  if (actualUpdates.sentenceClueAudioProvider !== undefined) {
    fields.push('sentence_clue_audio_provider = ?');
    values.push(actualUpdates.sentenceClueAudioProvider);
  }
  if (actualUpdates.multipleChoiceOptions !== undefined) {
    fields.push('multiple_choice_options = ?');
    values.push(actualUpdates.multipleChoiceOptions);
  }
  if (actualUpdates.pinyinOnly !== undefined) {
    fields.push('pinyin_only = ?');
    values.push(String(actualUpdates.pinyinOnly));
  }
  if (actualUpdates.alternatives !== undefined) {
    fields.push('alternatives = ?');
    values.push(actualUpdates.alternatives ?? null);
  }

  if (fields.length === 0) {
    return getNoteById(db, id, userId);
  }

  fields.push("updated_at = datetime('now')");
  values.push(id);

  await db
    .prepare(`UPDATE notes SET ${fields.join(', ')} WHERE id = ?`)
    .bind(...values)
    .run();

  // A card-sentence field changed: its row follows (db/card-sentence.ts).
  if (fields.some((f) => f.startsWith('sentence_clue'))) await syncCardSentences(db, [id]);

  // Also update deck's updated_at
  const note = await getNoteById(db, id);
  if (note) {
    await db
      .prepare("UPDATE decks SET updated_at = datetime('now') WHERE id = ?")
      .bind(note.deck_id)
      .run();
  }

  return note;
}

export async function deleteNote(db: D1Database, id: string, userId: string): Promise<void> {
  // Verify ownership first
  const note = await getNoteById(db, id, userId);
  if (!note) return;

  // Explicit: the FK cascade covers this, but don't leave sentence rows (and
  // their R2 audio) orphaned if foreign keys are ever off.
  await db.prepare('DELETE FROM note_sentences WHERE note_id = ?').bind(id).run();
  await db.prepare('DELETE FROM notes WHERE id = ?').bind(id).run();
  await recordDeletedItems(db, userId, 'note', [id]);

  // Update deck's updated_at
  await db
    .prepare("UPDATE decks SET updated_at = datetime('now') WHERE id = ?")
    .bind(note.deck_id)
    .run();
}

// ============ Cards ============

export async function getCardById(db: D1Database, id: string, userId: string): Promise<Card | null> {
  // Verify the card belongs to a note in a deck owned by the user
  return db
    .prepare(`
      SELECT c.* FROM cards c
      JOIN notes n ON c.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE c.id = ? AND d.user_id = ?
    `)
    .bind(id, userId)
    .first<Card>();
}

export async function getCardWithNote(db: D1Database, id: string, userId: string): Promise<CardWithNote | null> {
  const card = await getCardById(db, id, userId);
  if (!card) return null;

  const note = await getNoteById(db, card.note_id);
  if (!note) return null;

  return { ...card, note };
}

export async function getDueCards(
  db: D1Database,
  userId: string,
  deckId?: string,
  includeNew: boolean = true,
  limit: number = 20
): Promise<CardWithNote[]> {
  // "Due today" = the shared study queue (services/study-queue.ts): learning / review cards due by
  // the end of the user's STUDY day + — with includeNew — the new cards the daily budget gives
  // today, in session order. Held (suspended / snoozed) cards leave study either way.
  const queue = await serverStudyQueue(db, userId, { deckId: deckId ?? null });
  const ids = queue.due.filter((c) => includeNew || c.queue !== 0).slice(0, Math.max(0, limit)).map((c) => c.id);
  if (ids.length === 0) return [];
  const query = `
    SELECT c.*, n.hanzi, n.pinyin, n.english, n.audio_url, n.audio_provider, n.fun_facts, n.deck_id, n.sentence_clue, n.sentence_clue_pinyin, n.sentence_clue_translation, n.sentence_clue_audio_url, n.multiple_choice_options, n.pinyin_only, n.alternatives
    FROM cards c
    JOIN notes n ON c.note_id = n.id
    JOIN decks d ON n.deck_id = d.id
    WHERE d.user_id = ? AND c.id IN (${ids.map(() => '?').join(',')})
  `;
  const params: (string | number)[] = [userId, ...ids];
  const order = new Map(ids.map((id, i) => [id, i]));

  const result = await db
    .prepare(query)
    .bind(...params)
    .all();

  const rows = [...result.results].sort((a, b) => (order.get(a.id as string) ?? 0) - (order.get(b.id as string) ?? 0));
  return rows.map((row: Record<string, unknown>) => ({
    id: row.id as string,
    note_id: row.note_id as string,
    card_type: row.card_type as Card['card_type'],
    // FSRS fields
    stability: (row.stability as number) || 0,
    difficulty: (row.difficulty as number) || 5,
    lapses: (row.lapses as number) || 0,
    // Legacy fields
    ease_factor: (row.ease_factor as number) || 2.5,
    interval: (row.interval as number) || 0,
    repetitions: (row.repetitions as number) || 0,
    next_review_at: row.next_review_at as string | null,
    queue: (row.queue as CardQueue) ?? CardQueue.NEW,
    learning_step: (row.learning_step as number) || 0,
    due_timestamp: row.due_timestamp as number | null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    note: {
      id: row.note_id as string,
      deck_id: row.deck_id as string,
      hanzi: row.hanzi as string,
      pinyin: row.pinyin as string,
      english: row.english as string,
      audio_url: row.audio_url as string | null,
      audio_provider: (row.audio_provider as 'minimax' | 'azure' | 'gtts' | null) || null,
      fun_facts: row.fun_facts as string | null,
      context: row.context as string | null,
      sentence_clue: row.sentence_clue as string | null,
      sentence_clue_pinyin: row.sentence_clue_pinyin as string | null,
      sentence_clue_translation: row.sentence_clue_translation as string | null,
      sentence_clue_audio_url: row.sentence_clue_audio_url as string | null,
      multiple_choice_options: row.multiple_choice_options as string | null,
      pinyin_only: (row.pinyin_only as number) || 0,
      alternatives: row.alternatives as string | null,
      created_at: '',
      updated_at: '',
    },
  }));
}

// ============ Study Sessions ============

export async function createStudySession(
  db: D1Database,
  userId: string,
  deckId?: string
): Promise<StudySession> {
  const id = generateId();
  await db
    .prepare('INSERT INTO study_sessions (id, user_id, deck_id) VALUES (?, ?, ?)')
    .bind(id, userId, deckId || null)
    .run();

  const session = await db
    .prepare('SELECT * FROM study_sessions WHERE id = ?')
    .bind(id)
    .first<StudySession>();

  if (!session) throw new Error('Failed to create session');
  return session;
}

export async function getStudySession(
  db: D1Database,
  id: string,
  userId: string
): Promise<StudySession | null> {
  return db
    .prepare('SELECT * FROM study_sessions WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .first<StudySession>();
}

export async function completeStudySession(
  db: D1Database,
  id: string,
  userId: string
): Promise<StudySession | null> {
  // Verify ownership
  const existing = await getStudySession(db, id, userId);
  if (!existing) return null;

  // Count cards studied
  const countResult = await db
    .prepare('SELECT COUNT(*) as count FROM card_reviews WHERE session_id = ?')
    .bind(id)
    .first<{ count: number }>();

  const cardsStudied = countResult?.count || 0;

  await db
    .prepare(
      "UPDATE study_sessions SET completed_at = datetime('now'), cards_studied = ? WHERE id = ?"
    )
    .bind(cardsStudied, id)
    .run();

  return getStudySession(db, id, userId);
}

export async function getSessionWithReviews(
  db: D1Database,
  sessionId: string,
  userId: string
): Promise<StudySession & { reviews: (CardReview & { card: CardWithNote })[] } | null> {
  const session = await getStudySession(db, sessionId, userId);
  if (!session) return null;

  const reviews = await db
    .prepare(
      `SELECT cr.*, c.note_id, c.card_type, c.ease_factor, c.interval, c.repetitions,
              n.hanzi, n.pinyin, n.english, n.audio_url, n.audio_provider, n.fun_facts, n.deck_id, n.sentence_clue, n.sentence_clue_pinyin, n.sentence_clue_translation, n.sentence_clue_audio_url, n.multiple_choice_options, n.pinyin_only, n.alternatives
       FROM card_reviews cr
       JOIN cards c ON cr.card_id = c.id
       JOIN notes n ON c.note_id = n.id
       WHERE cr.session_id = ?
       ORDER BY cr.reviewed_at ASC`
    )
    .bind(sessionId)
    .all();

  const mappedReviews = reviews.results.map((row: Record<string, unknown>) => ({
    id: row.id as string,
    session_id: row.session_id as string,
    card_id: row.card_id as string,
    rating: row.rating as 0 | 1 | 2 | 3,
    time_spent_ms: row.time_spent_ms as number | null,
    user_answer: row.user_answer as string | null,
    recording_url: row.recording_url as string | null,
    reviewed_at: row.reviewed_at as string,
    card: {
      id: row.card_id as string,
      note_id: row.note_id as string,
      card_type: row.card_type as Card['card_type'],
      // FSRS fields
      stability: (row.stability as number) || 0,
      difficulty: (row.difficulty as number) || 5,
      lapses: (row.lapses as number) || 0,
      // Legacy fields
      ease_factor: (row.ease_factor as number) || 2.5,
      interval: (row.interval as number) || 0,
      repetitions: (row.repetitions as number) || 0,
      next_review_at: null,
      queue: CardQueue.REVIEW,
      learning_step: 0,
      due_timestamp: null,
      created_at: '',
      updated_at: '',
      note: {
        id: row.note_id as string,
        deck_id: row.deck_id as string,
        hanzi: row.hanzi as string,
        pinyin: row.pinyin as string,
        english: row.english as string,
        audio_url: row.audio_url as string | null,
        audio_provider: (row.audio_provider as 'minimax' | 'azure' | 'gtts' | null) || null,
        fun_facts: row.fun_facts as string | null,
        context: row.context as string | null,
        sentence_clue: row.sentence_clue as string | null,
        sentence_clue_pinyin: row.sentence_clue_pinyin as string | null,
        sentence_clue_translation: row.sentence_clue_translation as string | null,
        sentence_clue_audio_url: row.sentence_clue_audio_url as string | null,
        multiple_choice_options: row.multiple_choice_options as string | null,
        pinyin_only: (row.pinyin_only as number) || 0,
        alternatives: row.alternatives as string | null,
        created_at: '',
        updated_at: '',
      },
    },
  }));

  return { ...session, reviews: mappedReviews };
}

// ============ Note History ============

export interface NoteReviewHistory {
  card_type: string;
  card_stats: {
    ease_factor: number;
    interval: number;
    repetitions: number;
    next_review_at: string | null;
  };
  reviews: Array<{
    id: string;
    rating: number;
    time_spent_ms: number | null;
    user_answer: string | null;
    recording_url: string | null;
    reviewed_at: string;
  }>;
}

export async function getNoteReviewHistory(
  db: D1Database,
  noteId: string,
  userId: string
): Promise<NoteReviewHistory[] | null> {
  // First verify note exists and belongs to user
  const note = await getNoteById(db, noteId, userId);
  if (!note) return null;

  // Get card stats for this note
  const cards = await db
    .prepare(`
      SELECT id, card_type, ease_factor, interval, repetitions, next_review_at
      FROM cards
      WHERE note_id = ?
    `)
    .bind(noteId)
    .all<{
      id: string;
      card_type: string;
      ease_factor: number;
      interval: number;
      repetitions: number;
      next_review_at: string | null;
    }>();

  const cardStats: Record<string, NoteReviewHistory['card_stats']> = {};
  for (const card of cards.results) {
    cardStats[card.card_type] = {
      ease_factor: card.ease_factor,
      interval: card.interval,
      repetitions: card.repetitions,
      next_review_at: card.next_review_at,
    };
  }

  // Get all reviews for all cards of this note (from review_events table)
  const reviews = await db
    .prepare(`
      SELECT re.id, re.rating, re.time_spent_ms, re.user_answer, re.recording_url, re.reviewed_at, c.card_type
      FROM review_events re
      JOIN cards c ON re.card_id = c.id
      WHERE c.note_id = ?
      ORDER BY re.reviewed_at DESC
    `)
    .bind(noteId)
    .all<{
      id: string;
      rating: number;
      time_spent_ms: number | null;
      user_answer: string | null;
      recording_url: string | null;
      reviewed_at: string;
      card_type: string;
    }>();

  // Group by card type
  const byCardType: Record<string, NoteReviewHistory['reviews']> = {};
  for (const review of reviews.results) {
    if (!byCardType[review.card_type]) {
      byCardType[review.card_type] = [];
    }
    byCardType[review.card_type].push({
      id: review.id,
      rating: review.rating,
      time_spent_ms: review.time_spent_ms,
      user_answer: review.user_answer,
      recording_url: review.recording_url,
      reviewed_at: review.reviewed_at,
    });
  }

  // Return all card types (even those with no reviews yet)
  const allCardTypes = ['hanzi_to_meaning', 'meaning_to_hanzi', 'audio_to_hanzi'];
  return allCardTypes
    .filter(ct => cardStats[ct]) // Only include card types that exist
    .map((card_type) => ({
      card_type,
      card_stats: cardStats[card_type],
      reviews: byCardType[card_type] || [],
    }));
}

// ============ Statistics ============

export async function getOverviewStats(db: D1Database, userId: string): Promise<{
  total_cards: number;
  /** learning + review cards due today (no new cards). */
  reviews_due: number;
  /** reviews_due + today's new cards as the daily budget allocates them — what Home's Study button counts. */
  due_today: number;
  /** = due_today (kept for older readers; before Nov 2026 it counted every NEW card). */
  cards_due_today: number;
  new_cards_paused: boolean;
  cards_studied_today: number;
  total_decks: number;
}> {
  // "Today" = the user's STUDY day (their zone, "New day starts at"), not the UTC date.
  const today = await loadUserStudyDaySql(db, userId);
  const [totalCards, queue, studiedToday, totalDecks] = await Promise.all([
    db.prepare(`
      SELECT COUNT(*) as count FROM cards c
      JOIN notes n ON c.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ?
    `).bind(userId).first<{ count: number }>(),
    serverStudyQueue(db, userId),
    db.prepare(`
      SELECT COUNT(*) as count FROM review_events
      WHERE user_id = ? AND ${inStudyDaySql('reviewed_at')}
    `).bind(userId, ...inStudyDaySqlParams(today)).first<{ count: number }>(),
    db.prepare('SELECT COUNT(*) as count FROM decks WHERE user_id = ?')
      .bind(userId).first<{ count: number }>(),
  ]);

  return {
    total_cards: totalCards?.count || 0,
    reviews_due: queue.reviews_due,
    due_today: queue.due_today,
    cards_due_today: queue.due_today,
    new_cards_paused: queue.new_cards_paused,
    cards_studied_today: studiedToday?.count || 0,
    total_decks: totalDecks?.count || 0,
  };
}

export async function getDeckStats(
  db: D1Database,
  deckId: string,
  userId: string,
  /** false = skip the study queue (the Decks list only shows mastery; the queue reads every card). */
  opts: { due?: boolean } = {}
): Promise<{
  total_notes: number;
  total_cards: number;
  /** This deck's session today: reviews due + the new cards the budget gives it (the deck page's "Study · N due"); null with `due: false`. */
  cards_due: number | null;
  /** learning + review cards of this deck due today (no new cards); null with `due: false`. */
  reviews_due: number | null;
  /** Review with stability > 21 days (shared/progress/mastery.ts). */
  cards_mastered: number;
  /** Seen (past NEW) but not mastered yet. */
  cards_learning: number;
} | null> {
  const deck = await getDeckById(db, deckId, userId);
  if (!deck) return null;

  const [totalNotes, totalCards, queue, cardsMastered, cardsLearning] = await Promise.all([
    db
      .prepare('SELECT COUNT(*) as count FROM notes WHERE deck_id = ?')
      .bind(deckId)
      .first<{ count: number }>(),
    db
      .prepare(
        'SELECT COUNT(*) as count FROM cards c JOIN notes n ON c.note_id = n.id WHERE n.deck_id = ?'
      )
      .bind(deckId)
      .first<{ count: number }>(),
    opts.due === false ? Promise.resolve(null) : serverStudyQueue(db, userId, { deckId }),
    db
      .prepare(
        `SELECT COUNT(*) as count FROM cards c
         JOIN notes n ON c.note_id = n.id
         WHERE n.deck_id = ? AND ${MASTERED_CARD_SQL}`
      )
      .bind(deckId)
      .first<{ count: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) as count FROM cards c
         JOIN notes n ON c.note_id = n.id
         WHERE n.deck_id = ? AND COALESCE(c.queue, 0) != 0 AND NOT ${MASTERED_CARD_SQL}`
      )
      .bind(deckId)
      .first<{ count: number }>(),
  ]);

  return {
    total_notes: totalNotes?.count || 0,
    total_cards: totalCards?.count || 0,
    cards_due: queue ? queue.due_today : null,
    reviews_due: queue ? queue.reviews_due : null,
    cards_mastered: cardsMastered?.count || 0,
    cards_learning: cardsLearning?.count || 0,
  };
}

// ============ Anki-style Queue Management ============

/**
 * Get queue counts (new/learning/review) for display
 */
export async function getQueueCounts(
  db: D1Database,
  userId: string,
  deckId?: string,
  localDate?: string
): Promise<QueueCounts> {
  // The user's STUDY day (zone + "New day starts at"): reviews due by its end, its key as "today".
  const studyDay = await loadUserStudyDaySql(db, userId);
  const today = localDate || studyDay.key;

  let deckFilter = '';
  const params: (string | number)[] = [userId];

  if (deckId) {
    deckFilter = 'AND n.deck_id = ?';
    params.push(deckId);
  }

  // Get new cards count (respecting daily limit)
  const newCardsQuery = `
    SELECT COUNT(*) as count FROM cards c
    JOIN notes n ON c.note_id = n.id
    JOIN decks d ON n.deck_id = d.id
    WHERE d.user_id = ? ${deckFilter}
    AND c.queue = 0
  `;

  // Get today's new card count for this user/deck
  const dailyCountQuery = deckId
    ? `SELECT COALESCE(SUM(new_cards_studied), 0) as studied FROM daily_counts
       WHERE user_id = ? AND deck_id = ? AND date = ?`
    : `SELECT COALESCE(SUM(new_cards_studied), 0) as studied FROM daily_counts
       WHERE user_id = ? AND date = ?`;

  // Get learning + relearning cards count (all in learning, not just due)
  const learningQuery = `
    SELECT COUNT(*) as count FROM cards c
    JOIN notes n ON c.note_id = n.id
    JOIN decks d ON n.deck_id = d.id
    WHERE d.user_id = ? ${deckFilter}
    AND c.queue IN (1, 3)
  `;

  // Get review cards count (due by end of today)
  const reviewQuery = `
    SELECT COUNT(*) as count FROM cards c
    JOIN notes n ON c.note_id = n.id
    JOIN decks d ON n.deck_id = d.id
    WHERE d.user_id = ? ${deckFilter}
    AND c.queue = 2
    AND datetime(c.next_review_at) <= ?
  `;

  const [newResult, dailyResult, learningResult, reviewResult] = await Promise.all([
    db.prepare(newCardsQuery).bind(...params).first<{ count: number }>(),
    deckId
      ? db.prepare(dailyCountQuery).bind(userId, deckId, today).first<{ studied: number }>()
      : db.prepare(dailyCountQuery).bind(userId, today).first<{ studied: number }>(),
    db.prepare(learningQuery).bind(...params).first<{ count: number }>(),
    db.prepare(reviewQuery).bind(...params, studyDay.cutoffSql).first<{ count: number }>(),
  ]);

  // Get deck settings for new card limit
  let newCardsPerDay = DEFAULT_NEW_CARDS_PER_DAY;
  if (deckId) {
    const deck = await getDeckById(db, deckId, userId);
    if (deck) {
      newCardsPerDay = deck.new_cards_per_day;
    }
  }

  const totalNewCards = newResult?.count || 0;
  const studiedToday = dailyResult?.studied || 0;
  const remainingNew = Math.max(0, Math.min(totalNewCards, newCardsPerDay - studiedToday));

  return {
    new: remainingNew,
    learning: learningResult?.count || 0,
    review: reviewResult?.count || 0,
  };
}

/**
 * Get next card to study (priority: learning -> review -> new)
 */
export async function getNextStudyCard(
  db: D1Database,
  userId: string,
  deckId?: string,
  excludeNoteIds: string[] = [],
  ignoreDailyLimit: boolean = false,
  localDate?: string
): Promise<CardWithNote | null> {
  const now = Date.now();
  const studyDay = await loadUserStudyDaySql(db, userId, now);
  const today = localDate || studyDay.key;

  let deckFilter = '';
  const baseParams: string[] = [userId];

  if (deckId) {
    deckFilter = 'AND n.deck_id = ?';
    baseParams.push(deckId);
  }

  // Build note exclusion clause
  let noteExclude = '';
  if (excludeNoteIds.length > 0) {
    noteExclude = `AND c.note_id NOT IN (${excludeNoteIds.map(() => '?').join(',')})`;
  }

  const selectFields = `
    c.id, c.note_id, c.card_type, c.ease_factor, c.interval, c.repetitions,
    c.next_review_at, c.queue, c.learning_step, c.due_timestamp,
    c.created_at, c.updated_at,
    n.id as n_id, n.deck_id, n.hanzi, n.pinyin, n.english, n.audio_url, n.audio_provider, n.fun_facts, n.sentence_clue, n.sentence_clue_pinyin, n.sentence_clue_translation, n.sentence_clue_audio_url, n.multiple_choice_options, n.pinyin_only, n.alternatives
  `;

  // Priority 1: Learning/Relearning cards due now
  const learningQuery = `
    SELECT ${selectFields} FROM cards c
    JOIN notes n ON c.note_id = n.id
    JOIN decks d ON n.deck_id = d.id
    WHERE d.user_id = ? ${deckFilter}
    AND c.queue IN (1, 3)
    AND c.due_timestamp <= ?
    ${noteExclude}
    ORDER BY c.due_timestamp ASC
    LIMIT 1
  `;

  const learningParams = [...baseParams, now.toString(), ...excludeNoteIds];
  const learningCard = await db.prepare(learningQuery).bind(...learningParams).first();

  if (learningCard) {
    return mapCardWithNote(learningCard);
  }

  // Priority 2: Review cards due by end of today
  const reviewQuery = `
    SELECT ${selectFields} FROM cards c
    JOIN notes n ON c.note_id = n.id
    JOIN decks d ON n.deck_id = d.id
    WHERE d.user_id = ? ${deckFilter}
    AND c.queue = 2
    AND datetime(c.next_review_at) <= ?
    ${noteExclude}
    ORDER BY c.next_review_at ASC
    LIMIT 1
  `;

  const reviewParams = [...baseParams, studyDay.cutoffSql, ...excludeNoteIds];
  const reviewCard = await db.prepare(reviewQuery).bind(...reviewParams).first();

  if (reviewCard) {
    return mapCardWithNote(reviewCard);
  }

  // Priority 3: New cards (check daily limit)
  const dailyCountQuery = deckId
    ? `SELECT COALESCE(SUM(new_cards_studied), 0) as studied FROM daily_counts
       WHERE user_id = ? AND deck_id = ? AND date = ?`
    : `SELECT COALESCE(SUM(new_cards_studied), 0) as studied FROM daily_counts
       WHERE user_id = ? AND date = ?`;

  const dailyResult = deckId
    ? await db.prepare(dailyCountQuery).bind(userId, deckId, today).first<{ studied: number }>()
    : await db.prepare(dailyCountQuery).bind(userId, today).first<{ studied: number }>();

  const studiedToday = dailyResult?.studied || 0;

  // Get new card limit
  let newCardsPerDay = DEFAULT_NEW_CARDS_PER_DAY;
  if (deckId) {
    const deck = await getDeckById(db, deckId, userId);
    if (deck) {
      newCardsPerDay = deck.new_cards_per_day;
    }
  }

  if (!ignoreDailyLimit && studiedToday >= newCardsPerDay) {
    return null; // Daily limit reached
  }

  const newQuery = `
    SELECT ${selectFields} FROM cards c
    JOIN notes n ON c.note_id = n.id
    JOIN decks d ON n.deck_id = d.id
    WHERE d.user_id = ? ${deckFilter}
    AND c.queue = 0
    ${noteExclude}
    ORDER BY RANDOM()
    LIMIT 1
  `;

  const newParams = [...baseParams, ...excludeNoteIds];
  const newCard = await db.prepare(newQuery).bind(...newParams).first();

  if (newCard) {
    return mapCardWithNote(newCard);
  }

  return null;
}

/**
 * Helper to map query result to CardWithNote
 */
function mapCardWithNote(row: Record<string, unknown>): CardWithNote {
  return {
    id: row.id as string,
    note_id: row.note_id as string,
    card_type: row.card_type as Card['card_type'],
    // FSRS fields
    stability: (row.stability as number) || 0,
    difficulty: (row.difficulty as number) || 5,
    lapses: (row.lapses as number) || 0,
    // Legacy fields
    ease_factor: (row.ease_factor as number) || 2.5,
    interval: (row.interval as number) || 0,
    repetitions: (row.repetitions as number) || 0,
    next_review_at: row.next_review_at as string | null,
    queue: (row.queue as CardQueue) ?? CardQueue.NEW,
    learning_step: (row.learning_step as number) || 0,
    due_timestamp: row.due_timestamp as number | null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    note: {
      id: row.n_id as string || row.note_id as string,
      deck_id: row.deck_id as string,
      hanzi: row.hanzi as string,
      pinyin: row.pinyin as string,
      english: row.english as string,
      audio_url: row.audio_url as string | null,
      audio_provider: (row.audio_provider as 'minimax' | 'azure' | 'gtts' | null) || null,
      fun_facts: row.fun_facts as string | null,
      context: row.context as string | null,
      sentence_clue: row.sentence_clue as string | null,
      sentence_clue_pinyin: row.sentence_clue_pinyin as string | null,
      sentence_clue_translation: row.sentence_clue_translation as string | null,
      sentence_clue_audio_url: row.sentence_clue_audio_url as string | null,
      multiple_choice_options: row.multiple_choice_options as string | null,
      pinyin_only: (row.pinyin_only as number) || 0,
      alternatives: row.alternatives as string | null,
      created_at: '',
      updated_at: '',
    },
  };
}

/**
 * Increment daily new card count
 */
export async function incrementDailyNewCount(
  db: D1Database,
  userId: string,
  deckId?: string,
  localDate?: string
): Promise<void> {
  const today = localDate || new Date().toISOString().split('T')[0];
  const id = generateId();

  // Try to insert, update on conflict
  await db.prepare(`
    INSERT INTO daily_counts (id, user_id, deck_id, date, new_cards_studied)
    VALUES (?, ?, ?, ?, 1)
    ON CONFLICT(user_id, deck_id, date) DO UPDATE SET
      new_cards_studied = new_cards_studied + 1
  `).bind(id, userId, deckId || null, today).run();
}

/**
 * Get deck settings for scheduling (FSRS)
 */
export async function getDeckSettings(
  db: D1Database,
  deckId: string,
  userId: string
): Promise<DeckSettings | null> {
  const deck = await getDeckById(db, deckId, userId);
  if (!deck) return null;

  // Parse FSRS weights if custom, otherwise use defaults
  let weights = DEFAULT_DECK_SETTINGS.w;
  if (deck.fsrs_weights) {
    try {
      weights = JSON.parse(deck.fsrs_weights);
    } catch {
      // Use defaults if parsing fails
    }
  }

  return {
    request_retention: deck.request_retention || 0.9,
    maximum_interval: deck.maximum_interval || 36500,
    enable_fuzz: true,
    w: weights,
  };
}

/**
 * Update deck settings
 */
export async function updateDeckSettings(
  db: D1Database,
  deckId: string,
  userId: string,
  settings: Partial<{
    new_cards_per_day: number;
    secondary_cards_per_day: number;
    request_retention: number;
    learning_steps: string;
    graduating_interval: number;
    easy_interval: number;
    relearning_steps: string;
    starting_ease: number;
    minimum_ease: number;
    maximum_ease: number;
    interval_modifier: number;
    hard_multiplier: number;
    easy_bonus: number;
    maximum_interval: number;
  }>
): Promise<Deck | null> {
  const existing = await getDeckById(db, deckId, userId);
  if (!existing) return null;

  const updates: string[] = [];
  const values: (string | number | null)[] = [];

  if (settings.new_cards_per_day !== undefined) {
    updates.push('new_cards_per_day = ?');
    values.push(settings.new_cards_per_day);
  }
  if (settings.secondary_cards_per_day !== undefined) {
    updates.push('secondary_cards_per_day = ?');
    values.push(settings.secondary_cards_per_day);
  }
  if (settings.request_retention !== undefined) {
    updates.push('request_retention = ?');
    values.push(settings.request_retention);
  }
  if (settings.learning_steps !== undefined) {
    updates.push('learning_steps = ?');
    values.push(settings.learning_steps);
  }
  if (settings.graduating_interval !== undefined) {
    updates.push('graduating_interval = ?');
    values.push(settings.graduating_interval);
  }
  if (settings.easy_interval !== undefined) {
    updates.push('easy_interval = ?');
    values.push(settings.easy_interval);
  }
  if (settings.relearning_steps !== undefined) {
    updates.push('relearning_steps = ?');
    values.push(settings.relearning_steps);
  }
  if (settings.starting_ease !== undefined) {
    updates.push('starting_ease = ?');
    values.push(settings.starting_ease);
  }
  if (settings.minimum_ease !== undefined) {
    updates.push('minimum_ease = ?');
    values.push(settings.minimum_ease);
  }
  if (settings.maximum_ease !== undefined) {
    updates.push('maximum_ease = ?');
    values.push(settings.maximum_ease);
  }
  if (settings.interval_modifier !== undefined) {
    updates.push('interval_modifier = ?');
    values.push(settings.interval_modifier);
  }
  if (settings.hard_multiplier !== undefined) {
    updates.push('hard_multiplier = ?');
    values.push(settings.hard_multiplier);
  }
  if (settings.easy_bonus !== undefined) {
    updates.push('easy_bonus = ?');
    values.push(settings.easy_bonus);
  }
  if (settings.maximum_interval !== undefined) {
    updates.push('maximum_interval = ?');
    values.push(settings.maximum_interval);
  }

  if (updates.length === 0) {
    return existing;
  }

  updates.push("updated_at = datetime('now')");
  values.push(deckId);

  await db.prepare(`UPDATE decks SET ${updates.join(', ')} WHERE id = ?`)
    .bind(...values)
    .run();

  return getDeckById(db, deckId, userId);
}

// ============ Graded Readers ============

/**
 * Create a graded reader with pages
 */
export async function createGradedReader(
  db: D1Database,
  userId: string,
  data: {
    title_chinese: string;
    title_english: string;
    difficulty_level: DifficultyLevel;
    topic: string | null;
    source_deck_ids: string[];
    vocabulary_used: VocabularyItem[];
    pages: Array<{
      content_chinese: string;
      content_pinyin: string;
      content_english: string;
      image_url: string | null;
      image_prompt: string | null;
    }>;
  }
): Promise<GradedReaderWithPages> {
  const readerId = generateId();

  // Create the reader with status='ready' (since pages are provided)
  await db.prepare(`
    INSERT INTO graded_readers (
      id, user_id, title_chinese, title_english, difficulty_level,
      topic, source_deck_ids, vocabulary_used, status
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    readerId,
    userId,
    data.title_chinese,
    data.title_english,
    data.difficulty_level,
    data.topic,
    JSON.stringify(data.source_deck_ids),
    JSON.stringify(data.vocabulary_used),
    'ready'
  ).run();

  // Create pages
  const pages: ReaderPage[] = [];
  for (let i = 0; i < data.pages.length; i++) {
    const page = data.pages[i];
    const pageId = generateId();

    await db.prepare(`
      INSERT INTO reader_pages (
        id, reader_id, page_number, content_chinese, content_pinyin,
        content_english, image_url, image_prompt
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      pageId,
      readerId,
      i + 1,
      page.content_chinese,
      page.content_pinyin,
      page.content_english,
      page.image_url,
      page.image_prompt
    ).run();

    pages.push({
      id: pageId,
      reader_id: readerId,
      page_number: i + 1,
      content_chinese: page.content_chinese,
      content_pinyin: page.content_pinyin,
      content_english: page.content_english,
      image_url: page.image_url,
      image_prompt: page.image_prompt,
    });
  }

  const reader = await db.prepare('SELECT * FROM graded_readers WHERE id = ?')
    .bind(readerId)
    .first<GradedReader & { source_deck_ids: string; vocabulary_used: string }>();

  if (!reader) throw new Error('Failed to create graded reader');

  return {
    ...reader,
    source_deck_ids: JSON.parse(reader.source_deck_ids) as string[],
    vocabulary_used: JSON.parse(reader.vocabulary_used) as VocabularyItem[],
    pages,
  };
}

/**
 * Get all graded readers for a user
 */
// Raw graded_readers row: JSON columns still serialized
type GradedReaderRow = GradedReader & { source_deck_ids: string; vocabulary_used: string };

function parseReaderRow(row: GradedReaderRow): GradedReader {
  return {
    ...row,
    source_deck_ids: JSON.parse(row.source_deck_ids) as string[],
    vocabulary_used: JSON.parse(row.vocabulary_used) as VocabularyItem[],
  };
}

export async function getGradedReaders(
  db: D1Database,
  userId: string
): Promise<GradedReader[]> {
  const result = await db.prepare(`
    SELECT * FROM graded_readers
    WHERE user_id = ?
    ORDER BY created_at DESC
  `).bind(userId).all<GradedReaderRow>();

  return result.results.map(parseReaderRow);
}

/**
 * All of a user's readers WITH their pages, in two queries total.
 * Used by the offline sync so the client can cache every reader locally.
 */
export async function getGradedReadersWithPages(
  db: D1Database,
  userId: string
): Promise<GradedReaderWithPages[]> {
  const readers = await getGradedReaders(db, userId);
  if (readers.length === 0) return [];

  const pagesResult = await db.prepare(`
    SELECT p.* FROM reader_pages p
    JOIN graded_readers r ON p.reader_id = r.id
    WHERE r.user_id = ?
    ORDER BY p.reader_id, p.page_number ASC
  `).bind(userId).all<ReaderPage>();

  const pagesByReader = new Map<string, ReaderPage[]>();
  for (const page of pagesResult.results) {
    const list = pagesByReader.get(page.reader_id);
    if (list) list.push(page);
    else pagesByReader.set(page.reader_id, [page]);
  }

  return readers.map(r => ({ ...r, pages: (pagesByReader.get(r.id) ?? []).map(pageWithWords) }));
}

/**
 * Get a graded reader with all its pages
 */
export async function getGradedReader(
  db: D1Database,
  readerId: string,
  userId: string
): Promise<GradedReaderWithPages | null> {
  const reader = await db.prepare(`
    SELECT * FROM graded_readers
    WHERE id = ? AND user_id = ?
  `).bind(readerId, userId).first<GradedReaderRow>();

  return reader ? withReaderPages(db, parseReaderRow(reader)) : null;
}

/**
 * Get a reader by ID (for internal use, e.g., queue handler)
 */
export async function getGradedReaderById(
  db: D1Database,
  readerId: string
): Promise<GradedReaderWithPages | null> {
  const reader = await db.prepare(`
    SELECT * FROM graded_readers
    WHERE id = ?
  `).bind(readerId).first<GradedReaderRow>();

  return reader ? withReaderPages(db, parseReaderRow(reader)) : null;
}

/** A page row with its word chips parsed (null when missing or stale — shared/reader/words.ts). */
function pageWithWords(page: ReaderPage): ReaderPage {
  return { ...page, words: parseReaderWords(page.words ?? null, page.content_chinese) };
}

async function withReaderPages(
  db: D1Database,
  reader: GradedReader
): Promise<GradedReaderWithPages> {
  const pagesResult = await db.prepare(`
    SELECT * FROM reader_pages
    WHERE reader_id = ?
    ORDER BY page_number ASC
  `).bind(reader.id).all<ReaderPage>();

  return { ...reader, pages: pagesResult.results.map(pageWithWords) };
}

/**
 * Update a reader page's image URL — and give the same picture to copies sent to students before it was drawn
 * (same place, same scene, no picture of their own yet).
 */
export async function updateReaderPageImage(
  db: D1Database,
  pageId: string,
  imageUrl: string
): Promise<void> {
  await db.batch([
    db.prepare('UPDATE reader_pages SET image_url = ? WHERE id = ?').bind(imageUrl, pageId),
    db.prepare(`
      UPDATE reader_pages SET image_url = ?
      WHERE image_url IS NULL AND id IN (
        SELECT copy.id FROM reader_pages src
        JOIN shared_readers sr ON sr.source_reader_id = src.reader_id
        JOIN reader_pages copy ON copy.reader_id = sr.target_reader_id
          AND copy.page_number = src.page_number AND copy.image_prompt = src.image_prompt
        WHERE src.id = ?
      )
    `).bind(imageUrl, pageId),
  ]);
}

/**
 * Put a FAILED reader back into 'generating' so it can be re-queued in place
 * (same id, so the daily_readers slot and the client's local row stay valid).
 * Any half-written pages from the failed attempt are dropped. The vocabulary
 * / source decks can be refreshed at the same time (the daily reader re-reads
 * today's due words on retry).
 */
export async function resetReaderForRetry(
  db: D1Database,
  readerId: string,
  data?: {
    source_deck_ids?: string[];
    vocabulary_used?: VocabularyItem[];
    difficulty_level?: DifficultyLevel;
  }
): Promise<void> {
  await db.prepare('DELETE FROM reader_pages WHERE reader_id = ?').bind(readerId).run();
  const sets: string[] = ["status = 'generating'", 'error_message = NULL'];
  const binds: unknown[] = [];
  if (data?.source_deck_ids) {
    sets.push('source_deck_ids = ?');
    binds.push(JSON.stringify(data.source_deck_ids));
  }
  if (data?.vocabulary_used) {
    sets.push('vocabulary_used = ?');
    binds.push(JSON.stringify(data.vocabulary_used));
  }
  if (data?.difficulty_level) {
    sets.push('difficulty_level = ?');
    binds.push(data.difficulty_level);
  }
  binds.push(readerId);
  await db.prepare(`UPDATE graded_readers SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();
}

/** Whether a reader is (or was) one of the user's daily readers. */
export async function isDailyReader(db: D1Database, userId: string, readerId: string): Promise<boolean> {
  const r = await db.prepare(
    'SELECT 1 AS hit FROM daily_readers WHERE user_id = ? AND reader_id = ? LIMIT 1'
  ).bind(userId, readerId).first<{ hit: number }>();
  return !!r;
}

/**
 * Create a pending reader (status='generating', no pages yet)
 */
export async function createPendingReader(
  db: D1Database,
  userId: string,
  data: {
    title_chinese: string;
    title_english: string;
    difficulty_level: DifficultyLevel;
    topic: string | null;
    source_deck_ids: string[];
    vocabulary_used: VocabularyItem[];
  }
): Promise<GradedReader> {
  const readerId = generateId();

  await db.prepare(`
    INSERT INTO graded_readers (
      id, user_id, title_chinese, title_english, difficulty_level,
      topic, source_deck_ids, vocabulary_used, status
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    readerId,
    userId,
    data.title_chinese,
    data.title_english,
    data.difficulty_level,
    data.topic,
    JSON.stringify(data.source_deck_ids),
    JSON.stringify(data.vocabulary_used),
    'generating'
  ).run();

  return {
    id: readerId,
    user_id: userId,
    title_chinese: data.title_chinese,
    title_english: data.title_english,
    difficulty_level: data.difficulty_level,
    topic: data.topic,
    source_deck_ids: data.source_deck_ids,
    vocabulary_used: data.vocabulary_used,
    status: 'generating',
    created_at: new Date().toISOString(),
  };
}

/**
 * Add pages to an existing reader
 */
export async function addReaderPages(
  db: D1Database,
  readerId: string,
  pages: Array<{
    content_chinese: string;
    content_pinyin: string;
    content_english: string;
    image_url: string | null;
    image_prompt: string | null;
  }>
): Promise<ReaderPage[]> {
  const createdPages: ReaderPage[] = [];
  const inserts: D1PreparedStatement[] = [];

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const pageId = generateId();

    inserts.push(db.prepare(`
      INSERT INTO reader_pages (
        id, reader_id, page_number, content_chinese, content_pinyin,
        content_english, image_url, image_prompt
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      pageId,
      readerId,
      i + 1,
      page.content_chinese,
      page.content_pinyin,
      page.content_english,
      page.image_url,
      page.image_prompt
    ));

    createdPages.push({
      id: pageId,
      reader_id: readerId,
      page_number: i + 1,
      content_chinese: page.content_chinese,
      content_pinyin: page.content_pinyin,
      content_english: page.content_english,
      image_url: page.image_url,
      image_prompt: page.image_prompt,
    });
  }

  // One batch, so a story has all of its pages or none (services/reader-pictures.ts relies on it).
  if (inserts.length) await db.batch(inserts);
  return createdPages;
}

/**
 * Update reader status
 */
export async function updateReaderStatus(
  db: D1Database,
  readerId: string,
  status: 'generating' | 'ready' | 'failed',
  errorMessage?: string | null
): Promise<void> {
  // error_message is only meaningful for failed readers; clear it otherwise
  // so a retry that succeeds doesn't keep showing a stale error.
  await db.prepare(`
    UPDATE graded_readers SET status = ?, error_message = ? WHERE id = ?
  `).bind(status, status === 'failed' ? (errorMessage ?? null) : null, readerId).run();
}

/** Replace a reader's word list (`vocabulary_used`). */
export async function setReaderVocabulary(db: D1Database, readerId: string, vocabulary: VocabularyItem[]): Promise<void> {
  await db.prepare('UPDATE graded_readers SET vocabulary_used = ? WHERE id = ?').bind(JSON.stringify(vocabulary), readerId).run();
}

/**
 * Delete a graded reader and all its pages
 */
export async function deleteGradedReader(
  db: D1Database,
  readerId: string,
  userId: string
): Promise<boolean> {
  // Verify ownership
  const reader = await db.prepare(`
    SELECT id FROM graded_readers WHERE id = ? AND user_id = ?
  `).bind(readerId, userId).first();

  if (!reader) return false;

  // Delete pages first (foreign key constraint)
  await db.prepare('DELETE FROM reader_pages WHERE reader_id = ?')
    .bind(readerId)
    .run();

  // Delete reader
  await db.prepare('DELETE FROM graded_readers WHERE id = ?')
    .bind(readerId)
    .run();

  return true;
}

/**
 * Get learned vocabulary from decks (cards with interval > 1 day)
 */
export async function getLearnedVocabulary(
  db: D1Database,
  userId: string,
  deckIds?: string[]
): Promise<VocabularyItem[]> {
  if (deckIds && deckIds.length === 0) return [];

  const deckFilter = deckIds
    ? `AND d.id IN (${deckIds.map(() => '?').join(',')})`
    : '';

  const result = await db.prepare(`
    SELECT DISTINCT n.hanzi, n.pinyin, n.english
    FROM notes n
    JOIN decks d ON n.deck_id = d.id
    JOIN cards c ON c.note_id = n.id
    WHERE d.user_id = ?
    ${deckFilter}
    AND c.interval >= 1
    GROUP BY n.id
  `).bind(userId, ...(deckIds ?? [])).all<{ hanzi: string; pinyin: string; english: string }>();

  return result.results;
}

/**
 * Vocabulary for a specific set of the user's notes (ownership-checked).
 * Used by "generate reader from today's due cards" — the client sends the
 * note ids of the cards due today.
 */
export async function getVocabularyForNotes(
  db: D1Database,
  userId: string,
  noteIds: string[]
): Promise<VocabularyItem[]> {
  const items: VocabularyItem[] = [];
  const seen = new Set<string>();

  const CHUNK = 90;
  for (let i = 0; i < noteIds.length; i += CHUNK) {
    const chunk = noteIds.slice(i, i + CHUNK);
    const result = await db.prepare(`
      SELECT DISTINCT n.hanzi, n.pinyin, n.english
      FROM notes n
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND n.id IN (${chunk.map(() => '?').join(',')})
    `).bind(userId, ...chunk).all<{ hanzi: string; pinyin: string; english: string }>();
    for (const row of result.results) {
      if (!seen.has(row.hanzi)) {
        seen.add(row.hanzi);
        items.push(row);
      }
    }
  }

  return items;
}

// ============ Reader Editor ============

export async function createBlankReader(db: D1Database, userId: string, data: { title_chinese: string; title_english: string; difficulty_level: DifficultyLevel; topic: string | null }): Promise<GradedReaderWithPages> {
  const readerId = crypto.randomUUID();
  await db.prepare(`INSERT INTO graded_readers (id, user_id, title_chinese, title_english, difficulty_level, topic, source_deck_ids, vocabulary_used, status, is_published, creator_role) VALUES (?, ?, ?, ?, ?, ?, '[]', '[]', 'ready', 0, 'tutor')`).bind(readerId, userId, data.title_chinese, data.title_english, data.difficulty_level, data.topic).run();
  return { id: readerId, user_id: userId, title_chinese: data.title_chinese, title_english: data.title_english, difficulty_level: data.difficulty_level, topic: data.topic, source_deck_ids: [], vocabulary_used: [], status: 'ready', is_published: 0, creator_role: 'tutor', created_at: new Date().toISOString(), pages: [] };
}

export async function updateGradedReader(db: D1Database, readerId: string, userId: string, data: { title_chinese?: string; title_english?: string; difficulty_level?: DifficultyLevel; topic?: string | null }): Promise<void> {
  const sets: string[] = [];
  const values: (string | null)[] = [];
  if (data.title_chinese !== undefined) { sets.push('title_chinese = ?'); values.push(data.title_chinese); }
  if (data.title_english !== undefined) { sets.push('title_english = ?'); values.push(data.title_english); }
  if (data.difficulty_level !== undefined) { sets.push('difficulty_level = ?'); values.push(data.difficulty_level); }
  if (data.topic !== undefined) { sets.push('topic = ?'); values.push(data.topic); }
  if (sets.length === 0) return;
  values.push(readerId, userId);
  await db.prepare(`UPDATE graded_readers SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).bind(...values).run();
}

export async function addReaderPage(db: D1Database, readerId: string, userId: string, pageData: { content_chinese: string; content_pinyin: string; content_english: string; image_prompt: string | null }): Promise<ReaderPage> {
  const reader = await db.prepare('SELECT id FROM graded_readers WHERE id = ? AND user_id = ?').bind(readerId, userId).first();
  if (!reader) throw new Error('Reader not found');
  const countResult = await db.prepare('SELECT COUNT(*) as count FROM reader_pages WHERE reader_id = ?').bind(readerId).first<{ count: number }>();
  const pageNumber = (countResult?.count || 0) + 1;
  const pageId = crypto.randomUUID();
  await db.prepare('INSERT INTO reader_pages (id, reader_id, page_number, content_chinese, content_pinyin, content_english, image_url, image_prompt) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)').bind(pageId, readerId, pageNumber, pageData.content_chinese, pageData.content_pinyin, pageData.content_english, pageData.image_prompt).run();
  return { id: pageId, reader_id: readerId, page_number: pageNumber, content_chinese: pageData.content_chinese, content_pinyin: pageData.content_pinyin, content_english: pageData.content_english, image_url: null, image_prompt: pageData.image_prompt };
}

export async function updateReaderPage(db: D1Database, pageId: string, readerId: string, userId: string, data: { content_chinese?: string; content_pinyin?: string; content_english?: string; image_prompt?: string | null }): Promise<void> {
  const reader = await db.prepare('SELECT id FROM graded_readers WHERE id = ? AND user_id = ?').bind(readerId, userId).first();
  if (!reader) throw new Error('Reader not found');
  const sets: string[] = [];
  const values: (string | null)[] = [];
  if (data.content_chinese !== undefined) { sets.push('content_chinese = ?'); values.push(data.content_chinese); }
  if (data.content_pinyin !== undefined) { sets.push('content_pinyin = ?'); values.push(data.content_pinyin); }
  if (data.content_english !== undefined) { sets.push('content_english = ?'); values.push(data.content_english); }
  if (data.image_prompt !== undefined) { sets.push('image_prompt = ?'); values.push(data.image_prompt); }
  if (sets.length === 0) return;
  values.push(pageId, readerId);
  await db.prepare(`UPDATE reader_pages SET ${sets.join(', ')} WHERE id = ? AND reader_id = ?`).bind(...values).run();
}

export async function deleteReaderPage(db: D1Database, pageId: string, readerId: string, userId: string): Promise<void> {
  const reader = await db.prepare('SELECT id FROM graded_readers WHERE id = ? AND user_id = ?').bind(readerId, userId).first();
  if (!reader) throw new Error('Reader not found');
  const page = await db.prepare('SELECT page_number FROM reader_pages WHERE id = ? AND reader_id = ?').bind(pageId, readerId).first<{ page_number: number }>();
  if (!page) throw new Error('Page not found');
  await db.prepare('DELETE FROM reader_pages WHERE id = ? AND reader_id = ?').bind(pageId, readerId).run();
  await db.prepare('UPDATE reader_pages SET page_number = page_number - 1 WHERE reader_id = ? AND page_number > ?').bind(readerId, page.page_number).run();
}

export async function reorderReaderPages(db: D1Database, readerId: string, userId: string, pageIds: string[]): Promise<void> {
  const reader = await db.prepare('SELECT id FROM graded_readers WHERE id = ? AND user_id = ?').bind(readerId, userId).first();
  if (!reader) throw new Error('Reader not found');
  for (let i = 0; i < pageIds.length; i++) {
    await db.prepare('UPDATE reader_pages SET page_number = ? WHERE id = ? AND reader_id = ?').bind(i + 1, pageIds[i], readerId).run();
  }
}

// ============ Note Audio Recordings ============

/**
 * All audio URLs owned by a user, for offline prefetching:
 * note primary audio, sentence clue audio, and note audio recordings.
 * URLs are R2 keys relative to /api/audio/ (e.g. "generated/abc.mp3").
 */
export async function getAudioManifest(db: D1Database, userId: string): Promise<string[]> {
  const [noteAudio, clueAudio, recordings, sentenceSetAudio, noteImages] = await Promise.all([
    db.prepare(`
      SELECT n.audio_url AS url FROM notes n
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND n.audio_url IS NOT NULL
    `).bind(userId).all<{ url: string }>(),
    db.prepare(`
      SELECT n.sentence_clue_audio_url AS url FROM notes n
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND n.sentence_clue_audio_url IS NOT NULL
    `).bind(userId).all<{ url: string }>(),
    db.prepare(`
      SELECT nar.audio_url AS url FROM note_audio_recordings nar
      JOIN notes n ON nar.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND nar.audio_url IS NOT NULL
    `).bind(userId).all<{ url: string }>(),
    db.prepare(`
      SELECT ns.audio_url AS url FROM note_sentences ns
      JOIN notes n ON ns.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND ns.audio_url IS NOT NULL
    `).bind(userId).all<{ url: string }>(),
    // Card pictures ride the same offline prefetch (shared/cards/note-image.ts).
    db.prepare(`
      SELECT n.image_key AS url FROM notes n
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND n.image_key IS NOT NULL
    `).bind(userId).all<{ url: string }>(),
  ]);

  const urls = new Set<string>();
  for (const rows of [noteAudio.results, clueAudio.results, recordings.results, sentenceSetAudio.results, noteImages.results]) {
    for (const row of rows) {
      if (row.url) urls.add(row.url);
    }
  }
  return [...urls];
}

export async function getNoteAudioRecordings(
  db: D1Database,
  noteId: string
): Promise<NoteAudioRecording[]> {
  const result = await db.prepare(`
    SELECT nar.*, u.name as creator_name
    FROM note_audio_recordings nar
    LEFT JOIN users u ON nar.created_by = u.id
    WHERE nar.note_id = ?
    ORDER BY nar.is_primary DESC, nar.created_at ASC
  `).bind(noteId).all<NoteAudioRecording & { creator_name: string | null }>();

  return result.results.map(r => ({
    id: r.id,
    note_id: r.note_id,
    audio_url: r.audio_url,
    provider: r.provider,
    is_primary: !!r.is_primary,
    speaker_name: r.speaker_name,
    created_by: r.created_by,
    created_at: r.created_at,
  }));
}

export async function addNoteAudioRecording(
  db: D1Database,
  noteId: string,
  audioUrl: string,
  provider: string,
  speakerName: string | null,
  createdBy: string | null
): Promise<NoteAudioRecording> {
  const id = generateId();

  await db.prepare(`
    INSERT INTO note_audio_recordings (id, note_id, audio_url, provider, is_primary, speaker_name, created_by)
    VALUES (?, ?, ?, ?, 0, ?, ?)
  `).bind(id, noteId, audioUrl, provider, speakerName, createdBy).run();

  const recording = await db.prepare('SELECT * FROM note_audio_recordings WHERE id = ?')
    .bind(id)
    .first<NoteAudioRecording>();

  if (!recording) throw new Error('Failed to create audio recording');
  return { ...recording, is_primary: !!recording.is_primary };
}

export async function setAudioRecordingPrimary(
  db: D1Database,
  noteId: string,
  recordingId: string
): Promise<boolean> {
  // The recording must be one of THIS note's (the caller checked the note is theirs).
  const recording = await db.prepare('SELECT audio_url, provider FROM note_audio_recordings WHERE id = ? AND note_id = ?')
    .bind(recordingId, noteId)
    .first<{ audio_url: string; provider: string }>();
  if (!recording) return false;

  // Unset all primary flags for this note
  await db.prepare(`
    UPDATE note_audio_recordings SET is_primary = 0 WHERE note_id = ?
  `).bind(noteId).run();

  // Set the specified recording as primary
  await db.prepare(`
    UPDATE note_audio_recordings SET is_primary = 1 WHERE id = ? AND note_id = ?
  `).bind(recordingId, noteId).run();

  // Update notes.audio_url to match the new primary
  await db.prepare(`
    UPDATE notes SET audio_url = ?, audio_provider = ?, updated_at = datetime('now') WHERE id = ?
  `).bind(recording.audio_url, recording.provider, noteId).run();
  return true;
}

export async function deleteAudioRecording(
  db: D1Database,
  noteId: string,
  recordingId: string
): Promise<{ was_primary: boolean; note_id: string; audio_url: string } | null> {
  // Scoped to the note: a recording id of someone else's note is "not found".
  const recording = await db.prepare('SELECT * FROM note_audio_recordings WHERE id = ? AND note_id = ?')
    .bind(recordingId, noteId)
    .first<NoteAudioRecording>();

  if (!recording) return null;

  const wasPrimary = !!recording.is_primary;
  const audioUrl = recording.audio_url;

  await db.prepare('DELETE FROM note_audio_recordings WHERE id = ? AND note_id = ?')
    .bind(recordingId, noteId)
    .run();

  // If we deleted the primary, promote the next one
  if (wasPrimary) {
    const next = await db.prepare(`
      SELECT id, audio_url, provider FROM note_audio_recordings
      WHERE note_id = ?
      ORDER BY created_at ASC
      LIMIT 1
    `).bind(noteId).first<{ id: string; audio_url: string; provider: string }>();

    if (next) {
      await db.prepare('UPDATE note_audio_recordings SET is_primary = 1 WHERE id = ?')
        .bind(next.id).run();
      await db.prepare(`
        UPDATE notes SET audio_url = ?, audio_provider = ?, updated_at = datetime('now') WHERE id = ?
      `).bind(next.audio_url, next.provider, noteId).run();
    } else {
      // No recordings left, clear the note's audio_url
      await db.prepare(`
        UPDATE notes SET audio_url = NULL, audio_provider = NULL, updated_at = datetime('now') WHERE id = ?
      `).bind(noteId).run();
    }
  }

  return { was_primary: wasPrimary, note_id: noteId, audio_url: audioUrl };
}

// ============ Notifications ============

export async function createNotification(
  db: D1Database,
  userId: string,
  type: NotificationType,
  title: string,
  message: string | null,
  opts?: {
    note_id?: string | null;
    conversation_id?: string | null;
    relationship_id?: string | null;
  },
): Promise<AppNotification> {
  const id = generateId();
  await db.prepare(`
    INSERT INTO notifications (id, user_id, type, title, message, note_id, conversation_id, relationship_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, userId, type, title, message,
    opts?.note_id ?? null,
    opts?.conversation_id ?? null,
    opts?.relationship_id ?? null,
  ).run();

  const row = await db.prepare('SELECT * FROM notifications WHERE id = ?')
    .bind(id).first<AppNotification>();
  return row!;
}

export async function getNotifications(
  db: D1Database,
  userId: string,
  limit: number = 50,
): Promise<AppNotification[]> {
  const rows = await db.prepare(`
    SELECT * FROM notifications
    WHERE user_id = ?
    ORDER BY created_at DESC
    LIMIT ?
  `).bind(userId, limit).all<AppNotification>();
  return rows.results;
}

export async function getUnreadNotificationCount(
  db: D1Database,
  userId: string,
): Promise<number> {
  const row = await db.prepare(`
    SELECT COUNT(*) as count FROM notifications
    WHERE user_id = ? AND is_read = 0
  `).bind(userId).first<{ count: number }>();
  return row?.count ?? 0;
}

export async function markNotificationRead(
  db: D1Database,
  notificationId: string,
  userId: string,
): Promise<boolean> {
  const result = await db.prepare(`
    UPDATE notifications SET is_read = 1
    WHERE id = ? AND user_id = ?
  `).bind(notificationId, userId).run();
  return (result.meta?.changes ?? 0) > 0;
}

export async function getRecentUnreadChatNotification(
  db: D1Database,
  userId: string,
  conversationId: string,
): Promise<AppNotification | null> {
  return db.prepare(`
    SELECT * FROM notifications
    WHERE user_id = ? AND type = 'new_chat_message' AND conversation_id = ? AND is_read = 0
      AND created_at >= datetime('now', '-5 minutes')
    ORDER BY created_at DESC
    LIMIT 1
  `).bind(userId, conversationId).first<AppNotification>();
}

export async function updateNotificationMessage(
  db: D1Database,
  notificationId: string,
  title: string,
  message: string,
): Promise<void> {
  await db.prepare(`
    UPDATE notifications SET title = ?, message = ?, created_at = datetime('now')
    WHERE id = ?
  `).bind(title, message, notificationId).run();
}

export async function markNotificationsReadByConversation(
  db: D1Database,
  userId: string,
  conversationId: string,
): Promise<number> {
  const result = await db.prepare(`
    UPDATE notifications SET is_read = 1
    WHERE user_id = ? AND conversation_id = ? AND is_read = 0
  `).bind(userId, conversationId).run();
  return result.meta?.changes ?? 0;
}

export async function markAllNotificationsRead(
  db: D1Database,
  userId: string,
): Promise<number> {
  const result = await db.prepare(`
    UPDATE notifications SET is_read = 1
    WHERE user_id = ? AND is_read = 0
  `).bind(userId).run();
  return result.meta?.changes ?? 0;
}

// ============ Grammar Practice ============

function rowToGrammarPoint(r: {
  id: string;
  level: string;
  title: string;
  pattern: string;
  explanation: string;
  cgw_url: string | null;
  seed_examples: string;
  order_index: number;
}): GrammarPoint {
  return { ...r, seed_examples: JSON.parse(r.seed_examples) };
}

export async function listGrammarPoints(db: D1Database): Promise<GrammarPoint[]> {
  const result = await db.prepare(`
    SELECT id, level, title, pattern, explanation, cgw_url, seed_examples, order_index
    FROM grammar_points ORDER BY level, order_index
  `).all();
  return result.results.map((r) => rowToGrammarPoint(r as any));
}

export async function getGrammarPoint(db: D1Database, id: string): Promise<GrammarPoint | null> {
  const r = await db.prepare(`
    SELECT id, level, title, pattern, explanation, cgw_url, seed_examples, order_index
    FROM grammar_points WHERE id = ?
  `).bind(id).first();
  return r ? rowToGrammarPoint(r as any) : null;
}

export interface GrammarProgressRow {
  grammar_point_id: string;
  status: 'new' | 'learning' | 'known';
  correct_count: number;
  attempt_count: number;
  introduced_at: string | null;
  last_practiced_at: string | null;
}

export async function getGrammarProgress(
  db: D1Database,
  userId: string,
): Promise<GrammarProgressRow[]> {
  const result = await db.prepare(`
    SELECT grammar_point_id, status, correct_count, attempt_count, introduced_at, last_practiced_at
    FROM grammar_progress WHERE user_id = ?
  `).bind(userId).all<GrammarProgressRow>();
  return result.results;
}

// ---- Lesson notes (external tutor homework as generation context) ----

export interface LessonNote {
  id: string;
  raw_text: string;
  given_at: string | null;
  created_at: string;
  files: Array<{ id: string; r2_key: string; filename: string; content_type: string | null; size: number | null }>;
}

export async function createLessonNote(
  db: D1Database,
  userId: string,
  rawText: string,
  givenAt: string | null,
): Promise<string> {
  const id = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO lesson_notes (id, user_id, raw_text, given_at) VALUES (?, ?, ?, ?)
  `).bind(id, userId, rawText, givenAt).run();
  return id;
}

export async function addLessonNoteFile(
  db: D1Database,
  lessonNoteId: string,
  file: { r2_key: string; filename: string; content_type: string | null; size: number | null },
): Promise<string> {
  const id = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO lesson_note_files (id, lesson_note_id, r2_key, filename, content_type, size)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(id, lessonNoteId, file.r2_key, file.filename, file.content_type, file.size).run();
  return id;
}

export async function listLessonNotes(
  db: D1Database,
  userId: string,
  limit = 20,
): Promise<LessonNote[]> {
  const notes = await db.prepare(`
    SELECT id, raw_text, given_at, created_at FROM lesson_notes
    WHERE user_id = ? ORDER BY created_at DESC LIMIT ?
  `).bind(userId, limit).all<{ id: string; raw_text: string; given_at: string | null; created_at: string }>();
  if (notes.results.length === 0) return [];
  const ids = notes.results.map((n) => n.id);
  const files = await db.prepare(`
    SELECT id, lesson_note_id, r2_key, filename, content_type, size FROM lesson_note_files
    WHERE lesson_note_id IN (${ids.map(() => '?').join(',')})
  `).bind(...ids).all<{ id: string; lesson_note_id: string; r2_key: string; filename: string; content_type: string | null; size: number | null }>();
  const byNote = new Map<string, LessonNote['files']>();
  for (const f of files.results) {
    const arr = byNote.get(f.lesson_note_id) ?? [];
    arr.push({ id: f.id, r2_key: f.r2_key, filename: f.filename, content_type: f.content_type, size: f.size });
    byNote.set(f.lesson_note_id, arr);
  }
  return notes.results.map((n) => ({ ...n, files: byNote.get(n.id) ?? [] }));
}

export async function lessonNoteOwnedBy(
  db: D1Database,
  id: string,
  userId: string,
): Promise<boolean> {
  const r = await db.prepare(`SELECT 1 FROM lesson_notes WHERE id = ? AND user_id = ?`)
    .bind(id, userId).first();
  return !!r;
}

export async function deleteLessonNote(db: D1Database, id: string, userId: string): Promise<void> {
  await db.prepare(`DELETE FROM lesson_notes WHERE id = ? AND user_id = ?`).bind(id, userId).run();
}

export interface LessonNoteRow {
  raw_text: string;
  given_at: string | null;
}

/** The most recent lesson notes as rows, newest first — for callers that
 * need to treat notes individually (e.g. rotating a daily focus note). */
export async function getRecentLessonNotes(
  db: D1Database,
  userId: string,
  limit = 3,
): Promise<LessonNoteRow[]> {
  const r = await db.prepare(`
    SELECT raw_text, given_at FROM lesson_notes
    WHERE user_id = ? ORDER BY created_at DESC LIMIT ?
  `).bind(userId, limit).all<LessonNoteRow>();
  return r.results;
}

export interface RecentReaderSummary {
  title_chinese: string;
  title_english: string;
  first_page_english: string | null;
}

/** Titles + opening line of the user's most recent finished readers, for
 * telling the story generator what NOT to repeat. */
export async function getRecentReaderSummaries(
  db: D1Database,
  userId: string,
  limit = 5,
): Promise<RecentReaderSummary[]> {
  const r = await db.prepare(`
    SELECT gr.title_chinese, gr.title_english,
      (SELECT rp.content_english FROM reader_pages rp
       WHERE rp.reader_id = gr.id ORDER BY rp.page_number LIMIT 1) AS first_page_english
    FROM graded_readers gr
    WHERE gr.user_id = ? AND gr.status = 'ready'
    ORDER BY gr.created_at DESC LIMIT ?
  `).bind(userId, limit).all<RecentReaderSummary>();
  return r.results;
}

export async function getRecentLessonNotesText(
  db: D1Database,
  userId: string,
  limit = 3,
): Promise<string> {
  const r = await db.prepare(`
    SELECT raw_text, given_at FROM lesson_notes
    WHERE user_id = ? ORDER BY created_at DESC LIMIT ?
  `).bind(userId, limit).all<{ raw_text: string; given_at: string | null }>();
  return r.results
    .map((n) => (n.given_at ? `[${n.given_at}]\n${n.raw_text}` : n.raw_text))
    .join('\n\n---\n\n');
}

// ---- Daily activities ----

export async function recordDailyActivity(
  db: D1Database,
  userId: string,
  activity: 'reader',
  refId: string | null,
): Promise<void> {
  await db.prepare(`
    INSERT INTO daily_activities (id, user_id, activity, ref_id) VALUES (?, ?, ?, ?)
  `).bind(crypto.randomUUID(), userId, activity, refId).run();
}

/** The daily-reader slot is keyed to the LEARNER'S local date (sent by the
 * client as local_date, same convention as the card daily limits). Falling
 * back to the UTC date made the "new story day" roll over at noon for
 * timezones like NZ (UTC+12): a late-night session and the next morning
 * shared one slot, while morning + afternoon sessions got two. */
function dailyReaderDay(localDate?: string): string {
  return localDate && /^\d{4}-\d{2}-\d{2}$/.test(localDate)
    ? localDate
    : new Date().toISOString().split('T')[0];
}

export async function getDailyReader(
  db: D1Database,
  userId: string,
  localDate?: string,
): Promise<{ reader_id: string; situation_id: string; status: string; created_at: string | null; error_message: string | null } | null> {
  const r = await db.prepare(`
    SELECT dr.reader_id, dr.situation_id, COALESCE(gr.status, 'generating') AS status, gr.created_at, gr.error_message
    FROM daily_readers dr
    LEFT JOIN graded_readers gr ON gr.id = dr.reader_id
    WHERE dr.user_id = ? AND dr.date = ?
  `).bind(userId, dailyReaderDay(localDate)).first<{ reader_id: string; situation_id: string; status: string; created_at: string | null; error_message: string | null }>();
  return r ?? null;
}

export async function reserveDailyReader(
  db: D1Database,
  userId: string,
  situationId: string,
  localDate?: string,
): Promise<boolean> {
  const r = await db.prepare(`
    INSERT OR IGNORE INTO daily_readers (user_id, date, situation_id, reader_id)
    VALUES (?, ?, ?, '')
  `).bind(userId, dailyReaderDay(localDate), situationId).run();
  return (r.meta?.changes ?? 0) > 0;
}

export async function setDailyReaderId(
  db: D1Database,
  userId: string,
  readerId: string,
  localDate?: string,
): Promise<void> {
  await db.prepare(`
    UPDATE daily_readers SET reader_id = ? WHERE user_id = ? AND date = ?
  `).bind(readerId, userId, dailyReaderDay(localDate)).run();
}

export async function getUserDeckIds(db: D1Database, userId: string): Promise<string[]> {
  const r = await db.prepare(`SELECT id FROM decks WHERE user_id = ?`).bind(userId).all<{ id: string }>();
  return r.results.map((d) => d.id);
}

export async function getDailyActivityStatus(
  db: D1Database,
  userId: string,
): Promise<{ reader: boolean }> {
  const r = await db.prepare(`
    SELECT activity FROM daily_activities
    WHERE user_id = ? AND date(completed_at) = date('now')
  `).bind(userId).all<{ activity: string }>();
  const set = new Set(r.results.map((x) => x.activity));
  return { reader: set.has('reader') };
}

export async function practiceCompletedToday(
  db: D1Database,
  userId: string,
): Promise<boolean> {
  const r = await db.prepare(`
    SELECT 1 FROM practice_sessions
    WHERE user_id = ? AND completed_at IS NOT NULL AND date(completed_at) = date('now')
    LIMIT 1
  `).bind(userId).first();
  return !!r;
}

export async function getTodayCompletedGrammarPoint(
  db: D1Database,
  userId: string,
): Promise<GrammarPoint | null> {
  const r = await db.prepare(`
    SELECT gp.id, gp.level, gp.title, gp.pattern, gp.explanation, gp.cgw_url, gp.seed_examples, gp.order_index
    FROM practice_sessions ps
    JOIN grammar_points gp ON gp.id = ps.grammar_point_id
    WHERE ps.user_id = ? AND ps.completed_at IS NOT NULL AND date(ps.completed_at) = date('now')
    ORDER BY ps.completed_at DESC
    LIMIT 1
  `).bind(userId).first();
  return r ? rowToGrammarPoint(r as any) : null;
}

export async function getNextGrammarPoint(
  db: D1Database,
  userId: string,
): Promise<GrammarPoint | null> {
  // Prefer the oldest 'learning' point not practiced today; otherwise the first 'new' point by order.
  const learning = await db.prepare(`
    SELECT gp.id, gp.level, gp.title, gp.pattern, gp.explanation, gp.cgw_url, gp.seed_examples, gp.order_index
    FROM grammar_points gp
    JOIN grammar_progress p ON p.grammar_point_id = gp.id
    WHERE p.user_id = ? AND p.status = 'learning'
      AND (p.last_practiced_at IS NULL OR date(p.last_practiced_at) < date('now'))
    ORDER BY p.last_practiced_at ASC NULLS FIRST, gp.order_index ASC
    LIMIT 1
  `).bind(userId).first();
  if (learning) return rowToGrammarPoint(learning as any);

  const fresh = await db.prepare(`
    SELECT gp.id, gp.level, gp.title, gp.pattern, gp.explanation, gp.cgw_url, gp.seed_examples, gp.order_index
    FROM grammar_points gp
    LEFT JOIN grammar_progress p ON p.grammar_point_id = gp.id AND p.user_id = ?
    WHERE p.id IS NULL
    ORDER BY gp.level, gp.order_index
    LIMIT 1
  `).bind(userId).first();
  return fresh ? rowToGrammarPoint(fresh as any) : null;
}

export async function createPracticeSession(
  db: D1Database,
  userId: string,
  grammarPointId: string,
  exercisesJson: string,
): Promise<string> {
  const id = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO practice_sessions (id, user_id, grammar_point_id, exercises_json, status, is_pregenerated)
    VALUES (?, ?, ?, ?, 'ready', 0)
  `).bind(id, userId, grammarPointId, exercisesJson).run();
  await db.prepare(`
    INSERT INTO grammar_progress (id, user_id, grammar_point_id, status, introduced_at)
    VALUES (?, ?, ?, 'learning', datetime('now'))
    ON CONFLICT(user_id, grammar_point_id) DO NOTHING
  `).bind(crypto.randomUUID(), userId, grammarPointId).run();
  return id;
}

export async function createPendingPracticeSession(
  db: D1Database,
  userId: string,
  grammarPointId: string,
): Promise<string> {
  const id = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO practice_sessions (id, user_id, grammar_point_id, exercises_json, status, is_pregenerated)
    VALUES (?, ?, ?, '', 'generating', 1)
  `).bind(id, userId, grammarPointId).run();
  return id;
}

export async function markPracticeSessionReady(
  db: D1Database,
  sessionId: string,
  exercisesJson: string,
): Promise<void> {
  await db.prepare(`
    UPDATE practice_sessions SET exercises_json = ?, status = 'ready' WHERE id = ?
  `).bind(exercisesJson, sessionId).run();
}

export async function getPreGeneratedPracticeSession(
  db: D1Database,
  userId: string,
  grammarPointId: string,
): Promise<{ id: string; status: string; exercises_json: string } | null> {
  return await db.prepare(`
    SELECT id, status, exercises_json
    FROM practice_sessions
    WHERE user_id = ? AND grammar_point_id = ? AND is_pregenerated = 1
      AND completed_at IS NULL
    ORDER BY started_at DESC
    LIMIT 1
  `).bind(userId, grammarPointId).first() as { id: string; status: string; exercises_json: string } | null;
}

export async function hasActivePregenerationJob(
  db: D1Database,
  userId: string,
  grammarPointId: string,
): Promise<boolean> {
  const row = await db.prepare(`
    SELECT 1 FROM practice_sessions
    WHERE user_id = ? AND grammar_point_id = ? AND is_pregenerated = 1
      AND status IN ('generating', 'ready') AND completed_at IS NULL
    LIMIT 1
  `).bind(userId, grammarPointId).first();
  return row !== null;
}

export async function getPracticeSession(
  db: D1Database,
  sessionId: string,
  userId: string,
): Promise<{ id: string; grammar_point_id: string; exercises_json: string; completed_at: string | null } | null> {
  return await db.prepare(`
    SELECT id, grammar_point_id, exercises_json, completed_at
    FROM practice_sessions WHERE id = ? AND user_id = ?
  `).bind(sessionId, userId).first();
}

export async function recordPracticeAttempt(
  db: D1Database,
  data: {
    sessionId: string;
    userId: string;
    grammarPointId: string;
    exerciseType: string;
    exerciseIndex: number;
    promptJson: string;
    userAnswer: string | null;
    isCorrect: boolean | null;
    feedbackJson: string | null;
  },
): Promise<void> {
  await db.prepare(`
    INSERT INTO practice_attempts
      (id, session_id, user_id, grammar_point_id, exercise_type, exercise_index, prompt_json, user_answer, is_correct, feedback_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    data.sessionId,
    data.userId,
    data.grammarPointId,
    data.exerciseType,
    data.exerciseIndex,
    data.promptJson,
    data.userAnswer,
    data.isCorrect === null ? null : data.isCorrect ? 1 : 0,
    data.feedbackJson,
  ).run();
}

export async function completePracticeSession(
  db: D1Database,
  sessionId: string,
  userId: string,
  grammarPointId: string,
  correctDelta: number,
  attemptDelta: number,
): Promise<void> {
  await db.prepare(`
    UPDATE practice_sessions SET completed_at = datetime('now') WHERE id = ? AND user_id = ?
  `).bind(sessionId, userId).run();

  // Mark known once 8 correct production attempts have accumulated.
  await db.prepare(`
    UPDATE grammar_progress
    SET correct_count = correct_count + ?,
        attempt_count = attempt_count + ?,
        last_practiced_at = datetime('now'),
        status = CASE WHEN correct_count + ? >= 8 THEN 'known' ELSE 'learning' END
    WHERE user_id = ? AND grammar_point_id = ?
  `).bind(correctDelta, attemptDelta, correctDelta, userId, grammarPointId).run();
}

// ---- Pre-generated practice sessions ----

export async function getPregenPracticeSession(
  db: D1Database,
  userId: string,
  grammarPointId: string,
): Promise<{ id: string; exercises_json: string } | null> {
  return await db.prepare(`
    SELECT id, exercises_json FROM pregenerated_practice_sessions
    WHERE user_id = ? AND grammar_point_id = ? AND claimed_at IS NULL
    ORDER BY created_at DESC LIMIT 1
  `).bind(userId, grammarPointId).first();
}

export async function hasPregenPracticeSession(
  db: D1Database,
  userId: string,
  grammarPointId: string,
): Promise<boolean> {
  const row = await db.prepare(`
    SELECT 1 FROM pregenerated_practice_sessions
    WHERE user_id = ? AND grammar_point_id = ? AND claimed_at IS NULL
    LIMIT 1
  `).bind(userId, grammarPointId).first();
  return row !== null;
}

export async function savePregenPracticeSession(
  db: D1Database,
  userId: string,
  grammarPointId: string,
  exercisesJson: string,
): Promise<void> {
  await db.prepare(`
    INSERT INTO pregenerated_practice_sessions (id, user_id, grammar_point_id, exercises_json)
    VALUES (?, ?, ?, ?)
  `).bind(crypto.randomUUID(), userId, grammarPointId, exercisesJson).run();
}

export async function claimPregenPracticeSession(
  db: D1Database,
  id: string,
  userId: string,
): Promise<string | null> {
  await db.prepare(`
    UPDATE pregenerated_practice_sessions
    SET claimed_at = datetime('now')
    WHERE id = ? AND user_id = ? AND claimed_at IS NULL
  `).bind(id, userId).run();
  const row = await db.prepare(`
    SELECT exercises_json FROM pregenerated_practice_sessions WHERE id = ? AND user_id = ?
  `).bind(id, userId).first<{ exercises_json: string }>();
  return row?.exercises_json ?? null;
}

/**
 * The next N grammar points for a user, in study order: points currently in
 * 'learning' (least-recently practiced first), then unseen points by
 * level/order. Known points are excluded. Drives the offline lesson queue.
 */
export async function getUpcomingGrammarPoints(
  db: D1Database,
  userId: string,
  count: number,
): Promise<Array<GrammarPoint & { progress: { status: 'new' | 'learning'; correct_count: number } | null }>> {
  const rows = await db.prepare(`
    SELECT gp.id, gp.level, gp.title, gp.pattern, gp.explanation, gp.cgw_url, gp.seed_examples, gp.order_index,
           p.status AS progress_status, p.correct_count AS progress_correct
    FROM grammar_points gp
    LEFT JOIN grammar_progress p ON p.grammar_point_id = gp.id AND p.user_id = ?
    WHERE p.status IS NULL OR p.status != 'known'
    ORDER BY CASE WHEN p.status = 'learning' THEN 0 ELSE 1 END,
             p.last_practiced_at ASC NULLS FIRST,
             gp.level, gp.order_index
    LIMIT ?
  `).bind(userId, count).all<Record<string, unknown>>();

  return rows.results.map((row) => ({
    ...rowToGrammarPoint(row as never),
    progress: row.progress_status
      ? {
          status: row.progress_status as 'new' | 'learning',
          correct_count: (row.progress_correct as number) ?? 0,
        }
      : null,
  }));
}

/**
 * Apply an offline grammar-lesson completion event. Idempotent: the event id
 * doubles as the practice_sessions row id, so replays are skipped. Consumes
 * the point's pre-generated session so the next round gets fresh exercises.
 * Returns true when the event was newly applied.
 */
export async function applyOfflinePracticeCompletion(
  db: D1Database,
  userId: string,
  event: { id: string; grammar_point_id: string; correct: number; total: number; completed_at: string },
): Promise<boolean> {
  const inserted = await db.prepare(`
    INSERT OR IGNORE INTO practice_sessions (id, user_id, grammar_point_id, exercises_json, status, is_pregenerated, completed_at)
    VALUES (?, ?, ?, '{}', 'ready', 0, ?)
  `).bind(event.id, userId, event.grammar_point_id, event.completed_at).run();
  if ((inserted.meta?.changes ?? 0) === 0) return false;

  await db.prepare(`
    INSERT INTO grammar_progress (id, user_id, grammar_point_id, status, introduced_at)
    VALUES (?, ?, ?, 'learning', datetime('now'))
    ON CONFLICT(user_id, grammar_point_id) DO NOTHING
  `).bind(crypto.randomUUID(), userId, event.grammar_point_id).run();

  await db.prepare(`
    UPDATE grammar_progress
    SET correct_count = correct_count + ?,
        attempt_count = attempt_count + ?,
        last_practiced_at = ?,
        status = CASE WHEN correct_count + ? >= 8 THEN 'known' ELSE 'learning' END
    WHERE user_id = ? AND grammar_point_id = ?
  `).bind(event.correct, event.total, event.completed_at, event.correct, userId, event.grammar_point_id).run();

  // Consume this round's pre-generated exercises so the next round is fresh
  await db.prepare(`
    UPDATE pregenerated_practice_sessions
    SET claimed_at = datetime('now')
    WHERE user_id = ? AND grammar_point_id = ? AND claimed_at IS NULL
  `).bind(userId, event.grammar_point_id).run();

  return true;
}

// ============ Sentence Coach Conversations ============

export async function createCoachConversation(
  db: D1Database,
  userId: string,
  title: string,
  inputLanguage: 'zh' | 'en',
  action: 'check' | 'explain' | 'translate' | 'ask' | null = null,
  sourceMessageId: string | null = null,
  kind: 'ask' | null = null,
): Promise<CoachConversation> {
  const id = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO coach_conversations (id, user_id, title, input_language, action, source_message_id, kind,
                                     context_kind, source, last_message_at, changed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'general', ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  `).bind(id, userId, title, inputLanguage, action, sourceMessageId, kind, kind === 'ask' || action === 'ask' ? 'ask' : 'coach').run();
  const conv = await db.prepare(`SELECT * FROM coach_conversations WHERE id = ?`)
    .bind(id).first<CoachConversation>();
  return conv!;
}

export async function getCoachConversations(
  db: D1Database,
  userId: string,
  limit = 50,
): Promise<(CoachConversation & { message_count: number; pending_reply: number; failed_reply: number })[]> {
  // pending_reply / failed_reply: Claude is still answering in the background / gave up (Retry).
  const r = await db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM coach_messages m WHERE m.conversation_id = c.id) as message_count,
      EXISTS (SELECT 1 FROM coach_messages m WHERE m.conversation_id = c.id AND m.status = 'pending') as pending_reply,
      EXISTS (SELECT 1 FROM coach_messages m WHERE m.conversation_id = c.id AND m.status = 'failed') as failed_reply
    FROM coach_conversations c
    WHERE c.user_id = ? AND c.deleted_at IS NULL
      -- The Coach lists its own chats; Claude threads of other contexts (a card's Ask Claude, practice,
      -- Discuss — docs/CHAT.md "Claude threads") live in the same table but not on the Coach page.
      AND (c.context_kind IS NULL OR c.context_kind = 'general')
    ORDER BY c.updated_at DESC
    LIMIT ?
  `).bind(userId, limit).all<CoachConversation & { message_count: number; pending_reply: number; failed_reply: number }>();
  return r.results;
}

export async function getCoachConversation(
  db: D1Database,
  id: string,
  userId: string,
): Promise<CoachConversation | null> {
  const r = await db.prepare(`
    SELECT * FROM coach_conversations WHERE id = ? AND user_id = ? AND deleted_at IS NULL
  `).bind(id, userId).first<CoachConversation>();
  return r ?? null;
}

/** The conversation "Open in Coach" already made from this chat message, if any. */
export async function getCoachConversationBySource(
  db: D1Database,
  userId: string,
  sourceMessageId: string,
): Promise<CoachConversation | null> {
  const r = await db.prepare(`
    SELECT * FROM coach_conversations WHERE user_id = ? AND source_message_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1
  `).bind(userId, sourceMessageId).first<CoachConversation>();
  return r ?? null;
}

export async function getCoachMessages(
  db: D1Database,
  conversationId: string,
): Promise<CoachMessage[]> {
  const r = await db.prepare(`
    SELECT * FROM coach_messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC
  `).bind(conversationId).all<CoachMessage>();
  return r.results;
}

export async function addCoachMessage(
  db: D1Database,
  conversationId: string,
  role: 'user' | 'assistant',
  contentType: CoachMessage['content_type'],
  content: string,
  toolResults: string | null = null,
  status: 'pending' | null = null,
): Promise<CoachMessage> {
  const id = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO coach_messages (id, conversation_id, role, content_type, content, tool_results, status, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  `).bind(id, conversationId, role, contentType, content, toolResults, status).run();
  // The thread's inbox fields (last message, preview, changed_at; services/claude-agent/store.ts).
  await touchThreadStatement(db, conversationId).run();
  const msg = await db.prepare(`SELECT * FROM coach_messages WHERE id = ?`)
    .bind(id).first<CoachMessage>();
  return msg!;
}

export async function deleteCoachConversation(
  db: D1Database,
  id: string,
  userId: string,
): Promise<boolean> {
  const conv = await getCoachConversation(db, id, userId);
  if (!conv) return false;
  await db.prepare(`DELETE FROM coach_messages WHERE conversation_id = ?`).bind(id).run();
  await db.prepare(`DELETE FROM coach_conversations WHERE id = ?`).bind(id).run();
  return true;
}

// ============ Note Sentence Sets ============

/**
 * Sentence sets are stored as whole sets: generating replaces every row for a
 * note in one go, and every surviving row gets the same `updated_at`. Clients
 * sync with "give me every sentence touched since X" and replace their local
 * rows for each note that comes back, which stays correct because a note's set
 * is never partially updated.
 */

export interface NoteSentenceInput {
  hanzi: string;
  pinyin: string | null;
  translation: string | null;
  audioUrl: string | null;
  focus: string | null;
  focusNote: string | null;
  /** The learner's lesson structure the sentence uses ("除了…还…", migration 0151); null = none. */
  structure?: string | null;
  /** The "Example sentence style" it was written in (migration 0155, shared/study/sentenceStyle.ts); null = unknown. */
  style?: string | null;
  /** The pinyin check version this row's pinyin went through (services/sentence-pinyin.ts, migration 0156); null = not checked. */
  pinyinChecked?: number | null;
}

export async function getNoteSentences(db: D1Database, noteId: string): Promise<NoteSentence[]> {
  const result = await db
    .prepare('SELECT * FROM note_sentences WHERE note_id = ? ORDER BY position ASC')
    .bind(noteId)
    .all<NoteSentence>();
  return result.results;
}

/** Replace a note's generated set (the card's own sentence row stays). Returns every stored row. */
export async function replaceNoteSentences(
  db: D1Database,
  noteId: string,
  sentences: NoteSentenceInput[]
): Promise<NoteSentence[]> {
  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [
    // The card's own sentence row (is_card, db/card-sentence.ts) is never part of a regeneration.
    db.prepare('DELETE FROM note_sentences WHERE note_id = ? AND is_card = 0').bind(noteId),
    // …but it travels with the new set (devices replace a note's rows with the ones a sync hands them).
    db.prepare('UPDATE note_sentences SET updated_at = ? WHERE note_id = ? AND is_card = 1').bind(now, noteId),
  ];

  sentences.forEach((sentence, index) => {
    statements.push(
      db
        .prepare(
          `INSERT INTO note_sentences
             (id, note_id, position, hanzi, pinyin, translation, audio_url, focus, focus_note, structure, style, pinyin_checked, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          crypto.randomUUID(),
          noteId,
          index,
          sentence.hanzi,
          sentence.pinyin,
          sentence.translation,
          sentence.audioUrl,
          sentence.focus,
          sentence.focusNote,
          sentence.structure ?? null,
          sentence.style ?? null,
          sentence.pinyinChecked ?? null,
          now,
          now
        )
    );
  });

  await db.batch(statements);
  return getNoteSentences(db, noteId);
}

/**
 * Add rows after a note's set, keeping the rows (ids, clips, cached breakdowns) it has.
 * Every existing row of the note is touched too: `/api/sentences/changes` hands sets out
 * whole (the client replaces a note's rows with the ones in the response), so the old rows
 * must travel with the new ones.
 */
export async function appendNoteSentences(
  db: D1Database,
  noteId: string,
  sentences: NoteSentenceInput[]
): Promise<NoteSentence[]> {
  const now = new Date().toISOString();
  const last = await db
    .prepare('SELECT MAX(position) AS position FROM note_sentences WHERE note_id = ?')
    .bind(noteId)
    .first<{ position: number | null }>();
  const start = (last?.position ?? -1) + 1;
  const statements: D1PreparedStatement[] = [
    db.prepare('UPDATE note_sentences SET updated_at = ? WHERE note_id = ?').bind(now, noteId),
  ];
  sentences.forEach((sentence, index) => {
    statements.push(
      db
        .prepare(
          `INSERT INTO note_sentences
             (id, note_id, position, hanzi, pinyin, translation, audio_url, focus, focus_note, structure, style, pinyin_checked, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          crypto.randomUUID(),
          noteId,
          start + index,
          sentence.hanzi,
          sentence.pinyin,
          sentence.translation,
          sentence.audioUrl,
          sentence.focus,
          sentence.focusNote,
          sentence.structure ?? null,
          sentence.style ?? null,
          sentence.pinyinChecked ?? null,
          now,
          now
        )
    );
  });
  await db.batch(statements);
  return getNoteSentences(db, noteId);
}

/**
 * Listening cards' background top-up (shared/study/listenContext.ts): of these notes (the
 * caller's), the ones with fewer than `min` NATURAL sentences in total — the card's own sentence
 * (its own row since migration 0154) plus the set's rows not written around a look-alike (focus
 * shared_character / contrast, shared/study/sentenceFocus.ts) — that may be asked for again: no job for the
 * note in the last day (queued, done or failed — at most one top-up a day, so a model that
 * keeps returning too few never loops) and not given up on (3 failed attempts).
 */
export async function getNotesForSentenceTopUp(
  db: D1Database,
  userId: string,
  noteIds: string[],
  min: number
): Promise<Array<{ id: string; total: number }>> {
  const ids = noteIds.slice(0, 50);
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(',');
  const contrived = CONTRIVED_SENTENCE_FOCUSES.map(() => '?').join(',');
  const rows = await db
    .prepare(`
      SELECT n.id,
        (SELECT COUNT(*) FROM note_sentences ns WHERE ns.note_id = n.id
          AND COALESCE(ns.focus, '') NOT IN (${contrived})) AS total
      FROM notes n
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND n.id IN (${placeholders})
        AND NOT EXISTS (
          SELECT 1 FROM note_sentence_jobs j
          WHERE j.note_id = n.id
            AND (j.updated_at > datetime('now', '-1 day') OR (j.status = 'error' AND j.attempts >= 3))
        )
    `)
    .bind(...CONTRIVED_SENTENCE_FOCUSES, userId, ...ids)
    .all<{ id: string; total: number }>();
  return rows.results.filter((r) => r.total < min);
}

/**
 * The rows "Listen in context" judges a note's sentences by (shared/study/listenContext.ts `listenTopUpCounts`):
 * per note its hanzi (the word the levels are judged against) and every sentence row's text + focus.
 */
export async function getNoteSentenceTexts(
  db: D1Database,
  noteIds: string[]
): Promise<Map<string, { word: string; rows: Array<{ id: string; hanzi: string; focus: string | null; is_card: number }> }>> {
  const out = new Map<string, { word: string; rows: Array<{ id: string; hanzi: string; focus: string | null; is_card: number }> }>();
  const ids = noteIds.slice(0, 50);
  if (ids.length === 0) return out;
  const placeholders = ids.map(() => '?').join(',');
  const notes = await db
    .prepare(`SELECT id, hanzi FROM notes WHERE id IN (${placeholders})`)
    .bind(...ids)
    .all<{ id: string; hanzi: string }>();
  for (const n of notes.results) out.set(n.id, { word: n.hanzi, rows: [] });
  const rows = await db
    .prepare(`SELECT id, note_id, hanzi, focus, is_card FROM note_sentences WHERE note_id IN (${placeholders}) ORDER BY position ASC`)
    .bind(...ids)
    .all<{ id: string; note_id: string; hanzi: string; focus: string | null; is_card: number }>();
  for (const r of rows.results) out.get(r.note_id)?.rows.push({ id: r.id, hanzi: r.hanzi, focus: r.focus, is_card: r.is_card });
  return out;
}

/**
 * The Sentence round's top-up (shared/study/sentenceHistory.ts moreSentencesWanted): the caller's notes
 * with their sentence total (card sentence + set), skipping a note whose sentence job is already queued
 * in the last 10 minutes (one in flight is enough) or that failed three times today. No once-a-day rule:
 * the fresh buffer is refilled as the rounds use it.
 */
export async function getNotesForRoundTopUp(
  db: D1Database,
  userId: string,
  noteIds: string[],
): Promise<Array<{ id: string; total: number }>> {
  const ids = noteIds.slice(0, 50);
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(',');
  const rows = await db
    .prepare(`
      SELECT n.id,
        (SELECT COUNT(*) FROM note_sentences ns WHERE ns.note_id = n.id) AS total
      FROM notes n
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND n.id IN (${placeholders})
        AND NOT EXISTS (
          SELECT 1 FROM note_sentence_jobs j
          WHERE j.note_id = n.id
            AND ((j.status = 'queued' AND j.updated_at > datetime('now', '-10 minutes'))
              OR (j.status = 'error' AND j.attempts >= 3 AND j.updated_at > datetime('now', '-1 day')))
        )
    `)
    .bind(userId, ...ids)
    .all<{ id: string; total: number }>();
  return rows.results;
}

/** Delete a note's generated set; the card's own sentence row stays (and is touched so devices drop the rest). */
export async function deleteNoteSentences(db: D1Database, noteId: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM note_sentences WHERE note_id = ? AND is_card = 0').bind(noteId),
    db.prepare('UPDATE note_sentences SET updated_at = ? WHERE note_id = ? AND is_card = 1').bind(new Date().toISOString(), noteId),
  ]);
}

/** Attach an audio URL to one sentence (TTS is generated after the row exists). */
export async function setNoteSentenceAudio(
  db: D1Database,
  sentenceId: string,
  audioUrl: string,
  provider: 'minimax' | 'azure' | 'gtts' | null = null
): Promise<void> {
  // updated_at bumps so /api/sentences/changes carries the new clip down to
  // devices that already have the row cached. ISO like every other write to this
  // column: the clients' cursor is an ISO server_time, and a datetime('now') value
  // ("YYYY-MM-DD HH:MM:SS") string-compares BELOW an ISO time of the same day, so
  // the clip never reached a device that had synced earlier that day.
  await db
    .prepare(
      'UPDATE note_sentences SET audio_url = ?, audio_provider = ?, updated_at = ? WHERE id = ?'
    )
    .bind(audioUrl, provider, new Date().toISOString(), sentenceId)
    .run();
  // (Devices get the whole note's rows whenever one of them changed: getNoteSentencesForUser.)
}

/**
 * New punctuation for a note's card sentence (the comma repair, services/sentence-commas — called only by the
 * content service's `repunctuateSentence`), only while it still says `from`. `pinyin` null = leave the pinyin.
 * The card row follows (db/card-sentence.ts; a set row now saying the same is merged into it). True = written.
 */
export async function repunctuateNoteClue(db: D1Database, noteId: string, from: string, hanzi: string, pinyin: string | null): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE notes SET sentence_clue = ?, sentence_clue_pinyin = CASE WHEN ? IS NULL THEN sentence_clue_pinyin ELSE ? END,
              updated_at = datetime('now')
        WHERE id = ? AND sentence_clue = ?`
    )
    .bind(hanzi, pinyin, pinyin, noteId, from)
    .run();
  if ((res.meta?.changes ?? 0) === 0) return false;
  await syncCardSentences(db, [noteId]);
  await db.prepare("UPDATE decks SET updated_at = datetime('now') WHERE id = (SELECT deck_id FROM notes WHERE id = ?)").bind(noteId).run();
  return true;
}

/**
 * New punctuation for one set row (the comma repair; content service only), only while it still says `from`.
 * Every row of the note is touched (devices replace a note's rows from any sync that mentions it); a row now
 * saying exactly the card sentence is merged into the card row. Returns the note id, or null when not written.
 */
export async function repunctuateNoteSentence(db: D1Database, sentenceId: string, from: string, hanzi: string, pinyin: string | null): Promise<string | null> {
  const now = new Date().toISOString();
  const res = await db
    .prepare(
      `UPDATE note_sentences SET hanzi = ?, pinyin = CASE WHEN ? IS NULL THEN pinyin ELSE ? END, updated_at = ?
        WHERE id = ? AND is_card = 0 AND hanzi = ?`
    )
    .bind(hanzi, pinyin, pinyin, now, sentenceId, from)
    .run();
  if ((res.meta?.changes ?? 0) === 0) return null;
  const row = await db.prepare('SELECT note_id FROM note_sentences WHERE id = ?').bind(sentenceId).first<{ note_id: string }>();
  if (!row) return null;
  await db.prepare('UPDATE note_sentences SET updated_at = ? WHERE note_id = ?').bind(now, row.note_id).run();
  await syncCardSentences(db, [row.note_id]);
  return row.note_id;
}

/**
 * A card sentence rewritten without its stray foreign word (the sentence repair; content service only): text,
 * pinyin and English, only while it still says `from`. True = written.
 */
export async function rewriteNoteClue(db: D1Database, noteId: string, from: string, hanzi: string, pinyin: string, translation: string | null): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE notes SET sentence_clue = ?, sentence_clue_pinyin = ?, sentence_clue_translation = COALESCE(?, sentence_clue_translation),
              updated_at = datetime('now')
        WHERE id = ? AND sentence_clue = ?`
    )
    .bind(hanzi, pinyin, translation, noteId, from)
    .run();
  if ((res.meta?.changes ?? 0) === 0) return false;
  await syncCardSentences(db, [noteId]);
  await db.prepare("UPDATE decks SET updated_at = datetime('now') WHERE id = (SELECT deck_id FROM notes WHERE id = ?)").bind(noteId).run();
  return true;
}

/**
 * One set row rewritten without its stray foreign word (content service only): text, pinyin, English; its cached
 * breakdown dropped (the words changed). Every row of the note and the note are touched. Note id, or null.
 */
export async function rewriteNoteSentence(db: D1Database, sentenceId: string, from: string, hanzi: string, pinyin: string, translation: string | null): Promise<string | null> {
  const now = new Date().toISOString();
  const res = await db
    .prepare(
      `UPDATE note_sentences SET hanzi = ?, pinyin = ?, translation = COALESCE(?, translation), explanation = NULL, updated_at = ?
        WHERE id = ? AND is_card = 0 AND hanzi = ?`
    )
    .bind(hanzi, pinyin, translation, now, sentenceId, from)
    .run();
  if ((res.meta?.changes ?? 0) === 0) return null;
  const row = await db.prepare('SELECT note_id FROM note_sentences WHERE id = ?').bind(sentenceId).first<{ note_id: string }>();
  if (!row) return null;
  await db.prepare('UPDATE note_sentences SET updated_at = ? WHERE note_id = ?').bind(now, row.note_id).run();
  await syncCardSentences(db, [row.note_id]);
  return row.note_id;
}

/**
 * Drop a card sentence that could not be repaired (content service only), only while it still says `from`: the
 * note keeps no example sentence (its card row goes, the other rows are touched). Returns the old clip key to
 * clean up, '' when there was none, or null when nothing was written.
 */
export async function dropNoteClue(db: D1Database, noteId: string, from: string): Promise<string | null> {
  const before = await db.prepare('SELECT sentence_clue_audio_url FROM notes WHERE id = ? AND sentence_clue = ?').bind(noteId, from).first<{ sentence_clue_audio_url: string | null }>();
  if (!before) return null;
  const res = await db
    .prepare(
      `UPDATE notes SET sentence_clue = NULL, sentence_clue_pinyin = NULL, sentence_clue_translation = NULL, sentence_clue_audio_url = NULL,
              sentence_clue_audio_provider = NULL, sentence_clue_audio_voice = NULL, sentence_clue_audio_model = NULL,
              sentence_clue_audio_settings = NULL, updated_at = datetime('now')
        WHERE id = ? AND sentence_clue = ?`
    )
    .bind(noteId, from)
    .run();
  if ((res.meta?.changes ?? 0) === 0) return null;
  await syncCardSentences(db, [noteId]);
  await db.prepare("UPDATE decks SET updated_at = datetime('now') WHERE id = (SELECT deck_id FROM notes WHERE id = ?)").bind(noteId).run();
  return before.sentence_clue_audio_url ?? '';
}

/**
 * Drop one set row that could not be repaired (content service only), only while it still says `from`. The note
 * and its other rows are touched (devices replace a note's rows from a sync). Returns the old clip key ('' = none),
 * or null when nothing was deleted.
 */
export async function dropNoteSentence(db: D1Database, sentenceId: string, from: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT note_id, audio_url FROM note_sentences WHERE id = ? AND is_card = 0 AND hanzi = ?')
    .bind(sentenceId, from)
    .first<{ note_id: string; audio_url: string | null }>();
  if (!row) return null;
  const res = await db.prepare('DELETE FROM note_sentences WHERE id = ? AND is_card = 0 AND hanzi = ?').bind(sentenceId, from).run();
  if ((res.meta?.changes ?? 0) === 0) return null;
  await db.batch([
    db.prepare('UPDATE note_sentences SET updated_at = ? WHERE note_id = ?').bind(new Date().toISOString(), row.note_id),
    db.prepare("UPDATE notes SET updated_at = datetime('now') WHERE id = ?").bind(row.note_id),
  ]);
  return row.audio_url ?? '';
}

// ============ Audio quality (which provider made each clip) ============

export interface AudioQualityCounts {
  minimax: number;
  /** Azure Speech (the backup provider, docs/AUDIO.md "Providers"). */
  azure: number;
  gtts: number;
  unknown: number;
}

export interface AudioQualityStats {
  notes: AudioQualityCounts;
  clues: AudioQualityCounts;
  sentences: AudioQualityCounts;
}

function countsFromRows(rows: Array<{ provider: string | null; n: number }>): AudioQualityCounts {
  const counts: AudioQualityCounts = { minimax: 0, azure: 0, gtts: 0, unknown: 0 };
  for (const row of rows) {
    if (row.provider === 'minimax') counts.minimax += row.n;
    else if (row.provider === 'azure') counts.azure += row.n;
    else if (row.provider === 'gtts') counts.gtts += row.n;
    else counts.unknown += row.n;
  }
  return counts;
}

/** How many of the user's clips came from each provider, per clip kind. */
export async function getAudioQualityStats(db: D1Database, userId: string): Promise<AudioQualityStats> {
  const [notes, clues, sentences] = await Promise.all([
    db.prepare(`
      SELECT n.audio_provider AS provider, COUNT(*) AS n FROM notes n
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND n.audio_url IS NOT NULL
      GROUP BY n.audio_provider
    `).bind(userId).all<{ provider: string | null; n: number }>(),
    db.prepare(`
      SELECT n.sentence_clue_audio_provider AS provider, COUNT(*) AS n FROM notes n
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND n.sentence_clue_audio_url IS NOT NULL
      GROUP BY n.sentence_clue_audio_provider
    `).bind(userId).all<{ provider: string | null; n: number }>(),
    db.prepare(`
      SELECT ns.audio_provider AS provider, COUNT(*) AS n FROM note_sentences ns
      JOIN notes n ON ns.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND ns.audio_url IS NOT NULL AND ns.is_card = 0
      GROUP BY ns.audio_provider
    `).bind(userId).all<{ provider: string | null; n: number }>(),
  ]);
  return {
    notes: countsFromRows(notes.results ?? []),
    clues: countsFromRows(clues.results ?? []),
    sentences: countsFromRows(sentences.results ?? []),
  };
}

export interface UnclassifiedAudio {
  notes: Array<{ id: string; audio_url: string }>;
  clues: Array<{ id: string; audio_url: string }>;
  sentences: Array<{ id: string; audio_url: string }>;
}

/** Clips stored before their provider was recorded, due-soonest first. */
export async function getUnclassifiedAudio(
  db: D1Database,
  userId: string,
  limit: number
): Promise<UnclassifiedAudio> {
  const [notes, clues, sentences] = await Promise.all([
    db.prepare(`
      SELECT n.id, n.audio_url FROM notes n
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND n.audio_url IS NOT NULL AND n.audio_provider IS NULL
      LIMIT ?
    `).bind(userId, limit).all<{ id: string; audio_url: string }>(),
    db.prepare(`
      SELECT n.id, n.sentence_clue_audio_url AS audio_url FROM notes n
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND n.sentence_clue_audio_url IS NOT NULL
        AND n.sentence_clue_audio_provider IS NULL
      LIMIT ?
    `).bind(userId, limit).all<{ id: string; audio_url: string }>(),
    db.prepare(`
      SELECT ns.id, ns.audio_url FROM note_sentences ns
      JOIN notes n ON ns.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND ns.audio_url IS NOT NULL AND ns.audio_provider IS NULL AND ns.is_card = 0
      LIMIT ?
    `).bind(userId, limit).all<{ id: string; audio_url: string }>(),
  ]);
  return {
    notes: notes.results ?? [],
    clues: clues.results ?? [],
    sentences: sentences.results ?? [],
  };
}

/** A sentence-set row by id, for background jobs that carry no user. */
export async function getNoteSentenceByIdUnscoped(
  db: D1Database,
  sentenceId: string
): Promise<{ id: string; note_id: string; hanzi: string; audio_url: string | null } | null> {
  return db
    .prepare('SELECT id, note_id, hanzi, audio_url FROM note_sentences WHERE id = ?')
    .bind(sentenceId)
    .first<{ id: string; note_id: string; hanzi: string; audio_url: string | null }>();
}

export async function setNoteAudioProvider(db: D1Database, noteId: string, provider: string): Promise<void> {
  await db.prepare('UPDATE notes SET audio_provider = ? WHERE id = ?').bind(provider, noteId).run();
}

export async function setClueAudioProvider(db: D1Database, noteId: string, provider: string): Promise<void> {
  await db.prepare('UPDATE notes SET sentence_clue_audio_provider = ? WHERE id = ?').bind(provider, noteId).run();
  await db.prepare('UPDATE note_sentences SET audio_provider = ? WHERE id = ?').bind(provider, `${noteId}-card`).run();
}

export async function setSentenceAudioProvider(db: D1Database, sentenceId: string, provider: string): Promise<void> {
  await db.prepare('UPDATE note_sentences SET audio_provider = ? WHERE id = ?').bind(provider, sentenceId).run();
}

export interface FallbackAudioTargets {
  notes: string[];
  clues: string[];
  sentences: string[];
}

/** Clips known to have come from the Google fallback, due-soonest first. */
export async function getFallbackAudioTargets(
  db: D1Database,
  userId: string,
  limit: number
): Promise<FallbackAudioTargets> {
  const [notes, clues, sentences] = await Promise.all([
    db.prepare(`
      SELECT n.id, MIN(c.next_review_at) AS due FROM notes n
      JOIN decks d ON n.deck_id = d.id
      LEFT JOIN cards c ON c.note_id = n.id
      WHERE d.user_id = ? AND n.audio_url IS NOT NULL AND n.audio_provider = 'gtts'
      GROUP BY n.id ORDER BY due IS NULL, due ASC LIMIT ?
    `).bind(userId, limit).all<{ id: string }>(),
    db.prepare(`
      SELECT n.id, MIN(c.next_review_at) AS due FROM notes n
      JOIN decks d ON n.deck_id = d.id
      LEFT JOIN cards c ON c.note_id = n.id
      WHERE d.user_id = ? AND n.sentence_clue_audio_url IS NOT NULL
        AND n.sentence_clue_audio_provider = 'gtts'
      GROUP BY n.id ORDER BY due IS NULL, due ASC LIMIT ?
    `).bind(userId, limit).all<{ id: string }>(),
    db.prepare(`
      SELECT ns.id FROM note_sentences ns
      JOIN notes n ON ns.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND ns.audio_url IS NOT NULL AND ns.audio_provider = 'gtts' AND ns.is_card = 0
      LIMIT ?
    `).bind(userId, limit).all<{ id: string }>(),
  ]);
  return {
    notes: (notes.results ?? []).map(r => r.id),
    clues: (clues.results ?? []).map(r => r.id),
    sentences: (sentences.results ?? []).map(r => r.id),
  };
}

/**
 * The user's sentence rows that changed since `since` (ISO timestamp), as whole notes: every row of a note
 * one of whose rows changed — or whose note changed (its card sentence may have been removed) — so a device
 * can replace a note's rows with exactly what comes back. `note_ids` = every note touched (a note with no
 * row left comes back in it with none). No `since` = a full dump.
 */
export async function getNoteSentencesForUser(
  db: D1Database,
  userId: string,
  since?: string | null
): Promise<{ sentences: NoteSentence[]; noteIds: string[] | null }> {
  if (!since) {
    const all = await db
      .prepare(`
        SELECT ns.* FROM note_sentences ns
        JOIN notes n ON ns.note_id = n.id
        JOIN decks d ON n.deck_id = d.id
        WHERE d.user_id = ?
        ORDER BY ns.note_id, ns.position`)
      .bind(userId)
      .all<NoteSentence>();
    return { sentences: all.results, noteIds: null };
  }
  // notes.updated_at is SQLite datetime, the rows' is ISO: both compared through datetime().
  const touched = `
    SELECT ns.note_id AS id FROM note_sentences ns
      JOIN notes n ON ns.note_id = n.id JOIN decks d ON n.deck_id = d.id
     WHERE d.user_id = ?1 AND ns.updated_at > ?2
    UNION
    SELECT n.id FROM notes n JOIN decks d ON n.deck_id = d.id
     WHERE d.user_id = ?1 AND datetime(n.updated_at) >= datetime(?2)`;
  const [rows, ids] = await db.batch([
    db.prepare(`SELECT ns.* FROM note_sentences ns WHERE ns.note_id IN (${touched}) ORDER BY ns.note_id, ns.position`).bind(userId, since),
    db.prepare(touched).bind(userId, since),
  ]);
  return {
    sentences: (rows.results ?? []) as NoteSentence[],
    noteIds: ((ids.results ?? []) as Array<{ id: string }>).map((r) => r.id),
  };
}

/** Notes per page of `/api/sentences/changes?limit=` (a note holds up to 120 rows; ~12 is usual). */
export const SENTENCE_PAGE_NOTES = 150;
export const SENTENCE_PAGE_MAX_NOTES = 500;

/**
 * One page of the sentence sync: the rows of at most `limit` notes, by note id after `after` — a whole note's
 * rows are always on one page. With `since`, the notes whose rows or note changed since then (as
 * getNoteSentencesForUser); without, every note of the user that has rows (a full download, page by page).
 * `next` is the last note id when the page is full (ask again with `after` = next), else null.
 *
 * Why pages (Dec 2026): a full download of a big collection (thousands of notes × their sets) answered 500
 * every time — past D1's 50 MB result limit and the Worker's memory — and a device whose cursor was reset
 * (an offline "clear this set") asked for it on every sync, forever.
 */
export async function getNoteSentencesPage(
  db: D1Database,
  userId: string,
  opts: { since?: string | null; after?: string | null; limit?: number }
): Promise<{ sentences: NoteSentence[]; noteIds: string[]; next: string | null }> {
  const limit = Math.max(1, Math.min(SENTENCE_PAGE_MAX_NOTES, Math.floor(opts.limit ?? SENTENCE_PAGE_NOTES)));
  const after = opts.after ?? '';
  const idsSql = opts.since
    ? `SELECT id FROM (
         SELECT ns.note_id AS id FROM note_sentences ns
           JOIN notes n ON ns.note_id = n.id JOIN decks d ON n.deck_id = d.id
          WHERE d.user_id = ?1 AND ns.updated_at > ?2
         UNION
         SELECT n.id FROM notes n JOIN decks d ON n.deck_id = d.id
          WHERE d.user_id = ?1 AND datetime(n.updated_at) >= datetime(?2)
       ) WHERE id > ?3 ORDER BY id LIMIT ?4`
    : `SELECT n.id FROM notes n JOIN decks d ON n.deck_id = d.id
        WHERE d.user_id = ?1 AND n.id > ?3 AND EXISTS (SELECT 1 FROM note_sentences ns WHERE ns.note_id = n.id)
        ORDER BY n.id LIMIT ?4`;
  const idRows = await db.prepare(idsSql).bind(userId, opts.since ?? null, after, limit).all<{ id: string }>();
  const noteIds = (idRows.results ?? []).map((r) => r.id);
  const sentences: NoteSentence[] = [];
  if (noteIds.length) {
    // D1: at most 100 bound parameters per statement.
    const stmts: D1PreparedStatement[] = [];
    for (let i = 0; i < noteIds.length; i += 90) {
      const chunk = noteIds.slice(i, i + 90);
      stmts.push(
        db.prepare(`SELECT * FROM note_sentences WHERE note_id IN (${chunk.map(() => '?').join(',')}) ORDER BY note_id, position`).bind(...chunk)
      );
    }
    for (const res of await db.batch<NoteSentence>(stmts)) sentences.push(...((res.results ?? []) as NoteSentence[]));
  }
  return { sentences, noteIds, next: noteIds.length >= limit ? noteIds[noteIds.length - 1] : null };
}

// ============ Quests (tile-map mini-games) ============

/** Row as stored — `world` is the QuestWorld JSON blob. */
export interface QuestRow {
  id: string;
  user_id: string;
  title: string;
  topic: string | null;
  difficulty: string;
  status: 'generating' | 'ready' | 'error';
  world: string | null;
  error: string | null;
  completed_at: string | null;
  best_moves: number | null;
  play_count: number;
  progress: string | null;
  created_at: string;
}

export async function createQuest(
  db: D1Database,
  userId: string,
  params: { title: string; topic: string | null; difficulty: string }
): Promise<string> {
  const id = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO quests (id, user_id, title, topic, difficulty, status)
    VALUES (?, ?, ?, ?, ?, 'generating')
  `).bind(id, userId, params.title, params.topic, params.difficulty).run();
  return id;
}

/** Breadcrumb of how far generation got, so a stuck quest says where it died. */
export async function setQuestProgress(db: D1Database, id: string, progress: string): Promise<void> {
  await db.prepare(`UPDATE quests SET progress = ? WHERE id = ?`).bind(progress.slice(0, 200), id).run();
}

/** Put a failed quest back in the queue's hands, keeping its topic and settings. */
export async function resetQuestForRetry(db: D1Database, id: string, userId: string): Promise<void> {
  await db.prepare(`
    UPDATE quests
    SET status = 'generating', error = NULL, progress = 'queued', created_at = datetime('now')
    WHERE id = ? AND user_id = ?
  `).bind(id, userId).run();
}

export async function setQuestWorld(
  db: D1Database,
  id: string,
  title: string,
  world: unknown
): Promise<void> {
  await db.prepare(`
    UPDATE quests SET status = 'ready', title = ?, world = ?, error = NULL, progress = NULL WHERE id = ?
  `).bind(title, JSON.stringify(world), id).run();
}

export async function setQuestError(db: D1Database, id: string, error: string): Promise<void> {
  await db.prepare(`UPDATE quests SET status = 'error', error = ? WHERE id = ?`)
    .bind(error.slice(0, 500), id)
    .run();
}

export async function listQuests(db: D1Database, userId: string): Promise<QuestRow[]> {
  const result = await db.prepare(`
    SELECT * FROM quests WHERE user_id = ? ORDER BY created_at DESC LIMIT 30
  `).bind(userId).all<QuestRow>();
  return result.results;
}

export async function getQuest(db: D1Database, id: string, userId: string): Promise<QuestRow | null> {
  const row = await db.prepare(`SELECT * FROM quests WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .first<QuestRow>();
  return row ?? null;
}

/** Consumer-side lookup: the queue message has no user context. */
export async function getQuestUnscoped(db: D1Database, id: string): Promise<QuestRow | null> {
  const row = await db.prepare(`SELECT * FROM quests WHERE id = ?`).bind(id).first<QuestRow>();
  return row ?? null;
}

/** Record a finished play-through, keeping the fewest moves it has ever taken. */
export async function recordQuestCompletion(
  db: D1Database,
  id: string,
  userId: string,
  moves: number
): Promise<void> {
  await db.prepare(`
    UPDATE quests
    SET completed_at = COALESCE(completed_at, datetime('now')),
        play_count = play_count + 1,
        best_moves = CASE
          WHEN best_moves IS NULL OR ? < best_moves THEN ?
          ELSE best_moves
        END
    WHERE id = ? AND user_id = ?
  `).bind(moves, moves, id, userId).run();
}

export async function deleteQuest(db: D1Database, id: string, userId: string): Promise<void> {
  await db.prepare(`DELETE FROM quests WHERE id = ? AND user_id = ?`).bind(id, userId).run();
}

/** A generation that never came back (worker died mid-flight) shows as failed. */
export async function markStaleQuests(
  db: D1Database,
  userId: string,
  maxAgeSeconds = 1200
): Promise<void> {
  await db.prepare(`
    UPDATE quests
    SET status = 'error',
        error = 'Generation timed out — ' || COALESCE('stopped at: ' || progress, 'it never started') || '. Tap retry.'
    WHERE user_id = ?
      AND status = 'generating'
      AND created_at <= datetime('now', '-' || ? || ' seconds')
  `).bind(userId, maxAgeSeconds).run();
}

// ============ Sentence set pre-generation ============

/**
 * Notes that still need a sentence set, most useful first.
 *
 * "Most useful" means what the learner is about to see: notes with cards due
 * soonest come first, then the newest notes. Notes already generated, already
 * queued, or that failed repeatedly are excluded, so repeated sweeps walk
 * steadily through the backlog instead of retrying the same handful.
 */
export async function getNotesNeedingSentenceSets(
  db: D1Database,
  userId: string,
  limit: number,
  priorityNoteIds: string[] = []
): Promise<Array<{ id: string }>> {
  const results: Array<{ id: string }> = [];
  const seen = new Set<string>();

  // A job still marked 'queued' after a day never came back (lost message,
  // worker restart) — let those notes be picked up again rather than starve.
  const isEligible = `
    NOT EXISTS (SELECT 1 FROM note_sentences ns WHERE ns.note_id = n.id AND ns.is_card = 0)
    AND NOT EXISTS (
      SELECT 1 FROM note_sentence_jobs j
      WHERE j.note_id = n.id
        AND (
          (j.status = 'queued' AND j.updated_at > datetime('now', '-1 day'))
          OR (j.status = 'error' AND j.attempts >= 3)
        )
    )
  `;

  // 1. Notes the caller explicitly asked for (the current study queue), in the caller's order. D1 refuses a
  // statement with more than 100 bound parameters: the web sends up to 120 ids, so they go in chunks (Dec 2026:
  // every prefetch of a learner with 99+ upcoming notes answered 500, "too many SQL variables").
  const ids = [...new Set(priorityNoteIds)].slice(0, 200);
  for (let i = 0; i < ids.length && results.length < limit; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const placeholders = chunk.map(() => '?').join(',');
    const priority = await db
      .prepare(`
        SELECT n.id FROM notes n
        JOIN decks d ON n.deck_id = d.id
        WHERE d.user_id = ? AND n.id IN (${placeholders}) AND ${isEligible}
      `)
      .bind(userId, ...chunk)
      .all<{ id: string }>();
    const eligible = new Set((priority.results ?? []).map((r) => r.id));
    for (const id of chunk) {
      if (results.length >= limit) break;
      if (eligible.has(id) && !seen.has(id)) {
        seen.add(id);
        results.push({ id });
      }
    }
  }

  // 2. Fill the rest from the due-soonest backlog
  if (results.length < limit) {
    const backlog = await db
      .prepare(`
        SELECT n.id, MIN(c.next_review_at) AS due_at FROM notes n
        JOIN decks d ON n.deck_id = d.id
        LEFT JOIN cards c ON c.note_id = n.id
        WHERE d.user_id = ? AND ${isEligible}
        GROUP BY n.id
        ORDER BY due_at IS NULL, due_at ASC, n.created_at DESC
        LIMIT ?
      `)
      .bind(userId, limit - results.length + seen.size)
      .all<{ id: string }>();
    for (const row of backlog.results) {
      if (results.length >= limit) break;
      if (!seen.has(row.id)) {
        seen.add(row.id);
        results.push(row);
      }
    }
  }

  return results;
}

/** How many of the user's notes still have no sentence set. */
export async function countNotesWithoutSentenceSets(
  db: D1Database,
  userId: string
): Promise<number> {
  const row = await db
    .prepare(`
      SELECT COUNT(*) AS count FROM notes n
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ?
        AND NOT EXISTS (SELECT 1 FROM note_sentences ns WHERE ns.note_id = n.id AND ns.is_card = 0)
    `)
    .bind(userId)
    .first<{ count: number }>();
  return row?.count ?? 0;
}

export async function markSentenceSetJobQueued(db: D1Database, noteId: string): Promise<void> {
  await db
    .prepare(`
      INSERT INTO note_sentence_jobs (note_id, status, attempts, updated_at)
      VALUES (?, 'queued', 1, datetime('now'))
      ON CONFLICT(note_id) DO UPDATE SET
        status = 'queued',
        attempts = note_sentence_jobs.attempts + 1,
        updated_at = datetime('now')
    `)
    .bind(noteId)
    .run();
}

export async function markSentenceSetJobDone(db: D1Database, noteId: string): Promise<void> {
  await db
    .prepare(`
      UPDATE note_sentence_jobs
      SET status = 'done', error = NULL, updated_at = datetime('now')
      WHERE note_id = ?
    `)
    .bind(noteId)
    .run();
}

export async function markSentenceSetJobFailed(
  db: D1Database,
  noteId: string,
  error: string
): Promise<void> {
  await db
    .prepare(`
      UPDATE note_sentence_jobs
      SET status = 'error', error = ?, updated_at = datetime('now')
      WHERE note_id = ?
    `)
    .bind(error.slice(0, 500), noteId)
    .run();
}

export async function getNoteSentenceById(
  db: D1Database,
  sentenceId: string,
  userId: string
): Promise<NoteSentence | null> {
  return db
    .prepare(`
      SELECT ns.* FROM note_sentences ns
      JOIN notes n ON ns.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE ns.id = ? AND d.user_id = ?
    `)
    .bind(sentenceId, userId)
    .first<NoteSentence>();
}

/**
 * Keep a translation on a row that had none (from its breakdown). The card sentence row also fills its
 * note's deprecated sentence_clue_translation, so the mirror stays the same sentence (db/card-sentence.ts).
 */
export async function setNoteSentenceTranslation(
  db: D1Database,
  row: Pick<NoteSentence, 'id' | 'note_id' | 'is_card'>,
  translation: string
): Promise<void> {
  const now = new Date().toISOString();
  const statements = [
    db.prepare("UPDATE note_sentences SET translation = ? WHERE id = ? AND (translation IS NULL OR TRIM(translation) = '')").bind(translation, row.id),
    db.prepare('UPDATE note_sentences SET updated_at = ? WHERE note_id = ?').bind(now, row.note_id),
  ];
  if (row.is_card) {
    statements.push(
      db.prepare("UPDATE notes SET sentence_clue_translation = ? WHERE id = ? AND (sentence_clue_translation IS NULL OR TRIM(sentence_clue_translation) = '')").bind(translation, row.note_id)
    );
  }
  await db.batch(statements);
}

/**
 * Cache a sentence's explanation.
 *
 * Every row of the note is touched, not just this one: the offline sync
 * replaces a note's whole local set from any response that mentions it, so a
 * lone changed row would wipe its siblings on the client.
 */
export async function setNoteSentenceExplanation(
  db: D1Database,
  sentenceId: string,
  noteId: string,
  explanation: string
): Promise<void> {
  await db.batch([
    db
      .prepare('UPDATE note_sentences SET explanation = ?, updated_at = ? WHERE id = ?')
      .bind(explanation, new Date().toISOString(), sentenceId),
    db
      .prepare('UPDATE note_sentences SET updated_at = ? WHERE note_id = ? AND id != ?')
      .bind(new Date().toISOString(), noteId, sentenceId),
  ]);
}

/**
 * Note lookup without a user check — for the queue consumer, which acts on a
 * note id it was handed rather than on behalf of a request.
 */
export async function getNoteByIdUnscoped(db: D1Database, noteId: string): Promise<Note | null> {
  return db.prepare('SELECT * FROM notes WHERE id = ?').bind(noteId).first<Note>();
}

/** The bio of whoever owns this note, so background generation can use it too. */
export async function getUserBioForNote(db: D1Database, noteId: string): Promise<string | null> {
  const row = await db
    .prepare(`
      SELECT u.bio FROM notes n
      JOIN decks d ON n.deck_id = d.id
      JOIN users u ON d.user_id = u.id
      WHERE n.id = ?
    `)
    .bind(noteId)
    .first<{ bio: string | null }>();
  return row?.bio ?? null;
}

// ============ Sentence coverage (settings overview) ============

export interface SentenceCoverageStats {
  notes: {
    total: number;
    with_clue: number;
    with_clue_audio: number;
    with_note_audio: number;
    with_set: number;
    with_full_set: number;
  };
  sentences: {
    total: number;
    with_audio: number;
    with_explanation: number;
  };
  cards: {
    total: number;
    new: number;
    learning: number;
    review: number;
    relearning: number;
  };
  jobs: {
    queued: number;
    done: number;
    error: number;
    stale_queued: number;
    exhausted: number;
  };
  recent_errors: Array<{
    note_id: string;
    hanzi: string;
    attempts: number;
    error: string | null;
    updated_at: string;
  }>;
  decks: Array<{
    id: string;
    name: string;
    notes: number;
    with_clue: number;
    with_set: number;
  }>;
}

/** Full set = the default generated size; below that a set was cut short. */
const FULL_SENTENCE_SET_SIZE = 5;

/**
 * Everything needed to answer "which of my words have example sentences, and
 * what is the background generation actually doing?" — one round trip for the
 * settings overview.
 */
export async function getSentenceCoverageStats(
  db: D1Database,
  userId: string
): Promise<SentenceCoverageStats> {
  const noteRow = await db
    .prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN n.sentence_clue IS NOT NULL AND n.sentence_clue != '' THEN 1 ELSE 0 END) AS with_clue,
        SUM(CASE WHEN n.sentence_clue_audio_url IS NOT NULL AND n.sentence_clue_audio_url != '' THEN 1 ELSE 0 END) AS with_clue_audio,
        SUM(CASE WHEN n.audio_url IS NOT NULL AND n.audio_url != '' THEN 1 ELSE 0 END) AS with_note_audio,
        SUM(CASE WHEN s.count > 0 THEN 1 ELSE 0 END) AS with_set,
        SUM(CASE WHEN s.count >= ? THEN 1 ELSE 0 END) AS with_full_set
      FROM notes n
      JOIN decks d ON n.deck_id = d.id
      LEFT JOIN (
        SELECT note_id, COUNT(*) AS count FROM note_sentences WHERE is_card = 0 GROUP BY note_id
      ) s ON s.note_id = n.id
      WHERE d.user_id = ?
    `)
    .bind(FULL_SENTENCE_SET_SIZE, userId)
    .first<{
      total: number;
      with_clue: number;
      with_clue_audio: number;
      with_note_audio: number;
      with_set: number;
      with_full_set: number;
    }>();

  const sentenceRow = await db
    .prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN ns.audio_url IS NOT NULL AND ns.audio_url != '' THEN 1 ELSE 0 END) AS with_audio,
        SUM(CASE WHEN ns.explanation IS NOT NULL THEN 1 ELSE 0 END) AS with_explanation
      FROM note_sentences ns
      JOIN notes n ON ns.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND ns.is_card = 0
    `)
    .bind(userId)
    .first<{ total: number; with_audio: number; with_explanation: number }>();

  const cardRow = await db
    .prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN COALESCE(c.queue, 0) = 0 THEN 1 ELSE 0 END) AS new_count,
        SUM(CASE WHEN c.queue = 1 THEN 1 ELSE 0 END) AS learning,
        SUM(CASE WHEN c.queue = 2 THEN 1 ELSE 0 END) AS review,
        SUM(CASE WHEN c.queue = 3 THEN 1 ELSE 0 END) AS relearning
      FROM cards c
      JOIN notes n ON c.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ?
    `)
    .bind(userId)
    .first<{
      total: number;
      new_count: number;
      learning: number;
      review: number;
      relearning: number;
    }>();

  // Mirrors the eligibility rules in getNotesNeedingSentenceSets: a 'queued'
  // job older than a day was lost and will be retried, and an 'error' job at
  // three attempts is given up on.
  const jobRow = await db
    .prepare(`
      SELECT
        SUM(CASE WHEN j.status = 'queued' THEN 1 ELSE 0 END) AS queued,
        SUM(CASE WHEN j.status = 'done' THEN 1 ELSE 0 END) AS done,
        SUM(CASE WHEN j.status = 'error' THEN 1 ELSE 0 END) AS error,
        SUM(CASE WHEN j.status = 'queued' AND j.updated_at <= datetime('now', '-1 day') THEN 1 ELSE 0 END) AS stale_queued,
        SUM(CASE WHEN j.status = 'error' AND j.attempts >= 3 THEN 1 ELSE 0 END) AS exhausted
      FROM note_sentence_jobs j
      JOIN notes n ON j.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ?
    `)
    .bind(userId)
    .first<{
      queued: number;
      done: number;
      error: number;
      stale_queued: number;
      exhausted: number;
    }>();

  const errors = await db
    .prepare(`
      SELECT j.note_id, n.hanzi, j.attempts, j.error, j.updated_at
      FROM note_sentence_jobs j
      JOIN notes n ON j.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ? AND j.status = 'error'
      ORDER BY j.updated_at DESC
      LIMIT 10
    `)
    .bind(userId)
    .all<{
      note_id: string;
      hanzi: string;
      attempts: number;
      error: string | null;
      updated_at: string;
    }>();

  const decks = await db
    .prepare(`
      SELECT
        d.id,
        d.name,
        COUNT(n.id) AS notes,
        SUM(CASE WHEN n.sentence_clue IS NOT NULL AND n.sentence_clue != '' THEN 1 ELSE 0 END) AS with_clue,
        SUM(CASE WHEN EXISTS (SELECT 1 FROM note_sentences ns WHERE ns.note_id = n.id AND ns.is_card = 0) THEN 1 ELSE 0 END) AS with_set
      FROM decks d
      LEFT JOIN notes n ON n.deck_id = d.id
      WHERE d.user_id = ?
      GROUP BY d.id
      HAVING COUNT(n.id) > 0
      ORDER BY d.name COLLATE NOCASE ASC
    `)
    .bind(userId)
    .all<{ id: string; name: string; notes: number; with_clue: number; with_set: number }>();

  return {
    notes: {
      total: noteRow?.total ?? 0,
      with_clue: noteRow?.with_clue ?? 0,
      with_clue_audio: noteRow?.with_clue_audio ?? 0,
      with_note_audio: noteRow?.with_note_audio ?? 0,
      with_set: noteRow?.with_set ?? 0,
      with_full_set: noteRow?.with_full_set ?? 0,
    },
    sentences: {
      total: sentenceRow?.total ?? 0,
      with_audio: sentenceRow?.with_audio ?? 0,
      with_explanation: sentenceRow?.with_explanation ?? 0,
    },
    cards: {
      total: cardRow?.total ?? 0,
      new: cardRow?.new_count ?? 0,
      learning: cardRow?.learning ?? 0,
      review: cardRow?.review ?? 0,
      relearning: cardRow?.relearning ?? 0,
    },
    jobs: {
      queued: jobRow?.queued ?? 0,
      done: jobRow?.done ?? 0,
      error: jobRow?.error ?? 0,
      stale_queued: jobRow?.stale_queued ?? 0,
      exhausted: jobRow?.exhausted ?? 0,
    },
    recent_errors: errors.results ?? [],
    decks: decks.results ?? [],
  };
}

/**
 * Notes with an example sentence on the card but no audio for it.
 *
 * Several paths write a sentence clue without TTS — the MCP `add_note` tools,
 * a plain note edit, Claude's edit_note — so the ▶ on those sentences has
 * nothing to play. Soonest-due first, so what's about to be studied is fixed
 * first.
 */
export async function getNotesMissingClueAudio(
  db: D1Database,
  userId: string,
  limit: number
): Promise<Array<{ id: string; hanzi: string }>> {
  const result = await db
    .prepare(`
      SELECT n.id, n.hanzi, MIN(c.next_review_at) AS due
      FROM notes n
      JOIN decks d ON n.deck_id = d.id
      LEFT JOIN cards c ON c.note_id = n.id
      WHERE d.user_id = ?
        AND n.sentence_clue IS NOT NULL AND n.sentence_clue != ''
        AND (n.sentence_clue_audio_url IS NULL OR n.sentence_clue_audio_url = '')
      GROUP BY n.id
      ORDER BY due IS NULL, due ASC
      LIMIT ?
    `)
    .bind(userId, limit)
    .all<{ id: string; hanzi: string }>();
  return result.results ?? [];
}

/** How many card sentences are still without audio. */
export async function countNotesMissingClueAudio(
  db: D1Database,
  userId: string
): Promise<number> {
  const row = await db
    .prepare(`
      SELECT COUNT(*) AS count
      FROM notes n
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ?
        AND n.sentence_clue IS NOT NULL AND n.sentence_clue != ''
        AND (n.sentence_clue_audio_url IS NULL OR n.sentence_clue_audio_url = '')
    `)
    .bind(userId)
    .first<{ count: number }>();
  return row?.count ?? 0;
}

/**
 * Sentence-set rows with no audio. generateTTS returns nothing rather than a
 * Google clip when MiniMax is rate-limited, so a set generated during a burst
 * can be stored with silent rows; these are what the retry, the hourly sweep
 * and the coverage page's backfill go after. Soonest-due first.
 */
export async function getSentencesMissingAudio(
  db: D1Database,
  userId: string,
  limit: number
): Promise<Array<{ id: string; hanzi: string }>> {
  const result = await db
    .prepare(`
      SELECT s.id, s.hanzi, MIN(c.next_review_at) AS due
      FROM note_sentences s
      JOIN notes n ON s.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      LEFT JOIN cards c ON c.note_id = n.id
      WHERE d.user_id = ?
        AND s.hanzi IS NOT NULL AND s.hanzi != '' AND s.is_card = 0
        AND (s.audio_url IS NULL OR s.audio_url = '')
      GROUP BY s.id
      ORDER BY due IS NULL, due ASC
      LIMIT ?
    `)
    .bind(userId, limit)
    .all<{ id: string; hanzi: string }>();
  return result.results ?? [];
}

/** How many sentence-set rows are still without audio. */
export async function countSentencesMissingAudio(
  db: D1Database,
  userId: string
): Promise<number> {
  const row = await db
    .prepare(`
      SELECT COUNT(*) AS count
      FROM note_sentences s
      JOIN notes n ON s.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ?
        AND s.hanzi IS NOT NULL AND s.hanzi != '' AND s.is_card = 0
        AND (s.audio_url IS NULL OR s.audio_url = '')
    `)
    .bind(userId)
    .first<{ count: number }>();
  return row?.count ?? 0;
}

// ---- Custom mini lessons (agent-authored, see shared/lesson) ----

export interface CustomLessonRow {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  icon: string | null;
  spec: string; // JSON CustomLessonSpec
  source: string;
  status: string;
  created_at: string;
  updated_at: string;
  /** Set on a student's copy of a tutor library item (migration 0061). */
  library_item_id?: string | null;
  assigned_by?: string | null;
  assigned_relationship_id?: string | null;
  /** Unlockable lessons (migration 0119, shared/lesson/unlock.ts). */
  unlock_kind?: string | null;
  unlock_ref?: string | null;
  unlock_prompt?: string | null;
  unlocked_at?: string | null;
  unlocked_via?: string | null;
  /** The audio lesson this lesson was written for (its companion mini lesson). */
  companion_of?: string | null;
}

export async function createCustomLesson(
  db: D1Database,
  userId: string,
  data: {
    title: string; description?: string | null; icon?: string | null; spec: string; source: string;
    unlock_kind?: string | null; unlock_ref?: string | null; unlock_prompt?: string | null; companion_of?: string | null;
  },
): Promise<CustomLessonRow> {
  const id = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO custom_lessons (id, user_id, title, description, icon, spec, source, unlock_kind, unlock_ref, unlock_prompt, companion_of)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, userId, data.title, data.description ?? null, data.icon ?? null, data.spec, data.source,
    data.unlock_kind ?? null, data.unlock_ref ?? null, data.unlock_prompt ?? null, data.companion_of ?? null,
  ).run();
  const row = await db.prepare(`SELECT * FROM custom_lessons WHERE id = ?`).bind(id).first<CustomLessonRow>();
  return row!;
}

export async function listCustomLessons(
  db: D1Database,
  userId: string,
  options: { status?: 'active' | 'done' } = {},
): Promise<CustomLessonRow[]> {
  const query = options.status
    ? db.prepare(`SELECT * FROM custom_lessons WHERE user_id = ? AND status = ? ORDER BY created_at`).bind(userId, options.status)
    : db.prepare(`SELECT * FROM custom_lessons WHERE user_id = ? ORDER BY created_at`).bind(userId);
  const r = await query.all<CustomLessonRow>();
  return r.results;
}

export async function getCustomLesson(
  db: D1Database,
  lessonId: string,
  userId: string,
): Promise<CustomLessonRow | null> {
  const row = await db.prepare(`SELECT * FROM custom_lessons WHERE id = ? AND user_id = ?`)
    .bind(lessonId, userId).first<CustomLessonRow>();
  return row ?? null;
}

/** Replace a lesson's content in place (title/description/icon/spec). The
 * id — and therefore its completion history and FSRS schedule — is kept.
 * Ownership-checked; returns null when the lesson isn't the user's. */
export async function updateCustomLesson(
  db: D1Database,
  lessonId: string,
  userId: string,
  data: { title: string; description?: string | null; icon?: string | null; spec: string },
): Promise<CustomLessonRow | null> {
  const r = await db.prepare(`
    UPDATE custom_lessons
    SET title = ?, description = ?, icon = ?, spec = ?, updated_at = datetime('now')
    WHERE id = ? AND user_id = ?
  `).bind(data.title, data.description ?? null, data.icon ?? null, data.spec, lessonId, userId).run();
  if ((r.meta?.changes ?? 0) === 0) return null;
  return getCustomLesson(db, lessonId, userId);
}

export async function deleteCustomLesson(
  db: D1Database,
  lessonId: string,
  userId: string,
): Promise<boolean> {
  const r = await db.prepare(`DELETE FROM custom_lessons WHERE id = ? AND user_id = ?`)
    .bind(lessonId, userId).run();
  return (r.meta?.changes ?? 0) > 0;
}

/**
 * Apply one offline completion event. Idempotent by event id — returns false
 * if the event was already applied. Completions are the lesson's review
 * events: the client computes FSRS scheduling from them, so a completed
 * lesson recurs on the FSRS cadence rather than retiring.
 */
export async function applyCustomLessonCompletion(
  db: D1Database,
  userId: string,
  event: { id: string; lesson_id: string; correct: number; total: number; completed_at: string; rating?: number | null },
  /** The run's outcome (shared/study/lessonRevision.ts): scored exercises + those missed first time. */
  outcome: { keys: string[]; missed: string[] } | null = null,
): Promise<boolean> {
  // Ownership check via the lesson row: never record events against someone
  // else's (or a deleted) lesson.
  const lesson = await db.prepare(`SELECT id FROM custom_lessons WHERE id = ? AND user_id = ?`)
    .bind(event.lesson_id, userId).first<{ id: string }>();
  if (!lesson) return false;

  const rating = typeof event.rating === 'number' && event.rating >= 0 && event.rating <= 3
    ? event.rating
    : null;
  const inserted = await db.prepare(`
    INSERT OR IGNORE INTO custom_lesson_completions (id, user_id, lesson_id, correct, total, completed_at, rating, outcome)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(event.id, userId, event.lesson_id, event.correct, event.total, event.completed_at, rating, outcome ? JSON.stringify(outcome) : null).run();
  return (inserted.meta?.changes ?? 0) > 0;
}

export interface CustomLessonCompletionRow {
  id: string;
  lesson_id: string;
  correct: number;
  total: number;
  completed_at: string;
  rating: number | null;
  /** JSON { keys, missed } (migration 0133); null = derive from the attempt / a legacy finish. */
  outcome: string | null;
}

/** All completion events for the user's lessons — the client computes each
 * lesson's FSRS state from these (small: a handful per lesson). */
export async function listCustomLessonCompletions(
  db: D1Database,
  userId: string,
): Promise<CustomLessonCompletionRow[]> {
  const r = await db.prepare(`
    SELECT id, lesson_id, correct, total, completed_at, rating, outcome
    FROM custom_lesson_completions WHERE user_id = ? ORDER BY completed_at
  `).bind(userId).all<CustomLessonCompletionRow>();
  return r.results;
}

/**
 * Record a generated illustration on a describe_image exercise inside the
 * lesson's spec JSON. json_set is atomic per statement, so parallel image
 * jobs for the same lesson can't clobber each other's keys.
 */
export async function setCustomLessonExerciseImage(
  db: D1Database,
  lessonId: string,
  sectionIndex: number,
  exerciseIndex: number,
  imageKey: string,
): Promise<void> {
  const path = `$.sections[${sectionIndex}].exercises[${exerciseIndex}].image_url`;
  await db.prepare(`
    UPDATE custom_lessons SET spec = json_set(spec, ?, ?), updated_at = datetime('now') WHERE id = ?
  `).bind(path, imageKey, lessonId).run();
}
