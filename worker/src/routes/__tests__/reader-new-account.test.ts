/**
 * A graded reader for someone with no (or few) learned words, through the REAL worker on SQLite
 * (docs/READERS.md "Known words or the level's words"): POST /api/readers/generate with an empty / missing deck
 * list, the queue consumer, POST /api/readers/:id/retry, and what is stored. Found by a brand-new account: the ＋ Add
 * tab sends every deck on the device, which for them was `[]` — and the raw 400 text was what they saw.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stories = vi.hoisted(() => ({ calls: [] as unknown[][], fail: false }));
vi.mock('../../services/graded-reader', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/graded-reader')>()),
  generateStory: async (...args: unknown[]) => {
    stories.calls.push(args);
    if (stories.fail) throw new Error('overloaded');
    return {
      title_chinese: '小明去商店', title_english: 'Xiaoming goes to the shop', characters: {}, locations: {},
      pages: [{ content_chinese: '小明去商店。', content_pinyin: 'Xiǎomíng qù shāngdiàn.', content_english: 'Xiaoming goes to the shop.', image_prompt: 'A shop' }],
    };
  },
}));

// Word chips: only the E2E stand-in's; these tests never call the network.
vi.mock('../../services/reader-words', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/reader-words')>();
  return { ...actual, segmentReader: async (...args: Parameters<typeof actual.segmentReader>) => (args[3]?.client ? actual.segmentReader(...args) : []) };
});

import worker from '../../index';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import { createSession } from '../../services/auth';
import { resetCostGuard } from '../../middleware/cost-guard';
import { MIN_KNOWN_STORY_WORDS } from '../../services/story-words';
import type { Env, StoryGenerationMessage, VocabularyItem } from '../../types';

let db: SqliteD1;
let token: string;
let queued: StoryGenerationMessage[];
const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
const env = (extra: Partial<Env> = {}) => ({ DB: db, ANTHROPIC_API_KEY: 'k', STORY_QUEUE: { send: async (m: StoryGenerationMessage) => void queued.push(m) }, ...extra }) as unknown as Env;

const post = async (path: string, body?: unknown) => {
  const res = await worker.fetch(new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env(), ctx);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> & { id: string; error?: string } };
};

beforeEach(async () => {
  resetCostGuard();
  stories.calls.length = 0;
  stories.fail = false;
  queued = [];
  db = await createSqliteD1();
  db.raw.run("INSERT INTO users (id, email, name, role) VALUES ('u1', 'new@example.com', 'New', 'student')");
  token = (await createSession(db, 'u1')).id;
});

/** Run the queue consumer on everything queued. */
const runQueue = async (extra: Partial<Env> = {}) => {
  for (const body of queued.splice(0)) {
    await worker.queue({ queue: 'story-generation-queue', messages: [{ body, ack: () => {}, retry: () => {} }] } as never, env(extra), ctx);
  }
};

/** A deck with `learned` words learned and `fresh` words never studied. */
function deck(id: string, learned: number, fresh = 0) {
  db.raw.run('INSERT INTO decks (id, user_id, name) VALUES (?, ?, ?)', [id, 'u1', id]);
  for (let i = 0; i < learned + fresh; i++) {
    const note = `${id}-${i}`;
    db.raw.run('INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES (?, ?, ?, ?, ?)', [note, id, `${id}词${i}`, 'cí', `word ${i}`]);
    db.raw.run("INSERT INTO cards (id, note_id, card_type, interval) VALUES (?, ?, 'hanzi_to_meaning', ?)", [`c-${note}`, note, i < learned ? 5 : 0]);
  }
}

const reader = (id: string) => {
  const r = db.rows<{ source_deck_ids: string; vocabulary_used: string; status: string; title_english: string }>(
    'SELECT source_deck_ids, vocabulary_used, status, title_english FROM graded_readers WHERE id = ?', [id])[0];
  return { ...r, decks: JSON.parse(r.source_deck_ids) as string[], words: JSON.parse(r.vocabulary_used) as VocabularyItem[] };
};
/** What the story generator was asked. */
const asked = (i = 0) => {
  const [, vocabulary, topic, difficulty, options] = stories.calls[i] as [string, VocabularyItem[], string | undefined, string, { words: string; targetVocabulary?: VocabularyItem[] }];
  return { vocabulary, topic, difficulty, words: options.words, targets: options.targetVocabulary };
};

describe('POST /api/readers/generate on a brand-new account', () => {
  it.each([['[] (the ＋ Add tab of every installed version)', { deck_ids: [] }], ['missing', {}], ['null', { deck_ids: null }]])('deck_ids %s → a story at the level, about what they asked', async (_name, decks) => {
    const topic = 'anything, but the vocab should support my first day at work';
    const res = await post('/api/readers/generate', { ...decks, topic, difficulty: 'elementary' });
    expect(res.body.error).toBeUndefined();
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'generating', difficulty_level: 'elementary', topic, vocabulary_used: [] });
    await runQueue();
    expect(asked()).toEqual({ vocabulary: [], topic, difficulty: 'elementary', words: 'level', targets: undefined });
    expect(reader(res.body.id)).toMatchObject({ status: 'ready', title_english: 'Xiaoming goes to the shop' });
  });

  it.each([['a string', 'd1'], ['numbers', [1, 2]], ['an object', { a: 1 }]])('deck_ids as %s is refused in plain words', async (_name, deck_ids) => {
    const res = await post('/api/readers/generate', { deck_ids });
    expect(res.status).toBe(400);
    expect(res.body.error).not.toMatch(/deck_ids|array/);
    expect(queued).toHaveLength(0);
  });

  it('a topic that is not text is refused', async () => {
    expect((await post('/api/readers/generate', { topic: { a: 1 } })).status).toBe(400);
  });

  it('E2E_TEST_MODE makes the stand-in story with its chips, and the glossary is the words of the story', async () => {
    const res = await post('/api/readers/generate', { deck_ids: [] });
    await runQueue({ E2E_TEST_MODE: 'true', GEMINI_API_KEY: 'test-key', IMAGE_QUEUE: { sendBatch: async () => { throw new Error('no pictures in E2E'); } } as never });
    expect(stories.calls).toHaveLength(0);
    const r = reader(res.body.id);
    expect(r.status).toBe('ready');
    expect(r.words.map((v) => v.hanzi)).toEqual(['今天', '是', '小美', '第一天', '上班', '她', '很', '早', '去', '公司', '里', '没有', '人', '想', '星期天']);
    expect(r.words[4]).toEqual({ hanzi: '上班', pinyin: 'shàngbān', english: 'go to work' });
  });
});

describe('few or many learned words', () => {
  it('decks but nothing learned: level, and the decks are remembered', async () => {
    deck('d1', 0, 20);
    const res = await post('/api/readers/generate', { deck_ids: ['d1'] });
    expect(res.status).toBe(201);
    await runQueue();
    expect(asked()).toMatchObject({ vocabulary: [], words: 'level' });
    expect(reader(res.body.id).decks).toEqual(['d1']);
  });

  it('a few learned words: level, with those words', async () => {
    deck('d1', 12, 20);
    await post('/api/readers/generate', { deck_ids: ['d1'] });
    await runQueue();
    expect(asked().words).toBe('level');
    expect(asked().vocabulary).toHaveLength(12);
  });

  it('plenty: only the learned words of the picked decks, exactly as before', async () => {
    deck('d1', MIN_KNOWN_STORY_WORDS, 10);
    deck('d2', 30);
    const res = await post('/api/readers/generate', { deck_ids: ['d1'], topic: 'a park' });
    await runQueue();
    expect(asked()).toMatchObject({ topic: 'a park', words: 'known' });
    expect(asked().vocabulary).toHaveLength(MIN_KNOWN_STORY_WORDS);
    expect(reader(res.body.id).words).toHaveLength(MIN_KNOWN_STORY_WORDS);
    // A small deck picked by someone who knows plenty: still from that deck alone.
    await post('/api/readers/generate', { deck_ids: ['d2'] });
    await runQueue();
    expect(asked(1).words).toBe('known');
    expect(asked(1).vocabulary).toHaveLength(30);
  });

  it('no deck list with plenty learned (a device that has not synced): every deck', async () => {
    deck('d1', MIN_KNOWN_STORY_WORDS);
    deck('d2', 30);
    const res = await post('/api/readers/generate', { deck_ids: [] });
    await runQueue();
    expect(asked()).toMatchObject({ words: 'known' });
    expect(asked().vocabulary).toHaveLength(MIN_KNOWN_STORY_WORDS + 30);
    expect(reader(res.body.id).decks.sort()).toEqual(['d1', 'd2']);
  });

  it("someone else's deck adds nothing", async () => {
    db.raw.run("INSERT INTO users (id, email, name) VALUES ('u2', 'other@example.com', 'Other')");
    deck('d9', 20);
    db.raw.run("UPDATE decks SET user_id = 'u2' WHERE id = 'd9'");
    await post('/api/readers/generate', { deck_ids: ['d9'] });
    await runQueue();
    expect(asked()).toMatchObject({ vocabulary: [], words: 'level' });
  });

  it("today's due words of a new learner: the level's words around them", async () => {
    deck('d1', 0, 6);
    const res = await post('/api/readers/generate', { source: 'due_cards', note_ids: ['d1-0', 'd1-1', 'd1-2'] });
    expect(res.status).toBe(201);
    await runQueue();
    expect(asked()).toMatchObject({ words: 'level', vocabulary: [] });
    expect(asked().targets).toHaveLength(3);
  });
});

describe('POST /api/readers/:id/retry', () => {
  const fail = async (body: unknown) => {
    stories.fail = true;
    const res = await post('/api/readers/generate', body);
    await runQueue();
    expect(reader(res.body.id).status).toBe('failed');
    stories.fail = false;
    stories.calls.length = 0;
    const again = await post(`/api/readers/${res.body.id}/retry`);
    expect(again.status).toBe(202);
    return res.body.id;
  };

  it("a new account's failed story is asked for again the same way, not as due words with an empty list", async () => {
    const id = await fail({ deck_ids: [], topic: 'my first day at work', difficulty: 'intermediate' });
    expect(queued[0]).toMatchObject({ topic: 'my first day at work', difficulty: 'intermediate', withLessonNotes: false });
    expect(queued[0].mode).toBeUndefined();
    await runQueue();
    expect(asked()).toEqual({ vocabulary: [], topic: 'my first day at work', difficulty: 'intermediate', words: 'level', targets: undefined });
    expect(reader(id).status).toBe('ready');
  });

  it('due words are retried as due words', async () => {
    deck('d1', 0, 6);
    await fail({ source: 'due_cards', note_ids: ['d1-0', 'd1-1', 'd1-2'] });
    expect(queued[0]).toMatchObject({ mode: 'due_cards', withLessonNotes: true });
    await runQueue();
    expect(asked().targets).toHaveLength(3);
  });
});

describe("the daily story keeps its own rule", () => {
  it('under 5 learned words: none, in plain words', async () => {
    deck('d1', 4);
    const res = await post('/api/daily/reader/generate', { note_ids: [] });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Study some cards first');
  });

  it('5 or more: from the known words, as before', async () => {
    deck('d1', 8);
    const waits: Promise<unknown>[] = [];
    const res = await worker.fetch(new Request('http://localhost/api/daily/reader/generate', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}',
    }), env(), { ...ctx, waitUntil: (p: Promise<unknown>) => void waits.push(p) } as never);
    expect(res.status).toBe(200);
    await Promise.all(waits);
    await runQueue();
    expect(asked()).toMatchObject({ words: 'known' });
    expect(asked().vocabulary).toHaveLength(8);
  });
});
