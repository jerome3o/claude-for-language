/**
 * 🎤 Say it in a sentence on the listening card's answer side (shared/study/saySentence.ts): where it shows, what a take
 * is (over the real spoken check), the hint line, the outcome over each read state, practisedNaturally. Writes
 * say-sentence.json; core SaySentenceParityTest asserts SaySentence.kt matches exactly.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { AnswerVerdict } from '../../../shared/cards/answer';
import { instantRoute, type InstantSignals } from '../../../shared/instant-feedback/instant';
import {
  SAY_SENTENCE_AGAIN, SAY_SENTENCE_CARD_TYPE, SAY_SENTENCE_CHECKING, SAY_SENTENCE_EMPTY, SAY_SENTENCE_LABEL, SAY_SENTENCE_NOTE, SAY_SENTENCE_OFFLINE,
  SAY_SENTENCE_OUTCOMES, SAY_SENTENCE_STOP, practisedNaturally, saySentenceApplies, saySentenceAttempts, saySentenceHint, saySentenceListening,
  saySentenceOutcome, saySentenceTake, type SaySentenceKind, type SaySentenceRead, type SaySentenceTry,
} from '../../../shared/study/saySentence';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: say-sentence <out-dir>');
mkdirSync(OUT, { recursive: true });

const applies = ['audio_to_hanzi', 'meaning_to_hanzi', 'hanzi_to_meaning'].flatMap((cardType) =>
  ['银行', '图书馆', '一会儿', '我去银行。', '我们一起去银行', 'ABC', '', ' 银行 '].map((hanzi) => ({ cardType, hanzi, applies: saySentenceApplies(cardType, hanzi) })));

const NOTES: Array<{ word: string; pinyin: string; alternatives?: string[] }> = [
  { word: '银行', pinyin: 'yínháng' }, { word: '游泳', pinyin: 'yóuyǒng' }, { word: '一会儿', pinyin: 'yíhuìr' },
  { word: '一块儿', pinyin: 'yíkuàir', alternatives: ['一起'] }, { word: '由', pinyin: 'yóu' },
];
const TRANSCRIPTS = ['银行', '银行。', '去银行', '银杭', '音航', '很好', '很好吧', '我想买东西', 'yinhang', '我去银行', '我每天都去银行。', '我去银杭取钱', '我想去游泳池', '我想去油泳池', '游泳',
  '我等一会再走', '我们一起去吧', '这件事由我负责。', '有', '我去商店买东西', '', '   '];
const takes = [] as unknown[];
for (const n of NOTES) for (const transcript of TRANSCRIPTS) {
  const take = saySentenceTake({ word: n.word, alternatives: n.alternatives, pinyin: n.pinyin, transcript });
  takes.push({ ...n, transcript, take, hint: saySentenceHint(take.kind, n.word) });
}
takes.push({ word: '银行', pinyin: null, transcript: '我去银行', take: saySentenceTake({ word: '银行', pinyin: null, transcript: '我去银行' }), hint: null });

const CLEAN: InstantSignals = { meaning: 'yes', p_meaning_yes: 0.96, understandable: 4, natural: 4, errors: 'none', p_better: 0.06 };
const READS: SaySentenceRead[] = [
  { status: 'idle' }, { status: 'loading' }, { status: 'none' }, { status: 'done', result: null },
  { status: 'done', result: instantRoute(CLEAN) },
  { status: 'done', result: instantRoute({ ...CLEAN, natural: 2, p_better: 0.85 }) },
  { status: 'done', result: instantRoute({ ...CLEAN, p_better: 0.3 }) },
];
const outcomes = [] as unknown[];
for (const kind of ['sentence', 'word', 'no_word'] as SaySentenceKind[]) for (const verdict of ['exact', 'sound', 'contains', 'close', 'wrong'] as AnswerVerdict[]) {
  for (const exampleMatch of [false, true]) for (const read of READS) {
    outcomes.push({ kind, verdict, exampleMatch, read: read.status === 'done' ? { status: 'done', route: read.result?.route ?? null } : read, outcome: saySentenceOutcome({ kind, verdict, exampleMatch, read }) });
  }
}

const TRIES: SaySentenceTry[] = [
  { cardId: 'a', outcome: 'flagged' }, { cardId: 'b', outcome: 'no_word' }, { cardId: 'a', outcome: 'clean' }, { cardId: 'c', outcome: 'unsure' },
  { cardId: 'c', outcome: 'failed' },
];
const logs = [[], TRIES, TRIES.slice(0, 2), TRIES.slice(3)].flatMap((tries) => ['a', 'b', 'c', 'z'].map((cardId) => ({
  tries, cardId, natural: practisedNaturally(tries, cardId), attempts: saySentenceAttempts(tries, cardId),
})));

writeFileSync(join(OUT, 'say-sentence.json'), JSON.stringify({
  labels: {
    cardType: SAY_SENTENCE_CARD_TYPE, label: SAY_SENTENCE_LABEL, again: SAY_SENTENCE_AGAIN, stop: SAY_SENTENCE_STOP, checking: SAY_SENTENCE_CHECKING,
    offline: SAY_SENTENCE_OFFLINE, empty: SAY_SENTENCE_EMPTY, note: SAY_SENTENCE_NOTE, listening: saySentenceListening(' 银行 '), outcomes: SAY_SENTENCE_OUTCOMES,
  },
  applies, takes, outcomes, logs,
}));
