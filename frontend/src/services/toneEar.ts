/**
 * 🎧 Tone ear on the device (docs/TONES.md): his words and clips from IndexedDB (the study session's own notes and
 * audio cache — offline on the train), his answers (Dexie `toneEarResults`, they bring missed pairs and tones back),
 * the In a sentence frames (fetched from POST /api/tone-ear/sentences when online, kept in `toneEarSentences`, their
 * practice-TTS clips cached like every lesson clip), and the per-device settings + bests (localStorage).
 * Every answer also waits in `toneEarOutbox` until the sync (or the end of the round) uploads it to
 * POST /api/me/tone-ear/answers (idempotent by id) — Claude reads them through MCP `get_my_tone_ear_results`.
 * The round itself is shared/tones (`buildToneRound`), the same on the Lab app.
 */
import {
  TONE_HISTORY_MAX, TONE_MODES, isNewToneBest, toneLegacyAnswer,
  type ToneDrillNote, type ToneEarAnswer, type ToneMode, type ToneNote, type ToneQuestion, type ToneResult, type ToneScore,
  type ToneSentenceSet,
} from '@shared/tones';
import { db } from '../db/database';
import { API_BASE, authEvents, getAuthHeaders } from '../api/client';
import { getAudioWithCache, getCachedAudioKeys, isAudioCached } from './audioCache';
import { getTTSWithCache, prefetchTTS, ttsCacheKey } from './ttsCache';

export interface LocalToneSentenceSet extends ToneSentenceSet {
  fetched_at: number;
}

// ---------------------------------------------------------------- settings + bests (per device)

const SETTINGS_KEY = 'tone-ear-settings-v1';
const BESTS_KEY = 'tone-ear-bests-v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode / full: the drill still runs, nothing is remembered */
  }
}

export interface ToneEarSettings {
  mode: ToneMode;
  /** Show the pinyin under each Which word? choice (off by default: the ear, not the eye). */
  showPinyin: boolean;
}

export function readToneEarSettings(): ToneEarSettings {
  const s = readJson<Partial<ToneEarSettings>>(SETTINGS_KEY, {});
  return { mode: TONE_MODES.includes(s.mode as ToneMode) ? (s.mode as ToneMode) : 'mix', showPinyin: s.showPinyin === true };
}

export function writeToneEarSettings(s: ToneEarSettings): void {
  writeJson(SETTINGS_KEY, s);
}

export function readToneBest(mode: ToneMode): ToneScore | null {
  return readJson<Record<string, ToneScore>>(BESTS_KEY, {})[mode] ?? null;
}

/** Keeps the score when it is a new best for this mode; returns whether it was. */
export function recordToneScore(mode: ToneMode, score: ToneScore): boolean {
  const all = readJson<Record<string, ToneScore>>(BESTS_KEY, {});
  if (!isNewToneBest(all[mode] ?? null, score)) return false;
  all[mode] = score;
  writeJson(BESTS_KEY, all);
  return true;
}

// ---------------------------------------------------------------- his words

function online(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

export interface ToneDrillWords {
  notes: ToneDrillNote[];
  /** note id → its clip's key. */
  audio: Map<string, string>;
}

/**
 * His notes the drill can play: a clip (offline: a clip already on the device; a note without audio is skipped), in
 * the order they were added, `studied` when a card of it is past NEW.
 */
export async function loadToneDrillWords(): Promise<ToneDrillWords> {
  const [notes, studiedCards, cached] = await Promise.all([
    db.notes.toArray(),
    db.cards.where('queue').notEqual(0).toArray(),
    online() ? Promise.resolve(null) : getCachedAudioKeys(),
  ]);
  const studied = new Set(studiedCards.map((c) => c.note_id));
  const audio = new Map<string, string>();
  const out: ToneDrillNote[] = [];
  for (const n of [...notes].sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1))) {
    if (!n.audio_url) continue;
    if (cached && !cached.has(n.audio_url)) continue;
    audio.set(n.id, n.audio_url);
    out.push({ id: n.id, hanzi: n.hanzi, pinyin: n.pinyin, english: n.english, studied: studied.has(n.id) });
  }
  return { notes: out, audio };
}

// ---------------------------------------------------------------- answers

export async function recordToneResult(r: ToneResult): Promise<void> {
  try {
    await db.toneEarResults.put(r);
    const count = await db.toneEarResults.count();
    if (count > TONE_HISTORY_MAX + 50) {
      const old = await db.toneEarResults.orderBy('at').limit(count - TONE_HISTORY_MAX).primaryKeys();
      await db.toneEarResults.bulkDelete(old);
    }
  } catch (e) {
    console.warn('[toneEar] result not kept', e);
  }
}

/** A fresh answer id (the device result and the uploaded answer share it). */
export function newToneAnswerId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `te-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/**
 * One answer: kept on the device (it steers later rounds) and queued for upload. Local writes only — the upload runs
 * in the background sync or after the round (`flushToneEarOutbox`) — the round itself never calls the network.
 */
export async function recordToneAnswer(result: ToneResult, answer: ToneEarAnswer): Promise<void> {
  try {
    await db.toneEarOutbox.put(answer);
  } catch (e) {
    console.warn('[toneEar] answer not queued', e);
  }
  await recordToneResult(result);
}

const LEGACY_KEY = 'tone-ear-legacy-queued-v1';

/**
 * Once per device: the answers kept here before answers were synced (Dexie `toneEarResults`) go into the outbox
 * (`toneLegacyAnswer`: their stored id, the hanzi from his notes). An answer already waiting keeps its full version;
 * the server lets a full answer replace a legacy copy of itself, so the order never matters.
 */
export async function queueLegacyToneAnswers(): Promise<number> {
  try {
    if (localStorage.getItem(LEGACY_KEY)) return 0;
  } catch {
    /* no storage: queue again (the server dedupes) */
  }
  const [results, notes] = await Promise.all([db.toneEarResults.toArray(), db.notes.toArray()]);
  const mine: ToneNote[] = notes.map((n) => ({ id: n.id, hanzi: n.hanzi, pinyin: n.pinyin, english: n.english }));
  const answers = results.map((r) => toneLegacyAnswer(r, mine, 'web'));
  let queued = 0;
  if (answers.length) {
    await db.transaction('rw', db.toneEarOutbox, async () => {
      const waiting = new Set(await db.toneEarOutbox.toCollection().primaryKeys());
      const fresh = answers.filter((a) => !waiting.has(a.id));
      queued = fresh.length;
      if (fresh.length) await db.toneEarOutbox.bulkPut(fresh);
    });
  }
  try {
    localStorage.setItem(LEGACY_KEY, new Date().toISOString());
  } catch {
    /* see above */
  }
  return queued;
}

const UPLOAD_BATCH = 200;
let flushing: Promise<{ sent: number; remaining: number }> | null = null;

/**
 * Upload the waiting answers, oldest first, in batches (sync, the end of a round). The ones the server stored or
 * refused as malformed leave the outbox; a network / server error keeps the rest for next time. Never throws.
 */
export function flushToneEarOutbox(): Promise<{ sent: number; remaining: number }> {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    try {
      await queueLegacyToneAnswers().catch((e) => console.warn('[toneEar] legacy answers not queued', e));
      for (let round = 0; round < 50; round++) {
        const batch = await db.toneEarOutbox.orderBy('answered_at').limit(UPLOAD_BATCH).toArray();
        if (!batch.length) break;
        let res: Response;
        try {
          res = await fetch(`${API_BASE}/api/me/tone-ear/answers`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
            body: JSON.stringify({ answers: batch }),
          });
        } catch {
          break; // offline: next time
        }
        if (res.status === 401) {
          authEvents.onUnauthorized();
          break;
        }
        if (!res.ok) break;
        const body = (await res.json().catch(() => null)) as { accepted?: string[]; rejected?: string[] } | null;
        const done = [...(body?.accepted ?? []), ...(body?.rejected ?? [])];
        if (!done.length) break;
        await db.toneEarOutbox.bulkDelete(done);
        sent += body?.accepted?.length ?? 0;
      }
    } catch (e) {
      console.warn('[toneEar] answers not uploaded', e);
    }
    return { sent, remaining: await pendingToneEarCount() };
  })();
  const p = flushing;
  void p.finally(() => {
    if (flushing === p) flushing = null;
  });
  return p;
}

/** Answers waiting to upload (asked before signing out / switching account). */
export async function pendingToneEarCount(): Promise<number> {
  try {
    return await db.toneEarOutbox.count();
  } catch {
    return 0;
  }
}

/** His newest answers (TONE_HISTORY_MAX), oldest first. */
export async function loadToneHistory(): Promise<ToneResult[]> {
  try {
    const rows = await db.toneEarResults.orderBy('at').reverse().limit(TONE_HISTORY_MAX).toArray();
    return rows.reverse();
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- In a sentence

/** The sentence's clip key (the practice TTS, default voice + speed). */
export function toneSentenceClipKey(sentence: string): string {
  return ttsCacheKey(sentence);
}

/** The frames kept on this device whose clips are here too (a fill without its clip is left out). */
export async function loadToneSentences(): Promise<ToneSentenceSet[]> {
  let sets: LocalToneSentenceSet[] = [];
  try {
    sets = await db.toneEarSentences.toArray();
  } catch {
    return [];
  }
  const out: ToneSentenceSet[] = [];
  for (const set of sets) {
    const sentences = [];
    for (const s of set.sentences) {
      const ok = await Promise.all(s.fills.map((f) => isAudioCached(toneSentenceClipKey(f.sentence)).catch(() => false)));
      const fills = s.fills.filter((_, i) => ok[i]);
      if (fills.length) sentences.push({ ...s, fills });
    }
    if (sentences.length) out.push({ groupKey: set.groupKey, sentences });
  }
  return out.sort((a, b) => (a.groupKey < b.groupKey ? -1 : 1));
}

export interface ToneSentenceStatus {
  /** Groups whose sentences are still being written. */
  pending: number;
  /** Groups with sentences. */
  ready: number;
}

/**
 * Online: ask for his groups' sentences (the server writes the missing ones, a few a day), keep what comes back on the
 * device and fetch their clips. Null offline or when the call fails — the drill works without sentences.
 */
export async function refreshToneSentences(): Promise<ToneSentenceStatus | null> {
  if (!online()) return null;
  let body: { sets: ToneSentenceSet[]; pending: number };
  try {
    const res = await fetch(`${API_BASE}/api/tone-ear/sentences`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: '{}',
    });
    if (res.status === 401) {
      authEvents.onUnauthorized();
      return null;
    }
    if (!res.ok) return null;
    body = (await res.json()) as { sets: ToneSentenceSet[]; pending: number };
  } catch {
    return null;
  }
  const now = Date.now();
  try {
    await db.transaction('rw', db.toneEarSentences, async () => {
      await db.toneEarSentences.clear();
      await db.toneEarSentences.bulkPut(body.sets.map((s) => ({ ...s, fetched_at: now })));
    });
  } catch (e) {
    console.warn('[toneEar] sentences not kept', e);
  }
  await prefetchTTS(body.sets.flatMap((s) => s.sentences.flatMap((x) => x.fills.map((f) => f.sentence))));
  return { pending: body.pending, ready: body.sets.length };
}

// ---------------------------------------------------------------- clips

/** The clip a question plays: the answer word's stored clip, or the filled sentence's. */
export async function toneQuestionClip(q: ToneQuestion, audio: ReadonlyMap<string, string>): Promise<Blob | null> {
  if (q.sentence) return getTTSWithCache(q.sentence.hanzi);
  const key = q.answer.noteId ? audio.get(q.answer.noteId) : undefined;
  return key ? getAudioWithCache(key) : null;
}

/** One word's clip (the side-by-side replay). */
export async function toneWordClip(noteId: string | null, audio: ReadonlyMap<string, string>): Promise<Blob | null> {
  const key = noteId ? audio.get(noteId) : undefined;
  return key ? getAudioWithCache(key) : null;
}

/** Make sure the round's clips are on the device before they're needed (the train). */
export async function prefetchToneRound(questions: readonly ToneQuestion[], audio: ReadonlyMap<string, string>): Promise<void> {
  const keys = new Set<string>();
  for (const q of questions) for (const c of q.choices) if (c.noteId && audio.has(c.noteId)) keys.add(audio.get(c.noteId)!);
  for (const key of keys) {
    if (!online()) break;
    await getAudioWithCache(key).catch(() => null);
  }
  await prefetchTTS(questions.flatMap((q) => (q.sentence ? [q.sentence.hanzi] : [])));
}
