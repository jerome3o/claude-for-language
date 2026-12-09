/**
 * POST /api/lessons/sentence-feedback + /sentence-fix (sentence_making's honest grade; docs/STUDY_SESSION.md
 * "Sentence making: an honest verdict"), run with the E2E stand-in against real SQLite (the cache table).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import lessonAttempts from '../lesson-attempts';
import type { Env } from '../../types';
import { costGroupFor } from '../../middleware/cost-guard';

function client(env: Env) {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', async (c, next) => {
    c.set('user', { id: 'user-1' } as never);
    await next();
  });
  app.route('/api', lessonAttempts);
  return async (path: string, body: unknown) => {
    const res = await app.request(`/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, env);
    return { status: res.status, json: (await res.json()) as any };
  };
}

const BENLAI = { words: ['本来', '要'], sentence: '我本来要去健身馆，但是我学中文。' };

describe('POST /api/lessons/sentence-feedback', () => {
  let db: SqliteD1;
  let post: ReturnType<typeof client>;
  beforeEach(async () => {
    db = await createSqliteD1();
    post = client({ DB: db, E2E_TEST_MODE: 'true' } as unknown as Env);
  });

  it('Jerome\'s 本来…要 sentence → needs_work (legacy verdict minor), a headline, fixable, its minimal correction (the one checker); cached', async () => {
    const r = await post('/lessons/sentence-feedback', BENLAI);
    expect(r.status).toBe(200);
    expect(r.json.feedback).toMatchObject({ grade: 'needs_work', verdict: 'minor', fixable: true, uses_all_words: true });
    expect(r.json.feedback.headline).toBe('本来…要 used right — the second half doesn’t follow');
    expect(r.json.feedback.corrected).toMatchObject({ hanzi: '我本来要去健身房，可是后来去学中文了。' });
    expect(r.json.cached).toBe(false);
    const again = await post('/lessons/sentence-feedback', { ...BENLAI, sentence: '我本来要去健身馆 但是我学中文' });
    expect(again.json.cached).toBe(true);
    expect(again.json.feedback.grade).toBe('needs_work');
  });

  it('a right sentence stays right; a missing word is wrong', async () => {
    expect((await post('/lessons/sentence-feedback', { ...BENLAI, sentence: '我本来要去健身房，可是后来下雨了。' })).json.feedback.grade).toBe('right');
    expect((await post('/lessons/sentence-feedback', { ...BENLAI, sentence: '我想去健身房。' })).json.feedback.grade).toBe('wrong');
  });

  it('a spoken sentence is scrubbed of the recogniser\'s punctuation (a pause is never grammar)', async () => {
    const r = await post('/lessons/sentence-feedback', { words: ['不知道', '有没有'], sentence: '我不知道。 我妹妹有，不有新电脑。', input: 'spoken' });
    expect(r.json.sentence).toBe('我不知道我妹妹有不有新电脑');
    expect(r.json.feedback.grade).toBe('needs_work');
    expect(`${r.json.feedback.headline} ${r.json.feedback.reason}`).not.toMatch(/split|separate|punctuation/i);
  });

  it('the instant pills go to the checker and come back reviewed; a garbled sentence is never ✓', async () => {
    const r = await post('/lessons/sentence-feedback', { words: ['定下来'], sentence: '定下来乱我的东西去不吃了', input: 'spoken' });
    expect(r.json.feedback.grade).toBe('needs_work');
    expect(r.json.instant.flags).toContain('hard_to_follow');
    expect(r.json.pills.vetoed).toContain('hard_to_follow');
    expect(r.json.pills.review.find((x: { id: string }) => x.id === 'hard_to_follow')).toMatchObject({ agree: true });
  });

  it('Jerome\'s 除非…否则 (no pause) and 定下来 sentences are right', async () => {
    const a = await post('/lessons/sentence-feedback', { words: ['除非', '否则'], task: 'Say something you would never do, unless one thing happens', sentence: '除非我爸爸妈妈搬到英国去否则我不会住在伦敦', input: 'spoken' });
    expect(a.json.feedback.grade).toBe('right');
    const b = await post('/lessons/sentence-feedback', { words: ['定下来'], sentence: '我去中国的打算还没定下来', input: 'spoken' });
    expect(b.json.feedback).toMatchObject({ grade: 'right', headline: 'Natural use of 定下来 to say the plan isn’t yet fixed.' });
  });

  it('400 without words or a sentence; 503 without a model', async () => {
    expect((await post('/lessons/sentence-feedback', { words: [], sentence: '' })).status).toBe(400);
    const none = client({ DB: db } as unknown as Env);
    expect((await none('/lessons/sentence-feedback', BENLAI)).status).toBe(503);
    expect((await none('/lessons/sentence-fix', BENLAI)).status).toBe(503);
  });
});

describe('POST /api/lessons/sentence-fix', () => {
  it('his sentence minimally fixed, with pinyin; cached per exercise + sentence', async () => {
    const db = await createSqliteD1();
    const post = client({ DB: db, E2E_TEST_MODE: 'true' } as unknown as Env);
    const r = await post('/lessons/sentence-fix', BENLAI);
    expect(r.status).toBe(200);
    expect(r.json.fix.hanzi).toBe('我本来要去健身房，可是后来去学中文了。');
    expect(r.json.fix.pinyin).toMatch(/běnlái/);
    expect(r.json.cached).toBe(false);
    expect((await post('/lessons/sentence-fix', BENLAI)).json.cached).toBe(true);
  });

  // Jerome, Nov 2026: 从我妈妈的角度来看我和我妹妹住在很远的地方 graded needs_work for meaning; ✨ Show a fixed version
  // never came — the fixer, not told the problem, handed his sentence back re-punctuated, and the app said "offline".
  const ANGLE = { words: ['角度'], sentence: '从我妈妈的角度来看我和我妹妹住在很远的地方', input: 'spoken' };

  it('a problem of meaning: the fix reads the check made first and addresses it', async () => {
    const db = await createSqliteD1();
    const post = client({ DB: db, E2E_TEST_MODE: 'true' } as unknown as Env);
    const check = await post('/lessons/sentence-feedback', ANGLE);
    expect(check.json.feedback.grade).toBe('needs_work');
    const r = await post('/lessons/sentence-fix', ANGLE);
    expect(r.status).toBe(200);
    expect(r.json.fix.hanzi).toBe('从我妈妈的角度来看，我和我妹妹住得太远了。');
  });

  it('no check on the server: the app\'s copy of the problem is used', async () => {
    const post = client({ DB: await createSqliteD1(), E2E_TEST_MODE: 'true' } as unknown as Env);
    const r = await post('/lessons/sentence-fix', { ...ANGLE, problem: '从…的角度 used right — unclear what the angle reveals' });
    expect(r.status).toBe(200);
    expect(r.json.fix.hanzi).toBe('从我妈妈的角度来看，我和我妹妹住得太远了。');
  });

  it('a model that only re-punctuates → 502, not retryable, with the human line (never a 503 "busy")', async () => {
    const post = client({ DB: await createSqliteD1(), E2E_TEST_MODE: 'true' } as unknown as Env);
    const r = await post('/lessons/sentence-fix', ANGLE);
    expect(r.status).toBe(502);
    expect(r.json).toEqual({ error: 'Claude couldn’t fix this one — try saying it another way.', retryable: false });
  });
});

// The instant line's automatic better version (docs/INSTANT_FEEDBACK.md "The better version, automatically"): Jev
// flags his sentence → the app asks the fix with `fast: true`, no tap (the small model only).
describe('POST /api/lessons/sentence-fix { fast: true }', () => {
  const FLAGGED = { words: ['银行'], task: 'Use 银行 (bank) in a sentence of your own.', sentence: '银行我去了明天', input: 'spoken', problem: 'a native speaker would say it more naturally', fast: true };

  it('his sentence minimally rewritten + why (the E2E stand-in first); the same cache as a tap — never costs twice', async () => {
    const db = await createSqliteD1();
    const post = client({ DB: db, E2E_TEST_MODE: 'true', ANTHROPIC_API_KEY: 'a-real-looking-key' } as unknown as Env);
    const r = await post('/lessons/sentence-fix', FLAGGED);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ same: false, cached: false });
    expect(r.json.fix).toMatchObject({ hanzi: '我明天去银行。', why: 'Time (明天) goes before the verb, and 了 isn’t used for the future.' });
    expect(r.json.fix.pinyin).toMatch(/míngtiān/);
    expect((await post('/lessons/sentence-fix', FLAGGED)).json.cached).toBe(true);
    // A tap on the same sentence (the lesson's ✨ Show a fixed version) reads the same row.
    const { fast: _fast, ...tap } = FLAGGED;
    expect((await post('/lessons/sentence-fix', tap)).json).toMatchObject({ cached: true, fix: { hanzi: '我明天去银行。' } });
  });

  it('503 without a model; 400 without a sentence', async () => {
    const none = client({ DB: await createSqliteD1() } as unknown as Env);
    expect((await none('/lessons/sentence-fix', FLAGGED)).status).toBe(503);
    const post = client({ DB: await createSqliteD1(), E2E_TEST_MODE: 'true' } as unknown as Env);
    expect((await post('/lessons/sentence-fix', { ...FLAGGED, sentence: '' })).status).toBe(400);
  });

  it('stays in the cost guard\'s ai group', () => {
    expect(costGroupFor('POST', '/api/lessons/sentence-fix')).toBe('ai');
  });
});
