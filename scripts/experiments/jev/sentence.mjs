/**
 * Jev experiment, part 3 (docs/experiments/JEV.md "Part 3: sentence_making — the lesson's grade vs the Coach"): on the
 * stored sentence_making answers only, compare
 *   (a) the grade Claude stored at the time,
 *   (b) the lesson's check re-run now (`checkMadeSentence`, bundled from the worker — whatever it is on the branch run),
 *   (c) the Coach's "✏️ Check my sentence" (`isCorrect`), told the target words + task (`coach_ctx`) and as Jerome
 *       uses it, the sentence alone (`coach_plain`),
 *   (d) Jev: the production instant-feedback rubric for sentence_making + one question PER TARGET WORD ("is 定下来 used,
 *       and used right, for this task?" — correct / misused / missing), designed after Part 2's single "every word
 *       right?" yes/no said yes to 92% of answers.
 *
 * Questions answered (aggregates only):
 * - Jerome's "the Coach says it's fine but the lesson says it isn't": lesson vs Coach agreement, both directions;
 * - "it accepts garbled sentences": how often each grader says right when Jev's strong bad-end flags are up
 *   (understandable ≤ 2, errors = serious, meaning = no, a target word missing / misused);
 * - latency + cost per sentence of each.
 *
 * Pure and unit-tested (sentence.test.mjs). PRIVACY: nothing here returns or renders learner text — only the question
 * definitions (written by us), numbers and counts.
 */
import { percentile } from './lib.mjs';

// ============ The target-word question (Jev) ============

/** Choice options of the per-word question, best first. */
export const TARGET_OPTIONS = ['correct', 'misused', 'missing'];

/**
 * One Jev Choice question about ONE target word. `base` = the production sentence_making context ({ context, rules }).
 * The word is named in the question itself; "missing" allows for the recogniser writing the word with a homophone.
 */
export function targetWordQuestion(word, base) {
  return {
    type: 'choice',
    instructions: {
      ...base,
      question: `How does the learner's sentence use the target word 「${word}」?`,
    },
    criteria: {
      correct: `「${word}」 is in the sentence (a homophone or a 儿 the speech recogniser added or dropped counts as the word) and is used with the meaning, grammatical role and position a native speaker would give it in this sentence, for this task.`,
      misused: `「${word}」 is in the sentence, but with the wrong meaning, in the wrong grammatical role or position, in a collocation a native speaker would not use, or in a way that ignores what the task asks the word to do.`,
      missing: `「${word}」 is not in the sentence (not even as a homophone), or a different word stands where it should be.`,
    },
  };
}

/** The production rubric's questions (keyed by id) + `target_0`, `target_1`, … one per target word. */
export function sentenceQuestions(rubric, words, base) {
  const out = { ...rubric };
  words.forEach((w, i) => { out[`target_${i}`] = targetWordQuestion(w, base); });
  return out;
}

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);

/** Jev's per-word answers → [{ choice, p: { correct, misused, missing } }] (null when one is missing). */
export function readTargets(answers, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = answers?.[`target_${i}`];
    if (!a || !TARGET_OPTIONS.includes(a.choice)) return null;
    const p = Object.fromEntries(TARGET_OPTIONS.map((k) => [k, num(a.probabilities?.[k]) ?? (a.choice === k ? 1 : 0)]));
    out.push({ choice: a.choice, p });
  }
  return out;
}

// ============ Flags ============

/**
 * The flags read from one Jev answer. `signals` = the production `InstantSignals` (meaning, understandable 1–4,
 * natural 1–4, errors, p_better); `targets` = readTargets(). Declared before the first run.
 * - hard_to_follow: understandable ≤ 2 · serious_error: errors = serious · meaning_off: meaning = no
 * - target_missing / target_misused: any word's choice is missing / misused
 * - garbled = hard_to_follow ∨ serious_error ∨ meaning_off (the sentence itself is broken)
 * - strong = garbled ∨ target_missing ∨ target_misused (Part 2's ~97%-not-right ends, + the word question)
 * - soft: P(better) ≥ 0.5 ∨ natural ≤ 2 (Part 2: ~82–91% not right — a nudge, not a veto)
 */
export function sentenceFlags(signals, targets) {
  const f = {
    hard_to_follow: signals.understandable <= 2,
    serious_error: signals.errors === 'serious',
    meaning_off: signals.meaning === 'no',
    target_missing: !!targets?.some((t) => t.choice === 'missing'),
    target_misused: !!targets?.some((t) => t.choice === 'misused'),
    soft: signals.p_better >= 0.5 || signals.natural <= 2,
  };
  f.garbled = f.hard_to_follow || f.serious_error || f.meaning_off;
  f.strong = f.garbled || f.target_missing || f.target_misused;
  return f;
}
export const FLAG_IDS = ['hard_to_follow', 'serious_error', 'meaning_off', 'garbled', 'target_missing', 'target_misused', 'strong', 'soft'];

// ============ The Coach's verdict ============

/** The Coach's check → right / not_right. `isCorrect` is its verdict; a "correction" equal to the sentence is noted apart. */
export function coachVerdict(result, sentenceKey, keyOf) {
  if (!result || typeof result !== 'object') return null;
  const same = keyOf(result.corrected?.hanzi ?? '') === sentenceKey;
  return { right: result.isCorrect === true, unchanged: same };
}

// ============ Aggregates ============

const rate = (k, n) => (n ? k / n : null);
const isRight = (label) => label === 'right';

/**
 * Two graders' right-vs-not agreement on the examples both answered: n, agreement, and the two disagreement cells
 * (a right while b not; a not while b right).
 */
export function pairAgreement(rows, a, b) {
  const has = (r, g) => (g === 'stored' ? !!r.stored : !!r[g]?.ok);
  const both = rows.filter((r) => has(r, a) && has(r, b));
  const aR = (r) => (a === 'stored' ? isRight(r.stored) : r[a].right);
  const bR = (r) => (b === 'stored' ? isRight(r.stored) : r[b].right);
  let agree = 0; let aOnly = 0; let bOnly = 0; let bothRight = 0;
  for (const r of both) {
    const x = aR(r); const y = bR(r);
    if (x === y) agree++;
    if (x && y) bothRight++;
    if (x && !y) aOnly++;
    if (!x && y) bOnly++;
  }
  return { n: both.length, agree: rate(agree, both.length), both_right: bothRight, a_right_b_not: aOnly, a_not_b_right: bOnly };
}

/** For one flag: how many answers raise it, and how often each grader still says right (the "garbled accepted" rate). */
export function flagAcceptance(rows, flag, graders) {
  const flagged = rows.filter((r) => r.jev?.ok && r.jev.flags[flag]);
  const out = { flag, n: flagged.length, of: rows.filter((r) => r.jev?.ok).length };
  for (const g of graders) {
    const usable = flagged.filter((r) => (g === 'stored' ? true : r[g]?.ok));
    const right = usable.filter((r) => (g === 'stored' ? isRight(r.stored) : r[g].right)).length;
    out[g] = { n: usable.length, right, rate: rate(right, usable.length) };
  }
  return out;
}

/**
 * The veto's cost: answers the lesson re-run calls right while Jev raises `flag` — and how many of THOSE the Coach /
 * the stored grade also call right (a veto there would contradict them).
 */
export function vetoConflicts(rows, flag, others) {
  const hit = rows.filter((r) => r.lesson?.ok && r.lesson.right && r.jev?.ok && r.jev.flags[flag]);
  const out = { flag, n: hit.length };
  for (const g of others) {
    const u = hit.filter((r) => (g === 'stored' ? true : r[g]?.ok));
    out[g] = { n: u.length, right: u.filter((r) => (g === 'stored' ? isRight(r.stored) : r[g].right)).length };
  }
  return out;
}

/** The per-word question against the lesson re-run's own `uses_all_words` and its grade. */
export function targetStats(rows) {
  const usable = rows.filter((r) => r.jev?.ok && r.jev.targets);
  const byChoice = {};
  for (const r of usable) {
    const worst = r.jev.targets.some((t) => t.choice === 'missing') ? 'missing' : r.jev.targets.some((t) => t.choice === 'misused') ? 'misused' : 'correct';
    byChoice[worst] ??= { n: 0, stored_right: 0, lesson_right: 0, lesson_n: 0, lesson_words_no: 0 };
    const c = byChoice[worst];
    c.n++;
    if (isRight(r.stored)) c.stored_right++;
    if (r.lesson?.ok) {
      c.lesson_n++;
      if (r.lesson.right) c.lesson_right++;
      if (r.lesson.uses_all_words === false) c.lesson_words_no++;
    }
  }
  return { n: usable.length, by_choice: byChoice };
}

/** Latency summary of one grader. */
export function latency(rows, g) {
  const ms = rows.filter((r) => r[g]?.ok && Number.isFinite(r[g].ms)).map((r) => r[g].ms);
  return { n: ms.length, p50: percentile(ms, 50), p90: percentile(ms, 90), max: ms.length ? Math.max(...ms) : null };
}

/** The lesson re-run's 3-way grade against the stored one. */
export function storedVsLesson(rows) {
  const L = ['right', 'close', 'wrong'];
  const m = Object.fromEntries(L.map((r) => [r, Object.fromEntries(L.map((c) => [c, 0]))]));
  let n = 0; let exact = 0;
  for (const r of rows) {
    if (!r.lesson?.ok) continue;
    n++;
    m[r.stored][r.lesson.label]++;
    if (r.stored === r.lesson.label) exact++;
  }
  return { n, exact: rate(exact, n), matrix: m };
}

/** The lesson re-run's 3-way grade against the Coach's right / not (where the lesson's ≈ / ✗ fall). */
export function lessonVsCoach(rows, coach) {
  const out = { right: { coach_right: 0, coach_not: 0 }, close: { coach_right: 0, coach_not: 0 }, wrong: { coach_right: 0, coach_not: 0 } };
  for (const r of rows) {
    if (!r.lesson?.ok || !r[coach]?.ok) continue;
    out[r.lesson.label][r[coach].right ? 'coach_right' : 'coach_not']++;
  }
  return out;
}

export const GRADERS = ['stored', 'lesson', 'coach_ctx', 'coach_plain'];

export function analyseSentence(rows) {
  const graders = GRADERS.filter((g) => g === 'stored' || rows.some((r) => r[g]?.ok));
  const pairs = [];
  for (let i = 0; i < graders.length; i++) for (let j = i + 1; j < graders.length; j++) pairs.push({ a: graders[i], b: graders[j], ...pairAgreement(rows, graders[i], graders[j]) });
  const coaches = graders.filter((g) => g.startsWith('coach'));
  return {
    n: rows.length,
    by_input: rows.reduce((o, r) => { o[r.input] = (o[r.input] ?? 0) + 1; return o; }, {}),
    by_stored: rows.reduce((o, r) => { o[r.stored] = (o[r.stored] ?? 0) + 1; return o; }, {}),
    right_rate: Object.fromEntries(graders.map((g) => {
      const u = rows.filter((r) => (g === 'stored' ? true : r[g]?.ok));
      return [g, { n: u.length, right: rate(u.filter((r) => (g === 'stored' ? isRight(r.stored) : r[g].right)).length, u.length) }];
    })),
    stored_vs_lesson: storedVsLesson(rows),
    pairs,
    lesson_vs_coach: Object.fromEntries(coaches.map((c) => [c, lessonVsCoach(rows, c)])),
    coach_unchanged_not_correct: Object.fromEntries(coaches.map((c) => [c, rows.filter((r) => r[c]?.ok && !r[c].right && r[c].unchanged).length])),
    flags: FLAG_IDS.map((f) => flagAcceptance(rows, f, graders)),
    targets: targetStats(rows),
    veto: ['garbled', 'target_missing', 'target_misused', 'strong', 'soft'].map((f) => vetoConflicts(rows, f, graders.filter((g) => g !== 'lesson'))),
    latency: Object.fromEntries(['lesson', 'coach_ctx', 'coach_plain', 'jev'].map((g) => [g, latency(rows, g)])),
    errors: Object.fromEntries(['lesson', 'coach_ctx', 'coach_plain', 'jev'].map((g) => [g, rows.filter((r) => r[g] && !r[g].ok).reduce((o, r) => { o[r[g].error ?? 'error'] = (o[r[g].error ?? 'error'] ?? 0) + 1; return o; }, {})])),
  };
}

const pct = (x) => (x == null ? '–' : `${(x * 100).toFixed(1)}%`);
const msf = (x) => (x == null ? '–' : `${Math.round(x)} ms`);

/** The job summary (Markdown): aggregates only. */
export function renderSentenceReport(a, meta) {
  const L = [];
  L.push('# Part 3: sentence_making — the lesson\'s grade vs the Coach vs Jev', '');
  L.push(`Run ${meta.started_at} · ${meta.note ?? ''}`, '');
  L.push(`Examples: **${a.n}** · by input ${JSON.stringify(a.by_input)} · stored grade ${JSON.stringify(a.by_stored)}`, '');
  L.push('## How often each grader says right', '', '| grader | answered | says right |', '|---|---|---|');
  for (const [g, v] of Object.entries(a.right_rate)) L.push(`| ${g} | ${v.n} | ${pct(v.right)} |`);
  L.push('', '## Agreement, right vs not', '', '| a | b | n | agree | a right, b not | a not, b right |', '|---|---|---|---|---|---|');
  for (const p of a.pairs) L.push(`| ${p.a} | ${p.b} | ${p.n} | ${pct(p.agree)} | ${p.a_right_b_not} | ${p.a_not_b_right} |`);
  const s = a.stored_vs_lesson;
  L.push('', `## Stored grade vs the lesson check re-run (3-way: ${pct(s.exact)} exact of ${s.n})`, '', '| stored \\ now | right | close | wrong |', '|---|---|---|---|');
  for (const r of ['right', 'close', 'wrong']) L.push(`| ${r} | ${s.matrix[r].right} | ${s.matrix[r].close} | ${s.matrix[r].wrong} |`);
  for (const [c, m] of Object.entries(a.lesson_vs_coach)) {
    L.push('', `## The lesson re-run's grade vs ${c}`, '', `| lesson \\ ${c} | says correct | not correct |`, '|---|---|---|');
    for (const r of ['right', 'close', 'wrong']) L.push(`| ${r} | ${m[r].coach_right} | ${m[r].coach_not} |`);
    L.push('', `${c}: not correct but its "correction" is the same sentence: ${a.coach_unchanged_not_correct[c]}`);
  }
  L.push('', '## Garbled accepted: graders saying right when Jev flags', '', `| flag | flagged / asked | ${Object.keys(a.right_rate).map((g) => `${g} says right`).join(' | ')} |`, `|---|---|${Object.keys(a.right_rate).map(() => '---').join('|')}|`);
  for (const f of a.flags) L.push(`| ${f.flag} | ${f.n} / ${f.of} | ${Object.keys(a.right_rate).map((g) => (f[g] ? `${f[g].right} of ${f[g].n} (${pct(f[g].rate)})` : '–')).join(' | ')} |`);
  const others = Object.keys(a.right_rate).filter((g) => g !== 'lesson');
  L.push('', '## Veto conflicts: the lesson re-run says right, Jev flags', '', `| flag | lesson right ∧ flag | ${others.map((g) => `${g} also right`).join(' | ')} |`, `|---|---|${others.map(() => '---').join('|')}|`);
  for (const v of a.veto) L.push(`| ${v.flag} | ${v.n} | ${others.map((g) => (v[g] ? `${v[g].right} of ${v[g].n}` : '–')).join(' | ')} |`);
  L.push('', `## The per-word question (worst word per answer; ${a.targets.n} answered)`, '', '| Jev says | n | stored right | lesson re-run right | lesson says a word isn\'t used |', '|---|---|---|---|---|');
  for (const [k, v] of Object.entries(a.targets.by_choice)) L.push(`| ${k} | ${v.n} | ${v.stored_right} (${pct(rate(v.stored_right, v.n))}) | ${v.lesson_right} of ${v.lesson_n} (${pct(rate(v.lesson_right, v.lesson_n))}) | ${v.lesson_words_no} |`);
  L.push('', '## Latency (runner wall clock)', '', '| grader | n | p50 | p90 | max | errors |', '|---|---|---|---|---|---|');
  for (const [g, v] of Object.entries(a.latency)) L.push(`| ${g} | ${v.n} | ${msf(v.p50)} | ${msf(v.p90)} | ${msf(v.max)} | ${Object.entries(a.errors[g] ?? {}).map(([k, n]) => `${k}×${n}`).join(', ') || '0'} |`);
  if (meta.cost) L.push('', `Cost: ${meta.cost}`);
  return L.join('\n');
}
