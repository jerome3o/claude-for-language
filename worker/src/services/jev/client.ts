/**
 * TypeSafe's Jev (docs/INSTANT_FEEDBACK.md, docs/experiments/JEV.md): a one-pass decision model. One request carries a
 * STATE (the text to judge) and several typed QUESTIONS, each answered in ~70–110 ms for ~$0.0001 the request:
 * - `choice`: criteria { option: description } → { choice, probabilities: { option: p }, confidence };
 * - `score`: criteria [level 0 description, level 1, …] (worst first) → { score (0..n-1, fractional), probabilities: { "0": p, … }, confidence };
 * - `noul` (a yes/no probability): criteria { true: …, false: … } → { noul: P(true) }.
 *
 * `askJev` NEVER throws to its caller: any failure (no key, a timeout, an HTTP error, an answer of the wrong shape)
 * returns null and the surface simply behaves as it did before instant feedback. A hard timeout per attempt
 * (`JEV_TIMEOUT_MS`), one retry on 429 / 5xx / a network error, within an overall budget (`JEV_TOTAL_BUDGET_MS`).
 *
 * Usage + cost: the response's `usage` is recorded as `server.ai_call` (provider `typesafe`) by the app-wide fetch
 * wrapper (services/analytics/ai-usage.ts) — nothing to do here. PRIVACY: the learner's text goes to TypeSafe (a
 * processor named in the privacy policy, /privacy); nothing here logs it.
 */
import type { Env } from '../../types';

export const JEV_URL = 'https://api.typesafe.ai/v1/systemone';
/** The Jev model (the only place it is named, with the experiment's scripts). */
export const JEV_MODEL = 'jev-latest';
/** A hard timeout per attempt: Jev answers in ~0.1 s; a slow one is not "instant" any more. */
export const JEV_TIMEOUT_MS = 1500;
/** The whole call, the retry included. */
export const JEV_TOTAL_BUDGET_MS = 2500;

export type JevQuestion =
  | { type: 'choice'; instructions: unknown; criteria: Record<string, string | null> }
  | { type: 'score'; instructions: unknown; criteria: string[] }
  | { type: 'noul'; instructions: unknown; criteria: { true: string; false: string } };

/** One question's raw answer (only the fields we read). */
export interface JevAnswer {
  choice?: string;
  score?: number;
  noul?: number;
  probabilities?: Record<string, number>;
  confidence?: number;
}

export interface JevResponse {
  answers: Record<string, JevAnswer>;
  model: string | null;
  ms: number;
  retried: boolean;
}

export interface JevDeps {
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  budgetMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export function jevDeps(env: Pick<Env, 'TYPESAFE_AI_KEY'>): JevDeps | null {
  const key = env.TYPESAFE_AI_KEY?.trim();
  return key ? { apiKey: key } : null;
}

const retryable = (status: number) => status === 429 || status >= 500;

/**
 * Asks Jev every question about `state` in ONE batched request (the experiment: batched = the same answers as one
 * request per question, faster and cheaper). null on any failure.
 */
export async function askJev(state: string, questions: Record<string, JevQuestion>, deps: JevDeps): Promise<JevResponse | null> {
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const timeoutMs = deps.timeoutMs ?? JEV_TIMEOUT_MS;
  const budgetMs = deps.budgetMs ?? JEV_TOTAL_BUDGET_MS;
  const started = now();
  const body = JSON.stringify({ model: JEV_MODEL, state, questions });
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = budgetMs - (now() - started);
    if (left <= 50) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, left));
    try {
      const res = await doFetch(JEV_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${deps.apiKey}`, 'content-type': 'application/json' },
        body,
        signal: controller.signal,
      });
      if (!res.ok) {
        // The body is never logged (it may quote the state); the status is enough.
        await res.arrayBuffer().catch(() => undefined);
        console.warn(`[jev] HTTP ${res.status}${attempt === 0 && retryable(res.status) ? ' (retrying)' : ''}`);
        if (attempt === 0 && retryable(res.status)) { await sleep(150); continue; }
        return null;
      }
      const json = (await res.json().catch(() => null)) as { answers?: unknown; model?: unknown } | null;
      if (!json || typeof json.answers !== 'object' || json.answers === null) {
        console.warn('[jev] answer without answers');
        return null;
      }
      const model = typeof json.model === 'string' && /^[\w.-]{1,40}$/.test(json.model) ? json.model : null;
      return { answers: json.answers as Record<string, JevAnswer>, model, ms: now() - started, retried: attempt > 0 };
    } catch (error) {
      const aborted = error instanceof Error && error.name === 'AbortError';
      console.warn(`[jev] ${aborted ? 'timeout' : 'network error'}${attempt === 0 && !aborted ? ' (retrying)' : ''}`);
      // A timeout already spent the instant budget: no retry. A network blip gets one.
      if (aborted || attempt > 0) return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}
