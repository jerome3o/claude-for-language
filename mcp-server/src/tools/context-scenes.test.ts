import { describe, expect, it } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { registerContextSceneTools } from './context-scenes';
import type { ToolContext } from './context';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;
const scene = (word: string) => ({
  id: `n-${word}~2`, note_id: `n-${word}`, word, image_key: null, situation: 'A kitchen', speakers: [{ name: 'Mum', voice: 'female' }, { name: 'Son', voice: 'male' }],
  lines: [{ speaker: 1, hanzi: `${word}呢？`, pinyin: 'ne?', english: 'Where is it?' }],
});

function setUp() {
  const tools = new Map<string, Handler>();
  const calls: unknown[] = [];
  const api = {
    get: async (path: string) => {
      calls.push(path);
      return path.endsWith('/status') ? { ends_at: 'x', counts: { ready: 2 }, pictures: {}, failed: [] } : { active: true, version: 'v', scenes: [scene('锁'), scene('饮料')] };
    },
    post: async (path: string, body: unknown) => {
      calls.push([path, body]);
      return { upcoming: 1, queued: 1 };
    },
  };
  registerContextSceneTools({ server: { tool: (n: string, _d: string, _s: unknown, h: Handler) => tools.set(n, h) }, api } as unknown as ToolContext);
  const call = async (name: string, args: Record<string, unknown> = {}) => JSON.parse(((await tools.get(name)!(args)).content[0] as { text: string }).text);
  return { call, calls };
}

describe('context scene tools', () => {
  it('lists the conversations, one word or a page of them', async () => {
    const { call } = setUp();
    const all = await call('get_my_context_scenes', { limit: 1, offset: 1 });
    expect(all).toMatchObject({ active: true, counts: { ready: 2 }, total: 2 });
    expect(all.scenes).toEqual([{ id: 'n-饮料~2', note_id: 'n-饮料', word: '饮料', situation: 'A kitchen', lines: ['Son: 饮料呢？ (ne?) Where is it?'], picture: null }]);
    expect((await call('get_my_context_scenes', { word: '锁' })).scenes).toHaveLength(1);
  });

  it('prepares the next days, or writes named cards again', async () => {
    const { call, calls } = setUp();
    await call('prepare_context_scenes');
    await call('prepare_context_scenes', { note_ids: ['a'], wish: 'too stiff' });
    expect(calls).toEqual([['/api/me/context-scenes/prepare', {}], ['/api/me/context-scenes/prepare', { note_ids: ['a'], wish: 'too stiff' }]]);
  });
});
