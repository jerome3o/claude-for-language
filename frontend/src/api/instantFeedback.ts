/**
 * Instant feedback (docs/INSTANT_FEEDBACK.md): `POST /api/instant-feedback` — Jev's ~0.1 s read of what was said,
 * returned as the shared route (shared/instant-feedback). NEVER throws: offline, a failure, no key on the server →
 * null, and the surface shows nothing extra. One request per distinct (surface, context, answer) a session
 * (in-memory; the server caches for everyone).
 */
import { parseInstantResult, parseIssueProbs, type InstantIssueProbs, type InstantResult, type InstantSurface, type PillId, type PillReview } from '@shared/instant-feedback';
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
  /** coach_check: P(yes) per issue type (shared/instant-feedback/issues.ts). */
  issues?: InstantIssueProbs;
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
    const body = (await res.json().catch(() => null)) as { result?: unknown; issues?: unknown; cached?: boolean; ms?: number } | null;
    const result = parseInstantResult(body?.result);
    if (!result) return null;
    return { result, ...(body?.issues ? { issues: parseIssueProbs(body.issues) } : {}), cached: !!body?.cached, ms: typeof body?.ms === 'number' ? body.ms : 0 };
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
  reasons.clear();
}

/** A tapped pill's reason could not be had: `offline` = no connection (a server error says Claude couldn't explain). */
export class PillReasonUnavailable extends Error {
  constructor(message: string, readonly offline = false) { super(message); }
}

const reasons = new Map<string, Promise<{ reason: string; cached: boolean }>>();

/**
 * A tapped pill's 1–2 line reason, specific to HIS answer (`POST /api/instant-feedback/explain`; docs/INSTANT_FEEDBACK.md
 * "Pills Claude sees"). `review` = Claude's word on the pill (so the reason never argues with the check). Once per
 * (request, pill, review) a session; the server caches for everyone. Throws PillReasonUnavailable.
 */
export function explainPill(req: InstantRequest, pill: PillId, review?: PillReview | null): Promise<{ reason: string; cached: boolean }> {
  const key = `${instantKey(req)}|${pill}|${review ? (review.agree ? 'a' : 'd') : '-'}`;
  const hit = reasons.get(key);
  if (hit) return hit;
  const p = (async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new PillReasonUnavailable('offline', true);
    for (let attempt = 0; attempt < 2; attempt++) {
      let res: Response;
      try {
        res = await fetch(`${API_BASE}/api/instant-feedback/explain`, {
          method: 'POST',
          credentials: 'include',
          headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...req, pill, ...(review ? { review: { agree: review.agree, note: review.note } } : {}) }),
        });
      } catch {
        throw new PillReasonUnavailable('network', true);
      }
      if (res.ok) {
        const body = (await res.json().catch(() => null)) as { reason?: unknown; cached?: unknown } | null;
        if (typeof body?.reason === 'string' && body.reason) return { reason: body.reason, cached: body.cached === true };
        throw new PillReasonUnavailable('bad reply');
      }
      const err = (await res.json().catch(() => ({}))) as { retryable?: boolean };
      if (res.status === 503 && err.retryable && attempt === 0) continue;
      throw new PillReasonUnavailable(`HTTP ${res.status}`);
    }
    throw new PillReasonUnavailable('busy');
  })();
  reasons.set(key, p);
  p.catch(() => reasons.delete(key));
  return p;
}
