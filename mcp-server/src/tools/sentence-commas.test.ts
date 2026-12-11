import { describe, it, expect } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { registerSentenceCommaTools } from './sentence-commas';
import type { ToolContext } from './context';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;

/** A fake API: the run is queued at start and done after `pollsUntilDone` status reads. */
function fakeContext(pollsUntilDone = 1, existing = false) {
  const tools = new Map<string, Handler>();
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  let reads = 0;
  const api = {
    get: async (path: string) => {
      calls.push({ method: 'GET', path });
      if (path.endsWith('/runs')) return { runs: [] };
      reads++;
      return { run: { id: 'r1', status: reads >= pollsUntilDone ? 'done' : 'running', summary: 'Dry run done' } };
    },
    post: async (path: string, body?: unknown) => {
      calls.push({ method: 'POST', path, body });
      return { run: { id: 'r1', status: 'queued' }, existing };
    },
  };
  const server = { tool: (name: string, _d: string, _s: unknown, handler: Handler) => { tools.set(name, handler); } };
  const ctx = { server, api, env: {}, userId: 'admin', userName: 'A', userEmail: null } as unknown as ToolContext;
  return { ctx, tools, calls };
}

const json = (r: CallToolResult) => JSON.parse(r.content.map((c) => (c.type === 'text' ? c.text : '')).join(''));
const noSleep = { sleep: async () => {}, waitMs: 12, pollMs: 4 };

describe('sentence comma tools', () => {
  it('registers both tools', () => {
    const { ctx, tools } = fakeContext();
    registerSentenceCommaTools(ctx, noSleep);
    expect([...tools.keys()].sort()).toEqual(['repair_sentence_commas', 'repair_sentence_commas_status']);
  });

  it('is a dry run unless told otherwise, and waits for the run', async () => {
    const { ctx, tools, calls } = fakeContext(2);
    registerSentenceCommaTools(ctx, noSleep);
    const out = json(await tools.get('repair_sentence_commas')!({ scope: 'learner@example.test' }));
    expect(calls[0]).toEqual({ method: 'POST', path: '/api/admin/sentence-commas/runs', body: { scope: 'learner@example.test', dry_run: true } });
    expect(out.run.status).toBe('done');
    expect(out.still_running).toBeUndefined();

    await tools.get('repair_sentence_commas')!({ scope: 'all', dry_run: false, limit: 500 });
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([
      { scope: 'learner@example.test', dry_run: true },
      { scope: 'all', dry_run: false, limit: 500 },
    ]);
  });

  it('says how to follow a run that is still going, or one that was already running', async () => {
    const { ctx, tools } = fakeContext(99, true);
    registerSentenceCommaTools(ctx, noSleep);
    const out = json(await tools.get('repair_sentence_commas')!({ scope: 'all' }));
    expect(out.note).toMatch(/still going/);
    expect(out.still_running).toMatch(/repair_sentence_commas_status/);
  });

  it('status reads one run or the recent ones', async () => {
    const { ctx, tools, calls } = fakeContext();
    registerSentenceCommaTools(ctx, noSleep);
    await tools.get('repair_sentence_commas_status')!({ run_id: 'r1' });
    await tools.get('repair_sentence_commas_status')!({});
    expect(calls.map((c) => c.path)).toEqual(['/api/admin/sentence-commas/runs/r1', '/api/admin/sentence-commas/runs']);
  });
});
