import { describe, it, expect } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { registerSecurityTools } from './security';
import type { ToolContext } from './context';
import { ApiError } from '../api';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;
interface Call { path: string; query?: Record<string, unknown> }

/** The fake API answers like worker/src/routes/security.ts (its own tests run the real queries). */
function fakeContext(admin = true) {
  const tools = new Map<string, Handler>();
  const calls: Call[] = [];
  const api = {
    get: (path: string, query: Record<string, unknown> = {}) => {
      calls.push({ path, query });
      if (!admin) return Promise.reject(new ApiError(403, 'Forbidden', { error: 'Forbidden' }));
      if (path === '/api/admin/security/report') {
        return Promise.resolve({
          text: `Health & security report — ${query.days} days\n\n## Things to look at\n- [high] 203.0.113.7 tried 12 invite links that don't exist`,
          flags: [{ rule: 'invite_guessing', severity: 'high', message: '…' }],
        });
      }
      if (path === '/api/admin/security/events') return Promise.resolve({ days: 7, count: 1, events: [{ kind: 'signin.refused', email: 'stranger@example.com' }] });
      return Promise.reject(new ApiError(404, `No fake route for ${path}`, null));
    },
  };
  const server = { tool: (name: string, _d: string, _s: unknown, handler: Handler) => { tools.set(name, handler); } };
  registerSecurityTools({ server, api, env: {}, userId: 'admin-1', userName: 'Admin', userEmail: null } as unknown as ToolContext);
  return { tools, calls };
}

const text = (r: CallToolResult) => r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');

describe('security tools', () => {
  it('registers security_report and security_events', () => {
    expect([...fakeContext().tools.keys()].sort()).toEqual(['security_events', 'security_report']);
  });

  it('security_report returns the report text for the asked window (default 7 days)', async () => {
    const { tools, calls } = fakeContext();
    const r = await tools.get('security_report')!({});
    expect(text(r)).toContain('## Things to look at');
    expect(text(r)).toContain('7 days');
    expect(calls[0]).toEqual({ path: '/api/admin/security/report', query: { days: 7 } });
    await tools.get('security_report')!({ days: 30 });
    expect(calls[1].query).toEqual({ days: 30 });
  });

  it('security_events passes its filters through', async () => {
    const { tools, calls } = fakeContext();
    const r = await tools.get('security_events')!({ kind: 'signin.', email: 'stranger@example.com', days: 14 });
    expect(JSON.parse(text(r)).events[0].kind).toBe('signin.refused');
    expect(calls[0]).toEqual({ path: '/api/admin/security/events', query: { kind: 'signin.', ip: undefined, email: 'stranger@example.com', days: 14, limit: undefined } });
  });

  it('a non-admin gets the API\'s refusal as a tool error', async () => {
    const { tools } = fakeContext(false);
    const r = await tools.get('security_report')!({ days: 7 });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('Forbidden');
  });
});
