#!/usr/bin/env node
/**
 * Jev experiment, part 3 (sentence.mjs; docs/experiments/JEV.md "Part 3"): sentence_making only — the stored lesson
 * grade, the lesson check re-run now, the Coach's check (with / without the exercise as context) and Jev's rubric + a
 * per-target-word question. Run by .github/workflows/jev-experiment.yml with `mode: sentence`.
 *
 * Data: production D1, SELECT only, or ROWS_FILE for a dry run. Every grader sees the sentence the production check
 * sees: a spoken answer scrubbed of the recogniser's punctuation (`spokenCheckAnswer`).
 *
 * PRIVACY — the repo, its Actions logs and the job summary are PUBLIC. Nothing here prints, logs or writes any learner
 * sentence, target word, task, model output, user id or e-mail: only counts, rates and timings. console output of the
 * bundled app code is silenced while the graders run; error bodies are never printed.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { extractExamples, isCreditStop, sample, shapeOf } from './lib.mjs';
import { analyseSentence, coachVerdict, readTargets, renderSentenceReport, sentenceFlags, sentenceQuestions } from './sentence.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const app = await import(path.join(root, 'scripts/.cache/jev-prompts.mjs'));

const env = process.env;
const MAX_EXAMPLES = Math.min(300, Math.max(1, Number(env.MAX_EXAMPLES || 300)));
const CONCURRENCY = Math.min(4, Math.max(1, Number(env.CONCURRENCY || 3)));
const JEV_URL = env.JEV_URL || 'https://api.typesafe.ai/v1/systemone';
const JEV_MODEL = env.JEV_MODEL || 'jev-latest';
const GRADERS = (env.GRADERS || 'lesson,coach_ctx,coach_plain,jev').split(',').map((s) => s.trim()).filter(Boolean);
/** Stop calling Claude once the estimated spend of this run passes this (USD). */
const BUDGET_USD = Number(env.BUDGET_USD || 2.4);
const PRICE = { haiku: [1, 5], sonnet: [3, 15], jev_in: 0.042 };

const say = (line) => process.stdout.write(`${line}\n`);
const realWarn = console.warn; const realLog = console.log; const realError = console.error;
const silence = () => { console.warn = () => {}; console.log = () => {}; console.error = () => {}; };
const unsilence = () => { console.warn = realWarn; console.log = realLog; console.error = realError; };

const SQL = `SELECT e.value AS ex,
  json_extract(a.spec, '$.sections[' || json_extract(e.value, '$.section') || '].exercises[' || json_extract(e.value, '$.index') || ']') AS spec_ex,
  json_extract(a.spec, '$.title') AS title
FROM custom_lesson_attempts a, json_each(a.data, '$.exercises') e
WHERE json_valid(a.data) AND json_valid(a.spec)
  AND json_extract(e.value, '$.type') = 'sentence_making'
  AND json_extract(e.value, '$.answer.feedback') IS NOT NULL
ORDER BY a.completed_at DESC
LIMIT 4000`;

function loadRows() {
  if (env.ROWS_FILE) return JSON.parse(readFileSync(env.ROWS_FILE, 'utf8'));
  let out;
  try {
    out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'chinese-learning-db', '--remote', '--json', '--yes', '--command', SQL], {
      cwd: path.join(root, 'worker'), encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...env, WRANGLER_SEND_METRICS: 'false' },
    });
  } catch (error) {
    say(`D1 query failed (exit ${error.status}). wrangler said: ${String(error.stderr ?? '').slice(-800)}`);
    process.exit(1);
  }
  const parsed = JSON.parse(out);
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!first?.results) { say(`Unexpected wrangler output shape: ${shapeOf(first)}`); process.exit(1); }
  return first.results;
}

// ============ Spend ============

const spend = { usd: 0, haiku_in: 0, haiku_out: 0, sonnet_in: 0, sonnet_out: 0, jev_in: 0 };
const overBudget = () => spend.usd >= BUDGET_USD;
let anthropic = null;
/** An Anthropic client that adds every call's usage to `spend` (the production code takes it as `client`). */
function countingClient() {
  anthropic ??= new app.Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 30_000, maxRetries: 2 });
  return {
    messages: {
      create: async (params, opts) => {
        const r = await anthropic.messages.create(params, opts);
        const tier = /sonnet/.test(params.model) ? 'sonnet' : 'haiku';
        const i = r.usage?.input_tokens ?? 0; const o = r.usage?.output_tokens ?? 0;
        spend[`${tier}_in`] += i; spend[`${tier}_out`] += o;
        spend.usd += (i * PRICE[tier][0] + o * PRICE[tier][1]) / 1e6;
        return r;
      },
    },
  };
}

// ============ Graders ============

const timed = async (fn) => {
  const t0 = performance.now();
  const value = await fn();
  return { value, ms: performance.now() - t0 };
};
const failure = (error) => {
  const status = error?.status ?? error?.last?.status;
  return { ok: false, error: status ? `http_${status}` : error?.name === 'TimeoutError' ? 'timeout' : 'failed' };
};

async function lessonGrader(ex) {
  try {
    const { value, ms } = await timed(() => app.checkMadeSentence(null, { words: ex.words, ...(ex.task ? { task: ex.task } : {}), sentence: ex.sentence, input: ex.input }, { apiKey: env.ANTHROPIC_API_KEY, client: countingClient(), ...(env.TYPESAFE_AI_KEY ? { jev: { apiKey: env.TYPESAFE_AI_KEY } } : {}) }));
    const grade = app.sentenceGradeOf(value.feedback);
    const label = grade === 'right' ? 'right' : grade === 'needs_work' ? 'close' : 'wrong';
    return { ok: true, label, right: label === 'right', uses_all_words: value.feedback.uses_all_words, ms };
  } catch (error) { return failure(error); }
}

function coachUser(ex, withContext) {
  if (!withContext) return `The learner wrote this sentence:\n\n${ex.sentence}`;
  return [
    'The learner made this sentence in a lesson exercise: make your OWN sentence using the target words.',
    `Target words: ${ex.words.join('、')}`,
    ex.task ? `Task: ${ex.task}` : null,
    '',
    `The learner wrote this sentence:\n\n${ex.sentence}`,
  ].filter((x) => x !== null).join('\n');
}

async function coachGrader(ex, withContext) {
  try {
    // The Coach as it is on the branch: `coachSentence` (since the one-checker PR it takes the exercise as context).
    const run = app.coachSentence.length >= 2 && app.SENTENCE_COACH_SYSTEM_PROMPT.includes('check_sentence')
      ? () => app.coachSentence(env.ANTHROPIC_API_KEY, ex.sentence, { client: countingClient(), ...(withContext ? { words: ex.words, task: ex.task } : {}) })
      : () => app.structuredCall({
        apiKey: env.ANTHROPIC_API_KEY,
        model: app.SONNET_MODEL,
        system: app.SENTENCE_COACH_SYSTEM_PROMPT,
        user: coachUser(ex, withContext),
        tool: app.COACH_TOOL,
        maxTokens: 2000,
        validate: (input) => app.normalizeCoachResult(input, ex.sentence),
        client: countingClient(),
      });
    const { value, ms } = await timed(run);
    const v = coachVerdict(value, app.withoutPunctuation(ex.sentence), app.withoutPunctuation);
    return v ? { ok: true, ...v, ms } : { ok: false, error: 'bad_answer' };
  } catch (error) { return failure(error); }
}

async function jevGrader(ex) {
  const rubric = app.rubricQuestions('sentence_making');
  const { question: _q, ...base } = rubric.meaning.instructions;
  const questions = sentenceQuestions(rubric, ex.words, base);
  const state = [
    `Target words: ${ex.words.join('、')}`,
    ex.task ? `Task: ${ex.task}` : null,
    `The learner's sentence${ex.input !== 'typed' ? ' (SPOKEN — speech-recognition transcript, punctuation removed)' : ''}: ${ex.sentence}`,
  ].filter(Boolean).join('\n');
  const t0 = performance.now();
  for (let attempt = 0; attempt < 4; attempt++) {
    let res;
    try {
      res = await fetch(JEV_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${env.TYPESAFE_AI_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: JEV_MODEL, state, questions }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      if (attempt < 3) { await new Promise((r) => setTimeout(r, 800 * 2 ** attempt)); continue; }
      return { ok: false, error: error?.name === 'TimeoutError' ? 'timeout' : 'network' };
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 3) { await res.arrayBuffer(); await new Promise((r) => setTimeout(r, 800 * 2 ** attempt)); continue; }
    const text = await res.text();
    if (!res.ok) return { ok: false, error: `http_${res.status}`, stop: isCreditStop(res.status, text) };
    const json = JSON.parse(text);
    spend.jev_in += json?.usage?.input_tokens ?? 0;
    const signals = app.readJevSignals(json?.answers);
    const targets = readTargets(json?.answers, ex.words.length);
    if (!signals || !targets) return { ok: false, error: 'bad_answer' };
    return { ok: true, signals, targets, flags: sentenceFlags(signals, targets), ms: performance.now() - t0 };
  }
  return { ok: false, error: 'retries' };
}

// ============ Run ============

async function main() {
  const started_at = new Date().toISOString();
  const rows = loadRows();
  const { examples, stats } = extractExamples(rows, { sentenceGradeOf: app.sentenceGradeOf });
  const picked = sample(examples.filter((e) => e.kind === 'sentence'), MAX_EXAMPLES);
  say(`Rows ${stats.rows} · sentence examples ${picked.length}`);
  const enabled = GRADERS.filter((g) => (g === 'jev' ? !!env.TYPESAFE_AI_KEY : !!env.ANTHROPIC_API_KEY));
  say(`Graders: ${enabled.join(', ') || 'none'} · Claude budget $${BUDGET_USD}`);
  let jevStopped = false;
  const out = [];
  silence();
  let next = 0;
  async function worker() {
    while (next < picked.length) {
      const i = next++;
      const ex = picked[i];
      const sentence = app.sentenceCheckAnswer ? app.sentenceCheckAnswer(ex.answer, ex.input) : app.spokenCheckAnswer(ex.answer, ex.input);
      const e = { ...ex, sentence };
      const row = { stored: ex.reference, input: ex.input };
      for (const g of enabled) {
        if (g === 'jev') { if (!jevStopped) { row.jev = await jevGrader(e); if (row.jev.stop) jevStopped = true; } continue; }
        if (overBudget()) { row[g] = { ok: false, error: 'budget' }; continue; }
        row[g] = g === 'lesson' ? await lessonGrader(e) : await coachGrader(e, g === 'coach_ctx');
      }
      out[i] = row;
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  unsilence();
  const analysis = analyseSentence(out.filter(Boolean));
  const jevUsd = (spend.jev_in / 1e6) * PRICE.jev_in;
  const cost = `Claude ~$${spend.usd.toFixed(3)} (Haiku ${spend.haiku_in} in / ${spend.haiku_out} out · Sonnet ${spend.sonnet_in} in / ${spend.sonnet_out} out) · Jev $${jevUsd.toFixed(4)} (${spend.jev_in} input tokens)${overBudget() ? ' · **stopped at the budget**' : ''}`;
  const md = renderSentenceReport(analysis, { started_at, note: `graders ${enabled.join(', ')} · lesson = the branch's checkMadeSentence · Jev ${JEV_MODEL}`, cost });
  say('');
  say(md);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${md}\n`);
  if (env.REPORT_JSON) writeFileSync(env.REPORT_JSON, JSON.stringify({ started_at, analysis, spend }, null, 2));
}

await main();
