/**
 * "You said" in English (routes/you-said-english.ts) against real SQLite: the E2E stand-in first, one small call
 * cached for everyone, the per-user hourly cap (model calls only), readable retryable failures, bad input.
 * Claude is faked below `structuredCall` (the real retry / validate logic runs).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import youSaidEnglish from '../you-said-english';
import { YOU_SAID_EN_PER_HOUR, costGroupFor } from '../../middleware/cost-guard';
import { fakeYouSaidEnglish, YOU_SAID_EN_SYSTEM } from '../../services/you-said-english';
import { HAIKU_MODEL } from '../../services/models';
import type { Env } from '../../types';

const ai = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock('../../services/structured-call', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../services/structured-call')>();
  return {
    ...mod,
    structuredCall: (opts: Parameters<typeof mod.structuredCall>[0]) =>
      mod.structuredCall({ ...opts, client: { messages: { create: ai.create } } as never, sleep: async () => {} }),
  };
});

type CreateParams = { model: string; tool_choice: { name: string }; thinking: { type: string }; messages: Array<{ content: unknown }> };
const toolReply = (input: unknown) => ({
  stop_reason: 'tool_use',
  usage: { input_tokens: 10, output_tokens: 10 },
  content: [{ type: 'tool_use', id: 't', name: 'give_translation', input }],
});

let db: SqliteD1;

function as(userId: string, env: Partial<Env> = {}) {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', async (c, next) => {
    c.set('user', { id: userId } as never);
    await next();
  });
  app.route('/api', youSaidEnglish);
  const fullEnv = { DB: db, ANTHROPIC_API_KEY: 'test-key', ...env } as unknown as Env;
  return (body: unknown) => app.request('/api/you-said/english', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }, fullEnv);
}

beforeEach(async () => {
  db = await createSqliteD1();
  db.raw.run("INSERT INTO users (id, email, name, role) VALUES ('u1', 'u1@x.test', 'Learner', 'student')");
  ai.create.mockReset();
});

describe('POST /api/you-said/english', () => {
  it('translates exactly what was heard with ONE small call (thinking off, forced tool) and caches it for everyone', async () => {
    ai.create.mockImplementation(async (p: CreateParams) => {
      expect(p.model).toBe(HAIKU_MODEL);
      expect(p.tool_choice.name).toBe('give_translation');
      expect(p.thinking).toEqual({ type: 'disabled' });
      expect(JSON.stringify(p.messages[0].content)).toContain('这是我的身份。');
      return toolReply({ translation: 'This is my identity.', alternative: 'This is my status.' });
    });
    const res = await as('u1')({ text: '  这是我的身份。 ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ translation: 'This is my identity.', alternative: 'This is my status.', cached: false });

    // Another learner (or the tap after the prefetch) gets the cached one, no model call.
    const again = await as('u2')({ text: '这是我的身份。' });
    expect(await again.json()).toEqual({ translation: 'This is my identity.', alternative: 'This is my status.', cached: true });
    expect(ai.create).toHaveBeenCalledTimes(1);
  });

  it('no alternative unless genuinely ambiguous: an empty or identical one is dropped', async () => {
    ai.create.mockResolvedValue(toolReply({ translation: 'I go to the bank every day.', alternative: 'I go to the bank every day' }));
    const res = await as('u1')({ text: '我每天都去银行。' });
    expect(await res.json()).toMatchObject({ translation: 'I go to the bank every day.', alternative: null });
  });

  it('the prompt asks for what was heard, never a correction', () => {
    expect(YOU_SAID_EN_SYSTEM).toMatch(/Do not correct/);
    expect(YOU_SAID_EN_SYSTEM).toMatch(/genuinely/);
  });

  it('E2E_TEST_MODE: the stand-in first — no model, no key needed', async () => {
    const res = await as('u1', { E2E_TEST_MODE: 'true', ANTHROPIC_API_KEY: undefined })({ text: '这是我的身份。' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ...fakeYouSaidEnglish('这是我的身份。'), cached: false });
    expect(ai.create).not.toHaveBeenCalled();
    expect(fakeYouSaidEnglish('我想吃饭').translation).toContain('我想吃饭');
    // A tidied take (no final 。) is the same sentence.
    expect(fakeYouSaidEnglish('这是我的身份')).toEqual(fakeYouSaidEnglish('这是我的身份。'));
  });

  it('400 without Chinese text', async () => {
    expect((await as('u1')({})).status).toBe(400);
    expect((await as('u1')({ text: 'hello' })).status).toBe(400);
    expect((await as('u1')({ text: 42 })).status).toBe(400);
    expect(ai.create).not.toHaveBeenCalled();
  });

  it('503 retryable with a readable reason when Claude fails; nothing cached', async () => {
    ai.create.mockRejectedValue(new SyntaxError('Unexpected end of JSON input'));
    const res = await as('u1')({ text: '我今天下午要去银行取钱。' });
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string; retryable: boolean };
    expect(body.retryable).toBe(true);
    expect(body.error).not.toMatch(/JSON/);
    expect(db.rows("SELECT hash FROM lesson_answer_checks WHERE exercise_type = 'you_said_en'")).toHaveLength(0);
  });

  it('503 not retryable when no key is set', async () => {
    const res = await as('u1', { ANTHROPIC_API_KEY: undefined })({ text: '我今天下午要去银行取钱。' });
    expect(res.status).toBe(503);
    expect(((await res.json()) as { retryable: boolean }).retryable).toBe(false);
  });

  it('the per-user hourly cap counts model calls only (a cached sentence is free)', async () => {
    let n = 0;
    ai.create.mockImplementation(async () => toolReply({ translation: `Sentence ${++n}.`, alternative: '' }));
    const window = Math.floor(Date.now() / 3_600_000);
    db.raw.run('INSERT INTO rate_limit_counters (key, window_start, count) VALUES (?, ?, ?)', ['you_said_en:u1', window, YOU_SAID_EN_PER_HOUR - 1]);
    expect((await as('u1')({ text: '我想去看电影。' })).status).toBe(200);
    const capped = await as('u1')({ text: '我想去看书。' });
    expect(capped.status).toBe(429);
    expect(await capped.json()).toMatchObject({ code: 'rate_limited' });
    // Cached: still answered.
    expect((await as('u1')({ text: '我想去看电影。' })).status).toBe(200);
    // Someone else: their own count.
    expect((await as('u2')({ text: '我想去看书。' })).status).toBe(200);
  });

  it('is in the cost guard\'s ai group', () => {
    expect(costGroupFor('POST', '/api/you-said/english')).toBe('ai');
  });
});
