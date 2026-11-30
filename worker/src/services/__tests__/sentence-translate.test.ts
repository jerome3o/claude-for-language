/**
 * The Coach's Translate (services/sentence-translate.ts; docs/CHAT.md "The Coach conversation" → "Translate:
 * the natural way, and a question when it's ambiguous"): the prompt asks for the spirit, not the wording; a
 * question is allowed only when the app can show one and none was asked yet; the answer comes back as a
 * clarification or a translation, cleaned. The model is a mock.
 */
import { describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import {
  normalizeTranslateOutcome,
  SENTENCE_TRANSLATE_RULES,
  translateSentenceOrClarify,
  translateUserMessage,
} from '../sentence-translate';
import { SONNET_MODEL } from '../models';

function fakeClient(inputs: unknown[]) {
  const calls: Array<Record<string, any>> = [];
  const client = {
    messages: {
      create: async (params: Record<string, any>) => {
        calls.push(params);
        const input = inputs.shift();
        return { stop_reason: 'tool_use', usage: { output_tokens: 10 }, content: [{ type: 'tool_use', id: 't', name: 'translate_sentence', input }] };
      },
    },
  } as unknown as Pick<Anthropic, 'messages'>;
  return { client, calls };
}

const SENTENCE = "Is it normal for Chinese people to live in a province that they didn't grow up in?";
const NATURAL = {
  primary: { hanzi: '中国人在外地生活很正常吗？', pinyin: 'Zhōngguórén zài wàidì shēnghuó hěn zhèngcháng ma?', english: 'Is it normal for Chinese people to live away from home?' },
  alternatives: [
    { hanzi: '中国人住在不是自己长大的省份，正常吗？', pinyin: 'Zhōngguórén zhù zài bú shì zìjǐ zhǎngdà de shěngfèn, zhèngcháng ma?', english: '…', note: 'closer to the English' },
    { hanzi: '中国人在外地生活很正常吗？', pinyin: 'x', english: 'duplicate of the primary' },
    { hanzi: '三', pinyin: 'sān', english: 'three' },
    { hanzi: '四', pinyin: 'sì', english: 'four' },
  ],
  usage_note: 'Chinese says 外地 instead of a relative clause.',
};

describe('the Translate prompt', () => {
  it('asks for what a native speaker would say: the spirit, restructured, at his level, a short note', () => {
    expect(SENTENCE_TRANSLATE_RULES).toMatch(/SPIRIT, not the wording/);
    expect(SENTENCE_TRANSLATE_RULES).toMatch(/Never force English grammar into Chinese/);
    expect(SENTENCE_TRANSLATE_RULES).toMatch(/simplest natural wording/);
    expect(SENTENCE_TRANSLATE_RULES).toMatch(/closer to the English/);
    expect(SENTENCE_TRANSLATE_RULES).toMatch(/Not a grammar lesson/);
    expect(SENTENCE_TRANSLATE_RULES).toMatch(/tone marks/);
  });

  it('the user turn carries his level and, after a question, the reading he picked', () => {
    const plain = translateUserMessage(SENTENCE, { knownWords: ['家乡', '省'] });
    expect(plain).toContain(SENTENCE);
    expect(plain).toContain('家乡、省');
    expect(translateUserMessage('Can you help me?', { clarification: { question: 'Who are you asking?', answer: 'A friend' } })).toContain('the learner answered: "A friend"');
    expect(translateUserMessage('Can you help me?', { clarification: { question: 'Who?', answer: 'Just translate it' } })).toMatch(/most likely reading/);
  });
});

describe('normalizeTranslateOutcome', () => {
  it('a translation: alternatives de-duplicated against the primary and capped at two', () => {
    const out = normalizeTranslateOutcome(NATURAL, SENTENCE, true);
    expect(out.kind).toBe('translation');
    if (out.kind !== 'translation') return;
    expect(out.translation.primary.hanzi).toBe('中国人在外地生活很正常吗？');
    expect(out.translation.alternatives.map((a) => a.hanzi)).toEqual(['中国人住在不是自己长大的省份，正常吗？', '三']);
    expect(out.translation.usage_note).toBe('Chinese says 外地 instead of a relative clause.');
  });

  it('a clarification only when allowed and no translation was given', () => {
    const ask = { clarify: { question: 'Who are you asking?', options: ['A friend', 'Someone you don’t know'] } };
    expect(normalizeTranslateOutcome(ask, 'Can you help me?', true)).toEqual({
      kind: 'clarify',
      clarify: { originalInput: 'Can you help me?', question: 'Who are you asking?', options: ['A friend', 'Someone you don’t know'] },
    });
    // Not allowed (an older app, or the question was already answered): a translation is required.
    expect(() => normalizeTranslateOutcome(ask, 'Can you help me?', false)).toThrow();
    // Both given: the translation wins.
    expect(normalizeTranslateOutcome({ ...ask, ...NATURAL }, SENTENCE, true).kind).toBe('translation');
    // An unusable question (one reading) without a translation: refused (structuredCall asks again).
    expect(() => normalizeTranslateOutcome({ clarify: { question: 'Who?', options: ['A friend'] } }, 'x', true)).toThrow();
  });
});

describe('translateSentenceOrClarify', () => {
  it('Sonnet, forced tool, thinking off; the clarify field and rule only when a question is allowed', async () => {
    const { client, calls } = fakeClient([{ clarify: { question: 'Who are you asking?', options: ['A friend', 'A stranger'] } }, NATURAL]);
    const first = await translateSentenceOrClarify('k', 'Can you help me?', { allowClarify: true, client });
    expect(first.kind).toBe('clarify');
    expect(calls[0]).toMatchObject({ model: SONNET_MODEL, thinking: { type: 'disabled' }, tool_choice: { type: 'tool', name: 'translate_sentence' } });
    expect(calls[0].system).toMatch(/Ambiguous English/);
    expect(calls[0].tools[0].input_schema.properties.clarify).toBeDefined();

    // After his answer: no question allowed, whatever the caller says.
    const second = await translateSentenceOrClarify('k', SENTENCE, { allowClarify: true, clarification: { question: 'Who?', answer: 'A friend' }, client });
    expect(second.kind).toBe('translation');
    expect(calls[1].system).not.toMatch(/Ambiguous English/);
    expect(calls[1].tools[0].input_schema.properties.clarify).toBeUndefined();
    expect(calls[1].tools[0].input_schema.required).toEqual(['primary', 'alternatives']);
  });
});
