/**
 * A deterministic look at a card's explanation (`fun_facts`, shown as "Explanation"): does it read
 * like a performance — a heading such as "Fun fact:", exclamation marks, emoji, hype phrases —
 * rather than the plain reference note the card standard asks for (shared/cards/standard.ts)?
 *
 * Code only, never prompt text. Used for two things:
 * - one repair round in the worker's AI-writing paths ("rewrite it in plain reference style",
 *   services/explanation-rewrite.ts `polishExplanations`);
 * - picking the cards `POST /api/me/notes/rewrite-explanations` rewrites.
 * It never refuses a person's own typed text.
 *
 * Deliberately narrow: a plain explanation that mentions a loanword, a register or a contrast is
 * fine; a Chinese sentence quoted with its own ！ is fine (that is the language, not the tone).
 */

export type ExplanationStyleIssueKind = 'heading' | 'exclamation' | 'emoji' | 'hype';

export interface ExplanationStyleIssue {
  kind: ExplanationStyleIssueKind;
  /** The text that triggered it (trimmed, ≤ 40 characters). */
  match: string;
}

const HAN = /[㐀-鿿豈-﫿]/;

/**
 * A label at the start of a line ("Fun fact:", "**Did you know?**", "小知识：", "## Usage") —
 * a reference note starts with the content, not with a heading.
 */
const HEADING_LINE =
  /^\s*(?:[*_>#-]+\s*)*(?:fun\s*facts?|did\s+you\s+know|trivia|bonus(?:\s+\w+)?|pro\s*tip|quick\s*tip|memory\s*(?:trick|tip|hook)|cool\s*fact|interesting(?:\s+fact)?|小知识|冷知识|趣闻|你知道吗)[^\n]{0,40}?[:：?？!！]/im;
const MARKDOWN_HEADING = /^\s{0,3}#{1,6}\s+\S/m;

/** "<word> alert!" — the classic announcer opener. */
const ALERT = /\b[A-Za-z]+\s+alert\s*[!:：！]/i;

/** Phrases that only ever perform (glosses are single words, so these don't collide with meanings). */
const HYPE = /\b(?:fun\s+fact|did\s+you\s+know|believe\s+it\s+or\s+not|here'?s\s+the\s+(?:fun|cool|twist|kicker)|fun\s+twist|mind[-\s]?blowing|how\s+cool\s+is\s+that)\b/i;

const EMOJI = /\p{Extended_Pictographic}/u;

/** ASCII "!" anywhere; a full-width "！" only when it doesn't close quoted Chinese. */
function exclamations(text: string): string[] {
  const out: string[] = [];
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === '!') {
      out.push(context(chars, i));
    } else if (ch === '！') {
      const prev = chars[i - 1] ?? '';
      if (!HAN.test(prev) && !/[”」』"'）)]/.test(prev)) out.push(context(chars, i));
    }
  }
  return out;
}

function context(chars: string[], i: number): string {
  return chars.slice(Math.max(0, i - 20), i + 1).join('').trim().slice(-40);
}

function short(s: string): string {
  return s.trim().slice(0, 40);
}

/**
 * The performative-style issues of an explanation, in a fixed order (heading, exclamation, emoji,
 * hype; at most one per kind). Empty = plain enough. Pure.
 */
export function explanationStyleIssues(text: string | null | undefined): ExplanationStyleIssue[] {
  const t = (text ?? '').trim();
  if (!t) return [];
  const issues: ExplanationStyleIssue[] = [];
  const heading = t.match(HEADING_LINE) ?? t.match(MARKDOWN_HEADING);
  if (heading) issues.push({ kind: 'heading', match: short(heading[0]) });
  const bangs = exclamations(t);
  if (bangs.length) issues.push({ kind: 'exclamation', match: short(bangs[0]) });
  const emoji = t.match(EMOJI);
  if (emoji) issues.push({ kind: 'emoji', match: emoji[0] });
  const hype = t.match(ALERT) ?? t.match(HYPE);
  if (hype) issues.push({ kind: 'hype', match: short(hype[0]) });
  return issues;
}

/** Does this explanation want a rewrite in plain reference style? */
export function needsExplanationRewrite(text: string | null | undefined): boolean {
  return explanationStyleIssues(text).length > 0;
}

/** One line per issue, for a repair prompt ("starts with a heading: “Fun fact:”"). */
export function describeExplanationStyleIssues(issues: ExplanationStyleIssue[]): string {
  return issues
    .map((i) => {
      switch (i.kind) {
        case 'heading':
          return `starts with a heading or label (“${i.match}”)`;
        case 'exclamation':
          return `uses exclamation marks (“${i.match}”)`;
        case 'emoji':
          return `uses emoji (${i.match})`;
        case 'hype':
          return `uses a performative phrase (“${i.match}”)`;
      }
    })
    .join('; ');
}
