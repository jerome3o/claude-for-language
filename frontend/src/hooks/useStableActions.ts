import { useRef } from 'react';

type Fns = Record<string, (...args: never[]) => unknown>;

/**
 * An object of functions that never changes, each calling the newest version of itself. For handing a page's
 * handlers to memoised children (components/chat/MessageRow.tsx): the handlers close over the page's state,
 * so plain ones would be new — and draw every child again — on every render. Call them from events only.
 */
export function useStableActions<T extends { [K in keyof T]: (...args: never[]) => unknown }>(actions: T): T {
  const latest = useRef(actions);
  latest.current = actions;
  const stable = useRef<T | null>(null);
  if (!stable.current) {
    const out: Fns = {};
    for (const name of Object.keys(actions)) out[name] = (...args) => (latest.current as unknown as Fns)[name](...args);
    stable.current = out as unknown as T;
  }
  return stable.current;
}
