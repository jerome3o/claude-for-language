/**
 * 🎧 Real voices (experimental, docs/REAL_VOICES.md): search the index of the learner's real audio,
 * fetch clips, and keep both on the device (own IndexedDB `real-voices`) so a word heard once plays
 * again at once — offline too. One player for every real clip; it stops whatever else plays
 * (the playback bus) and never plays while the microphone is open.
 */
import Dexie, { type Table } from 'dexie';
import { API_BASE, getAuthHeaders } from '../api/client';
import { createAudioPlayer, createMediaTrack, isMicOpen, onStopAllPlayback, type AudioPlayer, type MediaTrack } from '../utils/audioPlayback';
import { getMediaToken } from '../api/mediaToken';
import {
  hearAroundRange,
  hearAroundRun,
  hearAroundWindow,
  isAudioPlayable,
  isOwnVoice,
  listenRealRows,
  normalizeRealVoiceQuery,
  questionClipWindow,
  type ClipWindow,
  type RealVoiceMatch,
  type RealVoiceSearchResult,
  type RealVoiceSegment,
  type RealVoiceKind,
  type RealVoicePlayable,
} from '@shared/real-voices';

interface CachedResult {
  q: string;
  at: number;
  result: RealVoiceSearchResult;
}

interface CachedClip {
  key: string;
  at: number;
  blob: Blob;
  from_ms: number;
  /** "⟲ Hear around it" clips: how many segments the run holds. */
  segments?: number;
}

class RealVoicesDB extends Dexie {
  results!: Table<CachedResult, string>;
  clips!: Table<CachedClip, string>;
  constructor() {
    super('real-voices');
    this.version(1).stores({ results: 'q, at', clips: 'key, at' });
  }
}

let dbInstance: RealVoicesDB | null = null;
function rvdb(): RealVoicesDB {
  if (!dbInstance) dbInstance = new RealVoicesDB();
  return dbInstance;
}

/** A search answered from the device is used at once; refreshed in the background after this. */
export const RESULT_FRESH_MS = 6 * 3600_000;
/** An EMPTY answer is asked again soon: the index fills in after a source is transcribed / backfilled. */
export const EMPTY_RESULT_FRESH_MS = 10 * 60_000;

/** Bumped when results kept on the device must not be trusted any more (v2: empties from before the lesson backfill; v3: own_voice on every match). */
const SEARCH_KEY_VERSION = 'v3';

/** How long a kept answer counts as fresh: long for one with matches, short for an empty one. */
export function resultFreshMs(result: { matches: unknown[] }): number {
  return result.matches.length > 0 ? RESULT_FRESH_MS : EMPTY_RESULT_FRESH_MS;
}
const MAX_CLIPS = 400;

export class OfflineError extends Error {
  constructor() {
    super('Needs a connection');
  }
}

const online = () => typeof navigator === 'undefined' || navigator.onLine;

// ---------------- the setting ----------------

const SETTING_KEY = 'realVoices';
export const REAL_VOICES_CHANGED = 'real-voices-changed';

export function readRealVoicesEnabled(): boolean {
  try {
    return localStorage.getItem(SETTING_KEY) === '1';
  } catch {
    return false;
  }
}

/** Store what /api/auth/me says applies (a boolean, or the user object carrying `real_voices`). */
export function writeRealVoicesEnabled(src: boolean | { real_voices?: unknown } | null | undefined): void {
  const v = typeof src === 'boolean' ? src : src && typeof src === 'object' && typeof src.real_voices === 'boolean' ? src.real_voices : null;
  if (v === null) return;
  let changed = false;
  try {
    changed = readRealVoicesEnabled() !== v;
    localStorage.setItem(SETTING_KEY, v ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
  if (changed && typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(REAL_VOICES_CHANGED, { detail: v }));
    } catch {
      /* no window events */
    }
  }
}

export async function saveRealVoicesEnabled(on: boolean): Promise<void> {
  writeRealVoicesEnabled(on);
  const res = await fetch(`${API_BASE}/api/profile/real-voices`, {
    method: 'PUT',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ real_voices: on }),
  });
  if (!res.ok) throw new Error(`Couldn't save it to your account (${res.status})`);
  writeRealVoicesEnabled((await res.json()) as { real_voices?: unknown });
}

// ---------------- search ----------------

/** The device's key of a search: the query, + the card asking (its lesson is heard first). */
function searchKey(q: string, noteId?: string | null): string {
  return `${SEARCH_KEY_VERSION}:` + (noteId ? `${q}#${noteId}` : q);
}

/** The device's copy of a search (any age), null when never searched here. */
export async function cachedSearch(query: string, noteId?: string | null): Promise<{ result: RealVoiceSearchResult; fresh: boolean } | null> {
  const q = normalizeRealVoiceQuery(query);
  if (!q) return null;
  const row = await rvdb().results.get(searchKey(q, noteId)).catch(() => undefined);
  return row ? { result: row.result, fresh: Date.now() - row.at < resultFreshMs(row.result) } : null;
}

/**
 * Search the server and keep the answer. With the card asking (`noteId`), the lesson it was made in
 * comes first (docs/REAL_VOICES.md "Lessons"). Throws OfflineError offline.
 */
export async function searchRealVoices(query: string, limit = 12, noteId?: string | null): Promise<RealVoiceSearchResult> {
  const q = normalizeRealVoiceQuery(query);
  if (!q) return { q, matches: [], total: 0, sources: 0 };
  if (!online()) throw new OfflineError();
  const note = noteId ? `&note_id=${encodeURIComponent(noteId)}` : '';
  const res = await fetch(`${API_BASE}/api/real-voices?q=${encodeURIComponent(q)}&limit=${limit}${note}`, { headers: getAuthHeaders() });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const result = (await res.json()) as RealVoiceSearchResult;
  await rvdb().results.put({ q: searchKey(q, noteId), at: Date.now(), result }).catch(() => undefined);
  return result;
}

export interface SourceInfo {
  src: string;
  kind: RealVoiceKind;
  source_id: string;
  title: string;
  label: string | null;
  playable: RealVoicePlayable;
  media_path?: string | null;
  segment_count: number;
  duration_ms: number | null;
}

/** A source's segments [fromI, toI] (context), or the 40 around `at` ms. */
export async function getSegments(src: string, range: { from_i: number; to_i: number } | { at: number }): Promise<{ source: SourceInfo; segments: RealVoiceSegment[] }> {
  if (!online()) throw new OfflineError();
  const qs = 'at' in range ? `at=${Math.round(range.at)}` : `from_i=${range.from_i}&to_i=${range.to_i}`;
  const res = await fetch(`${API_BASE}/api/real-voices/segments?src=${encodeURIComponent(src)}&${qs}`, { headers: getAuthHeaders() });
  if (!res.ok) throw new Error(res.status === 404 ? 'This audio is no longer on your list' : `Couldn't load it (${res.status})`);
  return res.json();
}

// ---------------- clips ----------------

export function clipKey(src: string, w: ClipWindow): string {
  return `${src}:${Math.round(w.from)}:${Math.round(w.to)}`;
}

export async function hasCachedClip(src: string, w: ClipWindow): Promise<boolean> {
  return !!(await rvdb().clips.get(clipKey(src, w)).catch(() => undefined));
}

/** A clip's bytes: the device's copy, else the server (kept, the oldest dropped past MAX_CLIPS). */
export async function getClip(src: string, w: ClipWindow): Promise<{ blob: Blob; cached: boolean }> {
  const key = clipKey(src, w);
  const hit = await rvdb().clips.get(key).catch(() => undefined);
  if (hit) return { blob: hit.blob, cached: true };
  return { blob: await fetchClip(src, w, key), cached: false };
}

/** The server's clip, kept on the device under `key`. */
async function fetchClip(src: string, w: ClipWindow, key: string, extra: Partial<CachedClip> = {}): Promise<Blob> {
  if (!online()) throw new OfflineError();
  const res = await fetch(`${API_BASE}/api/real-voices/clip?src=${encodeURIComponent(src)}&from=${Math.round(w.from)}&to=${Math.round(w.to)}`, { headers: getAuthHeaders() });
  if (!res.ok) throw new Error(res.status === 404 ? 'This audio is no longer on your list' : `The clip didn't load (${res.status})`);
  const blob = await res.blob();
  const fromMs = Number(res.headers.get('X-Clip-From-Ms')) || w.from;
  void (async () => {
    const t = rvdb().clips;
    await t.put({ key, at: Date.now(), blob, from_ms: fromMs, ...extra });
    const n = await t.count();
    if (n > MAX_CLIPS) {
      const old = await t.orderBy('at').limit(n - MAX_CLIPS).primaryKeys();
      await t.bulkDelete(old);
    }
  })().catch(() => undefined);
  return blob;
}

let player: AudioPlayer | null = null;
function realPlayer(): AudioPlayer {
  if (!player) player = createAudioPlayer();
  return player;
}

/**
 * Play a real clip (stops anything else playing; refused while the microphone is open). Resolves
 * when it starts; `onEnded` when it finishes or is stopped.
 */
export async function playRealClip(
  src: string,
  w: ClipWindow,
  handlers: { onEnded?: () => void; onError?: (message: string) => void } = {},
  seek?: { media_path?: string | null; playable?: string } | null,
): Promise<{ cached: boolean }> {
  if (isMicOpen()) throw new Error('The microphone is on');
  if (seek?.playable === 'seek' && seek.media_path) {
    playSeek(seek.media_path, w, handlers);
    return { cached: false };
  }
  const p = realPlayer();
  const id = p.claim();
  const { blob, cached } = await getClip(src, w);
  if (!p.isCurrent(id)) return { cached };
  p.play(blob, {
    label: 'real_voices',
    onEnded: handlers.onEnded,
    onInterrupted: handlers.onEnded,
    onError: () => handlers.onError?.("The clip couldn't play"),
  });
  return { cached };
}

/**
 * "⟲ Hear around it" (a listening card's question side): the line with the segment before and after as ONE clip,
 * audio only (`hearAroundRun` — on a question side never a neighbour with English or his own voice). The run's
 * segments come from the server; the clip is kept on the device under the line, so it plays again offline. A run
 * never fetched needs a connection (OfflineError); a `seek` source streams (online only).
 */
export async function playAroundClip(
  m: RealVoiceMatch,
  question: boolean,
  handlers: { onEnded?: () => void; onError?: (message: string) => void } = {},
): Promise<{ cached: boolean; segments: number }> {
  if (isMicOpen()) throw new Error('The microphone is on');
  const key = `around:${question ? 'q' : 'a'}:${m.src}:${m.segment.i}`;
  const p = realPlayer();
  if (m.playable !== 'seek') {
    const id = p.claim();
    const hit = await rvdb().clips.get(key).catch(() => undefined);
    if (hit) {
      if (p.isCurrent(id)) playBlob(p, hit.blob, handlers);
      return { cached: true, segments: hit.segments ?? 1 };
    }
    const run = hearAroundRun(m, (await getSegments(m.src, hearAroundRange(m))).segments, question);
    const w = hearAroundWindow(run)!;
    const blob = await fetchClip(m.src, w, key, { segments: run.length });
    if (p.isCurrent(id)) playBlob(p, blob, handlers);
    return { cached: false, segments: run.length };
  }
  if (!m.media_path) throw new Error('This audio can’t play here');
  const run = hearAroundRun(m, (await getSegments(m.src, hearAroundRange(m))).segments, question);
  playSeek(m.media_path, hearAroundWindow(run)!, handlers);
  return { cached: false, segments: run.length };
}

function playBlob(p: AudioPlayer, blob: Blob, handlers: { onEnded?: () => void; onError?: (message: string) => void }): void {
  p.play(blob, {
    label: 'real_voices',
    onEnded: handlers.onEnded,
    onInterrupted: handlers.onEnded,
    onError: () => handlers.onError?.("The clip couldn't play"),
  });
}

let seekTrack: MediaTrack | null = null;
let seekEnd: (() => void) | null = null;

/** A `seek` source (a file that can't be cut — an .m4a upload): the file streamed, played from `from` to `to`. */
export function seekMediaUrl(mediaPath: string): string {
  const token = getMediaToken();
  return `${API_BASE}${mediaPath}${token ? `${mediaPath.includes('?') ? '&' : '?'}mt=${encodeURIComponent(token)}` : ''}`;
}

function playSeek(mediaPath: string, w: ClipWindow, handlers: { onEnded?: () => void; onError?: (message: string) => void }): void {
  if (!online()) throw new OfflineError();
  if (!seekTrack) {
    seekTrack = createMediaTrack();
    onStopAllPlayback(() => {
      seekTrack?.pause();
      const end = seekEnd;
      seekEnd = null;
      end?.();
    });
  }
  const t = seekTrack;
  let started = false;
  seekEnd = handlers.onEnded ?? null;
  const finish = () => {
    t.pause();
    const end = seekEnd;
    seekEnd = null;
    end?.();
  };
  t.load(seekMediaUrl(mediaPath), {
    label: 'real_voices',
    onLoaded: () => {
      if (started) return;
      started = true;
      t.seek(w.from);
      void t.play();
    },
    onTime: (pos) => {
      if (started && pos >= w.to) finish();
    },
    onEnded: finish,
    onError: () => handlers.onError?.("The audio couldn't play"),
  });
}

export function stopRealClip(): void {
  player?.stop();
  seekTrack?.pause();
  seekEnd = null;
}

/** Tests: forget the device copies. */
export async function clearRealVoicesCache(): Promise<void> {
  await rvdb().results.clear().catch(() => undefined);
  await rvdb().clips.clear().catch(() => undefined);
}

// ---------------- a listening card's question side ----------------

/**
 * The real rows of a listening card's question side from a search result (`listenRealRows`): online, every
 * audio clip can play (fetched on the tap); offline, only clips already on the device (a `seek` source
 * streams, so never offline). Also says which of them are on the device.
 */
export async function listenRealRowsFor(
  matches: readonly RealVoiceMatch[],
  isOnline: boolean,
): Promise<{ rows: RealVoiceMatch[]; cached: boolean[] }> {
  const candidates = matches.filter((m) => isAudioPlayable(m.playable) && !isOwnVoice(m));
  const onDevice = new Map<string, boolean>();
  await Promise.all(
    candidates.map(async (m) => {
      onDevice.set(m.id, m.playable === 'clip' && (await hasCachedClip(m.src, questionClipWindow(m)).catch(() => false)));
    }),
  );
  const rows = listenRealRows(matches, { available: (m) => isOnline || !!onDevice.get(m.id) });
  return { rows, cached: rows.map((m) => !!onDevice.get(m.id)) };
}

/** Keep a listening card's question clips on the device (the prefetch). Returns how many were fetched. */
export async function prefetchQuestionClips(matches: readonly RealVoiceMatch[]): Promise<number> {
  let fetched = 0;
  for (const m of listenRealRows(matches)) {
    if (m.playable !== 'clip') continue;
    const w = questionClipWindow(m);
    if (await hasCachedClip(m.src, w).catch(() => true)) continue;
    try {
      await getClip(m.src, w);
      fetched++;
    } catch {
      // offline / gone: next time
    }
  }
  return fetched;
}
