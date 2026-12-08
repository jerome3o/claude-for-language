/**
 * ↻ Reload the call (docs/VIDEO_CALLS.md "Reload"): leave cleanly, reload the page (the newest app version
 * loads — during a call the automatic update reload is held back), and JOIN AGAIN by itself — no pre-join
 * screen. The call's state (board, activity, checklist, structures) lives in the room, so nothing is lost.
 *
 * The page marks the rejoin in sessionStorage (this tab only, a minute at most) just before it reloads;
 * the call page takes the mark once on load and joins. A bad / missing storage only means the pre-join
 * screen shows as after any reload.
 */

const KEY_PREFIX = 'call-rejoin:';
/** A mark older than this is stale (the tab was closed and reopened much later): never auto-join on it. */
export const REJOIN_MAX_AGE_MS = 60_000;

export interface RejoinMark {
  at: number;
  record: boolean;
}

export function markRejoin(callId: string, record: boolean, now = Date.now()): void {
  try {
    sessionStorage.setItem(KEY_PREFIX + callId, JSON.stringify({ at: now, record } satisfies RejoinMark));
  } catch {
    /* no storage: the pre-join screen shows after the reload */
  }
}

/** The mark for this call, if fresh — removed either way (taken once). */
export function takeRejoin(callId: string, now = Date.now()): RejoinMark | null {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(KEY_PREFIX + callId);
    sessionStorage.removeItem(KEY_PREFIX + callId);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const m = JSON.parse(raw) as Partial<RejoinMark>;
    if (typeof m.at !== 'number' || now - m.at < 0 || now - m.at > REJOIN_MAX_AGE_MS) return null;
    return { at: m.at, record: m.record === true };
  } catch {
    return null;
  }
}

/** The call page's reload (leave → mark → reload); anything deep in the call (an activity tile) asks for it here. */
let handler: ((where: 'menu' | 'activity') => void) | null = null;

export function setCallReloadHandler(h: ((where: 'menu' | 'activity') => void) | null): void {
  handler = h;
}

export function requestCallReload(where: 'menu' | 'activity' = 'activity'): void {
  if (handler) handler(where);
  else window.location.reload();
}
