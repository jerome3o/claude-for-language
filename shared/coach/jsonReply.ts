/**
 * A Claude reply that carries a Coach check card as raw JSON (docs/CHAT.md "Coach follow-ups never show JSON").
 *
 * The Coach's first answer is a structured analysis (`{"kind":"chinese","coach":{…}}`) the apps draw as a card.
 * A follow-up reply is plain text — but the model can copy that shape into its text (Dec 2026: he corrected what
 * he meant, and the reply re-issued the whole check as JSON, then explained it in prose). The apps then showed
 * raw JSON, first while it streamed in and then for good. The worker stops feeding the model JSON (the history
 * gives the card as prose) and tells it to write prose; this module is the safety net every renderer uses, so a
 * stored reply like that — or one still streaming — is drawn as the card, never as JSON:
 *
 * - `analysis`: a complete coach JSON object → the card (`analysis` = a JSON string the apps' analysis renderer
 *   reads, missing lists filled in) + the prose around it (`text`, may be empty).
 * - `partial`: a coach JSON object that has not closed — still streaming (show the "checking…" card), or cut
 *   off for good (say so; the worker retries rather than store one). `text` = the prose before it.
 * - `none`: an ordinary reply.
 *
 * Pure, no regex lookbehind; the Lab app's port (core CoachJsonReply.kt) is parity-tested
 * (android-lab/parity/fixtures/coach-json-reply.ts).
 */

export type CoachJsonReply =
  | { kind: 'none' }
  | { kind: 'analysis'; analysis: string; text: string }
  | { kind: 'partial'; text: string };

/** The analysis kinds a card can draw (CoachAnalysis in the types). */
export const COACH_JSON_KINDS = ['chinese', 'english', 'explain', 'clarify'] as const;

/** Shown where a stored reply's card was cut off mid-way (the worker retries such a reply; older ones may exist). */
export const COACH_JSON_CUT_OFF = 'Part of this reply was cut off. Ask again if you want the full correction.';

/** Shown in place of a card still streaming in as JSON. */
export const COACH_JSON_UPDATING = 'Updating the correction…';

/** The inbox / search preview of a reply whose text starts with a card: its prose, else this. */
export const COACH_JSON_PREVIEW = '✏️ Updated correction';

/** The id of the card drawn for a reply's embedded JSON (the reply keeps its own id for the prose). */
export function embeddedAnalysisId(messageId: string): string {
  return `${messageId}#analysis`;
}

/** The reply id of an `embeddedAnalysisId`, or null when the id is not one. */
export function embeddedAnalysisOwner(id: string): string | null {
  return id.endsWith('#analysis') ? id.slice(0, -'#analysis'.length) : null;
}

// Whitespace is spelled out (JS `\s` is Unicode, the JVM's is ASCII) so the Kotlin port reads the same.
const START = /\{[ \t\r\n]*"kind"[ \t\r\n]*:[ \t\r\n]*"(chinese|english|explain|clarify)"/;
const JUST_BEGUN = /^\{[ \t\r\n]*("[a-z]{0,6}"?[ \t\r\n]*:?[ \t\r\n]*"?[a-z]{0,8})?$/;
const FENCE_OPEN = /```(json)?[ \t]*\r?\n?[ \t]*$/;
const FENCE_CLOSE = /^[ \t]*\r?\n?[ \t]*```[ \t]*/;
const FENCE_LEAD = /^```(json)?[ \t]*\r?\n?[ \t\r\n]*/;

/** Splits a reply's text into the card it carries (if any) and its prose. */
export function splitCoachJsonReply(raw: string): CoachJsonReply {
  if (!raw) return { kind: 'none' };
  const start = jsonStart(raw);
  if (start < 0) return { kind: 'none' };
  const end = objectEnd(raw, start);
  let before = raw.slice(0, start);
  if (end < 0) {
    // Unclosed: a coach object on its way (or cut off), or a bare "{" / '{"' just begun at the very start.
    const fromStart = raw.slice(start);
    const coachish = START.exec(fromStart)?.index === 0;
    const justBegun = before.replace(FENCE_OPEN, '').trim() === '' && JUST_BEGUN.test(fromStart);
    if (!coachish && !justBegun) return { kind: 'none' };
    return { kind: 'partial', text: before.replace(FENCE_OPEN, '').trim() };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end));
  } catch {
    return { kind: 'none' };
  }
  const analysis = asCoachAnalysis(parsed);
  if (!analysis) return { kind: 'none' };
  let after = raw.slice(end);
  if (FENCE_OPEN.test(before) && FENCE_CLOSE.test(after)) {
    before = before.replace(FENCE_OPEN, '');
    after = after.replace(FENCE_CLOSE, '');
  }
  const text = [before.trim(), after.trim()].filter((s) => s !== '').join('\n\n');
  return { kind: 'analysis', analysis: JSON.stringify(analysis), text };
}

/**
 * Where a coach JSON object starts: the first `{"kind":"chinese|english|explain|clarify"`, or a "{" opening the
 * reply (after an optional ```json fence) — the start of one still streaming. -1 when there is none.
 */
function jsonStart(raw: string): number {
  const m = START.exec(raw);
  if (m) return m.index;
  const lead = raw.length - raw.trimStart().length;
  let i = lead;
  const fence = FENCE_LEAD.exec(raw.slice(lead));
  if (fence) i = lead + fence[0].length;
  return raw[i] === '{' ? i : -1;
}

/** The index just past the "}" closing the object opened at `start` (strings and escapes skipped), or -1. */
function objectEnd(raw: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) return ch === '}' ? i + 1 : -1;
      if (depth < 0) return -1;
    }
  }
  return -1;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * A parsed object as an analysis the cards can draw (lists a card maps over filled in), or null when it is not
 * one. The same acceptance as the apps' `parseAnalysis`, plus the fields a check card needs.
 */
export function asCoachAnalysis(v: unknown): Obj | null {
  if (!isObj(v)) return null;
  switch (v.kind) {
    case 'chinese': {
      const coach = v.coach;
      if (!isObj(coach) || !isObj(coach.corrected) || typeof coach.corrected.hanzi !== 'string') return null;
      const corrected = { ...coach.corrected, pinyin: str(coach.corrected.pinyin), english: str(coach.corrected.english) };
      return {
        ...v,
        coach: {
          ...coach,
          originalInput: str(coach.originalInput),
          inputLanguage: coach.inputLanguage === 'english' ? 'english' : 'chinese',
          isCorrect: coach.isCorrect === true,
          corrected,
          critique: str(coach.critique),
          issues: list(coach.issues).filter(isObj),
          alternatives: list(coach.alternatives).filter((a) => isObj(a) && typeof a.hanzi === 'string'),
          vocabSuggestions: list(coach.vocabSuggestions).filter(isObj),
        },
      };
    }
    case 'english': {
      const t = v.translation;
      if (!isObj(t) || !isObj(t.primary) || typeof t.primary.hanzi !== 'string') return null;
      return {
        ...v,
        translation: {
          ...t,
          originalInput: str(t.originalInput),
          alternatives: list(t.alternatives).filter((a) => isObj(a) && typeof a.hanzi === 'string'),
          words: list(t.words).filter(isObj),
          grammar_points: list(t.grammar_points).filter(isObj),
        },
      };
    }
    case 'explain':
      return isObj(v.breakdown) && Array.isArray(v.breakdown.words) ? v : null;
    case 'clarify':
      return isObj(v.clarify) && typeof v.clarify.question === 'string' && Array.isArray(v.clarify.options) ? v : null;
    default:
      return null;
  }
}

/** A reply's text with any embedded card left out (previews, the model's history, translation): prose only. */
export function coachReplyProse(raw: string): string {
  const split = splitCoachJsonReply(raw);
  return split.kind === 'none' ? raw : split.text;
}
