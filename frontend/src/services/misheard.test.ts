/**
 * 👂 Things you misheard on the device (services/misheard.ts; docs/TONES.md): kept at once without the network, the same
 * mishearing reuses its pair, uploads clear the unsent mark unless the pair changed meanwhile, and the server's list
 * never overwrites a change that hasn't gone up.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MisheardPair } from '@shared/misheard';
import { db } from '../db/database';
import { flushMisheard, keepMisheard, loadMisheard, misheardMeaning, pendingMisheardCount, pullMisheard, recordMisheardAnswer, removeMisheard } from './misheard';

const SENTENCE = { hanzi: '他想买书。', pinyin: 'Tā xiǎng mǎi shū.', english: 'He wants to buy books.', noteId: 'n1', sentenceId: 's1' };
const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe('things you misheard on the device', () => {
  beforeEach(async () => {
    await Promise.all([db.misheardPairs.clear(), db.misheardAnswers.clear()]);
    localStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the pair when the server cannot be reached, and reuses it for the same mishearing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const a = await keepMisheard(SENTENCE, ' 他想卖书 ');
    expect(a).toMatchObject({ again: false, pair: { said: '他想买书。', heard: '他想卖书', said_pinyin: 'Tā xiǎng mǎi shū.', voice: null, deleted: false } });
    const b = await keepMisheard(SENTENCE, '他想卖书。');
    expect(b).toMatchObject({ again: true, pair: { id: a.pair.id } });
    expect(await pendingMisheardCount()).toBe(1);
  });

  it('takes the voice, then the meaning, and uploads pairs before answers', async () => {
    const sent: Array<{ pairs: MisheardPair[]; answers: unknown[] }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (url.endsWith('/prepare')) return reply({ voice: body.only === 'voice' ? 'v1' : null, english: body.only === 'english' ? 'He wants to sell books.' : null });
      sent.push(body);
      return reply({ accepted: [...body.pairs, ...body.answers].map((x: { id: string }) => x.id), rejected: [] });
    }));
    const { pair } = await keepMisheard(SENTENCE, '他想卖书。');
    expect(pair.voice).toBe('v1');
    expect((await misheardMeaning(pair))?.heard_english).toBe('He wants to sell books.');
    await recordMisheardAnswer({ pair_id: pair.id, played: 'said', picked: 'heard', replays: 1, where: 'compare' });
    await flushMisheard();
    expect(sent.map((s) => [s.pairs.length, s.answers.length])).toEqual([[1, 0], [0, 1]]);
    expect(sent[0].pairs[0]).not.toHaveProperty('unsent');
    expect(await pendingMisheardCount()).toBe(0);
  });

  it('a pair changed while it was on its way goes again', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const { pair } = await keepMisheard(SENTENCE, '他想卖书。');
    const versions: boolean[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { pairs: MisheardPair[] };
      versions.push(body.pairs[0].deleted);
      if (versions.length === 1) await removeMisheard(pair.id, true);
      return reply({ accepted: [pair.id], rejected: [] });
    }));
    await flushMisheard();
    expect(versions).toEqual([false, true]);
    expect((await loadMisheard()).pairs).toEqual([]);
  });

  it("takes the server's list but keeps what is waiting here", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const { pair } = await keepMisheard(SENTENCE, '他想卖书。');
    await removeMisheard(pair.id, true);
    const other = { ...pair, id: 'other', heard: '他先买书。' };
    vi.stubGlobal('fetch', vi.fn(async () => reply({ pairs: [pair, other], answers: [{ id: 'x', pair_id: 'other', answered_at: 1, played: 'said', picked: 'said', replays: 0, where: 'practice' }] })));
    expect(await pullMisheard()).toBe(true);
    const list = await loadMisheard();
    expect(list.pairs.map((p) => p.id)).toEqual(['other']);
    expect(list.answers).toHaveLength(1);
  });
});
