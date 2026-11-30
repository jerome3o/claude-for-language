/**
 * Leaving Study never ends anything (docs/STUDY_SESSION.md "Today is the session"): this keeps
 * what must survive the study screen unmounting — going to the Sentence Coach and back, ✕ to
 * Home and back, or a reload.
 *
 * - The resume point (`shared/study/resume.ts`): the card on screen, whether it was revealed,
 *   the typed answer, the time spent on it — in localStorage, so a reload keeps it too.
 * - The card's extras — the recording blob and the multiple-choice grid as answered, the read card's
 *   "You said" for that take, a spoken answer's transcript and a "Say it" practice transcript — in
 *   memory, so the card comes back from the coach with its "You said" box as it was. A reload (or a
 *   tab the phone discarded in the background) loses memory, so the point ALSO carries how the answer
 *   was given and its transcripts (`resumeAnswerFields` / `restoredAnswer`, shared/study/resume.ts),
 *   and a read card's take is kept in IndexedDB (`persistResumeTake` / `hydrateResumeTake`): the card
 *   comes back with its "You said", never as a typed answer.
 * - The undo snapshot, in memory for the rest of the day (per scope).
 * - The celebration mark (`shared/study/celebration.ts`), in localStorage.
 */

import {
  celebrationMark,
  shouldCelebrate,
  type CelebrationMark,
  type StudyResumePoint,
} from '@shared/study';
import Dexie, { type Table } from 'dexie';
import { getLocalDateString } from '../api/client';
import type { TranscriptionComparison } from '@shared/recordings/transcript';

const POINT_KEY = 'study-resume-v1';
const CELEBRATION_KEY = 'study-celebrated-v1';

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable: in-app navigation still works from memory
  }
}

/** The multiple-choice grid as it stood (rows in the order shown, picks, answered). */
export interface ResumeMcState<Row = unknown> {
  rows: Row[];
  selections: (string | null)[];
  answered: boolean;
}

export interface ResumeExtras {
  cardId: string;
  recording?: Blob | null;
  mc?: ResumeMcState | null;
  /** The read card's "You said" for `recording` (not transcribed again on the way back). */
  transcription?: TranscriptionComparison | null;
  /** A typing card's answer as spoken (checked in spoken mode while the answer is still exactly it). */
  spoken?: { text: string; reviewed: boolean; /** The English example he picked to say ("Or say a sentence"). */ example?: string | null } | null;
  /** "🎤 Say it" practice: the last transcript (shown as "You said" only). */
  practiceSaid?: string | null;
}

/** The read card's take on screen, kept through a reload: one row (the latest card's). */
interface StoredTake {
  id: 'current';
  card_id: string;
  /** The take's bytes + type (bytes, not a Blob: stored the same in every browser's IndexedDB). */
  data: ArrayBuffer;
  type: string;
  saved_at: number;
}

class StudyResumeDb extends Dexie {
  takes!: Table<StoredTake, string>;
  constructor() {
    super('study-resume');
    this.version(1).stores({ takes: 'id' });
  }
}

let takeDb: StudyResumeDb | null = null;
function takes(): Table<StoredTake, string> | null {
  try {
    if (typeof indexedDB === 'undefined') return null;
    takeDb ??= new StudyResumeDb();
    return takeDb.takes;
  } catch {
    return null;
  }
}
let persistedTake: { cardId: string; blob: Blob } | null = null;
let takeWrites: Promise<unknown> = Promise.resolve();

/** Keep [cardId]'s take through a reload (replaces any other card's). Never throws. */
export function persistResumeTake(cardId: string, blob: Blob | null): void {
  if (!blob) return;
  if (persistedTake?.cardId === cardId && persistedTake.blob === blob) return;
  persistedTake = { cardId, blob };
  const table = takes();
  if (!table) return;
  takeWrites = takeWrites
    .then(async () => {
      const data = await blob.arrayBuffer();
      // A newer take came while reading this one: that one is written instead.
      if (persistedTake?.blob !== blob) return;
      await table.put({ id: 'current', card_id: cardId, data, type: blob.type, saved_at: Date.now() });
    })
    .catch(() => {});
}

function dropPersistedTake(cardId?: string): void {
  const table = takes();
  if (persistedTake && (!cardId || persistedTake.cardId === cardId)) persistedTake = null;
  if (!table) return;
  takeWrites = takeWrites
    .then(async () => {
      if (!cardId) return table.clear();
      const row = await table.get('current');
      if (row?.card_id === cardId) await table.delete('current');
    })
    .catch(() => {});
}

/**
 * Before the resumed card mounts: when memory has no take for [cardId] (a reload), the one kept in IndexedDB
 * goes back into the extras. Waits at most [timeoutMs]; never throws.
 */
export async function hydrateResumeTake(cardId: string, timeoutMs = 1500): Promise<void> {
  if (extras?.cardId === cardId && extras.recording) return;
  const table = takes();
  if (!table) return;
  try {
    const row = await Promise.race([
      takeWrites.then(() => table.get('current')),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), timeoutMs)),
    ]);
    if (!row || row.card_id !== cardId || !row.data || !row.data.byteLength) return;
    if (extras?.cardId === cardId && extras.recording) return;
    const blob = new Blob([row.data], { type: row.type || 'audio/webm' });
    extras = { ...(extras?.cardId === cardId ? extras : { cardId }), recording: blob };
    persistedTake = { cardId, blob };
  } catch {
    // no IndexedDB: the "You said" still comes back from the resume point
  }
}

let memoryPoint: StudyResumePoint | null = null;
let extras: ResumeExtras | null = null;
let undo: { day: string; scope: string; snapshot: unknown } | null = null;

export function loadResumePoint(): StudyResumePoint | null {
  return memoryPoint ?? read<StudyResumePoint>(POINT_KEY);
}

export function saveResumePoint(point: StudyResumePoint): void {
  memoryPoint = point;
  write(POINT_KEY, point);
}

/** The card was rated (or removed): nothing to resume until the next card saves its own point. */
export function clearResumePoint(cardId?: string): void {
  const p = loadResumePoint();
  if (cardId && p && p.card_id !== cardId) return;
  memoryPoint = null;
  write(POINT_KEY, null);
  if (!cardId || extras?.cardId === cardId) extras = null;
  dropPersistedTake(cardId);
}

export function resumeExtras(cardId: string): ResumeExtras | null {
  return extras?.cardId === cardId ? extras : null;
}

export function saveResumeExtras(next: ResumeExtras): void {
  extras = next;
}

/** Today's undo snapshot for [scope] (in memory only). */
export function loadUndoSnapshot<T>(scope: string): T | null {
  if (!undo || undo.scope !== scope || undo.day !== getLocalDateString()) return null;
  return undo.snapshot as T;
}

export function saveUndoSnapshot(scope: string, snapshot: unknown | null): void {
  undo = snapshot == null ? null : { day: getLocalDateString(), scope, snapshot };
}

/**
 * True when emptying the queue right now deserves the confetti (once a day, again after more
 * cards became due and were cleared) — and marks it, so the next call says false.
 */
export function claimCelebration(reviewsToday: number, queueEmpty: boolean): boolean {
  const day = getLocalDateString();
  const mark = read<CelebrationMark>(CELEBRATION_KEY);
  if (!shouldCelebrate(mark, day, reviewsToday, queueEmpty)) return false;
  write(CELEBRATION_KEY, celebrationMark(day, reviewsToday));
  return true;
}

const COACH_RETURN_KEY = 'coach-return-to';

/** Study → Sentence coach: where the coach's "← Back to your card" goes (this tab only). */
export function setCoachReturn(path: string | null): void {
  try {
    if (path) sessionStorage.setItem(COACH_RETURN_KEY, path);
    else sessionStorage.removeItem(COACH_RETURN_KEY);
  } catch {
    // no sessionStorage: the browser's own Back still works
  }
}

export function coachReturnPath(): string | null {
  try {
    const p = sessionStorage.getItem(COACH_RETURN_KEY);
    return p && p.startsWith('/study') ? p : null;
  } catch {
    return null;
  }
}

/** Test hook. */
export function _resetStudyResume(): void {
  memoryPoint = null;
  extras = null;
  undo = null;
  persistedTake = null;
}

/** Test hook: wait for the take writes in flight. */
export function _takeWritesSettled(): Promise<unknown> {
  return takeWrites;
}
