/**
 * 👂 Things you misheard on the server (migration 0204, shared/misheard; docs/TONES.md "Things you misheard"): stores the
 * pairs and answers the devices upload, reads them back, and prepares a new comparison (the voice the sentence was
 * spoken in, and what the misheard one would mean), and makes the new recordings its questions play.
 */
import { MISHEARD_ANSWERS_KEPT, MISHEARD_MAX_CHARS, MISHEARD_SPEED, type MisheardAnswer, type MisheardPair } from '../../../shared/misheard';
import { PLAYABLE_LESSON_VOICE_IDS } from '../../../shared/lesson/voices';
import { getNoteSentenceById } from '../db/queries';
import { effectiveVoicePool, pickPoolVoice } from '../../../shared/tts/voicePool';
import type { Env } from '../types';
import { bytesToBase64, callMiniMaxTTS } from './audio';
import { fakeClip } from './audio-lessons/fake';
import { loadTtsConfig } from './tts/config';
import { HAIKU_MODEL } from './models';
import { structuredCall } from './structured-call';

export const MISHEARD_MAX_PER_REQUEST = 200;
const EARLIEST_MS = Date.UTC(2026, 0, 1);

const text = (v: unknown, max: number): string | null => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s && s.length <= max ? s : null;
};
const time = (v: unknown, now: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= EARLIEST_MS ? Math.min(Math.round(v), now) : null;
const side = (v: unknown) => (v === 'said' || v === 'heard' ? v : null);

/** One uploaded pair, checked; null = refused. */
export function cleanMisheardPair(raw: unknown, now = Date.now()): MisheardPair | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const id = text(p.id, 64);
  const created_at = time(p.created_at, now);
  const updated_at = time(p.updated_at, now);
  // A character outside the basic plane counts twice in `length`.
  const said = text(p.said, 400);
  const heard = text(p.heard, MISHEARD_MAX_CHARS * 2);
  if (!id || created_at === null || updated_at === null || !said || !heard) return null;
  const voice = text(p.voice, 100);
  return {
    id, created_at, updated_at, said, heard,
    said_pinyin: text(p.said_pinyin, 1200) ?? '',
    said_english: text(p.said_english, 600),
    heard_pinyin: text(p.heard_pinyin, 1200) ?? '',
    heard_english: text(p.heard_english, 600),
    note_id: text(p.note_id, 128),
    sentence_id: text(p.sentence_id, 160),
    voice: voice && PLAYABLE_LESSON_VOICE_IDS.has(voice) ? voice : null,
    deleted: p.deleted === true,
  };
}

export function cleanMisheardAnswer(raw: unknown, now = Date.now()): MisheardAnswer | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  const id = text(a.id, 64);
  const pair_id = text(a.pair_id, 64);
  const answered_at = time(a.answered_at, now);
  const played = side(a.played);
  const picked = side(a.picked);
  if (!id || !pair_id || answered_at === null || !played || !picked) return null;
  const replays = typeof a.replays === 'number' && Number.isFinite(a.replays) ? Math.min(1000, Math.max(0, Math.round(a.replays))) : 0;
  return { id, pair_id, answered_at, played, picked, replays, where: a.where === 'practice' ? 'practice' : 'compare' };
}

/** Every id sent comes back as accepted or rejected, so a device stops sending it either way. */
export interface MisheardUpload {
  accepted: string[];
  rejected: string[];
}

export async function addMisheard(db: D1Database, userId: string, pairs: readonly unknown[], answers: readonly unknown[]): Promise<MisheardUpload> {
  const out: MisheardUpload = { accepted: [], rejected: [] };
  const stmts: D1PreparedStatement[] = [];
  const idOf = (raw: unknown) => (raw && typeof raw === 'object' ? (raw as { id?: unknown }).id : null);
  const refuse = (raw: unknown) => {
    const id = idOf(raw);
    if (typeof id === 'string') out.rejected.push(id);
  };
  for (const raw of pairs) {
    const p = cleanMisheardPair(raw);
    if (!p) {
      refuse(raw);
      continue;
    }
    out.accepted.push(p.id);
    stmts.push(db.prepare(
      `INSERT INTO misheard_pairs (user_id, id, created_at, updated_at, said, said_pinyin, said_english, heard, heard_pinyin, heard_english, note_id, sentence_id, voice, deleted)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
       ON CONFLICT(user_id, id) DO UPDATE SET updated_at = excluded.updated_at, said_english = excluded.said_english,
         heard_english = excluded.heard_english, voice = excluded.voice, deleted = MAX(misheard_pairs.deleted, excluded.deleted)
       WHERE excluded.updated_at >= misheard_pairs.updated_at`,
    ).bind(userId, p.id, p.created_at, p.updated_at, p.said, p.said_pinyin, p.said_english, p.heard, p.heard_pinyin, p.heard_english, p.note_id, p.sentence_id, p.voice, p.deleted ? 1 : 0));
  }
  for (const raw of answers) {
    const a = cleanMisheardAnswer(raw);
    if (!a) {
      refuse(raw);
      continue;
    }
    out.accepted.push(a.id);
    stmts.push(db.prepare(
      'INSERT OR IGNORE INTO misheard_answers (user_id, id, pair_id, answered_at, played, picked, replays, place) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)',
    ).bind(userId, a.id, a.pair_id, a.answered_at, a.played, a.picked, a.replays, a.where));
  }
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  return out;
}

/** The user's own pairs (removed ones too, so a device drops them) and newest answers. */
export async function listMisheard(db: D1Database, userId: string): Promise<{ pairs: MisheardPair[]; answers: MisheardAnswer[] }> {
  const [pairs, answers] = await Promise.all([
    db.prepare('SELECT * FROM misheard_pairs WHERE user_id = ? ORDER BY created_at DESC LIMIT 2000').bind(userId).all<Omit<MisheardPair, 'deleted'> & { user_id: string; deleted: number }>(),
    db.prepare('SELECT * FROM misheard_answers WHERE user_id = ? ORDER BY answered_at DESC LIMIT ?').bind(userId, MISHEARD_ANSWERS_KEPT).all<Omit<MisheardAnswer, 'where'> & { user_id: string; place: MisheardAnswer['where'] }>(),
  ]);
  return {
    pairs: pairs.results.map(({ user_id: _, ...p }) => ({ ...p, deleted: p.deleted === 1 })),
    answers: answers.results.map(({ user_id: _, place, ...a }) => ({ ...a, where: place })),
  };
}

/** The voice his clip of this sentence was made in, when the speech route can speak in it (else null: the default). */
export async function misheardVoice(db: D1Database, userId: string, sentenceId: string | null): Promise<string | null> {
  if (!sentenceId) return null;
  const row = (await getNoteSentenceById(db, sentenceId, userId)) as { audio_voice?: string | null } | null;
  const voice = row?.audio_voice ?? null;
  return voice && PLAYABLE_LESSON_VOICE_IDS.has(voice) ? voice : null;
}

/** What the misheard sentence would mean, in one English line. Null when it can't be had: the comparison works without. */
export async function misheardEnglish(env: Env, heard: string, saidEnglish: string | null): Promise<string | null> {
  if (env.E2E_TEST_MODE === 'true') return `(what you heard) ${heard}`;
  if (!env.ANTHROPIC_API_KEY) return null;
  try {
    return await structuredCall({
      apiKey: env.ANTHROPIC_API_KEY,
      model: HAIKU_MODEL,
      system:
        'A learner of Chinese misheard a sentence and typed what they thought they heard. Give one short, plain English line for what the typed sentence means, exactly as typed: never correct it or guess what was really said. If it is not something anyone would say, give the nearest word-for-word meaning and end with " (not something people say)". English only, no quotes, no Chinese.',
      user: `Typed: ${heard}${saidEnglish ? `\n(The sentence really said means: ${saidEnglish})` : ''}`,
      tool: {
        name: 'write_meaning',
        description: 'The English meaning of the typed sentence.',
        input_schema: { type: 'object', properties: { english: { type: 'string' } }, required: ['english'] },
      },
      maxTokens: 300,
      validate: (input) => {
        const english = text((input as { english?: unknown } | null)?.english, 600);
        if (!english) throw new Error('No meaning came back');
        return english;
      },
    });
  } catch (error) {
    console.error('[misheard] meaning failed', error instanceof Error ? error.message : error);
    return null;
  }
}

export type MisheardTakeResult =
  | { ok: true; audio_base64: string; content_type: string; voice: string }
  | { ok: false; busy: boolean };

/**
 * A NEW recording of a sentence, never a stored one: the voice drawn at random from the sentence voice pool
 * (/admin/audio), not one of `avoid` while there is another — so nothing but the words tells the two sentences apart.
 * Kept by the device only. `ahead` = made for later: it waits behind whoever is listening now.
 */
export async function makeMisheardTake(env: Env, sentence: string, avoid: readonly string[], ahead: boolean): Promise<MisheardTakeResult> {
  const pool = effectiveVoicePool(await loadTtsConfig(env));
  const others = pool.filter((v) => !avoid.includes(v.id));
  const voice = pickPoolVoice(others.length ? others : pool, crypto.randomUUID())!;
  if (env.E2E_TEST_MODE === 'true') return { ok: true, audio_base64: bytesToBase64(fakeClip(sentence, 1)), content_type: 'audio/mpeg', voice: voice.id };
  const out = await callMiniMaxTTS(env, sentence, MISHEARD_SPEED * voice.speed_factor, voice.id, ahead ? { priority: 'batch', maxWaitMs: 4_000 } : { priority: 'interactive', maxWaitMs: 8_000 });
  if (out.ok) return { ok: true, audio_base64: bytesToBase64(out.bytes), content_type: 'audio/mpeg', voice: voice.id };
  console.warn('[misheard] recording failed', out.reason);
  return { ok: false, busy: out.rateLimited };
}
