/**
 * 🗺️ The China map (docs/GEOGRAPHY.md): the 34 outlines from shared/data/geography/china-map.json drawn as SVG, the
 * same paths the Lab app draws on its Canvas. The provinces show all of China; a national-dots stage (`dots`: the major
 * cities, the second tier, the capitals) draws all of China opened on the stage's `frame` with a dot at each city; a
 * province's cities zoom to it (its neighbours faded) with its cities as dots. Pinch / wheel to zoom, drag to pan once
 * zoomed, double-tap to reset.
 *
 * Stateless about the game: the caller says what each place looks like (`marks`), which place a hint is on (it is
 * highlighted and shaken whenever `shakeKey` changes) and what to label.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CHINA_MAP, type GeoRegion } from '@shared/geography';
import type { GeoSpot } from '@shared/call-activities/geography';
import './ChinaMapView.css';

export type GeoMark = 'unaided' | 'hinted' | 'missed';

export interface GeoLabel {
  text: string;
  /** A second, smaller line (pinyin on the end screen). */
  sub?: string;
}

export interface ChinaMapViewProps {
  /** null = all of China; a province id = zoomed to it with its cities. */
  focus: string | null;
  /**
   * A national-dots stage: one dot per place (a city, or a municipality's centre), not split by province. The regions
   * are only the background then (never marked); marks, labels, the hint and taps go to the dots.
   */
  dots?: ReadonlyArray<{ id: string; x: number; y: number }>;
  /** Where the map opens ([minX, minY, maxX, maxY] in the map's frame): a national stage's box. */
  frame?: readonly [number, number, number, number] | null;
  marks: Record<string, GeoMark>;
  labels: Record<string, GeoLabel>;
  /** The place a hint is on. */
  hintId?: string | null;
  /** Changes on every hint press: the hinted place shakes again. */
  shakeKey?: number;
  /** Fade everything but these (hub: the open city rounds). */
  className?: string;
  ariaLabel?: string;
  testId?: string;
  /** Places can be tapped (in a call: the guide's pick, the reveal's look-up). A drag / pinch never counts as a tap. */
  onPlaceTap?: (id: string) => void;
  /**
   * 🗺️ In a call, the namer's hint: where the hinted place is, without its id (an outline, or a point) — highlighted and
   * shaken like `hintId` (shared/call-activities/geography.ts `geoCallViewFor`).
   */
  spot?: GeoSpot | null;
  /** In a call, the "neighbours" clue: places to outline (named ones by id; `nearSpots` the others, as outlines). */
  near?: string[];
  nearSpots?: GeoSpot[];
  /**
   * 🗺️ In a call, the NAMER's map: a place with no mark (not named yet) is drawn with no id anywhere in the DOM
   * (no data-region / data-city / data-dot) — else the highlighted outline (`spot`, byte-identical path data) could be
   * looked up in DevTools. Named places keep theirs. The guide's map and the solo game don't set it.
   */
  anonymous?: boolean;
  /** A practice round: only these places are asked for — the others are drawn faint. */
  only?: readonly string[];
}

type View = { x: number; y: number; w: number; h: number };

/** The bounding box of path data in this map's form (M x y l dx dy … z): [minX, minY, maxX, maxY]. */
function pathBox(d: string): [number, number, number, number] | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const sub of d.split('M').filter(Boolean)) {
    const nums = sub.replace(/[lz]/g, ' ').replace(/-/g, ' -').trim().split(/\s+/).map(Number);
    let x = nums[0];
    let y = nums[1];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      if (i > 0) {
        x += nums[i];
        y += nums[i + 1];
      }
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  return Number.isFinite(minX) ? [minX, minY, maxX, maxY] : null;
}

const FULL: View = { x: 0, y: 0, w: CHINA_MAP.width, h: CHINA_MAP.height };

function focusView(box: readonly [number, number, number, number] | null): View {
  if (!box) return FULL;
  const [x0, y0, x1, y1] = box;
  const w = x1 - x0;
  const h = y1 - y0;
  const pad = Math.max(w, h) * 0.12 + 2;
  // Widen the box to the map's own shape, so the drawing always fills the same frame (no letterboxing).
  const aspect = CHINA_MAP.height / CHINA_MAP.width;
  let vw = w + 2 * pad;
  let vh = h + 2 * pad;
  if (vh / vw > aspect) vw = vh / aspect;
  else vh = vw * aspect;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  return { x: cx - vw / 2, y: cy - vh / 2, w: vw, h: vh };
}

/** Keeps the view inside the frame and between the start view and 8× zoom. */
function clampView(v: View, base: View): View {
  const aspect = base.h / base.w;
  const w = Math.min(base.w * 1.0, Math.max(base.w / 8, v.w));
  const h = w * aspect;
  const minX = Math.min(base.x, 0) - w * 0.1;
  const minY = Math.min(base.y, 0) - h * 0.1;
  const maxX = Math.max(base.x + base.w, CHINA_MAP.width) - w * 0.9;
  const maxY = Math.max(base.y + base.h, CHINA_MAP.height) - h * 0.9;
  return { x: Math.min(maxX, Math.max(minX, v.x)), y: Math.min(maxY, Math.max(minY, v.y)), w, h };
}

/**
 * Where each labelled dot's name goes ('right' / 'left' of the dot), greedily: no two names overlap on screen; one that
 * fits neither side is left out. `unit` = map units per pixel.
 */
export function placeDotLabels(
  dots: ReadonlyArray<{ id: string; x: number; y: number }>,
  labels: Record<string, GeoLabel>,
  marks: Record<string, GeoMark>,
  unit: number,
  fontPx: number,
): Map<string, 'right' | 'left'> {
  const out = new Map<string, 'right' | 'left'>();
  const boxes: Array<[number, number, number, number]> = [];
  const order = dots.filter((d) => labels[d.id]).sort((a, b) => Number(marks[b.id] === 'missed') - Number(marks[a.id] === 'missed'));
  // The dots themselves are obstacles too (a name over another dot hides it).
  const dotBoxes = dots.map((d): [number, number, number, number] => [d.x - 4 * unit, d.y - 4 * unit, d.x + 4 * unit, d.y + 4 * unit]);
  const hits = (b: [number, number, number, number], self: { x: number; y: number }) =>
    boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) ||
    dotBoxes.some((o) => !(o[0] < self.x && o[2] > self.x && o[1] < self.y && o[3] > self.y) && b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
  for (const d of order) {
    const l = labels[d.id];
    const w = (Math.max(1, [...l.text].length) * fontPx + 2) * unit;
    const lines = l.sub ? 2.1 : 1.1;
    const h = fontPx * lines * unit;
    const y0 = d.y - (l.sub ? 0.55 * fontPx : 0.55 * fontPx) * unit;
    const right: [number, number, number, number] = [d.x + 7 * unit, y0, d.x + 7 * unit + w, y0 + h];
    const left: [number, number, number, number] = [d.x - 7 * unit - w, y0, d.x - 7 * unit, y0 + h];
    if (!hits(right, d)) {
      out.set(d.id, 'right');
      boxes.push(right);
    } else if (!hits(left, d)) {
      out.set(d.id, 'left');
      boxes.push(left);
    }
  }
  return out;
}

export function ChinaMapView({ focus, dots, frame, marks, labels, hintId, shakeKey = 0, className = '', ariaLabel, testId = 'china-map', onPlaceTap, spot, near, nearSpots, anonymous = false, only }: ChinaMapViewProps) {
  const dotMode = !!dots;
  /** A place's id for the DOM, or nothing (the namer's map: only named places carry one). */
  const domId = (id: string): string | undefined => (anonymous && !marks[id] ? undefined : id);
  const region = focus ? CHINA_MAP.regions.find((r) => r.id === focus) ?? null : null;
  const frameKey = frame ? frame.join(',') : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const base = useMemo(() => focusView(region ? region.bbox : frame ?? null), [region, frameKey]);
  const [view, setView] = useState<View>(base);
  useEffect(() => {
    setView(base);
  }, [base]);

  // The SVG's on-screen width, so labels and dots keep a readable pixel size at any zoom.
  const svgRef = useRef<SVGSVGElement>(null);
  const [pxWidth, setPxWidth] = useState(400);
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const measure = () => setPxWidth(el.getBoundingClientRect().width || 400);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const unit = view.w / Math.max(1, pxWidth); // map units per screen pixel

  // ---------------------------------------------------------------- pinch / pan / wheel
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ view: View; dist: number; cx: number; cy: number } | null>(null);
  const lastTap = useRef(0);
  // Where the pointer went down and how far it travelled: a drag or a pinch is not a tap on a place.
  const downAt = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const tap = (id: string) => (e: React.MouseEvent) => {
    if (!onPlaceTap || downAt.current?.moved) return;
    e.stopPropagation();
    onPlaceTap(id);
  };

  const toMap = useCallback((clientX: number, clientY: number, v: View) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return { x: v.x + v.w / 2, y: v.y + v.h / 2 };
    return { x: v.x + ((clientX - rect.left) / rect.width) * v.w, y: v.y + ((clientY - rect.top) / rect.height) * v.h };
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
    gesture.current = { view, dist, cx, cy };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    downAt.current = pointers.current.size === 1 ? { x: e.clientX, y: e.clientY, moved: false } : { x: e.clientX, y: e.clientY, moved: true };
    // Capturing would retarget the click to the svg: only while zoomable gestures need it (not for a tap on a place).
    if (!onPlaceTap) (e.target as Element).setPointerCapture?.(e.pointerId);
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
    if (downAt.current && Math.hypot(e.clientX - downAt.current.x, e.clientY - downAt.current.y) > 8) downAt.current.moved = true;
    const g = gesture.current;
    const pts = [...pointers.current.values()];
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    let w = g.view.w;
    if (pts.length > 1 && g.dist > 0) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      w = g.view.w * (g.dist / Math.max(1, dist));
    } else if (g.view.w >= base.w * 0.999) {
      return; // not zoomed: a one-finger drag scrolls the page
    }
    const h = w * (base.h / base.w);
    // The map point under the gesture's start centre stays under the fingers' centre.
    const ax = g.view.x + ((g.cx - rect.left) / rect.width) * g.view.w;
    const ay = g.view.y + ((g.cy - rect.top) / rect.height) * g.view.h;
    const x = ax - ((cx - rect.left) / rect.width) * w;
    const y = ay - ((cy - rect.top) / rect.height) * h;
    setView(clampView({ x, y, w, h }, base));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    startGesture();
  };

  const onWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 1) return;
    const f = Math.exp(e.deltaY * 0.002);
    const p = toMap(e.clientX, e.clientY, view);
    const w = view.w * f;
    const h = w * (base.h / base.w);
    setView(clampView({ x: p.x - ((p.x - view.x) * w) / view.w, y: p.y - ((p.y - view.y) * h) / view.h, w, h }, base));
  };

  const zoomed = view.w < base.w * 0.999;

  // ---------------------------------------------------------------- drawing
  const fontPx = 12;
  const font = fontPx * unit;
  const regionClass = (r: GeoRegion) => {
    const m = dotMode ? undefined : marks[r.id];
    const cls = ['geo-region'];
    if (focus && r.id !== focus) cls.push('is-faded');
    if (focus && r.id === focus) cls.push('is-focus');
    if (!focus && !dotMode && only && !only.includes(r.id)) cls.push('is-faded');
    if (m) cls.push(`is-${m}`);
    if (!dotMode && hintId === r.id) cls.push('is-hint');
    if (near?.includes(r.id)) cls.push('is-near');
    return cls.join(' ');
  };

  // Drawn last = on top: the focused province, then the hinted place (its blue outline over the neighbours').
  const regions = [...CHINA_MAP.regions].sort((a, b) => (a.id === hintId ? 2 : a.id === focus ? 1 : 0) - (b.id === hintId ? 2 : b.id === focus ? 1 : 0));
  // A province's cities, or a national stage's dots (the named on top, the hinted last).
  const other = (id: string) => !!only && !only.includes(id);
  const rank = (id: string) => (id === hintId ? 3 : marks[id] ? 2 : other(id) ? 0 : 1);
  const cities: ReadonlyArray<{ id: string; x: number; y: number; bonus?: boolean }> = dots
    ? [...dots].sort((a, b) => rank(a.id) - rank(b.id))
    : region ? region.cities : [];
  const hintRegion = hintId && !dotMode ? CHINA_MAP.regions.find((r) => r.id === hintId) ?? null : null;
  // A national stage's labels: the dots sit close together, so a label that would cover another goes to the dot's left,
  // else it is left out (the dot keeps its colour; pinch-zoom shows it). The missed first, then the stage's order.
  const dotPlaces = dotMode ? placeDotLabels(dots!, labels, marks, unit, fontPx) : null;

  return (
    <div className={`geo-map ${zoomed ? 'is-zoomed' : ''} ${className}`} data-testid={testId}>
      <svg
        ref={svgRef}
        className="geo-map-svg"
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        role="img"
        aria-label={ariaLabel ?? (region ? `Map of ${region.hanzi}` : 'Map of China')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        style={{ touchAction: zoomed ? 'none' : 'pan-y' }}
      >
        <g strokeWidth={0.8 * unit}>
          {regions.map((r) => (
            <path
              key={hintId === r.id ? `${r.id}-${shakeKey}` : r.id}
              d={r.path}
              className={regionClass(r)}
              data-region={dotMode ? undefined : domId(r.id)}
              data-mark={dotMode ? 'none' : marks[r.id] ?? 'none'}
              data-hint={!dotMode && hintId === r.id ? 'true' : undefined}
              onClick={onPlaceTap && !focus ? tap(r.id) : undefined}
              style={onPlaceTap && !focus ? { cursor: 'pointer' } : undefined}
            />
          ))}
        </g>
        {/* Tiny places (香港, 澳门) get a ring so they can be seen and highlighted. */}
        {!focus && !dotMode && regions.filter((r) => r.dot && (!only || only.includes(r.id))).map((r) => (
          <circle
            key={`dot-${r.id}-${hintId === r.id ? shakeKey : 0}`}
            cx={r.label[0]}
            cy={r.label[1]}
            r={7 * unit}
            className={`geo-dot ${marks[r.id] ? `is-${marks[r.id]}` : ''} ${hintId === r.id ? 'is-hint' : ''}`}
            strokeWidth={1.4 * unit}
            data-dot={domId(r.id)}
            onClick={onPlaceTap ? tap(r.id) : undefined}
            style={onPlaceTap ? { cursor: 'pointer', pointerEvents: 'all' } : undefined}
          />
        ))}
        {/* A small place being hinted at (上海, 天津…) also gets a pulsing ring, so the highlight can be seen. */}
        {!focus && hintRegion && !hintRegion.dot && Math.hypot(hintRegion.bbox[2] - hintRegion.bbox[0], hintRegion.bbox[3] - hintRegion.bbox[1]) / unit < 48 && (
          <circle
            key={`ring-${hintRegion.id}-${shakeKey}`}
            cx={(hintRegion.bbox[0] + hintRegion.bbox[2]) / 2}
            cy={(hintRegion.bbox[1] + hintRegion.bbox[3]) / 2}
            r={18 * unit}
            className="geo-dot geo-hint-ring is-hint"
            strokeWidth={2 * unit}
            data-testid={`${testId}-hint-ring`}
          />
        )}
        {/* 🗺️ In a call: the namer's neighbour outlines, then the hinted place (no id — an outline or a point). */}
        {(nearSpots ?? []).filter((n) => n.path).map((n, i) => (
          <path key={`near-${i}`} d={n.path} className="geo-region geo-spot-near is-near" strokeWidth={1.6 * unit} data-testid={`${testId}-near`} />
        ))}
        {spot?.path && !spot.dot && (
          <path key={`spot-${shakeKey}`} d={spot.path} className="geo-region geo-spot is-hint" strokeWidth={0.8 * unit} data-testid={`${testId}-spot`} />
        )}
        {spot && (spot.dot || !spot.path) && (
          <circle
            key={`spot-dot-${shakeKey}`}
            cx={spot.x}
            cy={spot.y}
            r={(spot.dot ? 7 : 7) * unit}
            className={spot.dot ? 'geo-dot is-hint' : 'geo-city is-hint'}
            strokeWidth={1.4 * unit}
            data-testid={`${testId}-spot`}
          />
        )}
        {spot?.path && !spot.dot && !focus && (() => {
          // A small place (上海, 天津…): a pulsing ring too, so the highlight can be seen.
          const b = pathBox(spot.path);
          return b && Math.hypot(b[2] - b[0], b[3] - b[1]) / unit < 48 ? (
            <circle key={`spot-ring-${shakeKey}`} cx={(b[0] + b[2]) / 2} cy={(b[1] + b[3]) / 2} r={18 * unit} className="geo-dot geo-hint-ring is-hint" strokeWidth={2 * unit} />
          ) : null;
        })()}
        {cities.map((c) => {
          const m = marks[c.id];
          const hint = hintId === c.id;
          return (
            <circle
              key={hint ? `${c.id}-${shakeKey}` : c.id}
              cx={c.x}
              cy={c.y}
              r={(hint ? 7 : other(c.id) ? 2 : dotMode ? (m ? 4.5 : only ? 5 : 3.6) : m ? 5.5 : 4.5) * unit}
              strokeWidth={1.4 * unit}
              className={`geo-city ${m ? `is-${m}` : ''} ${hint ? 'is-hint' : ''} ${c.bonus ? 'is-bonus' : ''} ${dotMode ? 'is-stage' : ''} ${other(c.id) ? 'is-other' : ''}`}
              data-city={domId(c.id)}
              data-mark={m ?? 'none'}
              onClick={onPlaceTap ? tap(c.id) : undefined}
              style={onPlaceTap ? { cursor: 'pointer' } : undefined}
            />
          );
        })}
        {/* A national stage's hinted dot (or the namer's spot in a call) gets a pulsing ring: the dots sit close together. */}
        {dotMode && (() => {
          const at = hintId ? dots!.find((d) => d.id === hintId) : spot && !spot.path ? spot : null;
          return at ? (
            <circle key={`stage-ring-${shakeKey}`} cx={at.x} cy={at.y} r={15 * unit} className="geo-dot geo-hint-ring is-hint" strokeWidth={2 * unit} data-testid={`${testId}-hint-ring`} />
          ) : null;
        })()}
        <g className="geo-labels" fontSize={font}>
          {!focus && !dotMode && regions.filter((r) => labels[r.id]).map((r) => {
            const l = labels[r.id];
            const [x, y] = r.dot ? [r.label[0] + 9 * unit, r.label[1]] : r.label;
            return (
              <text key={`l-${r.id}`} x={x} y={y} textAnchor={r.dot ? 'start' : 'middle'} className={`geo-label ${marks[r.id] ? `is-${marks[r.id]}` : ''}`}>
                <tspan x={x} dy={l.sub ? -0.15 * font : 0.35 * font}>{l.text}</tspan>
                {l.sub && <tspan x={x} dy={1.05 * font} className="geo-label-sub" fontSize={font * 0.78}>{l.sub}</tspan>}
              </text>
            );
          })}
          {cities.filter((c) => labels[c.id] && (!dotPlaces || dotPlaces.has(c.id))).map((c) => {
            const l = labels[c.id];
            const left = dotPlaces?.get(c.id) === 'left';
            const x = left ? c.x - 8 * unit : c.x + 8 * unit;
            return (
              <text key={`l-${c.id}`} x={x} y={c.y} textAnchor={left ? 'end' : undefined} className={`geo-label ${marks[c.id] ? `is-${marks[c.id]}` : ''}`}>
                <tspan x={x} dy={l.sub ? -0.1 * font : 0.35 * font}>{l.text}</tspan>
                {l.sub && <tspan x={x} dy={1.05 * font} className="geo-label-sub" fontSize={font * 0.78}>{l.sub}</tspan>}
              </text>
            );
          })}
        </g>
      </svg>
      {zoomed && (
        <button type="button" className="geo-map-reset" onClick={() => setView(base)} data-testid={`${testId}-reset`} aria-label="Show the whole map">
          ⤢
        </button>
      )}
    </div>
  );
}
