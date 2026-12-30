import { describe, it, expect } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { registerToneEarTools, type ToneAnswersResponse } from './tone-ear';
import type { ToolContext } from './context';
import type { ToneEarAnswer } from '../../../shared/tones';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;

const T = Date.UTC(2026, 11, 10, 9, 0, 0);
function ans(id: string, over: Partial<ToneEarAnswer>): ToneEarAnswer {
  return {
    id, answered_at: T, mode: 'mix', kind: 'word', item_key: 'k', note_id: 'n-buy', group_key: '买|卖', strength: 'exact', hanzi: '买', pinyin: 'mǎi',
    english: 'to buy', sentence: null, sentence_pinyin: null, choices: [{ note_id: 'n-buy', hanzi: '买', pinyin: 'mǎi' }, { note_id: 'n-sell', hanzi: '卖', pinyin: 'mài' }],
    picked_pinyin: 'mài', picked_hanzi: '卖', picked_note_id: 'n-sell', right: false, retry: false, replays: 1, slow: false, ms_to_answer: 1200,
    round_id: 'r1', seed: 1, tz_offset_min: 780, client: 'lab', legacy: false, ...over,
  };
}

const ANSWERS: ToneEarAnswer[] = [
  ...Array.from({ length: 5 }, (_, i) => ans(`w${i}`, { answered_at: T - i * 1000, right: i === 4, picked_pinyin: i === 4 ? 'mǎi' : 'mài', picked_hanzi: i === 4 ? '买' : '卖' })),
  ans('s1', { kind: 'sentence', sentence: '我想买一个手机。', answered_at: T - 10_000, right: true, picked_pinyin: 'mǎi', picked_hanzi: '买', retry: true }),
  ans('old', { mode: null, legacy: true, choices: null, replays: null, ms_to_answer: null, answered_at: T - 86_400_000, kind: 'tones', hanzi: '时间', pinyin: 'shíjiān', picked_pinyin: 'shǐjiān', picked_hanzi: null }),
];

function fakeContext(response: ToneAnswersResponse) {
  const tools = new Map<string, Handler>();
  const calls: string[] = [];
  const api = { get: async (path: string) => { calls.push(path); return response; } };
  const server = { tool: (name: string, _d: string, _s: unknown, handler: Handler) => tools.set(name, handler) };
  registerToneEarTools({ server, api, env: {}, userId: 'u1' } as unknown as ToolContext);
  return { tools, calls };
}

const text = (r: CallToolResult) => r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');

describe('get_my_tone_ear_results', () => {
  it('reads the API and analyses with the shared rules: totals, matrix, missed words, recent answers', async () => {
    const { tools, calls } = fakeContext({ answers: ANSWERS, more: true, day_rollover_hour: 4 });
    const out = JSON.parse(text(await tools.get('get_my_tone_ear_results')!({ since: '2026-12-01', limit: 7, mode: 'mix', recent: 2 })));
    expect(calls).toEqual(['/api/me/tone-ear/answers?since=2026-12-01&limit=7&mode=mix']);
    expect(out.totals).toMatchObject({ answers: 7, right: 2, before_sync: 1 });
    expect(out.by_kind.word).toEqual({ answers: 5, right: 1, percent: 20 });
    expect(out.by_mode['unknown (before sync)']).toEqual({ answers: 1, right: 0, percent: 0 });
    expect(out.confusion.matrix['3rd']).toMatchObject({ '3rd': 2, '4th': 4 });
    expect(out.confusion.lines[0]).toBe('You hear 3rd tones as 4th 67% of the time');
    expect(out.by_position.first.accuracy).toEqual([{ tone: '2nd', right: 0, total: 1, percent: 0 }]);
    expect(out.missed_words[0]).toMatchObject({ hanzi: '买', pinyin: 'mǎi', answers: 6, misses: 4, picked_instead: [{ hanzi: '卖', pinyin: 'mài', times: 4 }] });
    expect(out.missed_pairs[0]).toMatchObject({ heard: { hanzi: '买' }, picked: { hanzi: '卖' }, times: 4 });
    expect(out.note).toMatch(/newest 7/);
    expect(out.recent).toEqual([
      { at: '2026-12-10T09:00:00.000Z', kind: 'word', mode: 'mix', played: '买 mǎi', picked: '卖 mài', right: false, choices: ['买 mǎi', '卖 mài'], replays: 1, ms: 1200 },
      { at: '2026-12-10T08:59:59.000Z', kind: 'word', mode: 'mix', played: '买 mǎi', picked: '卖 mài', right: false, choices: ['买 mǎi', '卖 mài'], replays: 1, ms: 1200 },
    ]);
  });

  it('defaults: the newest 2000, 30 recent; nothing yet says how answers arrive', async () => {
    const { tools, calls } = fakeContext({ answers: ANSWERS, more: false, day_rollover_hour: 4 });
    const out = JSON.parse(text(await tools.get('get_my_tone_ear_results')!({})));
    expect(calls).toEqual(['/api/me/tone-ear/answers?limit=2000']);
    expect(out.recent).toHaveLength(7);
    expect(out.recent.at(-1)).toMatchObject({ before_sync: true, played: '时间 shíjiān', picked: 'shǐjiān' });
    expect(out.note).toBeUndefined();
    const empty = fakeContext({ answers: [], more: false, day_rollover_hour: 4 });
    const none = JSON.parse(text(await empty.tools.get('get_my_tone_ear_results')!({})));
    expect(none.totals).toEqual({ answers: 0 });
    expect(none.note).toMatch(/Tone ear/);
  });
});

describe('get_my_misheard_sentences', () => {
  it('lists the pairs still kept with how he does at them', async () => {
    const pair = { id: 'p', created_at: T, updated_at: T, said: '他想买书。', said_pinyin: 'a', said_english: null, heard: '他想卖书。', heard_pinyin: 'b', heard_english: 'sell', note_id: null, sentence_id: null, voice: null, deleted: false };
    const { tools, calls } = fakeContext({
      pairs: [pair, { ...pair, id: 'gone', deleted: true }],
      answers: [{ id: 'a', pair_id: 'p', answered_at: T, played: 'said', picked: 'said', replays: 0, where: 'practice' }],
    } as never);
    const out = JSON.parse(text(await tools.get('get_my_misheard_sentences')!({})));
    expect(calls).toEqual(['/api/me/misheard']);
    expect(out.total).toBe(1);
    expect(out.pairs[0]).toMatchObject({ said: '他想买书。', heard: '他想卖书。', told_apart: { asked: 1, right: 1, right_in_a_row: 1 } });
  });
});
