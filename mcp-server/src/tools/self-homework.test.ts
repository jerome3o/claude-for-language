import { describe, it, expect } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { addToMyHomework, registerSelfHomeworkTools, selfHomeworkSummary, type SelfHomeworkResponse } from './self-homework';
import type { ToolContext } from './context';
import { ApiError, type ApiClient } from '../api';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;

const ADDED: SelfHomeworkResponse = {
  assignments: [{ id: 'a1', kind: 'lesson', target_id: 'l-hotel', title: '订酒店 Booking a hotel', mode: 'one_off', due_date: '2026-11-30' }],
  skipped: [],
  errors: [],
  today: '2026-11-30',
};

function fakeContext(reply: () => unknown = () => ADDED) {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const api = {
    post: async (path: string, body: unknown) => {
      calls.push({ method: 'POST', path, body });
      return reply();
    },
    get: async (path: string) => {
      calls.push({ method: 'GET', path });
      return reply();
    },
    put: async (path: string, body: unknown) => {
      calls.push({ method: 'PUT', path, body });
      return reply();
    },
  };
  const tools = new Map<string, { description: string; handler: Handler }>();
  const server = { tool: (name: string, description: string, _s: unknown, handler: Handler) => { tools.set(name, { description, handler }); } };
  registerSelfHomeworkTools({ server, api: api as unknown as ApiClient, env: {}, userId: 'u1' } as unknown as ToolContext);
  return { tools, calls };
}

const text = (r: CallToolResult) => r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');

describe('add_to_my_homework', () => {
  it("posts the user's own items to /api/me/homework (one-off by default, the due date when given)", async () => {
    const { tools, calls } = fakeContext();
    const out = JSON.parse(text(await tools.get('add_to_my_homework')!.handler({ lesson_ids: ['l-hotel'], reader_ids: ['r1'], due_date: '2026-12-01' })));
    expect(calls).toEqual([{
      method: 'POST',
      path: '/api/me/homework',
      body: { items: [
        { kind: 'lesson', target_id: 'l-hotel', mode: 'one_off', due_date: '2026-12-01' },
        { kind: 'reader', target_id: 'r1', mode: 'one_off', due_date: '2026-12-01' },
      ] },
    }]);
    expect(out.sent).toBe(false);
    expect(out.added).toEqual([{ assignment_id: 'a1', kind: 'lesson', id: 'l-hotel', title: '订酒店 Booking a hotel', due_date: '2026-11-30', mode: 'one_off' }]);
    expect(out.message).toContain('Set by you');
  });

  it('no due date → none sent (the server uses today in the user’s time zone); decks and a mode pass through', async () => {
    const { tools, calls } = fakeContext();
    await tools.get('add_to_my_homework')!.handler({ deck_ids: ['d1'], mode: 'both' });
    expect(calls[0].body).toEqual({ items: [{ kind: 'deck', target_id: 'd1', mode: 'both' }] });
  });

  it('needs at least one id; an API refusal is an error result', async () => {
    const empty = fakeContext();
    expect((await empty.tools.get('add_to_my_homework')!.handler({})).isError).toBe(true);
    expect(empty.calls).toEqual([]);
    const refused = fakeContext(() => { throw new ApiError(404, 'Lesson not found in your account', {}); });
    const res = await refused.tools.get('add_to_my_homework')!.handler({ lesson_ids: ['someone-elses'] });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain('Lesson not found in your account');
  });

  it('says it is the user’s own account and not a send tool', () => {
    const { tools } = fakeContext();
    expect([...tools.keys()]).toEqual(['add_to_my_homework', 'get_my_homework_stack', 'set_my_homework_priorities']);
    const d = tools.get('add_to_my_homework')!.description;
    expect(d).toContain('sends nothing to anyone');
    expect(d).toContain('NOT a send tool');
  });
});

describe('addToMyHomework / selfHomeworkSummary (create_custom_lesson as_homework)', () => {
  it('one lesson, default mode', async () => {
    const calls: unknown[] = [];
    await addToMyHomework({ post: async (p: string, b: unknown) => { calls.push([p, b]); return ADDED; } } as unknown as ApiClient, [{ kind: 'lesson', target_id: 'l1' }]);
    expect(calls).toEqual([['/api/me/homework', { items: [{ kind: 'lesson', target_id: 'l1', mode: 'one_off' }] }]]);
  });
  it('summarises added / already / errors', () => {
    expect(selfHomeworkSummary(ADDED)).toBe('Added to the user\'s homework: "订酒店 Booking a hotel" (due 2026-11-30). It shows on their Home screen\'s homework card, marked "Set by you"; nothing was sent to anyone.');
    expect(selfHomeworkSummary({ assignments: [], skipped: [{ kind: 'lesson', target_id: 'l1', assignment_id: 'a', reason: 'x' }], errors: [] })).toBe('Already on their homework: 1 item.');
    expect(selfHomeworkSummary({ assignments: [], skipped: [], errors: [{ kind: 'reader', target_id: 'r9', error: 'Reader not found in your account' }] })).toBe('Not added: reader r9 — Reader not found in your account.');
  });
});

describe('what matters first', () => {
  const lesson = { id: 'a1', kind: 'lesson', target_id: 'l1', title: '点菜', status: 'active', created_at: '2026-12-09 18:00:00', due_date: '2027-01-05', exercise_priorities: { s1: 'high' } };

  it('lists the open homework lessons with their levels', async () => {
    const { tools, calls } = fakeContext(() => ({ assignments: [lesson, { ...lesson, id: 'a2', status: 'done' }, { ...lesson, id: 'a3', kind: 'deck' }, { ...lesson, id: 'a4', skipped_at: '2026-12-10' }] }));
    const out = JSON.parse(text(await tools.get('get_my_homework_stack')!.handler({})));
    expect(calls).toEqual([{ method: 'GET', path: '/api/me/homework' }]);
    expect(out).toEqual({ count: 1, lessons: [{ lesson_id: 'l1', title: '点菜', sent: '2026-12-09 18:00:00', due_date: '2027-01-05', priorities: { s1: 'high' } }] });
  });

  it('sets the levels, and says which lessons are not open homework', async () => {
    const { tools, calls } = fakeContext(() => ({ assignments: [lesson], not_found: ['gone'] }));
    const lessons = [{ lesson_id: 'l1', priorities: { all: 'later' } }, { lesson_id: 'gone', priorities: null }];
    const out = JSON.parse(text(await tools.get('set_my_homework_priorities')!.handler({ lessons })));
    expect(calls).toEqual([{ method: 'PUT', path: '/api/me/homework/priorities', body: { lessons } }]);
    expect(out).toEqual({ updated: 1, lessons: ['点菜'], not_open_homework: ['gone'] });
  });
});
