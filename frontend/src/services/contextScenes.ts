/**
 * 💬 Context mode on the device (shared/context-scene; docs/STUDY_SESSION.md "Context mode"): the conversations written
 * for this account's listening cards (Dexie `contextScenes`, pulled in every sync, their pictures and clips downloaded
 * ahead, so the mode works on the train), the per-device switch, and asking for one when a card has none.
 */
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { sceneFits, sceneLessonSpec, type ContextScene } from '@shared/context-scene';
import { lessonAudioClips } from '@shared/lesson';
import { API_BASE, authEvents, getAuthHeaders } from '../api/client';
import { db } from '../db/database';
import { getAudioWithCache, isAudioCached } from './audioCache';
import { audioForConversation } from './conversationAudio';
import { createClipPrefetcher } from './lessonAudio';
import { isEffectivelyOffline } from './offlineMode';
import { getLessonClip, isLessonClipCached } from './ttsCache';

const MODE_KEY = 'context-mode-v1';
const STATE_KEY = 'context-scenes-v1';
const CHANGED = 'context-mode-change';
/** A card that asked for its conversation looks for it after this long, then once more. */
const CHECK_AFTER_MS = [40_000, 120_000];

interface SceneState {
  version: string | null;
  /** The server is writing scenes for this account. */
  active: boolean;
}

function readState(): SceneState {
  try {
    const s = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null') as Partial<SceneState> | null;
    return { version: typeof s?.version === 'string' ? s.version : null, active: s?.active === true };
  } catch {
    return { version: null, active: false };
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
  try {
    window.dispatchEvent(new Event(CHANGED));
  } catch {
    /* no window */
  }
}

function useStored<T>(read: () => T): T {
  const [value, setValue] = useState(read);
  useEffect(() => {
    const update = () => setValue(read());
    window.addEventListener(CHANGED, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(CHANGED, update);
      window.removeEventListener('storage', update);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return value;
}

// ---------------------------------------------------------------- the switch

export function readContextMode(): boolean {
  try {
    return localStorage.getItem(MODE_KEY) === 'on';
  } catch {
    return false;
  }
}

export function writeContextMode(on: boolean): void {
  store(MODE_KEY, on ? 'on' : 'off');
}

export const useContextMode = (): boolean => useStored(readContextMode);

/** The server is writing conversations for this account (a card without one is getting it). */
export const useContextScenesActive = (): boolean => useStored(() => readState().active);

/** Someone else signs in: what the last account had is not theirs (the conversations themselves go with the database). */
export function forgetContextScenes(): void {
  store(STATE_KEY, '{}');
}

/** Only an account that has (or is getting) conversations sees the switch. */
export function useContextModeAvailable(): boolean {
  const active = useContextScenesActive();
  const count = useLiveQuery(() => db.contextScenes.count(), [], 0);
  return active || count > 0;
}

// ---------------------------------------------------------------- the conversations

async function call<T>(path: string, body?: unknown): Promise<T | null> {
  try {
    const res = await fetch(`${API_BASE}/api/me/context-scenes${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (res.status === 401) authEvents.onUnauthorized();
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

const online = () => navigator.onLine !== false && !isEffectivelyOffline();

/** What's new on the server, then (in the background) the pictures and clips still missing here. Never throws. */
export async function syncContextScenes(): Promise<void> {
  if (!online()) return;
  const state = readState();
  const have = await db.contextScenes.count().catch(() => 0);
  const version = have > 0 ? state.version : null;
  const res = await call<{ active: boolean; version: string; scenes: ContextScene[] | null }>(version ? `?version=${encodeURIComponent(version)}` : '');
  if (!res) return;
  if (res.scenes) {
    const scenes = res.scenes;
    try {
      await db.transaction('rw', db.contextScenes, async () => {
        await db.contextScenes.clear();
        await db.contextScenes.bulkPut(scenes);
      });
    } catch {
      return;
    }
  }
  if (res.version !== state.version || res.active !== state.active) store(STATE_KEY, JSON.stringify({ version: res.version, active: res.active }));
  void prefetchScenes();
}

let prefetching = false;
async function prefetchScenes(): Promise<void> {
  if (prefetching) return;
  prefetching = true;
  try {
    for (const scene of await db.contextScenes.toArray()) {
      if (!online()) return;
      await createClipPrefetcher({
        clips: lessonAudioClips(sceneLessonSpec(scene), audioForConversation),
        isCached: isLessonClipCached,
        fetch: async (clip) => !!(await getLessonClip(clip)),
        online,
        concurrency: 3,
      }).done;
      if (scene.image_key && !(await isAudioCached(scene.image_key))) await getAudioWithCache(scene.image_key).catch(() => {});
    }
  } catch (err) {
    console.error('[contextScenes] prefetch failed:', err);
  } finally {
    prefetching = false;
  }
}

/** Are all its clips on this device? (Offline a conversation with a missing line isn't offered.) */
async function sceneIsHere(scene: ContextScene): Promise<boolean> {
  for (const clip of lessonAudioClips(sceneLessonSpec(scene), audioForConversation)) {
    if (!(await isLessonClipCached(clip))) return false;
  }
  return true;
}

const asked = new Set<string>();

/** This card has no conversation: ask the server for one (once per note and visit) and look for it a little later. */
export async function requestContextScene(noteId: string): Promise<void> {
  if (asked.has(noteId) || !online() || !readState().active) return;
  asked.add(noteId);
  const res = await call<{ queued: number }>('/ensure', { note_ids: [noteId] });
  if (!res?.queued) return;
  for (const ms of CHECK_AFTER_MS) setTimeout(() => void syncContextScenes(), ms);
}

/**
 * The card's conversation. undefined = still looking, null = none to play here. Frozen per card: one that arrives while
 * the card is up waits for its next showing.
 */
export function useContextScene(card: { noteId: string; hanzi: string } | null, isOnline: boolean): ContextScene | null | undefined {
  const key = card ? `${card.noteId}|${card.hanzi}` : null;
  const [found, setFound] = useState<{ key: string; scene: ContextScene | null } | null>(null);
  useEffect(() => {
    if (!card || !key) return;
    let live = true;
    void (async () => {
      const scene = await db.contextScenes.get(card.noteId).catch(() => undefined);
      const fits = scene && sceneFits(scene, card.hanzi) ? scene : null;
      const usable = fits && (isOnline || (await sceneIsHere(fits).catch(() => false))) ? fits : null;
      if (!live) return;
      setFound({ key, scene: usable });
      if (!fits) void requestContextScene(card.noteId);
    })();
    return () => {
      live = false;
    };
    // `isOnline` decides only how this showing starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!key) return null;
  return found?.key === key ? found.scene : undefined;
}
