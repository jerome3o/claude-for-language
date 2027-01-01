import { expect, it } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { registerDailyPlanTools } from './daily-plan';
import type { ToolContext } from './context';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;

it("reads and changes one's own plan or a student's", async () => {
  const tools = new Map<string, Handler>();
  const calls: unknown[] = [];
  const daily_plan = { steps: [{ id: 'homework', goal: 10 }, { id: 'reader' }], set_by: null };
  const api = {
    get: async (p: string) => { calls.push(p); return { daily_plan }; },
    put: async (p: string, body: unknown) => { calls.push([p, body]); return { daily_plan }; },
  };
  registerDailyPlanTools({ server: { tool: (n: string, _d: string, _s: unknown, h: Handler) => tools.set(n, h) }, api } as unknown as ToolContext);
  const call = async (name: string, args: Record<string, unknown>) => JSON.parse(((await tools.get(name)!(args)).content[0] as { text: string }).text);
  const mine = await call('get_daily_plan', {});
  expect(mine.plan).toEqual(['Flashcards (always first)', 'Homework exercises (10)', 'Graded reader']);
  expect(mine.available.map((a: { id: string }) => a.id)).toContain('tone_ear');
  await call('set_daily_plan', { relationship_id: 'rel 1', steps: [{ id: 'reader' }] });
  await call('set_daily_plan', { steps: null });
  expect(calls).toEqual(['/api/profile/daily-plan', ['/api/relationships/rel%201/daily-plan', { steps: [{ id: 'reader' }] }], ['/api/profile/daily-plan', { steps: null }]]);
});
