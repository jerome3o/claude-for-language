import { describe, it, expect } from 'vitest';
import {
  SHOWME_BEGINNER,
  SHOWME_GRACE_MS,
  SHOWME_PACKS,
  activitySummary,
  findActivity,
  gameCategoryOf,
  mayAct,
  playScore,
  reduceActivity,
  roleBadge,
  sessionBest,
  showMeSecondsLeft,
  showMeSummary,
  showMeTally,
  startActivity,
  totalRounds,
  validateActivitySpec,
  type ActivityAction,
  type ActivitySession,
  type ActivityWord,
  type ShowMeSpec,
} from './index';

const T = 'tutor-1';
const S = 'student-1';
const X = 'stranger-1';
const NAMES = { [T]: 'Minghui', [S]: 'Jerome' };

function start(spec: ShowMeSpec = SHOWME_BEGINNER, present = [T, S]): ActivitySession {
  return startActivity(spec, { sessionId: 'sm1', starter: S, tutor: T, present, names: NAMES, now: 1000 });
}
function act(s: ActivitySession, actor: string, a: ActivityAction, now = s.updated_at + 1): ActivitySession {
  const n = reduceActivity(s, a, actor, now);
  if (!n) throw new Error(`refused: ${JSON.stringify(a)} by ${actor}`);
  return n;
}
const words = (spec: ShowMeSpec): ActivityWord[] => [...spec.levels.flatMap((l) => [l.title, ...l.prompts]), ...spec.caller_phrases];

describe('👉 show me: the packs', () => {
  it('are valid, in the catalogue, in 练习 and get harder', () => {
    for (const spec of SHOWME_PACKS) {
      expect(validateActivitySpec(spec), spec.id).toEqual([]);
      expect(findActivity(spec.id)).toBe(spec);
      expect(spec.tutor_role).toBe('b');
      expect(gameCategoryOf(spec).category).toBe('drills');
      expect(totalRounds(spec)).toBe(spec.levels.length);
      expect(spec.levels.length).toBeGreaterThanOrEqual(3);
    }
    expect(SHOWME_PACKS.map((s) => s.level)).toEqual(['beginner', 'intermediate']);
  });

  it('every line has tone-mark pinyin, English and clean hanzi', () => {
    for (const spec of SHOWME_PACKS) {
      for (const w of words(spec)) {
        expect(w.hanzi, JSON.stringify(w)).toMatch(/\p{Script=Han}/u);
        expect(w.hanzi).not.toMatch(/[/()[\]|…_]/);
        expect(w.pinyin, w.hanzi).not.toMatch(/[a-zü][1-5]/i);
        expect(w.pinyin, w.hanzi).toMatch(/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/);
        expect(w.english, w.hanzi).not.toBe('');
      }
      // A prompt is a whole sentence (the caller reads it out).
      for (const l of spec.levels) for (const p of l.prompts) expect(p.hanzi, p.hanzi).toMatch(/[。！？]$/);
    }
  });

  it('a broken spec is reported', () => {
    const bad: ShowMeSpec = {
      ...SHOWME_BEGINNER,
      emoji: '',
      seconds: 5,
      levels: [
        { title: { hanzi: '颜色', pinyin: 'yan2se4', english: 'Colours' }, prompts: [SHOWME_BEGINNER.levels[0].prompts[0], SHOWME_BEGINNER.levels[0].prompts[0]] },
        { title: { hanzi: '', pinyin: '', english: '' }, prompts: [{ hanzi: '找/拿', pinyin: 'zhǎo', english: 'find' }, ...SHOWME_BEGINNER.levels[0].prompts.slice(1, 4)] },
      ],
      caller_phrases: [],
    };
    const p = validateActivitySpec(bad);
    expect(p).toContain('showme needs an emoji');
    expect(p.some((x) => x.startsWith('seconds must be'))).toBe(true);
    expect(p).toContain('level 1 title: pinyin "yan2se4" uses tone numbers');
    expect(p).toContain('level 1: needs 4–10 prompts');
    expect(p).toContain('level 1: a prompt twice');
    expect(p).toContain('level 2 title: needs hanzi, pinyin and English');
    expect(p.some((x) => x.includes('"找/拿"'))).toBe(true);
    expect(p).toContain('showme needs caller phrases');
  });
});

describe('👉 show me: playing', () => {
  it('the tutor calls, the student does; the clock starts on Go and every prompt is marked', () => {
    let s = start();
    expect(s.roles).toEqual({ a: S, b: T });
    expect(s.phase).toBe('ready');
    expect(roleBadge(s.spec, 'a')).toBe('You listen and do it');
    expect(roleBadge(s.spec, 'b')).toBe('You read it out');
    // Only the caller (or the host — the tutor here) starts and marks; the doer can't.
    expect(mayAct(s, S, 'showme_go')).toBe(false);
    expect(mayAct(s, S, 'showme_mark')).toBe(false);
    expect(mayAct(s, S, 'showme_end')).toBe(true);
    expect(mayAct(s, X, 'showme_end')).toBe(false);
    expect(reduceActivity(s, { type: 'showme_mark', ok: true }, T, 1001)).toBeNull();
    expect(reduceActivity(s, { type: 'showme_end' }, T, 1001)).toBeNull();
    s = act(s, T, { type: 'showme_go' }, 2000);
    expect(s.phase).toBe('play');
    expect(s.data.ends_at).toBe(2000 + 120_000);
    expect(s.data.seq).toBe(0);
    expect(showMeSecondsLeft(s, 2000 + 30_500)).toBe(90);
    expect(reduceActivity(s, { type: 'showme_go' }, T, 2001)).toBeNull();
    const n = s.spec.kind === 'showme' ? s.spec.levels[0].prompts.length : 0;
    for (let i = 0; i < n - 1; i++) {
      s = act(s, T, { type: 'showme_mark', ok: i !== 2 }, 3000 + i);
      expect(s.data.seq).toBe(i + 1);
    }
    expect(s.phase).toBe('play');
    s = act(s, T, { type: 'showme_mark', ok: true }, 9000);
    expect(s.phase).toBe('reveal');
    const r = s.results[0];
    expect(r).toMatchObject({ round: 0, correct: false, items_right: n - 1, items_total: n, by: S, answer: `${n - 1}/${n}` });
    expect(r.detail?.[2]).toMatch(/^✗ 拿一个圆的东西。/);
    expect(r.detail?.[0]).toMatch(/^✓ 找一个红色的东西。 \(Find something red\.\)$/);
    // Stars: the generic rule over prompts (6/7 ≥ 70% → ★★).
    expect(playScore(s, 0)?.stars).toBe(2);
    expect(reduceActivity(s, { type: 'showme_mark', ok: true }, T, 9001)).toBeNull();
    s = act(s, S, { type: 'next' });
    expect(s.round).toBe(1);
    expect(s.phase).toBe('ready');
    expect(s.data.marks).toEqual([]);
  });

  it('time runs out: a mark after the grace is refused; stopping reveals what was marked (the rest missed)', () => {
    let s = act(start(), T, { type: 'showme_go' }, 0);
    s = act(s, T, { type: 'showme_mark', ok: true }, 1000);
    const end = s.data.ends_at!;
    s = act(s, T, { type: 'showme_mark', ok: true }, end + SHOWME_GRACE_MS);
    expect(reduceActivity(s, { type: 'showme_mark', ok: true }, T, end + SHOWME_GRACE_MS + 1)).toBeNull();
    // The doer's device stops it when the clock runs out (either player may).
    s = act(s, S, { type: 'showme_end' }, end + 2000);
    expect(s.phase).toBe('reveal');
    expect(s.results[0].items_right).toBe(2);
    expect(s.results[0].detail?.[3]).toMatch(/^· /);
    expect(showMeTally(s.results)).toEqual({ right: 2, total: 7 });
    expect(showMeSummary({ spec: SHOWME_BEGINNER, results: s.results }).missed).toHaveLength(5);
  });

  it('a mark must be a boolean', () => {
    const s = act(start(), T, { type: 'showme_go' }, 0);
    expect(reduceActivity(s, { type: 'showme_mark', ok: 'yes' } as never, T, 1)).toBeNull();
    expect(reduceActivity(s, { type: 'showme_mark' } as never, T, 1)).toBeNull();
  });

  it('swap: either player; the round starts again with the student calling', () => {
    let s = act(start(), T, { type: 'showme_go' }, 0);
    s = act(s, S, { type: 'swap_roles' }, 5);
    expect(s.roles).toEqual({ a: T, b: S });
    expect(s.phase).toBe('ready');
    s = act(s, S, { type: 'showme_go' }, 10);
    s = act(s, S, { type: 'showme_mark', ok: true }, 11);
    expect(s.data.marks).toEqual([true]);
  });

  it('the summary: levels, prompts right / tried, the missed prompts; a skipped level is not scored', () => {
    let s = act(start(), T, { type: 'showme_go' }, 0);
    for (let i = 0; i < 7; i++) s = act(s, T, { type: 'showme_mark', ok: true }, 10 + i);
    s = act(s, T, { type: 'next' });
    s = act(s, T, { type: 'skip' });
    s = act(s, T, { type: 'showme_go' }, 100);
    s = act(s, T, { type: 'showme_mark', ok: false }, 101);
    s = act(s, S, { type: 'showme_end' }, 102);
    s = act(s, T, { type: 'next' });
    expect(s.phase).toBe('done');
    const sum = activitySummary(s);
    expect(sum.showme).toEqual({ rounds: 2, right: 7, total: 13, missed: SHOWME_BEGINNER.levels[2].prompts.map((p) => p.hanzi) });
    expect(sum.lines[0]).toBe('颜色和形状 (Colours & shapes): 7/7 done');
    expect(sum.lines.some((l) => l.endsWith('— skipped'))).toBe(true);
    expect(sessionBest(s)?.stars).toBe(3);
  });

  it('solo: one person holds both roles and plays it through', () => {
    let s = startActivity(SHOWME_BEGINNER, { sessionId: 'solo', starter: S, tutor: null, present: [S], names: NAMES, now: 0 });
    expect(s.roles).toEqual({ a: S, b: S });
    s = act(s, S, { type: 'showme_go' }, 1);
    s = act(s, S, { type: 'showme_mark', ok: true }, 2);
    expect(s.data.seq).toBe(1);
  });
});
