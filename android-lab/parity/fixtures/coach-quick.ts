/**
 * Jev in the Coach (shared/coach/quick.ts + shared/instant-feedback/issues.ts; docs/CHAT.md "Instant read on ✏️ Check" +
 * "⚡ Quick check (beta)"): the issue pills (thresholds, order, the meaning pill, the rubric fallback), Full mode's line
 * while Claude checks, Quick check's main pill, the chain (hints on demand with the literal reading, the answer, the
 * finish), the request, and what he said in English (the translation line, the literal reading).
 * Writes coach-quick.json; core CoachQuickParityTest asserts InstantIssues.kt + CoachQuick.kt match exactly.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { instantRoute, type InstantSignals, type InstantResult } from '../../../shared/instant-feedback/instant';
import {
  INSTANT_ISSUES, INSTANT_ISSUE_LABEL, INSTANT_ISSUE_THRESHOLD, INSTANT_MAX_ISSUE_PILLS, MEANING_OFF_LABEL, MEANING_UNCLEAR_LABEL,
  firedIssues, issuePills, parseIssueProbs, type InstantIssueProbs,
} from '../../../shared/instant-feedback/issues';
import {
  coachCheckingLine, coachInstantRequest, emptyQuickChain, quickAddAttempt, quickAddHint, quickFinishLabel, quickFinished,
  quickHelpLabel, quickIssuePills, quickMainPill, quickNextHelp, quickPassed, quickShowAnswer, parseCoachMode,
  COACH_CLAUDE_CHECKING, COACH_LOOKS_NATURAL, COACH_MODE_LABEL, COACH_QUICK_CHECK_LABEL, COACH_QUICK_TITLE, COACH_QUICK_TOGGLE_A11Y, COACH_MODE_NOTE, COACH_MODE_NOTE_MS, QUICK_EXPLAIN_ANYWAY_LABEL,
  QUICK_EXPLAIN_LABEL, QUICK_FAILED, QUICK_GO_FURTHER_LABEL, QUICK_HELP_FAILED, QUICK_HELP_OFFLINE, QUICK_HINT_LEVEL_NAME, QUICK_MEANING_PLACEHOLDER,
  QUICK_NEXT_SENTENCE_LABEL, QUICK_OFFLINE, QUICK_PLACEHOLDER, QUICK_TRY_AGAIN_LABEL, QUICK_NATURAL, QUICK_NOT_YET,
  QUICK_LITERAL_LEAD, QUICK_LITERAL_SKIP_PILLS, quickLiteralLine, quickLiteralReading, quickTranslationLine,
  type QuickChain, type QuickHelp, type QuickLiteral,
  quickFreshReason, quickSentenceOverlap, quickStale, quickTouch, QUICK_NEW_SENTENCE_LABEL, QUICK_SAME_SENTENCE_MIN, QUICK_STALE_MS,
} from '../../../shared/coach/quick';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: coach-quick <out-dir>');
mkdirSync(OUT, { recursive: true });

const MEANINGS = ['yes', 'partly', 'no'] as const;
const LEVELS = [1, 2, 3, 4] as const;
const ERRORS = ['none', 'minor', 'serious'] as const;
const P_BETTER = [0.05, 0.3, 0.6, 0.9];
const ISSUE_MAPS: InstantIssueProbs[] = [
  {},
  { word_order: 0.69 },
  { word_order: 0.7, aspect: 0.95 },
  { word_order: 0.79, unnatural: 0.81, de: 0.7, extra_word: 0.89 },
  { negation: 0.8, word_order: 0.8, measure_word: 0.9, question_form: 0.99 },
  { missing_word: 0.76, extra_word: 0.9, measure_word: 0.5, negation: 0.49 },
];

const reads = [] as unknown[];
for (const meaning of MEANINGS) for (const understandable of LEVELS) for (const natural of LEVELS) for (const errors of ERRORS) for (const p_better of P_BETTER) {
  const signals: InstantSignals = { meaning, p_meaning_yes: meaning === 'yes' ? 0.9 : 0.2, understandable, natural, errors, p_better };
  const result = instantRoute(signals);
  reads.push({
    signals,
    passed: quickPassed(result),
    main: quickMainPill(result),
    checking: coachCheckingLine(result),
    checkingDone: coachCheckingLine(result, { claudeDone: true }),
    pills: ISSUE_MAPS.map((issues) => ({ issues, given: quickIssuePills(result, issues, true), plain: issuePills(result, issues, { meaningGiven: false }) })),
  });
}

const fired = ISSUE_MAPS.map((issues) => ({ issues, fired: firedIssues(issues) }));
const parsed = [
  { word_order: 1.4, de: -1, bogus: 0.9, aspect: 'x', negation: 0.5 },
  null,
  [0.5],
  { unnatural: 0.81 },
].map((raw) => ({ raw, out: parseIssueProbs(raw) }));

const requests = [
  ['hello', {}],
  [' 我去银行 ', {}],
  ['我去银行', { spoken: true, meaning: ' I go to the bank ' }],
  ['我去银行', { spoken: false, meaning: '' }],
  ['我去银行', { meaning: 'x'.repeat(250) }],
].map(([text, opts]) => ({ text, opts, out: coachInstantRequest(text as string, opts as { spoken?: boolean; meaning?: string }) }));

// Chain scenarios: each op → the chain's state after it.
const r = (s: Partial<InstantSignals>): InstantResult => instantRoute({ meaning: 'yes', p_meaning_yes: 0.95, understandable: 4, natural: 4, errors: 'none', p_better: 0.05, ...s });
const CLEAN = r({});
const OFF = r({ natural: 2, p_better: 0.85 });
const MINOR = r({ understandable: 3, errors: 'minor', p_better: 0.4 });
type Op = { op: 'attempt'; text: string; read: 'clean' | 'off' | 'minor' } | { op: 'hint'; level: 1 | 2 | 3; text: string; literal?: QuickLiteral } | { op: 'answer'; text: string; pinyin: string };
const READS = { clean: CLEAN, off: OFF, minor: MINOR };
const SCENARIOS: Op[][] = [
  [{ op: 'attempt', text: '我吃了饭先', read: 'off' }, { op: 'hint', level: 1, text: 'Look at 先' }, { op: 'hint', level: 3, text: 'skip' },
    { op: 'attempt', text: '我吃饭了先', read: 'minor' }, { op: 'hint', level: 2, text: '先 goes first' }, { op: 'hint', level: 3, text: '先吃饭' },
    { op: 'answer', text: '  ', pinyin: '' }, { op: 'answer', text: '我先吃了饭。', pinyin: ' Wǒ xiān chī le fàn. ' }, { op: 'hint', level: 1, text: 'late' },
    { op: 'attempt', text: '我先吃了饭', read: 'clean' }, { op: 'attempt', text: '你好', read: 'off' }],
  [{ op: 'attempt', text: '我先吃饭', read: 'clean' }, { op: 'hint', level: 1, text: 'x' }, { op: 'answer', text: 'y', pinyin: '' }],
  [{ op: 'hint', level: 1, text: 'nothing yet' }, { op: 'attempt', text: '我们吧', read: 'minor' }, { op: 'hint', level: 1, text: '  ' }, { op: 'hint', level: 1, text: 'h1' }],
  // The literal reading: on the first hint of each attempt only; blank lines are no literal.
  [{ op: 'attempt', text: '我看到了电影', read: 'off' }, { op: 'hint', level: 1, text: 'Look at the verb', literal: { reading: ' I caught sight of a film. ', why: '看到 = spotted' } },
    { op: 'hint', level: 2, text: 'A watching verb', literal: { reading: 'again', why: 'again' } },
    { op: 'attempt', text: '我看见了电影', read: 'minor' }, { op: 'hint', level: 3, text: '…看了…', literal: { reading: 'I saw a film.', why: '看见 = saw' } }],
  [{ op: 'attempt', text: '我看到了', read: 'off' }, { op: 'hint', level: 1, text: 'h', literal: { reading: '  ', why: 'x' } }, { op: 'attempt', text: '我看到', read: 'off' },
    { op: 'hint', level: 2, text: 'h2', literal: { reading: 'r', why: ' ' } }],
];
const scenarios = SCENARIOS.map((ops) => {
  let chain: QuickChain = emptyQuickChain();
  const steps = ops.map((o) => {
    if (o.op === 'attempt') chain = quickAddAttempt(chain, { text: o.text, result: READS[o.read], issues: null });
    else if (o.op === 'hint') chain = quickAddHint(chain, o.level, o.text, o.literal);
    else chain = quickShowAnswer(chain, o.text, o.pinyin);
    return {
      ...o,
      attempts: chain.attempts.map((a) => a.text),
      hints: chain.hints,
      answer: chain.answer,
      finished: quickFinished(chain),
      next: quickNextHelp(chain),
      helpLabel: quickHelpLabel(chain),
    };
  });
  return { steps };
});

// What he said, in English: the translation line and the literal reading over helps × the pills he saw.
const HELP: QuickHelp = { explanation: 'e', hints: ['a', 'b', 'c'], corrected: '我最近看了很多视频。', corrected_pinyin: '', ok: false };
const HELPS: Partial<QuickHelp>[] = [
  {},
  { translation: "  I've been watching a lot of videos lately. " },
  { translation: '"I ate first."' },
  { translation: '“ ”' },
  { translation: '「我」' },
  { translation: '‘Quoted’\n twice ' },
  { ok: true, translation: 'Fine.', literal_reading: 'x', literal_why: 'y' },
  { literal_reading: '‘Lately I caught sight of a lot of videos.’', literal_why: '看到 means “caught sight of”,\n  not watching.' },
  { literal_reading: 'Reads oddly', literal_why: null },
  { literal_reading: null, literal_why: 'why' },
  { literal_reading: '  ', literal_why: 'why' },
  { literal_reading: 'I spotted them.', literal_why: 'Say 我最近看了很多视频 instead.' },
  { literal_reading: '我最近看了很多视频', literal_why: 'why' },
  { literal_reading: 'I spotted them.', literal_why: 'It should be 看了.', corrected: '看了' },
  { literal_reading: 'I spotted ①② them.', literal_why: 'ok', corrected: '' },
];
const PILL_SETS: string[][] = [[], ['unnatural'], ['aspect'], ['aspect', 'de', 'measure_word', 'question_form'], ['aspect', 'word_order'], ['meaning']];
const english = HELPS.map((over) => {
  const help = { ...HELP, ...over };
  return {
    help,
    translation: quickTranslationLine(help),
    literal: PILL_SETS.map((pills) => {
      const lit = quickLiteralReading(help, pills);
      return { pills, out: lit, line: lit ? quickLiteralLine(lit) : null };
    }),
  };
});

// A new sentence, a new page: the overlap over sentence pairs, then the fresh reason over chains × sentences × options.
const PAIRS: [string, string][] = [
  ['我去银行', '我去银行。'], ['', ''], ['你好', ''], ['看YouTube', '看youtube！'], ['你好', '您好'], ['谢谢', '多谢'],
  ['我很期待要中国的爱好', '住在新西兰怎么感受？'], ['我很期待要中国的爱好', '我很期待学中国的爱好'], ['我吃了饭先', '我先吃了饭'],
  ['我在家里看书', '我再家里看书'], ['我昨天去了商店', '我想吃饭了'], ['今天天气很好', '这本书多少钱'], ['住在新西兰怎么感受？', '住在新西兰感觉怎么样？'],
  ['我最近看到了很多YouTube视频', '我最近看了很多YouTube视频'], ['😀我们', '我们😀'], ['一二三 123', '一 二 三'],
];
const overlaps = PAIRS.map(([a, b]) => ({ a, b, out: quickSentenceOverlap(a, b) }));
const NOW = 1_800_000_000_000;
const FRESH_CHAINS: { texts: string[]; last: 'clean' | 'off'; at: number | null }[] = [
  { texts: [], last: 'off', at: null },
  { texts: ['我很期待要中国的爱好'], last: 'off', at: NOW - 60_000 },
  { texts: ['我很期待要中国的爱好'], last: 'off', at: NOW - QUICK_STALE_MS },
  { texts: ['我很期待要中国的爱好'], last: 'off', at: NOW - QUICK_STALE_MS - 1 },
  { texts: ['我很期待要中国的爱好'], last: 'off', at: null },
  { texts: ['我很期待要中国的爱好', '我很期待学中国的爱好'], last: 'clean', at: NOW - 60_000 },
  { texts: ['今天天气很好', '这本书多少钱'], last: 'off', at: NOW - 60_000 },
];
const FRESH_TEXTS = ['我很期待学中国的爱好', '住在新西兰怎么感受？', '这本书多少钱呢', '我想吃饭了'];
const fresh = FRESH_CHAINS.map((fc) => {
  let chain: QuickChain = emptyQuickChain();
  fc.texts.forEach((t, i) => { chain = quickAddAttempt(chain, { text: t, result: i === fc.texts.length - 1 ? READS[fc.last] : OFF, issues: null }); });
  if (fc.at !== null) chain = quickTouch(chain, fc.at);
  return {
    ...fc,
    stale: quickStale(chain, NOW),
    out: FRESH_TEXTS.map((text) => ({
      text,
      box: quickFreshReason(chain, text, { now: NOW }),
      handedIn: quickFreshReason(chain, text, { handedIn: true, now: NOW }),
    })),
  };
});

writeFileSync(join(OUT, 'coach-quick.json'), JSON.stringify({
  overlaps, fresh, freshNow: NOW, staleMs: QUICK_STALE_MS, sameMin: QUICK_SAME_SENTENCE_MIN, newSentence: QUICK_NEW_SENTENCE_LABEL,
  reads, fired, parsed, requests, scenarios, english, literalLead: QUICK_LITERAL_LEAD, literalSkip: QUICK_LITERAL_SKIP_PILLS,
  translationNull: quickTranslationLine(null),
  finish: [0, 1, 2, 3, 10].map((n) => ({ n, label: quickFinishLabel(n) })),
  modes: ['quick', 'full', 'x', null].map((v) => ({ v, mode: parseCoachMode(v) })),
  issues: { ids: INSTANT_ISSUES, labels: INSTANT_ISSUE_LABEL, thresholds: INSTANT_ISSUE_THRESHOLD, max: INSTANT_MAX_ISSUE_PILLS, meaningOff: MEANING_OFF_LABEL, meaningUnclear: MEANING_UNCLEAR_LABEL },
  copy: {
    checking: COACH_CLAUDE_CHECKING, looksNatural: COACH_LOOKS_NATURAL, modeLabels: COACH_MODE_LABEL, quickCheck: COACH_QUICK_CHECK_LABEL, title: COACH_QUICK_TITLE,
    toggleA11y: COACH_QUICK_TOGGLE_A11Y, modeNotes: COACH_MODE_NOTE, modeNoteMs: COACH_MODE_NOTE_MS,
    natural: QUICK_NATURAL, notYet: QUICK_NOT_YET, explain: QUICK_EXPLAIN_LABEL, explainAnyway: QUICK_EXPLAIN_ANYWAY_LABEL, goFurther: QUICK_GO_FURTHER_LABEL,
    next: QUICK_NEXT_SENTENCE_LABEL, tryAgain: QUICK_TRY_AGAIN_LABEL, offline: QUICK_OFFLINE, failed: QUICK_FAILED, helpFailed: QUICK_HELP_FAILED,
    helpOffline: QUICK_HELP_OFFLINE, placeholder: QUICK_PLACEHOLDER, meaningPlaceholder: QUICK_MEANING_PLACEHOLDER, levelNames: QUICK_HINT_LEVEL_NAME,
  },
}));
