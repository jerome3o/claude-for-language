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
  const have = new Set(item.parts_done);
  const total = item.parts_total;
  onProgress(have.size / total);
  for (let n = 1; n <= total; n++) {
    if (have.has(n)) continue;
    const blob = file.slice((n - 1) * item.part_size, n * item.part_size);
    for (let attempt = 1; ; attempt++) {
      try {
        await call(`/my-audio/${encodeURIComponent(item.id)}/parts/${n}`, { method: 'PUT', body: blob, headers: { 'Content-Type': 'application/octet-stream' } });
        break;
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (attempt >= 4 || (status && status >= 400 && status < 500)) throw err;
        await sleep(1500 * attempt);
      }
    }
    have.add(n);
    onProgress(have.size / total);
  }
  return (await call<{ item: MyAudioItem }>(`/my-audio/${encodeURIComponent(item.id)}/complete`, { method: 'POST' })).item;
}

export function formatBytes(n: number): string {
  if (n >= 1048576) return `${(n / 1048576).toFixed(n >= 104857600 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}
