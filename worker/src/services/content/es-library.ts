/**
 * The Spanish learner's own library, as her own Claude sees it through the MCP server's Spanish
 * connector (docs/MCP.md "Two connectors", docs/SPANISH_APP.md "Her Claude"): her decks, her
 * notes (search, duplicates), a deck of her own, cards added in bulk, and "study these first
 * today" (⚡ bumps). The writes go through the content service like every other note
 * (`createEsNote`: the Spanish card standard, three cards, es-ES clips on es-jobs); bumps through
 * services/study-bumps.ts. An es account and its own decks only.
 */
import type { Env, Deck, User } from '../../types';
import * as db from '../../db/queries';
import { appOf } from '@shared/es/app';
import { esDuplicateKey, esMatchRank, esNoteMatches } from '@shared/es/match';
import { trackServer } from '../analytics/server-events';
import { addBumps, type BumpInputItem, type BumpResult } from '../study-bumps';
import { ContentError, createDeck } from './decks';
import { createEsNote, ensureEsDeck, esNoteInputProblem, type EsNoteInput } from './es-notes';
import type { Background } from './types';

type EsUser = Pick<User, 'id'> & { app?: string | null };

function requireEs(user: EsUser): void {
  if (appOf(user) !== 'es') throw new ContentError('Spanish notes belong to the Spanish app', 403);
}

const clean = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

// ---------------- decks ----------------

export interface EsDeckSummary {
  id: string;
  name: string;
  description: string | null;
  /** Her default deck (「我的西语卡片」), where a card goes when no deck is named. */
  is_default: boolean;
  note_count: number;
  /** Notes none of whose cards has been studied yet. */
  new_notes: number;
  created_at: string;
}

export async function listEsDecks(d1: D1Database, user: EsUser): Promise<EsDeckSummary[]> {
  requireEs(user);
  const rows = await d1
    .prepare(
      `SELECT d.id, d.name, d.description, d.source_key, d.created_at,
              (SELECT COUNT(*) FROM notes n WHERE n.deck_id = d.id) AS note_count,
              (SELECT COUNT(*) FROM notes n WHERE n.deck_id = d.id
                 AND NOT EXISTS (SELECT 1 FROM cards c WHERE c.note_id = n.id AND c.queue != 0)) AS new_notes
         FROM decks d WHERE d.user_id = ? ORDER BY d.study_priority DESC, d.created_at`
    )
    .bind(user.id)
    .all<{ id: string; name: string; description: string | null; source_key: string | null; created_at: string; note_count: number; new_notes: number }>();
  return (rows.results ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    is_default: r.source_key === 'es-default',
    note_count: Number(r.note_count) || 0,
    new_notes: Number(r.new_notes) || 0,
    created_at: r.created_at,
  }));
}

/** Her deck with this name (trimmed, case-insensitive), or null. */
async function findEsDeckByName(d1: D1Database, userId: string, name: string): Promise<Deck | null> {
  const rows = await d1.prepare('SELECT * FROM decks WHERE user_id = ?').bind(userId).all<Deck>();
  const want = name.trim().toLowerCase();
  return (rows.results ?? []).find((d) => d.name.trim().toLowerCase() === want) ?? null;
}

/**
 * A deck of her own. A deck with the same name is returned instead of a second one (`created:
 * false`): her Claude asking twice never makes two decks.
 */
export async function createEsDeck(d1: D1Database, user: EsUser, input: { name?: unknown; description?: unknown }): Promise<{ deck: Deck; created: boolean }> {
  requireEs(user);
  const name = clean(input.name);
  if (!name) throw new ContentError('A deck name is required');
  if (name.length > 100) throw new ContentError('A deck name is at most 100 characters');
  const existing = await findEsDeckByName(d1, user.id, name);
  if (existing) return { deck: existing, created: false };
  const deck = await createDeck(d1, user.id, { name, description: clean(input.description) || null });
  void trackServer('es.deck_created', {}, { userId: user.id });
  return { deck, created: true };
}

// ---------------- notes: list / search ----------------

export interface EsNoteRow {
  id: string;
  spanish: string;
  meaning: string;
  english: string | null;
  explanation: string | null;
  sentence: string | null;
  sentence_translation: string | null;
  has_audio: boolean;
  deck_id: string;
  deck_name: string;
  /** new = never studied; learning; review = in long-term review. */
  status: 'new' | 'learning' | 'review';
  created_at: string;
}

interface RawEsNote {
  id: string;
  hanzi: string;
  english: string;
  english_gloss: string | null;
  fun_facts: string | null;
  sentence_clue: string | null;
  sentence_clue_translation: string | null;
  audio_url: string | null;
  deck_id: string;
  deck_name: string;
  created_at: string;
  studied: number;
  in_review: number;
}

async function allEsNotes(d1: D1Database, userId: string, deckId?: string | null): Promise<RawEsNote[]> {
  const rows = await d1
    .prepare(
      `SELECT n.id, n.hanzi, n.english, n.english_gloss, n.fun_facts, n.sentence_clue, n.sentence_clue_translation,
              n.audio_url, n.deck_id, d.name AS deck_name, n.created_at,
              (SELECT COUNT(*) FROM cards c WHERE c.note_id = n.id AND c.queue != 0) AS studied,
              (SELECT COUNT(*) FROM cards c WHERE c.note_id = n.id AND c.queue = 2) AS in_review
         FROM notes n JOIN decks d ON d.id = n.deck_id
        WHERE d.user_id = ?${deckId ? ' AND d.id = ?' : ''}
        ORDER BY n.created_at DESC, n.id`
    )
    .bind(...(deckId ? [userId, deckId] : [userId]))
    .all<RawEsNote>();
  return rows.results ?? [];
}

function shapeNote(r: RawEsNote): EsNoteRow {
  return {
    id: r.id,
    spanish: r.hanzi,
    meaning: r.english,
    english: r.english_gloss ?? null,
    explanation: r.fun_facts ?? null,
    sentence: r.sentence_clue ?? null,
    sentence_translation: r.sentence_clue_translation ?? null,
    has_audio: !!r.audio_url,
    deck_id: r.deck_id,
    deck_name: r.deck_name,
    status: Number(r.in_review) > 0 ? 'review' : Number(r.studied) > 0 ? 'learning' : 'new',
    created_at: r.created_at,
  };
}

export const ES_LIST_MAX = 500;

/**
 * Her notes, newest first — or those matching `q` (accent- and case-insensitive, on the Spanish,
 * the Chinese meaning and the English gloss; exact Spanish matches first). `total` = all her notes
 * in scope, `matched` = how many match.
 */
export async function listEsNotes(
  d1: D1Database,
  user: EsUser,
  opts: { q?: string | null; deckId?: string | null; limit?: number; offset?: number } = {},
): Promise<{ total: number; matched: number; notes: EsNoteRow[] }> {
  requireEs(user);
  if (opts.deckId && !(await db.getDeckById(d1, opts.deckId, user.id))) throw new ContentError('Deck not found', 404);
  const all = await allEsNotes(d1, user.id, opts.deckId);
  const q = clean(opts.q);
  const matched = q
    ? all.filter((n) => esNoteMatches(n, q)).map((n, i) => ({ n, i, rank: esMatchRank(n, q) })).sort((a, b) => a.rank - b.rank || a.i - b.i).map((x) => x.n)
    : all;
  const limit = Math.max(1, Math.min(ES_LIST_MAX, Math.floor(opts.limit ?? 100)));
  const offset = Math.max(0, Math.floor(opts.offset ?? 0));
  return { total: all.length, matched: matched.length, notes: matched.slice(offset, offset + limit).map(shapeNote) };
}

// ---------------- notes: add in bulk ----------------

/** Notes one batch call may add (each is a few D1 writes + a queue message; her Claude sends more in chunks). */
export const ES_BATCH_MAX = 50;

export interface EsBatchInput {
  deck_id?: unknown;
  /** A deck of hers by name — made when she has none with that name. */
  deck_name?: unknown;
  cards?: unknown;
  /** Default true: a card whose Spanish she already has (any deck; accents, case and a leading article ignored) is left out. */
  skip_duplicates?: unknown;
}

export interface EsBatchResult {
  deck: { id: string; name: string; created: boolean };
  created: Array<{ index: number; note_id: string; spanish: string }>;
  skipped: Array<{ index: number; spanish: string; reason: 'already_have' | 'repeated_in_batch'; existing?: { note_id: string; spanish: string; meaning: string; deck_name: string } }>;
  failed: Array<{ index: number; spanish: string; error: string }>;
}

function cardInput(raw: unknown): EsNoteInput {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const opt = (v: unknown) => clean(v) || null;
  return {
    spanish: clean(o.spanish),
    meaning: clean(o.meaning),
    english: opt(o.english),
    explanation: typeof o.explanation === 'string' && o.explanation.trim() ? o.explanation.trim() : null,
    sentence: opt(o.sentence),
    sentence_translation: opt(o.sentence_translation),
  };
}

/**
 * Add Spanish cards in bulk (no Claude call: the caller wrote every field; a card missing its
 * Chinese meaning or breaking a HARD rule is listed in `failed`, the rest are added). Duplicates of
 * her notes — and repeats within the batch — are skipped and reported with the note she has.
 */
export async function addEsNotesBatch(env: Env, user: EsUser, input: EsBatchInput, opts: { bg?: Background } = {}): Promise<EsBatchResult> {
  requireEs(user);
  if (!Array.isArray(input.cards) || input.cards.length === 0) throw new ContentError('Send cards: [{ spanish, meaning, english?, explanation?, sentence?, sentence_translation? }]');
  if (input.cards.length > ES_BATCH_MAX) throw new ContentError(`At most ${ES_BATCH_MAX} cards at a time — send the rest in another call`);
  const skipDuplicates = input.skip_duplicates !== false;

  let deck: Deck | null;
  let deckCreated = false;
  const deckId = clean(input.deck_id);
  const deckName = clean(input.deck_name);
  if (deckId) {
    deck = await db.getDeckById(env.DB, deckId, user.id);
    if (!deck) throw new ContentError('Deck not found', 404);
  } else if (deckName) {
    const made = await createEsDeck(env.DB, user, { name: deckName });
    deck = made.deck;
    deckCreated = made.created;
  } else {
    deck = await ensureEsDeck(env.DB, user.id);
  }

  const existing = new Map<string, RawEsNote>();
  for (const n of await allEsNotes(env.DB, user.id)) {
    const key = esDuplicateKey(n.hanzi);
    if (key && !existing.has(key)) existing.set(key, n);
  }

  const result: EsBatchResult = { deck: { id: deck.id, name: deck.name, created: deckCreated }, created: [], skipped: [], failed: [] };
  const seen = new Set<string>();
  for (const [index, raw] of input.cards.entries()) {
    const card = cardInput(raw);
    const problem = esNoteInputProblem(card);
    if (problem) {
      result.failed.push({ index, spanish: card.spanish, error: problem });
      continue;
    }
    const key = esDuplicateKey(card.spanish);
    if (skipDuplicates) {
      const have = existing.get(key);
      if (have) {
        result.skipped.push({ index, spanish: card.spanish, reason: 'already_have', existing: { note_id: have.id, spanish: have.hanzi, meaning: have.english, deck_name: have.deck_name } });
        continue;
      }
      if (seen.has(key)) {
        result.skipped.push({ index, spanish: card.spanish, reason: 'repeated_in_batch' });
        continue;
      }
    }
    seen.add(key);
    try {
      const { note } = await createEsNote(env, user, deck.id, card, { bg: opts.bg });
      result.created.push({ index, note_id: note.id, spanish: note.hanzi });
    } catch (err) {
      if (!(err instanceof ContentError)) throw err;
      result.failed.push({ index, spanish: card.spanish, error: err.message });
    }
  }
  void trackServer('es.cards_added', { count: result.created.length, skipped: result.skipped.length, failed: result.failed.length }, { env, userId: user.id });
  return result;
}

// ---------------- study today (⚡ bumps) ----------------

/**
 * What "study these today" puts first in her session:
 *   review   — the whole note (its new cards over the daily budget, its due cards first, one early review);
 *   speaking — only the 中文 → 西语 card (`meaning_to_hanzi`: she says the Spanish), whatever its state.
 */
export type EsStudyKind = 'review' | 'speaking';

export const ES_STUDY_TODAY_MAX = 50;

export interface EsStudyTodayInput {
  note_ids?: unknown;
  deck_id?: unknown;
  /** Spanish texts of notes she has (accents, case and a leading article ignored). */
  spanish?: unknown;
  kind?: unknown;
}

export async function esStudyToday(d1: D1Database, user: EsUser, input: EsStudyTodayInput): Promise<BumpResult & { kind: EsStudyKind; not_found_spanish: string[] }> {
  requireEs(user);
  const kind: EsStudyKind = input.kind === 'speaking' ? 'speaking' : 'review';
  if (input.kind !== undefined && input.kind !== 'speaking' && input.kind !== 'review') throw new ContentError('kind is review or speaking');
  const ids: string[] = [];
  const add = (id: string) => { if (id && !ids.includes(id)) ids.push(id); };
  if (Array.isArray(input.note_ids)) for (const id of input.note_ids) if (typeof id === 'string') add(id.trim());
  const notFoundSpanish: string[] = [];
  const deckId = clean(input.deck_id);
  const spanish = Array.isArray(input.spanish) ? input.spanish.filter((s): s is string => typeof s === 'string' && !!s.trim()) : [];
  if (deckId || spanish.length) {
    if (deckId && !(await db.getDeckById(d1, deckId, user.id))) throw new ContentError('Deck not found', 404);
    if (deckId) for (const n of (await allEsNotes(d1, user.id, deckId)).reverse()) add(n.id); // oldest first
    if (spanish.length) {
      const byKey = new Map<string, string>();
      for (const n of await allEsNotes(d1, user.id)) if (!byKey.has(esDuplicateKey(n.hanzi))) byKey.set(esDuplicateKey(n.hanzi), n.id);
      for (const s of spanish) {
        const id = byKey.get(esDuplicateKey(s));
        if (id) add(id);
        else notFoundSpanish.push(s.trim());
      }
    }
  }
  if (ids.length === 0) {
    if (notFoundSpanish.length) return { kind, bumps: [], added: [], already: [], not_found: [], not_found_spanish: notFoundSpanish };
    throw new ContentError('Send note_ids, spanish or deck_id');
  }
  if (ids.length > ES_STUDY_TODAY_MAX) throw new ContentError(`At most ${ES_STUDY_TODAY_MAX} cards a day can go first — pick fewer`);
  const items: BumpInputItem[] = ids.map((note_id) => ({
    note_id,
    source: 'mcp',
    ...(kind === 'speaking' ? { card_types: ['meaning_to_hanzi'] } : { planned: true }),
  }));
  const result = await addBumps(d1, user.id, { items, source: 'mcp' });
  void trackServer('es.study_today_set', { kind, count: result.added.length, already: result.already.length }, { userId: user.id });
  return { ...result, kind, not_found_spanish: notFoundSpanish };
}
