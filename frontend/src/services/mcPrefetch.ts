/**
 * Multiple-choice options made AHEAD of study (worker services/multiple-choice.ts), so a listen card
 * rarely waits for its options — or falls back to typing when the generation is slow.
 *
 * In every sync (at most every 15 minutes):
 * 1. notes asked for earlier that still have no options on the device: their options are read from the
 *    server (`GET /api/notes/:id`) and written into IndexedDB — study then has them offline;
 * 2. today's study queue (the budget's new cards, Up next, the ⚡ pocket, due cards): the typing cards whose
 *    notes have no options (`mcPrefetchNoteIds`, shared/cards/multipleChoice.ts — the Lab app's
 *    McPrefetch uses the same rule) → `POST /api/notes/multiple-choice/prefetch` (≤ 20).
 * A note asked for is not asked again for a day (localStorage), so a word the server can't do costs
 * nothing more. The card itself still reads the server's options before generating (StudyPage).
 */
import { db, getStudyQueue } from '../db/database';
import { getNote, prefetchMultipleChoice } from '../api/client';
import { readBonus } from '../utils/bonusNewCards';
import { isEffectivelyOffline } from './offlineMode';
import { mcPrefetchNoteIds, MC_PREFETCH_MAX } from '@shared/cards/multipleChoice';
import { parseMcOptions } from './multipleChoice';

const LAST_RUN_KEY = 'mc-prefetch-last-run';
const ASKED_KEY = 'mc-prefetch-asked-v1';
const EVERY_MS = 15 * 60 * 1000;
/** A note asked for is not asked again for this long. */
export const MC_ASK_AGAIN_MS = 24 * 60 * 60 * 1000;

function readAsked(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(ASKED_KEY) || '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writeAsked(asked: Record<string, number>): void {
  try {
    localStorage.setItem(ASKED_KEY, JSON.stringify(asked));
  } catch {
    // private mode: asked again next time — harmless
  }
}

/** Drop entries older than a day; the rest are the notes not to ask for again yet. */
export function liveAsked(asked: Record<string, number>, now: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, at] of Object.entries(asked)) if (typeof at === 'number' && now - at < MC_ASK_AGAIN_MS) out[id] = at;
  return out;
}

/** Asked-for notes are looked up on the server for this long (the job takes seconds; then the card asks itself). */
const PULL_FOR_MS = 2 * 60 * 60 * 1000;

/** Step 1: options the server made since we asked → IndexedDB. Returns how many notes got them. */
async function pullAskedOptions(asked: Record<string, number>, now: number): Promise<number> {
  const ids = Object.keys(asked).filter((id) => now - asked[id] < PULL_FOR_MS);
  if (ids.length === 0) return 0;
  const local = await db.notes.bulkGet(ids);
  const waiting = ids.filter((_id, i) => local[i] && !parseMcOptions(local[i]!.multiple_choice_options));
  let pulled = 0;
  for (const id of waiting.slice(0, MC_PREFETCH_MAX)) {
    try {
      const note = await getNote(id);
      if (parseMcOptions(note.multiple_choice_options)) {
        await db.notes.update(id, { multiple_choice_options: note.multiple_choice_options });
        pulled++;
      }
    } catch {
      // gone / offline: try again next sync
    }
  }
  return pulled;
}

export async function prefetchMcOptionsIfDue(now = Date.now()): Promise<{ pulled: number; queued: number } | null> {
  if ((typeof navigator !== 'undefined' && !navigator.onLine) || isEffectivelyOffline()) return null;
  let last = 0;
  try {
    last = Number(localStorage.getItem(LAST_RUN_KEY) || 0);
  } catch {
    // private mode
  }
  if (now - last < EVERY_MS) return null;
  try {
    localStorage.setItem(LAST_RUN_KEY, String(now));
  } catch {
    // ignore
  }

  const asked = liveAsked(readAsked(), now);
  const pulled = await pullAskedOptions(asked, now);

  const queue = await getStudyQueue(undefined, readBonus(undefined));
  const notes = await db.notes.bulkGet([...new Set(queue.dueCards.map((c) => c.note_id))]);
  const withOptions = new Set(notes.filter((n) => n && parseMcOptions(n.multiple_choice_options)).map((n) => n!.id));
  const noteIds = mcPrefetchNoteIds(
    queue.dueCards.map((c) => ({ noteId: c.note_id, cardType: c.card_type, isNew: c.queue === 0, hasOptions: withOptions.has(c.note_id) })),
    Object.keys(asked),
  );
  let queued = 0;
  if (noteIds.length > 0) {
    const res = await prefetchMultipleChoice(noteIds);
    queued = res.queued;
    for (const id of noteIds) asked[id] = now;
  }
  writeAsked(asked);
  return { pulled, queued };
}
