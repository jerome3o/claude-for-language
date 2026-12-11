/**
 * Putting the clause commas back (services/sentence-commas, docs/AUDIO.md "Putting the commas back"):
 * the pure pre-filter, the hard check, the pinyin comma — and the job against real SQLite (dry run writes
 * nothing, a real run writes through the content service and queues the clips, idempotent, limits, the E2E
 * stand-in); the stray-foreign-word class and the generators refusing such sentences. Every sentence here is made up.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import type { Env } from '../../types';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { checkCommaFix, checkLettersFix, classifySentence, commaSignals, fakeCommaFix, fakeLettersFix, punctuatePinyin, twinFix } from '../sentence-commas/rules';
import { commaPrompt, estimateCommaUsd, getCommaRun, parseCommaAnswer, runCommaJob, runLimit, startCommaRun } from '../sentence-commas/job';
import { repunctuateSentence, ContentError, updateNote, noteInputProblem } from '../content';
import { keepSimpleSentences } from '../sentence-set';
import { cleanToneSentences } from '../tone-ear';
import { pickCommaRunRequest } from '../../routes/sentence-commas';
import { costGroupFor } from '../../middleware/cost-guard';

describe('the pre-filter', () => {
  it('finds two clauses run together', () => {
    expect(classifySentence('没有咖啡了他只好喝茶')).toEqual({ kind: 'model', signals: ['le_pronoun'] });
    expect(classifySentence('我今天很累但是很开心。')).toEqual({ kind: 'model', signals: ['conjunction'] });
    expect(classifySentence('下课以后我们去吃饭吧。')).toEqual({ kind: 'model', signals: ['time_clause'] });
    expect(classifySentence('如果明天下雨我们就不去了')).toEqual({ kind: 'model', signals: ['opener'] });
    expect(classifySentence('好吧我们明天再去看看')).toEqual({ kind: 'model', signals: ['particle_pronoun'] });
  });

  it('leaves punctuated, short, two-sentence and one-clause sentences alone', () => {
    expect(classifySentence('没有咖啡了，他只好喝茶。')).toBeNull();
    expect(classifySentence('我想买苹果、香蕉和葡萄吃')).toBeNull();
    expect(classifySentence('我饿了你呢')).toBeNull(); // 5 characters
    expect(classifySentence('我饿了。你呢？我也饿了他')).toBeNull();
    expect(classifySentence('我每天早上喝一杯咖啡。')).toBeNull(); // no signal
    expect(classifySentence('他之所以迟到是下雨')).toBeNull(); // 之所以 is not a second clause
    expect(classifySentence('')).toBeNull();
  });

  it('places the signals where a comma would go', () => {
    expect(commaSignals('没有咖啡了他只好喝茶')).toEqual([{ signal: 'le_pronoun', at: 5 }]);
    expect(commaSignals('我今天很累但是很开心。')).toEqual([{ signal: 'conjunction', at: 5 }]);
    expect(fakeCommaFix('没有咖啡了他只好喝茶')).toBe('没有咖啡了，他只好喝茶。');
    expect(fakeCommaFix('我今天很累但是很开心！')).toBe('我今天很累，但是很开心！');
    expect(fakeCommaFix('如果明天下雨我们就不去了')).toBe('如果明天下雨我们就不去了');
  });

  it('a twin in the note with its comma fixes the sentence without a model', () => {
    expect(classifySentence('下雨了我们不去公园', ['我们去公园吧。', '下雨了，我们不去公园。'])).toEqual({
      kind: 'twin',
      twin: '下雨了，我们不去公园。',
      fix: { text: '下雨了，我们不去公园。', commaAt: [3], final: '。' },
    });
    // A "twin" with other changes is no twin.
    expect(twinFix('下雨了我们不去公园', ['下雨了，我们不去公园吧。'])).toBeNull();
  });
});

describe('the hard check', () => {
  it('accepts inserted commas and one final mark', () => {
    expect(checkCommaFix('没有咖啡了他只好喝茶', '没有咖啡了，他只好喝茶。')).toEqual({ ok: true, changed: true, text: '没有咖啡了，他只好喝茶。', commaAt: [5], final: '。' });
    expect(checkCommaFix('如果明天下雨我们就不去了吗？', '如果明天下雨，我们就不去了吗？')).toMatchObject({ ok: true, changed: true, final: null });
  });

  it('only a final mark, or the same text, is "unchanged"', () => {
    expect(checkCommaFix('我每天早上喝一杯咖啡', '我每天早上喝一杯咖啡。')).toEqual({ ok: true, changed: false });
    expect(checkCommaFix('我每天早上喝一杯咖啡。', '我每天早上喝一杯咖啡。')).toEqual({ ok: true, changed: false });
  });

  it('refuses anything else', () => {
    const bad = (a: string, b: string) => {
      const r = checkCommaFix(a, b);
      expect(r.ok, `${a} → ${b}`).toBe(false);
      return r.ok ? '' : r.reason;
    };
    expect(bad('没有咖啡了他只好喝茶', '没有咖啡了，她只好喝茶。')).toMatch(/changes the text/);
    expect(bad('没有咖啡了他只好喝茶', '没咖啡了，他只好喝茶。')).toMatch(/changes the text/);
    expect(bad('没有咖啡了他只好喝茶', '没有咖啡了，他只好喝')).toMatch(/leaves characters out/);
    expect(bad('没有咖啡了他只好喝茶', '没有咖啡了，他只好喝茶吧。')).toMatch(/adds text/);
    expect(bad('没有咖啡了他只好喝茶', '没有咖啡了、他只好喝茶。')).toMatch(/changes the text/);
    expect(bad('没有咖啡了他只好喝茶', '没有咖啡了,他只好喝茶。')).toMatch(/changes the text/);
    expect(bad('没有咖啡了他只好喝茶', '没有咖啡了，，他只好喝茶')).toMatch(/two commas/);
    expect(bad('没有咖啡了他只好喝茶', '，没有咖啡了他只好喝茶')).toMatch(/start or end/);
    expect(bad('没有咖啡了他只好喝茶。', '没有咖啡了他只好喝茶，。')).toMatch(/next to another mark/);
    expect(bad('没有咖啡了他只好喝茶。', '没有咖啡了，他只好喝茶。。')).toMatch(/second final mark/);
    expect(bad('他说“好的我们走”就走了', '他说“，好的我们走”就走了')).toMatch(/quotes/);
    expect(bad('我们一二三四五六七八', '我，们，一，二，三四五六七八')).toMatch(/more than 3/);
  });
});

describe('the pinyin comma', () => {
  const fix = { commaAt: [5], final: '。' };
  it('goes after the syllable before the comma, without touching the words', () => {
    expect(punctuatePinyin('没有咖啡了他只好喝茶', 'Méiyǒu kāfēi le tā zhǐhǎo hē chá', fix)).toEqual({ pinyin: 'Méiyǒu kāfēi le, tā zhǐhǎo hē chá.' });
    expect(punctuatePinyin('没有咖啡了他只好喝茶', 'Méiyǒu kāfēi le tā zhǐhǎo hē chá.', { commaAt: [5], final: null })).toEqual({ pinyin: 'Méiyǒu kāfēi le, tā zhǐhǎo hē chá.' });
  });

  it('keeps a pinyin that already has the pause, or that cannot be lined up', () => {
    expect(punctuatePinyin('没有咖啡了他只好喝茶', 'Méiyǒu kāfēi le, tā zhǐhǎo hē chá.', { commaAt: [5], final: null })).toEqual({ pinyin: 'Méiyǒu kāfēi le, tā zhǐhǎo hē chá.' });
    expect(punctuatePinyin('没有咖啡了他只好喝茶', 'mei2you3 ka1fei1 le ta1 zhi3hao3 he1 cha2', fix)).toEqual({ kept: 'not_aligned' });
    expect(punctuatePinyin('没有咖啡了他只好喝茶', null, fix)).toEqual({ kept: 'no_pinyin' });
  });

  it('refuses a comma inside a pinyin word', () => {
    expect(punctuatePinyin('没有咖啡了他只好喝茶', 'Méiyǒu kāfēi le tā zhǐhǎo hē chá', { commaAt: [3], final: null })).toEqual({ reject: 'the comma would split a pinyin word' });
  });
});

describe('the model answer', () => {
  it('numbers the sentences and reads the answer by number', () => {
    expect(commaPrompt(['甲乙', ' 丙丁 '])).toBe('0. 甲乙\n1. 丙丁');
    const m = parseCommaAnswer({ items: [{ index: 0, changed: true, sentence: 'A，B' }, { index: 1, changed: false }, { index: 7, changed: false }] }, 3);
    expect([...m.entries()]).toEqual([[0, { sentence: 'A，B', english: null }], [1, { sentence: null, english: null }]]);
    expect(parseCommaAnswer({ items: [{ index: 0, changed: true, sentence: '她能原谅你', english: 'She can forgive you.' }] }, 1).get(0)).toEqual({ sentence: '她能原谅你', english: 'She can forgive you.' });
    expect(commaPrompt([{ text: '她connais原谅你一次就不错了', letters: { stray: ['connais'], word: '原谅', english: 'Forgiving you once is good.' } }])).toBe(
      '0. 她connais原谅你一次就不错了\n   [foreign word: "connais" · the card\'s word: 原谅 · English now: "Forgiving you once is good."]',
    );
    expect(() => parseCommaAnswer({}, 2)).toThrow();
    expect(() => parseCommaAnswer({ items: [] }, 2)).toThrow();
  });

  it('limits, the request and the cost guard', () => {
    expect(runLimit(true, undefined)).toBe(20);
    expect(runLimit(true, 500)).toBe(50);
    expect(runLimit(false, undefined)).toBe(300);
    expect(runLimit(false, 99999)).toBe(5000);
    expect(pickCommaRunRequest({})).toEqual({ error: expect.stringMatching(/scope/) });
    expect(pickCommaRunRequest({ scope: 'all' })).toEqual({ scope: 'all', dryRun: true, limit: undefined });
    expect(pickCommaRunRequest({ scope: 'u1', dry_run: false, limit: 10 })).toEqual({ scope: 'u1', dryRun: false, limit: 10 });
    expect(pickCommaRunRequest({ scope: 'u1', dry_run: 'no' })).toEqual({ error: expect.any(String) });
    expect(costGroupFor('POST', '/api/admin/sentence-commas/runs')).toBe('jobs');
    expect(costGroupFor('GET', '/api/admin/sentence-commas/runs/x')).toBeNull();
    expect(estimateCommaUsd(0)).toBe(0);
    expect(estimateCommaUsd(1000)).toBeGreaterThan(0);
  });
});

// ============ The job against real SQLite ============

/** A client answering each numbered line through `answer`; counts calls and sentences. */
function scriptedClient(answer: (sentence: string) => string | null) {
  const c = {
    calls: 0,
    sentences: [] as string[],
    messages: {
      create: async (params: { messages: Array<{ content: unknown }> }) => {
        c.calls++;
        const text = String(params.messages[0]?.content ?? '');
        const items: Array<{ index: number; changed: boolean; sentence?: string }> = [];
        for (const m of text.matchAll(/^(\d+)\. (.*)$/gm)) {
          c.sentences.push(m[2]);
          const out = answer(m[2]);
          items.push(out === null ? { index: Number(m[1]), changed: false } : { index: Number(m[1]), changed: true, sentence: out });
        }
        return { stop_reason: 'tool_use', usage: { input_tokens: 1000, output_tokens: 200 }, content: [{ type: 'tool_use', id: 't', name: 'punctuate_sentences', input: { items } }] };
      },
    },
  };
  return c as typeof c & Pick<Anthropic, 'messages'>;
}

/** Like the real model: a comma at the signal, but 如果… left as it is and 坏 → a changed character (refused). */
const modelLike = (s: string) => (s.startsWith('如果') ? null : s.includes('坏') ? s.replace('坏', '好') : fakeCommaFix(s) === s ? null : fakeCommaFix(s));

function seed(db: SqliteD1) {
  const run = (sql: string, p: unknown[] = []) => db.raw.run(sql, p as never);
  run("INSERT INTO users (id, email, name) VALUES ('u1', 'learner@example.test', 'Learner')");
  run("INSERT INTO users (id, email, name) VALUES ('u2', 'other@example.test', 'Other')");
  run("INSERT INTO decks (id, user_id, name) VALUES ('d1', 'u1', 'Mine')");
  run("INSERT INTO decks (id, user_id, name) VALUES ('d2', 'u2', 'Theirs')");
  const note = (id: string, deck: string, clue: string | null, cluePinyin: string | null, audio: string | null) =>
    run(
      "INSERT INTO notes (id, deck_id, hanzi, pinyin, english, sentence_clue, sentence_clue_pinyin, sentence_clue_audio_url, updated_at) VALUES (?, ?, '茶', 'chá', 'tea', ?, ?, ?, '2026-01-01 00:00:00')",
      [id, deck, clue, cluePinyin, audio],
    );
  const row = (id: string, noteId: string, pos: number, hanzi: string, pinyin: string | null) =>
    run("INSERT INTO note_sentences (id, note_id, position, hanzi, pinyin, audio_url, explanation, updated_at) VALUES (?, ?, ?, ?, ?, ?, '{\"words\":[]}', '2026-01-01T00:00:00.000Z')", [id, noteId, pos, hanzi, pinyin, `generated/${id}.mp3`]);
  note('A', 'd1', '没有咖啡了他只好喝茶', 'Méiyǒu kāfēi le tā zhǐhǎo hē chá', 'generated/clueA.mp3');
  row('a0', 'A', 0, '我今天很累但是很开心。', 'Wǒ jīntiān hěn lèi dànshì hěn kāixīn.');
  row('a1', 'A', 1, '我每天早上喝一杯咖啡。', 'Wǒ měitiān zǎoshang hē yì bēi kāfēi.');
  row('a2', 'A', 2, '如果明天下雨我们就不去了。', 'Rúguǒ míngtiān xià yǔ wǒmen jiù bú qù le.');
  row('a3', 'A', 3, '天气坏了我们只好在家喝茶。', 'Tiānqì huài le wǒmen zhǐhǎo zài jiā hē chá.');
  // B: the card sentence has no comma, its set row (same words) has one → fixed from the twin.
  note('B', 'd1', '下雨了我们不去公园', null, 'generated/clueB.mp3');
  row('b0', 'B', 0, '下雨了，我们不去公园。', 'Xià yǔ le, wǒmen bú qù gōngyuán.');
  // Another account.
  note('C', 'd2', '没有钱了他只好走路回家', 'Méiyǒu qián le tā zhǐhǎo zǒulù huí jiā', 'generated/clueC.mp3');
  db.raw.run("INSERT INTO note_sentences (id, note_id, position, hanzi, is_card) SELECT id || '-card', id, -1, sentence_clue, 1 FROM notes");
}

function makeEnv(db: SqliteD1, extra: Partial<Env> = {}) {
  const sent: unknown[] = [];
  const queued: unknown[] = [];
  const env = {
    DB: db as unknown as D1Database,
    ANTHROPIC_API_KEY: 'test-key',
    TTS_QUEUE: { send: async (body: unknown) => { sent.push(body); } },
    AUDIO_BUCKET: { delete: async () => {}, head: async () => null },
    ...extra,
  } as unknown as Env;
  return { env, sent, queued };
}

const clips = (sent: unknown[]) => (sent as Array<{ target: { kind: string; id: string }; priority: string }>).map((m) => `${m.target.kind}:${m.target.id}:${m.priority}`).sort();

describe('the repair job', () => {
  let db: SqliteD1;
  beforeEach(async () => {
    db = await createSqliteD1();
    seed(db);
  });

  const clue = (id: string) => db.rows<{ sentence_clue: string; sentence_clue_pinyin: string | null; updated_at: string }>('SELECT sentence_clue, sentence_clue_pinyin, updated_at FROM notes WHERE id = ?', [id])[0];
  const sentence = (id: string) => db.rows<{ hanzi: string; pinyin: string | null; updated_at: string; explanation: string | null }>('SELECT hanzi, pinyin, updated_at, explanation FROM note_sentences WHERE id = ?', [id])[0];

  it('a dry run counts and samples without writing anything', async () => {
    const { env, sent } = makeEnv(db);
    const client = scriptedClient(modelLike);
    const { run } = await startCommaRun(env, 'admin', { scopeUserId: 'u1', dryRun: true }, undefined, { client });
    expect(run.status).toBe('done');
    expect(run.dry_run).toBe(true);
    expect(run.counts).toMatchObject({ candidates: 5, twins: 1, for_model: 4, sent_to_model: 4, fixed: 3, unchanged: 1, rejected: 1 });
    expect(run.sample).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'clue', id: 'A', before: '没有咖啡了他只好喝茶', after: '没有咖啡了，他只好喝茶。', pinyin_after: 'Méiyǒu kāfēi le, tā zhǐhǎo hē chá.', outcome: 'would_fix', via: 'model' }),
      expect.objectContaining({ kind: 'clue', id: 'B', after: '下雨了，我们不去公园。', outcome: 'would_fix', via: 'twin' }),
      expect.objectContaining({ kind: 'sentence', id: 'a3', outcome: 'rejected', reason: expect.stringMatching(/changes the text/) }),
    ]));
    expect(run.summary).toMatch(/Nothing was written/);
    expect(run.estimate_usd).toBeGreaterThanOrEqual(0);
    // Nothing written: texts, check rows, clips.
    expect(clue('A').sentence_clue).toBe('没有咖啡了他只好喝茶');
    expect(sentence('a0').hanzi).toBe('我今天很累但是很开心。');
    expect(db.rows('SELECT * FROM sentence_comma_checks')).toEqual([]);
    expect(sent).toEqual([]);
    // The other account was never looked at.
    expect(client.sentences.some((s) => s.includes('没有钱'))).toBe(false);
  });

  it('a real run writes through the content service, keeps the pinyin words, queues new clips and syncs', async () => {
    const { env, sent } = makeEnv(db);
    const client = scriptedClient(modelLike);
    const { run } = await startCommaRun(env, 'admin', { scopeUserId: 'u1', dryRun: false }, undefined, { client });
    expect(run.status).toBe('done');
    expect(run.counts).toMatchObject({ fixed: 3, unchanged: 1, rejected: 1, failed: 0, clips_queued: 3 });
    expect(run.cost_usd).toBeGreaterThan(0);

    // The card sentence: note + its card row, pinyin with the matching comma, the note touched for /api/sync/changes.
    expect(clue('A')).toMatchObject({ sentence_clue: '没有咖啡了，他只好喝茶。', sentence_clue_pinyin: 'Méiyǒu kāfēi le, tā zhǐhǎo hē chá.' });
    expect(clue('A').updated_at > '2026-01-01 00:00:00').toBe(true);
    expect(sentence('A-card').hanzi).toBe('没有咖啡了，他只好喝茶。');
    // A set row: text + pinyin, its breakdown kept (same words), every row of the note touched.
    expect(sentence('a0')).toMatchObject({ hanzi: '我今天很累，但是很开心。', pinyin: 'Wǒ jīntiān hěn lèi, dànshì hěn kāixīn.', explanation: '{"words":[]}' });
    expect(sentence('a1').hanzi).toBe('我每天早上喝一杯咖啡。');
    expect(sentence('a1').updated_at > '2026-01-01T00:00:00.000Z').toBe(true);
    // Left as they were: Claude said no comma (a2), Claude changed a character (a3).
    expect(sentence('a2').hanzi).toBe('如果明天下雨我们就不去了。');
    expect(sentence('a3').hanzi).toBe('天气坏了我们只好在家喝茶。');
    // B fixed from its twin; the set row now saying the same words merged into the card row.
    expect(clue('B').sentence_clue).toBe('下雨了，我们不去公园。');
    expect(sentence('b0')).toBeUndefined();
    expect(sentence('B-card').hanzi).toBe('下雨了，我们不去公园。');
    // The other account untouched.
    expect(clue('C').sentence_clue).toBe('没有钱了他只好走路回家');
    // New clips at batch priority (B's clue clip too).
    expect(clips(sent)).toEqual(['clue:A:batch', 'clue:B:batch', 'sentence:a0:batch']);
    expect(db.rows('SELECT kind, target_id, outcome FROM sentence_comma_checks ORDER BY kind, target_id')).toEqual([
      { kind: 'clue', target_id: 'A', outcome: 'fixed' },
      { kind: 'clue', target_id: 'B', outcome: 'fixed' },
      { kind: 'sentence', target_id: 'a0', outcome: 'fixed' },
      { kind: 'sentence', target_id: 'a2', outcome: 'unchanged' },
      { kind: 'sentence', target_id: 'a3', outcome: 'rejected' },
    ]);
  });

  it('is idempotent: a second run asks about nothing it already decided', async () => {
    const { env } = makeEnv(db);
    await startCommaRun(env, 'admin', { scopeUserId: 'u1', dryRun: false }, undefined, { client: scriptedClient(modelLike) });
    const again = scriptedClient(modelLike);
    const { run } = await startCommaRun(env, 'admin', { scopeUserId: 'u1', dryRun: false }, undefined, { client: again });
    expect(again.calls).toBe(0);
    expect(run.counts).toMatchObject({ candidates: 0, fixed: 0, already_checked: 2 });
    // An edited sentence is looked at again.
    db.raw.run("UPDATE note_sentences SET hanzi = '如果明天下雨我们就不去公园了。' WHERE id = 'a2'");
    const third = scriptedClient(modelLike);
    await startCommaRun(env, 'admin', { scopeUserId: 'u1', dryRun: false }, undefined, { client: third });
    expect(third.sentences).toEqual(['如果明天下雨我们就不去公园了。']);
  });

  it('stops at the limit, and a failed call is asked again next run', async () => {
    const { env } = makeEnv(db);
    const failing = {
      messages: { create: async () => { throw new Error('overloaded'); } },
    } as unknown as Pick<Anthropic, 'messages'>;
    const { run } = await startCommaRun(env, 'admin', { scopeUserId: 'u1', dryRun: false, limit: 1 }, undefined, { client: failing, sleep: async () => {} });
    expect(run.counts).toMatchObject({ failed: 1, limit_reached: true });
    expect(db.rows('SELECT * FROM sentence_comma_checks')).toEqual([]);
    const ok = scriptedClient(modelLike);
    const { run: second } = await startCommaRun(env, 'admin', { scopeUserId: 'u1', dryRun: false, limit: 1 }, undefined, { client: ok });
    expect(ok.sentences).toEqual(['没有咖啡了他只好喝茶']);
    expect(second.counts.fixed).toBe(1);
  });

  it('scope "all" reaches every account', async () => {
    const { env } = makeEnv(db);
    await startCommaRun(env, 'admin', { scopeUserId: null, dryRun: false }, undefined, { client: scriptedClient(modelLike) });
    expect(clue('C').sentence_clue).toBe('没有钱了，他只好走路回家。');
  });

  it('under E2E_TEST_MODE the stand-in answers (no client, no key)', async () => {
    const { env } = makeEnv(db, { E2E_TEST_MODE: 'true', ANTHROPIC_API_KEY: undefined } as Partial<Env>);
    const { run } = await startCommaRun(env, 'admin', { scopeUserId: 'u1', dryRun: false });
    expect(run.status).toBe('done');
    expect(clue('A').sentence_clue).toBe('没有咖啡了，他只好喝茶。');
  });

  it('resumes across queue deliveries', async () => {
    const queued: unknown[] = [];
    const { env } = makeEnv(db, { CARD_CHECK_QUEUE: { send: async (m: unknown) => { queued.push(m); } } } as unknown as Partial<Env>);
    const client = scriptedClient(modelLike);
    const { run } = await startCommaRun(env, 'admin', { scopeUserId: 'u1', dryRun: false }, undefined, { client });
    expect(run.status).toBe('queued');
    expect(queued).toEqual([{ kind: 'sentence_commas', jobId: run.id }]);
    // A zero budget: each delivery does one page and hands itself on.
    let outcome = await runCommaJob(env, run.id, { client, budgetMs: -1 });
    expect(outcome).toBe('continued');
    while (outcome === 'continued') outcome = await runCommaJob(env, run.id, { client, budgetMs: -1 });
    expect(outcome).toBe('done');
    expect((await getCommaRun(db as unknown as D1Database, run.id))!.counts.fixed).toBe(3);
    expect(clue('A').sentence_clue).toBe('没有咖啡了，他只好喝茶。');
  });

  it('one run at a time', async () => {
    const { env } = makeEnv(db, { CARD_CHECK_QUEUE: { send: async () => {} } } as unknown as Partial<Env>);
    const first = await startCommaRun(env, 'admin', { scopeUserId: 'u1', dryRun: true }, undefined, { client: scriptedClient(modelLike) });
    const second = await startCommaRun(env, 'admin', { scopeUserId: null, dryRun: false }, undefined, { client: scriptedClient(modelLike) });
    expect(second).toMatchObject({ existing: true, run: { id: first.run.id } });
  });
});

describe('the content service write', () => {
  let db: SqliteD1;
  beforeEach(async () => {
    db = await createSqliteD1();
    seed(db);
  });

  it('refuses anything but punctuation, and a row that changed meanwhile', async () => {
    const { env, sent } = makeEnv(db);
    await expect(repunctuateSentence(env, { kind: 'clue', id: 'A' }, { from: '没有咖啡了他只好喝茶', hanzi: '没有茶了，他只好喝咖啡。', pinyin: null })).rejects.toBeInstanceOf(ContentError);
    expect(await repunctuateSentence(env, { kind: 'sentence', id: 'a0' }, { from: '我今天很累但是很开心', hanzi: '我今天很累，但是很开心', pinyin: null })).toEqual({ status: 'stale', clipQueued: false });
    expect(sent).toEqual([]);
    expect(await repunctuateSentence(env, { kind: 'sentence', id: 'a0' }, { from: '我今天很累但是很开心。', hanzi: '我今天很累，但是很开心。', pinyin: null })).toEqual({ status: 'changed', clipQueued: true });
    // pinyin null = left as it was.
    expect(db.rows('SELECT hanzi, pinyin FROM note_sentences WHERE id = ?', ['a0'])).toEqual([{ hanzi: '我今天很累，但是很开心。', pinyin: 'Wǒ jīntiān hěn lèi dànshì hěn kāixīn.' }]);
  });
});

// ============ Stray foreign words ============

describe('a stray foreign word', () => {
  it('is its own class, checked before commas', () => {
    expect(classifySentence('她connais原谅你一次就不错了', [], '原谅')).toEqual({ kind: 'letters', stray: ['connais'] });
    expect(classifySentence('我们去唱卡拉OK吧，好不好？', [], '卡拉OK')).toBeNull();
    expect(fakeLettersFix('她connais原谅你一次就不错了')).toBe('她原谅你一次就不错了');
  });

  it('a rewrite keeps every character in order, the word, and no letters', () => {
    const ok = (p: string) => checkLettersFix('她connais原谅你一次就不错了', p, '原谅');
    expect(ok('她能原谅你一次就不错了')).toEqual({ ok: true, text: '她能原谅你一次就不错了' });
    expect(ok('她原谅你一次，就不错了。')).toEqual({ ok: true, text: '她原谅你一次，就不错了。' });
    expect(ok('她connais原谅你一次就不错了')).toMatchObject({ ok: false });
    expect(ok('她能connais原谅你')).toMatchObject({ ok: false, reason: 'still has non-Chinese letters' });
    expect(ok('她能理解你一次就不错了')).toMatchObject({ ok: false });
    expect(ok('他原谅你一次就不错了')).toMatchObject({ ok: false, reason: 'changes the Chinese around the foreign word' });
    expect(ok('她可能真的会愿意原谅你一次就不错了')).toMatchObject({ ok: false, reason: 'adds too much' });
    expect(ok('她(能)原谅你一次就不错了')).toMatchObject({ ok: false, reason: 'breaks the card standard' });
    expect(checkLettersFix("她connais原谅你一次就不错了", null, "原谅")).toMatchObject({ ok: false });
  });
});

function seedLetters(db: SqliteD1) {
  db.raw.run("INSERT INTO users (id, email, name) VALUES ('u3', 'third@example.test', 'Third')");
  db.raw.run("INSERT INTO decks (id, user_id, name) VALUES ('d3', 'u3', 'Letters')");
  db.raw.run(
    "INSERT INTO notes (id, deck_id, hanzi, pinyin, english, sentence_clue, sentence_clue_pinyin, sentence_clue_translation, sentence_clue_audio_url, updated_at) VALUES ('L', 'd3', '原谅', 'yuánliàng', 'to forgive', '她connais原谅你一次就不错了', 'tā yuánliàng nǐ yī cì jiù bùcuò le', 'She knows forgiving you once is already good.', 'generated/clueL.mp3', '2026-01-01 00:00:00')",
  );
  db.raw.run("INSERT INTO note_sentences (id, note_id, position, hanzi, pinyin, translation, audio_url, explanation, updated_at) VALUES ('l0', 'L', 0, '我们today一起去公园吧。', 'wǒmen yìqǐ qù gōngyuán ba', 'Let us go to the park today.', 'generated/l0.mp3', '{\"words\":[]}', '2026-01-01T00:00:00.000Z')");
  db.raw.run("INSERT INTO note_sentences (id, note_id, position, hanzi, pinyin, translation, audio_url, updated_at) VALUES ('l1', 'L', 1, '他说sorry我就原谅他了', 'tā shuō wǒ jiù yuánliàng tā le', 'He said sorry, so I forgave him.', 'generated/l1.mp3', '2026-01-01T00:00:00.000Z')");
  db.raw.run("INSERT INTO note_sentences (id, note_id, position, hanzi, is_card) VALUES ('L-card', 'L', -1, '她connais原谅你一次就不错了', 1)");
}

/** Like the real model for the letters: connais → 能 (English fixed), today → 今天 (English kept), sorry → refused (still letters). */
const lettersModel = (s: string): { sentence: string | null; english?: string } =>
  s.includes('connais') ? { sentence: s.replace('connais', '能'), english: 'It is already good that she can forgive you once.' }
  : s.includes('today') ? { sentence: s.replace('today', '今天') }
  : s.includes('sorry') ? { sentence: s }
  : { sentence: null };

function lettersClient() {
  const c = {
    calls: 0,
    prompts: [] as string[],
    messages: {
      create: async (params: { messages: Array<{ content: unknown }> }) => {
        c.calls++;
        const text = String(params.messages[0]?.content ?? '');
        c.prompts.push(text);
        const items = [...text.matchAll(/^(\d+)\. (.*)$/gm)].map((m) => {
          const a = lettersModel(m[2]);
          return a.sentence === null ? { index: Number(m[1]), changed: false } : { index: Number(m[1]), changed: true, sentence: a.sentence, ...(a.english ? { english: a.english } : {}) };
        });
        return { stop_reason: 'tool_use', usage: { input_tokens: 800, output_tokens: 150 }, content: [{ type: 'tool_use', id: 't', name: 'punctuate_sentences', input: { items } }] };
      },
    },
  };
  return c as typeof c & Pick<Anthropic, 'messages'>;
}

describe('the repair job: stray foreign words', () => {
  let db: SqliteD1;
  beforeEach(async () => {
    db = await createSqliteD1();
    seedLetters(db);
  });

  it('a dry run counts them and samples before / after, writing nothing', async () => {
    const { env, sent } = makeEnv(db);
    const client = lettersClient();
    const { run } = await startCommaRun(env, 'admin', { scopeUserId: 'u3', dryRun: true }, undefined, { client });
    expect(run.counts).toMatchObject({ letters: 3, letters_fixed: 2, letters_dropped: 1 });
    expect(client.prompts.join('\n')).toContain('[foreign word: "connais" · the card\'s word: 原谅');
    expect(run.sample).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'clue', id: 'L', via: 'letters', before: '她connais原谅你一次就不错了', after: '她能原谅你一次就不错了', outcome: 'would_fix', english_after: 'It is already good that she can forgive you once.' }),
      expect.objectContaining({ kind: 'sentence', id: 'l1', via: 'letters', outcome: 'would_drop', reason: 'no rewrite' }),
    ]));
    expect(run.summary).toMatch(/Stray foreign words: 2 would be rewritten, 1 would be dropped/);
    expect(db.rows("SELECT sentence_clue FROM notes WHERE id = 'L'")).toEqual([{ sentence_clue: '她connais原谅你一次就不错了' }]);
    expect(db.rows("SELECT id FROM note_sentences WHERE note_id = 'L' ORDER BY position").map((r) => (r as { id: string }).id)).toEqual(['L-card', 'l0', 'l1']);
    expect(sent).toEqual([]);
  });

  it('a real run rewrites (app pinyin, English), drops what fails, and remakes the audio', async () => {
    const { env, sent } = makeEnv(db);
    const { run } = await startCommaRun(env, 'admin', { scopeUserId: 'u3', dryRun: false }, undefined, { client: lettersClient() });
    expect(run.counts).toMatchObject({ letters: 3, letters_fixed: 2, letters_dropped: 1 });
    const note = db.rows<{ sentence_clue: string; sentence_clue_pinyin: string; sentence_clue_translation: string }>("SELECT sentence_clue, sentence_clue_pinyin, sentence_clue_translation FROM notes WHERE id = 'L'")[0];
    expect(note.sentence_clue).toBe('她能原谅你一次就不错了');
    // Rebuilt by the app, word-joined, the card's word as the card reads it — never the model's.
    expect(note.sentence_clue_pinyin).toBe('Tā néng yuánliàng nǐ yícì jiù búcuò le');
    expect(note.sentence_clue_translation).toBe('It is already good that she can forgive you once.');
    const l0 = db.rows<{ hanzi: string; pinyin: string; translation: string; explanation: string | null }>("SELECT hanzi, pinyin, translation, explanation FROM note_sentences WHERE id = 'l0'")[0];
    expect(l0).toMatchObject({ hanzi: '我们今天一起去公园吧。', translation: 'Let us go to the park today.', explanation: null });
    expect(l0.pinyin).toMatch(/jīntiān/);
    // l1 could not be repaired: dropped (the top-up writes new ones).
    expect(db.rows("SELECT id FROM note_sentences WHERE id = 'l1'")).toEqual([]);
    expect(db.rows<{ hanzi: string }>("SELECT hanzi FROM note_sentences WHERE id = 'L-card'")[0].hanzi).toBe('她能原谅你一次就不错了');
    expect(clips(sent)).toEqual(['clue:L:batch', 'sentence:l0:batch']);
  });

  it('a card sentence that cannot be repaired is cleared from its note', async () => {
    const { env } = makeEnv(db);
    const refuse = scriptedClient(() => null);
    await startCommaRun(env, 'admin', { scopeUserId: 'u3', dryRun: false }, undefined, { client: refuse });
    expect(db.rows("SELECT sentence_clue, sentence_clue_audio_url FROM notes WHERE id = 'L'")).toEqual([{ sentence_clue: null, sentence_clue_audio_url: null }]);
    expect(db.rows("SELECT id FROM note_sentences WHERE note_id = 'L'")).toEqual([]);
  });

  it('the E2E stand-in takes the word out', async () => {
    const { env } = makeEnv(db, { E2E_TEST_MODE: 'true' } as Partial<Env>);
    await startCommaRun(env, 'admin', { scopeUserId: 'u3', dryRun: false });
    expect(db.rows("SELECT sentence_clue FROM notes WHERE id = 'L'")).toEqual([{ sentence_clue: '她原谅你一次就不错了' }]);
  });
});

describe('new sentences are refused with a stray foreign word', () => {
  it('the content service', async () => {
    const db = await createSqliteD1();
    seed(db);
    const { env } = makeEnv(db);
    await expect(updateNote(env, 'u1', 'A', { sentence_clue: '没有coffee了，他只好喝茶。' }, undefined, { audio: false })).rejects.toBeInstanceOf(ContentError);
    expect(noteInputProblem({ hanzi: '原谅', pinyin: 'yuánliàng', english: 'to forgive', sentence_clue: '她connais原谅你。' })).toMatch(/connais/);
    expect(noteInputProblem({ hanzi: '卡拉OK', pinyin: 'kǎlā OK', english: 'karaoke', sentence_clue: '我们去唱卡拉OK吧。' })).toBeNull();
    // An old sentence sent back unchanged never blocks another edit.
    db.raw.run("UPDATE notes SET sentence_clue = '她connais原谅你。' WHERE id = 'A'");
    await expect(updateNote(env, 'u1', 'A', { english: 'tea (drink)', sentence_clue: '她connais原谅你。' }, undefined, { audio: false, check: false })).resolves.toBeTruthy();
  });

  it('the sentence-set and Tone ear generators drop them', () => {
    const kept = keepSimpleSentences(
      [
        { hanzi: '她connais原谅你。', pinyin: '', translation: '', focus: 'core', focusNote: null, structure: null },
        { hanzi: '我原谅你了。', pinyin: '', translation: '', focus: 'core', focusNote: null, structure: null },
      ],
      { hanzi: '原谅' },
    );
    expect(kept.map((s) => s.hanzi)).toEqual(['我原谅你了。']);
    const tone = cleanToneSentences(
      { sentences: [{ frame: '我connais___。', fills: [{ word: '妈', english: 'x' }] }, { frame: '我说的是___。', fills: [{ word: '妈', english: 'I said mum.' }] }] },
      [{ hanzi: '妈', pinyin: 'mā', english: 'mum' }],
      'g',
    );
    expect(tone.map((t) => t.frame)).toEqual(['我说的是___。']);
  });
});
