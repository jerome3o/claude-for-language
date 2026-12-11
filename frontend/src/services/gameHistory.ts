/**
 * 🕘 A history per game, on the device (docs/VIDEO_CALLS.md "🕘 Game history"; shared/call-activities/gameHistory.ts).
 *
 * - The last history read (GET /api/me/game-history) is kept in this small IndexedDB, so the games menu's history, its
 *   "to go over" counts and his bests show on the train.
 * - "✓ Got it" (and undo) is written here first — the cached history changes at once — then posted when online and by
 *   every sync (`flushGameFeedbackMarks`). The server is idempotent (it sets / clears a mark). A refused mark (the item was
 *   deleted with its call) is dropped; a network or server error keeps it for the next try.
 * - A different account signing in clears it (`clearGameHistoryData`, AuthContext); unsent marks count as unsent work.
 */
import Dexie, { type Table } from 'dexie';
import { withResolved, type GameHistory } from '@shared/call-activities';
import { getMyGameHistory, resolveGameFeedbackItem } from '../api/calls';

interface CachedHistory {
  key: string;
  data: GameHistory;
  at: number;
}

export interface GameFeedbackMark {
  /** The item id. */
  id: string;
  resolved: boolean;
  at: number;
}

class GameHistoryDb extends Dexie {
  cache!: Table<CachedHistory, string>;
  marks!: Table<GameFeedbackMark, string>;
  constructor() {
    super('game-history');
    this.version(1).stores({ cache: 'key', marks: 'id' });
  }
}

let dbInstance: GameHistoryDb | null = null;
function hdb(): GameHistoryDb {
  if (!dbInstance) dbInstance = new GameHistoryDb();
  return dbInstance;
}

const KEY = 'mine';

async function marksById(): Promise<Record<string, boolean>> {
  const out: Record<string, boolean> = {};
  for (const m of await hdb().marks.toArray()) out[m.id] = m.resolved;
  return out;
}

function applyMarks(h: GameHistory, marks: Record<string, boolean>): GameHistory {
  return Object.keys(marks).length ? { ...h, feedback: withResolved(h.feedback, marks) } : h;
}

/** The history as last fetched, with this device's unsent marks on top (null: never fetched here). Never throws. */
export async function cachedGameHistory(): Promise<GameHistory | null> {
  try {
    const row = await hdb().cache.get(KEY);
    if (!row) return null;
    return applyMarks(row.data, await marksById());
  } catch {
    return null;
  }
}

/** Fetch it (sending unsent marks first), keep it, return it with any marks still unsent on top. Throws when offline. */
export async function refreshGameHistory(fetchIt = getMyGameHistory): Promise<GameHistory> {
  await flushGameFeedbackMarks().catch(() => undefined);
  const data = await fetchIt();
  try {
    await hdb().cache.put({ key: KEY, data, at: Date.now() });
    return applyMarks(data, await marksById());
  } catch {
    return data;
  }
}

let flushing: Promise<{ sent: number; failed: number }> | null = null;

/** Posts every unsent mark (oldest first). Never throws. */
export function flushGameFeedbackMarks(post = resolveGameFeedbackItem): Promise<{ sent: number; failed: number }> {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    let failed = 0;
    let marks: GameFeedbackMark[] = [];
    try {
      marks = (await hdb().marks.toArray()).sort((a, b) => a.at - b.at);
    } catch {
      return { sent, failed };
    }
    for (const m of marks) {
      try {
        await post(m.id, m.resolved);
        sent++;
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status === undefined || status >= 500 || status === 408 || status === 429) return { sent, failed };
        failed++;
      }
      // Only drop it if it wasn't changed again meanwhile.
      await hdb().transaction('rw', hdb().marks, async () => {
        const now = await hdb().marks.get(m.id);
        if (now && now.at === m.at) await hdb().marks.delete(m.id);
      });
    }
    return { sent, failed };
  })()
    .catch(() => ({ sent: 0, failed: 0 }))
    .finally(() => {
      flushing = null;
    });
  return flushing;
}

/**
 * "✓ Got it" / undo: kept on the device at once (the cached history changes too), posted when online. Returns the history
 * with the mark (null when nothing is cached). Never throws.
 */
let lastAt = 0;

export async function markGameFeedback(id: string, resolved: boolean, online = typeof navigator === 'undefined' || navigator.onLine): Promise<GameHistory | null> {
  // Strictly increasing, so marks made in the same millisecond still go up in the order they were made.
  const at = (lastAt = Math.max(Date.now(), lastAt + 1));
  try {
    await hdb().marks.put({ id, resolved, at });
  } catch (err) {
    console.error('[game-history] could not save the mark', err);
  }
  if (online) void flushGameFeedbackMarks();
  return cachedGameHistory();
}

/** Marks not sent yet (Sign out / switch account asks first when there are some). */
export async function pendingGameFeedbackMarks(): Promise<number> {
  try {
    return await hdb().marks.count();
  } catch {
    return 0;
  }
}

/** A different account signed in on this browser: forget the previous one's history and marks. */
export async function clearGameHistoryData(): Promise<void> {
  await hdb().cache.clear();
  await hdb().marks.clear();
}
