import { describe, it, expect, beforeEach } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import {
  fakeGameFeedback,
  gameFeedbackPrompt,
  listGameFeedback,
  pickGameRound,
  recordGameRound,
  runGameFeedback,
  validateFeedback,
} from '../calls/game-feedback';
import type { Env } from '../../types';

let db: SqliteD1;
let sent: { body: unknown; opts: unknown }[];
const env = (extra: Partial<Env> = {}) =>
  ({ DB: db, E2E_TEST_MODE: 'true', CALL_QUEUE: { send: async (body: unknown, opts: unknown) => void sent.push({ body, opts }) }, ...extra }) as unknown as Env;
const call = { id: 'call-1', lesson_id: 'lesson-1' };
const round = (extra: Record<string, unknown> = {}) => pickGameRound({ session_id: 's1', activity_id: 'bill-dinner', activity_title: 'Fight to pay the bill', round: 0, round_title: 'Dinner', heard: '这次我请客。', english: [], ...extra });

beforeEach(async () => {
  db = await createSqliteD1();
  sent = [];
});

describe('🎲 game feedback: a round from the student', () => {
  it('validates the body', () => {
    expect(pickGameRound(null)).toEqual({ problem: 'session_id and activity_id are required' });
    expect(pickGameRound({ session_id: 's', activity_id: 'a', round: -1 })).toEqual({ problem: 'round must be a whole number' });
    const r = pickGameRound({ session_id: 's', activity_id: 'a', round: 2, heard: 'hello there', english: ['  how much  ', 5, '', 'x'.repeat(300)] });
    expect(r).toMatchObject({ round: { heard: '', english: ['how much', 'x'.repeat(120)] } });
  });

  it('clean Chinese → ✓ good, kept as fine, nothing queued', async () => {
    const r = round();
    if (!('round' in r)) throw new Error('bad');
    expect(await recordGameRound(env(), call, 'student', r.round)).toEqual({ verdict: 'good', waiting: 0 });
    expect(db.rows('SELECT kind, heard, route, status, lesson_id FROM call_game_feedback')).toEqual([{ kind: 'speech', heard: '这次我请客。', route: 'clean', status: 'clean', lesson_id: 'lesson-1' }]);
    expect(sent).toEqual([]);
  });

  it('a flagged read or English → ● later, waiting, and a delayed job as a safety net; re-sent = replaced', async () => {
    const r = round({ heard: '我们乱去吃饭', english: ['how do you say treat'] });
    if (!('round' in r)) throw new Error('bad');
    expect(await recordGameRound(env(), call, 'student', r.round)).toEqual({ verdict: 'later', waiting: 2 });
    expect(sent).toEqual([{ body: { kind: 'game_feedback', callId: 'call-1' }, opts: { delaySeconds: 600 } }]);
    const again = round({ heard: '我们一起去吃饭吧', english: [] });
    if (!('round' in again)) throw new Error('bad');
    await recordGameRound(env(), call, 'student', again.round);
    expect(db.rows('SELECT kind, heard, route, status FROM call_game_feedback ORDER BY kind DESC')).toEqual([
      { kind: 'speech', heard: '我们一起去吃饭吧', route: 'unsure', status: 'pending' },
      { kind: 'english', heard: 'how do you say treat', route: null, status: 'pending' },
    ]);
  });

  it('nothing said → none', async () => {
    const r = round({ heard: '' });
    if (!('round' in r)) throw new Error('bad');
    expect(await recordGameRound(env(), call, 'student', r.round)).toEqual({ verdict: 'none', waiting: 0 });
  });
});

describe('🎲 game feedback: the job', () => {
  it('one batched call for every waiting item; pinyin by the app; clean items untouched; E2E stand-in first', async () => {
    const r = round({ heard: '我们乱去吃饭', english: ['how do you say treat'] });
    if (!('round' in r)) throw new Error('bad');
    await recordGameRound(env(), call, 'student', r.round);
    const r2 = round({ round: 1, heard: '谢谢你。' });
    if (!('round' in r2)) throw new Error('bad');
    await recordGameRound(env(), call, 'student', r2.round);
    expect(await runGameFeedback(env(), 'call-1')).toEqual({ done: 2, failed: 0 });
    const items = await listGameFeedback(db, ['call-1']);
    expect(items.map((i) => [i.kind, i.status, i.natural, i.better_hanzi, i.better_pinyin])).toEqual([
      ['speech', 'done', false, '我们一起去吃饭吧。', 'Wǒmen yìqǐ qù chīfàn ba.'],
      ['english', 'done', null, '这个用中文怎么说？', expect.any(String)],
      ['speech', 'clean', null, null, null],
    ]);
    // Nothing left: a second run does nothing.
    expect(await runGameFeedback(env(), 'call-1')).toEqual({ done: 0, failed: 0 });
  });

  it('a failing model call marks the items failed (never throws)', async () => {
    const r = round({ english: ['too expensive'] });
    if (!('round' in r)) throw new Error('bad');
    await recordGameRound(env(), call, 'student', r.round);
    const out = await runGameFeedback(env(), 'call-1', { call: async () => { throw new Error('overloaded'); } });
    expect(out).toEqual({ done: 0, failed: 1 });
    expect(db.rows("SELECT status FROM call_game_feedback WHERE kind = 'english'")).toEqual([{ status: 'failed' }]);
  });

  it('validates the model answer and tells it the text is a live transcript', () => {
    expect(() => validateFeedback({ items: [] }, ['a'])).toThrow('no answer');
    expect(validateFeedback({ items: [{ id: 'a', natural: false, better_hanzi: '你好/您好', better_english: 'hi', hint: 'x' }, { id: 'zzz' }] }, ['a'])).toEqual([{ id: 'a', natural: false, better_hanzi: '', better_english: 'hi', hint: 'x' }]);
    expect(gameFeedbackPrompt([{ id: 'a', kind: 'speech', heard: '我们去', activity_title: 'Bill', round_title: 'Dinner', round: 0 }])).toContain('heard as: 我们去');
    expect(fakeGameFeedback([{ id: 'x', kind: 'speech', heard: '好的' }])).toEqual([{ id: 'x', natural: true, better_hanzi: '', better_english: '', hint: '' }]);
  });
});

describe('🎲 game feedback in person (🤝 one phone in a room)', () => {
  it('the prompt says one phone heard everyone; a round from the host is kept under the game and its safety net says in person', async () => {
    const { GAME_FEEDBACK_SYSTEM, GAME_FEEDBACK_SYSTEM_IN_PERSON } = await import('../calls/game-feedback');
    expect(GAME_FEEDBACK_SYSTEM_IN_PERSON).not.toBe(GAME_FEEDBACK_SYSTEM);
    expect(GAME_FEEDBACK_SYSTEM_IN_PERSON).toContain('in person with someone');
    expect(GAME_FEEDBACK_SYSTEM_IN_PERSON).toContain('ONE phone heard the whole game');
    expect(GAME_FEEDBACK_SYSTEM_IN_PERSON).toContain('Never correct what is most likely a mishearing');
    const r = pickGameRound({ session_id: 's1', activity_id: 'bill-dinner', activity_title: 'Fight to pay the bill', round: 0, heard: '我们乱去吃饭', english: ['how much is it'] });
    if (!('round' in r)) throw new Error('bad');
    expect(await recordGameRound(env(), { id: 'game-1', lesson_id: null, inPerson: true }, 'host-user', r.round)).toEqual({ verdict: 'later', waiting: 2 });
    expect(sent).toEqual([{ body: { kind: 'game_feedback', callId: 'game-1', inPerson: true }, opts: { delaySeconds: 600 } }]);
    expect(db.rows('SELECT call_id, user_id FROM call_game_feedback')).toEqual([{ call_id: 'game-1', user_id: 'host-user' }, { call_id: 'game-1', user_id: 'host-user' }]);
    expect(await runGameFeedback(env(), 'game-1', {}, { inPerson: true })).toEqual({ done: 2, failed: 0 });
  });
});
