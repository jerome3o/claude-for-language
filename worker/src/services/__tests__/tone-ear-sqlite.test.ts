/**
 * 🎧 Tone ear's sentences (docs/TONES.md "In a sentence") on real SQLite with every migration, behind the real auth
 * middleware: opening Tone ear finds his exact tone-mate groups (shared/tones), queues the
 * ones without sentences (studied first, at most TONE_SENTENCE_DAILY_CAP a day), the E2E stand-in writes them at once
 * — a frame both words fit, pinyin joined by word with the word's own tones —, a second open queues nothing; Claude's
 * answer is cleaned (one slot, the group's words, short; a one-word frame kept but not ambiguous); a failure lands on
 * the row; the cost guard and account deletion cover it.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { createSession } from '../auth';
import { authMiddleware } from '../../middleware/auth';
import toneEarRoutes from '../../routes/tone-ear';
import { costGroupFor } from '../../middleware/cost-guard';
import {
  TONE_SENTENCE_DAILY_CAP, cleanToneSentences, generateToneSentences, normalizeToneFrame, planToneSentences, runToneSentenceJob,
  toneSentencePrompt, type ToneEarJobMessage,
} from '../tone-ear';
import type { Env } from '../../types';

let db: SqliteD1;

function exec(sql: string, ...params: unknown[]) {
  db.raw.run(sql, params as never);
}

function envFor(extra: Partial<Env> = {}): Env {
  return { DB: db, E2E_TEST_MODE: 'true', SENTENCE_SET_QUEUE: { send: async () => undefined }, ...extra } as unknown as Env;
}

function appFor(extra: Partial<Env> = {}) {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', authMiddleware);
  app.route('/api', toneEarRoutes);
  const env = envFor(extra);
  return async (path: string, token: string, method = 'GET') => {
    const res = await app.request(path, { method, headers: { Authorization: `Bearer ${token}` } }, env);
    return { status: res.status, body: (await res.json()) as any };
  };
}

let seq = 0;
function note(hanzi: string, pinyin: string, english: string, opts: { audio?: boolean; studied?: boolean; deck?: string } = {}) {
  const id = `n${++seq}`;
  exec(
    "INSERT INTO notes (id, deck_id, hanzi, pinyin, english, audio_url, created_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now', ?))",
    id, opts.deck ?? 'd1', hanzi, pinyin, english, opts.audio === false ? null : `generated/${id}.mp3`, `+${seq} seconds`,
  );
  exec("INSERT INTO cards (id, note_id, card_type, queue) VALUES (?, ?, 'hanzi_to_meaning', ?)", `${id}-c`, id, opts.studied ? 2 : 0);
  return id;
}

beforeEach(async () => {
  db = await createSqliteD1();
  seq = 0;
  exec("INSERT INTO users (id, email, name, role) VALUES ('u1', 'learner@example.com', 'Learner', 'student')");
  exec("INSERT INTO users (id, email, name, role) VALUES ('u2', 'other@example.com', 'Other', 'student')");
  exec("INSERT INTO decks (id, user_id, name) VALUES ('d1', 'u1', 'Words')");
  exec("INSERT INTO decks (id, user_id, name) VALUES ('d2', 'u2', 'Words')");
  note('汤', 'tāng', 'soup');
  note('糖', 'táng', 'sugar');
  note('买', 'mǎi', 'to buy', { studied: true });
  note('卖', 'mài', 'to sell');
  note('时间', 'shíjiān', 'time');
  note('实践', 'shíjiàn', 'practice', { audio: false }); // no clip yet: still his word, the group is written
  note('有', 'yǒu', 'to have', { deck: 'd2' }); // someone else's
  note('又', 'yòu', 'again', { deck: 'd2' });
});

const session = async (id = 'u1') => (await createSession(db, id)).id;

describe('/api/tone-ear/sentences', () => {
  it('opening Tone ear writes his groups’ sentences once (E2E stand-in), studied groups first', async () => {
    const call = appFor();
    const token = await session();
    expect((await call('/api/tone-ear/sentences', token)).body).toEqual({ sets: [], pending: 0 });

    const res = await call('/api/tone-ear/sentences', token, 'POST');
    expect(res.status).toBe(200);
    expect(res.body.queued).toBe(3);
    expect(res.body.pending).toBe(0);
    expect(res.body.sets.map((s: any) => s.groupKey)).toEqual(['买|卖', '实践|时间', '汤|糖']);
    const mai = res.body.sets.find((s: any) => s.groupKey === '买|卖');
    expect(mai.sentences).toHaveLength(1);
    const s = mai.sentences[0];
    expect(s).toMatchObject({ id: '买|卖#0', frame: '我说的是___。', ambiguous: true });
    expect(s.fills).toEqual([
      { hanzi: '买', sentence: '我说的是买。', pinyin: 'Wǒ shuō de shì mǎi.', translation: 'I said “to buy”.' },
      { hanzi: '卖', sentence: '我说的是卖。', pinyin: 'Wǒ shuō de shì mài.', translation: 'I said “to sell”.' },
    ]);
    // Studied first: 买|卖 was queued before 汤|糖.
    expect(db.rows('SELECT group_key FROM tone_ear_sentences ORDER BY rowid').map((r: any) => r.group_key)).toEqual(['买|卖', '汤|糖', '实践|时间']);

    const again = await call('/api/tone-ear/sentences', token, 'POST');
    expect(again.body.queued).toBe(0);
    expect(again.body.sets).toHaveLength(3);
    // The other learner has none of his.
    expect((await call('/api/tone-ear/sentences', await session('u2'), 'GET')).body.sets).toEqual([]);
  });

  it('queues at most TONE_SENTENCE_DAILY_CAP groups a day, the rest the next day', async () => {
    const pairs = [['八', 'bā', '把', 'bǎ'], ['妈', 'mā', '马', 'mǎ'], ['书', 'shū', '数', 'shù'], ['睡', 'shuì', '水', 'shuǐ'], ['问', 'wèn', '吻', 'wěn'], ['大', 'dà', '打', 'dǎ']];
    for (const [a, pa, b, pb] of pairs) {
      note(a, pa, a);
      note(b, pb, b);
    }
    const sent: ToneEarJobMessage[] = [];
    const env = envFor({ E2E_TEST_MODE: undefined, SENTENCE_SET_QUEUE: { send: async (m: ToneEarJobMessage) => void sent.push(m) } as never });
    const now = Date.parse('2026-12-10T08:00:00Z');
    expect(await planToneSentences(env, 'u1', now)).toHaveLength(TONE_SENTENCE_DAILY_CAP);
    expect(sent).toHaveLength(TONE_SENTENCE_DAILY_CAP);
    expect(sent[0]).toEqual({ kind: 'tone_ear', userId: 'u1', groupKey: '买|卖' });
    expect(await planToneSentences(env, 'u1', now + 3_600_000)).toEqual([]);
    exec("UPDATE tone_ear_sentences SET status = 'ready', sentences_json = '[]'");
    expect(await planToneSentences(env, 'u1', now + 25 * 3_600_000)).toHaveLength(3);
    expect(db.rows("SELECT status, COUNT(*) AS n FROM tone_ear_sentences GROUP BY status ORDER BY status")).toEqual([{ status: 'pending', n: 3 }, { status: 'ready', n: 6 }]);
  });

  it('a failed call lands on the row and is tried again later', async () => {
    const env = envFor({ E2E_TEST_MODE: undefined });
    await planToneSentences(env, 'u1', Date.parse('2026-12-10T08:00:00Z'), async () => undefined);
    const client = { messages: { create: async () => { throw new Anthropic.APIError(400, undefined, 'bad', undefined as never); } } } as unknown as Pick<Anthropic, 'messages'>;
    expect(await runToneSentenceJob(env, { kind: 'tone_ear', userId: 'u1', groupKey: '买|卖' }, { client, sleep: async () => {}, warmClips: false })).toBe('failed');
    expect(db.rows("SELECT status, attempts FROM tone_ear_sentences WHERE group_key = '买|卖'")).toEqual([{ status: 'failed', attempts: 1 }]);
    exec("UPDATE tone_ear_sentences SET updated_at = '2026-12-10 08:00:00', queued_at = '2026-12-09T00:00:00.000Z' WHERE group_key = '买|卖'");
    expect(await planToneSentences(env, 'u1', Date.parse('2026-12-10T10:00:00Z'), async () => undefined)).toEqual(['买|卖']);
  });

  it('is in the cost guard’s ai group', () => {
    expect(costGroupFor('POST', '/api/tone-ear/sentences')).toBe('ai');
    expect(costGroupFor('GET', '/api/tone-ear/sentences')).toBeNull();
  });
});

describe("cleaning Claude's sentences", () => {
  const words = [
    { hanzi: '买', pinyin: 'mǎi', english: 'to buy' },
    { hanzi: '卖', pinyin: 'mài', english: 'to sell' },
  ];
  it('accepts one slot in any spelling and refuses blanks, brackets, slashes', () => {
    expect(normalizeToneFrame('我想 ____ 一个手机。')).toBe('我想___一个手机。');
    expect(normalizeToneFrame('我想（ ）一个手机。')).toBe('我想___一个手机。');
    expect(normalizeToneFrame('我想一个手机。')).toBeNull();
    expect(normalizeToneFrame('___想___。')).toBeNull();
    expect(normalizeToneFrame('我想___一个手机/电脑。')).toBeNull();
  });
  it('keeps the group’s words, ambiguous frames first, the word’s own tones in the pinyin', () => {
    const out = cleanToneSentences(
      {
        sentences: [
          { frame: '他在超市___水果。', fills: [{ word: '买', english: 'He buys fruit at the supermarket.' }, { word: '买', english: 'dup' }, { word: '卷', english: 'not ours' }] },
          { frame: '我想___一个手机。', fills: [{ word: '买', english: 'I want to buy a phone.' }, { word: '卖', english: 'I want to sell a phone.' }] },
          { frame: '这个句子太长了因为它有很多很多很多很多很多的字___。', fills: [{ word: '买', english: 'too long' }] },
        ],
      },
      words,
      '买|卖',
    );
    expect(out.map((s) => [s.id, s.frame, s.ambiguous, s.fills.length])).toEqual([
      ['买|卖#0', '我想___一个手机。', true, 2],
      ['买|卖#1', '他在超市___水果。', false, 1],
    ]);
    expect(out[0].fills[1]).toEqual({ hanzi: '卖', sentence: '我想卖一个手机。', pinyin: 'Wǒ xiǎng mài yígè shǒujī.', translation: 'I want to sell a phone.' });
    expect(() => cleanToneSentences({ sentences: [] }, words, 'k')).toThrow();
    expect(cleanToneSentences(JSON.stringify({ sentences: [{ frame: '我想___。', fills: [{ word: '卖', english: 'I want to sell.' }] }] }), words, 'k')).toHaveLength(1);
  });
  it('asks Claude through structuredCall: forced tool, thinking off, a bad answer asked again', async () => {
    const calls: any[] = [];
    const replies = [
      { stop_reason: 'tool_use', usage: { output_tokens: 5 }, content: [{ type: 'tool_use', id: 't', name: 'write_tone_sentences', input: { sentences: [{ frame: 'no slot', fills: [] }] } }] },
      { stop_reason: 'tool_use', usage: { output_tokens: 5 }, content: [{ type: 'tool_use', id: 't', name: 'write_tone_sentences', input: { sentences: [{ frame: '我想___一个手机。', fills: [{ word: '买', english: 'I want to buy a phone.' }, { word: '卖', english: 'I want to sell a phone.' }] }] } }] },
    ];
    const client = { messages: { create: async (p: any) => { calls.push(p); return replies.shift(); } } } as unknown as Pick<Anthropic, 'messages'>;
    const out = await generateToneSentences({ ANTHROPIC_API_KEY: 'k' } as Env, words, '买|卖', { client, sleep: async () => {} });
    expect(out[0].ambiguous).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[0].thinking).toEqual({ type: 'disabled' });
    expect(calls[0].tool_choice).toEqual({ type: 'tool', name: 'write_tone_sentences' });
    expect(calls[0].messages[0].content).toBe(toneSentencePrompt(words));
    expect(toneSentencePrompt(words)).toContain('买 (mǎi) — to buy');
  });
});
