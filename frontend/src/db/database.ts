import type { Folder } from '@shared/folders';
import type { HomeworkAssignment, HomeworkEvent } from '@shared/homework';
import type { HuntObject, PictureHuntPlay, PictureHuntSummary } from '@shared/picture-hunt';
import { withForgetEvents, type ReviewEvent as SchedulerReviewEvent } from '@shared/scheduler';
import Dexie, { Table } from 'dexie';
import { bumpPocket, cardsInStudy, heldCardIds, pocketSiblingIds, type QueueBump, type QueueBumps, type QueueHolds } from '@shared/decks';
import { selectStudyQueue, isDueByCutoff, pickNewCardsFirst, respreadPrimary, studiedFrom, DEFAULT_NEW_CARD_ORDER, isLeadCard, leadCardsInQueue, isKnownCardState, type QueueNoteText, introducedToday as introducedTodayFromFirstReviews, DEFAULT_SECONDARY_CAP, type DeckNewPool, type StudyBudget, type QueueCardInput, type QueueDeckInput } from '@shared/decks';
import { allocateNewCards, admitsNewCards, deckInDailyReview, longTermCaps, toLongTermPref, type LongTermPref } from '@shared/decks';
import { newBudgetLeft, takeUpNext, upNextSlots, withUpNextPicks } from '@shared/decks';
import { budgetForToday, reviewLoadState, reviewLoadToday, type ReviewLoadState } from '@shared/decks';
import { seenCharactersOf } from '@shared/study/newCharacters';
import { noteWordsOf, type NoteWords } from '@shared/study/unseenWords';
import { readReviewLoadCap, readStudyBudget } from '../services/studyBudget';
import { readNewCardOrder } from '../services/newCardOrder';
import { readBurySiblings } from '../services/burySiblings';
import { studyCutoffNow, studyDayNow, studyDayStartMs, studyToday } from '../services/studyDay';
import { miniGoalRatingsFromHistory, type MiniGoalRating } from '@shared/study/miniGoal';
import type { StudyDay } from '@shared/study/studyDay';
import { loadWordFrequency } from '../services/wordFrequency';
import { loadWordTagLexicon } from '../services/wordTags';
import { noteFormalities } from '../services/noteFormality';
import { CardType, CardQueue, Rating } from '../types';

// ============ Review Event Types ============

export interface LocalReviewEvent {
  id: string;
  card_id: string;
  rating: Rating;
  time_spent_ms: number | null;
  user_answer: string | null;
  reviewed_at: string;
  // Sync metadata (0 = unsynced, 1 = synced)
  _synced: number;
  _created_at: string;
}

export interface LocalCardCheckpoint {
  card_id: string;
  checkpoint_at: string;
  event_count: number;
  queue: CardQueue;
  // FSRS fields
  stability: number;
  difficulty: number;
  lapses: number;
  // Legacy fields (kept for compatibility)
  learning_step: number;
  ease_factor: number;
  interval: number;
  repetitions: number;
  next_review_at: string | null;
  due_timestamp: number | null;
}

export interface PendingRecording {
  id: string; // Same as review event id
  blob: Blob;
  uploaded: boolean;
  created_at: string;
}

export interface EventSyncMeta {
  id: string;
  last_event_synced_at: string | null;
  last_sync_at: string | null;
}

// A review event removed locally by Undo that must also be removed from the
// server. Kept until the server confirms the deletion, so event downloads
// know to skip it and a full sync can't resurrect the undone review.
export interface PendingReviewDeletion {
  id: string; // review event id
  deleted_at: string;
}

// ============ Core Types ============

export interface LocalDeck {
  id: string;
  user_id: string | null;
  name: string;
  description: string | null;
  new_cards_per_day: number;
  // Daily quota for secondary new cards (note already has a reviewed card).
  // Additive to new_cards_per_day. Optional: rows synced before this field
  // existed won't have it — read with DEFAULT_SECONDARY_CARDS_PER_DAY fallback.
  secondary_cards_per_day?: number;
  // FSRS settings
  request_retention: number;    // Target retention (0.7-0.97), default 0.9
  fsrs_weights: string | null;  // JSON array of 21 weights, null = use defaults
  // Legacy SM-2 settings (kept for compatibility)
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
  /** Place in the new-card queue: higher goes first (missing on rows cached before migration 0069 = 0). */
  study_priority?: number;
  /** Folder (shared/folders, organisation only); null / missing = Unfiled. */
  folder_id?: string | null;
  /** A source deck's key ('readers', 'chats', …; shared/decks/source-decks.ts) — how "+ Add as card" finds it; null = an ordinary deck. */
  source_key?: string | null;
  created_at: string;
  updated_at: string;
  _synced_at: number | null;
}

export interface LocalNote {
  id: string;
  deck_id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  audio_url: string | null;
  audio_provider: 'minimax' | 'azure' | 'gtts' | null;
  fun_facts: string | null;
  context: string | null;
  sentence_clue: string | null;
  sentence_clue_pinyin: string | null;
  sentence_clue_translation: string | null;
  sentence_clue_audio_url: string | null;
  multiple_choice_options: string | null;
  pinyin_only: number;
  alternatives: string | null;
  /** The learner's "long-term review" choice (shared/decks/long-term.ts): 1 in, 0 out, null = follow the deck. */
  long_term?: LongTermPref;
  /** Open word-check issues (JSON NoteCheckIssue[], shared/cards/check.ts), synced from the server. */
  check_issues?: string | null;
  /** The AI word-tag verdict, JSON AiWordTags (shared/cards/word-tags-ai.ts), synced from the server. */
  word_tags?: string | null;
  /** The note's picture (shared/cards/note-image.ts; migration 0123): R2 key (served by /api/audio/<key>), where it came from, drawing state. */
  image_key?: string | null;
  image_source?: 'generated' | 'upload' | null;
  image_status?: 'pending' | 'failed' | null;
  created_at: string;
  updated_at: string;
  _synced_at: number | null;
}

/** A long-term choice made on this device, waiting for PUT /api/notes/:id/long-term (services/longTerm.ts). */
export interface LocalPendingNotePref {
  note_id: string;
  long_term: LongTermPref;
  /** When it was chosen (ms) — later choices replace the row. */
  at: number;
}

/**
 * "⚡ Study it today" — a bumped note (shared/decks/bumps.ts, services/studyBumps.ts).
 * Rows from the server are replaced whole by each sync; `pending` rows are this
 * device's changes still to upload ('add' = POST /api/me/bumps, 'clear' = DELETE).
 */
export interface LocalStudyBump {
  id: string;
  note_id: string;
  /** ISO (or SQLite 'YYYY-MM-DD HH:MM:SS' UTC from the server). */
  created_at: string;
  source: string;
  /** Set when the tutor bumped it ("⚡ from Minghui"). */
  bumped_by_name: string | null;
  /** A card-level bump ("Practise this word other ways…"): only these card types; null / absent = the whole note. */
  card_types?: string[] | null;
  /** The device applied the "⚡ Study it today" rule (study-today.ts); unset = the server plans a whole-note row. */
  planned?: boolean;
  /** "Hold ⚡ to choose the card" (bump-picker.ts): these card types REPLACE the server's active bump of the note. */
  replace?: boolean;
  pending?: 'add' | 'clear' | null;
}

/**
 * Suspend & snooze — one hold on one card (shared/decks/holds.ts, services/cardHolds.ts).
 * Rows from the server are replaced whole by each sync; `pending` rows are this device's
 * changes still to upload ('add' = POST /api/me/card-holds, 'clear' = POST …/clear).
 */
export interface LocalCardHold {
  /** Client id (the server keeps it). */
  id: string;
  card_id: string;
  kind: 'suspend' | 'snooze';
  /** Snooze: the local date the card is back ("YYYY-MM-DD"); suspend: null. */
  until: string | null;
  created_at: string;
  pending?: 'add' | 'clear' | null;
  /** When the clear was made (ISO) — the server clears holds made at or before it. */
  cleared_at?: string | null;
}

/**
 * "Forget this card" — the card went back to NEW at `forgotten_at` (shared/scheduler forget events,
 * services/cardForgets.ts). Merged into the card's events only when its state is replayed; never a
 * review. Rows from the server are replaced whole by each sync; `pending` = this device's change
 * still to upload ('add' = POST /api/me/card-forgets, 'undo' = POST …/undo — the row is gone once it is).
 */
export interface LocalCardForget {
  id: string;
  card_id: string;
  forgotten_at: string;
  pending?: 'add' | 'undo' | null;
}

/**
 * "Up next" — one entry of the account's ordered list (shared/decks/up-next.ts,
 * services/upNext.ts). Changes made here apply at once and wait in `upNextOps` to upload;
 * the server's list replaces these rows whenever no change is waiting.
 */
export interface LocalUpNext {
  note_id: string;
  /** The server row id (the client id of the add that made it). */
  id: string;
  /** 0-based place in the list. */
  position: number;
  created_at: string;
  source: string;
  /** Set when the tutor added it ("added by Minghui"). */
  added_by_name: string | null;
}

/** A change to the Up next list waiting to upload, in order (services/upNext.ts). */
export interface LocalUpNextOp {
  seq?: number;
  kind: 'add' | 'order' | 'remove';
  /** add: { id, note_id, created_at, position, source }; order: { note_ids }; remove: { note_id }. */
  body: Record<string, unknown>;
  created_at: string;
}

export interface LocalCard {
  id: string;
  note_id: string;
  deck_id: string; // Denormalized for efficient queries
  card_type: CardType;
  queue: CardQueue;
  // FSRS fields
  stability: number;
  difficulty: number;
  lapses: number;
  // Legacy SM-2 fields (kept for compatibility)
  learning_step: number;
  ease_factor: number;
  interval: number;
  repetitions: number;
  next_review_at: string | null;
  due_timestamp: number | null;
  // When this card was last actually reviewed, for FSRS elapsed_days.
  // updated_at is NOT a substitute: syncs and state fixes bump it, which
  // makes overdue cards look freshly reviewed. Optional because cards
  // written before this field existed won't have it.
  last_reviewed_at?: string | null;
  created_at: string;
  updated_at: string;
  _synced_at: number | null;
}

// ============ Graded Readers (offline study) ============

export interface LocalReaderPage {
  id: string;
  page_number: number;
  content_chinese: string;
  content_pinyin: string;
  content_english: string;
  // R2 key served from /api/audio/<key>, cacheable via the media blob cache.
  // null until the illustration is generated — pages are illustrated lazily,
  // so a null here with a non-null image_prompt means "generate on demand".
  image_url: string | null;
  image_prompt: string | null;
  /** Word chips (shared/reader/words.ts), kept so the words stay tappable offline. */
  words?: import('@shared/reader/words').ReaderWord[] | null;
}

/**
 * A graded reader cached for offline study. A story is read ONCE, never
 * repeated (shared/study/daily-reader.ts): the fields below are a cache computed
 * from readerReviewEvents (the source of truth) — queue NEW = never read,
 * REVIEW = read (`repetitions` = how many finishes, `last_reviewed_at` = the last).
 * The old scheduling fields (stability, difficulty, lapses, interval,
 * next_review_at, due_timestamp, retired) are kept at 0 / null / false.
 */
export interface LocalReader {
  id: string;
  title_chinese: string;
  title_english: string;
  difficulty_level: string;
  status: string; // 'generating' | 'ready' | 'failed'
  created_at: string;
  /** The reader queue ("Up next", shared/reader/queue.ts): NULL = never placed by hand (newest first, on top). */
  queue_priority?: number | null;
  pages: LocalReaderPage[];
  // Read state (computed from readerReviewEvents)
  queue: CardQueue;
  stability: number;
  difficulty: number;
  lapses: number;
  interval: number;
  repetitions: number;
  next_review_at: string | null;
  due_timestamp: number | null;
  last_reviewed_at: string | null;
  /** Legacy (readers were on the revisit schedule until Oct 2026): always false now. */
  retired?: boolean;
  _synced_at: number | null;
}

/** The legacy "Done for good" / "Bring back" mark on a lesson (readers' old marks are ignored; shared/study/lessonRevision.ts reads it). */
export interface LocalRevisitEvent {
  id: string;
  item_kind: 'lesson' | 'reader';
  item_id: string;
  action: 'retire' | 'restore';
  created_at: string;
  // Sync metadata (0 = waiting to upload, 1 = on the server)
  _synced: number;
}

/**
 * "Unlock" of a locked mini lesson on this device (shared/lesson/unlock.ts): written at once,
 * uploaded to POST /api/custom-lessons/unlock (idempotent; the earliest time wins) and kept until
 * the server's lesson list carries an unlocked_at.
 */
export interface LocalLessonUnlock {
  lesson_id: string;
  unlocked_at: string;
  via: import('@shared/lesson').LessonUnlockVia;
  // 0 = waiting to upload, 1 = on the server
  _synced: number;
}

export interface LocalReaderReviewEvent {
  id: string;
  reader_id: string;
  rating: Rating;
  time_spent_ms: number | null;
  reviewed_at: string;
  // Sync metadata (0 = unsynced, 1 = synced)
  _synced: number;
  _created_at: string;
}

// ============ Grammar Lessons (offline study) ============

export interface GrammarExampleSentence {
  hanzi: string;
  pinyin: string;
  english: string;
}

/**
 * A grammar lesson cached for offline study: the grammar point plus a
 * pre-generated exercise set. One lesson per day appears at the end of the
 * study session (after the graded reader). Exercises are pre-generated
 * server-side and synced down; completions are recorded as events and
 * synced up (see grammarCompletionEvents).
 */
export interface LocalGrammarLesson {
  grammar_point_id: string;
  level: string;
  title: string;
  pattern: string;
  explanation: string;
  cgw_url: string | null;
  seed_examples: GrammarExampleSentence[];
  order_index: number;
  // Position in the upcoming queue (0 = today's lesson)
  position: number;
  status: 'new' | 'learning' | 'known';
  correct_count: number;
  // Pre-generated exercises; null when the server hasn't generated them yet
  exercises: {
    flood: GrammarExampleSentence[];
    scrambles: Array<{ english: string; tiles: string[]; correct_order: string[]; alt_orders?: string[][] }>;
    contrasts: Array<{
      context: string;
      option_a: GrammarExampleSentence;
      option_b: GrammarExampleSentence;
      option_c?: GrammarExampleSentence;
      option_d?: GrammarExampleSentence;
      correct: 'a' | 'b' | 'c' | 'd';
      explanation: string;
    }>;
    translates: Array<{ english: string; reference_hanzi: string; reference_pinyin: string }>;
  } | null;
  _synced_at: number | null;
}

export interface LocalGrammarCompletionEvent {
  id: string;
  grammar_point_id: string;
  correct: number;
  total: number;
  completed_at: string;
  // Sync metadata (0 = unsynced, 1 = synced)
  _synced: number;
}

/**
 * A custom mini lesson (agent-authored, schema-driven — see shared/lesson),
 * cached whole for offline study. Lessons revise until right first time
 * (shared/study/lessonRevision.ts): the completion events (each with its run's
 * outcome) + the old Done-for-good marks are the source of truth; `learn` is the
 * cached state computed from them (services/lessonLearn.ts).
 */
export interface LocalCustomLesson {
  id: string;
  title: string;
  description: string | null;
  icon: string | null;
  source: string;
  /** Legacy pre-FSRS field; scheduling state decides due-ness now. */
  status: 'active' | 'done';
  created_at: string;
  spec: import('@shared/lesson').CustomLessonSpec;
  /** Done forever / a revision (when, which) / new — computed from the completion events. */
  learn?: import('@shared/study/lessonRevision').LessonLearnState;
  // Legacy "revisit later" fields (before Oct 2026) — no longer read.
  queue: CardQueue;
  stability: number;
  difficulty: number;
  lapses: number;
  interval: number;
  repetitions: number;
  next_review_at: string | null;
  due_timestamp: number | null;
  last_reviewed_at: string | null;
  /** Done for good: never offered again (Mini Lessons / Readers page → Bring back). */
  retired?: boolean;
  /** Unlockable lessons (shared/lesson/unlock.ts): the condition, null = none. */
  unlock?: import('@shared/lesson').LessonUnlock | null;
  /** When it was unlocked (the server's, or this device's pending unlock); null = still locked. */
  unlocked_at?: string | null;
  /** The audio lesson it was written for (its companion mini lesson). */
  companion_of?: string | null;
  _synced_at: number | null;
}

/** One completed run of a lesson — its outcome decides done forever vs a revision (shared/study/lessonRevision.ts). */
export interface LocalCustomLessonCompletionEvent {
  id: string;
  lesson_id: string;
  correct: number;
  total: number;
  completed_at: string;
  // Again/Hard/Good/Easy on runs before Oct 2026 (decides only when there is no outcome); null since
  rating: Rating | null;
  /** The run's outcome: scored exercises + those missed first time (from the server, or `attempt`). */
  outcome?: import('@shared/study/lessonRevision').LessonRunOutcome | null;
  /** What was answered in each exercise and how long it took (uploaded with
   * the event; absent on events from before attempts were recorded and on
   * events downloaded from other devices). */
  attempt?: import('@shared/lesson').LessonAttemptData;
  // Sync metadata (0 = unsynced, 1 = synced)
  _synced: number;
}

/** A recording made during a lesson attempt (oral expression), queued for
 * upload once its attempt is on the server. id = `${attempt_id}:${media_key}`. */
export interface LocalLessonAttemptMedia {
  id: string;
  attempt_id: string;
  media_key: string;
  blob: Blob;
  content_type: string;
  created_at: string;
  /** 0 = waiting to upload, 1 = uploaded (kept a while so the learner can replay it) */
  _synced: number;
  attempts?: number;
  error?: string;
}

/**
 * One entry of a note's sentence set, cached for offline study. Sets are
 * written whole (server-side generation replaces every row for a note), so the
 * sync can safely replace all local rows for any note_id it sees.
 */
export interface LocalNoteSentence {
  id: string;
  note_id: string;
  position: number;
  hanzi: string;
  pinyin: string | null;
  translation: string | null;
  audio_url: string | null;
  focus: string | null;
  focus_note: string | null;
  /** The learner's lesson structure the sentence uses ("除了…还…"; generated since Nov 2026), null / absent = none */
  structure?: string | null;
  /** JSON SentenceBriefExplanation, cached after the first "explain" tap */
  explanation: string | null;
  /** 1 = the card's own example sentence (`<note>-card`, shared/study/cardSentence.ts; migration 0154). */
  is_card?: number;
  created_at: string;
  updated_at: string;
  _synced_at: number;
}

/**
 * A cached breakdown for a sentence that has no note_sentences row — i.e. the
 * card's own example sentence, which lives on the note. Keyed by the sentence
 * text so it survives the clue being regenerated (a new sentence is a new key).
 */
export interface LocalSentenceTextExplanation {
  key: string; // the sentence's hanzi
  explanation: string; // JSON SentenceBriefExplanation
  cached_at: number;
  /**
   * The breakdown cache version (services/sentence-sets.ts TEXT_EXPLANATION_VERSION): absent = cached before the
   * worker checked a breakdown's pinyin (Nov 2026) — used only offline, refetched online.
   */
  v?: number;
}

export interface CachedAudio {
  key: string; // audio_url
  blob: Blob;
  cached_at: number;
}

// Lightweight per-entry metadata for the audio cache, kept in a separate
// table so stats and LRU eviction never have to load the blobs themselves.
export interface CachedAudioMeta {
  key: string; // audio_url (same key as cachedAudio)
  size: number; // blob size in bytes
  cached_at: number;
  last_used_at: number;
}

export interface SyncMeta {
  id: string;
  last_full_sync: number | null;
  last_incremental_sync: number | null;
  user_id: string | null;
}

export interface LocalStudySession {
  id: string;
  deck_id: string | null;
  started_at: string;
  completed_at: string | null;
  cards_studied: number;
  _synced: number;
}

// Daily stats for tracking new cards studied (incremental counter)
export interface DailyStats {
  id: string; // Composite key: `${date}:${deckId}` e.g. "2026-01-22:deck-abc"
  date: string; // YYYY-MM-DD
  deck_id: string;
  new_cards_studied: number;
  // Secondary new cards studied (note already had a reviewed card when this
  // card was introduced). Optional: rows written before this field existed.
  secondary_cards_studied?: number;
}

// Sync debug log entry
export interface SyncLogEntry {
  id: string;
  timestamp: number; // Date.now()
  type: 'full' | 'incremental' | 'events' | 'background';
  outcome: 'success' | 'error';
  duration_ms: number;
  error_message?: string;
  details: {
    decks_synced?: number;
    notes_synced?: number;
    cards_synced?: number;
    events_uploaded?: number;
    events_downloaded?: number;
    recordings_uploaded?: number;
    /** Local decks the server no longer had (no tombstone) and the sync removed. */
    ghost_decks_removed?: number;
  };
}

// Cached character definition for instant lookups
/** One character of the dictionary on the device; `record: null` = the dictionary lacks it. */
export interface LocalCharDictEntry {
  char: string;
  record: import('@shared/chars/types').CharRecord | null;
  /** CHAR_DICT_VERSION it was fetched under: an older one is refetched. */
  version: number;
  cached_at: number;
}

/** The word dictionary of the language explorer (services/wordDict.ts, GET /api/words). */
export interface LocalWordDictEntry {
  hanzi: string;
  record: import('@shared/chars/types').WordRecord | null;
  /** WORD_DICT_VERSION it was fetched under: an older one is refetched. */
  version: number;
  cached_at: number;
}

/** 成语 Idioms (services/idioms.ts, docs/IDIOMS.md): an idiom entry opened on this device. */
export interface LocalIdiom {
  hanzi: string;
  record: import('@shared/idioms/types').IdiomRecord;
  cached_at: number;
  /** When it was last opened here (the list's "Opened on this device"). */
  opened_at: number;
}

export interface LocalCharExplanation {
  char: string;
  explanation: string;
  cached_at: number;
}

export interface CachedCharacterDefinition {
  hanzi: string; // Primary key - single character or word
  pinyin: string;
  english: string;
  fun_facts: string | null;
  example: string | null;
  cached_at: number;
}

// A tutor's note on one of the student's pronunciation recordings
// ("second tone, not fourth"), shown once on the back of that card. Synced
// down from GET /api/me/recording-notes so it shows offline; `seen_at` is set
// locally when the card is rated and reported back on the next sync.
export interface LocalRecordingNote {
  /** Review event id (the recording the note is on) — or the flag id for a tutor's reply to a flagged card */
  id: string;
  /** 'recording' (default) or 'flag' = the tutor's reply to a card the student flagged */
  kind?: 'recording' | 'flag';
  /** Null for a flag reply not tied to one card: matched on note_id instead */
  card_id: string | null;
  note_id: string;
  hanzi: string;
  comment: string;
  tutor_name: string | null;
  updated_at: string;
  /** Recording note: my take it is on (R2 key) — "▶ You" beside the tutor's clip */
  recording_url?: string | null;
  /** Recording note: the tutor's model recording (services/modelRecordings.ts caches it in cachedAudio) */
  model_audio_url?: string | null;
  /** null until the student has seen it on the card back */
  seen_at: string | null;
  // 0 = the seen_at above has not reached the server yet, 1 = synced
  _synced: number;
}

/**
 * Every tutor note (new AND seen) for the Tutor notes page — a mirror of the first page of
 * GET /api/me/tutor-notes?include_seen=1, replaced wholesale by each sync (services/tutorNotes.ts).
 * What is NEW is still decided by `recordingNotes` (the card back's feed).
 */
export type LocalTutorNote = import('@shared/tutor-notes').TutorNote;

/**
 * A reader page clip's waveform peaks and phrase blocks (services/readerAudioBlocks.ts), so the
 * scrubber draws them instantly and offline. Keyed by the clip's TTS cache key; `size` tells a
 * regenerated clip (same key, new audio) from the one analysed, `version` a changed segmenter.
 */
export interface LocalReaderAudioBlocks {
  key: string;
  size: number;
  version: number;
  duration_ms: number;
  peaks: number[] | null;
  blocks: import('@shared/reader/audioBlocks').AudioBlock[];
  analyzed_at: number;
}

/**
 * One step of uploading a video call's recording (services/calls/uploads.ts):
 * register a piece, one ~10 s audio chunk, or close the piece. Drained in
 * `seq` order, during the call and by every sync afterwards, so a recording
 * survives a dropped connection or a closed tab.
 */
export type LocalCallUpload =
  | { seq?: number; kind: 'register'; call_id: string; piece_id: string; piece_index: number; started_at: number; mime_type: string; attempts?: number }
  | { seq?: number; kind: 'chunk'; call_id: string; piece_id: string; idx: number; blob: Blob; attempts?: number }
  | { seq?: number; kind: 'close'; call_id: string; piece_id: string; chunk_count: number; duration_ms: number; attempts?: number };

/** A recording piece this device made; `open` until its close op is queued. */
export interface LocalCallPiece {
  id: string;
  call_id: string;
  piece_index: number;
  started_at: number;
  chunk_count: number;
  status: 'open' | 'closed';
}

/** A card flagged for the tutor, kept until the server has accepted it. */
export interface LocalPendingCardFlag {
  /** Client-generated id; the server stores the same id (idempotent re-post) */
  id: string;
  relationship_id: string;
  tutor_name: string | null;
  note_id: string;
  card_id: string | null;
  hanzi: string;
  message: string;
  created_at: string;
  /** 0 = not on the server yet, 1 = accepted (row is deleted once it is) */
  _synced: number;
  /** Last upload error, for the debug console */
  error?: string;
}

/**
 * Homework the tutor assigned (docs/HOMEWORK.md), mirrored from
 * GET /api/me/homework so the one-off pass works offline. Progress is computed
 * from `homeworkEvents` (local ones first, server ones for other devices).
 */
export type LocalHomeworkAssignment = HomeworkAssignment & { _synced_at: number };

/** A pass event ("Got it" / "Not yet" / lesson done); `_synced` 0 until the server has it. */
export type LocalHomeworkEvent = HomeworkEvent & { _synced: number };

// Dexie database class
/** A picture hunt as cached on the device (summary, plus objects once ready). */
export interface LocalPictureHunt extends PictureHuntSummary {
  objects?: HuntObject[];
}

/** A hunt's picture, cached for offline play. */
export interface LocalPictureHuntImage {
  id: string;
  blob: Blob;
  cached_at: number;
}

/** A finished play-through; _synced 0 = to upload, 1 = uploaded, -1 = refused (hunt gone). */
export interface LocalPictureHuntPlay extends PictureHuntPlay {
  _synced: 0 | 1 | -1;
}

/** A board page of one of my relationships (GET /api/me/board-pages; solo-call pages have no relationship). */
export interface LocalBoardPage {
  id: string;
  /** '' for a solo test call's pages (IndexedDB can't index null). */
  relationship_id: string;
  number: number;
  title: string | null;
  text: string;
  chars: number;
  created_at: number;
  updated_at: number;
  call_id: string | null;
  /** 🖼 Its pictures and link cards (not indexed; shared/calls/boardItems.ts). */
  items?: import('@shared/calls').BoardPageItem[];
}

export class ChineseLearningDB extends Dexie {
  // Core tables
  decks!: Table<LocalDeck, string>;
  notes!: Table<LocalNote, string>;
  cards!: Table<LocalCard, string>;
  cachedAudio!: Table<CachedAudio, string>;
  cachedAudioMeta!: Table<CachedAudioMeta, string>;
  syncMeta!: Table<SyncMeta, string>;
  studySessions!: Table<LocalStudySession, string>;

  // Event-sourced tables
  reviewEvents!: Table<LocalReviewEvent, string>;
  cardCheckpoints!: Table<LocalCardCheckpoint, string>;
  pendingRecordings!: Table<PendingRecording, string>;
  eventSyncMeta!: Table<EventSyncMeta, string>;
  pendingReviewDeletions!: Table<PendingReviewDeletion, string>;

  // Graded readers (offline study + FSRS rotation)
  readers!: Table<LocalReader, string>;
  readerReviewEvents!: Table<LocalReaderReviewEvent, string>;

  // Grammar lessons (offline study, one per day after the reader)
  grammarLessons!: Table<LocalGrammarLesson, string>;
  grammarCompletionEvents!: Table<LocalGrammarCompletionEvent, string>;

  // Custom mini lessons (agent-authored, mixed into the card flow)
  customLessons!: Table<LocalCustomLesson, string>;
  customLessonCompletionEvents!: Table<LocalCustomLessonCompletionEvent, string>;
  lessonAttemptMedia!: Table<LocalLessonAttemptMedia, string>;
  // Picture hunts (services/pictureHunts.ts): finished hunts cached whole, their pictures, and plays to upload
  pictureHunts!: Table<LocalPictureHunt, string>;
  pictureHuntImages!: Table<LocalPictureHuntImage, string>;
  pictureHuntPlays!: Table<LocalPictureHuntPlay, string>;

  // Sentence sets: graded example sentences per note (offline, with audio)
  noteSentences!: Table<LocalNoteSentence, string>;
  sentenceTextExplanations!: Table<LocalSentenceTextExplanation, string>;

  // Tutor notes on my recordings + replies to my flagged cards (shown once on the card back)
  recordingNotes!: Table<LocalRecordingNote, string>;
  // Every tutor note, seen ones too (the Tutor notes page, offline)
  tutorNotes!: Table<LocalTutorNote, string>;
  // Reader narration: waveform peaks + phrase blocks per clip
  readerAudioBlocks!: Table<LocalReaderAudioBlocks, string>;
  // Video-call board pages of my relationships (the Lesson board, offline)
  boardPages!: Table<LocalBoardPage, string>;

  // Cards flagged for the tutor while offline, waiting to be posted
  pendingCardFlags!: Table<LocalPendingCardFlag, string>;
  // "Add to my long-term review" choices made offline, waiting to be uploaded
  pendingNotePrefs!: Table<LocalPendingNotePref, string>;
  callUploads!: Table<LocalCallUpload, number>;
  callPieces!: Table<LocalCallPiece, string>;

  // Homework assignments + one-off pass events (offline, synced)
  homeworkAssignments!: Table<LocalHomeworkAssignment, string>;
  homeworkEvents!: Table<LocalHomeworkEvent, string>;

  // Performance optimization tables
  dailyStats!: Table<DailyStats, string>;
  characterDefinitions!: Table<CachedCharacterDefinition, string>;

  // Folders (decks / lessons / readers), replaced whole on each sync
  folders!: Table<Folder, string>;
  studyBumps!: Table<LocalStudyBump, string>;
  cardHolds!: Table<LocalCardHold, string>;
  cardForgets!: Table<LocalCardForget, string>;
  upNext!: Table<LocalUpNext, string>;
  upNextOps!: Table<LocalUpNextOp, number>;
  revisitEvents!: Table<LocalRevisitEvent, string>;
  lessonUnlocks!: Table<LocalLessonUnlock, string>;
  /** Half-done mini lesson runs, one per lesson (services/lessonRuns.ts). */
  lessonRuns!: Table<import('../services/lessonRuns').SavedLessonRun, string>;
  /** 📚 The homework stack on this device: where it stands and its answers (services/homeworkStack.ts). */
  homeworkStack!: Table<import('../services/homeworkStack').SavedHomeworkStack, string>;
  /** 🗺️ China map (docs/GEOGRAPHY.md): finished rounds (his progress, merged with the server's) and those waiting to upload. */
  geographyResults!: Table<import('@shared/geography').GeoRoundResult, string>;
  geographyOutbox!: Table<import('@shared/geography').GeoRoundResult | import('@shared/geography').GeoFactsResult, string>;
  /** 🗺️ China map Round 3: learn sessions and recall rounds (the server's merged in when online). */
  geographyFacts!: Table<import('@shared/geography').GeoFactsResult, string>;
  // The character dictionary (services/charDict.ts): records + "More about 字" per character
  charDict!: Table<LocalCharDictEntry, string>;
  charExplanations!: Table<LocalCharExplanation, string>;
  wordDict!: Table<LocalWordDictEntry, string>;
  idioms!: Table<LocalIdiom, string>;
  /** Claude threads read offline + sends queued without a connection (services/claudeThreads.ts). */
  claudeThreads!: Table<import('../services/claudeThreads').LocalClaudeThread, string>;
  claudeMessages!: Table<import('../services/claudeThreads').LocalClaudeMessage, string>;
  claudeOutbox!: Table<import('../services/claudeThreads').ClaudeOutboxEntry, string>;
  /** 🎧 Tone ear (docs/TONES.md): his answers (they steer later rounds) and the In a sentence frames per group. */
  toneEarResults!: Table<import('@shared/tones').ToneResult, string>;
  toneEarSentences!: Table<import('../services/toneEar').LocalToneSentenceSet, string>;
  /** 🎧 Tone ear answers waiting to upload (services/toneEar.ts `flushToneEarOutbox`; POST /api/me/tone-ear/answers). */
  toneEarOutbox!: Table<import('@shared/tones').ToneEarAnswer, string>;
  /** 💬 Context mode's conversations, one per listening card's note (services/contextScenes.ts). */
  /** Context mode's conversations, up to three a note (`sceneId`), and the study day each was last played here. */
  contextDialogues!: Table<import('@shared/context-scene').ContextScene, string>;
  contextDialoguesShown!: Table<{ id: string; day: string }, string>;
  /** 👂 Things you misheard (services/misheard.ts): unsent = 1 until the server has this version. */
  misheardPairs!: Table<import('@shared/misheard').MisheardPair & { unsent: 0 | 1 }, string>;
  /** New recordings for "Which one is it?" (services/misheardTakes.ts), this device's own. */
  misheardTakes!: Table<import('../services/misheardTakes').LocalMisheardTake, string>;
  misheardAnswers!: Table<import('@shared/misheard').MisheardAnswer & { unsent: 0 | 1 }, string>;

  // Debug tables
  syncLogs!: Table<SyncLogEntry, string>;

  constructor() {
    super('ChineseLearningDB');

    // Version 1: Original schema
    this.version(1).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      pendingReviews: 'id, card_id, _pending, reviewed_at, [_pending+reviewed_at]',
      cachedAudio: 'key, cached_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
    });

    // Version 2: Add event-sourced tables
    this.version(2).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      pendingReviews: 'id, card_id, _pending, reviewed_at, [_pending+reviewed_at]',
      cachedAudio: 'key, cached_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
    });

    // Version 3: Remove legacy pendingReviews table
    this.version(3).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      pendingReviews: null, // Delete this table
      cachedAudio: 'key, cached_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
    });

    // Version 4: Add dailyStats table for fast new card counting
    this.version(4).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      cachedAudio: 'key, cached_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
      dailyStats: 'id, date, deck_id, [date+deck_id]',
    });

    // Version 5: Add FSRS fields to cards and decks
    // Cards get: stability, difficulty, lapses
    // Decks get: request_retention, fsrs_weights
    this.version(5).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      cachedAudio: 'key, cached_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
      dailyStats: 'id, date, deck_id, [date+deck_id]',
    }).upgrade(async tx => {
      // Migrate cards: add FSRS defaults
      await tx.table('cards').toCollection().modify(card => {
        // Set stability based on current interval (rough approximation)
        card.stability = card.interval > 0 ? card.interval : 0;
        // Set default difficulty (5 = middle of 1-10 scale)
        card.difficulty = card.difficulty || 5;
        // Initialize lapses to 0
        card.lapses = card.lapses || 0;
      });

      // Migrate decks: add FSRS defaults
      await tx.table('decks').toCollection().modify(deck => {
        deck.request_retention = deck.request_retention || 0.9;
        deck.fsrs_weights = deck.fsrs_weights || null;
      });

      // Migrate checkpoints: add FSRS defaults
      await tx.table('cardCheckpoints').toCollection().modify(checkpoint => {
        checkpoint.stability = checkpoint.stability || checkpoint.interval || 0;
        checkpoint.difficulty = checkpoint.difficulty || 5;
        checkpoint.lapses = checkpoint.lapses || 0;
      });

      console.log('[DB] Migrated to version 5 (FSRS)');
    });

    // Version 6: Add syncLogs table for debug statistics
    this.version(6).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      cachedAudio: 'key, cached_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
      dailyStats: 'id, date, deck_id, [date+deck_id]',
      syncLogs: 'id, timestamp',
    });

    // Version 7: Add characterDefinitions table for cached character lookups
    this.version(7).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      cachedAudio: 'key, cached_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
      dailyStats: 'id, date, deck_id, [date+deck_id]',
      syncLogs: 'id, timestamp',
      characterDefinitions: 'hanzi, cached_at',
    });

    // Version 8: Add cachedAudioMeta table (size/LRU tracking for the audio
    // cache) and backfill it from existing cachedAudio entries.
    this.version(8).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      cachedAudio: 'key, cached_at',
      cachedAudioMeta: 'key, last_used_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
      dailyStats: 'id, date, deck_id, [date+deck_id]',
      syncLogs: 'id, timestamp',
      characterDefinitions: 'hanzi, cached_at',
    }).upgrade(async tx => {
      const entries = await tx.table('cachedAudio').toArray();
      const now = Date.now();
      await tx.table('cachedAudioMeta').bulkPut(
        entries.map((e: CachedAudio) => ({
          key: e.key,
          size: e.blob?.size ?? 0,
          cached_at: e.cached_at,
          last_used_at: e.cached_at || now,
        }))
      );
    });

    // Version 9: Add pendingReviewDeletions (server-side deletes queued by Undo)
    this.version(9).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      cachedAudio: 'key, cached_at',
      cachedAudioMeta: 'key, last_used_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
      pendingReviewDeletions: 'id',
      dailyStats: 'id, date, deck_id, [date+deck_id]',
      syncLogs: 'id, timestamp',
      characterDefinitions: 'hanzi, cached_at',
    });

    // Version 10: Graded readers join the study rotation (offline content +
    // event-sourced reader reviews)
    this.version(10).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      cachedAudio: 'key, cached_at',
      cachedAudioMeta: 'key, last_used_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
      pendingReviewDeletions: 'id',
      dailyStats: 'id, date, deck_id, [date+deck_id]',
      syncLogs: 'id, timestamp',
      characterDefinitions: 'hanzi, cached_at',
      readers: 'id, status, queue, next_review_at',
      readerReviewEvents: 'id, reader_id, reviewed_at, _synced, [reader_id+reviewed_at]',
    });

    // Version 11: Grammar lessons join the study session (offline exercises +
    // completion events)
    this.version(11).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      cachedAudio: 'key, cached_at',
      cachedAudioMeta: 'key, last_used_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
      pendingReviewDeletions: 'id',
      dailyStats: 'id, date, deck_id, [date+deck_id]',
      syncLogs: 'id, timestamp',
      characterDefinitions: 'hanzi, cached_at',
      readers: 'id, status, queue, next_review_at',
      readerReviewEvents: 'id, reader_id, reviewed_at, _synced, [reader_id+reviewed_at]',
      grammarLessons: 'grammar_point_id, position',
      grammarCompletionEvents: 'id, grammar_point_id, completed_at, _synced',
    });

    // Version 12: Add noteSentences (graded sentence sets, cached for offline)
    this.version(12).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      cachedAudio: 'key, cached_at',
      cachedAudioMeta: 'key, last_used_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
      pendingReviewDeletions: 'id',
      dailyStats: 'id, date, deck_id, [date+deck_id]',
      syncLogs: 'id, timestamp',
      characterDefinitions: 'hanzi, cached_at',
      readers: 'id, status, queue, next_review_at',
      readerReviewEvents: 'id, reader_id, reviewed_at, _synced, [reader_id+reviewed_at]',
      grammarLessons: 'grammar_point_id, position',
      grammarCompletionEvents: 'id, grammar_point_id, completed_at, _synced',
      noteSentences: 'id, note_id, updated_at, [note_id+position]',
    });

    // Version 13: cache breakdowns for sentences with no row of their own
    // (the card's example sentence, which lives on the note)
    this.version(13).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      cachedAudio: 'key, cached_at',
      cachedAudioMeta: 'key, last_used_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
      pendingReviewDeletions: 'id',
      dailyStats: 'id, date, deck_id, [date+deck_id]',
      syncLogs: 'id, timestamp',
      characterDefinitions: 'hanzi, cached_at',
      readers: 'id, status, queue, next_review_at',
      readerReviewEvents: 'id, reader_id, reviewed_at, _synced, [reader_id+reviewed_at]',
      grammarLessons: 'grammar_point_id, position',
      grammarCompletionEvents: 'id, grammar_point_id, completed_at, _synced',
      noteSentences: 'id, note_id, updated_at, [note_id+position]',
      sentenceTextExplanations: 'key, cached_at',
    });

    // Version 14: custom mini lessons (agent-authored, offline) + their
    // completion events
    this.version(14).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      cachedAudio: 'key, cached_at',
      cachedAudioMeta: 'key, last_used_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
      pendingReviewDeletions: 'id',
      dailyStats: 'id, date, deck_id, [date+deck_id]',
      syncLogs: 'id, timestamp',
      characterDefinitions: 'hanzi, cached_at',
      readers: 'id, status, queue, next_review_at',
      readerReviewEvents: 'id, reader_id, reviewed_at, _synced, [reader_id+reviewed_at]',
      grammarLessons: 'grammar_point_id, position',
      grammarCompletionEvents: 'id, grammar_point_id, completed_at, _synced',
      noteSentences: 'id, note_id, updated_at, [note_id+position]',
      sentenceTextExplanations: 'key, cached_at',
      customLessons: 'id, status, created_at',
      customLessonCompletionEvents: 'id, lesson_id, completed_at, _synced',
    });

    // Version 15: custom lessons join the FSRS rotation — scheduling fields
    // on the lesson row (indexed for due queries) and a rating on completion
    // events. Existing cached rows are refilled by the next lesson sync,
    // which computes state from completion events.
    this.version(15).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      cachedAudio: 'key, cached_at',
      cachedAudioMeta: 'key, last_used_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
      pendingReviewDeletions: 'id',
      dailyStats: 'id, date, deck_id, [date+deck_id]',
      syncLogs: 'id, timestamp',
      characterDefinitions: 'hanzi, cached_at',
      readers: 'id, status, queue, next_review_at',
      readerReviewEvents: 'id, reader_id, reviewed_at, _synced, [reader_id+reviewed_at]',
      grammarLessons: 'grammar_point_id, position',
      grammarCompletionEvents: 'id, grammar_point_id, completed_at, _synced',
      noteSentences: 'id, note_id, updated_at, [note_id+position]',
      sentenceTextExplanations: 'key, cached_at',
      customLessons: 'id, status, created_at, queue, next_review_at',
      customLessonCompletionEvents: 'id, lesson_id, completed_at, _synced',
    });

    // Version 16: tutor notes on the student's recordings, cached so the
    // "From <tutor>: ..." line on the card back works offline. Additive —
    // every other table keeps its version-15 schema.
    this.version(16).stores({
      decks: 'id, user_id, updated_at, _synced_at',
      notes: 'id, deck_id, updated_at, _synced_at',
      cards: 'id, note_id, deck_id, queue, next_review_at, due_timestamp, [deck_id+queue], [deck_id+next_review_at]',
      cachedAudio: 'key, cached_at',
      cachedAudioMeta: 'key, last_used_at',
      syncMeta: 'id',
      studySessions: 'id, deck_id, started_at, _synced',
      reviewEvents: 'id, card_id, reviewed_at, _synced, [card_id+reviewed_at], [_synced+_created_at]',
      cardCheckpoints: 'card_id',
      pendingRecordings: 'id, uploaded',
      eventSyncMeta: 'id',
      pendingReviewDeletions: 'id',
      dailyStats: 'id, date, deck_id, [date+deck_id]',
      syncLogs: 'id, timestamp',
      characterDefinitions: 'hanzi, cached_at',
      readers: 'id, status, queue, next_review_at',
      readerReviewEvents: 'id, reader_id, reviewed_at, _synced, [reader_id+reviewed_at]',
      grammarLessons: 'grammar_point_id, position',
      grammarCompletionEvents: 'id, grammar_point_id, completed_at, _synced',
      noteSentences: 'id, note_id, updated_at, [note_id+position]',
      sentenceTextExplanations: 'key, cached_at',
      customLessons: 'id, status, created_at, queue, next_review_at',
      customLessonCompletionEvents: 'id, lesson_id, completed_at, _synced',
      recordingNotes: 'id, card_id, note_id, seen_at, _synced',
    });

    // Version 17: cards flagged for the tutor from the study screen, queued
    // locally so flagging works offline and posted by the next sync.
    this.version(17).stores({
      pendingCardFlags: 'id, note_id, created_at, _synced',
    });

    // Version 18: video call recordings (experimental) — the upload queue of
    // pieces / chunks and the pieces this device recorded.
    this.version(18).stores({
      callUploads: '++seq, call_id, piece_id',
      callPieces: 'id, call_id, status',
    });

    // Version 19: homework assignments (one-off passes with due dates) and the
    // pass events, so homework is done offline and uploaded by the next sync.
    this.version(19).stores({
      homeworkAssignments: 'id, status, due_date, target_id, kind',
      homeworkEvents: 'id, assignment_id, _synced',
    });

    // Version 20: recordings made during mini-lesson attempts (oral
    // expression), queued offline and uploaded by the next sync.
    this.version(20).stores({
      lessonAttemptMedia: 'id, attempt_id, _synced',
    });

    // Version 21: picture hunts — hunts cached whole (objects + picture) so a
    // finished hunt plays offline, and plays queued for upload by the sync.
    this.version(21).stores({
      pictureHunts: 'id, status, created_at',
      pictureHuntImages: 'id',
      pictureHuntPlays: 'id, hunt_id, _synced',
    });

    // Version 22: every tutor note, seen ones included, for the Tutor notes
    // page offline (the card back keeps reading `recordingNotes`).
    this.version(22).stores({
      tutorNotes: 'id, updated_at, note_id',
    });

    // Version 23: reader page clips split into phrase blocks at the pauses
    // (waveform peaks + block boundaries), cached per clip for the scrubber.
    this.version(23).stores({
      readerAudioBlocks: 'key',
    });

    // Version 24: the video-call board's pages per relationship (shared/calls/pages.ts),
    // replaced wholesale by each fetch of GET /api/me/board-pages, so past pages read offline.
    this.version(24).stores({
      boardPages: 'id, relationship_id',
    });

    // Version 25: the learner's per-word long-term choice (notes.long_term, indexed so the
    // queue reads only the notes that have one) and the choices still to upload.
    this.version(25).stores({
      notes: 'id, deck_id, updated_at, _synced_at, long_term',
      pendingNotePrefs: 'note_id',
    });

    // Version 26: folders for decks / library lessons / readers (shared/folders;
    // organisation only). Replaced whole from every /sync/changes response.
    this.version(26).stores({
      folders: 'id, kind',
    });

    // Version 27: "⚡ Study it today" — bumped notes (shared/decks/bumps.ts), replaced
    // whole by each sync except this device's pending adds / clears.
    this.version(27).stores({
      studyBumps: 'id, note_id',
    });

    // Version 28: the character dictionary (shared/chars, GET /api/chars) — one record per
    // character the learner has looked at or will study soon, and the global "More about 字"
    // explanations; the card back's character sheet reads them offline (services/charDict.ts).
    // The old per-card `characterDefinitions` cache is kept but no longer read.
    this.version(28).stores({
      charDict: 'char, cached_at',
      charExplanations: 'char',
    });

    // Version 29: "Revisit later" for lessons / readers (shared/study/revisit.ts) — the
    // Done-for-good / Bring-back events; replaced by each sync except this device's pending ones.
    this.version(29).stores({
      revisitEvents: 'id, item_id, _synced',
    });

    // Version 30: the language explorer's word dictionary (docs/LANGUAGE_EXPLORER.md) — one
    // record per word the learner has explored, so the Word view opens offline afterwards.
    this.version(30).stores({
      wordDict: 'hanzi, cached_at',
    });

    // Version 31: 成语 Idioms (docs/IDIOMS.md) — every idiom entry opened here, so it reads
    // offline afterwards (the list shows them when the network is down).
    this.version(31).stores({
      idioms: 'hanzi, opened_at',
    });

    // Version 32: unlockable mini lessons (shared/lesson/unlock.ts) — this device's unlocks of
    // locked lessons, kept until the server's lesson list carries them (services/lessonUnlock.ts).
    this.version(32).stores({
      lessonUnlocks: 'lesson_id, _synced',
    });

    // Version 33: "Up next" (shared/decks/up-next.ts) — the ordered list of chosen notes, and
    // this device's changes to it still to upload (services/upNext.ts).
    this.version(33).stores({
      upNext: 'note_id, position',
      upNextOps: '++seq',
    });

    // Version 34: half-done mini lesson runs (shared/study/lessonRun.ts, services/lessonRuns.ts) —
    // where a run stands, its answers and recordings, kept until it is finished or started over.
    this.version(34).stores({
      lessonRuns: 'lesson_id',
    });

    // Version 35: Suspend & snooze (shared/decks/holds.ts) — holds on cards, replaced by every
    // sync with this device's not-yet-uploaded ones on top (services/cardHolds.ts).
    this.version(35).stores({
      cardHolds: 'id, card_id',
    });
    // v36: "Forget this card" — the account's forgets (a short list, replaced whole by each sync,
    // with this device's not-yet-uploaded ones on top; services/cardForgets.ts).
    this.version(36).stores({
      cardForgets: 'id, card_id',
    });
    // v37: Claude threads (docs/CHAT.md "Claude thread view") — every thread and message as last
    // fetched (read offline), and the messages written without a connection, sent in order by
    // services/claudeThreads.ts `flushClaudeOutbox` (on reconnect, in every sync).
    this.version(37).stores({
      claudeThreads: 'id, client_id, last_message_at',
      claudeMessages: 'id, thread_id, client_id',
      claudeOutbox: 'client_id, thread_id, created_at',
    });
    // v38: 🎧 Tone ear (docs/TONES.md) — his answers on this device (the newest TONE_HISTORY_MAX are kept; they bring
    // missed pairs and tones back) and the In a sentence frames fetched for his tone-mate groups (played offline).
    this.version(38).stores({
      toneEarResults: 'id, at',
      toneEarSentences: 'groupKey',
    });
    // v39: 🎧 Tone ear answers waiting to upload (docs/TONES.md "Answers on the server") — every answer, sent by the
    // background sync and at the end of a round (a round never waits on it); the answers kept before this are queued once (`queueLegacyToneAnswers`).
    this.version(39).stores({
      toneEarOutbox: 'id, answered_at',
    });
    // v40: 📚 The homework stack (docs/HOMEWORK.md "Homework stack (experimental)") — one row: the stack's order,
    // what was answered right / missed, and each lesson's answers until that lesson is finished (services/homeworkStack.ts).
    this.version(40).stores({
      homeworkStack: 'id',
    });
    // v41: 🗺️ China map (docs/GEOGRAPHY.md "Progress") — his finished rounds on this device (the server's merged in when
    // online) and the ones waiting to upload (`flushGeographyOutbox`, in every sync and after a round).
    this.version(41).stores({
      geographyResults: 'id, finished_at',
      geographyOutbox: 'id, finished_at',
    });
    // v42: 🗺️ China map Round 3 (docs/GEOGRAPHY.md "Round 3") — learn sessions and recall rounds on this device; they
    // upload through `geographyOutbox` like the map rounds.
    this.version(42).stores({
      geographyFacts: 'id, finished_at',
    });
    // v43: 👂 Things you misheard (docs/TONES.md) — the sentences he misheard and his "which one is it?" answers.
    this.version(43).stores({
      misheardPairs: 'id, unsent',
      misheardAnswers: 'id, answered_at, unsent',
    });
    // v44: the recordings "Which one is it?" plays, each heard once (docs/TONES.md).
    this.version(44).stores({
      misheardTakes: 'id, key',
    });
    // v45: 💬 Context mode's conversations (docs/STUDY_SESSION.md "Context mode").
    this.version(45).stores({
      contextScenes: 'note_id',
    });
    // v46: several conversations a card. The old ones are each note's first (no wait for a sync: he may be offline).
    this.version(46).stores({
      contextDialogues: 'id',
      contextDialoguesShown: 'id',
    }).upgrade(async (tx) => {
      const old = await tx.table('contextScenes').toArray();
      await tx.table('contextDialogues').bulkPut(old.map((s) => ({ ...s, id: s.note_id })));
      await tx.table('contextScenes').clear();
    });
  }
}

// Singleton database instance
export const db = new ChineseLearningDB();

// ============ Deck/Note/Card Helpers ============

export async function getDeckById(deckId: string): Promise<LocalDeck | undefined> {
  return db.decks.get(deckId);
}

export async function getAllDecks(): Promise<LocalDeck[]> {
  return db.decks.toArray();
}

export async function getNotesByDeckId(deckId: string): Promise<LocalNote[]> {
  return db.notes.where('deck_id').equals(deckId).toArray();
}

export async function getCardsByNoteId(noteId: string): Promise<LocalCard[]> {
  return db.cards.where('note_id').equals(noteId).toArray();
}

export async function getCardsByDeckId(deckId: string): Promise<LocalCard[]> {
  return db.cards.where('deck_id').equals(deckId).toArray();
}

// ============ Daily Limit Tracking ============


/**
 * Fallback for deck rows cached before `secondary_cards_per_day` existed
 * (migration 0050 gave those decks 10). NOT the new-deck default — that is
 * DEFAULT_DECK_SETTINGS in shared/decks, applied by the server.
 */
export const DEFAULT_SECONDARY_CARDS_PER_DAY = DEFAULT_SECONDARY_CAP;

/** Per-deck split of new cards introduced today. */
export interface NewCardsStudiedToday {
  primary: number;   // First card of a note ever reviewed
  secondary: number; // Note already had a reviewed card when this one was introduced
}

/**
 * First-ever review timestamp of each card (absent when the card has no
 * reviews). One read-only transaction fires a one-record `getAll` on the
 * [card_id+reviewed_at] index per card; the requests are pipelined by the
 * browser instead of round-tripping per event like a cursor would, and a
 * single shared pass (see computeNewCardsStudiedTodayByDeckShared) replaces
 * the two or three concurrent recomputes that used to run at app start.
 */
async function getFirstReviewedAtMap(cardIds: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const ids = [...new Set(cardIds)];
  if (ids.length === 0) return result;
  // "Forget this card": a forgotten card's first review is its first one AFTER the (last) forget —
  // it is a new card again, introduced anew (shared/scheduler reviewsSinceForget).
  const forgotAt = await lastForgetByCard();
  if (!db.isOpen()) await db.open();
  const tx = db.backendDB().transaction('reviewEvents', 'readonly');
  const index = tx.objectStore('reviewEvents').index('[card_id+reviewed_at]');
  await Promise.all(
    ids.map(
      id =>
        new Promise<void>((resolve, reject) => {
          // getAll (not getAllKeys: an index's keys are the primary keys) —
          // one record, the earliest event of this card (after its last forget).
          const after = forgotAt.get(id);
          const range = after === undefined
            ? IDBKeyRange.bound([id, ''], [id, '\uffff'])
            : IDBKeyRange.bound([id, after], [id, '\uffff'], true);
          const req = index.getAll(range, 1);
          req.onsuccess = () => {
            const first = req.result[0] as LocalReviewEvent | undefined;
            if (first) result.set(id, first.reviewed_at);
            resolve();
          };
          req.onerror = () => reject(req.error);
        })
    )
  );
  return result;
}

/** Each forgotten card's last live forget (ISO) — the forgets list is short, read whole. */
export async function lastForgetByCard(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try {
    for (const f of await db.cardForgets.toArray()) {
      if (f.pending === 'undo') continue;
      const cur = out.get(f.card_id);
      if (cur === undefined || f.forgotten_at > cur) out.set(f.card_id, f.forgotten_at);
    }
  } catch {
    // The table may not exist yet mid-upgrade: no forgets.
  }
  return out;
}

/** Every live forget of these cards (all cards when omitted), as the scheduler's CardForget. */
export async function forgetsByCard(cardIds?: Iterable<string>): Promise<Map<string, Array<{ id: string; card_id: string; forgotten_at: string }>>> {
  const out = new Map<string, Array<{ id: string; card_id: string; forgotten_at: string }>>();
  try {
    const rows = cardIds ? await db.cardForgets.where('card_id').anyOf([...new Set(cardIds)]).toArray() : await db.cardForgets.toArray();
    for (const f of rows) {
      if (f.pending === 'undo') continue;
      const list = out.get(f.card_id);
      const row = { id: f.id, card_id: f.card_id, forgotten_at: f.forgotten_at };
      if (list) list.push(row);
      else out.set(f.card_id, [row]);
    }
  } catch {
    // no table yet
  }
  return out;
}

/**
 * Compute "new cards studied today" for ALL decks in one pass over today's review
 * events. A card counts as "new today" if its first-ever review was today. It
 * counts as SECONDARY if a sibling card of the same note was first reviewed
 * earlier (i.e. the note was already in circulation when it was introduced).
 *
 * Uses the `reviewed_at` index (range query) and a single bulkGet for cards, so
 * cost is O(events_today) regardless of total history size.
 */
async function computeNewCardsStudiedTodayByDeck(): Promise<Map<string, NewCardsStudiedToday>> {
  return (await computeTodayFromEvents()).introduced;
}

/** What today's review events say: new cards introduced per deck + which cards were reviewed (review-load.ts). */
interface TodayFromEvents {
  introduced: Map<string, NewCardsStudiedToday>;
  /** Cards with a review since the study day started (the rollover hour, 4 am by default). */
  reviewedToday: Set<string>;
  /** First-ever review (epoch ms) of each card in `reviewedToday` (and their siblings when some were introduced). */
  firstReviewMs: Map<string, number>;
  dayStartMs: number;
}

async function computeTodayFromEvents(): Promise<TodayFromEvents> {
  // The study day's start as an instant (shared/study/studyDay.ts: the account's "New day
  // starts at", 4 am by default): reviewed_at is a UTC ISO string, so comparing it with the
  // local DATE string ("2026-09-27") was off by the UTC offset.
  const dayStart = new Date(studyDayStartMs());
  const dayStartIso = dayStart.toISOString();
  const empty: TodayFromEvents = { introduced: new Map(), reviewedToday: new Set(), firstReviewMs: new Map(), dayStartMs: dayStart.getTime() };

  const todayEvents = await db.reviewEvents
    .where('reviewed_at')
    .aboveOrEqual(dayStartIso)
    .toArray();
  if (todayEvents.length === 0) return empty;

  const cardIds = [...new Set(todayEvents.map(e => e.card_id))];
  const [firstReviewedAt, cards] = await Promise.all([
    getFirstReviewedAtMap(cardIds),
    db.cards.bulkGet(cardIds),
  ]);
  const toMs = (m: Map<string, string>) => {
    const out = new Map<string, number>();
    for (const [id, at] of m) {
      const ms = Date.parse(at);
      if (Number.isFinite(ms)) out.set(id, ms);
    }
    return out;
  };
  const base: TodayFromEvents = { ...empty, reviewedToday: new Set(cardIds), firstReviewMs: toMs(firstReviewedAt) };
  const introduced = cards.filter(
    (card): card is LocalCard => !!card && (firstReviewedAt.get(card.id) ?? '') >= dayStartIso
  );
  if (introduced.length === 0) return base;

  // Siblings of the introduced notes and their first reviews decide primary vs
  // secondary; the rule itself is the shared one (shared/decks/study-queue.ts,
  // the Lab app's StudyQueue.introducedToday is parity-tested against it).
  const noteIds = [...new Set(introduced.map(c => c.note_id))];
  const siblings = await db.cards.where('note_id').anyOf(noteIds).toArray();
  const unknownFirst = siblings.filter(s => !firstReviewedAt.has(s.id)).map(s => s.id);
  for (const [id, at] of await getFirstReviewedAtMap(unknownFirst)) firstReviewedAt.set(id, at);

  const firstMs = toMs(firstReviewedAt);
  return { ...base, firstReviewMs: firstMs, introduced: introducedTodayFromFirstReviews(siblings, firstMs, dayStart.getTime()) };
}

/**
 * Deliberately NOT single-flight: a shared promise started inside Home's
 * liveQuery (useRawQueueCounts) carries that liveQuery's Dexie zone, and a
 * caller that awaited it and then wrote (the old dailyStats seeding in the
 * study load) failed with "Readwrite transaction in liveQuery context" — the
 * study session then showed All Done while Home said "3 cards due". The pass
 * is O(today's events), so each caller runs its own.
 */
function computeNewCardsStudiedTodayByDeckShared(): Promise<Map<string, NewCardsStudiedToday>> {
  return computeNewCardsStudiedTodayByDeck();
}

/**
 * Today's card reviews on this device's copy of the history (every device's, once synced):
 * the "142 reviews" of "Today: 23 min · 142 reviews" and the celebration rule's count.
 * From the study day's start onwards (services/studyDay.ts), like introduced-today.
 */
export async function getTodayReviewSummary(): Promise<{ reviews: number; correct: number }> {
  const dayStart = new Date(studyDayStartMs());
  let reviews = 0;
  let correct = 0;
  await db.reviewEvents
    .where('reviewed_at')
    .aboveOrEqual(dayStart.toISOString())
    .each((e) => {
      if ((e as { _synced?: number })._synced === -1) return; // refused by the server
      reviews++;
      if (e.rating >= 2) correct++;
    });
  return { reviews, correct };
}

/**
 * 🎯 The mini goal's ratings of the study day (shared/study/miniGoal.ts "cards finished for the day"): every card
 * rated today is replayed from its whole history (+ live forgets) so each of today's ratings carries the card's due
 * time right after it — the same derived state on every device, offline, after a reload or another device's sync.
 * Ratings the server refused (`_synced = -1`) never count.
 */
export async function getMiniGoalRatingsToday(day: StudyDay = studyDayNow()): Promise<MiniGoalRating[]> {
  const today = await db.reviewEvents.where('reviewed_at').aboveOrEqual(new Date(day.startMs).toISOString()).toArray();
  const live = new Set<string>();
  const cardIds = new Set<string>();
  for (const e of today) {
    if ((e as { _synced?: number })._synced === -1) continue;
    live.add(e.id);
    cardIds.add(e.card_id);
  }
  if (cardIds.size === 0) return [];
  const [events, forgets] = await Promise.all([
    db.reviewEvents.where('card_id').anyOf([...cardIds]).toArray(),
    forgetsByCard(cardIds),
  ]);
  const byCard = new Map<string, SchedulerReviewEvent[]>();
  for (const e of events) {
    const list = byCard.get(e.card_id);
    const row = { id: e.id, card_id: e.card_id, rating: e.rating, reviewed_at: e.reviewed_at };
    if (list) list.push(row);
    else byCard.set(e.card_id, [row]);
  }
  const out: MiniGoalRating[] = [];
  for (const [cardId, list] of byCard) {
    list.sort((a, b) => (a.reviewed_at < b.reviewed_at ? -1 : a.reviewed_at > b.reviewed_at ? 1 : 0));
    for (const r of miniGoalRatingsFromHistory(withForgetEvents(list, forgets.get(cardId) ?? []), day)) {
      if (live.has(r.id)) out.push(r);
    }
  }
  return out;
}

/**
 * "Introduced today" per deck recomputed from review events (NOT the dailyStats
 * counter the queue reads). For debug reports: a difference between the two
 * means the counter drifted.
 */
export function introducedTodayFromEvents(): Promise<Map<string, NewCardsStudiedToday>> {
  return computeNewCardsStudiedTodayByDeckShared();
}

/**
 * Read today's new-cards-studied counters for all decks. Prefers the dailyStats
 * cache; falls back to a single fast recompute for any decks not yet cached.
 */
async function getNewCardsStudiedTodayMap(deckIds: string[]): Promise<Map<string, NewCardsStudiedToday>> {
  // Always derived from review events (O(today's events)). The old dailyStats
  // counter only saw ratings made in this browser's study session and drifted
  // (reviews from another device, cards restored as NEW then re-rated): on
  // 27 Sep it zeroed Core Homework's new cards while the Lab app, which derives
  // the number from events, still offered them.
  const computed = await computeNewCardsStudiedTodayByDeckShared();
  const result = new Map<string, NewCardsStudiedToday>();
  for (const id of deckIds) result.set(id, computed.get(id) ?? { primary: 0, secondary: 0 });
  for (const [id, v] of computed) if (!result.has(id)) result.set(id, v);
  return result;
}

/** Read-only. Safe for useLiveQuery. Returns primary (blue) new cards studied today. */
export async function getNewCardsStudiedToday(deckId?: string): Promise<number> {
  const decks = await db.decks.toArray();
  const map = await getNewCardsStudiedTodayMap(decks.map(d => d.id));
  if (deckId) return map.get(deckId)?.primary ?? 0;
  let total = 0;
  for (const v of map.values()) total += v.primary;
  return total;
}

/**
 * Clean up old daily stats (older than 7 days).
 * Can be called periodically to prevent unbounded growth.
 */
export async function cleanupOldDailyStats(): Promise<void> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 7);
  const year = cutoff.getFullYear();
  const month = String(cutoff.getMonth() + 1).padStart(2, '0');
  const day = String(cutoff.getDate()).padStart(2, '0');
  const cutoffStr = `${year}-${month}-${day}`;

  const oldStats = await db.dailyStats
    .filter(stat => stat.date < cutoffStr)
    .toArray();

  if (oldStats.length > 0) {
    await db.dailyStats.bulkDelete(oldStats.map(s => s.id));
    console.log(`[dailyStats] Cleaned up ${oldStats.length} old entries`);
  }
}

// ============ Due Cards & Queue Counts ============

/**
 * "Due today" cutoff: the end of the STUDY day (the account's "New day starts at", 4 am by
 * default — shared/study/studyDay.ts), or one hour from now if later (so studying just
 * before the rollover still picks up cards due just after it).
 */
export function getStudyCutoff(): { iso: string; ts: number } {
  const ts = studyCutoffNow();
  return { iso: new Date(ts).toISOString(), ts };
}

/**
 * A card as the shared queue definition sees it: learning cards are due at
 * due_timestamp, review cards at next_review_at (shared/decks/study-queue.ts).
 */
export function queueInput(card: LocalCard): QueueCardInput {
  let due: number | null = null;
  if (card.queue === CardQueue.REVIEW) {
    due = card.next_review_at ? Date.parse(card.next_review_at) : null;
  } else if (card.queue === CardQueue.LEARNING || card.queue === CardQueue.RELEARNING) {
    due = card.due_timestamp ?? (card.next_review_at ? Date.parse(card.next_review_at) : null);
  }
  return {
    id: card.id,
    note_id: card.note_id,
    deck_id: card.deck_id,
    card_type: card.card_type,
    queue: card.queue,
    due_ms: due !== null && Number.isFinite(due) ? due : null,
    stability: card.stability,
  };
}

async function loadCards(deckId?: string): Promise<LocalCard[]> {
  return deckId ? db.cards.where('deck_id').equals(deckId).toArray() : db.cards.toArray();
}

/** Everything the queue functions need, loaded once: decks, cards, today's new-card counters. */
interface StudyInputs {
  decks: LocalDeck[];
  cards: LocalCard[];
  studied: Map<string, { primary: number; secondary: number }>;
  /** The learner's daily budget across all decks. */
  budget: StudyBudget;
  /** Introduced today in decks outside `decks` (single-deck sessions). */
  spentElsewhere: { primary: number; secondary: number };
  /** The one deck a session studies (undefined = all decks). */
  deckId?: string;
  /** note id → the learner's long-term choice (only notes that have one). */
  longTerm: Map<string, LongTermPref>;
  /** "⚡ Study it today": the active bumps with their cards' review times. */
  bumps: QueueBumps | null;
  /** "Up next": the account's ordered list (note ids). */
  upNext: string[];
  /** Suspended / snoozed cards + sibling burying (shared/decks/holds.ts): they leave study. */
  holds: QueueHolds | null;
  /**
   * "Pause new cards on heavy days" (shared/decks/review-load.ts): today's review load over ALL
   * decks against the account's limit. `budget` is already today's (0 + 0 while paused).
   */
  reviewLoad: ReviewLoadState;
}

/** The notes with a long-term choice (shared/decks/long-term.ts), with this device's pending ones on top. */
export async function loadLongTermPrefs(): Promise<Map<string, LongTermPref>> {
  const [rows, pending] = await Promise.all([
    db.notes.where('long_term').anyOf(0, 1).toArray(),
    db.pendingNotePrefs.toArray(),
  ]);
  const out = new Map<string, LongTermPref>();
  for (const n of rows) {
    const v = toLongTermPref(n.long_term);
    if (v !== null) out.set(n.id, v);
  }
  for (const p of pending) {
    if (p.long_term === null) out.delete(p.note_id);
    else out.set(p.note_id, p.long_term);
  }
  return out;
}

// ============ "⚡ Study it today" (services/studyBumps.ts) ============

/** Server times are ISO or SQLite 'YYYY-MM-DD HH:MM:SS' (UTC). */
export function bumpTimeMs(at: string): number {
  const ms = Date.parse(at.includes('T') ? at : at.replace(' ', 'T') + 'Z');
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * The bumps + their cards' review times, for selectStudyQueue / the Home counts.
 * Only the bumped notes' cards' events are read (card_id index), so it is cheap.
 */
export async function loadQueueBumps(): Promise<QueueBumps | null> {
  const rows = (await db.studyBumps.toArray()).filter((b) => b.pending !== 'clear');
  if (rows.length === 0) return null;
  const bumps: QueueBump[] = rows.map((r) => ({ note_id: r.note_id, created_ms: bumpTimeMs(r.created_at), card_types: r.card_types ?? null }));
  const cardIds = (await db.cards.where('note_id').anyOf(rows.map((r) => r.note_id)).primaryKeys()) as string[];
  const lastReviewMs = new Map<string, number>();
  const firstReviewMs = new Map<string, number>();
  if (cardIds.length) {
    const forgotAt = await lastForgetByCard();
    await db.reviewEvents.where('card_id').anyOf(cardIds).each((e) => {
      if ((e as { _synced?: number })._synced === -1) return; // refused by the server
      const forgot = forgotAt.get(e.card_id);
      if (forgot !== undefined && e.reviewed_at <= forgot) return; // before "Forget this card": no longer counts
      const ms = Date.parse(e.reviewed_at);
      if (!Number.isFinite(ms)) return;
      if (ms > (lastReviewMs.get(e.card_id) ?? -Infinity)) lastReviewMs.set(e.card_id, ms);
      if (ms < (firstReviewMs.get(e.card_id) ?? Infinity)) firstReviewMs.set(e.card_id, ms);
    });
  }
  return { bumps, lastReviewMs, firstReviewMs };
}

/**
 * Today's STUDY day, "YYYY-MM-DD" (a snooze ends on a local date — shared/decks/holds.ts — and
 * the day turns over at the account's rollover hour, services/studyDay.ts).
 */
export function localDateKey(d: Date = new Date()): string {
  return studyToday(d);
}

/** Card ids held out of study today (suspended / snoozed; pending clears left out). */
export async function loadHeldCardIds(today: string = localDateKey()): Promise<Set<string>> {
  try {
    return heldCardIds((await db.cardHolds.toArray()).filter((h) => h.pending !== 'clear'), today);
  } catch {
    return new Set();
  }
}

/**
 * The queue's holds: suspended / snoozed cards, and — with "Don't show a word's other card types
 * on the same day" on — the cards reviewed today (their NEW / REVIEW siblings wait). null = none.
 */
function queueHolds(held: Set<string>, reviewedToday: Set<string>): QueueHolds | null {
  const bury = readBurySiblings();
  if (held.size === 0 && !bury) return null;
  return { held, reviewedToday: bury ? reviewedToday : null };
}

/** "Up next" (services/upNext.ts): the list's note ids in order, for selectStudyQueue / the Home counts. */
export async function loadQueueUpNext(): Promise<string[]> {
  try {
    return (await db.upNext.orderBy('position').toArray()).map((r) => r.note_id);
  } catch {
    return [];
  }
}

async function loadStudyInputs(deckId?: string): Promise<StudyInputs> {
  const allDecks = await db.decks.toArray();
  const decks = deckId ? allDecks.filter(d => d.id === deckId) : allDecks;
  // The daily budget is shared by every deck, so a single-deck session still
  // has to know what was introduced elsewhere today.
  const [cards, today, longTerm, bumps, upNext, held] = await Promise.all([
    loadCards(deckId),
    computeTodayFromEvents(),
    loadLongTermPrefs(),
    loadQueueBumps(),
    loadQueueUpNext(),
    loadHeldCardIds(),
  ]);
  const holds = queueHolds(held, today.reviewedToday);
  const studied = new Map<string, NewCardsStudiedToday>();
  for (const d of allDecks) studied.set(d.id, today.introduced.get(d.id) ?? { primary: 0, secondary: 0 });
  for (const [id, v] of today.introduced) if (!studied.has(id)) studied.set(id, v);
  // Today's review load is account-wide: a one-deck session still counts every deck's reviews.
  const loadCardsAll = deckId ? await db.cards.where('queue').above(CardQueue.NEW).toArray() : cards;
  // Held cards (suspended / snoozed) are no part of today's load.
  const reviewLoad = reviewLoadState(
    reviewLoadToday(loadCardsAll.filter(c => !held.has(c.id)).map(queueInput), today.reviewedToday, today.firstReviewMs, today.dayStartMs, getStudyCutoff().ts),
    readReviewLoadCap()
  );
  const spentElsewhere = { primary: 0, secondary: 0 };
  if (deckId) {
    for (const [id, s] of studied) {
      if (id === deckId) continue;
      spentElsewhere.primary += s.primary;
      spentElsewhere.secondary += s.secondary;
    }
  }
  return { decks, cards, studied, budget: budgetForToday(readStudyBudget(), reviewLoad), spentElsewhere, deckId, longTerm, bumps, upNext, holds, reviewLoad };
}

/** Notes with at least one reviewed card (queue != NEW). */
function collectReviewedNoteIds(cards: LocalCard[]): Set<string> {
  const ids = new Set<string>();
  for (const card of cards) {
    if (card.queue !== CardQueue.NEW) ids.add(card.note_id);
  }
  return ids;
}

/** Raw per-deck counts before the daily budget is applied. */
export interface DeckQueueRaw {
  learning: number;
  review: number;
  totalNew: number;          // NEW cards on unseen notes (primary pool)
  totalSecondaryNew: number; // NEW cards whose note already has a reviewed card
  /** Notes with no reviewed card at all — "words to go" for the queue card. */
  unseenNotes: number;
  /** The deck's own caps (new_cards_per_day / secondary_cards_per_day). */
  newCardsPerDay: number;
  secondaryCardsPerDay: number;
  studiedToday: number;          // primary new cards introduced today
  secondaryStudiedToday: number; // secondary new cards introduced today
  /** Queue position: higher first, then newest first. */
  priority: number;
  createdAt: string;
  /**
   * "⚡ Study it today" pocket cards (shared/decks/bumps.ts) that the counts above
   * leave out: NEW ones (outside the budget) and not-yet-due early reviews. Pocket
   * cards already due are in learning / review.
   */
  bumpedNew?: number;
  bumpedSecondaryNew?: number;
  bumpedLearning?: number;
  bumpedReview?: number;
  /** Bumped notes with cards in the pocket ("⚡ 2 bumped for today"). */
  bumpedNotes?: number;
  /**
   * "Up next" (shared/decks/up-next.ts): this deck's places in the GLOBAL list of Up next
   * slots — blue ones (one per unstarted note) and purple ones (each NEW card of a started
   * note). allocateQueueCounts gives the budget to the first slots, like the session, before
   * the decks; these notes' cards are left out of the counts above.
   */
  upNextPrimary?: number[];
  upNextSecondary?: number[];
  /**
   * "Order new cards by" across all decks: positions in the global pick
   * sequence (shared/decks/study-queue.ts `pickNewCardsFirst`) that this
   * deck supplies. allocateQueueCounts gives the first N picks (N = the budget's
   * primary cards) to their decks and the rest deck by deck, like the session.
   */
  noveltyPicks?: number[];
}

export interface DeckQueueCounts {
  new: number;
  secondaryNew: number;
  learning: number;
  review: number;
  hasMoreNew: boolean;
  /** Bumped notes in the pocket (their cards are in the four numbers above). */
  bumped?: number;
}

export const EMPTY_QUEUE_COUNTS: DeckQueueCounts = {
  new: 0,
  secondaryNew: 0,
  learning: 0,
  review: 0,
  hasMoreNew: false,
  bumped: 0,
};

function poolOf(deckId: string, raw: DeckQueueRaw): DeckNewPool {
  // A deck out of daily review (0 + 0) only counts its opted-in words, at the
  // new-deck caps (shared/decks/long-term.ts).
  const caps = longTermCaps(raw.newCardsPerDay, raw.secondaryCardsPerDay);
  return {
    deckId,
    priority: raw.priority,
    createdAt: raw.createdAt,
    totalNew: raw.totalNew,
    totalSecondaryNew: raw.totalSecondaryNew,
    capPrimary: caps.capPrimary,
    capSecondary: caps.capSecondary,
    studiedPrimary: raw.studiedToday,
    studiedSecondary: raw.secondaryStudiedToday,
  };
}

/**
 * The daily budget is ONE number for the learner, spent from the top of the
 * deck queue down (shared/decks/budget.ts). This turns raw per-deck counts
 * into what each deck will actually introduce today, plus its learning /
 * review due counts.
 */
export function allocateQueueCounts(
  rawByDeck: Map<string, DeckQueueRaw>,
  bonus = 0,
  // Today's budget the raw counts were made with (0 + 0 on a paused day), else the stored one.
  budget: StudyBudget = (rawByDeck as RawQueueCounts).budget ?? readStudyBudget(),
  spentElsewhere: { primary: number; secondary: number } = { primary: 0, secondary: 0 }
): Map<string, DeckQueueCounts> {
  const basePools = [...rawByDeck].map(([id, raw]) => poolOf(id, raw));
  // "Up next" takes the budget first, in list order (selectStudyQueue does the same).
  const primarySlots: Array<[number, string]> = [];
  const secondarySlots: Array<[number, string]> = [];
  for (const [id, raw] of rawByDeck) {
    for (const i of raw.upNextPrimary ?? []) primarySlots.push([i, id]);
    for (const i of raw.upNextSecondary ?? []) secondarySlots.push([i, id]);
  }
  primarySlots.sort((a, b) => a[0] - b[0]);
  secondarySlots.sort((a, b) => a[0] - b[0]);
  const studiedAll = {
    primary: basePools.reduce((n, p) => n + p.studiedPrimary, 0) + spentElsewhere.primary,
    secondary: basePools.reduce((n, p) => n + p.studiedSecondary, 0) + spentElsewhere.secondary,
  };
  const taken = takeUpNext({ primary: primarySlots.length, secondary: secondarySlots.length }, newBudgetLeft(budget, bonus, studiedAll));
  const upPrimary = primarySlots.slice(0, taken.primary).map(s => s[1]);
  const upSecondary = secondarySlots.slice(0, taken.secondary).map(s => s[1]);
  const pools = withUpNextPicks(basePools, upPrimary, upSecondary);
  const countIn = (ids: string[], deck: string) => ids.reduce((n, d) => n + (d === deck ? 1 : 0), 0);
  const waitingIn = (deck: string) =>
    primarySlots.slice(taken.primary).some(s => s[1] === deck) || secondarySlots.slice(taken.secondary).some(s => s[1] === deck);
  let alloc = allocateNewCards(pools, budget, bonus, spentElsewhere);
  let total = 0;
  for (const a of alloc.values()) total += a.primary;
  const firstPicks = new Map<string, number>();
  for (const [id, raw] of rawByDeck) {
    const n = (raw.noveltyPicks ?? []).filter(i => i < total).length;
    if (n > 0) firstPicks.set(id, n);
  }
  if (firstPicks.size > 0) alloc = respreadPrimary(pools, alloc, firstPicks);
  const out = new Map<string, DeckQueueCounts>();
  for (const [id, raw] of rawByDeck) {
    const a = alloc.get(id) ?? { primary: 0, secondary: 0 };
    out.set(id, {
      new: a.primary + (raw.bumpedNew ?? 0) + countIn(upPrimary, id),
      secondaryNew: a.secondary + (raw.bumpedSecondaryNew ?? 0) + countIn(upSecondary, id),
      learning: raw.learning + (raw.bumpedLearning ?? 0),
      review: raw.review + (raw.bumpedReview ?? 0),
      hasMoreNew: raw.totalNew + raw.totalSecondaryNew > a.primary + a.secondary || waitingIn(id),
      bumped: raw.bumpedNotes ?? 0,
    });
  }
  return out;
}

export function sumQueueCounts(counts: Iterable<DeckQueueCounts>): DeckQueueCounts {
  const total = { ...EMPTY_QUEUE_COUNTS };
  for (const c of counts) {
    total.new += c.new;
    total.secondaryNew += c.secondaryNew;
    total.learning += c.learning;
    total.review += c.review;
    total.hasMoreNew ||= c.hasMoreNew;
    total.bumped = (total.bumped ?? 0) + (c.bumped ?? 0);
  }
  return total;
}

/**
 * Raw per-deck counts from an already-loaded card list. Bonus/limit
 * application is left to the caller (see applyNewCardBonus) so that one scan
 * can serve multiple views with different bonuses.
 */
function countRawQueues(
  { decks, cards: allCards, studied, longTerm, bumps, budget, upNext, spentElsewhere, holds }: StudyInputs,
  reviewedNoteIds: Set<string>,
  cutoff: { iso: string; ts: number },
  noteText?: QueueNoteText | null
): Map<string, DeckQueueRaw> {
  // Held cards (suspended, snoozed, a buried sibling) leave every count — the same cut
  // selectStudyQueue makes. `reviewedNoteIds` stays over every card (a suspended card's word is started).
  const cards = cardsInStudy(allCards, holds, bumps?.bumps.map(b => b.note_id));
  // The pocket over the decks in scope (the same rule selectStudyQueue applies).
  const deckIds = new Set(decks.map(d => d.id));
  const pocket = bumpPocket(cards.filter(c => deckIds.has(c.deck_id)).map(queueInput), bumps, cutoff.ts);
  const pocketIds = new Set(pocket.cards.map(c => c.id));
  // An unstarted note bumped card by card holds its other NEW cards back (pocketSiblingIds).
  const waitingIds = pocketSiblingIds(cards.filter(c => deckIds.has(c.deck_id)).map(queueInput), pocket.cards, reviewedNoteIds);
  // "Up next": its notes leave the pools; their slots are allocated in allocateQueueCounts.
  const slots = upNextSlots(cards.filter(c => deckIds.has(c.deck_id)).map(queueInput), upNext, reviewedNoteIds, new Set([...pocketIds, ...waitingIds]), longTerm);
  const byDeck = new Map<string, DeckQueueRaw>();
  const unseenByDeck = new Map<string, Set<string>>();
  const inReview = new Map<string, boolean>();
  for (const d of decks) {
    inReview.set(d.id, deckInDailyReview(d.new_cards_per_day, d.secondary_cards_per_day ?? DEFAULT_SECONDARY_CARDS_PER_DAY));
    const s = studied.get(d.id) ?? { primary: 0, secondary: 0 };
    byDeck.set(d.id, {
      learning: 0,
      review: 0,
      totalNew: 0,
      totalSecondaryNew: 0,
      unseenNotes: 0,
      newCardsPerDay: d.new_cards_per_day,
      secondaryCardsPerDay: d.secondary_cards_per_day ?? DEFAULT_SECONDARY_CARDS_PER_DAY,
      studiedToday: s.primary,
      secondaryStudiedToday: s.secondary,
      priority: d.study_priority ?? 0,
      createdAt: d.created_at,
      bumpedNew: 0,
      bumpedSecondaryNew: 0,
      bumpedLearning: 0,
      bumpedReview: 0,
      bumpedNotes: 0,
    });
    unseenByDeck.set(d.id, new Set());
  }
  const newByDeck = new Map<string, QueueCardInput[]>();
  const unseenNew: QueueCardInput[] = [];
  const bumpedNotesByDeck = new Map<string, Set<string>>();
  for (const c of pocket.cards) {
    const bucket = byDeck.get(c.deck_id);
    if (!bucket) continue;
    const notes = bumpedNotesByDeck.get(c.deck_id) ?? new Set<string>();
    notes.add(c.note_id);
    bumpedNotesByDeck.set(c.deck_id, notes);
    const add = (k: 'bumpedNew' | 'bumpedSecondaryNew' | 'bumpedLearning' | 'bumpedReview') => { bucket[k] = (bucket[k] ?? 0) + 1; };
    if (c.queue === CardQueue.NEW) add(reviewedNoteIds.has(c.note_id) ? 'bumpedSecondaryNew' : 'bumpedNew');
    // An early review (not due yet); a due pocket card is counted below as usual.
    else if (!isDueByCutoff(c, cutoff.ts)) add(c.queue === CardQueue.REVIEW ? 'bumpedReview' : 'bumpedLearning');
  }
  for (const [id, notes] of bumpedNotesByDeck) byDeck.get(id)!.bumpedNotes = notes.size;

  for (const card of cards) {
    const bucket = byDeck.get(card.deck_id);
    if (!bucket) continue;
    // Bumped NEW cards are counted above, outside the budget's pools.
    if (card.queue === CardQueue.NEW && pocketIds.has(card.id)) continue;
    // …and the other NEW cards of an unstarted note bumped card by card wait for it.
    if (waitingIds.has(card.id)) continue;
    // Up next notes: their slots are counted below; still "words to go" while unseen.
    if (card.queue === CardQueue.NEW && slots.noteIds.has(card.note_id)) {
      if (!reviewedNoteIds.has(card.note_id)) unseenByDeck.get(card.deck_id)!.add(card.note_id);
      continue;
    }
    if (card.queue === CardQueue.NEW) {
      // Words left out of long-term review (or a one-off deck's words nobody opted in)
      // are never introduced, so they are not "to go" either.
      if (!admitsNewCards(longTerm.get(card.note_id) ?? null, inReview.get(card.deck_id)!, reviewedNoteIds.has(card.note_id))) continue;
      // Notes with a reviewed card — their remaining NEW cards are "secondary"
      if (reviewedNoteIds.has(card.note_id)) bucket.totalSecondaryNew++;
      else {
        bucket.totalNew++;
        unseenByDeck.get(card.deck_id)!.add(card.note_id);
        unseenNew.push(queueInput(card));
      }
    } else if (isDueByCutoff(queueInput(card), cutoff.ts)) {
      // Learning / relearning / review cards the session will show: due by the
      // cutoff (shared/decks/study-queue.ts — a learning card due tomorrow is
      // not part of today's count).
      if (card.queue === CardQueue.REVIEW) bucket.review++;
      else bucket.learning++;
    }
  }

  for (const [id, set] of unseenByDeck) byDeck.get(id)!.unseenNotes = set.size;
  slots.primary.forEach((c, i) => { const raw = byDeck.get(c.deck_id); if (raw) (raw.upNextPrimary ??= []).push(i); });
  slots.secondary.forEach((c, i) => { const raw = byDeck.get(c.deck_id); if (raw) (raw.upNextSecondary ??= []).push(i); });

  // Each unseen note's lead card (hanzi_to_meaning; audio_to_hanzi "by ear"; meaning_to_hanzi for a
  // word of known characters, shared/decks/lead-card.ts) — the candidates of the global picks, like the session.
  const lead = noteText ? leadCardsInQueue(unseenNew, reviewedNoteIds, allCards, noteText).leads : new Map<string, string>();
  for (const row of unseenNew) {
    if (!isLeadCard(row, lead)) continue;
    const list = newByDeck.get(row.deck_id);
    if (list) list.push(row);
    else newByDeck.set(row.deck_id, [row]);
  }

  // "Order new cards by" across all decks — the same greedy picks the session
  // makes (selectStudyQueue), run far enough for the budget plus a few "Study
  // more" rounds; allocateQueueCounts takes the first N for the per-deck rows.
  if (noteText) {
    const order = noteText.order ?? DEFAULT_NEW_CARD_ORDER;
    const studied = studiedFrom([...(noteText.reviewedNoteIds ?? reviewedNoteIds)].map(id => noteText.hanzi.get(id) ?? ''), order.new_words_first);
    // The pools as the session sees them once Up next has taken its share: novelty picks only
    // count when every blue Up next slot was taken, and the purple take doesn't depend on the bonus.
    const basePools = [...byDeck].map(([id, raw]) => poolOf(id, raw));
    const studiedAll = {
      primary: basePools.reduce((n, p) => n + p.studiedPrimary, 0) + spentElsewhere.primary,
      secondary: basePools.reduce((n, p) => n + p.studiedSecondary, 0) + spentElsewhere.secondary,
    };
    const secondaryTaken = takeUpNext({ primary: 0, secondary: slots.secondary.length }, newBudgetLeft(budget, 0, studiedAll)).secondary;
    const pools = withUpNextPicks(basePools, slots.primary.map(c => c.deck_id), slots.secondary.slice(0, secondaryTaken).map(c => c.deck_id));
    const picks = pickNewCardsFirst(pools, newByDeck, reviewedNoteIds, budget.new_cards_per_day + NOVELTY_PICKS_AHEAD,
      c => noteText.hanzi.get(c.note_id) ?? '', studied, order, noteText.frequency, lead, noteText.formality);
    picks.forEach((c, i) => {
      const raw = byDeck.get(c.deck_id)!;
      (raw.noveltyPicks ??= []).push(i);
    });
  }
  return byDeck;
}

/** Per-deck rows follow the global "Order new cards by" picks for this many "Study more" cards past the budget. */
const NOVELTY_PICKS_AHEAD = 100;

/**
 * Raw per-deck counts plus what they were counted with: today's budget (0 + 0 while
 * "Pause new cards on heavy days" holds, shared/decks/review-load.ts) and the review load.
 * allocateQueueCounts reads `budget` when it is given none, so every view agrees.
 */
export type RawQueueCounts = Map<string, DeckQueueRaw> & { budget?: StudyBudget; reviewLoad?: ReviewLoadState };

/** Single scan of the cards table producing raw per-deck counts. */
export async function getRawQueueCounts(deckId?: string): Promise<RawQueueCounts> {
  const [inputs, noteText] = await Promise.all([loadStudyInputs(deckId), loadQueueNoteText(deckId)]);
  const raw: RawQueueCounts = countRawQueues(inputs, collectReviewedNoteIds(inputs.cards), getStudyCutoff(), noteText);
  raw.budget = inputs.budget;
  raw.reviewLoad = inputs.reviewLoad;
  return raw;
}

/**
 * Get cards that are due for study, respecting per-deck new-card limits.
 *
 * New cards are sorted by priority before the daily limits are applied:
 *   1. Notes with no reviews yet + their lead card (highest; shared/decks/lead-card.ts:
 *      audio_to_hanzi with "Start new words by ear", else hanzi_to_meaning) — among
 *      them, the notes with never-seen characters first (shared/decks/novelty.ts)
 *   2. Notes with no reviews yet (any type)
 *   3. Notes already reviewed + hanzi_to_meaning type ("by ear": audio_to_hanzi first,
 *      the notes whose reading card is in Review before the others)
 *   4. Notes already reviewed (any type)
 *
 * Two daily budgets are applied per deck:
 *   - Primary (new_cards_per_day + bonus): admits cards of unseen notes
 *     (tiers 1-2). Leftover primary budget can also admit secondary cards.
 *   - Secondary (secondary_cards_per_day): reserved for cards whose note is
 *     already in circulation (tiers 3-4), so they keep flowing even when
 *     unseen notes alone would exhaust the primary limit.
 *
 * @param bonusNewCards Extra new cards beyond the daily limit (Infinity = no limit).
 */
export async function getDueCards(deckId?: string, bonusNewCards = 0): Promise<LocalCard[]> {
  const [inputs, noteText] = await Promise.all([loadStudyInputs(deckId), loadQueueNoteText(deckId)]);
  return selectDueCards(inputs, noteText, bonusNewCards, getStudyCutoff()).cards;
}

/**
 * The notes' hanzi + the account's "Order new cards by" (shared/decks/new-card-order.ts):
 * which brand-new words come first. Studied = every note with a reviewed card in ANY deck,
 * so a one-deck session loads those separately (and the known ones among them, lead-card.ts). The order is the device's cached copy
 * (services/newCardOrder.ts) and the frequency list a precached chunk — both offline.
 */
async function loadQueueNoteText(deckId?: string): Promise<QueueNoteText> {
  const order = readNewCardOrder();
  const [notes, reviewedCards, frequency, lexicon] = await Promise.all([
    db.notes.toArray(),
    deckId ? db.cards.where('queue').above(CardQueue.NEW).toArray() : Promise.resolve(null),
    order.most_common_first ? loadWordFrequency() : Promise.resolve(null),
    // "Everyday words before formal ones" (shared/decks/formality.ts): the word-tag lexicon, a
    // precached chunk; null (failed) = every note neutral, the plain order.
    order.everyday_first ? loadWordTagLexicon() : Promise.resolve(null),
  ]);
  const hanzi = new Map<string, string>();
  for (const n of notes) hanzi.set(n.id, n.hanzi ?? '');
  const formality = order.everyday_first ? noteFormalities(notes, lexicon) : null;
  // A one-deck session still knows the characters of every deck (lead-card.ts); all decks: from the cards.
  return reviewedCards
    ? {
      hanzi, reviewedNoteIds: reviewedCards.map(c => c.note_id), order, frequency, formality,
      knownNoteIds: reviewedCards.filter(c => isKnownCardState(c.queue, c.stability)).map(c => c.note_id),
    }
    : { hanzi, order, frequency, formality };
}

/** The due-card selection described on getDueCards, over already-loaded inputs. */
function selectDueCards(
  inputs: StudyInputs,
  noteText: QueueNoteText | null,
  bonusNewCards: number,
  cutoff: { iso: string; ts: number }
): { cards: LocalCard[]; bumpedCardIds: string[]; knownCharacterNoteIds: Set<string>; leadCards: Map<string, string>; newWordsByEar: boolean } {
  const decks: QueueDeckInput[] = inputs.decks.map(d => ({
    id: d.id,
    priority: d.study_priority ?? 0,
    created_at: d.created_at,
    cap_primary: d.new_cards_per_day,
    cap_secondary: d.secondary_cards_per_day ?? DEFAULT_SECONDARY_CARDS_PER_DAY,
  }));
  const rows = inputs.cards.map(c => ({ ...queueInput(c), card: c }));
  // `studied` covers every deck; a one-deck session still spends the global
  // budget other decks used today (selectStudyQueue does the spent-elsewhere sum).
  const result = selectStudyQueue(decks, rows, inputs.budget, bonusNewCards, inputs.studied, cutoff.ts, inputs.deckId, noteText, inputs.longTerm, inputs.bumps, inputs.upNext, inputs.holds);
  return {
    cards: result.due.map(r => r.card), bumpedCardIds: result.bumped.map(r => r.id), knownCharacterNoteIds: result.knownCharacterNoteIds,
    leadCards: result.leadCards, newWordsByEar: result.newWordsByEar,
  };
}

/** What a study session needs to start, from ONE load of decks, cards and counters. */
export interface StudyQueue {
  dueCards: LocalCard[];
  counts: DeckQueueCounts;
  reviewedNoteIds: Set<string>;
  /** "⚡ Study it today" pocket cards (also the head of dueCards): shown first. */
  bumpedCardIds: Set<string>;
  /** Unseen notes that start with meaning_to_hanzi (every character known, shared/decks/lead-card.ts). */
  knownCharacterNoteIds: Set<string>;
  /** note id → the card each unseen note leads with, when not hanzi_to_meaning (lead-card.ts: "by ear", known characters). */
  leadCards: Map<string, string>;
  /** "Start new words by ear" applies: a started word's listening card comes before its other new cards. */
  newWordsByEar: boolean;
  /** Han characters of every note with a reviewed card, any deck (the shimmer: shared/study/newCharacters.ts). */
  seenCharacters: Set<string>;
  /** The words of every note on the device, any state ("A word you haven't studied": shared/study/unseenWords.ts). */
  noteWords: NoteWords;
}

/**
 * Due cards + queue counts + reviewed-note ids for the study session in one
 * pass over the cards table. Equivalent to calling getDueCards, getQueueCounts
 * and getReviewedNoteIds with the same arguments, minus two full table scans
 * (at ~8k cards each scan was a few hundred ms on a phone).
 */
export async function getStudyQueue(deckId?: string, bonusNewCards = 0): Promise<StudyQueue> {
  const cutoff = getStudyCutoff();
  const [inputs, noteText] = await Promise.all([loadStudyInputs(deckId), loadQueueNoteText(deckId)]);
  const reviewedNoteIds = collectReviewedNoteIds(inputs.cards);
  const { cards: dueCards, bumpedCardIds, knownCharacterNoteIds, leadCards, newWordsByEar } = selectDueCards(inputs, noteText, bonusNewCards, cutoff);
  const raw = countRawQueues(inputs, reviewedNoteIds, cutoff, noteText);
  const applied = allocateQueueCounts(raw, bonusNewCards, inputs.budget, inputs.spentElsewhere);
  const counts = deckId ? applied.get(deckId) ?? EMPTY_QUEUE_COUNTS : sumQueueCounts(applied.values());
  // Seen = the queue's own "studied" notes (every deck, also in a one-deck session).
  const seenIds = noteText.reviewedNoteIds ?? reviewedNoteIds;
  const seenCharacters = seenCharactersOf([...seenIds].map(id => noteText.hanzi.get(id) ?? ''));
  const noteWords = noteWordsOf(noteText.hanzi.values());
  return { dueCards, counts, reviewedNoteIds, bumpedCardIds: new Set(bumpedCardIds), knownCharacterNoteIds, leadCards, newWordsByEar, seenCharacters, noteWords };
}

/**
 * Note ids of all cards due today, in study order. Used to point AI story
 * generation ("story from today's due words") at what the learner is about
 * to review.
 */
export async function getDueNoteIds(): Promise<string[]> {
  const dueCards = await getDueCards();
  return [...new Set(dueCards.map(c => c.note_id))];
}

/**
 * Returns the set of note IDs that have at least one reviewed card (queue != NEW).
 * Used by the study session to prioritize unreviewed notes when selecting new cards.
 */
export async function getReviewedNoteIds(deckId?: string): Promise<Set<string>> {
  return collectReviewedNoteIds(await loadCards(deckId));
}

// ============ Local removal (deletes + sync tombstones) ============

// Ids removed on this device during this session. A sync that was already in
// flight when the user pressed Delete carries a snapshot taken before the
// delete; without this it would write the deck straight back, and (for a full
// sync) move the sync cursor past the tombstone so it never came down again —
// a deck that "won't delete" and whose page only says "Failed to load deck".
// Ids are never reused, so remembering them for the session is safe.
const removedDeckIds = new Set<string>();
const removedNoteIds = new Set<string>();

/** Whether a deck / note was deleted on this device (sync writers skip these). */
export function wasRemovedLocally(kind: 'deck' | 'note', id: string): boolean {
  return (kind === 'deck' ? removedDeckIds : removedNoteIds).has(id);
}

/**
 * Drop decks and everything under them from IndexedDB: notes, cards, card
 * checkpoints and sentence sets. Review events are kept (they are the source
 * of truth for history and harmless without a card). Used right after a
 * successful server delete and when a sync reports deleted deck ids.
 */
export async function removeDecksLocally(deckIds: string[], spareNoteIds?: ReadonlySet<string>): Promise<void> {
  if (deckIds.length === 0) return;
  deckIds.forEach(id => removedDeckIds.add(id));
  // `spareNoteIds`: notes the same sync moves into a deck that lives on (moved
  // out, then the deck deleted). Locally they still sit in the deleted deck —
  // removing them here would drop them for good (the sync then skips them as
  // "removed on this device").
  const noteIds = ((await db.notes.where('deck_id').anyOf(deckIds).primaryKeys()) as string[])
    .filter(id => !spareNoteIds?.has(id));
  await removeNotesLocally(noteIds);
  await db.decks.bulkDelete(deckIds);
  await db.dailyStats.where('deck_id').anyOf(deckIds).delete();
}

/** Drop notes and their cards / checkpoints / sentence sets from IndexedDB. */
export async function removeNotesLocally(noteIds: string[]): Promise<void> {
  if (noteIds.length === 0) return;
  noteIds.forEach(id => removedNoteIds.add(id));
  const cardIds = (await db.cards.where('note_id').anyOf(noteIds).primaryKeys()) as string[];
  await db.transaction('rw', [db.notes, db.cards, db.cardCheckpoints, db.noteSentences], async () => {
    if (cardIds.length) {
      await db.cards.bulkDelete(cardIds);
      await db.cardCheckpoints.bulkDelete(cardIds);
    }
    await db.noteSentences.where('note_id').anyOf(noteIds).delete();
    await db.notes.bulkDelete(noteIds);
  });
}

// ============ Sync Metadata ============

export async function getSyncMeta(): Promise<SyncMeta | undefined> {
  return db.syncMeta.get('sync_state');
}

export async function updateSyncMeta(meta: Partial<SyncMeta>): Promise<void> {
  await db.syncMeta.put({ id: 'sync_state', ...meta } as SyncMeta);
}

export async function clearAllData(): Promise<void> {
  await db.transaction('rw', [db.decks, db.notes, db.cards, db.syncMeta, db.studySessions, db.reviewEvents, db.cardCheckpoints, db.eventSyncMeta, db.readers, db.readerReviewEvents, db.grammarLessons, db.grammarCompletionEvents, db.noteSentences, db.sentenceTextExplanations, db.recordingNotes, db.tutorNotes, db.boardPages, db.studyBumps, db.cardHolds, db.cardForgets, db.upNext, db.upNextOps, db.revisitEvents], async () => {
    await db.decks.clear();
    await db.notes.clear();
    await db.cards.clear();
    await db.syncMeta.clear();
    await db.studySessions.clear();
    await db.reviewEvents.clear();
    await db.cardCheckpoints.clear();
    await db.eventSyncMeta.clear();
    await db.readers.clear();
    await db.readerReviewEvents.clear();
    await db.grammarLessons.clear();
    await db.grammarCompletionEvents.clear();
    await db.noteSentences.clear();
    await db.sentenceTextExplanations.clear();
    await db.recordingNotes.clear();
    await db.tutorNotes.clear();
    await db.boardPages.clear();
    await db.studyBumps.clear();
    await db.cardHolds.clear();
    await db.cardForgets.clear();
    await db.upNext.clear();
    await db.upNextOps.clear();
    await db.revisitEvents.clear();
  });
}

/**
 * A DIFFERENT account signed in on this browser (components/auth/AccountGuards.tsx, only after
 * everything uploaded or the learner chose Discard): every table of the previous account goes,
 * downloaded audio included. Kept: the account-independent dictionaries (characters, words,
 * idioms) and the sync log. Never called on sign-out or when the same account signs in again.
 */
const ACCOUNT_INDEPENDENT_TABLES = new Set(['charDict', 'charExplanations', 'wordDict', 'idioms', 'syncLogs', 'characterDefinitions']);

export async function clearAccountData(): Promise<void> {
  const tables = db.tables.filter((t) => !ACCOUNT_INDEPENDENT_TABLES.has(t.name));
  await db.transaction('rw', tables, async () => {
    for (const t of tables) await t.clear();
  });
}

/**
 * Reset sync timestamps to force a full sync on next sync.
 * This does NOT delete any local data - just resets the "last synced at" timestamps
 * so that the next sync will be a full sync that fetches all data from server.
 */
export async function resetSyncTimestamps(): Promise<void> {
  await db.syncMeta.clear();
}

/** Convenience: counts for one deck (or all combined) with a flat bonus applied. */
export async function getQueueCounts(
  deckId?: string,
  bonusNewCards = 0
): Promise<DeckQueueCounts> {
  const [inputs, noteText] = await Promise.all([loadStudyInputs(deckId), loadQueueNoteText(deckId)]);
  const raw = countRawQueues(inputs, collectReviewedNoteIds(inputs.cards), getStudyCutoff(), noteText);
  const applied = allocateQueueCounts(raw, bonusNewCards, inputs.budget, inputs.spentElsewhere);
  return deckId ? applied.get(deckId) ?? EMPTY_QUEUE_COUNTS : sumQueueCounts(applied.values());
}

// ============ Database Stats ============

export async function getDatabaseStats(): Promise<{
  decks: number;
  notes: number;
  cards: number;
  reviewEvents: number;
  unsyncedEvents: number;
}> {
  const [decks, notes, cards, reviewEvents, unsyncedEvents] = await Promise.all([
    db.decks.count(),
    db.notes.count(),
    db.cards.count(),
    db.reviewEvents.count(),
    db.reviewEvents.where('_synced').equals(0).count(),
  ]);

  return { decks, notes, cards, reviewEvents, unsyncedEvents };
}

// ============ Review Event Functions ============

export async function createLocalReviewEvent(event: Omit<LocalReviewEvent, '_created_at'>): Promise<void> {
  await db.reviewEvents.put({
    ...event,
    _created_at: new Date().toISOString(),
  });
}

export async function getCardReviewEvents(cardId: string): Promise<LocalReviewEvent[]> {
  return db.reviewEvents
    .where('card_id')
    .equals(cardId)
    .sortBy('reviewed_at');
}

/**
 * What a card's state is replayed from: its review events with its live forgets merged in
 * ("Forget this card" — shared/scheduler withForgetEvents), sorted by time.
 */
export async function getCardReplayEvents(cardId: string): Promise<SchedulerReviewEvent[]> {
  const [events, forgets] = await Promise.all([getCardReviewEvents(cardId), forgetsByCard([cardId])]);
  return withForgetEvents(
    events.map((e) => ({ id: e.id, card_id: e.card_id, rating: e.rating, reviewed_at: e.reviewed_at })),
    forgets.get(cardId) ?? [],
  );
}

export async function getUnsyncedReviewEvents(limit = 100): Promise<LocalReviewEvent[]> {
  return db.reviewEvents
    .where('_synced')
    .equals(0)
    .limit(limit)
    .toArray();
}

export async function markReviewEventsSynced(eventIds: string[]): Promise<void> {
  await db.reviewEvents
    .where('id')
    .anyOf(eventIds)
    .modify({ _synced: 1 });
}

/**
 * The server refused these events (their card is not in the account — deleted
 * elsewhere). `_synced = -1`: not uploaded again, and not counted as synced.
 */
export async function markReviewEventsRejected(eventIds: string[]): Promise<void> {
  if (eventIds.length === 0) return;
  await db.reviewEvents
    .where('id')
    .anyOf(eventIds)
    .modify({ _synced: -1 });
}

// ============ Checkpoint Functions ============

export async function getCardCheckpoint(cardId: string): Promise<LocalCardCheckpoint | undefined> {
  return db.cardCheckpoints.get(cardId);
}

export async function upsertCardCheckpoint(checkpoint: LocalCardCheckpoint): Promise<void> {
  await db.cardCheckpoints.put(checkpoint);
}

export async function deleteCardCheckpoint(cardId: string): Promise<void> {
  await db.cardCheckpoints.delete(cardId);
}

// ============ Pending Review Deletions (Undo) ============

export async function addPendingReviewDeletion(eventId: string): Promise<void> {
  await db.pendingReviewDeletions.put({ id: eventId, deleted_at: new Date().toISOString() });
}

export async function getPendingReviewDeletions(): Promise<PendingReviewDeletion[]> {
  return db.pendingReviewDeletions.toArray();
}

export async function removePendingReviewDeletion(eventId: string): Promise<void> {
  await db.pendingReviewDeletions.delete(eventId);
}

export async function getPendingReviewDeletionIds(): Promise<Set<string>> {
  const rows = await db.pendingReviewDeletions.toArray();
  return new Set(rows.map(r => r.id));
}

// ============ Event Sync Metadata ============

// Separate download cursors: card review events and reader review events are
// paged from different server endpoints.
export const CARD_EVENT_SYNC_ID = 'event_sync_state';
export const READER_EVENT_SYNC_ID = 'reader_event_sync_state';

export async function getEventSyncMeta(id: string = CARD_EVENT_SYNC_ID): Promise<EventSyncMeta | undefined> {
  return db.eventSyncMeta.get(id);
}

export async function updateEventSyncMeta(lastEventSyncedAt: string, id: string = CARD_EVENT_SYNC_ID): Promise<void> {
  await db.eventSyncMeta.put({
    id,
    last_event_synced_at: lastEventSyncedAt,
    last_sync_at: new Date().toISOString(),
  });
}

// ============ Recording Functions ============

export async function storePendingRecording(recording: PendingRecording): Promise<void> {
  await db.pendingRecordings.put(recording);
}

export async function getPendingRecordings(): Promise<PendingRecording[]> {
  return db.pendingRecordings.where('uploaded').equals(0).toArray();
}

export async function markRecordingUploaded(id: string): Promise<void> {
  await db.pendingRecordings.update(id, { uploaded: true });
}

export async function cleanupUploadedRecordings(): Promise<number> {
  const oneDayAgo = new Date();
  oneDayAgo.setDate(oneDayAgo.getDate() - 1);
  const cutoffDate = oneDayAgo.toISOString();

  const oldRecordings = await db.pendingRecordings
    .filter(r => r.uploaded && r.created_at < cutoffDate)
    .toArray();

  if (oldRecordings.length > 0) {
    await db.pendingRecordings.bulkDelete(oldRecordings.map(r => r.id));
  }

  return oldRecordings.length;
}

// ============ Sync Log Functions ============

const MAX_SYNC_LOGS = 200;
const SYNC_LOG_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000; // 2 weeks

export async function addSyncLog(entry: SyncLogEntry): Promise<void> {
  await db.syncLogs.put(entry);
  // Purge old entries
  await purgeSyncLogs();
}

export async function getSyncLogs(): Promise<SyncLogEntry[]> {
  return db.syncLogs.orderBy('timestamp').reverse().toArray();
}

async function purgeSyncLogs(): Promise<void> {
  const cutoff = Date.now() - SYNC_LOG_MAX_AGE_MS;

  // Delete entries older than 2 weeks
  const oldEntries = await db.syncLogs
    .where('timestamp')
    .below(cutoff)
    .toArray();
  if (oldEntries.length > 0) {
    await db.syncLogs.bulkDelete(oldEntries.map(e => e.id));
  }

  // Keep only the most recent 200
  const count = await db.syncLogs.count();
  if (count > MAX_SYNC_LOGS) {
    const toRemove = await db.syncLogs
      .orderBy('timestamp')
      .limit(count - MAX_SYNC_LOGS)
      .toArray();
    await db.syncLogs.bulkDelete(toRemove.map(e => e.id));
  }
}
