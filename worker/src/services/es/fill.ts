/**
 * Claude fills the fields of a Spanish card the learner left empty (POST /api/es/notes; docs/
 * SPANISH_APP.md "Notes"): the Chinese meaning, the Chinese explanation, a short Spain-life
 * example sentence and its translation — written to ES_CARD_STANDARD (shared/es/standard.ts)
 * through `structuredCall` (forced tool, thinking off, validated against the HARD rules,
 * retried with the reason). What the learner typed is kept as she typed it.
 *
 * E2E_TEST_MODE: the stand-in is checked FIRST — a fixed card, no model call.
 */
import type { Env } from '../../types';
import { structuredCall, StructuredCallError } from '../structured-call';
import { SONNET_MODEL } from '../models';
import { ES_CARD_STANDARD, esCardTextProblems } from '@shared/es/standard';
import type { EsNoteInput } from '../content/es-notes';

export interface EsCardDraft {
  spanish: string;
  meaning?: string | null;
  explanation?: string | null;
  sentence?: string | null;
  sentence_translation?: string | null;
}

interface FilledCard {
  meaning: string;
  explanation: string;
  sentence: string;
  sentence_translation: string;
}

/** Does the draft need Claude (a required or wanted field is empty)? */
export function esDraftNeedsFill(draft: EsCardDraft): boolean {
  return !draft.meaning?.trim() || !draft.explanation?.trim() || !draft.sentence?.trim();
}

const FILL_TOOL = {
  name: 'write_spanish_card',
  description: 'The Spanish flashcard, every field written to the Spanish card standard.',
  input_schema: {
    type: 'object' as const,
    properties: {
      meaning: { type: 'string', description: 'The meaning in simplified Chinese: one clear meaning.' },
      explanation: { type: 'string', description: 'The explanation in simplified Chinese, 3–6 short plain lines.' },
      sentence: { type: 'string', description: 'One short natural Spanish sentence (Spain, A2) using the word.' },
      sentence_translation: { type: 'string', description: 'The sentence in simplified Chinese.' },
    },
    required: ['meaning', 'explanation', 'sentence', 'sentence_translation'],
  },
};

function validateFill(raw: unknown): FilledCard {
  const o = (raw ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof o[k] === 'string' ? (o[k] as string).trim() : '');
  const card: FilledCard = {
    meaning: str('meaning'),
    explanation: str('explanation'),
    sentence: str('sentence'),
    sentence_translation: str('sentence_translation'),
  };
  if (!card.explanation) throw new Error('explanation is empty');
  const problems = esCardTextProblems({ meaning: card.meaning, explanation: card.explanation, sentence_clue: card.sentence, sentence_clue_translation: card.sentence_translation });
  if (!card.sentence) problems.push({ field: 'sentence_clue', message: 'the example sentence is empty' });
  if (problems.length) throw new Error(problems.map((p) => p.message).join('; '));
  return card;
}

/** The E2E stand-in (and the shape every real answer has). */
export function fakeEsFill(draft: EsCardDraft): FilledCard {
  return {
    meaning: '（测试）释义',
    explanation: `${draft.spanish.trim()}：测试用的解释。`,
    sentence: `Hoy uso ${draft.spanish.trim()} en casa.`,
    sentence_translation: '今天我在家用它。',
  };
}

export type FillFn = (draft: EsCardDraft) => Promise<FilledCard>;

function modelFill(env: Env): FillFn {
  return (draft) => structuredCall({
    apiKey: env.ANTHROPIC_API_KEY!,
    model: SONNET_MODEL,
    system: `${ES_CARD_STANDARD}\n\nYou write the missing fields of ONE Spanish flashcard for this learner. The card's Spanish text is fixed as given. A field the learner already wrote (meaning, sentence) is returned exactly as she wrote it; write the rest. Answer only with the write_spanish_card tool.`,
    user: JSON.stringify({
      spanish: draft.spanish.trim(),
      ...(draft.meaning?.trim() ? { meaning: draft.meaning.trim() } : {}),
      ...(draft.sentence?.trim() ? { sentence: draft.sentence.trim() } : {}),
    }),
    tool: FILL_TOOL,
    maxTokens: 1200,
    validate: validateFill,
    repair: (err) => (err instanceof Error ? `That card breaks the standard: ${err.message}. Write it again.` : null),
    timeoutMs: 30_000,
  });
}

/** Which filler runs: the E2E stand-in first, then Claude when there is a key, else none. */
export function esFiller(env: Env): FillFn | null {
  if (env.E2E_TEST_MODE === 'true') return async (draft) => fakeEsFill(draft);
  if (!env.ANTHROPIC_API_KEY) return null;
  return modelFill(env);
}

/**
 * The learner's draft with its empty fields filled. What she gave wins (a sentence she wrote
 * keeps her translation, or Claude's when she gave none).
 */
export async function fillEsDraft(draft: EsCardDraft, fill: FillFn): Promise<EsNoteInput> {
  const filled = await fill(draft);
  const ownSentence = draft.sentence?.trim();
  return {
    spanish: draft.spanish.trim(),
    meaning: draft.meaning?.trim() || filled.meaning,
    explanation: draft.explanation?.trim() || filled.explanation,
    sentence: ownSentence || filled.sentence,
    sentence_translation: ownSentence ? draft.sentence_translation?.trim() || (ownSentence === filled.sentence ? filled.sentence_translation : null) : filled.sentence_translation,
  };
}

export { StructuredCallError };
