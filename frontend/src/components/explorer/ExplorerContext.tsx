import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { explorerReducer, type ExplorerItem } from '@shared/explorer';
import { track } from '../../services/analytics';
import { useBackLevels } from '../../hooks/useBackLevels';
import { activeDrill, LanguageExplorer, type DrillRun } from './LanguageExplorer';

/** Where the explorer was opened from (analytics `explorer.open` source). */
export type ExplorerSource = 'study' | 'homework' | 'reader' | 'chat' | 'ask_claude' | 'claude_chat' | 'claude_card' | 'breakdown' | 'coach' | 'lesson' | 'card_hub' | 'idioms' | 'audio_lesson' | 'meme_review' | 'word_tag' | 'clips' | 'phone' | 'read_aloud' | 'sentence_round' | 'add' | 'watch' | 'card_search' | 'geography' | 'other';

/**
 * A card made a moment ago somewhere else (Claude's "✓ Added 2 cards" · 机会 ›): the note may only
 * be on the server until the next sync lands, so the view of that word shows it as added — ⚡ Study
 * it today / Open card — instead of "+ Add as card" (a duplicate).
 */
export interface JustAddedNote {
  noteId: string;
  hanzi: string;
  deckId: string;
  deckName: string;
}

export interface ExplorerOpenOptions {
  source: ExplorerSource;
  /** Cards just made by whoever opened it (any view of their words shows them as added). */
  justAdded?: readonly JustAddedNote[];
  /** The card on screen: its word(s) are highlighted first in "Words with 字". */
  cardHanzi?: string | null;
  /** "✍️ Write it" on a Character view (the study card opens its own writing pad). */
  onWrite?: (char: string) => void;
  /**
   * Called once when this explorer closes (✕, the scrim, Escape, back on its first view) — e.g.
   * a word tag's sheet comes back after a word tapped in it. Not called when another `open`
   * replaces it.
   */
  onClosed?: () => void;
}

export interface ExplorerApi {
  /** A fresh stack with this view (a tap outside the explorer). */
  open: (item: ExplorerItem, opts: ExplorerOpenOptions) => void;
  /** Another view on the stack (a tap inside a view). */
  push: (item: ExplorerItem) => void;
  /** True inside the explorer's own views: taps push instead of opening. */
  inside: boolean;
  /** Where the showing explorer was opened from (its "+ Add as card" picks the source deck by it). */
  source?: ExplorerSource;
  /** Cards the opener just made (ExplorerOpenOptions.justAdded). */
  justAdded?: readonly JustAddedNote[];
}

const NOOP: ExplorerApi = { open: () => {}, push: () => {}, inside: false };
const ExplorerCtx = createContext<ExplorerApi | null>(null);

/** The explorer of this part of the tree (a no-op outside the provider, e.g. in unit tests). */
export function useExplorer(): ExplorerApi {
  return useContext(ExplorerCtx) ?? NOOP;
}

/** Inside a view: the same API with `inside` set, so ExplorableText pushes. */
export function ExplorerInside({ api, children }: { api: ExplorerApi; children: ReactNode }) {
  const value = useMemo(() => ({ ...api, inside: true }), [api]);
  return <ExplorerCtx.Provider value={value}>{children}</ExplorerCtx.Provider>;
}

/**
 * The language explorer (docs/LANGUAGE_EXPLORER.md): one bottom sheet holding a stack of
 * Character / Word views (shared/explorer/stack.ts), mounted once for the whole app.
 */
export function ExplorerProvider({ children }: { children: ReactNode }) {
  const [stack, dispatch] = useReducer(explorerReducer, []);
  const opts = useRef<ExplorerOpenOptions>({ source: 'other' });
  const [openSource, setOpenSource] = useState<ExplorerSource>('other');
  const [justAdded, setJustAdded] = useState<readonly JustAddedNote[] | undefined>(undefined);
  const stackRef = useRef(stack);
  stackRef.current = stack;

  const open = useCallback((item: ExplorerItem, o: ExplorerOpenOptions) => {
    // A fresh stack replacing the one showing drops that one's onClosed (it never comes back).
    opts.current = o;
    setOpenSource(o.source);
    setJustAdded(o.justAdded && o.justAdded.length ? o.justAdded : undefined);
    track('explorer.open', { source: o.source, kind: item.kind });
    dispatch({ type: 'open', item });
  }, []);

  const push = useCallback((item: ExplorerItem) => {
    const cur = stackRef.current;
    const top = cur[cur.length - 1];
    track('explorer.push', { kind: item.kind, from: top?.kind ?? 'none', depth: cur.length + 1 });
    dispatch({ type: 'push', item });
  }, []);

  const api = useMemo<ExplorerApi>(() => ({ open, push, inside: false, source: openSource, justAdded }), [open, push, openSource, justAdded]);

  // The stack emptied (closed): tell whoever opened it, once.
  const wasOpen = useRef(false);
  useEffect(() => {
    const isOpen = stack.length > 0;
    if (wasOpen.current && !isOpen) {
      const done = opts.current.onClosed;
      opts.current = { ...opts.current, onClosed: undefined };
      done?.();
    }
    wasOpen.current = isOpen;
  }, [stack.length]);

  // A quick drill over the top view; moving in the stack ends it.
  const [drill, setDrill] = useState<DrillRun | null>(null);
  const drilling = activeDrill(drill, stack);
  useEffect(() => {
    setDrill(null);
  }, [stack]);

  // Back (Android gesture / browser) pops ONE level: the drill first, then a view; on the first
  // view it closes. One history entry per level, cleaned up when ✕ / ← / a crumb closes them.
  const levels = stack.length + (drilling ? 1 : 0);
  useBackLevels(levels, (level) => {
    const views = stack.length;
    if (level <= 0) dispatch({ type: 'close' });
    else if (level < views) dispatch({ type: 'popTo', index: level - 1 });
    else setDrill(null);
  });

  useEffect(() => {
    if (stack.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dispatch({ type: 'close' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stack.length]);

  return (
    <ExplorerCtx.Provider value={api}>
      {children}
      {stack.length > 0 && (
        <LanguageExplorer
          stack={stack}
          api={api}
          options={opts.current}
          drill={drilling}
          setDrill={setDrill}
          onBack={() => dispatch({ type: 'pop' })}
          onCrumb={(index) => dispatch({ type: 'popTo', index })}
          onClose={() => dispatch({ type: 'close' })}
        />
      )}
    </ExplorerCtx.Provider>
  );
}
