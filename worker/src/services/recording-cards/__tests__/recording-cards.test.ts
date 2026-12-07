/**
 * ✨ Make flashcards from a recording (docs/REAL_VOICES.md "Flashcards from a recording"): who may use a
 * recording, the deterministic new words, the job (E2E stand-in and a stand-in Claude), the real line as the
 * sentence clue, adding to a deck (made when missing, reused by name), the notes linked back, Real voices
 * preferring that recording on those cards, and a deleted upload forgetting its cards. Made-up lines only.
 */
import { describe, expect, it, beforeEach } from 'vitest';
import { createSqliteD1, type SqliteD1 } from '../../__tests__/sqlite-d1';
import * as watchStore from '../../watch/store';
import { pinyinLine } from '../../podcasts/segments';
import { runRealVoicesIndex } from '../../real-voices/job';
import { lessonGroupsForNote, searchRealVoices } from '../../real-voices/search';
import { frequencyIndex, segmentDictionary } from '../../segmenter';
import { deleteUserAudio, getUserAudio } from '../../user-audio';
import {
  addRecordingCards,
  getRecordingCardsJob,
  loadRecording,
  parseAddRequest,
  RecordingCardsError,
  runRecordingCardsJob,
  startRecordingCards,
  transcriptForPrompt,
  withRealLineClue,
} from '..';
import type { Env } from '../../../types';

const LINES = ['我们周末去公园散步吧。', '公园里有很多樱花。', '樱花开得特别漂亮。', '你别着急，慢慢来。', '小王说他明天去杭州出差。'];

const queue = () => ({ async send() {}, async sendBatch() {} });

function envFor(db: SqliteD1, extra: Record<string, unknown> = {}): Env {
  return {
    DB: db,
    AUDIO_BUCKET: { async delete() {}, async put() {}, async get() { return null; } },
    TTS_QUEUE: queue(),
    SENTENCE_SET_QUEUE: queue(),
    AUDIO_LESSON_QUEUE: queue(),
    CARD_CHECK_QUEUE: queue(),
    ...extra,
  } as unknown as Env;
}

async function seedVideo(db: SqliteD1, userId: string, id = 'vid00000001') {
  await watchStore.insertVideo(db, { id, title: 'A made-up drama, episode 2', channel: 'Made-up Channel', duration_ms: LINES.length * 4000, userId });
  await watchStore.updateVideo(db, id, {
    status: 'ready',
    lines_json: JSON.stringify(LINES.map((zh, i) => ({ i, start_ms: i * 4000, end_ms: i * 4000 + 3500, zh, pinyin: pinyinLine(zh), english: i === 1 ? 'There are lots of cherry blossoms in the park.' : null, speaker: null }))),
    finished_at: new Date().toISOString(),
  });
  await watchStore.linkVideoUser(db, userId, id);
  return id;
}

async function seedUpload(db: SqliteD1, userId: string, id = 'ua1') {
  const segs = LINES.map((text, i) => ({ i, start_ms: i * 5000, end_ms: i * 5000 + 4000, text, speaker: '1', lang: 'zh', pinyin: pinyinLine(text), english: null }));
  db.raw.exec(
    `INSERT INTO user_audio (id, user_id, title, label, mime, bytes, audio_key, part_size, status, segments_json)
     VALUES ('${id}', '${userId}', 'Lesson 7: Weekends', 'Made-up Course Book', 'audio/wav', 100, 'user-audio/${userId}/${id}.wav', 8388608, 'ready', '${JSON.stringify(segs).replace(/'/g, "''")}')`,
  );
  return id;
}

/** A stand-in Claude answering the recording-cards tool. */
function claude(cards: unknown[], seen: { prompt?: string } = {}) {
  return {
    messages: {
      create: async (params: { messages: Array<{ content: string }>; tools: Array<{ name: string }> }) => {
        seen.prompt = JSON.stringify(params.messages);
        return {
          stop_reason: 'tool_use',
          content: [{ type: 'tool_use', name: params.tools[0].name, input: { cards } }],
          usage: { input_tokens: 10, output_tokens: 10 },
        };
      },
    },
  };
}

describe('cards from a recording', () => {
  let db: SqliteD1;

  beforeEach(async () => {
    db = await createSqliteD1();
    db.raw.exec("INSERT INTO users (id, email, name) VALUES ('jerome', 'j@example.com', 'J'), ('other', 'o@example.com', 'O')");
  });

  it('only for recordings on his list / his own uploads', async () => {
    const vid = await seedVideo(db, 'jerome');
    const ua = await seedUpload(db, 'jerome');
    expect((await loadRecording(db, 'jerome', `video:${vid}`))?.title).toBe('A made-up drama, episode 2');
    expect((await loadRecording(db, 'jerome', `upload:${ua}`))?.label).toBe('Made-up Course Book');
    expect(await loadRecording(db, 'other', `video:${vid}`)).toBeNull();
    expect(await loadRecording(db, 'other', `upload:${ua}`)).toBeNull();
    expect(await loadRecording(db, 'jerome', `call:${vid}`)).toBeNull();
    await expect(startRecordingCards(envFor(db), 'other', `upload:${ua}`)).rejects.toBeInstanceOf(RecordingCardsError);
  });

  it('E2E stand-in: new words he has no card for + a phrase, each with its line; reused on a second tap', async () => {
    const vid = await seedVideo(db, 'jerome');
    // He already has 樱花.
    db.raw.exec("INSERT INTO decks (id, user_id, name) VALUES ('d0', 'jerome', 'Old')");
    db.raw.exec("INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('n0', 'd0', '樱花', 'yīnghuā', 'cherry blossom')");
    const env = envFor(db, { E2E_TEST_MODE: 'true' });
    const job = await startRecordingCards(env, 'jerome', `video:${vid}`);
    expect(job.status).toBe('ready');
    expect(job.default_deck_name).toBe('Made-up Channel');
    const words = job.items.filter((i) => i.kind === 'word').map((i) => i.hanzi);
    expect(words).toContain('公园');
    expect(words).toContain('散步');
    expect(words).not.toContain('樱花');
    expect(words).not.toContain('我们'); // very common
    const park = job.items.find((i) => i.hanzi === '公园')!;
    expect(park.count).toBe(2);
    expect(park.line).toMatchObject({ i: 0, start_ms: 0 });
    // The real line is the clue (it fits the card standard).
    expect(park.sentence_clue).toBe('我们周末去公园散步吧。');
    expect(park.sentence_clue_pinyin).toBeTruthy();
    const phrase = job.items.find((i) => i.kind === 'phrase');
    expect(phrase?.hanzi).toBe('我们周末去公园散步吧');
    expect(phrase?.line?.i).toBe(0);
    // A second tap: the same suggestions, no new job.
    const again = await startRecordingCards(env, 'jerome', `video:${vid}`);
    expect(again.id).toBe(job.id);
    const fresh = await startRecordingCards(env, 'jerome', `video:${vid}`, { fresh: true });
    expect(fresh.id).not.toBe(job.id);
  });

  it('with Claude: kinds kept, the line mapped, the real line as clue, a transcript it can read', async () => {
    const vid = await seedVideo(db, 'jerome');
    const seen: { prompt?: string } = {};
    const sent: unknown[] = [];
    const env = envFor(db, { ANTHROPIC_API_KEY: 'k', AUDIO_LESSON_QUEUE: { async send(m: unknown) { sent.push(m); } } });
    const job = await startRecordingCards(env, 'jerome', `video:${vid}`);
    expect(job.status).toBe('queued');
    expect(sent).toEqual([{ kind: 'recording_cards', jobId: job.id }]);
    const client = claude(
      [
        { kind: 'word', hanzi: '樱花', pinyin: 'yīnghuā', english: 'cherry blossom', fun_facts: '樱 cherry; 花 flower.', sentence_clue: '樱花很美。', sentence_clue_pinyin: 'Yīnghuā hěn měi.', sentence_clue_translation: 'Cherry blossoms are beautiful.', line: 2 },
        { kind: 'phrase', hanzi: '慢慢来', pinyin: 'mànmàn lái', english: 'take your time', fun_facts: '慢慢 slowly; 来 come.', line: 4 },
        { kind: 'name', hanzi: '杭州', pinyin: 'Hángzhōu', english: 'Hangzhou (a city)', fun_facts: '杭州 is a city near Shanghai.', line: 5 },
        { kind: 'word', hanzi: 'bad/form', pinyin: 'x', english: 'x', fun_facts: '', line: 1 },
      ],
      seen,
    );
    expect(await runRecordingCardsJob(env, job.id, { client: client as never })).toBe('done');
    expect(seen.prompt).toContain('#2 公园里有很多樱花。');
    expect(seen.prompt).toContain('公园');
    const out = (await getRecordingCardsJob(db, 'jerome', job.id))!;
    expect(out.status).toBe('ready');
    expect(out.items.map((i) => [i.kind, i.hanzi])).toEqual([['word', '樱花'], ['phrase', '慢慢来'], ['name', '杭州']]);
    const sakura = out.items[0];
    // Line #2 (index 1) carries English in the transcript: the real line + its own translation.
    expect(sakura.line?.i).toBe(1);
    expect(sakura.sentence_clue).toBe('公园里有很多樱花。');
    expect(sakura.sentence_clue_translation).toBe('There are lots of cherry blossoms in the park.');
    expect(out.items[2].sentence_clue).toBe('小王说他明天去杭州出差。');
    expect(await getRecordingCardsJob(db, 'other', job.id)).toBeNull();
  });

  it('a failed model call fails the job with a reason, never throws', async () => {
    const vid = await seedVideo(db, 'jerome');
    const env = envFor(db, { ANTHROPIC_API_KEY: 'k' });
    const job = await startRecordingCards(env, 'jerome', `video:${vid}`);
    const broken = { messages: { create: async () => { throw Object.assign(new Error('overloaded'), { status: 529 }); } } };
    expect(await runRecordingCardsJob(env, job.id, { client: broken as never })).toBe('failed');
    const out = (await getRecordingCardsJob(db, 'jerome', job.id))!;
    expect(out.status).toBe('failed');
    expect(out.error).toBeTruthy();
  });

  it('adds to a deck named after the series (made once, then reused), notes linked to the recording and line', async () => {
    const ua = await seedUpload(db, 'jerome');
    const env = envFor(db, { E2E_TEST_MODE: 'true' });
    const job = await startRecordingCards(env, 'jerome', `upload:${ua}`);
    const park = job.items.find((i) => i.hanzi === '公园')!;
    const walk = job.items.find((i) => i.hanzi === '散步')!;
    const added = await addRecordingCards(env, 'jerome', job.id, { item_ids: [park.id], deck_id: null, deck_name: null });
    expect(added).toMatchObject({ deck_name: 'Made-up Course Book', created: 1, failed: [] });
    const note = await db.prepare('SELECT recording_ref, recording_at_ms, recording_title, sentence_clue FROM notes WHERE id = ?').bind(added.note_ids[0]).first<Record<string, unknown>>();
    expect(note).toEqual({ recording_ref: `upload:${ua}`, recording_at_ms: 0, recording_title: 'Lesson 7: Weekends', sentence_clue: '我们周末去公园散步吧。' });
    expect(await db.prepare('SELECT COUNT(*) AS n FROM cards WHERE note_id = ?').bind(added.note_ids[0]).first<{ n: number }>()).toEqual({ n: 3 });
    // The same deck by name the next time; already_have now true for 公园.
    const again = await addRecordingCards(env, 'jerome', job.id, { item_ids: [walk.id], deck_id: null, deck_name: null });
    expect(again.deck_id).toBe(added.deck_id);
    expect((await getRecordingCardsJob(db, 'jerome', job.id))!.items.find((i) => i.hanzi === '公园')!.already_have).toBe(true);
    // Someone else's deck id is refused.
    db.raw.exec("INSERT INTO decks (id, user_id, name) VALUES ('dx', 'other', 'Theirs')");
    await expect(addRecordingCards(env, 'jerome', job.id, { item_ids: [walk.id], deck_id: 'dx', deck_name: null })).rejects.toMatchObject({ status: 404 });
    expect(parseAddRequest({ item_ids: [] })).toBeTypeOf('string');

    // Deleting the upload: its suggestions go and its cards forget it.
    await deleteUserAudio(env, (await getUserAudio(db, ua))!);
    expect(await db.prepare('SELECT recording_ref, recording_title FROM notes WHERE id = ?').bind(added.note_ids[0]).first()).toEqual({ recording_ref: null, recording_title: null });
    expect(await getRecordingCardsJob(db, 'jerome', job.id)).toBeNull();
  });

  it('Real voices plays the recording a card was made from first', async () => {
    const vid = await seedVideo(db, 'jerome');
    // Another, newer source with 公园 (a second video on his list).
    await watchStore.insertVideo(db, { id: 'vid00000002', title: 'Another made-up show', channel: 'Other Channel', duration_ms: 8000, userId: 'jerome' });
    await watchStore.updateVideo(db, 'vid00000002', { status: 'ready', lines_json: JSON.stringify([{ i: 0, start_ms: 0, end_ms: 3000, zh: '公园很大。', pinyin: null, english: null, speaker: null }, { i: 1, start_ms: 3000, end_ms: 6000, zh: '我们在公园见。', pinyin: null, english: null, speaker: null }]), finished_at: new Date().toISOString() });
    await watchStore.linkVideoUser(db, 'jerome', 'vid00000002');
    const env = envFor(db, { E2E_TEST_MODE: 'true' });
    await runRealVoicesIndex(env, 'video', vid);
    await runRealVoicesIndex(env, 'video', 'vid00000002');
    const job = await startRecordingCards(env, 'jerome', `video:${vid}`);
    const added = await addRecordingCards(env, 'jerome', job.id, { item_ids: [job.items.find((i) => i.hanzi === '公园')!.id], deck_id: null, deck_name: null });
    const groups = await lessonGroupsForNote(db, 'jerome', added.note_ids[0]);
    expect(groups).toEqual([`video:${vid}`]);
    const r = await searchRealVoices(db, 'jerome', '公园', { dict: segmentDictionary(), freq: frequencyIndex(), preferGroups: groups, limit: 6 });
    expect(r.matches[0]).toMatchObject({ src: `video:${vid}`, preferred: true });
    expect(r.matches.some((m) => m.src === 'video:vid00000002' && !m.preferred)).toBe(true);
  });

  it('a long transcript is cut to the lines with new words + an even sample', () => {
    const lines = Array.from({ length: 2000 }, (_, i) => ({ i, start_ms: i * 1000, end_ms: i * 1000 + 900, text: `这是第${i}句话，内容很普通。` }));
    const text = transcriptForPrompt(lines, [{ hanzi: 'x', count: 1, line: 1500 }], 2000);
    expect(text.length).toBeLessThanOrEqual(2000);
    expect(text).toContain('#1501 ');
    expect(text.split('\n').length).toBeGreaterThan(20);
  });

  it('the real line only when it fits the card standard', () => {
    const card = { hanzi: '公园', sentence_clue: '公园很大。', sentence_clue_pinyin: 'Gōngyuán hěn dà.', sentence_clue_translation: 'The park is big.' };
    expect(withRealLineClue(card, { i: 0, start_ms: 0, end_ms: 1, text: '我们去公园吧。', pinyin: null, english: 'Let’s go to the park.' })).toMatchObject({ sentence_clue: '我们去公园吧。', sentence_clue_translation: 'Let’s go to the park.' });
    // Too long, without the word, or with a forbidden symbol: the model's clue stays.
    expect(withRealLineClue(card, { i: 0, start_ms: 0, end_ms: 1, text: '我们去公园吧'.repeat(8) })).toBe(card);
    expect(withRealLineClue(card, { i: 0, start_ms: 0, end_ms: 1, text: '我们去学校吧。' })).toBe(card);
    expect(withRealLineClue(card, { i: 0, start_ms: 0, end_ms: 1, text: '我们去公园(吧)。' })).toBe(card);
  });
});
