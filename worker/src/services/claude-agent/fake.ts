/**
 * The E2E_TEST_MODE stand-in model of Claude threads (CLAUDE.md "E2E is hermetic": checked FIRST,
 * whatever key is set). A client with the two calls the harness makes: `messages.stream` streams the
 * answer in THREE chunks a moment apart (so a spec sees the reply grow), `messages.create` returns it
 * whole. Also used by the unit tests of the turn runner.
 *
 * One tool, so a spec can see a card tool reach the device: on a card turn (edit_current_card among
 * the tools) whose question asks for an explanation (the "Add an explanation" chip, 加个解释 / "add an explanation"), the
 * first round calls edit_current_card with `FAKE_EXPLANATION`; the round after the tool result is the
 * usual streamed answer.
 *
 * A second one: in any context offering create_flashcards, a question asking for a card (卡片 /
 * "make a card") makes `FAKE_CARDS[0]` — "two cards" / 两张 makes both — so a spec can tap the
 * "✓ Added" line's word into the explorer (docs/CHAT.md "Cards Claude added").
 *
 * A third: in any context offering create_custom_lesson, a question asking for a mini lesson
 * ("mini lesson" / 小练习) makes `FAKE_LESSON`, so a spec can tap "🎓 Mini lesson made · Start ›"
 * into the player and come back (docs/CHAT.md "Tool lines you can tap").
 *
 * And a misbehaving one: a question containing "reply as JSON" is answered the way a Coach follow-up once
 * was (Dec 2026) — a whole check card as raw JSON, streamed in two slow halves, then prose — so a spec can
 * see the apps draw the card, never the JSON (docs/CHAT.md "Coach follow-ups never show JSON").
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { AskLanguage } from '@shared/study/askClaude';

export const FAKE_STREAM_CHUNKS: Record<AskLanguage, readonly string[]> = {
  zh: ['这是一个好问题。', '\n我用简单的中文回答你。', '\n有不懂的词，你可以点一下。'],
  en: ['(E2E) Claude streams ', 'this answer ', 'in three parts.'],
};

/** A role-play line (a practice thread's persona — the waiter of "在饭店点菜"). */
export const FAKE_PRACTICE_CHUNKS: readonly string[] = ['你好！欢迎光临。', '请问几位？', '这是菜单，您想吃点什么？'];

export const FAKE_STREAM_MODEL = 'e2e-fake-model';

/** What the stand-in writes into the card's explanation when asked for one. */
export const FAKE_EXPLANATION = '(E2E) Claude added this explanation.';

/** The cards the stand-in makes when asked for a card (card-standard complete, so the content service takes them). */
export const FAKE_CARDS = [
  { hanzi: '机会', pinyin: 'jīhuì', english: 'opportunity', fun_facts: '机 (jī) machine, moment + 会 (huì) meeting, chance → a moment that comes together: an opportunity.', sentence_clue: '这是一个好机会。', sentence_clue_pinyin: 'Zhè shì yí gè hǎo jīhuì.', sentence_clue_translation: 'This is a good opportunity.' },
  { hanzi: '难得', pinyin: 'nándé', english: 'rare, hard to come by', fun_facts: '难 (nán) hard + 得 (dé) to get → hard to get: rare, precious.', sentence_clue: '这样的机会很难得。', sentence_clue_pinyin: 'Zhèyàng de jīhuì hěn nándé.', sentence_clue_translation: 'A chance like this is rare.' },
] as const;

/** The mini lesson the stand-in makes when asked for one (valid per shared/lesson/validate.ts). */
export const FAKE_LESSON = {
  title: '治理 vs 这里：听力辨音',
  icon: '👂',
  sections: [{
    title: '听一听',
    exercises: [
      { type: 'note', body: '治理 (zhìlǐ) means to govern; 这里 (zhèlǐ) means here. Listen for zh-ì vs zh-è.', sentences: [{ hanzi: '这里很安静。', pinyin: 'Zhèlǐ hěn ānjìng.', english: 'It is quiet here.' }] },
      { type: 'choice', question: 'Which word means "here"?', options: [{ hanzi: '这里', pinyin: 'zhèlǐ', english: 'here' }, { hanzi: '治理', pinyin: 'zhìlǐ', english: 'to govern' }], correct: 0, explanation: '这里 zhèlǐ = here; 治理 zhìlǐ = to govern.' },
    ],
  }],
};

/** The check card the "reply as JSON" stand-in writes as text. */
export const FAKE_JSON_CARD = {
  kind: 'chinese',
  coach: {
    originalInput: '我想另外两个朋友跟我去北京。',
    inputLanguage: 'chinese',
    isCorrect: false,
    grade: 'needs_work',
    headline: 'Got it — "another two friends" is 另外两个朋友',
    corrected: { hanzi: '我想再找两个朋友跟我一起去北京。', pinyin: 'Wǒ xiǎng zài zhǎo liǎng gè péngyǒu gēn wǒ yìqǐ qù Běijīng.', english: 'I want to find two more friends to go to Beijing with me.' },
    critique: 'The sentence needs a verb for the friends: 找 (zhǎo, to find). 再 says "more", and 一起 makes "together" clear.',
    issues: [{ type: 'grammar', original: '想另外两个朋友', suggestion: '想再找两个朋友', explanation: '想 needs a verb after it here: 找 (to find) two more friends.' }],
    alternatives: [{ hanzi: '我还想找另外两个朋友一起去北京。', pinyin: 'Wǒ hái xiǎng zhǎo lìngwài liǎng gè péngyǒu yìqǐ qù Běijīng.', english: 'I also want to find another two friends to go to Beijing together.', note: '另外 (lìngwài) = other, another.' }],
    vocabSuggestions: [],
  },
};
const FAKE_JSON_TEXT = JSON.stringify(FAKE_JSON_CARD);
export const FAKE_JSON_CHUNKS: readonly string[] = [
  FAKE_JSON_TEXT.slice(0, 180),
  FAKE_JSON_TEXT.slice(180),
  '\n\nAh, that makes sense — thanks for clarifying! **另外** (lìngwài) means "other / another", so 另外两个朋友 is "another two friends".',
];

/** "reply as JSON" in the learner's last message (see the file comment). */
function asksForJson(params: Params | undefined): boolean {
  const messages = params?.messages ?? [];
  const last = messages[messages.length - 1];
  return !!last && last.role === 'user' && /reply as json/i.test(textOf(last.content));
}

type Params = { tools?: Array<{ name?: string }>; messages?: Array<{ role: string; content: unknown }> };

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (b && typeof b === 'object' && (b as { type?: string }).type === 'text' ? String((b as { text?: unknown }).text ?? '') : '')).join('\n');
}

/** The explanation tool call, when this round should make it (see the file comment). */
function explanationToolUse(params: Params | undefined): Anthropic.Message | null {
  if (!params?.tools?.some((t) => t.name === 'edit_current_card')) return null;
  const messages = params.messages ?? [];
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'user') return null;
  // Already answered with a tool result: this is the round after it.
  if (Array.isArray(last.content) && last.content.some((b) => (b as { type?: string })?.type === 'tool_result')) return null;
  const text = textOf(last.content);
  if (!/加.{0,4}解释|add (?:an|a short) explanation|fun fact|小知识/i.test(text)) return null;
  const m = message('', 'tool_use');
  m.content = [{ type: 'tool_use', id: `toolu_e2e_${Math.random().toString(36).slice(2, 10)}`, name: 'edit_current_card', input: { fun_facts: FAKE_EXPLANATION } } as Anthropic.ToolUseBlock];
  return m;
}

/** The card-making tool call, when this round should make it (see the file comment). */
function cardsToolUse(params: Params | undefined): Anthropic.Message | null {
  if (!params?.tools?.some((t) => t.name === 'create_flashcards')) return null;
  const messages = params.messages ?? [];
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'user') return null;
  if (Array.isArray(last.content) && last.content.some((b) => (b as { type?: string })?.type === 'tool_result')) return null;
  const text = textOf(last.content);
  if (!/卡片|make (a |two )?cards?|flashcard/i.test(text)) return null;
  const flashcards = /两张|two cards/i.test(text) ? [...FAKE_CARDS] : [FAKE_CARDS[0]];
  const m = message('', 'tool_use');
  m.content = [{ type: 'tool_use', id: `toolu_e2e_${Math.random().toString(36).slice(2, 10)}`, name: 'create_flashcards', input: { flashcards } } as Anthropic.ToolUseBlock];
  return m;
}

/** The mini-lesson tool call, when this round should make it (see the file comment). */
function lessonToolUse(params: Params | undefined): Anthropic.Message | null {
  if (!params?.tools?.some((t) => t.name === 'create_custom_lesson')) return null;
  const messages = params.messages ?? [];
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'user') return null;
  if (Array.isArray(last.content) && last.content.some((b) => (b as { type?: string })?.type === 'tool_result')) return null;
  if (!/mini lesson|小练习/i.test(textOf(last.content))) return null;
  const m = message('', 'tool_use');
  m.content = [{ type: 'tool_use', id: `toolu_e2e_${Math.random().toString(36).slice(2, 10)}`, name: 'create_custom_lesson', input: FAKE_LESSON } as Anthropic.ToolUseBlock];
  return m;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type StreamListener = (event: Anthropic.MessageStreamEvent, snapshot: Anthropic.Message) => void;

function message(text: string, stop: Anthropic.Message['stop_reason']): Anthropic.Message {
  return {
    id: `msg_e2e_${Math.random().toString(36).slice(2, 10)}`,
    type: 'message',
    role: 'assistant',
    model: FAKE_STREAM_MODEL,
    content: [{ type: 'text', text, citations: null }],
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, server_tool_use: null, service_tier: null },
  } as Anthropic.Message;
}

class FakeMessageStream {
  private readonly listeners: StreamListener[] = [];

  constructor(private readonly chunks: readonly string[], private readonly delayMs: number, private readonly toolUse: Anthropic.Message | null = null) {}

  on(event: string, listener: StreamListener): this {
    if (event === 'streamEvent') this.listeners.push(listener);
    return this;
  }

  async finalMessage(): Promise<Anthropic.Message> {
    if (this.toolUse) {
      if (this.delayMs > 0) await sleep(this.delayMs);
      return this.toolUse;
    }
    const snapshot = message('', null);
    const block = snapshot.content[0] as Anthropic.TextBlock;
    for (const [i, chunk] of this.chunks.entries()) {
      if (i > 0 || this.delayMs > 0) await sleep(this.delayMs);
      block.text += chunk;
      const event = { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: chunk } } as Anthropic.MessageStreamEvent;
      for (const l of this.listeners) l(event, snapshot);
    }
    snapshot.stop_reason = 'end_turn';
    return snapshot;
  }
}

/** The stand-in client: the answer in the turn's language (or a role-play line), `delayMs` between chunks. */
export function fakeStreamingClient(language: AskLanguage = 'zh', delayMs = 250, variant?: 'practice'): Pick<Anthropic, 'messages'> {
  const chunks = variant === 'practice' ? FAKE_PRACTICE_CHUNKS : FAKE_STREAM_CHUNKS[language];
  return {
    messages: {
      create: async (params: Params) => explanationToolUse(params) ?? cardsToolUse(params) ?? lessonToolUse(params) ?? message((asksForJson(params) ? FAKE_JSON_CHUNKS : chunks).join(''), 'end_turn'),
      stream: (params: Params) =>
        asksForJson(params)
          ? new FakeMessageStream(FAKE_JSON_CHUNKS, Math.max(delayMs, 1500))
          : new FakeMessageStream(chunks, delayMs, explanationToolUse(params) ?? cardsToolUse(params) ?? lessonToolUse(params)),
    },
  } as unknown as Pick<Anthropic, 'messages'>;
}
