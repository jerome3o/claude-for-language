import { db, LocalNoteSentence } from '../db/database';
import { NoteSentence } from '../types';
import {
  API_BASE,
  getAuthHeaders,
  generateNoteSentenceSet,
  prefetchSentenceSets,
  explainNoteSentence,
  explainSentenceText,
  translateNoteSentence,
  ensureSentenceAudio as ensureSentenceAudioApi,
  regenerateSentenceAudio,
  apiErrorStatus,
  topUpSentenceSetsApi,
  GenerateSentenceSetOptions,
} from '../api/client';
import { SentenceBriefExplanation } from '../types';
import { forgetCachedAudio, getAudioWithCache, preCacheAudio } from './audioCache';
import { isEffectivelyOffline } from './offlineMode';
import { listenContextRows, listenNaturalCount, listenSimpleCount, listenTopUpPlan } from '@shared/study/listenContext';
import { withCardSentence, type NoteCardSentenceFields } from '@shared/study/cardSentence';
import { isContrivedSentence } from '@shared/study/sentenceFocus';
import { productionSentenceApplies, productionTopUpWant } from '@shared/study/productionSentence';
import { CARD_SENTENCE_SUFFIX, isCardSentenceKey } from '@shared/study/cardSentence';
import { sentenceHistoryKey } from '@shared/study/sentenceHistory';
import { getSentenceStats, requestMoreSentencesBatch } from './sentencePractice';

/**
 * Sentence sets: offline-first storage + sync.
 *
 * Reads always come from IndexedDB so studying works on the train. Generation
 * needs the network (it's an AI call), and writes straight back into the local
 * table so the new set is immediately available offline — including its audio,
 * which is pre-cached as soon as the set lands.
 *
 * Sync model: the server writes a note's set as a whole (every row gets the
 * same updated_at), so "give me everything touched since X" plus "replace all
 * local rows for each note_id in the response" is always consistent. There is
 * no local-only state to push back up.
 */

const SENTENCE_SYNC_KEY = 'sentenceSetsLastSync';
/** Notes per page of the sentence sync, and a ceiling on pages per run (150 × 400 = 60,000 notes). */
const SENTENCE_SYNC_PAGE_NOTES = 150;
const SENTENCE_SYNC_MAX_PAGES = 400;
const PREFETCH_LAST_RUN_KEY = 'sentenceSetsLastPrefetch';
// One top-up per hour is plenty: each sweep queues a batch server-side, and
// several syncs can fire in a single session.
const PREFETCH_MIN_INTERVAL_MS = 60 * 60 * 1000;

function toLocal(sentence: NoteSentence): LocalNoteSentence {
  return {
    id: sentence.id,
    note_id: sentence.note_id,
    position: sentence.position,
    hanzi: sentence.hanzi,
    pinyin: sentence.pinyin,
    translation: sentence.translation,
    audio_url: sentence.audio_url,
    focus: (sentence.focus as string | null) ?? null,
    focus_note: sentence.focus_note,
    explanation: sentence.explanation ?? null,
    is_card: sentence.is_card ? 1 : 0,
    created_at: sentence.created_at,
    updated_at: sentence.updated_at,
    _synced_at: Date.now(),
  };
}

/** A note's sentence rows as stored on the device (the card's own row first, by position). */
export async function getLocalNoteSentences(noteId: string): Promise<LocalNoteSentence[]> {
  const rows = await db.noteSentences.where('note_id').equals(noteId).toArray();
  return rows.sort((a, b) => a.position - b.position);
}

/**
 * A note's sentences as ONE list for every reader (the card's list, the Sentence round, Listen in context):
 * the card's own sentence row first, then the set — the card row made from the note when this device has
 * none for it yet (shared/study/cardSentence.ts `withCardSentence`), so it shows offline right after a sync.
 */
export async function getNoteSentenceRows(
  noteId: string,
  note: NoteCardSentenceFields | null | undefined,
): Promise<LocalNoteSentence[]> {
  const local = await getLocalNoteSentences(noteId);
  return withCardSentence(note ?? null, local).map((r) =>
    '_synced_at' in r ? (r as LocalNoteSentence) : { ...r, created_at: '', updated_at: '', _synced_at: 0 } as LocalNoteSentence
  );
}

/** How many sentences each of these notes has locally (for badges/counts). */
export async function getLocalSentenceCounts(noteIds: string[]): Promise<Map<string, { total: number; natural: number }>> {
  const counts = new Map<string, { total: number; natural: number }>();
  if (noteIds.length === 0) return counts;
  const rows = await db.noteSentences.where('note_id').anyOf(noteIds).toArray();
  for (const row of rows) {
    const c = counts.get(row.note_id) ?? { total: 0, natural: 0 };
    c.total += 1;
    // A contrived row (written around a look-alike, sentenceFocus.ts) is never "enough".
    if (!isContrivedSentence(row.focus)) c.natural += 1;
    counts.set(row.note_id, c);
  }
  return counts;
}

/** Replace the local rows for one note. */
export async function putLocalNoteSentences(
  noteId: string,
  sentences: NoteSentence[]
): Promise<LocalNoteSentence[]> {
  // Stamp the note id we're writing under: rows are deleted by note_id, so a
  // payload carrying a different one would leave orphans behind.
  const rows = sentences.map((sentence) => ({ ...toLocal(sentence), note_id: noteId }));
  await db.transaction('rw', db.noteSentences, async () => {
    const existing = await db.noteSentences.where('note_id').equals(noteId).primaryKeys();
    if (existing.length > 0) await db.noteSentences.bulkDelete(existing);
    if (rows.length > 0) await db.noteSentences.bulkPut(rows);
  });
  return rows.sort((a, b) => a.position - b.position);
}

/** Drop a note's generated set on the device (its card sentence row stays, as on the server). */
export async function clearLocalNoteSentences(noteId: string): Promise<void> {
  const existing = await db.noteSentences.where('note_id').equals(noteId).filter((r) => !r.is_card).primaryKeys();
  if (existing.length > 0) await db.noteSentences.bulkDelete(existing);
}

/** Download audio for a set so it plays offline. Best-effort. */
export function cacheSentenceAudio(sentences: Array<{ audio_url: string | null }>): void {
  const urls = sentences
    .map((s) => s.audio_url)
    .filter((url): url is string => !!url);
  if (urls.length === 0) return;
  preCacheAudio(urls).catch((err) =>
    console.error('[sentence-sets] Audio pre-cache failed:', err)
  );
}

/**
 * ▶ on a set row whose clip isn't made yet (a new set while the provider works
 * through it): wait for the real clip — "Audio coming…" — instead of reading
 * the row in the device voice. Asks every SENTENCE_AUDIO_POLL_MS, at most
 * SENTENCE_AUDIO_POLLS times (Lab: `SentenceAudioWait`, same numbers).
 */
export const SENTENCE_AUDIO_COMING_LABEL = 'Audio coming…';
export const SENTENCE_AUDIO_POLL_MS = 4_000;
export const SENTENCE_AUDIO_POLLS = 30;

export type SentenceAudioWaitResult =
  | { kind: 'ready'; url: string }
  /** The server can't make it (or the ask failed): the device voice. */
  | { kind: 'unavailable' }
  /** Gave up waiting: nothing plays (the clip arrives with a later sync). */
  | { kind: 'still_coming' }
  /** The caller moved on (another card). */
  | { kind: 'stopped' };

/** Pure loop: `ask` → the clip url, 'coming', or null (unavailable). */
export async function awaitSentenceAudio(
  ask: () => Promise<string | 'coming' | null>,
  opts: { onComing?: () => void; stopped?: () => boolean; sleep?: (ms: number) => Promise<void> } = {},
): Promise<SentenceAudioWaitResult> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let i = 0; i < SENTENCE_AUDIO_POLLS; i++) {
    if (opts.stopped?.()) return { kind: 'stopped' };
    let got: string | 'coming' | null;
    try {
      got = await ask();
    } catch {
      got = null;
    }
    if (opts.stopped?.()) return { kind: 'stopped' };
    if (got === null) return { kind: 'unavailable' };
    if (got !== 'coming') return { kind: 'ready', url: got };
    opts.onComing?.();
    if (i < SENTENCE_AUDIO_POLLS - 1) await sleep(SENTENCE_AUDIO_POLL_MS);
  }
  return { kind: 'still_coming' };
}

/**
 * Ask the server for one set row's clip (made now, or queued ahead of the
 * backfill). A clip that is there is written onto the local row and cached.
 */
export async function ensureSentenceAudio(sentenceId: string): Promise<string | 'coming' | null> {
  const answer = await ensureSentenceAudioApi(sentenceId);
  if (answer.status === 'ready' && answer.audio_url) {
    const url = answer.audio_url;
    await db.noteSentences.update(sentenceId, { audio_url: url }).catch(() => 0);
    cacheSentenceAudio([{ audio_url: url }]);
    return url;
  }
  return answer.status === 'queued' ? 'coming' : null;
}

/**
 * 🔁 New audio on one sentence (docs/AUDIO.md "New audio on one sentence"): the server remakes the row's clip
 * now (first stored-clip provider, interactive). The new key goes onto the device's row (the card's own
 * sentence: its note's clue clip too) and is downloaded into the audio cache, so the next play and offline
 * use get it; the old key's cached copy is dropped. Offline → nothing asked. Never hangs (a 30 s timeout).
 */
export type SentenceNewAudioResult =
  | { kind: 'ready'; url: string }
  | { kind: 'offline' }
  | { kind: 'busy' }
  /** The hourly cap: `message` is the server's words. */
  | { kind: 'limited'; message: string }
  | { kind: 'failed' };

export const SENTENCE_NEW_AUDIO_TIMEOUT_MS = 30_000;

const deviceOnline = (): boolean => navigator.onLine !== false;

export async function remakeSentenceAudio(
  row: { id: string; note_id?: string | null; audio_url?: string | null },
  opts: { timeoutMs?: number } = {},
): Promise<SentenceNewAudioResult> {
  if (!deviceOnline() || isEffectivelyOffline()) return { kind: 'offline' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? SENTENCE_NEW_AUDIO_TIMEOUT_MS);
  let url: string;
  try {
    const answer = await regenerateSentenceAudio(row.id, ctrl.signal);
    if (answer?.status !== 'ready' || !answer.audio_url) return { kind: 'failed' };
    url = answer.audio_url;
  } catch (err) {
    const status = apiErrorStatus(err);
    if (status === 503) return { kind: 'busy' };
    if (status === 429) return { kind: 'limited', message: err instanceof Error ? err.message : '' };
    // No status: the network dropped (or the timeout) — treat as no connection.
    if (status === undefined && (ctrl.signal.aborted || !deviceOnline())) return { kind: 'offline' };
    return { kind: 'failed' };
  } finally {
    clearTimeout(timer);
  }
  await adoptSentenceClip(row, url);
  return { kind: 'ready', url };
}

/**
 * A sentence's new clip on this device: the key on its row (the card's own sentence: its note's clue clip too), the
 * old key's cached copy dropped, the new one in the audio cache before it plays (offline use gets it).
 */
export async function adoptSentenceClip(row: { id: string; audio_url?: string | null }, url: string): Promise<void> {
  await db.noteSentences.update(row.id, { audio_url: url }).catch(() => 0);
  const cardNote = row.id.endsWith(CARD_SENTENCE_SUFFIX) ? row.id.slice(0, -CARD_SENTENCE_SUFFIX.length) : null;
  if (cardNote) await db.notes.update(cardNote, { sentence_clue_audio_url: url }).catch(() => 0);
  if (row.audio_url && row.audio_url !== url) void forgetCachedAudio(row.audio_url);
  await getAudioWithCache(url).catch(() => null);
}

/**
 * 🔁 New audio → pick a voice + speed (docs/AUDIO.md "Pick the voice and speed"): what a picker step came to. Offline
 * → nothing asked; 503 busy; 429 the hourly cap (the server's words); 404 the take is gone; 409 the sentence changed.
 */
export type SentencePickOutcome<T> =
  | { kind: 'ready'; value: T }
  | { kind: 'offline' }
  | { kind: 'busy' }
  | { kind: 'limited'; message: string }
  | { kind: 'gone' }
  | { kind: 'changed' }
  | { kind: 'failed' };

/** Run one picker request with the 30 s ceiling and the error mapping above. */
export async function sentencePickStep<T>(run: (signal: AbortSignal) => Promise<T>, opts: { timeoutMs?: number } = {}): Promise<SentencePickOutcome<T>> {
  if (!deviceOnline() || isEffectivelyOffline()) return { kind: 'offline' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? SENTENCE_NEW_AUDIO_TIMEOUT_MS);
  try {
    return { kind: 'ready', value: await run(ctrl.signal) };
  } catch (err) {
    const status = apiErrorStatus(err);
    if (status === 503) return { kind: 'busy' };
    if (status === 429) return { kind: 'limited', message: err instanceof Error ? err.message : '' };
    if (status === 404) return { kind: 'gone' };
    if (status === 409) return { kind: 'changed' };
    if (status === undefined && (ctrl.signal.aborted || !deviceOnline())) return { kind: 'offline' };
    return { kind: 'failed' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Generate a set for a note (requires network), store it locally, and start
 * caching its audio.
 */
export async function generateAndStoreSentenceSet(
  noteId: string,
  options?: GenerateSentenceSetOptions
): Promise<LocalNoteSentence[]> {
  const sentences = await generateNoteSentenceSet(noteId, options);
  const stored = await putLocalNoteSentences(noteId, sentences);
  cacheSentenceAudio(stored);
  return stored;
}

/**
 * Notes a generation has already been started for in this session, so a
 * repeated "Again" on the same card doesn't stack up duplicate work.
 */
const generationStarted = new Set<string>();

/**
 * Make sure a note has a sentence set, generating one now if it doesn't.
 *
 * Called when a card is failed: getting a word wrong is a strong signal you
 * want more exposure to it, and "Again" puts the card back about a minute
 * later — long enough for a set to be generated and stored, so it's waiting
 * when the card comes back.
 *
 * Fire-and-forget: never throws, never blocks the card transition.
 */
export async function ensureSentenceSetForNote(noteId: string): Promise<void> {
  if (!navigator.onLine || generationStarted.has(noteId)) return;

  try {
    const existing = await getLocalNoteSentences(noteId);
    if (existing.length > 0) return;

    generationStarted.add(noteId);
    await generateAndStoreSentenceSet(noteId, { count: 6 });
  } catch (err) {
    // Let a later "Again" on the same card try again — a failure here is
    // usually a dropped connection mid-session.
    generationStarted.delete(noteId);
    console.error('[sentence-sets] Background generation failed for', noteId, err);
  }
}

/**
 * Pull every sentence changed since the last run into IndexedDB.
 * Called as part of the background sync; safe to call when offline (throws,
 * caller swallows).
 */
export async function syncSentenceSets(): Promise<{ synced: number }> {
  const since = localStorage.getItem(SENTENCE_SYNC_KEY);
  // Page by page (the server's `limit` / `after` / `next`): a full download of a big collection in one answer
  // was too large for the server (Dec 2026). The FIRST page's server_time becomes the cursor, stored only
  // once the last page is in — an interrupted run starts again from the old cursor.
  let after: string | null = null;
  let cursor: string | null = null;
  let synced = 0;
  let complete = false;
  for (let page = 0; page < SENTENCE_SYNC_MAX_PAGES; page++) {
    const params = new URLSearchParams({ limit: String(SENTENCE_SYNC_PAGE_NOTES) });
    if (since) params.set('since', since);
    if (after) params.set('after', after);
    const response = await fetch(`${API_BASE}/api/sentences/changes?${params.toString()}`, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });
    if (!response.ok) {
      throw new Error(`Failed to sync sentence sets: ${response.status}`);
    }
    const data = (await response.json()) as {
      sentences: NoteSentence[];
      /** Every note these rows are for, a note left with none included. */
      note_ids?: string[] | null;
      /** Set while more notes follow: ask again with `after` = this. */
      next?: string | null;
      server_time: string;
    };
    cursor ??= data.server_time;

    const sentences = data.sentences || [];
    synced += sentences.length;
    // Group by note so each touched note's local rows are replaced wholesale — that also drops rows the
    // server no longer has (a shorter new set, a removed card sentence: `note_ids` lists that note too).
    const byNote = new Map<string, NoteSentence[]>();
    for (const noteId of data.note_ids ?? []) byNote.set(noteId, []);
    for (const sentence of sentences) {
      const list = byNote.get(sentence.note_id);
      if (list) list.push(sentence);
      else byNote.set(sentence.note_id, [sentence]);
    }
    const clearAll = !since && page === 0;
    if (byNote.size > 0 || clearAll) {
      await db.transaction('rw', db.noteSentences, async () => {
        // A full download is everything the account has: rows of any other note are stale.
        if (clearAll) await db.noteSentences.clear();
        for (const [noteId, rows] of byNote) {
          if (!clearAll) {
            const existing = await db.noteSentences.where('note_id').equals(noteId).primaryKeys();
            if (existing.length > 0) await db.noteSentences.bulkDelete(existing);
          }
          if (rows.length > 0) await db.noteSentences.bulkPut(rows.map(toLocal));
        }
      });
    }
    if (!data.next || data.next === after) {
      complete = true;
      break;
    }
    after = data.next;
  }

  // Drop sets whose note is gone (deleted decks/notes clean themselves up).
  await pruneOrphanedSentences();

  if (complete && cursor) localStorage.setItem(SENTENCE_SYNC_KEY, cursor);
  return { synced };
}

/** Remove cached sentences whose note no longer exists locally. */
async function pruneOrphanedSentences(): Promise<void> {
  const [sentenceNoteIds, noteIds] = await Promise.all([
    db.noteSentences.orderBy('note_id').uniqueKeys(),
    db.notes.toCollection().primaryKeys(),
  ]);
  const known = new Set(noteIds as string[]);
  const orphans = (sentenceNoteIds as string[]).filter((id) => !known.has(id));
  if (orphans.length === 0) return;
  const keys = await db.noteSentences.where('note_id').anyOf(orphans).primaryKeys();
  if (keys.length > 0) await db.noteSentences.bulkDelete(keys);
}

/**
 * Ask the server to pre-generate sets for notes that don't have one, starting
 * with the notes the learner is about to study.
 *
 * Generation happens in a worker queue, so this returns as soon as the work is
 * enqueued; the sets arrive on a later sync. Bounded per call server-side, and
 * throttled here, so a big collection fills in over days rather than at once.
 */
export async function topUpSentenceSets(): Promise<{ queued: number; remaining: number } | null> {
  if (!navigator.onLine) return null;

  const lastRun = Number(localStorage.getItem(PREFETCH_LAST_RUN_KEY) || 0);
  if (Date.now() - lastRun < PREFETCH_MIN_INTERVAL_MS) return null;

  const priority = await getUpcomingNoteIds();
  const result = await prefetchSentenceSets(priority);
  localStorage.setItem(PREFETCH_LAST_RUN_KEY, String(Date.now()));
  // The upcoming listening cards with fewer than five sentences get more added too.
  await topUpListeningSentences(await getUpcomingListeningNoteIds()).catch((err) =>
    console.error('[sentence-sets] Listening top-up failed:', err)
  );
  // …and the upcoming English → 汉字 cards with fewer than four English examples to choose from.
  await topUpProductionSentences(await getUpcomingNoteIdsOfType('meaning_to_hanzi')).catch((err) =>
    console.error('[sentence-sets] Production top-up failed:', err)
  );
  return result;
}

/**
 * "Or say a sentence" ahead of time (shared/study/productionSentence.ts `productionTopUpWant`): of these notes (the
 * upcoming English → 汉字 cards), the ones that would offer fewer than four English examples — counted from the
 * device's rows and his hidden ones, like the card — ask the sentence top-up for more (reason `production`; at most
 * every ten minutes per word here, one job per note a day on the server). Online only; the card asks again itself.
 */
export async function topUpProductionSentences(noteIds: string[]): Promise<number> {
  if (!navigator.onLine || isEffectivelyOffline() || noteIds.length === 0) return 0;
  const wants: Record<string, { reason: 'production'; count: number }> = {};
  for (const noteId of noteIds) {
    const note = await db.notes.get(noteId);
    if (!note || !productionSentenceApplies('meaning_to_hanzi', note.hanzi)) continue;
    const rows = await getNoteSentenceRows(noteId, note);
    const stats = await getSentenceStats(noteId);
    let alternatives: string[] = [];
    try { alternatives = note.alternatives ? (JSON.parse(note.alternatives) as string[]) : []; } catch { alternatives = []; }
    const want = productionTopUpWant({
      cardType: 'meaning_to_hanzi',
      word: note.hanzi,
      alternatives,
      rows: rows.map((r) => ({ key: r.id, hanzi: r.hanzi, translation: cachedSentenceTranslation(r), focus: r.focus ?? null, fromCard: isCardSentenceKey(r.id) })),
      hiddenKeys: rows.filter((r) => !!stats.get(sentenceHistoryKey(r.id))?.hidden).map((r) => r.id),
    });
    if (want) wants[noteId] = want;
  }
  return requestMoreSentencesBatch(wants);
}

/** Notes a listening top-up was asked for this session (the server keeps its own once-a-day rule). */
const topUpAsked = new Set<string>();

/** The note's sentence rows (its card sentence included), counted like the "Listen in context" list. */
export async function countListenSentences(noteId: string, note: NoteCardSentenceFields | null | undefined): Promise<number> {
  // Natural sentences only: a contrived row (sentenceFocus.ts) never makes "enough".
  return listenNaturalCount(listenContextRows(await getNoteSentenceRows(noteId, note)));
}

/**
 * Listening cards ("Listen in context", shared/study/listenContext.ts): of these notes, the
 * ones with fewer than five sentences on the device — or fewer than two SIMPLE ones (`listenTopUpPlan`) —
 * are sent to `POST /api/sentences/top-up`, which queues more (added after the set, never replacing it;
 * simple ones when simple ones are short — the server counts again, once a day per note). Fire-and-forget:
 * online only, once per note per session; the new rows come down with a later sentence sync.
 */
export async function topUpListeningSentences(noteIds: string[], opts: { want?: 'simple' } = {}): Promise<number> {
  if (!navigator.onLine || isEffectivelyOffline() || noteIds.length === 0) return 0;
  const ask: string[] = [];
  for (const noteId of noteIds) {
    if (topUpAsked.has(noteId)) continue;
    const note = await db.notes.get(noteId);
    if (!note) continue;
    const rows = listenContextRows(await getNoteSentenceRows(noteId, note));
    if (!listenTopUpPlan({ natural: listenNaturalCount(rows), simple: listenSimpleCount(rows, note.hanzi) })) continue;
    ask.push(noteId);
  }
  if (ask.length === 0) return 0;
  ask.forEach((id) => topUpAsked.add(id));
  try {
    const result = await topUpSentenceSetsApi(ask.slice(0, 50), opts);
    return result.queued;
  } catch (err) {
    ask.forEach((id) => topUpAsked.delete(id));
    throw err;
  }
}

/** Upcoming listening cards' notes (due within a day, then new ones), soonest first. */
function getUpcomingListeningNoteIds(limit = 30): Promise<string[]> {
  return getUpcomingNoteIdsOfType('audio_to_hanzi', limit);
}

/** Upcoming cards of one type (due within a day), their notes soonest first. */
async function getUpcomingNoteIdsOfType(cardType: string, limit = 30): Promise<string[]> {
  const now = Date.now();
  const due = await db.cards
    .where('due_timestamp')
    .belowOrEqual(now + 24 * 60 * 60 * 1000)
    .filter((c) => c.card_type === cardType)
    .limit(limit)
    .toArray();
  const ordered = due.sort((a, b) => (a.due_timestamp ?? Infinity) - (b.due_timestamp ?? Infinity));
  const ids: string[] = [];
  for (const card of ordered) {
    if (!ids.includes(card.note_id)) ids.push(card.note_id);
  }
  return ids.slice(0, limit);
}

/**
 * Notes whose cards come up soonest — the ones worth generating first.
 * Learning and due cards first, then the nearest future reviews.
 */
async function getUpcomingNoteIds(limit = 120): Promise<string[]> {
  const now = Date.now();
  const cards = await db.cards
    .where('due_timestamp')
    .belowOrEqual(now + 24 * 60 * 60 * 1000)
    .limit(limit * 3)
    .toArray();

  const newCards = cards.length < limit
    ? await db.cards.where('queue').equals(0).limit(limit * 2).toArray()
    : [];

  const ordered = [...cards, ...newCards].sort(
    (a, b) => (a.due_timestamp ?? Infinity) - (b.due_timestamp ?? Infinity)
  );

  const noteIds: string[] = [];
  const seen = new Set<string>();
  for (const card of ordered) {
    if (seen.has(card.note_id)) continue;
    seen.add(card.note_id);
    noteIds.push(card.note_id);
    if (noteIds.length >= limit) break;
  }
  return noteIds;
}

/**
 * Fetch (or generate) the brief breakdown of one sentence and cache it on the
 * local row, so a second tap is instant and works offline.
 */
export async function getSentenceExplanation(
  sentenceId: string,
  hanzi?: string,
): Promise<SentenceBriefExplanation> {
  const local = await db.noteSentences.get(sentenceId);
  if (local?.explanation) {
    try {
      return JSON.parse(local.explanation) as SentenceBriefExplanation;
    } catch {
      // Corrupt cache — fall through and refetch
    }
  }
  // The same text explained before by its text (the card's own sentence before it was a row, the Coach's Explain):
  // that breakdown, offline too.
  const byText = hanzi ? await getCachedTextExplanation(hanzi, { stale: false }) : null;
  if (byText) {
    if (local) await db.noteSentences.update(sentenceId, { explanation: JSON.stringify(byText) });
    return byText;
  }

  let explanation: SentenceBriefExplanation;
  try {
    explanation = await explainNoteSentence(sentenceId);
  } catch (err) {
    // No connection: a breakdown kept before the pinyin check is better than none.
    const stale = hanzi ? await getCachedTextExplanation(hanzi, { stale: true }) : null;
    if (stale) return stale;
    throw err;
  }
  await db.noteSentences.update(sentenceId, {
    explanation: JSON.stringify(explanation),
  });
  return explanation;
}

/**
 * Same breakdown for a sentence with no row of its own (a chat message, the Coach's Explain). Cached
 * locally by its text, so it is instant and offline after the first look. The card's own sentence is a
 * row (`getSentenceExplanation`).
 */
export async function getTextExplanation(sentence: {
  hanzi: string;
  pinyin?: string | null;
  translation?: string | null;
}): Promise<SentenceBriefExplanation> {
  const cached = await getCachedTextExplanation(sentence.hanzi, { stale: false });
  if (cached) return cached;

  let explanation: SentenceBriefExplanation;
  try {
    explanation = await explainSentenceText(sentence);
  } catch (err) {
    // No connection: a breakdown kept before the pinyin check is better than none.
    const stale = await getCachedTextExplanation(sentence.hanzi, { stale: true });
    if (stale) return stale;
    throw err;
  }
  await cacheTextExplanation(sentence.hanzi, explanation);
  return explanation;
}

/**
 * Version of the breakdowns kept by text. 2 = the worker checks every breakdown's pinyin (Nov 2026: 扔掉 came back
 * "zhuāngdiào"); older ones are used only while offline and refetched otherwise. Lab: CardTools `explainTextKey` (v2).
 */
export const TEXT_EXPLANATION_VERSION = 2;

/**
 * The breakdown this device holds for a sentence's text, or null (corrupt cache = none). `stale`: also one kept
 * before TEXT_EXPLANATION_VERSION — by default only while offline (online, it is refetched and replaced).
 */
export async function getCachedTextExplanation(
  hanzi: string,
  opts: { stale?: boolean } = {},
): Promise<SentenceBriefExplanation | null> {
  try {
    const cached = await db.sentenceTextExplanations.get(hanzi);
    if (!cached) return null;
    const stale = opts.stale ?? isEffectivelyOffline();
    if ((cached.v ?? 1) < TEXT_EXPLANATION_VERSION && !stale) return null;
    return JSON.parse(cached.explanation) as SentenceBriefExplanation;
  } catch {
    return null;
  }
}

/** Keep a breakdown by its sentence text (the Coach's Explain, chat messages). */
export async function cacheTextExplanation(hanzi: string, explanation: SentenceBriefExplanation): Promise<void> {
  try {
    await db.sentenceTextExplanations.put({
      key: hanzi,
      explanation: JSON.stringify(explanation),
      cached_at: Date.now(),
      v: TEXT_EXPLANATION_VERSION,
    });
  } catch (err) {
    console.warn('[sentence-sets] Could not cache the breakdown:', err);
  }
}

/**
 * The English of a row this device already holds: the row's own, else its cached breakdown's one-line
 * translation. Null when neither — offline that means "needs a connection".
 */
export function cachedSentenceTranslation(row: { translation?: string | null; explanation?: string | null }): string | null {
  const own = row.translation?.trim();
  if (own) return own;
  if (!row.explanation) return null;
  try {
    return (JSON.parse(row.explanation) as SentenceBriefExplanation).translation?.trim() || null;
  } catch {
    return null;
  }
}

/**
 * The English line of a row that has none (many card sentences were written without one):
 * `POST /api/sentences/:id/translate` (the breakdown's one-line translation, kept on the row server-side).
 * Cached on the local row, so it is instant and offline after the first time. One request per row at a time.
 */
export function getSentenceTranslation(row: { id: string; translation?: string | null; explanation?: string | null }): Promise<string> {
  const have = cachedSentenceTranslation(row);
  if (have) return Promise.resolve(have);
  const pending = translationsInFlight.get(row.id);
  if (pending) return pending;
  const request = fetchSentenceTranslation(row.id).finally(() => translationsInFlight.delete(row.id));
  translationsInFlight.set(row.id, request);
  return request;
}

const translationsInFlight = new Map<string, Promise<string>>();

async function fetchSentenceTranslation(sentenceId: string): Promise<string> {
  const local = await db.noteSentences.get(sentenceId).catch(() => undefined);
  const cached = local ? cachedSentenceTranslation(local) : null;
  if (cached) return cached;
  // Only the line is kept (here and on the server): opening the row later must not unfold a breakdown
  // nobody asked for.
  const translation = (await translateNoteSentence(sentenceId))?.trim();
  if (!translation) throw new Error('No translation came back');
  await db.noteSentences.update(sentenceId, { translation }).catch(() => 0);
  return translation;
}

/**
 * What this device actually holds, for the coverage overview: sets are only
 * usable offline once they've synced down, so "the server has 800 sets" and
 * "this phone has 800 sets" are different questions.
 */
export async function getLocalSentenceSetStats(): Promise<{
  sentences: number;
  notes: number;
  last_sync: string | null;
}> {
  const [sentences, noteIds] = await Promise.all([
    db.noteSentences.count(),
    db.noteSentences.orderBy('note_id').uniqueKeys(),
  ]);
  return {
    sentences,
    notes: noteIds.length,
    last_sync: localStorage.getItem(SENTENCE_SYNC_KEY),
  };
}

/** Forget the sync cursor so the next sync re-downloads every sentence. */
export function resetSentenceSetSyncCursor(): void {
  localStorage.removeItem(SENTENCE_SYNC_KEY);
}
