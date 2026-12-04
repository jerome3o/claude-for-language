import { describe, it, expect } from 'vitest';
import { findCity } from './cities';
import { CELL, compileCity, groundAt, headingZh, moveWalker, nearbyNotes, propSolids, spawnPos, standable, tryStep, yawOf, type WalkerPos } from './world';
import { reachableFrom } from './reach';

const medium = compileCity(findCity('pagoda')!);
const hard = compileCity(findCity('tvtower')!);
const easy = compileCity(findCity('clocktower')!);
const at = (cx: number, cz: number, y = 0): WalkerPos => ({ x: cx * CELL, y, z: cz * CELL });

describe('directions movement rules', () => {
  it('stops at a building wall and slides along it', () => {
    // Easy: west sidewalk row 9 (z 36..40), the supermarket starts at z = 40.
    const p = moveWalker(easy, at(1, 9.5), 0, 10);
    expect(p.z).toBeLessThanOrEqual(40 - 0.3 + 1e-6);
    expect(p.z).toBeGreaterThan(39);
    // Diagonal into the wall: slides east.
    const q = moveWalker(easy, at(1, 9.5), 3, 10);
    expect(q.x).toBeGreaterThan(at(1, 9.5).x + 2.5);
  });

  it('never leaves the map', () => {
    const p = moveWalker(easy, at(0.5, 6.5), -50, 0);
    expect(p.x).toBeGreaterThanOrEqual(0.3 - 1e-6);
    expect(groundAt(easy, -1, 26, 0)).toBeNull();
  });

  it('walks up the footbridge stairs onto the deck and can not step off its side', () => {
    // Medium: north stairs col 12 rows 6–7 rising south to 4.5; deck rows 8–11.
    let p = at(12.5, 5.5);
    p = moveWalker(medium, p, 0, 16); // up the stairs and along the deck
    expect(p.y).toBeCloseTo(4.5, 5);
    expect(p.z).toBeGreaterThan(8 * CELL);
    const side = moveWalker(medium, p, 10, 0);
    expect(side.y).toBeCloseTo(4.5, 5);
    expect(side.x).toBeLessThan(13 * CELL); // the railing / edge holds
  });

  it('walks UNDER the footbridge at street level', () => {
    const p = moveWalker(medium, at(10.5, 8.5), 12, 0); // along the sidewalk row 8, under the deck at col 12
    expect(p.y).toBe(0);
    expect(p.x).toBeGreaterThan(13 * CELL);
  });

  it('the stairs are a wall from the side at street level', () => {
    // Medium: stairs at col 12 rows 6–7; walk east from (10.5, 7) into their side.
    const p = moveWalker(medium, at(11, 7.6), 6, 0);
    expect(p.x).toBeLessThan(12 * CELL);
  });

  it('goes down into the underpass only by its stairs, and out the other side', () => {
    // Hard: north stairs col 12 rows 8–9 (down to −4), tunnel rows 10–14, south stairs rows 15–16.
    const top = at(12.5, 7.5);
    const down = moveWalker(hard, top, 0, 10);
    expect(down.y).toBeCloseTo(-4, 5);
    const through = moveWalker(hard, down, 0, 30);
    expect(through.y).toBeCloseTo(0, 5);
    expect(through.z).toBeGreaterThan(16 * CELL);
    // From the plaza beside the stairwell you can't drop in sideways.
    const side = moveWalker(hard, at(11.5, 9), 4, 0);
    expect(side.y).toBe(0);
    expect(side.x).toBeLessThan(12 * CELL);
    // Inside the tunnel, the walls hold.
    const wall = moveWalker(hard, { ...down, z: 12 * CELL }, 10, 0);
    expect(wall.x).toBeLessThan(13 * CELL);
    expect(wall.y).toBeCloseTo(-4, 5);
  });

  it('street level above the tunnel is still street level', () => {
    expect(groundAt(hard, 12.5 * CELL, 10.5 * CELL, 0)).toBe(0);
    expect(groundAt(hard, 12.5 * CELL, 10.5 * CELL, -4)).toBe(-4);
  });

  it('water blocks; bridges cross it', () => {
    const p = moveWalker(hard, at(2, 20.5 - 0.6), 0, 10); // hospital side? no — west of N1 the canal bank is buildings
    expect(p.z).toBeLessThan(21 * CELL);
    const over = moveWalker(hard, at(6.5, 19.5), 0, 16); // N1 sidewalk over the bridge
    expect(over.z).toBeGreaterThan(23 * CELL);
  });

  it('climbs the temple steps to the terrace; the terrace is a wall from the street', () => {
    const up = moveWalker(medium, at(2.5, 6.6), 0, -8);
    expect(up.y).toBeCloseTo(2, 5);
    const wall = moveWalker(medium, at(5.5, 3), -6, 0);
    expect(wall.x).toBeGreaterThan(5 * CELL);
    expect(wall.y).toBe(0);
  });

  it('a tryStep to garbage numbers is refused', () => {
    expect(tryStep(easy, at(1, 9.5), NaN, 1)).toBeNull();
    expect(moveWalker(easy, at(1, 9.5), Infinity, 0)).toEqual(at(1, 9.5));
  });

  it('reachability really is blocked by walls (the reach test is not vacuous)', () => {
    // A spot inside a building is never reached.
    const pts = reachableFrom(easy, spawnPos(easy, easy.spawns[0]));
    expect(pts.some((p) => p.x > 2 * CELL && p.x < 8 * CELL && p.z > 10.3 * CELL && p.z < 12.7 * CELL)).toBe(false);
    expect(standable(easy, 4 * CELL, 11 * CELL)).toBe(false);
  });

  it('turns props to face their way', () => {
    const bus = propSolids({ kind: 'bus_stop', at: [10, 10], face: 'n' })[0];
    expect(bus.z1 - 40).toBeCloseTo(0.55, 5); // its back wall is south of its centre when it faces north
    const car = propSolids({ kind: 'car', at: [10, 10], face: 'e' })[0];
    expect(car.x1 - car.x0).toBeCloseTo(4.2, 5);
  });

  it('names headings and what is around a target in Chinese', () => {
    expect(headingZh(yawOf('n'))).toBe('北');
    expect(headingZh(yawOf('e'))).toBe('东');
    expect(headingZh(yawOf('w'))).toBe('西');
    expect(headingZh(yawOf('s'))).toBe('南');
    const notes = nearbyNotes(easy, 'bookshop');
    expect(notes[0].landmark.id).toBe('redbike');
  });
});

describe('directions riding', () => {
  it('a bike can not go up or down stairs (get off to take them), but rides everywhere flat', () => {
    // Medium: the footbridge's north stairs at col 12 rows 6–7; ride south into them from the plaza.
    const p = moveWalker(medium, at(12.5, 5.2), 0, 12, { ride: true });
    expect(p.y).toBe(0);
    expect(p.z).toBeLessThan(6 * CELL);
    // On foot the same move climbs.
    expect(moveWalker(medium, at(12.5, 5.2), 0, 12).y).toBeGreaterThan(1);
    // Along the pavement it rides on as usual.
    const q = moveWalker(easy, at(1, 9.5), 12, 0, { ride: true });
    expect(q.x).toBeGreaterThan(at(1, 9.5).x + 11);
  });

  it('never rides down into the underpass', () => {
    const p = moveWalker(hard, at(12.5, 7.5), 0, 10, { ride: true });
    expect(p.y).toBe(0);
  });
});

describe('the new cities’ ground', () => {
  it('a compound wall (q) stops you; a hutong house (u) is a building; market / park paths are ground', () => {
    const night = compileCity(findCity('nightmarket')!);
    // The compound's west wall is col 1; walk west from inside (col 2) into it.
    const p = moveWalker(night, at(2.5, 13.5), -8, 0);
    expect(p.x).toBeGreaterThan(2 * CELL);
    expect(groundAt(night, 29 * CELL, 15 * CELL, 0)).toBe(0); // the market street (n)
    const hut = compileCity(findCity('hutong')!);
    const q = moveWalker(hut, at(3.5, 12), 4, 0); // out of the col 3 alley sideways into a house
    expect(q.x).toBeLessThan(4 * CELL);
    expect(groundAt(hut, 3.5 * CELL, 25.5 * CELL, 0)).toBeNull(); // the lake
  });
});
