/**
 * Multiple-choice options (services/multiple-choice.ts): one row per character, punctuation passed
 * through, pinyin never an option, a bad answer asked again, a retired / missing small model falling
 * back, the options stored without touching updated_at, and the prefetch job skipping notes that have them.
 */
import { describe, expect, it } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildMcRows,
  ensureMcOptions,
  generateMcRows,
  hasMcOptions,
  mcCharacters,
  MC_FALLBACK_MODEL,
  MC_MODEL,
  McNotApplicableError,
  notesNeedingMc,
  runMcPrefetch,
  validateMcAnswer,
} from '../multiple-choice';
import { HAIKU_MODEL, SONNET_MODEL } from '../models';
import { createMockD1 } from './d1-mock';

type Reply = Record<string, unknown> | Error;

function fakeClient(replies: Reply[]) {
  const calls: Array<Record<string, any>> = [];
  const client = {
    messages: {
      create: async (params: Record<string, any>) => {
        calls.push(JSON.parse(JSON.stringify(params)));
        const next = replies.shift();
        if (!next) throw new Error('no more replies');
        if (next instanceof Error) throw next;
        return next;
      },
    },
  } as unknown as Pick<Anthropic, 'messages'>;
  return { client, calls };
}

const answer = (rows: Array<{ correct: string; alternatives: unknown[] }>) => ({
  stop_reason: 'tool_use',
  usage: { input_tokens: 100, output_tokens: 60 },
  content: [{ type: 'tool_use', id: 'tu1', name: 'generate_character_alternatives', input: { characters: rows } }],
});

const note = (hanzi: string, id = 'n1') => ({ id, hanzi, pinyin: 'x', english: 'y' });
const deps = (client: Pick<Anthropic, 'messages'>) => ({ apiKey: 'k', client, sleep: async () => {}, random: () => 0 });

describe('multiple-choice options', () => {
  it('asks the small model with a forced tool and thinking off, one row per character', async () => {
    const { client, calls } = fakeClient([
      answer([
        { correct: '你', alternatives: ['他', '妳', '您', '尔'] },
        { correct: '好', alternatives: ['奵', '妤', '女', '子'] },
      ]),
    ]);
    const rows = await generateMcRows(note('你好！'), deps(client));
    expect(MC_MODEL).toBe(HAIKU_MODEL);
    expect(calls[0]).toMatchObject({ model: HAIKU_MODEL, thinking: { type: 'disabled' }, tool_choice: { type: 'tool', name: 'generate_character_alternatives' } });
    expect(calls[0].messages[0].content).toContain('1. 你\n2. 好');
    // random() = 0: the correct character first, then the distractors in order; punctuation passed through.
    expect(rows).toEqual([
      { correct: '你', options: ['你', '他', '妳', '您', '尔'] },
      { correct: '好', options: ['好', '奵', '妤', '女', '子'] },
      { correct: '！', options: ['！'] },
    ]);
  });

  it('never offers pinyin, the answer itself or a duplicate, and keeps four at most', async () => {
    const { client } = fakeClient([answer([{ correct: '习', alternatives: ['xi', '席', ' 席', '习', 'Xí', '袭', '洗', '西', '戏'] }])]);
    const rows = await generateMcRows(note('习'), deps(client));
    expect(rows).toEqual([{ correct: '习', options: ['习', '席', '袭', '洗', '西'] }]);
  });

  it('passes Latin letters and digits through and asks only about the characters', async () => {
    expect(mcCharacters('T恤，3个')).toEqual(['恤', '个']);
    const { client } = fakeClient([answer([{ correct: '恤', alternatives: ['血', '恰', '恒', '洫'] }])]);
    const rows = await generateMcRows(note('T恤'), deps(client));
    expect(rows[0]).toEqual({ correct: 'T', options: ['T'] });
    expect(rows[1].options).toContain('恤');
  });

  it('asks again, with the reason, when the answer has the wrong number of rows or only pinyin', async () => {
    const { client, calls } = fakeClient([
      answer([{ correct: '银', alternatives: ['很', '根', '恨', '跟'] }]),
      answer([
        { correct: '银', alternatives: ['很', '根', '恨', '跟'] },
        { correct: '行', alternatives: ['hang', 'xing'] },
      ]),
      answer([
        { correct: '银', alternatives: ['很', '根', '恨', '跟'] },
        { correct: '行', alternatives: ['衔', '街', '形', '型'] },
      ]),
    ]);
    const rows = await generateMcRows(note('银行'), deps(client));
    expect(rows.map((r) => r.options.length)).toEqual([5, 5]);
    expect(calls).toHaveLength(3);
    // The retry carries the refused answer and why (a tool_result marked as an error).
    const why = calls[1].messages[2].content[0];
    expect(why).toMatchObject({ type: 'tool_result', is_error: true });
    expect(why.content).toContain('Expected 2 rows');
    expect(calls[2].messages[2].content[0].content).toContain('Row 2 (行)');
    // The last attempt goes to the fallback model.
    expect(calls[2].model).toBe(MC_FALLBACK_MODEL);
    expect(MC_FALLBACK_MODEL).toBe(SONNET_MODEL);
  });

  it('a retired / missing small model (404) goes straight to the fallback model', async () => {
    const gone = new Anthropic.NotFoundError(404, { error: { type: 'not_found_error', message: 'model: claude-x' } }, 'not found', new Headers());
    const { client, calls } = fakeClient([gone, answer([{ correct: '书', alternatives: ['节', '马', '韦', '丰'] }])]);
    const rows = await generateMcRows(note('书'), deps(client));
    expect(rows[0].options).toHaveLength(5);
    expect(calls.map((c) => c.model)).toEqual([HAIKU_MODEL, SONNET_MODEL]);
  });

  it('refuses an answer with no characters before calling a model', async () => {
    const { client, calls } = fakeClient([]);
    await expect(generateMcRows(note('OK!'), deps(client))).rejects.toBeInstanceOf(McNotApplicableError);
    expect(calls).toHaveLength(0);
  });

  it('validateMcAnswer / buildMcRows / hasMcOptions', () => {
    expect(() => validateMcAnswer({}, ['好'])).toThrow(/characters/);
    expect(() => validateMcAnswer({ characters: [{ correct: '好', alternatives: ['女'] }] }, ['好'])).toThrow(/1 usable/);
    expect(validateMcAnswer({ characters: [{ correct: '?', alternatives: ['女', '子', 'nv'] }] }, ['好'])).toEqual([['女', '子']]);
    expect(buildMcRows('好。', [['女', '子']], () => 0.99)).toEqual([
      { correct: '好', options: ['女', '子', '好'] },
      { correct: '。', options: ['。'] },
    ]);
    expect(hasMcOptions(null)).toBe(false);
    expect(hasMcOptions('not json')).toBe(false);
    expect(hasMcOptions('[{"correct":"。","options":["。"]}]')).toBe(false);
    expect(hasMcOptions('[{"correct":"好","options":["好","女"]}]')).toBe(true);
  });

  it('stores the options without touching updated_at, one generation per note at a time', async () => {
    const db = createMockD1();
    db.addRunResult('UPDATE notes SET multiple_choice_options');
    const { client, calls } = fakeClient([answer([{ correct: '书', alternatives: ['节', '马', '韦', '丰'] }])]);
    const [a, b] = await Promise.all([ensureMcOptions(db, note('书'), deps(client)), ensureMcOptions(db, note('书'), deps(client))]);
    expect(a).toBe(b);
    expect(calls).toHaveLength(1);
    const writes = db.getQueries().filter((q) => q.sql.includes('UPDATE notes'));
    expect(writes).toHaveLength(1);
    expect(writes[0].sql).not.toContain('updated_at');
    expect(JSON.parse(writes[0].params[0])[0].options).toContain('书');
  });

  it('the prefetch job generates only for the caller\'s notes that have no options', async () => {
    expect(notesNeedingMc([
      { id: 'a', hanzi: '书', multiple_choice_options: null },
      { id: 'b', hanzi: '书', multiple_choice_options: '[{"correct":"书","options":["书","节"]}]' },
      { id: 'c', hanzi: 'OK', multiple_choice_options: null },
    ]).map((n) => n.id)).toEqual(['a']);

    const db = createMockD1();
    db.addAllResult('SELECT n.id, n.hanzi', [
      { id: 'a', hanzi: '书', pinyin: 'shū', english: 'book', multiple_choice_options: null },
      { id: 'b', hanzi: '笔', pinyin: 'bǐ', english: 'pen', multiple_choice_options: '[{"correct":"笔","options":["笔","竹"]}]' },
    ]);
    db.addRunResult('UPDATE notes SET multiple_choice_options');
    const { client, calls } = fakeClient([answer([{ correct: '书', alternatives: ['节', '马', '韦', '丰'] }])]);
    const out = await runMcPrefetch(db, 'u1', ['a', 'b', 'zz'], deps(client));
    expect(out).toEqual({ generated: 1, failed: 0, skipped: 2 });
    expect(calls).toHaveLength(1);
    const select = db.getQueries().find((q) => q.sql.includes('SELECT n.id'))!;
    expect(select.sql).toContain('d.user_id = ?');
    expect(select.params[0]).toBe('u1');
  });
});

describe('retired models', () => {
  const SRC = join(__dirname, '..', '..');
  function sources(dir: string): string[] {
    const out: string[] = [];
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (name !== '__tests__' && name !== 'node_modules') out.push(...sources(path));
      } else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) out.push(path);
    }
    return out;
  }

  it('no worker call names a model the API has retired (they answer 404)', () => {
    // A retired model answers 404: the multiple-choice route (and five others) still called one by its dated id
    // — every request failed. Use the constants in services/models.ts.
    const retired = ["'claude-sonnet-4-5", "'claude-sonnet-4-2025", "'claude-opus-4-2025", "'claude-opus-4-1", "'claude-3-"];
    const offenders = sources(SRC)
      .filter((f) => !f.endsWith('ai-usage.ts'))
      .filter((f) => retired.some((id) => readFileSync(f, 'utf8').includes(id)))
      .map((f) => f.slice(SRC.length + 1));
    expect(offenders).toEqual([]);
  });
});
