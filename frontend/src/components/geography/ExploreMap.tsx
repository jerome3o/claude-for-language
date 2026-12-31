/**
 * 🗺️ The explorable map (docs/GEOGRAPHY.md "Explore") — after a round and from the hub: fills whatever room it is given,
 * drag to pan (it glides on), pinch / wheel / double-tap (hold and slide: down = in, up = out, as in Google
 * Maps) / ＋ − to zoom, tap a dot (the nearest one within reach wins) or
 * a province. Names appear as they fit, more as he zooms in. The chosen place glides to the middle of what the card
 * leaves open (`cover`), close enough in to tell a cluster's dots apart.
 *
 * All of the maths (camera, taps, labels) is shared/geography/explore.ts, the same in the Lab app.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CHINA_MAP, GEO_ZOOM_STEP, geoCameraBetween, geoCameraFor, geoClampCamera, geoFitScale, geoHomeCamera, geoLabelCorner, geoPlace,
  geoPlaceLabels, geoSlideZoom, geoTapPlace, geoToScreen, geoZoomAbout, geoZoomRange, type GeoCamera, type GeoExploreMap, type GeoLabelBox,
  type GeoViewport,
} from '@shared/geography';
import type { GeoMark } from './ChinaMapView';

export interface ExploreMapProps {
  map: GeoExploreMap;
  /** How each place looks (none = plain). */
  marks: Record<string, GeoMark>;
  selected: string | null;
  /** A tap: a place, or null for the empty map. */
  onSelect: (id: string | null) => void;
  /** What the sheet / side panel covers, in pixels. */
  cover: { bottom: number; left: number };
}

const FONT = 13;
const SUB = 10.5;
const ANIM_MS = 460;
/** A second tap this soon and this near makes it a double tap. */
const DOUBLE_MS = 300;
const DOUBLE_PX = 36;

/** A name's width: a character is as wide as the font, a letter about half. */
function textWidth(text: string, font: number): number {
  let w = 0;
  for (const ch of text) w += /[⺀-鿿豈-﫿]/u.test(ch) ? font : font * 0.56;
  return w;
}

/** The outlines never change while he moves about: drawn once, the browser scales them. */
const Regions = memo(function Regions({ areas, scope, marks, selected }: { areas: boolean; scope: string; marks: Record<string, GeoMark>; selected: string | null }) {
  const focus = !areas && CHINA_MAP.regions.some((r) => r.id === scope) ? scope : null;
  const list = [...CHINA_MAP.regions].sort((a, b) => Number(a.id === selected || a.id === focus) - Number(b.id === selected || b.id === focus));
  return (
    <g>
      {list.map((r) => {
        const m = areas ? marks[r.id] : undefined;
        return (
          <path
            key={r.id}
            d={r.path}
            vectorEffect="non-scaling-stroke"
            className={`geo-region ${m ? `is-${m}` : ''} ${focus ? (r.id === focus ? 'is-focus' : 'is-faded') : ''} ${areas && r.id === selected ? 'is-selected' : ''}`}
            data-region={areas ? r.id : undefined}
            data-mark={m ?? 'none'}
          />
        );
      })}
    </g>
  );
});

export function ExploreMap({ map, marks, selected, onSelect, cover }: ExploreMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setSize((s) => (s && Math.abs(s.w - r.width) < 1 && Math.abs(s.h - r.height) < 1 ? s : { w: r.width, h: r.height }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const view: GeoViewport = useMemo(
    () => ({ w: size?.w ?? 400, h: size?.h ?? 400, top: 0, right: 0, bottom: cover.bottom, left: cover.left }),
    [size, cover.bottom, cover.left],
  );
  const range = useMemo(() => geoZoomRange(map, view), [map, view]);
  const [cam, setCam] = useState<GeoCamera>(() => geoHomeCamera(map, view));
  const camRef = useRef(cam);
  const put = useCallback((c: GeoCamera) => {
    camRef.current = c;
    setCam(c);
  }, []);

  // ---------------------------------------------------------------- gliding
  const anim = useRef(0);
  const stop = useCallback(() => cancelAnimationFrame(anim.current), []);
  const glide = useCallback((to: GeoCamera, ms = ANIM_MS) => {
    cancelAnimationFrame(anim.current);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return put(to);
    const from = camRef.current;
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      put(t >= 1 ? to : geoCameraBetween(from, to, 1 - Math.pow(1 - t, 3)));
      if (t < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  }, [put]);
  useEffect(() => stop, [stop]);

  // The first look, and again when the room changes before he has touched it; a chosen place comes into the open part.
  const touched = useRef(false);
  const shown = useRef(false);
  useLayoutEffect(() => {
    if (!size) return;
    if (selected) {
      touched.current = true;
      glide(geoCameraFor(map, selected, camRef.current, view, range));
      shown.current = true;
      return;
    }
    if (!shown.current) put(geoHomeCamera(map, view));
    else if (!touched.current) glide(geoHomeCamera(map, view));
    shown.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, selected, map, view]);

  // ---------------------------------------------------------------- fingers
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ x: number; y: number; at: number; moved: boolean } | null>(null);
  const last = useRef<{ x: number; y: number; dist: number } | null>(null);
  const speed = useRef<{ vx: number; vy: number; at: number }>({ vx: 0, vy: 0, at: 0 });
  const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);
  const emptyTap = useRef(0);
  /** The second press of a double tap, where it went down: let go = zoom in, slide = zoom about it. */
  const second = useRef<{ x: number; y: number } | null>(null);
  /** The first tap opened a card where none was: a double tap is for zooming, so it closes again. */
  const opened = useRef(false);
  const doubled = () => {
    lastTap.current = null;
    touched.current = true;
    if (opened.current) onSelect(null);
    opened.current = false;
  };
  useEffect(() => () => window.clearTimeout(emptyTap.current), []);

  const at = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const middle = () => {
    const pts = [...fingers.current.values()];
    return {
      x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
      y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
      dist: pts.length > 1 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0,
    };
  };

  const down = (e: React.PointerEvent) => {
    stop();
    const p = at(e);
    fingers.current.set(e.pointerId, p);
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    if (fingers.current.size === 1) {
      start.current = { ...p, at: e.timeStamp, moved: false };
      const t = lastTap.current;
      second.current = t && e.timeStamp - t.at < DOUBLE_MS && Math.hypot(p.x - t.x, p.y - t.y) < DOUBLE_PX ? p : null;
      if (second.current) window.clearTimeout(emptyTap.current);
    } else {
      if (start.current) start.current.moved = true;
      second.current = null;
    }
    last.current = middle();
    speed.current = { vx: 0, vy: 0, at: e.timeStamp };
  };
  const move = (e: React.PointerEvent) => {
    if (!fingers.current.has(e.pointerId) || !last.current) return;
    const p = at(e);
    fingers.current.set(e.pointerId, p);
    const s = start.current;
    if (s && !s.moved) {
      if (Math.hypot(p.x - s.x, p.y - s.y) < 8) return;
      s.moved = true;
      if (second.current) doubled();
      last.current = middle(); // no jump by the slop
      return;
    }
    touched.current = true;
    const m = middle();
    if (second.current) {
      stop();
      put(geoZoomAbout(camRef.current, view, second.current.x, second.current.y, geoSlideZoom(m.y - last.current.y), range));
      last.current = m;
      return;
    }
    const f = m.dist > 0 && last.current.dist > 0 ? m.dist / last.current.dist : 1;
    put(geoZoomAbout(camRef.current, view, last.current.x, last.current.y, f, range, m.x, m.y));
    const dt = Math.max(1, e.timeStamp - speed.current.at);
    speed.current = {
      vx: 0.6 * speed.current.vx + (0.4 * (m.x - last.current.x)) / dt,
      vy: 0.6 * speed.current.vy + (0.4 * (m.y - last.current.y)) / dt,
      at: e.timeStamp,
    };
    last.current = m;
  };
  const up = (e: React.PointerEvent) => {
    if (!fingers.current.delete(e.pointerId)) return;
    const s = start.current;
    if (fingers.current.size > 0) {
      last.current = middle();
      return;
    }
    last.current = null;
    if (e.type === 'pointercancel') return;
    if (s?.moved) {
      if (second.current) return;
      // Let go while moving: it glides on.
      const v = speed.current;
      if (e.timeStamp - v.at < 60 && Math.hypot(v.vx, v.vy) > 0.25) {
        const c = camRef.current;
        glide(geoClampCamera({ ...c, cx: c.cx - (v.vx * 170) / c.scale, cy: c.cy - (v.vy * 170) / c.scale }, view, range), 520);
      }
      return;
    }
    if (!s) return;
    const p = at(e);
    window.clearTimeout(emptyTap.current);
    if (second.current) {
      doubled();
      glide(geoZoomAbout(camRef.current, view, p.x, p.y, GEO_ZOOM_STEP, range), 300);
      return;
    }
    lastTap.current = { ...p, at: e.timeStamp };
    const id = geoTapPlace(map, p.x, p.y, camRef.current, view);
    opened.current = !!id && !selected;
    if (id) onSelect(id);
    // The empty map closes the card — unless it is the first half of a double-tap.
    else emptyTap.current = window.setTimeout(() => onSelect(null), 280);
  };

  // React's wheel listener is passive: the page must not scroll (or the browser zoom) under the map.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      stop();
      touched.current = true;
      const r = el.getBoundingClientRect();
      const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0022));
      put(geoZoomAbout(camRef.current, view, e.clientX - r.left, e.clientY - r.top, f, range));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [view, range, put, stop]);

  const zoom = (factor: number) => {
    touched.current = true;
    const x = view.left + (view.w - view.left) / 2;
    const y = (view.h - view.bottom) / 2;
    glide(geoZoomAbout(camRef.current, view, x, y, factor, range), 260);
  };
  const home = geoHomeCamera(map, view);
  const away = Math.abs(cam.scale / home.scale - 1) > 0.02 || Math.hypot(cam.cx - home.cx, cam.cy - home.cy) * cam.scale > 12;

  // ---------------------------------------------------------------- dots and names, in screen pixels
  const close = cam.scale > geoFitScale(map.home, view, map.pad) * 2;
  const dots = map.points.map((p) => ({ id: p.id, ...geoToScreen(p.x, p.y, cam, view), m: marks[p.id] }));
  const radius = (id: string, m?: GeoMark) => (id === selected ? 8 : m ? 5.5 : 5);
  const rankOf = (id: string) => (id === selected ? 0 : marks[id] === 'missed' ? 1 : marks[id] === 'hinted' ? 2 : 3);
  const names: Array<GeoLabelBox & { text: string; sub: string | null; fs: number }> = [];
  const name = (id: string, x: number, y: number, r: number, centre: boolean) => {
    const p = geoPlace(id);
    if (!p || x < -40 || y < -40 || x > view.w + 40 || y > view.h + 40) return;
    const sub = id === selected || marks[id] === 'missed' || close ? p.pinyin : null;
    const fs = id === selected ? FONT + 2 : FONT;
    const w = Math.max(textWidth(p.hanzi, fs), sub ? textWidth(sub, SUB) : 0) + 2;
    names.push({ id, x, y, r, w, h: fs * 1.15 + (sub ? SUB * 1.2 : 0), rank: rankOf(id), centre, text: p.hanzi, sub, fs });
  };
  for (const d of dots) name(d.id, d.x, d.y, d.id === selected ? 15 : map.areas ? 7 : radius(d.id, d.m), false);
  for (const r of CHINA_MAP.regions) {
    if (r.dot || (!map.areas && (!close || r.id === map.scope))) continue;
    const s = geoToScreen(r.label[0], r.label[1], cam, view);
    if (map.areas) name(r.id, s.x, s.y, 0, true);
    // Close in on the dots: the provinces' names, faintly, so he knows where he is.
    else if (s.x > 0 && s.y > 0 && s.x < view.w && s.y < view.h) {
      names.push({ id: `area:${r.id}`, x: s.x, y: s.y, r: 0, w: [...r.hanzi].length * 20, h: 20, rank: 9, centre: true, text: r.hanzi, sub: null, fs: 15 });
    }
  }
  const sides = geoPlaceLabels(names);
  const vw = view.w / cam.scale;
  const vh = view.h / cam.scale;

  return (
    <div
      ref={box}
      className="gx-map"
      data-testid="geography-explore-map"
      data-zoom={(cam.scale / home.scale).toFixed(2)}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <svg className="gx-land" viewBox={`${cam.cx - vw / 2} ${cam.cy - vh / 2} ${vw} ${vh}`} preserveAspectRatio="none" aria-hidden="true">
        <Regions areas={map.areas} scope={map.scope} marks={marks} selected={map.areas ? selected : null} />
      </svg>
      <svg className="gx-dots" role="img" aria-label="Map — tap a place">
        {[...dots].sort((a, b) => rankOf(b.id) - rankOf(a.id)).map((d) => (
          <g key={d.id} transform={`translate(${d.x.toFixed(1)} ${d.y.toFixed(1)})`}>
            {d.id === selected && <circle r={15} className="gx-halo" />}
            <circle
              r={map.areas ? 7 : radius(d.id, d.m)}
              className={map.areas ? `geo-dot ${d.m ? `is-${d.m}` : ''}` : `geo-city is-stage ${d.m ? `is-${d.m}` : ''} ${d.id === selected ? 'is-selected' : ''}`}
              data-city={d.id}
              data-mark={d.m ?? 'none'}
              data-selected={d.id === selected || undefined}
            />
          </g>
        ))}
        {names.map((n) => {
          const side = sides.get(n.id);
          if (!side) return null;
          const c = geoLabelCorner(n, side);
          const anchor = side.toLowerCase().endsWith('right') ? 'start' : side.toLowerCase().endsWith('left') ? 'end' : 'middle';
          const x = anchor === 'start' ? c.x : anchor === 'end' ? c.x + n.w : c.x + n.w / 2;
          return (
            <text key={n.id} x={x.toFixed(1)} y={(c.y + n.fs * 0.95).toFixed(1)} textAnchor={anchor} fontSize={n.fs} className={`geo-label ${marks[n.id] === 'missed' ? 'is-missed' : ''} ${n.id === selected ? 'is-selected' : ''} ${n.rank === 9 ? 'is-area' : ''}`} data-label={n.id}>
              {n.text}
              {n.sub && <tspan x={x.toFixed(1)} dy={SUB * 1.15} fontSize={SUB} className="geo-label-sub">{n.sub}</tspan>}
            </text>
          );
        })}
      </svg>
      <div className="gx-zoom" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" onClick={() => zoom(GEO_ZOOM_STEP)} disabled={cam.scale >= range.max * 0.999} aria-label="Zoom in" data-testid="geography-zoom-in">＋</button>
        <button type="button" onClick={() => zoom(1 / GEO_ZOOM_STEP)} disabled={cam.scale <= range.min * 1.001} aria-label="Zoom out" data-testid="geography-zoom-out">−</button>
        {away && !selected && (
          <button type="button" onClick={() => { touched.current = false; glide(home); }} aria-label="Show the whole map" data-testid="geography-zoom-reset">⤢</button>
        )}
      </div>
    </div>
  );
}
