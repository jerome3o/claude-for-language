/**
 * 一分钟独白 — Claude's feedback on one monologue (docs/SPANISH_APP.md "一分钟独白"). One `structuredCall` (forced
 * tool, thinking off, validated, retried with the reason, the last attempt on Haiku) over what speech recognition
 * heard → `{ overall, corrections: [{ said, better, meaning, why, tag }] }` in Chinese, every `better` a text the
 * Spanish card standard accepts (so "＋ 加成口语卡片" takes it as it is), every item tagged with the error taxonomy
 * (shared/es/errors.ts). The fluency indicator is NOT asked of the model: it is computed (shared/es/monologue.ts).
 *
 * E2E_TEST_MODE: the stand-in is checked FIRST — a fixed feedback built from her first words.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { Env } from '../../../types';
import { structuredCall } from '../../structured-call';
import { SONNET_MODEL } from '../../models';
import { ES_ERROR_TAGS, ES_ERROR_TAG_GUIDE } from '@shared/es/errors';
import { ES_MONOLOGUE_MAX_CORRECTIONS, validateEsMonologueFeedback, type EsMonologueFeedback, type EsMonologueTopic } from '@shared/es/monologue';

const FEEDBACK_TOOL = {
  name: 'write_monologue_feedback',
  description: 'The feedback on her one-minute spoken monologue in Spanish, for a Chinese speaker: what to say better, in natural Castilian Spanish, explained in simplified Chinese.',
  input_schema: {
    type: 'object' as const,
    properties: {
      overall: { type: 'string', description: 'One or two warm, concrete sentences in simplified Chinese: what went well and the one thing to work on.' },
      corrections: {
        type: 'array',
        maxItems: ES_MONOLOGUE_MAX_CORRECTIONS,
        description: `At most ${ES_MONOLOGUE_MAX_CORRECTIONS}, the most useful first.`,
        items: {
          type: 'object',
          properties: {
            said: { type: 'string', description: 'Her words exactly as transcribed (only the part that needs changing). Empty string for a useful phrase for this topic that she did not use.' },
            better: {
              type: 'string',
              description: 'What a person in Spain would naturally say instead: Castilian Spanish, correct accents, ñ and ¿ ¡. One clean form for a flashcard: no slashes, brackets, quotes or ellipses, no Chinese.',
            },
            meaning: { type: 'string', description: 'What `better` means, in simplified Chinese (short).' },
            why: { type: 'string', description: 'Why, in simplified Chinese: one or two short plain lines (the rule, or why it sounds more natural). Spanish words stay in Spanish.' },
            tag: { type: 'string', enum: [...ES_ERROR_TAGS], description: ES_ERROR_TAG_GUIDE },
          },
          required: ['said', 'better', 'meaning', 'why', 'tag'],
        },
      },
    },
    required: ['overall', 'corrections'],
  },
};

const FEEDBACK_SYSTEM = `You are a kind, precise Spanish teacher (Castilian Spanish, Spain) for a native Chinese speaker (level A2–B1) who lives in Spain. She has just talked for about a minute on a topic of the day; her words came from speech recognition. Give her the feedback she will learn from.

- Pick what matters most for being understood and sounding natural in Spain: wrong words, ser / estar, por / para, missing or wrong articles, gender and agreement, verb tense and conjugation (indefinido vs imperfecto, person endings), prepositions, Chinese words she used because she lacked the Spanish (give the Spanish), and phrasing that is correct but not what people in Spain say. Skip punctuation, capital letters and accents that are only transcription artefacts, hesitations (eh, mmm) and small things that don't matter.
- Her words come from SPEECH RECOGNITION, which often mishears an A2 accent (a similar-sounding word, a dropped small word, a wrong ending, a word in the wrong language). Words marked [recognizer unsure: …] may not be what she said. Never present a possible recognition error as her mistake: for such an item, or whenever you are not sure she really said it that way, start "why" with 我们听到的是「her words」 and explain gently (e.g. 我们听到的是「un cita」——如果你说的是 una cita 就对了：cita 是阴性。). Prefer leaving out an item that rests only on an unsure word.
- For each item: her words ("said") as transcribed, the natural Castilian version ("better") — a whole short sentence or phrase she can say next time, fit for a flashcard — its meaning and why, in simplified Chinese, and its "tag" (the kind of mistake: they are counted for her, so pick the main one honestly).
- If she did well, keep the list short; you may add one or two useful phrases for this topic she didn't use (said = "", tag = other).
- "overall": one or two warm, concrete sentences in simplified Chinese about her Spanish (not about speed: the app measures fluency itself).
Answer only with the write_monologue_feedback tool.`;

/** What the model reads: the topic, her level, and what was heard (with the unsure spans). */
export function esMonologuePrompt(topic: EsMonologueTopic, transcript: string, unsure: readonly string[]): string {
  const marks = unsure.length ? `\n[recognizer unsure: ${unsure.map((u) => `"${u}"`).join(', ')}]` : '';
  return `Topic of the day: ${topic.es} (${topic.zh})\nHer level: ${topic.level}\n\nWHAT SHE SAID (speech recognition)\n${transcript.trim()}${marks}`;
}

/** The E2E stand-in (and the shape every real answer has). */
export function fakeEsMonologueFeedback(transcript: string): EsMonologueFeedback {
  const heard = transcript.trim().split(/[.!?¿¡]/u)[0]?.trim().slice(0, 80) ?? '';
  // Never the same as the better version (the validation refuses an item that changes nothing).
  const first = heard.toLowerCase() === 'fui a la playa con mis amigas' ? '' : heard;
  return validateEsMonologueFeedback({
    overall: '（测试）意思说得很清楚，继续加油！注意名词的阴阳性。',
    corrections: [
      { said: first || 'fui a la playa con mi amigas', better: 'Fui a la playa con mis amigas', meaning: '我和朋友们去了海滩', why: '（测试）amigas 是复数，要用 mis。', tag: 'gender_agreement' },
      { said: 'estuve muy bien el sábado', better: 'El sábado lo pasé muy bien', meaning: '星期六我过得很开心', why: '（测试）“过得开心”说 pasarlo bien。', tag: 'other' },
      { said: '', better: 'Me lo pasé genial', meaning: '我玩得特别开心', why: '（测试）口语里很常用的一句。', tag: 'other' },
    ],
  });
}

export async function esMonologueFeedback(
  env: Env,
  topic: EsMonologueTopic,
  transcript: string,
  unsure: readonly string[],
  client?: Pick<Anthropic, 'messages'>,
): Promise<EsMonologueFeedback> {
  if (env.E2E_TEST_MODE === 'true' && !client) return fakeEsMonologueFeedback(transcript);
  return structuredCall({
    apiKey: env.ANTHROPIC_API_KEY ?? '',
    model: SONNET_MODEL,
    system: FEEDBACK_SYSTEM,
    user: esMonologuePrompt(topic, transcript, unsure),
    tool: FEEDBACK_TOOL,
    maxTokens: 2500,
    validate: validateEsMonologueFeedback,
    repair: (err) => (err instanceof Error ? `That feedback can't be used as it is: ${err.message}. Write it again.` : null),
    // Bounded: two attempts of ≤ 45 s, no SDK retry — the phone waits for this answer (its read timeout is 180 s) and
    // the row's claim (5 min) outlives it.
    attempts: 2,
    maxRetries: 0,
    timeoutMs: 45_000,
    ...(client ? { client } : {}),
  });
}
