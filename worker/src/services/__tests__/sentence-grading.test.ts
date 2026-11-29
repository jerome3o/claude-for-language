/**
 * The sentence_making grade, Nov 2026 (docs/STUDY_SESSION.md "Sentence making: an honest verdict"): ONE checker with the
 * Coach, told the instant pills and reviewing each, a strong flag never silently ignored, punctuation never a problem,
 * and "Open in Coach" seeded with THIS check. Jerome's real sentences are the fixtures (services/sentence-making-fake.ts).
 */
import { describe, it, expect } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { checkMadeSentence, fixMadeSentence } from '../sentence-making';
import { fakeSentenceMakingClient } from '../sentence-making-fake';
import { fakeInstantSignals } from '../instant-feedback';
import { lessonSentenceSeed } from '../coach-replies';
import { checkLessonAnswer } from '../answer-check';
import { fakeAnswerCheckClient } from '../answer-check-fake';
import { explainPill, fakePillReason, pillReasonCacheText } from '../pill-reason';
import { instantRoute, type InstantResult } from '@shared/instant-feedback';
import { sentenceCheckView } from '@shared/lesson/sentenceCheck';

/** An in-memory `lesson_answer_checks` (only the two statements the services run). */
function fakeDb() {
  const rows = new Map<string, string>();
  const db = {
    prepare: (sql: string) => ({
      bind: (...args: unknown[]) => ({
        first: async () => (sql.startsWith('SELECT') && rows.has(`${args[0]}:${args[1]}`) ? { check_json: rows.get(`${args[0]}:${args[1]}`) } : null),
        run: async () => { rows.set(`${args[0]}:${args[1]}`, String(args[4])); return {}; },
      }),
    }),
  } as unknown as D1Database;
  return { db, rows };
}

/** The stand-in client, counting calls. */
function counted() {
  const inner = fakeSentenceMakingClient();
  const calls: Array<Record<string, any>> = [];
  const client = { messages: { create: async (p: Record<string, any>) => { calls.push(p); return (inner.messages.create as any)(p); } } } as unknown as Pick<Anthropic, 'messages'>;
  return { client, calls };
}

const instantFor = (answer: string, words: string[]): InstantResult => instantRoute(fakeInstantSignals({ surface: 'sentence_making', answer, words }));

describe('Jerome\'s sentences', () => {
  it('除非…否则 said without a pause: the "missing comma" verdict comes out right', async () => {
    const { client } = counted();
    const said = '除非我爸爸妈妈搬到英国去。 否则我不会住在伦敦。';
    const out = await checkMadeSentence(null, { words: ['除非', '否则'], task: 'Say something you would never do, unless one thing happens', sentence: said, input: 'spoken' }, { apiKey: 'k', client, instant: null });
    expect(out.feedback.grade).toBe('right');
    expect(out.feedback.headline).toBe('Natural and correct');
  });

  it('the same sentence when an older app forgot to say "spoken": still right (punctuation is never graded)', async () => {
    const { client, calls } = counted();
    const out = await checkMadeSentence(null, { words: ['除非', '否则'], sentence: '除非我爸爸妈妈搬到英国去。否则我不会住在伦敦。' }, { apiKey: 'k', client, instant: null });
    expect(out.feedback.grade).toBe('right');
    // The checker read it without the recogniser's punctuation.
    expect(calls[0].messages[0].content).toContain('除非我爸爸妈妈搬到英国去否则我不会住在伦敦');
  });

  it('我去中国的打算还没定下来: a praise headline with "isn\'t" in it stays ✓', async () => {
    const { client } = counted();
    const words = ['定下来'];
    const sentence = '我去中国的打算还没定下来';
    const out = await checkMadeSentence(null, { words, sentence, input: 'spoken' }, { apiKey: 'k', client, instant: instantFor(sentence, words) });
    expect(out.feedback).toMatchObject({ grade: 'right', headline: 'Natural use of 定下来 to say the plan isn’t yet fixed.' });
  });
});

describe('the pills and the one rule', () => {
  it('the checker is told the pills and reviews them; a garbled sentence it called right becomes ≈ (vetoed)', async () => {
    const { client, calls } = counted();
    const words = ['定下来'];
    const sentence = '定下来乱我的东西去不吃了';
    const instant = instantFor(sentence, words);
    expect(instant.flags).toContain('hard_to_follow');
    const out = await checkMadeSentence(null, { words, sentence, input: 'spoken' }, { apiKey: 'k', client, instant });
    expect(calls[0].messages[0].content).toMatch(/The learner is seeing these pills: .*\[hard_to_follow\]/);
    expect(out.feedback.grade).toBe('needs_work');
    expect(sentenceCheckView(out.feedback, words).right).toBe(false);
    expect(out.feedback.headline).toBe('After 乱 the sentence can’t be followed');
    expect(out.vetoed).toEqual(['hard_to_follow', 'something_off']);
  });

  it('a pill Claude overrules is kept with its note; the ✓ stands (a soft flag never changes the grade)', async () => {
    const { client } = counted();
    const words = ['定下来'];
    const sentence = '定下来的时间我们还不知道';
    const instant = instantFor(sentence, words);
    expect(instant.flags).toEqual(['more_natural']);
    const out = await checkMadeSentence(null, { words, sentence, input: 'spoken' }, { apiKey: 'k', client, instant });
    expect(out.feedback.grade).toBe('right');
    expect(out.pill_review).toEqual([{ id: 'more_natural', agree: false, note: 'Topic first is natural here' }]);
  });

  it('the cache key carries the pills; the fix reads the latest check and shows its own correction (no call)', async () => {
    const { db } = fakeDb();
    const { client, calls } = counted();
    const words = ['定下来'];
    const sentence = '定下来乱我的东西去不吃了';
    await checkMadeSentence(db, { words, sentence }, { apiKey: 'k', client, instant: instantFor(sentence, words) });
    const again = await checkMadeSentence(db, { words, sentence }, { apiKey: 'k', client, instant: instantFor(sentence, words) });
    expect(again.cached).toBe(true);
    const other = instantRoute({ meaning: 'yes', p_meaning_yes: 0.9, understandable: 4, natural: 4, errors: 'none', p_better: 0.05 });
    const fresh = await checkMadeSentence(db, { words, sentence }, { apiKey: 'k', client, instant: other });
    expect(fresh.cached).toBe(false);
    const benlai = { words: ['本来', '要'], sentence: '我本来要去健身馆，但是我学中文。' };
    await checkMadeSentence(db, benlai, { apiKey: 'k', client, instant: null });
    const n = calls.length;
    const fix = await fixMadeSentence(db, benlai, { apiKey: 'k', client });
    expect(fix.fix.hanzi).toBe('我本来要去健身房，可是后来去学中文了。');
    expect(calls.length).toBe(n);
    expect(fix.fix.hanzi).toBeTruthy();
  });
});

describe('Open in Coach', () => {
  it('the thread\'s analysis IS the lesson\'s check — the same verdict, the exercise and the pills with Claude\'s word', async () => {
    const { db } = fakeDb();
    const { client } = counted();
    const words = ['定下来'];
    const sentence = '定下来乱我的东西去不吃了';
    const out = await checkMadeSentence(db, { words, task: 'A plan not fixed yet', sentence, input: 'spoken' }, { apiKey: 'k', client, instant: instantFor(sentence, words) });
    const seed = await lessonSentenceSeed(db, { words, task: 'A plan not fixed yet', input: 'spoken' }, sentence);
    expect(seed?.kind).toBe('chinese');
    const coach = seed?.kind === 'chinese' ? seed.coach : null;
    expect(coach).toMatchObject({ isCorrect: false, grade: 'needs_work', headline: out.feedback.headline, exercise: { words, task: 'A plan not fixed yet' } });
    expect(coach?.pills?.find((p) => p.id === 'hard_to_follow')).toMatchObject({ agree: true });
    // Only the pills the lesson's row showed; and a vetoed ✓ has no correction — his garbled sentence is never shown as one.
    expect(coach?.pills?.map((p) => p.id)).toEqual(['hard_to_follow', 'something_off']);
    expect(coach?.corrected.hanzi).toBe('');
    expect(coach?.critique).toBe('去不吃了 doesn’t fit with the start.');
  });

  it('no stored check: the app\'s copy of what it showed (shape-checked)', async () => {
    const { db } = fakeDb();
    const seed = await lessonSentenceSeed(db, { words: ['定下来'], feedback: { grade: 'needs_work', headline: '定下来 used right — 了 is missing', reason: 'A finished decision takes 了.', issues: [{ kind: 'grammar', text: 'Add 了.' }], uses_all_words: true } }, '时间定下来');
    expect(seed?.kind === 'chinese' && seed.coach).toMatchObject({ isCorrect: false, grade: 'needs_work', headline: '定下来 used right — 了 is missing' });
    expect(await lessonSentenceSeed(db, { words: [] }, 'x')).toBeNull();
  });
});

describe('answer checks see the pills too', () => {
  it('the turn names the pills; the review comes back; the cache is keyed by them', async () => {
    const { db } = fakeDb();
    const input = { prompt_en: 'I am going to the bank.', model_answer: '我去银行。', answer: '银行我去了乱', exercise_type: 'translate', input: 'spoken' as const };
    const instant = instantRoute(fakeInstantSignals({ surface: 'translate', answer: input.answer, prompt_en: input.prompt_en, model_answer: input.model_answer }));
    const out = await checkLessonAnswer(db, input, { apiKey: 'k', client: fakeAnswerCheckClient() }, instant);
    expect(out.pill_review.length).toBeGreaterThan(0);
    // The stand-in says acceptable and so disagrees with the strong flags: the ✓ stands, "checked again".
    expect(out.check.verdict).toBe('acceptable');
    expect(out.checked_again).toEqual(['hard_to_follow', 'something_off']);
    const plain = await checkLessonAnswer(db, input, { apiKey: 'k', client: fakeAnswerCheckClient() });
    expect(plain.cached).toBe(false);
    expect(plain.pill_review).toEqual([]);
  });
});

describe('a tapped pill\'s reason', () => {
  it('the stand-in, cached text keyed by the pill and Claude\'s word', async () => {
    const input = { surface: 'sentence_making' as const, answer: '定下来的时间我们还不知道', words: ['定下来'] };
    expect(fakePillReason(input, 'more_natural', null)).toMatch(/定下来/);
    expect(fakePillReason(input, 'more_natural', { id: 'more_natural', agree: false, note: 'Topic first is natural here' })).toBe('Actually this is fine: Topic first is natural here');
    expect(pillReasonCacheText(input, 'more_natural', null)).not.toBe(pillReasonCacheText(input, 'more_natural', { id: 'more_natural', agree: false, note: '' }));
    const r = await explainPill(null, input, null, 'more_natural', null, { apiKey: 'k', fake: true });
    expect(r.reason).toBeTruthy();
  });

  it('a real call: the small model, forced tool, cached', async () => {
    const { db } = fakeDb();
    const calls: Array<Record<string, any>> = [];
    const client = { messages: { create: async (p: Record<string, any>) => { calls.push(p); return { stop_reason: 'tool_use', usage: { output_tokens: 5 }, content: [{ type: 'tool_use', id: 't', name: 'explain_pill', input: { reason: '的时间 first is fine — a topic.' } }] }; } } } as unknown as Pick<Anthropic, 'messages'>;
    const input = { surface: 'sentence_making' as const, answer: '定下来的时间我们还不知道', words: ['定下来'] };
    const a = await explainPill(db, input, null, 'more_natural', null, { apiKey: 'k', client });
    const b = await explainPill(db, input, null, 'more_natural', null, { apiKey: 'k', client });
    expect(a).toEqual({ reason: '的时间 first is fine — a topic.', cached: false });
    expect(b.cached).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].model).toMatch(/haiku/);
    expect(calls[0].thinking).toEqual({ type: 'disabled' });
    expect(calls[0].messages[0].content).toMatch(/The pill they tapped: "Could be more natural"/);
  });
});
