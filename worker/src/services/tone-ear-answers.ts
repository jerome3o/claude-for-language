/**
 * 🎧 Tone ear answers on the server (migration 0189 `tone_ear_answers`, shared/tones/answers.ts; docs/TONES.md
 * "Answers on the server"): the devices upload every answer through their offline outbox; this stores them
 * idempotently by client id and reads them back for the MCP tool `get_my_tone_ear_results`. Pure D1; no model calls.
 */
import { TONE_ANSWERS_MAX_PER_REQUEST, TONE_MODES, type ToneAnswerChoice, type ToneEarAnswer } from '../../../shared/tones';

export { TONE_ANSWERS_MAX_PER_REQUEST };
export const TONE_ANSWERS_PAGE_DEFAULT = 500;
export const TONE_ANSWERS_PAGE_MAX = 5000;

const KINDS = ['word', 'tones', 'sentence'] as const;
/** The earliest believable answer time (Tone ear shipped in Dec 2026; a clock far in the past is junk). */
const EARLIEST_MS = Date.UTC(2026, 0, 1);

function chunks<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** A string within `max` characters (trimmed, not empty), else null. */
function str(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s && s.length <= max ? s : null;
}

/** A string, or null when missing; `undefined` = present but bad (the answer is refused). */
function optStr(v: unknown, max: number): string | null | undefined {
  if (v === null || v === undefined || v === '') return null;
  const s = str(v, max);
  return s === null ? undefined : s;
}

function optInt(v: unknown, min: number, max: number): number | null | undefined {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  const n = Math.round(v);
  return n < min || n > max ? undefined : n;
}

function optBool(v: unknown): boolean | null | undefined {
  if (v === null || v === undefined) return null;
  return typeof v === 'boolean' ? v : undefined;
}

function cleanChoices(v: unknown): ToneAnswerChoice[] | null | undefined {
  if (v === null || v === undefined) return null;
  if (!Array.isArray(v) || v.length > 8) return undefined;
  const out: ToneAnswerChoice[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== 'object') return undefined;
    const c = raw as Record<string, unknown>;
    const note_id = optStr(c.note_id, 128);
    const hanzi = typeof c.hanzi === 'string' && c.hanzi.length <= 100 ? c.hanzi : undefined;
    const pinyin = str(c.pinyin, 200);
    if (note_id === undefined || hanzi === undefined || !pinyin) return undefined;
    out.push({ note_id, hanzi, pinyin });
  }
  return out;
}

/** One uploaded answer, checked; null = refused (bad shape). `now` caps the device's clock. */
export function cleanToneAnswer(raw: unknown, now = Date.now()): ToneEarAnswer | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  const id = str(e.id, 128);
  if (!id) return null;
  if (typeof e.answered_at !== 'number' || !Number.isFinite(e.answered_at) || e.answered_at < EARLIEST_MS) return null;
  const answered_at = Math.min(Math.round(e.answered_at), now);
  const kind = (KINDS as readonly unknown[]).includes(e.kind) ? (e.kind as ToneEarAnswer['kind']) : null;
  if (!kind) return null;
  const mode = e.mode === null || e.mode === undefined ? null : (TONE_MODES as readonly unknown[]).includes(e.mode) ? (e.mode as ToneEarAnswer['mode']) : undefined;
  const strength = e.strength === null || e.strength === undefined ? null : e.strength === 'exact' || e.strength === 'near' ? e.strength : undefined;
  const item_key = str(e.item_key, 300);
  const pinyin = str(e.pinyin, 200);
  const picked_pinyin = typeof e.picked_pinyin === 'string' && e.picked_pinyin.length <= 200 ? e.picked_pinyin.trim() : null;
  if (typeof e.right !== 'boolean' || !item_key || !pinyin || picked_pinyin === null) return null;
  const client = e.client === null || e.client === undefined ? null : e.client === 'web' || e.client === 'lab' ? e.client : undefined;
  const fields = {
    note_id: optStr(e.note_id, 128),
    group_key: optStr(e.group_key, 300),
    hanzi: optStr(e.hanzi, 100),
    english: optStr(e.english, 300),
    sentence: optStr(e.sentence, 300),
    sentence_pinyin: optStr(e.sentence_pinyin, 600),
    picked_hanzi: optStr(e.picked_hanzi, 100),
    picked_note_id: optStr(e.picked_note_id, 128),
    round_id: optStr(e.round_id, 128),
    choices: cleanChoices(e.choices),
    retry: optBool(e.retry),
    slow: optBool(e.slow),
    replays: optInt(e.replays, 0, 1000),
    ms_to_answer: optInt(e.ms_to_answer, 0, 86_400_000),
    seed: optInt(e.seed, -2147483648, 2147483647),
    tz_offset_min: optInt(e.tz_offset_min, -16 * 60, 16 * 60),
  };
  if (mode === undefined || strength === undefined || client === undefined) return null;
  if (Object.values(fields).some((v) => v === undefined)) return null;
  const f = fields as { [K in keyof typeof fields]: Exclude<(typeof fields)[K], undefined> };
  return {
    id,
    answered_at,
    mode,
    kind,
    item_key,
    note_id: f.note_id,
    group_key: f.group_key,
    strength,
    hanzi: f.hanzi,
    pinyin,
    english: f.english,
    sentence: f.sentence,
    sentence_pinyin: f.sentence_pinyin,
    choices: f.choices,
    picked_pinyin,
    picked_hanzi: f.picked_hanzi,
    picked_note_id: f.picked_note_id,
    right: e.right,
    retry: f.retry,
    replays: f.replays,
    slow: f.slow,
    ms_to_answer: f.ms_to_answer,
    round_id: f.round_id,
    seed: f.seed,
    tz_offset_min: f.tz_offset_min,
    client,
    legacy: e.legacy === true,
  };
}

export interface AddToneAnswersResult {
  /** Stored now or already stored (the device may drop them from its outbox). */
  accepted: string[];
  /** Newly stored (or a pre-sync copy replaced by the full answer). */
  stored: number;
  /** Bad shape (never retried). */
  rejected: string[];
}

const bit = (b: boolean | null) => (b === null ? null : b ? 1 : 0);

/**
 * Store the answers; an id already stored is left alone (syncing twice is safe) — except that the full answer replaces
 * a pre-sync copy of itself (`legacy`, uploaded once from the device's kept answers, which also hold the answers made
 * after the update), whichever arrived first.
 */
export async function addToneAnswers(db: D1Database, userId: string, raw: unknown[], now = Date.now()): Promise<AddToneAnswersResult> {
  const rejected: string[] = [];
  const clean: ToneEarAnswer[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const a = cleanToneAnswer(r, now);
    if (a) {
      if (!seen.has(a.id)) clean.push(a);
      seen.add(a.id);
    } else if (r && typeof (r as { id?: unknown }).id === 'string') rejected.push((r as { id: string }).id);
  }
  let stored = 0;
  for (const part of chunks(clean, 40)) {
    const results = await db.batch(part.map((a) =>
      db
        .prepare(
          `INSERT INTO tone_ear_answers (user_id, id, answered_at, mode, kind, item_key, note_id, group_key, strength, hanzi, pinyin,
             english, sentence, sentence_pinyin, choices_json, picked_pinyin, picked_hanzi, picked_note_id, is_right, retry, replays, slow,
             ms_to_answer, round_id, seed, tz_offset_min, client, legacy)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (user_id, id) DO UPDATE SET
             answered_at = excluded.answered_at, mode = excluded.mode, kind = excluded.kind, item_key = excluded.item_key,
             note_id = excluded.note_id, group_key = excluded.group_key, strength = excluded.strength, hanzi = excluded.hanzi,
             pinyin = excluded.pinyin, english = excluded.english, sentence = excluded.sentence, sentence_pinyin = excluded.sentence_pinyin,
             choices_json = excluded.choices_json, picked_pinyin = excluded.picked_pinyin, picked_hanzi = excluded.picked_hanzi,
             picked_note_id = excluded.picked_note_id, is_right = excluded.is_right, retry = excluded.retry, replays = excluded.replays,
             slow = excluded.slow, ms_to_answer = excluded.ms_to_answer, round_id = excluded.round_id, seed = excluded.seed,
             tz_offset_min = excluded.tz_offset_min, client = excluded.client, legacy = 0
           WHERE tone_ear_answers.legacy = 1 AND excluded.legacy = 0`,
        )
        .bind(
          userId, a.id, a.answered_at, a.mode, a.kind, a.item_key, a.note_id, a.group_key, a.strength, a.hanzi, a.pinyin,
          a.english, a.sentence, a.sentence_pinyin, a.choices ? JSON.stringify(a.choices) : null, a.picked_pinyin, a.picked_hanzi, a.picked_note_id,
          a.right ? 1 : 0, bit(a.retry), a.replays, bit(a.slow), a.ms_to_answer, a.round_id, a.seed, a.tz_offset_min, a.client, a.legacy ? 1 : 0,
        ),
    ));
    for (const r of results) stored += r.meta?.changes ?? 0;
  }
  return { accepted: clean.map((a) => a.id), stored, rejected };
}

interface Row {
  id: string;
  answered_at: number;
  mode: string | null;
  kind: string;
  item_key: string;
  note_id: string | null;
  group_key: string | null;
  strength: string | null;
  hanzi: string | null;
  pinyin: string;
  english: string | null;
  sentence: string | null;
  sentence_pinyin: string | null;
  choices_json: string | null;
  picked_pinyin: string;
  picked_hanzi: string | null;
  picked_note_id: string | null;
  is_right: number;
  retry: number | null;
  replays: number | null;
  slow: number | null;
  ms_to_answer: number | null;
  round_id: string | null;
  seed: number | null;
  tz_offset_min: number | null;
  client: string | null;
  legacy: number;
  received_at: string;
}

export type StoredToneAnswer = ToneEarAnswer & { received_at: string };

function fromRow(r: Row): StoredToneAnswer {
  let choices: ToneAnswerChoice[] | null = null;
  try {
    choices = r.choices_json ? (JSON.parse(r.choices_json) as ToneAnswerChoice[]) : null;
  } catch {
    choices = null;
  }
  const b = (x: number | null) => (x === null ? null : x === 1);
  return {
    id: r.id,
    answered_at: r.answered_at,
    mode: r.mode as ToneEarAnswer['mode'],
    kind: r.kind as ToneEarAnswer['kind'],
    item_key: r.item_key,
    note_id: r.note_id,
    group_key: r.group_key,
    strength: r.strength as ToneEarAnswer['strength'],
    hanzi: r.hanzi,
    pinyin: r.pinyin,
    english: r.english,
    sentence: r.sentence,
    sentence_pinyin: r.sentence_pinyin,
    choices,
    picked_pinyin: r.picked_pinyin,
    picked_hanzi: r.picked_hanzi,
    picked_note_id: r.picked_note_id,
    right: r.is_right === 1,
    retry: b(r.retry),
    replays: r.replays,
    slow: b(r.slow),
    ms_to_answer: r.ms_to_answer,
    round_id: r.round_id,
    seed: r.seed,
    tz_offset_min: r.tz_offset_min,
    client: r.client as ToneEarAnswer['client'],
    legacy: r.legacy === 1,
    received_at: r.received_at,
  };
}

/** `since` as ms: a number of ms, or an ISO date / time; null when missing or not a time. */
export function parseSince(v: string | null | undefined): number | null {
  if (!v) return null;
  if (/^\d+$/.test(v)) return Number(v);
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

export interface ListToneAnswersOptions {
  since?: number | null;
  limit?: number;
  mode?: string | null;
  kind?: string | null;
}

/** The user's answers (answered at or after `since`), newest first, at most `limit`; `more` = older ones were left out. */
export async function listToneAnswers(db: D1Database, userId: string, opts: ListToneAnswersOptions = {}): Promise<{ answers: StoredToneAnswer[]; more: boolean }> {
  const limit = Math.max(1, Math.min(TONE_ANSWERS_PAGE_MAX, Math.floor(opts.limit ?? TONE_ANSWERS_PAGE_DEFAULT)));
  const where = ['user_id = ?'];
  const binds: unknown[] = [userId];
  if (opts.since !== null && opts.since !== undefined) { where.push('answered_at >= ?'); binds.push(opts.since); }
  if (opts.mode) { where.push('mode = ?'); binds.push(opts.mode); }
  if (opts.kind) { where.push('kind = ?'); binds.push(opts.kind); }
  const res = await db
    .prepare(`SELECT * FROM tone_ear_answers WHERE ${where.join(' AND ')} ORDER BY answered_at DESC, id DESC LIMIT ?`)
    .bind(...binds, limit + 1)
    .all<Row>();
  const rows = res.results ?? [];
  return { answers: rows.slice(0, limit).map(fromRow), more: rows.length > limit };
}
