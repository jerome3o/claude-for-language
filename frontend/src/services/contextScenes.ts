/**
 * 💬 Context mode on the device (shared/context-scene; docs/STUDY_SESSION.md "Context mode"): the conversations written
 * for this account's listening cards, up to three each (Dexie `contextDialogues`, pulled in every sync, their pictures and clips downloaded
 * ahead, so the mode works on the train), the per-device switch, and asking for one when a card has none.
 */
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { SCENE_ASK_BATCH, SCENE_POLL_MS, SCENE_WAIT_MS, sceneFits, sceneIds, sceneLessonSpec, sceneOrder, scenesToAsk, type ContextScene } from '@shared/context-scene';
import { lessonAudioClips } from '@shared/lesson';
import { API_BASE, authEvents, getAuthHeaders } from '../api/client';
import { db } from '../db/database';
import { getAudioWithCache, isAudioCached } from './audioCache';
import { track } from './analytics';
import { audioForConversation } from './conversationAudio';
import { createClipPrefetcher } from './lessonAudio';
import { isEffectivelyOffline } from './offlineMode';
import { studyToday } from './studyDay';
import { getLessonClip, isLessonClipCached } from './ttsCache';

const MODE_KEY = 'context-mode-v1';
const STATE_KEY = 'context-scenes-v1';
const CHANGED = 'context-mode-change';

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
  asked.clear();
  coming.clear();
  store(STATE_KEY, '{}');
}

/** Only an account that has (or is getting) conversations sees the switch. */
export function useContextModeAvailable(): boolean {
  const active = useContextScenesActive();
  const count = useLiveQuery(() => db.contextDialogues.count(), [], 0);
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

/** A note's conversations here, first to last. */
async function scenesOf(noteId: string): Promise<ContextScene[]> {
  return (await db.contextDialogues.bulkGet(sceneIds(noteId))).filter((s): s is ContextScene => !!s);
}

const online = () => navigator.onLine !== false && !isEffectivelyOffline();

/** What's new on the server, then (in the background) the pictures and clips still missing here. Never throws. */
export async function syncContextScenes(): Promise<void> {
  if (!online()) return;
  const state = readState();
  const have = await db.contextDialogues.count().catch(() => 0);
  const version = have > 0 ? state.version : null;
  const res = await call<{ active: boolean; version: string; scenes: ContextScene[] | null }>(version ? `?version=${encodeURIComponent(version)}` : '');
  if (!res) return;
  if (res.scenes) {
    const scenes = res.scenes.map((s) => ({ ...s, id: s.id ?? s.note_id }));
    try {
      await db.transaction('rw', db.contextDialogues, async () => {
        await db.contextDialogues.clear();
        await db.contextDialogues.bulkPut(scenes);
      });
    } catch {
      return;
    }
  }
  await settleComing();
  if (res.version !== state.version || res.active !== state.active) store(STATE_KEY, JSON.stringify({ version: res.version, active: res.active }));
  void prefetchScenes();
}

let prefetching = false;
async function prefetchScenes(): Promise<void> {
  if (prefetching) return;
  prefetching = true;
  try {
    for (const scene of await db.contextDialogues.toArray()) {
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

interface Coming {
  at: number;
  /** Its new cards wait for it (`scenesToAsk`). */
  waits: boolean;
  /** The text an older conversation here was written for (the card was edited since): that one isn't it. */
  old: string | null;
}

/** The conversations asked for and not here yet, with their picture. */
const coming = new Map<string, Coming>();
let polling: ReturnType<typeof setTimeout> | null = null;

/** Takes out what has arrived (or took too long: the card comes without it). */
async function settleComing(): Promise<void> {
  for (const [id, c] of [...coming]) {
    const scene = (await scenesOf(id).catch(() => [])).find((s) => s.word !== c.old);
    const here = !!scene?.image_key;
    if (!here && Date.now() - c.at < SCENE_WAIT_MS) continue;
    coming.delete(id);
    if (c.waits) track('study.context_wait', { ready: !!scene, picture: here, seconds: Math.round((Date.now() - c.at) / 1000) });
  }
}

function pollSoon(ms: number): void {
  if (polling || coming.size === 0) return;
  polling = setTimeout(() => {
    void syncContextScenes()
      .then(settleComing)
      .catch(() => {})
      .finally(() => {
        polling = null;
        pollSoon(SCENE_POLL_MS);
      });
  }, ms);
}

/** Ask the server to write these (once per note and visit), then look for them until they are here. */
async function request(noteIds: string[], waits: ReadonlySet<string>): Promise<void> {
  if (!online() || !readState().active) return;
  const ids = noteIds.filter((id) => !asked.has(id));
  if (!ids.length) return;
  ids.forEach((id) => asked.add(id));
  const scenes = await db.contextDialogues.bulkGet(ids).catch(() => []);
  ids.forEach((id, i) => coming.set(id, { at: Date.now(), waits: waits.has(id), old: scenes[i]?.word ?? null }));
  void (async () => {
    for (let i = 0; i < ids.length; i += SCENE_ASK_BATCH) {
      const batch = ids.slice(i, i + SCENE_ASK_BATCH);
      const res = await call<{ queued: number; coming?: string[] }>('/ensure', { note_ids: batch });
      const onTheWay = new Set(res?.coming ?? []);
      // None on its way (no connection, no more to be had): the card comes as it is.
      for (const id of batch) if (!onTheWay.has(id)) coming.delete(id);
      if (!res) batch.forEach((id) => asked.delete(id));
    }
    pollSoon(0);
  })();
}

/** This card has no conversation: ask for one. */
export const requestContextScene = (noteId: string): Promise<void> => request([noteId], new Set());

/**
 * The session's cards (at its start, and those that join it): with Context mode on, the listening cards without a
 * conversation get one written now, and the NEW ones wait for it (`scenesWaiting`). Returns once that is decided here.
 */
export async function askForScenes(cards: ReadonlyArray<{ note_id: string; card_type: string; queue: number }>): Promise<void> {
  if (!readContextMode() || !online() || !readState().active) return;
  try {
    const ids = [...new Set(cards.filter((c) => c.card_type === 'audio_to_hanzi').map((c) => c.note_id))];
    const have = new Set((await db.contextDialogues.bulkGet(ids.flatMap(sceneIds))).filter((s) => !!s).map((s) => s!.note_id));
    const { ask, wait } = scenesToAsk(cards, have);
    await request(ask, new Set(wait));
  } catch (err) {
    console.warn('[contextScenes] asking for the session failed:', err);
  }
}

/** The notes whose new cards wait for their conversation right now → since when. Empty with Context mode off or offline. */
export function scenesWaiting(nowMs = Date.now()): Map<string, number> {
  const out = new Map<string, number>();
  if (!coming.size || !readContextMode() || !online()) return out;
  for (const [id, c] of coming) if (c.waits && nowMs - c.at < SCENE_WAIT_MS) out.set(id, c.at);
  return out;
}

/** Tests. */
export function _resetContextScenes(): void {
  asked.clear();
  coming.clear();
  if (polling) clearTimeout(polling);
  polling = null;
}

/** Today's conversation for this card (`sceneOrder`), marked as played today; null = none to play here. `has` = there is one. */
export async function takeScene(noteId: string, hanzi: string, isOnline: boolean): Promise<{ scene: ContextScene | null; has: boolean }> {
  const fits = (await scenesOf(noteId)).filter((s) => sceneFits(s, hanzi));
  const today = studyToday();
  const shown = Object.fromEntries((await db.contextDialoguesShown.bulkGet(fits.map((s) => s.id))).flatMap((m) => (m ? [[m.id, m.day]] : [])));
  for (const scene of sceneOrder(fits, shown, today)) {
    if (!isOnline && !(await sceneIsHere(scene).catch(() => false))) continue;
    await db.contextDialoguesShown.put({ id: scene.id, day: today }).catch(() => {});
    return { scene, has: true };
  }
  return { scene: null, has: fits.length > 0 };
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
      const { scene, has } = await takeScene(card.noteId, card.hanzi, isOnline).catch(() => ({ scene: null, has: false }));
      if (!live) return;
      setFound({ key, scene });
      if (!has) void requestContextScene(card.noteId);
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
