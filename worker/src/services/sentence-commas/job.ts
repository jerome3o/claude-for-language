/**
 * Putting the clause commas back (docs/AUDIO.md "Putting the commas back") — the admin repair job.
 *
 * Stored example sentences written while the prompts said "one clause / no comma" run two clauses together
 * (没有咖啡了他只好喝茶) and the voice pauses in the wrong place. A run walks the card sentences
 * (`notes.sentence_clue`, phase `clue`) and then the sentence-set rows (`note_sentences`, phase `sentence`) of one
 * account or all of them, in id order:
 *
 * 1. `classifySentence` (./rules.ts, pure): already punctuated → skip; a twin in the same note with its comma →
 *    fixed from it with no model call; else the pre-filter (≥ MIN_HAN characters + a clause-join signal).
 *    A sentence a real run already decided on (sentence_comma_checks, same text hash) is skipped: idempotent.
 * 2. Batches of COMMA_BATCH_SIZE go to Claude in ONE `structuredCall` (forced tool, thinking off, the last attempt
 *    on Haiku). Each answer passes `checkCommaFix` (same characters, only ， inserted + one final mark) and
 *    `punctuatePinyin` (the stored pinyin gets its comma by alignment), or the sentence keeps its text.
 * 3. A fix is written by the content service (`repunctuateSentence`: compare-and-set on the text, devices get it
 *    through their syncs) which queues the stale clip on tts-queue at batch priority.
 *
 * A dry run writes nothing but its run row: it counts every candidate in scope and sends the first `max_items`
 * Claude candidates for a before / after sample. A real run works on at most `max_items` sentences.
 * Progress (phase + cursor + counts) is saved after every batch; a delivery stops after DELIVERY_BUDGET_MS and
 * sends itself again on card-check-queue (`{ kind: 'sentence_commas', jobId }`), so a run resumes.
 *
 * Stray foreign words (docs/AUDIO.md "Stray foreign words"): a sentence with non-Chinese letters in it
 * (她connais原谅你一次就不错了) goes in the same batches, marked; Claude takes the word out (or puts the obvious
 * Chinese) and corrects the English; `checkLettersFix` checks it, the pinyin is REBUILT by the app's word-joined
 * helper (`appPinyinWithWord` / `appPinyin`), and `rewriteSentenceText` writes it + queues its clip. One that can't
 * be validated is dropped (`dropSentence`: a set row deleted, the normal top-up writes new ones, or the card
 * sentence cleared).
 *
 * E2E_TEST_MODE: a fake model (`fakeCommaClient`, rules.ts `fakeCommaFix`) checked before any real call.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { Env } from '../../types';
import { structuredCall } from '../structured-call';
import { HAIKU_MODEL, SONNET_MODEL } from '../models';
import { estimateCost } from '../analytics/ai-usage';
import { ContentError } from '../content/decks';
import { dropSentence, repunctuateSentence, rewriteSentenceText } from '../content/sentences';
import { appPinyin, appPinyinWithWord } from '../answer-check';
import { strayLetters } from '@shared/cards/sentenceScript';
import { checkCommaFix, checkLettersFix, classifySentence, fakeCommaFix, fakeLettersFix, punctuatePinyin, type AppliedCommaFix, type CommaSignal } from './rules';

export const COMMA_MODEL = SONNET_MODEL;
export const COMMA_BATCH_SIZE = 25;
/** Rows read per scan query. */
export const SCAN_PAGE = 200;
export const DEFAULT_RUN_LIMIT = 300;
export const MAX_RUN_LIMIT = 5000;
export const DEFAULT_SAMPLE = 20;
export const MAX_SAMPLE = 50;
/** Twin fixes kept in a run's sample (on top of the model's). */
export const MAX_TWIN_SAMPLE = 10;
/** One queue delivery works this long, then saves and sends itself again. */
export const DELIVERY_BUDGET_MS = 45_000;
/** Estimated tokens per sentence sent (the system + tool shared across a batch, plus the line and its answer). */
const EST_INPUT_PER_SENTENCE = 60;
const EST_OUTPUT_PER_SENTENCE = 30;

export type CommaPhase = 'clue' | 'sentence' | 'done';
export type SentenceKind = 'clue' | 'sentence';

export interface CommaDeps {
  /** Test seam: the Anthropic client. */
  client?: Pick<Anthropic, 'messages'>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Override DELIVERY_BUDGET_MS (tests). */
  budgetMs?: number;
}

// ============ The model call ============

export const COMMA_SYSTEM = `You restore missing commas in Chinese example sentences on a learner's flashcards. The sentences are read aloud by text-to-speech, which pauses only where the punctuation is. Many were written as two clauses run together with no comma — 没有咖啡了他只好喝茶 — so the voice pauses in the wrong place.

For each numbered sentence, decide where a careful native editor would put a comma and return the sentence with it:
- A second clause gets its comma: 没有咖啡了，他只好喝茶。 / 我很累，但是很开心。 / 如果明天下雨，我们就不去了。 / 下课以后，我们去吃饭吧。
- A sentence that is one clause, or reads naturally without a pause, is returned unchanged (changed: false): 我一到家就睡觉。 / 只要努力就能成功。 / 我觉得他今天不会来。 Never add a comma only to make a pause.

Hard rules — an answer that breaks one is thrown away:
- Never change, add, remove or reorder a character. Keep every existing mark where it is.
- The only mark you may insert inside a sentence is ， (the full-width comma). Never 、 ； ： or a full stop in the middle.
- At most one 。, ？ or ！ may be added at the very end, and only when the sentence has no final mark.
- Answer every sentence, by its number.

Some sentences are marked [foreign word: …]: a word in another language (English, French …) got into the Chinese, and the voice reads it aloud. For those — and only those — return the sentence with that word taken out, or replaced by the obvious Chinese when the sentence needs it (她connais原谅你一次就不错了 → 她能原谅你一次就不错了), every other character kept as it is, the card's word still in it, a comma where a second clause needs one, changed: true. Also give "english": the English line corrected to match the new sentence; leave "english" out when the English given still matches. When the sentence can't be saved that way, return changed: false.`;

const COMMA_TOOL = {
  name: 'punctuate_sentences',
  description: 'Each sentence, by its number: changed false when it needs no comma, else the sentence with its comma(s).',
  input_schema: {
    type: 'object' as const,
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            index: { type: 'integer', description: 'The sentence number.' },
            changed: { type: 'boolean', description: 'true = a comma was inserted.' },
            sentence: { type: 'string', description: 'When changed: the whole sentence with its comma(s), every character as given (a marked foreign word taken out or put in Chinese).' },
            english: { type: 'string', description: 'Only for a [foreign word] sentence whose English no longer matches: the corrected English line.' },
          },
          required: ['index', 'changed'],
        },
      },
    },
    required: ['items'],
  },
};

/** One sentence for the model: a stray-foreign-word one carries what it needs to be rewritten. */
export interface PromptItem {
  text: string;
  letters?: { stray: string[]; word: string | null; english: string | null };
}

/** The user turn: one numbered line per sentence (a marked line under a foreign-word one). Exported for tests (and the E2E fake reads it). */
export function commaPrompt(sentences: ReadonlyArray<string | PromptItem>): string {
  return sentences
    .map((raw, i) => {
      const it = typeof raw === 'string' ? { text: raw } : raw;
      const line = `${i}. ${it.text.trim()}`;
      if (!it.letters) return line;
      const parts = [`foreign word: ${it.letters.stray.map((x) => `"${x}"`).join(', ')}`];
      if (it.letters.word) parts.push(`the card's word: ${it.letters.word}`);
      if (it.letters.english) parts.push(`English now: "${it.letters.english}"`);
      return `${line}\n   [${parts.join(' · ')}]`;
    })
    .join('\n');
}

export interface CommaAnswer {
  /** The proposed sentence; null = unchanged. */
  sentence: string | null;
  /** A foreign-word sentence's corrected English; null = keep the stored one. */
  english: string | null;
}

/** The tool input → index → the answer. Missing indexes stay missing. Throws on a bad shape. */
export function parseCommaAnswer(input: unknown, count: number): Map<number, CommaAnswer> {
  const items = (input as { items?: unknown })?.items;
  if (!Array.isArray(items)) throw new Error('items must be a list');
  const out = new Map<number, CommaAnswer>();
  for (const raw of items) {
    const it = raw as { index?: unknown; changed?: unknown; sentence?: unknown; english?: unknown };
    if (typeof it?.index !== 'number' || !Number.isInteger(it.index) || it.index < 0 || it.index >= count || out.has(it.index)) continue;
    const english = typeof it.english === 'string' && it.english.trim() ? it.english.trim() : null;
    if (it.changed === true && typeof it.sentence === 'string' && it.sentence.trim()) out.set(it.index, { sentence: it.sentence.trim(), english });
    else if (it.changed === false || it.changed === undefined) out.set(it.index, { sentence: null, english: null });
  }
  if (count > 0 && out.size === 0) throw new Error('no sentence was answered');
  return out;
}

export interface CommaUsage {
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
}

function modelClient(env: Env, deps: CommaDeps): Pick<Anthropic, 'messages'> | undefined {
  if (deps.client) return deps.client;
  // The E2E stand-in comes first: no E2E path ever reaches the real API.
  if (env.E2E_TEST_MODE === 'true') return fakeCommaClient();
  return undefined;
}

export function commaRepairAvailable(env: Env, deps: CommaDeps = {}): boolean {
  return !!deps.client || env.E2E_TEST_MODE === 'true' || !!env.ANTHROPIC_API_KEY;
}

/** One batched call: index → the answer. Throws StructuredCallError when it fails. */
export async function punctuateSentences(env: Env, sentences: ReadonlyArray<string | PromptItem>, deps: CommaDeps, usage: CommaUsage): Promise<Map<number, CommaAnswer>> {
  return structuredCall({
    apiKey: env.ANTHROPIC_API_KEY ?? 'test',
    model: COMMA_MODEL,
    fallbackModel: HAIKU_MODEL,
    system: COMMA_SYSTEM,
    cacheSystem: true,
    user: commaPrompt(sentences),
    tool: COMMA_TOOL,
    maxTokens: 300 + sentences.length * 80,
    validate: (input) => parseCommaAnswer(input, sentences.length),
    client: modelClient(env, deps),
    sleep: deps.sleep,
    timeoutMs: 60_000,
    onUsage: (u, model) => {
      usage.input_tokens += u.input_tokens;
      usage.output_tokens += u.output_tokens;
      usage.cost_usd += estimateCost(model, u.input_tokens, u.output_tokens);
    },
  });
}

/**
 * E2E_TEST_MODE's model: reads the numbered lines and answers each — a sentence with a stray foreign word with
 * `fakeLettersFix` (the word taken out), any other with `fakeCommaFix`. Deterministic.
 */
export function fakeCommaClient(): Pick<Anthropic, 'messages'> {
  return {
    messages: {
      create: async (params: { messages: Array<{ content: unknown }> }) => {
        const text = String(params.messages[0]?.content ?? '');
        const items: Array<{ index: number; changed: boolean; sentence?: string }> = [];
        for (const m of text.matchAll(/^(\d+)\. (.*)$/gm)) {
          const fixed = strayLetters(m[2]).length ? fakeLettersFix(m[2]) : fakeCommaFix(m[2]);
          items.push(fixed === m[2].trim() ? { index: Number(m[1]), changed: false } : { index: Number(m[1]), changed: true, sentence: fixed });
        }
        return {
          stop_reason: 'tool_use',
          usage: { input_tokens: 500 + text.length, output_tokens: 10 + items.length * 25 },
          content: [{ type: 'tool_use', id: 'fake', name: COMMA_TOOL.name, input: { items } }],
        };
      },
    },
  } as unknown as Pick<Anthropic, 'messages'>;
}

/** Estimated model cost (USD) of sending `sentences` sentences. Pure. */
export function estimateCommaUsd(sentences: number): number {
  if (sentences <= 0) return 0;
  return Math.round(estimateCost(COMMA_MODEL, sentences * EST_INPUT_PER_SENTENCE, sentences * EST_OUTPUT_PER_SENTENCE) * 100) / 100;
}

// ============ The scan ============

interface ScanRow {
  id: string;
  note_id: string;
  hanzi: string;
  pinyin: string | null;
  /** The note's other sentences that have a comma, newline-joined. */
  twins: string | null;
  /** The card's word and its pinyin (a rewritten sentence's pinyin reads the word as the card does). */
  word: string | null;
  word_pinyin: string | null;
  translation: string | null;
}

/**
 * Cheap SQL narrowing before the pure pre-filter: long enough with no comma / 、 / ； yet, or any letter that isn't
 * a Han character (Latin, accented, Greek, Cyrillic, kana, hangul, full-width Latin).
 */
const NARROW = (col: string) =>
  `((length(${col}) >= 5 AND instr(${col}, '，') = 0 AND instr(${col}, ',') = 0 AND instr(${col}, '、') = 0 AND instr(${col}, '；') = 0)
    OR ${col} GLOB '*[A-Za-zÀ-ɏͰ-ϿЀ-ӿ぀-ヿ가-힯Ａ-ｚ]*')`;

/** One page of rows after `cursor` in `phase`, for one account (or all). */
export async function scanPage(db: D1Database, phase: SentenceKind, scopeUserId: string | null, cursor: string, limit = SCAN_PAGE): Promise<ScanRow[]> {
  if (phase === 'clue') {
    const scope = scopeUserId ? 'AND n.deck_id IN (SELECT id FROM decks WHERE user_id = ?)' : '';
    const rows = await db
      .prepare(
        `SELECT n.id, n.id AS note_id, n.sentence_clue AS hanzi, n.sentence_clue_pinyin AS pinyin,
                n.hanzi AS word, n.pinyin AS word_pinyin, n.sentence_clue_translation AS translation,
                (SELECT group_concat(s.hanzi, char(10)) FROM note_sentences s
                  WHERE s.note_id = n.id AND s.is_card = 0 AND instr(s.hanzi, '，') > 0) AS twins
           FROM notes n
          WHERE n.id > ? ${scope} AND n.sentence_clue IS NOT NULL AND ${NARROW('n.sentence_clue')}
          ORDER BY n.id LIMIT ?`,
      )
      .bind(...(scopeUserId ? [cursor, scopeUserId, limit] : [cursor, limit]))
      .all<ScanRow>();
    return rows.results ?? [];
  }
  const scope = scopeUserId ? 'AND s.note_id IN (SELECT n.id FROM notes n JOIN decks d ON d.id = n.deck_id WHERE d.user_id = ?)' : '';
  const rows = await db
    .prepare(
      `SELECT s.id, s.note_id, s.hanzi, s.pinyin, s.translation, w.hanzi AS word, w.pinyin AS word_pinyin,
              (SELECT group_concat(t.hanzi, char(10)) FROM note_sentences t
                WHERE t.note_id = s.note_id AND t.id != s.id AND instr(t.hanzi, '，') > 0) AS twins
         FROM note_sentences s JOIN notes w ON w.id = s.note_id
        WHERE s.id > ? AND s.is_card = 0 ${scope} AND ${NARROW('s.hanzi')}
        ORDER BY s.id LIMIT ?`,
    )
    .bind(...(scopeUserId ? [cursor, scopeUserId, limit] : [cursor, limit]))
    .all<ScanRow>();
  return rows.results ?? [];
}

/** A short hash of a sentence's text (the check rows keep no sentence text). */
export async function textHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text.trim()));
  return Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function checkedHashes(db: D1Database, kind: SentenceKind, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const rows = await db
      .prepare(`SELECT target_id, text_hash FROM sentence_comma_checks WHERE kind = ? AND target_id IN (${chunk.map(() => '?').join(', ')})`)
      .bind(kind, ...chunk)
      .all<{ target_id: string; text_hash: string }>();
    for (const r of rows.results ?? []) out.set(r.target_id, r.text_hash);
  }
  return out;
}

async function recordCheck(db: D1Database, kind: SentenceKind, row: Pick<ScanRow, 'id' | 'note_id'>, text: string, outcome: 'fixed' | 'unchanged' | 'rejected'): Promise<void> {
  await db
    .prepare(
      `INSERT INTO sentence_comma_checks (kind, target_id, note_id, text_hash, outcome, checked_at) VALUES (?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(kind, target_id) DO UPDATE SET text_hash = excluded.text_hash, outcome = excluded.outcome, checked_at = excluded.checked_at`,
    )
    .bind(kind, row.id, row.note_id, await textHash(text), outcome)
    .run();
}

// ============ Runs ============

export interface CommaCounts {
  /** Rows read (already narrowed by SQL: no comma yet, long enough). */
  scanned: number;
  /** Skipped: a real run already decided on this exact text. */
  already_checked: number;
  /** Worth a look: twins + Claude candidates. */
  candidates: number;
  twins: number;
  for_model: number;
  by_signal: Partial<Record<CommaSignal, number>>;
  /** Sentences with a stray foreign word (a class of their own; also counted in `candidates`). */
  letters: number;
  /** ...rewritten (dry run: would be). */
  letters_fixed: number;
  /** ...dropped because the rewrite could not be validated (dry run: would be). */
  letters_dropped: number;
  /** Sent to Claude (a dry run: only its sample). */
  sent_to_model: number;
  /** Written (real run) / would be written (dry run's sample + every twin). */
  fixed: number;
  unchanged: number;
  /** Claude's answer broke a hard rule (or its comma would split a pinyin word): the sentence kept its text. */
  rejected: number;
  /** The call failed or skipped the sentence: not recorded, the next run asks again. */
  failed: number;
  /** Changed since it was read: not written. */
  stale: number;
  /** Fixed, but its stored pinyin could not be lined up with the characters, so it kept its old pinyin. */
  pinyin_kept: number;
  clips_queued: number;
  limit_reached: boolean;
}

export interface CommaSampleItem {
  kind: SentenceKind;
  id: string;
  note_id: string;
  via: 'model' | 'twin' | 'letters';
  before: string;
  after: string | null;
  english_before?: string | null;
  english_after?: string | null;
  pinyin_before?: string | null;
  pinyin_after?: string | null;
  outcome: 'fixed' | 'would_fix' | 'unchanged' | 'rejected' | 'failed' | 'stale' | 'dropped' | 'would_drop';
  reason?: string;
}

interface RunRow {
  id: string;
  started_by: string;
  scope_user_id: string | null;
  dry_run: number;
  max_items: number;
  status: 'queued' | 'running' | 'done' | 'failed';
  phase: CommaPhase;
  cursor: string;
  counts: string;
  sample: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  error: string | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
}

export interface CommaRun {
  id: string;
  status: RunRow['status'];
  dry_run: boolean;
  scope: string;
  max_items: number;
  phase: CommaPhase;
  counts: CommaCounts;
  sample: CommaSampleItem[];
  cost_usd: number;
  /** Dry run: the estimated model cost of a real run over every Claude candidate found. */
  estimate_usd: number | null;
  summary: string;
  error: string | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
}

export function emptyCounts(): CommaCounts {
  return {
    scanned: 0, already_checked: 0, candidates: 0, twins: 0, for_model: 0, by_signal: {}, letters: 0, letters_fixed: 0, letters_dropped: 0, sent_to_model: 0,
    fixed: 0, unchanged: 0, rejected: 0, failed: 0, stale: 0, pinyin_kept: 0, clips_queued: 0, limit_reached: false,
  };
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  try {
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

const n = (v: number) => v.toLocaleString('en-US');

/** One line saying where a run is. Pure. */
export function runSummary(run: Pick<CommaRun, 'status' | 'dry_run' | 'scope' | 'counts' | 'cost_usd' | 'estimate_usd' | 'max_items'>): string {
  const c = run.counts;
  const who = run.scope === 'all' ? 'all accounts' : `account ${run.scope}`;
  const found = `${n(c.scanned)} sentences read, ${n(c.candidates)} candidates (${n(c.for_model)} for Claude, ${n(c.twins)} fixed from a twin, ${n(c.letters)} with a stray foreign word), ${n(c.already_checked)} already checked`;
  const letters = c.letters
    ? ` Stray foreign words: ${n(c.letters_fixed)} ${run.dry_run ? 'would be rewritten' : 'rewritten'}, ${n(c.letters_dropped)} ${run.dry_run ? 'would be dropped' : 'dropped'}.`
    : '';
  if (run.dry_run) {
    return `${run.status === 'done' ? 'Dry run done' : `Dry run ${run.status}`} (${who}): ${found}. Sample of ${n(c.sent_to_model)} sent to Claude: ` +
      `${n(c.fixed)} would get a comma (twins included), ${n(c.unchanged)} unchanged, ${n(c.rejected)} refused, ${n(c.failed)} failed.${letters} ` +
      `A real run over all ${n(c.for_model + c.letters)} Claude candidates ≈ $${(run.estimate_usd ?? 0).toFixed(2)} (this dry run: $${run.cost_usd.toFixed(3)}). Nothing was written.`;
  }
  return `Run ${run.status} (${who}, at most ${n(run.max_items)}): ${found}. ${n(c.fixed)} fixed (${n(c.clips_queued)} new clips queued, ${n(c.pinyin_kept)} kept their pinyin), ` +
    `${n(c.unchanged)} unchanged, ${n(c.rejected)} refused, ${n(c.failed)} failed (asked again next run), ${n(c.stale)} changed meanwhile` +
    `${c.limit_reached ? ' — stopped at the limit; run again for more' : ''}.${letters} Model cost $${run.cost_usd.toFixed(3)}.`;
}

export function runToApi(row: RunRow): CommaRun {
  const counts = { ...emptyCounts(), ...parseJson<Partial<CommaCounts>>(row.counts, {}) };
  const dry = row.dry_run === 1;
  const base = {
    id: row.id,
    status: row.status,
    dry_run: dry,
    scope: row.scope_user_id ?? 'all',
    max_items: row.max_items,
    phase: row.phase,
    counts,
    sample: parseJson<CommaSampleItem[]>(row.sample, []),
    cost_usd: Math.round((row.cost_usd ?? 0) * 10000) / 10000,
    estimate_usd: dry ? estimateCommaUsd(counts.for_model + counts.letters) : null,
    error: row.error,
    created_at: row.created_at,
    updated_at: row.updated_at,
    finished_at: row.finished_at,
  };
  return { ...base, summary: runSummary(base) };
}

async function getRunRow(db: D1Database, id: string): Promise<RunRow | null> {
  return db.prepare('SELECT * FROM sentence_comma_runs WHERE id = ?').bind(id).first<RunRow>();
}

export async function getCommaRun(db: D1Database, id: string): Promise<CommaRun | null> {
  const row = await getRunRow(db, id);
  return row ? runToApi(row) : null;
}

export async function listCommaRuns(db: D1Database, limit = 10): Promise<CommaRun[]> {
  const rows = await db.prepare('SELECT * FROM sentence_comma_runs ORDER BY created_at DESC, rowid DESC LIMIT ?').bind(limit).all<RunRow>();
  return (rows.results ?? []).map(runToApi);
}

export class CommaRunError extends Error {
  constructor(message: string, public readonly status: 400 | 404 | 503) {
    super(message);
  }
}

/** `limit` → the run's cap (a dry run: its sample size). Pure. */
export function runLimit(dryRun: boolean, limit: unknown): number {
  const fallback = dryRun ? DEFAULT_SAMPLE : DEFAULT_RUN_LIMIT;
  const max = dryRun ? MAX_SAMPLE : MAX_RUN_LIMIT;
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit < 1) return fallback;
  return Math.min(max, Math.floor(limit));
}

export interface CommaQueueMessage {
  kind: 'sentence_commas';
  jobId: string;
}

async function sendRun(env: Env, runId: string): Promise<boolean> {
  if (!env.CARD_CHECK_QUEUE) return false;
  await env.CARD_CHECK_QUEUE.send({ kind: 'sentence_commas', jobId: runId });
  return true;
}

/**
 * Start a run (dry by default at the route). One run at a time: a run still going (touched in the last
 * 15 minutes) is returned instead of starting another.
 */
export async function startCommaRun(
  env: Env,
  startedBy: string,
  opts: { scopeUserId: string | null; dryRun: boolean; limit?: unknown },
  bg?: { waitUntil(p: Promise<unknown>): void },
  deps: CommaDeps = {},
): Promise<{ run: CommaRun; existing: boolean }> {
  if (!commaRepairAvailable(env, deps)) throw new CommaRunError('The repair needs Claude, which is not configured here', 503);
  const running = await env.DB
    .prepare(`SELECT * FROM sentence_comma_runs WHERE status IN ('queued', 'running') AND updated_at > datetime('now', '-15 minutes') ORDER BY created_at DESC LIMIT 1`)
    .first<RunRow>();
  if (running) return { run: runToApi(running), existing: true };
  const id = crypto.randomUUID();
  await env.DB
    .prepare('INSERT INTO sentence_comma_runs (id, started_by, scope_user_id, dry_run, max_items, counts) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, startedBy, opts.scopeUserId, opts.dryRun ? 1 : 0, runLimit(opts.dryRun, opts.limit), JSON.stringify(emptyCounts()))
    .run();
  if (!(await sendRun(env, id).catch(() => false))) {
    const run = runCommaJob(env, id, deps).catch((err) => console.error('[sentence-commas] run failed', id, err));
    if (bg) bg.waitUntil(run);
    else await run;
  }
  return { run: (await getCommaRun(env.DB, id))!, existing: false };
}

interface Working {
  counts: CommaCounts;
  sample: CommaSampleItem[];
  usage: CommaUsage;
  /** Real run: sentences worked on (twins + sent to Claude). Dry run: sentences sent to Claude. */
  worked: number;
}

/**
 * Run (or resume) a run from its saved phase + cursor. Returns 'continued' when it handed itself to the next
 * queue delivery.
 */
export async function runCommaJob(env: Env, runId: string, deps: CommaDeps = {}): Promise<'done' | 'continued' | 'failed' | 'missing'> {
  const row = await getRunRow(env.DB, runId);
  if (!row) return 'missing';
  if (row.status === 'done' || row.status === 'failed') return row.status;
  const now = deps.now ?? (() => Date.now());
  const started = now();
  const budget = deps.budgetMs ?? DELIVERY_BUDGET_MS;
  const dry = row.dry_run === 1;
  const w: Working = {
    counts: { ...emptyCounts(), ...parseJson<Partial<CommaCounts>>(row.counts, {}) },
    sample: parseJson<CommaSampleItem[]>(row.sample, []),
    usage: { input_tokens: row.input_tokens, output_tokens: row.output_tokens, cost_usd: row.cost_usd ?? 0 },
    worked: 0,
  };
  w.worked = dry ? w.counts.sent_to_model : w.counts.twins + w.counts.sent_to_model;
  let phase: CommaPhase = row.phase;
  let cursor = row.cursor;
  const save = async (status: RunRow['status'], finished = false) => {
    await env.DB
      .prepare(
        `UPDATE sentence_comma_runs SET status = ?, phase = ?, cursor = ?, counts = ?, sample = ?, input_tokens = ?, output_tokens = ?, cost_usd = ?,
                updated_at = datetime('now'), finished_at = ${finished ? "datetime('now')" : 'finished_at'} WHERE id = ?`,
      )
      .bind(status, phase, cursor, JSON.stringify(w.counts), JSON.stringify(w.sample), w.usage.input_tokens, w.usage.output_tokens, w.usage.cost_usd, runId)
      .run();
  };
  // Twins never crowd Claude's answers out of the sample.
  const addSample = (item: CommaSampleItem) => {
    const twins = w.sample.filter((s) => s.via === 'twin').length;
    if (item.via === 'twin' ? twins < MAX_TWIN_SAMPLE : w.sample.length - twins < MAX_SAMPLE) w.sample.push(item);
  };

  try {
    await save('running');
    while (phase !== 'done') {
      const kind: SentenceKind = phase;
      const rows = await scanPage(env.DB, kind, row.scope_user_id, cursor);
      const checked = await checkedHashes(env.DB, kind, rows.map((r) => r.id));
      let pending: ScanRow[] = [];
      let stop = false;
      for (const r of rows) {
        w.counts.scanned++;
        const prior = checked.get(r.id);
        if (prior && prior === (await textHash(r.hanzi))) {
          w.counts.already_checked++;
          cursor = r.id;
          continue;
        }
        const cls = classifySentence(r.hanzi, (r.twins ?? '').split('\n').filter(Boolean), r.word);
        if (cls) {
          w.counts.candidates++;
          if (cls.kind === 'letters') {
            w.counts.letters++;
            if (w.worked < row.max_items) {
              pending.push(r);
              w.worked++;
            }
          } else if (cls.kind === 'twin') {
            w.counts.twins++;
            if (!dry) w.worked++;
            await applyFix(env, kind, r, cls.fix, 'twin', dry, w, addSample);
          } else {
            w.counts.for_model++;
            for (const s of cls.signals) w.counts.by_signal[s] = (w.counts.by_signal[s] ?? 0) + 1;
            if (w.worked < row.max_items) {
              pending.push(r);
              w.worked++;
            }
          }
        }
        cursor = r.id;
        if (pending.length >= COMMA_BATCH_SIZE) {
          await flush(env, kind, pending, dry, w, addSample, deps);
          pending = [];
          await save('running');
        }
        if (!dry && w.worked >= row.max_items) {
          stop = true;
          break;
        }
        if (now() - started > budget && pending.length === 0 && (await canContinueLater(env))) break;
      }
      if (pending.length) await flush(env, kind, pending, dry, w, addSample, deps);
      if (stop) {
        w.counts.limit_reached = true;
        await save('done', true);
        return 'done';
      }
      if (rows.length < SCAN_PAGE && (rows.length === 0 || cursor === rows[rows.length - 1].id)) {
        phase = kind === 'clue' ? 'sentence' : 'done';
        cursor = '';
      }
      if (phase === 'done') break;
      await save('running');
      if (now() - started > budget && (await sendRun(env, runId).catch(() => false))) return 'continued';
    }
    await save('done', true);
    return 'done';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[sentence-commas] run crashed', runId, message);
    await env.DB
      .prepare(`UPDATE sentence_comma_runs SET status = 'failed', error = ?, counts = ?, sample = ?, updated_at = datetime('now'), finished_at = datetime('now') WHERE id = ?`)
      .bind(message.slice(0, 500), JSON.stringify(w.counts), JSON.stringify(w.sample), runId)
      .run();
    return 'failed';
  }
}

/** Only a run with a queue to come back on stops early mid-page. */
async function canContinueLater(env: Env): Promise<boolean> {
  return !!env.CARD_CHECK_QUEUE;
}

async function flush(
  env: Env,
  kind: SentenceKind,
  rows: ScanRow[],
  dry: boolean,
  w: Working,
  addSample: (item: CommaSampleItem) => void,
  deps: CommaDeps,
): Promise<void> {
  w.counts.sent_to_model += rows.length;
  const stray = rows.map((r) => strayLetters(r.hanzi, { word: r.word }));
  let answers: Map<number, CommaAnswer>;
  try {
    const items: PromptItem[] = rows.map((r, i) =>
      stray[i].length ? { text: r.hanzi, letters: { stray: stray[i], word: r.word, english: r.translation } } : { text: r.hanzi },
    );
    answers = await punctuateSentences(env, items, deps, w.usage);
  } catch (err) {
    console.warn('[sentence-commas] batch failed:', err instanceof Error ? err.message : err);
    w.counts.failed += rows.length;
    for (const [i, r] of rows.entries()) addSample({ kind, id: r.id, note_id: r.note_id, via: stray[i].length ? 'letters' : 'model', before: r.hanzi, after: null, outcome: 'failed', reason: 'the call failed' });
    return;
  }
  for (const [i, r] of rows.entries()) {
    if (!answers.has(i)) {
      w.counts.failed++;
      addSample({ kind, id: r.id, note_id: r.note_id, via: stray[i].length ? 'letters' : 'model', before: r.hanzi, after: null, outcome: 'failed', reason: 'missing from the answer' });
      continue;
    }
    if (stray[i].length) {
      await applyLetters(env, kind, r, answers.get(i)!, dry, w, addSample);
      continue;
    }
    const proposed = answers.get(i)!.sentence;
    const check = proposed ? checkCommaFix(r.hanzi, proposed) : ({ ok: true, changed: false } as const);
    if (!check.ok) {
      w.counts.rejected++;
      addSample({ kind, id: r.id, note_id: r.note_id, via: 'model', before: r.hanzi, after: proposed ?? null, outcome: 'rejected', reason: check.reason });
      if (!dry) await recordCheck(env.DB, kind, r, r.hanzi, 'rejected');
      continue;
    }
    if (!check.changed) {
      w.counts.unchanged++;
      addSample({ kind, id: r.id, note_id: r.note_id, via: 'model', before: r.hanzi, after: r.hanzi, outcome: 'unchanged' });
      if (!dry) await recordCheck(env.DB, kind, r, r.hanzi, 'unchanged');
      continue;
    }
    await applyFix(env, kind, r, check, 'model', dry, w, addSample);
  }
}

async function applyFix(
  env: Env,
  kind: SentenceKind,
  r: ScanRow,
  fix: AppliedCommaFix,
  via: 'model' | 'twin',
  dry: boolean,
  w: Working,
  addSample: (item: CommaSampleItem) => void,
): Promise<void> {
  const base = { kind, id: r.id, note_id: r.note_id, via, before: r.hanzi, pinyin_before: r.pinyin };
  const pin = punctuatePinyin(r.hanzi, r.pinyin, fix);
  if ('reject' in pin) {
    w.counts.rejected++;
    addSample({ ...base, after: fix.text, outcome: 'rejected', reason: pin.reject });
    if (!dry) await recordCheck(env.DB, kind, r, r.hanzi, 'rejected');
    return;
  }
  const pinyin = 'pinyin' in pin ? pin.pinyin : null;
  const keptPinyin = 'kept' in pin && pin.kept === 'not_aligned';
  if (dry) {
    w.counts.fixed++;
    if (keptPinyin) w.counts.pinyin_kept++;
    addSample({ ...base, after: fix.text, pinyin_after: pinyin ?? r.pinyin, outcome: 'would_fix' });
    return;
  }
  const res = await repunctuateSentence(env, { kind, id: r.id }, { from: r.hanzi, hanzi: fix.text, pinyin });
  if (res.status === 'stale') {
    w.counts.stale++;
    addSample({ ...base, after: fix.text, outcome: 'stale' });
    return;
  }
  w.counts.fixed++;
  if (keptPinyin) w.counts.pinyin_kept++;
  if (res.clipQueued) w.counts.clips_queued++;
  addSample({ ...base, after: fix.text, pinyin_after: pinyin ?? r.pinyin, outcome: 'fixed' });
  await recordCheck(env.DB, kind, r, fix.text, 'fixed');
}

/** The app's pinyin of a rewritten sentence: word-joined, the card's word read as the card reads it. */
export function rebuiltPinyin(text: string, word: string | null, wordPinyin: string | null): string {
  const at = word ? text.indexOf(word) : -1;
  if (word && wordPinyin && at >= 0) return appPinyinWithWord(text.slice(0, at), word, wordPinyin.replace(/\s+/g, ''), text.slice(at + word.length));
  return appPinyin(text);
}

async function applyLetters(
  env: Env,
  kind: SentenceKind,
  r: ScanRow,
  answer: CommaAnswer,
  dry: boolean,
  w: Working,
  addSample: (item: CommaSampleItem) => void,
): Promise<void> {
  const base = { kind, id: r.id, note_id: r.note_id, via: 'letters' as const, before: r.hanzi, pinyin_before: r.pinyin, english_before: r.translation };
  const check = checkLettersFix(r.hanzi, answer.sentence, r.word);
  let reason: string | null = check.ok ? null : check.reason;
  const pinyin = check.ok ? rebuiltPinyin(check.text, r.word, r.word_pinyin) : '';
  if (check.ok && !pinyin) reason = 'no pinyin could be made for it';
  if (check.ok && !reason) {
    const english = answer.english ?? null;
    const after = { after: check.text, pinyin_after: pinyin, english_after: english ?? r.translation };
    if (dry) {
      w.counts.letters_fixed++;
      addSample({ ...base, ...after, outcome: 'would_fix' });
      return;
    }
    try {
      const res = await rewriteSentenceText(env, { kind, id: r.id }, { from: r.hanzi, hanzi: check.text, pinyin, translation: english, word: r.word });
      if (res.status === 'stale') {
        w.counts.stale++;
        addSample({ ...base, ...after, outcome: 'stale' });
        return;
      }
      w.counts.letters_fixed++;
      if (res.clipQueued) w.counts.clips_queued++;
      addSample({ ...base, ...after, outcome: 'fixed' });
      await recordCheck(env.DB, kind, r, check.text, 'fixed');
      return;
    } catch (err) {
      if (!(err instanceof ContentError)) throw err;
      reason = err.message;
    }
  }
  // Could not be validated: the sentence goes (the normal top-up writes new ones).
  if (dry) {
    w.counts.letters_dropped++;
    addSample({ ...base, after: answer.sentence, outcome: 'would_drop', reason: reason ?? undefined });
    return;
  }
  const outcome = await dropSentence(env, { kind, id: r.id }, r.hanzi);
  if (outcome === 'stale') {
    w.counts.stale++;
    addSample({ ...base, after: null, outcome: 'stale' });
    return;
  }
  w.counts.letters_dropped++;
  addSample({ ...base, after: null, outcome: 'dropped', reason: reason ?? undefined });
}
