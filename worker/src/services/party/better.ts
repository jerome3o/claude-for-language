/**
 * 🎬 Bad subtitles — "What I said", for him, after a round (docs/PARTY_GAMES.md): what his Chinese meant in normal English
 * and ONE better way to say it. One small structured call per round, asked for by his phone at the reveal and never
 * waited for; the family's phones never see it. Pinyin is the app's own, never the model's. E2E_TEST_MODE → `fakeBetter` FIRST.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { BetterLine } from '@shared/party';
import { appPinyin } from '../answer-check';
import { SONNET_MODEL } from '../models';
import { structuredCall } from '../structured-call';

export interface SaidRound {
  /** The secret he described. */
  zh: string;
  en: string;
  lines: string[];
}

const SYSTEM = `A learner of Chinese played a party game: they had to describe a secret thing out loud in Chinese, without naming it, while their family guessed. You get the secret and a live speech-to-text transcript of what they said (it may hold small recognition mistakes, restarts and fillers).

Answer with the "better" tool:
- english: what they said, as one or two natural English sentences. Mend the grammar, keep the meaning; ignore fillers, restarts and obvious recognition mistakes.
- better_zh: ONE better way to say the same thing in simple, natural spoken Mandarin a learner at this level could really use: one or two short sentences, simplified characters, Chinese punctuation only, no Latin letters, no brackets or slashes. Keep their idea and as many of their words as you can. If what they said was already good, give it back cleaned up.
- tip: one short, friendly sentence in English about the single most useful change ("Use … for …"). Quote Chinese words when you need to. No praise padding, no grammar jargon.`;

const TOOL: { name: string; description: string; input_schema: Anthropic.Tool.InputSchema } = {
  name: 'better',
  description: 'What the learner said and one better way to say it.',
  input_schema: {
    type: 'object',
    properties: { english: { type: 'string' }, better_zh: { type: 'string' }, tip: { type: 'string' } },
    required: ['english', 'better_zh', 'tip'],
  },
};

const line = (x: unknown, max: number) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function readBetter(input: unknown): BetterLine {
  const o = (input ?? {}) as Record<string, unknown>;
  const english = line(o.english, 400);
  const better_zh = line(o.better_zh, 200);
  const tip = line(o.tip, 300);
  if (!english || !tip) throw new Error('english and tip are required');
  if (!/\p{Script=Han}/u.test(better_zh) || /[A-Za-z()[\]/|]/.test(better_zh)) throw new Error('better_zh must be plain Chinese');
  return { english, better_zh, better_py: appPinyin(better_zh), tip };
}

export function fakeBetter(r: SaidRound): BetterLine {
  return readBetter({ english: 'This animal is very big and it has a long nose.', better_zh: '这种动物又大又高。', tip: `Test stand-in for ${r.lines.length} lines: 又…又… joins two things about it.` });
}

export async function betterWay(r: SaidRound, deps: { apiKey?: string; fake?: boolean; client?: Pick<Anthropic, 'messages'> }): Promise<BetterLine> {
  if (deps.fake) return fakeBetter(r);
  return structuredCall({
    apiKey: deps.apiKey ?? '',
    model: SONNET_MODEL,
    system: SYSTEM,
    user: `The secret: ${r.zh} (${r.en})\nWhat they said, line by line:\n${r.lines.map((l) => `- ${l}`).join('\n')}`,
    tool: TOOL,
    maxTokens: 600,
    attempts: 2,
    timeoutMs: 15_000,
    maxRetries: 0,
    validate: readBetter,
    client: deps.client,
  });
}
