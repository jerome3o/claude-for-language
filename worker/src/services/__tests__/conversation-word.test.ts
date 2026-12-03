import { describe, expect, it, beforeEach } from 'vitest';
import { gzipSync } from 'node:zlib';
import { Hono } from 'hono';
import {
  fakeFindWord,
  fakeSearching,
  findWord,
  findWordPrompt,
  normalizeModelWord,
  parseFindWordRequest,
  parseSearchingRequest,
  searchingCheck,
  searchingState,
} from '../conversation-word';
import { readSearching, searchingQuestion, SEARCHING_QUESTION_ID } from '../jev/rubric';
import { clearCharDictCache, clearEnglishIndexCache, clearWordDictCache, type ShardLoader } from '../char-dict';
import { charShard, charShardFile, wordShard, wordShardFile } from '@shared/chars/types';
import { buildEnglishIndex, englishIndexKey } from '@shared/chars/englishIndex';
import conversationHelp from '../../routes/conversation-help';

/** A dictionary of three words + one character, the English index built from them. */
function loader(): ShardLoader {
  const words = {
    火箭: { hanzi: '火箭', pinyin: 'huǒjiàn', syllables: ['huǒ', 'jiàn'], english: 'rocket', senses: ['rocket'], rank: 3359 },
    报销: { hanzi: '报销', pinyin: 'bàoxiāo', syllables: ['bào', 'xiāo'], english: 'to submit an expense account; to apply for reimbursement', senses: ['to submit an expense account; to apply for reimbursement'], rank: 12453 },
    发票: { hanzi: '发票', pinyin: 'fāpiào', syllables: ['fā', 'piào'], english: 'invoice; receipt or bill for purchase', senses: ['invoice; receipt or bill for purchase'], rank: 10799 },
    收据: { hanzi: '收据', pinyin: 'shōujù', syllables: ['shōu', 'jù'], english: 'receipt', senses: ['receipt'], rank: 16816 },
    凭证: { hanzi: '凭证', pinyin: 'píngzhèng', syllables: ['píng', 'zhèng'], english: 'proof; receipt', senses: ['proof; receipt'], rank: 11290 },
  };
  const files = new Map<string, Uint8Array>();
  const put = (file: string, obj: object) => {
    const prev = files.get(file);
    const merged = prev ? { ...JSON.parse(new TextDecoder().decode(prev)), ...obj } : obj;
    files.set(file, new TextEncoder().encode(JSON.stringify(merged)));
  };
  for (const [h, r] of Object.entries(words)) put(wordShardFile(wordShard(h)), { [h]: r });
  put(charShardFile(charShard('累')), { 累: { char: '累', readings: [{ pinyin: 'lèi', english: 'tired' }], meaning: 'tired; weary', rank: 900 } });
  const index = buildEnglishIndex(Object.values(words).map((r) => ({ hanzi: r.hanzi, glosses: r.senses[0].split(';').map((x) => x.trim()), rank: r.rank })));
  files.set('words/en-index.dat', gzipSync(Buffer.from(JSON.stringify(index))));
  return async (file) => files.get(file) ?? null;
}

const lines = [{ role: 'me' as const, text: '没有别的人。' }, { role: 'me' as const, text: '我不知道怎么说"rocket"。' }];

function modelClient(input: Record<string, unknown>, seen: { params?: Record<string, unknown>; calls: number }) {
  return {
    messages: {
      create: async (params: Record<string, unknown>) => {
        seen.params = params;
        seen.calls++;
        return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'word', input }], usage: { input_tokens: 10, output_tokens: 10 } };
      },
    },
  };
}

beforeEach(() => {
  clearCharDictCache();
  clearWordDictCache();
  clearEnglishIndexCache();
});

describe('the English index', () => {
  it('keys short plain English, keeping a verb a verb', () => {
    expect(englishIndexKey('A Rocket (into space)')).toBe('rocket');
    expect(englishIndexKey('to run')).toBe('to run');
    expect(englishIndexKey('a very long english phrase here')).toBeNull();
    expect(englishIndexKey('火箭')).toBeNull();
  });

  it('keeps only clear hits (one candidate, or 3× more frequent); later glosses count as rarer', () => {
    const idx = buildEnglishIndex([
      { hanzi: '火箭', glosses: ['rocket'], rank: 3359 },
      { hanzi: '火箭弹', glosses: ['rocket'], rank: 25684 },
      { hanzi: '发票', glosses: ['invoice', 'receipt or bill'], rank: 10799 },
      { hanzi: '收据', glosses: ['receipt'], rank: 16816 },
      { hanzi: '凭证', glosses: ['receipt'], rank: 11290 },
      { hanzi: '地铁', glosses: ['underground railway', 'subway'], rank: 2268 },
      { hanzi: '捷运', glosses: ['subway'], rank: 11191 },
    ]);
    expect(idx.rocket).toBe('火箭');
    expect(idx.invoice).toBe('发票');
    expect(idx.receipt).toBeUndefined(); // 收据 vs 凭证: the context decides
    expect(idx.subway).toBeUndefined(); // 地铁 ×4 vs 捷运: not clear
  });
});

describe('searching — the Jev question', () => {
  it('parses requests (≤ 6 lines)', () => {
    expect(parseSearchingRequest(null)).toBe('A JSON body is required');
    expect(parseSearchingRequest({ lines: [] })).toBe('Send the last lines of the conversation');
    const r = parseSearchingRequest({ lines: Array.from({ length: 9 }, (_, i) => ({ role: i % 2 ? 'me' : 'x', text: `line ${i}` })) });
    expect(typeof r === 'object' && r.lines).toHaveLength(6);
  });

  it('is one choice question, read as { choice, p_yes }', () => {
    const q = searchingQuestion();
    expect(q.type).toBe('choice');
    expect(Object.keys((q as { criteria: object }).criteria)).toEqual(['yes', 'partly', 'no']);
    expect(readSearching({ [SEARCHING_QUESTION_ID]: { choice: 'yes', probabilities: { yes: 0.83, partly: 0.1, no: 0.07 } } })).toEqual({ choice: 'yes', p_yes: 0.83 });
    expect(readSearching({ [SEARCHING_QUESTION_ID]: { choice: 'maybe' } })).toBeNull();
    expect(readSearching(null)).toBeNull();
    expect(searchingState({ lines })).toBe('Transcript (oldest first):\nMe: 没有别的人。\nMe: 我不知道怎么说"rocket"。');
  });

  it('asks Jev through askJev and never throws', async () => {
    let body: Record<string, unknown> | null = null;
    const fetch = (async (_url: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ answers: { searching: { choice: 'partly', probabilities: { yes: 0.3, partly: 0.5, no: 0.2 } } }, model: 'jev-x' }), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    const out = await searchingCheck({ lines }, { jev: { apiKey: 'k', fetch } });
    expect(out).toMatchObject({ outcome: 'partly', p_yes: 0.3 });
    expect(Object.keys((body as unknown as { questions: object }).questions)).toEqual(['searching']);
    const failing = (async () => new Response('no', { status: 500 })) as unknown as typeof globalThis.fetch;
    expect(await searchingCheck({ lines }, { jev: { apiKey: 'k', fetch: failing, sleep: async () => undefined } })).toMatchObject({ outcome: null, reason: 'failed' });
    expect(await searchingCheck({ lines }, { jev: null })).toMatchObject({ outcome: null, reason: 'unavailable' });
  });

  it('the E2E stand-in', () => {
    expect(fakeSearching({ lines: [{ role: 'me', text: '我想坐那个 rocket' }] }).outcome).toBe('yes');
    expect(fakeSearching({ lines: [{ role: 'me', text: '我想，呃，去' }] }).outcome).toBe('partly');
    expect(fakeSearching({ lines: [{ role: 'me', text: '我今天很好。' }] }).outcome).toBe('no');
  });
});

describe('find-word', () => {
  it('parses requests', () => {
    expect(parseFindWordRequest({ trigger: { kind: 'repeat' }, lines })).toBe('trigger.kind must be how_say, what_means or searching');
    expect(parseFindWordRequest({ trigger: { kind: 'how_say' }, lines })).toBe('trigger.target is required');
    expect(parseFindWordRequest({ trigger: { kind: 'searching' }, lines })).toMatchObject({ trigger: { kind: 'searching', target: null } });
  });

  it('Jerome\'s test: "我不知道怎么说 rocket" → 火箭 from the dictionary, no model call', async () => {
    const seen = { calls: 0 };
    const out = await findWord({ trigger: { kind: 'how_say', target: 'rocket' }, lines }, { loader: loader(), cacheKey: 't1', client: modelClient({}, seen) as never });
    expect(out).toEqual({ found: true, hanzi: '火箭', pinyin: 'huǒjiàn', english: 'rocket', confidence: 1, source: 'dictionary' });
    expect(seen.calls).toBe(0);
  });

  it('a Chinese word asked about is its own dictionary record', async () => {
    const out = await findWord({ trigger: { kind: 'what_means', target: '报销' }, lines: [{ role: 'them', text: '这个可以报销。' }] }, { loader: loader(), cacheKey: 't2' });
    expect(out).toMatchObject({ found: true, hanzi: '报销', pinyin: 'bàoxiāo', english: 'to submit an expense account', source: 'dictionary' });
  });

  it('an unclear English word goes to the model; the dictionary\'s pinyin wins', async () => {
    const seen: { params?: Record<string, unknown>; calls: number } = { calls: 0 };
    const client = modelClient({ found: true, hanzi: '发票。', pinyin: 'fa piao', english: 'receipt', confidence: 0.9 }, seen);
    const out = await findWord({ trigger: { kind: 'how_say', target: 'receipt' }, lines: [{ role: 'me', text: 'receipt 中文怎么说' }] }, { loader: loader(), cacheKey: 't3', client: client as never });
    expect(out).toEqual({ found: true, hanzi: '发票', pinyin: 'fāpiào', english: 'receipt', confidence: 0.9, source: 'model' });
    expect(seen.calls).toBe(1);
    const p = seen.params as { tool_choice: unknown; thinking: unknown; model: string };
    expect(p.tool_choice).toEqual({ type: 'tool', name: 'word' });
    expect(p.thinking).toEqual({ type: 'disabled' });
  });

  it('a Jev-routed search needs more confidence; a word the dictionary lacks needs 0.8', async () => {
    const low = modelClient({ found: true, hanzi: '火箭', pinyin: 'huǒjiàn', english: 'rocket', confidence: 0.6 }, { calls: 0 });
    expect((await findWord({ trigger: { kind: 'searching', target: null }, lines }, { loader: loader(), cacheKey: 't4', client: low as never })).found).toBe(false);
    const unknown = modelClient({ found: true, hanzi: '太空梭', pinyin: 'tàikōngsuō', english: 'space shuttle', confidence: 0.7 }, { calls: 0 });
    expect((await findWord({ trigger: { kind: 'how_say', target: 'shuttle' }, lines }, { loader: loader(), cacheKey: 't5', client: unknown as never })).found).toBe(false);
  });

  it('cleans the model\'s word', () => {
    expect(normalizeModelWord({ found: true, hanzi: 'abc', pinyin: '', english: '', confidence: 2 })).toMatchObject({ found: false, confidence: 1 });
    expect(normalizeModelWord({ found: true, hanzi: '一样', pinyin: '', english: 'same', confidence: 0.9 })).toMatchObject({ found: true, pinyin: 'yíyàng' });
    expect(findWordPrompt({ trigger: { kind: 'searching', target: 'rocket' }, lines })).toContain('the English they used: "rocket"');
  });

  it('the E2E stand-in: rocket → 火箭', () => {
    expect(fakeFindWord({ trigger: { kind: 'how_say', target: 'rocket' }, lines })).toMatchObject({ found: true, hanzi: '火箭', pinyin: 'huǒjiàn' });
    expect(fakeFindWord({ trigger: { kind: 'searching', target: null }, lines: [{ role: 'me', text: '我想坐 rocket 去月球' }] })).toMatchObject({ found: true, hanzi: '火箭' });
    expect(fakeFindWord({ trigger: { kind: 'searching', target: null }, lines: [{ role: 'me', text: '随便' }] }).found).toBe(false);
  });

  it('the routes: stand-ins in E2E_TEST_MODE, 400 on a bad body, 503 without a key', async () => {
    const app = new Hono();
    app.route('/', conversationHelp);
    const post = (path: string, body: unknown, env: Record<string, string>) =>
      app.request(path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }, env);
    const ok = await post('/conversation-help/find-word', { trigger: { kind: 'how_say', target: 'rocket' }, lines }, { E2E_TEST_MODE: 'true' });
    expect(await ok.json()).toMatchObject({ found: true, hanzi: '火箭', fake: true });
    const jev = await post('/conversation-help/searching', { lines: [{ role: 'me', text: '我想要一个 rocket' }] }, { E2E_TEST_MODE: 'true' });
    expect(await jev.json()).toMatchObject({ outcome: 'yes' });
    expect((await post('/conversation-help/find-word', { trigger: {}, lines }, {})).status).toBe(400);
    expect((await post('/conversation-help/find-word', { trigger: { kind: 'searching' }, lines }, {})).status).toBe(503);
    const noKey = await post('/conversation-help/searching', { lines }, {});
    expect(await noKey.json()).toMatchObject({ outcome: null, reason: 'unavailable' });
  });
});
