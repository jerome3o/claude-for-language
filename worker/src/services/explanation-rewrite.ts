/**
 * Card explanations (notes.fun_facts, shown as "Explanation") in plain reference style.
 *
 * - `rewriteExplanations`: one batched Sonnet `structuredCall` per REWRITE_BATCH_SIZE cards (forced
 *   tool, thinking off). Each answer is checked (`explanationProblem`: the deterministic style check
 *   in shared/cards/explanation-style.ts, no Chinese the card didn't already have, not longer than
 *   the original); the ones that fail get ONE repair round, then are skipped (left as they were).
 *   Saving goes through the content service, whose `cardTextProblems` check applies as on any edit.
 * - `polishExplanations`: that rewrite as the single repair round of an AI-writing path (Generate
 *   deck, Paste a list's ✨ Write them with Claude, the card's "Write an explanation", cards Claude
 *   makes in a chat): only explanations the style check flags, never refusing anything, never
 *   touching what a person typed.
 * - The rewrite job behind `POST /api/me/notes/rewrite-explanations` (routes/explanation-rewrite.ts,
 *   MCP rewrite_card_explanations): the caller's OWN notes, a dry run with a sample by default;
 *   applied on card-check-queue in batches through the content service (`updateNote`, check off,
 *   no audio), progress saved per batch so a redelivery resumes.
 *
 * E2E_TEST_MODE: a fake rewriter (`fakeRewriteClient`) that only strips the performance.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { Env } from '../types';
import { structuredCall } from './structured-call';
import { SONNET_MODEL } from './models';
import { estimateCost } from './analytics/ai-usage';
import { trackServer } from './analytics/server-events';
import { updateNote } from './content/notes';
import { CARD_STANDARD } from '@shared/cards/standard';
import { describeExplanationStyleIssues, explanationStyleIssues, needsExplanationRewrite } from '@shared/cards/explanation-style';

export const REWRITE_MODEL = SONNET_MODEL;
export const REWRITE_BATCH_SIZE = 15;
/** How many notes a dry run rewrites to show what the result would look like. */
export const REWRITE_SAMPLE_SIZE = 10;
export const REWRITE_DEFAULT_LIMIT = 200;
export const REWRITE_MAX_LIMIT = 1000;
/** Rough tokens per note (the system prompt shared by a batch of 15, the card, the answer) for the estimate. */
const EST_INPUT_TOKENS_PER_NOTE = 450;
const EST_OUTPUT_TOKENS_PER_NOTE = 160;

export interface RewriteItem {
  id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  fun_facts: string;
  sentence_clue?: string | null;
}

export interface RewriteUsage {
  input_tokens: number;
  output_tokens: number;
}

export interface RewriteDeps {
  /** Test seam: the Anthropic client. */
  client?: Pick<Anthropic, 'messages'>;
  sleep?: (ms: number) => Promise<void>;
}

export interface RewriteResult {
  /** note id → the new explanation (only notes whose text actually changed). */
  rewritten: Map<string, string>;
  /** Notes left as they were: the answer still failed the check after the repair round, or the call failed. */
  skipped: string[];
  /** Notes the model returned unchanged (already plain). */
  unchanged: string[];
  usage: RewriteUsage;
}

export const REWRITE_SYSTEM = `You edit the explanation on Chinese flashcards for an adult learner — the field named fun_facts, which the learner sees as "Explanation". Each card gives the word or sentence, its pinyin and English, and the explanation as it stands now.

Rewrite each explanation as a plain reference note, in the register of a good learner's dictionary or a teacher's margin note:
- Keep every fact that helps the learner understand or use the item: what the characters or words mean, how they combine, how it is used, register, contrasts and look-alikes, alternatives, and where it comes from when the original says so.
- Remove what is only there to entertain or to announce: headings and labels, performance and hype, jokes, comparisons made for effect, emphatic punctuation, emoji, rhetorical questions.
- Never add a fact the original does not state; correct only what is plainly wrong. Use no Chinese the card does not already contain.
- Keep it brief — the same length or shorter: plain text, one point per line, neutral prose. Keep the original's language mix (English with the Chinese and pinyin it already quotes); pinyin with tone marks.
- When an explanation already reads this way, return it unchanged.

For reference, the house style of the whole card (the explanation is the fun_facts part):
${CARD_STANDARD}

Return every card through the rewrite_explanations tool, by its number.`;

const REWRITE_TOOL = {
  name: 'rewrite_explanations',
  description: 'The rewritten explanation of each card, by the card number.',
  input_schema: {
    type: 'object' as const,
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            index: { type: 'integer', description: 'The card number.' },
            fun_facts: { type: 'string', description: 'The explanation in plain reference style (lines separated by newlines).' },
          },
          required: ['index', 'fun_facts'],
        },
      },
    },
    required: ['items'],
  },
};

/** The user turn for one batch: a numbered block per card. Exported for tests (and the E2E fake reads it). */
export function rewritePrompt(items: RewriteItem[], notes?: Map<number, { previous: string; problem: string }>): string {
  const blocks = items.map((it, i) => {
    const head = `### ${i}\n${it.hanzi.trim()} | ${it.pinyin.trim()} | ${it.english.trim()}`;
    const repair = notes?.get(i);
    const extra = repair ? `\n(Your last version was refused: ${repair.problem}. It was:\n${repair.previous})` : '';
    return `${head}\nExplanation:\n${it.fun_facts.trim()}${extra}`;
  });
  return `Cards:\n\n${blocks.join('\n\n')}`;
}

function validateRewrite(input: unknown): Map<number, string> {
  const items = (input as { items?: unknown })?.items;
  if (!Array.isArray(items)) throw new Error('rewrite_explanations: items must be an array');
  const out = new Map<number, string>();
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const o = raw as Record<string, unknown>;
    const index = Number(o.index);
    if (!Number.isInteger(index) || typeof o.fun_facts !== 'string') continue;
    out.set(index, o.fun_facts.replace(/\r\n/g, '\n').trim());
  }
  return out;
}

const HAN = /[㐀-鿿豈-﫿]/g;

/**
 * Why a rewritten explanation can't be used (null = fine). Pure:
 * empty; still performative (shared/cards/explanation-style.ts); Chinese the card didn't already
 * have (a guard against invented content); clearly longer than the original.
 */
export function explanationProblem(item: RewriteItem, rewritten: string): string | null {
  const text = rewritten.trim();
  if (!text) return 'it is empty';
  const style = explanationStyleIssues(text);
  if (style.length) return `it still ${describeExplanationStyleIssues(style)}`;
  const known = new Set(`${item.fun_facts}${item.hanzi}${item.sentence_clue ?? ''}`.match(HAN) ?? []);
  const added = [...new Set(text.match(HAN) ?? [])].filter((c) => !known.has(c));
  if (added.length) return `it adds Chinese the card doesn't have (${added.slice(0, 6).join('')})`;
  if (text.length > Math.max(item.fun_facts.trim().length * 1.25 + 40, 80)) return 'it is longer than the original';
  return null;
}

/** The client to use: the test seam, the E2E fake, else undefined = structuredCall's real one. */
function modelClient(env: Env, deps: RewriteDeps): Pick<Anthropic, 'messages'> | undefined {
  if (deps.client) return deps.client;
  if (env.E2E_TEST_MODE === 'true') return fakeRewriteClient();
  return undefined;
}

/** Can the rewrite run here at all? */
export function rewriteAvailable(env: Env, deps: RewriteDeps = {}): boolean {
  return !!deps.client || env.E2E_TEST_MODE === 'true' || !!env.ANTHROPIC_API_KEY;
}

async function callRewrite(env: Env, items: RewriteItem[], deps: RewriteDeps, usage: RewriteUsage, notes?: Map<number, { previous: string; problem: string }>): Promise<Map<number, string>> {
  return structuredCall({
    apiKey: env.ANTHROPIC_API_KEY ?? 'test',
    model: REWRITE_MODEL,
    attempts: 2,
    system: REWRITE_SYSTEM,
    user: rewritePrompt(items, notes),
    tool: REWRITE_TOOL,
    maxTokens: 400 + items.length * 300,
    validate: validateRewrite,
    client: modelClient(env, deps),
    sleep: deps.sleep,
    timeoutMs: 60_000,
    onUsage: (u) => {
      usage.input_tokens += u.input_tokens;
      usage.output_tokens += u.output_tokens;
    },
  });
}

/**
 * Rewrite the explanations of `items` (any number; batched). One repair round for answers that
 * fail `explanationProblem`; whatever still fails — or whose call failed — is skipped. Never writes.
 */
export async function rewriteExplanations(env: Env, items: RewriteItem[], deps: RewriteDeps = {}): Promise<RewriteResult> {
  const result: RewriteResult = { rewritten: new Map(), skipped: [], unchanged: [], usage: { input_tokens: 0, output_tokens: 0 } };
  for (let start = 0; start < items.length; start += REWRITE_BATCH_SIZE) {
    const batch = items.slice(start, start + REWRITE_BATCH_SIZE);
    await rewriteBatch(env, batch, deps, result);
  }
  return result;
}

async function rewriteBatch(env: Env, batch: RewriteItem[], deps: RewriteDeps, result: RewriteResult): Promise<void> {
  let answers: Map<number, string>;
  try {
    answers = await callRewrite(env, batch, deps, result.usage);
  } catch (err) {
    console.warn('[explanation-rewrite] batch failed:', err instanceof Error ? err.message : err);
    for (const it of batch) result.skipped.push(it.id);
    return;
  }
  const retry: RewriteItem[] = [];
  const retryNotes = new Map<number, { previous: string; problem: string }>();
  batch.forEach((it, i) => {
    const text = answers.get(i);
    const problem = text === undefined ? 'it was missing from the answer' : explanationProblem(it, text);
    if (!problem) return accept(it, text!, result);
    retryNotes.set(retry.length, { previous: text ?? '(none)', problem });
    retry.push(it);
  });
  if (!retry.length) return;
  // The one repair round: the cards that failed, each with its refused version and why.
  let repaired = new Map<number, string>();
  try {
    repaired = await callRewrite(env, retry, deps, result.usage, retryNotes);
  } catch (err) {
    console.warn('[explanation-rewrite] repair round failed:', err instanceof Error ? err.message : err);
  }
  retry.forEach((it, i) => {
    const text = repaired.get(i);
    if (text !== undefined && !explanationProblem(it, text)) accept(it, text, result);
    else result.skipped.push(it.id);
  });
}

function accept(item: RewriteItem, text: string, result: RewriteResult): void {
  if (text.trim() === item.fun_facts.trim()) result.unchanged.push(item.id);
  else result.rewritten.set(item.id, text.trim());
}

// ============ The repair round of AI-writing paths ============

export interface PolishableCard {
  hanzi: string;
  pinyin?: string | null;
  english?: string | null;
  fun_facts?: string | null;
  sentence_clue?: string | null;
}

/**
 * The one repair round for explanations a model just wrote: cards whose fun_facts the style check
 * flags are rewritten in plain reference style; anything that can't be fixed is returned as it
 * was. Never throws, never refuses a card. Only for AI output — never call it on a person's text.
 */
export async function polishExplanations<T extends PolishableCard>(env: Env, cards: T[], deps: RewriteDeps = {}): Promise<T[]> {
  const flagged = cards
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => !!c.fun_facts?.trim() && needsExplanationRewrite(c.fun_facts));
  if (!flagged.length || !rewriteAvailable(env, deps)) return cards;
  try {
    const items: RewriteItem[] = flagged.map(({ c, i }) => ({
      id: String(i),
      hanzi: c.hanzi ?? '',
      pinyin: c.pinyin ?? '',
      english: c.english ?? '',
      fun_facts: c.fun_facts ?? '',
      sentence_clue: c.sentence_clue ?? null,
    }));
    const r = await rewriteExplanations(env, items, deps);
    if (r.rewritten.size || r.skipped.length) {
      void trackServer('server.explanations_rewritten', { count: r.rewritten.size, skipped: r.skipped.length, via: 'polish' }, { env });
    }
    if (!r.rewritten.size) return cards;
    return cards.map((c, i) => {
      const text = r.rewritten.get(String(i));
      return text === undefined ? c : { ...c, fun_facts: text };
    });
  } catch (err) {
    console.warn('[explanation-rewrite] polish failed, keeping the cards as written:', err instanceof Error ? err.message : err);
    return cards;
  }
}

/** One card's explanation (the single-note paths). */
export async function polishExplanation(env: Env, card: PolishableCard, deps: RewriteDeps = {}): Promise<string | null | undefined> {
  const [out] = await polishExplanations(env, [card], deps);
  return out.fun_facts;
}

// ============ Rewriting the caller's own cards ============

export class RewriteError extends Error {
  constructor(message: string, public readonly status: 400 | 404 | 409 | 503 = 400) {
    super(message);
  }
}

export interface RewriteSelection {
  deckId?: string | null;
  limit?: number;
  noteIds?: string[] | null;
}

interface NoteRow {
  id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  fun_facts: string | null;
  sentence_clue: string | null;
}

const NOTE_COLUMNS = 'n.id, n.hanzi, n.pinyin, n.english, n.fun_facts, n.sentence_clue';

/** Clamp a requested limit to 1..REWRITE_MAX_LIMIT (default REWRITE_DEFAULT_LIMIT). Pure. */
export function rewriteLimit(limit: unknown): number {
  const n = Number(limit);
  if (!Number.isFinite(n) || n <= 0) return REWRITE_DEFAULT_LIMIT;
  return Math.min(REWRITE_MAX_LIMIT, Math.floor(n));
}

/**
 * The caller's notes to rewrite: the given note_ids (their own only, with an explanation), else
 * every note of theirs (or of one deck) whose explanation the style check flags — oldest first,
 * up to `limit`. `matched` = how many qualify before the limit.
 */
export async function selectRewriteNotes(db: D1Database, userId: string, sel: RewriteSelection): Promise<{ notes: RewriteItem[]; matched: number; forced: boolean }> {
  const limit = rewriteLimit(sel.limit);
  const ids = (sel.noteIds ?? []).filter((id) => typeof id === 'string' && id).slice(0, REWRITE_MAX_LIMIT);
  if (sel.deckId) {
    const deck = await db.prepare('SELECT id FROM decks WHERE id = ? AND user_id = ?').bind(sel.deckId, userId).first();
    if (!deck) throw new RewriteError('Deck not found', 404);
  }
  let rows: NoteRow[] = [];
  if (ids.length) {
    // D1 caps bound parameters per statement: look the ids up in chunks.
    for (let i = 0; i < ids.length; i += 90) {
      const chunk = ids.slice(i, i + 90);
      const found = await db
        .prepare(
          `SELECT ${NOTE_COLUMNS} FROM notes n JOIN decks d ON d.id = n.deck_id
           WHERE d.user_id = ? AND n.id IN (${chunk.map(() => '?').join(',')})${sel.deckId ? ' AND d.id = ?' : ''}`
        )
        .bind(userId, ...chunk, ...(sel.deckId ? [sel.deckId] : []))
        .all<NoteRow>();
      rows.push(...(found.results ?? []));
    }
    const order = new Map(ids.map((id, i) => [id, i]));
    rows = rows.filter((r) => r.fun_facts?.trim()).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    return { notes: rows.slice(0, limit).map(toItem), matched: rows.length, forced: true };
  }
  const all = await db
    .prepare(
      `SELECT ${NOTE_COLUMNS} FROM notes n JOIN decks d ON d.id = n.deck_id
       WHERE d.user_id = ?${sel.deckId ? ' AND d.id = ?' : ''} AND n.fun_facts IS NOT NULL AND n.fun_facts != ''
       ORDER BY n.created_at, n.id`
    )
    .bind(userId, ...(sel.deckId ? [sel.deckId] : []))
    .all<NoteRow>();
  const flagged = (all.results ?? []).filter((r) => needsExplanationRewrite(r.fun_facts));
  return { notes: flagged.slice(0, limit).map(toItem), matched: flagged.length, forced: false };
}

function toItem(r: NoteRow): RewriteItem {
  return { id: r.id, hanzi: r.hanzi, pinyin: r.pinyin, english: r.english, fun_facts: r.fun_facts ?? '', sentence_clue: r.sentence_clue };
}

/** Estimated cost of rewriting `notes` notes (USD, rounded to cents, at least a cent when any). Pure. */
export function estimateRewriteUsd(notes: number): number {
  if (notes <= 0) return 0;
  const usd = estimateCost(REWRITE_MODEL, notes * EST_INPUT_TOKENS_PER_NOTE, notes * EST_OUTPUT_TOKENS_PER_NOTE);
  return Math.max(0.01, Math.round(usd * 100) / 100);
}

export interface RewriteDryRun {
  dry_run: true;
  matched: number;
  selected: number;
  sample: Array<{ note_id: string; hanzi: string; before: string; after: string | null; skipped?: true }>;
  estimate_usd: number;
}

/** The dry run: what would be rewritten, with the first REWRITE_SAMPLE_SIZE actually rewritten (nothing written). */
export async function rewriteDryRun(env: Env, userId: string, sel: RewriteSelection, deps: RewriteDeps = {}): Promise<RewriteDryRun> {
  const { notes, matched } = await selectRewriteNotes(env.DB, userId, sel);
  const sampleNotes = notes.slice(0, REWRITE_SAMPLE_SIZE);
  let sample: RewriteDryRun['sample'] = [];
  if (sampleNotes.length) {
    if (!rewriteAvailable(env, deps)) throw new RewriteError('The rewrite needs Claude, which is not configured here', 503);
    const r = await rewriteExplanations(env, sampleNotes, deps);
    sample = sampleNotes.map((n) => {
      const after = r.rewritten.get(n.id) ?? (r.unchanged.includes(n.id) ? n.fun_facts : null);
      return { note_id: n.id, hanzi: n.hanzi, before: n.fun_facts, after, ...(after === null ? { skipped: true as const } : {}) };
    });
  }
  return { dry_run: true, matched, selected: notes.length, sample, estimate_usd: estimateRewriteUsd(notes.length) };
}

export interface RewriteJob {
  id: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  total: number;
  done: number;
  changed: number;
  skipped: number;
  cost_usd: number;
  error: string | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
}

interface JobRow {
  id: string;
  user_id: string;
  status: RewriteJob['status'];
  note_ids: string;
  forced: number;
  total: number;
  done: number;
  changed: number;
  skipped: number;
  input_tokens: number;
  output_tokens: number;
  error: string | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
}

export function jobToApi(row: JobRow): RewriteJob {
  return {
    id: row.id,
    status: row.status,
    total: row.total,
    done: row.done,
    changed: row.changed,
    skipped: row.skipped,
    cost_usd: Math.round(estimateCost(REWRITE_MODEL, row.input_tokens, row.output_tokens) * 10000) / 10000,
    error: row.error,
    created_at: row.created_at,
    updated_at: row.updated_at,
    finished_at: row.finished_at,
  };
}

async function getJobRow(db: D1Database, jobId: string): Promise<JobRow | null> {
  return db.prepare('SELECT * FROM explanation_rewrite_jobs WHERE id = ?').bind(jobId).first<JobRow>();
}

/** The caller's job (null when it isn't theirs). */
export async function getRewriteJob(db: D1Database, userId: string, jobId: string): Promise<RewriteJob | null> {
  const row = await getJobRow(db, jobId);
  return row && row.user_id === userId ? jobToApi(row) : null;
}

export interface RewriteMessage {
  kind: 'explanations';
  jobId: string;
}

/**
 * Start applying: the notes are picked now (fixed order), then worked through on card-check-queue
 * (or in the background without a queue binding). A run of the caller's still in progress is
 * returned instead of starting a second one.
 */
export async function startRewriteJob(env: Env, userId: string, sel: RewriteSelection, bg?: { waitUntil(p: Promise<unknown>): void }, deps: RewriteDeps = {}): Promise<{ job: RewriteJob; matched: number; existing: boolean }> {
  if (!rewriteAvailable(env, deps)) throw new RewriteError('The rewrite needs Claude, which is not configured here', 503);
  const running = await env.DB
    .prepare(`SELECT * FROM explanation_rewrite_jobs WHERE user_id = ? AND status IN ('queued', 'running') AND updated_at > datetime('now', '-15 minutes') ORDER BY created_at DESC LIMIT 1`)
    .bind(userId)
    .first<JobRow>();
  if (running) return { job: jobToApi(running), matched: running.total, existing: true };
  const { notes, matched, forced } = await selectRewriteNotes(env.DB, userId, sel);
  const id = crypto.randomUUID();
  const status = notes.length ? 'queued' : 'done';
  await env.DB
    .prepare(
      `INSERT INTO explanation_rewrite_jobs (id, user_id, status, note_ids, forced, total, finished_at)
       VALUES (?, ?, ?, ?, ?, ?, ${notes.length ? 'NULL' : "datetime('now')"})`
    )
    .bind(id, userId, status, JSON.stringify(notes.map((n) => n.id)), forced ? 1 : 0, notes.length)
    .run();
  if (notes.length) {
    if (env.CARD_CHECK_QUEUE) {
      await env.CARD_CHECK_QUEUE.send({ kind: 'explanations', jobId: id });
    } else {
      const run = runRewriteJob(env, id, deps).catch((err) => console.error('[explanation-rewrite] job failed', id, err));
      if (bg) bg.waitUntil(run);
      else await run;
    }
  }
  return { job: jobToApi((await getJobRow(env.DB, id))!), matched, existing: false };
}

/**
 * Run (or resume) a job: from `done` on, one batch at a time — each note re-read (a note deleted
 * or already plain since is skipped, unless the caller named it), rewritten, written through the
 * content service — and the progress saved after every batch.
 */
export async function runRewriteJob(env: Env, jobId: string, deps: RewriteDeps = {}): Promise<'done' | 'failed' | 'missing'> {
  const job = await getJobRow(env.DB, jobId);
  if (!job) return 'missing';
  if (job.status === 'done' || job.status === 'failed') return job.status;
  await env.DB.prepare(`UPDATE explanation_rewrite_jobs SET status = 'running', updated_at = datetime('now') WHERE id = ?`).bind(jobId).run();
  const ids: string[] = JSON.parse(job.note_ids || '[]');
  let { done, changed, skipped, input_tokens, output_tokens } = job;
  let runChanged = 0;
  let runSkipped = 0;
  try {
    while (done < ids.length) {
      const batchIds = ids.slice(done, done + REWRITE_BATCH_SIZE);
      const { notes } = await selectRewriteNotes(env.DB, job.user_id, { noteIds: batchIds, limit: REWRITE_BATCH_SIZE });
      // Already plain since the job started (another run, an edit): nothing to do for it.
      const todo = job.forced ? notes : notes.filter((n) => needsExplanationRewrite(n.fun_facts));
      const r = todo.length ? await rewriteExplanations(env, todo, deps) : { rewritten: new Map<string, string>(), skipped: [], unchanged: [], usage: { input_tokens: 0, output_tokens: 0 } };
      for (const [noteId, text] of r.rewritten) {
        try {
          await updateNote(env, job.user_id, noteId, { fun_facts: text }, undefined, { check: false, audio: false });
          changed++;
          runChanged++;
        } catch (err) {
          console.warn('[explanation-rewrite] could not save', noteId, err instanceof Error ? err.message : err);
          skipped++;
          runSkipped++;
        }
      }
      skipped += r.skipped.length;
      runSkipped += r.skipped.length;
      input_tokens += r.usage.input_tokens;
      output_tokens += r.usage.output_tokens;
      done += batchIds.length;
      await env.DB
        .prepare(
          `UPDATE explanation_rewrite_jobs SET done = ?, changed = ?, skipped = ?, input_tokens = ?, output_tokens = ?, updated_at = datetime('now') WHERE id = ?`
        )
        .bind(done, changed, skipped, input_tokens, output_tokens, jobId)
        .run();
    }
    await env.DB
      .prepare(`UPDATE explanation_rewrite_jobs SET status = 'done', finished_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`)
      .bind(jobId)
      .run();
    void trackServer('server.explanations_rewritten', { count: runChanged, skipped: runSkipped, via: 'job' }, { env, userId: job.user_id });
    return 'done';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await env.DB
      .prepare(`UPDATE explanation_rewrite_jobs SET status = 'failed', error = ?, finished_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`)
      .bind(message.slice(0, 500), jobId)
      .run();
    return 'failed';
  }
}

// ============ E2E_TEST_MODE stand-in ============

/**
 * The fake rewriter: reads the numbered blocks of `rewritePrompt` and returns each explanation with
 * the performance stripped (a leading "Fun fact:"-style label, "**", emoji, "!" → "."). Deterministic.
 */
export function fakeRewrite(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s*(?:[*_>#-]+\s*)*(?:fun\s*facts?|did\s+you\s+know|小知识|trivia)[^:：\n]{0,40}[:：?？]\s*/i, '')
        .replace(/\b[A-Za-z]+\s+alert\s*[!:：！]\s*/gi, '')
        .replace(/\*\*/g, '')
        .replace(/\p{Extended_Pictographic}️?/gu, '')
        .replace(/!+/g, '.')
        .replace(/([^㐀-鿿”」』"'）)])！/g, '$1.')
        .trim()
    )
    .filter(Boolean)
    .join('\n');
}

export function fakeRewriteClient(): Pick<Anthropic, 'messages'> {
  return {
    messages: {
      create: async (params: { messages: Array<{ content: unknown }> }) => {
        const text = String(params.messages[0]?.content ?? '');
        const items: Array<{ index: number; fun_facts: string }> = [];
        const re = /### (\d+)\n[^\n]*\nExplanation:\n([\s\S]*?)(?=\n\n### \d+\n|$)/g;
        for (const m of text.matchAll(re)) {
          const body = m[2].replace(/\n\(Your last version was refused:[\s\S]*$/, '');
          items.push({ index: Number(m[1]), fun_facts: fakeRewrite(body) });
        }
        return {
          stop_reason: 'tool_use',
          usage: { input_tokens: 600 + text.length, output_tokens: 20 + items.length * 60 },
          content: [{ type: 'tool_use', id: 'fake', name: 'rewrite_explanations', input: { items } }],
        };
      },
    },
  } as unknown as Pick<Anthropic, 'messages'>;
}

// ============ Writing a missing explanation ("Write an explanation" on the card) ============

export const WRITE_SYSTEM = `You write the explanation on a Chinese flashcard for an adult learner — the field named fun_facts, which the learner sees as "Explanation". It is a short reference note in the register of a good learner's dictionary or a teacher's margin note: plain, factual, neutral prose that helps the learner understand the item and use it correctly, with nothing added to entertain.

${CARD_STANDARD}

Write only the fun_facts field, following the standard above, and return it through the write_explanation tool.`;

const WRITE_TOOL = {
  name: 'write_explanation',
  description: "The card's explanation.",
  input_schema: {
    type: 'object' as const,
    properties: { fun_facts: { type: 'string', description: 'The explanation, 3–6 short lines separated by newlines.' } },
    required: ['fun_facts'],
  },
};

/** E2E_TEST_MODE's explanation: the characters, then the meaning (deterministic). */
export function fakeExplanation(card: { hanzi: string; english: string }): string {
  const chars = [...card.hanzi].filter((c) => /[㐀-鿿]/.test(c));
  return [`${chars.join(' + ')}: ${card.english}.`, '(E2E) A plain explanation.'].join('\n');
}

/**
 * Write the explanation of a card that has none: one Sonnet `structuredCall`, then the repair
 * round (`polishExplanations`) when the answer still reads as a performance. Never writes.
 */
export async function writeExplanation(env: Env, card: { hanzi: string; pinyin: string; english: string; sentence_clue?: string | null }, deps: RewriteDeps = {}): Promise<string> {
  if (!deps.client && env.E2E_TEST_MODE === 'true') return fakeExplanation(card);
  const clue = card.sentence_clue ? `\nExample sentence on the card: ${card.sentence_clue}` : '';
  const text = await structuredCall({
    apiKey: env.ANTHROPIC_API_KEY ?? 'test',
    model: REWRITE_MODEL,
    system: WRITE_SYSTEM,
    user: `Card: ${card.hanzi} | ${card.pinyin} | ${card.english}${clue}`,
    tool: WRITE_TOOL,
    maxTokens: 700,
    validate: (input) => {
      const v = (input as { fun_facts?: unknown })?.fun_facts;
      if (typeof v !== 'string' || !v.trim()) throw new Error('write_explanation: fun_facts is empty');
      return v.replace(/\r\n/g, '\n').trim();
    },
    client: deps.client,
    sleep: deps.sleep,
    timeoutMs: 30_000,
  });
  return (await polishExplanation(env, { ...card, fun_facts: text }, deps)) ?? text;
}
