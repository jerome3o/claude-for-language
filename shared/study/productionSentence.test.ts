import { describe, expect, it } from 'vitest';
import { checkSpokenAnswer } from '../cards/answer';
import {
  PRODUCTION_EXAMPLES_MAX, PRODUCTION_EXAMPLES_TARGET, isProductionSentenceAttempt, productionTopUpWant, productionExamples, productionSentenceApplies, productionSentenceFixTask,
  productionSentenceOutcome, productionSentenceRequest, productionShownKeys, productionShownExamples, productionPickKey, productionChosenExample, type ProductionSentenceRow,
  spokenTargetLabel, spokenTargetResult,
} from './productionSentence';

const ROWS: ProductionSentenceRow[] = [
  { key: 's1', hanzi: '我们去银行吧。', translation: 'Let’s go to the bank.', pinyin: 'Wǒmen qù yínháng ba.' },
  { key: 'n-card', hanzi: '我去银行取钱。', translation: 'I’m going to the bank to get money.', fromCard: true },
  { key: 's2', hanzi: '银行几点开门？', translation: 'What time does the bank open?' },
  { key: 's3', hanzi: '他在很行。', translation: 'He is very capable.' },
];

describe('productionExamples', () => {
  it('offers the card sentence first, then the set in order', () => {
    const out = productionExamples({ cardType: 'meaning_to_hanzi', word: '银行', rows: ROWS });
    expect(out.map((e) => e.key)).toEqual(['n-card', 's1', 's2']);
    expect(out[0]).toEqual({ key: 'n-card', english: 'I’m going to the bank to get money.', hanzi: '我去银行取钱。', pinyin: null, fromCard: true });
    expect(out[1].pinyin).toBe('Wǒmen qù yínháng ba.');
  });

  it('at most five (about four to choose from — Jerome, Nov 2026)', () => {
    expect(PRODUCTION_EXAMPLES_MAX).toBe(5);
    const rows: ProductionSentenceRow[] = ['我去银行。', '银行关门了。', '银行在哪儿？', '我在银行工作。', '银行几点开门？', '这家银行很大。', '我想开一个银行账户。']
      .map((hanzi, i) => ({ key: `r${i}`, hanzi, translation: `English ${i}` }));
    expect(productionExamples({ cardType: 'meaning_to_hanzi', word: '银行', rows }).map((e) => e.key)).toEqual(['r0', 'r1', 'r2', 'r3', 'r4']);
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
    // g the word itself · h offered (its English is c's, but c is hidden) · i offered.
    expect(productionExamples({ cardType: 'meaning_to_hanzi', word: '银行', rows, hiddenKeys: ['c'] }).map((e) => e.key)).toEqual(['f', 'h', 'i']);
    expect(productionExamples({ cardType: 'meaning_to_hanzi', word: '银行', rows, hiddenKeys: [] }).map((e) => e.key)).toEqual(['c', 'i']);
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

describe('productionTopUpWant', () => {
  const row = (i: number, extra: Partial<ProductionSentenceRow> = {}): ProductionSentenceRow => ({ key: `r${i}`, hanzi: `我们${'一二三四五六七八九'[i]}点去银行。`, translation: `At ${i} we go to the bank.`, ...extra });
  const want = (rows: ProductionSentenceRow[], hiddenKeys: string[] = [], cardType = 'meaning_to_hanzi') =>
    productionTopUpWant({ cardType, word: '银行', rows, hiddenKeys });

  it('fewer than four usable examples ask for more, enough to fill the list', () => {
    expect(PRODUCTION_EXAMPLES_TARGET).toBe(4);
    expect(want([])).toEqual({ reason: 'production', count: 7 });
    expect(want([row(0)])).toEqual({ reason: 'production', count: 6 });
    expect(want([row(0), row(1), row(2)])).toEqual({ reason: 'production', count: 4 });
    expect(want([row(0), row(1), row(2), row(3)])).toBeNull();
    expect(want([row(0), row(1), row(2), row(3), row(4), row(5)])).toBeNull();
  });

  it('counts what the question would offer: hidden, contrived, no-word rows don\'t count', () => {
    const four = [row(0), row(1), row(2), row(3)];
    expect(want(four, ['r1'])).toEqual({ reason: 'production', count: 4 });
    expect(want([...four.slice(0, 3), row(3, { focus: 'contrast' })])).toEqual({ reason: 'production', count: 4 });
    expect(want([...four.slice(0, 3), row(3, { hanzi: '他很行。' })])).toEqual({ reason: 'production', count: 4 });
  });

  it('a row whose English is still to come counts (the card fetches it)', () => {
    expect(want([row(0, { translation: null, fromCard: true }), row(1), row(2), row(3)])).toBeNull();
    expect(want([row(0, { translation: '  ' }), row(1), row(2), row(3)])).toBeNull();
  });

  it('only for a meaning → hanzi card of a word', () => {
    expect(want([], [], 'audio_to_hanzi')).toBeNull();
    expect(productionTopUpWant({ cardType: 'meaning_to_hanzi', word: '我想去银行取钱。', rows: [] })).toBeNull();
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

describe('the list holds still for a showing (Jerome, Dec 2026: "another one pops up on top of it")', () => {
  const args = (rows: ProductionSentenceRow[], hiddenKeys: string[] = []) => ({ cardType: 'meaning_to_hanzi', word: '银行', rows, hiddenKeys });
  const SET: ProductionSentenceRow[] = [
    { key: 's1', hanzi: '我们去银行吧。', translation: 'Let’s go to the bank.' },
    { key: 's2', hanzi: '银行几点开门？', translation: 'What time does the bank open?' },
    { key: 's4', hanzi: '银行关门了。', translation: 'The bank is closed.' },
  ];
  // The card's own sentence, its English fetched a moment after the question showed: it would go FIRST.
  const CARD_LATE: ProductionSentenceRow = { key: 'n-card', hanzi: '我去银行取钱。', translation: 'I’m going to the bank to get money.', fromCard: true };
  const NEW_ROW: ProductionSentenceRow = { key: 's9', hanzi: '我常去银行。', translation: 'I often go to the bank.' };

  it('freezes once the rows and his history are read and there is something to offer', () => {
    const offered = productionExamples(args(SET));
    expect(productionShownKeys({ shown: null, offered, ready: false })).toBeNull();
    expect(productionShownKeys({ shown: null, offered: [], ready: true })).toBeNull();
    expect(productionShownKeys({ shown: null, offered, ready: true })).toEqual(['s1', 's2', 's4']);
    expect(productionShownKeys({ shown: ['s2'], offered, ready: true })).toEqual(['s2']);
    expect(productionShownKeys({ shown: [], offered, ready: true })).toEqual(['s1', 's2', 's4']);
  });

  it('a sentence arriving mid-showing is never inserted: row 1 stays first and stays picked', () => {
    const shown = productionShownKeys({ shown: null, offered: productionExamples(args(SET)), ready: true });
    const chosen = productionPickKey(null, 's1');
    // The live pick would now put the card's sentence on top (the bug) …
    expect(productionExamples(args([CARD_LATE, ...SET, NEW_ROW])).map((e) => e.key)).toEqual(['n-card', 's1', 's2', 's4', 's9']);
    // … the showing keeps its list.
    const after = productionShownExamples(args([...SET, CARD_LATE, NEW_ROW]), shown);
    expect(after.map((e) => e.key)).toEqual(['s1', 's2', 's4']);
    expect(productionChosenExample(after, chosen)?.key).toBe('s1');
    expect(after.findIndex((e) => e.key === chosen)).toBe(0);
  });

  it('a row hidden or reordered meanwhile stays where it was; its current text is read', () => {
    const reordered = [SET[2], { ...SET[1], translation: 'When does the bank open?' }, SET[0]];
    const out = productionShownExamples(args(reordered, ['s2']), ['s1', 's2', 's4']);
    expect(out.map((e) => e.key)).toEqual(['s1', 's2', 's4']);
    expect(out[1].english).toBe('When does the bank open?');
  });

  it('a kept row that is gone, or not an example any more, is left out and never replaced', () => {
    const out = productionShownExamples(args([CARD_LATE, SET[0], { ...SET[2], translation: null }]), ['s1', 's2', 's4', 's1']);
    expect(out.map((e) => e.key)).toEqual(['s1']);
    expect(productionShownExamples({ ...args(SET), cardType: 'hanzi_to_meaning' }, ['s1'])).toEqual([]);
  });

  it('not frozen yet → the pick as it stands', () => {
    expect(productionShownExamples(args(SET), null)).toEqual(productionExamples(args(SET)));
    expect(productionShownExamples(args(SET), [])).toEqual(productionExamples(args(SET)));
  });

  it('a tap picks that row by key; a second tap clears it', () => {
    expect(productionPickKey(null, 's2')).toBe('s2');
    expect(productionPickKey('s1', 's2')).toBe('s2');
    expect(productionPickKey('s2', 's2')).toBeNull();
    expect(productionChosenExample([{ key: 'a' }, { key: 'b' }], 'b')).toEqual({ key: 'b' });
    expect(productionChosenExample([{ key: 'a' }], 'z')).toBeNull();
    expect(productionChosenExample([{ key: 'a' }], null)).toBeNull();
  });
});

describe('"You said" against what he was trying to say (Jerome, Dec 2026: 困惑)', () => {
  const card = { cardType: 'meaning_to_hanzi', word: '困惑', wordPinyin: 'kùnhuò' };
  const said = (transcript: string, example: { key: string; hanzi: string; pinyin?: string | null } | null) =>
    spokenTargetResult({ ...card, transcript, verdict: checkSpokenAnswer(transcript, card.word, [], card.wordPinyin), example });
  const ex = { key: 's1', hanzi: '对这件事感到很困惑。', pinyin: 'Duì zhè jiàn shì gǎndào hěn kùnhuò.' };
  const madeUp = { key: 's2', hanzi: '这道数学题让我很困惑。', pinyin: null };

  it('a picked example is the target: the word missed — "Used 混乱 instead of 困惑", never "Quite different"', () => {
    const r = said('对这件事感觉很混乱', ex);
    expect(r.target).toEqual({ kind: 'example', hanzi: '对这件事感到很困惑。', pinyin: 'Duì zhè jiàn shì gǎndào hěn kùnhuò.', wordStart: 7, wordEnd: 9, exampleKey: 's1' });
    expect(r.use).toBe('replaced');
    expect(r.instead).toBe('混乱');
    expect(r.chip).toBe('Used 混乱 instead of 困惑');
    expect(r.state).toBe('wrong');
    expect(r.accepted).toBe(false);
    expect(r.icon).toBe('close');
    expect(r.showTarget).toBe(true);
    // Diffed against the sentence; the word's place is marked.
    expect(r.chars.map((c) => c.char).join('')).toBe('对这件事感觉很混乱。');
    expect(r.chars.filter((c) => c.mark === 'wrong').map((c) => c.char).join('')).toBe('觉混乱');
    expect(r.chars.filter((c) => c.word).map((c) => c.char).join('')).toBe('混乱');
    expect(spokenTargetLabel(r, 'duì zhèjiànshì gǎnjué hěn hùnluàn')).toBe(
      'You said 对这件事感觉很混乱。 (duì zhèjiànshì gǎnjué hěn hùnluàn). Used 混乱 instead of 困惑. Wrong: 觉混乱. The example: 对这件事感到很困惑。.',
    );
    const m = said('这道数学题让我很混乱', madeUp);
    expect(m.chip).toBe('Used 混乱 instead of 困惑');
    expect(m.chars.filter((c) => c.mark === 'wrong' || c.mark === 'extra' || c.mark === 'missing')).toHaveLength(2);
  });

  it('the word left out, tones off at its place', () => {
    const r = said('这道数学题让我很', madeUp);
    expect(r.use).toBe('missed');
    expect(r.chip).toBe('Left out 困惑');
    expect(r.chars.filter((c) => c.word).map((c) => `${c.char}:${c.mark}`)).toEqual(['困:missing', '惑:missing']);
    const t = spokenTargetResult({ ...card, transcript: '这道数学题让我很昆火', verdict: 'wrong', example: madeUp });
    expect(t.use).toBe('tone');
    expect(t.chip).toBe('Tone off on 困惑');
  });

  it('the word said in the sentence: matches it, or used in it (the card counts it right)', () => {
    const r = said('这道数学题让我很困惑', madeUp);
    expect(r.use).toBe('matches');
    expect(r.chip).toBe('Matches the example');
    expect(r.accepted).toBe(true);
    expect(r.icon).toBe('check');
    const u = said('这个问题让我很困惑', madeUp);
    expect(u.use).toBe('used');
    expect(u.chip).toBe('Used in a sentence');
    expect(u.chars.filter((c) => c.word).map((c) => c.char).join('')).toBe('困惑');
  });

  it('no example, or just the word said: the card\'s word is the target, as before', () => {
    const r = said('对这件事感觉很混乱', null);
    expect(r.target).toEqual({ kind: 'word', hanzi: '困惑', pinyin: 'kùnhuò', wordStart: 0, wordEnd: 2, exampleKey: null });
    expect(r.use).toBeNull();
    expect(r.chip).toBe('Quite different from the answer');
    expect(r.showTarget).toBe(true);
    expect(spokenTargetLabel(r)).toContain('Answer: 困惑.');
    const w = said('困惑', ex);
    expect(w.target.kind).toBe('word');
    expect(w.chip).toBe('Match');
    expect(w.showTarget).toBe(false);
    // The word in a sentence of his own: no second copy of the answer.
    expect(said('我很困惑', null).showTarget).toBe(false);
    // Not a meaning → hanzi card: the word.
    expect(spokenTargetResult({ ...card, cardType: 'audio_to_hanzi', transcript: '很混乱', verdict: 'wrong', example: ex }).target.kind).toBe('word');
  });
});
