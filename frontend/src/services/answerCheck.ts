/**
 * Claude's check of a self-assessed lesson answer (shared/lesson/answerCheck.ts) on the device:
 * the device cache first (localStorage, keyed by `answerCheckCacheText` — a check seen once works
 * offline), then `POST /api/lessons/answer-check` (one retry on a busy 503). Throws
 * `AnswerCheckUnavailable` when there is no check to be had (offline, no key, declined): the
 * exercise is then self-assessed exactly as before. Every check of a heard-only answer goes through
 * `forgiveUnheard` (shared/lesson/heardCheck.ts: he / she / it, an unmarked tense are never faults by ear).
 */
import {
  answerCheckCacheText, exactAnswerCheck, parseAnswerCheck, type AnswerCheck, type AnswerCheckInput,
} from '@shared/lesson/answerCheck';
import { forgiveUnheard } from '@shared/lesson/heardCheck';
import { parseClaudePills, parseInstantResult, type ClaudePills, type InstantResult } from '@shared/instant-feedback';
import { API_BASE, getAuthHeaders } from '../api/client';

const API_PATH = `${API_BASE}/api`;
const CACHE_KEY = 'lesson-answer-checks-v1';
const CACHE_MAX = 150;

export class AnswerCheckUnavailable extends Error {
  constructor(message: string, readonly offline = false) {
    super(message);
  }
}

type CacheEntry = { check: AnswerCheck; at: number };

function readCache(): Record<string, CacheEntry> {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed as Record<string, CacheEntry> : {};
  } catch {
    return {};
  }
}

function writeCache(key: string, check: AnswerCheck): void {
  try {
    const all = readCache();
    all[key] = { check, at: Date.now() };
    const keys = Object.keys(all);
    if (keys.length > CACHE_MAX) {
      keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - CACHE_MAX).forEach((k) => delete all[k]);
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch {
    // Storage full / blocked: the check still shows, it just isn't kept.
  }
}

export function cachedAnswerCheck(input: AnswerCheckInput): AnswerCheck | null {
  const hit = readCache()[answerCheckCacheText(input)];
  const check = hit ? parseAnswerCheck(hit.check, input.answer, input.model_answer) : null;
  return check ? forgiveUnheard(check, input) : null;
}

export async function postJson<T>(path: string, body: unknown): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new AnswerCheckUnavailable('offline', true);
  for (let attempt = 0; attempt < 2; attempt++) {
    let response: Response;
    try {
      response = await fetch(`${API_PATH}${path}`, {
        method: 'POST',
        credentials: 'include',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      throw new AnswerCheckUnavailable('network', true);
    }
    if (response.ok) return (await response.json()) as T;
    const err = await response.json().catch(() => ({})) as { error?: string; retryable?: boolean };
    if (response.status === 503 && err.retryable && attempt === 0) continue;
    throw new AnswerCheckUnavailable(err.error || `HTTP ${response.status}`);
  }
  throw new AnswerCheckUnavailable('busy');
}

export interface AnswerCheckResult {
  check: AnswerCheck;
  /** From the device or the server cache. */
  cached: boolean;
  /** The instant pills Claude was told and its word on each (only when asked for with `instant`). */
  claude?: ClaudePills | null;
}

/**
 * `opts.instant` = the app shows the instant pills for this answer: the server tells Claude about them and returns its
 * word on each (docs/INSTANT_FEEDBACK.md "Pills Claude sees"). A device-cached check comes back without them.
 */
export async function checkLessonAnswer(input: AnswerCheckInput, opts: { instant?: boolean } = {}): Promise<AnswerCheckResult> {
  // The model answer itself: no call (useAnswerCheck shows it before ever getting here).
  const exact = exactAnswerCheck(input);
  if (exact) return { check: exact, cached: false };
  const local = cachedAnswerCheck(input);
  if (local) return { check: local, cached: true };
  const r = await postJson<{ check: unknown; cached?: boolean }>('/lessons/answer-check', opts.instant ? { ...input, instant: true } : input);
  const parsed = parseAnswerCheck(r.check, input.answer, input.model_answer);
  if (!parsed) throw new AnswerCheckUnavailable('bad reply');
  const check = forgiveUnheard(parsed, input);
  writeCache(answerCheckCacheText(input), check);
  return { check, cached: r.cached === true, ...(opts.instant ? { claude: parseClaudePills(r) } : {}) };
}

/**
 * A card's sentence row (docs/STUDY_SESSION.md "Instant read first"): the check sent at the same moment as the device's
 * own instant read, with `skip_if_quiet` — when the server's read of the same answer finds nothing wrong it answers with
 * that read alone (`quiet`) and never asks Claude (the row takes a quiet read as final, so Claude's verdict would only be
 * dropped). Anything else is the normal check (with Claude's word on the pills). A device-cached check comes back as is.
 * Throws AnswerCheckUnavailable like `checkLessonAnswer`.
 */
export type SentenceRowAnswer =
  | { kind: 'check'; result: AnswerCheckResult }
  | { kind: 'quiet'; instant: InstantResult };

export async function checkSentenceRowAnswer(input: AnswerCheckInput): Promise<SentenceRowAnswer> {
  const exact = exactAnswerCheck(input);
  if (exact) return { kind: 'check', result: { check: exact, cached: false } };
  const local = cachedAnswerCheck(input);
  if (local) return { kind: 'check', result: { check: local, cached: true } };
  const r = await postJson<{ check: unknown; cached?: boolean; skipped?: string; instant?: unknown }>('/lessons/answer-check', { ...input, instant: true, skip_if_quiet: true });
  if (r.skipped === 'quiet') {
    const instant = parseInstantResult(r.instant);
    if (instant) return { kind: 'quiet', instant };
    throw new AnswerCheckUnavailable('bad reply');
  }
  const parsed = parseAnswerCheck(r.check, input.answer, input.model_answer);
  if (!parsed) throw new AnswerCheckUnavailable('bad reply');
  const check = forgiveUnheard(parsed, input);
  writeCache(answerCheckCacheText(input), check);
  return { kind: 'check', result: { check, cached: r.cached === true, claude: parseClaudePills(r) } };
}

export interface AskTurn {
  role: 'user' | 'assistant';
  text: string;
}

/** 💬 Ask about this: one follow-up reply (online only). */
export async function askAboutLessonAnswer(input: AnswerCheckInput, check: AnswerCheck | null, history: AskTurn[], question: string): Promise<string> {
  const r = await postJson<{ reply: string }>('/lessons/answer-check/ask', { ...input, check, history, question });
  return r.reply;
}
