/**
 * ⚡ Quick check's on-demand help (services/coach-quick-help.ts, POST /api/coach/quick-help): input picking, the tool
 * answer's shape rules (three levels, never the answer in the explanation), the cache, the E2E stand-in, the route.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { fakeQuickHelp, normalizeQuickHelp, pickQuickHelpInput, quickHelp, quickHelpCacheText, quickHelpUserTurn } from '../coach-quick-help';
import { costGroupFor } from '../../middleware/cost-guard';
import coachRoutes from '../../routes/coach';
import type { Env } from '../../types';

const INPUT = { text: '我吃了饭先', pills: ['Word order?'] };

function fakeClient(answers: unknown[]) {
  let i = 0;
  const calls: unknown[] = [];
  return {
    calls,
    client: {
      messages: {
        create: async (params: unknown) => {
          calls.push(params);
          const input = answers[Math.min(i++, answers.length - 1)];
          return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'quick_help', input }], usage: { input_tokens: 10, output_tokens: 10 } };
        },
      },
    } as never,
  };
}

const GOOD = {
  ok: false,
  explanation: '先 is an adverb; it goes before the verb.',
  hint_where: 'Look at where 先 is.',
  hint_what: 'Adverbs go before the verb.',
  hint_fragment: '…先吃…',
  corrected: '我先吃了饭',
};

describe('pickQuickHelpInput', () => {
  it('needs Chinese; trims the meaning and pills', () => {
    expect(pickQuickHelpInput({})).toEqual({ problems: ['text is required'] });
    expect(pickQuickHelpInput({ text: 'hello' })).toEqual({ problems: ['text has no Chinese'] });
    expect(pickQuickHelpInput({ text: ' 我吃了饭先 ', meaning: ' I eat first ', pills: ['Word order?', 3, ''], input: 'spoken' }))
      .toEqual({ input: { text: '我吃了饭先', meaning: 'I eat first', pills: ['Word order?'], input: 'spoken' } });
  });
});

describe('normalizeQuickHelp', () => {
  it('three levels and an explanation; the explanation never gives the answer away', () => {
    expect(normalizeQuickHelp(GOOD, INPUT)).toMatchObject({ ok: false, hints: ['Look at where 先 is.', 'Adverbs go before the verb.', '…先吃…'], corrected: '我先吃了饭' });
    expect(() => normalizeQuickHelp({ ...GOOD, hint_what: '' }, INPUT)).toThrow(/every hint/);
    expect(() => normalizeQuickHelp({ ...GOOD, explanation: 'Say 我先吃了饭.' }, INPUT)).toThrow(/gives away/);
    expect(() => normalizeQuickHelp({ ...GOOD, explanation: '' }, INPUT)).toThrow(/explanation/);
    expect(normalizeQuickHelp({ ok: true, explanation: 'Fine.', hint_where: '', hint_what: '', hint_fragment: '', corrected: '' }, INPUT))
      .toMatchObject({ ok: true, corrected: '我吃了饭先' });
  });
  it('the translation and the literal reading: both lines or neither, never on ok, never the answer', () => {
    const lit = { literal_reading: 'I ate the meal, then first.', literal_why: '先 at the end reads like an afterthought.' };
    expect(normalizeQuickHelp({ ...GOOD, translation: ' I ate first. ', ...lit }, INPUT)).toMatchObject({ translation: 'I ate first.', ...lit });
    expect(normalizeQuickHelp({ ...GOOD, ...lit, literal_why: '' }, INPUT)).toMatchObject({ literal_reading: null, literal_why: null });
    expect(normalizeQuickHelp({ ...GOOD, literal_reading: '', literal_why: 'x' }, INPUT)).toMatchObject({ literal_reading: null, literal_why: null });
    expect(normalizeQuickHelp({ ...GOOD, ...lit, ok: true }, INPUT)).toMatchObject({ ok: true, literal_reading: null, literal_why: null });
    expect(normalizeQuickHelp({ ...GOOD, ...lit, literal_why: 'It should be 我先吃了饭.' }, INPUT)).toMatchObject({ literal_reading: null, literal_why: null });
    // Older answers without the fields still normalise (translation empty).
    expect(normalizeQuickHelp(GOOD, INPUT)).toMatchObject({ translation: '', literal_reading: null, literal_why: null });
  });
  it('the user turn carries the meaning and the pills', () => {
    expect(quickHelpUserTurn({ ...INPUT, meaning: 'I eat first' })).toBe("What the learner meant (English): I eat first\nThe learner's sentence: 我吃了饭先\nThe instant check's pills: Word order?");
    expect(quickHelpCacheText({ text: '我吃了饭先。', pills: ['b', 'a'] })).toBe(quickHelpCacheText({ text: '我吃了饭先', pills: ['a', 'b'] }));
  });
});

describe('quickHelp', () => {
  let db: SqliteD1;
  beforeEach(async () => { db = await createSqliteD1(); });

  it('one Haiku call (thinking off, forced tool), then cached for everyone', async () => {
    const f = fakeClient([GOOD]);
    const first = await quickHelp(db as never, INPUT, { apiKey: 'k', client: f.client });
    expect(first.cached).toBe(false);
    expect(first.help.hints[2]).toBe('…先吃…');
    expect(first.help.corrected_pinyin).toMatch(/xiān/);
    const again = await quickHelp(db as never, { ...INPUT, text: '我吃了饭先。' }, { apiKey: 'k', client: f.client });
    expect(again.cached).toBe(true);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toMatchObject({ tool_choice: { type: 'tool', name: 'quick_help' } });
  });

  it('a bad shape is repaired with the reason', async () => {
    const f = fakeClient([{ ...GOOD, explanation: 'Say 我先吃了饭.' }, GOOD]);
    const out = await quickHelp(db as never, INPUT, { apiKey: 'k', client: f.client });
    expect(out.help.explanation).toBe(GOOD.explanation);
    expect(f.calls).toHaveLength(2);
  });

  it('E2E stand-in', async () => {
    expect(fakeQuickHelp(INPUT).hints[0]).toBe('Look at where 先 is.');
    expect(fakeQuickHelp(INPUT).literal_reading).toBeNull(); // a word-order slip that keeps the meaning
    expect(fakeQuickHelp({ text: '你好' }).ok).toBe(true);
    expect(fakeQuickHelp({ text: '我先吃了饭。' }).translation).toBe('I ate first.');
    const seen = fakeQuickHelp({ text: '我最近看到了很多YouTube视频', pills: ['Unnatural phrasing?'] });
    expect(seen.literal_reading).toMatch(/caught sight of/);
    expect(seen.literal_why).toMatch(/看到/);
    expect(normalizeQuickHelp({ ...seen, hint_where: seen.hints[0], hint_what: seen.hints[1], hint_fragment: seen.hints[2] }, { text: '我最近看到了很多YouTube视频' }).literal_reading).toBe(seen.literal_reading);
    expect((await quickHelp(null, INPUT, { apiKey: 'x', fake: true })).help.corrected).toBe('我先吃了饭。');
  });
});

describe('POST /api/coach/quick-help', () => {
  function app(env: Partial<Env>) {
    const a = new Hono<{ Bindings: Env }>();
    a.route('/api', coachRoutes);
    return (body: unknown) => a.request('/api/coach/quick-help', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }, env as Env);
  }
  it('200 in E2E mode; 400 problems; 503 without a key; ai cost group', async () => {
    const e2e = app({ E2E_TEST_MODE: 'true' });
    const ok = await e2e(INPUT);
    expect(ok.status).toBe(200);
    expect((await ok.json() as { help: { hints: string[] } }).help.hints).toHaveLength(3);
    expect((await e2e({ text: 'hi' })).status).toBe(400);
    expect((await app({})(INPUT)).status).toBe(503);
    expect(costGroupFor('POST', '/api/coach/quick-help')).toBe('ai');
  });
});
