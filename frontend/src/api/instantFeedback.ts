/**
 * Instant feedback (docs/INSTANT_FEEDBACK.md): `POST /api/instant-feedback` — Jev's ~0.1 s read of what was said,
 * returned as the shared route (shared/instant-feedback). NEVER throws: offline, a failure, no key on the server →
 * null, and the surface shows nothing extra. One request per distinct (surface, context, answer) a session
 * (in-memory; the server caches for everyone).
 */
import { parseInstantResult, type InstantResult, type InstantSurface } from '@shared/instant-feedback';
import { API_BASE, getAuthHeaders } from './client';

export interface InstantRequest {
  surface: InstantSurface;
  answer: string;
  input?: 'spoken' | 'edited' | 'typed';
  words?: string[];
  task?: string;
  prompt_en?: string;
  model_answer?: string;
  model_pinyin?: string;
  exercise_type?: string;
  focus?: string;
  hints?: string[];
}

export interface InstantResponse {
  result: InstantResult;
  cached: boolean;
  ms: number;
}

const memo = new Map<string, Promise<InstantResponse | null>>();

/** How long the app waits for an instant read before giving up (the server's own budget is 2.5 s). */
export const INSTANT_CLIENT_TIMEOUT_MS = 4000;

export function instantKey(req: InstantRequest): string {
  return JSON.stringify([req.surface, req.words ?? [], req.task ?? '', req.prompt_en ?? '', req.model_answer ?? '', req.answer.trim()]);
}

async function post(req: InstantRequest): Promise<InstantResponse | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), INSTANT_CLIENT_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}/api/instant-feedback`, {
      method: 'POST',
      credentials: 'include',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as { result?: unknown; cached?: boolean; ms?: number } | null;
    const result = parseInstantResult(body?.result);
    return result ? { result, cached: !!body?.cached, ms: typeof body?.ms === 'number' ? body.ms : 0 } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The instant read of an answer, or null (never throws). A failed read may be asked again later. */
export function getInstantFeedback(req: InstantRequest): Promise<InstantResponse | null> {
  const key = instantKey(req);
  const hit = memo.get(key);
  if (hit) return hit;
  const p = post(req).then((r) => {
    if (!r) memo.delete(key);
    return r;
  });
  memo.set(key, p);
  return p;
}

/** Tests only. */
export function clearInstantFeedbackMemo(): void {
  memo.clear();
}
