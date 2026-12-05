import { describe, expect, it } from 'vitest';
import { asCoachAnalysis, coachReplyProse, embeddedAnalysisId, embeddedAnalysisOwner, splitCoachJsonReply } from './jsonReply';

const check = {
  kind: 'chinese',
  coach: {
    originalInput: '我昨天去银行取钱。',
    inputLanguage: 'chinese',
    isCorrect: false,
    grade: 'needs_work',
    headline: 'Add 了 for the finished action',
    corrected: { hanzi: '我昨天去银行取钱了。', pinyin: 'Wǒ zuótiān qù yínháng qǔ qián le.', english: 'I went to the bank yesterday to take out money.' },
    critique: 'The action is finished, so 了 goes at the end. A "quoted" word and a \\ backslash stay inside the string {not a brace}.',
    issues: [{ type: 'grammar', original: '取钱', suggestion: '取钱了', explanation: '了 marks it as done.' }],
    alternatives: [{ hanzi: '我昨天去银行取了钱。', pinyin: 'Wǒ zuótiān qù yínháng qǔ le qián.', english: 'Same, 了 after the verb.' }],
    vocabSuggestions: [],
  },
};
const json = JSON.stringify(check);
const prose = 'Ah, that makes sense — thanks for clarifying!\n\n- **了** marks the finished action.';

describe('splitCoachJsonReply', () => {
  it('leaves an ordinary reply alone', () => {
    expect(splitCoachJsonReply('')).toEqual({ kind: 'none' });
    expect(splitCoachJsonReply(prose)).toEqual({ kind: 'none' });
    expect(splitCoachJsonReply('Use {} braces like this: {"a": 1}')).toEqual({ kind: 'none' });
    expect(splitCoachJsonReply('In JSON you would write {"kind":"other"} — not a card.')).toEqual({ kind: 'none' });
  });

  it('finds the card at the start of the reply and keeps the prose after it (the Dec 2026 reply)', () => {
    const out = splitCoachJsonReply(`${json}\n\n${prose}`);
    expect(out.kind).toBe('analysis');
    if (out.kind !== 'analysis') return;
    expect(JSON.parse(out.analysis)).toEqual(check);
    expect(out.text).toBe(prose);
  });

  it('a reply that is only the card has no prose', () => {
    const out = splitCoachJsonReply(json);
    expect(out).toMatchObject({ kind: 'analysis', text: '' });
  });

  it('prose before and after the card are joined; a ```json fence is dropped', () => {
    const out = splitCoachJsonReply(`Got it, here is the new check:\n\n\`\`\`json\n${json}\n\`\`\`\n\n${prose}`);
    expect(out).toMatchObject({ kind: 'analysis', text: `Got it, here is the new check:\n\n${prose}` });
  });

  it('a card still streaming in is partial, with the prose before it', () => {
    const cut = json.slice(0, json.length - 40);
    expect(splitCoachJsonReply(cut)).toEqual({ kind: 'partial', text: '' });
    expect(splitCoachJsonReply(`Sure.\n\n${cut}`)).toEqual({ kind: 'partial', text: 'Sure.' });
    expect(splitCoachJsonReply('```json\n{"kind":"chinese","coach":{"origi')).toEqual({ kind: 'partial', text: '' });
  });

  it('the first characters of a JSON reply are partial before "kind" has even arrived', () => {
    for (const start of ['{', '{"', '{"ki', '{"kind"', '{"kind":', '{"kind":"chi', ' {\n  "kind": "chinese', '```json\n{']) {
      expect(splitCoachJsonReply(start)).toEqual({ kind: 'partial', text: '' });
    }
  });

  it('a "{" that does not open a coach object is left alone', () => {
    expect(splitCoachJsonReply('{this is a note}')).toEqual({ kind: 'none' });
    expect(splitCoachJsonReply('{ "name": "x", "other": true')).toEqual({ kind: 'none' });
    expect(splitCoachJsonReply('Hello {"kind"')).toEqual({ kind: 'none' });
  });

  it('a complete object that is not a card is left alone', () => {
    expect(splitCoachJsonReply('{"kind":"chinese","coach":{"critique":"no corrected"}}')).toEqual({ kind: 'none' });
    expect(splitCoachJsonReply('{"kind":"chinese","coach":{"corrected":{"hanzi":"好"}},}')).toEqual({ kind: 'none' });
  });

  it('fills in the lists a card maps over', () => {
    const out = splitCoachJsonReply('{"kind":"chinese","coach":{"corrected":{"hanzi":"你好。"},"alternatives":[{"hanzi":"您好。"},"junk"]}} ok');
    expect(out.kind).toBe('analysis');
    if (out.kind !== 'analysis') return;
    expect(JSON.parse(out.analysis)).toEqual({
      kind: 'chinese',
      coach: {
        corrected: { hanzi: '你好。', pinyin: '', english: '' },
        alternatives: [{ hanzi: '您好。' }],
        originalInput: '',
        inputLanguage: 'chinese',
        isCorrect: false,
        critique: '',
        issues: [],
        vocabSuggestions: [],
      },
    });
    expect(out.text).toBe('ok');
  });

  it('reads translations, explanations and questions too', () => {
    const tr = { kind: 'english', translation: { originalInput: 'Hello', primary: { hanzi: '你好', pinyin: 'nǐ hǎo', english: 'hello' } } };
    expect(JSON.parse((splitCoachJsonReply(JSON.stringify(tr)) as { analysis: string }).analysis).translation).toMatchObject({ alternatives: [], words: [], grammar_points: [] });
    const ex = { kind: 'explain', breakdown: { hanzi: '你好', pinyin: 'nǐ hǎo', words: [], construction: '' } };
    expect(splitCoachJsonReply(JSON.stringify(ex))).toEqual({ kind: 'analysis', analysis: JSON.stringify(ex), text: '' });
    const cl = { kind: 'clarify', clarify: { originalInput: 'x', question: 'Who?', options: ['a', 'b'] } };
    expect(splitCoachJsonReply(JSON.stringify(cl)).kind).toBe('analysis');
    expect(splitCoachJsonReply('{"kind":"clarify","clarify":{"question":1,"options":[]}}')).toEqual({ kind: 'none' });
  });
});

describe('helpers', () => {
  it('asCoachAnalysis refuses what is not a card', () => {
    expect(asCoachAnalysis(null)).toBeNull();
    expect(asCoachAnalysis([1])).toBeNull();
    expect(asCoachAnalysis({ kind: 'other' })).toBeNull();
    expect(asCoachAnalysis({ kind: 'english', translation: { primary: {} } })).toBeNull();
  });

  it('coachReplyProse keeps only the prose', () => {
    expect(coachReplyProse(`${json}\n\n${prose}`)).toBe(prose);
    expect(coachReplyProse(prose)).toBe(prose);
    expect(coachReplyProse(json.slice(0, 50))).toBe('');
  });

  it('the embedded card has its own id, mapped back to its reply', () => {
    expect(embeddedAnalysisOwner(embeddedAnalysisId('m1'))).toBe('m1');
    expect(embeddedAnalysisOwner('m1')).toBeNull();
  });
});
