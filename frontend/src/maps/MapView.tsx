/**
 * 🌍 Map quiz — the map (docs/MAP_QUIZ.md). One country's outlines (shared/data/map-quiz/<id>.json) as SVG.
 * Pinch / ctrl-wheel (or the ＋ − buttons) to zoom, drag to pan once zoomed, double-tap or ⤢ to reset. Strokes,
 * labels and the rings around tiny places keep their screen size at any zoom.
 *
 * Stateless about the game: the caller says how each region looks (`marks`), what to label, which region a hint is on
 * (highlighted and shaken whenever `shakeKey` changes) and which one to bring into view (`focusId`, the Daily).
 * Memoised — typing in the box never redraws the map.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MapQuizCountry, MapQuizRegion } from '@shared/map-quiz';

export type RegionMark = 'unaided' | 'hinted' | 'missed' | 'extra' | 'target' | 'done-green' | 'done-yellow' | 'done-red';

export interface RegionLabel {
  text: string;
  sub?: string;
  /** Draw it even when it only half fits inside the region (the summary's missed names; zoom in for the rest). */
  force?: boolean;
}

export interface MapViewProps {
  country: MapQuizCountry;
  marks: Record<string, RegionMark>;
  labels?: Record<string, RegionLabel>;
  hintId?: string | null;
  shakeKey?: number;
  /** Bring this region into view (zoomed in, with some of its surroundings). */
  focusId?: string | null;
  /** Plain wheel zooms (the game screens fill the window, nothing to scroll). */
  wheelZoom?: boolean;
  className?: string;
  testId?: string;
}

type View = { x: number; y: number; w: number; h: number };

const MAX_ZOOM = 24;

/** A view that shows `box` (plus some of its surroundings) filling a screen box of the given aspect (height / width). */
function fitView(box: [number, number, number, number], frame: View, minShare: number, screenAspect: number): View {
  const [x0, y0, x1, y1] = box;
  // Visible on screen (meet): the width, and the width × the screen's aspect down — fit both, with room around it
  // (enough of the neighbours to know where you are), and never closer than `minShare` of the whole map.
  const w = Math.max((Math.max(x1 - x0, (y1 - y0) / Math.max(0.2, screenAspect))) * 2.2, frame.w * minShare);
  const h = w * (frame.h / frame.w);
  return clampView({ x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w, h }, frame);
}

function clampView(v: View, frame: View): View {
  const aspect = frame.h / frame.w;
  const w = Math.min(frame.w, Math.max(frame.w / MAX_ZOOM, v.w));
  const h = w * aspect;
  const x = Math.min(frame.w - w * 0.5, Math.max(-w * 0.5, v.x));
  const y = Math.min(frame.h - h * 0.5, Math.max(-h * 0.5, v.y));
  return w >= frame.w * 0.999 ? frame : { x, y, w, h };
}

function regionClass(r: MapQuizRegion, mark: RegionMark | undefined, hint: boolean): string {
  const cls = ['mq-region'];
  if (mark) cls.push(`is-${mark}`);
  if (r.optional && !mark) cls.push('is-optional');
  if (hint) cls.push('is-hint');
  return cls.join(' ');
}

function MapViewInner({ country, marks, labels = {}, hintId, shakeKey = 0, focusId, wheelZoom = false, className = '', testId = 'mq-map' }: MapViewProps) {
  const frame = useMemo<View>(() => ({ x: 0, y: 0, w: country.width, h: country.height }), [country]);
  const focusRegion = focusId ? country.regions.find((r) => r.id === focusId) ?? null : null;

  // The SVG's size on screen: labels and rings keep a readable pixel size at any zoom.
  const svgRef = useRef<SVGSVGElement>(null);
  const [px, setPx] = useState({ w: 400, h: 300 });
  const screenAspect = Math.round((px.h / Math.max(1, px.w)) * 20) / 20;
  const base = useMemo<View>(() => (focusRegion ? fitView(focusRegion.bbox, frame, 0.3, screenAspect) : frame), [focusRegion, frame, screenAspect]);
  const [view, setView] = useState<View>(base);
  useEffect(() => {
    setView(base);
  }, [base]);
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width) setPx({ w: r.width, h: r.height });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // preserveAspectRatio="xMidYMid meet": one map unit is the smaller of the two scales.
  const unit = Math.max(view.w / Math.max(1, px.w), view.h / Math.max(1, px.h));

  // ------------------------------------------------------------------ pinch / pan / wheel
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ view: View; dist: number; cx: number; cy: number } | null>(null);
  const lastTap = useRef(0);
  const viewRef = useRef(view);
  viewRef.current = view;

  /** A screen point → the map point under it, for a view (meet: the drawing is centred in the box). */
  const toMap = useCallback((clientX: number, clientY: number, v: View) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return { x: v.x + v.w / 2, y: v.y + v.h / 2 };
    const u = Math.max(v.w / rect.width, v.h / rect.height);
    return { x: v.x + v.w / 2 + (clientX - rect.left - rect.width / 2) * u, y: v.y + v.h / 2 + (clientY - rect.top - rect.height / 2) * u };
  }, []);

  const startGesture = () => {
    const pts = [...pointers.current.values()];
    if (pts.length === 0) {
      gesture.current = null;
      return;
    }
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const dist = pts.length > 1 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
    gesture.current = { view: viewRef.current, dist, cx, cy };
  };

  const zoomAround = useCallback((v: View, factor: number, at: { x: number; y: number }) => {
    const w = v.w * factor;
    const h = v.h * factor;
    return clampView({ x: at.x - ((at.x - v.x) * w) / v.w, y: at.y - ((at.y - v.y) * h) / v.h, w, h }, frame);
  }, [frame]);

  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    startGesture();
    if (pointers.current.size === 1) {
      const now = Date.now();
      if (now - lastTap.current < 300) setView(base);
      lastTap.current = now;
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    const pts = [...pointers.current.values()];
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    let factor = 1;
    if (pts.length > 1 && g.dist > 0) factor = g.dist / Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
    else if (g.view.w >= frame.w * 0.999) return; // not zoomed: nothing to pan
    // The map point under the gesture's start centre stays under the fingers' centre.
    const anchor = toMap(g.cx, g.cy, g.view);
    const zoomed = zoomAround(g.view, factor, anchor);
    const now = toMap(cx, cy, zoomed);
    setView(clampView({ ...zoomed, x: zoomed.x + (anchor.x - now.x), y: zoomed.y + (anchor.y - now.y) }, frame));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    startGesture();
  };

  // Wheel: a non-passive listener, so the page never scrolls / zooms under the map.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!wheelZoom && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const v = viewRef.current;
      setView(zoomAround(v, Math.exp(e.deltaY * 0.002), toMap(e.clientX, e.clientY, v)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [wheelZoom, zoomAround, toMap]);

  const zoomBy = (factor: number) => setView((v) => zoomAround(v, factor, { x: v.x + v.w / 2, y: v.y + v.h / 2 }));
  const zoomed = view.w < frame.w * 0.999;

  // ------------------------------------------------------------------ drawing
  const font = 12 * unit;
  const hintRegion = hintId ? country.regions.find((r) => r.id === hintId) ?? null : null;
  // Drawn last = on top: the hinted / target region's outline over its neighbours'.
  const ordered = useMemo(() => {
    const top = (r: MapQuizRegion) => (r.id === hintId || marks[r.id] === 'target' ? 1 : 0);
    return [...country.regions].sort((a, b) => top(a) - top(b));
  }, [country, hintId, marks]);

  const onScreen = (r: MapQuizRegion) => Math.min(r.bbox[2] - r.bbox[0], (r.bbox[3] - r.bbox[1]) * 2.2) / unit;
  const small = (r: MapQuizRegion) => Math.hypot(r.bbox[2] - r.bbox[0], r.bbox[3] - r.bbox[1]) / unit < 36;

  return (
    <div
      className={`mq-map ${zoomed ? 'is-zoomed' : ''} ${className}`}
      style={{ aspectRatio: `${country.width} / ${country.height}` }}
      data-testid={testId}
      data-zoomed={zoomed ? 'true' : 'false'}
    >
      <svg
        ref={svgRef}
        className="mq-map-svg"
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Map of ${country.name}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {country.insets && <path d={country.insets} className="mq-inset" vectorEffect="non-scaling-stroke" />}
        {ordered.map((r) => (
          <path
            key={r.id === hintId ? `${r.id}-${shakeKey}` : r.id}
            d={r.path}
            className={regionClass(r, marks[r.id], r.id === hintId)}
            vectorEffect="non-scaling-stroke"
            data-region={r.id}
            data-mark={marks[r.id] ?? 'none'}
            data-hint={r.id === hintId ? 'true' : undefined}
          />
        ))}
        {/* Tiny places (Moscow, D.C., Macau, Chandigarh) get a ring, so they can be seen and highlighted. */}
        {country.regions.filter((r) => r.dot).map((r) => (
          <circle
            key={`dot-${r.id}-${r.id === hintId ? shakeKey : 0}`}
            cx={r.label[0]}
            cy={r.label[1]}
            r={7 * unit}
            className={`mq-dot ${marks[r.id] ? `is-${marks[r.id]}` : ''} ${r.id === hintId ? 'is-hint' : ''} ${r.optional ? 'is-optional' : ''}`}
            strokeWidth={2 * unit}
            data-dot={r.id}
          />
        ))}
        {/* A small region being hinted / asked about also gets a pulsing ring, so the highlight can be seen. */}
        {[hintRegion, focusRegion].map((r, i) => r && !r.dot && small(r) && (
          <circle
            key={`ring-${i}-${r.id}-${shakeKey}`}
            cx={(r.bbox[0] + r.bbox[2]) / 2}
            cy={(r.bbox[1] + r.bbox[3]) / 2}
            r={20 * unit}
            className="mq-dot mq-ring is-hint"
            strokeWidth={2.5 * unit}
            data-testid={`${testId}-ring`}
          />
        ))}
        <g className="mq-labels" fontSize={font}>
          {country.regions.filter((r) => labels[r.id]).map((r) => {
            const l = labels[r.id];
            const longest = Math.max(Array.from(l.text).length * (/[\u3400-\u9fff]/.test(l.text) ? 1.05 : 0.58), l.sub ? Array.from(l.sub).length * 0.5 : 0);
            // A label goes where it fits; a forced one (the summary's missed names) is let off more lightly.
            if (!r.dot && onScreen(r) < longest * 12 * (l.force ? 0.45 : 0.8)) return null;
            const [x, y] = r.dot ? [r.label[0] + 10 * unit, r.label[1]] : r.label;
            return (
              <text key={`l-${r.id}`} x={x} y={y} textAnchor={r.dot ? 'start' : 'middle'} className={`mq-label ${marks[r.id] ? `is-${marks[r.id]}` : ''}`} data-label={r.id}>
                <tspan x={x} dy={l.sub ? -0.15 * font : 0.35 * font}>{l.text}</tspan>
                {l.sub && <tspan x={x} dy={1.05 * font} className="mq-label-sub" fontSize={font * 0.8}>{l.sub}</tspan>}
              </text>
            );
          })}
        </g>
      </svg>
      <div className="mq-map-tools">
        <button type="button" className="mq-map-tool" onClick={() => zoomBy(0.6)} aria-label="Zoom in" data-testid={`${testId}-zoom-in`}>＋</button>
        <button type="button" className="mq-map-tool" onClick={() => zoomBy(1 / 0.6)} aria-label="Zoom out" disabled={!zoomed}>−</button>
        {(zoomed || view !== base) && (
          <button type="button" className="mq-map-tool" onClick={() => setView(view === base ? frame : base)} aria-label="Show the whole map" data-testid={`${testId}-reset`}>⤢</button>
        )}
      </div>
    </div>
  );
}

export const MapView = memo(MapViewInner);
