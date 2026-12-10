/**
 * The EN / 中文 switch on an asymmetric game's card (docs/VIDEO_CALLS.md "Scenario games → EN / 中文"):
 * per viewer, remembered on this device per side. The student (a) starts in EN — English ONLY, he makes the
 * Chinese himself; the tutor (b) starts in 中文 (hanzi with pinyin under). After the check the answer key
 * shows both whatever this says.
 *
 * One small store (every component using it sees a change at once — the tile's title bar too). Kept
 * standalone so a shared hook for every asymmetric game can replace it.
 */

import { useCallback, useSyncExternalStore } from 'react';
import type { ActivityRole } from '@shared/call-activities';

export type GameLang = 'en' | 'zh';

const KEY = 'call-game-lang:';

export const defaultGameLang = (role: ActivityRole): GameLang => (role === 'a' ? 'en' : 'zh');

const memory: Partial<Record<ActivityRole, GameLang>> = {};
const listeners = new Set<() => void>();

function read(role: ActivityRole): GameLang {
  const m = memory[role];
  if (m) return m;
  try {
    const v = localStorage.getItem(KEY + role);
    if (v === 'en' || v === 'zh') return v;
  } catch {
    /* storage blocked: the default */
  }
  return defaultGameLang(role);
}

export function setGameLang(role: ActivityRole, l: GameLang) {
  memory[role] = l;
  try {
    localStorage.setItem(KEY + role, l);
  } catch {
    /* not remembered across reloads — fine */
  }
  for (const f of listeners) f();
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};

/** [the language this side's card shows, set it (remembered on this device)]. */
export function useScenarioLang(role: ActivityRole): [GameLang, (l: GameLang) => void] {
  const lang = useSyncExternalStore(subscribe, () => read(role), () => defaultGameLang(role));
  const set = useCallback((l: GameLang) => setGameLang(role, l), [role]);
  return [lang, set];
}
