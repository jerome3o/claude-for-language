/**
 * Jev experiment — the pure part (unit-tested in lib.test.mjs): reading the labelled examples out of
 * the attempt rows, mapping every label to right / close / wrong, sampling, and the aggregate report.
 *
 * PRIVACY: the repo and its Actions logs are public. Nothing in here returns or renders learner text;
 * `renderReport` only ever sees counts, rates and timings.
 */

export const LABELS = /** @type {const} */ (['right', 'close', 'wrong']);

/** Answer checks (translate / listen_translate): correct + acceptable → right, almost → close, wrong → wrong. */
export const ANSWER_VERDICTS = ['correct', 'acceptable', 'almost', 'wrong'];
export function mapAnswerVerdict(v) {
  if (v === 'correct' || v === 'acceptable') return 'right';
  if (v === 'almost') return 'close';
  if (v === 'wrong') return 'wrong';
  return null;
}

/** Sentence making: right · needs_work · wrong. */
export const SENTENCE_GRADES = ['right', 'needs_work', 'wrong'];
export function mapSentenceGrade(g) {
  if (g === 'right') return 'right';
  if (g === 'needs_work') return 'close';
  if (g === 'wrong') return 'wrong';
  return null;
}

/** Any label a provider answers with (its own 3, or the production 4 / 3) → right / close / wrong. */
export function toLabel(kind, label) {
  if (LABELS.includes(label)) return label;
  return kind === 'sentence' ? mapSentenceGrade(label) : mapAnswerVerdict(label);
}

/** Per-option probabilities in the production labels → right / close / wrong (summed). */
export function collapseProbabilities(kind, probs) {
  const out = { right: 0, close: 0, wrong: 0 };
  for (const [k, p] of Object.entries(probs ?? {})) {
    const l = toLabel(kind, k);
    if (l && typeof p === 'number' && Number.isFinite(p)) out[l] += p;
  }
  return out;
}

const HAN = /\p{Script=Han}/u;

function parse(json) {
  if (json == null) return null;
  if (typeof json === 'object') return json;
  try { return JSON.parse(json); } catch { return null; }
}

function str(v) {
  return typeof v === 'string' ? v.trim() : '';
}

/**
 * Rows of the D1 query (`ex` = one ExerciseAttempt JSON, `spec_ex` = the exercise's spec JSON, `title` = the
 * lesson title) → labelled examples. Each answer that carries Claude's stored check is one example: the main
 * answer and every 🔁 earlier try. Checks made on the device without Claude (an exact match) are left out.
 * `deps.sentenceGradeOf(feedback)` gives a sentence check's grade as the app shows it.
 */
export function extractExamples(rows, deps) {
  const stats = { rows: rows.length, unparsable: 0, no_spec: 0, exact_match_skipped: 0, no_label: 0, duplicates: 0, candidates: 0 };
  const seen = new Set();
  const examples = [];
  const push = (ex) => {
    const key = [ex.kind, ex.exercise_type, ex.prompt_en ?? '', ex.model_answer ?? '', (ex.words ?? []).join('、'), ex.task ?? '', ex.answer, ex.input].join('\u0001');
    if (seen.has(key)) { stats.duplicates++; return; }
    seen.add(key);
    examples.push(ex);
  };
  for (const row of rows) {
    const ex = parse(row.ex);
    const spec = parse(row.spec_ex);
    if (!ex || typeof ex !== 'object') { stats.unparsable++; continue; }
    if (!spec || typeof spec !== 'object') { stats.no_spec++; continue; }
    const type = ex.type;
    const a = ex.answer ?? {};
    const focus = str(row.title) || undefined;
    if (type === 'translate' || type === 'listen_translate') {
      const prompt_en = type === 'translate' ? str(spec.english) : str(spec.audio?.english);
      const model_answer = type === 'translate' ? str(spec.reference_hanzi) : str(spec.audio?.hanzi);
      const model_pinyin = (type === 'translate' ? str(spec.reference_pinyin) : str(spec.audio?.pinyin)) || undefined;
      if (!prompt_en || !model_answer) { stats.no_spec++; continue; }
      const answers = [];
      if (a.check && str(a.text)) answers.push({ text: str(a.text), input: a.input, check: a.check });
      for (const t of Array.isArray(a.tries) ? a.tries : []) if (t?.check && str(t.text)) answers.push({ text: str(t.text), input: t.input, check: t.check });
      for (const ans of answers) {
        stats.candidates++;
        if (deps.exactHeadline && ans.check.headline === deps.exactHeadline) { stats.exact_match_skipped++; continue; }
        if (!HAN.test(ans.text)) { stats.no_label++; continue; }
        const reference = mapAnswerVerdict(ans.check.verdict);
        if (!reference) { stats.no_label++; continue; }
        push({
          kind: 'answer', exercise_type: type, prompt_en, model_answer, model_pinyin, focus,
          answer: ans.text, input: ans.input === 'spoken' || ans.input === 'edited' ? ans.input : 'typed',
          reference, reference_raw: ans.check.verdict,
        });
      }
    } else if (type === 'sentence_making') {
      const words = (Array.isArray(spec.words) ? spec.words : []).map((w) => str(w?.hanzi)).filter(Boolean);
      const sentence = str(a.text);
      if (!words.length) { stats.no_spec++; continue; }
      if (!a.feedback || !sentence) continue;
      stats.candidates++;
      let grade = null;
      try { grade = deps.sentenceGradeOf(a.feedback); } catch { grade = null; }
      const reference = mapSentenceGrade(grade);
      if (!reference) { stats.no_label++; continue; }
      push({
        kind: 'sentence', exercise_type: type, words, task: str(spec.task) || undefined,
        answer: sentence, input: a.input === 'spoken' || a.input === 'edited' ? a.input : 'typed',
        reference, reference_raw: grade,
      });
    }
  }
  return { examples, stats };
}

/** A small seeded PRNG (mulberry32) so a re-run samples the same examples. */
export function rng(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** At most `max` examples: shuffled (seeded), then round-robin across exercise types so a rare type isn't crowded out. */
export function sample(examples, max, seed = 20261128) {
  const rand = rng(seed);
  const byType = new Map();
  for (const ex of examples) {
    if (!byType.has(ex.exercise_type)) byType.set(ex.exercise_type, []);
    byType.get(ex.exercise_type).push(ex);
  }
  for (const list of byType.values()) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
  }
  const types = [...byType.keys()].sort();
  const out = [];
  let i = 0;
  while (out.length < max) {
    let added = false;
    for (const t of types) {
      const list = byType.get(t);
      if (i < list.length && out.length < max) { out.push(list[i]); added = true; }
    }
    if (!added) break;
    i++;
  }
  return out;
}

/** p in 0..100, nearest-rank on the sorted values; null when empty. */
export function percentile(values, p) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const rank = Math.min(v.length - 1, Math.max(0, Math.ceil((p / 100) * v.length) - 1));
  return v[rank];
}

/** Cohen's kappa of two label lists (null when undefined). */
export function cohenKappa(pairs) {
  const n = pairs.length;
  if (!n) return null;
  let agree = 0;
  const refCount = { right: 0, close: 0, wrong: 0 };
  const predCount = { right: 0, close: 0, wrong: 0 };
  for (const [r, p] of pairs) {
    if (r === p) agree++;
    refCount[r]++;
    predCount[p]++;
  }
  const po = agree / n;
  const pe = LABELS.reduce((s, l) => s + (refCount[l] / n) * (predCount[l] / n), 0);
  if (pe === 1) return null;
  return (po - pe) / (1 - pe);
}

export const CONFIDENCE_BUCKETS = [[0, 0.5], [0.5, 0.7], [0.7, 0.9], [0.9, 1.0001]];

/**
 * One provider's results → its aggregate. `results`: [{ reference, exercise_type, input, ok, label?, ms?,
 * confidence?, error? }]. Only counts and timings come out.
 */
export function aggregateProvider(results) {
  const ok = results.filter((r) => r.ok && r.label);
  const pairs = ok.map((r) => [r.reference, r.label]);
  const confusion = Object.fromEntries(LABELS.map((r) => [r, Object.fromEntries(LABELS.map((p) => [p, 0]))]));
  for (const [r, p] of pairs) confusion[r][p]++;
  const exact = pairs.filter(([r, p]) => r === p).length;
  const binary = pairs.filter(([r, p]) => (r === 'right') === (p === 'right')).length;
  const rate = (k, n) => (n ? k / n : null);
  const perClass = Object.fromEntries(LABELS.map((l) => {
    const predicted = pairs.filter(([, p]) => p === l).length;
    const actual = pairs.filter(([r]) => r === l).length;
    const hit = confusion[l][l];
    return [l, { predicted, actual, precision: rate(hit, predicted), recall: rate(hit, actual) }];
  }));
  const group = (key) => {
    const out = {};
    for (const r of ok) {
      const g = r[key] ?? 'unknown';
      out[g] ??= { n: 0, exact: 0, binary: 0 };
      out[g].n++;
      if (r.reference === r.label) out[g].exact++;
      if ((r.reference === 'right') === (r.label === 'right')) out[g].binary++;
    }
    return out;
  };
  const withConf = ok.filter((r) => typeof r.confidence === 'number' && Number.isFinite(r.confidence));
  const calibration = withConf.length
    ? CONFIDENCE_BUCKETS.map(([lo, hi]) => {
      const inB = withConf.filter((r) => r.confidence >= lo && r.confidence < hi);
      return { lo, hi: Math.min(hi, 1), n: inB.length, exact: rate(inB.filter((r) => r.reference === r.label).length, inB.length) };
    })
    : null;
  const thresholds = withConf.length
    ? [0.5, 0.7, 0.8, 0.9].map((t) => {
      const kept = withConf.filter((r) => r.confidence >= t);
      const keptRight = kept.filter((r) => r.label === 'right');
      return {
        t,
        coverage: rate(kept.length, withConf.length),
        exact: rate(kept.filter((r) => r.reference === r.label).length, kept.length),
        // An instant ✓ shown only above the threshold: how often Claude said right too.
        right_precision: rate(keptRight.filter((r) => r.reference === 'right').length, keptRight.length),
        right_shown: keptRight.length,
      };
    })
    : null;
  const ms = ok.map((r) => r.ms);
  const errors = {};
  for (const r of results.filter((x) => !x.ok)) errors[r.error ?? 'error'] = (errors[r.error ?? 'error'] ?? 0) + 1;
  return {
    asked: results.length,
    answered: ok.length,
    errors,
    exact: rate(exact, pairs.length),
    binary: rate(binary, pairs.length),
    kappa: cohenKappa(pairs),
    confusion,
    per_class: perClass,
    by_type: group('exercise_type'),
    by_input: group('input'),
    calibration,
    thresholds,
    latency: { p50: percentile(ms, 50), p90: percentile(ms, 90), max: ms.length ? Math.max(...ms) : null, mean: ms.length ? ms.reduce((s, x) => s + x, 0) / ms.length : null },
  };
}

/** Counts of the sampled examples (no text). */
export function describeSample(examples) {
  const byType = {};
  const byRef = {};
  const byTypeRef = {};
  const byInput = {};
  for (const ex of examples) {
    byType[ex.exercise_type] = (byType[ex.exercise_type] ?? 0) + 1;
    byRef[ex.reference] = (byRef[ex.reference] ?? 0) + 1;
    byInput[ex.input] = (byInput[ex.input] ?? 0) + 1;
    const k = `${ex.exercise_type}:${ex.reference_raw}`;
    byTypeRef[k] = (byTypeRef[k] ?? 0) + 1;
  }
  return { n: examples.length, by_type: byType, by_reference: byRef, by_type_raw: byTypeRef, by_input: byInput };
}

const pct = (x) => (x == null ? '–' : `${(x * 100).toFixed(1)}%`);
const msf = (x) => (x == null ? '–' : `${Math.round(x)} ms`);
const num = (x, d = 2) => (x == null ? '–' : x.toFixed(d));

/** The job summary (Markdown): aggregates only. */
export function renderReport({ meta, extraction, sampleInfo, providers }) {
  const L = [];
  L.push('# Jev experiment — instant verdicts vs the stored Claude checks', '');
  L.push(`Run ${meta.started_at} · runner wall-clock latency (the runner's location adds the same network distance to every provider) · reference = the verdict Claude stored at the time.`, '');
  L.push('## Data', '');
  L.push(`Exercise rows read: ${extraction.rows} · answers with a stored check: ${extraction.candidates} · exact matches left out (checked on the device, no Claude call): ${extraction.exact_match_skipped} · duplicates: ${extraction.duplicates} · unusable: ${extraction.unparsable + extraction.no_spec + extraction.no_label}`, '');
  L.push(`Sampled: **${sampleInfo.n}**`, '');
  L.push('| | count |', '|---|---|');
  for (const [k, v] of Object.entries(sampleInfo.by_type)) L.push(`| ${k} | ${v} |`);
  for (const [k, v] of Object.entries(sampleInfo.by_input)) L.push(`| input: ${k} | ${v} |`);
  L.push('', '| Reference verdict (raw) | count |', '|---|---|');
  for (const [k, v] of Object.entries(sampleInfo.by_type_raw).sort()) L.push(`| ${k} | ${v} |`);
  L.push('', '| Reference (mapped) | count |', '|---|---|');
  for (const l of LABELS) L.push(`| ${l} | ${sampleInfo.by_reference[l] ?? 0} |`);
  L.push('', '## Headline', '');
  L.push('| Provider | answered / asked | exact 3-way | right vs not | κ | p50 | p90 | max | errors | cost |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const p of providers) {
    const a = p.agg;
    const errs = Object.entries(a.errors).map(([k, v]) => `${k}×${v}`).join(', ') || '0';
    L.push(`| ${p.name} | ${a.answered} / ${a.asked} | ${pct(a.exact)} | ${pct(a.binary)} | ${num(a.kappa)} | ${msf(a.latency.p50)} | ${msf(a.latency.p90)} | ${msf(a.latency.max)} | ${errs} | ${p.cost ?? '–'} |`);
  }
  L.push('');
  for (const p of providers) {
    const a = p.agg;
    L.push(`## ${p.name}`, '');
    if (p.note) L.push(p.note, '');
    L.push('Confusion (rows = Claude\'s stored verdict, columns = this provider):', '');
    L.push('| ref \\ pred | right | close | wrong |', '|---|---|---|---|');
    for (const r of LABELS) L.push(`| ${r} | ${LABELS.map((c) => a.confusion[r][c]).join(' | ')} |`);
    L.push('', '| class | predicted | actual | precision | recall |', '|---|---|---|---|---|');
    for (const l of LABELS) { const c = a.per_class[l]; L.push(`| ${l} | ${c.predicted} | ${c.actual} | ${pct(c.precision)} | ${pct(c.recall)} |`); }
    L.push('', '| group | n | exact | right vs not |', '|---|---|---|---|');
    for (const [g, v] of Object.entries(a.by_type)) L.push(`| ${g} | ${v.n} | ${pct(v.exact / v.n)} | ${pct(v.binary / v.n)} |`);
    for (const [g, v] of Object.entries(a.by_input)) L.push(`| input: ${g} | ${v.n} | ${pct(v.exact / v.n)} | ${pct(v.binary / v.n)} |`);
    if (a.calibration) {
      L.push('', 'Calibration (agreement by the provider\'s confidence):', '', '| confidence | n | exact agreement |', '|---|---|---|');
      for (const b of a.calibration) L.push(`| ${b.lo.toFixed(1)}–${b.hi.toFixed(1)} | ${b.n} | ${pct(b.exact)} |`);
      L.push('', '| show only when confidence ≥ | coverage | exact agreement | ✓ shown | ✓ that Claude also called right |', '|---|---|---|---|---|');
      for (const t of a.thresholds) L.push(`| ${t.t} | ${pct(t.coverage)} | ${pct(t.exact)} | ${t.right_shown} | ${pct(t.right_precision)} |`);
    }
    L.push('');
  }
  return L.join('\n');
}

/** A response that says the account is out of credit / not allowed (stop calling that provider). */
export function isCreditStop(status, bodyText) {
  if (status === 401 || status === 402 || status === 403) return true;
  if (status >= 400 && status < 500 && /credit|balance|insufficient|billing|payment|quota/i.test(bodyText ?? '')) return true;
  return false;
}

/** The shape of a JSON body, for a log line: top-level keys only (never values, which may echo learner text). */
export function shapeOf(body) {
  if (!body || typeof body !== 'object') return typeof body;
  return Array.isArray(body) ? `array(${body.length})` : `{${Object.keys(body).join(',')}}`;
}
