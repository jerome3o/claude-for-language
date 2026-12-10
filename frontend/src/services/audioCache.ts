import { db } from '../db/database';
import { getAudioUrl, mediaFetchInit } from '../api/client';
import { DEVICE_SPEECH_RATE } from '@shared/tts';
import { isMicOpen, onStopAllPlayback, whenAudioIdle } from '../utils/audioPlayback';

// Size budget for the audio cache. Audio clips are small (~30-60KB), so this
// comfortably fits every clip the user owns (Jerome is fine with ~1GB).
// Eviction is least-recently-used and only kicks in if the budget is hit.
export const MAX_CACHE_BYTES = 1024 * 1024 * 1024; // 1GB

/**
 * Cache audio blob in IndexedDB.
 * A lightweight metadata row (size, timestamps) is kept in cachedAudioMeta so
 * stats and eviction never need to load the blobs.
 */
export async function cacheAudio(audioUrl: string, blob: Blob): Promise<void> {
  const now = Date.now();
  await db.cachedAudio.put({
    key: audioUrl,
    blob,
    cached_at: now,
  });
  await db.cachedAudioMeta.put({
    key: audioUrl,
    size: blob.size,
    cached_at: now,
    last_used_at: now,
  });

  await evictIfOverBudget();
}

/**
 * Get cached audio blob from IndexedDB.
 * Cached audio never expires; playback refreshes its LRU timestamp.
 */
export async function getCachedAudio(audioUrl: string): Promise<Blob | null> {
  const cached = await db.cachedAudio.get(audioUrl);
  if (!cached) {
    return null;
  }

  // Refresh last-used for LRU eviction (fire and forget)
  db.cachedAudioMeta.update(audioUrl, { last_used_at: Date.now() }).catch(() => {});

  return cached.blob;
}

/** Drop one clip from the cache (a clip replaced by 🔁 New audio: its old key is gone on the server too). */
export async function forgetCachedAudio(audioUrl: string): Promise<void> {
  await db.cachedAudio.delete(audioUrl).catch(() => {});
  await db.cachedAudioMeta.delete(audioUrl).catch(() => {});
}

/**
 * Check if audio is cached (metadata only — never loads the blob)
 */
export async function isAudioCached(audioUrl: string): Promise<boolean> {
  const meta = await db.cachedAudioMeta.get(audioUrl);
  if (meta) {
    return true;
  }
  // Entries cached before the meta table existed: fall back to the blob
  // table and backfill the missing meta row.
  const cached = await db.cachedAudio.get(audioUrl);
  if (!cached) {
    return false;
  }
  await db.cachedAudioMeta.put({
    key: audioUrl,
    size: cached.blob?.size ?? 0,
    cached_at: cached.cached_at,
    last_used_at: Date.now(),
  });
  return true;
}

/**
 * Set of all cached audio keys (cheap — primary keys only, no blobs).
 * Used to diff the server's audio manifest against what's already local.
 */
export async function getCachedAudioKeys(): Promise<Set<string>> {
  const keys = await db.cachedAudio.toCollection().primaryKeys();
  return new Set(keys);
}

/**
 * Fetch audio and cache it
 * Returns cached version if available, otherwise fetches from network
 */
export async function getAudioWithCache(audioUrl: string): Promise<Blob | null> {
  // Check cache first
  const cached = await getCachedAudio(audioUrl);
  if (cached) {
    return cached;
  }

  // If offline and not cached, return null
  if (!navigator.onLine) {
    return null;
  }

  // Fetch from network
  try {
    // By R2 key (the cache key); a private key carries its credential (api/mediaToken.ts).
    const response = await fetch(getAudioUrl(audioUrl), mediaFetchInit(audioUrl));
    if (!response.ok) {
      return null;
    }

    const blob = await response.blob();

    // Cache for future use
    await cacheAudio(audioUrl, blob);

    return blob;
  } catch (error) {
    console.error('Failed to fetch audio:', error);
    return null;
  }
}

/**
 * Pre-cache audio for a list of URLs
 * Useful for caching audio for due cards during sync
 */
export async function preCacheAudio(audioUrls: string[]): Promise<void> {
  if (!navigator.onLine) {
    return;
  }

  const cachedKeys = await getCachedAudioKeys();
  const uncachedUrls = audioUrls.filter((url) => url && !cachedKeys.has(url));

  // Fetch and cache uncached URLs (in parallel, but limited).
  // This runs on card reveal (a note's sentence set is cached as soon as it is
  // fetched), which is exactly when the answer audio starts playing. Five
  // parallel downloads plus five IndexedDB writes made that first clip choppy,
  // so each batch waits for playback to finish first.
  const BATCH_SIZE = 5;
  for (let i = 0; i < uncachedUrls.length; i += BATCH_SIZE) {
    await whenAudioIdle();
    const batch = uncachedUrls.slice(i, i + BATCH_SIZE);
    await Promise.all(batch.map(url => getAudioWithCache(url)));
  }
}

/**
 * Evict least-recently-used entries if the cache exceeds its size budget.
 * Works entirely off the metadata table (no blobs loaded).
 */
export async function evictIfOverBudget(budgetBytes: number = MAX_CACHE_BYTES): Promise<number> {
  const metas = await db.cachedAudioMeta.toArray();
  let totalSize = metas.reduce((sum, m) => sum + (m.size || 0), 0);

  if (totalSize <= budgetBytes) {
    return 0;
  }

  // Oldest last_used_at first
  metas.sort((a, b) => a.last_used_at - b.last_used_at);

  const toDelete: string[] = [];
  for (const meta of metas) {
    if (totalSize <= budgetBytes) break;
    toDelete.push(meta.key);
    totalSize -= meta.size || 0;
  }

  if (toDelete.length > 0) {
    await db.cachedAudio.bulkDelete(toDelete);
    await db.cachedAudioMeta.bulkDelete(toDelete);
  }
  return toDelete.length;
}

/**
 * Clear all cached audio
 */
export async function clearAudioCache(): Promise<void> {
  await db.cachedAudio.clear();
  await db.cachedAudioMeta.clear();
}

/**
 * Get cache statistics (metadata only — never loads blobs)
 */
export async function getAudioCacheStats(): Promise<{
  count: number;
  totalSize: number;
  oldestEntry: Date | null;
}> {
  const metas = await db.cachedAudioMeta.toArray();

  let totalSize = 0;
  let oldest: number | null = null;

  for (const meta of metas) {
    totalSize += meta.size || 0;
    if (oldest === null || meta.cached_at < oldest) {
      oldest = meta.cached_at;
    }
  }

  return {
    count: metas.length,
    totalSize,
    oldestEntry: oldest ? new Date(oldest) : null,
  };
}

/**
 * Pick the best Chinese voice for speech synthesis.
 * Prefers voices synthesized on-device (localService) so playback works
 * offline — network-backed voices stall on spotty connections.
 */
export function pickChineseVoice(gender?: 'male' | 'female' | null): SpeechSynthesisVoice | undefined {
  if (!('speechSynthesis' in window)) return undefined;
  const voices = window.speechSynthesis.getVoices();
  return pickChineseVoiceFrom(voices, gender);
}

/** Device voices carry their gender only in the name ("…-female", "Xiaoxiao Female", "Kangkang"…). */
const MALE_NAME = /\bmale\b|男|kangkang|yunxi|yunyang|yunjian|-m\d|#male/i;
const FEMALE_NAME = /female|女|huihui|yaoyao|xiaoxiao|xiaoyi|tingting|meijia|-f\d|#female/i;

/**
 * Pure part of pickChineseVoice: a Mandarin voice (zh-CN first, then any zh),
 * on-device first, of the asked gender when one is recognisable by name. Never
 * a non-Chinese default.
 */
export function pickChineseVoiceFrom<V extends { lang: string; name: string; localService?: boolean }>(
  voices: readonly V[],
  gender?: 'male' | 'female' | null,
): V | undefined {
  const chinese = voices.filter(v =>
    v.lang.startsWith('zh') ||
    v.lang.toLowerCase().includes('chinese') ||
    v.name.toLowerCase().includes('chinese')
  );
  const mainland = chinese.filter(v => /^zh[-_]CN/i.test(v.lang) || /mandarin|普通话/i.test(v.name));
  const pool = mainland.length ? mainland : chinese;
  const matches = (v: V) => gender === 'male' ? MALE_NAME.test(v.name) && !FEMALE_NAME.test(v.name)
    : gender === 'female' ? FEMALE_NAME.test(v.name) : true;
  const gendered = gender ? pool.filter(matches) : pool;
  const from = gendered.length ? gendered : pool;
  return from.find(v => v.localService) || from[0];
}

export interface SpeakFallbackOptions {
  /** The speaker's voice gender, when known (a chat message's sender): a device voice of that gender when one is recognisable. */
  gender?: 'male' | 'female' | null;
  /** BCP-47 language (default zh-CN). */
  lang?: string;
  /** Called when the device starts speaking. */
  onStart?: () => void;
}

/**
 * THE device-voice fallback (speech synthesis) every surface uses when no clip can be played — offline and never
 * downloaded, TTS unavailable: cancels whatever the device was saying, then speaks `text` in a Chinese voice
 * (`pickChineseVoice`: zh-CN first, on-device first, of `gender` when recognisable) at `DEVICE_SPEECH_RATE`. Resolves
 * when it has finished; rejects when the device can't speak (no speechSynthesis — the Android app's WebView) or the
 * utterance fails.
 */
export function speakFallback(text: string, options: SpeakFallbackOptions = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      reject(new Error('Speech synthesis not supported'));
      return;
    }
    // The microphone is open (utils/audioPlayback.ts holdMic): the device voice must not speak into the take.
    if (isMicOpen()) {
      reject(new Error('mic-open'));
      return;
    }
    const synth = window.speechSynthesis;
    try {
      synth.cancel();
    } catch {
      // Nothing to cancel
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = options.lang ?? 'zh-CN';
    utterance.rate = DEVICE_SPEECH_RATE;
    const voice = pickChineseVoice(options.gender);
    if (voice) utterance.voice = voice;
    utterance.onstart = () => options.onStart?.();
    utterance.onend = () => resolve();
    utterance.onerror = (event) => reject(new Error(event.error || 'speech-error'));
    synth.speak(utterance);
  });
}

/** Stop the device voice (a no-op where there is none). */
export function cancelSpeakFallback(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Nothing to cancel
  }
}

// Moving on / the microphone opening stops the device voice too (the playback bus).
onStopAllPlayback(() => cancelSpeakFallback());

/** `speakFallback` with the speaker's gender — the name older callers use. */
export function speakWithBrowserTTS(text: string, gender?: 'male' | 'female' | null): Promise<void> {
  return speakFallback(text, { gender });
}
