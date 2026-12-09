/**
 * "Revision a day" (shared/study/revisionPool.ts; docs/STUDY_SESSION.md "Today's revision"), cached
 * on the device so Home fills today's box offline. The server copy is `users.revision_box_minutes`:
 * `/api/auth/me` and `/api/sync/changes` carry it, `PUT /api/profile/revision-box` changes it.
 * About 20 minutes by default; 0 = Off (a row per lesson's revision, as before).
 */
import { API_BASE, getAuthHeaders } from '../api/client';
import { isRevisionBoxChoice, revisionBoxMinutes, REVISION_BOX_DEFAULT_MINUTES } from '@shared/study/revisionPool';

const KEY = 'revisionBoxMinutes';
/** Fired on window when the cached setting changed (Settings / Home re-read it). */
export const REVISION_BOX_CHANGED = 'revision-box-changed';

export function readRevisionBoxMinutes(): number {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === null ? REVISION_BOX_DEFAULT_MINUTES : revisionBoxMinutes(Number(raw));
  } catch {
    return REVISION_BOX_DEFAULT_MINUTES;
  }
}

/** Store the server's value (a number, or a user / sync response carrying `revision_box_minutes`). */
export function writeRevisionBoxMinutes(src: number | { revision_box_minutes?: unknown } | null | undefined): void {
  const raw = typeof src === 'number' ? src : src && typeof src === 'object' ? src.revision_box_minutes : undefined;
  if (!isRevisionBoxChoice(raw)) return;
  let changed = false;
  try {
    changed = readRevisionBoxMinutes() !== raw;
    localStorage.setItem(KEY, String(raw));
  } catch { /* storage unavailable */ }
  if (!changed || typeof window === 'undefined') return;
  try { window.dispatchEvent(new CustomEvent(REVISION_BOX_CHANGED, { detail: raw })); } catch { /* no window events */ }
}

/** Settings: save the choice (on this device at once, then the server). */
export async function saveRevisionBoxMinutes(minutes: number): Promise<void> {
  writeRevisionBoxMinutes(minutes);
  const res = await fetch(`${API_BASE}/api/profile/revision-box`, {
    method: 'PUT',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision_box_minutes: minutes }),
  });
  if (!res.ok) throw new Error(`Couldn't save it to your account (${res.status})`);
  writeRevisionBoxMinutes((await res.json()) as { revision_box_minutes?: unknown });
}
