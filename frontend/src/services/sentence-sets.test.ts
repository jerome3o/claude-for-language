import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getLocalNoteSentences,
  getLocalSentenceCounts,
  putLocalNoteSentences,
  clearLocalNoteSentences,
  syncSentenceSets,
  resetSentenceSetSyncCursor,
  topUpSentenceSets,
  getSentenceExplanation,
  getTextExplanation,
  TEXT_EXPLANATION_VERSION,
  getSentenceTranslation,
  cachedSentenceTranslation,
  getNoteSentenceRows,
  ensureSentenceSetForNote,
  getLocalSentenceSetStats,
  awaitSentenceAudio,
  SENTENCE_AUDIO_POLLS,
  topUpProductionSentences,
  remakeSentenceAudio,
} from './sentence-sets';
import { db, LocalNote, LocalCard } from '../db/database';
import { NoteSentence } from '../types';

function makeSentence(overrides: Partial<NoteSentence> = {}): NoteSentence {
  return {
    id: overrides.id ?? `s-${Math.random().toString(36).slice(2, 8)}`,
    note_id: 'note-1',
    position: 0,
    hanzi: '我明白了。',
    pinyin: 'Wǒ míngbai le.',
    translation: 'I understand.',
    audio_url: null,
    focus: 'core',
    focus_note: null,
    explanation: null,
    created_at: '2026-08-01T00:00:00.000Z',
    updated_at: '2026-08-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeNote(id: string): LocalNote {
  return {
    id,
    deck_id: 'deck-1',
    hanzi: '明白',
    pinyin: 'míngbai',
    english: 'to understand',
    audio_url: null,
    audio_provider: null,
    fun_facts: null,
    context: null,
    sentence_clue: null,
    sentence_clue_pinyin: null,
    sentence_clue_translation: null,
    sentence_clue_audio_url: null,
    multiple_choice_options: null,
    pinyin_only: 0,
    alternatives: null,
    created_at: '2026-08-01T00:00:00.000Z',
    updated_at: '2026-08-01T00:00:00.000Z',
    _synced_at: Date.now(),
  } as LocalNote;
}

function mockChanges(sentences: NoteSentence[], serverTime = '2026-08-02T00:00:00.000Z', noteIds?: string[]) {
  return vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/sentences/changes')) {
        return new Response(JSON.stringify({ sentences, server_time: serverTime, ...(noteIds ? { note_ids: noteIds } : {}) }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    })
  );
}

beforeEach(() => {
  localStorage.clear();
  resetSentenceSetSyncCursor();
});

describe('local sentence storage', () => {
  it('returns a note\'s sentences ordered by position', async () => {
    await putLocalNoteSentences('note-1', [
      makeSentence({ id: 'b', position: 2, hanzi: '第三' }),
      makeSentence({ id: 'a', position: 0, hanzi: '第一' }),
      makeSentence({ id: 'c', position: 1, hanzi: '第二' }),
    ]);

    const rows = await getLocalNoteSentences('note-1');
    expect(rows.map((r) => r.hanzi)).toEqual(['第一', '第二', '第三']);
  });

  it('replaces the whole set rather than merging', async () => {
    await putLocalNoteSentences('note-1', [
      makeSentence({ id: 'old-1', position: 0 }),
      makeSentence({ id: 'old-2', position: 1 }),
    ]);
    await putLocalNoteSentences('note-1', [makeSentence({ id: 'new-1', position: 0 })]);

    const rows = await getLocalNoteSentences('note-1');
    expect(rows.map((r) => r.id)).toEqual(['new-1']);
  });

  it('leaves other notes alone', async () => {
    await putLocalNoteSentences('note-1', [makeSentence({ id: 'a' })]);
    await putLocalNoteSentences('note-2', [makeSentence({ id: 'b', note_id: 'note-2' })]);

    await clearLocalNoteSentences('note-1');

    expect(await getLocalNoteSentences('note-1')).toHaveLength(0);
    expect(await getLocalNoteSentences('note-2')).toHaveLength(1);
  });

  it('counts sentences per note, and the natural ones apart', async () => {
    await putLocalNoteSentences('note-1', [
      makeSentence({ id: 'a', position: 0 }),
      makeSentence({ id: 'b', position: 1, focus: 'contrast' }),
      makeSentence({ id: 'd', position: 2, focus: 'shared_character' }),
      makeSentence({ id: 'e', position: 3, focus: 'collocation' }),
    ]);
    await putLocalNoteSentences('note-2', [makeSentence({ id: 'c', note_id: 'note-2' })]);

    const counts = await getLocalSentenceCounts(['note-1', 'note-2', 'note-3']);
    expect(counts.get('note-1')).toEqual({ total: 4, natural: 2 });
    expect(counts.get('note-2')).toEqual({ total: 1, natural: 1 });
    expect(counts.has('note-3')).toBe(false);
  });

  it('summarises what this device holds', async () => {
    await putLocalNoteSentences('note-1', [
      makeSentence({ id: 'a', position: 0 }),
      makeSentence({ id: 'b', position: 1 }),
    ]);
    await putLocalNoteSentences('note-2', [makeSentence({ id: 'c', note_id: 'note-2' })]);

    const stats = await getLocalSentenceSetStats();
    expect(stats.sentences).toBe(3);
    expect(stats.notes).toBe(2);
    expect(stats.last_sync).toBeNull();
  });

  it('reports the last sync time once a sync has run', async () => {
    mockChanges([makeSentence({ id: 'a' })], '2026-08-09T00:00:00.000Z');
    await db.notes.put(makeNote('note-1'));
    await syncSentenceSets();

    const stats = await getLocalSentenceSetStats();
    expect(stats.last_sync).toBe('2026-08-09T00:00:00.000Z');
  });
});

describe('syncSentenceSets', () => {
  it('stores downloaded sentences and records the cursor', async () => {
    await db.notes.put(makeNote('note-1'));
    mockChanges([
      makeSentence({ id: 'a', position: 0, hanzi: '第一' }),
      makeSentence({ id: 'b', position: 1, hanzi: '第二' }),
    ]);

    const result = await syncSentenceSets();

    expect(result.synced).toBe(2);
    expect((await getLocalNoteSentences('note-1')).map((r) => r.hanzi)).toEqual(['第一', '第二']);
    expect(localStorage.getItem('sentenceSetsLastSync')).toBe('2026-08-02T00:00:00.000Z');
  });

  it('sends the stored cursor on the next run', async () => {
    await db.notes.put(makeNote('note-1'));
    mockChanges([]);
    await syncSentenceSets();
    await syncSentenceSets();

    const calls = (globalThis.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls;
    expect(String(calls[0][0])).not.toContain('since=');
    expect(String(calls[1][0])).toContain('since=2026-08-02');
  });

  it('replaces a note\'s set wholesale, dropping rows the server no longer has', async () => {
    await db.notes.put(makeNote('note-1'));
    await putLocalNoteSentences('note-1', [
      makeSentence({ id: 'old-1', position: 0 }),
      makeSentence({ id: 'old-2', position: 1 }),
      makeSentence({ id: 'old-3', position: 2 }),
    ]);

    mockChanges([makeSentence({ id: 'fresh', position: 0, hanzi: '新句子' })]);
    await syncSentenceSets();

    const rows = await getLocalNoteSentences('note-1');
    expect(rows.map((r) => r.id)).toEqual(['fresh']);
  });

  it('only touches notes present in the response', async () => {
    await db.notes.bulkPut([makeNote('note-1'), makeNote('note-2')]);
    await putLocalNoteSentences('note-2', [makeSentence({ id: 'keep', note_id: 'note-2' })]);
    localStorage.setItem('sentenceSetsLastSync', '2026-08-01T00:00:00.000Z');

    mockChanges([makeSentence({ id: 'fresh', note_id: 'note-1' })]);
    await syncSentenceSets();

    expect((await getLocalNoteSentences('note-2')).map((r) => r.id)).toEqual(['keep']);
  });

  it('a full dump replaces everything this device held', async () => {
    await db.notes.bulkPut([makeNote('note-1'), makeNote('note-2')]);
    await putLocalNoteSentences('note-2', [makeSentence({ id: 'stale', note_id: 'note-2' })]);
    mockChanges([makeSentence({ id: 'fresh', note_id: 'note-1' })]);
    await syncSentenceSets();
    expect(await getLocalNoteSentences('note-2')).toEqual([]);
    expect((await getLocalNoteSentences('note-1')).map((r) => r.id)).toEqual(['fresh']);
  });

  it('replaces every note the server lists, one left with no rows included (a removed card sentence)', async () => {
    await db.notes.bulkPut([makeNote('note-1'), makeNote('note-2')]);
    await putLocalNoteSentences('note-1', [makeSentence({ id: 'note-1-card', is_card: 1, position: -1 }), makeSentence({ id: 's1' })]);
    await putLocalNoteSentences('note-2', [makeSentence({ id: 'note-2-card', note_id: 'note-2', is_card: 1, position: -1 })]);
    localStorage.setItem('sentenceSetsLastSync', '2026-08-01T00:00:00.000Z');
    mockChanges([makeSentence({ id: 's1' })], '2026-08-03T00:00:00.000Z', ['note-1', 'note-2']);
    await syncSentenceSets();
    expect((await getLocalNoteSentences('note-1')).map((r) => r.id)).toEqual(['s1']);
    expect(await getLocalNoteSentences('note-2')).toEqual([]);
  });

  it('keeps the card row flag', async () => {
    await db.notes.put(makeNote('note-1'));
    mockChanges([makeSentence({ id: 'note-1-card', is_card: 1, position: -1, hanzi: '我去银行。' }), makeSentence({ id: 's1' })]);
    await syncSentenceSets();
    const rows = await getLocalNoteSentences('note-1');
    expect(rows.map((r) => [r.id, r.is_card])).toEqual([['note-1-card', 1], ['s1', 0]]);
  });

  it('prunes sentences whose note no longer exists locally', async () => {
    await db.notes.put(makeNote('note-1'));
    await putLocalNoteSentences('note-gone', [
      makeSentence({ id: 'orphan', note_id: 'note-gone' }),
    ]);

    mockChanges([]);
    await syncSentenceSets();

    expect(await getLocalNoteSentences('note-gone')).toHaveLength(0);
  });

  it('downloads page by page and keeps the FIRST page\'s server time as the cursor', async () => {
    await db.notes.bulkPut([makeNote('note-1'), makeNote('note-2'), makeNote('note-3')]);
    await putLocalNoteSentences('note-3', [makeSentence({ id: 'stale', note_id: 'note-3' })]);
    const pages: Record<string, unknown> = {
      first: { sentences: [makeSentence({ id: 'a', note_id: 'note-1' })], note_ids: ['note-1'], next: 'note-1', server_time: '2026-12-14T10:00:00.000Z' },
      'note-1': { sentences: [makeSentence({ id: 'b', note_id: 'note-2' })], note_ids: ['note-2'], next: null, server_time: '2026-12-14T10:00:05.000Z' },
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://x');
      return new Response(JSON.stringify(pages[url.searchParams.get('after') ?? 'first']), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    expect((await syncSentenceSets()).synced).toBe(2);
    const urls = fetchMock.mock.calls.map((c) => new URL(String(c[0]), 'http://x'));
    expect(urls.map((u) => u.searchParams.get('after'))).toEqual([null, 'note-1']);
    expect(urls.every((u) => u.searchParams.get('limit') === '150' && !u.searchParams.has('since'))).toBe(true);
    // A full download: the first page cleared the device, the second page did not undo the first.
    expect((await getLocalNoteSentences('note-1')).map((r) => r.id)).toEqual(['a']);
    expect((await getLocalNoteSentences('note-2')).map((r) => r.id)).toEqual(['b']);
    expect(await getLocalNoteSentences('note-3')).toEqual([]);
    expect(localStorage.getItem('sentenceSetsLastSync')).toBe('2026-12-14T10:00:00.000Z');
  });

  it('a run cut off between pages keeps the old cursor (the next run starts again)', async () => {
    await db.notes.put(makeNote('note-1'));
    localStorage.setItem('sentenceSetsLastSync', '2026-12-01T00:00:00.000Z');
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      n += 1;
      if (n > 1) return new Response('nope', { status: 500 });
      return new Response(JSON.stringify({ sentences: [makeSentence({ id: 'a' })], note_ids: ['note-1'], next: 'note-1', server_time: '2026-12-14T10:00:00.000Z' }), { status: 200 });
    }));
    await expect(syncSentenceSets()).rejects.toThrow();
    expect(localStorage.getItem('sentenceSetsLastSync')).toBe('2026-12-01T00:00:00.000Z');
  });

  it('leaves local data untouched when the request fails', async () => {
    await db.notes.put(makeNote('note-1'));
    await putLocalNoteSentences('note-1', [makeSentence({ id: 'local' })]);

    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));

    await expect(syncSentenceSets()).rejects.toThrow();
    expect((await getLocalNoteSentences('note-1')).map((r) => r.id)).toEqual(['local']);
    expect(localStorage.getItem('sentenceSetsLastSync')).toBeNull();
  });
});

describe('topUpSentenceSets', () => {
  function makeCard(id: string, noteId: string, dueTimestamp: number | null, queue = 2): LocalCard {
    return {
      id,
      note_id: noteId,
      deck_id: 'deck-1',
      card_type: 'hanzi_to_meaning',
      queue,
      stability: 1,
      difficulty: 5,
      lapses: 0,
      learning_step: 0,
      ease_factor: 2.5,
      interval: 1,
      repetitions: 1,
      next_review_at: null,
      due_timestamp: dueTimestamp,
      created_at: '2026-08-01T00:00:00.000Z',
      updated_at: '2026-08-01T00:00:00.000Z',
      _synced_at: Date.now(),
    } as LocalCard;
  }

  function mockPrefetch() {
    return vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/sentences/prefetch')) {
          const body = JSON.parse(String(init?.body ?? '{}'));
          return new Response(
            JSON.stringify({ queued: body.note_ids?.length ?? 0, remaining: 0, echo: body }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        throw new Error(`Unexpected fetch: ${url}`);
      })
    );
  }

  function sentNoteIds(): string[] {
    const calls = (globalThis.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls;
    const init = calls[0][1] as RequestInit;
    return JSON.parse(String(init.body)).note_ids as string[];
  }

  it('prioritises the notes whose cards are due soonest', async () => {
    const now = Date.now();
    await db.cards.bulkPut([
      makeCard('c-late', 'note-late', now + 60 * 60 * 1000),
      makeCard('c-overdue', 'note-overdue', now - 60 * 60 * 1000),
      makeCard('c-mid', 'note-mid', now + 10 * 60 * 1000),
    ]);
    mockPrefetch();

    await topUpSentenceSets();

    expect(sentNoteIds()).toEqual(['note-overdue', 'note-mid', 'note-late']);
  });

  it('lists each note once even when several of its cards are due', async () => {
    const now = Date.now();
    await db.cards.bulkPut([
      makeCard('c-1', 'note-1', now - 1000),
      makeCard('c-2', 'note-1', now - 500),
      makeCard('c-3', 'note-2', now - 100),
    ]);
    mockPrefetch();

    await topUpSentenceSets();

    expect(sentNoteIds()).toEqual(['note-1', 'note-2']);
  });

  it('falls back to new cards when nothing is due', async () => {
    await db.cards.put(makeCard('c-new', 'note-new', null, 0));
    mockPrefetch();

    await topUpSentenceSets();

    expect(sentNoteIds()).toEqual(['note-new']);
  });

  it('throttles repeat runs', async () => {
    await db.cards.put(makeCard('c-1', 'note-1', Date.now()));
    mockPrefetch();

    const first = await topUpSentenceSets();
    const second = await topUpSentenceSets();

    expect(first).not.toBeNull();
    expect(second).toBeNull();
    expect((globalThis.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls).toHaveLength(1);
  });

  it('does nothing when offline', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    mockPrefetch();

    expect(await topUpSentenceSets()).toBeNull();

    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });
});

describe('getSentenceExplanation', () => {
  it('returns the cached explanation without hitting the network', async () => {
    const explanation = {
      words: [{ hanzi: '明白', pinyin: 'míngbai', gloss: 'understand' }],
      construction: 'Subject + verb + 了.',
    };
    await putLocalNoteSentences('note-1', [
      makeSentence({ id: 's-1', explanation: JSON.stringify(explanation) }),
    ]);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('should not fetch'); }));

    expect(await getSentenceExplanation('s-1')).toEqual(explanation);
  });

  it('fetches and caches on the local row when not yet explained', async () => {
    await putLocalNoteSentences('note-1', [makeSentence({ id: 's-2' })]);
    const explanation = {
      words: [{ hanzi: '我', pinyin: 'wǒ', gloss: 'I' }],
      construction: 'Topic-comment.',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ explanation }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );

    expect(await getSentenceExplanation('s-2')).toEqual(explanation);

    const row = await db.noteSentences.get('s-2');
    expect(JSON.parse(row!.explanation!)).toEqual(explanation);
  });

  it('uses a breakdown held for the same text (the card sentence explained before it was a row), offline', async () => {
    const explanation = { words: [{ hanzi: '银行', pinyin: 'yínháng', gloss: 'bank' }], construction: 'Topic-comment.' };
    await putLocalNoteSentences('note-1', [makeSentence({ id: 'note-1-card', hanzi: '我去银行。' })]);
    await db.sentenceTextExplanations.put({ key: '我去银行。', explanation: JSON.stringify(explanation), cached_at: Date.now(), v: TEXT_EXPLANATION_VERSION });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('should not fetch'); }));

    expect(await getSentenceExplanation('note-1-card', '我去银行。')).toEqual(explanation);
    // …and it is the row's from now on.
    expect(JSON.parse((await db.noteSentences.get('note-1-card'))!.explanation!)).toEqual(explanation);
  });

  it('a breakdown kept before the pinyin check (no version) is refetched online, used only when the fetch fails', async () => {
    const old = { words: [{ hanzi: '扔掉', pinyin: 'zhuāngdiào', gloss: 'throw away' }], construction: '.' };
    const fresh = { words: [{ hanzi: '扔掉', pinyin: 'rēngdiào', gloss: 'throw away' }], construction: '.' };
    await putLocalNoteSentences('note-1', [makeSentence({ id: 's-9', hanzi: '扔掉吧。' })]);
    await db.sentenceTextExplanations.put({ key: '扔掉吧。', explanation: JSON.stringify(old), cached_at: Date.now() });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ explanation: fresh }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
    expect(await getSentenceExplanation('s-9', '扔掉吧。')).toEqual(fresh);

    await putLocalNoteSentences('note-1', [makeSentence({ id: 's-10', hanzi: '扔掉吧。' })]);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await getSentenceExplanation('s-10', '扔掉吧。')).toEqual(old);
  });

  it('regenerates when the cached explanation is corrupt', async () => {
    await putLocalNoteSentences('note-1', [makeSentence({ id: 's-3', explanation: 'not json' })]);
    const explanation = { words: [{ hanzi: '好', pinyin: 'hǎo', gloss: 'good' }], construction: '.' };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ explanation }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );

    expect(await getSentenceExplanation('s-3')).toEqual(explanation);
  });
});

describe('getTextExplanation', () => {
  const sentence = { hanzi: '我明白了。', pinyin: 'Wǒ míngbai le.', translation: 'I understand.' };
  const explanation = {
    words: [{ hanzi: '明白', pinyin: 'míngbai', gloss: 'understand' }],
    construction: 'Verb + 了 for a change of state.',
  };

  function mockExplainText() {
    return vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/api/sentences/explain-text')) {
          return new Response(JSON.stringify({ explanation }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        throw new Error(`Unexpected fetch: ${input}`);
      })
    );
  }

  it('fetches and caches by sentence text', async () => {
    mockExplainText();

    expect(await getTextExplanation(sentence)).toEqual(explanation);

    const cached = await db.sentenceTextExplanations.get(sentence.hanzi);
    expect(JSON.parse(cached!.explanation)).toEqual(explanation);
  });

  it('serves the second look from the cache', async () => {
    mockExplainText();
    await getTextExplanation(sentence);
    await getTextExplanation(sentence);

    expect((globalThis.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls).toHaveLength(1);
  });

  it('treats a different sentence as a different key', async () => {
    mockExplainText();
    await getTextExplanation(sentence);
    await getTextExplanation({ ...sentence, hanzi: '他明白了。' });

    expect((globalThis.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls).toHaveLength(2);
  });

  it('stamps the cache version and refetches a breakdown cached before it', async () => {
    mockExplainText();
    await db.sentenceTextExplanations.put({ key: sentence.hanzi, explanation: JSON.stringify({ words: [], construction: 'old' }), cached_at: 1 });
    expect(await getTextExplanation(sentence)).toEqual(explanation);
    expect((await db.sentenceTextExplanations.get(sentence.hanzi))!.v).toBe(TEXT_EXPLANATION_VERSION);
  });

  it('refetches when the cached value is corrupt', async () => {
    await db.sentenceTextExplanations.put({
      key: sentence.hanzi,
      explanation: 'not json',
      cached_at: Date.now(),
    });
    mockExplainText();

    expect(await getTextExplanation(sentence)).toEqual(explanation);
  });
});

describe('the card sentence as a row', () => {
  it('is made from the cached note while the device has no row for it (synced before the migration)', async () => {
    await putLocalNoteSentences('note-1', [makeSentence({ id: 's1', hanzi: '他明白了。' })]);
    const rows = await getNoteSentenceRows('note-1', {
      id: 'note-1', sentence_clue: '我明白了。', sentence_clue_pinyin: 'Wǒ míngbai le.', sentence_clue_translation: null, sentence_clue_audio_url: 'generated/c.mp3',
    });
    expect(rows.map((r) => [r.id, r.hanzi, r.is_card])).toEqual([['note-1-card', '我明白了。', 1], ['s1', '他明白了。', 0]]);
    expect(rows[0].audio_url).toBe('generated/c.mp3');
  });

  it('clearing the set on the device keeps the card row', async () => {
    await putLocalNoteSentences('note-1', [makeSentence({ id: 'note-1-card', is_card: 1, position: -1 }), makeSentence({ id: 's1' })]);
    await clearLocalNoteSentences('note-1');
    expect((await getLocalNoteSentences('note-1')).map((r) => r.id)).toEqual(['note-1-card']);
  });
});

describe('getSentenceTranslation', () => {
  const breakdown = {
    words: [{ hanzi: '服务员', pinyin: 'fúwùyuán', gloss: 'waiter' }],
    construction: '要 + verb: want to.',
    translation: "Waiter, we'd like to order.",
  };

  function mockExplain(body: object = { explanation: breakdown }) {
    return vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (/\/api\/sentences\/[^/]+\/translate/.test(String(input))) {
          const translation = (body as { explanation?: { translation?: string } }).explanation?.translation;
          return new Response(JSON.stringify({ translation: translation ?? '' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        throw new Error(`Unexpected fetch: ${input}`);
      })
    );
  }
  const fetchCalls = () => (globalThis.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.length;

  it('a row without English gets its line once, kept on the row (not the breakdown)', async () => {
    await putLocalNoteSentences('note-1', [makeSentence({ id: 'note-1-card', is_card: 1, translation: null, hanzi: '服务员，我们要点菜。' })]);
    mockExplain();
    expect(await getSentenceTranslation({ id: 'note-1-card', translation: null })).toBe("Waiter, we'd like to order.");
    expect(fetchCalls()).toBe(1);
    // Offline later: it is on the row.
    const row = (await getLocalNoteSentences('note-1'))[0];
    expect(row.translation).toBe("Waiter, we'd like to order.");
    expect(row.explanation).toBeNull();
    expect(cachedSentenceTranslation(row)).toBe("Waiter, we'd like to order.");
    expect(await getSentenceTranslation(row)).toBe("Waiter, we'd like to order.");
    expect(fetchCalls()).toBe(1);
  });

  it('uses a breakdown the row already holds, without a request', async () => {
    mockExplain();
    expect(await getSentenceTranslation({ id: 'x', translation: null, explanation: JSON.stringify(breakdown) })).toBe("Waiter, we'd like to order.");
    expect(fetchCalls()).toBe(0);
  });

  it('fails when the answer has no translation', async () => {
    await putLocalNoteSentences('note-1', [makeSentence({ id: 'r1', translation: null })]);
    mockExplain({ explanation: { words: breakdown.words, construction: '' } });
    await expect(getSentenceTranslation({ id: 'r1', translation: null })).rejects.toThrow();
  });
});

describe('ensureSentenceSetForNote', () => {
  const generated = [
    { ...makeSentence({ id: 'g1', position: 0, hanzi: '第一句' }) },
    { ...makeSentence({ id: 'g2', position: 1, hanzi: '第二句' }) },
  ];

  function mockGenerate() {
    return vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/sentences/generate')) {
          return new Response(JSON.stringify({ sentences: generated }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        throw new Error(`Unexpected fetch: ${input}`);
      })
    );
  }

  function fetchCalls(): number {
    return (globalThis.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.length;
  }

  it('generates and stores a set for a note that has none', async () => {
    mockGenerate();

    await ensureSentenceSetForNote('note-fail-1');

    expect((await getLocalNoteSentences('note-fail-1')).map((r) => r.hanzi)).toEqual([
      '第一句',
      '第二句',
    ]);
  });

  it('does nothing when the note already has a set', async () => {
    await putLocalNoteSentences('note-has-set', [makeSentence({ id: 'existing' })]);
    mockGenerate();

    await ensureSentenceSetForNote('note-has-set');

    expect(fetchCalls()).toBe(0);
    expect((await getLocalNoteSentences('note-has-set')).map((r) => r.id)).toEqual(['existing']);
  });

  it('only starts one generation per note, however many times it is failed', async () => {
    mockGenerate();

    await ensureSentenceSetForNote('note-repeat');
    await ensureSentenceSetForNote('note-repeat');
    await ensureSentenceSetForNote('note-repeat');

    expect(fetchCalls()).toBe(1);
  });

  it('does nothing when offline', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    mockGenerate();

    await ensureSentenceSetForNote('note-offline');

    expect(fetchCalls()).toBe(0);
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  it('swallows failures and lets a later attempt retry', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));

    await expect(ensureSentenceSetForNote('note-retry')).resolves.toBeUndefined();
    expect(fetchCalls()).toBe(1);

    mockGenerate();
    await ensureSentenceSetForNote('note-retry');
    expect((await getLocalNoteSentences('note-retry'))).toHaveLength(2);
  });
});

describe('awaitSentenceAudio — ▶ on a row whose clip is still being made', () => {
  const noSleep = () => Promise.resolve();
  const asker = (answers: Array<string | 'coming' | null | Error>) => {
    let i = 0;
    return async () => {
      const a = i < answers.length ? answers[i] : 'coming';
      i++;
      if (a instanceof Error) throw a;
      return a;
    };
  };

  it('plays the clip as soon as it is there', async () => {
    const onComing = vi.fn();
    expect(await awaitSentenceAudio(asker(['generated/s1.mp3']), { onComing, sleep: noSleep })).toEqual({ kind: 'ready', url: 'generated/s1.mp3' });
    expect(onComing).not.toHaveBeenCalled();
  });

  it('says "Audio coming…" while queued, then plays it', async () => {
    const onComing = vi.fn();
    expect(await awaitSentenceAudio(asker(['coming', 'coming', 'generated/s1.mp3']), { onComing, sleep: noSleep })).toEqual({ kind: 'ready', url: 'generated/s1.mp3' });
    expect(onComing).toHaveBeenCalledTimes(2);
  });

  it('falls back to the device voice when it cannot be made or the ask fails', async () => {
    expect(await awaitSentenceAudio(asker([null]), { sleep: noSleep })).toEqual({ kind: 'unavailable' });
    expect(await awaitSentenceAudio(asker(['coming', new Error('offline')]), { sleep: noSleep })).toEqual({ kind: 'unavailable' });
  });

  it('gives up quietly after the last poll, and stops when the card changed', async () => {
    const ask = vi.fn(asker([]));
    expect(await awaitSentenceAudio(ask, { sleep: noSleep })).toEqual({ kind: 'still_coming' });
    expect(ask).toHaveBeenCalledTimes(SENTENCE_AUDIO_POLLS);
    let moved = false;
    expect(await awaitSentenceAudio(asker(['coming', 'coming']), { sleep: async () => { moved = true; }, stopped: () => moved })).toEqual({ kind: 'stopped' });
  });
});

describe('topUpProductionSentences ("Or say a sentence" ahead of time)', () => {
  it('asks for more for the words that would offer fewer than four English examples, one post', async () => {
    const posts: Array<{ note_ids: string[]; reason: string; counts: Record<string, number> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/sentences/top-up')) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        posts.push(body);
        return new Response(JSON.stringify({ queued: body.note_ids.length, note_ids: body.note_ids }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }));
    localStorage.removeItem('sentence-round-topups-v2');
    // few: the card sentence + one set row → 2 examples; enough: four set rows; sentence: a sentence note (no examples).
    await db.notes.bulkPut([
      { ...makeNote('pn-few'), sentence_clue: '我明白你的意思。', sentence_clue_translation: 'I understand what you mean.' },
      makeNote('pn-enough'),
      { ...makeNote('pn-sentence'), hanzi: '我明白你的意思。' },
    ]);
    await putLocalNoteSentences('pn-few', [makeSentence({ id: 'pf-1', note_id: 'pn-few' })]);
    await putLocalNoteSentences('pn-enough', ['我明白了。', '你明白吗？', '他不明白。', '我终于明白了。'].map((hanzi, i) =>
      makeSentence({ id: `pe-${i}`, note_id: 'pn-enough', position: i, hanzi, translation: `English ${i}` })));
    const asked = await topUpProductionSentences(['pn-few', 'pn-enough', 'pn-sentence', 'pn-missing']);
    expect(asked).toBe(1);
    expect(posts).toEqual([{ note_ids: ['pn-few'], reason: 'production', counts: { 'pn-few': 5 } }]);
    // Asked a moment ago: not again.
    expect(await topUpProductionSentences(['pn-few'])).toBe(0);
    vi.unstubAllGlobals();
  });
});

describe('remakeSentenceAudio (🔁 New audio)', () => {
  it('ready: the new key goes on the device row (and the card sentence\'s note), is cached, and the old cached copy is dropped', async () => {
    const audio = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mpeg' });
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      asked.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.includes('/api/sentences/note-9-card/regenerate-audio')) {
        return new Response(JSON.stringify({ status: 'ready', audio_url: 'generated/note-9-sentence_new.mp3' }), { status: 200 });
      }
      if (url.includes('generated/note-9-sentence_new.mp3')) return new Response(audio, { status: 200 });
      throw new Error(`Unexpected fetch: ${url}`);
    }));
    await db.notes.put({ ...makeNote('note-9'), sentence_clue: '没有咖啡了，他只好喝茶。', sentence_clue_audio_url: 'generated/note-9-sentence_old.mp3' });
    await putLocalNoteSentences('note-9', [makeSentence({ id: 'note-9-card', note_id: 'note-9', hanzi: '没有咖啡了，他只好喝茶。', audio_url: 'generated/note-9-sentence_old.mp3' })]);
    await db.cachedAudio.put({ key: 'generated/note-9-sentence_old.mp3', blob: audio, cached_at: 1 });
    const out = await remakeSentenceAudio({ id: 'note-9-card', audio_url: 'generated/note-9-sentence_old.mp3' });
    expect(out).toEqual({ kind: 'ready', url: 'generated/note-9-sentence_new.mp3' });
    expect((await db.noteSentences.get('note-9-card'))?.audio_url).toBe('generated/note-9-sentence_new.mp3');
    expect((await db.notes.get('note-9'))?.sentence_clue_audio_url).toBe('generated/note-9-sentence_new.mp3');
    expect(await db.cachedAudio.get('generated/note-9-sentence_new.mp3')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 0));
    expect(await db.cachedAudio.get('generated/note-9-sentence_old.mp3')).toBeUndefined();
    expect(asked[0]).toMatch(/^POST .*\/api\/sentences\/note-9-card\/regenerate-audio$/);
    vi.unstubAllGlobals();
  });

  it('busy (503), the hourly cap (429) and a failure (502) leave the row alone; offline asks nothing', async () => {
    await putLocalNoteSentences('note-8', [makeSentence({ id: 's8', note_id: 'note-8', audio_url: 'generated/s8.mp3' })]);
    for (const [status, kind] of [[503, 'busy'], [429, 'limited'], [502, 'failed']] as const) {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'nope' }), { status })));
      expect((await remakeSentenceAudio({ id: 's8', audio_url: 'generated/s8.mp3' })).kind).toBe(kind);
      expect((await db.noteSentences.get('s8'))?.audio_url).toBe('generated/s8.mp3');
    }
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(await remakeSentenceAudio({ id: 's8', audio_url: 'generated/s8.mp3' })).toEqual({ kind: 'offline' });
    expect(fetchSpy).not.toHaveBeenCalled();
    online.mockRestore();
    vi.unstubAllGlobals();
  });
});
