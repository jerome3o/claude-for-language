/**
 * 🎯 "Mini goal" on this device (shared/study/miniGoal.ts; docs/STUDY_SESSION.md "Mini goals").
 *
 * - The setting (every 10 / 20 / 30 cards, 0 = Off; 20 by default) is cached here so the session counts offline. The
 *   server copy is `users.mini_goal`: `/api/auth/me` and `/api/sync/changes` carry it, `PUT /api/profile/mini-goal`
 *   changes it.
 * - The last milestone celebrated (a {day, reached} mark) lives here too, so a milestone is celebrated once a study
 *   day (Undo + the same rating never celebrates it twice).
 */
import { useEffect, useState } from 'react';
import { API_BASE, getAuthHeaders } from '../api/client';
import { isMiniGoalChoice, miniGoalChunk, miniGoalReached, MINI_GOAL_DEFAULT, type MiniGoalMark } from '@shared/study/miniGoal';
import { studyToday } from './studyDay';

const KEY = 'miniGoal';
const MARK_KEY = 'miniGoalMark';
/** Fired on window when the cached setting changed (Settings, a sync). */
export const MINI_GOAL_CHANGED = 'mini-goal-changed';

export function readMiniGoal(): number {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === null ? MINI_GOAL_DEFAULT : miniGoalChunk(Number(raw));
  } catch {
    return MINI_GOAL_DEFAULT;
  }
}

/** Store the server's value (a number, or a user / sync response carrying `mini_goal`). */
export function writeMiniGoal(src: number | { mini_goal?: unknown } | null | undefined): void {
  const raw = typeof src === 'number' ? src : src && typeof src === 'object' ? src.mini_goal : undefined;
  if (!isMiniGoalChoice(raw)) return;
  let changed = false;
  try {
    changed = readMiniGoal() !== raw;
    localStorage.setItem(KEY, String(raw));
  } catch { /* storage unavailable */ }
  if (!changed || typeof window === 'undefined') return;
  try { window.dispatchEvent(new CustomEvent(MINI_GOAL_CHANGED, { detail: raw })); } catch { /* no window events */ }
}

/** Settings: save the choice (on this device at once, then the server). */
export async function saveMiniGoal(chunk: number): Promise<void> {
  writeMiniGoal(chunk);
  const res = await fetch(`${API_BASE}/api/profile/mini-goal`, {
    method: 'PUT',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ mini_goal: chunk }),
  });
  if (!res.ok) throw new Error(`Couldn't save it to your account (${res.status})`);
  writeMiniGoal((await res.json()) as { mini_goal?: unknown });
}

/** The setting, live (Settings / a sync change it). */
export function useMiniGoal(): number {
  const [chunk, setChunk] = useState(readMiniGoal);
  useEffect(() => {
    const sync = () => setChunk(readMiniGoal());
    window.addEventListener(MINI_GOAL_CHANGED, sync);
    return () => window.removeEventListener(MINI_GOAL_CHANGED, sync);
  }, []);
  return chunk;
}

function readMark(): MiniGoalMark | null {
  try {
    const raw = localStorage.getItem(MARK_KEY);
    const v = raw ? (JSON.parse(raw) as MiniGoalMark) : null;
    return v && typeof v.day === 'string' && typeof v.reached === 'number' ? v : null;
  } catch {
    return null;
  }
}

/**
 * A rating took today's count from [before] to [after]: the milestone it reached (marked, so it is never celebrated
 * again today), or null.
 */
export function claimMiniGoal(before: number, after: number, chunk: number, now: number = Date.now()): number | null {
  const day = studyToday(now);
  const reached = miniGoalReached(before, after, chunk, readMark(), day);
  if (reached == null) return null;
  try {
    localStorage.setItem(MARK_KEY, JSON.stringify({ day, reached } satisfies MiniGoalMark));
  } catch { /* storage unavailable: it may celebrate again after a reload, nothing worse */ }
  return reached;
}
