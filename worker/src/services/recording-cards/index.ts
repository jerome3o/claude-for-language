/**
 * ✨ Make flashcards from a recording (docs/REAL_VOICES.md "Flashcards from a recording").
 *
 * A whole 📺 Watch video, 🎧 My audio upload or 🎙 podcast episode → suggestions from its transcript:
 * - the deterministic NEW WORDS (shared/recording-cards `recordingCandidateWords` — the conversation
 *   helper's "words I don't know", over the learner's own notes), then
 * - ONE Claude call on audio-lesson-queue (`{ kind: 'recording_cards', jobId }`, the row is the
 *   checkpoint, the apps poll it) — the chat's "Make flashcards" writer generalised: CARD_STANDARD,
 *   FLASHCARD_ITEM_SCHEMA, `normalizeProposedCards`, the explanation polish — which writes cards for the
 *   words worth learning, plus useful phrases and the people / places the recording names, each tied to
 *   the line it came from. A card's `sentence_clue` is that real line whenever it fits the card standard.
 * Nothing is saved until he adds: `addRecordingCards` makes the ticked ones in the deck he picked (created
 * when missing) through the content service, and marks each note with the recording + line
 * (`content.setNotesSourceRecording`) — Real voices then plays that recording first on those cards.
 *
 * Who may use a recording: a Watch video / podcast episode on HIS list, an upload he owns — the same rule
 * as Real voices (owner-only sources stay owner-only).
 */
import type Anthropic from '@anthropic-ai/sdk';
import { CARD_STANDARD, cardTextProblems } from '@shared/cards/standard';
import { sentenceScriptProblem } from '@shared/cards/sentenceScript';
import { normalizeHanziAnswer } from '@shared/lesson/answer-check';
import { wordFacts, wordStatusIndex } from '@shared/conversation';
import { segmentTexts } from '@shared/chinese/segment';
import {
  parseRecordingRef,
  recordingCandidateWords,
  recordingDeckName,
  RECORDING_KIND_ICONS,
  type CandidateWord,
  type RecordingCardItem,
  type RecordingCardKind,
  type RecordingCardsAdded,
  type RecordingCardsJob,
  type RecordingCardsStatus,
  type RecordingKind,
  type RecordingLine,
} from '@shared/recording-cards';
import type { Env } from '../../types';
import { FLASHCARD_ITEM_SCHEMA } from '../ai';
import { structuredCall, StructuredCallError } from '../structured-call';
import { polishExplanations } from '../explanation-rewrite';
import { knownHanziOf, normalizeProposedCards, PROPOSE_MODEL } from '../chat/flashcards';
import { frequencyIndex, segmentDictionary } from '../segmenter';
import { appPinyin } from '../answer-check';
import { getVideo, getVideoUser, parseLines } from '../watch/store';
import { getEpisode, getEpisodeUser, parseSegments as parsePodcastSegments } from '../podcasts/store';
import { getUserAudio, parseSegments as parseUserAudioSegments } from '../user-audio';
import * as content from '../content';
import { trackServer } from '../analytics/server-events';

export class RecordingCardsError extends Error {
  constructor(message: string, public status: 400 | 404 | 409 | 503 = 400) {
    super(message);
  }
}

// ------------------------------------------------------------------ the recording

export interface Recording {
  ref: string;
  kind: RecordingKind;
  id: string;
  title: string;
  label: string | null;
  ready: boolean;
  lines: RecordingLine[];
}

/** The recording, when THIS user may use it (his Watch video / podcast episode, his own upload); null otherwise. */
export async function loadRecording(db: D1Database, userId: string, ref: string): Promise<Recording | null> {
  const parsed = parseRecordingRef(ref);
  if (!parsed) return null;
  const { kind, id } = parsed;
  const base = { ref: `${kind}:${id}`, kind, id };
  if (kind === 'video') {
    if (!(await getVideoUser(db, userId, id))) return null;
    const v = await getVideo(db, id);
    if (!v) return null;
    return {
      ...base,
      title: v.title || 'YouTube video',
      label: v.channel ?? null,
      ready: v.status === 'ready',
      lines: parseLines(v.lines_json).map((l) => ({ i: l.i, start_ms: l.start_ms, end_ms: l.end_ms, text: l.zh, pinyin: l.pinyin, english: l.english })),
    };
  }
  if (kind === 'podcast') {
    if (!(await getEpisodeUser(db, userId, id))) return null;
    const ep = await getEpisode(db, id);
    if (!ep) return null;
    return {
      ...base,
      title: ep.title || 'Podcast episode',
      label: ep.podcast_title ?? null,
      ready: ep.status === 'ready',
      lines: parsePodcastSegments(ep.segments_json).map((s) => ({ i: s.i, start_ms: s.start_ms, end_ms: s.end_ms, text: s.text, pinyin: s.pinyin, english: s.english })),
    };
  }
  const ua = await getUserAudio(db, id);
  if (!ua || ua.user_id !== userId) return null;
  return {
    ...base,
    title: ua.title || 'My audio',
    label: ua.label ?? null,
    ready: ua.status === 'ready',
    lines: parseUserAudioSegments(ua.segments_json).map((s) => ({ i: s.i, start_ms: s.start_ms, end_ms: s.end_ms, text: s.text, pinyin: s.pinyin, english: s.english })),
  };
}

// ------------------------------------------------------------------ jobs

export interface RecordingCardsMessage {
  kind: 'recording_cards';
  jobId: string;
}

export function isRecordingCardsMessage(body: unknown): body is RecordingCardsMessage {
  const b = body as Partial<RecordingCardsMessage> | null;
  return !!b && b.kind === 'recording_cards' && typeof b.jobId === 'string' && !!b.jobId;
}

interface JobRow {
  id: string;
  user_id: string;
  src: string;
  status: RecordingCardsStatus;
  progress: string | null;
  error: string | null;
  attempts: number;
  result_json: string | null;
  created_at: string;
  updated_at: string;
}

interface StoredResult {
  kind: RecordingKind;
  title: string;
  label: string | null;
  default_deck_name: string;
  items: RecordingCardItem[];
}

/** A job older than this with no result is taken as lost (a crashed consumer): a tap starts a new one. */
export const STALE_JOB_MS = 15 * 60_000;
/** Suggestions are reused for this long (a second tap costs nothing). */
export const REUSE_JOB_MS = 7 * 24 * 60 * 60_000;

async function getJobRow(db: D1Database, id: string): Promise<JobRow | null> {
  return db.prepare('SELECT * FROM recording_card_jobs WHERE id = ?').bind(id).first<JobRow>();
}

async function updateJob(db: D1Database, id: string, patch: Partial<Pick<JobRow, 'status' | 'progress' | 'error' | 'result_json' | 'attempts'>> & { finished?: boolean }): Promise<void> {
  const sets: string[] = [];
  const binds: unknown[] = [];
  for (const k of ['status', 'progress', 'error', 'result_json', 'attempts'] as const) {
    if (patch[k] !== undefined) {
      sets.push(`${k} = ?`);
      binds.push(patch[k]);
    }
  }
  sets.push("updated_at = datetime('now')");
  if (patch.finished) sets.push("finished_at = datetime('now')");
  await db.prepare(`UPDATE recording_card_jobs SET ${sets.join(', ')} WHERE id = ?`).bind(...binds, id).run();
}

function parseResult(raw: string | null): StoredResult | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as StoredResult;
    return v && Array.isArray(v.items) ? v : null;
  } catch {
    return null;
  }
}

function sqliteMs(at: string): number {
  // datetime('now') → "YYYY-MM-DD HH:MM:SS" (UTC).
  const t = Date.parse(at.includes('T') ? at : `${at.replace(' ', 'T')}Z`);
  return Number.isFinite(t) ? t : 0;
}

/** The job as the apps see it; `already_have` is checked again against his notes now. */
export async function jobView(db: D1Database, row: JobRow, recording?: Pick<Recording, 'title' | 'label' | 'kind'> | null): Promise<RecordingCardsJob> {
  const res = parseResult(row.result_json);
  const parsed = parseRecordingRef(row.src);
  let items = res?.items ?? [];
  if (items.length) {
    const known = await knownHanziOf(db, row.user_id);
    items = items.map((it) => ({ ...it, already_have: known.has(normalizeHanziAnswer(it.hanzi)) }));
  }
  const title = res?.title ?? recording?.title ?? '';
  const label = res?.label ?? recording?.label ?? null;
  return {
    id: row.id,
    src: row.src,
    kind: res?.kind ?? recording?.kind ?? parsed?.kind ?? 'video',
    status: row.status,
    progress: row.progress,
    error: row.error,
    title,
    label,
    default_deck_name: res?.default_deck_name ?? recordingDeckName(title, label),
    items,
    created_at: row.created_at,
  };
}

export async function getRecordingCardsJob(db: D1Database, userId: string, jobId: string): Promise<RecordingCardsJob | null> {
  const row = await getJobRow(db, jobId);
  if (!row || row.user_id !== userId) return null;
  return jobView(db, row);
}

export interface StartDeps {
  /** E2E / tests: run the job in the request instead of queueing it. */
  inline?: boolean;
  enqueue?: (msg: RecordingCardsMessage) => Promise<void>;
  run?: RunDeps;
  now?: () => number;
}

/**
 * "✨ Make flashcards from this recording": the suggestions for it — the last ones (≤ 7 days, not failed,
 * not lost) unless `fresh`, else a new job queued. Throws RecordingCardsError (404 not his / unknown, 409
 * transcript not ready).
 */
export async function startRecordingCards(env: Env, userId: string, src: string, opts: { fresh?: boolean } = {}, deps: StartDeps = {}): Promise<RecordingCardsJob> {
  const rec = await loadRecording(env.DB, userId, src);
  if (!rec) throw new RecordingCardsError('Recording not found', 404);
  if (!rec.ready || rec.lines.length === 0) throw new RecordingCardsError('Its transcript isn’t ready yet', 409);
  const now = (deps.now ?? Date.now)();
  if (!opts.fresh) {
    const last = await env.DB.prepare('SELECT * FROM recording_card_jobs WHERE user_id = ? AND src = ? ORDER BY created_at DESC LIMIT 1').bind(userId, rec.ref).first<JobRow>();
    if (last && last.status !== 'failed' && now - sqliteMs(last.created_at) < REUSE_JOB_MS) {
      const lost = (last.status === 'queued' || last.status === 'running') && now - sqliteMs(last.updated_at) > STALE_JOB_MS;
      if (!lost) return jobView(env.DB, last, rec);
    }
  }
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO recording_card_jobs (id, user_id, src, status, progress) VALUES (?, ?, ?, 'queued', ?)").bind(id, userId, rec.ref, 'Waiting to start…').run();
  void trackServer('server.recording_cards_started', { kind: rec.kind, lines: rec.lines.length, fresh: !!opts.fresh }, { env, userId });
  if (deps.inline || env.E2E_TEST_MODE === 'true') {
    await runRecordingCardsJob(env, id, { fake: env.E2E_TEST_MODE === 'true', ...deps.run });
  } else {
    const send = deps.enqueue ?? ((msg: RecordingCardsMessage) => env.AUDIO_LESSON_QUEUE.send(msg as never));
    await send({ kind: 'recording_cards', jobId: id });
  }
  return jobView(env.DB, (await getJobRow(env.DB, id))!, rec);
}

// ------------------------------------------------------------------ the job

/** Cards Claude may suggest from one recording. */
export const MAX_RECORDING_CARDS = 40;
/** At most this much transcript goes to Claude (a long episode: the lines with new words + an even sample). */
export const MAX_TRANSCRIPT_CHARS = 14_000;
/** A real line becomes the sentence clue up to this many characters. */
export const MAX_CLUE_CHARS = 40;

const SYSTEM = `You make flashcards for a learner of Chinese from a recording he watched or listened to: natural spoken Mandarin (a transcript made by speech recognition or read off subtitles, so expect small errors).
You get (1) NEW WORDS: words of the transcript he has no card for yet, each with the #line it is first said in, and (2) the transcript, every line numbered #n.
Suggest the cards most worth learning from this recording, most useful first:
- kind "word": a card for each listed new word worth learning — skip mis-hearings, fillers and words only useful in this one story. The word as it is meant in this recording.
- kind "phrase": up to 10 useful phrases, set expressions, idioms or sentence patterns said in it — natural chunks he would want to say himself (not a single word already listed).
- kind "name": up to 6 people, places or other names the recording talks about, only when it names them — the name, with who or what it is in english.
For every card set "line" to the #number of the transcript line it comes from. Give each card a sentence_clue: that line itself when it is a short, natural, correct sentence containing the card's hanzi exactly (copy it as written); otherwise write a short natural one. Include its pinyin and translation.
At most ${MAX_RECORDING_CARDS} cards.

${CARD_STANDARD}`;

export function proposeRecordingCardsTool(): { name: string; description: string; input_schema: Anthropic.Tool.InputSchema } {
  return {
    name: 'propose_recording_cards',
    description: 'The flashcards suggested from this recording, most useful first.',
    input_schema: {
      type: 'object',
      properties: {
        cards: {
          type: 'array',
          maxItems: MAX_RECORDING_CARDS,
          items: {
            type: 'object',
            properties: {
              ...FLASHCARD_ITEM_SCHEMA.properties,
              kind: { type: 'string', enum: ['word', 'phrase', 'name'], description: 'word = a listed new word, phrase = a phrase / expression / pattern, name = a person or place.' },
              line: { type: 'integer', description: 'The #number of the transcript line this card comes from.' },
            },
            required: [...FLASHCARD_ITEM_SCHEMA.required, 'kind', 'line'],
          },
        },
      },
      required: ['cards'],
    },
  };
}

/** The transcript Claude reads: every line when it fits, else the lines new words are first said in + an even sample. */
export function transcriptForPrompt(lines: readonly RecordingLine[], candidates: readonly CandidateWord[], maxChars = MAX_TRANSCRIPT_CHARS): string {
  const fmt = (k: number) => `#${k + 1} ${lines[k].text.replace(/\s+/g, ' ').trim()}`;
  const all = lines.map((_, k) => fmt(k));
  if (all.reduce((s, l) => s + l.length + 1, 0) <= maxChars) return all.join('\n');
  const keep = new Set<number>();
  let used = 0;
  const take = (k: number) => {
    if (keep.has(k) || k < 0 || k >= lines.length) return;
    const len = all[k].length + 1;
    if (used + len > maxChars) return;
    keep.add(k);
    used += len;
  };
  for (const c of candidates) take(c.line);
  const step = Math.max(1, Math.floor(lines.length / Math.max(1, Math.floor((maxChars - used) / 30))));
  for (let k = 0; k < lines.length; k += step) take(k);
  return [...keep].sort((a, b) => a - b).map((k) => all[k]).join('\n');
}

/**
 * The real line as the card's sentence clue when it fits the card standard (contains the hanzi exactly,
 * is not just the word, ≤ MAX_CLUE_CHARS, no forbidden symbols) — with the transcript's own pinyin / English,
 * else the model's when it chose the same line, else the app's pinyin.
 */
export function withRealLineClue<T extends Pick<RecordingCardItem, 'hanzi' | 'sentence_clue' | 'sentence_clue_pinyin' | 'sentence_clue_translation'>>(card: T, line: RecordingLine | null): T {
  if (!line) return card;
  const text = line.text.trim();
  if (!text || text === card.hanzi || !text.includes(card.hanzi) || Array.from(text).length > MAX_CLUE_CHARS) return card;
  if (cardTextProblems({ sentence_clue: text }).length > 0 || sentenceScriptProblem(text, { word: card.hanzi })) return card;
  const same = (card.sentence_clue ?? '').trim() === text;
  return {
    ...card,
    sentence_clue: text,
    sentence_clue_pinyin: line.pinyin?.trim() || (same ? card.sentence_clue_pinyin : undefined) || appPinyin(text),
    sentence_clue_translation: line.english?.trim() || (same ? card.sentence_clue_translation : undefined) || undefined,
  };
}

export interface RunDeps {
  client?: Pick<Anthropic, 'messages'>;
  /** E2E_TEST_MODE: no model — a card per new word (+ one phrase), checked FIRST. */
  fake?: boolean;
}

export type RunOutcome = 'done' | 'failed' | 'skipped';

/** Run a job (the queue message, or inline in E2E). Never throws for a job failure — the row says why. */
export async function runRecordingCardsJob(env: Env, jobId: string, deps: RunDeps = {}): Promise<RunOutcome> {
  const row = await getJobRow(env.DB, jobId);
  if (!row || row.status === 'ready' || row.status === 'failed') return 'skipped';
  const started = Date.now();
  await updateJob(env.DB, jobId, { status: 'running', progress: 'Finding the new words…', attempts: row.attempts + 1 });
  try {
    const rec = await loadRecording(env.DB, row.user_id, row.src);
    if (!rec || !rec.ready || !rec.lines.length) throw new RecordingCardsError('The recording or its transcript is gone', 404);
    const lines = rec.lines;
    const candidates = await candidateWords(env.DB, row.user_id, lines);
    await updateJob(env.DB, jobId, { progress: `Claude is reading the transcript (${lines.length} lines)…` });
    const lineIds = lines.map((_, k) => String(k));
    let cards: Array<Omit<RecordingCardItem, 'id' | 'line' | 'already_have'> & { line_index: number | null }>;
    if (deps.fake) {
      cards = fakeCards(lines, candidates);
    } else {
      if (!env.ANTHROPIC_API_KEY && !deps.client) throw new RecordingCardsError('AI is not configured', 503);
      const words = candidates.length
        ? candidates.map((c, k) => `${k + 1}. ${c.hanzi} — first said in #${c.line + 1}${c.count > 1 ? ` (said ${c.count} times)` : ''}`).join('\n')
        : '(none — he has cards for every word of it; suggest phrases and names)';
      const kinds = new Map<string, RecordingCardKind>();
      const raw = await structuredCall({
        apiKey: env.ANTHROPIC_API_KEY ?? '',
        model: PROPOSE_MODEL,
        system: SYSTEM,
        user: `Recording: ${rec.title}${rec.label ? ` (${rec.label})` : ''}\n\nNEW WORDS:\n${words}\n\nTRANSCRIPT:\n${transcriptForPrompt(lines, candidates)}`,
        tool: proposeRecordingCardsTool(),
        maxTokens: 12_000,
        attempts: 2,
        timeoutMs: 120_000,
        client: deps.client,
        validate: (input) => {
          const list = ((input as { cards?: unknown[] })?.cards ?? []) as Array<Record<string, unknown>>;
          for (const c of list) {
            const k = normalizeHanziAnswer(typeof c?.hanzi === 'string' ? c.hanzi : '');
            if (k && !kinds.has(k)) kinds.set(k, c.kind === 'phrase' || c.kind === 'name' ? c.kind : 'word');
          }
          return normalizeProposedCards({ cards: list.map((c) => ({ ...c, source: c?.line })) }, lineIds, MAX_RECORDING_CARDS);
        },
      });
      await updateJob(env.DB, jobId, { progress: 'Tidying the explanations…' });
      const polished = deps.client ? raw : await polishExplanations(env, raw);
      cards = polished.map((c) => ({
        kind: kinds.get(normalizeHanziAnswer(c.hanzi)) ?? 'word',
        hanzi: c.hanzi,
        pinyin: c.pinyin,
        english: c.english,
        fun_facts: c.fun_facts,
        sentence_clue: c.sentence_clue,
        sentence_clue_pinyin: c.sentence_clue_pinyin,
        sentence_clue_translation: c.sentence_clue_translation,
        line_index: c.source_message_id === null ? null : Number(c.source_message_id),
      }));
    }
    const counts = new Map(candidates.map((c) => [c.hanzi, c.count]));
    const items: RecordingCardItem[] = cards.map((c, k) => {
      const line = c.line_index !== null && lines[c.line_index] ? lines[c.line_index] : null;
      const { line_index: _ignored, ...card } = c;
      const count = counts.get(c.hanzi);
      return withRealLineClue({ ...card, id: `c${k + 1}`, line, already_have: false, ...(count ? { count } : {}) }, line);
    });
    const result: StoredResult = { kind: rec.kind, title: rec.title, label: rec.label, default_deck_name: recordingDeckName(rec.title, rec.label), items };
    await updateJob(env.DB, jobId, { status: 'ready', progress: null, error: null, result_json: JSON.stringify(result), finished: true });
    void trackServer(
      'server.recording_cards_ready',
      { kind: rec.kind, ok: true, words: items.filter((i) => i.kind === 'word').length, phrases: items.filter((i) => i.kind === 'phrase').length, names: items.filter((i) => i.kind === 'name').length, candidates: candidates.length, ms: Date.now() - started },
      { env, userId: row.user_id },
    );
    return 'done';
  } catch (err) {
    const reason =
      err instanceof RecordingCardsError
        ? err.message
        : err instanceof StructuredCallError
          ? err.retryable
            ? 'Claude is busy right now — try again'
            : 'Claude couldn’t make cards from this recording'
          : 'Something went wrong making the cards — try again';
    console.error('[recording-cards] job failed:', jobId, err);
    await updateJob(env.DB, jobId, { status: 'failed', progress: null, error: reason, finished: true });
    void trackServer('server.recording_cards_ready', { kind: parseRecordingRef(row.src)?.kind ?? 'video', ok: false, words: 0, phrases: 0, names: 0, candidates: 0, ms: Date.now() - started }, { env, userId: row.user_id });
    return 'failed';
  }
}

/** The transcript's words he has no card for (the deterministic pass; the worker's segmenter + word list). */
export async function candidateWords(db: D1Database, userId: string, lines: readonly RecordingLine[]): Promise<CandidateWord[]> {
  const notes = await db.prepare('SELECT n.id, n.hanzi FROM notes n JOIN decks d ON d.id = n.deck_id WHERE d.user_id = ?').bind(userId).all<{ id: string; hanzi: string }>();
  // Any note of a spelling counts as "has a card" — no card states needed.
  const statuses = wordStatusIndex((notes.results ?? []).map((n) => ({ id: n.id, hanzi: n.hanzi ?? '' })), []);
  const dict = segmentDictionary();
  const ranks = frequencyIndex().words;
  return recordingCandidateWords(lines, (t) => segmentTexts(t, dict), (w) => wordFacts(w, statuses, ranks, (x) => dict.costs.has(x)));
}

/** E2E_TEST_MODE: a plain card per new word (first 12), and the first short line as a phrase. */
export function fakeCards(lines: readonly RecordingLine[], candidates: readonly CandidateWord[]): Array<Omit<RecordingCardItem, 'id' | 'line' | 'already_have'> & { line_index: number | null }> {
  const out: Array<Omit<RecordingCardItem, 'id' | 'line' | 'already_have'> & { line_index: number | null }> = candidates.slice(0, 12).map((c) => ({
    kind: 'word' as const,
    hanzi: c.hanzi,
    pinyin: appPinyin(c.hanzi).toLowerCase(),
    english: 'a word from the recording',
    fun_facts: `${c.hanzi}: a word from the recording.`,
    line_index: c.line,
  }));
  const k = lines.findIndex((l) => {
    const t = l.text.trim().replace(/[。！？]$/, '');
    const n = Array.from(t).length;
    return n >= 4 && n <= 12 && !/[，、,.!?；：]/.test(t);
  });
  if (k >= 0) {
    const t = lines[k].text.trim().replace(/[。！？]$/, '');
    if (!out.some((c) => c.hanzi === t)) {
      out.push({ kind: 'phrase', hanzi: t, pinyin: appPinyin(t).toLowerCase(), english: 'a phrase from the recording', fun_facts: `${t}: said in the recording.`, line_index: k });
    }
  }
  return out;
}

// ------------------------------------------------------------------ adding

export interface AddRequest {
  item_ids: string[];
  deck_id: string | null;
  deck_name: string | null;
}

export function parseAddRequest(body: unknown): AddRequest | string {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (!Array.isArray(b.item_ids) || b.item_ids.length === 0 || b.item_ids.length > 100 || b.item_ids.some((x) => typeof x !== 'string' || !x)) return 'item_ids must list 1–100 suggestions';
  const deck_id = typeof b.deck_id === 'string' && b.deck_id ? b.deck_id : null;
  const deck_name = typeof b.deck_name === 'string' && b.deck_name.trim() ? b.deck_name.trim().slice(0, 120) : null;
  return { item_ids: [...new Set(b.item_ids as string[])], deck_id, deck_name };
}

/**
 * Add the ticked suggestions: to `deck_id` (his), else the deck called `deck_name` (or the recording's
 * default name) — his existing one of that name, else a new deck — through the content service (3 cards a
 * note, TTS, sentence sets, checks; new cards wait for the study budget like any). Each note remembers the
 * recording and the line it came from.
 */
export async function addRecordingCards(env: Env, userId: string, jobId: string, req: AddRequest, bg?: ExecutionContext): Promise<RecordingCardsAdded> {
  const row = await getJobRow(env.DB, jobId);
  if (!row || row.user_id !== userId) throw new RecordingCardsError('Not found', 404);
  const res = parseResult(row.result_json);
  if (row.status !== 'ready' || !res) throw new RecordingCardsError('The suggestions aren’t ready yet', 409);
  const chosen = res.items.filter((i) => req.item_ids.includes(i.id));
  if (!chosen.length) throw new RecordingCardsError('Pick at least one card');
  const deck = await resolveDeck(env.DB, userId, req, res);
  const made = await content.createNotes(
    env,
    userId,
    deck.id,
    chosen.map((i) => ({
      hanzi: i.hanzi,
      pinyin: i.pinyin,
      english: i.english,
      fun_facts: i.fun_facts,
      sentence_clue: i.sentence_clue,
      sentence_clue_pinyin: i.sentence_clue_pinyin,
      sentence_clue_translation: i.sentence_clue_translation,
    })),
    { audio: 'background', sentences: true, bg },
  );
  const atByHanzi = new Map(chosen.map((i) => [i.hanzi.trim(), i.line?.start_ms ?? null]));
  await content.setNotesSourceRecording(
    env.DB,
    made.created.map((n) => ({ id: n.id, at_ms: atByHanzi.get(n.hanzi.trim()) ?? null })),
    row.src,
    res.title,
  );
  void trackServer('server.recording_cards_added', { kind: res.kind, cards: made.created.length, failed: made.failed.length, new_deck: deck.created }, { env, userId });
  return {
    deck_id: deck.id,
    deck_name: deck.name,
    created: made.created.length,
    note_ids: made.created.map((n) => n.id),
    failed: made.failed.map((f) => ({ hanzi: f.hanzi, error: f.error })),
  };
}

async function resolveDeck(db: D1Database, userId: string, req: AddRequest, res: StoredResult): Promise<{ id: string; name: string; created: boolean }> {
  if (req.deck_id) {
    const d = await db.prepare('SELECT id, name FROM decks WHERE id = ? AND user_id = ?').bind(req.deck_id, userId).first<{ id: string; name: string }>();
    if (!d) throw new RecordingCardsError('Deck not found', 404);
    return { ...d, created: false };
  }
  const name = req.deck_name || res.default_deck_name;
  const existing = await db
    .prepare('SELECT id, name FROM decks WHERE user_id = ? AND name = ? AND source_key IS NULL ORDER BY created_at LIMIT 1')
    .bind(userId, name)
    .first<{ id: string; name: string }>();
  if (existing) return { ...existing, created: false };
  const deck = await content.createDeck(db, userId, { name, description: `${RECORDING_KIND_ICONS[res.kind]} From ${res.title}` });
  return { id: deck.id, name: deck.name, created: true };
}
