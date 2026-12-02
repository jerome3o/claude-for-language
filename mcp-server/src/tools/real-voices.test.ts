import { describe, it, expect } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { registerRealVoicesTools } from './real-voices';
import type { ToolContext } from './context';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;

function fakeContext() {
  const tools = new Map<string, Handler>();
  const calls: Array<{ method: string; path: string; query?: unknown; body?: unknown }> = [];
  const api = {
    get: async (path: string, query?: Record<string, unknown>) => {
      calls.push({ method: 'GET', path, query });
      return {
        q: '银行', total: 1, sources: 1, available_sources: 2, enabled: true, ms: 7,
        matches: [{
          kind: 'podcast', source_id: 'pe_1', title: 'Episode 3', label: 'Made-up Show', playable: 'clip',
          segment: { i: 3, start_ms: 15000, end_ms: 19000, text: '我们今天去银行取钱吧。', english: 'To the bank.', speaker: '1' },
          word_start_ms: 16250, word_end_ms: 16730, approx: false, exact: true,
        }],
      };
    },
    post: async (path: string, body?: unknown) => {
      calls.push({ method: 'POST', path, body });
      return { dry_run: true, plan: { podcasts: 3, videos: 1 }, queued: 0 };
    },
  };
  const server = { tool: (name: string, _d: string, _s: unknown, handler: Handler) => { tools.set(name, handler); } };
  const ctx = { server, api, env: {}, userId: 'u1', userName: 'J', userEmail: null } as unknown as ToolContext;
  return { ctx, tools, calls };
}

const text = (r: CallToolResult) => r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');

describe('real voices tools', () => {
  it('searches as the signed-in user and shapes the matches', async () => {
    const { ctx, tools, calls } = fakeContext();
    registerRealVoicesTools(ctx);
    expect([...tools.keys()].sort()).toEqual(['real_voices_backfill', 'real_voices_search']);
    const out = JSON.parse(text(await tools.get('real_voices_search')!({ q: '银行' })));
    expect(calls[0]).toMatchObject({ method: 'GET', path: '/api/real-voices', query: { q: '银行' } });
    expect(out.server_ms).toBe(7);
    expect(out.matches[0]).toMatchObject({ source: 'podcast: Made-up Show · Episode 3', at: '15.0 s', whole_word: true, sentence: '我们今天去银行取钱吧。' });
  });

  it('backfill is a dry run unless told otherwise', async () => {
    const { ctx, tools, calls } = fakeContext();
    registerRealVoicesTools(ctx);
    await tools.get('real_voices_backfill')!({});
    await tools.get('real_voices_backfill')!({ dry_run: false, inline: true });
    expect(calls.map((c) => c.body)).toEqual([{ dry_run: true }, { dry_run: false, inline: true }]);
  });
});
