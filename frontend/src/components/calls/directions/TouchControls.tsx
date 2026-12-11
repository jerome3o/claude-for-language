/**
 * 🧭 Directions on a phone: the walker's on-screen controls over the 3D view — docs/VIDEO_CALLS.md
 * "Directions → On a phone".
 *
 * - **Left thumb: a joystick** that appears where the thumb lands (the lower part of the left half):
 *   push up to walk (part-way = slower), left / right to turn (to steer a ride). It follows the thumb
 *   when pushed past its edge, so pulling back answers at once.
 * - **Anywhere else: drag to look** (turn and look up / down). Both at once (multitouch).
 * - **Hold ⏩ to go faster** (Shift on a keyboard): runs on foot, the fast speed on a ride.
 * - The context action (骑车 / 下车 / 问路) is the shell's big button; ↺ Back to start is in the HUD.
 *
 * Nothing here moves anything: it writes the TouchInput the engine reads every walking step (the same
 * movement code as the keys). The overlay takes every touch (touch-action: none — no scrolling, no
 * pinch-zoom, no long-press menu) and lets go of everything on pause, cancel or unmount.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { stickVector, type TouchInput } from './touchInput';

/** How far (CSS px) the thumb goes for full speed. */
const STICK_RADIUS = 52;

export interface TouchControlsProps {
  input: TouchInput;
  /** The round is being played (else every touch is ignored and the stick lets go). */
  active: boolean;
  /** On a ride: the hold button says 加速 instead of 跑. */
  riding: boolean;
  /** The first touch of the game (the shell hides the hint, reports it once). */
  onFirstTouch?: () => void;
}

interface StickState {
  id: number;
  ox: number;
  oy: number;
}

export function TouchControls({ input, active, riding, onFirstTouch }: TouchControlsProps) {
  const zone = useRef<HTMLDivElement | null>(null);
  const base = useRef<HTMLDivElement | null>(null);
  const knob = useRef<HTMLDivElement | null>(null);
  const stick = useRef<StickState | null>(null);
  const look = useRef<{ id: number; x: number; y: number } | null>(null);
  const [stickOn, setStickOn] = useState(false);
  const [boost, setBoost] = useState(false);
  const firstTouch = useRef(onFirstTouch);
  firstTouch.current = onFirstTouch;
  const touched = useRef(false);

  const letGo = () => {
    stick.current = null;
    look.current = null;
    input.reset();
    setStickOn(false);
    setBoost(false);
  };

  // Paused (found it, off the stage, a hidden tab) or gone: nothing stays pressed.
  useEffect(() => {
    if (!active) letGo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
  useEffect(() => () => input.reset(), [input]);

  const place = (s: StickState, x: number, y: number) => {
    if (base.current) base.current.style.transform = `translate(${s.ox}px, ${s.oy}px)`;
    if (knob.current) knob.current.style.transform = `translate(${x}px, ${y}px)`;
  };

  const local = (e: ReactPointerEvent) => {
    const r = zone.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
  };

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!active || !zone.current) return;
    if (!touched.current) {
      touched.current = true;
      try {
        firstTouch.current?.();
      } catch {
        /* reporting must never break the controls */
      }
    }
    const p = local(e);
    const inStickZone = p.x < p.w * 0.5 && p.y > p.h * 0.3;
    if (inStickZone && !stick.current) {
      const s = { id: e.pointerId, ox: p.x, oy: p.y };
      stick.current = s;
      place(s, p.x, p.y);
      setStickOn(true);
    } else if (!look.current) {
      look.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    } else {
      return;
    }
    try {
      zone.current.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer is already gone */
    }
  };

  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = stick.current;
    if (s && s.id === e.pointerId) {
      e.preventDefault();
      const p = local(e);
      // Pushed past the edge: the stick's centre follows the thumb (pulling back answers at once).
      const d = Math.hypot(p.x - s.ox, p.y - s.oy);
      if (d > STICK_RADIUS) {
        const k = (d - STICK_RADIUS) / d;
        s.ox += (p.x - s.ox) * k;
        s.oy += (p.y - s.oy) * k;
      }
      const v = stickVector(s.ox, s.oy, p.x, p.y, STICK_RADIUS);
      input.setStick(v.x, v.y);
      place(s, p.x, p.y);
      return;
    }
    const l = look.current;
    if (l && l.id === e.pointerId) {
      e.preventDefault();
      input.look(e.clientX - l.x, e.clientY - l.y);
      l.x = e.clientX;
      l.y = e.clientY;
    }
  };

  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (stick.current?.id === e.pointerId) {
      stick.current = null;
      input.setStick(0, 0);
      setStickOn(false);
    }
    if (look.current?.id === e.pointerId) look.current = null;
  };

  const boostDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!active) return;
    input.boost = true;
    setBoost(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* gone */
    }
  };
  const boostUp = () => {
    input.boost = false;
    setBoost(false);
  };

  return (
    <div
      className={`dir-touch${stickOn ? ' sticking' : ''}`}
      ref={zone}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onLostPointerCapture={up}
      onContextMenu={(e) => e.preventDefault()}
      data-testid="directions-touch"
      aria-label="Left thumb: walk and turn. Drag anywhere else to look around."
    >
      <div className="dir-stick-rest" aria-hidden="true">
        <span>走</span>
      </div>
      <div className="dir-stick" ref={base} aria-hidden="true" hidden={!stickOn} data-testid="directions-stick" />
      <div className="dir-stick-knob" ref={knob} aria-hidden="true" hidden={!stickOn} />
      <button
        type="button"
        className={`dir-boost${boost ? ' on' : ''}`}
        onPointerDown={boostDown}
        onPointerUp={boostUp}
        onPointerCancel={boostUp}
        onLostPointerCapture={boostUp}
        onContextMenu={(e) => e.preventDefault()}
        aria-pressed={boost}
        aria-label={riding ? 'Hold to go faster' : 'Hold to run'}
        data-testid="directions-boost"
      >
        <span aria-hidden="true">⏩</span>
        <small>{riding ? '加速' : '跑'}</small>
      </button>
    </div>
  );
}
