/**
 * Jev experiment, part 2 (docs/experiments/JEV.md "Part 2: a rubric of small questions"): instead of ONE
 * right / close / wrong question, ask Jev several narrow questions about the same answer — does it say what the
 * English asks, would a native speaker understand it, is it natural, any error, would a teacher say it better,
 * (sentence_making) are the target words used right — then derive the verdict in code with rules DECLARED HERE
 * BEFORE THE FIRST RUN, and ask when Claude could be skipped altogether.
 *
 * Pure and unit-tested (rubric.test.mjs). PRIVACY: nothing here returns or renders learner text — only the
 * question definitions (written by us), numbers and counts.
 */
import { LABELS, cohenKappa } from './lib.mjs';

// ============ The questions ============

const SPOKEN_RULE = 'A SPOKEN answer is a speech-recognition transcript with its punctuation removed: never judge punctuation or pauses; fillers (嗯, 那个) and restarts are not mistakes; a homophone the recogniser picked (在/再, 他/她, 的/得/地, 做/作) or digits for a number are the recogniser\'s, not the learner\'s; neither is one missing or doubled little word (是, 的, 了, 一, 个).';

const ANSWER_CONTEXT = {
  context: 'A Chinese learner answered a lesson exercise: say the English (given in the state) in Chinese. The state gives the English, ONE model answer (only one of many correct ways to say it, written by someone else) and the learner\'s answer in <learner_answer>. Judge only the learner\'s answer.',
  rules: [
    'Different but natural wording or word order from the model answer is fine; never mark an answer down just for differing from it.',
    'Optional words (了, 的, 很, a subject Chinese leaves out) are never mistakes.',
    'Arabic digits and Chinese numerals are the same.',
    SPOKEN_RULE,
    'When the learner only HEARD the Chinese: he / she / it (他 / 她 / 它), a tense or a number the Chinese does not mark are never mistakes.',
  ],
};

const SENTENCE_CONTEXT = {
  context: 'A Chinese learner had to make their OWN Chinese sentence using the target words (in the situation of the task, if a task is given). The state lists the target words, the task and the learner\'s sentence. Judge only the learner\'s sentence.',
  rules: [
    'Any content that plausibly fits the task is fine; there is no model answer.',
    SPOKEN_RULE,
  ],
};

/**
 * The rubric's questions for one kind of exercise (Jev request objects, keyed by question id). Every question
 * gets the same context + rules; its own `question`. Score levels go from the worst (0) to the best.
 */
export function rubricQuestions(kind) {
  const sentence = kind === 'sentence';
  const ctx = sentence ? SENTENCE_CONTEXT : ANSWER_CONTEXT;
  const it = sentence ? 'the sentence' : 'the answer';
  const q = (question) => ({ ...ctx, question });
  const out = {
    meaning: sentence
      ? {
        type: 'choice',
        instructions: q('Does the learner\'s sentence make sense as a whole, and fit the task?'),
        criteria: {
          yes: 'It makes sense as a whole and fits the task (any task, or no task given).',
          partly: 'It roughly makes sense, but one part does not hang together with the rest, or it only loosely fits the task.',
          no: 'It does not make sense, or it ignores the task.',
        },
      }
      : {
        type: 'choice',
        instructions: q('Does the learner\'s answer say what the English asks?'),
        criteria: {
          yes: 'It says everything the English says — the same message, perhaps in other words. Nothing important is missing, added or changed.',
          partly: 'The main message is there, but one piece is missing, added or changed: a time, a negation, who does what to whom, a number, a detail of the English.',
          no: 'It says something else, or so little of the English that the message does not come across.',
        },
      },
    understandable: {
      type: 'score',
      instructions: q(`Would a native Chinese speaker understand ${it}?`),
      criteria: [
        'A native speaker could not understand it, or would understand something different from what was meant.',
        'A native speaker could only guess what was meant, with effort: serious problems such as wrong key words, broken grammar or missing key words.',
        'Clear to a native speaker despite one or two small slips (a particle, a measure word, word order) that do not get in the way of the meaning.',
        'Fully clear at once: nothing gets in the way of understanding.',
      ],
    },
    natural: {
      type: 'score',
      instructions: q(`Would a native Chinese speaker say ${it} this way?`),
      criteria: [
        'No native speaker would say it like this: word for word from English, or a construction Chinese does not use.',
        'Understandable, but clearly a learner\'s phrasing: an awkward word choice, an odd collocation or word order, a missing or extra word a native speaker would notice.',
        'Acceptable: a native speaker might say it, though it is a little stiff, bookish or not the most usual way.',
        'Exactly what a native speaker would naturally say in this situation.',
      ],
    },
    errors: {
      type: 'score',
      instructions: q(`Does ${it} contain a grammar or word-choice error?`),
      criteria: [
        'A serious error: a wrong word that changes the meaning, broken sentence structure, a wrong or missing verb, a negation that says the opposite.',
        'A minor slip a teacher would correct: a wrong or missing particle (了, 的, 过, 吗), measure word or preposition, 不 instead of 没 (or the reverse), a small word-order slip, a clipped or unfinished ending.',
        'No grammar or word-choice error at all.',
      ],
    },
    better: {
      type: 'noul',
      instructions: q(`Would a Chinese teacher suggest a better way to say ${it}?`),
      criteria: {
        true: 'A teacher would correct or rephrase something: a mistake, an unnatural word or construction, or a clearer way to say it.',
        false: 'A teacher would accept it as it is; at most they would mention a different, equally good wording.',
      },
    },
  };
  if (sentence) {
    out.words = {
      type: 'noul',
      instructions: q('Does the learner\'s sentence use every target word, each one correctly?'),
      criteria: {
        true: 'Every target word appears and is used with the right meaning and in the right grammatical role, as a native speaker would use it.',
        false: 'A target word is missing, or used with the wrong meaning or in the wrong grammatical role.',
      },
    };
  }
  return out;
}

/** The same definitions as text, for the one-call Haiku rubric baseline (its system prompt). */
export function rubricSystemText(kind) {
  const qs = rubricQuestions(kind);
  const ctx = kind === 'sentence' ? SENTENCE_CONTEXT : ANSWER_CONTEXT;
  const L = [ctx.context, '', 'Rules:', ...ctx.rules.map((r) => `- ${r}`), '', 'Answer each field of the rubric tool:'];
  const m = qs.meaning;
  L.push(`- meaning — ${m.instructions.question}`, ...Object.entries(m.criteria).map(([k, v]) => `  - ${k}: ${v}`));
  for (const id of ['understandable', 'natural']) {
    L.push(`- ${id} (1–${qs[id].criteria.length}) — ${qs[id].instructions.question}`, ...qs[id].criteria.map((v, i) => `  - ${i + 1}: ${v}`));
  }
  const ERR = ['serious', 'minor', 'none'];
  L.push(`- errors — ${qs.errors.instructions.question}`, ...qs.errors.criteria.map((v, i) => `  - ${ERR[i]}: ${v}`));
  L.push(`- better_way (true / false) — ${qs.better.instructions.question}`, `  - true: ${qs.better.criteria.true}`, `  - false: ${qs.better.criteria.false}`);
  if (qs.words) L.push(`- words_ok (true / false) — ${qs.words.instructions.question}`, `  - true: ${qs.words.criteria.true}`, `  - false: ${qs.words.criteria.false}`);
  L.push('', 'Give only the rubric, with the rubric tool.');
  return L.join('\n');
}

/** The Haiku rubric tool's input schema. */
export function rubricToolSchema(kind) {
  const props = {
    meaning: { type: 'string', enum: ['yes', 'partly', 'no'] },
    understandable: { type: 'integer', enum: [1, 2, 3, 4] },
    natural: { type: 'integer', enum: [1, 2, 3, 4] },
    errors: { type: 'string', enum: ['none', 'minor', 'serious'] },
    better_way: { type: 'boolean' },
  };
  if (kind === 'sentence') props.words_ok = { type: 'boolean' };
  return { type: 'object', properties: props, required: Object.keys(props) };
}

// ============ Reading the answers into signals ============

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const ERRORS = ['serious', 'minor', 'none'];

/**
 * Jev answers (keyed by question id) → the signals every rule reads, or null when one is missing.
 * meaning: { choice, p: { yes, partly, no }, conf } · understandable / natural: { score 0..3, level 1..4, conf } ·
 * errors: { score 0..2, level 'serious' | 'minor' | 'none', p_none, p_serious, conf } · better / words: { p } (Noul).
 * A Score's level is its score ROUNDED to the nearest level (declared before the first run).
 */
export function readJevRubric(kind, answers) {
  const a = answers ?? {};
  const choice = a.meaning;
  if (!choice || !['yes', 'partly', 'no'].includes(choice.choice)) return null;
  const p = { yes: 0, partly: 0, no: 0 };
  for (const k of Object.keys(p)) p[k] = num(choice.probabilities?.[k]) ?? (choice.choice === k ? 1 : 0);
  const score = (id, levels) => {
    const s = num(a[id]?.score);
    if (s == null) return null;
    const probs = Array.from({ length: levels }, (_, i) => num(a[id]?.probabilities?.[String(i)]) ?? 0);
    return { score: s, round: Math.max(0, Math.min(levels - 1, Math.round(s))), probs, conf: num(a[id]?.confidence) };
  };
  const u = score('understandable', 4);
  const n = score('natural', 4);
  const e = score('errors', 3);
  const better = num(a.better?.noul);
  const words = kind === 'sentence' ? num(a.words?.noul) : null;
  if (!u || !n || !e || better == null || (kind === 'sentence' && words == null)) return null;
  return {
    meaning: { choice: choice.choice, p, conf: num(choice.confidence) },
    understandable: { score: u.score, level: u.round + 1, conf: u.conf },
    natural: { score: n.score, level: n.round + 1, conf: n.conf },
    errors: { score: e.score, level: ERRORS[e.round], p_none: e.probs[2], p_serious: e.probs[0], conf: e.conf },
    better: { p: better },
    words: kind === 'sentence' ? { p: words } : null,
  };
}

/** The Haiku rubric tool's input → the same signals (probabilities 0 / 1, confidence 1), or null. */
export function readHaikuRubric(kind, input) {
  const x = input ?? {};
  if (!['yes', 'partly', 'no'].includes(x.meaning)) return null;
  const lvl = (v) => (Number.isInteger(v) && v >= 1 && v <= 4 ? v : null);
  const u = lvl(x.understandable);
  const n = lvl(x.natural);
  if (u == null || n == null || !ERRORS.includes(x.errors) || typeof x.better_way !== 'boolean') return null;
  if (kind === 'sentence' && typeof x.words_ok !== 'boolean') return null;
  const ei = ERRORS.indexOf(x.errors);
  return {
    meaning: { choice: x.meaning, p: { yes: +(x.meaning === 'yes'), partly: +(x.meaning === 'partly'), no: +(x.meaning === 'no') }, conf: 1 },
    understandable: { score: u - 1, level: u, conf: 1 },
    natural: { score: n - 1, level: n, conf: 1 },
    errors: { score: ei, level: x.errors, p_none: +(ei === 2), p_serious: +(ei === 0), conf: 1 },
    better: { p: x.better_way ? 1 : 0 },
    words: kind === 'sentence' ? { p: x.words_ok ? 1 : 0 } : null,
  };
}

// ============ The rules (declared before the first run — do not tune on the results) ============

const wordsYes = (s) => !s.words || s.words.p >= 0.5;
const wordsNo = (s) => !!s.words && s.words.p < 0.5;

/**
 * signals → right / close / wrong. Natural / understandable are on the 1–4 scale.
 * - all:    right = meaning yes ∧ errors none ∧ natural ≥ 3 (∧ words yes); wrong = meaning no ∨ errors serious ∨ understandable ≤ 2 (∨ words no); else close.
 * - strict: `all`, and right also needs "a teacher would NOT say it better" (noul < 0.5).
 * - core:   only meaning + errors (+ words): right = meaning yes ∧ errors none; wrong = meaning no ∨ errors serious.
 * - prob:   right when P(meaning yes) × P(errors none) × (1 − P(better)) (× P(words)) ≥ 0.5; wrong when P(meaning no) ≥ 0.5 ∨ P(errors serious) ≥ 0.5 ∨ understandable score < 1.5 (∨ P(words) < 0.3); else close.
 */
export const RULES = {
  all: (s) => {
    if (s.meaning.choice === 'no' || s.errors.level === 'serious' || s.understandable.level <= 2 || wordsNo(s)) return 'wrong';
    if (s.meaning.choice === 'yes' && s.errors.level === 'none' && s.natural.level >= 3 && wordsYes(s)) return 'right';
    return 'close';
  },
  strict: (s) => {
    const base = RULES.all(s);
    if (base === 'right' && s.better.p >= 0.5) return 'close';
    return base;
  },
  core: (s) => {
    if (s.meaning.choice === 'no' || s.errors.level === 'serious' || wordsNo(s)) return 'wrong';
    if (s.meaning.choice === 'yes' && s.errors.level === 'none' && wordsYes(s)) return 'right';
    return 'close';
  },
  prob: (s) => {
    if (s.meaning.p.no >= 0.5 || s.errors.p_serious >= 0.5 || s.understandable.score < 1.5 || (s.words && s.words.p < 0.3)) return 'wrong';
    const clean = s.meaning.p.yes * s.errors.p_none * (1 - s.better.p) * (s.words ? s.words.p : 1);
    return clean >= 0.5 ? 'right' : 'close';
  },
};

/**
 * Gates: when could the app show a final ✓ and NOT call Claude? `single` = the one-question Jev answer for the same
 * example ({ label, confidence }) or null. Declared before the first run.
 * - clean:      rule `all` says right ∧ P(better) < 0.3 ∧ meaning and errors confidence ≥ 0.7.
 * - very_clean: P(meaning yes) ≥ 0.9 ∧ P(errors none) ≥ 0.9 ∧ natural 4 ∧ understandable 4 ∧ P(better) < 0.2 (∧ P(words) ≥ 0.9).
 * - no_flag:    meaning yes ∧ P(better) < 0.2 (∧ words yes) — "call Claude whenever any question flags an improvement", reduced to its two flags.
 * - clean_and_single: `clean` ∧ the single Jev question also says right.
 */
export const GATES = {
  clean: (s) => RULES.all(s) === 'right' && s.better.p < 0.3 && (s.meaning.conf ?? 0) >= 0.7 && (s.errors.conf ?? 0) >= 0.7,
  very_clean: (s) => s.meaning.p.yes >= 0.9 && s.errors.p_none >= 0.9 && s.natural.level === 4 && s.understandable.level === 4 && s.better.p < 0.2 && (!s.words || s.words.p >= 0.9),
  no_flag: (s) => s.meaning.choice === 'yes' && s.better.p < 0.2 && wordsYes(s),
  clean_and_single: (s, single) => GATES.clean(s) && single?.label === 'right',
};

/** Gates on the single Jev question alone (the first experiment's guarded ✓), for comparison. */
export const SINGLE_GATES = {
  single_conf_0_8: (single) => single?.label === 'right' && (single.confidence ?? 0) >= 0.8,
  single_conf_0_9: (single) => single?.label === 'right' && (single.confidence ?? 0) >= 0.9,
};

// ============ Each question on its own ============

/**
 * One question's discrete level (for its distribution) and its own 3-way guess (declared before the first run):
 * meaning yes / partly / no → right / close / wrong; understandable 4 → right, 3 → close, ≤ 2 → wrong;
 * natural ≥ 3 → right, 2 → close, 1 → wrong; errors none / minor / serious → right / close / wrong;
 * better no → right, yes → close; words yes → right, no → wrong. `value` = higher means "more right" (for the AUC).
 */
export const QUESTIONS = {
  meaning: { level: (s) => s.meaning.choice, guess: (s) => ({ yes: 'right', partly: 'close', no: 'wrong' })[s.meaning.choice], value: (s) => s.meaning.p.yes + 0.5 * s.meaning.p.partly },
  understandable: { level: (s) => s.understandable.level, guess: (s) => (s.understandable.level === 4 ? 'right' : s.understandable.level === 3 ? 'close' : 'wrong'), value: (s) => s.understandable.score },
  natural: { level: (s) => s.natural.level, guess: (s) => (s.natural.level >= 3 ? 'right' : s.natural.level === 2 ? 'close' : 'wrong'), value: (s) => s.natural.score },
  errors: { level: (s) => s.errors.level, guess: (s) => ({ none: 'right', minor: 'close', serious: 'wrong' })[s.errors.level], value: (s) => s.errors.score },
  better: { level: (s) => (s.better.p >= 0.5 ? 'yes' : 'no'), guess: (s) => (s.better.p >= 0.5 ? 'close' : 'right'), value: (s) => 1 - s.better.p },
  words: { level: (s) => (s.words ? (s.words.p >= 0.5 ? 'yes' : 'no') : null), guess: (s) => (s.words ? (s.words.p >= 0.5 ? 'right' : 'wrong') : null), value: (s) => (s.words ? s.words.p : null) },
};

/** Area under the ROC curve of `value` for "Claude said right" (ties count half); null when one class is empty. */
export function auc(items) {
  const pos = items.filter((x) => x.positive && Number.isFinite(x.value)).map((x) => x.value);
  const neg = items.filter((x) => !x.positive && Number.isFinite(x.value)).map((x) => x.value);
  if (!pos.length || !neg.length) return null;
  let s = 0;
  for (const p of pos) for (const n of neg) s += p > n ? 1 : p === n ? 0.5 : 0;
  return s / (pos.length * neg.length);
}

/**
 * Per question: its distribution against Claude's verdict, its own guess's agreement, and its AUC for right vs not.
 * `rows`: [{ reference, signals }] (signals null = skipped).
 */
export function questionStats(rows) {
  const out = {};
  for (const [id, q] of Object.entries(QUESTIONS)) {
    const usable = rows.filter((r) => r.signals && q.level(r.signals) != null);
    if (!usable.length) continue;
    const dist = {};
    for (const r of usable) {
      const lv = String(q.level(r.signals));
      dist[lv] ??= { right: 0, close: 0, wrong: 0 };
      dist[lv][r.reference]++;
    }
    const pairs = usable.map((r) => [r.reference, q.guess(r.signals)]);
    out[id] = {
      n: usable.length,
      dist,
      exact: pairs.filter(([a, b]) => a === b).length / pairs.length,
      binary: pairs.filter(([a, b]) => (a === 'right') === (b === 'right')).length / pairs.length,
      kappa: cohenKappa(pairs),
      auc_right: auc(usable.map((r) => ({ positive: r.reference === 'right', value: q.value(r.signals) }))),
    };
  }
  return out;
}

/** A gate's coverage (of every answer asked) and precision (Claude also said right among those it passes). */
export function gateStats(rows, pass) {
  const n = rows.length;
  const passed = rows.filter((r) => pass(r));
  const by = { right: 0, close: 0, wrong: 0 };
  for (const r of passed) by[r.reference]++;
  const rights = rows.filter((r) => r.reference === 'right').length;
  return {
    n, skipped: passed.length, coverage: n ? passed.length / n : null,
    precision: passed.length ? by.right / passed.length : null,
    by_reference: by,
    recall_of_right: rights ? by.right / rights : null,
  };
}

// ============ An exploratory combination, cross-validated (NOT pre-declared) ============

/** The features of one answer's signals (all in 0..1 or 0..3). */
export function features(s) {
  return [s.meaning.p.yes, s.meaning.p.no, s.understandable.score / 3, s.natural.score / 3, s.errors.score / 2, s.better.p, s.words ? s.words.p : 1];
}

/** L2-regularised logistic regression by gradient descent on standardised features → predict(x) = P(y = 1). */
export function fitLogistic(X, y, { l2 = 0.1, steps = 600, lr = 0.5 } = {}) {
  const d = X[0]?.length ?? 0;
  const mean = Array.from({ length: d }, (_, j) => X.reduce((s, x) => s + x[j], 0) / X.length);
  const sd = Array.from({ length: d }, (_, j) => Math.sqrt(X.reduce((s, x) => s + (x[j] - mean[j]) ** 2, 0) / X.length) || 1);
  const Z = X.map((x) => x.map((v, j) => (v - mean[j]) / sd[j]));
  const w = new Array(d).fill(0);
  let b = 0;
  const sig = (t) => 1 / (1 + Math.exp(-t));
  for (let it = 0; it < steps; it++) {
    const gw = new Array(d).fill(0);
    let gb = 0;
    for (let i = 0; i < Z.length; i++) {
      const err = sig(Z[i].reduce((s, v, j) => s + v * w[j], b)) - y[i];
      for (let j = 0; j < d; j++) gw[j] += err * Z[i][j];
      gb += err;
    }
    for (let j = 0; j < d; j++) w[j] -= lr * (gw[j] / Z.length + l2 * w[j]);
    b -= lr * (gb / Z.length);
  }
  return (x) => sig(x.reduce((s, v, j) => s + ((v - mean[j]) / sd[j]) * w[j], b));
}

/**
 * k-fold cross-validated 3-way verdicts from two logistic models (P(right), P(wrong)): right when P(right) ≥ 0.5,
 * else wrong when P(wrong) ≥ 0.5, else close. Every answer's verdict comes from a model that never saw it.
 * `rows`: [{ reference, signals }] with signals. Returns the predicted labels in order.
 */
export function crossValidatedLabels(rows, k = 5, seed = 7) {
  const { pRight, pWrong } = crossValidatedProbs(rows, k, seed);
  return rows.map((_, i) => (pRight[i] == null ? null : pRight[i] >= 0.5 ? 'right' : pWrong[i] >= 0.5 ? 'wrong' : 'close'));
}

/**
 * k-fold cross-validated P(Claude says right) and P(Claude says wrong) per answer, each from models that never saw
 * that answer. Features = the rubric's (`features`) plus `extra` per row when given (e.g. the single Jev question's
 * P(right)). `rows`: [{ reference, signals, extra? }].
 */
export function crossValidatedProbs(rows, k = 5, seed = 7) {
  const idx = rows.map((_, i) => i);
  let t = seed;
  const rand = () => { t = (t * 1103515245 + 12345) % 2147483648; return t / 2147483648; };
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const x = (r) => [...features(r.signals), ...(r.extra ?? [])];
  const pRight = new Array(rows.length).fill(null);
  const pWrong = new Array(rows.length).fill(null);
  for (let f = 0; f < k; f++) {
    const test = new Set(idx.filter((_, i) => i % k === f));
    const train = rows.filter((_, i) => !test.has(i));
    if (!train.length) continue;
    const X = train.map(x);
    const fitR = fitLogistic(X, train.map((r) => +(r.reference === 'right')));
    const fitW = fitLogistic(X, train.map((r) => +(r.reference === 'wrong')));
    for (const i of test) { pRight[i] = fitR(x(rows[i])); pWrong[i] = fitW(x(rows[i])); }
  }
  return { pRight, pWrong };
}

/** Thresholds for a cross-validated "skip Claude" gate on P(right). */
export const CV_GATE_THRESHOLDS = [0.6, 0.7, 0.8, 0.9];

/**
 * How often two runs of the same questions (one request each vs all in one request) give the same discrete answer,
 * per question. `pairs`: [[signalsA, signalsB]].
 */
export function modeAgreement(pairs) {
  const out = {};
  for (const [id, q] of Object.entries(QUESTIONS)) {
    const usable = pairs.filter(([a, b]) => a && b && q.level(a) != null && q.level(b) != null);
    if (!usable.length) continue;
    out[id] = { n: usable.length, same: usable.filter(([a, b]) => String(q.level(a)) === String(q.level(b))).length / usable.length };
  }
  const both = pairs.filter(([a, b]) => a && b);
  if (both.length) out.rule_all = { n: both.length, same: both.filter(([a, b]) => RULES.all(a) === RULES.all(b)).length / both.length };
  return out;
}

export { LABELS };

// ============ The report (aggregates only) ============

const pct = (x) => (x == null ? '–' : `${(x * 100).toFixed(1)}%`);
const msf = (x) => (x == null ? '–' : `${Math.round(x)} ms`);
const usd = (x) => (x == null ? '–' : `$${x < 0.001 ? x.toFixed(6) : x.toFixed(4)}`);
const k2 = (x) => (x == null ? '–' : x.toFixed(2));

function gateTable(L, gates) {
  L.push('| gate | skipped | coverage | precision | Claude ≈ among them | Claude ✗ among them | Claude\'s ✓ caught |', '|---|---|---|---|---|---|---|');
  for (const [g, x] of Object.entries(gates)) L.push(`| ${g} | ${x.skipped} | ${pct(x.coverage)} | ${pct(x.precision)} | ${x.by_reference.close} | ${x.by_reference.wrong} | ${pct(x.recall_of_right)} |`);
  L.push('');
}

/** Part 2's section of the job summary. `analysis` from run.mjs `rubricAnalysis`. */
export function renderRubricReport(analysis) {
  const L = [];
  L.push('# Part 2 — the rubric (several narrow questions, the verdict derived in code)', '');
  L.push(`Compared on the **${analysis.common}** examples (of ${analysis.asked}) that every rubric source answered; the baselines are re-scored on the same examples. Rules and gates were declared in \`rubric.mjs\` before the first run; the CV logistic row is exploratory (5-fold cross-validated, so never fitted on the answers it scores).`, '');
  L.push('| Source · rule | exact 3-way | right vs not | κ | ✓ precision | ✗ recall | ≈ recall | latency p50 | p90 | cost / answer |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const r of analysis.rows) {
    const a = r.agg;
    L.push(`| ${r.name} | ${pct(a.exact)} | ${pct(a.binary)} | ${k2(a.kappa)} | ${pct(a.per_class.right.precision)} | ${pct(a.per_class.wrong.recall)} | ${pct(a.per_class.close.recall)} | ${msf(r.latency?.p50)} | ${msf(r.latency?.p90)} | ${usd(r.cost_per_answer)} |`);
  }
  L.push('');
  for (const s of analysis.sources) {
    L.push(`## ${s.name}`, '');
    const errs = Object.entries(s.errors).map(([k, v]) => `${k}×${v}`).join(', ') || '0';
    L.push(`Answered ${s.answered} / ${s.asked} · errors ${errs} · latency of the set p50 ${msf(s.latency.p50)}, p90 ${msf(s.latency.p90)}, max ${msf(s.latency.max)} · sets with no retry (${s.latency_clean.n}): p50 ${msf(s.latency_clean.p50)}, p90 ${msf(s.latency_clean.p90)} · cost / answer ${usd(s.cost_per_answer)}`, '');
    L.push('Each question on its own (its declared guess → right / close / wrong; AUC = how well its value ranks Claude\'s "right" above the rest, 0.5 = chance):', '');
    L.push('| question | n | exact 3-way | right vs not | κ | AUC (right vs not) |', '|---|---|---|---|---|---|');
    for (const [id, q] of Object.entries(s.questions)) L.push(`| ${id} | ${q.n} | ${pct(q.exact)} | ${pct(q.binary)} | ${k2(q.kappa)} | ${k2(q.auc_right)} |`);
    L.push('', 'Distribution (rows = the question\'s answer, columns = Claude\'s stored verdict):', '');
    L.push('| question = answer | n | Claude right | close | wrong | % right |', '|---|---|---|---|---|---|');
    for (const [id, q] of Object.entries(s.questions)) {
      for (const [lv, c] of Object.entries(q.dist).sort()) {
        const n = c.right + c.close + c.wrong;
        L.push(`| ${id} = ${lv} | ${n} | ${c.right} | ${c.close} | ${c.wrong} | ${pct(n ? c.right / n : null)} |`);
      }
    }
    L.push('', '"Skip Claude" gates (coverage = share of all answers that would get a final ✓ with no Claude call; precision = of those, how many Claude also called right):', '');
    gateTable(L, s.gates);
    if (s.cv_gates && Object.keys(s.cv_gates).length) {
      L.push('Cross-validated gates (EXPLORATORY: P(right) from 5-fold logistic models that never saw the answer they score):', '');
      gateTable(L, s.cv_gates);
    }
    if (s.by_type) {
      L.push('By exercise type:', '', '| rule | type | n | exact 3-way | right vs not |', '|---|---|---|---|---|');
      for (const [rule, types] of Object.entries(s.by_type)) for (const [t, v] of Object.entries(types)) L.push(`| ${rule} | ${t} | ${v.n} | ${pct(v.exact / v.n)} | ${pct(v.binary / v.n)} |`);
      L.push('');
    }
  }
  if (analysis.mode_agreement) {
    L.push('## One request per question vs all questions in one request: same answers?', '');
    L.push('| question | n | same discrete answer |', '|---|---|---|');
    for (const [id, v] of Object.entries(analysis.mode_agreement)) L.push(`| ${id} | ${v.n} | ${pct(v.same)} |`);
    L.push('');
  }
  if (analysis.single_gates) {
    L.push('## Gates on the single Jev question (the first experiment\'s guarded ✓), same examples', '');
    gateTable(L, analysis.single_gates);
  }
  return L.join('\n');
}
