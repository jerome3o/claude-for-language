/**
 * A generated story is ready when its text is saved; its pictures come afterwards or never (services/reader-pictures.ts,
 * docs/READERS.md "Ready when the text is saved"), through the REAL queue consumer and cron on SQLite. One failed
 * picture used to leave a fully written story on "generating" for good.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const gen = vi.hoisted(() => ({ stories: 0, draws: [] as string[], draw: (_pageId: string): string | null => null as string | null, chips: async (): Promise<unknown[]> => [] }));
vi.mock('../graded-reader', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../graded-reader')>()),
  generateStory: async () => {
    gen.stories++;
    return {
      title_chinese: '小猫找家', title_english: 'Kitten', characters: {}, locations: {},
      pages: [1, 2, 3].map((n) => ({ content_chinese: `第${n}页。`, content_pinyin: 'x', content_english: `Page ${n}`, image_prompt: `Scene ${n}` })),
    };
  },
  generatePageImage: async (_key: string, _prompt: string, pageId: string) => {
    gen.draws.push(pageId);
    return gen.draw(pageId);
  },
}));
vi.mock('../reader-words', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../reader-words')>()),
  segmentReader: () => gen.chips(),
}));

import worker from '../../index';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { createSession } from '../auth';
import { shareReader } from '../shared-readers';
import { getReaderQueue } from '../reader-queue';
import { resetCostGuard } from '../../middleware/cost-guard';
import { MAX_PICTURE_ATTEMPTS, TIMED_OUT_MESSAGE, atMost, healWrittenReaders, waitForQueuedPicture } from '../reader-pictures';
import * as queries from '../../db/queries';
import type { Env, ImageGenerationMessage } from '../../types';

let db: SqliteD1;
let token: string;
let pictures: ImageGenerationMessage[];
let sendFails: boolean;
const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
const env = () => ({
  DB: db, ANTHROPIC_API_KEY: 'k', GEMINI_API_KEY: 'g', AUDIO_BUCKET: { head: async () => null },
  IMAGE_QUEUE: { sendBatch: async (batch: Array<{ body: ImageGenerationMessage }>) => { if (sendFails) throw new Error('queue down'); pictures.push(...batch.map((m) => m.body)); } },
}) as unknown as Env;

const deliver = async (queue: string, body: unknown, attempts = 1) => {
  const out: { acked: boolean; retry: { delaySeconds?: number } | null } = { acked: false, retry: null };
  await worker.queue({ queue, messages: [{ body, attempts, ack: () => { out.acked = true; }, retry: (o: { delaySeconds?: number }) => { out.retry = o; } }] } as never, env(), ctx);
  return out;
};
const status = (id = 'r1') => db.rows<{ status: string; error_message: string | null }>('SELECT status, error_message FROM graded_readers WHERE id = ?', [id])[0];
const images = (id = 'r1') => db.rows<{ image_url: string | null }>('SELECT image_url FROM reader_pages WHERE reader_id = ? ORDER BY page_number', [id]).map((p) => p.image_url);

function reader(id: string, opts: { status?: string; error?: string | null; pages?: number; created?: string; user?: string } = {}) {
  db.raw.run("INSERT INTO graded_readers (id, user_id, title_chinese, title_english, difficulty_level, source_deck_ids, vocabulary_used, status, error_message, created_at) VALUES (?, ?, '小猫', 'Kitten', 'beginner', '[\"d\"]', '[]', ?, ?, ?)",
    [id, opts.user ?? 'u1', opts.status ?? 'generating', opts.error ?? null, opts.created ?? new Date().toISOString().slice(0, 19).replace('T', ' ')]);
  for (let n = 1; n <= (opts.pages ?? 0); n++) {
    db.raw.run("INSERT INTO reader_pages (id, reader_id, page_number, content_chinese, content_pinyin, content_english, image_prompt) VALUES (?, ?, ?, '猫。', 'māo', 'Cat', ?)", [`${id}-p${n}`, id, n, `Scene ${n}`]);
  }
}
const write = () => deliver('story-generation-queue', { readerId: 'r1', difficulty: 'beginner' });

beforeEach(async () => {
  resetCostGuard();
  Object.assign(gen, { stories: 0, draws: [], draw: (id: string) => `reader-images/${id}.png`, chips: async () => [] });
  pictures = [];
  sendFails = false;
  db = await createSqliteD1();
  db.raw.run("INSERT INTO users (id, email, name, role) VALUES ('u1', 'a@example.com', 'A', 'tutor'), ('u2', 'b@example.com', 'B', 'student')");
  token = (await createSession(db, 'u1')).id;
});

describe('ready when the text is saved', () => {
  it('before any picture is drawn', async () => {
    reader('r1');
    expect((await write()).acked).toBe(true);
    expect(status()).toEqual({ status: 'ready', error_message: null });
    expect(images()).toEqual([null, null, null]);
    expect(pictures.map((p) => p.imagePrompt)).toEqual(['Scene 1', 'Scene 2', 'Scene 3']);
  });

  it('when the pictures cannot be queued, or the word chips fail', async () => {
    reader('r1');
    sendFails = true;
    gen.chips = async () => { throw new Error('chips'); };
    await write();
    expect(status()).toEqual({ status: 'ready', error_message: null });
  });

  it('a delivery repeated after the text was saved never writes the story twice', async () => {
    reader('r1', { pages: 3 });
    expect((await write()).acked).toBe(true);
    expect(gen.stories).toBe(0);
    expect(images()).toHaveLength(3);
    expect(status().status).toBe('ready');
  });

  it('slow word chips are not waited for', async () => {
    vi.useFakeTimers();
    try {
      let done = false;
      const waiting = atMost(new Promise(() => {}), 20_000).then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(19_000);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1_000);
      await waiting;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('pictures', () => {
  const picture = (i: number, attempts = 1) => deliver('image-generation-queue', pictures[i], attempts);
  beforeEach(async () => {
    reader('r1');
    await write();
  });

  it('arrive one by one; the story stays ready', async () => {
    expect(await picture(0)).toEqual({ acked: true, retry: null });
    expect(images()).toEqual([`reader-images/${pictures[0].pageId}.png`, null, null]);
    expect(status().status).toBe('ready');
  });

  it.each([['comes back empty', () => null], ['throws', () => { throw new Error('gemini'); }]])('one that %s is tried again, then its page stays without one', async (_n, draw) => {
    gen.draw = draw;
    expect(await picture(1, 1)).toEqual({ acked: false, retry: { delaySeconds: 60 } });
    expect(await picture(1, 2)).toEqual({ acked: false, retry: { delaySeconds: 120 } });
    expect(await picture(1, MAX_PICTURE_ATTEMPTS)).toEqual({ acked: true, retry: null });
    expect(status()).toEqual({ status: 'ready', error_message: null });
  });

  it('all of them failing leaves a readable story, in the queue of unread stories', async () => {
    gen.draw = () => null;
    for (let i = 0; i < 3; i++) await picture(i, MAX_PICTURE_ATTEMPTS);
    expect(images()).toEqual([null, null, null]);
    expect((await getReaderQueue(db, 'u1')).queue.map((r) => r.id)).toEqual(['r1']);
  });

  it('is not drawn again when the page has one, was deleted, or its scene was rewritten', async () => {
    db.raw.run("UPDATE reader_pages SET image_url = 'reader-images/x.png' WHERE id = ?", [pictures[0].pageId]);
    db.raw.run('DELETE FROM reader_pages WHERE id = ?', [pictures[1].pageId]);
    db.raw.run("UPDATE reader_pages SET image_prompt = 'Another scene' WHERE id = ?", [pictures[2].pageId]);
    for (let i = 0; i < 3; i++) expect((await picture(i)).acked).toBe(true);
    expect(gen.draws).toEqual([]);
  });

  it('a page opened after its picture was given up on still gets one on demand', async () => {
    db.raw.run("UPDATE graded_readers SET created_at = '2026-01-01 00:00:00'");
    const res = await worker.fetch(new Request(`http://localhost/api/readers/r1/pages/${pictures[0].pageId}/generate-image`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }), env(), ctx);
    expect(await res.json()).toEqual({ image_url: `reader-images/${pictures[0].pageId}.png` });
    expect(images()[0]).toBe(`reader-images/${pictures[0].pageId}.png`);
  });

  it('a page opened while its picture is being drawn takes that one', async () => {
    const page = pictures[0].pageId;
    let polls = 0;
    const sleep = async () => { if (++polls === 3) await queries.updateReaderPageImage(db, page, 'reader-images/q.png'); };
    expect(await waitForQueuedPicture(db, { created_at: new Date().toISOString() }, page, { sleep })).toBe('reader-images/q.png');
    // Never arrives: bounded. An older story has nothing in the queue: no wait at all.
    polls = 100;
    expect(await waitForQueuedPicture(db, { created_at: new Date().toISOString() }, pictures[1].pageId, { sleep })).toBeNull();
    expect(polls).toBe(110);
    expect(await waitForQueuedPicture(db, { created_at: '2026-01-01 00:00:00' }, pictures[1].pageId, { sleep })).toBeNull();
    expect(polls).toBe(110);
  });

  it("a copy sent to a student before the pictures were drawn gets the same ones", async () => {
    db.raw.run("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel', 'u1', 'u2', 'tutor', 'active')");
    await picture(0);
    const { reader: copy } = await shareReader(db, 'rel', 'u1', 'r1');
    expect(images(copy.id)).toEqual([images()[0], null, null]);
    // The student had page 2 drawn on demand already: theirs is kept.
    db.raw.run("UPDATE reader_pages SET image_url = 'reader-images/own.png' WHERE reader_id = ? AND page_number = 2", [copy.id]);
    await picture(1);
    await picture(2);
    expect(images(copy.id)).toEqual([images()[0], 'reader-images/own.png', images()[2]]);
  });
});

describe('healing stories already stuck', () => {
  const NOW = Date.parse('2026-12-23T12:00:00Z');

  it('text saved → ready; nothing written, or failed for another reason → left alone', async () => {
    reader('new', { pages: 3, created: '2026-12-23 11:30:00' });
    reader('stuck', { pages: 3, created: '2026-11-26 16:26:31' });
    reader('timedout', { status: 'failed', error: TIMED_OUT_MESSAGE, pages: 2, created: '2026-09-02 15:54:14' });
    reader('writing');
    reader('empty', { status: 'failed', error: TIMED_OUT_MESSAGE });
    reader('broken', { status: 'failed', error: 'Invalid story structure from AI', pages: 1 });
    reader('waiting', { status: 'ready', pages: 1, created: '2026-10-01 00:00:00' });
    expect(await healWrittenReaders(db, NOW)).toBe(3);
    for (const id of ['new', 'stuck', 'timedout']) expect(status(id)).toEqual({ status: 'ready', error_message: null });
    expect(status('writing').status).toBe('generating');
    expect(status('empty').status).toBe('failed');
    expect(status('broken').status).toBe('failed');
    // Old ones join the end of "Up next"; they never jump ahead of what was waiting.
    expect((await getReaderQueue(db, 'u1')).queue.map((r) => r.id)).toEqual(['new', 'waiting', 'stuck', 'timedout']);
    expect(await healWrittenReaders(db, NOW)).toBe(0);
  });

  it('the hourly cron does it', async () => {
    reader('stuck', { pages: 3, created: '2026-11-26 16:26:31' });
    await worker.scheduled({ cron: '37 * * * *', scheduledTime: NOW } as ScheduledEvent, env(), ctx);
    expect(status('stuck').status).toBe('ready');
  });

  it("today's story left on generating is offered, not reported as timed out", async () => {
    reader('r1', { pages: 3, created: '2026-01-01 00:00:00' });
    db.raw.run("INSERT INTO daily_readers (user_id, date, situation_id, reader_id) VALUES ('u1', '2026-12-23', 'due-cards', 'r1')");
    const res = await worker.fetch(new Request('http://localhost/api/daily/reader/generate', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ local_date: '2026-12-23' }),
    }), env(), ctx);
    expect(await res.json()).toMatchObject({ reader_id: 'r1', status: 'ready' });
    expect(status()).toEqual({ status: 'ready', error_message: null });
  });
});
