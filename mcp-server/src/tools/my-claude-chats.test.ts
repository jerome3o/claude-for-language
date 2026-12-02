import { describe, it, expect } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { chatKindLabel, compactMyThread, registerMyClaudeChatTools } from './my-claude-chats';
import type { ToolContext } from './context';
import type { ApiClient } from '../api';
import { ApiError } from '../api';
import type { MyClaudeThread } from '../../../shared/claude/api';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;

function thread(id: string, partial: Partial<MyClaudeThread> = {}): MyClaudeThread {
  return {
    id,
    title: '银行',
    context_kind: 'card',
    context: { kind: 'card', note_id: 'n1', label: '银行', sublabel: 'HSK 2' },
    badge: { icon: '📇', text: 'Asked on card · 银行' },
    preview: '这里读 háng。'.repeat(30),
    last_message_at: '2026-11-04T10:00:00.000Z',
    created_at: '2026-11-04T09:58:00.000Z',
    message_count: 2,
    shared: false,
    source: 'note_questions',
    first_intent: 'ask',
    archived: false,
    tutor_visible: null,
    tutor_can_read: true,
    ...partial,
  };
}

function fakeContext(routes: Record<string, unknown | (() => unknown)>) {
  const calls: Array<{ method: string; path: string; query?: Record<string, unknown> }> = [];
  const api = {
    get: async (path: string, query?: Record<string, unknown>) => {
      calls.push({ method: 'GET', path, query });
      const r = routes[`GET ${path}`];
      if (r === undefined) throw new ApiError(404, 'Not found', null);
      return typeof r === 'function' ? (r as () => unknown)() : r;
    },
    post: async (path: string) => {
      calls.push({ method: 'POST', path });
      throw new Error('no writes expected');
    },
  };
  const tools = new Map<string, Handler>();
  const server = { tool: (name: string, _d: string, _s: unknown, handler: Handler) => { tools.set(name, handler); } };
  registerMyClaudeChatTools({ server, api: api as unknown as ApiClient, env: {}, userId: 'u1' } as unknown as ToolContext);
  return { tools, calls };
}

const text = (r: CallToolResult) => r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
const parse = (r: CallToolResult) => JSON.parse(text(r));

describe('my Claude chat tools', () => {
  it('registers exactly the two read-only tools', () => {
    const { tools } = fakeContext({});
    expect([...tools.keys()].sort()).toEqual(['get_my_claude_thread', 'list_my_claude_chats']);
  });

  it('list_my_claude_chats reads GET /api/me/claude-threads with paging + filters and shapes each chat', async () => {
    const { tools, calls } = fakeContext({
      'GET /api/me/claude-threads': {
        threads: [
          thread('th-check', { context_kind: 'general', context: { kind: 'general' }, badge: null, first_intent: 'check', title: '我昨天去了商店', source: 'coach', tutor_can_read: false, archived: true }),
          thread('pc-c1', { context_kind: 'practice', context: { kind: 'practice', scenario: '在饭店点菜', ai_role: '服务员' }, badge: { icon: '🎭', text: 'Practice · 在饭店点菜' }, first_intent: null, source: 'practice', tutor_can_read: false }),
          thread('nq-q1'),
        ],
        tutor_visibility: 'card_only',
        total: 7,
        next_cursor: '2026-11-04T10:00:00.000Z',
      },
    });
    const out = parse(await tools.get('list_my_claude_chats')!({ limit: 3, before: '2026-11-05T00:00:00.000Z', kind: 'card', archived: 'exclude', preview_chars: 40 }));
    expect(calls).toEqual([{ method: 'GET', path: '/api/me/claude-threads', query: { limit: '3', before: '2026-11-05T00:00:00.000Z', kind: 'card', archived: '0' } }]);
    expect(out).toMatchObject({ total: 7, tutor_visibility: 'card_only', next_cursor: '2026-11-04T10:00:00.000Z' });
    expect(typeof out.tutor_visibility_note).toBe('string');
    expect(out.chats.map((c: Record<string, unknown>) => [c.thread_id, c.kind, c.started_with, c.tutor_can_read])).toEqual([
      ['th-check', 'Coach: check my sentence', 'check', false],
      ['pc-c1', 'Practice role-play', undefined, false],
      ['nq-q1', 'Ask Claude about a card', 'ask', true],
    ]);
    expect(out.chats[0].archived).toBe(true);
    expect(out.chats[1].about).toEqual({ scenario: '在饭店点菜', claude_plays: '服务员' });
    expect(out.chats[2]).toMatchObject({ about: { note_id: 'n1', hanzi: '银行', deck: 'HSK 2' }, badge: '📇 Asked on card · 银行', message_count: 2, source: 'note_questions' });
    expect(out.chats[2].preview.length).toBeLessThanOrEqual(41);
    expect(out.chats[2].archived).toBeUndefined();
  });

  it('list_my_claude_chats defaults: 20, archived included, no filters', async () => {
    const { tools, calls } = fakeContext({ 'GET /api/me/claude-threads': { threads: [], tutor_visibility: 'all', total: 0, next_cursor: null } });
    const out = parse(await tools.get('list_my_claude_chats')!({}));
    expect(calls[0].query).toEqual({ limit: '20' });
    expect(out.chats).toEqual([]);
  });

  it('get_my_claude_thread reads one chat whole: me / claude, analysis kind, translation, trimmed', async () => {
    const { tools, calls } = fakeContext({
      'GET /api/me/claude-threads/th-check': {
        thread: thread('th-check', { context_kind: 'general', context: { kind: 'general' }, first_intent: 'check' }),
        messages: [
          { id: 'm1', role: 'user', content_type: 'text', content: '我昨天去商店了。', answer_lang: null, translation: null, tool_results: null, created_at: 't1' },
          { id: 'm2', role: 'assistant', content_type: 'analysis', content: '{"kind":"check"}', answer_lang: null, translation: null, tool_results: null, created_at: 't2' },
          { id: 'm3', role: 'assistant', content_type: 'text', content: '好'.repeat(300), answer_lang: 'zh', translation: 'Good.', tool_results: null, created_at: 't3' },
        ],
      },
    });
    const out = parse(await tools.get('get_my_claude_thread')!({ thread_id: 'th-check', max_chars: 100 }));
    expect(calls).toEqual([{ method: 'GET', path: '/api/me/claude-threads/th-check', query: undefined }]);
    expect(out).toMatchObject({ thread_id: 'th-check', kind: 'Coach: check my sentence' });
    expect(out.messages.slice(0, 2)).toEqual([
      { from: 'me', at: 't1', text: '我昨天去商店了。' },
      { from: 'claude', at: 't2', kind: 'analysis', text: '{"kind":"check"}' },
    ]);
    expect(out.messages[2].text.length).toBeLessThanOrEqual(101);
    expect(out.messages[2].translation).toBe('Good.');
  });

  it('get_my_claude_thread: a chat that is not mine is an error', async () => {
    const { tools } = fakeContext({});
    expect((await tools.get('get_my_claude_thread')!({ thread_id: 'nope' })).isError).toBe(true);
  });

  it('labels every kind', () => {
    expect(chatKindLabel({ context_kind: 'general', first_intent: null })).toBe('Chat with Claude');
    expect(chatKindLabel({ context_kind: 'general', first_intent: 'explain' })).toBe('Coach: explain a sentence');
    expect(chatKindLabel({ context_kind: 'general', first_intent: 'translate' })).toBe('Coach: translate');
    expect(chatKindLabel({ context_kind: 'chat_message', first_intent: 'ask' })).toBe('Discuss a chat message');
    expect(chatKindLabel({ context_kind: 'reader', first_intent: 'ask' })).toBe('Ask about a reader page');
    expect(chatKindLabel({ context_kind: 'exercise', first_intent: 'ask' })).toBe('Ask about a lesson exercise');
    expect(compactMyThread(thread('x', { preview: null }), 10).preview).toBeNull();
  });
});
