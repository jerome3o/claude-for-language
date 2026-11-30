/**
 * Sentence Coach Translate: "Which do you mean?" (docs/CHAT.md "The Coach conversation" → "Translate:
 * the natural way, and a question when it's ambiguous"). Jerome, Nov 2026: "if there's ambiguity in my
 * question, it could ask for clarification before it answers".
 *
 * Translate's first reply is EITHER a translation OR — when the English means genuinely different things
 * depending on how it is read (who "you" is, formal vs casual, which sense of a word) and guessing would
 * teach the wrong Chinese — a short question with 2–4 readings: an analysis `{ kind: 'clarify', clarify }`.
 * The apps show it as Claude's message with a chip per reading + "Just translate it", and the composer for
 * an answer in his own words. His next message in the thread (a chip's words or his own) answers it: the
 * server writes the translation for that reading as the next analysis (never another question).
 *
 * Shared by the worker (validation, routing the answer) and both apps (the chips). Lab port
 * core `CoachClarify.kt`, parity-tested (parity/fixtures/coach.ts → CoachParityTest).
 */

export interface CoachClarification {
  /** The English sentence he asked to translate. */
  originalInput: string;
  /** One short English question ("Who are you asking — a friend, or someone you don't know?"). */
  question: string;
  /** 2–4 short English readings, each a chip. */
  options: string[];
}

/** The chip that skips the question: Claude picks the most likely reading. */
export const COACH_CLARIFY_SKIP = 'Just translate it';
/** The line above the chips. */
export const COACH_CLARIFY_BADGE = '❓ Which do you mean?';
/** Under the chips: the composer takes an answer in his own words. */
export const COACH_CLARIFY_HINT = 'Tap one, or answer in your own words below.';
/** Limits on the question and its readings. */
export const COACH_CLARIFY_MIN_OPTIONS = 2;
export const COACH_CLARIFY_MAX_OPTIONS = 4;
export const COACH_CLARIFY_QUESTION_MAX = 200;
export const COACH_CLARIFY_OPTION_MAX = 80;

const clean = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '');

/**
 * The model's clarification, cleaned: the question trimmed, options trimmed / de-duplicated (case-blind) /
 * capped at four, any option that is just "Just translate it" dropped (the apps add that chip). Null when
 * it isn't a usable question (no question, fewer than two readings) — the caller then asks for a translation.
 */
export function normalizeClarification(raw: unknown, originalInput: string): CoachClarification | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const question = clean(r.question, COACH_CLARIFY_QUESTION_MAX);
  if (!question) return null;
  const seen = new Set<string>([COACH_CLARIFY_SKIP.toLowerCase()]);
  const options: string[] = [];
  for (const o of Array.isArray(r.options) ? r.options : []) {
    const text = clean(o, COACH_CLARIFY_OPTION_MAX);
    const key = text.toLowerCase().replace(/[.!?。！？]+$/u, '');
    if (!text || seen.has(key)) continue;
    seen.add(key);
    options.push(text);
    if (options.length === COACH_CLARIFY_MAX_OPTIONS) break;
  }
  if (options.length < COACH_CLARIFY_MIN_OPTIONS) return null;
  return { originalInput: originalInput.trim(), question, options };
}

/** A stored analysis JSON that is a clarification (null for anything else). */
export function parseClarification(content: string | null | undefined): CoachClarification | null {
  if (!content) return null;
  try {
    const v = JSON.parse(content) as { kind?: unknown; clarify?: unknown };
    if (v?.kind !== 'clarify') return null;
    const c = v.clarify as Record<string, unknown> | undefined;
    return normalizeClarification(c, typeof c?.originalInput === 'string' ? c.originalInput : '');
  } catch {
    return null;
  }
}

/** The fields of a thread message the rule reads (web rows, server rows, the Lab's DTO). */
export interface ClarifyMessageLike {
  role: string;
  content_type?: string | null;
  content: string;
  status?: string | null;
}

/**
 * The clarification waiting for his answer, or null: the thread's LAST message is a finished analysis that
 * is a clarification (nothing after it — no answer yet, no reply being written). The server routes the next
 * message as the answer while this is non-null; the apps show the chips while it is.
 */
export function openClarification(messages: readonly ClarifyMessageLike[]): CoachClarification | null {
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'assistant' || last.content_type !== 'analysis' || last.status) return null;
  return parseClarification(last.content);
}

/** The chips under the question, in order: each reading, then "Just translate it". */
export function clarifyChips(c: CoachClarification): string[] {
  return [...c.options, COACH_CLARIFY_SKIP];
}

/** True when his answer is the skip chip (or says the same): translate the most likely reading. */
export function isClarifySkip(answer: string): boolean {
  return answer.trim().toLowerCase().replace(/[.!。！]+$/u, '') === COACH_CLARIFY_SKIP.toLowerCase();
}
