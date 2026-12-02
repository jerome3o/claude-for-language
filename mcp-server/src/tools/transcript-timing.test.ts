import { describe, it, expect } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { registerTranscriptTimingTools } from './transcript-timing';
import type { ToolContext } from './context';
import { ApiError } from '../api';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;
interface Call { method: string; path: string; body?: unknown }

function fakeContext(routes: Record<string, (body?: unknown) => unknown>) {
  const tools = new Map<string, Handler>();
  const calls: Call[] = [];
  const respond = (method: string, path: string, body?: unknown) => {
    calls.push({ method, path, body });
    const route = routes[`${method} ${path}`] ?? routes[`${method} ${path.split('?')[0]}`];
    if (!route) return Promise.reject(new ApiError(404, `No fake route for ${method} ${path}`, null));
    try {
      return Promise.resolve(route(body));
    } catch (err) {
      return Promise.reject(err);
    }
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
const fast = { waitMs: 15, pollMs: 5, sleep: async () => {} };

describe('transcript timing tools', () => {
  it('registers verify_transcript_timing, list_transcripts_to_verify and podcast_resegment', () => {
    const { ctx, tools } = fakeContext({});
    registerTranscriptTimingTools(ctx, fast);
    expect([...tools.keys()].sort()).toEqual(['list_transcripts_to_verify', 'podcast_resegment', 'verify_transcript_timing']);
  });

  it('starts a check and waits for it to finish', async () => {
    let polls = 0;
    const { ctx, tools, calls } = fakeContext({
      'POST /api/admin/transcript-timing': () => ({ check: { id: 'ttc_1', status: 'queued' } }),
      'GET /api/admin/transcript-timing/ttc_1': () => ({ check: { id: 'ttc_1', status: ++polls < 2 ? 'running' : 'done', summary: { verdict: 'drifting', drift_ms_per_min: -950 } } }),
    });
    registerTranscriptTimingTools(ctx, fast);
    const out = text(await tools.get('verify_transcript_timing')!({ kind: 'podcast', id: ' pe_abc ', samples: 12 }));
    expect(calls[0]).toEqual({ method: 'POST', path: '/api/admin/transcript-timing', body: { kind: 'podcast', id: 'pe_abc', samples: 12 } });
    expect(out).toContain('"verdict": "drifting"');
    expect(out).not.toContain('Still');
  });

  it('hands back the job id when the wait runs out, and reads it by job_id later', async () => {
    const { ctx, tools, calls } = fakeContext({
      'POST /api/admin/transcript-timing': () => ({ check: { id: 'ttc_2', status: 'queued' } }),
      'GET /api/admin/transcript-timing/ttc_2': () => ({ check: { id: 'ttc_2', status: 'running' } }),
    });
    registerTranscriptTimingTools(ctx, fast);
    const out = text(await tools.get('verify_transcript_timing')!({ kind: 'video', id: 'dQw4w9WgXcQ' }));
    expect(out).toContain('"job_id": "ttc_2"');
    expect(out).toContain('call verify_transcript_timing again with job_id');
    const n = calls.length;
    await tools.get('verify_transcript_timing')!({ job_id: 'ttc_2', wait: false });
    expect(calls.slice(n)).toEqual([{ method: 'GET', path: '/api/admin/transcript-timing/ttc_2', body: undefined }]);
  });

  it('needs kind + id or a job id', async () => {
    const { ctx, tools } = fakeContext({});
    registerTranscriptTimingTools(ctx, fast);
    const r = await tools.get('verify_transcript_timing')!({});
    expect(r.isError).toBe(true);
  });

  it('lists the targets for a user, and re-segments as a dry run unless told otherwise', async () => {
    const { ctx, tools, calls } = fakeContext({
      'GET /api/admin/transcript-timing/targets': () => ({ podcasts: [], videos: [] }),
      'POST /api/admin/podcasts/episodes/pe_1/resegment': (b) => ({ ...(b as object) }),
    });
    registerTranscriptTimingTools(ctx, fast);
    await tools.get('list_transcripts_to_verify')!({ user: 'j@example.com', kind: 'podcast' });
    expect(calls[0].path).toBe('/api/admin/transcript-timing/targets?user=j%40example.com&kind=podcast');
    expect(text(await tools.get('podcast_resegment')!({ id: 'pe_1' }))).toContain('"dry_run": true');
    expect(text(await tools.get('podcast_resegment')!({ id: 'pe_1', dry_run: false }))).toContain('"dry_run": false');
  });
});
