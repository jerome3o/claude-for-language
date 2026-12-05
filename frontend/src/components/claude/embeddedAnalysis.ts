/**
 * A Claude reply that carries a Coach check card as raw JSON (shared/coach/jsonReply.ts; docs/CHAT.md "Coach
 * follow-ups never show JSON") is shown as the card plus its prose — never as JSON, while it streams in or
 * once stored. The card becomes a message of its own (`embeddedAnalysisId`, content_type 'analysis') drawn
 * by the thread's `renderSpecial`; the reply keeps its id with only the prose.
 */
import { embeddedAnalysisId, splitCoachJsonReply } from '@shared/coach/jsonReply';
import type { ClaudeChatMessage } from '../claudeChat/ClaudeChatThread';

export function expandEmbeddedAnalyses(list: ClaudeChatMessage[]): ClaudeChatMessage[] {
  const out: ClaudeChatMessage[] = [];
  for (const m of list) {
    if (m.role !== 'assistant' || (m.content_type ?? 'text') !== 'text' || m.status === 'failed' || !m.text) {
      out.push(m);
      continue;
    }
    const split = splitCoachJsonReply(m.text);
    if (split.kind === 'none') {
      out.push(m);
      continue;
    }
    const pending = m.status === 'pending';
    // The card: drawn from the JSON; still on its way (pending, no text); or cut off for good (done, no text).
    out.push({
      id: embeddedAnalysisId(m.id),
      role: 'assistant',
      content_type: 'analysis',
      text: split.kind === 'analysis' ? split.analysis : '',
      status: split.kind === 'partial' && pending ? 'pending' : null,
      answer_lang: m.answer_lang,
    });
    // The prose (its own id: translate, ▶, the tool results under it). While the card is still streaming
    // there is none yet unless he wrote some before it.
    if (split.text || (pending && split.kind === 'analysis')) out.push({ ...m, text: split.text });
  }
  return out;
}
