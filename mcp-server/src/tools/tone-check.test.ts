import { describe, it, expect } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { registerToneCheckTools } from './tone-check';
import type { ToolContext } from './context';
import { ApiError } from '../api';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;
interface Call { method: string; path: string; body?: unknown }

function fakeContext(routes: Record<string, (body?: unknown) => unknown>) {
  const tools = new Map<string, Handler>();
  const calls: Call[] = [];
  const respond = (method: string, path: string, body?: unknown) => {
    calls.push({ method, path, body });
    const route = routes[`${method} ${path}`];
    if (!route) return Promise.reject(new ApiError(404, `No fake route for ${method} ${path}`, null));
    return Promise.resolve(route(body));
  };
  const api = {
    get: (path: string, query?: Record<string, unknown>) => respond('GET', query && Object.keys(query).length ? `${path}?${new URLSearchParams(query as Record<string, string>)}` : path),
    post: (path: string, body?: unknown) => respond('POST', path, body ?? {}),
  };
  const server = { tool: (name: string, _d: string, _s: unknown, handler: Handler) => { tools.set(name, handler); } };
  const ctx = { server, api, env: {}, userId: 'admin-1', userName: 'Admin', userEmail: null } as unknown as ToolContext;
  return { ctx, tools, calls };
}

const text = (r: CallToolResult) => r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');

describe('tone check tools', () => {
  it('registers tone_check_calibrate and tone_check_stats', () => {
    const { ctx, tools } = fakeContext({});
    registerToneCheckTools(ctx);
    expect([...tools.keys()].sort()).toEqual(['tone_check_calibrate', 'tone_check_stats']);
  });

  it('starts (or plans) a run and reads its progress', async () => {
    const { ctx, tools, calls } = fakeContext({
      'POST /api/admin/tone-check/calibrate': (b) => ({ dry_run: (b as { dry_run: boolean }).dry_run, run_id: 'tcal_1', plan: { sample_size: 50 } }),
      'GET /api/admin/tone-check/calibrate/tcal_1': () => ({ run: { id: 'tcal_1', status: 'running' } }),
    });
    registerToneCheckTools(ctx);
    expect(text(await tools.get('tone_check_calibrate')!({ sample: 50 }))).toContain('tcal_1');
    expect(calls[0]).toEqual({ method: 'POST', path: '/api/admin/tone-check/calibrate', body: { sample: 50, dry_run: false } });
    await tools.get('tone_check_calibrate')!({ dry_run: true });
    expect(calls[1].body).toEqual({ dry_run: true });
    expect(text(await tools.get('tone_check_calibrate')!({ run_id: ' tcal_1 ' }))).toContain('running');
  });

  it('reads the stats with its filters', async () => {
    const { ctx, tools, calls } = fakeContext({
      'GET /api/admin/tone-check/stats': () => ({ native: { chars: 0 } }),
      'GET /api/admin/tone-check/stats?since=30d&user=a%40x.test': () => ({ takes: { chars: 3 } }),
    });
    registerToneCheckTools(ctx);
    expect(text(await tools.get('tone_check_stats')!({}))).toContain('native');
    expect(text(await tools.get('tone_check_stats')!({ since: '30d', user: 'a@x.test' }))).toContain('takes');
    expect(calls.map((c) => c.path)).toEqual(['/api/admin/tone-check/stats', '/api/admin/tone-check/stats?since=30d&user=a%40x.test']);
  });

  it('shows a refusal (non-admin) as an error, not a crash', async () => {
    const { ctx, tools } = fakeContext({
      'GET /api/admin/tone-check/stats': () => {
        throw new ApiError(403, 'Admin only', null);
      },
    });
    registerToneCheckTools(ctx);
    const r = await tools.get('tone_check_stats')!({});
    expect(r.isError).toBe(true);
  });
});
