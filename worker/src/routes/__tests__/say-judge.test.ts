/**
 * Say it back — the judge of a "respond" turn (services/audio-lessons/say-judge.ts, POST
 * /api/audio-lessons/:id/say/:index/judge; docs/AUDIO_LESSONS.md "Say it back — open answers"):
 * - Jev is a ROUTER only: clean → ✓ at once (no Claude); flagged / unsure / no read → Claude; a missing must_use word
 *   never takes Jev's quick ✓;
 * - Claude's verdict (forced tool via structuredCall) → { ok, reason_en, better_zh? } with the app's own pinyin, cached;
 * - Claude failing → 503 (the device plays an example: "unjudged");
 * - the turn is read from the caller's own lesson; E2E_TEST_MODE takes the stand-in first;
 * - the cost guard counts it in the `ai` group.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import type { Env } from '../../types';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import audioLessons from '../audio-lessons';
import { fakeSayJudge, judgeSayResponse, parseSayJudge, sayJudgeInput, sayJudgeUserTurn, type SayJudgeInput } from '../../services/audio-lessons/say-judge';
import { StructuredCallError, type StructuredCallOptions } from '../../services/structured-call';
import { costGroupFor } from '../../middleware/cost-guard';
import { HAIKU_MODEL, SONNET_MODEL } from '../../services/models';
import type { JevAnswer } from '../../services/jev/client';
import type { AudioLessonSayPoint } from '@shared/audio-lesson';

const POINT: AudioLessonSayPoint = {
  index: 0, at_ms: 10_000, resume_ms: 18_000, model_start_ms: 19_000, model_end_ms: 21_000, check: 'respond', hanzi: '我周末去爬山了。',
  times: 1, max_tries: 3, listen_ms: 6000, chapter: 0, question: '你周末做了什么？', english: 'What did you do at the weekend?',
  expect: 'says what they did at the weekend, in the past tense', examples: [{ hanzi: '我周末去爬山了。' }, { hanzi: '我周末在家看书了。' }],
};
const REPEAT: AudioLessonSayPoint = { ...POINT, index: 1, check: 'repeat', question: undefined, expect: undefined, examples: undefined };

const input = (said: string, extra: Partial<SayJudgeInput> = {}): SayJudgeInput => ({
  question: POINT.question!, expect: POINT.expect!, examples: ['我周末去爬山了。', '我周末在家看书了。'], said, ...extra,
});

const CLEAN: Record<string, JevAnswer> = {
  meaning: { choice: 'yes', probabilities: { yes: 0.97 } },
  understandable: { score: 3 },
  natural: { score: 3 },
  errors: { score: 2 },
  better: { noul: 0.05 },
};
const FLAGGED: Record<string, JevAnswer> = { ...CLEAN, natural: { score: 1 }, better: { noul: 0.9 } };

function jev(answers: Record<string, JevAnswer> | null) {
  let calls = 0;
  return {
    get calls() { return calls; },
    deps: {
      apiKey: 'k',
      fetch: (async () => {
        calls++;
        return answers ? new Response(JSON.stringify({ answers }), { status: 200 }) : new Response('{}', { status: 500 });
      }) as never,
      sleep: async () => {},
    },
  };
}

function claude(reply: unknown | Error) {
  const seen: StructuredCallOptions<unknown>[] = [];
  const call = (async (opts: StructuredCallOptions<unknown>) => {
    seen.push(opts);
    if (reply instanceof Error) throw reply;
    return opts.validate(reply);
  }) as never;
  return { seen, call };
}

const ENV = { ANTHROPIC_API_KEY: 'test-key' } as unknown as Env;

describe('judgeSayResponse', () => {
  it('Jev clean → ✓ at once, no Claude', async () => {
    const j = jev(CLEAN);
    const c = claude(new Error('not called'));
    const v = await judgeSayResponse(ENV, input('我周末跟朋友去吃饭了'), { jev: j.deps, call: c.call });
    expect(v).toMatchObject({ ok: true, by: 'jev', route: 'clean' });
    expect(v.better_zh).toBeUndefined();
    expect(j.calls).toBe(1);
    expect(c.seen).toHaveLength(0);
  });

  it('Jev flagged → Claude decides (SONNET, HAIKU last, thinking off by structuredCall); better_zh gets the app\'s pinyin', async () => {
    const c = claude({ ok: false, reason_en: "That's about tomorrow, not last weekend.", better_zh: '我周末去爬山了。' });
    const v = await judgeSayResponse(ENV, input('我明天去爬山'), { jev: jev(FLAGGED).deps, call: c.call });
    expect(v).toMatchObject({ ok: false, by: 'claude', route: 'flagged', reason_en: "That's about tomorrow, not last weekend.", better_zh: '我周末去爬山了。' });
    expect(v.better_pinyin).toMatch(/^Wǒ zhōumò qù páshān le\.?$/);
    expect(c.seen[0]).toMatchObject({ model: SONNET_MODEL, fallbackModel: HAIKU_MODEL, attempts: 2 });
    expect(String(c.seen[0].user)).toContain('A valid answer: says what they did at the weekend');
    expect(String(c.seen[0].user)).toContain('我明天去爬山');
  });

  it('no Jev read (no key / failed) → Claude', async () => {
    const c = claude({ ok: true, reason_en: 'Answers the question.', better_zh: '' });
    const v = await judgeSayResponse(ENV, input('我周末看电影了'), { jev: null, call: c.call });
    expect(v).toMatchObject({ ok: true, by: 'claude', route: 'none' });
    expect(v.better_zh).toBeUndefined();
    const failed = await judgeSayResponse(ENV, input('我周末看电视了'), { jev: jev(null).deps, call: c.call });
    expect(failed.by).toBe('claude');
  });

  it('a missing must_use word never takes Jev\'s quick ✓ (Jev is not even asked)', async () => {
    const j = jev(CLEAN);
    const c = claude({ ok: false, reason_en: 'Use 了 to say it is done.', better_zh: '我周末看电影了。' });
    const v = await judgeSayResponse(ENV, input('我周末看电影', { must_use: '了' }), { jev: j.deps, call: c.call });
    expect(j.calls).toBe(0);
    expect(v).toMatchObject({ ok: false, by: 'claude' });
    expect(String(c.seen[0].user)).toContain('Must use: 了');
  });

  it('Claude failing throws (the route answers 503)', async () => {
    const c = claude(new StructuredCallError('overloaded', true));
    await expect(judgeSayResponse(ENV, input('我周末看书'), { jev: null, call: c.call })).rejects.toThrow('overloaded');
    await expect(judgeSayResponse({} as Env, input('我周末看书'), { jev: null, call: c.call })).rejects.toThrow(/Claude key/);
  });

  it('E2E_TEST_MODE: the stand-in first, whatever key is set', async () => {
    const c = claude(new Error('not called'));
    const e = { E2E_TEST_MODE: 'true', ANTHROPIC_API_KEY: 'real', TYPESAFE_AI_KEY: 'real' } as unknown as Env;
    expect(await judgeSayResponse(e, input('我周末去游泳了'), { call: c.call })).toMatchObject({ ok: true, by: 'stand_in' });
    expect(await judgeSayResponse(e, input('我明天去游泳'), { call: c.call })).toMatchObject({ ok: false, better_zh: '我周末去爬山了。' });
    expect(fakeSayJudge(input('我周末去游泳吧'))).toMatchObject({ ok: true, better_zh: '我周末去爬山了。' });
    expect(c.seen).toHaveLength(0);
  });

  it('the tool answer is checked: English reason, a Chinese better version, his own sentence is no better version', () => {
    expect(() => parseSayJudge({ ok: 'yes', reason_en: 'x' }, '我')).toThrow();
    expect(() => parseSayJudge({ ok: true, reason_en: '' }, '我')).toThrow();
    expect(() => parseSayJudge({ ok: true, reason_en: '很好' }, '我')).toThrow(/English/);
    expect(parseSayJudge({ ok: true, reason_en: 'Fine.', better_zh: '我周末去游泳了' }, '我周末去游泳了。')).toEqual({ ok: true, reason_en: 'Fine.' });
    expect(parseSayJudge({ ok: false, reason_en: 'No.', better_zh: 'I swam' }, '我')).toEqual({ ok: false, reason_en: 'No.' });
    expect(sayJudgeUserTurn(input('嗯我周末去游泳了'))).toContain('Example answers (only some of many good ones): 我周末去爬山了。 / 我周末在家看书了。');
  });

  it('only a respond turn with Chinese said can be judged', () => {
    expect(sayJudgeInput(undefined, '我')).toEqual({ error: 'No such turn in this lesson' });
    expect(sayJudgeInput(REPEAT, '我')).toMatchObject({ error: expect.stringContaining('not an open question') });
    expect(sayJudgeInput(POINT, '  ')).toEqual({ error: 'said is required' });
    expect(sayJudgeInput(POINT, 'I went hiking')).toEqual({ error: 'said has no Chinese' });
    expect(sayJudgeInput(POINT, '我去爬山了')).toMatchObject({ input: { question: '你周末做了什么？', english: 'What did you do at the weekend?', said: '我去爬山了' } });
  });
});

describe('POST /api/audio-lessons/:id/say/:index/judge', () => {
  let db: SqliteD1;
  beforeEach(async () => {
    db = await createSqliteD1();
    for (const id of ['u1', 'u2']) db.raw.run('INSERT INTO users (id, email, name) VALUES (?, ?, ?)', [id, `${id}@example.com`, id]);
    db.raw.run(
      "INSERT INTO audio_lessons (id, user_id, title, format, status, input_json, progress, rounds, timeline_json, created_at, updated_at) VALUES ('al-1', 'u1', 'T', 'composed', 'ready', '{}', '', 0, ?, '2026-12-01', '2026-12-01')",
      [JSON.stringify({ chapters: [], transcript: [], say_points: [POINT, REPEAT] })],
    );
  });

  function app(userId: string, extra: Partial<Env> = {}) {
    const a = new Hono<{ Bindings: Env }>();
    a.use('*', async (c, next) => {
      c.set('user', { id: userId } as never);
      await next();
    });
    a.route('/api', audioLessons);
    const e = { DB: db, E2E_TEST_MODE: 'true', ...extra } as unknown as Env;
    const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;
    return async (path: string, body: unknown) => {
      const res = await a.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, e, ctx);
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
  }

  it('judges the owner\'s respond turn (the stand-in in E2E mode)', async () => {
    const right = await app('u1')('/api/audio-lessons/al-1/say/0/judge', { said: '我周末去游泳了' });
    expect(right).toEqual({ status: 200, body: { ok: true, reason_en: 'Answers the question.', by: 'stand_in' } });
    const wrong = await app('u1')('/api/audio-lessons/al-1/say/0/judge', { said: '我明天去游泳' });
    expect(wrong.status).toBe(200);
    expect(wrong.body).toMatchObject({ ok: false, better_zh: '我周末去爬山了。' });
    expect(String(wrong.body.better_pinyin)).toMatch(/^Wǒ zhōumò/);
  });

  it('another person\'s lesson, a missing turn, a repeat turn, no Chinese', async () => {
    expect((await app('u2')('/api/audio-lessons/al-1/say/0/judge', { said: '我' })).status).toBe(404);
    expect((await app('u1')('/api/audio-lessons/al-1/say/7/judge', { said: '我' })).status).toBe(404);
    expect((await app('u1')('/api/audio-lessons/al-1/say/x/judge', { said: '我' })).status).toBe(404);
    expect((await app('u1')('/api/audio-lessons/al-1/say/1/judge', { said: '我' })).status).toBe(400);
    expect((await app('u1')('/api/audio-lessons/al-1/say/0/judge', { said: 'hello' })).status).toBe(400);
  });

  it('can\'t judge now → 503 (no key, no Jev)', async () => {
    const res = await app('u1', { E2E_TEST_MODE: undefined })('/api/audio-lessons/al-1/say/0/judge', { said: '我周末去游泳了' });
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ retryable: false });
  });

  it('open-answer turns count toward say_count ("🎤 Interactive · N turns")', async () => {
    const a = new Hono<{ Bindings: Env }>();
    a.use('*', async (c, next) => { c.set('user', { id: 'u1' } as never); await next(); });
    a.route('/api', audioLessons);
    const res = await a.request('/api/audio-lessons', {}, { DB: db } as unknown as Env, { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext);
    const body = (await res.json()) as { lessons: Array<{ id: string; say_count?: number }> };
    expect(body.lessons.find((l) => l.id === 'al-1')?.say_count).toBe(2);
  });

  it('is in the cost guard\'s ai group', () => {
    expect(costGroupFor('POST', '/api/audio-lessons/al-1/say/0/judge')).toBe('ai');
    expect(costGroupFor('POST', '/api/audio-lessons/al-1/retry')).toBe('jobs');
  });
});
