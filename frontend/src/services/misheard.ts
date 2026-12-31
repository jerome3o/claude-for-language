/**
 * 👂 Things you misheard on the device (docs/TONES.md): the pairs and answers live in Dexie (`unsent` = 1 until the
 * server has them), upload in every sync and after a round, and come back from the server so both apps show one list.
 * Both sentences are spoken by the practice TTS in the pair's voice at MISHEARD_SPEED and kept in the media cache.
 */
import {
  MISHEARD_ANSWERS_KEPT, MISHEARD_SPEED, findMisheardPair, misheardSameSound,
  type MisheardAnswer, type MisheardPair, type MisheardSide,
} from '@shared/misheard';
import { casedPinyinLine } from '@shared/lesson/answerCheck';
import { API_BASE, authEvents, getAuthHeaders } from '../api/client';
import { db } from '../db/database';
import { DEFAULT_MINIMAX_VOICE } from '../types';
import { devicePinyinLine } from '../utils/autoPinyin';
import { isAudioCached } from './audioCache';
import { isEffectivelyOffline } from './offlineMode';
import { getTTSWithCache, ttsCacheKey } from './ttsCache';

const PULL_EVERY_MS = 6 * 60 * 60 * 1000;
const PULLED_KEY = 'misheard-pulled-at-v1';
const BATCH = 150;
/** The newest pairs whose new recordings are made ahead in the sync. */
const STOCKED_PAIRS = 30;

export function misheardOnline(): boolean {
  return navigator.onLine !== false && !isEffectivelyOffline();
}

function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `mh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export async function misheardCall<T>(path: string, body?: unknown, timeoutMs?: number): Promise<T | null> {
  const abort = timeoutMs ? new AbortController() : null;
  const timer = abort && setTimeout(() => abort.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}/api/me/misheard${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(abort ? { signal: abort.signal } : {}),
    });
    if (res.status === 401) authEvents.onUnauthorized();
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- the list

/** His pairs (newest first, removed ones left out) and his answers. */
export async function loadMisheard(): Promise<{ pairs: MisheardPair[]; answers: MisheardAnswer[] }> {
  try {
    const [pairs, answers] = await Promise.all([db.misheardPairs.toArray(), db.misheardAnswers.toArray()]);
    return { pairs: pairs.filter((p) => !p.deleted).sort((a, b) => b.created_at - a.created_at), answers };
  } catch {
    return { pairs: [], answers: [] };
  }
}

async function putPair(p: MisheardPair): Promise<MisheardPair> {
  const { unsent: _, ...clean } = p as MisheardPair & { unsent?: number };
  const next = { ...clean, updated_at: Math.max(Date.now(), p.updated_at + 1) };
  await db.misheardPairs.put({ ...next, unsent: 1 });
  return next;
}

export interface MisheardSentence {
  hanzi: string;
  pinyin: string | null;
  english: string | null;
  noteId: string | null;
  sentenceId: string | null;
}

/** Compare pressed: the pair, kept at once. The same mishearing again gives the pair already there. */
export async function keepMisheard(sentence: MisheardSentence, heardText: string): Promise<{ pair: MisheardPair; again: boolean }> {
  const heard = heardText.trim();
  const found = findMisheardPair(await db.misheardPairs.toArray(), sentence.hanzi, heard);
  if (found) return { pair: found, again: true };
  let voice: string | null = null;
  if (misheardOnline()) {
    voice = (await misheardCall<{ voice: string | null }>('/prepare', { heard, sentence_id: sentence.sentenceId, only: 'voice' }))?.voice ?? null;
  }
  const saidDevice = devicePinyinLine(sentence.hanzi);
  const saidPinyin = sentence.pinyin?.trim() || saidDevice;
  const heardDevice = devicePinyinLine(heard);
  // Written like the sentence's own line: a capital only where that has one.
  const heardLine = /^\p{Lu}/u.test(saidPinyin) ? casedPinyinLine(heard, heardDevice) : heardDevice;
  const now = Date.now();
  const pair = await putPair({
    id: newId(), created_at: now, updated_at: now,
    said: sentence.hanzi, said_pinyin: saidPinyin, said_english: sentence.english?.trim() || null,
    heard, heard_pinyin: misheardSameSound(saidDevice, heardDevice) ? saidPinyin : heardLine, heard_english: null,
    note_id: sentence.noteId, sentence_id: sentence.sentenceId, voice, deleted: false,
  });
  return { pair, again: false };
}

/** What the misheard sentence means, fetched once and kept on the pair. Null = not now. */
export async function misheardMeaning(pair: MisheardPair): Promise<MisheardPair | null> {
  if (pair.heard_english || !misheardOnline()) return null;
  const english = (await misheardCall<{ english: string | null }>('/prepare', { heard: pair.heard, said_english: pair.said_english, only: 'english' }))?.english;
  const row = english ? await db.misheardPairs.get(pair.id) : null;
  return english && row ? putPair({ ...row, heard_english: english }) : null;
}

export async function removeMisheard(id: string, deleted: boolean): Promise<void> {
  const row = await db.misheardPairs.get(id);
  if (row) await putPair({ ...row, deleted });
}

export async function recordMisheardAnswer(a: Omit<MisheardAnswer, 'id' | 'answered_at'>): Promise<MisheardAnswer> {
  const answer: MisheardAnswer = { ...a, id: newId(), answered_at: Date.now() };
  await db.misheardAnswers.put({ ...answer, unsent: 1 }).catch((e) => console.warn('[misheard] answer not kept', e));
  return answer;
}

// ---------------------------------------------------------------- clips

export function misheardClip(pair: MisheardPair, side: MisheardSide): Promise<Blob | null> {
  return getTTSWithCache(pair[side], MISHEARD_SPEED, pair.voice ?? DEFAULT_MINIMAX_VOICE);
}

async function hasClips(pair: MisheardPair): Promise<boolean> {
  const voice = pair.voice ?? DEFAULT_MINIMAX_VOICE;
  const has = await Promise.all([pair.said, pair.heard].map((t) => isAudioCached(ttsCacheKey(t, MISHEARD_SPEED, voice)).catch(() => false)));
  return has.every(Boolean);
}

/** Which pairs can be played — after fetching the clips they still need (online), unless `fetch` is false. */
export async function readyMisheard(pairs: readonly MisheardPair[], fetch = true): Promise<MisheardPair[]> {
  const out: MisheardPair[] = [];
  for (const p of pairs) {
    let has = await hasClips(p);
    if (!has && fetch && misheardOnline()) has = (await Promise.all([misheardClip(p, 'said'), misheardClip(p, 'heard')])).every(Boolean);
    if (has) out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------- sync

let flushing: Promise<void> | null = null;

/** Sends what the server doesn't have yet. Never throws; what fails waits for next time. */
export function flushMisheard(): Promise<void> {
  flushing ??= (async () => {
    try {
      for (let round = 0; round < 20 && misheardOnline(); round++) {
        const pairs = await db.misheardPairs.where('unsent').equals(1).limit(BATCH).toArray();
        const answers = pairs.length ? [] : await db.misheardAnswers.where('unsent').equals(1).limit(BATCH).toArray();
        if (!pairs.length && !answers.length) break;
        const strip = <T extends { unsent: number }>({ unsent: _, ...rest }: T) => rest;
        const res = await misheardCall<{ accepted: string[]; rejected: string[] }>('', { pairs: pairs.map(strip), answers: answers.map(strip) });
        if (!res) break;
        const done = new Set([...res.accepted, ...res.rejected]);
        await db.transaction('rw', db.misheardPairs, db.misheardAnswers, async () => {
          for (const p of pairs) {
            // Changed while it was on its way: it goes again.
            if (done.has(p.id)) await db.misheardPairs.where('id').equals(p.id).and((x) => x.updated_at === p.updated_at).modify({ unsent: 0 });
          }
          for (const a of answers) if (done.has(a.id)) await db.misheardAnswers.update(a.id, { unsent: 0 });
        });
        if (![...pairs, ...answers].some((x) => done.has(x.id))) break;
      }
    } catch (e) {
      console.warn('[misheard] not uploaded', e);
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

/** Takes the server's list: a change made here and not sent yet wins. */
export async function pullMisheard(): Promise<boolean> {
  if (!misheardOnline()) return false;
  const res = await misheardCall<{ pairs: MisheardPair[]; answers: MisheardAnswer[] }>('');
  if (!res) return false;
  try {
    await db.transaction('rw', db.misheardPairs, db.misheardAnswers, async () => {
      const waiting = new Set(await db.misheardPairs.where('unsent').equals(1).primaryKeys());
      await db.misheardPairs.bulkPut(res.pairs.filter((p) => !waiting.has(p.id)).map((p) => ({ ...p, unsent: 0 as const })));
      const mine = new Set(await db.misheardAnswers.toCollection().primaryKeys());
      await db.misheardAnswers.bulkPut(res.answers.filter((a) => !mine.has(a.id)).map((a) => ({ ...a, unsent: 0 as const })));
      const extra = (await db.misheardAnswers.count()) - MISHEARD_ANSWERS_KEPT;
      if (extra > 0) {
        const old = await db.misheardAnswers.orderBy('answered_at').filter((a) => a.unsent === 0).limit(extra).primaryKeys();
        await db.misheardAnswers.bulkDelete(old);
      }
    });
    localStorage.setItem(PULLED_KEY, String(Date.now()));
  } catch (e) {
    console.warn('[misheard] list not kept', e);
    return false;
  }
  return true;
}

/** In every sync: upload; every few hours also the server's list and the clips it needs (the train). */
export async function syncMisheard(): Promise<void> {
  await flushMisheard();
  let last = 0;
  try {
    last = Number(localStorage.getItem(PULLED_KEY)) || 0;
  } catch {
    /* pull */
  }
  if (Date.now() - last < PULL_EVERY_MS) return;
  if (!(await pullMisheard())) return;
  void (async () => {
    const { pairs } = await loadMisheard();
    const here = await readyMisheard(pairs.slice(0, 100));
    const takes = await import('./misheardTakes');
    await takes.dropOtherMisheardTakes(pairs);
    await takes.stockMisheardTakes(here.slice(0, STOCKED_PAIRS));
  })().catch((e) => console.warn('[misheard] clips not fetched', e));
}

export async function pendingMisheardCount(): Promise<number> {
  const [p, a] = await Promise.all([db.misheardPairs.where('unsent').equals(1).count(), db.misheardAnswers.where('unsent').equals(1).count()]);
  return p + a;
}
