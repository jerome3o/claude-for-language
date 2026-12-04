/**
 * 🧭 Directions: the guide's map — a top-down SVG drawn from the same city data as the 3D view
 * (shared/directions/), north up. Labels in Chinese (pinyin + English on hover), the big landmark,
 * the target dot, where the walker started, the walker's live arrow (from the pose bus) and a ping
 * when they press 🆘. No three.js here: it works on a phone, and when WebGL doesn't.
 * Lazily loaded with the city data. docs/VIDEO_CALLS.md "In-call activities → Directions".
 */
import { memo, useEffect, useId, useMemo, useState } from 'react';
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
  const target = world.landmarks.find((l) => l.id === targetId) ?? null;
  const start = world.spawns.find((s) => s.id === startId) ?? null;
  const fs = Math.max(world.width, world.depth) / 34;
  return (
    <div className="dir-mapwrap" data-testid="directions-map">
      <svg className="dir-map" viewBox={`-4 -4 ${world.width + 8} ${world.depth + 8}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={`Map of ${city.name_en}`}>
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
