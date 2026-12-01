/**
 * Multiple-choice options for the typing cards (meaning → 汉字, audio → 汉字): per character of the
 * answer, four look-alike / sound-alike characters a learner might pick instead. Stored as JSON on
 * `notes.multiple_choice_options` (rows `{ correct, options }`, shared/cards/multipleChoice.ts).
 *
 * Why it is built like this (1 Dec 2026: every new card's options failed — the route called the
 * model by a dated id that had just been retired, the API answered 404, the app said "Couldn't build
 * options"):
 * - ONE `structuredCall` on the small model (`HAIKU_MODEL`, forced tool, thinking off, retries) with
 *   Sonnet as the last attempt's fallback — never a hard-coded dated model id;
 * - `validate` wants exactly one row per character of the answer (punctuation passed through) and
 *   real character distractors (never pinyin, `isHanziOption`);
 * - a generation is never lost when the device gives up after its 8 s: the route keeps it alive with
 *   `waitUntil` and stores it, so the next showing has the options;
 * - `POST /api/notes/multiple-choice/prefetch` makes them AHEAD of study on card-check-queue
 *   (`{ kind: 'multiple_choice' }`), for the upcoming queue's cards, so study rarely waits at all.
 *
 * Writing the options never touches `notes.updated_at` (the tutor → student copy rules compare it):
 * the apps read them with the note (`GET /api/notes/:id`, the deck's notes).
 */
import Anthropic from '@anthropic-ai/sdk';
import { isHanziOption, MC_PREFETCH_MAX, type McRow } from '@shared/cards/multipleChoice';
import { HAIKU_MODEL, SONNET_MODEL } from './models';
import { structuredCall } from './structured-call';

export { MC_PREFETCH_MAX };

/** The model asked first: cheap and fast (one short tool answer). */
export const MC_MODEL = HAIKU_MODEL;
/** The last attempt's model, so a retired / failing small model still gives an answer. */
export const MC_FALLBACK_MODEL = SONNET_MODEL;
/** Distractors per character. */
export const MC_ALTERNATIVES = 4;
/** A row needs at least this many usable distractors, else the answer is asked again. */
export const MC_MIN_ALTERNATIVES = 2;

/** Han ideographs (CJK Unified + Extension A): the characters the model is asked about. */
const MC_HAN = /^[一-鿿㐀-䶿]$/;

/**
 * Anything that isn't one Han character — punctuation, spaces, Latin letters (T恤), digits — is passed
 * through as a single-option row (shown as given), never asked about.
 */
export function isMcPunctuation(ch: string): boolean {
  return !MC_HAN.test(ch);
}

/** The characters of an answer the model is asked about (code points; the rest passed through). */
export function mcCharacters(hanzi: string): string[] {
  return [...hanzi].filter((ch) => !isMcPunctuation(ch));
}

export interface McNote {
  id: string;
  hanzi: string;
  pinyin: string;
  english: string;
}

export const MC_SYSTEM = `You write the wrong options of a multiple-choice quiz for learners of Mandarin Chinese. The learner picks each character of a word from a few look-alikes, so the wrong options must be characters a learner might really confuse with the right one.`;

export function buildMcPrompt(note: McNote, characters: string[]): string {
  return `For each Chinese character below, give exactly ${MC_ALTERNATIVES} tricky alternative characters that a learner might confuse with the correct one. Choose alternatives that are:
- Visually similar (same radical, similar stroke count, similar shape)
- Similar sounding (homophones or near-homophones)
- Commonly confused with the correct character

IMPORTANT: Only use characters from modern everyday simplified Chinese. Do NOT use classical, archaic, traditional-only, or rare characters that a modern Mandarin learner would not encounter in daily life or standard courses (HSK 1-6 vocabulary is a good reference). Every alternative must be a character a learner would plausibly see in modern contexts.

Each alternative is ONE Chinese character — never pinyin, a romanised syllable, a latin letter, a number or punctuation. A homophone means another CHARACTER with the same sound (习 → 席, not "xi"). Never repeat the correct character as an alternative.

Give one row per character, in this order (${characters.length} rows):
${characters.map((char, i) => `${i + 1}. ${char}`).join('\n')}

The word is "${note.hanzi}" (${note.pinyin}, meaning: ${note.english}).`;
}

export const MC_TOOL = {
  name: 'generate_character_alternatives',
  description: 'Give the tricky alternative characters for each character of the answer, one row per character in order',
  input_schema: {
    type: 'object' as const,
    properties: {
      characters: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            correct: { type: 'string', description: 'The correct character' },
            alternatives: {
              type: 'array',
              items: { type: 'string' },
              description: `${MC_ALTERNATIVES} tricky alternative characters (one Chinese character each, never pinyin) that could be mistaken for the correct one`,
            },
          },
          required: ['correct', 'alternatives'],
        },
      },
    },
    required: ['characters'],
  },
};

/** One row's usable distractors: real characters (`isHanziOption`), not the answer, no duplicates, at most 4. */
export function cleanAlternatives(raw: unknown, correct: string): string[] {
  const seen = new Set<string>([correct]);
  const out: string[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const alt = typeof item === 'string' ? item.trim() : '';
    if (seen.has(alt) || !isHanziOption(alt, correct)) continue;
    seen.add(alt);
    out.push(alt);
    if (out.length >= MC_ALTERNATIVES) break;
  }
  return out;
}

/**
 * The model's answer checked against the characters asked about: one row per character (in order),
 * each with at least `MC_MIN_ALTERNATIVES` real character distractors. Throws (→ structuredCall
 * retries, with the reason sent back) otherwise. Returns the cleaned distractors per character.
 */
export function validateMcAnswer(input: unknown, characters: string[]): string[][] {
  const rows = (input as { characters?: unknown })?.characters;
  if (!Array.isArray(rows)) throw new Error('No "characters" list in the answer');
  if (rows.length !== characters.length) {
    throw new Error(`Expected ${characters.length} rows (one per character: ${characters.join(' ')}), got ${rows.length}`);
  }
  return characters.map((ch, i) => {
    const row = rows[i] as { correct?: unknown; alternatives?: unknown } | null;
    const alts = cleanAlternatives(row?.alternatives, ch);
    if (alts.length < MC_MIN_ALTERNATIVES) {
      throw new Error(`Row ${i + 1} (${ch}) has ${alts.length} usable alternative characters; give ${MC_ALTERNATIVES} different single Chinese characters, never pinyin`);
    }
    return alts;
  });
}

/**
 * The stored rows: every character of the answer in order — punctuation as a single option, the rest
 * the correct character inserted at a random place among its distractors.
 */
export function buildMcRows(hanzi: string, alternatives: string[][], random: () => number = Math.random): McRow[] {
  let i = 0;
  return [...hanzi].map((ch) => {
    if (isMcPunctuation(ch)) return { correct: ch, options: [ch] };
    const options = [...(alternatives[i++] ?? [])];
    options.splice(Math.floor(random() * (options.length + 1)), 0, ch);
    return { correct: ch, options };
  });
}

export class McNotApplicableError extends Error {}

export interface McDeps {
  apiKey: string;
  /** Test seam. */
  client?: Pick<Anthropic, 'messages'>;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

/** Generate the options of one note (no storage). Throws McNotApplicableError for an answer with no characters. */
export async function generateMcRows(note: McNote, deps: McDeps): Promise<McRow[]> {
  const characters = mcCharacters(note.hanzi);
  if (characters.length === 0) throw new McNotApplicableError('No characters to generate options for');
  const alternatives = await structuredCall({
    apiKey: deps.apiKey,
    client: deps.client,
    sleep: deps.sleep,
    model: MC_MODEL,
    fallbackModel: MC_FALLBACK_MODEL,
    system: MC_SYSTEM,
    user: buildMcPrompt(note, characters),
    tool: MC_TOOL,
    // ~40 output tokens a character; long sentences get the budget doubled on a cut-off.
    maxTokens: Math.min(4000, 300 + characters.length * 80),
    validate: (input) => validateMcAnswer(input, characters),
    repair: (error) => `That answer can't be used: ${error instanceof Error ? error.message : String(error)}. Call the tool again with one row per character, in order.`,
    attempts: 3,
    timeoutMs: 20_000,
    maxRetries: 0,
  });
  return buildMcRows(note.hanzi, alternatives, deps.random);
}

/** Writes the options without touching updated_at (see the file header). */
export async function storeMcOptions(db: D1Database, noteId: string, rows: McRow[]): Promise<string> {
  const json = JSON.stringify(rows);
  await db.prepare('UPDATE notes SET multiple_choice_options = ? WHERE id = ?').bind(json, noteId).run();
  return json;
}

/** Valid stored options (parseable rows with at least one choice row). */
export function hasMcOptions(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const rows = JSON.parse(raw) as unknown;
    return Array.isArray(rows) && rows.some((r) => !!r && typeof r === 'object' && Array.isArray((r as McRow).options) && (r as McRow).options.length > 1);
  } catch {
    return false;
  }
}

/** One generation per note at a time in this isolate: a prefetch and a tap on the card share it. */
const inFlight = new Map<string, Promise<string>>();

/**
 * Generate and store a note's options; a second caller for the same note while one runs gets the same
 * promise. Resolves with the stored JSON.
 */
export function ensureMcOptions(db: D1Database, note: McNote, deps: McDeps): Promise<string> {
  const running = inFlight.get(note.id);
  if (running) return running;
  const work = (async () => {
    const rows = await generateMcRows(note, deps);
    return storeMcOptions(db, note.id, rows);
  })().finally(() => inFlight.delete(note.id));
  inFlight.set(note.id, work);
  return work;
}

/** The caller's notes (of these ids) that have no options yet — what a prefetch generates. Pure on the rows. */
export function notesNeedingMc<T extends { id: string; hanzi: string; multiple_choice_options?: string | null }>(rows: T[]): T[] {
  return rows.filter((n) => !hasMcOptions(n.multiple_choice_options) && mcCharacters(n.hanzi).length > 0);
}

/** Load the caller's own notes among `ids` (≤ MC_PREFETCH_MAX). */
export async function loadOwnNotes(db: D1Database, userId: string, ids: string[]): Promise<Array<McNote & { multiple_choice_options: string | null }>> {
  const list = [...new Set(ids)].slice(0, MC_PREFETCH_MAX);
  if (list.length === 0) return [];
  const rows = await db
    .prepare(
      `SELECT n.id, n.hanzi, n.pinyin, n.english, n.multiple_choice_options FROM notes n
         JOIN decks d ON d.id = n.deck_id
        WHERE d.user_id = ? AND n.id IN (${list.map(() => '?').join(',')})`,
    )
    .bind(userId, ...list)
    .all<McNote & { multiple_choice_options: string | null }>();
  return rows.results ?? [];
}

export interface McPrefetchMessage {
  kind: 'multiple_choice';
  userId: string;
  noteIds: string[];
}

/**
 * The queue job: generate the options of the notes that still have none (re-checked here, so a message
 * delivered twice or a note generated meanwhile costs nothing). Two at a time. A note that fails stays
 * without options — the next sync asks again, and the card can still generate on show.
 */
export async function runMcPrefetch(
  db: D1Database,
  userId: string,
  noteIds: string[],
  deps: McDeps,
): Promise<{ generated: number; failed: number; skipped: number }> {
  const notes = await loadOwnNotes(db, userId, noteIds);
  const todo = notesNeedingMc(notes);
  let generated = 0;
  let failed = 0;
  const queue = [...todo];
  const worker = async () => {
    for (let note = queue.shift(); note; note = queue.shift()) {
      try {
        await ensureMcOptions(db, note, deps);
        generated++;
      } catch (err) {
        failed++;
        console.warn('[MC prefetch] failed for', note.id, err instanceof Error ? err.message : err);
      }
    }
  };
  await Promise.all([worker(), worker()]);
  return { generated, failed, skipped: noteIds.length - todo.length };
}
