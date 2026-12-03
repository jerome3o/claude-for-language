/**
 * "Or say a sentence" on the English → 汉字 card (shared/study/productionSentence.ts): which English examples the
 * question offers, whether a spoken answer is the word used in a sentence (over the real spoken check's verdict), the
 * analytics outcome, the instant request and the fix's task line. Writes production-sentence.json;
 * core ProductionSentenceParityTest asserts ProductionSentence.kt matches exactly.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkSpokenAnswer, type AnswerVerdict } from '../../../shared/cards/answer';
import {
  PRODUCTION_EXAMPLE_LABEL, PRODUCTION_EXAMPLES_MAX, PRODUCTION_EXAMPLES_TARGET, PRODUCTION_EXAMPLE_MAX_CHARS, PRODUCTION_TOPUP_REASON, productionTopUpWant, PRODUCTION_SENTENCE_CHOSEN, PRODUCTION_SENTENCE_PROMPT,
  isProductionSentenceAttempt, productionExamples, productionSentenceApplies, productionSentenceFixTask, productionSentenceOutcome,
  productionSentenceRequest, productionShownKeys, productionShownExamples, productionPickKey, productionChosenExample, type ProductionSentenceRow,
} from '../../../shared/study/productionSentence';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: production-sentence <out-dir>');
mkdirSync(OUT, { recursive: true });

const ROWS: ProductionSentenceRow[] = [
  { key: 's1', hanzi: '我们去银行吧。', translation: 'Let’s go to the bank.', pinyin: 'Wǒmen qù yínháng ba.' },
  { key: 'n-card', hanzi: '我去银行取钱。', translation: ' I’m going to the bank to get money. ', fromCard: true, pinyin: '  ' },
  { key: 's2', hanzi: '银行几点开门？', translation: 'What time does the bank open?' },
  { key: 's3', hanzi: '他在很行。', translation: 'He is very capable.' },
  { key: 's4', hanzi: '银行 关门了。', translation: 'The bank is closed.' },
  { key: 's5', hanzi: '银行关门了', translation: 'Closed, the bank.' },
  { key: 's6', hanzi: '银行很近。', translation: 'The bank is near.', focus: 'shared_character' },
  { key: 's7', hanzi: '银行很远。', translation: 'x'.repeat(PRODUCTION_EXAMPLE_MAX_CHARS + 1) },
  { key: 's8', hanzi: '银行很远。', translation: 'x'.repeat(PRODUCTION_EXAMPLE_MAX_CHARS) },
  { key: 's9', hanzi: '银行', translation: 'bank' },
  { key: 's10', hanzi: '我常去银行。', translation: 'LET’S GO TO THE BANK.' },
  { key: 's11', hanzi: '我们一起走吧。', translation: 'Let’s go together.', focus: 'core' },
  { key: 's12', hanzi: '我请假了。', translation: null },
  { key: 's13', hanzi: '我明天想请假。', translation: 'I want to ask for time off tomorrow.' },
];
const WORDS: Array<{ word: string; alternatives?: string[] }> = [
  { word: '银行' }, { word: '一块儿', alternatives: ['一起'] }, { word: '请假' }, { word: '行' }, { word: '我们去银行吧' }, { word: '我去银行。' }, { word: '' },
];
const HIDDEN = [[], ['n-card'], ['s1', 's2', 's4'], ['n-card', 's1', 's2', 's4', 's5', 's8']];
const examples = [] as unknown[];
for (const cardType of ['meaning_to_hanzi', 'hanzi_to_meaning', 'audio_to_hanzi']) for (const w of WORDS) for (const hiddenKeys of HIDDEN) {
  for (const rows of [ROWS, [...ROWS].reverse(), ROWS.slice(3)]) {
    examples.push({ cardType, ...w, rows, hiddenKeys, out: productionExamples({ cardType, word: w.word, alternatives: w.alternatives, rows, hiddenKeys }) });
  }
}

// The list holds still for a showing: which keys freeze, and what a frozen list shows over changed rows.
const SHOWN: Array<string[] | null> = [
  null, [], ['s1'], ['n-card', 's1', 's2'], ['s2', 's1', 'n-card'], ['s4', 'gone', 's1', 's4'], ['s12', 's3', 's6', 's7', 's9', 's13'],
  ['s1', 's2', 's4', 's5', 's8', 's10', 's11'],
];
const shownKeys = [] as unknown[];
const shownExamples = [] as unknown[];
for (const w of WORDS.slice(0, 3)) for (const hiddenKeys of HIDDEN) {
  for (const rows of [ROWS, ROWS.slice(3), [...ROWS].reverse(), []]) {
    const offered = productionExamples({ cardType: 'meaning_to_hanzi', word: w.word, alternatives: w.alternatives, rows, hiddenKeys });
    for (const shown of SHOWN) for (const ready of [true, false]) {
      shownKeys.push({ shown, offered, ready, keys: productionShownKeys({ shown, offered, ready }) });
    }
  }
}
for (const cardType of ['meaning_to_hanzi', 'hanzi_to_meaning']) for (const w of WORDS) for (const hiddenKeys of HIDDEN) {
  for (const rows of [ROWS, [...ROWS].reverse(), ROWS.slice(3), []]) for (const shown of SHOWN) {
    shownExamples.push({ cardType, ...w, rows, hiddenKeys, shown, out: productionShownExamples({ cardType, word: w.word, alternatives: w.alternatives, rows, hiddenKeys }, shown) });
  }
}
const picks = [null, '', 's1', 's2'].flatMap((chosen) => ['s1', 's2'].map((tapped) => ({ chosen, tapped, next: productionPickKey(chosen, tapped) })));
const chosenOf = [null, '', 's1', 'n-card', 'gone'].map((chosen) => {
  const examples = productionExamples({ cardType: 'meaning_to_hanzi', word: '银行', rows: ROWS });
  return { examples, chosen, out: productionChosenExample(examples, chosen) };
});

// "Enough to choose from": the same inputs, plus rows still waiting for their English, each count of rows.
const topUps = [] as unknown[];
const WAITING: ProductionSentenceRow[] = [
  { key: 'w-card', hanzi: '我去银行取钱。', translation: null, fromCard: true },
  { key: 'w1', hanzi: '银行几点关门？', translation: '   ' },
];
for (const cardType of ['meaning_to_hanzi', 'audio_to_hanzi']) for (const w of WORDS) for (const hiddenKeys of HIDDEN) {
  for (const rows of [ROWS, ROWS.slice(3), ROWS.slice(8), ROWS.slice(11), [], WAITING, [...WAITING, ...ROWS.slice(1, 3)], [...WAITING, ...ROWS.slice(8)]]) {
    topUps.push({ cardType, ...w, rows, hiddenKeys, want: productionTopUpWant({ cardType, word: w.word, alternatives: w.alternatives, rows, hiddenKeys }) });
  }
}

const NOTES: Array<{ hanzi: string; pinyin: string }> = [
  { hanzi: '银行', pinyin: 'yínháng' }, { hanzi: '请假', pinyin: 'qǐngjià' }, { hanzi: '由', pinyin: 'yóu' }, { hanzi: '一会儿', pinyin: 'yíhuìr' },
  { hanzi: '我去银行。', pinyin: 'Wǒ qù yínháng.' },
];
const TRANSCRIPTS = ['银行', '银行。', '去银行', '我去银行', '我去银行取钱。', '我去银杭取钱', '你需要请假。', '你需要请假', '请假', '这件事由我负责。', '我等一会再走', '我去商店买东西', '我请家了', '有', ''];
const attempts = [] as unknown[];
for (const cardType of ['meaning_to_hanzi', 'hanzi_to_meaning', 'audio_to_hanzi']) for (const n of NOTES) for (const transcript of TRANSCRIPTS) {
  const verdict: AnswerVerdict = checkSpokenAnswer(transcript, n.hanzi, [], n.pinyin);
  const attempt = isProductionSentenceAttempt({ cardType, hanzi: n.hanzi, transcript, verdict });
  attempts.push({ cardType, hanzi: n.hanzi, pinyin: n.pinyin, transcript, verdict, attempt, outcome: productionSentenceOutcome(attempt, verdict) });
}
for (const verdict of ['contains', 'exact', 'wrong', null] as const) {
  attempts.push({ cardType: 'meaning_to_hanzi', hanzi: '银行', pinyin: '', transcript: '我去银行取钱', verdict, attempt: isProductionSentenceAttempt({ cardType: 'meaning_to_hanzi', hanzi: '银行', transcript: '我去银行取钱', verdict }), outcome: null });
}

const EX = [
  null,
  { key: 'k', english: 'I’m going to the bank to get money.', hanzi: '我去银行取钱。', pinyin: 'Wǒ qù yínháng qǔ qián.', fromCard: true },
  { key: 'k', english: ' Let’s go. ', hanzi: ' 我们去银行吧 ', pinyin: null, fromCard: false },
];
const requests = [] as unknown[];
for (const word of ['银行', ' 请假 ']) for (const english of ['bank', '  ', null, 'to ask for time off, with a meaning long enough that the focus line has to be cut down to the limit of one hundred and twenty']) for (const example of EX) {
  for (const answer of [' 我去银行拿钱 ', '你需要请假。']) {
    requests.push({ word, english, answer, example, request: productionSentenceRequest({ word, english, answer, example }), task: productionSentenceFixTask(word, english, example) });
  }
}

const applies = ['meaning_to_hanzi', 'hanzi_to_meaning'].flatMap((cardType) => ['银行', '请假了吗', '我想去银行取钱', '我去银行。', 'ABC', ''].map((hanzi) => ({ cardType, hanzi, applies: productionSentenceApplies(cardType, hanzi) })));

writeFileSync(join(OUT, 'production-sentence.json'), JSON.stringify({
  labels: { prompt: PRODUCTION_SENTENCE_PROMPT, chosen: PRODUCTION_SENTENCE_CHOSEN, example: PRODUCTION_EXAMPLE_LABEL, max: PRODUCTION_EXAMPLES_MAX, maxChars: PRODUCTION_EXAMPLE_MAX_CHARS, target: PRODUCTION_EXAMPLES_TARGET, reason: PRODUCTION_TOPUP_REASON },
  examples, topUps, attempts, requests, applies, shownKeys, shownExamples, picks, chosenOf,
}));
