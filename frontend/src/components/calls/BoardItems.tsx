/**
 * 🖼 Pictures and link cards on a board page (shared/calls/boardItems.ts, docs/VIDEO_CALLS.md "Pictures and link
 * cards on the board"). Two layers inside the board's paper, both scrolling with the text:
 *
 *  - BoardItemsBack — UNDER the text: the pictures and the cards themselves (pointer-events: none), so the writing
 *    always reads on top and typing over a picture works as usual;
 *  - BoardItemsFront — OVER the text: only small controls. A grip (⠿) on each item selects it; a selected
 *    picture gets a frame to drag, four corner handles (aspect ratio kept; Shift = free) and ✕. A card has
 *    ↗ (open the link in a new tab) and ✕ (dismiss it for both — the link stays plain text). A picture still
 *    uploading shows on my board only, with what went wrong and Retry when it fails.
 *
 * Positions are board px (the text's own px), from the paper's top-left; an item wider than the paper is shown
 * scaled down (`fitItemRect`).
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  fitItemRect,
  resizeFromCorner,
  safeCardUrl,
  shownItems,
  type BoardImageItem,
  type BoardLinkItem,
  type BoardPageItem,
  type ResizeCorner,
} from '@shared/calls';
import { getAudioUrl, mediaFetchInit } from '../../api/client';
import type { PendingBoardImage } from '../../services/calls/textBoard';

type Rect = { x: number; y: number; w: number; h: number };

/** A private board picture: the media-token URL, else the session (a fresh sign-in before the token arrives). */
function useBoardImageSrc(key: string, guest: boolean): { src: string | null; failed: boolean; onError: () => void } {
  const [src, setSrc] = useState<string | null>(() => (guest ? null : getAudioUrl(key)));
  const [failed, setFailed] = useState(guest);
  const blobRef = useRef<string | null>(null);
  const triedFetch = useRef(false);
  useEffect(() => {
    triedFetch.current = false;
    setFailed(guest);
    setSrc(guest ? null : getAudioUrl(key));
    return () => {
      if (blobRef.current) URL.revokeObjectURL(blobRef.current);
      blobRef.current = null;
    };
  }, [key, guest]);
  const onError = () => {
    if (triedFetch.current) {
      setFailed(true);
      return;
    }
    triedFetch.current = true;
    const url = getAudioUrl(key).replace(/[?&]mt=[^&]*/, '');
    fetch(url, mediaFetchInit(key))
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => {
        const u = URL.createObjectURL(b);
        blobRef.current = u;
        setSrc(u);
      })
      .catch(() => setFailed(true));
  };
  return { src, failed, onError };
}

function BoardPicture({ item, rect, guest }: { item: BoardImageItem; rect: Rect; guest: boolean }) {
  const { src, failed, onError } = useBoardImageSrc(item.key, guest);
  return (
    <div className="tbi-item tbi-image" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} data-testid="board-image" data-item={item.id}>
      {failed || !src ? (
        <span className="tbi-image-missing">🖼 {guest ? 'Picture' : 'Picture unavailable'}</span>
      ) : (
        <img src={src} alt="" draggable={false} onError={onError} />
      )}
    </div>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function LinkCard({ item, rect }: { item: BoardLinkItem; rect: Rect }) {
  const [imgOk, setImgOk] = useState(true);
  return (
    <div className={`tbi-item tbi-card${item.status === 'loading' ? ' is-loading' : ''}`} style={{ left: rect.x, top: rect.y, width: rect.w }} data-testid="board-link-card" data-item={item.id} data-status={item.status}>
      {item.image && imgOk && <img className="tbi-card-img" src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} onError={() => setImgOk(false)} />}
      <span className="tbi-card-body">
        <span className="tbi-card-site">{item.site || hostOf(item.url)}</span>
        <span className="tbi-card-title">{item.status === 'loading' ? 'Loading the preview…' : item.title || hostOf(item.url)}</span>
        {item.description && <span className="tbi-card-desc">{item.description}</span>}
      </span>
    </div>
  );
}

/** The layer under the text: pictures, cards and my uploads in progress. */
export function BoardItemsBack({
  items,
  pending,
  paperWidth,
  overrides,
  guest,
  innerRef,
}: {
  items: BoardPageItem[];
  pending: PendingBoardImage[];
  paperWidth: number;
  overrides: Record<string, Rect>;
  guest: boolean;
  innerRef: React.RefObject<HTMLDivElement>;
}) {
  return (
    <div className="tbi-layer tbi-back" aria-hidden="true">
      <div className="tbi-inner" ref={innerRef}>
        {shownItems(items).map((it) => {
          const base = overrides[it.id] ?? (it.kind === 'image' ? it : { x: it.x, y: it.y, w: it.w, h: 92 });
          const rect = fitItemRect(base, paperWidth, 14);
          return it.kind === 'image' ? <BoardPicture key={it.id} item={it} rect={rect} guest={guest} /> : <LinkCard key={it.id} item={it} rect={rect} />;
        })}
        {pending.map((p) => {
          const rect = fitItemRect(p, paperWidth, 14);
          return (
            <div key={p.id} className={`tbi-item tbi-pending is-${p.status}`} style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} data-testid="board-image-pending" data-status={p.status}>
              {p.preview && <img src={p.preview} alt="" draggable={false} />}
              <span className="tbi-pending-text" role={p.status === 'failed' ? 'alert' : 'status'}>
                {p.status === 'uploading' ? 'Uploading…' : p.error || 'Couldn’t upload it'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const CORNERS: ResizeCorner[] = ['nw', 'ne', 'sw', 'se'];

interface Drag {
  id: string;
  mode: 'move' | ResizeCorner;
  startX: number;
  startY: number;
  start: Rect;
  pointerId: number;
  lastSent: number;
  moved: boolean;
}

/**
 * The layer over the text: grips, the selected picture's frame + handles, ✕ / ↗ on cards, Retry / ✕ on a
 * failed upload. Everything else lets taps through to the text.
 */
export function BoardItemsFront({
  items,
  pending,
  paperWidth,
  editable,
  selected,
  onSelect,
  overrides,
  setOverride,
  onPut,
  onMove,
  onDelete,
  onDismiss,
  onOpenLink,
  onRetry,
  onRemovePending,
  innerRef,
}: {
  items: BoardPageItem[];
  pending: PendingBoardImage[];
  paperWidth: number;
  /** Members: move / resize / delete / dismiss. A guest only opens links. */
  editable: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
  overrides: Record<string, Rect>;
  setOverride: (id: string, r: Rect | null) => void;
  onPut: (item: BoardImageItem, how: 'moved' | 'resized', final: boolean) => void;
  onMove: (id: string, x: number, y: number) => void;
  onDelete: (id: string) => void;
  onDismiss: (id: string) => void;
  onOpenLink: (id: string) => void;
  onRetry: (id: string) => void;
  onRemovePending: (id: string) => void;
  innerRef: React.RefObject<HTMLDivElement>;
}) {
  const drag = useRef<Drag | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const shown = shownItems(items);
  const sel = shown.find((it) => it.id === selected) ?? null;

  // Tap anywhere else (or Esc) lets go of the selection; Delete removes a selected picture.
  useEffect(() => {
    if (!selected) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t && t.closest?.('[data-board-item-control]')) return;
      onSelect(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSelect(null);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && editable && document.activeElement?.tagName !== 'TEXTAREA') {
        const it = items.find((x) => x.id === selected);
        if (it?.kind === 'image') {
          e.preventDefault();
          onDelete(it.id);
          onSelect(null);
        }
      }
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key);
    };
  }, [selected, items, editable, onSelect, onDelete]);

  const rectOf = (it: BoardPageItem): Rect => {
    const base = overrides[it.id] ?? (it.kind === 'image' ? it : { x: it.x, y: it.y, w: it.w, h: 92 });
    return fitItemRect(base, paperWidth, 14);
  };

  const begin = (e: ReactPointerEvent, it: BoardPageItem, mode: Drag['mode']) => {
    if (!editable || e.button > 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const r = rectOf(it);
    drag.current = { id: it.id, mode, startX: e.clientX, startY: e.clientY, start: { x: r.x, y: r.y, w: r.w, h: r.h }, pointerId: e.pointerId, lastSent: 0, moved: false };
    onSelect(it.id);
  };

  const rectAfter = (d: Drag, e: ReactPointerEvent): Rect => {
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (d.mode === 'move') return { ...d.start, x: Math.max(0, d.start.x + dx), y: Math.max(0, d.start.y + dy) };
    return resizeFromCorner(d.start, d.mode, dx, dy, e.shiftKey);
  };

  const send = (d: Drag, r: Rect, final: boolean) => {
    const it = items.find((x) => x.id === d.id);
    if (!it) return;
    if (it.kind === 'image') onPut({ ...it, ...r }, d.mode === 'move' ? 'moved' : 'resized', final);
    else onMove(it.id, r.x, r.y);
    if (final) setOverride(d.id, null);
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    const r = rectAfter(d, e);
    if (Math.abs(e.clientX - d.startX) + Math.abs(e.clientY - d.startY) > 3) d.moved = true;
    setOverride(d.id, r);
    // The other person sees it move (≈ 8 a second); the last position always goes on release.
    const now = Date.now();
    if (d.moved && now - d.lastSent > 120) {
      d.lastSent = now;
      send(d, r, false);
    }
  };

  const onPointerUp = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    drag.current = null;
    if (d.moved) send(d, rectAfter(d, e), true);
    else setOverride(d.id, null);
  };

  return (
    <div className="tbi-layer tbi-front">
      <div className="tbi-inner" ref={innerRef} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        {shown.map((it) => {
          const r = rectOf(it);
          const isSel = sel?.id === it.id;
          return (
            <div key={it.id} className="tbi-controls" style={{ left: r.x, top: r.y, width: r.w, height: it.kind === 'image' ? r.h : undefined }}>
              {editable && it.kind === 'image' && (
                <button
                  type="button"
                  className={`tbi-grip${isSel ? ' is-on' : ''}`}
                  data-board-item-control
                  data-testid="board-item-grip"
                  data-item={it.id}
                  aria-label="Select the picture to move or resize it"
                  onPointerDown={(e) => begin(e, it, 'move')}
                  onClick={() => onSelect(it.id)}
                >
                  ⠿
                </button>
              )}
              {it.kind === 'link' && (
                // Beside the card (outside it, so nothing covers its text); inside its corner when there's no room.
                <span className={`tbi-card-actions is-${r.x + r.w + 48 <= paperWidth ? 'right' : r.x >= 48 ? 'left' : 'inside'}`} data-board-item-control>
                  {editable && (
                    <button
                      type="button"
                      className={`tbi-grip is-inline${isSel ? ' is-on' : ''}`}
                      data-testid="board-item-grip"
                      data-item={it.id}
                      aria-label="Select the card to move it"
                      onPointerDown={(e) => begin(e, it, 'move')}
                      onClick={() => onSelect(it.id)}
                    >
                      ⠿
                    </button>
                  )}
                  {safeCardUrl(it.url) && (
                    <a className="tbi-btn" href={it.url} target="_blank" rel="noopener noreferrer" aria-label="Open the link" data-testid="board-link-open" onClick={() => onOpenLink(it.id)}>
                      ↗
                    </a>
                  )}
                  {editable && (
                    <button type="button" className="tbi-btn" aria-label="Dismiss the preview" data-testid="board-link-dismiss" onClick={() => onDismiss(it.id)}>
                      ✕
                    </button>
                  )}
                </span>
              )}
              {isSel && editable && (
                <div
                  ref={frameRef}
                  className={`tbi-frame${it.kind === 'link' ? ' is-card' : ''}`}
                  data-board-item-control
                  data-testid="board-item-frame"
                  style={it.kind === 'link' ? { height: 92 } : undefined}
                  onPointerDown={(e) => begin(e, it, 'move')}
                >
                  {it.kind === 'image' &&
                    CORNERS.map((c) => (
                      <span
                        key={c}
                        className={`tbi-handle is-${c}`}
                        data-testid={`board-image-handle-${c}`}
                        role="presentation"
                        onPointerDown={(e) => begin(e, it, c)}
                      />
                    ))}
                  {it.kind === 'image' && (
                    <span className="tbi-toolbar">
                      <button
                        type="button"
                        className="tbi-btn"
                        aria-label="Delete the picture"
                        data-testid="board-image-delete"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => {
                          onDelete(it.id);
                          onSelect(null);
                        }}
                      >
                        ✕
                      </button>
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {pending.map((p) => {
          const r = fitItemRect(p, paperWidth, 14);
          return (
            <span key={p.id} className="tbi-controls" style={{ left: r.x, top: r.y, width: r.w, height: r.h }}>
              <span className="tbi-card-actions is-inside" data-board-item-control>
                {p.status === 'failed' && (
                  <button type="button" className="tbi-btn is-text" data-testid="board-image-retry" onClick={() => onRetry(p.id)}>
                    Retry
                  </button>
                )}
                <button type="button" className="tbi-btn" aria-label="Remove" data-testid="board-image-pending-remove" onClick={() => onRemovePending(p.id)}>
                  ✕
                </button>
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
