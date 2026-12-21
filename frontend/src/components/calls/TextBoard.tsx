/**
 * The call's text board: one document both people type into at once, like a
 * shared doc. My edits go out as CRDT ops (services/calls/textBoard.ts); the
 * other person's caret and selection show in their colour with their name.
 *
 * How it's drawn: a normal <textarea> (so every keyboard, IME, spell checker
 * and paste works) over a "mirror" with exactly the same text layout, whose
 * text is invisible and which paints the other person's selection and caret.
 * During a pinyin composition nothing of it is sent and the textarea is not
 * rewritten (compositionstart → compositionend), so the IME window is never
 * disturbed; the other person's edits go into the document meanwhile and show
 * when it ends — or after COMPOSE_IDLE_MS without an update, or on blur
 * (Gboard keeps a composing span on the last word until you type a space).
 *
 * The other person's caret is a thin line in their colour with a small dot on
 * top — nothing over the text. Hovering near the dot lights their name (and
 * what they are composing) up in the strip under the board.
 *
 * Select Chinese text to see its pinyin (on the device) and, online, a
 * word-by-word meaning.
 *
 * Tab-complete (useBoardGloss): pause after typing Chinese and a grey
 * " - pīnyīn - meaning" appears after the caret — Tab accepts, typing on or
 * Esc dismisses; on a touch screen a "⇥ pīnyīn - meaning" chip under the caret
 * accepts on tap. After English it is " - 中文 - pīnyīn" the same way. Only the
 * typist sees it; accepted text is ordinary board text.
 *
 * 🖼 Pictures and link cards (BoardItems.tsx, shared/calls/boardItems.ts): paste a picture (Ctrl/Cmd+V, a
 * long-press Paste), drop one, or pick one with 🖼 — it is made small on the device, uploaded and placed
 * under the text for both. A link typed or pasted on a line of its own (or the only link in a sentence)
 * gets a preview card the room fetches once; ✕ dismisses it for both. With the caret in a link, the strip
 * under the board offers "Open".
 */

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  charToCodeUnitIndex,
  codeUnitToCharIndex,
  CARD_GAP_LINES,
  MAX_PAGE_LINKS,
  cardGapAt,
  cardGapToClose,
  freshUnfurlLinks,
  glossChipLabel,
  safeCardUrl,
  itemsBottom,
  linkAt,
  linksIn,
  placedImageSize,
  type BoardImageItem,
  type CharId,
} from '@shared/calls';
import { BoardItemsBack, BoardItemsFront } from './BoardItems';
import { imageFiles, prepareBoardImage, sendBoardImage, uploadProblem, type PreparedImage } from '../../services/calls/boardImages';
import { COMPOSE_IDLE_MS, type RemoteCaret, type TextBoardSession } from '../../services/calls/textBoard';
import { boardGlossEnabled, fetchBoardGloss, localBoardGloss, setBoardGlossEnabled } from '../../services/calls/boardGloss';
import { preloadSegmenter } from '../../services/chineseSegmenter';
import { explainSentenceText } from '../../api/client';
import type { SentenceBriefExplanation } from '../../types';
import { useBoardGloss, type GlossFetcher, type GlossSuggestion, type LocalGlossFetcher } from './useBoardGloss';
import { BoardPageStrip } from './BoardPageStrip';
import { track } from '../../services/analytics';

interface Decoration {
  caret: RemoteCaret;
  start: number;
  end: number;
  head: number;
}

const HAN = /[㐀-鿿豈-﫿]/;

function hexToRgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** The mirror's content: the text in segments, other people's selections tinted, their carets as flags. */
function MirrorContent({ text, decorations, hovered, anchors = [] }: { text: string; decorations: Decoration[]; hovered: string | null; anchors?: { id: string; index: number }[] }) {
  const chars = Array.from(text);
  const points = new Set<number>([0, chars.length]);
  for (const d of decorations) {
    points.add(d.start);
    points.add(d.end);
    points.add(d.head);
  }
  for (const a of anchors) points.add(Math.min(Math.max(0, a.index), chars.length));
  const cuts = [...points].filter((p) => p >= 0 && p <= chars.length).sort((a, b) => a - b);
  const out: JSX.Element[] = [];
  for (let k = 0; k < cuts.length; k++) {
    const at = cuts[k];
    for (const d of decorations) {
      if (d.head === at) {
        out.push(
          <span
            key={`c-${d.caret.clientId}-${at}`}
            className={`tb-caret${d.caret.compose ? ' is-composing' : ''}${hovered === d.caret.clientId ? ' is-hover' : ''}`}
            style={{ borderColor: d.caret.color }}
            data-testid="remote-caret"
            data-client={d.caret.clientId}
          >
            <span className="tb-caret-dot" style={{ background: d.caret.color }} />
          </span>,
        );
      }
    }
    // 🖼 Where a picture / card hangs from (an empty span: measured, never seen; no line break opportunity).
    for (const a of anchors) {
      if (Math.min(Math.max(0, a.index), chars.length) === at) out.push(<span key={`a-${a.id}`} className="tb-anchor" data-anchor={a.id} />);
    }
    if (k === cuts.length - 1) break;
    const seg = chars.slice(at, cuts[k + 1]).join('');
    const cover = decorations.find((d) => d.start <= at && cuts[k + 1] <= d.end && d.start !== d.end);
    out.push(
      cover ? (
        <span key={`s-${at}`} className="tb-sel" style={{ background: hexToRgba(cover.caret.color, 0.22) }}>{seg}</span>
      ) : (
        <Fragment key={`s-${at}`}>{seg}</Fragment>
      ),
    );
  }
  out.push(<Fragment key="end">{'​'}</Fragment>);
  return <>{out}</>;
}

function SelectionHelper({ text, guest = false }: { text: string; guest?: boolean }) {
  const [py, setPy] = useState<string | null>(null);
  const [explained, setExplained] = useState<SentenceBriefExplanation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setExplained(null);
    setError(null);
    void import('../../utils/autoPinyin').then(({ autoPinyin }) => {
      if (alive) setPy(autoPinyin(text, { nonZh: 'consecutive' }));
    });
    return () => {
      alive = false;
    };
  }, [text]);
  return (
    <div className="tb-helper" data-testid="text-board-helper">
      <span className="tb-helper-hanzi" lang="zh">{text}</span>
      {py && <span className="tb-helper-pinyin">{py}</span>}
      {guest ? null : explained ? (
        <span className="tb-helper-gloss">{explained.words.map((w) => `${w.hanzi} ${w.gloss}`).join(' · ')}</span>
      ) : (
        <button
          type="button"
          className="tb-helper-btn"
          disabled={busy || !navigator.onLine}
          onMouseDown={(e) => e.preventDefault()}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              setExplained(await explainSentenceText({ hanzi: text }));
            } catch {
              setError('Couldn’t look it up');
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? '…' : 'Meaning'}
        </button>
      )}
      {error && <span className="tb-helper-error">{error}</span>}
    </div>
  );
}

/**
 * The ghost: a third layer over the textarea with the same layout — the text up
 * to the caret (invisible) and then the suggestion in grey on white, so it
 * reads cleanly even when it wraps over a line below. The text AFTER the caret
 * follows, invisible too: without it the layer was shorter than the textarea, so
 * on a long board scrolled down it could not scroll as far as the textarea and
 * the ghost sat lines below the caret ("down the bottom somewhere", Jerome,
 * 5 Oct 2026). The layer follows the textarea's scroll (`syncGhostScroll`).
 */
export function GhostLayer({
  before,
  after,
  suggestion,
  showKey,
  layerRef,
  ghostRef,
}: {
  before: string;
  after: string;
  suggestion: GlossSuggestion;
  showKey: boolean;
  layerRef: RefObject<HTMLDivElement>;
  ghostRef: RefObject<HTMLSpanElement>;
}) {
  return (
    <div className="tb-mirror tb-ghost-layer" ref={layerRef} aria-hidden="true" lang="zh">
      {before}
      <span className="tb-ghost" ref={ghostRef} data-testid="text-board-ghost" data-source={suggestion.source}>
        {suggestion.text}
        {showKey && <kbd className="tb-ghost-key">Tab</kbd>}
      </span>
      <span className="tb-ghost-after">{after}</span>
    </div>
  );
}

/** A link typed this burst gets its card asked for after this pause. */
const UNFURL_AFTER_MS = 900;
/** A link pasted counts as finished for this long (it may sit at the very end of the text). */
const PASTED_LINK_MS = 15_000;

const newItemId = () => `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function TextBoard({
  session,
  placeholder,
  gloss,
  guest = false,
}: {
  session: TextBoardSession;
  placeholder?: string;
  /**
   * 🔗 A guest's board (the /g page, no account): no Meaning lookups (an account's API), no page management, no
   * follow / bring — just this call's pages to read and type on.
   */
  guest?: boolean;
  /**
   * Tab-complete for this call (off when absent). Tests pass their own `fetchGloss` (and
   * `localGloss`; with a custom fetcher the device gloss is off unless given).
   */
  gloss?: { callId: string; userId: string; fetchGloss?: GlossFetcher; localGloss?: LocalGlossFetcher | null };
}) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const ghostLayerRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLSpanElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const [glossOn, setGlossOn] = useState(() => (gloss ? boardGlossEnabled(gloss.userId) : false));
  const [menuOpen, setMenuOpen] = useState(false);
  const [touch, setTouch] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches);
  const [chipPos, setChipPos] = useState<{ left: number; top: number } | null>(null);
  const [, setVersion] = useState(0);
  const mySel = useRef<{ a: CharId | null; b: CharId | null; backwards: boolean }>({ a: null, b: null, backwards: false });
  const [selected, setSelected] = useState('');
  const lastSent = useRef(0);
  const composeStart = useRef(0);
  const sendTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shownPage = useRef(session.page);
  const lastComposeAt = useRef(0);
  /**
   * Is an IME composition open in the textarea right now — the DOM's own word:
   * compositionstart / compositionupdate → true, compositionend / blur → false.
   * Not `session.isComposing`, which is the board's sync state and can be ended
   * early by us (idle catch-up, blur) while the IME carries on.
   */
  const imeOpen = useRef(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The other person whose caret dot (or name) the pointer is on: their name lights up below. */
  const [hovered, setHovered] = useState<string | null>(null);

  // ---- 🖼 pictures and link cards ----
  const backInnerRef = useRef<HTMLDivElement>(null);
  const frontInnerRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [paperWidth, setPaperWidth] = useState(0);
  const [selectedItem, setSelectedItem] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, { x: number; y: number; w: number; h: number }>>({});
  const [dragOver, setDragOver] = useState(false);
  const [caretLink, setCaretLink] = useState<string | null>(null);
  const extraBottom = useRef(0);
  const prepared = useRef(new Map<string, PreparedImage>());
  const pastedLinks = useRef(new Map<string, number>());
  const unfurlBase = useRef<string | null>(null);
  const unfurlTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestedCards = useRef(new Set<string>());
  // 🖼 Pictures upload to the call; links are unfurled — members in a call only (not a guest, not a group class).
  const canPlace = !!gloss?.callId && !guest;
  const setOverride = useCallback((id: string, r: { x: number; y: number; w: number; h: number } | null) => {
    setOverrides((cur) => {
      if (!r) {
        if (!(id in cur)) return cur;
        const { [id]: _gone, ...rest } = cur;
        return rest;
      }
      return { ...cur, [id]: r };
    });
  }, []);

  /** 🖼 Each anchored item's line bottom (board px from the paper's top), measured on the mirror's anchor spans. */
  const [anchorBottoms, setAnchorBottoms] = useState<Record<string, number>>({});
  const topOf = (it: { id: string; anchor?: unknown }) => (it.anchor ? anchorBottoms[it.id] ?? 0 : 0);

  /** Remember my selection as anchors (stable while the other person edits). */
  const captureSelection = useCallback(() => {
    const ta = taRef.current;
    if (!ta) return;
    const v = ta.value;
    const s = codeUnitToCharIndex(v, ta.selectionStart);
    const e = codeUnitToCharIndex(v, ta.selectionEnd);
    mySel.current = { a: session.anchorAt(s), b: session.anchorAt(e), backwards: ta.selectionDirection === 'backward' };
    const sel = v.slice(ta.selectionStart, ta.selectionEnd);
    setSelected(sel.length > 0 && sel.length <= 60 && HAN.test(sel) ? sel : '');
    // Tell the other side (throttled ~12/s, always the latest).
    const send = () => {
      lastSent.current = Date.now();
      sendTimer.current = null;
      if (document.activeElement === ta) session.sendSelection(s, e, mySel.current.backwards);
    };
    if (sendTimer.current) clearTimeout(sendTimer.current);
    const wait = 80 - (Date.now() - lastSent.current);
    if (wait <= 0) send();
    else sendTimer.current = setTimeout(send, wait);
  }, [session]);

  const callId = gloss?.callId;
  const customFetch = gloss?.fetchGloss;
  const localGloss: LocalGlossFetcher | null = gloss?.localGloss !== undefined ? gloss.localGloss : customFetch ? null : localBoardGloss;
  const fetchGloss = useMemo<GlossFetcher | null>(
    () => customFetch ?? (callId ? (segment, signal, direction) => fetchBoardGloss(callId, segment, signal, direction) : null),
    [callId, customFetch],
  );
  const suggest = useBoardGloss({
    taRef,
    // The DOM's composition, not the session's: a session flag left on by an odd event order must never
    // switch tab-complete off for the rest of the lesson (Minghui, 5 Oct 2026).
    isComposing: () => imeOpen.current,
    enabled: glossOn,
    fetchGloss,
    localGloss,
    onLookup: (r) => track('call.board_gloss_lookup', { direction: r.direction, outcome: r.outcome, status: r.status, ms: r.ms, shown: r.shown }),
    onInserted: () => {
      const ta = taRef.current;
      if (!ta) return;
      session.localEdit(ta.value, codeUnitToCharIndex(ta.value, ta.selectionEnd));
      captureSelection();
    },
  });
  const suggestion = suggest.suggestion;
  // The device gloss's word lists, loaded before the first pause (once per page; precached).
  useEffect(() => {
    if (glossOn && localGloss) preloadSegmenter();
  }, [glossOn, localGloss]);
  const pokeRef = useRef(suggest.poke);
  pokeRef.current = suggest.poke;
  const clearRef = useRef(suggest.clear);
  clearRef.current = suggest.clear;

  // "Minghui brought you to page 7" — shown for a few seconds.
  const [notice, setNotice] = useState<string | null>(null);
  const noticeAt = session.notice?.at ?? 0;
  useEffect(() => {
    if (!session.notice || Date.now() - session.notice.at > 4000) return;
    setNotice(session.notice.text);
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeAt]);

  // Session changes: remote edits rewrite the textarea (keeping my caret); carets just re-render.
  useEffect(() => {
    const unsub = session.subscribe((reason) => {
      const ta = taRef.current;
      // Another page: start at its top, with no selection carried over.
      // A page just opened: the next unfurl check compares against its text (links already on a page are
      // never unfurled by typing elsewhere).
      if (reason === 'load') unfurlBase.current = null;
      if (ta && reason === 'load' && shownPage.current !== session.page) {
        setSelectedItem(null);
        shownPage.current = session.page;
        ta.value = session.text;
        ta.scrollTop = 0;
        mySel.current = { a: null, b: null, backwards: false };
        setSelected('');
        clearRef.current();
      }
      if (ta && (reason === 'remote' || reason === 'load') && !session.isComposing && ta.value !== session.text) {
        const focused = document.activeElement === ta;
        const { a, b, backwards } = mySel.current;
        const scroll = ta.scrollTop;
        ta.value = session.text;
        if (focused) {
          const text = ta.value;
          const s = charToCodeUnitIndex(text, session.indexOf(a));
          const e = charToCodeUnitIndex(text, session.indexOf(b));
          ta.setSelectionRange(Math.min(s, e), Math.max(s, e), backwards ? 'backward' : 'forward');
        }
        ta.scrollTop = scroll;
        if (focused) pokeRef.current(); // a suggestion for text that moved is dropped
      }
      if (reason === 'held') scheduleIdleRef.current();
      setVersion(session.version);
    });
    if (taRef.current && taRef.current.value !== session.text) taRef.current.value = session.text;
    return () => {
      unsub();
    };
  }, [session]);

  useEffect(() => () => {
    if (sendTimer.current) clearTimeout(sendTimer.current);
    if (idleTimer.current) clearTimeout(idleTimer.current);
    if (unfurlTimer.current) clearTimeout(unfurlTimer.current);
  }, []);

  /**
   * After my edit: once I pause, the links my burst of typing brought (shared/calls/boardItems.ts
   * `freshUnfurlLinks`: the only link on its line, finished or pasted) are asked for, each placed under its line.
   */
  const noteEditForUnfurl = (before: string) => {
    if (!canPlace) return;
    if (unfurlBase.current === null) unfurlBase.current = before;
    if (unfurlTimer.current) clearTimeout(unfurlTimer.current);
    unfurlTimer.current = setTimeout(() => {
      unfurlTimer.current = null;
      const base = unfurlBase.current ?? '';
      unfurlBase.current = null;
      const ta = taRef.current;
      if (!ta || session.isComposing) return;
      const now = Date.now();
      for (const [u, at] of pastedLinks.current) if (now - at > PASTED_LINK_MS) pastedLinks.current.delete(u);
      const text = session.text;
      const focused = document.activeElement === ta;
      const caret = focused ? ta.selectionEnd : undefined;
      const pasted = new Set(pastedLinks.current.keys());
      const fresh = freshUnfurlLinks(base, text, pasted, caret);
      // A link on the caret's line waits for the writer to move on: keep the base so a caret move asks again.
      if (freshUnfurlLinks(base, text, pasted).length > fresh.length) unfurlBase.current = base;
      const linkCount = session.items.filter((it) => it.kind === 'link').length;
      const wanted = fresh
        .filter((l) => safeCardUrl(l.url) && !session.items.some((it) => it.kind === 'link' && it.url === l.url))
        .filter((l) => !requestedCards.current.has(`${session.page}\n${l.url}`))
        .slice(0, Math.max(0, MAX_PAGE_LINKS - linkCount));
      if (wanted.length === 0) return;
      // Open a gap of blank lines under each link's line for its card (last first, so earlier indexes hold).
      let next = text;
      let caretAt = caret ?? -1;
      for (const l of [...wanted].sort((a, b) => b.end - a.end)) {
        const at = cardGapAt(next, l.end);
        next = next.slice(0, at) + '\n'.repeat(CARD_GAP_LINES) + next.slice(at);
        if (caretAt > at) caretAt += CARD_GAP_LINES;
      }
      applyText(next, caretAt);
      for (const l of wanted) {
        requestedCards.current.add(`${session.page}\n${l.url}`);
        const end = codeUnitToCharIndex(session.text, l.end);
        session.requestLink(l.url, 16, 4, session.anchorAt(end));
      }
    }, UNFURL_AFTER_MS);
  };

  /** Replace the board's text from code (a card's gap opened / closed): one ordinary edit, my caret kept. */
  const applyText = (next: string, caretCodeUnits: number) => {
    const ta = taRef.current;
    if (!ta || session.isComposing || next === ta.value) return;
    const focused = document.activeElement === ta;
    const scroll = ta.scrollTop;
    ta.value = next;
    const c = caretCodeUnits >= 0 ? Math.min(caretCodeUnits, next.length) : -1;
    if (focused && c >= 0) ta.setSelectionRange(c, c);
    ta.scrollTop = scroll;
    session.localEdit(next, c >= 0 ? codeUnitToCharIndex(next, c) : undefined);
    if (focused) captureSelection();
  };

  /** A card dismissed (or one with nothing to show) closes its gap where the lines are still blank. */
  const closeGap = (item: { anchor?: [number, string] | null }) => {
    const ta = taRef.current;
    if (!ta || !item.anchor || session.isComposing) return;
    const text = session.text;
    const end = charToCodeUnitIndex(text, session.indexOf(item.anchor));
    const r = cardGapToClose(text, end);
    if (r.to <= r.from) return;
    const caret = document.activeElement === ta ? ta.selectionEnd : -1;
    const next = text.slice(0, r.from) + text.slice(r.to);
    applyText(next, caret > r.from ? Math.max(r.from, caret - (r.to - r.from)) : caret);
  };

  // A card I asked for came back: with a preview, count it (analytics only — ids / enums, never the link);
  // with nothing to show, close the gap I opened for it.
  const settledCards = useRef(new Set<string>());
  useEffect(() => {
    for (const it of session.items) {
      if (it.kind !== 'link' || (it.status !== 'ready' && it.status !== 'none') || settledCards.current.has(it.id)) continue;
      settledCards.current.add(it.id);
      if (!gloss || it.by !== gloss.userId) continue;
      if (it.status === 'ready') track('call.board_unfurl', { action: 'shown' });
      else closeGap(it);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.items]);

  /** Upload one picture and place it (at `at`, board px; else under my caret / at the top of what is on screen). */
  const placeImage = async (file: Blob, via: 'paste' | 'drop' | 'button', at?: { x: number; y: number }, retryId?: string) => {
    const callId = gloss?.callId;
    if (!canPlace || !callId) return;
    const ta = taRef.current;
    const page = session.page;
    const id = retryId ?? newItemId();
    // Under my caret's line (anchored to it, so it travels with that line), else at the top of what's on screen.
    const focusedAnchor = !at && ta && document.activeElement === ta ? session.anchorAt(codeUnitToCharIndex(ta.value, ta.selectionEnd)) : undefined;
    const anchor = focusedAnchor === undefined ? null : focusedAnchor;
    let y = at?.y ?? (focusedAnchor !== undefined ? 8 : ta ? ta.scrollTop + 16 : 16);
    let x = at?.x ?? 16;
    // Never exactly on top of another picture: step down-right until the spot is free.
    const taken = () => [...session.items, ...session.pending].some((o) => o.id !== id && Math.abs(o.x - x) < 12 && Math.abs(o.y - y) < 12);
    const isRetry = session.pending.some((p) => p.id === id);
    for (let k = 0; k < 12 && !isRetry && taken(); k++) {
      x += 28;
      y += 28;
    }
    let image = prepared.current.get(id);
    try {
      if (!image) {
        session.addPending({ id, page, anchor, x, y, w: 240, h: 160, preview: null, status: 'uploading' });
        image = await prepareBoardImage(file);
        prepared.current.set(id, image);
      }
      const size = placedImageSize(image.width, image.height, paperWidth || 400);
      const existing = session.pending.find((p) => p.id === id);
      if (existing) y = existing.y;
      session.addPending({ id, page, anchor: existing?.anchor ?? anchor, x: existing?.x ?? x, y, w: size.w, h: size.h, preview: existing?.preview ?? URL.createObjectURL(image.blob), status: 'uploading' });
      const stored = await sendBoardImage(callId, image);
      const p = session.pending.find((q) => q.id === id);
      const item: BoardImageItem = { kind: 'image', id, by: gloss?.userId ?? '', key: stored.key, anchor: p?.anchor ?? anchor, x: p?.x ?? x, y: p?.y ?? y, w: size.w, h: size.h };
      // Still on that page: placed for both. (Flipped away meanwhile: it goes on the page it was added to.)
      if (session.page === page) session.putImage(item);
      else session.putImageOn(page, item);
      prepared.current.delete(id);
      session.removePending(id);
      track('call.board_image', { action: 'added', via });
    } catch (err) {
      session.updatePending(id, { status: 'failed', error: uploadProblem(err) });
      track('call.board_image', { action: 'failed', via });
    }
  };
  const retryRef = useRef(new Map<string, { file: Blob; via: 'paste' | 'drop' | 'button' }>());
  const startImage = (file: Blob, via: 'paste' | 'drop' | 'button', at?: { x: number; y: number }) => {
    const id = newItemId();
    retryRef.current.set(id, { file, via });
    void placeImage(file, via, at, id);
  };

  /** The item layers follow the textarea's scroll. */
  const syncItemScroll = (top: number) => {
    const t = `translateY(${-top}px)`;
    if (backInnerRef.current) backInnerRef.current.style.transform = t;
    if (frontInnerRef.current) frontInnerRef.current.style.transform = t;
  };

  useLayoutEffect(() => {
    if (mirrorRef.current && taRef.current) mirrorRef.current.scrollTop = taRef.current.scrollTop;
    if (ghostLayerRef.current && taRef.current) ghostLayerRef.current.scrollTop = taRef.current.scrollTop;
    if (taRef.current) syncItemScroll(taRef.current.scrollTop);
  });

  // Where each anchored item's line ends, from the mirror's anchor spans (after every render; set only when it moved).
  useLayoutEffect(() => {
    const mirror = mirrorRef.current;
    if (!mirror) return;
    const next: Record<string, number> = {};
    mirror.querySelectorAll<HTMLElement>('.tb-anchor').forEach((el) => {
      if (el.dataset.anchor) next[el.dataset.anchor] = el.offsetTop + el.offsetHeight;
    });
    setAnchorBottoms((cur) => {
      const keys = Object.keys(next);
      return keys.length === Object.keys(cur).length && keys.every((k) => Math.abs(cur[k] - next[k]) < 0.5) ? cur : next;
    });
  });

  // The paper's width (items wider than it are shown scaled down).
  useLayoutEffect(() => {
    const paper = paperRef.current;
    if (!paper) return;
    const measure = () => setPaperWidth(paper.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(paper);
    return () => ro.disconnect();
  }, []);

  // The paper scrolls at least as far as its lowest picture / card (extra room under the text when needed).
  const bottom = itemsBottom(session.items, topOf);
  const pendingBottom = session.pending.filter((p) => p.page === session.page).reduce((b, p) => Math.max(b, topOf(p) + p.y + p.h), 0);
  useLayoutEffect(() => {
    const ta = taRef.current;
    const paper = paperRef.current;
    if (!ta || !paper) return;
    const need = Math.max(bottom, pendingBottom);
    const textHeight = ta.scrollHeight - extraBottom.current;
    const extra = Math.max(0, Math.ceil(need + 24 - textHeight));
    if (extra !== extraBottom.current) {
      extraBottom.current = extra;
      paper.style.setProperty('--tb-extra-bottom', `${extra}px`);
    }
  });

  // The touch chip sits just under the caret's line (above it near the bottom), inside the board.
  useLayoutEffect(() => {
    if (!suggestion || !touch) {
      setChipPos(null);
      return;
    }
    const paper = paperRef.current;
    const ghost = ghostRef.current;
    const chip = chipRef.current;
    if (!paper || !ghost || !chip) return;
    const p = paper.getBoundingClientRect();
    const r = ghost.getClientRects()[0] ?? ghost.getBoundingClientRect();
    const w = chip.offsetWidth;
    const h = chip.offsetHeight;
    const left = Math.max(8, Math.min(r.left - p.left, p.width - w - 8));
    let top = r.bottom - p.top + 6;
    if (top + h > p.height - 4) top = Math.max(4, r.top - p.top - h - 6);
    setChipPos((old) => (old && old.left === left && old.top === top ? old : { left, top }));
  }, [suggestion, touch, session.version]);

  /** End an open composition from our side (idle with their edits waiting, or blur): the textarea catches up. */
  const endCompositionNow = () => {
    const ta = taRef.current;
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = null;
    if (!ta || !session.isComposing) return;
    session.endComposition(ta.value, caretOf(ta));
    if (document.activeElement === ta) captureSelection();
  };
  const scheduleIdle = () => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    if (!session.hasHeld) return;
    const wait = Math.max(0, lastComposeAt.current + COMPOSE_IDLE_MS - Date.now());
    idleTimer.current = setTimeout(() => {
      idleTimer.current = null;
      if (!session.hasHeld) return;
      // Still being typed into: look again later.
      if (Date.now() - lastComposeAt.current < COMPOSE_IDLE_MS) scheduleIdle();
      else endCompositionNow();
    }, wait);
  };
  const scheduleIdleRef = useRef(scheduleIdle);
  scheduleIdleRef.current = scheduleIdle;

  /** Pointer within ~10 px of someone's caret dot → their name lights up below. */
  const onPointerMove = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return;
    let hit: string | null = null;
    mirrorRef.current?.querySelectorAll<HTMLElement>('[data-testid="remote-caret"]').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (e.clientX >= r.left - 10 && e.clientX <= r.right + 10 && e.clientY >= r.top - 10 && e.clientY <= r.bottom + 4) hit = el.dataset.client ?? null;
    });
    if (hit !== hovered) setHovered(hit);
  };

  const text = session.text;
  const decorations: Decoration[] = useMemo(
    () =>
      session.remoteCarets.map((caret) => {
        const a = session.indexOf(caret.sel.anchor);
        const h = session.indexOf(caret.sel.head);
        return { caret, start: Math.min(a, h), end: Math.max(a, h), head: h };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session, session.version],
  );

  const caretOf = (ta: HTMLTextAreaElement) => codeUnitToCharIndex(ta.value, ta.selectionEnd);

  // 🖼 Anchored items: where their characters are in the text on screen, and the items placed for the layers.
  const pagePending = session.pending.filter((p) => p.page === session.page);
  const anchorList = [...session.items, ...pagePending]
    .filter((it): it is typeof it & { anchor: [number, string] } => !!it.anchor)
    .map((it) => ({ id: it.id, index: session.indexOf(it.anchor) }));
  const viewItems = session.items.map((it) => ({ ...it, y: topOf(it) + it.y }));
  const viewPending = pagePending.map((p) => ({ ...p, y: topOf(p) + p.y }));
  const relY = (id: string, yAbs: number) => {
    const it = session.items.find((x) => x.id === id);
    return it ? yAbs - topOf(it) : yAbs;
  };
  const onCaret = () => {
    captureSelection();
    suggest.poke();
    const ta = taRef.current;
    const at = ta && ta.selectionStart === ta.selectionEnd && document.activeElement === ta ? linkAt(ta.value, ta.selectionEnd) : null;
    setCaretLink((cur) => (cur === at ? cur : at));
    // A link waiting for me to leave its line: moving the caret may be that.
    if (unfurlBase.current !== null && !unfurlTimer.current) noteEditForUnfurl(unfurlBase.current);
  };
  const ghostCut = suggestion && taRef.current ? charToCodeUnitIndex(taRef.current.value, suggestion.end) : 0;
  const ghostBefore = suggestion && taRef.current ? taRef.current.value.slice(0, ghostCut) : '';
  const ghostAfter = suggestion && taRef.current ? taRef.current.value.slice(ghostCut) : '';

  return (
    <div className="tb">
      <div
        className={`tb-paper${dragOver ? ' is-drop' : ''}`}
        ref={paperRef}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setHovered(null)}
        onDragOver={(e) => {
          if (!canPlace || !Array.from(e.dataTransfer.types).includes('Files')) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          if (!dragOver) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          setDragOver(false);
          const files = imageFiles(e.dataTransfer.files);
          if (!canPlace || files.length === 0) return;
          e.preventDefault();
          const p = paperRef.current!.getBoundingClientRect();
          const top = taRef.current?.scrollTop ?? 0;
          files.forEach((f, i) => startImage(f, 'drop', { x: Math.max(0, e.clientX - p.left - 40 + i * 24), y: Math.max(0, e.clientY - p.top + top - 30 + i * 24) }));
        }}
      >
        <BoardItemsBack
          items={viewItems}
          pending={viewPending}
          paperWidth={paperWidth || 400}
          overrides={overrides}
          guest={guest}
          innerRef={backInnerRef}
        />
        <div className="tb-mirror" ref={mirrorRef} aria-hidden="true" lang="zh">
          <MirrorContent text={text} decorations={decorations} hovered={hovered} anchors={anchorList} />
        </div>
        <textarea
          ref={taRef}
          className="tb-input"
          lang="zh"
          spellCheck={false}
          placeholder={placeholder ?? 'Type here — you both see it as you write. Pinyin input works.'}
          data-testid="text-board"
          data-page={session.page}
          readOnly={session.awaitingPage}
          aria-busy={session.awaitingPage}
          defaultValue={text}
          onInput={(e) => {
            const ta = e.currentTarget;
            if ((e.nativeEvent as InputEvent).isComposing && imeOpen.current) {
              // A composition we ended (idle / blur) that the IME carries on with: composing again.
              if (!session.isComposing) session.setComposing(true);
              lastComposeAt.current = Date.now();
              return;
            }
            // No composition is open in the textarea (compositionend has fired). Some macOS IMEs in Chrome
            // send compositionend FIRST and the input event carrying the committed text after it, still
            // flagged isComposing: that is typed text. It used to re-open the composition on our side, and
            // nothing closed it again — no tab-complete for the rest of the call, and typing went out late.
            if (session.isComposing) {
              if (imeOpen.current) return;
              endCompositionNow();
            }
            const before = session.text;
            session.localEdit(ta.value, caretOf(ta));
            noteEditForUnfurl(before);
            onCaret();
          }}
          onCompositionStart={(e) => {
            imeOpen.current = true;
            composeStart.current = codeUnitToCharIndex(e.currentTarget.value, e.currentTarget.selectionStart);
            lastComposeAt.current = Date.now();
            session.setComposing(true);
            suggest.clear(); // never while the IME is open
          }}
          onCompositionUpdate={(e) => {
            // The other person sees my pinyin as I type it (beside my name), before I commit.
            lastComposeAt.current = Date.now();
            imeOpen.current = true;
            if (!session.isComposing) session.setComposing(true);
            session.sendComposing(e.data ?? '', composeStart.current);
          }}
          onCompositionEnd={(e) => {
            const ta = e.currentTarget;
            imeOpen.current = false;
            if (idleTimer.current) clearTimeout(idleTimer.current);
            idleTimer.current = null;
            const before = session.text;
            session.setComposing(false, ta.value, caretOf(ta));
            noteEditForUnfurl(before);
            captureSelection(); // my caret, after my composed text…
            session.flushHeld(); // …then the other person's edits that waited (the caret stays put)
            suggest.poke(); // …and the pause that may bring a suggestion starts now
          }}
          onKeyDown={(e) => {
            if (!suggestion || e.nativeEvent.isComposing || imeOpen.current) return;
            if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
              const { direction, source } = suggestion;
              if (suggest.accept()) {
                e.preventDefault();
                track('call.board_gloss', { direction, via: 'tab', source });
              }
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              suggest.dismiss();
            }
          }}
          onPointerDown={(e) => setTouch(e.pointerType === 'touch' || e.pointerType === 'pen')}
          onSelect={onCaret}
          onKeyUp={onCaret}
          onMouseUp={onCaret}
          onFocus={onCaret}
          onBlur={() => {
            imeOpen.current = false;
            endCompositionNow(); // a composing span left open must not hold the other person's edits back
            session.clearSelection();
            suggest.clear();
            setCaretLink(null);
            if (unfurlBase.current !== null && !unfurlTimer.current) noteEditForUnfurl(unfurlBase.current);
          }}
          onScroll={(e) => {
            if (mirrorRef.current) mirrorRef.current.scrollTop = e.currentTarget.scrollTop;
            if (ghostLayerRef.current) ghostLayerRef.current.scrollTop = e.currentTarget.scrollTop;
            syncItemScroll(e.currentTarget.scrollTop);
          }}
          onPaste={(e) => {
            const files = imageFiles(e.clipboardData?.files);
            if (canPlace && files.length > 0) {
              e.preventDefault();
              files.forEach((f, i) => startImage(f, 'paste', i === 0 ? undefined : { x: 16 + i * 24, y: (taRef.current?.scrollTop ?? 0) + 16 + i * 24 }));
              return;
            }
            // A pasted link counts as finished even at the very end of the text (it gets its card).
            const text = e.clipboardData?.getData('text/plain') ?? '';
            for (const l of linksIn(`${text} `)) pastedLinks.current.set(l.url, Date.now());
          }}
        />
        <BoardItemsFront
          items={viewItems}
          pending={viewPending}
          paperWidth={paperWidth || 400}
          editable={canPlace}
          selected={selectedItem}
          onSelect={setSelectedItem}
          overrides={overrides}
          setOverride={setOverride}
          onPut={(item, how, final) => {
            session.putImage({ ...item, y: relY(item.id, item.y) });
            if (final) track('call.board_image', { action: how, via: 'board' });
          }}
          onMove={(id, x, y) => session.moveItem(id, x, relY(id, y))}
          onDelete={(id) => {
            session.deleteItem(id);
            track('call.board_image', { action: 'deleted', via: 'board' });
          }}
          onDismiss={(id) => {
            const card = session.items.find((x) => x.id === id);
            session.dismissLink(id);
            if (card) closeGap(card);
            track('call.board_unfurl', { action: 'dismissed' });
          }}
          onOpenLink={() => track('call.board_unfurl', { action: 'opened' })}
          onRetry={(id) => {
            const r = retryRef.current.get(id);
            if (r) void placeImage(r.file, r.via, undefined, id);
          }}
          onRemovePending={(id) => {
            retryRef.current.delete(id);
            prepared.current.delete(id);
            session.removePending(id);
          }}
          innerRef={frontInnerRef}
        />
        {notice && (
          <div className="bp-notice" role="status" data-testid="board-page-notice">
            {notice}
          </div>
        )}
        {suggestion && <GhostLayer before={ghostBefore} after={ghostAfter} suggestion={suggestion} showKey={!touch} layerRef={ghostLayerRef} ghostRef={ghostRef} />}
        {suggestion && touch && (
          <button
            type="button"
            ref={chipRef}
            className="tb-gloss-chip"
            style={chipPos ? { left: chipPos.left, top: chipPos.top } : { left: 8, top: 8, visibility: 'hidden' }}
            data-testid="text-board-gloss-chip"
            // Keep the keyboard up: don't take focus from the textarea.
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const { direction, source } = suggestion;
              if (suggest.accept()) track('call.board_gloss', { direction, via: 'chip', source });
            }}
            aria-label={`Add${suggestion.text}`}
          >
            {glossChipLabel(suggestion.gloss)}
          </button>
        )}
      </div>
      {selected && <SelectionHelper text={selected} guest={guest} />}
      {!selected && caretLink && (
        <div className="tb-helper tb-link-helper" data-testid="text-board-link-helper">
          <span className="tb-helper-link">🔗 {caretLink.replace(/^https?:\/\//, '').slice(0, 60)}</span>
          <a className="tb-helper-btn" href={caretLink} target="_blank" rel="noopener noreferrer" onMouseDown={(e) => e.preventDefault()}>
            Open ↗
          </a>
        </div>
      )}
      {(session.remoteCarets.length > 0 || gloss || canPlace) && (
        <div className="tb-people">
          {canPlace && (
            <>
              <button
                type="button"
                className="tb-menu-btn tb-image-btn"
                aria-label="Add a picture"
                title="Add a picture (or paste / drop one on the board)"
                data-testid="board-add-image"
                onClick={() => fileRef.current?.click()}
              >
                🖼
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                data-testid="board-image-input"
                onChange={(e) => {
                  const files = imageFiles(e.currentTarget.files);
                  e.currentTarget.value = '';
                  files.forEach((f, i) => startImage(f, 'button', i === 0 ? undefined : { x: 16 + i * 24, y: (taRef.current?.scrollTop ?? 0) + 16 + i * 24 }));
                }}
              />
            </>
          )}
          {session.remoteCarets.map((c) => (
            <span
              key={c.clientId}
              className={`tb-person${hovered === c.clientId ? ' is-hover' : ''}`}
              style={hovered === c.clientId ? { background: c.color } : undefined}
              data-testid="remote-person"
              onPointerEnter={() => setHovered(c.clientId)}
              onPointerLeave={() => setHovered(null)}
            >
              <span className="tb-dot" style={{ background: c.color }} /> {c.name}
              {c.compose ? (
                <span className="tb-person-compose" lang="zh" data-testid="remote-compose">
                  {' · '}
                  <u>{c.compose}</u>
                </span>
              ) : (
                ' is here'
              )}
            </span>
          ))}
          {gloss && (
            <span className="tb-menu-wrap">
              <button type="button" className="tb-menu-btn" aria-label="Board options" aria-expanded={menuOpen} data-testid="text-board-menu" onClick={() => setMenuOpen((o) => !o)}>
                ⋯
              </button>
              {menuOpen && (
                <div className="tb-menu" role="menu">
                  <label className="tb-menu-item">
                    <input
                      type="checkbox"
                      checked={glossOn}
                      data-testid="text-board-gloss-toggle"
                      onChange={(e) => {
                        setGlossOn(e.target.checked);
                        setBoardGlossEnabled(gloss.userId, e.target.checked);
                      }}
                    />
                    <span>
                      Suggest pinyin &amp; meaning
                      <small>After you type Chinese, Tab (or tap ⇥) adds “ - pīnyīn - meaning”; after English, “ - 中文 - pīnyīn”</small>
                    </span>
                  </label>
                </div>
              )}
            </span>
          )}
        </div>
      )}
      {session.pages.length > 0 && !guest && <FollowBar session={session} />}
      {session.pages.length > 0 && (
        <BoardPageStrip
          pages={session.pages}
          current={session.page}
          people={session.others.map((o) => ({ key: o.clientId, name: o.name, color: o.color, page: o.page }))}
          onOpen={(id) => { track('call.board_page', { action: 'open' }); session.openPage(id); }}
          onNew={guest ? undefined : () => { track('call.board_page', { action: 'new' }); session.newPage(); }}
          onRename={guest ? undefined : (id, title) => { track('call.board_page', { action: 'rename' }); session.renamePage(id, title); }}
          onDuplicate={guest ? undefined : (id) => { track('call.board_page', { action: 'duplicate' }); session.duplicatePage(id); }}
          onDelete={guest ? undefined : (id) => { track('call.board_page', { action: 'delete' }); session.deletePage(id); }}
        />
      )}
    </div>
  );
}

/**
 * Where the other person is: "<name> is on page 5 · Go there · Follow · Bring
 * <name> here", or "Following <name> · Stop". Nothing while we're on the same
 * page and I'm not following.
 */
function FollowBar({ session }: { session: TextBoardSession }) {
  const other = session.others.find((o) => o.page) ?? session.others[0];
  if (!other) return null;
  const following = session.following === other.userId;
  if (!following && (!other.page || other.page === session.page)) return null;
  const where = session.labelOf(other.page).replace(/^Page/, 'page');
  return (
    <div className="bp-follow" data-testid="board-follow-bar">
      <span className="bp-follow-dot" style={{ background: other.color }} />
      <span className="bp-follow-text">{following ? `Following ${other.name}` : `${other.name} is on ${where}`}</span>
      {following ? (
        <button type="button" className="is-on" data-testid="board-follow" onClick={() => session.follow(null)}>
          Stop following
        </button>
      ) : (
        <>
          <button type="button" data-testid="board-go-there" onClick={() => { track('call.board_page', { action: 'go_there' }); session.openPage(other.page); }}>
            Go there
          </button>
          <button type="button" data-testid="board-follow" onClick={() => { track('call.board_page', { action: 'follow' }); session.follow(other.userId); }}>
            Follow {other.name}
          </button>
          <button type="button" data-testid="board-summon" onClick={() => { track('call.board_page', { action: 'bring' }); session.summon(); }}>
            Bring {other.name} here
          </button>
        </>
      )}
    </div>
  );
}
