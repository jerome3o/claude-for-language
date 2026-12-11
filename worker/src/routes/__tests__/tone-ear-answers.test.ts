/**
 * 🎧 Tone ear answers (routes/tone-ear.ts + services/tone-ear-answers.ts; docs/TONES.md "Answers on the server") on
 * real SQLite with every migration: the devices' uploads are stored idempotently by client id, junk is refused (and
 * listed so the device stops retrying it), each user only ever sees their own, the newest come back first with
 * since / limit / mode, the path is not a costly one, and account deletion removes the rows.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import toneEar from '../tone-ear';
import { cleanToneAnswer, TONE_ANSWERS_MAX_PER_REQUEST } from '../../services/tone-ear-answers';
import { DELETE_STEPS } from '../../services/admin/delete-user';
import { costGroupFor } from '../../middleware/cost-guard';
import type { Env } from '../../types';
import type { ToneEarAnswer } from '../../../../shared/tones';

const ME = 'user-1';
const OTHER = 'user-2';
const T0 = Date.UTC(2026, 11, 1, 8, 0, 0);

function answer(id: string, over: Partial<ToneEarAnswer> = {}): ToneEarAnswer {
  return {
    id, answered_at: T0, mode: 'mix', kind: 'word', item_key: 'word:mai:n-buy', note_id: 'n-buy', group_key: '买|卖', strength: 'exact',
    hanzi: '买', pinyin: 'mǎi', english: 'to buy', sentence: null, sentence_pinyin: null,
    choices: [{ note_id: 'n-buy', hanzi: '买', pinyin: 'mǎi' }, { note_id: 'n-sell', hanzi: '卖', pinyin: 'mài' }],
    picked_pinyin: 'mài', picked_hanzi: '卖', picked_note_id: 'n-sell', right: false, retry: false, replays: 2, slow: true,
    ms_to_answer: 2300, round_id: 'r1', seed: 42, tz_offset_min: 780, client: 'web', legacy: false, ...over,
  };
}

function client(env: Env, userId: string) {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', async (c, next) => {
    c.set('user', { id: userId } as never);
    await next();
  });
  app.route('/api', toneEar);
  return async (method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api${path}`, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, env);
    return { status: res.status, json: (await res.json()) as any };
  };
}

describe('tone ear answers', () => {
  let db: SqliteD1;
  let me: ReturnType<typeof client>;
  let other: ReturnType<typeof client>;

  beforeEach(async () => {
    db = await createSqliteD1();
    db.raw.run('INSERT INTO users (id, email, name, day_rollover_hour) VALUES (?, ?, ?, ?)', [ME, 'me@x.test', 'Learner', 5]);
    db.raw.run('INSERT INTO users (id, email, name) VALUES (?, ?, ?)', [OTHER, 'o@x.test', 'Other']);
    const env = { DB: db } as unknown as Env;
    me = client(env, ME);
    other = client(env, OTHER);
  });

  it('stores answers idempotently by id and hands every field back', async () => {
    const a = answer('a1');
    const b = answer('a2', { kind: 'tones', group_key: null, strength: null, right: true, picked_pinyin: 'mǎi', picked_hanzi: '买', picked_note_id: 'n-buy', answered_at: T0 + 5000, client: 'lab' });
    const r = await me('POST', '/me/tone-ear/answers', { answers: [a, b, a] });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ accepted: ['a1', 'a2'], stored: 2, rejected: [] });
    const again = await me('POST', '/me/tone-ear/answers', { answers: [a, b] });
    expect(again.json).toEqual({ accepted: ['a1', 'a2'], stored: 0, rejected: [] });
    expect(db.rows('SELECT COUNT(*) AS n FROM tone_ear_answers')).toEqual([{ n: 2 }]);

    const list = await me('GET', '/me/tone-ear/answers');
    expect(list.status).toBe(200);
    expect(list.json.more).toBe(false);
    expect(list.json.day_rollover_hour).toBe(5);
    expect(list.json.answers.map((x: ToneEarAnswer) => x.id)).toEqual(['a2', 'a1']);
    const { received_at, ...back } = list.json.answers[1];
    expect(typeof received_at).toBe('string');
    expect(back).toEqual(a);
  });

  it('refuses junk per answer and the request when empty or too big', async () => {
    const r = await me('POST', '/me/tone-ear/answers', {
      answers: [
        answer('ok'),
        answer('bad-kind', { kind: 'sing' as never }),
        answer('bad-mode', { mode: 'speed' as never }),
        answer('bad-time', { answered_at: Number.NaN }),
        answer('too-old', { answered_at: Date.UTC(2020, 0, 1) }),
        answer('bad-replays', { replays: -1 }),
        answer('bad-choices', { choices: 'x' as never }),
        { id: 'no-pinyin', answered_at: T0, kind: 'word', item_key: 'k', right: true, picked_pinyin: 'mǎi' },
        { nothing: true },
      ],
    });
    expect(r.json.stored).toBe(1);
    expect(r.json.accepted).toEqual(['ok']);
    expect(r.json.rejected).toEqual(['bad-kind', 'bad-mode', 'bad-time', 'too-old', 'bad-replays', 'bad-choices', 'no-pinyin']);
    expect((await me('POST', '/me/tone-ear/answers', { answers: [] })).status).toBe(400);
    expect((await me('POST', '/me/tone-ear/answers', {})).status).toBe(400);
    const many = Array.from({ length: TONE_ANSWERS_MAX_PER_REQUEST + 1 }, (_, i) => answer(`m${i}`));
    expect((await me('POST', '/me/tone-ear/answers', { answers: many })).status).toBe(400);
  });

  it('caps a clock in the future and keeps a legacy answer without timings', () => {
    const now = T0;
    expect(cleanToneAnswer(answer('f', { answered_at: now + 86_400_000 }), now)!.answered_at).toBe(now);
    const legacy = cleanToneAnswer({
      id: '1abc-q3', answered_at: T0, mode: null, kind: 'tones', item_key: 'tones:n1', note_id: 'n1', group_key: null, strength: null,
      hanzi: null, pinyin: 'mǎi', english: null, sentence: null, sentence_pinyin: null, choices: null, picked_pinyin: 'mài',
      picked_hanzi: null, picked_note_id: null, right: false, retry: null, replays: null, slow: null, ms_to_answer: null,
      round_id: null, seed: null, tz_offset_min: null, client: 'lab', legacy: true,
    }, now);
    expect(legacy).toMatchObject({ id: '1abc-q3', mode: null, choices: null, replays: null, legacy: true, client: 'lab' });
  });

  it('lets the full answer replace a pre-sync copy of itself, never the other way round', async () => {
    const legacyCopy = answer('both', { legacy: true, mode: null, choices: null, replays: null, slow: null, ms_to_answer: null, round_id: null, seed: null, retry: null, strength: null, tz_offset_min: null, sentence: null });
    expect((await me('POST', '/me/tone-ear/answers', { answers: [legacyCopy] })).json.stored).toBe(1);
    expect((await me('POST', '/me/tone-ear/answers', { answers: [answer('both')] })).json.stored).toBe(1);
    let row = (await me('GET', '/me/tone-ear/answers')).json.answers[0];
    expect(row).toMatchObject({ id: 'both', legacy: false, mode: 'mix', replays: 2, seed: 42 });
    expect((await me('POST', '/me/tone-ear/answers', { answers: [legacyCopy] })).json.stored).toBe(0);
    row = (await me('GET', '/me/tone-ear/answers')).json.answers[0];
    expect(row).toMatchObject({ legacy: false, mode: 'mix' });
  });

  it("keeps each user's answers to themselves", async () => {
    await me('POST', '/me/tone-ear/answers', { answers: [answer('shared-id'), answer('mine')] });
    // The same client id from another account is another row, not a clash.
    const theirs = await other('POST', '/me/tone-ear/answers', { answers: [answer('shared-id', { hanzi: '卖' })] });
    expect(theirs.json.stored).toBe(1);
    const mine = await me('GET', '/me/tone-ear/answers');
    expect(mine.json.answers.map((x: ToneEarAnswer) => x.id).sort()).toEqual(['mine', 'shared-id']);
    expect(mine.json.answers.find((x: ToneEarAnswer) => x.id === 'shared-id').hanzi).toBe('买');
    const theirList = await other('GET', '/me/tone-ear/answers');
    expect(theirList.json.answers.map((x: ToneEarAnswer) => x.id)).toEqual(['shared-id']);
    expect(theirList.json.day_rollover_hour).toBe(4);
  });

  it('filters by since, mode and kind, newest first, with limit and more', async () => {
    const answers = Array.from({ length: 6 }, (_, i) => answer(`t${i}`, { answered_at: T0 + i * 60_000, mode: i % 2 ? 'word' : 'mix', kind: i < 3 ? 'word' : 'tones' }));
    await me('POST', '/me/tone-ear/answers', { answers });
    const ids = (r: { json: { answers: ToneEarAnswer[] } }) => r.json.answers.map((x) => x.id);
    expect(ids(await me('GET', `/me/tone-ear/answers?since=${T0 + 3 * 60_000}`))).toEqual(['t5', 't4', 't3']);
    expect(ids(await me('GET', `/me/tone-ear/answers?since=${encodeURIComponent(new Date(T0 + 4 * 60_000).toISOString())}`))).toEqual(['t5', 't4']);
    const page = await me('GET', '/me/tone-ear/answers?limit=2');
    expect(ids(page)).toEqual(['t5', 't4']);
    expect(page.json.more).toBe(true);
    expect(ids(await me('GET', '/me/tone-ear/answers?mode=word'))).toEqual(['t5', 't3', 't1']);
    expect(ids(await me('GET', '/me/tone-ear/answers?kind=word'))).toEqual(['t2', 't1', 't0']);
    expect((await me('GET', '/me/tone-ear/answers?since=yesterday-ish')).status).toBe(400);
  });

  it('is not a costly path, and account deletion removes the rows', async () => {
    expect(costGroupFor('POST', '/api/me/tone-ear/answers')).toBeNull();
    expect(costGroupFor('GET', '/api/me/tone-ear/answers')).toBeNull();
    await me('POST', '/me/tone-ear/answers', { answers: [answer('gone')] });
    await other('POST', '/me/tone-ear/answers', { answers: [answer('kept')] });
    const step = DELETE_STEPS.find((s) => s.label === 'tone_ear_answers');
    expect(step).toBeTruthy();
    await db.prepare(step!.sql).bind(ME).run();
    expect(db.rows('SELECT user_id, id FROM tone_ear_answers')).toEqual([{ user_id: OTHER, id: 'kept' }]);
  });
});
