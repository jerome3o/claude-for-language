/**
 * Instant feedback (docs/INSTANT_FEEDBACK.md): the Jev client (one batched request, a hard timeout, one retry, never
 * throws), the rubric's signal reading, the service's cache + fallbacks, and POST /api/instant-feedback.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { askJev, JEV_MODEL, JEV_URL, type JevAnswer } from '../jev/client';
import { readIssues, readJevSignals, readSlip, rubricQuestions, withSlip } from '../jev/rubric';
import { fakeInstantIssues, fakeInstantSignals, instantCacheText, instantFeedback, instantState, pickInstantInput, restoreInstantInput, type InstantInput } from '../instant-feedback';
import { costGroupFor } from '../../middleware/cost-guard';
import { estimateCost, parseAiUsage, providerOf } from '../analytics/ai-usage';
import instantRoutes from '../../routes/instant-feedback';
import type { Env } from '../../types';

const ANSWERS: Record<string, JevAnswer> = {
  meaning: { choice: 'yes', probabilities: { yes: 0.93, partly: 0.05, no: 0.02 }, confidence: 0.9 },
  understandable: { score: 2.8, probabilities: { 0: 0, 1: 0.05, 2: 0.1, 3: 0.85 }, confidence: 0.8 },
  natural: { score: 3.2, confidence: 0.7 },
  errors: { score: 1.9, probabilities: { 0: 0, 1: 0.1, 2: 0.9 } },
  better: { noul: 0.1 },
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const READ: InstantInput = { surface: 'read_sentence', answer: '我去银行取钱', input: 'spoken', words: ['银行'], task: 'Use 银行 (bank) in a sentence of your own.' };

describe('askJev', () => {
  it('one batched request with the model, the state and every question; the bearer key', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const r = await askJev('STATE', rubricQuestions('read_sentence'), {
      apiKey: 'k',
      fetch: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return jsonResponse({ answers: ANSWERS, model: 'jev-1.14', usage: { input_tokens: 2000 } }); }) as never,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(JEV_URL);
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer k');
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.model).toBe(JEV_MODEL);
    expect(body.state).toBe('STATE');
    expect(Object.keys(body.questions)).toEqual(['meaning', 'understandable', 'natural', 'errors', 'better']);
    expect(r).toMatchObject({ model: 'jev-1.14', retried: false });
  });

  it('retries once on 429 / 5xx, then gives up with null', async () => {
    let n = 0;
    const once = await askJev('S', {}, { apiKey: 'k', sleep: async () => {}, fetch: (async () => (++n === 1 ? jsonResponse({}, 529) : jsonResponse({ answers: ANSWERS }))) as never });
    expect(once?.retried).toBe(true);
    let m = 0;
    const never = await askJev('S', {}, { apiKey: 'k', sleep: async () => {}, fetch: (async () => { m++; return jsonResponse({}, 500); }) as never });
    expect(never).toBeNull();
    expect(m).toBe(2);
    let k = 0;
    expect(await askJev('S', {}, { apiKey: 'k', fetch: (async () => { k++; return jsonResponse({}, 401); }) as never })).toBeNull();
    expect(k).toBe(1);
  });

  it('a timeout is null, never a throw (no retry: the instant budget is spent)', async () => {
    let n = 0;
    const slow = (async (_url: string, init: RequestInit) => {
      n++;
      return new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    }) as never;
    expect(await askJev('S', {}, { apiKey: 'k', fetch: slow, timeoutMs: 20 })).toBeNull();
    expect(n).toBe(1);
  });

  it('a network error gets one retry; a bad body is null', async () => {
    let n = 0;
    const r = await askJev('S', {}, { apiKey: 'k', fetch: (async () => { if (++n === 1) throw new TypeError('fetch failed'); return jsonResponse({ answers: ANSWERS }); }) as never });
    expect(r).not.toBeNull();
    expect(await askJev('S', {}, { apiKey: 'k', fetch: (async () => jsonResponse({ nope: 1 })) as never })).toBeNull();
    expect(await askJev('S', {}, { apiKey: 'k', fetch: (async () => new Response('not json', { status: 200 })) as never })).toBeNull();
  });
});

describe('readJevSignals', () => {
  it('scores rounded to the nearest level, probabilities clamped', () => {
    expect(readJevSignals(ANSWERS)).toEqual({ meaning: 'yes', p_meaning_yes: 0.93, understandable: 4, natural: 4, errors: 'none', p_better: 0.1 });
    expect(readJevSignals({ ...ANSWERS, errors: { score: 0.4 }, natural: { score: 0.6 } })).toMatchObject({ errors: 'serious', natural: 2 });
    expect(readJevSignals({ ...ANSWERS, better: { noul: 1.4 } })!.p_better).toBe(1);
  });
  it('null when a question is missing or of the wrong shape', () => {
    expect(readJevSignals({ ...ANSWERS, better: {} })).toBeNull();
    expect(readJevSignals({ ...ANSWERS, meaning: { choice: 'maybe' } })).toBeNull();
    expect(readJevSignals(null)).toBeNull();
  });
});

describe('rubric and state', () => {
  it('each surface gets its own context; no "target words" question', () => {
    for (const s of ['read_sentence', 'sentence_making', 'translate', 'oral'] as const) {
      const qs = rubricQuestions(s);
      expect(Object.keys(qs)).toEqual(['meaning', 'understandable', 'natural', 'errors', 'better']);
      expect((qs.understandable as { criteria: string[] }).criteria).toHaveLength(4);
      expect((qs.errors as { criteria: string[] }).criteria).toHaveLength(3);
    }
    expect(JSON.stringify(rubricQuestions('read_sentence'))).toContain('flashcard');
    expect(JSON.stringify(rubricQuestions('translate'))).toContain('model answer');
  });
  it('the state is the check\'s own user turn (spoken scrubbed)', () => {
    expect(instantState({ ...READ, answer: '我去，银行。取钱' })).toBe('Target word: 银行 (yínháng)\nTask: Use 银行 (bank) in a sentence of your own.\nThe learner\'s sentence (SPOKEN — automatic speech-recognition transcript, punctuation removed): 我去银行取钱\nIts pinyin (with tones, from the app): Wǒ qù yínháng qǔ qián');
    const t = instantState({ surface: 'translate', answer: '我去银行', prompt_en: 'I go to the bank', model_answer: '我去银行。', input: 'typed' });
    expect(t).toContain('English to say in Chinese: I go to the bank');
    expect(t).toContain('<learner_answer>我去银行</learner_answer>');
  });
  it('a spoken answer is told it is a transcript, with its pinyin and the slip rule; a slip question is asked', () => {
    const qs = rubricQuestions('read_sentence', [], { spoken: true });
    expect(Object.keys(qs)).toEqual(['meaning', 'understandable', 'natural', 'errors', 'better', 'slip']);
    expect(JSON.stringify(qs.meaning)).toContain('TRANSCRIPTION ERRORS');
    expect(JSON.stringify(rubricQuestions('sentence_making'))).toContain('transcription error');
    // The typed translate surface: no pinyin line.
    const typed = instantState({ surface: 'translate', answer: '我去银行', prompt_en: 'I go to the bank', model_answer: '我去银行。', input: 'typed' });
    expect(typed).not.toContain('Its pinyin');
    const spoken = instantState({ surface: 'translate', answer: '我去银行', prompt_en: 'I go to the bank', model_answer: '我去银行。', input: 'spoken' });
    expect(spoken).toContain('Its pinyin (with tones, from the app): wǒ qù yínháng');
  });
  it('a likely slip softens only the flags a same-sounding character causes', () => {
    const flagged = { meaning: 'no' as const, p_meaning_yes: 0.1, understandable: 2 as const, natural: 2 as const, errors: 'serious' as const, p_better: 0.9 };
    expect(readSlip({ slip: { noul: 0.8 } })).toBe(0.8);
    expect(readSlip({})).toBeNull();
    expect(withSlip(flagged, 0.3)).toEqual(flagged);
    expect(withSlip(flagged, null)).toEqual(flagged);
    expect(withSlip(flagged, 0.8)).toEqual({ ...flagged, meaning: 'partly', understandable: 3, errors: 'minor' });
  });
  it('Jerome\'s 煸 take: the word is put back before Jev reads it (先你需要编饭 → 先你需要煸饭)', () => {
    const take = { surface: 'read_sentence' as const, answer: '先你需要编饭', input: 'spoken' as const, words: ['煸'], task: 'Use 煸 (to stir-fry until dry) in a sentence of your own.' };
    const picked = pickInstantInput(take);
    expect(picked).toEqual({ input: { ...take, answer: '先你需要煸饭' } });
    const state = instantState((picked as { input: InstantInput }).input);
    expect(state).toContain('Target word: 煸 (biān)');
    expect(state).toContain(': 先你需要煸饭');
    expect(state).toContain('Its pinyin (with tones, from the app): Xiān nǐ xūyào biān fàn');
    // Typed: never touched. Another tone: never restored.
    expect(restoreInstantInput({ ...take, input: 'typed' }).answer).toBe('先你需要编饭');
    expect(restoreInstantInput({ ...take, answer: '先你需要便饭' }).answer).toBe('先你需要便饭');
    expect(instantCacheText(restoreInstantInput(take))).toBe(instantCacheText({ ...take, answer: '先你需要煸饭' }));
  });
  it('the cache key ignores punctuation, keeps the context', () => {
    expect(instantCacheText(READ)).toBe(instantCacheText({ ...READ, answer: '我去银行，取钱。' }));
    expect(instantCacheText(READ)).not.toBe(instantCacheText({ ...READ, words: ['钱'] }));
    expect(instantCacheText(READ).startsWith('instant:')).toBe(true);
  });
});

describe('pickInstantInput', () => {
  it('requires a surface, Chinese, and the surface\'s context', () => {
    expect(pickInstantInput({ surface: 'nope', answer: '好' })).toHaveProperty('problems');
    expect(pickInstantInput({ surface: 'read_sentence', answer: 'hello', words: ['银行'] })).toHaveProperty('problems');
    expect(pickInstantInput({ surface: 'read_sentence', answer: '我去银行' })).toHaveProperty('problems');
    expect(pickInstantInput({ surface: 'translate', answer: '我去银行', prompt_en: 'x' })).toHaveProperty('problems');
    expect(pickInstantInput({ ...READ, junk: 1 })).toEqual({ input: READ });
  });
});

describe('instantFeedback', () => {
  let db: SqliteD1;
  beforeEach(async () => { db = await createSqliteD1(); });

  it('Jev → signals → route, cached for everyone (the same sentence re-punctuated is a hit)', async () => {
    let calls = 0;
    const jev = { apiKey: 'k', fetch: (async () => { calls++; return jsonResponse({ answers: ANSWERS }); }) as never };
    const env = { DB: db } as unknown as Env;
    const first = await instantFeedback(env, READ, { jev });
    expect(first.result).toMatchObject({ route: 'clean', flags: [] });
    expect(first.cached).toBe(false);
    const again = await instantFeedback(env, { ...READ, answer: '我去银行，取钱。' }, { jev });
    expect(again).toMatchObject({ cached: true, result: { route: 'clean' } });
    expect(calls).toBe(1);
  });

  it('no key → unavailable; Jev failing → failed; both null results, nothing cached', async () => {
    const env = { DB: db } as unknown as Env;
    expect(await instantFeedback(env, READ, { jev: null })).toMatchObject({ result: null, reason: 'unavailable' });
    const down = { apiKey: 'k', fetch: (async () => jsonResponse({}, 401)) as never };
    expect(await instantFeedback(env, READ, { jev: down })).toMatchObject({ result: null, reason: 'failed' });
    const row = await db.prepare('SELECT COUNT(*) AS n FROM lesson_answer_checks').first<{ n: number }>();
    expect(row?.n).toBe(0);
  });

  it('E2E_TEST_MODE takes the stand-in first, whatever key is set', async () => {
    const env = { DB: db, E2E_TEST_MODE: 'true', TYPESAFE_AI_KEY: 'real' } as unknown as Env;
    expect((await instantFeedback(env, READ)).result?.route).toBe('clean');
    expect((await instantFeedback(env, { ...READ, answer: '银行我去了' })).result).toMatchObject({ route: 'flagged', flags: ['more_natural'] });
    expect((await instantFeedback(env, { ...READ, answer: '我乱银行说' })).result?.flags).toEqual(['hard_to_follow', 'something_off', 'more_natural']);
    expect((await instantFeedback(env, { ...READ, answer: '我们去银行吧' })).result?.route).toBe('unsure');
    expect(fakeInstantSignals(READ).p_better).toBeLessThan(0.2);
  });
});

describe('coach_check (the Coach: ✏️ Check, ⚡ Quick check)', () => {
  let db: SqliteD1;
  beforeEach(async () => { db = await createSqliteD1(); });
  const COACH: InstantInput = { surface: 'coach_check', answer: '我吃了饭先', input: 'typed' };

  it('asks the five + one question per issue type; no task needed; the meaning in the state when given', () => {
    const q = rubricQuestions('coach_check');
    expect(Object.keys(q)).toEqual(['meaning', 'understandable', 'natural', 'errors', 'better',
      'issue_word_order', 'issue_missing_word', 'issue_extra_word', 'issue_aspect', 'issue_measure_word', 'issue_de', 'issue_negation', 'issue_question_form', 'issue_unnatural']);
    expect(Object.keys(rubricQuestions('read_sentence', ['银行']))).not.toContain('issue_word_order');
    expect(pickInstantInput({ surface: 'coach_check', answer: '我吃了饭先' })).toEqual({ input: { surface: 'coach_check', answer: '我吃了饭先' } });
    expect(instantState(COACH)).toBe("The learner's sentence: 我吃了饭先");
    expect(instantState({ ...COACH, prompt_en: 'I eat first' })).toContain('What the learner meant (English): I eat first');
  });

  it('reads P(yes) per issue question, stores it with the read and serves it from the cache', async () => {
    expect(readIssues({ issue_word_order: { noul: 0.91 }, issue_de: { noul: 2 }, issue_aspect: {} })).toEqual({ word_order: 0.91, de: 1 });
    let calls = 0;
    const answers = { ...ANSWERS, issue_word_order: { noul: 0.88 }, issue_aspect: { noul: 0.1 } };
    const jev = { apiKey: 'k', fetch: (async () => { calls++; return jsonResponse({ answers }); }) as never };
    const env = { DB: db } as unknown as Env;
    const first = await instantFeedback(env, COACH, { jev });
    expect(first.issues).toEqual({ word_order: 0.88, aspect: 0.1 });
    const again = await instantFeedback(env, COACH, { jev });
    expect(again).toMatchObject({ cached: true, issues: { word_order: 0.88, aspect: 0.1 } });
    expect(calls).toBe(1);
    // Other surfaces carry none.
    expect((await instantFeedback(env, READ, { jev })).issues).toBeUndefined();
  });

  it('the E2E stand-in drives every Quick check state', async () => {
    const env = { DB: db, E2E_TEST_MODE: 'true' } as unknown as Env;
    const off = await instantFeedback(env, COACH);
    expect(off.result).toMatchObject({ route: 'flagged', flags: ['more_natural'] });
    expect(off.issues).toEqual({ word_order: 0.9 });
    const ok = await instantFeedback(env, { ...COACH, answer: '我先吃了饭' });
    expect(ok.result?.route).toBe('clean');
    expect(ok.issues).toEqual({});
    expect(fakeInstantIssues({ ...COACH, answer: '你好吗吗' })).toEqual({ question_form: 0.95 });
    // A word that changes the meaning (the literal-reading hint).
    const seen = await instantFeedback(env, { ...COACH, answer: '我最近看到了很多YouTube视频' });
    expect(seen.result?.route).toBe('flagged');
    expect(seen.result?.signals.meaning).toBe('partly');
    expect(seen.issues).toEqual({ unnatural: 0.85 });
    expect((await instantFeedback(env, { ...COACH, answer: '我最近看了很多YouTube视频' })).result?.route).toBe('clean');
    expect(fakeInstantIssues({ ...READ })).toEqual({});
  });
});

describe('POST /api/instant-feedback', () => {
  function post(env: Env) {
    const app = new Hono<{ Bindings: Env }>();
    app.route('/api', instantRoutes);
    return async (body: unknown) => {
      const res = await app.request('/api/instant-feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, env);
      return { status: res.status, json: (await res.json()) as any };
    };
  }
  it('200 with the result; 400 with problems; 200 null without a key', async () => {
    const db = await createSqliteD1();
    const e2e = post({ DB: db, E2E_TEST_MODE: 'true' } as unknown as Env);
    const ok = await e2e(READ);
    expect(ok.status).toBe(200);
    expect(ok.json.result).toMatchObject({ route: 'clean', flags: [], signals: { meaning: 'yes' } });
    expect((await e2e({ surface: 'read_sentence', answer: '' })).status).toBe(400);
    const none = await post({ DB: db } as unknown as Env)(READ);
    expect(none.status).toBe(200);
    expect(none.json).toMatchObject({ result: null, reason: 'unavailable' });
  });
  it('is in the cost guard\'s ai group', () => {
    expect(costGroupFor('POST', '/api/instant-feedback')).toBe('ai');
  });
});

describe('usage: server.ai_call for Jev', () => {
  it('TypeSafe responses are priced at Jev\'s input rate', () => {
    expect(providerOf('https://api.typesafe.ai/v1/systemone')).toBe('typesafe');
    const u = parseAiUsage('typesafe', JEV_URL, { model: 'jev-1.14', usage: { input_tokens: 2500, output_tokens: 40 } }, 200);
    expect(u).toMatchObject({ provider: 'typesafe', model: 'jev-1.14', input_tokens: 2500, output_tokens: 40 });
    expect(u!.cost_usd).toBe(estimateCost('jev', 2500, 0));
    expect(u!.cost_usd).toBeCloseTo(0.000105, 6);
    expect(parseAiUsage('typesafe', JEV_URL, { error: 'x' }, 500)).toBeNull();
  });
});
