/**
 * Reachability over a city with the REAL movement rules (`moveWalker`): a breadth-first walk from
 * a start in 8 directions, 1 m at a time, remembering every 0.5 m spot (per floor level) it got to.
 * Used by the tests ("every target can be reached from every start") — not at run time.
 */
import { atLandmark, moveWalker, spawnPos, type CityWorld, type Landmark, type Spawn, type WalkerPos } from './world';

const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, 0.7071], [-0.7071, -0.7071]];

export function reachableFrom(w: CityWorld, start: WalkerPos, stepM = 1): WalkerPos[] {
  const seen = new Set<string>();
  const key = (p: WalkerPos) => `${Math.round(p.x * 2)}:${Math.round(p.z * 2)}:${Math.round(p.y)}`;
  const out: WalkerPos[] = [start];
  seen.add(key(start));
  for (let i = 0; i < out.length; i++) {
    const p = out[i];
    for (const [dx, dz] of DIRS) {
      const q = moveWalker(w, p, dx * stepM, dz * stepM);
      if (Math.hypot(q.x - p.x, q.z - p.z) < 0.25) continue;
      const k = key(q);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(q);
    }
  }
  return out;
}

export function canReach(points: WalkerPos[], l: Landmark): boolean {
  return points.some((p) => atLandmark(l, p));
}

export function reachableFromSpawn(w: CityWorld, s: Spawn): WalkerPos[] {
  return reachableFrom(w, spawnPos(w, s));
}
