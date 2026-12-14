import 'fake-indexeddb/auto';
import { beforeEach, afterEach, vi } from 'vitest';
import { db } from '../db/database';
import { installFetchGuard } from '@shared/testing/networkGuard';

// Unit tests never use the network: an unmocked fetch fails at once, as offline (shared/testing/networkGuard.ts).
// PR Checks runs these with VITE_API_URL = production; vitest.config.ts blanks it, this catches anything else.
installFetchGuard({ blockAllHttp: true });

// Reset database before each test
beforeEach(async () => {
  // Clear all tables
  await db.decks.clear();
  await db.notes.clear();
  await db.cards.clear();
  await db.syncMeta.clear();
  await db.studySessions.clear();
  await db.cachedAudio.clear();
  await db.cachedAudioMeta.clear();
  await db.reviewEvents.clear();
  await db.cardCheckpoints.clear();
  await db.pendingRecordings.clear();
  await db.eventSyncMeta.clear();
  await db.pendingReviewDeletions.clear();
  await db.dailyStats.clear();
  await db.readers.clear();
  await db.readerReviewEvents.clear();
  await db.grammarLessons.clear();
  await db.grammarCompletionEvents.clear();
  await db.noteSentences.clear();
  await db.sentenceTextExplanations.clear();
  await db.customLessons.clear();
  await db.customLessonCompletionEvents.clear();
  await db.recordingNotes.clear();
  await db.tutorNotes.clear();
  await db.homeworkAssignments.clear();
  await db.homeworkEvents.clear();
  await db.pendingNotePrefs.clear();
  await db.revisitEvents.clear();
  await db.lessonUnlocks.clear();
  await db.lessonRuns.clear();
  try { localStorage.removeItem('audio-lessons-listened-v1'); } catch { /* no storage */ }
});

// Clean up after each test
afterEach(() => {
  vi.restoreAllMocks();
});

// Mock navigator.onLine
Object.defineProperty(navigator, 'onLine', {
  value: true,
  writable: true,
  configurable: true,
});
