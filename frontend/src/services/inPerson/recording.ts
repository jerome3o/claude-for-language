/**
 * 🤝 In-person games — the host's recording of a game (docs/IN_PERSON_GAMES.md "Recording").
 *
 * Offline-first like a study recording: the MediaRecorder's chunks go straight into this device's own
 * IndexedDB (`in-person-games`) every few seconds, so a crash or a dead battery loses at most the last
 * chunk; when the recording stops they become ONE pending upload that the outbox PUTs to
 * `/api/in-person/:id/audio` (after the game, on `online`, and in every sync) and then drops from the
 * device. Until it lands, the result page plays the copy on the device.
 *
 * One recording at a time, kept at module level so it survives moving between the app's pages.
 */
import Dexie, { type Table } from 'dexie';
import { putInPersonAudio } from '../../api/inPerson';

interface StoredChunk {
  seq?: number;
  game_id: string;
  blob: Blob;
  at: number;
}

interface PendingUpload {
  /** The game id. */
  id: string;
  blob: Blob;
  ms: number;
  created_at: number;
}

class InPersonDb extends Dexie {
  chunks!: Table<StoredChunk, number>;
  uploads!: Table<PendingUpload, string>;
  constructor() {
    super('in-person-games');
    this.version(1).stores({ chunks: '++seq, game_id', uploads: 'id, created_at' });
  }
}

let dbi: InPersonDb | null = null;
const idb = () => (dbi ??= new InPersonDb());

const CHUNK_MS = 5_000;

export interface RecordingState {
  gameId: string;
  /** recording | paused-by-stop (finished) */
  status: 'recording' | 'stopped';
  /** Time recorded so far (ms). */
  ms: number;
  startedAt: number;
}

interface Active {
  gameId: string;
  stream: MediaStream;
  recorder: MediaRecorder | null;
  startedAt: number;
  stopping: Promise<void> | null;
}

let active: Active | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
export function onRecordingChange(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function recordingState(): RecordingState | null {
  if (!active) return null;
  return { gameId: active.gameId, status: active.recorder && active.recorder.state !== 'inactive' ? 'recording' : 'stopped', ms: Date.now() - active.startedAt, startedAt: active.startedAt };
}

export const isRecordingSupported = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

/** Ask for the microphone now (call it from a tap — the permission prompt needs one on some phones). */
export async function prepareMic(gameId: string): Promise<boolean> {
  if (!isRecordingSupported()) return false;
  if (active?.gameId === gameId) return true;
  if (active) await stopRecording();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
    active = { gameId, stream, recorder: null, startedAt: Date.now(), stopping: null };
    notify();
    return true;
  } catch (err) {
    console.warn('[in-person] microphone refused:', err);
    return false;
  }
}

/**
 * Ask for the microphone without recording (from the Start tap — the permission prompt needs one on some phones): the game
 * then listens for 🇬🇧 English / 🎲 game feedback with its own stream. The stream is closed again at once.
 */
export async function askMic(): Promise<boolean> {
  if (!navigator.mediaDevices?.getUserMedia) return false;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
    return true;
  } catch {
    return false;
  }
}

/** Start recording the game (asks for the microphone if it isn't open yet). Returns whether it records. */
export async function startRecording(gameId: string): Promise<boolean> {
  if (active?.gameId === gameId && active.recorder && active.recorder.state !== 'inactive') return true;
  if (!(await prepareMic(gameId)) || !active) return false;
  // Chunks left from a take that was cut off (the page reloaded mid-game) become their own upload first:
  // two WebM takes can't be joined, so the longer one is kept.
  await finalize(gameId, 0).catch(() => undefined);
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  const mimeType = types.find((t) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(t));
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(active.stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32_000 });
  } catch (err) {
    console.warn('[in-person] recorder failed:', err);
    return false;
  }
  const id = gameId;
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) void idb().chunks.add({ game_id: id, blob: ev.data, at: Date.now() }).catch((e) => console.error('[in-person] chunk save failed:', e));
  };
  recorder.start(CHUNK_MS);
  active.recorder = recorder;
  active.startedAt = Date.now();
  notify();
  return true;
}

/** Stop: the last chunk is saved, the chunks become one pending upload, the microphone is released, the upload starts. */
export async function stopRecording(): Promise<void> {
  const a = active;
  if (!a) return;
  if (a.stopping) return a.stopping;
  a.stopping = (async () => {
    const ms = a.recorder ? Date.now() - a.startedAt : 0;
    const rec = a.recorder;
    if (rec && rec.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        rec.onstop = () => setTimeout(resolve, 0);
        try {
          rec.stop();
        } catch {
          resolve();
        }
        setTimeout(resolve, 3000);
      });
    }
    a.stream.getTracks().forEach((t) => t.stop());
    if (rec) {
      // Let the last chunk's write land before the chunks are joined.
      await new Promise((r) => setTimeout(r, 50));
      await finalize(a.gameId, ms);
    }
    if (active === a) active = null;
    notify();
    void flushInPersonAudio();
  })();
  return a.stopping;
}

/** Join a game's saved chunks into its pending upload (added to an earlier one if the recording was stopped and started again). */
async function finalize(gameId: string, ms: number): Promise<void> {
  const d = idb();
  await d.transaction('rw', d.chunks, d.uploads, async () => {
    const chunks = await d.chunks.where('game_id').equals(gameId).sortBy('seq');
    if (chunks.length === 0) return;
    const prev = await d.uploads.get(gameId);
    const parts = chunks.map((c) => c.blob);
    // A second take can't be appended to a finished WebM file: keep the longer one.
    const blob = new Blob(parts, { type: parts[0].type || 'audio/webm' });
    if (!prev || blob.size >= prev.blob.size) await d.uploads.put({ id: gameId, blob, ms, created_at: Date.now() });
    await d.chunks.where('game_id').equals(gameId).delete();
  });
}

/** The recording on this device, until it is uploaded (null = none / already uploaded). */
export async function localRecording(gameId: string): Promise<Blob | null> {
  try {
    return (await idb().uploads.get(gameId))?.blob ?? null;
  } catch {
    return null;
  }
}

export async function pendingUploads(): Promise<string[]> {
  return idb().uploads.toCollection().primaryKeys().catch(() => [] as string[]);
}

/** Recordings not uploaded yet (finished ones + ones cut off mid-game) — "Sign out with unsent work asks first". */
export async function pendingInPersonCount(): Promise<number> {
  const d = idb();
  const [uploads, chunks] = await Promise.all([d.uploads.count(), d.chunks.toArray()]);
  return uploads + new Set(chunks.map((c) => c.game_id).filter((id) => id !== active?.gameId)).size;
}

/** A different account takes this device over: drop the previous one's recordings (after it was asked). */
export async function clearInPersonData(): Promise<void> {
  if (active) await stopRecording().catch(() => undefined);
  const d = idb();
  await d.transaction('rw', d.chunks, d.uploads, async () => {
    await d.chunks.clear();
    await d.uploads.clear();
  });
}

let flushing: Promise<{ sent: number }> | null = null;

/**
 * Upload every finished recording (and turn the chunks of a recording that was cut off — the page closed
 * mid-game — into one). Gone / refused for good (404, 400, 409, 413, 415): dropped. Never throws.
 */
export function flushInPersonAudio(): Promise<{ sent: number }> {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    try {
      const d = idb();
      const orphanIds = new Set((await d.chunks.toArray().catch(() => [] as StoredChunk[])).map((c) => c.game_id));
      for (const id of orphanIds) if (active?.gameId !== id) await finalize(id, 0).catch(() => undefined);
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return { sent };
      for (const u of await d.uploads.toArray()) {
        try {
          await putInPersonAudio(u.id, u.blob, u.ms || null);
          await d.uploads.delete(u.id);
          sent++;
        } catch (err) {
          const status = (err as { status?: number }).status;
          if (status === 404 || status === 400 || status === 409 || status === 413 || status === 415) await d.uploads.delete(u.id);
        }
      }
    } catch (err) {
      console.error('[in-person] upload failed:', err);
    }
    return { sent };
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

if (typeof window !== 'undefined') window.addEventListener('online', () => void flushInPersonAudio());
