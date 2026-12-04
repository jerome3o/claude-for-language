/**
 * 🧭 Directions: the walker's pose, outside React. The room's `pose` messages (~10 Hz) land here
 * (useCall), the guide's map and "his view" subscribe; in a solo call the walker's own game
 * publishes here too. Never React state: ten re-renders a second of the whole call would be waste.
 */
import type { DirectionsPose } from '@shared/call-activities';

export interface PoseSample {
  p: DirectionsPose;
  session: string;
  /** performance.now() when it arrived. */
  at: number;
}

export class PoseBus {
  last: PoseSample | null = null;
  private subs = new Set<(s: PoseSample | null) => void>();

  publish(p: DirectionsPose, session: string): void {
    this.last = { p, session, at: typeof performance !== 'undefined' ? performance.now() : Date.now() };
    for (const fn of [...this.subs]) {
      try {
        fn(this.last);
      } catch (err) {
        console.error('[directions] a pose listener failed:', err);
      }
    }
  }

  /** Forget the last pose (a new round: the walker starts again). */
  reset(): void {
    this.last = null;
    for (const fn of [...this.subs]) {
      try {
        fn(null);
      } catch {
        /* a listener's problem, not the call's */
      }
    }
  }

  subscribe(fn: (s: PoseSample | null) => void): () => void {
    this.subs.add(fn);
    return () => {
      this.subs.delete(fn);
    };
  }

  get listeners(): number {
    return this.subs.size;
  }
}
