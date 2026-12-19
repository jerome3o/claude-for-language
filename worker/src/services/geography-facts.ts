/**
 * 🗺️ China map — Round 3's fact check (docs/GEOGRAPHY.md "Round 3"): what he said about a place (Chinese or English,
 * as typed or transcribed) is split into claims and each judged about THAT place on general knowledge — accurate /
 * inaccurate (+ a one-line correction) / unsure — matched to a listed fact where it says the same thing. One
 * `structuredCall` (forced tool, thinking off, SONNET_MODEL, the last attempt on HAIKU_MODEL), validated by
 * `cleanGeoFactCheck`. E2E_TEST_MODE: the deterministic stand-in `fakeGeoFactCheck`, checked FIRST.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { Env } from '../types';
import { structuredCall } from './structured-call';
import { HAIKU_MODEL, SONNET_MODEL } from './models';
import {
  CHINA_MAP, GEO_CLAIM_VERDICTS, GEO_FACT_CLAIMS_MAX, GEO_FACT_TEXT_MAX, cleanGeoFactCheck, fakeGeoFactCheck, geoFactsOf,
  type GeoFactCheck,
} from '../../../shared/geography';

export const GEO_FACT_SYSTEM = `You check what a learner of Chinese says about a place in China, for a geography game.

He was asked to say a few things he knows about one province-level place (its capital, abbreviation, language or dialect, peoples, economy and companies, history, food, geography). He may answer in Chinese or English; Chinese often comes from speech recognition, so read past small transcription slips (a wrong homophone character) and judge what he meant.

Split his answer into separate factual claims about the place (at most ${GEO_FACT_CLAIMS_MAX}; ignore filler, greetings and repeats). For each claim:
- verdict "accurate": true of THIS place by well-established general knowledge — not only the facts listed; any true fact counts, worded any way.
- verdict "inaccurate": false of this place (e.g. the wrong capital, a dish or landmark from another province). Give a one-line correction in plain English.
- verdict "unsure": too vague to judge, a matter of opinion, or something you cannot verify with confidence. Never guess.
- fact_id: the id of the listed fact that says the same thing, if one does; otherwise an empty string.
- claim: the claim restated as one short English sentence; quote: his own words for it.

Be fair and kind but strict about facts: a claim about a different place is inaccurate. Report results only with the record_fact_check tool.`;

const TOOL: { name: string; description: string; input_schema: Anthropic.Tool.InputSchema } = {
  name: 'record_fact_check',
  description: 'Record each claim he made about the place and its verdict.',
  input_schema: {
    type: 'object',
    properties: {
      claims: {
        type: 'array',
        maxItems: GEO_FACT_CLAIMS_MAX,
        items: {
          type: 'object',
          properties: {
            claim: { type: 'string', description: 'The claim as one short English sentence.' },
            quote: { type: 'string', description: 'His own words for it.' },
            verdict: { type: 'string', enum: [...GEO_CLAIM_VERDICTS] },
            correction: { type: 'string', description: 'One line, for an inaccurate claim; otherwise an empty string.' },
            fact_id: { type: 'string', description: 'The id of the listed fact it matches, or an empty string.' },
          },
          required: ['claim', 'quote', 'verdict', 'correction', 'fact_id'],
        },
      },
    },
    required: ['claims'],
  },
};

export function geoFactPrompt(region: string, text: string): string {
  const r = CHINA_MAP.regions.find((x) => x.id === region);
  const facts = geoFactsOf(region);
  return [
    `The place: ${r?.hanzi ?? region} (${r?.full ?? ''}, ${r?.english ?? region}).`,
    '',
    'Facts we teach about it (id: Chinese — English):',
    ...facts.map((f) => `- ${f.id}: ${f.zh} — ${f.en}`),
    '',
    'What he said:',
    `"""${text.slice(0, GEO_FACT_TEXT_MAX)}"""`,
  ].join('\n');
}

export class GeoFactCheckInputError extends Error {}

/** Checks his text about `region` (a GeoFactCheckInputError for an unknown place / empty text; StructuredCallError when the model fails). */
export async function checkGeoFacts(
  env: Pick<Env, 'ANTHROPIC_API_KEY' | 'E2E_TEST_MODE'>,
  region: string,
  text: string,
  deps: { client?: Pick<Anthropic, 'messages'>; sleep?: (ms: number) => Promise<void> } = {},
): Promise<GeoFactCheck> {
  const facts = geoFactsOf(region);
  if (facts.length === 0) throw new GeoFactCheckInputError('No facts for that place');
  const said = text.replace(/\s+/g, ' ').trim().slice(0, GEO_FACT_TEXT_MAX);
  if (!said) throw new GeoFactCheckInputError('Say or type something about the place first');
  if (env.E2E_TEST_MODE === 'true' && !deps.client) return fakeGeoFactCheck(region, said);
  return structuredCall({
    apiKey: env.ANTHROPIC_API_KEY ?? '',
    model: SONNET_MODEL,
    fallbackModel: HAIKU_MODEL,
    system: GEO_FACT_SYSTEM,
    user: geoFactPrompt(region, said),
    tool: TOOL,
    maxTokens: 1500,
    timeoutMs: 40_000,
    cacheSystem: true,
    validate: (raw) => cleanGeoFactCheck(raw, facts.map((f) => f.id)),
    repair: (error) => (error instanceof Error ? `That answer was refused: ${error.message}. Call record_fact_check again with a valid answer.` : null),
    client: deps.client,
    sleep: deps.sleep,
  });
}
