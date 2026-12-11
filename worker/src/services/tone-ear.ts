/**
 * 🎧 Tone ear's sentences (docs/TONES.md "In a sentence"): for one of the learner's exact tone-mate groups (买 mǎi /
 * 卖 mài), Claude writes 1–2 short natural sentences with a slot where EITHER word makes sense (我想___一个手机), so the
 * context doesn't give the answer away; a sentence only one word fits is kept too, marked `ambiguous: false` (the
 * drill uses it less). Each filled sentence's pinyin is the app's, joined by word (`appPinyinWithWord` — the word
 * keeps its card's tones), and its clip is the practice TTS (`ensurePracticeClip` warms R2; the devices fetch it with
 * POST /api/practice/tts and keep it).
 *
 * Lazy and capped: POST /api/tone-ear/sentences (opening Tone ear) finds his groups (shared/tones `toneMates`, the
 * same function the apps use) without a row and queues at most TONE_SENTENCE_DAILY_CAP a day on the sentence-set
 * queue (`{ kind: 'tone_ear' }`); the job is one `structuredCall`. Stored in D1 `tone_ear_sentences` (migration 0179)
 * per (user, group). E2E_TEST_MODE: the deterministic stand-in, made inline — checked first.
 */
import { sentenceScriptProblem } from '@shared/cards/sentenceScript';
import type Anthropic from '@anthropic-ai/sdk';
import type { Env } from '../types';
import { structuredCall } from './structured-call';
import { HAIKU_MODEL, SONNET_MODEL } from './models';
import { appPinyinWithWord } from './answer-check';
import { ensurePracticeClip } from './tts-cache';
import { toneGroupKey, toneLine, toneMates, toneSound, toneWord, type ToneDrillNote, type ToneFill, type ToneSentence, type ToneSentenceSet } from '@shared/tones';

/** New groups queued a day per learner (a group is one small Claude call). */
export const TONE_SENTENCE_DAILY_CAP = 6;
/** Words of a group sent to Claude (the ones he studies first). */
export const TONE_SENTENCE_MAX_WORDS = 4;
/** Sentence frames kept per group. */
export const TONE_SENTENCE_MAX = 2;
/** A failed group is tried again at most this many times (an hour apart at least). */
export const TONE_SENTENCE_MAX_ATTEMPTS = 3;
/** Longest filled sentence, in Chinese characters. */
export const TONE_SENTENCE_MAX_HAN = 20;
/** The slot in a frame. */
export const TONE_SLOT = '___';

export interface ToneEarJobMessage {
  kind: 'tone_ear';
  userId: string;
  groupKey: string;
}

export interface ToneWordInput {
  hanzi: string;
  pinyin: string;
  english: string;
}

interface Row {
  group_key: string;
  status: string;
  words_json: string;
  sentences_json: string | null;
  attempts: number;
  queued_at: string;
  updated_at: string;
}

// ------------------------------------------------------------------ his words

/**
 * His notes, oldest first, and whether he has studied each. All of them, clip or not: the groups match the devices'
 * (which play only words with a clip) whenever every word of a group has its clip, which is nearly always.
 */
export async function loadToneNotes(db: D1Database, userId: string): Promise<ToneDrillNote[]> {
  const rows = await db
    .prepare(
      `SELECT n.id, n.hanzi, n.pinyin, n.english,
              EXISTS (SELECT 1 FROM cards c WHERE c.note_id = n.id AND c.queue != 0) AS studied
       FROM notes n JOIN decks d ON d.id = n.deck_id
       WHERE d.user_id = ?
       ORDER BY n.created_at, n.id`,
    )
    .bind(userId)
    .all<{ id: string; hanzi: string; pinyin: string; english: string; studied: number }>();
  return (rows.results ?? []).map((r) => ({ id: r.id, hanzi: r.hanzi, pinyin: r.pinyin ?? '', english: r.english ?? '', studied: !!r.studied }));
}

// ------------------------------------------------------------------ the prompt

export const TONE_SENTENCE_SYSTEM = `You write listening practice for a learner of Mandarin who mixes up words that differ only by tone (买 mǎi "buy" / 卖 mài "sell").

You get a group of such words. Write 1 or 2 short, natural sentences, each with ONE slot written ___ where a word of the group goes.

THE GOAL: the learner hears the sentence and must tell from the TONE which word was said, so the best slot is one where TWO OR MORE of the words make a natural sentence (我想___一个手机。 works for 买 and 卖 alike). List in "fills" every word of the group that makes a natural sentence in that slot, with the English of that filled sentence. Only when no shared frame exists, write a sentence that only one word fits.

RULES
- Simplified characters. The slot holds the word exactly as written; never change, add or drop characters around it to make it fit.
- Short and everyday: about 6–14 Chinese characters with the word, one clause, very common vocabulary.
- Exactly one ___ per sentence. No other blanks, brackets, slashes, ellipses or alternatives. End with 。 or ？.
- The English is natural English for the sentence with that word in it.

Return the sentences with the write_tone_sentences tool.`;

const TOOL = {
  name: 'write_tone_sentences',
  description: 'Return the sentence frames, each with the words that fit its slot.',
  input_schema: {
    type: 'object' as const,
    properties: {
      sentences: {
        type: 'array',
        description: `1 or ${TONE_SENTENCE_MAX} sentences, the best (most words fit) first.`,
        items: {
          type: 'object',
          properties: {
            frame: { type: 'string', description: 'The Chinese sentence with ___ where the word goes, e.g. 我想___一个手机。' },
            fills: {
              type: 'array',
              description: 'Every word of the group that makes a natural sentence in the slot.',
              items: {
                type: 'object',
                properties: {
                  word: { type: 'string', description: 'The word, exactly as given (hanzi).' },
                  english: { type: 'string', description: 'Natural English of the sentence with this word in it.' },
                },
                required: ['word', 'english'],
              },
            },
          },
          required: ['frame', 'fills'],
        },
      },
    },
    required: ['sentences'],
  },
};

/** The per-group message (exported for tests). */
export function toneSentencePrompt(words: readonly ToneWordInput[]): string {
  return [
    'The words (they differ only by tone):',
    ...words.map((w) => `- ${w.hanzi} (${toneLine(w.pinyin) || w.pinyin}) — ${w.english}`),
    `Write ${TONE_SENTENCE_MAX === 2 ? '1 or 2' : TONE_SENTENCE_MAX} sentences.`,
  ].join('\n');
}

// ------------------------------------------------------------------ cleaning Claude's answer

interface RawFill { word?: unknown; english?: unknown }
interface RawSentence { frame?: unknown; fills?: unknown }

function asArray(raw: unknown, depth = 0): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (depth > 2 || raw == null) return [];
  if (typeof raw === 'string') {
    try {
      return asArray(JSON.parse(raw.trim()), depth + 1);
    } catch {
      return [];
    }
  }
  if (typeof raw === 'object' && 'sentences' in (raw as Record<string, unknown>)) return asArray((raw as Record<string, unknown>).sentences, depth + 1);
  return [];
}

const HAN = /\p{Script=Han}/gu;
const NOT_ALLOWED = /[/\\()（）[\]【】{}|…_＿<>《》]|\.\.\./;

/** A frame with its slot written ___ (also ____, ＿＿, （ ）), trimmed; null when it hasn't exactly one slot. */
export function normalizeToneFrame(frame: string): string | null {
  const f = frame
    .replace(/\s+/g, '')
    .replace(/[_＿]{2,}|（\s*）|\(\s*\)/g, TONE_SLOT);
  const parts = f.split(TONE_SLOT);
  if (parts.length !== 2) return null;
  if (NOT_ALLOWED.test(parts[0]) || NOT_ALLOWED.test(parts[1])) return null;
  return f;
}

/**
 * Claude's sentences as stored rows: a frame with exactly one slot, only the group's words (once each), the filled
 * sentence short enough, the pinyin the app's (`appPinyinWithWord`, the word with its card's tones). `ambiguous` =
 * two words of different sounds fit. Ambiguous frames first, at most TONE_SENTENCE_MAX. Throws when nothing is left
 * (structuredCall asks again).
 */
export function cleanToneSentences(raw: unknown, words: readonly ToneWordInput[], groupKey: string): ToneSentence[] {
  const out: ToneSentence[] = [];
  const frames = new Set<string>();
  for (const item of asArray(raw)) {
    if (!item || typeof item !== 'object') continue;
    const s = item as RawSentence;
    if (typeof s.frame !== 'string') continue;
    const frame = normalizeToneFrame(s.frame);
    if (!frame || frames.has(frame)) continue;
    const [before, after] = frame.split(TONE_SLOT);
    const fills: ToneFill[] = [];
    for (const f of asArray(s.fills)) {
      const rf = f as RawFill;
      if (!rf || typeof rf.word !== 'string' || typeof rf.english !== 'string' || !rf.english.trim()) continue;
      const w = words.find((x) => x.hanzi === rf.word!.toString().trim());
      if (!w || fills.some((x) => x.hanzi === w.hanzi)) continue;
      const sentence = before + w.hanzi + after;
      const han = sentence.match(HAN)?.length ?? 0;
      if (han < 3 || han > TONE_SENTENCE_MAX_HAN) continue;
      // Chinese characters only (shared/cards/sentenceScript.ts): a stray foreign word is read aloud.
      if (sentenceScriptProblem(sentence, { word: w.hanzi })) continue;
      const wordPinyin = (toneLine(w.pinyin) || w.pinyin).replace(/\s+/g, '');
      fills.push({ hanzi: w.hanzi, sentence, pinyin: appPinyinWithWord(before, w.hanzi, wordPinyin, after), translation: rf.english.trim() });
    }
    if (!fills.length) continue;
    const sounds = new Set(
      fills.map((f) => {
        const w = toneWord(words.find((x) => x.hanzi === f.hanzi)!.pinyin);
        return w ? toneSound(w) : f.hanzi;
      }),
    );
    frames.add(frame);
    out.push({ id: '', frame, fills, ambiguous: sounds.size >= 2 });
  }
  if (!out.length) throw new Error('no usable sentence (one ___ slot, the group’s words, short)');
  return out
    .map((s, i) => ({ s, i }))
    .sort((a, b) => Number(b.s.ambiguous) - Number(a.s.ambiguous) || a.i - b.i)
    .slice(0, TONE_SENTENCE_MAX)
    .map(({ s }, i) => ({ ...s, id: `${groupKey}#${i}` }));
}

/** The E2E stand-in: one frame every word fits ("我说的是___。"). */
export function fakeToneSentences(words: readonly ToneWordInput[]): unknown {
  return { sentences: [{ frame: '我说的是___。', fills: words.map((w) => ({ word: w.hanzi, english: `I said “${w.english}”.` })) }] };
}

/** One group's sentences (a StructuredCallError when every attempt failed). */
export async function generateToneSentences(
  env: Pick<Env, 'ANTHROPIC_API_KEY' | 'E2E_TEST_MODE'>,
  words: readonly ToneWordInput[],
  groupKey: string,
  deps: { client?: Pick<Anthropic, 'messages'>; sleep?: (ms: number) => Promise<void> } = {},
): Promise<ToneSentence[]> {
  if (env.E2E_TEST_MODE === 'true' && !deps.client) return cleanToneSentences(fakeToneSentences(words), words, groupKey);
  return structuredCall({
    apiKey: env.ANTHROPIC_API_KEY ?? '',
    model: SONNET_MODEL,
    fallbackModel: HAIKU_MODEL,
    system: TONE_SENTENCE_SYSTEM,
    user: toneSentencePrompt(words),
    tool: TOOL,
    maxTokens: 1500,
    timeoutMs: 45_000,
    validate: (raw) => cleanToneSentences(raw, words, groupKey),
    client: deps.client,
    sleep: deps.sleep,
  });
}

// ------------------------------------------------------------------ the store

function parseSentences(json: string | null): ToneSentence[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? (v as ToneSentence[]) : [];
  } catch {
    return [];
  }
}

export async function toneSentenceRows(db: D1Database, userId: string): Promise<Row[]> {
  const r = await db
    .prepare('SELECT group_key, status, words_json, sentences_json, attempts, queued_at, updated_at FROM tone_ear_sentences WHERE user_id = ?')
    .bind(userId)
    .all<Row>();
  return r.results ?? [];
}

/** What the devices get: every ready group's sentences, and how many are still being written. */
export function toneSentenceSets(rows: readonly Row[]): { sets: ToneSentenceSet[]; pending: number } {
  return {
    sets: rows
      .filter((r) => r.status === 'ready')
      .map((r) => ({ groupKey: r.group_key, sentences: parseSentences(r.sentences_json) }))
      .filter((s) => s.sentences.length > 0)
      .sort((a, b) => (a.groupKey < b.groupKey ? -1 : a.groupKey > b.groupKey ? 1 : 0)),
    pending: rows.filter((r) => r.status === 'pending').length,
  };
}

const iso = (ms: number) => new Date(ms).toISOString();

/**
 * Opening Tone ear: queue sentences for his exact groups that have none yet (studied groups first), a failed one
 * again after an hour (up to TONE_SENTENCE_MAX_ATTEMPTS), a pending one stuck for a day; at most
 * TONE_SENTENCE_DAILY_CAP a day. E2E: made at once with the stand-in. Returns the groups queued.
 */
export async function planToneSentences(
  env: Env,
  userId: string,
  now = Date.now(),
  run: (msg: ToneEarJobMessage) => Promise<void> = (msg) => env.SENTENCE_SET_QUEUE.send(msg),
): Promise<string[]> {
  const notes = await loadToneNotes(env.DB, userId);
  const studied = new Set(notes.filter((n) => n.studied).map((n) => n.id));
  const groups = toneMates(notes)
    .map((g, i) => ({ g, i, key: toneGroupKey(g), studied: g.members.filter((m) => studied.has(m.noteId)).length }))
    .sort((a, b) => b.studied - a.studied || a.i - b.i);
  const rows = new Map((await toneSentenceRows(env.DB, userId)).map((r) => [r.group_key, r]));
  const dayAgo = iso(now - 86_400_000);
  const queuedToday = [...rows.values()].filter((r) => r.queued_at >= dayAgo).length;
  let budget = TONE_SENTENCE_DAILY_CAP - queuedToday;
  const queued: string[] = [];
  for (const { g, key } of groups) {
    if (budget <= 0) break;
    const row = rows.get(key);
    const due =
      !row ||
      (row.status === 'failed' && row.attempts < TONE_SENTENCE_MAX_ATTEMPTS && row.updated_at < iso(now - 3_600_000).replace('T', ' ').slice(0, 19)) ||
      (row.status === 'pending' && row.queued_at < dayAgo);
    if (!due) continue;
    const words: ToneWordInput[] = [...g.members]
      .sort((a, b) => Number(studied.has(b.noteId)) - Number(studied.has(a.noteId)))
      .slice(0, TONE_SENTENCE_MAX_WORDS)
      .map((m) => ({ hanzi: m.hanzi, pinyin: m.pinyin, english: m.english }));
    await env.DB
      .prepare(
        `INSERT INTO tone_ear_sentences (user_id, group_key, status, words_json, queued_at) VALUES (?, ?, 'pending', ?, ?)
         ON CONFLICT(user_id, group_key) DO UPDATE SET status = 'pending', words_json = excluded.words_json, queued_at = excluded.queued_at, error = NULL, updated_at = datetime('now')`,
      )
      .bind(userId, key, JSON.stringify(words), iso(now))
      .run();
    budget -= 1;
    queued.push(key);
    await run({ kind: 'tone_ear', userId, groupKey: key });
  }
  return queued;
}

/**
 * The queue job: write one group's sentences, store them, warm their clips (practice TTS, batch priority — a clip
 * that can't be made now is made when a device asks). Failures land on the row (retried by a later plan).
 */
export async function runToneSentenceJob(
  env: Env,
  msg: ToneEarJobMessage,
  deps: { client?: Pick<Anthropic, 'messages'>; sleep?: (ms: number) => Promise<void>; warmClips?: boolean } = {},
): Promise<'ready' | 'failed' | 'skipped'> {
  const row = await env.DB
    .prepare('SELECT group_key, status, words_json, sentences_json, attempts, queued_at, updated_at FROM tone_ear_sentences WHERE user_id = ? AND group_key = ?')
    .bind(msg.userId, msg.groupKey)
    .first<Row>();
  if (!row || row.status === 'ready') return 'skipped';
  let words: ToneWordInput[] = [];
  try {
    words = JSON.parse(row.words_json) as ToneWordInput[];
  } catch {
    words = [];
  }
  try {
    if (words.length < 2) throw new Error('fewer than two words');
    const sentences = await generateToneSentences(env, words, msg.groupKey, deps);
    await env.DB
      .prepare(`UPDATE tone_ear_sentences SET status = 'ready', sentences_json = ?, error = NULL, attempts = attempts + 1, updated_at = datetime('now') WHERE user_id = ? AND group_key = ?`)
      .bind(JSON.stringify(sentences), msg.userId, msg.groupKey)
      .run();
    if (deps.warmClips ?? env.E2E_TEST_MODE !== 'true') {
      for (const s of sentences) {
        for (const f of s.fills) {
          await ensurePracticeClip(env, f.sentence, { priority: 'batch', maxWaitMs: 20_000 }).catch((e) => console.error('[tone-ear] clip', e));
        }
      }
    }
    return 'ready';
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error('[tone-ear] sentences failed', msg.groupKey.length, reason);
    await env.DB
      .prepare(`UPDATE tone_ear_sentences SET status = 'failed', error = ?, attempts = attempts + 1, updated_at = datetime('now') WHERE user_id = ? AND group_key = ?`)
      .bind(reason.slice(0, 300), msg.userId, msg.groupKey)
      .run();
    return 'failed';
  }
}
