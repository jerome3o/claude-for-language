/**
 * 🌍 Name It — the picture: always whole in the space there is, the things that light up drawn over it, and their names
 * as little stickers that never cover each other (placeLabels; a numbered dot where there is no room). 🔍 shows it twice
 * as big, to scroll around in.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { backToFront, isBig } from '@shared/picture-hunt/geometry';
import type { HuntRegion } from '@shared/picture-hunt/types';
import { placeLabels, withArticle, type NameItGame, type NameItLang } from '@shared/name-it';

export type Mark = 'found' | 'fresh' | 'missed' | 'hint';

export interface PictureProps {
  game: NameItGame;
  src: string;
  lang: NameItLang;
  marks: Readonly<Record<string, Mark>>;
  /** Things whose name is on the picture. */
  labelled: readonly string[];
  /** The number each thing has in the list beside the picture (shown where a name doesn't fit). */
  numbers?: Readonly<Record<string, number>>;
  selected?: string | null;
  onPick?: (id: string) => void;
  /** What a screen reader hears: never the answers. */
  description: string;
  className?: string;
}

const FONT = 700;
let ruler: CanvasRenderingContext2D | null | undefined;
function textWidth(text: string, px: number): number {
  if (ruler === undefined) ruler = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!ruler) return text.length * px * 0.6;
  ruler.font = `${FONT} ${px}px system-ui, sans-serif`;
  return ruler.measureText(text).width;
}

function Shape({ region, className }: { region: HuntRegion; className: string }) {
  if (region.polygon && region.polygon.length >= 3) return <polygon className={className} points={region.polygon.map(([x, y]) => `${x},${y}`).join(' ')} vectorEffect="non-scaling-stroke" />;
  const { x, y, w, h } = region.box;
  return <rect className={className} x={x} y={y} width={w} height={h} rx={0.012} vectorEffect="non-scaling-stroke" />;
}

export function Picture({ game, src, lang, marks, labelled, numbers, selected, onPick, description, className = '' }: PictureProps) {
  const frame = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(false);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => setRoom({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = Math.min(room.w / game.width, room.h / game.height) || 0;
  const scale = fit * (zoom ? 2 : 1);
  const w = Math.floor(game.width * scale);
  const h = Math.floor(game.height * scale);

  // Zooming keeps looking at the middle, or at the thing that is pointed at.
  useEffect(() => {
    const el = frame.current;
    if (!el || !zoom) return;
    const target = game.objects.find((o) => o.id === selected || marks[o.id] === 'hint');
    const b = target?.regions[0].box;
    el.scrollTo({ left: (b ? (b.x + b.w / 2) * w : w / 2) - el.clientWidth / 2, top: (b ? (b.y + b.h / 2) * h : h / 2) - el.clientHeight / 2 });
  }, [zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  const px = w > 640 ? 15 : 12.5;
  const key = labelled.join(',');
  const labels = useMemo(() => {
    if (!w || !h) return [];
    const items = game.objects
      .filter((o) => labelled.includes(o.id))
      .map((o) => {
        const text = withArticle(o.names[lang]);
        return { id: o.id, regions: o.regions, text, w: Math.ceil(textWidth(text, px)) + 16, h: Math.round(px * 1.75) };
      });
    const placed = placeLabels(items, w, h, undefined, game.objects.filter((o) => !labelled.includes(o.id)).flatMap((o) => o.regions));
    return items.map((it, i) => ({ ...it, ...placed[i] }));
  }, [game, lang, key, w, h, px]); // eslint-disable-line react-hooks/exhaustive-deps

  // 💡 The thing the hint is about: everything else goes dark.
  const hinted = game.objects.find((o) => marks[o.id] === 'hint');
  return (
    <div className={`ni-frame ${zoom ? 'is-zoomed' : ''} ${className}`}>
      <div className="ni-window" ref={frame}>
        <div className="ni-photo" style={{ width: w || undefined, height: h || undefined }}>
          <img src={src} alt={description} draggable={false} />
          <svg className="ni-shapes" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
            {hinted && (
              <>
                <mask id="ni-hole"><rect width="1" height="1" fill="#fff" />{hinted.regions.map((r, i) => <g key={i} fill="#000"><Shape region={r} className="" /></g>)}</mask>
                <rect className="ni-dim" width="1" height="1" mask="url(#ni-hole)" />
              </>
            )}
            {backToFront(game.objects).map((o) => {
              const mark = marks[o.id];
              if (!mark && o.id !== selected) return null;
              return o.regions.map((r, i) => <Shape key={`${o.id}-${i}`} region={r} className={`ni-shape is-${mark ?? 'found'} ${isBig(r) ? 'is-big' : ''} ${o.id === selected ? 'is-selected' : ''}`} />);
            })}
          </svg>
          {labels.map((l) => {
            const mark = marks[l.id] ?? 'found';
            const full = l.full || l.id === selected;
            const style = { left: Math.min(Math.max(l.x, full ? l.w / 2 + 2 : 12), w - (full ? l.w / 2 + 2 : 12)), top: l.y, fontSize: px };
            const cls = `ni-label is-${mark} ${full ? '' : 'is-dot'} ${l.id === selected ? 'is-selected' : ''}`;
            const inner = full ? <span lang={lang}>{l.text}</span> : numbers ? numbers[l.id] : '✓';
            // The list has the same names as real buttons: these are for the finger and the mouse.
            return onPick ? (
              <button key={l.id} type="button" tabIndex={-1} aria-hidden="true" className={cls} style={style} onClick={() => onPick(l.id)}>{inner}</button>
            ) : (
              <span key={l.id} aria-hidden="true" className={cls} style={style}>{inner}</span>
            );
          })}
        </div>
      </div>
      <button type="button" className="ni-zoom" onPointerDown={(e) => e.preventDefault()} onClick={() => setZoom((z) => !z)} aria-label={zoom ? 'Show the whole picture' : 'Show the picture bigger'} aria-pressed={zoom} data-testid="ni-zoom">
        {zoom ? '⤡' : '🔍'}
      </button>
    </div>
  );
}
