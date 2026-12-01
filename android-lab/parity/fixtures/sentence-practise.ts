/**
 * 🎤 on the study card's example sentence rows + "Get two sentences right before Good / Easy"
 * (shared/study/sentencePractise.ts): which test a row runs, a take's judgement (the Coach's
 * practise rule; translate takes that aren't the sentence go to Claude), the result / via merge,
 * the spoken translate check's input, the gate (needed / got / locked), which ratings it holds back
 * and its words. Writes sentence-practise.json; core SentencePractiseParityTest asserts SentencePractise.kt matches.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  sentencePractiseMode, sentenceTake, sentencePractiseResult, sentencePractiseVia, showCheckOnline,
  sentenceAnswerCheckInput, sentenceGate, sentenceGateLabel, sentenceStopBar, SENTENCE_PRACTISE_STOP_RECORDING, SENTENCE_PRACTISE_CHECKING_TAKE,
  SENTENCE_PRACTISE_LABEL, SENTENCE_PRACTISE_LISTENING, SENTENCE_PRACTISE_STOP, SENTENCE_PRACTISE_CHECKING,
  SENTENCE_PRACTISE_CHECK_ONLINE, SENTENCE_GATE_TARGET, SENTENCE_GATE_CARD_TYPES,
  sentenceRowStart, sentenceRowStep, sentenceRowResult, sentenceRowCountsForGate, sentenceRowVia, sentenceRowClaudeUse,
  sentenceRowView, sentenceRowLine, SENTENCE_ROW_NATURAL, SENTENCE_ROW_BETTER, SENTENCE_ROW_ICON,
  SENTENCE_ROW_NEEDS_CONNECTION, SENTENCE_ROW_CHECK_FAILED, SENTENCE_ROW_EXPLAINING, SENTENCE_ROW_EXPLAIN_OFFLINE,
  SENTENCE_ROW_EXPLAIN_FAILED,
  type SentencePractiseMode, type SentenceRowEvent,
} from '../../../shared/study/sentencePractise';
import type { AnswerCheckVerdict } from '../../../shared/lesson/answerCheck';
import { instantRoute, type InstantSignals } from '../../../shared/instant-feedback/instant';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: sentence-practise <out-dir>');
mkdirSync(OUT, { recursive: true });

const modes = [] as unknown[];
for (const englishFirst of [false, true]) for (const hanziShown of [false, true]) for (const translation of [null, '', '  ', 'I go to the bank.']) {
  modes.push({ englishFirst, hanziShown, translation, mode: sentencePractiseMode({ englishFirst, hanziShown, translation }) });
}

const targets = ['我去银行。', '他在沙发上占了很多地方。', '你好！', '由你决定吧', '一个苹果'];
const transcripts = [
  '', '我去银行', '我去银行。', '我要去银行', '我去', 'hello', '他在沙发上站了很多地方', '他在沙发上放了很多东西',
  '你好', '你好吗', '油你决定吧', '由你决定吧。', '一个苹果。', '一个平果', 'I went 银行', '我去我去银行',
];
const verdicts: (AnswerCheckVerdict | null)[] = [null, 'correct', 'acceptable', 'almost', 'wrong'];
const takes = [] as unknown[];
for (const mode of ['read', 'translate'] as SentencePractiseMode[]) for (const target of targets) for (const transcript of transcripts) {
  const t = sentenceTake(mode, transcript, target);
  takes.push({
    mode, target, transcript,
    said: t.practised.said,
    state: t.practised.result.state,
    askClaude: t.askClaude,
    results: verdicts.map((v) => sentencePractiseResult(t.practised, v)),
    via: [sentencePractiseVia(t, false), sentencePractiseVia(t, true)],
    checkOnline: [showCheckOnline(t, false, false), showCheckOnline(t, false, true), showCheckOnline(t, true, false)],
  });
}
const failures = (['failed', 'offline', 'empty', null] as const).map((f) => ({ failure: f, result: sentencePractiseResult(null, null, f) }));

const checkInputs = [
  { hanzi: '我去银行。', pinyin: ' wǒ qù yínháng ', translation: ' I go to the bank. ', said: '我要去银行', word: ' 银行 ' },
  { hanzi: '好', pinyin: null, translation: 'Good', said: '好', word: null },
  { hanzi: '好', pinyin: '  ', translation: null, said: '很好', word: '  ' },
].map((c) => ({ ...c, input: sentenceAnswerCheckInput(c, c.said, c.word) }));

// Instant read first on a sentence row: every order of the two replies, every kind of read and verdict.
const sig = (o: Partial<InstantSignals> = {}): InstantSignals => ({
  meaning: 'yes', p_meaning_yes: 0.95, understandable: 4, natural: 4, errors: 'none', p_better: 0.05, ...o,
});
const reads: Record<string, InstantSignals> = {
  clean: sig(),
  quiet_unsure: sig({ p_better: 0.3 }),
  minor: sig({ errors: 'minor', p_better: 0.3 }),
  partly: sig({ meaning: 'partly', p_meaning_yes: 0.4, p_better: 0.3 }),
  more_natural: sig({ natural: 2, p_better: 0.85 }),
  meaning_off: sig({ meaning: 'no', p_meaning_yes: 0.05, p_better: 0.9 }),
  hard: sig({ meaning: 'partly', understandable: 1, natural: 1, errors: 'serious', p_better: 0.97 }),
  serious: sig({ errors: 'serious', natural: 3, p_better: 0.6 }),
};
type Ev = { kind: string; read?: string | null; verdict?: AnswerCheckVerdict };
const toEvent = (e: Ev): SentenceRowEvent => {
  if (e.kind === 'instant') return { kind: 'instant', result: e.read ? instantRoute(reads[e.read]) : null };
  if (e.kind === 'claude') return { kind: 'claude', verdict: e.verdict! };
  if (e.kind === 'claude_quiet') return { kind: 'claude_quiet', instant: instantRoute(reads[e.read!]) };
  return { kind: 'claude_unavailable' };
};
const instantEvents: Ev[] = [null, ...Object.keys(reads)].map((read) => ({ kind: 'instant', read }));
const claudeEvents: Ev[] = [
  ...(['correct', 'acceptable', 'almost', 'wrong'] as AnswerCheckVerdict[]).map((verdict) => ({ kind: 'claude', verdict })),
  { kind: 'claude_quiet', read: 'clean' }, { kind: 'claude_quiet', read: 'quiet_unsure' }, { kind: 'claude_unavailable' },
];
const rowTakes = [
  { transcript: '今天我请客', target: '今天我请客吃饭。' },
  { transcript: '我要去银行', target: '我去银行。' },
];
const rows = [] as unknown[];
for (const t of rowTakes) {
  const take = sentenceTake('translate', t.transcript, t.target);
  for (const a of instantEvents) for (const b of claudeEvents) for (const order of [[a, b], [b, a], [a, b, a, b]]) {
    let check = sentenceRowStart();
    const steps = order.map((e) => {
      check = sentenceRowStep(check, toEvent(e));
      return {
        check,
        result: sentenceRowResult(take.practised, check),
        gate: sentenceRowCountsForGate(take.practised, check),
        via: sentenceRowVia(check),
        claudeUse: sentenceRowClaudeUse(check),
        online: sentenceRowView(check, { online: true }),
        offline: sentenceRowView(check, { online: false }),
      };
    });
    rows.push({ ...t, events: order, steps });
  }
}
const lines = Object.entries(reads).map(([name]) => ({ read: name, line: sentenceRowLine(instantRoute(reads[name])) }));

const gates = [] as unknown[];
const keySets = [[], ['a'], ['a', 'a'], ['a', 'b'], ['a', 'b', 'c']];
for (const enabled of [true, false]) for (const cardType of ['hanzi_to_meaning', 'meaning_to_hanzi', 'audio_to_hanzi', 'other']) for (const sentenceCount of [null, 0, 1, 2, 6, -3]) for (const rightKeys of keySets) {
  const g = sentenceGate({ enabled, cardType, sentenceCount, rightKeys });
  gates.push({
    enabled, cardType, sentenceCount, rightKeys, gate: g,
    label: sentenceGateLabel(g),
  });
}

writeFileSync(join(OUT, 'sentence-practise.json'), JSON.stringify({
  modes, takes, failures, checkInputs, gates, reads, rows, lines,
  rowCopy: {
    natural: SENTENCE_ROW_NATURAL, better: SENTENCE_ROW_BETTER, icon: SENTENCE_ROW_ICON,
    needsConnection: SENTENCE_ROW_NEEDS_CONNECTION, checkFailed: SENTENCE_ROW_CHECK_FAILED,
    explaining: SENTENCE_ROW_EXPLAINING, explainOffline: SENTENCE_ROW_EXPLAIN_OFFLINE, explainFailed: SENTENCE_ROW_EXPLAIN_FAILED,
  },
  copy: {
    label: SENTENCE_PRACTISE_LABEL, listening: SENTENCE_PRACTISE_LISTENING, stop: SENTENCE_PRACTISE_STOP,
    checking: SENTENCE_PRACTISE_CHECKING, checkOnline: SENTENCE_PRACTISE_CHECK_ONLINE,
    target: SENTENCE_GATE_TARGET, cardTypes: SENTENCE_GATE_CARD_TYPES,
    stopRecording: SENTENCE_PRACTISE_STOP_RECORDING, checkingTake: SENTENCE_PRACTISE_CHECKING_TAKE,
    stopBar: [[false, false], [true, false], [false, true], [true, true]].map(([l, f]) => ({ listening: l, finishing: f, bar: sentenceStopBar(l, f) })),
  },
}, null, 1));
