/**
 * 情景对话 — "结束": the correction summary of a role-play (docs/SPANISH_APP.md). One `structuredCall`
 * (forced tool, thinking off, validated, retried with the reason, the last attempt on Haiku): what she
 * said that a person in Spain would say differently, the natural Castilian version, its meaning and
 * why — in Chinese. Every `better` passes the Spanish card standard (shared/es/roleplay.ts
 * `validateEsRolePlaySummary`), so "＋ 加成口语卡片" (POST /api/es/notes) takes it as it is.
 *
 * E2E_TEST_MODE: the stand-in is checked FIRST — a fixed summary built from her first line.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { Env } from '../../../types';
import { structuredCall } from '../../structured-call';
import { SONNET_MODEL } from '../../models';
import { ES_ERROR_TAGS, ES_ERROR_TAG_GUIDE } from '@shared/es/errors';
import { esRolePlayScenario, ES_ROLEPLAY_CUSTOM_ID, ES_ROLEPLAY_MAX_CORRECTIONS, validateEsRolePlaySummary, type EsRolePlayContext, type EsRolePlaySummary } from '@shared/es/roleplay';
import type { StoredLine } from './turn';

const SUMMARY_TOOL = {
  name: 'write_roleplay_feedback',
  description: 'The feedback on her Spanish in this role-play, for a Chinese speaker: what to say better, in natural Castilian Spanish, explained in simplified Chinese.',
  input_schema: {
    type: 'object' as const,
    properties: {
      overall: { type: 'string', description: 'One or two warm, concrete sentences in simplified Chinese: what went well and the one thing to work on.' },
      corrections: {
        type: 'array',
        maxItems: ES_ROLEPLAY_MAX_CORRECTIONS,
        description: `At most ${ES_ROLEPLAY_MAX_CORRECTIONS}, the most useful first.`,
        items: {
          type: 'object',
          properties: {
            said: { type: 'string', description: 'Her words exactly as transcribed (the part that needs changing). Empty string for a useful phrase for this situation that she did not use.' },
            better: {
              type: 'string',
              description:
                'What a person in Spain would naturally say instead: Castilian Spanish, correct accents, ñ and ¿ ¡. One clean form for a flashcard: no slashes, brackets, quotes or ellipses, no Chinese.',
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

const SUMMARY_SYSTEM = `You are a kind, precise Spanish teacher (Castilian Spanish, Spain) for a native Chinese speaker who lives in Spain. She has just finished a spoken role-play in the app; her lines came from speech recognition. Give her the feedback she will learn from.

- Pick what matters most for being understood and sounding natural in Spain: wrong words, gender / agreement, ser / estar, verb forms, missing polite formulas, Chinese words she used because she lacked the Spanish (give the Spanish), and phrasing that is correct but not what people in Spain say. Skip punctuation, capital letters and accents that are only transcription artefacts, and small things that don't matter.
- Her lines come from SPEECH RECOGNITION, which often mishears an A2 accent (a similar-sounding word, a dropped small word, a wrong ending, a word in the wrong language). Words marked [recognizer unsure: …] may not be what she said. Never present a possible recognition error as her mistake: for such an item, or whenever you are not sure she really said it that way, start "why" with 我们听到的是「her words」 and explain gently (e.g. 我们听到的是「un cita」——如果你说的是 una cita 就对了：cita 是阴性。). Prefer leaving out an item that rests only on an unsure word.
- For each item: her words ("said") as transcribed, the natural Castilian version ("better") — a whole short sentence or phrase she can say next time, fit for a flashcard — its meaning and why, in simplified Chinese.
- If she did well, keep the list short; you may add one or two useful phrases for this situation she didn't use (said = "").
- "tag": the kind of mistake (ser_estar, por_para, articles, gender_agreement, verb_tense, preposition or other) — they are counted for her, so pick the main one honestly.
- "overall": one or two warm, concrete sentences in simplified Chinese.
Answer only with the write_roleplay_feedback tool.`;

/** The transcript as the summary reads it. */
export function esRolePlayTranscript(ctx: EsRolePlayContext, stored: readonly StoredLine[]): string {
  const scenario = ctx.scenario_id === ES_ROLEPLAY_CUSTOM_ID ? null : esRolePlayScenario(ctx.scenario_id);
  const head = scenario ? `Scene: ${scenario.situation} The other person: ${scenario.ai_role}. Her goal: ${scenario.goal}.` : `Scene (her own words): ${ctx.custom ?? ''}`;
  const lines = stored
    .filter((m) => !m.status && (!m.content_type || m.content_type === 'text') && m.content.trim())
    .map((m) => {
      const unsure = m.role === 'user' && m.unsure?.length ? ` [recognizer unsure: ${m.unsure.map((u) => `"${u}"`).join(', ')}]` : '';
      return `${m.role === 'user' ? 'HER' : 'OTHER'}: ${m.content.trim()}${unsure}`;
    });
  return `${head}\nHer level: ${ctx.level}\n\nTHE CONVERSATION\n${lines.join('\n')}`;
}

/** The E2E stand-in (and the shape every real answer has). */
export function fakeEsRolePlaySummary(stored: readonly StoredLine[]): EsRolePlaySummary {
  const first = stored.find((m) => m.role === 'user' && m.content.trim())?.content.trim() ?? '';
  return {
    overall: '（测试）说得很清楚，继续加油！下次试试更礼貌的说法。',
    corrections: [
      { said: first, better: 'Quería pedir cita con mi médico de cabecera', meaning: '我想约我的家庭医生', why: '（测试）用 quería 比 quiero 更礼貌。', tag: 'verb_tense' },
      { said: '', better: '¿Me lo puede repetir, por favor?', meaning: '您能再说一遍吗？', why: '（测试）没听懂时很有用的一句话。', tag: 'other' },
    ],
  };
}

export async function summarizeEsRolePlay(env: Env, ctx: EsRolePlayContext, stored: readonly StoredLine[], client?: Pick<Anthropic, 'messages'>): Promise<EsRolePlaySummary> {
  if (env.E2E_TEST_MODE === 'true' && !client) return fakeEsRolePlaySummary(stored);
  return structuredCall({
    apiKey: env.ANTHROPIC_API_KEY ?? '',
    model: SONNET_MODEL,
    system: SUMMARY_SYSTEM,
    user: esRolePlayTranscript(ctx, stored),
    tool: SUMMARY_TOOL,
    maxTokens: 2500,
    validate: validateEsRolePlaySummary,
    repair: (err) => (err instanceof Error ? `That feedback can't be used as it is: ${err.message}. Write it again.` : null),
    timeoutMs: 40_000,
    ...(client ? { client } : {}),
  });
}
