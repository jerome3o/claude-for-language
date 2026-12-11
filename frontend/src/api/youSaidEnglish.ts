/**
 * "You said" in English (docs/STUDY_SESSION.md "You said in English"): `POST /api/you-said/english` — the English of
 * exactly what a spoken sentence said. NEVER throws: offline → `offline`, anything else → `failed` with a readable
 * reason. One request per distinct text for the app's life (a failure may be asked again); the answer is kept in
 * memory so the box shows it at once (`peekYouSaidEnglish`) — the server caches for everyone.
 */
import { parseYouSaidEnglish, type YouSaidEnglish } from '@shared/study/youSaidEnglish';
import { API_BASE, getAuthHeaders } from './client';

export type YouSaidEnglishOutcome =
  | { status: 'done'; value: YouSaidEnglish }
  | { status: 'offline' }
  | { status: 'failed'; error: string };

/** How long the app waits (the server's own call gives up after 15 s per attempt). */
export const YOU_SAID_EN_CLIENT_TIMEOUT_MS = 20_000;

const done = new Map<string, YouSaidEnglish>();
const inflight = new Map<string, Promise<YouSaidEnglishOutcome>>();

/** The translation already here (a prefetch that landed), or null. */
export function peekYouSaidEnglish(text: string): YouSaidEnglish | null {
  return done.get(text) ?? null;
}

async function post(text: string): Promise<YouSaidEnglishOutcome> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { status: 'offline' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), YOU_SAID_EN_CLIENT_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}/api/you-said/english`, {
      method: 'POST',
      credentials: 'include',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
    if (!res.ok) return { status: 'failed', error: typeof body?.error === 'string' && body.error ? body.error : 'Couldn’t translate' };
    const value = parseYouSaidEnglish(body);
    if (!value) return { status: 'failed', error: 'Couldn’t translate' };
    done.set(text, value);
    return { status: 'done', value };
  } catch (error) {
    // A request that never reached the server (no connection on the train): the offline line, not an error.
    if (error instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false)) return { status: 'offline' };
    return { status: 'failed', error: 'Couldn’t translate' };
  } finally {
    clearTimeout(timer);
  }
}

/** The English of `text` (already `youSaidEnglishText`). A second caller waits for the same request. */
export function fetchYouSaidEnglish(text: string): Promise<YouSaidEnglishOutcome> {
  const hit = done.get(text);
  if (hit) return Promise.resolve({ status: 'done', value: hit });
  const going = inflight.get(text);
  if (going) return going;
  const p = post(text).finally(() => inflight.delete(text));
  inflight.set(text, p);
  return p;
}

/** Tests only. */
export function clearYouSaidEnglishMemo(): void {
  done.clear();
  inflight.clear();
}
