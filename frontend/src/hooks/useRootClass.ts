import { useLayoutEffect } from 'react';

const counts = new Map<string, number>();

/**
 * A class on <html> while a screen is there, for the few rules a screen needs outside itself (the page
 * doesn't scroll, the sync badge stays away). Instead of `body:has(.the-screen)`: with that, every change
 * anywhere inside a long chat made the browser look the whole tree through again.
 */
export function useRootClass(name: string, on = true): void {
  useLayoutEffect(() => {
    if (!on) return;
    counts.set(name, (counts.get(name) ?? 0) + 1);
    document.documentElement.classList.add(name);
    return () => {
      const left = (counts.get(name) ?? 1) - 1;
      counts.set(name, left);
      if (left === 0) document.documentElement.classList.remove(name);
    };
  }, [name, on]);
}
