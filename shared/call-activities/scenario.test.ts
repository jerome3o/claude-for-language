import { describe, it, expect } from 'vitest';
import {
  ACTIVITY_CATALOGUE,
  ALL_SCENARIOS,
  SCENARIO_SAMPLE,
  activitySummary,
  findActivity,
  mayAct,
  normTime,
  reduceActivity,
  roleBadge,
  scenarioChecks,
  scenarioDeal,
  scenarioDealOf,
  scenarioFilled,
  scenarioIsRight,
  scenarioSetValue,
  scenarioSpecProblems,
  scenarioUsed,
  starsFor,
  startActivity,
  totalRounds,
  turnRoles,
  validateActivitySpec,
  type ActivityAction,
  type ActivitySession,
  type ScenarioField,
  type ScenarioRound,
  type ScenarioSpec,
} from './index';

const T = 'tutor-1';
const S = 'student-1';
const X = 'stranger-1';
const tea = SCENARIO_SAMPLE;

function start(spec: ScenarioSpec = tea, present = [T, S], sessionId = 'sess-1'): ActivitySession {
  return startActivity(spec, { sessionId, starter: S, tutor: T, present, names: { [T]: 'Minghui', [S]: 'Jerome' }, now: 1 });
}

function run(s: ActivitySession, steps: [string, ActivityAction][]): ActivitySession {
  let cur = s;
  for (const [who, a] of steps) {
    const next = reduceActivity(cur, a, who, 2);
    if (next) cur = next;
  }
  return cur;
}

/** A form value that is the field's right answer. */
const rightValue = (f: ScenarioField) => (Array.isArray(f.answer) ? f.answer.join(',') : f.answer);
/** Fill every field right, each by its owner. */
const fillRight = (s: ActivitySession, round: ScenarioRound): [string, ActivityAction][] =>
  round.fields.map((f) => [s.roles[f.by], { type: 'scenario_set', field: f.id, value: rightValue(f) }]);

const num = (id: string, answer: string, digits?: boolean): ScenarioField => ({ id, by: 'a', label: { hanzi: '多少', pinyin: 'duōshao', english: 'How much' }, type: 'number', answer, ...(digits ? { digits } : {}) });
const time = (answer: string): ScenarioField => ({ id: 't', by: 'b', label: { hanzi: '几点', pinyin: 'jǐ diǎn', english: 'What time' }, type: 'time', answer });

describe('scenario: the registered specs', () => {
  it('every scenario is valid, in the catalogue, the tutor is b and ids are unique', () => {
    expect(ALL_SCENARIOS.length).toBeGreaterThan(0);
    expect(scenarioSpecProblems(SCENARIO_SAMPLE)).toEqual([]);
    expect(findActivity(SCENARIO_SAMPLE.id)).toBeNull();
    expect(findActivity('sc-milk-tea')?.kind).toBe('scenario');
    const ids = new Set<string>();
    for (const spec of ALL_SCENARIOS) {
      expect(scenarioSpecProblems(spec), spec.id).toEqual([]);
      expect(validateActivitySpec(spec), spec.id).toEqual([]);
      expect(ACTIVITY_CATALOGUE).toContain(spec);
      expect(spec.tutor_role).toBe('b');
      expect(ids.has(spec.id), spec.id).toBe(false);
      ids.add(spec.id);
    }
  });
});

describe('scenario: validation', () => {
  it('finds the problems', () => {
    const bad: ScenarioSpec = JSON.parse(JSON.stringify(tea));
    bad.id = 'milk tea';
    bad.category = 'travel';
    bad.rounds = bad.rounds.slice(0, 3);
    bad.rounds[0].fields = bad.rounds[0].fields.filter((f) => f.by === 'b');
    bad.rounds[1].fields[0].answer = 'nope';
    bad.rounds[1].card[0].hanzi = '我要一杯（大杯）奶茶';
    bad.rounds[1].card[1].pinyin = 'wu2 tang2';
    bad.rounds[2].fields[3].answer = 'abc';
    bad.phrases.a = bad.phrases.a.slice(0, 2);
    const p = scenarioSpecProblems(bad);
    expect(p.some((x) => x.includes('sc-<slug>'))).toBe(true);
    expect(p.some((x) => x.includes('travel_step'))).toBe(true);
    expect(p.some((x) => x.includes('4–6 rounds'))).toBe(true);
    expect(p.some((x) => x.includes('needs a field by a'))).toBe(true);
    expect(p.some((x) => x.includes('answer must be one of its option ids'))).toBe(true);
    expect(p.some((x) => x.includes('symbol'))).toBe(true);
    expect(p.some((x) => x.includes('tone numbers'))).toBe(true);
    expect(p.some((x) => x.includes('must be a number'))).toBe(true);
    expect(p.some((x) => x.includes('phrases.a'))).toBe(true);
    // A gate / exit name is not a tone number; an empty part is a problem.
    const ok: ScenarioSpec = JSON.parse(JSON.stringify(tea));
    ok.rounds[0].card[0].pinyin = 'Zài B3 chūkǒu děng nǐ.';
    expect(scenarioSpecProblems(ok)).toEqual([]);
    ok.rounds[0].card[0].english = ' ';
    expect(scenarioSpecProblems(ok).some((x) => x.includes('needs english'))).toBe(true);
  });

  it('a time must be HH:MM and digits must be digits', () => {
    const s: ScenarioSpec = JSON.parse(JSON.stringify(tea));
    s.rounds[3].fields[1].answer = '9:30';
    s.rounds[3].fields[2].answer = '04a5';
    const p = scenarioSpecProblems(s);
    expect(p.some((x) => x.includes('HH:MM'))).toBe(true);
    expect(p.some((x) => x.includes('must be digits'))).toBe(true);
  });
});

describe('scenario: stars', () => {
  it('3 all right, 2 at 70 %, 1 at 40 %, else 0', () => {
    expect(starsFor(4, 4)).toBe(3);
    expect(starsFor(7, 10)).toBe(2);
    expect(starsFor(3, 4)).toBe(2);
    expect(starsFor(2, 4)).toBe(1);
    expect(starsFor(2, 5)).toBe(1);
    expect(starsFor(1, 3)).toBe(0);
    expect(starsFor(0, 4)).toBe(0);
    expect(starsFor(0, 0)).toBe(0);
  });
});

describe('scenario: the deal', () => {
  it('deterministic, never repeats until every round is used, options shuffled the same on both screens', () => {
    const a = scenarioDeal(tea, 's1', 0, 0)!;
    const b = scenarioDeal(tea, 's1', 0, 0)!;
    expect(a).toEqual(b);
    const used: string[] = [];
    for (let r = 0; r < tea.rounds.length; r++) {
      const d = scenarioDeal(tea, 's1', r, 0, used)!;
      expect(used).not.toContain(d.round.id);
      used.push(d.round.id);
    }
    expect(new Set(used).size).toBe(tea.rounds.length);
    // All used → any of them again.
    expect(scenarioDeal(tea, 's1', 9, 0, used)).not.toBeNull();
    // The options are the spec's, reordered.
    const f = a.round.fields.find((x) => x.type === 'choice')!;
    const orig = tea.rounds[a.index].fields.find((x) => x.id === f.id)!;
    expect([...f.options!].map((o) => o.id).sort()).toEqual([...orig.options!].map((o) => o.id).sort());
    // Different sessions deal differently (over a few).
    const firsts = new Set(Array.from({ length: 12 }, (_, i) => scenarioDeal(tea, `x${i}`, 0, 0)!.round.id));
    expect(firsts.size).toBeGreaterThan(1);
  });

  it('a session plays every round once, in some order', () => {
    let s = start();
    const seen: string[] = [];
    for (let r = 0; r < totalRounds(tea); r++) {
      const d = scenarioDealOf(s)!;
      seen.push(d.round.id);
      s = run(s, [...fillRight(s, d.round), [S, { type: 'reveal' }], [T, { type: 'next' }]]);
    }
    expect(s.phase).toBe('done');
    expect(new Set(seen).size).toBe(tea.rounds.length);
  });

  it('a revealed round keeps showing the round it played; a swap after the check deals another', () => {
    let s = start();
    const d0 = scenarioDealOf(s)!;
    s = run(s, [[S, { type: 'reveal' }]]);
    expect(s.results[0].variant).toBe(d0.round.id);
    expect(scenarioDealOf(s)!.round.id).toBe(d0.round.id);
    s = run(s, [[S, { type: 'swap_roles' }]]);
    expect(s.phase).toBe('play');
    expect(s.roles).toEqual({ a: T, b: S });
    expect(scenarioDealOf(s)!.round.id).not.toBe(d0.round.id);
    expect(scenarioUsed(s.results)).toEqual([d0.round.id]);
  });

  it('a skipped round counts as used', () => {
    let s = start();
    const d0 = scenarioDealOf(s)!;
    s = run(s, [[T, { type: 'skip' }]]);
    expect(s.results[0]).toMatchObject({ skipped: true, variant: d0.round.id });
    expect(scenarioDealOf(s)!.round.id).not.toBe(d0.round.id);
  });

  it('restart deals afresh (no results, a new deal)', () => {
    let s = start();
    s = run(s, [[S, { type: 'reveal' }], [T, { type: 'next' }], [T, { type: 'restart' }]]);
    expect(s.round).toBe(0);
    expect(s.results).toEqual([]);
    expect(s.data.deal).toBeGreaterThan(0);
  });
});

describe('scenario: values and the check', () => {
  it('numbers compare numerically, digits as strings, times as HH:MM', () => {
    expect(scenarioIsRight(num('n', '38'), '38')).toBe(true);
    expect(scenarioIsRight(num('n', '38'), '038')).toBe(true);
    expect(scenarioIsRight(num('n', '12.5'), '12.50')).toBe(true);
    expect(scenarioIsRight(num('n', '38'), '48')).toBe(false);
    expect(scenarioIsRight(num('n', '0425', true), '0425')).toBe(true);
    expect(scenarioIsRight(num('n', '0425', true), '425')).toBe(false);
    expect(scenarioIsRight(time('09:05'), '9:05')).toBe(true);
    expect(scenarioIsRight(time('15:30'), '03:30')).toBe(false);
    expect(normTime('9:05')).toBe('09:05');
    expect(normTime('24:00')).toBeNull();
    expect(normTime('9:5')).toBeNull();
  });

  it('set values: options known, numbers / digits / times well-formed and bounded', () => {
    const r = tea.rounds[0];
    const cups = r.fields.find((f) => f.id === 'cups')!;
    expect(scenarioSetValue(cups, 'c2')).toBe('c2');
    expect(scenarioSetValue(cups, 'c9')).toBeNull();
    expect(scenarioSetValue(cups, '')).toBe('');
    expect(scenarioSetValue(cups, 3)).toBeNull();
    const multi: ScenarioField = { ...cups, type: 'multi', answer: ['c1', 'c3'] };
    expect(scenarioSetValue(multi, 'c3,c1')).toBe('c1,c3');
    expect(scenarioSetValue(multi, 'c3,zz')).toBeNull();
    expect(scenarioIsRight(multi, 'c1,c3')).toBe(true);
    expect(scenarioIsRight(multi, 'c1')).toBe(false);
    expect(scenarioIsRight(multi, 'c1,c2,c3')).toBe(false);
    expect(scenarioSetValue(num('n', '1'), '12.5')).toBe('12.5');
    expect(scenarioSetValue(num('n', '1'), '12a')).toBeNull();
    expect(scenarioSetValue(num('n', '1'), '1'.repeat(21))).toBeNull();
    expect(scenarioSetValue(num('n', '1', true), '0425')).toBe('0425');
    expect(scenarioSetValue(num('n', '1', true), '04.25')).toBeNull();
    expect(scenarioSetValue(time('15:30'), '9:05')).toBe('09:05');
    expect(scenarioSetValue(time('15:30'), '25:00')).toBeNull();
  });

  it('checks right / wrong / missing per field, with the answer in all three parts', () => {
    const r = tea.rounds[0];
    const checks = scenarioChecks(r, { cups: 'c2', size: 'medium', total: '24' });
    const by = Object.fromEntries(checks.map((c) => [c.field, c.verdict]));
    expect(by).toEqual({ cups: 'right', size: 'wrong', sugar: 'missing', ice: 'missing', total: 'right' });
    const total = checks.find((c) => c.field === 'total')!;
    expect(total.want).toEqual({ hanzi: '24元', pinyin: '24 yuán', english: '24 yuan' });
    expect(checks.find((c) => c.field === 'size')!.got?.english).toBe('medium');
    expect(scenarioFilled(r, { cups: 'c2' }, 'b')).toEqual({ filled: 1, total: 4 });
  });
});

describe('scenario: the engine', () => {
  it('roles: the tutor is b; either player sets their OWN fields, checks and swaps; a stranger nothing', () => {
    const s = start();
    expect(s.roles).toEqual({ a: S, b: T });
    expect(turnRoles(s)).toEqual(['a', 'b']);
    for (const who of [S, T]) {
      expect(mayAct(s, who, 'scenario_set')).toBe(true);
      expect(mayAct(s, who, 'reveal')).toBe(true);
      expect(mayAct(s, who, 'swap_roles')).toBe(true);
    }
    expect(mayAct(s, X, 'scenario_set')).toBe(false);
    expect(mayAct(s, S, 'restart')).toBe(false);
    expect(roleBadge(tea, 'a')).toBe('You’re the customer');
    const d = scenarioDealOf(s)!;
    const aField = d.round.fields.find((f) => f.by === 'a')!;
    const bField = d.round.fields.find((f) => f.by === 'b')!;
    // The student can't fill the tutor's field and vice versa; a bad value is refused; an unchanged value is refused.
    expect(reduceActivity(s, { type: 'scenario_set', field: bField.id, value: rightValue(bField) }, S, 2)).toBeNull();
    expect(reduceActivity(s, { type: 'scenario_set', field: aField.id, value: rightValue(aField) }, T, 2)).toBeNull();
    expect(reduceActivity(s, { type: 'scenario_set', field: 'nope', value: '1' }, S, 2)).toBeNull();
    expect(reduceActivity(s, { type: 'scenario_set', field: 'x'.repeat(41), value: '1' }, S, 2)).toBeNull();
    const s1 = reduceActivity(s, { type: 'scenario_set', field: aField.id, value: rightValue(aField) }, S, 2)!;
    expect(s1.data.form?.[aField.id]).toBe(rightValue(aField));
    expect(reduceActivity(s1, { type: 'scenario_set', field: aField.id, value: rightValue(aField) }, S, 2)).toBeNull();
    const s2 = reduceActivity(s1, { type: 'scenario_set', field: aField.id, value: '' }, S, 2)!;
    expect(s2.data.form).toEqual({});
    expect(reduceActivity(s2, { type: 'scenario_set', field: aField.id, value: '' }, S, 2)).toBeNull();
  });

  it('✓ Check scores the round: items right / total, correct when all right, the round id, detail lines', () => {
    let s = start();
    const d = scenarioDealOf(s)!;
    s = run(s, fillRight(s, d.round));
    s = run(s, [[T, { type: 'reveal' }]]);
    expect(s.phase).toBe('reveal');
    expect(s.results[0]).toMatchObject({ round: 0, correct: true, items_right: d.round.fields.length, items_total: d.round.fields.length, variant: d.round.id, by: T });
    expect(s.data.wrong).toEqual([]);
    // No more setting after the check.
    const f = d.round.fields[0];
    expect(reduceActivity(s, { type: 'scenario_set', field: f.id, value: '' }, s.roles[f.by], 2)).toBeNull();
    const sum = activitySummary(run(s, [[T, { type: 'finish' }]]));
    expect(sum.scenario).toEqual({ category: 'food', rounds: 1, fields_right: d.round.fields.length, fields_total: d.round.fields.length, stars: 3, missed: [] });
    expect(sum.lines[0]).toContain('★★★');
  });

  it('a solo player holds both roles and fills both forms', () => {
    let s = start(tea, [S]);
    expect(s.roles).toEqual({ a: S, b: S });
    const d = scenarioDealOf(s)!;
    s = run(s, fillRight(s, d.round));
    expect(Object.keys(s.data.form ?? {}).length).toBe(d.round.fields.length);
  });

  it('an empty check: all missing, 0 stars, the missed labels in the summary', () => {
    let s = start();
    s = run(s, [[S, { type: 'reveal' }], [T, { type: 'finish' }]]);
    const sum = activitySummary(s);
    expect(sum.scenario?.fields_right).toBe(0);
    expect(sum.scenario?.stars).toBe(0);
    expect(sum.scenario?.missed.length).toBeGreaterThan(0);
  });
});
