import { describe, it, expect } from 'vitest';
import {
  DRAW_BEGINNER,
  DRAW_MAX_POINTS,
  DRAW_MAX_STROKES,
  DRAW_PACKS,
  activitySummary,
  drawCellCentre,
  drawChecklist,
  drawStrokeOk,
  findActivity,
  gameCategoryOf,
  mayAct,
  playScore,
  reduceActivity,
  roleBadge,
  startActivity,
  totalRounds,
  validateActivitySpec,
  type ActivityAction,
  type ActivitySession,
  type ActivityWord,
  type DrawSpec,
} from './index';

const T = 'tutor-1';
const S = 'student-1';
const X = 'stranger-1';
const NAMES = { [T]: 'Minghui', [S]: 'Jerome' };

function start(spec: DrawSpec = DRAW_BEGINNER): ActivitySession {
  return startActivity(spec, { sessionId: 'dr1', starter: S, tutor: T, present: [T, S], names: NAMES, now: 1 });
}
function act(s: ActivitySession, actor: string, a: ActivityAction): ActivitySession {
  const n = reduceActivity(s, a, actor, s.updated_at + 1);
  if (!n) throw new Error(`refused: ${JSON.stringify(a).slice(0, 120)} by ${actor}`);
  return n;
}
const words = (spec: DrawSpec): ActivityWord[] => [...spec.scenes.flatMap((sc) => [sc.title, ...sc.things.flatMap((t) => [t.word, t.say])]), ...spec.describer_phrases];
const stroke = (n = 3, c = 0): ActivityAction => ({ type: 'draw_stroke', c, p: Array.from({ length: n * 2 }, (_, i) => (i % 2 === 0 ? 100 + i * 10 : 200 + i)) });

describe('✏️ draw what I say: the packs', () => {
  it('are valid, in the catalogue, in 练习; every sentence names its thing and its place', () => {
    for (const spec of DRAW_PACKS) {
      expect(validateActivitySpec(spec), spec.id).toEqual([]);
      expect(findActivity(spec.id)).toBe(spec);
      expect(spec.tutor_role).toBe('b');
      expect(gameCategoryOf(spec).category).toBe('drills');
      expect(totalRounds(spec)).toBe(spec.scenes.length);
      for (const sc of spec.scenes) {
        for (const t of sc.things) {
          expect(t.say.hanzi, t.say.hanzi).toContain(t.word.hanzi);
          expect(t.say.hanzi, t.say.hanzi).toMatch(/[。！？]$/);
        }
      }
    }
  });

  it('every line has tone-mark pinyin, English and clean hanzi', () => {
    for (const spec of DRAW_PACKS) {
      for (const w of words(spec)) {
        expect(w.hanzi, JSON.stringify(w)).toMatch(/\p{Script=Han}/u);
        expect(w.hanzi).not.toMatch(/[/()[\]|…_]/);
        expect(w.pinyin, w.hanzi).not.toMatch(/[a-zü][1-5]/i);
        expect(w.pinyin, w.hanzi).toMatch(/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/);
        expect(w.english, w.hanzi).not.toBe('');
      }
    }
  });

  it('a broken spec is reported', () => {
    const sc = DRAW_BEGINNER.scenes[0];
    const bad: DrawSpec = {
      ...DRAW_BEGINNER,
      scenes: [{ ...sc, ground: 'moon' as never, things: [{ ...sc.things[0], shape: 'circle' }, { ...sc.things[1], id: 'sun', where: 'top_right', count: 9 }] }],
      describer_phrases: [],
    };
    const p = validateActivitySpec(bad);
    expect(p).toContain('scene 1: unknown ground moon');
    expect(p).toContain('scene 1 thing 1: needs an emoji or a shape (not both)');
    expect(p).toContain('scene 1 thing 1: a shape needs a palette colour');
    expect(p).toContain('scene 1 thing 2: id "sun" is bad or repeated');
    expect(p).toContain('scene 1 thing 2: two things at top_right');
    expect(p).toContain('scene 1 thing 2: count must be 1–5');
    expect(p).toContain('draw needs describer phrases');
  });
});

describe('✏️ draw what I say: the checklist and strokes', () => {
  it('the checklist: what, how many (more than one), where, colour (shapes)', () => {
    const c = drawChecklist(DRAW_BEGINNER.scenes[1]);
    expect(c.map((x) => x.id)).toEqual(['circle:what', 'circle:count', 'circle:where', 'circle:colour', 'square:what', 'square:where', 'square:colour', 'triangle:what', 'triangle:count', 'triangle:where', 'triangle:colour']);
    expect(c[1].label.hanzi).toBe('两');
    expect(c[3].label.hanzi).toBe('红色');
    expect(drawCellCentre('top_left')).toEqual({ x: 167, y: 125 });
    expect(drawCellCentre('bottom_right')).toEqual({ x: 833, y: 625 });
  });

  it('a stroke: a palette colour, 1–64 points, whole numbers on the canvas', () => {
    expect(drawStrokeOk(0, [0, 0])).toBe(true);
    expect(drawStrokeOk(7, [1000, 750, 10, 10])).toBe(true);
    expect(drawStrokeOk(8, [1, 1])).toBe(false);
    expect(drawStrokeOk(0, [1001, 1])).toBe(false);
    expect(drawStrokeOk(0, [1, 751])).toBe(false);
    expect(drawStrokeOk(0, [1.5, 1])).toBe(false);
    expect(drawStrokeOk(0, [1, 1, 2])).toBe(false);
    expect(drawStrokeOk(0, [])).toBe(false);
    expect(drawStrokeOk(0, Array.from({ length: DRAW_MAX_POINTS * 2 + 2 }, () => 5))).toBe(false);
    expect(drawStrokeOk('0', [1, 1])).toBe(false);
  });
});

describe('✏️ draw what I say: playing', () => {
  it('the drawer draws (undo, clear), done shows both, the describer ticks what came out right', () => {
    let s = start();
    expect(s.roles).toEqual({ a: S, b: T });
    expect(roleBadge(s.spec, 'a')).toBe('You describe');
    expect(roleBadge(s.spec, 'b')).toBe('You draw');
    expect(mayAct(s, S, 'draw_stroke')).toBe(false);
    expect(mayAct(s, X, 'reveal')).toBe(false);
    s = act(s, T, stroke(3, 1));
    s = act(s, T, stroke(5, 2));
    s = act(s, T, { type: 'draw_undo' });
    expect(s.data.strokes).toHaveLength(1);
    s = act(s, T, { type: 'draw_clear' });
    expect(reduceActivity(s, { type: 'draw_clear' }, T, 99)).toBeNull();
    s = act(s, T, stroke(4, 0));
    expect(reduceActivity(s, { type: 'draw_tick', item: 'sun:what', on: true }, S, 99)).toBeNull(); // not yet
    s = act(s, S, { type: 'reveal' });
    expect(s.phase).toBe('reveal');
    const total = drawChecklist(DRAW_BEGINNER.scenes[0]).length; // sun what/where, flower what/count/where, cat what/where
    expect(total).toBe(7);
    expect(s.results[0]).toMatchObject({ items_right: 0, items_total: 7, correct: false });
    expect(reduceActivity(s, stroke(), T, 99)).toBeNull(); // drawing is over
    s = act(s, S, { type: 'draw_tick', item: 'flower:count', on: true });
    s = act(s, S, { type: 'draw_tick', item: 'sun:what', on: true });
    expect(s.data.ticks).toEqual(['sun:what', 'flower:count']);
    expect(reduceActivity(s, { type: 'draw_tick', item: 'sun:what', on: true }, S, 99)).toBeNull();
    expect(reduceActivity(s, { type: 'draw_tick', item: 'moon:what', on: true }, S, 99)).toBeNull();
    for (const id of ['sun:where', 'flower:what', 'flower:where']) s = act(s, S, { type: 'draw_tick', item: id, on: true });
    expect(s.results[0]).toMatchObject({ items_right: 5, items_total: 7, answer: '5/7' });
    expect(s.results[0].detail?.[0]).toBe('✓ 太阳 (sun)');
    expect(s.results[0].detail?.[5]).toBe('✗ 猫 (cat)');
    expect(s.results[0].detail?.[6]).toBe('✗ 猫 — 中间 (in the middle)');
    expect(playScore(s, 0)?.stars).toBe(2); // 5/7 = 71%
    s = act(s, S, { type: 'draw_tick', item: 'sun:where', on: false });
    expect(s.results[0].items_right).toBe(4);
    s = act(s, T, { type: 'next' });
    expect(s.data.strokes).toEqual([]);
    s = act(s, T, { type: 'finish' });
    const sum = activitySummary(s);
    expect(sum.draw).toEqual({ rounds: 1, right: 4, total: 7, missed: ['太阳 右上角', '猫', '猫 中间'] });
    expect(sum.lines[0]).toBe('太阳和花 (Sun and flowers): 4/7 right');
  });

  it('caps: strokes on a canvas', () => {
    let s = start();
    for (let i = 0; i < DRAW_MAX_STROKES; i++) s = act(s, T, stroke(2));
    expect(reduceActivity(s, stroke(2), T, 99)).toBeNull();
  });
});
