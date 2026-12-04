import { describe, it, expect } from 'vitest';
import {
  ACTIVITY_CATALOGUE,
  ARRANGE_BOARD_W,
  ARRANGE_MAX_COPIES,
  arrangeBounds,
  arrangeNextTurn,
  arrangeRotationOk,
  arrangeTurnStep,
  ARRANGE_SCENES,
  ARRANGE_SHAPES,
  activitySummary,
  arrangeRoundPieces,
  arrangeShapeOps,
  arrangeTally,
  arrangeVerdict,
  arrangeVerdicts,
  findActivity,
  mayAct,
  reduceActivity,
  roleBadge,
  startActivity,
  totalRounds,
  turnRoles,
  underFixtureAt,
  validateActivitySpec,
  type ActivityAction,
  type ActivitySession,
  type ArrangePos,
  type ArrangeSpec,
} from './index';

const T = 'tutor-1';
const S = 'student-1';
const bedroom = findActivity('arrange-bedroom-1') as ArrangeSpec;

function start(spec: ArrangeSpec = bedroom, present = [T, S]): ActivitySession {
  return startActivity(spec, { sessionId: 'sess-1', starter: S, tutor: T, present, names: { [T]: 'Minghui', [S]: 'Jerome' }, now: 1 });
}

function run(s: ActivitySession, steps: [string, ActivityAction][]): ActivitySession {
  let cur = s;
  for (const [who, a] of steps) {
    const next = reduceActivity(cur, a, who, 2);
    if (next) cur = next;
  }
  return cur;
}

/** Every piece of the round put exactly on its target. */
const solve = (s: ActivitySession, spec: ArrangeSpec): [string, ActivityAction][] =>
  spec.rounds[s.round].targets.map((t) => [s.roles.a, { type: 'arrange_move', item: t.piece, x: t.x, y: t.y, r: t.r ?? 0, under: t.under ?? false }]);

describe('arrange scenes', () => {
  it('twelve scenes in the catalogue, each valid, rounds of 4 → 6 → 8 things', () => {
    expect(ARRANGE_SCENES.map((s) => s.scene)).toEqual(['bedroom', 'desk', 'kitchen', 'classroom', 'bathroom', 'living_room', 'dinner', 'park', 'market', 'store', 'bookcase', 'street']);
    expect(new Set(ARRANGE_SCENES.map((s) => s.id)).size).toBe(ARRANGE_SCENES.length);
    for (const spec of ARRANGE_SCENES) {
      expect(ACTIVITY_CATALOGUE).toContain(spec);
      expect(validateActivitySpec(spec), spec.id).toEqual([]);
      expect(spec.rounds.map((r) => r.targets.length)).toEqual([4, 6, 8]);
      expect(spec.pieces.length).toBeGreaterThanOrEqual(6);
      expect(spec.pieces.length).toBeLessThanOrEqual(12);
      // Every piece is used, every fixture / piece has a reading in tone marks.
      for (const pc of spec.pieces) expect(spec.rounds.some((r) => r.targets.some((t) => t.piece === pc.id)), `${spec.id} ${pc.id} unused`).toBe(true);
      for (const w of [...spec.pieces, ...spec.fixtures, ...spec.words]) {
        expect(w.pinyin, `${spec.id} ${w.hanzi}`).not.toMatch(/[1-5]/);
        expect(w.hanzi.length, `${spec.id} ${w.pinyin}`).toBeGreaterThan(0);
      }
      expect(spec.role_names).toEqual({ a: 'Arranger', b: 'Guide' });
      expect(spec.tutor_role).toBe('b');
    }
  });

  it('every sentence names its piece, every thing has a known shape, every spot fits on the board', () => {
    for (const spec of ARRANGE_SCENES) {
      for (const f of spec.fixtures) expect(ARRANGE_SHAPES[f.shape], `${spec.id} ${f.shape}`).toBeDefined();
      for (const p of spec.pieces) expect(ARRANGE_SHAPES[p.shape], `${spec.id} ${p.shape}`).toBeDefined();
      for (const rd of spec.rounds) {
        for (const t of rd.targets) {
          const p = spec.pieces.find((x) => x.id === t.piece)!;
          expect(t.say.hanzi, `${spec.id} ${t.piece}`).toContain(p.hanzi);
          expect(t.say.pinyin).toMatch(/^[A-Z]/);
          expect(t.say.pinyin).not.toMatch(/[1-5]/);
          const { w, h } = arrangeBounds(p.w, p.h, t.r ?? 0);
          expect(t.x - w / 2, `${spec.id} ${t.piece} left`).toBeGreaterThanOrEqual(0);
          expect(t.x + w / 2, `${spec.id} ${t.piece} right`).toBeLessThanOrEqual(ARRANGE_BOARD_W);
          expect(t.y - h / 2, `${spec.id} ${t.piece} top`).toBeGreaterThanOrEqual(0);
          expect(t.y + h / 2, `${spec.id} ${t.piece} bottom`).toBeLessThanOrEqual(spec.room.h);
        }
        // Two pieces of one round are never so close that either could count for the other's spot.
        rd.targets.forEach((a, i) => rd.targets.slice(i + 1).forEach((b) => {
          expect(Math.hypot(a.x - b.x, a.y - b.y), `${spec.id} ${a.piece}/${b.piece}`).toBeGreaterThan(spec.tolerance / 2);
        }));
      }
    }
  });

  it('every round: each sentence is said in full (ends 。, pinyin ends .), copies share the round, and things only overlap when one is put on the other', () => {
    // Where a thing covers the point (x, y): its rectangle turned by r about its centre.
    const covers = (t: { x: number; y: number; r?: number }, w: number, h: number, x: number, y: number) => {
      const a = (-(t.r ?? 0) * Math.PI) / 180;
      const dx = x - t.x;
      const dy = y - t.y;
      const lx = dx * Math.cos(a) - dy * Math.sin(a);
      const ly = dx * Math.sin(a) + dy * Math.cos(a);
      return Math.abs(lx) < w / 2 - 1e-9 && Math.abs(ly) < h / 2 - 1e-9;
    };
    /** The share of the smaller thing that the other one covers (sampled). */
    const overlap = (spec: ArrangeSpec, a: { piece: string; x: number; y: number; r?: number }, b: { piece: string; x: number; y: number; r?: number }) => {
      const pa = spec.pieces.find((p) => p.id === a.piece)!;
      const pb = spec.pieces.find((p) => p.id === b.piece)!;
      const [s, o, ps, po] = pa.w * pa.h <= pb.w * pb.h ? [a, b, pa, pb] : [b, a, pb, pa];
      const rad = ((s.r ?? 0) * Math.PI) / 180;
      let hit = 0;
      let n = 0;
      for (let i = 0; i < 11; i++) {
        for (let j = 0; j < 11; j++) {
          const lx = (i / 10 - 0.5) * ps.w * 0.98;
          const ly = (j / 10 - 0.5) * ps.h * 0.98;
          const x = s.x + lx * Math.cos(rad) - ly * Math.sin(rad);
          const y = s.y + lx * Math.sin(rad) + ly * Math.cos(rad);
          n++;
          if (covers(o, po.w, po.h, x, y)) hit++;
        }
      }
      return hit / n;
    };
    for (const spec of ARRANGE_SCENES) {
      spec.rounds.forEach((rd, ri) => {
        const copies = new Map<string, number>();
        rd.targets.forEach((t, i) => {
          const p = spec.pieces.find((x) => x.id === t.piece)!;
          expect(t.say.hanzi, `${spec.id} r${ri + 1} ${t.piece}`).toMatch(/。$/);
          expect(t.say.pinyin, `${spec.id} r${ri + 1} ${t.piece}`).toMatch(/\.$/);
          expect(t.say.english.length).toBeGreaterThan(5);
          if (p.same) copies.set(p.same, (copies.get(p.same) ?? 0) + 1);
          for (const u of rd.targets.slice(0, i)) {
            const pu = spec.pieces.find((x) => x.id === u.piece)!;
            if (overlap(spec, t, u) > 0.2) {
              // Put ON the other one: its sentence names it (碗 on 盘子, 靠垫 on 沙发) — or copies said together.
              const said = t.say.hanzi.includes(pu.hanzi) || u.say.hanzi.includes(p.hanzi);
              expect(said, `${spec.id} r${ri + 1}: ${t.piece} overlaps ${u.piece}`).toBe(true);
            }
          }
        });
        for (const [key, n] of copies) expect(n, `${spec.id} r${ri + 1} ${key}`).toBeLessThanOrEqual(ARRANGE_MAX_COPIES);
      });
    }
  });

  it('fixtures never overlap one another (touching is fine)', () => {
    for (const spec of ARRANGE_SCENES) {
      const boxes = spec.fixtures.map((f) => ({ id: f.id, ...arrangeBounds(f.w, f.h, f.r ?? 0), x: f.x, y: f.y }));
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
        const ox = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2);
        const oy = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2);
        expect(ox <= 0 || oy <= 0, `${spec.id} ${a.id}/${b.id}`).toBe(true);
      }));
      for (const f of boxes) {
        expect(f.x - f.w / 2, `${spec.id} ${f.id}`).toBeGreaterThanOrEqual(0);
        expect(f.x + f.w / 2, `${spec.id} ${f.id}`).toBeLessThanOrEqual(ARRANGE_BOARD_W);
        expect(f.y - f.h / 2, `${spec.id} ${f.id}`).toBeGreaterThanOrEqual(0);
        expect(f.y + f.h / 2, `${spec.id} ${f.id}`).toBeLessThanOrEqual(spec.room.h);
      }
    }
  });

  it('shape ops stretch the 100 × 100 box over the thing (an unknown shape is a plain box)', () => {
    const ops = arrangeShapeOps('cup_top', 6, 3);
    expect(ops[0]).toMatchObject({ k: 'rect', x: 72 * 0.06, y: 38 * 0.03, w: 24 * 0.06, h: 24 * 0.03, fill: '#ffffff', stroke: '#3d3a35', sw: 0.3 });
    expect(arrangeShapeOps('clock', 10, 10).find((o) => o.k === 'line')).toMatchObject({ pts: [5, 5, 5, 2.2], fill: 'none', sw: 0.5 });
    expect(arrangeShapeOps('nope', 10, 10)).toEqual([{ k: 'rect', x: 0, y: 0, w: 10, h: 10, rx: 0.8, pts: [], fill: '#e5e1d8', stroke: '#3d3a35', sw: 0.3 }]);
  });

  it('under: only on a fixture that allows it, only in a top-down scene', () => {
    expect(underFixtureAt(bedroom, 84, 40)?.id).toBe('bed');
    expect(underFixtureAt(bedroom, 40, 12)?.id).toBe('desk');
    expect(underFixtureAt(bedroom, 6, 50)).toBeNull(); // the wardrobe
    expect(underFixtureAt(bedroom, 50, 60)).toBeNull(); // the floor
    // Edges count (the desk is 30 × 14 around 40, 12).
    expect(underFixtureAt(bedroom, 55, 19)?.id).toBe('desk');
    expect(underFixtureAt(bedroom, 56, 19)).toBeNull();
    expect(underFixtureAt(findActivity('arrange-desk-1') as ArrangeSpec, 50, 54)).toBeNull();
  });
});

describe('arrange scoring', () => {
  const t = bedroom.rounds[0].targets[3]; // shoes under the bed at 84, 40
  const chair = bedroom.rounds[2].targets[0]; // chair at 45, 30 facing right (r 90)
  it('tolerance is centre to centre, edge included', () => {
    expect(bedroom.tolerance).toBe(9);
    expect(arrangeVerdict(bedroom, t, undefined)).toBe('missing');
    expect(arrangeVerdict(bedroom, t, { x: 84, y: 40, r: 0, under: true })).toBe('right');
    expect(arrangeVerdict(bedroom, t, { x: 84 + 9, y: 40, r: 0, under: true })).toBe('right');
    expect(arrangeVerdict(bedroom, t, { x: 84 + 10, y: 40, r: 0, under: true })).toBe('far');
    // 6² + 7² = 85 ≤ 81? no → far; 5² + 7² = 74 → right.
    expect(arrangeVerdict(bedroom, t, { x: 90, y: 47, r: 0, under: true })).toBe('far');
    expect(arrangeVerdict(bedroom, t, { x: 89, y: 47, r: 0, under: true })).toBe('right');
  });
  it('on vs under, then which way it faces (only for a piece that turns)', () => {
    expect(arrangeVerdict(bedroom, t, { x: 84, y: 40, r: 0, under: false })).toBe('not_under');
    const book = bedroom.rounds[0].targets[2];
    expect(arrangeVerdict(bedroom, book, { x: 84, y: 30, r: 0, under: true })).toBe('not_on');
    expect(arrangeVerdict(bedroom, chair, { x: 45, y: 30, r: 90, under: false })).toBe('right');
    expect(arrangeVerdict(bedroom, chair, { x: 45, y: 30, r: 270, under: false })).toBe('turned');
    expect(arrangeVerdict(bedroom, chair, { x: 80, y: 30, r: 270, under: false })).toBe('far');
    // A piece that doesn't turn ignores r (a board from an odd client still scores).
    expect(arrangeVerdict(bedroom, book, { x: 84, y: 30, r: 180, under: false })).toBe('right');
  });
  it('verdicts follow the round order; a missing board is all missing', () => {
    expect(arrangeVerdicts(bedroom, 0, undefined).map((v) => v.verdict)).toEqual(['missing', 'missing', 'missing', 'missing']);
    expect(arrangeVerdicts(bedroom, 0, { lamp: { x: 31, y: 11, r: 0, under: false } }).map((v) => v.piece)).toEqual(['lamp', 'cup', 'book', 'shoes']);
    expect(arrangeVerdicts(bedroom, 9, {})).toEqual([]);
    // Prototype names are not pieces on the board.
    expect(arrangeVerdicts(bedroom, 0, JSON.parse('{"__proto__": {"x": 31, "y": 11, "r": 0, "under": false}}'))[0].verdict).toBe('missing');
  });
});

describe('arrange: turning, slanting, symmetric things and copies', () => {
  const living = findActivity('arrange-living-room-1') as ArrangeSpec;
  const dinner = findActivity('arrange-dinner-1') as ArrangeSpec;
  const sofa = living.pieces.find((p) => p.id === 'sofa')!;
  const chair = living.pieces.find((p) => p.id === 'chair1')!;
  const chop = dinner.pieces.find((p) => p.id === 'chopsticks1')!;
  const lampPiece = bedroom.pieces.find((p) => p.id === 'lamp')!;

  it('which ways a thing may face, and where ⟳ Turn takes it', () => {
    expect(arrangeRotationOk(lampPiece, 0)).toBe(true);
    expect(arrangeRotationOk(lampPiece, 90)).toBe(false);
    expect(arrangeRotationOk(chair, 270)).toBe(true);
    expect(arrangeRotationOk(chair, 45)).toBe(false);
    expect(arrangeRotationOk(sofa, 45)).toBe(true);
    expect(arrangeRotationOk(sofa, 315)).toBe(true);
    expect(arrangeRotationOk(sofa, 30)).toBe(false);
    expect(arrangeRotationOk(sofa, 360)).toBe(false);
    expect(arrangeRotationOk(null, 0)).toBe(true);
    expect([arrangeTurnStep(chair), arrangeTurnStep(sofa), arrangeTurnStep(chop)]).toEqual([90, 45, 90]);
    expect(arrangeNextTurn(chair, 270)).toBe(0);
    expect(arrangeNextTurn(sofa, 315)).toBe(0);
    expect(arrangeNextTurn(sofa, 45)).toBe(90);
    expect(arrangeNextTurn(chop, 0)).toBe(90);
    expect(arrangeNextTurn(chop, 90)).toBe(0);
    expect(arrangeBounds(10, 4, 0)).toEqual({ w: 10, h: 4 });
    expect(arrangeBounds(10, 4, 270)).toEqual({ w: 4, h: 10 });
    expect(arrangeBounds(10, 4, 135).w).toBeCloseTo(14 * Math.SQRT1_2, 9);
  });

  it('a slanting sofa: moved there and scored; a thing that only turns can not slant', () => {
    let s = startActivity(living, { sessionId: 's', starter: S, tutor: T, present: [T, S], names: {}, now: 1 });
    s = run(s, [...solve(s, living), [T, { type: 'reveal' }], [T, { type: 'next' }]]);
    s = run(s, [...solve(s, living), [T, { type: 'reveal' }], [T, { type: 'next' }]]);
    expect(s.round).toBe(2);
    const t = living.rounds[2].targets.find((x) => x.piece === 'sofa')!;
    expect(t.r).toBe(45);
    const moved = reduceActivity(s, { type: 'arrange_move', item: 'sofa', x: t.x, y: t.y, r: 45 }, S, 3)!;
    expect(moved.data.board!.sofa.r).toBe(45);
    expect(reduceActivity(s, { type: 'arrange_move', item: 'sofa', x: t.x, y: t.y, r: 30 }, S, 3)).toBeNull();
    expect(reduceActivity(s, { type: 'arrange_move', item: 'chair1', x: 30, y: 30, r: 45 }, S, 3)).toBeNull();
    expect(arrangeVerdict(living, t, { x: t.x, y: t.y, r: 45, under: false })).toBe('right');
    expect(arrangeVerdict(living, t, { x: t.x, y: t.y, r: 0, under: false })).toBe('turned');
    expect(arrangeVerdict(living, t, { x: t.x, y: t.y, r: 225, under: false })).toBe('turned');
  });

  it('symmetric things (chopsticks, books lying down) are scored up to a half turn', () => {
    const t = dinner.rounds[2].targets.find((x) => x.piece === 'chopsticks1')!;
    expect(t.r).toBe(90);
    expect(arrangeVerdict(dinner, t, { x: t.x, y: t.y, r: 90, under: false })).toBe('right');
    expect(arrangeVerdict(dinner, t, { x: t.x, y: t.y, r: 270, under: false })).toBe('right');
    expect(arrangeVerdict(dinner, t, { x: t.x, y: t.y, r: 0, under: false })).toBe('turned');
    expect(arrangeVerdict(dinner, t, { x: t.x, y: t.y, r: 180, under: false })).toBe('turned');
    const fish = dinner.rounds[2].targets.find((x) => x.piece === 'fish')!;
    expect(arrangeVerdict(dinner, fish, { x: fish.x, y: fish.y, r: 90, under: false })).toBe('turned'); // head at the wrong end
  });

  it('copies (两把椅子) count for either of their spots; the ringed copy is the one that is wrong', () => {
    const rd = 2;
    const [c1, c2] = living.rounds[rd].targets.filter((t) => t.piece.startsWith('chair'));
    const at = (t: typeof c1) => ({ x: t.x, y: t.y, r: t.r ?? 0, under: false });
    const pick = (board: Record<string, ArrangePos>) => arrangeVerdicts(living, rd, board).filter((v) => v.piece.startsWith('chair'));
    // Each on its own spot, or swapped: both right.
    expect(pick({ chair1: at(c1), chair2: at(c2) }).map((v) => v.verdict)).toEqual(['right', 'right']);
    expect(pick({ chair1: at(c2), chair2: at(c1) })).toEqual([{ piece: 'chair2', verdict: 'right' }, { piece: 'chair1', verdict: 'right' }]);
    // One on the second spot, the other still in the tray: the missing one is chair2 on the first spot.
    expect(pick({ chair1: at(c2) })).toEqual([{ piece: 'chair2', verdict: 'missing' }, { piece: 'chair1', verdict: 'right' }]);
    // On each other's spots but both facing the wrong way: matched as placed, both turned.
    expect(pick({ chair1: { ...at(c2), r: c1.r! }, chair2: { ...at(c1), r: c2.r! } }).map((v) => v.verdict)).toEqual(['turned', 'turned']);
    // Check rings the copy that is really wrong.
    let s = startActivity(living, { sessionId: 'c', starter: S, tutor: T, present: [T, S], names: {}, now: 1 });
    s = run(s, [...solve(s, living), [T, { type: 'reveal' }], [T, { type: 'next' }]]);
    s = run(s, [...solve(s, living), [T, { type: 'reveal' }], [T, { type: 'next' }]]);
    const steps = solve(s, living).map(([who, a]) => {
      if (a.type !== 'arrange_move') return [who, a] as [string, ActivityAction];
      if (a.item === 'chair1') return [who, { ...a, x: c2.x, y: c2.y, r: c2.r }] as [string, ActivityAction];
      if (a.item === 'chair2') return [who, { ...a, x: 50, y: 20, r: 0 }] as [string, ActivityAction];
      return [who, a] as [string, ActivityAction];
    });
    s = run(s, [...steps, [T, { type: 'reveal' }]]);
    expect(s.data.wrong).toEqual(['chair2']);
    expect(s.results[2]).toMatchObject({ items_right: 7, items_total: 8 });
  });

  it('validation: tilting / symmetric need turns, copies must look alike, at most four copies a round', () => {
    const odd: ArrangeSpec = {
      ...living,
      id: 'odd',
      pieces: [
        ...living.pieces.filter((p) => p.id !== 'chair2'),
        { ...chair, id: 'chair2', shape: 'sofa_top' },
        { ...lampPiece, id: 'tilty', tilts: true },
        { ...lampPiece, id: 'flippy', symmetric: true },
        ...[3, 4, 5].map((n) => ({ ...chair, id: `chair${n}` })),
      ],
      rounds: [{ title: 'r', words: [], targets: [1, 2, 3, 4, 5].map((n) => ({ piece: `chair${n}`, x: n * 10, y: 30, r: n === 5 ? 45 : 0, say: { hanzi: '椅子', pinyin: 'Yǐzi.', english: 'chairs' } })) }],
    };
    const problems = validateActivitySpec(odd);
    expect(problems).toContain('piece chair2: copies of chair must look alike (hanzi, shape, size, turns, tilts, symmetric)');
    expect(problems).toContain('piece tilty: only a piece that turns can tilt');
    expect(problems).toContain('piece flippy: only a piece that turns can be symmetric');
    expect(problems).toContain('round 1 chair5: only a piece that tilts can stand slanting');
    expect(problems).toContain('round 1: more than 4 copies of chair');
  });
});

describe('arrange engine', () => {
  it('roles: the tutor guides (b), the student arranges (a); either checks; both may move on', () => {
    const s = start();
    expect(s.roles).toEqual({ a: S, b: T });
    expect(s.host).toBe(T);
    expect(s.phase).toBe('play');
    expect(s.data).toEqual({ board: {} });
    expect(totalRounds(bedroom)).toBe(3);
    expect(arrangeRoundPieces(bedroom, 0).map((p) => p.id)).toEqual(['lamp', 'cup', 'book', 'shoes']);
    expect(roleBadge(bedroom, 'a')).toBe('You arrange');
    expect(roleBadge(bedroom, 'b')).toBe('You guide');
    expect(turnRoles(s)).toEqual(['a', 'b']);
    expect(mayAct(s, S, 'arrange_move')).toBe(true);
    expect(mayAct(s, T, 'arrange_move')).toBe(false);
    expect(mayAct(s, T, 'arrange_remove')).toBe(false);
    expect(mayAct(s, T, 'reveal')).toBe(true);
    expect(mayAct(s, S, 'reveal')).toBe(true);
    expect(mayAct(s, 'stranger', 'reveal')).toBe(false);
    expect(mayAct(s, S, 'next')).toBe(true);
    // Either player may swap in the asymmetric games; someone outside the activity may not.
    expect(mayAct(s, S, 'swap_roles')).toBe(true);
    expect(mayAct(s, T, 'swap_roles')).toBe(true);
    expect(mayAct(s, 'stranger', 'swap_roles')).toBe(false);
    // Another kind's actions mean nothing here.
    for (const type of ['pick', 'place', 'fill', 'draft', 'select'] as const) expect(mayAct(s, S, type)).toBe(false);
    // …and arrange's mean nothing in another kind.
    const describe = startActivity(findActivity('describe-food-1')!, { sessionId: 'd', starter: T, tutor: T, present: [T, S], names: {}, now: 1 });
    expect(mayAct(describe, describe.roles.a, 'arrange_move')).toBe(false);
  });

  it('moves: rounded to whole units, validated, refused when nothing changes; only the arranger', () => {
    const s0 = start();
    const move = (a: Partial<Extract<ActivityAction, { type: 'arrange_move' }>>, who = S) =>
      reduceActivity(s0, { type: 'arrange_move', item: 'lamp', x: 30, y: 10, ...a } as ActivityAction, who, 5);
    const s1 = move({ x: 30.4, y: 10.5 })!;
    expect(s1.data.board).toEqual({ lamp: { x: 30, y: 11, r: 0, under: false } });
    expect(s1.v).toBe(2);
    expect(move({}, T)).toBeNull(); // the guide can't move things
    expect(move({}, 'stranger')).toBeNull();
    expect(move({ item: 'chair' })).toBeNull(); // not in round 1
    expect(move({ item: 'nope' })).toBeNull();
    expect(move({ item: 5 as never })).toBeNull();
    expect(move({ item: 'x'.repeat(41) })).toBeNull();
    expect(move({ x: -0.1 })).toBeNull();
    expect(move({ x: 100.01 })).toBeNull();
    expect(move({ y: 70.5 })).toBeNull();
    expect(move({ x: 100, y: 70 })!.data.board!.lamp).toEqual({ x: 100, y: 70, r: 0, under: false });
    expect(move({ x: Number.NaN })).toBeNull();
    expect(move({ x: Infinity })).toBeNull();
    expect(move({ x: '30' as never })).toBeNull();
    expect(move({ r: 90 })).toBeNull(); // the lamp doesn't turn
    expect(move({ r: 45 })).toBeNull();
    expect(move({ r: '0' as never })).toBeNull();
    expect(move({ under: 'yes' as never })).toBeNull();
    expect(move({ x: 40, y: 12, under: true })!.data.board!.lamp.under).toBe(true); // under the desk
    expect(move({ x: 10, y: 60, under: true })).toBeNull(); // nothing to be under on the floor
    // The same spot again: nothing to broadcast.
    expect(reduceActivity(s1, { type: 'arrange_move', item: 'lamp', x: 30, y: 11 }, S, 6)).toBeNull();
    expect(reduceActivity(s1, { type: 'arrange_move', item: 'lamp', x: 30.2, y: 10.6 }, S, 6)).toBeNull();
    // Back to the tray.
    const s2 = reduceActivity(s1, { type: 'arrange_remove', item: 'lamp' }, S, 7)!;
    expect(s2.data.board).toEqual({});
    expect(reduceActivity(s2, { type: 'arrange_remove', item: 'lamp' }, S, 8)).toBeNull();
    expect(reduceActivity(s1, { type: 'arrange_remove', item: 'lamp' }, T, 8)).toBeNull();
    expect(reduceActivity(s1, { type: 'arrange_remove', item: 'constructor' }, S, 8)).toBeNull();
    // A turning piece turns.
    const s3 = run(start(), solve(start(), bedroom));
    const r2 = run(s3, [[T, { type: 'reveal' }], [S, { type: 'next' }]]);
    expect(r2.round).toBe(1);
    expect(reduceActivity(r2, { type: 'arrange_move', item: 'chair', x: 40, y: 27, r: 270 }, S, 9)!.data.board!.chair.r).toBe(270);
  });

  it('Check scores every piece, highlights the wrong ones, keeps the result; then the next round starts empty', () => {
    const s0 = start();
    const s1 = run(s0, [
      [S, { type: 'arrange_move', item: 'lamp', x: 32, y: 12 }],
      [S, { type: 'arrange_move', item: 'cup', x: 20, y: 60 }],
      [S, { type: 'arrange_move', item: 'shoes', x: 84, y: 38 }],
    ]);
    const s2 = reduceActivity(s1, { type: 'reveal' }, T, 10)!;
    expect(s2.phase).toBe('reveal');
    expect(s2.data.wrong).toEqual(['cup', 'book', 'shoes']);
    expect(s2.results).toEqual([{
      round: 0, correct: false, answer: '1/4', by: S, items_right: 1, items_total: 4,
      detail: ['台灯 (táidēng) ✓', '杯子 (bēizi) ✗ in the wrong place — 把杯子放在书桌上的右边。', '书 (shū) ✗ not placed — 把书放在床上。', '鞋 (xié) ✗ on it, not under it — 把鞋放在床下面。'],
    }]);
    // After Check nothing moves; a second Check is refused.
    expect(reduceActivity(s2, { type: 'arrange_move', item: 'book', x: 84, y: 30 }, S, 11)).toBeNull();
    expect(reduceActivity(s2, { type: 'reveal' }, S, 11)).toBeNull();
    const s3 = reduceActivity(s2, { type: 'next' }, S, 12)!;
    expect(s3).toMatchObject({ round: 1, phase: 'play', data: { board: {} } });
    expect(arrangeRoundPieces(bedroom, 1)).toHaveLength(6);
    // Solve round 2 exactly, skip round 3: the tally counts 1/4 + 6/6.
    const s4 = run(s3, [...solve(s3, bedroom), [S, { type: 'reveal' }]]);
    expect(s4.results[1]).toMatchObject({ correct: true, answer: '6/6', items_right: 6, items_total: 6 });
    const s5 = run(s4, [[T, { type: 'next' }], [T, { type: 'skip' }]]);
    expect(s5.phase).toBe('done');
    expect(arrangeTally(s5.results)).toEqual({ right: 7, total: 10 });
    const sum = activitySummary(s5);
    expect(sum).toMatchObject({ kind: 'arrange', played: 2, scored: 2, correct: 1, total_rounds: 3, finished: true });
    expect(sum.arrange).toEqual({ scene: 'bedroom', rounds: 2, items_right: 7, items_total: 10, words: ['把…放在', '上', '下面', '左边', '右边', '前面', '后面', '旁边', '对着', '挂'] });
    expect(sum.lines[0]).toBe('Round 1 · on, under, left, right: 1/4 in the right place');
    expect(sum.lines).toContain('Round 3 · between, opposite, diagonally opposite — skipped');
  });

  it('every scene can be solved perfectly, round after round', () => {
    for (const spec of ARRANGE_SCENES) {
      let s = start(spec);
      for (let r = 0; r < spec.rounds.length; r++) {
        s = run(s, [...solve(s, spec), [T, { type: 'reveal' }]]);
        expect(s.results[r], `${spec.id} round ${r + 1}`).toMatchObject({ correct: true });
        expect(s.data.wrong).toEqual([]);
        s = reduceActivity(s, { type: 'next' }, T, 3)!;
      }
      expect(s.phase).toBe('done');
      expect(activitySummary(s).arrange).toMatchObject({ rounds: 3, items_right: 18, items_total: 18 });
    }
  });

  it('host controls: swap makes the student the guide; reset empties the board; solo holds both roles', () => {
    const s1 = run(start(), [[S, { type: 'arrange_move', item: 'lamp', x: 30, y: 10 }]]);
    const swapped = reduceActivity(s1, { type: 'swap_roles' }, T, 3)!;
    expect(swapped.roles).toEqual({ a: T, b: S });
    expect(swapped.data.board).toEqual({});
    expect(reduceActivity(swapped, { type: 'arrange_move', item: 'lamp', x: 30, y: 10 }, S, 4)).toBeNull();
    const reset = reduceActivity(s1, { type: 'reset_round' }, T, 3)!;
    expect(reset.data.board).toEqual({});
    expect(reduceActivity(s1, { type: 'reset_round' }, S, 3)).toBeNull();
    const solo = start(bedroom, [S]);
    expect(solo.roles).toEqual({ a: S, b: S });
    const placed = run(solo, [...solve(solo, bedroom), [S, { type: 'reveal' }]]);
    expect(placed.results[0].correct).toBe(true);
  });

  it('garbage is refused', () => {
    const s = start();
    for (const bad of [null, 5, {}, { type: 7 }, { type: 'arrange_move' }, { type: 'arrange_move', item: 'lamp' }, { type: 'arrange_move', item: 'lamp', x: 1 },
      { type: 'arrange_move', item: 'lamp', x: 1, y: 1, r: null }, { type: 'arrange_move', item: 'lamp', x: 1, y: 1, under: null }, { type: 'arrange_remove' }, { type: 'arrange_remove', item: ['lamp'] }]) {
      expect(reduceActivity(s, bad as never, S, 2), JSON.stringify(bad)).toBeNull();
    }
  });
});
