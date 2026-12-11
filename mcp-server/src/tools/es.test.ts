/**
 * The Spanish connector's tools (tools/es.ts, docs/MCP.md "Two connectors"): exactly the es_* tools,
 * each calling only the Spanish app's API as the signed-in Spanish account, every reply naming the
 * account; the Chinese connector registers none of them and the Spanish one nothing else.
 */
import { describe, it, expect } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { registerEsTools, mergeBatchResults, shapeEsPocket, ES_ACCOUNT_LABEL, ES_INSTRUCTIONS } from './es';
import type { ToolContext } from './context';
import type { ApiClient } from '../api';
import { ApiError } from '../api';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;

const BUMP = { id: 'b1', note_id: 'n-piso', created_at: '2026-12-09T08:00:00.000Z', source: 'mcp', card_types: ['meaning_to_hanzi'], hanzi: 'el piso', english: '公寓', deck_id: 'd1', deck_name: '我的西语卡片' };

function fakeContext(opts: { failChunk?: number } = {}) {
  const calls: Array<{ method: string; path: string; body?: unknown; query?: unknown }> = [];
  let batches = 0;
  const api = {
    get: async (path: string, query?: unknown) => {
      calls.push({ method: 'GET', path, query });
      if (path === '/api/es/me') return { email: 'learner@example.com', name: 'Learner', voice: 'es-ES-ElviraNeural', study_budget: { new_cards_per_day: 3 } };
      if (path === '/api/es/decks') return { decks: [{ id: 'd1', name: '我的西语卡片', is_default: true, note_count: 2, new_notes: 1 }] };
      if (path === '/api/es/notes') return { total: 2, matched: 1, notes: [{ id: 'n-piso', spanish: 'el piso', meaning: '公寓' }] };
      if (path === '/api/me/bumps') return { bumps: [BUMP] };
      throw new Error(`unexpected GET ${path}`);
    },
    post: async (path: string, body: any) => {
      calls.push({ method: 'POST', path, body });
      if (path === '/api/es/decks') return { deck: { id: 'd2', name: body.name }, created: true };
      if (path === '/api/es/notes/batch') {
        batches += 1;
        if (opts.failChunk === batches) throw new ApiError(503, 'try again', null);
        return {
          deck: { id: 'd9', name: body.deck_name ?? '我的西语卡片', created: batches === 1 && !!body.deck_name },
          created: body.cards.map((c: { spanish: string }, index: number) => ({ index, note_id: `n-${c.spanish}`, spanish: c.spanish })).filter((_: unknown, i: number) => i !== 1),
          skipped: [{ index: 1, spanish: body.cards[1]?.spanish, reason: 'already_have' }],
          failed: [],
        };
      }
      if (path === '/api/es/study-today') return { kind: body.kind, added: [{ note_id: 'n-piso', hanzi: 'el piso' }], already: [], not_found: [], not_found_spanish: ['el tren'], bumps: [BUMP] };
      throw new Error(`unexpected POST ${path}`);
    },
    delete: async (path: string) => { calls.push({ method: 'DELETE', path }); return { cleared: 1, bumps: [] }; },
  };
  const tools = new Map<string, Handler>();
  const server = { tool: (name: string, _d: string, _s: unknown, handler: Handler) => { tools.set(name, handler); } };
  registerEsTools({ server, api: api as unknown as ApiClient, env: {}, userId: 'es-1', userEmail: 'learner@example.com', userName: 'Learner' } as unknown as ToolContext);
  return { tools, calls };
}

const json = async (r: Promise<CallToolResult>) => {
  const res = await r;
  return JSON.parse(res.content.map((c) => (c.type === 'text' ? c.text : '')).join(''));
};

const cards = (n: number) => Array.from({ length: n }, (_, i) => ({ spanish: `palabra${i}`, meaning: '词' }));

describe('the Spanish connector\'s tools', () => {
  it('are exactly the es_* tools', () => {
    expect([...fakeContext().tools.keys()].sort()).toEqual([
      'es_account', 'es_add_cards', 'es_create_deck', 'es_list_decks', 'es_list_study_today',
      'es_remove_from_study_today', 'es_search_notes', 'es_study_today',
    ]);
  });

  it('every reply names the Spanish-app account it acted on', async () => {
    const { tools } = fakeContext();
    for (const [name, args] of [
      ['es_account', {}], ['es_list_decks', {}], ['es_create_deck', { name: '看病' }], ['es_search_notes', { q: 'piso' }],
      ['es_add_cards', { cards: cards(2) }], ['es_study_today', { spanish: ['el piso'] }], ['es_list_study_today', {}],
      ['es_remove_from_study_today', { note_ids: ['n-piso'] }],
    ] as const) {
      const out = await json(tools.get(name)!(args as Record<string, unknown>));
      expect(out.account, name).toBe(`${ES_ACCOUNT_LABEL} · learner@example.com`);
    }
  });

  it('calls only the Spanish app\'s API (and the learner\'s own ⚡ list)', async () => {
    const { tools, calls } = fakeContext();
    await tools.get('es_account')!({});
    await tools.get('es_search_notes')!({ q: 'cíta', deck_id: 'd1' });
    await tools.get('es_create_deck')!({ name: '看病', description: '医院用语' });
    await tools.get('es_study_today')!({ note_ids: ['n-piso'], kind: 'speaking' });
    await tools.get('es_list_study_today')!({});
    await tools.get('es_remove_from_study_today')!({ note_ids: ['n/1'] });
    expect(calls).toEqual([
      { method: 'GET', path: '/api/es/me', query: undefined },
      { method: 'GET', path: '/api/es/notes', query: { q: 'cíta', deck_id: 'd1', limit: 50, offset: undefined } },
      { method: 'POST', path: '/api/es/decks', body: { name: '看病', description: '医院用语' } },
      { method: 'POST', path: '/api/es/study-today', body: { note_ids: ['n-piso'], spanish: undefined, deck_id: undefined, kind: 'speaking' } },
      { method: 'GET', path: '/api/me/bumps', query: undefined },
      { method: 'DELETE', path: '/api/me/bumps/n%2F1' },
    ]);
    for (const c of calls) expect(c.path).toMatch(/^\/api\/(es\/|me\/bumps)/);
  });

  it('es_add_cards sends 50 at a time to one deck and reports indexes into the whole list', async () => {
    const { tools, calls } = fakeContext();
    const out = await json(tools.get('es_add_cards')!({ cards: cards(120), deck_name: '看病' }));
    const batches = calls.filter((c) => c.path === '/api/es/notes/batch');
    expect(batches.map((b) => (b.body as { cards: unknown[] }).cards.length)).toEqual([50, 50, 20]);
    expect((batches[0].body as Record<string, unknown>).deck_name).toBe('看病');
    expect((batches[1].body as Record<string, unknown>).deck_id).toBe('d9'); // later chunks: the same deck by id
    expect(out.deck).toEqual({ id: 'd9', name: '看病', created: true });
    expect(out.created).toHaveLength(117);
    expect(out.skipped.map((s: { index: number }) => s.index)).toEqual([1, 51, 101]);
    expect(out.message).toMatch(/Added 117 cards to 「看病」; 3 skipped/);
  });

  it('es_add_cards: a later chunk failing keeps what was added and says which cards were not', async () => {
    const { tools } = fakeContext({ failChunk: 2 });
    const out = await json(tools.get('es_add_cards')!({ cards: cards(70) }));
    expect(out.created).toHaveLength(49);
    expect(out.error).toMatch(/Cards 51–70 were not added: try again/);
    // The first chunk failing is an ordinary error.
    const first = await fakeContext({ failChunk: 1 }).tools.get('es_add_cards')!({ cards: cards(3) });
    expect(first.isError).toBe(true);
  });

  it('es_study_today needs cards, says what goes first, and lists what she does not have', async () => {
    const { tools } = fakeContext();
    expect((await tools.get('es_study_today')!({})).isError).toBe(true);
    const out = await json(tools.get('es_study_today')!({ spanish: ['el piso', 'el tren'], kind: 'speaking' }));
    expect(out.message).toMatch(/1 card will come first.*speaking/);
    expect(out.not_found).toEqual(['el tren']);
    expect(out.today_first).toEqual([expect.objectContaining({ spanish: 'el piso', kind: 'speaking', set_by: 'claude' })]);
  });

  it('shapes', () => {
    expect(shapeEsPocket([{ ...BUMP, card_types: null, source: 'study_card' }])[0]).toMatchObject({ kind: 'review', set_by: 'app' });
    expect(mergeBatchResults([])).toBeNull();
  });

  it('the instructions name the account and carry the Spanish card standard, not the Chinese one', () => {
    expect(ES_INSTRUCTIONS).toContain(ES_ACCOUNT_LABEL);
    expect(ES_INSTRUCTIONS).toContain('Spanish card standard');
    expect(ES_INSTRUCTIONS).toContain('english (stored in english_gloss');
    expect(ES_INSTRUCTIONS).not.toContain('pinyin — tone marks');
  });
});

/** Source-level guard: the two agents never share tools. */
const SOURCES = import.meta.glob(['../index.ts', '../es-server.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('tool lists per app', () => {
  it('the Chinese agent never registers the Spanish tools; the Spanish agent registers nothing else', () => {
    const index = SOURCES['../index.ts'];
    const es = SOURCES['../es-server.ts'];
    expect(index).toBeTruthy();
    expect(es).toBeTruthy();
    expect(index).not.toMatch(/registerEsTools|['"]es_[a-z_]+['"]/);
    expect(es.match(/register[A-Z][A-Za-z]*Tools\(/g)).toEqual(['registerEsTools(']);
    expect(es).not.toMatch(/server\.tool\(/);
  });
});
