import { describe, expect, it } from 'vitest';
import { coachAnalysisAsText, coachReplyHistoryText } from '../coach-history-text';
import { assertCoachReplyComplete, buildCoachHistory, isRetryableCoachError } from '../coach-replies';
import type { CoachMessage } from '../../types';

const check = {
  kind: 'chinese',
  coach: {
    originalInput: '我昨天去了商店买东西了',
    inputLanguage: 'chinese',
    isCorrect: false,
    grade: 'needs_work',
    headline: 'One 了 is enough',
    corrected: { hanzi: '我昨天去商店买东西了。', pinyin: 'Wǒ zuótiān qù shāngdiàn mǎi dōngxi le.', english: 'I went shopping yesterday.' },
    critique: 'One 了 at the end is enough here.',
    issues: [{ type: 'grammar', original: '去了', suggestion: '去', explanation: 'The 了 at the end already marks it as done.' }],
    alternatives: [{ hanzi: '我昨天去商店买了东西。', pinyin: 'Wǒ zuótiān qù shāngdiàn mǎi le dōngxi.', english: 'I bought things at the shop yesterday.', note: '了 after the verb.' }],
    vocabSuggestions: [],
  },
};
const JSON_CHECK = JSON.stringify(check);

function msg(id: string, role: 'user' | 'assistant', content_type: CoachMessage['content_type'], content: string): CoachMessage {
  return { id, conversation_id: 'c1', role, content_type, content, tool_results: null, created_at: `2026-12-05 10:00:0${id.slice(-1)}`, status: null } as CoachMessage;
}

describe('coachAnalysisAsText', () => {
  it('says every fact of the check card in prose, with no JSON', () => {
    const text = coachAnalysisAsText(JSON_CHECK);
    expect(text).not.toMatch(/[{}]|"kind"/);
    expect(text).toContain('Grade: needs_work — One 了 is enough');
    expect(text).toContain('Corrected: 我昨天去商店买东西了。 (Wǒ zuótiān qù shāngdiàn mǎi dōngxi le.) — "I went shopping yesterday."');
    expect(text).toContain('What I said: One 了 at the end is enough here.');
    expect(text).toContain('- grammar: 去了 → 去 (The 了 at the end already marks it as done.)');
    expect(text).toContain('- 我昨天去商店买了东西。 (Wǒ zuótiān qù shāngdiàn mǎi le dōngxi.) — "I bought things at the shop yesterday.". 了 after the verb.');
  });

  it('a translation, an explanation and a question read as prose too', () => {
    const tr = coachAnalysisAsText(JSON.stringify({ kind: 'english', translation: { originalInput: 'Hello', primary: { hanzi: '你好', pinyin: 'nǐ hǎo', english: 'Hello' }, alternatives: [], words: [{ hanzi: '你', pinyin: 'nǐ', english: 'you' }], grammar_points: [] } }));
    expect(tr).toContain('Translation: 你好 (nǐ hǎo) — "Hello"');
    expect(tr).toContain('- 你 (nǐ) — "you"');
    const ex = coachAnalysisAsText(JSON.stringify({ kind: 'explain', breakdown: { hanzi: '你好', pinyin: 'nǐ hǎo', translation: 'Hello', words: [{ hanzi: '你', pinyin: 'nǐ', gloss: 'you' }], construction: 'A greeting.' } }));
    expect(ex).toContain('- 你 (nǐ) you');
    expect(ex).toContain('How it is built: A greeting.');
    expect(coachAnalysisAsText(JSON.stringify({ kind: 'clarify', clarify: { originalInput: 'x', question: 'Who?', options: ['A friend', 'A stranger'] } }))).toContain('Who? (options: A friend / A stranger)');
  });

  it('anything else is passed through', () => {
    expect(coachAnalysisAsText('not json')).toBe('not json');
    expect(coachAnalysisAsText('{"kind":"other"}')).toBe('{"kind":"other"}');
  });
});

describe('buildCoachHistory never shows the model JSON', () => {
  it('the analysis and a reply that carried a card both become prose', () => {
    const stored = [
      msg('m1', 'user', 'text', '我昨天去了商店买东西了'),
      msg('m2', 'assistant', 'analysis', JSON_CHECK),
      msg('m3', 'user', 'text', 'No, I meant something else.'),
      msg('m4', 'assistant', 'text', `${JSON_CHECK}\n\nAh, that makes sense!`),
      msg('m5', 'user', 'text', 'Thanks — and the 了?'),
    ];
    const history = buildCoachHistory(stored, 'HSK 2');
    expect(history.map((t) => t.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
    for (const t of history.filter((t) => t.role === 'assistant')) {
      expect(t.content).not.toContain('"kind"');
      expect(t.content).toContain('Corrected: 我昨天去商店买东西了。');
    }
    expect(history[3].content).toMatch(/Ah, that makes sense!$/);
  });

  it('a cut-off card in an old reply is left out', () => {
    expect(coachReplyHistoryText(JSON_CHECK.slice(0, 80))).toBe('(My reply here was cut off.)');
    expect(coachReplyHistoryText(`Sure.\n${JSON_CHECK.slice(0, 80)}`)).toBe('Sure.');
    expect(coachReplyHistoryText('Plain answer.')).toBe('Plain answer.');
  });
});

describe('assertCoachReplyComplete', () => {
  it('a reply that stops inside a card is retried, anything else passes', () => {
    expect(() => assertCoachReplyComplete('Plain answer.')).not.toThrow();
    expect(() => assertCoachReplyComplete(`${JSON_CHECK}\n\nAnd prose.`)).not.toThrow();
    let err: unknown = null;
    try {
      assertCoachReplyComplete(JSON_CHECK.slice(0, 200));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(Error);
    expect(isRetryableCoachError(err)).toBe(true);
  });
});
