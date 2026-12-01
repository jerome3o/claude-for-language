import { describe, it, expect } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { registerExplanationTools, shapeJob, type RewriteJob } from './explanations';
import { withExplanationAlias } from './notes';
import { normalizeNotes } from './content/specs';
import type { ToolContext } from './context';
import type { ApiClient } from '../api';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;

const job = (over: Partial<RewriteJob> = {}): RewriteJob => ({ id: 'j1', status: 'queued', total: 30, done: 0, changed: 0, skipped: 0, cost_usd: 0, error: null, ...over });

function fakeContext(jobs: RewriteJob[] = []) {
  const calls: Array<{ method: string; path: string; body?: any }> = [];
  const api = {
    post: async (path: string, body: any) => {
      calls.push({ method: 'POST', path, body });
      if (body.dry_run) {
        return { dry_run: true, matched: 42, selected: 30, estimate_usd: 0.06, sample: [{ note_id: 'n1', hanzi: '书', before: 'Fun fact: a book!', after: 'A book.' }] };
      }
      return { job: job(), matched: 42, existing: false };
    },
    get: async (path: string) => {
      calls.push({ method: 'GET', path });
      return { job: jobs.shift() ?? job({ status: 'done', done: 30, changed: 28, skipped: 2, cost_usd: 0.05 }) };
    },
  };
  const tools = new Map<string, Handler>();
  const server = { tool: (name: string, _d: string, _s: unknown, handler: Handler) => { tools.set(name, handler); } };
  let t = 0;
  registerExplanationTools({ server, api: api as unknown as ApiClient, env: {}, userId: 'u1' } as unknown as ToolContext, {
    sleep: async (ms) => { t += ms; },
    now: () => t,
    waitMs: 10_000,
    pollMs: 3_000,
  });
  return { tools, calls };
}

const json = (out: CallToolResult) => JSON.parse(out.content[0].type === 'text' ? out.content[0].text : '');

describe('rewrite_card_explanations', () => {
  it('is a dry run by default: counts, estimate, samples; nothing applied', async () => {
    const { tools, calls } = fakeContext();
    const data = json(await tools.get('rewrite_card_explanations')!({}));
    expect(calls).toEqual([{ method: 'POST', path: '/api/me/notes/rewrite-explanations', body: { dry_run: true } }]);
    expect(data).toMatchObject({ dry_run: true, matched: 42, would_rewrite: 30, estimate_usd: 0.06 });
    expect(data.sample[0]).toMatchObject({ hanzi: '书', after: 'A book.' });
    expect(data.next).toMatch(/only when they say to apply/);
  });

  it('dry_run: false starts the job and waits for it', async () => {
    const { tools, calls } = fakeContext([job({ status: 'running', done: 15 })]);
    const data = json(await tools.get('rewrite_card_explanations')!({ dry_run: false, deck_id: 'd1', limit: 50, note_ids: ['n1'] }));
    expect(calls[0]).toEqual({ method: 'POST', path: '/api/me/notes/rewrite-explanations', body: { dry_run: false, deck_id: 'd1', limit: 50, note_ids: ['n1'] } });
    expect(calls.slice(1).every((c) => c.method === 'GET' && c.path === '/api/me/notes/rewrite-explanations/j1')).toBe(true);
    expect(data).toMatchObject({ job_id: 'j1', status: 'done', progress: '30/30', changed: 28, skipped: 2, matched: 42 });
    expect(data.next).toBeUndefined();
  });

  it('gives up waiting after the deadline and says how to check later', async () => {
    const running = Array.from({ length: 10 }, () => job({ status: 'running', done: 15 }));
    const { tools } = fakeContext(running);
    const data = json(await tools.get('rewrite_card_explanations')!({ dry_run: false }));
    expect(data).toMatchObject({ status: 'running', progress: '15/30' });
    expect(data.next).toMatch(/job_id/);
  });

  it('job_id reports a run', async () => {
    const { tools, calls } = fakeContext([job({ status: 'failed', error: 'boom', done: 15 })]);
    const data = json(await tools.get('rewrite_card_explanations')!({ job_id: 'j1' }));
    expect(calls).toEqual([{ method: 'GET', path: '/api/me/notes/rewrite-explanations/j1' }]);
    expect(data).toMatchObject({ status: 'failed', error: 'boom' });
  });

  it('shapeJob', () => {
    expect(shapeJob(job({ status: 'done', done: 3, total: 3, changed: 3 }))).toEqual({ job_id: 'j1', status: 'done', progress: '3/3', changed: 3, skipped: 0, cost_usd: 0 });
  });
});

describe('the explanation alias of fun_facts', () => {
  it('folds explanation into fun_facts; fun_facts wins', () => {
    expect(withExplanationAlias({ hanzi: '书', explanation: 'A book.' })).toEqual({ hanzi: '书', fun_facts: 'A book.' });
    expect(withExplanationAlias({ hanzi: '书', fun_facts: 'x', explanation: 'y' })).toEqual({ hanzi: '书', fun_facts: 'x' });
    expect(withExplanationAlias({ hanzi: '书', explanation: undefined })).toEqual({ hanzi: '书' });
  });

  it('normalizeNotes takes it too', () => {
    expect(normalizeNotes([{ hanzi: '书', pinyin: 'shū', english: 'book', explanation: '书 (shū) book.' }]).notes).toEqual([{ hanzi: '书', pinyin: 'shū', english: 'book', fun_facts: '书 (shū) book.' }]);
  });
});
