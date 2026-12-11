/**
 * 🎧 Tone ear's answer outbox (services/toneEar.ts; docs/TONES.md "Answers on the server"): an answer is kept on the
 * device and queued with no network call; the sync uploads the queue in batches and drops what the server took or
 * refused; offline / a server error keeps it; the answers kept before this are queued once, with their hanzi.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../db/database';
import { flushToneEarOutbox, pendingToneEarCount, queueLegacyToneAnswers, recordToneAnswer } from './toneEar';
import { toneLegacyAnswer, type ToneEarAnswer, type ToneResult } from '@shared/tones';

const T = Date.UTC(2026, 11, 10, 9, 0, 0);

function result(id: string, over: Partial<ToneResult> = {}): ToneResult {
  return { id, at: T, kind: 'word', itemKey: 'word:mai:n-buy', noteId: 'n-buy', groupKey: '买|卖', right: false, answer: 'mǎi', picked: 'mài', ...over };
}

function answerOf(r: ToneResult): ToneEarAnswer {
  return {
    ...toneLegacyAnswer(r, [], 'web'),
    legacy: false, mode: 'mix', hanzi: '买', replays: 1, slow: false, ms_to_answer: 1500, round_id: 'round-1', seed: 3, tz_offset_min: 780,
  };
}

function okFetch(rejected: string[] = []) {
  return vi.fn(async (_url: string, init: RequestInit) => {
    const ids = (JSON.parse(String(init.body)).answers as ToneEarAnswer[]).map((a) => a.id);
    return new Response(JSON.stringify({ accepted: ids.filter((x) => !rejected.includes(x)), stored: ids.length, rejected }), { status: 200 });
  });
}

const sentIds = (f: ReturnType<typeof okFetch>) => f.mock.calls.flatMap((c) => (JSON.parse(String((c[1] as RequestInit).body)).answers as ToneEarAnswer[]).map((a) => a.id));

describe('the tone ear answer outbox', () => {
  beforeEach(async () => {
    await Promise.all([db.toneEarOutbox.clear(), db.toneEarResults.clear(), db.notes.clear()]);
    localStorage.clear();
    // The legacy pass is covered on its own below.
    localStorage.setItem('tone-ear-legacy-queued-v1', 'done');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('queues an answer without the network and uploads it with the sync', async () => {
    const fetchMock = okFetch();
    vi.stubGlobal('fetch', fetchMock);
    const r = result('a1');
    await recordToneAnswer(r, answerOf(r));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await db.toneEarResults.get('a1')).toEqual(r);
    expect(await pendingToneEarCount()).toBe(1);

    const out = await flushToneEarOutbox();
    expect(out).toEqual({ sent: 1, remaining: 0 });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/api\/me\/tone-ear\/answers$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body)).answers[0]).toMatchObject({ id: 'a1', mode: 'mix', hanzi: '买', replays: 1, legacy: false });
    // The device's own history is untouched (the newest 300 still steer the rounds).
    expect(await db.toneEarResults.count()).toBe(1);
  });

  it('keeps the queue offline and on a server error; drops what the server refused', async () => {
    for (const id of ['b1', 'b2', 'b3']) await recordToneAnswer(result(id), answerOf(result(id, { at: T + Number(id[1]) })));
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await flushToneEarOutbox()).toEqual({ sent: 0, remaining: 3 });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    expect(await flushToneEarOutbox()).toEqual({ sent: 0, remaining: 3 });
    const fetchMock = okFetch(['b2']);
    vi.stubGlobal('fetch', fetchMock);
    expect(await flushToneEarOutbox()).toEqual({ sent: 2, remaining: 0 });
    expect(sentIds(fetchMock)).toEqual(['b1', 'b2', 'b3']);
  });

  it('uploads a big queue in batches, oldest first', async () => {
    await db.toneEarOutbox.bulkPut(Array.from({ length: 450 }, (_, i) => answerOf(result(`c${String(i).padStart(3, '0')}`, { at: T + i }))));
    const fetchMock = okFetch();
    vi.stubGlobal('fetch', fetchMock);
    expect(await flushToneEarOutbox()).toEqual({ sent: 450, remaining: 0 });
    expect(fetchMock.mock.calls.map((c) => JSON.parse(String((c[1] as RequestInit).body)).answers.length)).toEqual([200, 200, 50]);
    expect(sentIds(fetchMock)[0]).toBe('c000');
  });

  it('queues the answers kept before sync once, with the hanzi from his notes, never over a waiting full answer', async () => {
    localStorage.clear();
    await db.notes.bulkPut([
      { id: 'n-buy', deck_id: 'd', hanzi: '买', pinyin: 'mǎi', english: 'to buy' },
      { id: 'n-sell', deck_id: 'd', hanzi: '卖', pinyin: 'mài', english: 'to sell' },
    ] as never);
    await db.toneEarResults.bulkPut([result('old-1'), result('old-2', { right: true, picked: 'mǎi', at: T + 1 }), result('', { at: T + 2 })]);
    // An answer made after the update: in the results AND the outbox, with its full version.
    const fresh = result('new-1', { at: T + 3 });
    await recordToneAnswer(fresh, answerOf(fresh));

    expect(await queueLegacyToneAnswers()).toBe(3);
    const waiting = await db.toneEarOutbox.orderBy('answered_at').toArray();
    expect(waiting.map((a) => [a.id.startsWith('legacy-') ? 'legacy-…' : a.id, a.legacy])).toEqual([['old-1', true], ['old-2', true], ['legacy-…', true], ['new-1', false]]);
    expect(waiting[0]).toMatchObject({ hanzi: '买', english: 'to buy', picked_hanzi: '卖', picked_note_id: 'n-sell', mode: null, client: 'web' });
    expect(waiting[1]).toMatchObject({ picked_hanzi: '买', picked_note_id: 'n-buy', right: true });
    // Once: a second pass queues nothing.
    expect(await queueLegacyToneAnswers()).toBe(0);

    const fetchMock = okFetch();
    vi.stubGlobal('fetch', fetchMock);
    expect(await flushToneEarOutbox()).toEqual({ sent: 4, remaining: 0 });
    expect(sentIds(fetchMock)).toHaveLength(4);
  });
});
