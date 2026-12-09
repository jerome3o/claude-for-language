/**
 * 「我没说出口的话」: Claude turns what she wanted to say (her words, usually Chinese) into what a person in
 * Spain would naturally say — one Castilian Spanish sentence she can actually get out — plus the Chinese
 * prompt of its speaking card and a short Chinese explanation. `structuredCall` (forced tool, thinking off,
 * validated against the Spanish card standard's HARD rules, retried with the reason), SONNET_MODEL.
 *
 * E2E_TEST_MODE: the stand-in is checked FIRST — a fixed sentence, no model call.
 */
import type { Env } from '../../../types';
import { structuredCall, StructuredCallError } from '../../structured-call';
import { SONNET_MODEL } from '../../models';
import { ES_CARD_STANDARD, esCardTextProblems } from '@shared/es/standard';

export interface CaptureAnswer {
  /** The natural Castilian Spanish she can say (the note's `hanzi`). */
  spanish: string;
  /** The speaking card's front: what she wanted to say, in short clean Chinese (the note's `english`). */
  meaning: string;
  /** 2–5 short lines in Chinese (the note's `fun_facts`). */
  explanation: string;
}

export type CaptureWriter = (text: string) => Promise<CaptureAnswer>;

const HAN = /[㐀-䶿一-鿿豈-﫿]/;
const MAX_SPANISH_CHARS = 160;

const TOOL = {
  name: 'write_spanish_version',
  description: 'The natural Castilian Spanish version of what the learner wanted to say, for her speaking card.',
  input_schema: {
    type: 'object' as const,
    properties: {
      spanish: {
        type: 'string',
        description: 'What a person in Spain would naturally say here: ONE sentence (two very short ones at most), Castilian Spanish, A2–B1, sayable aloud. No alternatives, brackets, slashes or quotes.',
      },
      meaning: {
        type: 'string',
        description: 'The speaking card\'s prompt in simplified Chinese: what she wanted to say, short and clean (her meaning, not a word-for-word gloss of the Spanish), at most ~30 characters.',
      },
      explanation: {
        type: 'string',
        description: 'In simplified Chinese, 2–5 short plain lines: the key words and the structure that carries the meaning, tú or usted and why, and one other natural way to say it in Spain when there is one.',
      },
    },
    required: ['spanish', 'meaning', 'explanation'],
  },
};

const SYSTEM = `${ES_CARD_STANDARD}

# What I couldn't say (我没说出口的话)

Today, somewhere in Spain, the learner wanted to say something and couldn't get it out. She noted it in her own words — usually Chinese, sometimes mixed with Spanish or English, sometimes a situation rather than a sentence ("想跟药剂师说我对青霉素过敏"). You give her what a person in Spain would naturally SAY there, so she can say it next time.

- spanish: ONE natural spoken sentence (two very short ones at most) she can get out at A2–B1: everyday words, no rare tenses, no literary turns. Castilian usage (vale, el móvil, el piso, vosotros). Pick tú or usted as the situation needs (a doctor, an official, a shop assistant she doesn't know: usted; a friend, a colleague, a neighbour her age: tú). If her note is a situation, write the sentence she would say in it. If her note already has Spanish, keep what is right and fix the rest. Write it as she would say it — first person, the real names of things in Spain (el centro de salud, la cita previa, el casero), no placeholders.
- It is the card's Spanish side, so the card standard's HARD rules apply: one clean form, no slashes / brackets / quotes / ellipses, no Chinese, ¿ ? and ¡ ! both marks, a full sentence ends with . ? or !
- meaning: the card's Chinese side — what she wanted to say, short and clean, so that seeing it she knows exactly what to say in Spanish.
- explanation: in Chinese, 2–5 short plain lines, no heading: the key words and the structure that carries it, why tú / usted, one other natural way to say it in Spain if there is one. Spanish words inside it are written in Spanish.

Her note is private and personal: use it only to write this card. Answer only with the write_spanish_version tool.`;

export function validateCaptureAnswer(raw: unknown): CaptureAnswer {
  const o = (raw ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof o[k] === 'string' ? (o[k] as string).replace(/[ \t]+/g, ' ').trim() : '');
  const answer: CaptureAnswer = { spanish: str('spanish'), meaning: str('meaning'), explanation: str('explanation') };
  const problems = esCardTextProblems({ spanish: answer.spanish, meaning: answer.meaning }).map((p) => p.message);
  if ([...answer.spanish].length > MAX_SPANISH_CHARS) problems.push(`the Spanish is ${[...answer.spanish].length} characters: keep it to one sayable sentence (at most ${MAX_SPANISH_CHARS})`);
  if (!answer.explanation) problems.push('the explanation is empty');
  else if (!HAN.test(answer.explanation)) problems.push('the explanation must be in Chinese');
  if (problems.length) throw new Error(problems.join('; '));
  return answer;
}

/** The E2E stand-in (and the shape every real answer has). Her words become the card's prompt when they are Chinese. */
export function fakeCaptureAnswer(text: string): CaptureAnswer {
  const t = text.replace(/\s+/g, ' ').trim();
  return {
    spanish: 'Perdone, ¿me lo puede repetir más despacio?',
    meaning: HAN.test(t) ? [...t].slice(0, 30).join('') : '（测试）我想说的话',
    explanation: 'Perdone = 不好意思（用 usted，对陌生人）。\n¿me lo puede repetir? = 您能再说一遍吗？\nmás despacio = 慢一点。',
  };
}

function modelWriter(env: Env): CaptureWriter {
  return (text) =>
    structuredCall({
      apiKey: env.ANTHROPIC_API_KEY!,
      model: SONNET_MODEL,
      system: SYSTEM,
      user: JSON.stringify({ what_she_wanted_to_say: text }),
      tool: TOOL,
      maxTokens: 1000,
      validate: validateCaptureAnswer,
      repair: (err) => (err instanceof Error ? `That answer breaks the rules: ${err.message}. Write it again.` : null),
      timeoutMs: 40_000,
    });
}

/** Which writer runs: the E2E stand-in first, then Claude when there is a key, else none. */
export function captureWriter(env: Env): CaptureWriter | null {
  if (env.E2E_TEST_MODE === 'true') return async (text) => fakeCaptureAnswer(text);
  if (!env.ANTHROPIC_API_KEY) return null;
  return modelWriter(env);
}

export { StructuredCallError };
