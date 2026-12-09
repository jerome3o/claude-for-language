/**
 * 情景对话 — one role-play line (docs/SPANISH_APP.md "情景对话 voice role-play"): Claude's next line
 * through the claude-agent harness (`runClaudeTurn`, context `es_roleplay`), then spoken by her es-ES
 * voice. Synchronous on purpose: the app is waiting with "对方在想…", and the line + its audio come back
 * in ONE response — no pending row, no polling, no second request for the clip.
 *
 * Latency budget (her phone in Spain, a good connection): the transcript is ready on the phone when she
 * lets go (Soniox streams while she talks) → this request: D1 ~50 ms, Claude (Sonnet, thinking off,
 * ≤ 300 tokens, one round) ~1–2 s, Azure es-ES ~0.3–0.8 s → the audio starts ≈ 2–3.5 s after she stops.
 *
 * E2E_TEST_MODE: the stand-in model is checked FIRST (`fakeEsRolePlayClient`), and the clip is a
 * silent MP3 (speech.ts).
 */
import Anthropic from '@anthropic-ai/sdk';
import type { Env } from '../../../types';
import { runClaudeTurn } from '../../claude-agent';
import { esRolePlayTurns } from '../../claude-agent/contexts/es-roleplay';
import type { EsRolePlayContext } from '@shared/es/roleplay';

/** The stand-in's lines, in turn: the opener, then one per learner turn (the last repeats). */
export const FAKE_ES_ROLEPLAY_LINES: readonly string[] = [
  'Buenos días. ¿En qué le puedo ayudar?',
  'Vale. ¿Me dice su nombre y su fecha de nacimiento, por favor?',
  'Perfecto. Tiene cita el jueves a las diez. ¿Le viene bien?',
  'Muy bien. Hasta el jueves, que se mejore.',
];

/**
 * The E2E stand-in model: `messages.create` answers the next scripted line (by how many of her turns
 * the request carries), as the real model would — one text block, end_turn.
 */
export function fakeEsRolePlayClient(): Pick<Anthropic, 'messages'> {
  const create = async (params: Anthropic.MessageCreateParamsNonStreaming) => {
    const learnerTurns = params.messages.filter((m) => m.role === 'user').length - 1;
    const line = FAKE_ES_ROLEPLAY_LINES[Math.min(Math.max(0, learnerTurns), FAKE_ES_ROLEPLAY_LINES.length - 1)];
    return {
      id: 'msg_e2e',
      type: 'message',
      role: 'assistant',
      model: 'e2e-fake-model',
      stop_reason: 'end_turn',
      stop_sequence: null,
      content: [{ type: 'text', text: line, citations: null }],
      usage: { input_tokens: 0, output_tokens: 0 },
    } as unknown as Anthropic.Message;
  };
  return { messages: { create } } as unknown as Pick<Anthropic, 'messages'>;
}

/** A spoken line must come quickly or not at all: one SDK retry, a short timeout (the app says 再试一次). */
export const ES_ROLEPLAY_MODEL_TIMEOUT_MS = 20_000;

/** Which model answers: the E2E stand-in FIRST, else the real one (null = Claude isn't set up). */
export function esRolePlayClient(env: Pick<Env, 'E2E_TEST_MODE' | 'ANTHROPIC_API_KEY'>): Pick<Anthropic, 'messages'> | null {
  if (env.E2E_TEST_MODE === 'true') return fakeEsRolePlayClient();
  return env.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: ES_ROLEPLAY_MODEL_TIMEOUT_MS, maxRetries: 1 }) : null;
}

export interface StoredLine {
  role: 'user' | 'assistant';
  content: string;
  content_type?: string;
  status?: string | null;
  /** Her turn: the spans speech recognition was unsure of. */
  unsure?: string[];
}

/**
 * Claude's next line: the stored conversation (+ her new turn, when there is one — none = Claude
 * opens the scene) through the harness. Throws the model's errors as they come (the route answers
 * 503 retryable / 502).
 */
export async function nextEsRolePlayLine(
  env: Env,
  userId: string,
  threadId: string,
  ctx: EsRolePlayContext,
  stored: readonly StoredLine[],
  said: string | null,
  client: Pick<Anthropic, 'messages'>,
): Promise<string> {
  const turns = esRolePlayTurns([...stored, ...(said ? [{ role: 'user' as const, content: said }] : [])]);
  const out = await runClaudeTurn(
    env,
    { kind: 'es_roleplay', scenario_id: ctx.scenario_id, level: ctx.level, ...(ctx.custom ? { custom: ctx.custom } : {}) },
    { userId, turns, threadId },
    { client, inline: true },
  );
  return out.answer;
}
