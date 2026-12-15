/**
 * "Revisions in the homework stack a day" (shared/homework/stack.ts; docs/HOMEWORK.md "Homework stack"),
 * cached on the device so the 📚 Homework stack fills its green revision cards offline. The server copy is
 * `users.stack_revisions_a_day`: `/api/auth/me` and `/api/sync/changes` carry it,
 * `PUT /api/profile/stack-revisions` changes it. 5 a day by default; 0 = Off (homework only).
 */
import { API_BASE, getAuthHeaders } from '../api/client';
import { isStackRevisionsChoice, stackRevisionsADay, STACK_REVISIONS_DEFAULT } from '@shared/homework/stack';

const KEY = 'stackRevisionsADay';
/** Fired on window when the cached setting changed (Settings / the stack re-read it). */
export const STACK_REVISIONS_CHANGED = 'stack-revisions-changed';

export function readStackRevisions(): number {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === null ? STACK_REVISIONS_DEFAULT : stackRevisionsADay(Number(raw));
  } catch {
    return STACK_REVISIONS_DEFAULT;
  }
}

/** Store the server's value (a number, or a user / sync response carrying `stack_revisions_a_day`). */
export function writeStackRevisions(src: number | { stack_revisions_a_day?: unknown } | null | undefined): void {
  const raw = typeof src === 'number' ? src : src && typeof src === 'object' ? src.stack_revisions_a_day : undefined;
  if (!isStackRevisionsChoice(raw)) return;
  let changed = false;
  try {
    changed = readStackRevisions() !== raw;
    localStorage.setItem(KEY, String(raw));
  } catch { /* storage unavailable */ }
  if (!changed || typeof window === 'undefined') return;
  try { window.dispatchEvent(new CustomEvent(STACK_REVISIONS_CHANGED, { detail: raw })); } catch { /* no window events */ }
}

/** Settings: save the choice (on this device at once, then the server). */
export async function saveStackRevisions(perDay: number): Promise<void> {
  writeStackRevisions(perDay);
  const res = await fetch(`${API_BASE}/api/profile/stack-revisions`, {
    method: 'PUT',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ stack_revisions_a_day: perDay }),
  });
  if (!res.ok) throw new Error(`Couldn't save it to your account (${res.status})`);
  writeStackRevisions((await res.json()) as { stack_revisions_a_day?: unknown });
}
