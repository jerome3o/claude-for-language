/**
 * 🀄 One mahjong tile, drawn with SVG (docs/MAHJONG.md "Tile art"): our own art, no Unicode mahjong glyphs and no
 * artwork copied from another game. 万 = the number in Chinese over a red 万; 筒 = drawn rings laid out by count;
 * 条 = drawn bamboo sticks (1条 is a single stalk with a leaf); honours = their character (中 red, 发 green, 白 an
 * empty blue frame); flowers = the character with a small drawn blossom. Hold a tile for its name.
 */
import { memo, useRef, type PointerEvent } from 'react';
import { isFlower, isHonor, kindIndex, rank, tileGlyph, type Meld, type Tile } from '@shared/mahjong';

const INK = '#1b1b3a';
const RED = '#c0392b';
const GREEN = '#1d7a4a';
const BLUE = '#1f4e9c';
const SERIF = "'Noto Serif SC', 'Songti SC', 'STSong', 'SimSun', serif";
/** The coloured back bonded to the ivory (blue, so it stands out on the green felt). */
export const TILE_BACK = '#2a5d9f';
export const TILE_BACK_EDGE = '#1c4170';
export const TILE_BACK_LINE = '#8fb4e6';
export const TILE_IVORY = '#fbf8ef';
export const TILE_IVORY_EDGE = '#cbbf9f';

/** Ring centres per count (筒), in the 60 × 80 tile; radius per count. */
const DOTS: Record<number, [number, number][]> = {
  1: [[30, 38]],
  2: [[30, 20], [30, 56]],
  3: [[15, 16], [30, 38], [45, 60]],
  4: [[18, 20], [42, 20], [18, 56], [42, 56]],
  5: [[17, 17], [43, 17], [30, 38], [17, 59], [43, 59]],
  6: [[19, 15], [41, 15], [19, 38], [41, 38], [19, 61], [41, 61]],
  7: [[14, 11], [30, 18], [46, 25], [19, 45], [41, 45], [19, 63], [41, 63]],
  8: [[19, 11], [41, 11], [19, 28], [41, 28], [19, 46], [41, 46], [19, 63], [41, 63]],
  9: [[14, 14], [30, 14], [46, 14], [14, 38], [30, 38], [46, 38], [14, 62], [30, 62], [46, 62]],
};
const DOT_R: Record<number, number> = { 1: 17, 2: 10, 3: 8.5, 4: 9.5, 5: 8, 6: 8, 7: 6.8, 8: 7, 9: 7 };
const DOT_COLORS = [BLUE, GREEN, RED];

/** Stick positions per count (条): [x, top y, red?]; every stick is 18 tall. */
const STICKS: Record<number, [number, number, boolean?][]> = {
  2: [[30, 12], [30, 46]],
  3: [[30, 12], [19, 46], [41, 46]],
  4: [[19, 12], [41, 12], [19, 46], [41, 46]],
  5: [[14, 10], [46, 10], [30, 29, true], [14, 48], [46, 48]],
  6: [[15, 12], [30, 12], [45, 12], [15, 46], [30, 46], [45, 46]],
  7: [[30, 5, true], [15, 28], [30, 28], [45, 28], [15, 51], [30, 51], [45, 51]],
  8: [[12, 12], [24, 12], [36, 12], [48, 12], [12, 46], [24, 46], [36, 46], [48, 46]],
  9: [[15, 6], [30, 6, true], [45, 6], [15, 29], [30, 29, true], [45, 29], [15, 52], [30, 52, true], [45, 52]],
};

function Dots({ n }: { n: number }) {
  const r = DOT_R[n];
  return (
    <g>
      {DOTS[n].map(([cx, cy], i) => {
        const c = n === 1 ? RED : DOT_COLORS[(n === 9 ? Math.floor(i / 3) : i) % 3];
        return (
          <g key={i}>
            <circle cx={cx} cy={cy} r={r} fill={c} />
            <circle cx={cx} cy={cy} r={r * 0.62} fill="#fbf8ef" />
            <circle cx={cx} cy={cy} r={r * 0.3} fill={c} />
            {n === 1 && <circle cx={cx} cy={cy} r={r * 0.82} fill="none" stroke="#fbf8ef" strokeWidth={1.2} strokeDasharray="2 2.4" />}
          </g>
        );
      })}
    </g>
  );
}

function Stick({ x, y, red }: { x: number; y: number; red?: boolean }) {
  const c = red ? RED : GREEN;
  return (
    <g>
      <rect x={x - 3.2} y={y} width={6.4} height={18} rx={3} fill={c} />
      <line x1={x - 3.2} x2={x + 3.2} y1={y + 9} y2={y + 9} stroke="#fbf8ef" strokeWidth={1.3} />
      <line x1={x} x2={x} y1={y + 2.5} y2={y + 6.5} stroke="#fbf8ef" strokeWidth={1} opacity={0.7} />
    </g>
  );
}

function Sticks({ n }: { n: number }) {
  if (n === 1) {
    // One stalk with two joints and a leaf — our own drawing for 一条 (幺鸡 in play talk).
    return (
      <g>
        <rect x={26} y={10} width={8} height={58} rx={4} fill={GREEN} />
        <line x1={26} x2={34} y1={29} y2={29} stroke="#fbf8ef" strokeWidth={1.6} />
        <line x1={26} x2={34} y1={48} y2={48} stroke="#fbf8ef" strokeWidth={1.6} />
        <path d="M34 30 C 46 22, 52 30, 50 40 C 44 36, 38 36, 34 33 Z" fill={GREEN} />
        <circle cx={30} cy={7} r={3} fill={RED} />
      </g>
    );
  }
  return <g>{STICKS[n].map(([x, y, red], i) => <Stick key={i} x={x} y={y} red={red} />)}</g>;
}

function Blossom({ x, y, c }: { x: number; y: number; c: string }) {
  return (
    <g>
      {[0, 72, 144, 216, 288].map((a) => (
        <circle key={a} cx={x + 4 * Math.cos((a * Math.PI) / 180)} cy={y + 4 * Math.sin((a * Math.PI) / 180)} r={2.6} fill={c} />
      ))}
      <circle cx={x} cy={y} r={1.8} fill="#e8b500" />
    </g>
  );
}

/** A tile's face art in the 60 × 80 box (the table reuses it as SVG symbols). */
export function Face({ tile }: { tile: Tile }) {
  const s = tile[0];
  const n = rank(tile);
  if (s === 'm') {
    return (
      <g fontFamily={SERIF} textAnchor="middle" fontWeight={700}>
        <text x={30} y={33} fontSize={26} fill={INK}>{tileGlyph(tile)}</text>
        <text x={30} y={66} fontSize={28} fill={RED}>万</text>
      </g>
    );
  }
  if (s === 'p') return <Dots n={n} />;
  if (s === 's') return <Sticks n={n} />;
  if (isHonor(tile)) {
    if (tile === 'z7') {
      return (
        <g>
          <rect x={13} y={14} width={34} height={48} rx={3} fill="none" stroke={BLUE} strokeWidth={3} />
          <rect x={18} y={19} width={24} height={38} rx={2} fill="none" stroke={BLUE} strokeWidth={1.2} />
        </g>
      );
    }
    const color = tile === 'z5' ? RED : tile === 'z6' ? GREEN : INK;
    return (
      <text x={30} y={52} fontSize={36} fill={color} fontFamily={SERIF} textAnchor="middle" fontWeight={700}>
        {tileGlyph(tile)}
      </text>
    );
  }
  if (isFlower(tile)) {
    const i = kindIndex(tile) - 34;
    const color = [GREEN, RED, '#b86b00', BLUE][i % 4];
    return (
      <g>
        <Blossom x={15} y={15} c={color} />
        <text x={32} y={56} fontSize={30} fill={color} fontFamily={SERIF} textAnchor="middle" fontWeight={700}>{tileGlyph(tile)}</text>
        <text x={47} y={72} fontSize={9} fill={INK} fontFamily="system-ui, sans-serif" textAnchor="middle">{(i % 4) + 1}</text>
      </g>
    );
  }
  return null;
}

export interface MahjongTileProps {
  /** null / '' = face down. */
  tile: Tile | null;
  /** Width in px (height is 4 / 3 of it). */
  size?: number;
  selected?: boolean;
  /** Dimmed (a claimed discard, a tile you may not play now). */
  dim?: boolean;
  /** The tile just drawn / just discarded. */
  highlight?: boolean;
  /** Turned sideways (the claimed tile of a meld). */
  sideways?: boolean;
  onTap?: () => void;
  /** Held for ~0.45 s: show its name. */
  onHold?: () => void;
  testId?: string;
  label?: string;
}

/** A tile. Tapping calls `onTap`; holding calls `onHold` instead (and the tap that ends the hold is swallowed). */
export const MahjongTile = memo(function MahjongTile({ tile, size = 44, selected = false, dim = false, highlight = false, sideways = false, onTap, onHold, testId, label }: MahjongTileProps) {
  const held = useRef<{ timer: number | null; fired: boolean }>({ timer: null, fired: false });
  const w = size;
  const h = Math.round((size * 4) / 3);
  const down = (e: PointerEvent) => {
    if (!onHold || e.button > 0) return;
    held.current.fired = false;
    held.current.timer = window.setTimeout(() => {
      held.current.fired = true;
      held.current.timer = null;
      onHold();
    }, 450);
  };
  const up = () => {
    if (held.current.timer !== null) window.clearTimeout(held.current.timer);
    held.current.timer = null;
  };
  const click = () => {
    if (held.current.fired) {
      held.current.fired = false;
      return;
    }
    onTap?.();
  };
  const faceUp = !!tile;
  const svg = (
    <svg viewBox="0 0 60 80" width={sideways ? h : w} height={sideways ? w : h} aria-hidden="true" style={sideways ? { transform: 'rotate(-90deg)' } : undefined} className="mj-tile-svg">
      {faceUp && <rect x={1} y={5} width={58} height={74} rx={7} fill={TILE_BACK} />}
      <rect x={1} y={3} width={58} height={74} rx={7} fill={faceUp ? TILE_IVORY_EDGE : TILE_BACK_EDGE} />
      <rect x={1} y={1} width={58} height={72} rx={7} fill={faceUp ? TILE_IVORY : TILE_BACK} stroke={selected ? '#e0a100' : highlight ? '#4f46e5' : 'rgba(0,0,0,0.18)'} strokeWidth={selected || highlight ? 3 : 1} />
      {faceUp ? <Face tile={tile} /> : <rect x={8} y={8} width={44} height={57} rx={4} fill="none" stroke={TILE_BACK_LINE} strokeWidth={1.5} />}
    </svg>
  );
  const cls = `mj-tile${selected ? ' selected' : ''}${dim ? ' dim' : ''}${highlight ? ' highlight' : ''}${onTap || onHold ? ' tappable' : ''}`;
  if (!onTap && !onHold) {
    return (
      <span className={cls} data-testid={testId} data-tile={tile ?? 'back'} role="img" aria-label={label ?? (tile ? tile : 'hidden tile')} style={sideways ? { width: h, height: w } : { width: w, height: h }}>
        {svg}
      </span>
    );
  }
  return (
    <button
      type="button"
      className={cls}
      data-testid={testId}
      data-tile={tile ?? 'back'}
      aria-label={label ?? (tile ? tile : 'hidden tile')}
      aria-pressed={selected}
      style={{ width: w, height: h }}
      onPointerDown={down}
      onPointerUp={up}
      onPointerLeave={up}
      onPointerCancel={up}
      onContextMenu={(e) => e.preventDefault()}
      onClick={click}
    >
      {svg}
    </button>
  );
});

/** Melds in a row; a hidden kong lies with its two ends face down. */
export function MeldRow({ melds, size, testId }: { melds: Meld[]; size: number; testId?: string }) {
  if (melds.length === 0) return null;
  return (
    <div className="mj-melds" data-testid={testId}>
      {melds.map((m, i) => (
        <span key={i} className="mj-meld" data-type={m.type}>
          {m.tiles.length === 0 || (m.concealed && m.tiles.length === 4)
            ? (m.tiles.length ? m.tiles : [null, null, null, null]).map((t, j) => <MahjongTile key={j} tile={m.concealed && (j === 0 || j === 3) ? null : t} size={size} />)
            : m.tiles.map((t, j) => <MahjongTile key={j} tile={t} size={size} />)}
        </span>
      ))}
    </div>
  );
}
