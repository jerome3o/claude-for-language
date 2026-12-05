import { describe, expect, it } from 'vitest';
import { expandEmbeddedAnalyses } from './embeddedAnalysis';
import type { ClaudeChatMessage } from '../claudeChat/ClaudeChatThread';

const card = JSON.stringify({
  kind: 'chinese',
  coach: {
    originalInput: '我昨天去银行取钱。', inputLanguage: 'chinese', isCorrect: false,
    corrected: { hanzi: '我昨天去银行取钱了。', pinyin: 'Wǒ zuótiān qù yínháng qǔ qián le.', english: 'I went to the bank yesterday to take out money.' },
    critique: 'Add 了.', issues: [], alternatives: [], vocabSuggestions: [],
  },
});
const reply = (text: string, status: ClaudeChatMessage['status'] = null): ClaudeChatMessage => ({ id: 'r1', role: 'assistant', text, status, content_type: 'text', answer_lang: 'en' });

describe('expandEmbeddedAnalyses', () => {
  it('leaves ordinary messages alone', () => {
    const list: ClaudeChatMessage[] = [{ id: 'u1', role: 'user', text: card }, reply('Plain answer.'), { id: 'a1', role: 'assistant', text: card, content_type: 'analysis' }];
    expect(expandEmbeddedAnalyses(list)).toEqual(list);
  });

  it('a stored reply with a card: the card, then the prose under the reply’s own id', () => {
    const out = expandEmbeddedAnalyses([reply(`${card}\n\nAh, that makes sense!`)]);
    expect(out.map((m) => [m.id, m.content_type, m.status ?? null])).toEqual([['r1#analysis', 'analysis', null], ['r1', 'text', null]]);
    expect(JSON.parse(out[0].text)).toMatchObject({ kind: 'chinese', coach: { corrected: { hanzi: '我昨天去银行取钱了。' } } });
    expect(out[1].text).toBe('Ah, that makes sense!');
  });

  it('a reply that is only the card shows only the card', () => {
    expect(expandEmbeddedAnalyses([reply(card)]).map((m) => m.id)).toEqual(['r1#analysis']);
  });

  it('streaming: the card is "updating" until its JSON closes, then the prose streams under it', () => {
    expect(expandEmbeddedAnalyses([reply(card.slice(0, 60), 'pending')])).toEqual([
      { id: 'r1#analysis', role: 'assistant', content_type: 'analysis', text: '', status: 'pending', answer_lang: 'en' },
    ]);
    const closed = expandEmbeddedAnalyses([reply(`${card}\n\nAh`, 'pending')]);
    expect(closed.map((m) => [m.id, m.status, m.text.length > 0])).toEqual([['r1#analysis', null, true], ['r1', 'pending', true]]);
    const justClosed = expandEmbeddedAnalyses([reply(card, 'pending')]);
    expect(justClosed.map((m) => [m.id, m.text])).toEqual([['r1#analysis', expect.any(String)], ['r1', '']]);
  });

  it('a card cut off for good: an empty card (the "cut off" note) and the prose before it', () => {
    const out = expandEmbeddedAnalyses([reply(`Sure.\n\n${card.slice(0, 80)}`)]);
    expect(out.map((m) => [m.id, m.status ?? null, m.text])).toEqual([['r1#analysis', null, ''], ['r1', null, 'Sure.']]);
  });
});
