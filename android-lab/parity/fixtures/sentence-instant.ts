/**
 * Golden vectors for a lesson's "Make a sentence: instant ✓ first" (docs/INSTANT_FEEDBACK.md): may the instant ✓ show
 * (`sentenceInstantOk` over every signal × target × word count), what the result side shows (`sentenceMakingScreen`),
 * the verdict / when words — and the LATE verdict on the run (shared/study/lessonRun.ts `applyLateVerdict` +
 * `lateVerdictFrames`) over random runs: answers, some counted right on the instant ✓, Claude's verdicts landing later
 * (during the main pass, the retry round, after the end), with the player's bookkeeping. Writes sentence-instant.json;
 * checked by core/…/SentenceInstantParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  instantRoute, sentenceInstantOk, sentenceSoftLine, instantBetterBand, sentenceInstantVerdict, sentenceInstantWhen, sentenceMakingScreen,
  SENTENCE_INSTANT_DETAILS, SENTENCE_INSTANT_END_WAITING, SENTENCE_INSTANT_MAX_WORDS, SENTENCE_SKIP_WAIT, SENTENCE_INSTANT_OK_LABEL,
  type InstantSignals, type InstantTarget, type SentenceMakingClaude,
} from '../../../shared/instant-feedback';
import { spokenWordUse } from '../../../shared/cards/answer';
import {
  advanceRun, applyLateVerdict, lateVerdictFrames, lessonSteps, runCurrent, runUndoFrame, LATE_VERDICT_WAIT_MS, NEW_RUN,
  type LessonRunPhase, type LessonRunState, type LessonRunUndoFrame,
} from '../../../shared/study/lessonRun';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: sentence-instant <out-dir>');
mkdirSync(OUT, { recursive: true });

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = rng(20261202);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

// ---- May the instant ✓ show? ----
const MEANINGS = ['yes', 'partly', 'no'] as const;
const LEVELS = [1, 2, 3, 4] as const;
const ERRORS = ['none', 'minor', 'serious'] as const;
const P_BETTER = [0, 0.1, 0.19999, 0.2, 0.3, 0.34999, 0.35, 0.49999, 0.6];
const TARGETS: Array<InstantTarget | null> = [null, 'correct', 'misused', 'missing'];
const WORDS = [0, 1, 2, 6, 7];
const ok: unknown[] = [];
for (const meaning of MEANINGS) for (const understandable of LEVELS) for (const natural of LEVELS) for (const errors of ERRORS) for (const p_better of P_BETTER) for (const target of TARGETS) {
  const signals: InstantSignals = { meaning, p_meaning_yes: meaning === 'yes' ? 0.9 : 0.2, understandable, natural, errors, p_better, ...(target ? { target } : {}) };
  const result = instantRoute(signals);
  ok.push({ signals, words: WORDS.map((w) => sentenceInstantOk(result, w)), soft: WORDS.map((w) => sentenceSoftLine(result, w)) });
}
const okNull = sentenceInstantOk(null, 1);
const bands = [0, 0.1, 0.19999, 0.2, 0.3, 0.34999, 0.35, 0.49999, 0.5, 1].map((p) => ({ p, band: instantBetterBand(p) }));

// The word chips of a SPOKEN sentence (shared/cards/answer.ts spokenWordUse): as written, or by sound without tones.
const SENTENCES = ['我想住的里我爸爸妈妈很近因为我很爱他们', '我想住得离我爸爸妈妈很近', '我想住在离公司很近的地方', '先你需要编饭', '我对我们的足球队还有希望', '我对这个很有兴趣', '他是我的朋友', 'hello 住的 ok', '', '离离离'];
const SENTENCE_WORDS = ['住得', '离', '煸', '对', '有希望', '希望', '是', '朋友', '十', 'ABC', ''];
const wordUses = SENTENCES.flatMap((sentence) => SENTENCE_WORDS.map((word) => ({ sentence, word, use: spokenWordUse(sentence, word) })));

const CLAUDE: SentenceMakingClaude[] = ['none', 'checking', 'done', 'unavailable'];
const screens = CLAUDE.flatMap((claude) => [false, true].map((instantOk) => ({ claude, instantOk, screen: sentenceMakingScreen(claude, instantOk) })));
const verdicts = [true, false, null].map((right) => ({ right, verdict: sentenceInstantVerdict(right) }));
const whens = [false, true].flatMap((continued) => [false, true].map((finished) => ({ continued, finished, when: sentenceInstantWhen(continued, finished) })));

// ---- Late verdicts on random runs ----
const TYPES = ['note', 'choice', 'scramble', 'sentence_making', 'sentence_making', 'translate', 'match'];
type Pending = { row: number; key: string; phase: LessonRunPhase; points: number };
const runs = Array.from({ length: 160 }, () => {
  const sections = Array.from({ length: int(1, 3) }, () => Array.from({ length: int(1, 4) }, () => pick(TYPES)));
  const spec = { sections: sections.map((types) => ({ exercises: types.map((type) => ({ type })) })) };
  const steps = lessonSteps(spec as never);
  let state: LessonRunState = NEW_RUN;
  let correct = 0;
  let total = 0;
  let rows = 0;
  let frames: LessonRunUndoFrame[] = [];
  let pending: Pending[] = [];
  const actions: unknown[] = [];
  for (let i = 0; i < 60; i++) {
    const cur = runCurrent(state, steps);
    // A late verdict lands now and then — and always once the run is through.
    if (pending.length && (!cur || r() < 0.35)) {
      const p = pending.splice(Math.floor(r() * pending.length), 1)[0];
      const right = r() < 0.5;
      const late = { key: p.key, phase: p.phase, points: p.points, right };
      const t = applyLateVerdict({ state, correct, total }, steps, late);
      frames = lateVerdictFrames(frames, p.row, steps, late);
      state = t.state;
      correct = t.correct;
      total = t.total;
      actions.push({ kind: 'late', row: p.row, key: p.key, phase: p.phase, points: p.points, right, state, correct, total, frames });
      continue;
    }
    if (!cur) break;
    // Answer the exercise on screen: a sentence_making may go on the instant ✓ (right now, Claude later).
    const instant = cur.step.type === 'sentence_making' && r() < 0.6;
    const verdict = !cur.step.scored ? null : instant ? true : r() >= 0.45;
    const frame = runUndoFrame(state, steps, { correct, total }, rows, 0);
    if (frame) frames = [...frames, frame];
    const max = verdict === null ? 0 : 1;
    const points = verdict ? max : 0;
    if (cur.phase === 'main' && max) { correct += points; total += max; }
    if (instant) pending.push({ row: rows, key: cur.step.key, phase: cur.phase, points });
    rows++;
    state = advanceRun(state, steps, verdict);
    actions.push({ kind: 'answer', instant, verdict, state, correct, total });
  }
  pending = [];
  return { sections, actions };
});

writeFileSync(join(OUT, 'sentence-instant.json'), JSON.stringify({
  labels: { ok: SENTENCE_INSTANT_OK_LABEL, details: SENTENCE_INSTANT_DETAILS, end_waiting: SENTENCE_INSTANT_END_WAITING, skip_wait: SENTENCE_SKIP_WAIT, max_words: SENTENCE_INSTANT_MAX_WORDS, wait_ms: LATE_VERDICT_WAIT_MS },
  words: WORDS, ok, ok_null: okNull, bands, word_uses: wordUses, screens, verdicts, whens, runs,
}));
