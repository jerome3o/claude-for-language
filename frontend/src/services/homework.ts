/**
 * Homework on the student's device (docs/HOMEWORK.md).
 *
 * Offline-first like reviews: the assignments are mirrored into IndexedDB by
 * the sync (`syncHomework`), the one-off pass writes events locally
 * (`recordPassEvent`) and uploads them right away when online, otherwise on
 * the next sync. Progress is always computed from events with the shared
 * `passProgress`, so a pass finished offline shows as done at once.
 */

import {
  lastPassAnswer,
  livePassEvents,
  liveSkip,
  passItemIds,
  passProgress,
  oneOffOnlyTargets,
  homeworkPassTargets,
  sortHomeworkItems,
  titleParts,
  toHomeworkItems as toItems,
  KIND_ICON,
  type HomeworkAssignment,
  type HomeworkEvent,
  type HomeworkItemView,
  type HomeworkResult,
} from '@shared/homework';
import { studyToday } from './studyDay';
import { db, type LocalHomeworkAssignment, type LocalHomeworkEvent } from '../db/database';
import { API_BASE, getAuthHeaders } from '../api/client';
import { isEffectivelyOffline } from './offlineMode';

// ============ Sync ============

async function uploadEvents(): Promise<number> {
  const pending = await db.homeworkEvents.where('_synced').equals(0).toArray();
  if (pending.length === 0) return 0;
  const response = await fetch(`${API_BASE}/api/me/homework/events`, {
    method: 'POST',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      events: pending.map(({ id, assignment_id, item_id, result, created_at, note, undoes }) => ({ id, assignment_id, item_id, result, created_at, note: note ?? null, undoes: undoes ?? null })),
    }),
  });
  if (!response.ok) throw new Error(`Failed to upload homework progress: ${response.status}`);
  const data = (await response.json()) as { assignments?: HomeworkAssignment[] };
  await db.transaction('rw', [db.homeworkEvents, db.homeworkAssignments], async () => {
    await db.homeworkEvents.bulkPut(pending.map((e) => ({ ...e, _synced: 1 })));
    for (const a of data.assignments ?? []) await db.homeworkAssignments.put({ ...a, _synced_at: Date.now() });
  });
  return pending.length;
}

/** Push local pass events, then mirror the server's assignments (and other devices' events). */
export async function syncHomework(): Promise<{ uploaded: number; assignments: number }> {
  const uploaded = await uploadEvents();
  const response = await fetch(`${API_BASE}/api/me/homework`, { headers: getAuthHeaders() });
  if (!response.ok) throw new Error(`Failed to fetch homework: ${response.status}`);
  const data = (await response.json()) as { assignments: HomeworkAssignment[]; events: HomeworkEvent[] };
  const now = Date.now();
  await db.transaction('rw', [db.homeworkAssignments, db.homeworkEvents], async () => {
    const serverIds = new Set(data.assignments.map((a) => a.id));
    const local = await db.homeworkAssignments.toArray();
    const gone = local.filter((a) => !serverIds.has(a.id)).map((a) => a.id);
    if (gone.length) await db.homeworkAssignments.bulkDelete(gone);
    await db.homeworkAssignments.bulkPut(data.assignments.map((a) => ({ ...a, _synced_at: now })));
    for (const e of data.events) {
      if (!(await db.homeworkEvents.get(e.id))) await db.homeworkEvents.put({ ...e, _synced: 1 });
    }
  });
  return { uploaded, assignments: data.assignments.length };
}

/** Record one pass event locally; upload straight away when online (the sync retries otherwise). */
export async function recordPassEvent(assignmentId: string, itemId: string, result: HomeworkResult, note?: string | null): Promise<LocalHomeworkEvent> {
  const event: LocalHomeworkEvent = {
    id: crypto.randomUUID(),
    assignment_id: assignmentId,
    item_id: itemId,
    result,
    created_at: new Date().toISOString(),
    // A note back to the tutor (link homework, docs/HOMEWORK.md §8).
    note: note ?? null,
    _synced: 0,
  };
  await db.homeworkEvents.put(event);
  if (!isEffectivelyOffline()) {
    uploadEvents().catch((err) => console.warn('[homework] upload deferred to the next sync', err));
  }
  return event;
}

/**
 * ↺ in the pass (docs/HOMEWORK.md §3b): take back the most recent live Got it / Not yet of the
 * assignment (`lastPassAnswer`) with an `undo` event — never by deleting the answer, which may
 * already be on the server or another device. Repeated calls walk further back. The word comes
 * back as it was before the answer; a pass that the undone Got it finished is open again here at
 * once (the server recomputes the same when the undo uploads). Returns the answer taken back.
 */
export async function recordPassUndo(assignmentId: string): Promise<LocalHomeworkEvent | null> {
  const events = await db.homeworkEvents.where('assignment_id').equals(assignmentId).toArray();
  const target = lastPassAnswer(events);
  if (!target) return null;
  const undo: LocalHomeworkEvent = {
    id: crypto.randomUUID(),
    assignment_id: assignmentId,
    item_id: target.item_id,
    result: 'undo',
    created_at: new Date().toISOString(),
    note: null,
    undoes: target.id,
    _synced: 0,
  };
  await db.transaction('rw', [db.homeworkEvents, db.homeworkAssignments], async () => {
    await db.homeworkEvents.put(undo);
    const a = await db.homeworkAssignments.get(assignmentId);
    if (a && a.status === 'done' && !passProgress(passItemIds(a), [...events, undo]).complete) {
      await db.homeworkAssignments.update(assignmentId, { status: 'active', completed_at: null });
    }
  });
  if (!isEffectivelyOffline()) {
    uploadEvents().catch((err) => console.warn('[homework] upload deferred to the next sync', err));
  }
  return target;
}

/**
 * "Skip this homework" (docs/HOMEWORK.md §3d): a `skip` event on the assignment — out of To do at
 * once, "Skipped by <student>" for the tutor when it uploads. Returns the event (its id is what
 * Undo takes back). Never deletes anything.
 */
export async function recordSkip(assignmentId: string): Promise<LocalHomeworkEvent> {
  const a = await db.homeworkAssignments.get(assignmentId);
  return recordPassEvent(assignmentId, a?.target_id ?? assignmentId, 'skip');
}

/** Undo for a skip (or any event): an `undo` event naming it. */
export async function recordUndoOf(assignmentId: string, eventId: string): Promise<void> {
  const target = await db.homeworkEvents.get(eventId);
  const undo: LocalHomeworkEvent = {
    id: crypto.randomUUID(),
    assignment_id: assignmentId,
    item_id: target?.item_id ?? assignmentId,
    result: 'undo',
    created_at: new Date().toISOString(),
    note: null,
    undoes: eventId,
    _synced: 0,
  };
  await db.transaction('rw', [db.homeworkEvents, db.homeworkAssignments], async () => {
    await db.homeworkEvents.put(undo);
    // The server's copy said "skipped": the device's own events decide now (isSkipped).
    await db.homeworkAssignments.update(assignmentId, { skipped_at: null });
  });
  if (!isEffectivelyOffline()) {
    uploadEvents().catch((err) => console.warn('[homework] upload deferred to the next sync', err));
  }
}

/**
 * "📌 Add to my homework" (docs/HOMEWORK.md "Self-set homework"): one of his OWN lessons / readers /
 * decks on his homework, due `dueDate` (his today by default) — POST /api/me/homework, then the
 * new rows straight into IndexedDB so Home's card shows it at once. Needs a connection (the server
 * writes the row); a second add of the same thing is a no-op (`already`).
 */
export async function addSelfHomework(
  kind: 'lesson' | 'reader' | 'deck',
  targetId: string,
  dueDate: string,
): Promise<{ added: HomeworkAssignment[]; already: boolean }> {
  if (isEffectivelyOffline()) throw new Error('Adding to your homework needs a connection');
  const response = await fetch(`${API_BASE}/api/me/homework`, {
    method: 'POST',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: [{ kind, target_id: targetId, mode: 'one_off', due_date: dueDate }], today: studyToday() }),
  });
  const data = (await response.json().catch(() => ({}))) as { assignments?: HomeworkAssignment[]; skipped?: unknown[]; error?: string };
  if (!response.ok) throw new Error(data.error || `Couldn't add it to your homework (${response.status})`);
  const added = data.assignments ?? [];
  if (added.length) {
    const now = Date.now();
    await db.homeworkAssignments.bulkPut(added.map((a) => ({ ...a, _synced_at: now })));
  }
  return { added, already: added.length === 0 && (data.skipped?.length ?? 0) > 0 };
}

/** Bring a skipped homework back: undo its live skip (false when this device has no skip event to undo). */
export async function undoSkip(assignmentId: string): Promise<boolean> {
  const events = await db.homeworkEvents.where('assignment_id').equals(assignmentId).toArray();
  const skip = liveSkip(events);
  if (!skip) return false;
  await recordUndoOf(assignmentId, skip.id);
  return true;
}

/**
 * A lesson or reader was finished (in the pass or in the study session): mark
 * every open one-off assignment on it done. Never throws — study must not fail
 * because of homework bookkeeping.
 */
export async function recordTargetDone(kind: 'lesson' | 'reader' | 'audio_lesson', targetId: string, note?: string | null): Promise<number> {
  let recorded = 0;
  try {
    const list = await db.homeworkAssignments.where('target_id').equals(targetId).toArray();
    for (const a of list) {
      if (a.kind !== kind || a.status !== 'active' || a.mode === 'fsrs') continue;
      const events = await db.homeworkEvents.where('assignment_id').equals(a.id).toArray();
      if (livePassEvents(events).some((e) => e.result === 'done')) continue;
      // Voice-only homework: the done event carries the say turns' result for the tutor (docs/HOMEWORK.md §13).
      await recordPassEvent(a.id, targetId, 'done', note ?? null);
      recorded++;
    }
  } catch (err) {
    console.warn('[homework] could not record completion', err);
  }
  return recorded;
}

/**
 * Lessons / readers assigned one-off only: they stay out of the study
 * session's lesson mix and the daily-reader pick (the pass is where they are
 * done). Any status — a finished or cancelled one-off never joins FSRS.
 */
export async function oneOffOnlyTargetIds(): Promise<Set<string>> {
  try {
    return oneOffOnlyTargets(await db.homeworkAssignments.toArray());
  } catch {
    return new Set();
  }
}

/**
 * Lessons / readers with a homework pass (one_off or both, not cancelled): they come on top of
 * the day's new-lesson place — never take it, never use it up.
 */
export async function homeworkPassTargetIds(): Promise<Set<string>> {
  try {
    return homeworkPassTargets(await db.homeworkAssignments.toArray());
  } catch {
    return new Set();
  }
}

// ============ What the screens show ============

export type HomeworkItem = HomeworkItemView<LocalHomeworkAssignment>;

export function toHomeworkItems(assignments: LocalHomeworkAssignment[], events: LocalHomeworkEvent[], today: string = studyToday()): HomeworkItem[] {
  return toItems(assignments, events, today);
}

export { sortHomeworkItems, titleParts, KIND_ICON };

export async function loadHomeworkItems(): Promise<HomeworkItem[]> {
  const [assignments, events] = await Promise.all([db.homeworkAssignments.toArray(), db.homeworkEvents.toArray()]);
  return toHomeworkItems(assignments, events);
}
