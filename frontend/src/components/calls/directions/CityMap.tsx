/**
 * 🧭 Directions: the guide's map — a top-down SVG drawn from the same city data as the 3D view
 * (shared/directions/), north up. Labels in Chinese (pinyin + English on hover), the big landmark,
 * the target dot, where the walker started, the walker's live arrow (from the pose bus) and a ping
 * when they press 🆘. No three.js here: it works on a phone, and when WebGL doesn't. Pinch / drag /
 * the wheel / double-tap / ＋ − ⤢ zoom and pan it (a big city on a phone: labels readable).
 * Lazily loaded with the city data. docs/VIDEO_CALLS.md "In-call activities → Directions".
 */
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { poseRide } from '@shared/call-activities';
import { findCity } from '@shared/directions/cities';
import { CELL, compileCity, nearbyNotes, type CityDef, type CityWorld, type LandmarkIcon } from '@shared/directions/world';
import type { PoseBus, PoseSample } from './poseBus';

const ICON: Record<LandmarkIcon, string> = {
  shop: '🏪', bank: '🏦', metro: 'Ⓜ️', park: '🌳', light: '🚦', bridge: '🌉', hospital: '🏥', book: '📚', cafe: '☕', food: '🥟',
  bus: '🚌', temple: '⛩️', tree: '🌳', bike: '🚲', toilet: '🚻', fruit: '🍊', tea: '🍵', school: '🏫', tower: '🗼', tunnel: '🚇',
  stairs: '🪜', cinema: '🎬', hotel: '🏨', post: '📮', fountain: '⛲', gate: '🏮', pharmacy: '💊', market: '🥬', water: '🌊',
  roundabout: '🔄', wheel: '🎡', pavilion: '⛩️', library: '📖', pier: '⛴️', parking: '🅿️', milktea: '🧋', stall: '🏮', home: '🏢',
  kindergarten: '🧸', parcel: '📦', basketball: '🏀', noodles: '🍜', hotpot: '🍲', duck: '🦆', bar: '🍺', barber: '💈', repair: '🔧',
  well: '🪣', lake: '🌊', drum: '🥁', skyscraper: '🏙️', gym: '🏟️',
};

const FILL: Record<string, string> = {
  '.': '#e9e4da', r: '#7b8088', z: '#7b8088', p: '#f1ece2', a: '#cdc4b5', g: '#b5dc9c', t: '#b5dc9c', h: '#8fc47a',
  '~': '#8cc3ec', b: '#d8ccb8', x: '#c2bbb0', _: '#556070', '#': '#d4ccbf',
};

export interface CityMapProps {
  cityId: string;
  targetId: string | null;
  startId: string | null;
  poses: PoseBus;
  /** 🆘 count this round: the map pings when it goes up. */
  lost: number;
  /** "What's around the target" under the map. */
  notes?: boolean;
}

export default function CityMap({ cityId, targetId, startId, poses, lost, notes = true }: CityMapProps) {
  const city = findCity(cityId);
  const world = useMemo(() => (city ? compileCity(city) : null), [city]);
  if (!city || !world) return <p className="act-muted">This city isn’t available in this version of the app.</p>;
  return <CityMapInner city={city} world={world} targetId={targetId} startId={startId} poses={poses} lost={lost} notes={notes} />;
}

/** Zoom (≥ 1 = the whole city) and the centre of the view, in world units. */
interface MapView {
  z: number;
  cx: number;
  cy: number;
}
const MAX_ZOOM = 6;

/** Pan / pinch / wheel / double-tap zoom over an SVG whose full extent is `full` (pure maths + pointer bookkeeping). */
function useMapZoom(full: { x: number; y: number; w: number; h: number }) {
  const home: MapView = { z: 1, cx: full.x + full.w / 2, cy: full.y + full.h / 2 };
  const [view, setView] = useState<MapView>(home);
  const viewRef = useRef(view);
  viewRef.current = view;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);

  const clamp = useCallback((v: MapView): MapView => {
    const z = Math.max(1, Math.min(MAX_ZOOM, v.z));
    const w = full.w / z;
    const h = full.h / z;
    const cx = Math.max(full.x + w / 2, Math.min(full.x + full.w - w / 2, v.cx));
    const cy = Math.max(full.y + h / 2, Math.min(full.y + full.h - h / 2, v.cy));
    return { z, cx, cy };
  }, [full.x, full.y, full.w, full.h]);

  /** World units per CSS px and the svg's box (preserveAspectRatio meet: the content is centred). */
  const metrics = () => {
    const el = svgRef.current;
    const r = el?.getBoundingClientRect();
    if (!r || r.width <= 0 || r.height <= 0) return null;
    const v = viewRef.current;
    const s = Math.max(full.w / v.z / r.width, full.h / v.z / r.height);
    return { r, s };
  };
  /** Zoom by `f` keeping the world point under the screen point (px, py) where it is. */
  const zoomAt = (f: number, px?: number, py?: number) => {
    const m = metrics();
    const v = viewRef.current;
    if (!m) return;
    const ox = px === undefined ? 0 : px - (m.r.left + m.r.width / 2);
    const oy = py === undefined ? 0 : py - (m.r.top + m.r.height / 2);
    const wx = v.cx + ox * m.s;
    const wy = v.cy + oy * m.s;
    const z = Math.max(1, Math.min(MAX_ZOOM, v.z * f));
    const s2 = (m.s * v.z) / z;
    const next = clamp({ z, cx: wx - ox * s2, cy: wy - oy * s2 });
    viewRef.current = next;
    setView(next);
  };
  const panBy = (dx: number, dy: number) => {
    const m = metrics();
    if (!m) return;
    const v = viewRef.current;
    const next = clamp({ ...v, cx: v.cx - dx * m.s, cy: v.cy - dy * m.s });
    viewRef.current = next;
    setView(next);
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* gone */
    }
    // Double-tap / double-click: zoom in there.
    const now = performance.now();
    const t = lastTap.current;
    if (pointers.current.size === 1 && t && now - t.t < 320 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 30) {
      lastTap.current = null;
      zoomAt(2, e.clientX, e.clientY);
    } else lastTap.current = { t: now, x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const ps = pointers.current;
    const prev = ps.get(e.pointerId);
    if (!prev) return;
    if (ps.size === 1) {
      panBy(e.clientX - prev.x, e.clientY - prev.y);
      ps.set(e.pointerId, { x: e.clientX, y: e.clientY });
      return;
    }
    // Two fingers: pinch about their midpoint (and pan with it).
    const [a, b] = [...ps.entries()].slice(0, 2);
    const other = a[0] === e.pointerId ? b[1] : a[1];
    const d0 = Math.hypot(prev.x - other.x, prev.y - other.y);
    const d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    ps.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (d0 > 4 && d1 > 4) zoomAt(d1 / d0, (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
    panBy((e.clientX - prev.x) / 2, (e.clientY - prev.y) / 2);
  };
  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
  };
  const onWheel = (e: ReactWheelEvent<SVGSVGElement>) => {
    if (!Number.isFinite(e.deltaY) || e.deltaY === 0) return;
    zoomAt(Math.exp(-Math.max(-300, Math.min(300, e.deltaY)) * 0.002), e.clientX, e.clientY);
  };

  const w = full.w / view.z;
  const h = full.h / view.z;
  return {
    svgRef,
    view,
    viewBox: `${view.cx - w / 2} ${view.cy - h / 2} ${w} ${h}`,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onLostPointerCapture: onPointerUp, onWheel },
    zoomIn: () => zoomAt(1.6),
    zoomOut: () => zoomAt(1 / 1.6),
    reset: () => {
      viewRef.current = home;
      setView(home);
    },
  };
}

function CityMapInner({ city, world, targetId, startId, poses, lost, notes }: Required<Omit<CityMapProps, 'cityId'>> & { city: CityDef; world: CityWorld }) {
  const target = world.landmarks.find((l) => l.id === targetId) ?? null;
  const start = world.spawns.find((s) => s.id === startId) ?? null;
  const fs = Math.max(world.width, world.depth) / 34;
  const full = useMemo(() => ({ x: -4, y: -4, w: world.width + 8, h: world.depth + 8 }), [world]);
  const zoom = useMapZoom(full);
  return (
    <div className="dir-mapwrap" data-testid="directions-map">
      <div className="dir-mapbox">
      <svg
        ref={zoom.svgRef}
        className="dir-map"
        viewBox={zoom.viewBox}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Map of ${city.name_en}`}
        data-zoom={zoom.view.z.toFixed(2)}
        data-testid="directions-map-svg"
        {...zoom.handlers}
      >
        <StaticLayer city={city} world={world} fs={fs} />
        {start && (
          <g className="dir-start" transform={`translate(${start.x} ${start.z})`} data-testid="directions-map-start">
            <circle r={fs * 0.45} />
            <text y={fs * 0.32} fontSize={fs * 0.8} textAnchor="middle">起</text>
          </g>
        )}
        {target && (
          <g className="dir-target" transform={`translate(${target.x} ${target.z})`} data-testid="directions-map-target">
            <circle className="dir-target-ring" r={target.radius} />
            <circle className="dir-target-dot" r={fs * 0.42} />
          </g>
        )}
        <Walker poses={poses} start={start} lost={lost} fs={fs} />
        <g className="dir-north" transform={`translate(${world.width - fs * 1.2} ${fs * 1.2})`}>
          <circle r={fs * 1.05} />
          <text y={-fs * 0.05} fontSize={fs * 0.9} textAnchor="middle">北</text>
          <path d={`M0 ${-fs * 0.95} L${fs * 0.3} ${-fs * 0.5} L${-fs * 0.3} ${-fs * 0.5} Z`} />
        </g>
      </svg>
      <div className="dir-zoom" role="group" aria-label="Zoom the map">
        <button type="button" onClick={zoom.zoomIn} disabled={zoom.view.z >= MAX_ZOOM} aria-label="Zoom in" data-testid="directions-map-zoom-in">＋</button>
        <button type="button" onClick={zoom.zoomOut} disabled={zoom.view.z <= 1} aria-label="Zoom out" data-testid="directions-map-zoom-out">−</button>
        <button type="button" onClick={zoom.reset} disabled={zoom.view.z <= 1} aria-label="Show the whole city" data-testid="directions-map-fit">⤢</button>
      </div>
      </div>
      {notes && target && <Around world={world} targetId={target.id} />}
    </div>
  );
}

/** Everything that never moves (memoised: the walker's arrow re-renders alone). */
const StaticLayer = memo(function StaticLayer({ city, world, fs }: { city: CityDef; world: CityWorld; fs: number }) {
  const pid = useId().replace(/:/g, '');
  const runs: { x: number; z: number; w: number; c: string }[] = [];
  city.grid.forEach((row, z) => {
    let x = 0;
    while (x < row.length) {
      const c = row[x] >= 'A' && row[x] <= 'Z' ? '#' : row[x];
      let n = 1;
      while (x + n < row.length && (row[x + n] >= 'A' && row[x + n] <= 'Z' ? '#' : row[x + n]) === c) n++;
      runs.push({ x, z, w: n, c });
      x += n;
    }
  });
  const named = new Map(world.landmarks.filter((l) => l.label).map((l) => [l.id, l]));
  const byBuilding = new Map(city.landmarks.filter((l) => l.building).map((l) => [l.building!, l.id]));
  return (
    <g>
      <defs>
        <pattern id={`zebra${pid}`} width="1" height="1" patternUnits="userSpaceOnUse">
          <rect width="1" height="1" fill="#7b8088" />
          <rect width="0.5" height="1" fill="#f3f4f6" />
        </pattern>
        <pattern id={`steps${pid}`} width="0.8" height="0.8" patternUnits="userSpaceOnUse">
          <rect width="0.8" height="0.8" fill="#c9c1b3" />
          <rect width="0.8" height="0.25" fill="#8d877c" />
        </pattern>
      </defs>
      <rect x={-4} y={-4} width={world.width + 8} height={world.depth + 8} fill="#ddd6c9" />
      {runs.map((r, i) => (
        <rect key={i} x={r.x * CELL} y={r.z * CELL} width={r.w * CELL + 0.05} height={CELL + 0.05} fill={r.c === 'z' ? `url(#zebra${pid})` : FILL[r.c] ?? '#ddd'} />
      ))}
      {Object.entries(world.buildingRects).map(([letter, r]) => {
        const b = city.buildings[letter];
        const lid = byBuilding.get(letter);
        const l = lid ? named.get(lid) : undefined;
        return (
          <g key={letter}>
            <rect x={r[0] * CELL + 0.4} y={r[1] * CELL + 0.4} width={(r[2] - r[0]) * CELL - 0.8} height={(r[3] - r[1]) * CELL - 0.8} rx={0.8} fill={b?.sign?.bg ?? '#bbb'} fillOpacity={0.22} stroke={b?.sign?.bg ?? '#999'} strokeWidth={0.5} />
            {l && (
              <text x={((r[0] + r[2]) / 2) * CELL} y={((r[1] + r[3]) / 2) * CELL + fs * 0.35} fontSize={fs} textAnchor="middle" className="dir-map-label" data-testid="directions-map-label">
                <title>{`${l.zh} · ${l.pinyin} — ${l.en}`}</title>
                {l.zh}
              </text>
            )}
          </g>
        );
      })}
      {city.features.map((f, i) => {
        const [x0, z0, x1, z1] = f.rect.map((v) => v * CELL);
        const common = { x: x0, y: z0, width: x1 - x0, height: z1 - z0 };
        if (f.kind === 'stairs') return <rect key={i} {...common} fill={`url(#steps${pid})`} stroke="#57534e" strokeWidth={0.3} />;
        if (f.kind === 'deck') return <rect key={i} {...common} fill="#93c5fd" fillOpacity={0.85} stroke="#1d4ed8" strokeWidth={0.5} />;
        if (f.kind === 'platform') return <rect key={i} {...common} fill={f.color} fillOpacity={0.6} stroke="#78716c" strokeWidth={0.5} />;
        return <rect key={i} {...common} fill="none" stroke="#1e293b" strokeWidth={0.5} strokeDasharray="1.2 0.8" />;
      })}
      {city.props.map((p, i) => {
        const x = p.at[0] * CELL;
        const z = p.at[1] * CELL;
        if (p.kind === 'traffic_light') return <circle key={i} cx={x} cy={z} r={0.7} fill="#ef4444" stroke="#fff" strokeWidth={0.2} />;
        if (p.kind === 'tree') return <circle key={i} cx={x} cy={z} r={1.2} fill="#4d8f3c" fillOpacity={0.8} />;
        if (p.kind === 'bike') return <circle key={i} cx={x} cy={z} r={0.8} fill={p.color ?? '#333'} stroke="#fff" strokeWidth={0.2} />;
        if (p.kind === 'tower') return <circle key={i} cx={x} cy={z} r={4} fill="#fde68a" stroke="#b45309" strokeWidth={0.6} />;
        if (p.kind === 'fountain') return <circle key={i} cx={x} cy={z} r={2.4} fill="#bfdbfe" stroke="#64748b" strokeWidth={0.3} />;
        return null;
      })}
      {world.landmarks.filter((l) => l.label && !city.landmarks.find((d) => d.id === l.id)?.building).map((l) => {
        const beacon = l.id === city.beacon;
        return (
          <g key={l.id} transform={`translate(${l.x} ${l.z})`} className={beacon ? 'dir-beacon' : undefined}>
            <title>{`${l.zh} · ${l.pinyin} — ${l.en}`}</title>
            <text fontSize={fs * (beacon ? 1.5 : 1.05)} textAnchor="middle" y={fs * 0.35}>{ICON[l.icon] ?? '📍'}</text>
            <text fontSize={fs * (beacon ? 1.05 : 0.8)} textAnchor="middle" y={fs * (beacon ? 1.7 : 1.35)} className="dir-map-label small" data-testid="directions-map-label">{l.zh}</text>
          </g>
        );
      })}
    </g>
  );
});

function Walker({ poses, start, lost, fs }: { poses: PoseBus; start: { x: number; z: number; yaw: number } | null; lost: number; fs: number }) {
  const [s, setS] = useState<PoseSample | null>(poses.last);
  useEffect(() => poses.subscribe(setS), [poses]);
  const x = s ? s.p[0] : start?.x;
  const z = s ? s.p[2] : start?.z;
  const yaw = s ? s.p[3] : start?.yaw ?? 0;
  const under = s ? s.p[1] < -1 : false;
  const up = s ? s.p[1] > 1 : false;
  const ride = s ? poseRide(s.p) : null;
  if (x === undefined || z === undefined) return null;
  return (
    <g data-testid="directions-map-walker" data-x={x.toFixed(1)} data-z={z.toFixed(1)} data-ride={ride ?? 'walk'} transform={`translate(${x} ${z})`}>
      {lost > 0 && <circle key={lost} className="dir-lost-ping" r={fs * 2} data-testid="directions-map-lost" />}
      <g transform={`rotate(${(-yaw * 180) / Math.PI})`}>
        <path className={`dir-walker${under ? ' under' : ''}${up ? ' up' : ''}${ride ? ' riding' : ''}`} d={`M0 ${-fs * 0.95} L${fs * 0.62} ${fs * 0.6} L0 ${fs * 0.25} L${-fs * 0.62} ${fs * 0.6} Z`} />
      </g>
      {ride && (
        <g transform={`translate(${fs * 1.05} ${-fs * 0.9})`} data-testid="directions-map-ride">
          <circle r={fs * 0.72} className="dir-ride-badge" />
          <text y={fs * 0.3} fontSize={fs * 0.85} textAnchor="middle">{ride === 'bike' ? '🚲' : '🛵'}</text>
          <title>{ride === 'bike' ? 'On a bike (骑车)' : 'On an e-scooter (骑电动车)'}</title>
        </g>
      )}
      {(under || up) && (
        <text y={-fs * 1.2} fontSize={fs * 0.7} textAnchor="middle" className="dir-map-label small">{under ? '地下' : '天桥上'}</text>
      )}
    </g>
  );
}

function Around({ world, targetId }: { world: CityWorld; targetId: string }) {
  const notes = useMemo(() => nearbyNotes(world, targetId, 4), [world, targetId]);
  if (notes.length === 0) return null;
  return (
    <div className="dir-around" data-testid="directions-around">
      <span className="dir-around-head">What’s around the target</span>
      <ul>
        {notes.map((n) => (
          <li key={n.landmark.id} title={`${n.landmark.en} — ${n.dir.key.toUpperCase()}`}>
            <span className="dir-around-dir">{n.dir.zh}</span> {ICON[n.landmark.icon] ?? '📍'} <b>{n.landmark.zh}</b>{' '}
            <span className="dir-around-py">{n.landmark.pinyin}</span> <span className="dir-around-m">{n.meters} m</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
