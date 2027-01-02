/** 💬 Context mode's scenes against a real SQLite: who gets them, which cards, one job's life, and what devices receive. */
import { beforeEach, describe, expect, it } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { SCENES_KEPT_FOR_ASKED, SCENES_MAX, scenesComing, scenesForBumps, contextTrial, editScene, ensureScenes, prepareScenes, sceneStatus, listScenes, readScene, runContextSceneCron, runSceneAudioJob, runSceneJob, upcomingListeningNotes, type ContextSceneMessage, type WriteScene } from '../context-scenes';
import { loadStudyQueueInputs } from '../study-queue';
import type { Env } from '../../types';

const NOW = Date.now();
const DAY = 86_400_000;
let db: SqliteD1;
let env: Env;
let scenes: ContextSceneMessage[];
let pictures: unknown[];
let clips: unknown[];

const run = (sql: string, ...params: unknown[]) => {
  const stmt = db.raw.prepare(sql);
  stmt.run(params as never);
  stmt.free();
};
const queue = (into: unknown[]) => ({ send: async (m: unknown) => void into.push(m) });

function addNote(id: string, hanzi: string, cards: Array<[type: string, queue: number, dueMs: number | null]>, deck = 'd1') {
  run('INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES (?, ?, ?, ?, ?)', id, deck, hanzi, 'pīnyīn', `meaning of ${id}`);
  for (const [type, q, due] of cards) {
    run('INSERT INTO cards (id, note_id, card_type, queue, next_review_at, due_timestamp, stability) VALUES (?, ?, ?, ?, ?, ?, 3)',
      `${id}-${type}`, id, type, q, due === null ? null : new Date(due).toISOString(), due);
  }
}

const good = (hanzi: string) => ({
  situation: 'Two flatmates in the kitchen',
  speakers: [{ name: 'Woman', voice: 'female' }, { name: 'Man', voice: 'male' }],
  lines: [
    { speaker: 0, hanzi: `你要${hanzi}吗？`, pinyin: 'Nǐ yào ma?', english: 'Do you want it?' },
    { speaker: 1, hanzi: '好啊，谢谢。', pinyin: 'Hǎo a, xièxie.', english: 'Sure, thanks.' },
    { speaker: 0, hanzi: '不客气。', pinyin: 'Bú kèqi.', english: 'No problem.' },
  ],
  image_prompt: 'A woman and a man in a small kitchen, she offers him something.',
});
const write: WriteScene = async (_env, note) => readScene(good(note.hanzi), note);

beforeEach(async () => {
  db = await createSqliteD1();
  scenes = []; pictures = []; clips = [];
  env = { DB: db, ANTHROPIC_API_KEY: 'k', GEMINI_API_KEY: 'g', SENTENCE_SET_QUEUE: queue(scenes), IMAGE_QUEUE: queue(pictures), TTS_QUEUE: queue(clips) } as unknown as Env;
  run("INSERT INTO users (id, email, is_admin) VALUES ('u1', 'a@example.com', 0), ('u2', 'b@example.com', 0)");
  run("INSERT INTO decks (id, user_id, name, new_cards_per_day, secondary_cards_per_day) VALUES ('d1', 'u1', 'Words', 0, 0), ('d2', 'u2', 'Other', 3, 6)");
  run("INSERT INTO context_mode_trials (user_id, ends_at) VALUES ('u1', datetime('now', '+6 days'))");
});

describe('context scenes', () => {
  it('picks the listening cards due in the next days, soonest first, and none of the others', async () => {
    addNote('later', '饮料', [['audio_to_hanzi', 2, NOW + 3 * DAY]]);
    addNote('now', '锁', [['audio_to_hanzi', 2, NOW - DAY], ['hanzi_to_meaning', 2, NOW - DAY]]);
    addNote('far', '导游', [['audio_to_hanzi', 2, NOW + 20 * DAY]]);
    addNote('reading', '顾客', [['hanzi_to_meaning', 2, NOW]]);
    addNote('held', '评论', [['audio_to_hanzi', 2, NOW]]);
    run("INSERT INTO card_holds (id, user_id, card_id, kind, created_at) VALUES ('h1', 'u1', 'held-audio_to_hanzi', 'suspend', '2026-12-01T00:00:00Z')");
    const inputs = await loadStudyQueueInputs(db, 'u1', { nowMs: NOW });
    // The cached card state is replayed from the (absent) events first: put the rows back as set up.
    inputs.cards.forEach((c) => {
      const due: Record<string, number> = { later: NOW + 3 * DAY, now: NOW - DAY, far: NOW + 20 * DAY, reading: NOW, held: NOW };
      c.queue = 2;
      c.due_ms = due[c.note_id];
    });
    expect(upcomingListeningNotes(inputs, NOW + 5 * DAY)).toEqual(['now', 'later']);
  });

  it('counts on the new cards the budget brings in over those days', async () => {
    run("UPDATE decks SET new_cards_per_day = 1, secondary_cards_per_day = 0 WHERE id = 'd1'");
    run("UPDATE users SET new_cards_per_day = 1, secondary_cards_per_day = 0 WHERE id = 'u1'");
    for (let i = 0; i < 9; i++) addNote(`n${i}`, `词${i}`, [['audio_to_hanzi', 0, null]]);
    const inputs = await loadStudyQueueInputs(db, 'u1', { nowMs: NOW });
    expect(upcomingListeningNotes(inputs, NOW + 5 * DAY)).toHaveLength(5);
  });

  it('only accounts with a running trial', async () => {
    expect((await contextTrial(env, 'u1')).active).toBe(true);
    expect((await contextTrial(env, 'u2')).active).toBe(false);
    run("UPDATE context_mode_trials SET ends_at = datetime('now', '-1 hour')");
    expect((await contextTrial(env, 'u1')).active).toBe(false);
    expect(await runContextSceneCron(env)).toEqual({ users: 0, upcoming: 0, queued: 0 });
  });

  it('queues a card once, writes its scene, then its picture and clips, and the devices get it', async () => {
    addNote('a', '锁', [['audio_to_hanzi', 2, NOW]]);
    addNote('theirs', '锁', [['audio_to_hanzi', 2, NOW]], 'd2');
    expect(await ensureScenes(env, 'u1', ['a', 'a', 'theirs', 'nope'])).toBe(1);
    expect(await ensureScenes(env, 'u1', ['a'])).toBe(0);
    expect(scenes).toEqual([{ kind: 'context_scene', noteId: 'a' }]);
    expect((await listScenes(env, 'u1', null)).scenes).toEqual([]);

    expect(await runSceneJob(env, scenes[0], write)).toBe('ready');
    expect(await runSceneJob(env, scenes[0], write)).toBe('current');
    expect(pictures).toHaveLength(1);
    expect(clips).toEqual([{ kind: 'scene_audio', scene_id: 'a' }]);

    const first = await listScenes(env, 'u1', null);
    expect(first.scenes).toMatchObject([{ note_id: 'a', word: '锁', image_key: null, situation: 'Two flatmates in the kitchen' }]);
    expect(first.scenes![0].lines).toHaveLength(3);
    expect((await listScenes(env, 'u1', first.version)).scenes).toBeNull();
    // The picture arriving is a change; another account sees nothing.
    run("UPDATE lesson_images SET status = 'ready', image_key = 'lesson-images/x.png'");
    expect((await listScenes(env, 'u1', first.version)).scenes?.[0].image_key).toBe('lesson-images/x.png');
    expect((await listScenes(env, 'u2', null)).scenes).toEqual([]);

    const made: string[] = [];
    const audio = await runSceneAudioJob(env, { kind: 'scene_audio', scene_id: 'a' }, { ensure: async (_e, c) => { made.push(`${c.voice}|${c.text}`); return { status: 'made' }; } });
    expect(audio).toMatchObject({ clips: 3, made: 3, next: 'done' });
    expect(new Set(made.map((m) => m.split('|')[0])).size).toBe(2);
  });

  it('an edited card gets a new one; a deleted card takes its scene along', async () => {
    addNote('a', '锁', [['audio_to_hanzi', 2, NOW]]);
    await ensureScenes(env, 'u1', ['a']);
    await runSceneJob(env, scenes[0], write);
    run("UPDATE notes SET hanzi = '锁门' WHERE id = 'a'");
    expect(await ensureScenes(env, 'u1', ['a'])).toBe(1);
    expect(await runSceneJob(env, scenes[1], write)).toBe('ready');
    expect((await listScenes(env, 'u1', null)).scenes?.[0].word).toBe('锁门');
    run("DELETE FROM notes WHERE id = 'a'");
    expect(db.rows('SELECT * FROM context_dialogues')).toEqual([]);
  });

  it('written again on request, with what was wrong; prepared at once for the next days', async () => {
    run("UPDATE decks SET new_cards_per_day = 1 WHERE id = 'd1'");
    addNote('a', '锁', [['audio_to_hanzi', 0, null]]);
    expect(await prepareScenes(env, 'u1', NOW)).toEqual({ upcoming: 1, queued: 1 });
    await runSceneJob(env, scenes[0], write);
    expect(await prepareScenes(env, 'u1', NOW)).toEqual({ upcoming: 1, queued: 0 });
    expect(await prepareScenes(env, 'u2', NOW)).toEqual({ upcoming: 0, queued: 0 });
    expect(await ensureScenes(env, 'u1', ['a'], 20, { again: true, wish: 'too stiff' })).toBe(1);
    const wishes: Array<string | undefined> = [];
    expect(await runSceneJob(env, scenes[1], async (e, n, wish) => { wishes.push(wish); return write(e, n); })).toBe('ready');
    expect(wishes).toEqual(['too stiff']);
    expect(await sceneStatus(env, 'u1')).toMatchObject({ counts: { ready: 1 }, pictures: { pending: 1 }, failed: [] });
  });

  it('tells a device which ones to wait for: being written just now, or ready', async () => {
    for (const id of ['a', 'b', 'c', 'old']) addNote(id, `锁${id}`, [['audio_to_hanzi', 0, null]]);
    await ensureScenes(env, 'u1', ['a', 'b', 'old']);
    await runSceneJob(env, scenes[0], write);
    run("UPDATE context_dialogues SET updated_at = datetime('now', '-20 minutes') WHERE note_id = 'old'");
    expect((await scenesComing(db, 'u1', ['a', 'b', 'c', 'old'])).sort()).toEqual(['a', 'b']);
    expect(await scenesComing(db, 'u2', ['a', 'b'])).toEqual([]);
    run("UPDATE notes SET hanzi = '门' WHERE id = 'a'");
    expect(await scenesComing(db, 'u1', ['a', 'b'])).toEqual(['b']);
  });

  it('a ⚡ bump has its conversation written at once, only with a running trial', async () => {
    addNote('a', '锁', [['audio_to_hanzi', 0, null]]);
    addNote('theirs', '锁', [['audio_to_hanzi', 0, null]], 'd2');
    await scenesForBumps(env, 'u2', ['theirs']);
    await scenesForBumps(env, 'u1', []);
    expect(scenes).toEqual([]);
    await scenesForBumps(env, 'u1', ['a']);
    expect(scenes).toEqual([{ kind: 'context_scene', noteId: 'a' }]);
  });

  it('asked for twice at the same moment, it is written once', async () => {
    addNote('a', '锁', [['audio_to_hanzi', 0, null]]);
    const queued = await Promise.all([ensureScenes(env, 'u1', ['a']), ensureScenes(env, 'u1', ['a'])]);
    expect(queued.sort()).toEqual([0, 1]);
    expect(scenes).toHaveLength(1);
  });

  it('the hourly run leaves room for the cards he adds', async () => {
    run("UPDATE decks SET new_cards_per_day = 1 WHERE id = 'd1'");
    addNote('a', '锁', [['audio_to_hanzi', 0, null]]);
    addNote('filler', '门', []);
    for (let i = 0; i < SCENES_MAX - SCENES_KEPT_FOR_ASKED; i++) {
      run("INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES (?, 'd1', '门', 'mén', 'door')", `f${i}`);
      run("INSERT INTO context_dialogues (id, note_id, user_id, word, status) VALUES (?, ?, 'u1', '门', 'ready')", `f${i}`, `f${i}`);
    }
    expect(await runContextSceneCron(env)).toMatchObject({ users: 1, upcoming: 1, queued: 0 });
    expect(await ensureScenes(env, 'u1', ['a'])).toBe(1);
  });

  it('a busy API does not count as a failure: asked again later, and the device keeps waiting', async () => {
    addNote('a', '锁', [['audio_to_hanzi', 0, null]]);
    await ensureScenes(env, 'u1', ['a']);
    const busy: WriteScene = async () => { throw new Error('429 {"type":"error","error":{"type":"rate_limit_error"}}'); };
    for (let i = 0; i < 4; i++) expect(await runSceneJob(env, scenes[i], busy)).toBe('busy');
    expect(scenes[4]).toEqual({ kind: 'context_scene', noteId: 'a', busy: 4 });
    expect(db.rows('SELECT status, attempts FROM context_dialogues')).toEqual([{ status: 'pending', attempts: 0 }]);
    expect(await scenesComing(db, 'u1', ['a'])).toEqual(['a']);
    expect(await runSceneJob(env, scenes[4], write)).toBe('ready');
    expect(db.rows('SELECT status, error FROM context_dialogues')).toEqual([{ status: 'ready', error: null }]);
    // Never for ever.
    addNote('b', '门', [['audio_to_hanzi', 0, null]]);
    await ensureScenes(env, 'u1', ['b']);
    expect(await runSceneJob(env, { kind: 'context_scene', noteId: 'b', busy: 15 }, busy)).toBe('failed');
  });

  it('gives up after three failures', async () => {
    addNote('a', '锁', [['audio_to_hanzi', 2, NOW]]);
    await ensureScenes(env, 'u1', ['a']);
    const bad: WriteScene = async (_e, note) => readScene({ ...good('关'), situation: 'x' }, note);
    for (let i = 0; i < 3; i++) expect(await runSceneJob(env, scenes[0], bad)).toBe('failed');
    // The first failure is tried again at once, the second waits for the hourly run.
    expect(scenes).toHaveLength(2);
    expect(db.rows('SELECT status, attempts FROM context_dialogues')).toEqual([{ status: 'failed', attempts: 3 }]);
    expect(db.rows<{ error: string }>('SELECT error FROM context_dialogues')[0].error).toMatch(/no line contains 锁/);
    expect(await ensureScenes(env, 'u1', ['a'])).toBe(0);
  });
});

describe('a different conversation each time', () => {
  const at = (sql: string) => db.rows<{ t: string }>(`SELECT datetime('now', '${sql}') AS t`)[0].t;
  const review = (id: string, when: string, card = 'a-audio_to_hanzi') =>
    run('INSERT INTO review_events (id, card_id, user_id, rating, reviewed_at) VALUES (?, ?, ?, 2, ?)', id, card, 'u1', `${at(when).replace(' ', 'T')}.000Z`);
  const age = (id: string, when: string) => run(`UPDATE context_dialogues SET updated_at = datetime('now', '${when}') WHERE id = ?`, id);
  const more = { more: true };

  it('writes the next one only once he has met the last, up to three', async () => {
    addNote('a', '锁', [['audio_to_hanzi', 2, NOW], ['hanzi_to_meaning', 2, NOW]]);
    await ensureScenes(env, 'u1', ['a'], 20, more);
    await runSceneJob(env, scenes[0], write);
    age('a', '-3 days');
    expect(await ensureScenes(env, 'u1', ['a'], 20, more)).toBe(0);
    review('before', '-4 days');
    review('reading', '-1 days', 'a-hanzi_to_meaning');
    expect(await ensureScenes(env, 'u1', ['a'], 20, more)).toBe(0);
    review('r1', '-2 days');
    // A device that meets a card without one only asks for the first.
    expect(await ensureScenes(env, 'u1', ['a'])).toBe(0);
    expect(await ensureScenes(env, 'u1', ['a'], 20, more)).toBe(1);
    expect(await ensureScenes(env, 'u1', ['a'], 20, more)).toBe(0);
    expect(scenes[1]).toEqual({ kind: 'context_scene', noteId: 'a', n: 2 });

    const told: unknown[] = [];
    const other: WriteScene = async (_e, note, _w, others) => { told.push(others?.map((o) => o.situation)); return readScene({ ...good(note.hanzi), situation: 'Two people on a bus' }, note); };
    expect(await runSceneJob(env, scenes[1], other)).toBe('ready');
    expect(told).toEqual([['Two flatmates in the kitchen']]);
    expect(clips).toEqual([{ kind: 'scene_audio', scene_id: 'a' }, { kind: 'scene_audio', scene_id: 'a~2' }]);
    expect((await listScenes(env, 'u1', null)).scenes?.map((s) => [s.id, s.note_id, s.situation])).toEqual([
      ['a', 'a', 'Two flatmates in the kitchen'], ['a~2', 'a', 'Two people on a bus'],
    ]);

    // The card again the same day plays the first still: that doesn't use up the second.
    age('a~2', '-30 hours');
    review('r2', '-29 hours');
    expect(await ensureScenes(env, 'u1', ['a'], 20, more)).toBe(0);
    review('r3', '-10 hours');
    expect(await ensureScenes(env, 'u1', ['a'], 20, more)).toBe(1);
    await runSceneJob(env, scenes[2], write);
    age('a~3', '-3 days');
    expect(await ensureScenes(env, 'u1', ['a'], 20, more)).toBe(0);
    expect(db.rows('SELECT id, n FROM context_dialogues ORDER BY n')).toEqual([{ id: 'a', n: 1 }, { id: 'a~2', n: 2 }, { id: 'a~3', n: 3 }]);
  });

  it('an edited card starts again with one; one named conversation is written again', async () => {
    addNote('a', '锁', [['audio_to_hanzi', 2, NOW]]);
    addNote('theirs', '锁', [['audio_to_hanzi', 2, NOW]], 'd2');
    for (const [id, n] of [['a', 1], ['a~2', 2]] as const) {
      run("INSERT INTO context_dialogues (id, note_id, n, user_id, word, status, scene) VALUES (?, 'a', ?, 'u1', '锁', 'ready', ?)", id, n, JSON.stringify(good('锁')));
    }
    expect(await ensureScenes(env, 'u1', ['a~2', 'theirs', 'a~9'], 20, { again: true, wish: 'stiff' })).toBe(1);
    expect(scenes).toEqual([{ kind: 'context_scene', noteId: 'a', n: 2, wish: 'stiff' }]);
    expect(await runSceneJob(env, scenes[0], write)).toBe('ready');
    run("UPDATE notes SET hanzi = '锁门' WHERE id = 'a'");
    expect(await ensureScenes(env, 'u1', ['a'], 20, more)).toBe(1);
    expect(scenes[1]).toEqual({ kind: 'context_scene', noteId: 'a' });
    const told: unknown[] = [];
    await runSceneJob(env, scenes[1], async (e, n, _w, others) => { told.push(others); return write(e, n); });
    expect(told).toEqual([[]]);
  });
});

describe('the native speaker’s second read', () => {
  const note = { id: 'n1', user_id: 'u1', hanzi: '顾客', pinyin: 'gùkè', english: 'customer', fun_facts: null, sentence_clue: null };
  const draft = readScene({
    ...good('x'), lines: [
      { speaker: 0, hanzi: '今天顾客怎么这么多啊', pinyin: 'jīntiān gùkè zěnme zhème duō a', english: 'So busy today!' },
      { speaker: 1, hanzi: '可能是因为我们在讲价,你看', pinyin: 'kěnéng shì yīnwèi wǒmen zài jiǎngjià, nǐ kàn', english: 'Maybe because we are bargaining.' },
      { speaker: 0, hanzi: '那你快去帮忙吧！', pinyin: 'nà nǐ kuài qù bāngmáng ba!', english: 'Then go and help!' },
    ],
  }, note);
  const client = (lines: unknown, calls: unknown[] = []) => ({
    messages: { create: async (req: unknown) => { calls.push(req); return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'edit_scene', input: { problems: ['x'], lines } }] }; } },
  }) as never;

  it('gives every line Chinese marks and one at its end', () => {
    expect(draft.lines.map((l) => l.hanzi)).toEqual(['今天顾客怎么这么多啊。', '可能是因为我们在讲价，你看。', '那你快去帮忙吧！']);
  });

  it('ends a line that asks with ？', () => {
    const asked = readScene({ ...good('顾客'), lines: [
      { speaker: 0, hanzi: '顾客来了吗。', pinyin: 'gùkè lái le ma', english: 'Are the customers here?' },
      { speaker: 1, hanzi: '你问谁啊', pinyin: 'nǐ wèn shéi a', english: 'Who are you asking?' },
      { speaker: 0, hanzi: '问你。', pinyin: 'wèn nǐ', english: 'You.' },
    ] }, note);
    expect(asked.lines.map((l) => l.hanzi)).toEqual(['顾客来了吗？', '你问谁啊？', '问你。']);
  });

  it('takes the edited lines and keeps the situation, the people and the picture', async () => {
    const lines = draft.lines.map((l, i) => (i === 1 ? { ...l, hanzi: '可能是因为我们在打折吧。', english: 'Maybe because of our sale.' } : l));
    const out = await editScene(env, note, draft, client(lines));
    expect(out).toEqual({ ...draft, lines });
  });

  it('keeps the draft when the edit loses the word', async () => {
    const lines = draft.lines.map((l) => ({ ...l, hanzi: l.hanzi.replace('顾客', '客人') }));
    expect(await editScene(env, note, draft, client(lines))).toEqual(draft);
  });
});
