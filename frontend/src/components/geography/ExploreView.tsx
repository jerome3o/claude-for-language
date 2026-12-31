/**
 * 🗺️ Maps-app style (docs/GEOGRAPHY.md "Explore"): the map fills the screen under the top bar, a sheet over its lower
 * part — the round's summary (or the list of places, from the hub) until a place is chosen, then its card. On an
 * unfolded / desktop screen the sheet stands beside the map instead. The buttons in `footer` never move.
 *
 * The card: tap another dot and it changes in place; ‹ › or a sideways swipe steps through the places; drag up (or
 * "More") for everything, drag down, ✕, Back, Escape or a tap on the empty map closes it.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  geoExploreMap, geoExploreOrder, geoPlace, geoPlaceCard, geoStageLabel, geoStepPlace, geoRegion, geoCity, type GeoRound, type GeoRoundKind,
} from '@shared/geography';
import { itemForText } from '@shared/explorer';
import { useBackLevels } from '../../hooks/useBackLevels';
import { track } from '../../services/analytics';
import { useExplorer } from '../explorer/ExplorerContext';
import type { GeoMark } from './ChinaMapView';
import { ExploreMap } from './ExploreMap';
import { PlaceCard } from './PlaceCard';
import './Explore.css';

/** How a place was chosen (analytics). */
export type PlaceVia = 'map' | 'chip' | 'step';

export interface ExploreViewProps {
  kind: GeoRoundKind;
  scope: string;
  /** The round just played: its marks and "how you did" (null = exploring from the hub). */
  round: GeoRound | null;
  marks: Record<string, GeoMark>;
  title: ReactNode;
  onClose: () => void;
  /** What the sheet shows while no place is chosen; `open(id)` shows a place. */
  panel: (open: (id: string) => void) => ReactNode;
  /** The fixed buttons. */
  footer: ReactNode;
  testId: string;
  children?: ReactNode;
}

const PEEK = 46;
const SIDE = 380;
const WIDE = 760;

export function ExploreView({ kind, scope, round, marks, title, onClose, panel, footer, testId, children }: ExploreViewProps) {
  const map = useMemo(() => geoExploreMap(kind, scope), [kind, scope]);
  const order = useMemo(() => geoExploreOrder(kind, scope, round), [kind, scope, round]);
  const [selected, setSelected] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  /** The summary pulled down out of the way: the whole screen is map. */
  const [low, setLow] = useState(false);
  const card = selected ? geoPlaceCard(selected) : null;
  const from = round ? 'end' : 'hub';
  const stage = geoStageLabel(kind, scope).stage;

  const choose = useCallback((id: string | null, via: PlaceVia) => {
    setSelected(id);
    if (!id) setFull(false);
    if (id && id !== selected) {
      const c = geoPlaceCard(id);
      track('geography.place_open', { round: kind, stage, place: id, via, from, facts: c?.facts.length ?? 0, photo: !!c?.photo });
    }
  }, [selected, kind, stage, from]);
  const step = useCallback((d: 1 | -1) => {
    if (selected) choose(geoStepPlace(order, selected, d), 'step');
  }, [selected, order, choose]);
  const more = useCallback(() => {
    if (!full && selected) track('geography.place_more', { place: selected, from });
    setFull(true);
  }, [full, selected, from]);
  const revealed = useCallback((lines: number, all: boolean) => {
    if (selected) track('geography.fact_reveal', { place: selected, step: lines, all, from });
  }, [selected, from]);
  const close = useCallback(() => choose(null, 'map'), [choose]);
  useBackLevels(selected ? (full ? 2 : 1) : 0, (level) => (level === 0 ? close() : setFull(false)), 'geography-place');

  const explorer = useExplorer();
  const characters = () => {
    const p = selected ? geoPlace(selected) : null;
    if (!p) return;
    const item = itemForText(p.hanzi, { pinyin: p.pinyin, gloss: geoRegion(p.id)?.english ?? geoCity(p.id)?.city.english });
    if (item) explorer.open(item, { source: 'geography' });
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!selected || document.querySelector('.xp-sheet')) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [selected, close, step]);

  // ---------------------------------------------------------------- the sheet's height
  const stageRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 412, h: 700 });
  const [natural, setNatural] = useState(300);
  useLayoutEffect(() => {
    const st = stageRef.current;
    const body = bodyRef.current;
    if (!st || !body) return;
    const measure = () => {
      const r = st.getBoundingClientRect();
      if (r.width > 0) setRoom((o) => (Math.abs(o.w - r.width) < 1 && Math.abs(o.h - r.height) < 1 ? o : { w: r.width, h: r.height }));
      // The content's own height, not scrollHeight: that never goes below the sheet's, so it wouldn't shrink again.
      setNatural((body.firstElementChild as HTMLElement | null)?.offsetHeight ?? 300);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(st);
    for (const c of body.children) ro.observe(c);
    return () => ro.disconnect();
  }, [selected, full]);

  const wide = room.w >= WIDE;
  const handle = 22;
  const half = Math.min(Math.round(room.h * 0.54), natural + handle);
  const tall = Math.min(Math.round(room.h - 120), natural + handle);
  const rest = card ? (full ? tall : half) : low ? PEEK : Math.min(Math.round(room.h * 0.54), natural + handle);
  const [drag, setDrag] = useState<{ dy: number; dx: number } | null>(null);
  const height = Math.max(PEEK, Math.min(room.h - 90, rest - (drag?.dy ?? 0)));
  // The map keeps clear of where the sheet rests (not of every step of a drag).
  const cover = useMemo(() => (wide ? { bottom: 0, left: SIDE } : { bottom: Math.min(rest, Math.round(room.h * 0.6)), left: 0 }), [wide, rest, room.h]);

  // ---------------------------------------------------------------- dragging it
  const hold = useRef<{ x: number; y: number; at: number; axis: 'x' | 'y' | null; id: number } | null>(null);
  const swiped = useRef(false);
  /** At half height the card doesn't scroll: a drag anywhere on it moves it. */
  const scrolls = card ? full : true;
  const down = (e: React.PointerEvent) => {
    swiped.current = false;
    if (wide || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const onHandle = (e.target as Element).closest('.gx-handle, .gx-card-head');
    // Where the body scrolls only a sideways swipe on a card is ours.
    if (scrolls && !onHandle && !card) return;
    hold.current = { x: e.clientX, y: e.clientY, at: e.timeStamp, axis: null, id: e.pointerId };
  };
  const move = (e: React.PointerEvent) => {
    const h = hold.current;
    if (!h || h.id !== e.pointerId) return;
    const dx = e.clientX - h.x;
    const dy = e.clientY - h.y;
    if (!h.axis) {
      if (Math.hypot(dx, dy) < 9) return;
      h.axis = card && Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      const onHandle = (e.target as Element).closest('.gx-handle, .gx-card-head');
      if (h.axis === 'y' && scrolls && !onHandle) {
        hold.current = null;
        return;
      }
      swiped.current = true;
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    }
    setDrag(h.axis === 'x' ? { dx, dy: 0 } : { dx: 0, dy });
  };
  const up = (e: React.PointerEvent) => {
    const h = hold.current;
    hold.current = null;
    setDrag(null);
    if (!h || h.id !== e.pointerId || !h.axis || e.type === 'pointercancel') return;
    const dx = e.clientX - h.x;
    const dy = e.clientY - h.y;
    const v = dy / Math.max(1, e.timeStamp - h.at);
    if (h.axis === 'x') {
      if (Math.abs(dx) > 48) step(dx < 0 ? 1 : -1);
    } else if (card) {
      if (dy < -40 || v < -0.5) more();
      else if (full && (dy > room.h * 0.45 || v > 1.4)) close();
      else if (dy > 50 || v > 0.5) (full ? setFull(false) : close());
    } else if (dy > 40 || v > 0.5) setLow(true);
    else if (dy < -30 || v < -0.4) setLow(false);
  };
  // A drag that ends on a button isn't a press of it.
  const click = (e: React.MouseEvent) => {
    if (!swiped.current) return;
    swiped.current = false;
    e.preventDefault();
    e.stopPropagation();
  };
  useEffect(() => {
    bodyRef.current?.scrollTo?.({ top: 0 });
  }, [selected, full]);

  return (
    <div className={`gx ${wide ? 'is-wide' : ''} ${card && full && !wide ? 'is-full' : ''}`} data-testid={testId}>
      {children}
      <header className="geo-top gx-top">
        <button type="button" className="btn btn-secondary geo-close" onClick={onClose} aria-label="Close" data-testid={`${testId}-close`}>✕</button>
        {title}
      </header>
      <div className="gx-stage" ref={stageRef}>
        <ExploreMap map={map} marks={marks} selected={selected} onSelect={(id) => choose(id, 'map')} cover={cover} />
        <section
          className={`gx-sheet ${drag ? 'is-dragging' : ''} ${card ? 'is-card' : ''}`}
          style={wide ? undefined : { height }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onClickCapture={click}
          data-testid="geography-sheet"
          data-full={full || undefined}
          data-low={(!card && low) || undefined}
        >
          {!wide && (
            <button
              type="button"
              className="gx-handle"
              aria-label={card ? (full ? 'Show less' : 'Show more') : low ? 'Show the summary' : 'Full-screen map'}
              onClick={() => (card ? (full ? setFull(false) : more()) : setLow((v) => !v))}
              data-testid="geography-sheet-handle"
            >
              <span aria-hidden="true" />
            </button>
          )}
          <div
            className="gx-body"
            ref={bodyRef}
            style={{ touchAction: scrolls ? 'pan-y' : 'none', overflowY: scrolls || wide ? 'auto' : 'hidden', transform: drag?.dx ? `translateX(${drag.dx * 0.55}px)` : undefined, opacity: drag?.dx ? 1 - Math.min(0.5, Math.abs(drag.dx) / 500) : undefined }}
          >
            {card
              ? <PlaceCard card={card} round={round} full={full || wide} onCharacters={characters} onStep={step} onMore={more} onReveal={revealed} onClose={close} />
              : panel((id) => choose(id, 'chip'))}
          </div>
        </section>
      </div>
      <footer className="gx-footer">{footer}</footer>
    </div>
  );
}
