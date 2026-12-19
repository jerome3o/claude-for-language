/**
 * 🗺️ China map Round 3 (routes/geography.ts + services/geography-facts.ts; docs/GEOGRAPHY.md "Round 3"): the fact check
 * takes its E2E stand-in first, refuses bad requests, is in the cost guard's `ai` group, and its model call is one forced
 * tool with the place's facts in the prompt, validated (a bad answer is asked again); learn / recall results are stored
 * apart from the map rounds and a later version of a session replaces the earlier.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import geography from '../geography';
import { checkGeoFacts, geoFactPrompt } from '../../services/geography-facts';
import { costGroupFor } from '../../middleware/cost-guard';
import type { Env } from '../../types';
import type { GeoFactsResult } from '../../../../shared/geography';

const ME = 'user-1';
const T0 = Date.UTC(2026, 11, 1, 8, 0, 0);

function client(env: Env) {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', async (c, next) => {
    c.set('user', { id: ME } as never);
    await next();
  });
  app.route('/api', geography);
  return async (method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api${path}`, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, env);
    return { status: res.status, json: (await res.json()) as any };
  };
}

/** A fake Anthropic client answering with the given tool inputs in turn (and recording the requests). */
function fakeClient(answers: unknown[]) {
  const requests: any[] = [];
  return {
    requests,
    messages: {
      create: async (req: any) => {
        requests.push(req);
        const input = answers[Math.min(requests.length - 1, answers.length - 1)];
        return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `t${requests.length}`, name: 'record_fact_check', input }], usage: { input_tokens: 1, output_tokens: 1 } };
      },
    },
  };
}

describe('geography fact check', () => {
  let db: SqliteD1;
  let api: ReturnType<typeof client>;

  beforeEach(async () => {
    db = await createSqliteD1();
    db.raw.run('INSERT INTO users (id, email, name) VALUES (?, ?, ?)', [ME, 'me@x.test', 'Learner']);
    api = client({ DB: db, E2E_TEST_MODE: 'true' } as unknown as Env);
  });

  it('E2E: the stand-in answers at once with claims and a summary', async () => {
    const r = await api('POST', '/geography/fact-check', { region: 'sichuan', text: '四川的省会是成都。四川不是在海边。' });
    expect(r.status).toBe(200);
    expect(r.json.claims.map((c: any) => c.verdict)).toEqual(['accurate', 'inaccurate']);
    expect(r.json.summary).toEqual({ claims: 2, accurate: 1, inaccurate: 1, unsure: 0, facts: ['sichuan.capital'] });
  });

  it('refuses bad requests; is a costly (ai) path; without a key and not E2E it says so', async () => {
    expect((await api('POST', '/geography/fact-check', { region: 'sichuan', text: '  ' })).status).toBe(400);
    expect((await api('POST', '/geography/fact-check', { region: 'taiwan', text: '台北' })).status).toBe(400);
    expect((await api('POST', '/geography/fact-check', { region: 'mars', text: 'x' })).status).toBe(400);
    expect(costGroupFor('POST', '/api/geography/fact-check')).toBe('ai');
    const live = client({ DB: db } as unknown as Env);
    const r = await live('POST', '/geography/fact-check', { region: 'sichuan', text: '成都' });
    expect(r.status).toBe(503);
    expect(r.json.retryable).toBe(false);
  });

  it('the model call: one forced tool, the facts in the prompt, a bad answer asked again', async () => {
    const fake = fakeClient([
      { claims: [{ claim: 'x', quote: 'x', verdict: 'maybe', correction: '', fact_id: '' }] },
      { claims: [{ claim: 'The capital is Chengdu.', quote: '省会是成都', verdict: 'accurate', correction: '', fact_id: 'sichuan.capital' }] },
    ]);
    const out = await checkGeoFacts({ ANTHROPIC_API_KEY: 'k' } as Env, 'sichuan', '省会是成都', { client: fake as never, sleep: async () => {} });
    expect(out.claims).toEqual([{ claim: 'The capital is Chengdu.', quote: '省会是成都', verdict: 'accurate', correction: null, fact_id: 'sichuan.capital' }]);
    expect(fake.requests).toHaveLength(2);
    expect(fake.requests[0].tool_choice).toEqual({ type: 'tool', name: 'record_fact_check' });
    expect(fake.requests[0].thinking).toEqual({ type: 'disabled' });
    expect(geoFactPrompt('sichuan', '省会是成都')).toContain('sichuan.capital: 四川的省会是成都。');
  });

  it('learn / recall results come back apart from the map rounds; a later version replaces the earlier', async () => {
    const learn: GeoFactsResult = {
      id: 'learn-0001x', kind: 'facts_learn', scope: 'sichuan', study_day: '2026-12-01', started_at: T0, finished_at: T0 + 1000,
      facts: ['sichuan.capital'], claims: 0, accurate: 0, inaccurate: 0, via: 'solo', client: 'web',
    };
    const recall: GeoFactsResult = { ...learn, id: 'recall-0001x', kind: 'facts_recall', facts: ['sichuan.food'], claims: 4, accurate: 3, inaccurate: 1 };
    let r = await api('POST', '/me/geography/results', { results: [learn, recall] });
    expect(r.json).toEqual({ accepted: ['learn-0001x', 'recall-0001x'], stored: 2, rejected: [] });
    const more = { ...learn, facts: ['sichuan.capital', 'sichuan.food'], finished_at: T0 + 9000 };
    r = await api('POST', '/me/geography/results', { results: [more] });
    expect(r.json.stored).toBe(1);
    // An older copy never overwrites a newer one.
    r = await api('POST', '/me/geography/results', { results: [learn] });
    expect(r.json.stored).toBe(0);
    const list = await api('GET', '/me/geography/results');
    expect(list.json.results).toEqual([]);
    expect(list.json.facts).toEqual([more, recall]);
  });
});
