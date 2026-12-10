/**
 * Arrange the room (摆一摆) — docs/VIDEO_CALLS.md "In-call activities → Arrange the room".
 *
 * The ARRANGER (a) sees the room empty and the round's things in a tray; he taps a thing (it lifts),
 * then taps the spot in the room — the phone's main way — or drags it in. A finger drags the thing a
 * little ABOVE the fingertip (LIFT_PX) so it isn't hidden under the thumb; on a phone the tray scrolls
 * sideways (a sideways swipe scrolls it, an upward drag lifts the thing out). While he drags, the position goes to the room every ARRANGE_LIVE_MS, so the
 * GUIDE (b) watches his board move live next to her target layout and the sentences she can say.
 * Check (either) scores it: the wrong things are ringed on both screens with a ghost where they belong.
 * Copies of one thing (两把椅子) are scored as a set, so ghosts and rows pair with `arrangeVerdicts` BY
 * POSITION (spot i ↔ verdict i), never by piece id. A solo test call shows both sides at once, side by side.
 *
 * Everything drawn comes from shared data (`arrangeShapeOps`), nothing from images. The whole view sits
 * in its own error boundary, so a bad session can only blank this part of the tile, never the call.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import {
  ARRANGE_BOARD_W,
  ARRANGE_LIVE_MS,
  ARRANGE_REASON,
  arrangeBounds,
  arrangeNextTurn,
  arrangePiece,
  arrangeRoundPieces,
  arrangeShapeOps,
  arrangeVerdicts,
  mayAct,
  underFixtureAt,
  type ActivityAction,
  type ActivitySession,
  type ArrangePiece,
  type ArrangePos,
  type ArrangeSpec,
  type ArrangeVerdict,
} from '@shared/call-activities';
import { track } from '../../../services/analytics';
import { TileErrorBoundary } from '../TileErrorBoundary';
import type { BodyProps } from './ActivityViews';

// ------------------------------------------------------------------ drawing

function Shape({ shape, w, h }: { shape: string; w: number; h: number }) {
  return (
    <>
      {arrangeShapeOps(shape, w, h).map((o, i) => {
        const stroke = o.stroke === 'none' ? undefined : o.stroke;
        const common = { fill: o.fill, stroke, strokeWidth: stroke ? o.sw : undefined, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
        switch (o.k) {
          case 'rect':
            return <rect key={i} x={o.x} y={o.y} width={o.w} height={o.h} rx={o.rx} {...common} />;
          case 'ellipse':
            return <ellipse key={i} cx={o.x + o.w / 2} cy={o.y + o.h / 2} rx={o.w / 2} ry={o.h / 2} {...common} />;
          case 'line':
            return <polyline key={i} points={o.pts.join(' ')} {...common} fill="none" />;
          case 'poly':
            return <polygon key={i} points={o.pts.join(' ')} {...common} />;
        }
        return null;
      })}
    </>
  );
}

/** A thing at its centre (x, y), turned r° about it. */
function Placed({ shape, w, h, x, y, r = 0, children, ...rest }: { shape: string; w: number; h: number; x: number; y: number; r?: number; children?: ReactNode } & React.SVGProps<SVGGElement>) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r})`} {...rest}>
      <g transform={`translate(${-w / 2} ${-h / 2})`}>
        <Shape shape={shape} w={w} h={h} />
      </g>
      {children}
    </g>
  );
}

/** A label under a thing (hanzi, + pinyin on the guide's side). */
function Label({ x, y, hanzi, pinyin }: { x: number; y: number; hanzi: string; pinyin?: string }) {
  return (
    <g className="arr-label" pointerEvents="none">
      <text x={x} y={y} textAnchor="middle" fontSize={2.6} lang="zh">{hanzi}</text>
      {pinyin && <text x={x} y={y + 2.4} textAnchor="middle" fontSize={1.9} className="arr-label-py">{pinyin}</text>}
    </g>
  );
}

/** A fixture's label: near its top edge when it is big enough (the middle is where things go), else across it. */
function fixtureLabelY(f: { y: number; h: number; w: number; r?: number }, H: number) {
  const h = f.r === 90 || f.r === 270 ? f.w : f.h;
  const y = h >= 14 ? f.y - h / 2 + 3.4 : f.y + 1;
  return Math.max(2.6, Math.min(H - 3, y));
}

const box = (p: ArrangePiece, r: number) => arrangeBounds(p.w, p.h, r);

/** The room: floor + fixtures (labels optional), and whatever is put on it. */
function Room({ spec, labels, pinyin, children, svgRef, onClick, testId, className = '' }: {
  spec: ArrangeSpec;
  labels: boolean;
  pinyin?: boolean;
  children?: ReactNode;
  svgRef?: React.Ref<SVGSVGElement>;
  onClick?: (e: React.MouseEvent<SVGSVGElement>) => void;
  testId: string;
  className?: string;
}) {
  const H = spec.room.h;
  return (
    <svg
      ref={svgRef}
      className={`arr-room ${className}`}
      viewBox={`0 0 ${ARRANGE_BOARD_W} ${H}`}
      style={{ aspectRatio: `${ARRANGE_BOARD_W} / ${H}` }}
      onClick={onClick}
      data-testid={testId}
      role="img"
      aria-label={spec.view === 'top' ? 'The room, seen from above' : 'Seen from the front'}
    >
      <rect x={0} y={0} width={ARRANGE_BOARD_W} height={H} fill={spec.room.floor} data-bg="1" />
      {spec.view === 'top' && <rect x={0.4} y={0.4} width={ARRANGE_BOARD_W - 0.8} height={H - 0.8} fill="none" stroke="#9c8f7a" strokeWidth={0.8} pointerEvents="none" />}
      {spec.fixtures.map((f) => (
        <Placed key={f.id} shape={f.shape} w={f.w} h={f.h} x={f.x} y={f.y} r={f.r ?? 0} pointerEvents="none" />
      ))}
      {labels && spec.fixtures.map((f) => <Label key={`l-${f.id}`} x={f.x} y={fixtureLabelY(f, H)} hanzi={f.hanzi} pinyin={pinyin ? f.pinyin : undefined} />)}
      {children}
    </svg>
  );
}

/** Things on a board, with Check's marks: ringed red when wrong (+ a ghost where it belongs), a green tick when right. */
function Pieces({ spec, round, board, wrong, labels, pinyin, hide, onPiece, selected, testId }: {
  spec: ArrangeSpec;
  round: number;
  board: Record<string, ArrangePos>;
  wrong: string[] | null;
  labels: boolean;
  pinyin?: boolean;
  hide?: string | null;
  onPiece?: (id: string, e: ReactPointerEvent<SVGGElement>) => void;
  selected?: string | null;
  testId: string;
}) {
  const targets = spec.rounds[round]?.targets ?? [];
  // After Check: a ghost on every spot whose verdict is wrong (spot i ↔ verdict i — copies can swap spots).
  const verdicts = wrong ? arrangeVerdicts(spec, round, board) : [];
  return (
    <>
      {wrong && targets.map((t, i) => ({ t, v: verdicts[i] })).filter(({ v }) => v && v.verdict !== 'right').map(({ t, v }) => {
        const p = arrangePiece(spec, t.piece);
        if (!p) return null;
        const b = box(p, t.r ?? 0);
        return (
          <g key={`ghost-${t.piece}`} className="arr-ghost" pointerEvents="none" data-testid="arrange-ghost" data-piece={v.piece}>
            <Placed shape={p.shape} w={p.w} h={p.h} x={t.x} y={t.y} r={t.r ?? 0} opacity={0.35} />
            <rect x={t.x - b.w / 2 - 0.8} y={t.y - b.h / 2 - 0.8} width={b.w + 1.6} height={b.h + 1.6} rx={1.2} fill="none" stroke="#16a34a" strokeWidth={0.45} strokeDasharray="1.2 0.9" />
          </g>
        );
      })}
      {targets.map((t) => {
        const pos = board[t.piece];
        const p = arrangePiece(spec, t.piece);
        if (!pos || !p || hide === t.piece) return null;
        const b = box(p, pos.r);
        const bad = wrong?.includes(t.piece) ?? false;
        return (
          <g
            key={t.piece}
            className={`arr-piece${onPiece ? ' movable' : ''}${pos.under ? ' under' : ''}${selected === t.piece ? ' selected' : ''}`}
            data-piece={t.piece}
            data-testid={testId}
            data-x={pos.x}
            data-y={pos.y}
            data-under={pos.under ? '1' : '0'}
            data-wrong={wrong ? (bad ? '1' : '0') : undefined}
            onPointerDown={onPiece ? (e) => onPiece(t.piece, e) : undefined}
          >
            {/* A movable thing is easy to hit with a finger: a clear margin round it (a pair of shoes has a gap). */}
            {onPiece && <rect x={pos.x - b.w / 2 - 2.5} y={pos.y - b.h / 2 - 2.5} width={b.w + 5} height={b.h + 5} fill="transparent" className="arr-hit" />}
            <Placed shape={p.shape} w={p.w} h={p.h} x={pos.x} y={pos.y} r={pos.r} opacity={pos.under ? 0.55 : 1} />
            {pos.under && <rect x={pos.x - b.w / 2 - 0.5} y={pos.y - b.h / 2 - 0.5} width={b.w + 1} height={b.h + 1} rx={1} fill="none" stroke="#475569" strokeWidth={0.3} strokeDasharray="0.8 0.6" />}
            {selected === t.piece && <rect x={pos.x - b.w / 2 - 1} y={pos.y - b.h / 2 - 1} width={b.w + 2} height={b.h + 2} rx={1.4} fill="none" stroke="#4f46e5" strokeWidth={0.5} />}
            {wrong && (
              bad
                ? <rect x={pos.x - b.w / 2 - 1} y={pos.y - b.h / 2 - 1} width={b.w + 2} height={b.h + 2} rx={1.4} fill="none" stroke="#dc2626" strokeWidth={0.7} className="arr-wrong-ring" />
                : <g pointerEvents="none"><circle cx={pos.x + b.w / 2} cy={pos.y - b.h / 2} r={1.8} fill="#16a34a" /><path d={`M ${pos.x + b.w / 2 - 0.9} ${pos.y - b.h / 2} l 0.7 0.7 l 1.2 -1.3`} stroke="#fff" strokeWidth={0.45} fill="none" /></g>
            )}
            {labels && <Label x={pos.x} y={Math.min(spec.room.h - 3, pos.y + b.h / 2 + 2.4)} hanzi={p.hanzi} pinyin={pinyin ? p.pinyin : undefined} />}
          </g>
        );
      })}
    </>
  );
}

/** A thing drawn on its own (the tray, the ghost under the finger). */
function Thumb({ piece, size = 44 }: { piece: ArrangePiece; size?: number }) {
  const m = Math.max(piece.w, piece.h);
  return (
    <svg width={size} height={size} viewBox={`${-(m - piece.w) / 2 - 0.6} ${-(m - piece.h) / 2 - 0.6} ${m + 1.2} ${m + 1.2}`} aria-hidden="true">
      <Shape shape={piece.shape} w={piece.w} h={piece.h} />
    </svg>
  );
}

// ------------------------------------------------------------------ the view

/** A finger (or pen) carries the thing this far above the fingertip (CSS px), so it stays in sight. */
const LIFT_PX = 56;

interface Drag {
  id: string;
  from: 'tray' | 'board';
  /** CSS px above the pointer the thing is held (LIFT_PX for a finger, 0 for a mouse). */
  lift: number;
  touch: boolean;
  /** The finger / mouse doing it (a second finger is ignored). */
  pointerId: number;
  /** From a tray that scrolls sideways under a finger: a sideways swipe is a scroll, not a drag. */
  swipeX: boolean;
  sx: number;
  sy: number;
  cx: number;
  cy: number;
  moved: boolean;
  r: number;
  under: boolean;
}

/** The tray `el` sits in is one sideways-scrolling row (a phone), not a column / wrapped block. */
function trayScrollsSideways(el: Element): boolean {
  try {
    const tray = el.closest('.arr-tray');
    if (!tray) return false;
    const cs = getComputedStyle(tray);
    return cs.flexDirection === 'row' && cs.flexWrap === 'nowrap' && (cs.overflowX === 'auto' || cs.overflowX === 'scroll');
  } catch {
    return false;
  }
}

const sameSpot = (a: ArrangePos | undefined, b: ArrangePos) => !!a && a.x === b.x && a.y === b.y && a.r === b.r && a.under === b.under;

export function ArrangeView(p: BodyProps & { spec: ArrangeSpec }) {
  return (
    <TileErrorBoundary name="Arrange the room">
      <ArrangeInner {...p} />
    </TileErrorBoundary>
  );
}

function ArrangeInner({ session: s, me, role, act, can, speak, spec }: BodyProps & { spec: ArrangeSpec }) {
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  const reveal = s.phase === 'reveal';
  const board = s.data.board ?? {};
  const result = s.results.find((r) => r.round === s.round);
  const pieces = arrangeRoundPieces(spec, s.round);
  const arrangerName = s.names[s.roles.a] ?? 'Your partner';

  // Track my own Check: the score when the room answers it (one event, from the device that pressed it).
  const checked = useRef<string | null>(null);
  useEffect(() => {
    const key = `${s.session_id}:${s.round}`;
    if (!reveal || checked.current !== key || !result) return;
    checked.current = null;
    track('call.activity_check', {
      activity_kind: 'arrange', scene: spec.scene, round: s.round, right: result.items_right ?? 0, total: result.items_total ?? 0,
      role: solo ? 'solo' : role === 'a' ? 'arranger' : 'guide',
    });
  }, [reveal, result, s.session_id, s.round, spec.scene, solo, role]);
  const check = () => {
    checked.current = `${s.session_id}:${s.round}`;
    act({ type: 'reveal' });
  };

  const footer = (
    <div className="act-actions">
      {can({ type: 'reveal' }) && (
        <button type="button" className="act-primary" onClick={check} data-testid="arrange-check">
          ✓ Check {role === 'a' || solo ? '— 好了' : ''}
        </button>
      )}
      {reveal && can({ type: 'next' }) && (
        <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="activity-next">
          {s.round + 1 >= spec.rounds.length ? 'Finish ▸' : 'Next room ▸'}
        </button>
      )}
    </div>
  );

  const arranger = <ArrangerSide s={s} spec={spec} act={act} mayMove={s.phase === 'play' && mayAct(s, me, 'arrange_move')} />;
  const guide = <GuideSide s={s} spec={spec} speak={speak} solo={solo} arrangerName={arrangerName} />;
  return (
    <div className="arr" data-testid="arrange-view" data-view={solo ? 'solo' : role === 'a' ? 'arranger' : 'guide'} data-round={s.round}>
      <p className="arr-round">{spec.rounds[s.round]?.title} · {pieces.length} things</p>
      {solo ? (
        <div className="arr-solo">
          <section className="arr-side"><h3 className="arr-h">🧺 Arranger</h3>{arranger}</section>
          <section className="arr-side"><h3 className="arr-h">🗣 Guide</h3>{guide}</section>
        </div>
      ) : role === 'a' ? arranger : guide}
      {reveal && result && <CheckResult spec={spec} round={s.round} board={board} right={result.items_right ?? 0} total={result.items_total ?? 0} />}
      {footer}
    </div>
  );
}

// ------------------------------------------------------------------ the arranger's side

function ArrangerSide({ s, spec, act, mayMove }: { s: ActivitySession; spec: ArrangeSpec; act: (a: ActivityAction) => void; mayMove: boolean }) {
  const reveal = s.phase === 'reveal';
  const roomBoard = s.data.board ?? {};
  const wrong = reveal ? (s.data.wrong ?? []) : null;
  const pieces = arrangeRoundPieces(spec, s.round);
  const [labels, setLabels] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastLive = useRef(0);
  // Where I just put things, shown until the room's board agrees (no flicker back while the move travels).
  const [pending, setPending] = useState<Record<string, ArrangePos | null>>({});
  useEffect(() => {
    setPending((cur) => {
      let changed = false;
      const next = { ...cur };
      for (const [id, pos] of Object.entries(cur)) {
        if (pos === null ? !roomBoard[id] : sameSpot(roomBoard[id], pos)) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : cur;
    });
  }, [roomBoard]);
  useEffect(() => {
    if (Object.keys(pending).length === 0) return;
    const t = setTimeout(() => setPending({}), 2000);
    return () => clearTimeout(t);
  }, [pending]);
  // A new round / a reset: nothing selected, nothing pending.
  useEffect(() => {
    setSel(null);
    setPending({});
  }, [s.session_id, s.round, s.phase]);

  const board = useMemo(() => {
    const b: Record<string, ArrangePos> = { ...roomBoard };
    for (const [id, pos] of Object.entries(pending)) {
      if (pos) b[id] = pos;
      else delete b[id];
    }
    return b;
  }, [roomBoard, pending]);

  /**
   * The board spot under the pointer (null when the pointer is off the room). With a `lift` the thing is
   * held that far above the finger — kept on the board while the finger is on it, so lifting never
   * drops a thing off the top edge by accident.
   */
  const toBoard = useCallback((cx: number, cy: number, lift = 0) => {
    const el = svgRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return null;
    const x = ((cx - r.left) / r.width) * ARRANGE_BOARD_W;
    const y = ((Math.max(r.top, cy - lift) - r.top) / r.height) * spec.room.h;
    return { x: Math.min(ARRANGE_BOARD_W, Math.max(0, x)), y: Math.min(spec.room.h, Math.max(0, y)) };
  }, [spec.room.h]);

  const place = useCallback((id: string, at: { x: number; y: number }, r: number, wantUnder: boolean) => {
    const x = Math.floor(at.x + 0.5);
    const y = Math.floor(at.y + 0.5);
    const under = wantUnder && !!underFixtureAt(spec, x, y);
    const pos: ArrangePos = { x, y, r, under };
    setPending((cur) => ({ ...cur, [id]: pos }));
    act({ type: 'arrange_move', item: id, x, y, r, under });
  }, [act, spec]);

  const remove = useCallback((id: string) => {
    setPending((cur) => ({ ...cur, [id]: null }));
    act({ type: 'arrange_remove', item: id });
  }, [act]);

  const begin = (id: string, from: 'tray' | 'board', e: ReactPointerEvent) => {
    if (!mayMove || reveal || e.button > 0) return;
    e.preventDefault();
    e.stopPropagation();
    const pos = board[id];
    const touch = e.pointerType === 'touch' || e.pointerType === 'pen';
    const swipeX = touch && from === 'tray' && trayScrollsSideways(e.currentTarget);
    setDrag({ id, from, lift: touch ? LIFT_PX : 0, touch, swipeX, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, moved: false, r: pos?.r ?? 0, under: pos?.under ?? false });
  };

  // While dragging: follow the pointer anywhere on the page; send the spot live (throttled); drop on up.
  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      const ddx = e.clientX - d.sx;
      const ddy = e.clientY - d.sy;
      // A finger in the tray: a sideways swipe scrolls the tray (the browser takes it: pointercancel); only
      // a drag that goes mostly up / down lifts the thing out.
      const sideways = d.swipeX && Math.abs(ddx) > Math.abs(ddy);
      const moved = d.moved || (!sideways && Math.hypot(ddx, ddy) > (d.touch ? 8 : 5));
      setDrag({ ...d, cx: e.clientX, cy: e.clientY, moved });
      if (!moved) return;
      const at = toBoard(e.clientX, e.clientY, d.lift);
      const now = Date.now();
      if (at && now - lastLive.current >= ARRANGE_LIVE_MS) {
        lastLive.current = now;
        const x = Math.floor(at.x + 0.5);
        const y = Math.floor(at.y + 0.5);
        act({ type: 'arrange_move', item: d.id, x, y, r: d.r, under: d.under && !!underFixtureAt(spec, x, y) });
      }
    };
    const up = (e: PointerEvent) => {
      const d = dragRef.current;
      if (d && e.pointerId !== d.pointerId) return;
      setDrag(null);
      if (!d) return;
      if (!d.moved) {
        setSel((cur) => (cur === d.id ? null : d.id));
        return;
      }
      const at = toBoard(e.clientX, e.clientY, d.lift);
      if (at) place(d.id, at, d.r, d.under);
      else if (d.from === 'board') remove(d.id);
      setSel(null);
    };
    const cancel = (e: PointerEvent) => {
      if (dragRef.current && e.pointerId !== dragRef.current.pointerId) return;
      setDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
    // Re-subscribe only when a drag starts / ends (dragRef carries the live values).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag === null]);

  // Tap a thing, then tap the room: it goes there.
  const onRoomClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!sel || reveal || !mayMove) return;
    if ((e.target as Element).closest('[data-piece]')) return;
    const at = toBoard(e.clientX, e.clientY);
    if (!at) return;
    const cur = board[sel];
    place(sel, at, cur?.r ?? 0, false);
    setSel(null);
  };

  const dragging = drag?.moved ? drag : null;
  const dragAt = dragging ? toBoard(dragging.cx, dragging.cy, dragging.lift) : null;
  const dragPiece = dragging ? arrangePiece(spec, dragging.id) : null;
  const tray = pieces.filter((p) => !board[p.id] || dragging?.id === p.id && dragging.from === 'tray');
  const selPiece = sel ? arrangePiece(spec, sel) : null;
  const selPos = sel ? board[sel] : undefined;
  const canUnder = !!(selPos && underFixtureAt(spec, selPos.x, selPos.y));

  return (
    <div className="arr-arranger" data-testid="arrange-arranger">
      <div className="arr-tools">
        <span className="act-muted" data-testid="arrange-hint">
          {reveal ? 'Checked — see what moved.'
            : !mayMove ? 'Their room, live.'
            : sel && !board[sel] ? 'Now tap the room where it goes.'
            : sel ? 'Tap the room to move it there — or turn it, or send it back.'
            : 'Tap a thing, then tap the room — or drag it in.'}
        </span>
        <button type="button" className={`arr-toggle${labels ? ' on' : ''}`} aria-pressed={labels} onClick={() => setLabels((v) => !v)} data-testid="arrange-labels">字 Labels</button>
      </div>
      <div className="arr-board-wrap">
        <Room spec={spec} labels={labels} svgRef={svgRef} onClick={onRoomClick} testId="arrange-board" className={sel && !reveal && mayMove ? 'placing' : ''}>
          <Pieces
            spec={spec}
            round={s.round}
            board={board}
            wrong={wrong}
            labels={labels}
            hide={dragging ? dragging.id : null /* its live copy on the room would double the ghost */}
            onPiece={mayMove && !reveal ? (id, e) => begin(id, 'board', e) : undefined}
            selected={sel}
            testId="arrange-piece"
          />
          {dragging && dragAt && dragPiece && (
            <Placed shape={dragPiece.shape} w={dragPiece.w} h={dragPiece.h} x={dragAt.x} y={dragAt.y} r={dragging.r} opacity={0.85} pointerEvents="none" data-testid="arrange-dragging" />
          )}
        </Room>
      {selPiece && selPos && !reveal && mayMove && (
        <div className="arr-selbar" data-testid="arrange-selbar">
          <span className="arr-selname">{labels ? selPiece.hanzi : 'Selected'}</span>
          {selPiece.turns && (
            <button type="button" className="act-secondary" onClick={() => place(selPiece.id, selPos, arrangeNextTurn(selPiece, selPos.r), selPos.under)} data-testid="arrange-turn">⟳ Turn</button>
          )}
          {canUnder && (
            <button type="button" className="act-secondary" onClick={() => place(selPiece.id, selPos, selPos.r, !selPos.under)} data-testid="arrange-under">
              {selPos.under ? '⬆ On top' : '⬇ Under it'}
            </button>
          )}
          <button type="button" className="act-secondary" onClick={() => { remove(selPiece.id); setSel(null); }} data-testid="arrange-to-tray">↩ Tray</button>
        </div>
      )}
      </div>
      {!reveal && (
        <div className="arr-tray" data-testid="arrange-tray" aria-label="Things to put in the room">
          {tray.length === 0 ? (
            <span className="act-muted">Everything is in the room{mayMove ? ' — say 好了 and Check.' : '.'}</span>
          ) : tray.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`arr-tray-piece${sel === p.id ? ' on' : ''}${dragging?.id === p.id ? ' lifting' : ''}`}
              onPointerDown={(e) => begin(p.id, 'tray', e)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel((c) => (c === p.id ? null : p.id)); } }}
              disabled={!mayMove}
              aria-label={labels ? p.hanzi : 'A thing to place'}
              data-testid="arrange-tray-piece"
              data-piece={p.id}
            >
              <Thumb piece={p} />
              {labels && <span className="arr-tray-label" lang="zh">{p.hanzi}</span>}
            </button>
          ))}
        </div>
      )}
      {dragging && !dragAt && dragPiece && (
        <div className="arr-float" style={{ left: dragging.cx, top: dragging.cy - dragging.lift }} aria-hidden="true">
          <Thumb piece={dragPiece} size={56} />
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ the guide's side

function GuideSide({ s, spec, speak, solo, arrangerName }: { s: ActivitySession; spec: ArrangeSpec; speak: (t: string) => void; solo: boolean; arrangerName: string }) {
  const rd = spec.rounds[s.round];
  const board = s.data.board ?? {};
  const reveal = s.phase === 'reveal';
  const wrong = reveal ? (s.data.wrong ?? []) : null;
  const verdicts = arrangeVerdicts(spec, s.round, board);
  // One row per sentence: copies said together ("把两把椅子…") share a row, scored by all their spots.
  const rows: { hanzi: string; t: NonNullable<typeof rd>['targets'][number]; idx: number[] }[] = [];
  (rd?.targets ?? []).forEach((t, i) => {
    const same = rows.find((r) => r.hanzi === t.say.hanzi);
    if (same) same.idx.push(i);
    else rows.push({ hanzi: t.say.hanzi, t, idx: [i] });
  });
  const targetBoard: Record<string, ArrangePos> = {};
  for (const t of rd?.targets ?? []) targetBoard[t.piece] = { x: t.x, y: t.y, r: t.r ?? 0, under: t.under === true };
  return (
    <div className="arr-guide" data-testid="arrange-guide">
      <div className="arr-boards">
        <figure className="arr-fig">
          <figcaption>🎯 The room should look like this</figcaption>
          <Room spec={spec} labels pinyin testId="arrange-target-board">
            <Pieces spec={spec} round={s.round} board={targetBoard} wrong={null} labels pinyin testId="arrange-target-piece" />
          </Room>
        </figure>
        {!solo && (
          <figure className="arr-fig">
            <figcaption>👀 {arrangerName}’s room, live</figcaption>
            <Room spec={spec} labels={false} testId="arrange-live-board">
              <Pieces spec={spec} round={s.round} board={board} wrong={wrong} labels={false} testId="arrange-live-piece" />
            </Room>
          </figure>
        )}
      </div>
      <div className="arr-say" data-testid="arrange-say-list">
        <p className="arr-say-head">Say it in Chinese — one thing at a time:</p>
        {rows.map(({ t, idx }) => {
          const p = arrangePiece(spec, t.piece);
          const placed = idx.every((i) => !!board[rd!.targets[i].piece]);
          const right = idx.every((i) => verdicts[i]?.verdict === 'right');
          const state = reveal ? (right ? 'right' : 'wrong') : placed ? 'placed' : 'tray';
          return (
            <div key={t.piece} className={`arr-say-row ${state}`} data-testid="arrange-say" data-piece={t.piece} data-state={state} data-count={idx.length}>
              <button type="button" className="act-play arr-say-play" onClick={() => speak(t.say.hanzi)} aria-label={`Play: ${t.say.hanzi}`}>▶</button>
              <span className="arr-say-text">
                <span className="arr-say-hanzi" lang="zh">{t.say.hanzi}</span>
                <span className="arr-say-py">{t.say.pinyin}</span>
                <span className="arr-say-en">{t.say.english}</span>
              </span>
              <span className="arr-say-state" title={p ? `${p.hanzi} ${p.pinyin} — ${p.english}` : ''}>
                {state === 'right' ? '✓' : state === 'wrong' ? '✗' : state === 'placed' ? '●' : '○'}
              </span>
            </div>
          );
        })}
      </div>
      <WordsPanel spec={spec} round={s.round} />
    </div>
  );
}

function WordsPanel({ spec, round }: { spec: ArrangeSpec; round: number }) {
  const now = new Set(spec.rounds[round]?.words ?? []);
  return (
    <details className="arr-words" open data-testid="arrange-words">
      <summary>Words for this game</summary>
      <ul>
        {spec.words.map((w) => (
          <li key={w.hanzi} className={now.has(w.hanzi) ? 'now' : ''}>
            <span className="arr-word-hanzi" lang="zh">{w.hanzi}</span>
            <span className="arr-word-py">{w.pinyin}</span>
            <span className="arr-word-en">{w.english}</span>
          </li>
        ))}
      </ul>
      <p className="act-muted">This round’s words are highlighted.</p>
    </details>
  );
}

// ------------------------------------------------------------------ Check's result (both sides)

function CheckResult({ spec, round, board, right, total }: { spec: ArrangeSpec; round: number; board: Record<string, ArrangePos>; right: number; total: number }) {
  const verdicts = arrangeVerdicts(spec, round, board);
  const targets = spec.rounds[round]?.targets ?? [];
  const missed = verdicts.map((v, i) => ({ ...v, t: targets[i] })).filter((v, i, all) => v.verdict !== 'right'
    && all.findIndex((o) => o.verdict === v.verdict && o.t?.say.hanzi === v.t?.say.hanzi && arrangePiece(spec, o.piece)?.hanzi === arrangePiece(spec, v.piece)?.hanzi) === i);
  const all = right === total;
  return (
    <div className={`arr-result ${all ? 'all' : ''}`} data-testid="arrange-result">
      <div className={`act-verdict ${all ? 'right' : 'wrong'}`} data-testid="arrange-score">
        {all ? `🎉 ${right} / ${total} — all in the right place!` : `${right} / ${total} in the right place`}
      </div>
      {missed.length > 0 && (
        <ul className="arr-missed" data-testid="arrange-wrong">
          {missed.map(({ piece, verdict, t }) => {
            const p = arrangePiece(spec, piece);
            return (
              <li key={piece} data-piece={piece}>
                <span className="arr-missed-what" lang="zh">{p?.hanzi} <span className="arr-say-py">{p?.pinyin}</span></span>
                <span className="arr-missed-why">✗ {ARRANGE_REASON[verdict as Exclude<ArrangeVerdict, 'right'>]}</span>
                {t && <span className="arr-missed-say" lang="zh">{t.say.hanzi} <span className="arr-say-py">{t.say.pinyin}</span></span>}
              </li>
            );
          })}
        </ul>
      )}
      <p className="act-muted">Dashed green outlines show where the ringed things belong.</p>
    </div>
  );
}
