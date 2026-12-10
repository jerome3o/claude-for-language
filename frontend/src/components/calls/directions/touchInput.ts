/**
 * 🧭 Directions: the walker's on-screen controls → the 3D view, outside React (like the pose bus).
 * The touch overlay (TouchControls.tsx) writes the left thumb's joystick, the look drags and the
 * hold-to-go-faster button here; the engine (game/engine.ts) reads them every walking step and feeds
 * them to the SAME movement code as the keyboard (shared/directions/world.ts) — no second physics.
 * docs/VIDEO_CALLS.md "Directions → On a phone".
 */
export class TouchInput {
  /** The joystick, each −1…1: x = turn / steer (right +), y = walk / pedal (forward +). */
  stickX = 0;
  stickY = 0;
  /** The hold-to-go-faster button (Shift on a keyboard). */
  boost = false;
  /** Look drags not yet applied (CSS px). */
  private dx = 0;
  private dy = 0;

  setStick(x: number, y: number): void {
    this.stickX = clampUnit(x);
    this.stickY = clampUnit(y);
  }

  look(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    // A single move event is never more than a screen away (a stray jump can't spin the view).
    this.dx += Math.max(-400, Math.min(400, dx));
    this.dy += Math.max(-400, Math.min(400, dy));
  }

  /** The look drags since the last call (and forget them). */
  takeLook(): [number, number] {
    const out: [number, number] = [this.dx, this.dy];
    this.dx = 0;
    this.dy = 0;
    return out;
  }

  /** Everything let go (pause, a new round, the overlay unmounting). */
  reset(): void {
    this.stickX = 0;
    this.stickY = 0;
    this.boost = false;
    this.dx = 0;
    this.dy = 0;
  }
}

function clampUnit(v: number): number {
  return Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}

/** A phone / tablet: the on-screen controls are shown (the keyboard still works if there is one). */
export function isTouchDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

/**
 * The joystick's vector from where the thumb landed (`ox`, `oy`) to where it is now, as −1…1 with a
 * small dead zone and an eased response (fine control near the centre, full speed at the edge).
 * `radius` = how far (px) counts as full. Pure (tested).
 */
export function stickVector(ox: number, oy: number, x: number, y: number, radius: number, dead = 0.12): { x: number; y: number; len: number } {
  const dx = x - ox;
  const dy = y - oy;
  const d = Math.hypot(dx, dy);
  if (!(radius > 0) || !Number.isFinite(d) || d === 0) return { x: 0, y: 0, len: 0 };
  const raw = Math.min(1, d / radius);
  if (raw <= dead) return { x: 0, y: 0, len: 0 };
  const len = Math.pow((raw - dead) / (1 - dead), 1.4);
  // A thumb pushed sideways to turn shouldn't creep forward (and the other way): snap a small axis to 0.
  const snap = (v: number) => (Math.abs(v) < 0.1 * Math.max(len, 0.5) ? 0 : v);
  return { x: snap((dx / d) * len), y: snap((-dy / d) * len), len };
}
