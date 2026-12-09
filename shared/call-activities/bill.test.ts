import { describe, it, expect } from 'vitest';
import {
  BILL_SPEC,
  activitySummary,
  billKey,
  billPayerOf,
  billStrategies,
  billSummary,
  findActivity,
  mayAct,
  reduceActivity,
  roleBadge,
  startActivity,
  totalRounds,
  validateActivitySpec,
  type ActivityAction,
  type ActivitySession,
  type ActivityWord,
  type BillSpec,
} from './index';

const T = 'tutor-1';
const S = 'student-1';
const X = 'stranger-1';
const NAMES = { [T]: 'Minghui', [S]: 'Jerome' };

function start(spec: BillSpec = BILL_SPEC, present = [T, S]): ActivitySession {
  return startActivity(spec, { sessionId: 'b1', starter: S, tutor: T, present, names: NAMES, now: 1 });
}
function act(s: ActivitySession, actor: string, a: ActivityAction): ActivitySession {
  const n = reduceActivity(s, a, actor, s.updated_at + 1);
  if (!n) throw new Error(`refused: ${JSON.stringify(a)} by ${actor}`);
  return n;
}
const tick = (strategy: string, on = true): ActivityAction => ({ type: 'bill_tick', strategy, on });

function words(spec: BillSpec): ActivityWord[] {
  return [
    ...spec.strategies.flatMap((t) => t.say),
    ...spec.situations.flatMap((s) => [s.title, s.scene, s.goal_say, s.stance, ...s.lines]),
    ...spec.guest_phrases,
    ...spec.host_phrases,
  ];
}

describe('🧾 bill: the content', () => {
  it('is valid, in the catalogue, every strategy is used and every goal appears', () => {
    expect(validateActivitySpec(BILL_SPEC)).toEqual([]);
    expect(findActivity(BILL_SPEC.id)).toBe(BILL_SPEC);
    expect(BILL_SPEC.tutor_role).toBe('b');
    expect(totalRounds(BILL_SPEC)).toBe(BILL_SPEC.situations.length);
    for (const t of BILL_SPEC.strategies) expect(BILL_SPEC.situations.some((s) => s.strategies.includes(t.id)), t.id).toBe(true);
    for (const g of ['a', 'b', 'aa']) expect(BILL_SPEC.situations.some((s) => s.goal === g), g).toBe(true);
    // Jerome: "3 or 4 things in English" a round.
    for (const s of BILL_SPEC.situations) expect(billStrategies(BILL_SPEC, BILL_SPEC.situations.indexOf(s)).length).toBeGreaterThanOrEqual(3);
  });

  it('every line has tone-mark pinyin and English, and clean hanzi', () => {
    for (const w of words(BILL_SPEC)) {
      expect(w.hanzi, JSON.stringify(w)).toMatch(/\p{Script=Han}/u);
      expect(w.hanzi).not.toMatch(/[/()[\]|…]/);
      expect(w.pinyin, w.hanzi).not.toMatch(/[a-zü][1-5]/i);
      expect(w.pinyin, w.hanzi).toMatch(/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/);
      expect(w.english, w.hanzi).not.toBe('');
    }
  });

  it('a broken spec is reported', () => {
    const bad: BillSpec = {
      ...BILL_SPEC,
      strategies: [...BILL_SPEC.strategies, BILL_SPEC.strategies[0], { id: 'x', emoji: '', english: '', gesture: '', say: [{ hanzi: '好', pinyin: '', english: '' }] }],
      situations: [
        { ...BILL_SPEC.situations[0], strategies: ['insist', 'insist', 'nope'], goal: 'c' as never, amount: 1.5 },
        { ...BILL_SPEC.situations[1], strategies: ['insist', 'grab'], lines: [] },
      ],
      host_phrases: [],
    };
    const p = validateActivitySpec(bad);
    expect(p.some((x) => x.includes('"insist" is empty, too long or repeated'))).toBe(true);
    expect(p).toContain('strategy x: needs an English line');
    expect(p).toContain('strategy x: needs Chinese lines with pinyin and English');
    expect(p).toContain('situation 1: unknown goal c');
    expect(p).toContain('situation 1: a strategy twice');
    expect(p).toContain('situation 1: unknown strategy nope');
    expect(p).toContain('situation 1: the bill must be a whole amount');
    expect(p).toContain('situation 2: needs 3–4 strategies');
    expect(p).toContain('situation 2: the friend needs a stance and lines');
    expect(p).toContain('needs phrases for both sides');
    expect(validateActivitySpec({ ...BILL_SPEC, situations: [] })).toContain('bill needs situations');
  });

  it('the answer key: a round’s strategies, or every strategy used in the game, each once', () => {
    expect(billKey(BILL_SPEC, 0).map((t) => t.id)).toEqual(BILL_SPEC.situations[0].strategies);
    const all = billKey(BILL_SPEC, null).map((t) => t.id);
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(BILL_SPEC.strategies.length);
  });
});

describe('🧾 bill: the state machine', () => {
  it('who may act: the friend (or the host) ticks and ends; the guest plays it out loud', () => {
    const s = start();
    expect(s.roles).toEqual({ a: S, b: T });
    expect(s.host).toBe(T);
    expect(mayAct(s, T, 'bill_tick')).toBe(true);
    expect(mayAct(s, T, 'bill_end')).toBe(true);
    expect(mayAct(s, S, 'bill_tick')).toBe(false);
    expect(mayAct(s, S, 'bill_end')).toBe(false);
    expect(mayAct(s, X, 'bill_end')).toBe(false);
    expect(mayAct(s, S, 'swap_roles')).toBe(true);
    expect(mayAct(s, S, 'haggle_offer')).toBe(false);
    expect(roleBadge(BILL_SPEC, 'a')).toBe('You try to pay');
    expect(roleBadge(BILL_SPEC, 'b')).toBe('You’re the friend');
  });

  it('ticks keep the card’s order; no-change, unknown and other rounds’ strategies are refused', () => {
    let s = start();
    expect(s.data.used).toEqual([]);
    s = act(s, T, tick('grab'));
    s = act(s, T, tick('thanks'));
    expect(s.data.used).toEqual(['thanks', 'grab']);
    expect(reduceActivity(s, tick('grab'), T, 9)).toBeNull();
    expect(reduceActivity(s, tick('insist', false), T, 9)).toBeNull();
    expect(reduceActivity(s, tick('aa'), T, 9)).toBeNull(); // not on this card
    expect(reduceActivity(s, tick('x'.repeat(41)), T, 9)).toBeNull();
    expect(reduceActivity(s, { type: 'bill_tick', strategy: 5, on: true } as never, T, 9)).toBeNull();
    s = act(s, T, tick('grab', false));
    expect(s.data.used).toEqual(['thanks']);
    // `on` must be exactly true to tick.
    expect(reduceActivity(s, { type: 'bill_tick', strategy: 'insist', on: 'yes' } as never, T, 9)).toBeNull();
  });

  it('ending the round: who paid, the goal, the strategies pulled off — then Next', () => {
    let s = start();
    expect(reduceActivity(s, { type: 'bill_end', payer: 'x' } as never, T, 2)).toBeNull();
    s = act(s, T, tick('thanks'));
    s = act(s, T, tick('insist'));
    s = act(s, T, { type: 'bill_end', payer: 'a' });
    expect(s.phase).toBe('reveal');
    const r = s.results[0];
    expect(r).toMatchObject({ round: 0, correct: true, answer: 'a', by: S, items_right: 2, items_total: 4 });
    expect(r.detail?.[0]).toBe('In the end the guest paid — the goal: you pay ✓');
    expect(r.detail?.[1]).toBe('✓ Say it’s to thank them for their help — 你帮了我那么多忙，这顿我请。 (Nǐ bāngle wǒ nàme duō máng, zhè dùn wǒ qǐng.)');
    expect(r.detail?.[3].startsWith('· Grab the bill')).toBe(true);
    expect(reduceActivity(s, tick('grab'), T, 99)).toBeNull();
    s = act(s, S, { type: 'next' });
    expect(s.round).toBe(1);
    expect(s.data.used).toEqual([]);
  });

  it('the summary: situations won, strategies pulled off, their Chinese once each', () => {
    let s = start();
    s = act(s, T, tick('insist'));
    s = act(s, T, { type: 'bill_end', payer: 'b' }); // goal a → ✗
    s = act(s, T, { type: 'next' });
    s = act(s, T, tick('insist'));
    s = act(s, T, tick('accept'));
    s = act(s, T, { type: 'bill_end', payer: 'b' }); // goal b → ✓
    s = act(s, T, { type: 'next' });
    s = act(s, T, { type: 'skip' });
    s = act(s, S, { type: 'finish' });
    const sum = activitySummary(s);
    expect(sum.bill).toEqual({ rounds: 2, won: 1, used: 3, total: 8, phrases: ['这次我请！', '那就不好意思了，谢谢！'] });
    expect(sum.correct).toBe(1);
    expect(sum.lines[0]).toBe('🍜 和同事吃饭 (Dinner with a colleague): they paid ✗ · 1/4 strategies in Chinese');
    expect(billPayerOf({ answer: 'aa' })).toBe('aa');
    expect(billPayerOf({ answer: 'aa', skipped: true })).toBeNull();
    expect(billSummary({ spec: BILL_SPEC, results: [] })).toEqual({ rounds: 0, won: 0, used: 0, total: 0, phrases: [] });
  });

  it('solo: one person holds both roles and can tick and end', () => {
    let s = start(BILL_SPEC, [S]);
    expect(s.roles).toEqual({ a: S, b: S });
    s = act(s, S, tick('sneak'));
    s = act(s, S, { type: 'bill_end', payer: 'aa' });
    expect(s.results[0]).toMatchObject({ answer: 'aa', correct: false, items_right: 1 });
  });

  it('a swap deals the same situation afresh', () => {
    let s = start();
    s = act(s, T, tick('insist'));
    s = act(s, S, { type: 'swap_roles' });
    expect(s.roles).toEqual({ a: T, b: S });
    expect(s.data.used).toEqual([]);
    expect(act(s, S, tick('insist')).data.used).toEqual(['insist']);
  });
});
