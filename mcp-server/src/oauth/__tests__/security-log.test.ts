import { describe, it, expect, beforeEach } from 'vitest';
import { recordMcpOAuthFailure, resetMcpSecurityLog } from '../security';

/** A fake D1 that counts statements (UPDATEs of a missing row change nothing; inserts land). */
function fakeDb() {
  const sql: string[] = [];
  const db = {
    prepare(q: string) {
      return { bind: () => ({ run: async () => { sql.push(q); return { meta: { changes: /^\s*UPDATE/.test(q) ? 0 : 1 } }; } }) };
    },
  };
  return { db, sql };
}

function ctxFor(db: unknown, waits: Promise<unknown>[]) {
  const req = new Request('https://mcp.example/callback?state=x', { headers: { 'CF-Connecting-IP': '203.0.113.5' } });
  return { env: { DB: db as D1Database }, req: { raw: req }, executionCtx: { waitUntil: (p: Promise<unknown>) => void waits.push(p) } };
}

describe("the MCP server's security log writer", () => {
  beforeEach(() => resetMcpSecurityLog());

  it('coalesces a loop of failed OAuth attempts: one aggregate write per 10 s, not one per request', async () => {
    const { db, sql } = fakeDb();
    const waits: Promise<unknown>[] = [];
    const t0 = Date.parse('2026-12-09T10:00:00Z');
    for (let i = 0; i < 200; i++) recordMcpOAuthFailure(ctxFor(db, waits), 'state_invalid', null, null, t0 + i * 20);
    await Promise.all(waits);
    expect(waits.length).toBe(1);
    expect(sql.length).toBeLessThanOrEqual(4);
    // After the window, the held-back hits are written with the next one.
    recordMcpOAuthFailure(ctxFor(db, waits), 'state_invalid', null, null, t0 + 15_000);
    await Promise.all(waits);
    expect(waits.length).toBe(2);
  });

  it('never throws, whatever the database does', () => {
    const broken = { prepare: () => { throw new Error('down'); } };
    expect(() => recordMcpOAuthFailure(ctxFor(broken, []), 'refused', 'a@b.test')).not.toThrow();
    expect(() => recordMcpOAuthFailure({ env: {} as never, req: { raw: new Request('https://x/') } }, 'bad_request')).not.toThrow();
  });
});
