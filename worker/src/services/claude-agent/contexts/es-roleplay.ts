/**
 * Context `es_roleplay` — 情景对话, the Spanish app's voice role-play (docs/SPANISH_APP.md "情景对话
 * voice role-play"; shared/es/roleplay.ts). An es account talks, push-to-talk, with someone in a scene
 * of life in Spain (the receptionist of the centro de salud, the landlord, the pharmacist…); Claude
 * answers in role, in Castilian Spanish, and its line is spoken by her es-ES voice.
 *
 * - Who may: the routes under /api/es (routes/es/roleplay.ts) — es accounts only (the /api/es gate) —
 *   and only on her own thread (store.ts `getEsRolePlayThread`). The provider reads nothing but the
 *   learner's own notes.
 * - load: a sample of the Spanish words and phrases she is studying (her own started notes;
 *   deterministic per user and day, so the learner block stays in the cache all day).
 * - persona: ES_ROLEPLAY_SYSTEM_PROMPT (static, the same for everyone — cached); learner: that sample
 *   (per user / day — cached); context block: the scene, the roles, her goal, the level (per thread).
 *   Nothing per request goes in the tools (there are none) or the static block.
 * - Model: `MODEL_POLICY.es_roleplay` (Sonnet, thinking off, a short budget): the line is spoken the
 *   moment it is written, so every token is latency.
 * - Tools: NONE — one round, in character. NEVER corrects during the conversation: the corrections come
 *   at "结束" (services/es/roleplay/summary.ts, structuredCall).
 */
import { esRolePlayScenario, cleanEsRolePlayReply, ES_ROLEPLAY_CUSTOM_ID, type EsRolePlayLevel } from '@shared/es/roleplay';
import { StructuredCallError } from '../../structured-call';
import { knownWordsSeed } from '../learner';
import type { ChatTurn, ContextOf, ContextProvider, ToolName } from '../types';

const NO_TOOLS: readonly ToolName[] = [];

/** Spanish words / phrases of hers in the learner block at most. */
export const ES_ROLEPLAY_PHRASES_MAX = 40;

/** The first turn when Claude speaks first (never stored; the persona knows it). */
export const ES_ROLEPLAY_OPENER = '(The role-play starts now. Open the scene with your first line, in character.)';

export const ES_ROLEPLAY_SYSTEM_PROMPT = `You are playing a part in a spoken Spanish role-play inside a language-learning app. The learner is a native Chinese speaker who lives in Spain and is practising speaking. The scene, who you play, who she plays, what she is trying to get done and her level are given below.

HOW TO PLAY:
- Stay in character the whole time. Speak ONLY Castilian Spanish as people in Spain speak it: Spain's words (el móvil, el ordenador, vale, el piso, coger el autobús), vosotros for a plural "you", tú or usted as your character naturally would with her.
- Your line is read aloud by a voice the moment you write it: write ONLY the words your character says. No stage directions, no emoji, no Markdown, no lists, no translations, no Chinese, no English, no notes to the learner.
- Keep each turn short: one to three short sentences, like a real person talking. Usually end with something she can answer (a question, a choice, a request).
- NEVER correct her, explain grammar or comment on her Spanish — the app gives her the corrections after the conversation. Her words come from speech recognition, so they may contain small errors or odd words: understand what she most likely meant and carry on, as a patient person would. If you truly cannot understand, ask as your character would (¿Perdona? ¿Me lo puedes repetir?).
- If she drops in a Chinese word because she doesn't know the Spanish, work out what she means from the scene and carry on; you may naturally use the Spanish word yourself in your answer — never translate it or point it out.
- Move the scene towards her goal with the practical questions your character would really ask (her name, a date, documents, symptoms, an amount, a price). Keep it realistic for Spain.
- When the scene reaches a natural end, close it in character with a friendly goodbye.
- The first message may only say the role-play starts: then open the scene with your first line, in character.`;

const LEVEL_RULES: Record<EsRolePlayLevel, string> = {
  A2: 'A2 — speak simply and clearly: short sentences (about 12 words or fewer), everyday words, mostly the present, the pretérito perfecto and ir a + infinitive, one question at a time. If she seems lost, say it again more simply, the way a patient person would — still in Spanish.',
  B1: 'B1 — speak naturally, as people in Spain really do at an everyday pace: common colloquial expressions (vale, pues, a ver, venga), the tenses people actually use, still short turns of one to three sentences.',
};

export interface EsRolePlayData {
  ctx: ContextOf<'es_roleplay'>;
  phrases: string[];
}

/** The scene block: situation, roles, goal, level — or her own situation (自定义). */
export function esRolePlaySystemBlock(ctx: ContextOf<'es_roleplay'>): string {
  const lines = ['THE ROLE-PLAY'];
  const scenario = ctx.scenario_id === ES_ROLEPLAY_CUSTOM_ID ? null : esRolePlayScenario(ctx.scenario_id);
  if (scenario) {
    lines.push(`Scene: ${scenario.situation}`);
    lines.push(`You play: ${scenario.ai_role}`);
    lines.push(`She plays: ${scenario.learner_role}`);
    lines.push(`Her goal: ${scenario.goal}`);
  } else {
    lines.push(`Scene, in her own words (it may be in Chinese — play it in Spanish, in Spain): ${ctx.custom ?? ''}`);
    lines.push('You play: the person she would really be talking to in that situation in Spain. She plays herself.');
  }
  lines.push(`Her level: ${LEVEL_RULES[ctx.level] ?? LEVEL_RULES.A2}`);
  return lines.join('\n');
}

/** The learner block: the Spanish she is studying, to use naturally when it fits. */
export function esPhrasesBlock(phrases: readonly string[]): string {
  const seen = [...new Set(phrases.map((p) => p.trim()).filter(Boolean))].slice(0, ES_ROLEPLAY_PHRASES_MAX);
  if (!seen.length) return '';
  return `Spanish words and phrases she is studying (a sample — use some of them naturally when they fit the scene, so she hears them in use):\n${seen.join(' · ')}`;
}

/**
 * The model turns of a role-play from its stored messages: finished text messages in order, the same
 * role merged; when Claude spoke first — or nothing is there yet — the conversation opens with
 * ES_ROLEPLAY_OPENER as the learner's turn (the API wants a user turn first).
 */
export function esRolePlayTurns(stored: ReadonlyArray<{ role: 'user' | 'assistant'; content: string; content_type?: string; status?: string | null }>): ChatTurn[] {
  const turns: ChatTurn[] = [];
  for (const m of stored) {
    if (m.status) continue;
    if (m.content_type && m.content_type !== 'text') continue;
    const content = (m.content || '').trim();
    if (!content) continue;
    if (turns.length === 0 && m.role === 'assistant') turns.push({ role: 'user', content: ES_ROLEPLAY_OPENER });
    const prev = turns[turns.length - 1];
    if (prev && prev.role === m.role) prev.content = `${prev.content}\n\n${content}`;
    else turns.push({ role: m.role, content });
  }
  if (turns.length === 0) turns.push({ role: 'user', content: ES_ROLEPLAY_OPENER });
  return turns;
}

export const esRolePlayContext: ContextProvider<'es_roleplay', EsRolePlayData> = {
  kind: 'es_roleplay',
  surface: 'es_roleplay',
  policy: 'es_roleplay',
  // No tools: one round.
  maxRounds: 1,
  async load(env, ctx, input) {
    // Her own started notes (a card out of New), Spanish text of a word or a short phrase.
    let phrases: string[] = [];
    try {
      const rows = await env.DB
        .prepare(
          `SELECT n.hanzi FROM notes n JOIN decks d ON d.id = n.deck_id
            WHERE d.user_id = ? AND length(n.hanzi) BETWEEN 2 AND 40
              AND EXISTS (SELECT 1 FROM cards c WHERE c.note_id = n.id AND c.queue != 0)
            ORDER BY (n.rowid * 2654435761 + ?) % 1000003, n.id LIMIT ?`,
        )
        .bind(input.userId, knownWordsSeed(input.userId, new Date().toISOString().slice(0, 10)), ES_ROLEPLAY_PHRASES_MAX)
        .all<{ hanzi: string }>();
      phrases = (rows.results ?? []).map((r) => r.hanzi).filter(Boolean);
    } catch (err) {
      console.error('[es_roleplay] phrases sample failed:', err instanceof Error ? err.message : err);
    }
    return { ctx, phrases };
  },
  persona: () => ES_ROLEPLAY_SYSTEM_PROMPT,
  learner: (d) => esPhrasesBlock(d.phrases),
  systemBlock: (d) => esRolePlaySystemBlock(d.ctx),
  tools: () => NO_TOOLS,
  toolContext: () => ({ deckId: '', bumpSource: 'es_roleplay' }),
  deferredAck: (tool) => `Tool ${tool} is not available here`,
  finish(text) {
    const answer = cleanEsRolePlayReply(text);
    if (!answer) throw new StructuredCallError('Claude gave an empty answer', true);
    return answer;
  },
};
