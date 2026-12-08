import { describe, it, expect } from 'vitest';
import {
  DIRECTIONS_GAMES,
  MAX_LOST_PINGS,
  activitySummary,
  directionsActivityId,
  directionsCityId,
  directionsOrder,
  directionsPlace,
  mayAct,
  poseBucket,
  reduceActivity,
  roleBadge,
  sanitizePose,
  poseRide,
  startActivity,
  validateActivitySpec,
  POSE_BURST,
  POSE_MIN_INTERVAL_MS,
  type ActivitySession,
} from '../call-activities';
import { CITIES } from './cities';
import { buildDirectionsSpec } from './spec';

const T = 'tutor-1';
const S = 'student-1';
const X = 'stranger-1';

function start(present = [T, S], starter = S): ActivitySession {
  const spec = buildDirectionsSpec(directionsActivityId('clocktower'))!;
  return startActivity(spec, { sessionId: 'sess-1', starter, tutor: present.includes(T) ? T : null, present, names: { [T]: 'Minghui', [S]: 'Jerome' }, now: 1000 });
}

describe('directions: the spec', () => {
  it('is built for every city the picker offers, and only those', () => {
    expect(DIRECTIONS_GAMES.map((g) => g.city)).toEqual(CITIES.map((c) => c.id));
    for (const g of DIRECTIONS_GAMES) {
      const c = CITIES.find((x) => x.id === g.city)!;
      expect(g.level).toBe(c.level);
      expect(g.title_zh).toBe(c.name_zh);
      expect(!!g.night, g.city).toBe(c.time === 'night');
      const spec = buildDirectionsSpec(directionsActivityId(g.city))!;
      expect(validateActivitySpec(spec)).toEqual([]);
      expect(spec.places).toHaveLength(c.places.length);
      expect(spec.tutor_role).toBe('b');
    }
    expect(buildDirectionsSpec('directions:nowhere')).toBeNull();
    expect(buildDirectionsSpec('describe-food-1')).toBeNull();
    expect(directionsCityId('directions:../../etc')).toBeNull();
  });
});

describe('directions: the state machine', () => {
  it('starts with the student walking and the tutor guiding (and hosting), the warm-up first', () => {
    const s = start();
    expect(s.roles).toEqual({ a: S, b: T });
    expect(s.host).toBe(T);
    expect(s.phase).toBe('play');
    expect(s.data).toMatchObject({ spot: 0, lost: 0, round_at: 1000, found_ms: null });
    expect(directionsPlace(s)?.target).toBe('supermarket');
    expect(roleBadge(s.spec, 'a')).toBe('You walk');
    expect(roleBadge(s.spec, 'b')).toBe('You guide');
  });

  it('plays every place exactly once, the first first', () => {
    const s = start();
    const order = directionsOrder(s.spec as never, s.session_id);
    expect(order[0]).toBe(0);
    expect([...order].sort((a, b) => a - b)).toEqual(order.map((_, i) => i));
    expect(directionsOrder(s.spec as never, s.session_id)).toEqual(order); // seeded
  });

  it('who may act: the walker pings and arrives; the guide can confirm and moves on; strangers nothing', () => {
    const s = start();
    expect(mayAct(s, S, 'lost')).toBe(true);
    expect(mayAct(s, T, 'lost')).toBe(false);
    expect(mayAct(s, S, 'arrive')).toBe(true);
    expect(mayAct(s, T, 'arrive')).toBe(true);
    expect(mayAct(s, T, 'skip')).toBe(true);
    expect(mayAct(s, S, 'skip')).toBe(false); // the guide's (and host's) call
    expect(mayAct(s, S, 'finish')).toBe(true);
    expect(mayAct(s, X, 'arrive')).toBe(false);
    expect(mayAct(s, S, 'pick')).toBe(false);
  });

  it('lost pings count up; arriving reveals with the time; Next goes to the next place; the summary reads well', () => {
    let s = start();
    s = reduceActivity(s, { type: 'lost' }, S, 5000)!;
    expect(s.data.lost).toBe(1);
    expect(reduceActivity(s, { type: 'lost' }, T, 5000)).toBeNull();
    expect(reduceActivity(s, { type: 'next' }, T, 5000)).toBeNull(); // not found yet
    s = reduceActivity(s, { type: 'arrive' }, S, 84_000)!;
    expect(s.phase).toBe('reveal');
    expect(s.data.found_ms).toBe(83_000);
    expect(s.results[0]).toMatchObject({ round: 0, correct: true, answer: '1:23', detail: ['🆘 ×1'], by: S });
    expect(reduceActivity(s, { type: 'arrive' }, S, 90_000)).toBeNull(); // only once
    expect(reduceActivity(s, { type: 'lost' }, S, 90_000)).toBeNull();
    s = reduceActivity(s, { type: 'next' }, T, 100_000)!;
    expect(s.round).toBe(1);
    expect(s.phase).toBe('play');
    expect(s.data).toMatchObject({ lost: 0, round_at: 100_000, found_ms: null });
    // The guide skips this one.
    s = reduceActivity(s, { type: 'skip' }, T, 110_000)!;
    expect(s.round).toBe(2);
    const sum = activitySummary(s);
    expect(sum.lines[0]).toBe('在超市门口等我 (Wait for me at the supermarket door) — Jerome found it in 1:23 · 🆘 ×1');
    expect(sum.lines[1]).toMatch(/ — skipped$/);
    expect(sum.lines[1]).toContain(directionsPlaceAt(s, 1));
    expect(sum).toMatchObject({ kind: 'directions', played: 1, scored: 1, correct: 1 });
  });

  it('a swap after the place was found goes on to the next place (the new walker never walks to the one just found)', () => {
    let s = start();
    s = reduceActivity(s, { type: 'arrive' }, S, 5000)!;
    expect(s.phase).toBe('reveal');
    const found = directionsPlace(s)?.target;
    s = reduceActivity(s, { type: 'swap_roles' }, S, 6000)!;
    expect(s.roles).toEqual({ a: T, b: S });
    expect(s.round).toBe(1);
    expect(s.phase).toBe('play');
    expect(directionsPlace(s)?.target).not.toBe(found);
    expect(s.results).toHaveLength(1); // the found place stays found
    // A swap mid-walk keeps the place (they just change who walks).
    const mid = reduceActivity(s, { type: 'swap_roles' }, T, 7000)!;
    expect(mid.round).toBe(1);
    expect(mid.roles).toEqual({ a: S, b: T });
  });

  it('caps the lost pings', () => {
    let s = start();
    for (let i = 0; i < MAX_LOST_PINGS; i++) s = reduceActivity(s, { type: 'lost' }, S, 2000 + i)!;
    expect(reduceActivity(s, { type: 'lost' }, S, 9999)).toBeNull();
  });

  it('solo: one person holds both roles and can do everything', () => {
    let s = start([S], S);
    expect(s.roles).toEqual({ a: S, b: S });
    s = reduceActivity(s, { type: 'arrive' }, S, 3000)!;
    s = reduceActivity(s, { type: 'next' }, S, 4000)!;
    expect(s.round).toBe(1);
  });

  it('ends after the last place', () => {
    let s = start();
    const n = s.spec.kind === 'directions' ? s.spec.places.length : 0;
    for (let i = 0; i < n; i++) s = reduceActivity(s, { type: 'skip' }, T, 2000 + i)!;
    expect(s.phase).toBe('done');
  });
});

function directionsPlaceAt(s: ActivitySession, round: number): string {
  if (s.spec.kind !== 'directions') return '';
  return s.spec.places[directionsOrder(s.spec, s.session_id)[round]].zh;
}

describe('directions: the pose message', () => {
  it('accepts a finite 5-number pose, rounds it, wraps the yaw, clamps the pitch', () => {
    expect(sanitizePose([1.234567, 0, -2.5, 7, 3])).toEqual([1.23, 0, -2.5, Math.round((7 - 2 * Math.PI) * 1000) / 1000, 1.55]);
    expect(sanitizePose([1, 2, 3, 0, 0])).toEqual([1, 2, 3, 0, 0]);
  });

  it('carries the ride (6th number: 1 bike, 2 e-scooter; 0 = on foot, dropped)', () => {
    expect(sanitizePose([1, 2, 3, 0, 0, 1])).toEqual([1, 2, 3, 0, 0, 1]);
    expect(poseRide(sanitizePose([1, 2, 3, 0, 0, 2]))).toBe('scooter');
    expect(sanitizePose([1, 2, 3, 0, 0, 0])).toEqual([1, 2, 3, 0, 0]);
    expect(poseRide(sanitizePose([1, 2, 3, 0, 0]))).toBeNull();
  });

  it('refuses anything else', () => {
    for (const bad of [null, {}, 'x', [1, 2, 3, 4], [1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 0.5], [1, 2, 3, 4, 5, 1, 1], [1, 2, 3, 4, '5'], [NaN, 0, 0, 0, 0], [Infinity, 0, 0, 0, 0], [1e9, 0, 0, 0, 0], [0, 1e5, 0, 0, 0], [0, 0, 0, 1e6, 0]]) {
      expect(sanitizePose(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('the rate limit lets a burst through, then one per interval', () => {
    let b: { tokens: number; at: number } | undefined;
    let passed = 0;
    for (let i = 0; i < 50; i++) {
      const r = poseBucket(b, 1000); // 50 at the same instant
      b = r.bucket;
      if (r.ok) passed++;
    }
    expect(passed).toBe(POSE_BURST);
    // A steady 10 Hz always passes.
    b = undefined;
    let ok = 0;
    for (let i = 0; i < 100; i++) {
      const r = poseBucket(b, 10_000 + i * 100);
      b = r.bucket;
      if (r.ok) ok++;
    }
    expect(ok).toBe(100);
    // 100 Hz for a second: about 1000 / interval (+ the burst).
    b = undefined;
    ok = 0;
    for (let i = 0; i < 100; i++) {
      const r = poseBucket(b, 50_000 + i * 10);
      b = r.bucket;
      if (r.ok) ok++;
    }
    expect(ok).toBeLessThanOrEqual(POSE_BURST + Math.ceil(1000 / POSE_MIN_INTERVAL_MS));
  });
});
