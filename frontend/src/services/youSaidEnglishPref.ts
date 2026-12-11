/**
 * "You said" in English — the EN chip's state, remembered per device (docs/STUDY_SESSION.md "You said in English"):
 * once he turns it on it stays on, on every box, until he turns it off. localStorage, every access guarded (a private
 * window, blocked storage: off, and the chip still works for the session). Lab: StudyPrefs `youSaidEnglishOn`.
 */
import { useSyncExternalStore } from 'react';
import { YOU_SAID_EN_PREF_KEY } from '@shared/study/youSaidEnglish';

let value: boolean | null = null;
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(YOU_SAID_EN_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export function youSaidEnglishOn(): boolean {
  if (value === null) value = read();
  return value;
}

export function setYouSaidEnglishOn(on: boolean): void {
  value = on;
  try {
    localStorage.setItem(YOU_SAID_EN_PREF_KEY, on ? '1' : '0');
  } catch {
    // Kept for this session only.
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** The EN line shown on every "You said" sentence (a change on one box shows on all). */
export function useYouSaidEnglishOn(): boolean {
  return useSyncExternalStore(subscribe, youSaidEnglishOn, () => false);
}

/** Tests only: read localStorage again. */
export function resetYouSaidEnglishPref(): void {
  value = null;
  listeners.forEach((l) => l());
}
