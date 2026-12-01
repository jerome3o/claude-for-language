import { beforeEach, describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import type { Env } from '../../types';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import {
  explanationProblem,
  fakeRewrite,
  fakeRewriteClient,
  getRewriteJob,
  polishExplanations,
  rewriteDryRun,
  rewriteExplanations,
  rewriteLimit,
  rewritePrompt,
  runRewriteJob,
  selectRewriteNotes,
  startRewriteJob,
  writeExplanation,
  REWRITE_SAMPLE_SIZE,
} from '../explanation-rewrite';
import { pickRewriteRequest } from '../../routes/explanation-rewrite';
import { costGroupFor } from '../../middleware/cost-guard';

const PERFORMED =
  "**Fun Fact: 逻辑 (luóji)** — **Loanword alert!** 逻辑 is a phonetic borrowing from English 'logic', with characters chosen for sound: 逻 (luó) patrol and 辑 (jí) compile. Amazing!";
const PLAIN = '逻 (luó) patrol + 辑 (jí) compile, chosen for their sound.\nA loanword from English "logic".';

/** A client answering every card through `answer(index, original)`; counts the calls. */
function scriptedClient(answer: (index: number, original: string, call: number) => string): Pick<Anthropic, 'messages'> & { calls: number } {
  const c = {
    calls: 0,
    messages: {
      create: async (params: { messages: Array<{ content: unknown }> }) => {
        const call = c.calls++;
        const text = String(params.messages[0]?.content ?? '');
        const items: Array<{ index: number; fun_facts: string }> = [];
        for (const m of text.matchAll(/### (\d+)\n[^\n]*\nExplanation:\n([\s\S]*?)(?=\n\n### \d+\n|$)/g)) {
          const original = m[2].replace(/\n\(Your last version was refused:[\s\S]*$/, '');
          items.push({ index: Number(m[1]), fun_facts: answer(Number(m[1]), original, call) });
        }
        return { stop_reason: 'tool_use', usage: { input_tokens: 1000, output_tokens: 200 }, content: [{ type: 'tool_use', id: 't', name: 'rewrite_explanations', input: { items } }] };
      },
    },
  };
  return c as unknown as Pick<Anthropic, 'messages'> & { calls: number };
}

const plainClient = () => scriptedClient((_i, original) => fakeRewrite(original));

describe('the rewrite prompt and checks', () => {
  it('numbers each card with its fields and current explanation', () => {
    const p = rewritePrompt([{ id: 'n1', hanzi: '逻辑', pinyin: 'luóji', english: 'logic', fun_facts: PERFORMED }]);
    expect(p).toContain('### 0\n逻辑 | luóji | logic\nExplanation:\n**Fun Fact');
  });

  it('explanationProblem: style, invented Chinese, length', () => {
    const item = { id: 'n1', hanzi: '逻辑', pinyin: 'luóji', english: 'logic', fun_facts: PERFORMED };
    expect(explanationProblem(item, PLAIN)).toBeNull();
    expect(explanationProblem(item, '')).toBe('it is empty');
    expect(explanationProblem(item, 'Logic!')).toMatch(/exclamation/);
    expect(explanationProblem(item, '逻辑 is like 道理.')).toMatch(/adds Chinese/);
    expect(explanationProblem(item, `${PLAIN}\n${'More words. '.repeat(40)}`)).toMatch(/longer/);
  });

  it('the E2E stand-in strips the performance and keeps the facts', () => {
    const out = fakeRewrite(PERFORMED);
    expect(out).not.toMatch(/!|Fun Fact|alert/i);
    expect(out).toContain('逻 (luó) patrol');
  });
});

describe('rewriteExplanations', () => {
  const env = { E2E_TEST_MODE: 'false' } as unknown as Env;
  const items = [
    { id: 'a', hanzi: '逻辑', pinyin: 'luóji', english: 'logic', fun_facts: PERFORMED },
    { id: 'b', hanzi: '银行', pinyin: 'yínháng', english: 'bank', fun_facts: 'Did you know? 银 (yín) silver + 行 (háng) firm!' },
  ];

  it('accepts plain answers', async () => {
    const client = plainClient();
    const r = await rewriteExplanations(env, items, { client });
    expect([...r.rewritten.keys()]).toEqual(['a', 'b']);
    expect(r.skipped).toEqual([]);
    expect(client.calls).toBe(1);
  });

  it('one repair round for an answer that fails, then skips what still fails', async () => {
    // Card 0 still performs on the first call and is fixed in the repair; card 1 never is.
    const client = scriptedClient((i, original, call) => (i === 0 && call === 0 ? 'Logic!' : i === 0 ? fakeRewrite(original) : 'Wow, a bank!'));
    const r = await rewriteExplanations(env, items, { client, sleep: async () => {} });
    expect([...r.rewritten.keys()]).toEqual(['a']);
    expect(r.skipped).toEqual(['b']);
    expect(client.calls).toBe(2);
  });

  it('a failed call skips the batch, never throws', async () => {
    const client = { messages: { create: async () => { throw new Error('down'); } } } as unknown as Pick<Anthropic, 'messages'>;
    const r = await rewriteExplanations(env, items, { client, sleep: async () => {} });
    expect(r.skipped).toEqual(['a', 'b']);
    expect(r.rewritten.size).toBe(0);
  });
});

describe('polishExplanations (the repair round of AI-writing paths)', () => {
  const env = { E2E_TEST_MODE: 'false' } as unknown as Env;
  it('only rewrites flagged explanations; plain ones and empty ones are untouched', async () => {
    const client = plainClient();
    const cards = [
      { hanzi: '逻辑', pinyin: 'luóji', english: 'logic', fun_facts: PERFORMED },
      { hanzi: '银行', pinyin: 'yínháng', english: 'bank', fun_facts: '银 (yín) silver + 行 (háng) a firm.' },
      { hanzi: '书', pinyin: 'shū', english: 'book' },
    ];
    const out = await polishExplanations(env, cards, { client });
    expect(out[0].fun_facts).not.toMatch(/!|Fun Fact/);
    expect(out[1]).toBe(cards[1]);
    expect(out[2]).toBe(cards[2]);
  });

  it('nothing flagged → no model call', async () => {
    const client = plainClient();
    await polishExplanations(env, [{ hanzi: '书', fun_facts: '书 (shū) book.' }], { client });
    expect(client.calls).toBe(0);
  });

  it('without a model it returns the cards as written', async () => {
    const cards = [{ hanzi: '逻辑', fun_facts: PERFORMED }];
    expect(await polishExplanations({} as Env, cards)).toBe(cards);
  });

  it('writeExplanation: E2E stand-in, no model call', async () => {
    const text = await writeExplanation({ E2E_TEST_MODE: 'true' } as unknown as Env, { hanzi: '银行', pinyin: 'yínháng', english: 'bank' });
    expect(text).toContain('银 + 行: bank.');
  });
});

describe('rewriting the caller’s own cards (real SQLite)', () => {
  let db: SqliteD1;
  let env: Env;

  beforeEach(async () => {
    db = await createSqliteD1();
    db.raw.run("INSERT INTO users (id, email, name, role) VALUES ('u1', 'a@x.test', 'Learner', 'student')");
    db.raw.run("INSERT INTO users (id, email, name, role) VALUES ('u2', 'b@x.test', 'Someone', 'student')");
    db.raw.run("INSERT INTO decks (id, user_id, name) VALUES ('d1', 'u1', 'Words'), ('d2', 'u1', 'More'), ('dx', 'u2', 'Theirs')");
    const notes: Array<[string, string, string, string, string, string | null]> = [
      ['n1', 'd1', '逻辑', 'luóji', 'logic', PERFORMED],
      ['n2', 'd1', '银行', 'yínháng', 'bank', '银 (yín) silver + 行 (háng) a firm.'],
      ['n3', 'd2', '熊猫', 'xióngmāo', 'panda', 'Fun fact: 熊 (xióng) bear + 猫 (māo) cat 🐼'],
      ['n4', 'd1', '书', 'shū', 'book', null],
      ['nx', 'dx', '逻辑', 'luóji', 'logic', PERFORMED],
    ];
    notes.forEach(([id, deck, hanzi, pinyin, english, ff], i) => {
      db.raw.run(
        "INSERT INTO notes (id, deck_id, hanzi, pinyin, english, fun_facts, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, '2026-01-01 00:00:00')",
        [id, deck, hanzi, pinyin, english, ff, `2026-01-0${i + 1} 00:00:00`],
      );
    });
    env = { DB: db, E2E_TEST_MODE: 'true' } as unknown as Env;
  });

  it('selects only the caller’s flagged notes (or one deck’s), oldest first', async () => {
    const all = await selectRewriteNotes(db, 'u1', {});
    expect(all.notes.map((n) => n.id)).toEqual(['n1', 'n3']);
    expect(all.matched).toBe(2);
    expect((await selectRewriteNotes(db, 'u1', { deckId: 'd2' })).notes.map((n) => n.id)).toEqual(['n3']);
    expect((await selectRewriteNotes(db, 'u1', { limit: 1 })).notes.map((n) => n.id)).toEqual(['n1']);
    await expect(selectRewriteNotes(db, 'u1', { deckId: 'dx' })).rejects.toThrow('Deck not found');
  });

  it('note_ids: those notes of the caller with an explanation, flagged or not; never someone else’s', async () => {
    const sel = await selectRewriteNotes(db, 'u1', { noteIds: ['n2', 'nx', 'n4', 'n1'] });
    expect(sel.notes.map((n) => n.id)).toEqual(['n2', 'n1']);
    expect(sel.forced).toBe(true);
  });

  it('the dry run rewrites a sample and writes nothing', async () => {
    const r = await rewriteDryRun(env, 'u1', {});
    expect(r).toMatchObject({ dry_run: true, matched: 2, selected: 2 });
    expect(r.sample).toHaveLength(2);
    expect(r.sample[0]).toMatchObject({ note_id: 'n1', hanzi: '逻辑', before: PERFORMED });
    expect(r.sample[0].after).not.toMatch(/!|Fun Fact/);
    expect(r.estimate_usd).toBeGreaterThan(0);
    expect(db.rows("SELECT fun_facts FROM notes WHERE id = 'n1'")).toEqual([{ fun_facts: PERFORMED }]);
    expect(REWRITE_SAMPLE_SIZE).toBe(10);
  });

  it('applying runs a job through the content service, resumable and idempotent', async () => {
    const { job } = await startRewriteJob(env, 'u1', {});
    // No queue binding here: the job ran in place.
    const done = await getRewriteJob(db, 'u1', job.id);
    expect(done).toMatchObject({ status: 'done', total: 2, done: 2, changed: 2, skipped: 0 });
    const [n1] = db.rows<{ fun_facts: string; updated_at: string }>("SELECT fun_facts, updated_at FROM notes WHERE id = 'n1'");
    expect(n1.fun_facts).not.toMatch(/!|Fun Fact|alert/i);
    expect(n1.fun_facts).toContain('逻 (luó) patrol');
    expect(n1.updated_at).not.toBe('2026-01-01 00:00:00');
    // Untouched: the plain note, the one without an explanation, someone else's.
    expect(db.rows("SELECT fun_facts FROM notes WHERE id = 'n2'")).toEqual([{ fun_facts: '银 (yín) silver + 行 (háng) a firm.' }]);
    expect(db.rows("SELECT fun_facts FROM notes WHERE id = 'nx'")).toEqual([{ fun_facts: PERFORMED }]);
    // Someone else can't read the job; running it again changes nothing.
    expect(await getRewriteJob(db, 'u2', job.id)).toBeNull();
    expect(await runRewriteJob(env, job.id)).toBe('done');
  });

  it('a redelivered job resumes from its cursor, and skips notes already plain', async () => {
    const { job } = await startRewriteJob({ ...env, CARD_CHECK_QUEUE: { send: async () => {} } } as unknown as Env, 'u1', {});
    expect(job.status).toBe('queued');
    // Someone fixed n1 by hand meanwhile: the run leaves it alone.
    db.raw.run("UPDATE notes SET fun_facts = '逻辑: logic.' WHERE id = 'n1'");
    expect(await runRewriteJob(env, job.id)).toBe('done');
    expect(await getRewriteJob(db, 'u1', job.id)).toMatchObject({ status: 'done', changed: 1, done: 2 });
    expect(db.rows("SELECT fun_facts FROM notes WHERE id = 'n1'")).toEqual([{ fun_facts: '逻辑: logic.' }]);
  });

  it('a second apply while one is running returns that one', async () => {
    const queued = { ...env, CARD_CHECK_QUEUE: { send: async () => {} } } as unknown as Env;
    const first = await startRewriteJob(queued, 'u1', {});
    const second = await startRewriteJob(queued, 'u1', {});
    expect(second.existing).toBe(true);
    expect(second.job.id).toBe(first.job.id);
  });

  it('nothing to rewrite → a finished, empty job', async () => {
    const { job } = await startRewriteJob(env, 'u1', { deckId: 'd1', noteIds: ['n4'] });
    expect(job).toMatchObject({ status: 'done', total: 0 });
  });

  it('the stand-in client is the one E2E_TEST_MODE uses', () => {
    expect(fakeRewriteClient()).toBeTruthy();
  });
});

describe('the endpoint', () => {
  it('parses the request: dry run by default, limits checked', () => {
    expect(pickRewriteRequest({})).toEqual({ dryRun: true, sel: { deckId: null, limit: undefined, noteIds: null } });
    expect(pickRewriteRequest({ dry_run: false, deck_id: 'd1', limit: 50, note_ids: ['a'] })).toEqual({ dryRun: false, sel: { deckId: 'd1', limit: 50, noteIds: ['a'] } });
    expect(pickRewriteRequest({ dry_run: 'no' })).toEqual({ error: 'dry_run must be true or false' });
    expect(pickRewriteRequest({ limit: 0 })).toHaveProperty('error');
    expect(pickRewriteRequest({ note_ids: [1] })).toHaveProperty('error');
    expect(rewriteLimit(undefined)).toBe(200);
    expect(rewriteLimit(5000)).toBe(1000);
  });

  it('is in the cost guard’s jobs group; reading a job is free', () => {
    expect(costGroupFor('POST', '/api/me/notes/rewrite-explanations')).toBe('jobs');
    expect(costGroupFor('GET', '/api/me/notes/rewrite-explanations/j1')).toBeNull();
  });
});
