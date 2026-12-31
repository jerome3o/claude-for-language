/**
 * New recordings for "Which one is it?" (services/misheardTakes.ts; docs/TONES.md): a stock of unheard ones per sentence,
 * no recording twice in a round or after it was heard while a new one can be made, a heard one only without a connection,
 * and the comparison's own clip when there is nothing else.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MisheardPair } from '@shared/misheard';
import { db } from '../db/database';
import { claimMisheardTake, dropOtherMisheardTakes, heardMisheardTake, releaseMisheardTake, stockMisheardTakes, type PlayedTake } from './misheardTakes';

const own = vi.hoisted(() => ({ clip: null as Blob | null }));
vi.mock('./ttsCache', async (orig) => ({ ...(await orig<typeof import('./ttsCache')>()), getTTSWithCache: vi.fn(async () => own.clip) }));

const PAIR: MisheardPair = { id: 'p', created_at: 1, updated_at: 1, said: '他想买书。', said_pinyin: 'a', said_english: null, heard: '他想卖书。', heard_pinyin: 'b', heard_english: null, note_id: null, sentence_id: null, voice: 'own', deleted: false };
const VOICES = ['v1', 'v2', 'v3', 'v4'];
let asked: Array<{ text: string; avoid: string[]; ahead: boolean }>;
function server() {
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    asked.push(body);
    return new Response(JSON.stringify({ audio_base64: btoa(`clip ${asked.length}`), content_type: 'audio/mpeg', voice: VOICES.find((v) => !body.avoid.includes(v)) ?? 'v1' }), { status: 200 });
  }));
}
const down = () => vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));

describe('new recordings for each question', () => {
  beforeEach(async () => {
    asked = [];
    own.clip = null;
    await db.misheardTakes.clear();
    server();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps three unheard of each sentence, in different voices, and makes no more than that', async () => {
    await stockMisheardTakes([PAIR]);
    expect(asked.map((a) => a.text).sort()).toEqual([PAIR.said, PAIR.said, PAIR.said, PAIR.heard, PAIR.heard, PAIR.heard].sort());
    expect(asked.every((a) => a.ahead)).toBe(true);
    const said = await db.misheardTakes.where('key').equals('p:said').toArray();
    expect(new Set(said.map((t) => t.voice)).size).toBe(3);
    await stockMisheardTakes([PAIR]);
    expect(asked).toHaveLength(6);
  });

  it('never plays one twice: claimed ones are skipped, heard ones too, and past the stock a new one is made', async () => {
    await stockMisheardTakes([PAIR]);
    const seen = new Set<string>();
    let last: PlayedTake | null = null;
    for (let i = 0; i < 7; i++) {
      const take: PlayedTake = (await claimMisheardTake(PAIR, 'said', last?.voice ?? null))!;
      expect(take.id).toBeTruthy();
      expect(seen.has(take.id!)).toBe(false);
      seen.add(take.id!);
      await heardMisheardTake(take);
      releaseMisheardTake(take);
      last = take;
    }
    expect(asked.filter((a) => a.text === PAIR.said)).toHaveLength(7);
    expect((await db.misheardTakes.where('key').equals('p:said').toArray()).length).toBeLessThanOrEqual(4);
  });

  it('without a connection: what is ready, then the one heard longest ago, then the clip of the comparison', async () => {
    down();
    own.clip = new Blob(['own']);
    expect(await claimMisheardTake(PAIR, 'heard', null)).toMatchObject({ id: null, voice: 'own' });
    server();
    const a = (await claimMisheardTake(PAIR, 'heard', null))!;
    await heardMisheardTake(a);
    releaseMisheardTake(a);
    down();
    expect((await claimMisheardTake(PAIR, 'heard', null))?.id).toBe(a.id);
    releaseMisheardTake(a);
  });

  it('a removed pair takes its recordings with it', async () => {
    await stockMisheardTakes([PAIR]);
    await dropOtherMisheardTakes([]);
    expect(await db.misheardTakes.count()).toBe(0);
  });
});
