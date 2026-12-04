import { describe, it, expect } from 'vitest';
import { CITIES } from './cities';
import { CELL, compileCity, groundAt, isBuildingChar, nearbyNotes, onStairs, seesBeacon, spawnPos, standable, tryStep, type CityWorld } from './world';
import { canReach, reachableFromSpawn } from './reach';

const VALID = new Set(['.', 'r', 'z', 'p', 'a', 'g', 't', '~', 'b', 'x', 'h', '_', '#', 'n', 'y', 'q', 'u']);
const LEVELS = ['easy', 'medium', 'hard', 'expert'];
const TONE_DIGIT = /[a-z][1-5]\b/i;

const worlds = new Map<string, CityWorld>(CITIES.map((c) => [c.id, compileCity(c)]));
const reach = new Map<string, ReturnType<typeof reachableFromSpawn>>();
function reachOf(cityId: string, spawnId: string) {
  const k = `${cityId}:${spawnId}`;
  if (!reach.has(k)) {
    const w = worlds.get(cityId)!;
    reach.set(k, reachableFromSpawn(w, w.spawns.find((s) => s.id === spawnId)!));
  }
  return reach.get(k)!;
}

describe('directions cities', () => {
  it('are a ladder easy → medium → hard → expert with unique ids', () => {
    expect(CITIES.slice(0, 3).map((c) => c.level)).toEqual(['easy', 'medium', 'hard']);
    const rank = CITIES.map((c) => LEVELS.indexOf(c.level));
    expect(rank.every((r) => r >= 0)).toBe(true);
    expect([...rank].sort((a, b) => a - b)).toEqual(rank); // never easier further down the list
    expect(new Set(CITIES.map((c) => c.id)).size).toBe(CITIES.length);
    expect(CITIES[0].landmarks.length).toBeGreaterThanOrEqual(6);
    expect(CITIES[1].landmarks.length).toBeGreaterThanOrEqual(10);
    for (const c of CITIES.slice(2)) expect(c.landmarks.length, c.id).toBeGreaterThanOrEqual(15);
    // The new, harder cities: bigger, more to find, longer trips.
    for (const c of CITIES.slice(3)) {
      expect(c.landmarks.length, c.id).toBeGreaterThanOrEqual(20);
      expect(c.places.length, c.id).toBeGreaterThanOrEqual(9);
    }
  });

  it('the harder cities make the walker go a long way (after the warm-up round)', () => {
    for (const city of CITIES.filter((c) => c.level === 'hard' || c.level === 'expert').slice(1)) {
      const w = worlds.get(city.id)!;
      const far = city.places.slice(1).map((p) => {
        const t = w.landmarks.find((l) => l.id === p.target)!;
        const s = w.spawns.find((x) => x.id === p.start)!;
        return Math.hypot(t.x - s.x, t.z - s.z);
      });
      const mean = far.reduce((a, b) => a + b, 0) / far.length;
      expect(mean, city.id).toBeGreaterThan(55);
    }
  });

  for (const city of CITIES) {
    describe(city.id, () => {
      const w = worlds.get(city.id)!;

      it('has a well-formed grid', () => {
        const width = city.grid[0].length;
        city.grid.forEach((row, i) => {
          expect(row.length, `row ${i}`).toBe(width);
          for (const c of row) expect(VALID.has(c) || (c >= 'A' && c <= 'Z'), `"${c}" in row ${i}`).toBe(true);
        });
      });

      it('names every building it uses, each one rectangle, its door on a street', () => {
        for (const [letter, rect] of Object.entries(w.buildingRects)) {
          expect(city.buildings[letter], `building ${letter} has no definition`).toBeTruthy();
          for (let z = rect[1]; z < rect[3]; z++) for (let x = rect[0]; x < rect[2]; x++) expect(city.grid[z][x], `${letter} at ${x},${z}`).toBe(letter);
        }
        for (const letter of Object.keys(city.buildings)) expect(w.buildingRects[letter], `${letter} is not on the grid`).toBeTruthy();
        for (const row of city.grid) for (const c of row) if (isBuildingChar(c) && c !== '#' && c !== 'u') expect(city.buildings[c], c).toBeTruthy();
        for (const l of city.landmarks.filter((x) => x.building)) {
          const lm = w.landmarks.find((x) => x.id === l.id)!;
          expect(standable(w, lm.x, lm.z), `${l.id}'s door spot`).toBe(true);
        }
      });

      it('has unique landmark ids, toned pinyin and one big landmark', () => {
        expect(new Set(city.landmarks.map((l) => l.id)).size).toBe(city.landmarks.length);
        for (const l of city.landmarks) {
          expect(l.pinyin, l.id).not.toMatch(TONE_DIGIT);
          expect(l.zh.trim()).toBe(l.zh);
        }
        for (const p of city.places) expect(p.pinyin, p.zh).not.toMatch(TONE_DIGIT);
        expect(city.landmarks.some((l) => l.id === city.beacon)).toBe(true);
        expect(city.props.filter((p) => p.kind === 'tower')).toHaveLength(1);
      });

      it('starts nobody inside a wall or off the ground', () => {
        expect(new Set(city.spawns.map((s) => s.id)).size).toBe(city.spawns.length);
        for (const s of w.spawns) {
          const p = spawnPos(w, s);
          expect(tryStep(w, p, p.x, p.z), s.id).not.toBeNull();
        }
      });

      it('rounds name real places, each a different target, never starting on it', () => {
        expect(city.places.length).toBeGreaterThanOrEqual(6);
        for (const p of city.places) {
          const t = w.landmarks.find((l) => l.id === p.target);
          const s = w.spawns.find((x) => x.id === p.start);
          expect(t, p.target).toBeTruthy();
          expect(s, p.start).toBeTruthy();
          expect(Math.hypot(t!.x - s!.x, t!.z - s!.z), `${p.target} from ${p.start}`).toBeGreaterThan(t!.radius + 4);
        }
        expect(new Set(city.places.map((p) => p.target)).size).toBe(city.places.length);
      });

      it('every landmark can be reached from every start (the real movement rules)', { timeout: 120_000 }, () => {
        for (const s of city.spawns) {
          const pts = reachOf(city.id, s.id);
          for (const l of w.landmarks) expect(canReach(pts, l), `${l.id} from ${s.id}`).toBe(true);
        }
      });

      it('the walkable city is one piece (no pocket to get stuck in)', { timeout: 60_000 }, () => {
        const all = reachOf(city.id, city.spawns[0].id);
        const cells = new Set(all.map((p) => `${Math.floor(p.x / CELL)}:${Math.floor(p.z / CELL)}`));
        city.grid.forEach((row, z) => [...row].forEach((c, x) => {
          if (c === '.' || c === 'z' || c === 'a' || c === 'b' || c === 'n' || c === 'y') expect(cells.has(`${x}:${z}`), `cell ${x},${z} (${c})`).toBe(true);
        }));
      });

      it('the big landmark is seen from most of the city', { timeout: 60_000 }, () => {
        const pts = reachOf(city.id, city.spawns[0].id).filter((_, i) => i % 5 === 0);
        const seen = pts.filter((p) => seesBeacon(w, p)).length;
        expect(seen / pts.length, `${seen}/${pts.length}`).toBeGreaterThan(city.beaconSeen ?? 0.6);
        if (city.beaconSeen !== undefined) expect(city.beaconSeen).toBeGreaterThanOrEqual(0.3);
      });

      it('has bikes / e-scooters to ride, each parked on flat street-level ground it can be reached at', () => {
        const rides = city.rides ?? [];
        expect(rides.length).toBeGreaterThanOrEqual(2);
        expect(new Set(rides.map((r) => r.id)).size).toBe(rides.length);
        const pts = reachOf(city.id, city.spawns[0].id);
        for (const r of rides) {
          const x = r.at[0] * CELL;
          const z = r.at[1] * CELL;
          expect(groundAt(w, x, z, 0.2), r.id).toBe(0);
          expect(onStairs(w, x, z), r.id).toBe(false);
          // Someone can walk up to it (within reach of getting on).
          expect(pts.some((p) => p.y === 0 && Math.hypot(p.x - x, p.z - z) < 2.2), `${r.id} reachable`).toBe(true);
        }
      });

      it('gives the guide notes on what is around each target', () => {
        for (const p of city.places) {
          const notes = nearbyNotes(w, p.target);
          expect(notes.length, p.target).toBeGreaterThan(0);
          for (const n of notes) expect(n.dir.zh).toMatch(/边$/);
        }
      });
    });
  }
});
