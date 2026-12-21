/**
 * 🀄 The table itself (docs/MAHJONG.md "The table"): a square felt table seen from above, drawn as ONE SVG from
 * `tableGeometry` (shared/mahjong/geometry.ts) — the wall two high round four sides, broken where the dice say and
 * shrinking tile by tile; each player's hand standing on its side with the melds at their right; rivers in rows of 6;
 * the dice and the seat winds in the middle. Tiles slide (wall → hand, hand → river, river → meld) — not physics,
 * just the move from where it was to where it is now; `prefers-reduced-motion` turns that off. Tap any face-up
 * tile on the table for its name. Seat names, scores and the speech bubbles sit over it in HTML.
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  TABLE_SIZE,
  TILE_CODES,
  tableGeometry,
  type MahjongTableEvent,
  type MahjongView,
  type Pt,
  type TableGeometry,
  type TableTile,
  type Tile,
} from '@shared/mahjong';
import { Face, TILE_BACK, TILE_BACK_EDGE, TILE_BACK_LINE, TILE_IVORY, TILE_IVORY_EDGE } from './MahjongTile';

const WIND = ['东', '南', '西', '北'];

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Symbols every tile on the table is drawn from (one <use> per tile keeps the SVG light). */
const Defs = memo(function Defs() {
  return (
    <defs>
      <radialGradient id="mj-felt-g" cx="50%" cy="46%" r="70%">
        <stop offset="0%" stopColor="var(--mj-felt-hi, #2a7656)" />
        <stop offset="70%" stopColor="var(--mj-felt, #1e5c45)" />
        <stop offset="100%" stopColor="var(--mj-felt-2, #143f2f)" />
      </radialGradient>
      <linearGradient id="mj-rim-g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#8a5a2b" />
        <stop offset="50%" stopColor="#6b4220" />
        <stop offset="100%" stopColor="#4e2f15" />
      </linearGradient>
      <pattern id="mj-felt-weave" width="6" height="6" patternUnits="userSpaceOnUse">
        <path d="M0 6 L6 0" stroke="rgba(255,255,255,0.035)" strokeWidth="1" />
      </pattern>
      {/* Face up: ivory face, its edge, the coloured back under it. */}
      <symbol id="mj-up" viewBox="0 0 60 80" preserveAspectRatio="none">
        <rect x={1} y={6} width={58} height={73} rx={7} fill={TILE_BACK} />
        <rect x={1} y={3} width={58} height={74} rx={7} fill={TILE_IVORY_EDGE} />
        <rect x={1} y={1} width={58} height={72} rx={7} fill={TILE_IVORY} stroke="rgba(0,0,0,0.2)" strokeWidth={1} />
      </symbol>
      {/* Face down, lying (the wall, a hidden kong): the back on top, the ivory body showing at its edge. */}
      <symbol id="mj-down" viewBox="0 0 60 80" preserveAspectRatio="none">
        <rect x={1} y={4} width={58} height={75} rx={7} fill={TILE_IVORY_EDGE} />
        <rect x={1} y={1} width={58} height={73} rx={7} fill={TILE_BACK} stroke={TILE_BACK_EDGE} strokeWidth={1.5} />
        <rect x={8} y={8} width={44} height={59} rx={4} fill="none" stroke={TILE_BACK_LINE} strokeWidth={1.6} opacity={0.7} />
      </symbol>
      {/* Standing on its side, seen from above and behind: the ivory top edge, the back facing me. */}
      <symbol id="mj-stand" viewBox="0 0 60 48" preserveAspectRatio="none">
        <rect x={1} y={1} width={58} height={46} rx={6} fill={TILE_IVORY_EDGE} />
        <rect x={1} y={9} width={58} height={38} rx={6} fill={TILE_BACK} stroke={TILE_BACK_EDGE} strokeWidth={1.5} />
        <rect x={2} y={2} width={56} height={6} rx={3} fill={TILE_IVORY} />
        <rect x={9} y={15} width={42} height={26} rx={3} fill="none" stroke={TILE_BACK_LINE} strokeWidth={1.4} opacity={0.6} />
      </symbol>
      {TILE_CODES.map((t) => (
        <symbol key={t} id={`mjf-${t}`} viewBox="0 0 60 80">
          <Face tile={t} />
        </symbol>
      ))}
    </defs>
  );
});

function TileShape({ t, hidden, onTap, lay }: { t: TableTile; hidden: boolean; onTap?: (tile: Tile) => void; lay?: number }) {
  // The wall's lower tile shows a little below the upper one (two high, seen from above).
  const dy = t.kind === 'wall' ? (t.layer === 0 ? 4 : -3) : 0;
  const sym = t.tile ? 'mj-up' : t.standing ? 'mj-stand' : 'mj-down';
  const face = !!t.tile;
  return (
    <g
      transform={`translate(${t.x.toFixed(1)} ${(t.y + dy).toFixed(1)}) rotate(${t.rot})`}
      data-tile={t.tile ?? 'back'}
      data-key={t.key}
      opacity={hidden ? 0 : t.kind === 'wall' && t.layer === 0 ? 0.92 : 1}
      onClick={face && onTap ? () => onTap(t.tile as Tile) : undefined}
      className={face && onTap ? 'mj-ttile' : undefined}
    >
      <g className={lay !== undefined ? 'mj-lay' : undefined} style={lay !== undefined ? { animationDelay: `${lay}ms` } : undefined}>
        <use href={`#${sym}`} x={-t.w / 2} y={-t.h / 2} width={t.w} height={t.h} />
        {face && <use href={`#mjf-${t.tile}`} x={-t.w / 2} y={-t.h / 2} width={t.w} height={t.h} />}
        {t.highlight && <rect x={-t.w / 2 - 2} y={-t.h / 2 - 2} width={t.w + 4} height={t.h + 4} rx={6} fill="none" stroke="var(--mj-gold, #f0c24b)" strokeWidth={4} className="mj-newest" />}
      </g>
    </g>
  );
}

const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-0.25, -0.25], [0.25, 0.25]],
  3: [[-0.27, -0.27], [0, 0], [0.27, 0.27]],
  4: [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]],
  5: [[-0.26, -0.26], [0.26, -0.26], [0, 0], [-0.26, 0.26], [0.26, 0.26]],
  6: [[-0.25, -0.28], [0.25, -0.28], [-0.25, 0], [0.25, 0], [-0.25, 0.28], [0.25, 0.28]],
};

function Die({ x, y, size, n, rot, rolling }: { x: number; y: number; size: number; n: number; rot: number; rolling: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`} data-testid="mj-die" data-value={n}>
      <g className={rolling ? 'mj-roll' : undefined}>
        <rect x={-size / 2} y={-size / 2 + 3} width={size} height={size} rx={size * 0.2} fill="#b9b2a2" />
        <rect x={-size / 2} y={-size / 2} width={size} height={size} rx={size * 0.2} fill="#fdfbf5" stroke="rgba(0,0,0,0.25)" />
        {(PIPS[n] ?? []).map(([px, py], i) => (
          <circle key={i} cx={px * size} cy={py * size} r={size * (n === 1 ? 0.13 : 0.09)} fill={n === 1 || n === 4 ? '#c0392b' : '#1b1b3a'} />
        ))}
      </g>
    </g>
  );
}

export interface Flight {
  id: string;
  tile: Tile | null;
  w: number;
  h: number;
  from: Pt & { rot: number };
  to: Pt & { rot: number };
  /** The tile on the table it becomes (kept invisible until it lands). */
  hide: string | null;
  delay: number;
}

function FlightTile({ f, done }: { f: Flight; done: (id: string) => void }) {
  const ref = useRef<SVGGElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof el.animate !== 'function') {
      done(f.id);
      return;
    }
    const a = el.animate(
      [
        { transform: `translate(${f.from.x}px, ${f.from.y}px) rotate(${f.from.rot}deg) scale(1.08)`, opacity: 1 },
        { transform: `translate(${f.to.x}px, ${f.to.y}px) rotate(${f.to.rot}deg) scale(1)`, opacity: 1 },
      ],
      { duration: 420, delay: f.delay, easing: 'cubic-bezier(0.22, 0.8, 0.3, 1)', fill: 'both' },
    );
    a.onfinish = () => done(f.id);
    a.oncancel = () => done(f.id);
    return () => a.cancel();
  }, []);
  return (
    <g ref={ref} className="mj-flight" style={{ transform: `translate(${f.from.x}px, ${f.from.y}px) rotate(${f.from.rot}deg)` }}>
      <use href={f.tile ? '#mj-up' : '#mj-down'} x={-f.w / 2} y={-f.h / 2} width={f.w} height={f.h} />
      {f.tile && <use href={`#mjf-${f.tile}`} x={-f.w / 2} y={-f.h / 2} width={f.w} height={f.h} />}
    </g>
  );
}

const tileOf = (g: TableGeometry, key: string) => g.tiles.find((t) => t.key === key) ?? null;

/** The flights one batch of events makes: from where things were (`before`) to where they are (`after`). */
export function flightsFor(events: MahjongTableEvent[], before: TableGeometry, after: TableGeometry): Flight[] {
  const out: Flight[] = [];
  let delay = 0;
  for (const e of events) {
    const id = `${e.type}-${e.seat}-${e.index}-${Math.random().toString(36).slice(2, 7)}`;
    if (e.type === 'draw') {
      const src = e.back ? before.anchors.back : before.anchors.front;
      const dst = after.anchors.hand[e.seat];
      if (!src || !dst) continue;
      const wall = before.tiles.find((t) => t.kind === 'wall');
      out.push({ id, tile: null, w: wall?.w ?? 30, h: wall?.h ?? 40, from: { ...src, rot: wall?.rot ?? 0 }, to: { ...dst, rot: 0 }, hide: null, delay });
      delay += 120;
    } else if (e.type === 'discard' && e.tile) {
      const dst = tileOf(after, `r-${e.seat}-${e.index}`);
      const src = before.anchors.hand[e.seat] ?? after.anchors.hand[e.seat];
      if (!dst || !src) continue;
      out.push({ id, tile: e.tile, w: dst.w, h: dst.h, from: { ...src, rot: dst.rot }, to: { x: dst.x, y: dst.y, rot: dst.rot }, hide: dst.key, delay });
      delay += 160;
    } else if ((e.type === 'chow' || e.type === 'pung' || e.type === 'kong') && e.tile && e.from >= 0 && !e.added) {
      const dst = tileOf(after, `m-${e.seat}-${e.index}-c`);
      const fromDisc = before.tiles.filter((t) => t.kind === 'river' && t.seat === e.from && t.tile === e.tile).pop();
      if (!dst || !fromDisc) continue;
      out.push({ id, tile: e.tile, w: dst.w, h: dst.h, from: { x: fromDisc.x, y: fromDisc.y, rot: fromDisc.rot }, to: { x: dst.x, y: dst.y, rot: dst.rot }, hide: dst.key, delay });
      delay += 160;
    } else if (e.type === 'flower' && e.tile) {
      const dst = after.tiles.filter((t) => t.kind === 'flower' && t.seat === e.seat && t.tile === e.tile).pop();
      const src = before.anchors.hand[e.seat];
      if (!dst || !src) continue;
      out.push({ id, tile: e.tile, w: dst.w, h: dst.h, from: { ...src, rot: dst.rot }, to: { x: dst.x, y: dst.y, rot: dst.rot }, hide: dst.key, delay });
      delay += 140;
    }
  }
  return out;
}

export interface FeltBatch {
  n: number;
  events: MahjongTableEvent[];
  prev: MahjongView | null;
}

export interface MahjongFeltProps {
  view: MahjongView;
  /** The seat at the bottom (my active hand). */
  viewer: number;
  names: string[];
  batch: FeltBatch | null;
  onTileName: (tile: Tile) => void;
  /** Speech bubbles by seat. */
  bubbles: { seat: number; zh: string; pinyin: string; key: number }[];
}

export function MahjongFelt({ view: v, viewer, names, batch, onTileName, bubbles }: MahjongFeltProps) {
  const geo = useMemo(() => tableGeometry(v, { viewer }), [v, viewer]);
  const [flights, setFlights] = useState<Flight[]>([]);
  const reduce = useMemo(prefersReducedMotion, []);
  const lastBatch = useRef<number>(-1);
  const [rolling, setRolling] = useState(false);
  const [laying, setLaying] = useState(false);

  // A new batch of events: fly the tiles that moved (from the previous view's table to this one's).
  useLayoutEffect(() => {
    if (!batch || batch.n === lastBatch.current) return;
    lastBatch.current = batch.n;
    if (reduce) return;
    if (batch.events.some((e) => e.type === 'deal')) {
      setRolling(true);
      return;
    }
    if (batch.events.some((e) => e.type === 'win' || e.type === 'draw_game') && v.phase === 'over') setLaying(true);
    if (!batch.prev) return;
    const before = tableGeometry(batch.prev, { viewer });
    const f = flightsFor(batch.events, before, geo);
    if (f.length) setFlights((cur) => [...cur.slice(-6), ...f]);
  }, [batch?.n]);
  useEffect(() => {
    if (!rolling) return;
    const t = window.setTimeout(() => setRolling(false), 900);
    return () => window.clearTimeout(t);
  }, [rolling]);
  useEffect(() => {
    if (v.phase !== 'over') setLaying(false);
  }, [v.phase]);
  const done = (id: string) => setFlights((cur) => cur.filter((f) => f.id !== id));
  const hidden = new Set(flights.map((f) => f.hide).filter(Boolean) as string[]);

  const groups = useMemo(() => {
    const g: Record<string, TableTile[]> = {};
    for (const t of geo.tiles) {
      const k = t.kind === 'wall' || t.kind === 'bao' ? t.kind : `${t.kind}-${t.seat}`;
      (g[k] ??= []).push(t);
    }
    return g;
  }, [geo]);
  const seatGroup = (kind: string, seat: number, testId: string) => (
    <g key={`${kind}-${seat}`} data-testid={testId}>
      {(groups[`${kind}-${seat}`] ?? []).map((t, i) => (
        <TileShape key={t.key} t={t} hidden={hidden.has(t.key)} onTap={onTileName} lay={laying && kind === 'hand' ? i * 45 + seat * 60 : undefined} />
      ))}
    </g>
  );
  const turnSeat = v.phase === 'play' || v.phase === 'void' ? v.turn : v.phase === 'claim' ? -1 : -1;
  const sum = geo.dice.values[0] + geo.dice.values[1];

  return (
    <div className="mj-felt" data-testid="mj-felt" data-wall={geo.wall.front_taken + geo.wall.back_taken} data-dice={`${geo.dice.values[0]}+${geo.dice.values[1]}`}>
      <svg viewBox={`0 0 ${TABLE_SIZE} ${TABLE_SIZE}`} className="mj-felt-svg" role="img" aria-label={`The table: ${v.wall_count} tiles left in the wall`}>
        <Defs />
        <rect x={0} y={0} width={TABLE_SIZE} height={TABLE_SIZE} rx={34} fill="url(#mj-rim-g)" />
        <rect x={12} y={12} width={TABLE_SIZE - 24} height={TABLE_SIZE - 24} rx={26} fill="url(#mj-felt-g)" />
        <rect x={12} y={12} width={TABLE_SIZE - 24} height={TABLE_SIZE - 24} rx={26} fill="url(#mj-felt-weave)" />
        <rect x={12} y={12} width={TABLE_SIZE - 24} height={TABLE_SIZE - 24} rx={26} fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth={4} />
        <g data-testid="mj-wall-tiles">
          {(groups.wall ?? []).map((t) => <TileShape key={t.key} t={t} hidden={false} />)}
        </g>
        {(groups.bao ?? []).map((t) => <TileShape key={t.key} t={t} hidden={false} onTap={onTileName} />)}
        {geo.labels.map((l) => (
          <g key={l.seat} transform={`translate(${l.disc.x} ${l.disc.y})`} data-testid={`mj-disc-${l.seat}`}>
            <circle r={17} fill={l.seat === turnSeat ? 'var(--mj-gold, #f0c24b)' : 'rgba(255,255,255,0.88)'} stroke={v.dealer === l.seat ? '#c0392b' : 'rgba(0,0,0,0.3)'} strokeWidth={v.dealer === l.seat ? 4 : 1.5} />
            <text y={7} textAnchor="middle" fontSize={20} fontWeight={800} fill="#12352a">{WIND[v.seat[l.seat].wind - 27]}</text>
          </g>
        ))}
        <Die x={geo.dice.x - geo.dice.size * 0.62} y={geo.dice.y} size={geo.dice.size} n={geo.dice.values[0]} rot={-12 + sum} rolling={rolling} />
        <Die x={geo.dice.x + geo.dice.size * 0.62} y={geo.dice.y + 4} size={geo.dice.size} n={geo.dice.values[1]} rot={9 - sum} rolling={rolling} />
        {Array.from({ length: v.seats }, (_, s) => seatGroup('river', s, `mj-river-${s}`))}
        {Array.from({ length: v.seats }, (_, s) => seatGroup('flower', s, `mj-flowers-${s}`))}
        {Array.from({ length: v.seats }, (_, s) => seatGroup('meld', s, `mj-melds-${s}`))}
        {Array.from({ length: v.seats }, (_, s) => seatGroup('hand', s, `mj-hand-row-${s}`))}
        <g pointerEvents="none">
          {flights.map((f) => <FlightTile key={f.id} f={f} done={done} />)}
        </g>
      </svg>
      {geo.labels.map((l) => {
        const s = v.seat[l.seat];
        const turn = l.seat === turnSeat;
        return (
          <div key={l.seat} className={`mj-label mj-label-${l.side}${turn ? ' turn' : ''}${s.won ? ' won' : ''}`} data-testid={`mj-seat-${l.seat}`} data-turn={turn}>
            <span className="mj-label-name">
              {names[l.seat]}
              {v.dealer === l.seat && <span className="mj-dealer" title="庄家 zhuāngjiā — the dealer"> 庄</span>}
            </span>
            <span className="mj-label-meta">
              <span data-testid={`mj-count-${l.seat}`}>{s.won ? '胡了' : `${s.hand_count}张`}</span>
              {s.ready && <span className="mj-ready" title="听 tīng — declared ready">听</span>}
              {s.void_suit && <span className="mj-void">缺{s.void_suit === 'm' ? '万' : s.void_suit === 'p' ? '筒' : '条'}</span>}
              <span className={`mj-score${s.score < 0 ? ' neg' : ''}`}>{s.score > 0 ? '+' : ''}{s.score}</span>
            </span>
          </div>
        );
      })}
      {bubbles.map((b) => {
        const l = geo.labels.find((x) => x.seat === b.seat);
        if (!l) return null;
        return (
          <div key={b.key} className={`mj-bubble mj-bubble-${l.side}`} role="status" data-testid="mj-bubble" data-seat={b.seat}>
            <span className="mj-bubble-who">{names[b.seat]}</span>
            <span className="mj-bubble-zh">{b.zh}</span>
            <span className="mj-bubble-py">{b.pinyin}</span>
          </div>
        );
      })}
    </div>
  );
}
