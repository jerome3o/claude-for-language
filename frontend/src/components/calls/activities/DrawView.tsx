/**
 * ✏️ Draw what I say (我说你画) — docs/VIDEO_CALLS.md "In-call activities → Draw what I say".
 *
 * The DESCRIBER (a) sees a simple scene (emoji and coloured shapes on a 3 × 3 grid) and describes it in Chinese; a
 * 💡 word list (EN / 中文) helps. The DRAWER (b) draws on a shared canvas with a finger (8 colours, ↶ undo, 🗑 clear) —
 * each stroke is simplified to at most DRAW_MAX_POINTS points before it is sent. Done (either) shows the scene and the
 * drawing side by side; the describer ticks what came out right (what, how many, where, colour), the score follows.
 *
 * The view sits in its own error boundary, so a bad session can only blank this part of the tile, never the call.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DRAW_COLOURS,
  DRAW_H,
  DRAW_MAX_POINTS,
  DRAW_W,
  drawChecklist,
  drawColour,
  drawShapePoints,
  drawSimplify,
  drawThingSpots,
  type ActivityAction,
  type DrawScene,
  type DrawSpec,
  type DrawStroke,
  type DrawThing,
} from '@shared/call-activities';
import { track } from '../../../services/analytics';
import { CardLangToggle, Say, useCardLanguage } from '../../../hooks/useCardLanguage';
import { TileErrorBoundary } from '../TileErrorBoundary';
import type { BodyProps } from './ActivityViews';

type Props = BodyProps & { spec: DrawSpec };

export function DrawView(p: Props) {
  return (
    <TileErrorBoundary name="Draw what I say">
      <DrawInner {...p} />
    </TileErrorBoundary>
  );
}

function DrawInner(p: Props) {
  const { session: s, me, role, spec } = p;
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  const scene = spec.scenes[s.round];
  const reveal = s.phase === 'reveal';

  // Analytics: once a scene's score is final (it moves on), from the describer's device (or the solo player's).
  const last = useRef<{ id: string; round: number; phase: string } | null>(null);
  useEffect(() => {
    const prev = last.current;
    last.current = { id: s.session_id, round: s.round, phase: s.phase };
    if (!prev || prev.id !== s.session_id || prev.phase !== 'reveal' || (prev.round === s.round && s.phase === 'reveal')) return;
    if (s.roles.a !== me) return;
    const r = s.results.find((x) => x.round === prev.round);
    if (!r) return;
    track('call.draw_end', { round: prev.round, right: r.items_right ?? 0, total: r.items_total ?? 0, role: solo ? 'solo' : 'describer' });
  }, [s, me, solo]);

  if (!scene) return <p className="act-muted">No picture here.</p>;
  const describer = <DescriberPanel scene={scene} spec={spec} />;
  const drawer = <DrawerPanel {...p} />;
  return (
    <div className="dw" data-testid="draw-view" data-view={solo ? 'solo' : role === 'a' ? 'describer' : 'drawer'} data-round={s.round}>
      <p className="bk-round">
        ✏️ Picture {s.round + 1} of {spec.scenes.length}
        {(solo || role === 'a' || reveal) && <>: {scene.title.english} · <span lang="zh">{scene.title.hanzi}</span></>}
      </p>
      {reveal ? (
        <DrawResult {...p} scene={scene} />
      ) : solo ? (
        <div className="bk-solo">
          <section className="bk-side" data-testid="draw-solo-describer"><h3 className="arr-h">🗣 Describer</h3>{describer}</section>
          <section className="bk-side" data-testid="draw-solo-drawer"><h3 className="arr-h">✏️ Drawer</h3>{drawer}</section>
        </div>
      ) : role === 'a' ? (
        <>
          {describer}
          <p className="act-muted dw-status" data-testid="draw-status">✏️ {s.names[s.roles.b] ?? 'Your partner'} is drawing — {(s.data.strokes ?? []).length} stroke{(s.data.strokes ?? []).length === 1 ? '' : 's'} so far</p>
          {p.can({ type: 'reveal' }) && (
            <div className="act-actions">
              <button type="button" className="act-primary secondary" onClick={() => p.act({ type: 'reveal' })} data-testid="draw-done">✓ Done — compare</button>
            </div>
          )}
        </>
      ) : drawer}
    </div>
  );
}

// ------------------------------------------------------------------ the scene (SVG)

const GROUND: Record<DrawScene['ground'], { sky: string; floor: string; at: number }> = {
  grass: { sky: '#e0f2fe', floor: '#bbf7d0', at: 0.62 },
  table: { sky: '#fef3c7', floor: '#e7c9a0', at: 0.2 },
  wall: { sky: '#f3f4f6', floor: '#d6d3d1', at: 0.9 },
  none: { sky: '#ffffff', floor: '#ffffff', at: 1 },
};

function ThingMarks({ t }: { t: DrawThing }) {
  const c = drawColour(t.colour)?.hex ?? '#111827';
  return (
    <>
      {drawThingSpots(t).map((p, i) =>
        t.emoji ? (
          <text key={i} x={p.x} y={p.y} fontSize={p.size} textAnchor="middle" dominantBaseline="central">{t.emoji}</text>
        ) : t.shape === 'circle' ? (
          <circle key={i} cx={p.x} cy={p.y} r={p.size / 2} fill={c} />
        ) : t.shape === 'heart' ? (
          <path key={i} d={heartPath(p.x, p.y, p.size)} fill={c} />
        ) : (
          <polygon key={i} points={drawShapePoints(t.shape ?? 'square', p.x, p.y, p.size).map(([x, y]) => `${x},${y}`).join(' ')} fill={c} />
        ),
      )}
    </>
  );
}

/** A heart in a size × size box round (cx, cy). */
function heartPath(cx: number, cy: number, size: number): string {
  const h = size / 2;
  return `M ${cx} ${cy + h * 0.85} C ${cx - h * 1.3} ${cy - h * 0.1}, ${cx - h * 0.6} ${cy - h * 1.1}, ${cx} ${cy - h * 0.35} C ${cx + h * 0.6} ${cy - h * 1.1}, ${cx + h * 1.3} ${cy - h * 0.1}, ${cx} ${cy + h * 0.85} Z`;
}

export function SceneSvg({ scene, testId = 'draw-scene' }: { scene: DrawScene; testId?: string }) {
  const g = GROUND[scene.ground] ?? GROUND.none;
  return (
    <svg className="dw-svg" viewBox={`0 0 ${DRAW_W} ${DRAW_H}`} role="img" aria-label={scene.title.english} data-testid={testId}>
      <rect x={0} y={0} width={DRAW_W} height={DRAW_H} fill={g.sky} />
      {g.at < 1 && <rect x={0} y={DRAW_H * g.at} width={DRAW_W} height={DRAW_H * (1 - g.at)} fill={g.floor} />}
      {scene.things.map((t) => <ThingMarks key={t.id} t={t} />)}
    </svg>
  );
}

export function StrokesSvg({ strokes, pending = [], testId }: { strokes: readonly DrawStroke[]; pending?: readonly DrawStroke[]; testId?: string }) {
  return (
    <>
      {[...strokes, ...pending].map((st, i) => {
        const pts: string[] = [];
        for (let k = 0; k + 1 < st.p.length; k += 2) pts.push(`${st.p[k]},${st.p[k + 1]}`);
        if (pts.length === 1) pts.push(pts[0]);
        return <polyline key={i} points={pts.join(' ')} fill="none" stroke={DRAW_COLOURS[st.c]?.hex ?? '#111827'} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" data-testid={testId} />;
      })}
    </>
  );
}

// ------------------------------------------------------------------ the describer

function DescriberPanel({ scene, spec }: { scene: DrawScene; spec: DrawSpec }) {
  const [lang, setLang] = useCardLanguage('a');
  return (
    <div className="dw-describer" data-testid="draw-describer">
      <SceneSvg scene={scene} />
      <div className="bk-card dw-words" data-lang={lang}>
        <div className="bk-card-head">
          <span className="bk-card-title">Describe it in Chinese: what, how many, where, which colour</span>
          <CardLangToggle lang={lang} set={setLang} testId="draw-lang" />
        </div>
        <ul className="dw-word-list" data-testid="draw-words">
          {scene.things.map((t) => (
            <li key={t.id}>
              <span aria-hidden="true">{t.emoji ?? '◆'}</span> <Say w={t.word} show={lang} inline />
              {t.count > 1 && <span className="act-muted"> ×{t.count}</span>}
            </li>
          ))}
        </ul>
      </div>
      <details className="arr-words bk-phrases" data-testid="draw-phrases">
        <summary>💬 You can say</summary>
        <ul>{spec.describer_phrases.map((w, i) => <li key={i} className="now"><Say w={w} show={lang === 'en' ? 'en' : 'both'} /></li>)}</ul>
      </details>
    </div>
  );
}

// ------------------------------------------------------------------ the drawer (the canvas)

function DrawerPanel({ session: s, can, act }: Props) {
  const strokes = s.data.strokes ?? [];
  const [colour, setColour] = useState(0);
  const [live, setLive] = useState<number[] | null>(null);
  const [pending, setPending] = useState<DrawStroke[]>([]);
  const svg = useRef<SVGSVGElement | null>(null);
  const pointer = useRef<number | null>(null);
  // A stroke the room has taken comes back in the session: drop our copy.
  useEffect(() => {
    setPending([]);
  }, [strokes.length, s.session_id, s.round]);

  const at = (e: React.PointerEvent): [number, number] => {
    const r = svg.current!.getBoundingClientRect();
    const x = Math.round(((e.clientX - r.left) / r.width) * DRAW_W);
    const y = Math.round(((e.clientY - r.top) / r.height) * DRAW_H);
    return [Math.max(0, Math.min(DRAW_W, x)), Math.max(0, Math.min(DRAW_H, y))];
  };
  const canDraw = can({ type: 'draw_stroke', c: colour, p: [1, 1] });
  const finish = () => {
    const pts = live;
    setLive(null);
    pointer.current = null;
    if (!pts || pts.length < 2) return;
    const p = drawSimplify(pts, DRAW_MAX_POINTS);
    const a: ActivityAction = { type: 'draw_stroke', c: colour, p };
    if (!can(a)) return;
    setPending((x) => [...x, { c: colour, p }]);
    act(a);
  };
  return (
    <div className="dw-drawer" data-testid="draw-drawer">
      <p className="act-instr dw-instr">Listen and draw what you hear. You can ask: 在哪儿？几个？什么颜色？</p>
      <svg
        ref={svg}
        className={`dw-svg dw-canvas${canDraw ? '' : ' off'}`}
        viewBox={`0 0 ${DRAW_W} ${DRAW_H}`}
        onPointerDown={(e) => {
          if (!canDraw || pointer.current !== null) return;
          pointer.current = e.pointerId;
          (e.target as Element).setPointerCapture?.(e.pointerId);
          setLive(at(e));
        }}
        onPointerMove={(e) => {
          if (pointer.current !== e.pointerId) return;
          const [x, y] = at(e);
          setLive((pts) => (pts ? [...pts, x, y] : pts));
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        data-testid="draw-canvas"
        data-strokes={strokes.length}
      >
        <rect x={0} y={0} width={DRAW_W} height={DRAW_H} fill="#ffffff" />
        <StrokesSvg strokes={strokes} pending={[...pending, ...(live ? [{ c: colour, p: live }] : [])]} testId="draw-stroke" />
      </svg>
      <div className="dw-tools">
        <div className="dw-palette" role="radiogroup" aria-label="Colour">
          {DRAW_COLOURS.map((c, i) => (
            <button key={c.id} type="button" role="radio" aria-checked={colour === i} aria-label={c.word.english} className={`dw-swatch${colour === i ? ' on' : ''}`} style={{ background: c.hex }} onClick={() => setColour(i)} data-testid={`draw-colour-${c.id}`} />
          ))}
        </div>
        <div className="dw-tool-btns">
          <button type="button" className="act-primary secondary" disabled={!can({ type: 'draw_undo' })} onClick={() => act({ type: 'draw_undo' })} data-testid="draw-undo">↶ Undo</button>
          <button type="button" className="act-primary secondary" disabled={!can({ type: 'draw_clear' })} onClick={() => act({ type: 'draw_clear' })} data-testid="draw-clear">🗑 Clear</button>
          {can({ type: 'reveal' }) && <button type="button" className="act-primary" onClick={() => act({ type: 'reveal' })} data-testid="draw-done-drawer">✓ Done</button>}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the reveal

function DrawResult({ session: s, can, act, spec, scene }: Props & { scene: DrawScene }) {
  const list = useMemo(() => drawChecklist(scene), [scene]);
  const ticks = s.data.ticks ?? [];
  const r = s.results.find((x) => x.round === s.round);
  const last = s.round + 1 >= spec.scenes.length;
  const mayTick = list.length > 0 && (can({ type: 'draw_tick', item: list[0].id, on: !ticks.includes(list[0].id) }));
  return (
    <div className="dw-result" data-testid="draw-result">
      <div className="dw-compare">
        <figure>
          <SceneSvg scene={scene} testId="draw-result-scene" />
          <figcaption>The picture</figcaption>
        </figure>
        <figure>
          <svg className="dw-svg" viewBox={`0 0 ${DRAW_W} ${DRAW_H}`} data-testid="draw-result-drawing">
            <rect x={0} y={0} width={DRAW_W} height={DRAW_H} fill="#ffffff" />
            <StrokesSvg strokes={s.data.strokes ?? []} />
          </svg>
          <figcaption>The drawing</figcaption>
        </figure>
      </div>
      <p className="hg-result-head dw-score" data-testid="draw-score">{r?.items_right ?? 0} / {r?.items_total ?? list.length} right</p>
      <p className="act-muted">{mayTick ? 'Tick everything the drawing got right:' : 'The describer ticks what the drawing got right:'}</p>
      <ul className="dw-checks" data-testid="draw-checklist">
        {list.map((c) => {
          const on = ticks.includes(c.id);
          const t = scene.things.find((x) => x.id === c.thing);
          const a: ActivityAction = { type: 'draw_tick', item: c.id, on: !on };
          return (
            <li key={c.id}>
              <button type="button" className={`dw-check${on ? ' on' : ''}`} aria-pressed={on} disabled={!can(a)} onClick={() => act(a)} data-testid="draw-tick" data-id={c.id}>
                <span className="dw-check-box" aria-hidden="true">{on ? '✓' : ''}</span>
                <span aria-hidden="true">{t?.emoji ?? '◆'}</span>
                <span className="dw-check-text">
                  {c.kind === 'what' ? (
                    <Say w={c.label} show="both" inline />
                  ) : (
                    <>
                      <span lang="zh">{t?.word.hanzi}</span> — <Say w={c.label} show="both" inline />
                    </>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="hg-key" data-testid="draw-key">
        <h4 className="bk-h4">How to say it</h4>
        <ul>{scene.things.map((t) => <li key={t.id}><Say w={t.say} show="both" /></li>)}</ul>
      </div>
      {can({ type: 'next' }) && (
        <div className="act-actions">
          <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="activity-next">{last ? 'Finish ▸' : 'Next picture ▸'}</button>
        </div>
      )}
    </div>
  );
}
