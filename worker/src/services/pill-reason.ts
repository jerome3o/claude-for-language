/**
 * A tapped instant pill's reason (docs/INSTANT_FEEDBACK.md "Pills Claude sees"): "Could be more natural" → which word,
 * and what a native speaker would say — 1–2 short lines specific to HIS answer. The small model through structuredCall
 * (forced tool, thinking off, short), told the instant signals + every pill he sees and, when it is in, Claude's own
 * word on this pill (so the reason never argues with the check under it). Cached for everyone in
 * `lesson_answer_checks` by SHA-256 of (the instant read's cache text, the pill, Claude's word on it).
 * E2E_TEST_MODE takes the stand-in FIRST.
 */
import type Anthropic from '@anthropic-ai/sdk';
import {
  INSTANT_CHIP_LABEL, PILL_MEANING, PILL_NOTE_MAX, PILL_REASON_MAX, pillsPromptBlock, type InstantResult, type PillId, type PillReview,
} from '@shared/instant-feedback';
import { SENTENCE_TRANSCRIPT_RULES } from '@shared/lesson/sentenceCheck';
import { structuredCall } from './structured-call';
import { HAIKU_MODEL, SONNET_MODEL } from './models';
import { instantCacheText, instantState, type InstantInput } from './instant-feedback';

export const PILL_REASON_VERSION = 1;

export const PILL_REASON_SYSTEM = `A learner of Chinese answered an exercise, and an instant checker showed them "pills" about it (e.g. "Could be more natural", "Hard to follow", "Clear"). They tapped one pill: tell them WHY, specific to THEIR answer.
- 1–2 short sentences in English, at most 40 words. Quote the exact Chinese at fault and say what a native speaker would say instead (e.g. "得很好 is fine, but 说得很流利 is what people say about speaking well.").
- If the pill is right that nothing is wrong ("Clear", "Natural"), say briefly what works.
- If you think the pill is wrong, say so plainly ("Actually this is fine: …"). If Claude's own check already said what it thinks of this pill, agree with it.
- ${SENTENCE_TRANSCRIPT_RULES.join('\n- ')}
Answer with the explain_pill tool.`;

const TOOL = {
  name: 'explain_pill',
  description: 'Return the 1–2 line reason for the pill.',
  input_schema: {
    type: 'object' as const,
    properties: { reason: { type: 'string', description: '1–2 short sentences in English (≤ 40 words)' } },
    required: ['reason'],
  },
};

export function isPillId(v: unknown): v is PillId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(INSTANT_CHIP_LABEL, v);
}

/** Claude's word on the tapped pill, from the request (prompt text only, never trusted for anything else). */
export function pickPillReview(raw: unknown, pill: PillId): PillReview | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.agree !== 'boolean') return null;
  const note = typeof o.note === 'string' ? Array.from(o.note.replace(/\s+/g, ' ').trim()).slice(0, PILL_NOTE_MAX).join('') : '';
  return { id: pill, agree: o.agree, note };
}

export function pillReasonUserTurn(input: InstantInput, result: InstantResult | null, pill: PillId, review: PillReview | null): string {
  return [
    instantState(input),
    pillsPromptBlock(result),
    `The pill they tapped: "${INSTANT_CHIP_LABEL[pill]}" — ${PILL_MEANING[pill]}.`,
    review ? `Claude's check of the same answer ${review.agree ? 'AGREES with this pill' : 'DISAGREES with this pill'}${review.note ? `: ${review.note}` : ''}.` : null,
  ].filter(Boolean).join('\n\n');
}

export function pillReasonCacheText(input: InstantInput, pill: PillId, review: PillReview | null): string {
  return `pill_reason:v${PILL_REASON_VERSION}:${pill}:${review ? `${review.agree ? 'agree' : 'disagree'}` : '-'}:${instantCacheText(input)}`;
}

/** E2E_TEST_MODE / unit tests: a deterministic reason per pill. */
export function fakePillReason(input: InstantInput, pill: PillId, review: PillReview | null): string {
  if (review && !review.agree) return `Actually this is fine: ${review.note || 'a native speaker would say it this way.'}`;
  const first = input.words?.[0] ?? '';
  switch (pill) {
    case 'more_natural': return first && input.answer.startsWith(first) ? `Starting with ${first} sounds odd here — put the time and the subject first.` : 'One phrase sounds like a translation — a native speaker would say it more simply.';
    case 'hard_to_follow': return '乱 breaks the sentence: it is hard to tell what you mean after it.';
    case 'something_off': return 'A word in the middle is wrong for the meaning — check the verb.';
    case 'word_missing': return `${first || 'A target word'} isn't in your sentence — use every target word.`;
    case 'word_misused': return `${first || 'The target word'} doesn't fit here — check what it means.`;
    case 'meaning_off': return 'The two halves don’t connect — say how the second follows from the first.';
    default: return 'It reads naturally: the word order and the words are what a native speaker would use.';
  }
}

async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface PillReasonDeps {
  apiKey: string;
  client?: Pick<Anthropic, 'messages'>;
  fake?: boolean;
}

export async function explainPill(
  db: D1Database | null | undefined,
  input: InstantInput,
  result: InstantResult | null,
  pill: PillId,
  review: PillReview | null,
  deps: PillReasonDeps,
): Promise<{ reason: string; cached: boolean }> {
  if (deps.fake) return { reason: fakePillReason(input, pill, review), cached: false };
  const hash = await sha256(pillReasonCacheText(input, pill, review));
  if (db) {
    try {
      const row = await db.prepare('SELECT check_json FROM lesson_answer_checks WHERE hash = ? AND version = ?').bind(hash, PILL_REASON_VERSION).first<{ check_json: string }>();
      const hit = row ? (JSON.parse(row.check_json) as { reason?: unknown }).reason : null;
      if (typeof hit === 'string' && hit) return { reason: hit, cached: true };
    } catch (error) {
      console.warn('[pill-reason] cache read failed:', error instanceof Error ? error.message : error);
    }
  }
  const reason = await structuredCall({
    apiKey: deps.apiKey,
    model: HAIKU_MODEL,
    fallbackModel: SONNET_MODEL,
    system: PILL_REASON_SYSTEM,
    user: pillReasonUserTurn(input, result, pill, review),
    tool: TOOL,
    maxTokens: 250,
    attempts: 2,
    timeoutMs: 15_000,
    validate: (raw) => {
      const r = (raw && typeof raw === 'object' ? (raw as { reason?: unknown }).reason : null);
      const text = typeof r === 'string' ? Array.from(r.replace(/\s+/g, ' ').trim()).slice(0, PILL_REASON_MAX).join('') : '';
      if (!text) throw new Error('Invalid pill reason');
      return text;
    },
    client: deps.client,
  });
  if (db) {
    try {
      await db.prepare(
        'INSERT OR REPLACE INTO lesson_answer_checks (hash, version, exercise_type, verdict, check_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).bind(hash, PILL_REASON_VERSION, `pill_reason:${input.surface}`, pill, JSON.stringify({ reason }), new Date().toISOString()).run();
    } catch (error) {
      console.warn('[pill-reason] cache write failed:', error instanceof Error ? error.message : error);
    }
  }
  return { reason, cached: false };
}
