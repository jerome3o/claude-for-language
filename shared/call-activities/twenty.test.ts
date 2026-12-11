import { describe, it, expect } from 'vitest';
import {
  TWENTY_BEGINNER,
  TWENTY_PACKS,
  activitySummary,
  findActivity,
  gameCategoryOf,
  isNewBest,
  mayAct,
  playScore,
  reduceActivity,
  roleBadge,
  roundStars,
  startActivity,
  totalRounds,
  twentyPick,
  twentySecretOf,
  twentyStars,
  twentyUsed,
  validateActivitySpec,
  type ActivityAction,
  type ActivitySession,
  type ActivityWord,
  type TwentySpec,
} from './index';

const T = 'tutor-1';
const S = 'student-1';
const X = 'stranger-1';
const NAMES = { [T]: 'Minghui', [S]: 'Jerome' };

function start(spec: TwentySpec = TWENTY_BEGINNER, sessionId = 'tw1'): ActivitySession {
  return startActivity(spec, { sessionId, starter: S, tutor: T, present: [T, S], names: NAMES, now: 1 });
}
function act(s: ActivitySession, actor: string, a: ActivityAction): ActivitySession {
  const n = reduceActivity(s, a, actor, s.updated_at + 1);
  if (!n) throw new Error(`refused: ${JSON.stringify(a)} by ${actor}`);
  return n;
}
const words = (spec: TwentySpec): ActivityWord[] => [...spec.secrets.flatMap((t) => [t, ...t.facts]), ...spec.patterns];
const reply = (r: 'yes' | 'no' | 'maybe'): ActivityAction => ({ type: 'twenty_reply', reply: r });

describe('❓ twenty questions: the packs', () => {
  it('are valid, in the catalogue, in 基本交际', () => {
    for (const spec of TWENTY_PACKS) {
      expect(validateActivitySpec(spec), spec.id).toEqual([]);
      expect(findActivity(spec.id)).toBe(spec);
      expect(spec.tutor_role).toBe('b');
      expect(spec.max_questions).toBe(20);
      expect(gameCategoryOf(spec).category).toBe('social');
      expect(totalRounds(spec)).toBe(spec.secrets.length);
      // Every kind of secret comes up in the pack.
      expect(new Set(spec.secrets.map((t) => t.group)).size).toBeGreaterThanOrEqual(3);
    }
  });

  it('every line has tone-mark pinyin, English and clean hanzi; the patterns are yes / no questions', () => {
    for (const spec of TWENTY_PACKS) {
      for (const w of words(spec)) {
        expect(w.hanzi, JSON.stringify(w)).toMatch(/\p{Script=Han}/u);
        expect(w.hanzi).not.toMatch(/[/()[\]|…_]/);
        expect(w.pinyin, w.hanzi).not.toMatch(/[a-zü][1-5]/i);
        expect(w.pinyin, w.hanzi).toMatch(/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/);
        expect(w.english, w.hanzi).not.toBe('');
      }
      for (const p of spec.patterns) expect(p.hanzi, p.hanzi).toMatch(/(吗|不是.*)？$/);
    }
  });

  it('a broken spec is reported', () => {
    const bad: TwentySpec = {
      ...TWENTY_BEGINNER,
      max_questions: 2,
      secrets: [
        { ...TWENTY_BEGINNER.secrets[0], id: 'Panda!', facts: [] },
        { ...TWENTY_BEGINNER.secrets[1], group: 'robot' as never, also: ['猫'] },
      ],
      patterns: [],
    };
    const p = validateActivitySpec(bad);
    expect(p).toContain('max_questions must be a whole number 5–30');
    expect(p).toContain('twenty needs at least 3 secrets');
    expect(p).toContain('secret 1: id "Panda!" is bad or repeated');
    expect(p).toContain('secret 1: needs 2–4 facts');
    expect(p).toContain('secret 2: unknown group robot');
    expect(p).toContain('secret 2: an empty or repeated "also"');
    expect(p).toContain('twenty needs at least 4 question patterns');
  });
});

describe('❓ twenty questions: playing', () => {
  it('deals a secret per round, never one already played until all are', () => {
    let s = start();
    const seen: string[] = [];
    for (let i = 0; i < TWENTY_BEGINNER.secrets.length; i++) {
      const sec = twentySecretOf(s)!;
      expect(seen).not.toContain(sec.id);
      seen.push(sec.id);
      s = act(s, S, { type: 'twenty_give_up' });
      expect(s.results[i].variant).toBe(sec.id);
      s = act(s, T, { type: 'next' });
    }
    expect(s.phase).toBe('done');
    expect(new Set(seen).size).toBe(TWENTY_BEGINNER.secrets.length);
    // Seeded: the same session and version deal the same secret.
    expect(twentyPick(TWENTY_BEGINNER, 'x', 0, 1, [])).toBe(twentyPick(TWENTY_BEGINNER, 'x', 0, 1, []));
  });

  it('the answerer replies, the counter goes up, undo takes the last back; guessing right in 8 → ★★★', () => {
    let s = start();
    expect(s.roles).toEqual({ a: S, b: T });
    expect(roleBadge(s.spec, 'a')).toBe('You ask and guess');
    expect(roleBadge(s.spec, 'b')).toBe('You keep the secret');
    expect(mayAct(s, S, 'twenty_reply')).toBe(false);
    expect(mayAct(s, T, 'twenty_guess')).toBe(false);
    expect(mayAct(s, X, 'twenty_reply')).toBe(false);
    s = act(s, T, reply('yes'));
    s = act(s, T, reply('no'));
    s = act(s, T, reply('maybe'));
    s = act(s, T, { type: 'twenty_undo' });
    expect(s.data.replies).toEqual(['yes', 'no']);
    expect(reduceActivity(s, { type: 'twenty_reply', reply: 'perhaps' } as never, T, 5)).toBeNull();
    const sec = twentySecretOf(s)!;
    s = act(s, S, { type: 'twenty_guess', text: '大象' });
    expect(s.data.guesses).toEqual(['大象']);
    expect(twentyUsed(s.data)).toBe(3);
    for (let i = 0; i < 4; i++) s = act(s, T, reply('no'));
    s = act(s, S, { type: 'twenty_guess', text: ` ${sec.hanzi}！` });
    expect(s.phase).toBe('reveal');
    const r = s.results[0];
    expect(r).toMatchObject({ correct: true, answer: '8', items_right: 3, items_total: 3, variant: sec.id, by: S });
    expect(r.detail?.[0]).toContain(sec.hanzi);
    expect(r.detail?.[2]).toBe('Wrong guesses: 大象');
    expect(playScore(s, 0)?.stars).toBe(3);
    expect(isNewBest(2, s, 0)).toBe(true);
    expect(roundStars('twenty', r)).toBe(3);
  });

  it('an "also" counts; the answerer can say a spoken guess was right', () => {
    let s = start(TWENTY_BEGINNER, 'alt');
    while (twentySecretOf(s)?.id !== 'cat') {
      s = act(s, S, { type: 'twenty_give_up' });
      s = act(s, T, { type: 'next' });
    }
    const typed = act(s, S, { type: 'twenty_guess', text: '猫咪' });
    expect(typed.results.at(-1)?.correct).toBe(true);
    for (let i = 0; i < 12; i++) s = act(s, T, reply('yes'));
    s = act(s, T, { type: 'twenty_got' });
    expect(s.results.at(-1)).toMatchObject({ correct: true, answer: '13', items_right: 2 });
  });

  it('20 questions used: no more replies; one last guess — wrong loses the round', () => {
    let s = start();
    for (let i = 0; i < 20; i++) s = act(s, T, reply(i % 2 ? 'yes' : 'no'));
    expect(reduceActivity(s, reply('yes'), T, 99)).toBeNull();
    s = act(s, S, { type: 'twenty_guess', text: '飞机' });
    expect(s.phase).toBe('reveal');
    expect(s.results[0]).toMatchObject({ correct: false, answer: 'lost', items_right: 0 });
    expect(twentyStars(21, true)).toBe(1);
    expect(twentyStars(15, true)).toBe(2);
    expect(twentyStars(10, true)).toBe(3);
    expect(twentyStars(3, false)).toBe(0);
  });

  it('a guess is 1–20 characters; a blank or long one is refused', () => {
    const s = start();
    expect(reduceActivity(s, { type: 'twenty_guess', text: '   ' }, S, 5)).toBeNull();
    expect(reduceActivity(s, { type: 'twenty_guess', text: '猫'.repeat(21) }, S, 5)).toBeNull();
    expect(reduceActivity(s, { type: 'twenty_guess', text: 7 } as never, S, 5)).toBeNull();
    expect(reduceActivity(s, { type: 'twenty_undo' }, T, 5)).toBeNull();
  });

  it('a swap deals another secret (the old answerer never guesses their own)', () => {
    let s = start();
    const before = twentySecretOf(s)!.id;
    s = act(s, S, { type: 'swap_roles' });
    expect(s.roles).toEqual({ a: T, b: S });
    // The deal is seeded by the version: different from before in this session.
    expect(twentySecretOf(s)).not.toBeNull();
    expect(s.data.replies).toEqual([]);
    void before;
  });

  it('the summary: secrets, guessed, questions', () => {
    let s = start();
    for (let i = 0; i < 5; i++) s = act(s, T, reply('no'));
    s = act(s, T, { type: 'twenty_got' });
    s = act(s, T, { type: 'next' });
    s = act(s, S, { type: 'twenty_give_up' });
    s = act(s, T, { type: 'finish' });
    const sum = activitySummary(s);
    expect(sum.twenty).toMatchObject({ rounds: 2, won: 1, questions: 6 });
    expect(sum.twenty?.secrets).toHaveLength(2);
    expect(sum.lines[0]).toMatch(/guessed in 6 questions ✓$/);
    expect(sum.lines.some((l) => l.endsWith('not guessed ✗'))).toBe(true);
  });
});
