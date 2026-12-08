/**
 * 🎧 My audio (docs/REAL_VOICES.md "My audio"): the learner's own audio files — list, upload in
 * 8 MiB parts (each retried a few times; a lost connection resumes from the parts the server has),
 * rename, retry, delete. Transcribed like a podcast episode, then heard in Real voices.
 */
import { API_BASE, getAuthHeaders } from '../api/client';

export interface MyAudioItem {
  id: string;
  title: string;
  label: string | null;
  filename: string | null;
  mime: string;
  bytes: number;
  status: 'uploading' | 'queued' | 'transcribing' | 'translating' | 'ready' | 'failed';
  progress: string | null;
  progress_done: number | null;
  progress_total: number | null;
  error: string | null;
  duration_ms: number | null;
  segment_count: number;
  part_size: number;
  parts_total: number;
  parts_done: number[];
  /** 'video' = a 📺 Watch video file (docs/WATCH.md "Video files"). */
  media?: 'audio' | 'video';
  /** A video's audio track, pulled out on the device and uploaded alongside (what is transcribed). */
  has_track?: boolean;
  track_bytes?: number | null;
  track_parts_total?: number;
  track_parts_done?: number[];
  position_ms?: number;
  src: string;
  created_at: string;
  finished_at: string | null;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}/api${path}`, { ...init, headers: { ...getAuthHeaders(), ...(init.body && typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) } });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    const err = new Error(body?.error || `Request failed (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res.json() as Promise<T>;
}

export const listMyAudio = () => call<{ items: MyAudioItem[]; transcription_available: boolean }>('/my-audio');
export const getMyAudio = (id: string) => call<{ item: MyAudioItem }>(`/my-audio/${encodeURIComponent(id)}`).then((r) => r.item);
export const deleteMyAudio = (id: string) => call<{ deleted: boolean }>(`/my-audio/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const retryMyAudio = (id: string) => call<{ item: MyAudioItem }>(`/my-audio/${encodeURIComponent(id)}/retry`, { method: 'POST' }).then((r) => r.item);
export const renameMyAudio = (id: string, title: string, label: string | null) =>
  call<{ item: MyAudioItem }>(`/my-audio/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ title, label }) }).then((r) => r.item);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Upload a file: start (or resume `existing`), send every part the server hasn't got (each retried up
 * to 4 times with a growing wait), then complete. `onProgress(0..1)`.
 */
export async function uploadMyAudio(
  file: File,
  meta: { title: string; label: string | null },
  onProgress: (fraction: number) => void,
  existing?: MyAudioItem | null,
): Promise<MyAudioItem> {
  let item = existing ?? (await call<{ item: MyAudioItem }>('/my-audio', { method: 'POST', body: JSON.stringify({ title: meta.title, label: meta.label, filename: file.name, mime: file.type, bytes: file.size }) })).item;
  if (existing) item = await getMyAudio(existing.id);
  await sendParts(item, [{ blob: file, path: 'parts', done: item.parts_done }], onProgress);
  return completeMyAudio(item.id);
}

export const completeMyAudio = (id: string) => call<{ item: MyAudioItem }>(`/my-audio/${encodeURIComponent(id)}/complete`, { method: 'POST' }).then((r) => r.item);

/** Start a 📺 video file's upload (with the audio track pulled out on the device, when there is one). */
export const startVideoUpload = (body: { title: string; label: string | null; filename: string; mime: string; bytes: number; duration_ms: number | null; track: { ext: string; bytes: number } | null }) =>
  call<{ item: MyAudioItem }>('/my-audio', { method: 'POST', body: JSON.stringify({ ...body, media: 'video' }) }).then((r) => r.item);

/**
 * Send every part the server hasn't got of each blob (`path` = `parts` for the file, `track/parts` for a
 * video's audio track), each part retried 4 times with a growing wait; `onProgress(0..1)` by bytes.
 */
export async function sendParts(
  item: Pick<MyAudioItem, 'id' | 'part_size'>,
  uploads: Array<{ blob: Blob; path: 'parts' | 'track/parts'; done: number[] }>,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const size = item.part_size;
  const totalBytes = uploads.reduce((s, u) => s + u.blob.size, 0) || 1;
  const partBytes = (u: { blob: Blob }, n: number) => Math.max(0, Math.min(size, u.blob.size - (n - 1) * size));
  let sent = uploads.reduce((s, u) => s + u.done.reduce((t, n) => t + partBytes(u, n), 0), 0);
  onProgress(sent / totalBytes);
  for (const u of uploads) {
    const have = new Set(u.done);
    const total = Math.max(1, Math.ceil(u.blob.size / size));
    for (let n = 1; n <= total; n++) {
      if (have.has(n)) continue;
      if (signal?.aborted) throw new Error('The upload was stopped');
      const blob = u.blob.slice((n - 1) * size, n * size);
      for (let attempt = 1; ; attempt++) {
        try {
          await call(`/my-audio/${encodeURIComponent(item.id)}/${u.path}/${n}`, { method: 'PUT', body: blob, headers: { 'Content-Type': 'application/octet-stream' } });
          break;
        } catch (err) {
          const status = (err as { status?: number }).status;
          if (attempt >= 4 || (status && status >= 400 && status < 500)) throw err;
          // A flaky connection: wait (longer each time; until it is back online) and send this part again.
          await sleep(1500 * attempt);
          for (let w = 0; w < 60 && typeof navigator !== 'undefined' && !navigator.onLine; w++) await sleep(1000);
        }
      }
      have.add(n);
      sent += blob.size;
      onProgress(sent / totalBytes);
    }
  }
}

export function formatBytes(n: number): string {
  if (n >= 1048576) return `${(n / 1048576).toFixed(n >= 104857600 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}
