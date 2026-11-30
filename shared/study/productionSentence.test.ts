import { describe, expect, it } from 'vitest';
import { checkSpokenAnswer } from '../cards/answer';
import {
  PRODUCTION_EXAMPLES_MAX, isProductionSentenceAttempt, productionExamples, productionSentenceApplies, productionSentenceFixTask,
  productionSentenceOutcome, productionSentenceRequest, type ProductionSentenceRow,
} from './productionSentence';

const ROWS: ProductionSentenceRow[] = [
  { key: 's1', hanzi: '我们去银行吧。', translation: 'Let’s go to the bank.', pinyin: 'Wǒmen qù yínháng ba.' },
  { key: 'n-card', hanzi: '我去银行取钱。', translation: 'I’m going to the bank to get money.', fromCard: true },
  { key: 's2', hanzi: '银行几点开门？', translation: 'What time does the bank open?' },
  { key: 's3', hanzi: '他在很行。', translation: 'He is very capable.' },
];

describe('productionExamples', () => {
  it('offers the card sentence first, then the set in order, at most two', () => {
    const out = productionExamples({ cardType: 'meaning_to_hanzi', word: '银行', rows: ROWS });
    expect(out.map((e) => e.key)).toEqual(['n-card', 's1']);
    expect(out).toHaveLength(PRODUCTION_EXAMPLES_MAX);
    expect(out[0]).toEqual({ key: 'n-card', english: 'I’m going to the bank to get money.', hanzi: '我去银行取钱。', pinyin: null, fromCard: true });
    expect(out[1].pinyin).toBe('Wǒmen qù yínháng ba.');
  });

  it('only for a meaning → hanzi card of a word', () => {
    expect(productionExamples({ cardType: 'hanzi_to_meaning', word: '银行', rows: ROWS })).toEqual([]);
    expect(productionExamples({ cardType: 'audio_to_hanzi', word: '银行', rows: ROWS })).toEqual([]);
    expect(productionExamples({ cardType: 'meaning_to_hanzi', word: '我去银行取钱。', rows: ROWS })).toEqual([]);
    expect(productionSentenceApplies('meaning_to_hanzi', '银行')).toBe(true);
    expect(productionSentenceApplies('meaning_to_hanzi', '我想去银行取钱')).toBe(false);
  });

  it('skips rows without English, without the word, hidden, contrived, too long, or the same twice', () => {
    const rows: ProductionSentenceRow[] = [
      { key: 'a', hanzi: '我去银行。', translation: '' },
      { key: 'b', hanzi: '他在很行。', translation: 'He is capable.' },
      { key: 'c', hanzi: '银行关门了。', translation: 'The bank is closed.' },
      { key: 'd', hanzi: '银行很近。', translation: 'The bank is near.', focus: 'shared_character' },
      { key: 'e', hanzi: '银行很远。', translation: 'x'.repeat(101) },
      { key: 'f', hanzi: '银行 关门了。', translation: 'Another' },
      { key: 'g', hanzi: '银行', translation: 'bank' },
      { key: 'h', hanzi: '我在银行工作。', translation: '  the bank is closed. ' },
      { key: 'i', hanzi: '我在银行上班。', translation: 'I work at a bank.' },
    ];
    // a no English · b no word · c hidden · d contrived · e too long · f offered (c, with the same Chinese, is hidden) ·
    // g the word itself · h offered (its English is c's, but c is hidden) · i past the limit of two.
    expect(productionExamples({ cardType: 'meaning_to_hanzi', word: '银行', rows, hiddenKeys: ['c'] }).map((e) => e.key)).toEqual(['f', 'h']);
    expect(productionExamples({ cardType: 'meaning_to_hanzi', word: '银行', rows: rows.filter((r) => r.key !== 'f'), hiddenKeys: ['c'] }).map((e) => e.key)).toEqual(['h', 'i']);
  });

  it('the same English or the same Chinese is offered once', () => {
    const rows: ProductionSentenceRow[] = [
      { key: 'a', hanzi: '我在银行工作。', translation: 'I work at a bank.' },
      { key: 'b', hanzi: '我在 银行工作', translation: 'At a bank I work.' },
      { key: 'c', hanzi: '我常去银行。', translation: ' i work at a bank. ' },
      { key: 'd', hanzi: '银行在哪儿？', translation: 'Where is the bank?' },
    ];
    expect(productionExamples({ cardType: 'meaning_to_hanzi', word: '银行', rows }).map((e) => e.key)).toEqual(['a', 'd']);
  });

  it('a listed alternative counts as the word', () => {
    const rows = [{ key: 'a', hanzi: '我们一起走吧。', translation: 'Let’s go together.' }];
    expect(productionExamples({ cardType: 'meaning_to_hanzi', word: '一块儿', rows })).toEqual([]);
    expect(productionExamples({ cardType: 'meaning_to_hanzi', word: '一块儿', alternatives: ['一起'], rows }).map((e) => e.key)).toEqual(['a']);
  });
});

describe('isProductionSentenceAttempt', () => {
  const said = (t: string, word = '银行') => isProductionSentenceAttempt({ cardType: 'meaning_to_hanzi', hanzi: word, transcript: t, verdict: checkSpokenAnswer(t, word, [], 'yínháng') });
  it('the word inside a sentence (by hanzi or by sound) with two more characters', () => {
    expect(said('我去银行取钱')).toBe(true);
    expect(said('我去银行。')).toBe(true);
    expect(said('我去银杭取钱')).toBe(true); // by sound
    expect(said('去银行')).toBe(false); // one more character only
    expect(said('银行')).toBe(false); // the word
    expect(said('我去商店买东西')).toBe(false); // no word
  });
  it('only on a meaning → hanzi card of a word', () => {
    expect(isProductionSentenceAttempt({ cardType: 'audio_to_hanzi', hanzi: '银行', transcript: '我去银行取钱', verdict: 'contains' })).toBe(false);
    expect(isProductionSentenceAttempt({ cardType: 'meaning_to_hanzi', hanzi: '银行', transcript: '我去银行取钱', verdict: null })).toBe(false);
  });
  it('outcome for analytics', () => {
    expect(productionSentenceOutcome(true, 'contains')).toBe('sentence');
    expect(productionSentenceOutcome(false, 'exact')).toBe('word');
    expect(productionSentenceOutcome(false, 'contains')).toBe('word');
    expect(productionSentenceOutcome(false, 'wrong')).toBe('missed');
    expect(productionSentenceOutcome(false, 'close')).toBe('missed');
  });
});

describe('the instant request', () => {
  it('a chosen example → translate, its English and Chinese, the word as the focus', () => {
    expect(productionSentenceRequest({ word: '银行', english: 'bank', answer: ' 我去银行拿钱 ', example: { english: 'I’m going to the bank to get money.', hanzi: '我去银行取钱。', pinyin: 'Wǒ qù yínháng qǔ qián.' } })).toEqual({
      surface: 'translate', answer: '我去银行拿钱', input: 'spoken', words: ['银行'], prompt_en: 'I’m going to the bank to get money.',
      model_answer: '我去银行取钱。', model_pinyin: 'Wǒ qù yínháng qǔ qián.', exercise_type: 'translate', focus: '银行 (bank)',
    });
  });
  it('his own sentence → read_sentence (the read card\'s request)', () => {
    expect(productionSentenceRequest({ word: '银行', english: 'bank', answer: '我去银行', example: null })).toEqual({
      surface: 'read_sentence', answer: '我去银行', input: 'spoken', words: ['银行'], task: 'Use 银行 (bank) in a sentence of your own.',
    });
  });
  it('the fix task', () => {
    expect(productionSentenceFixTask('银行', 'bank', { english: 'Let’s go to the bank.' })).toBe('Say “Let’s go to the bank.” in Chinese, using 银行.');
    expect(productionSentenceFixTask('银行', 'bank', null)).toBe('Use 银行 (bank) in a sentence of your own.');
  });
});
