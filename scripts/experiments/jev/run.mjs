#!/usr/bin/env node
/**
 * Jev experiment (docs/experiments/JEV.md; part 2 = the rubric of narrow questions, rubric.mjs): how often, and how fast, TypeSafe's decision model Jev agrees with
 * the verdicts the app's Claude answer checks stored, against Claude Haiku answering one word (and Gemini
 * Flash, and Claude re-running the production check itself). Run by .github/workflows/jev-experiment.yml.
 *
 * Data: production D1, SELECT only (`wrangler d1 execute --remote`), or a local JSON file of the same rows
 * (ROWS_FILE) for a dry run.
 *
 * PRIVACY — the repo, its Actions logs and the job summary are PUBLIC. This script never prints, logs or
 * writes any learner answer, prompt, sentence, model answer, user id or e-mail: only counts, rates, timings and
 * response SHAPES (top-level keys). Error bodies are never printed. console.warn / console.log of the bundled
 * app code are silenced while the providers run.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  aggregateProvider, collapseProbabilities, describeSample, extractExamples, isCreditStop, percentile, renderReport, sample, shapeOf, toLabel,
  ANSWER_VERDICTS, SENTENCE_GRADES,
} from './lib.mjs';
import {
  CV_GATE_THRESHOLDS, GATES, RULES, SINGLE_GATES, crossValidatedLabels, crossValidatedProbs, gateStats, modeAgreement, questionStats, readHaikuRubric, readJevRubric, renderRubricReport,
  rubricQuestions, rubricSystemText, rubricToolSchema,
} from './rubric.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const app = await import(path.join(root, 'scripts/.cache/jev-prompts.mjs'));

const env = process.env;
const MAX_EXAMPLES = Math.min(300, Math.max(1, Number(env.MAX_EXAMPLES || 300)));
const CALL_CAP = 400;
const CONCURRENCY = Math.min(4, Math.max(1, Number(env.CONCURRENCY || 3)));
const JEV_MODEL = env.JEV_MODEL || 'jev-latest';
// JEV_URL / ANTHROPIC_URL / GEMINI_URL are only overridden for a local dry run against a mock server.
const JEV_URL = env.JEV_URL || 'https://api.typesafe.ai/v1/systemone';
const ANTHROPIC_URL = env.ANTHROPIC_URL || 'https://api.anthropic.com/v1/messages';
const GEMINI_BASE = env.GEMINI_URL || 'https://generativelanguage.googleapis.com/v1beta';
const PROVIDERS = (env.PROVIDERS || 'jev,jev_rubric,jev_rubric_one,haiku_word,haiku_rubric,gemini_word').split(',').map((s) => s.trim()).filter(Boolean);
// Prices for the cost line (USD per million tokens): Jev 1.14 (input only; output is free) and Haiku 4.5.
const PRICE = { jev_in: 0.042, haiku_in: 1, haiku_out: 5, sonnet_in: 3, sonnet_out: 15 };

const say = (line) => process.stdout.write(`${line}\n`);
const realWarn = console.warn;
const realLog = console.log;
const silence = () => { console.warn = () => {}; console.log = () => {}; };
const unsilence = () => { console.warn = realWarn; console.log = realLog; };

// ============ The data ============

const SQL = `SELECT e.value AS ex,
  json_extract(a.spec, '$.sections[' || json_extract(e.value, '$.section') || '].exercises[' || json_extract(e.value, '$.index') || ']') AS spec_ex,
  json_extract(a.spec, '$.title') AS title
FROM custom_lesson_attempts a, json_each(a.data, '$.exercises') e
WHERE json_valid(a.data) AND json_valid(a.spec)
  AND json_extract(e.value, '$.type') IN ('translate', 'listen_translate', 'sentence_making')
  AND (json_extract(e.value, '$.answer.check') IS NOT NULL
    OR json_extract(e.value, '$.answer.feedback') IS NOT NULL
    OR json_extract(e.value, '$.answer.tries') IS NOT NULL)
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
    // stderr holds wrangler's own message (the SQL / an auth problem), never rows; stdout is never printed.
    say(`D1 query failed (exit ${error.status}). wrangler said: ${String(error.stderr ?? '').slice(-800)}`);
    process.exit(1);
  }
  let parsed;
  try { parsed = JSON.parse(out); } catch { say(`wrangler output was not JSON (${out.length} bytes)`); process.exit(1); }
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!first?.results) { say(`Unexpected wrangler output shape: ${shapeOf(first)}`); process.exit(1); }
  return first.results;
}

// ============ Prompts ============

/** Production's sentence_making user turn (worker/src/services/sentence-making.ts `userTurn`, not exported — kept in step by hand). */
function sentenceUserTurn(ex) {
  const spoken = ex.input === 'spoken' || ex.input === 'edited';
  return [
    `Target words: ${ex.words.join('、')}`,
    ex.task ? `Task: ${ex.task}` : null,
    `The learner's sentence${spoken ? ' (SPOKEN — speech-recognition transcript, punctuation removed)' : ''}: ${ex.answer.trim()}`,
  ].filter(Boolean).join('\n');
}

function answerInput(ex) {
  return { prompt_en: ex.prompt_en, model_answer: ex.model_answer, model_pinyin: ex.model_pinyin, answer: ex.answer, exercise_type: ex.exercise_type, input: ex.input, focus: ex.focus };
}

/** The exact text Claude sees as the user turn in production. */
function userTurn(ex) {
  return ex.kind === 'sentence' ? sentenceUserTurn(ex) : app.answerCheckUserTurn(answerInput(ex));
}
function productionSystem(ex) {
  return ex.kind === 'sentence' ? app.SENTENCE_CHECK_SYSTEM : app.ANSWER_CHECK_SYSTEM;
}
function productionLabels(ex) {
  return ex.kind === 'sentence' ? SENTENCE_GRADES : ANSWER_VERDICTS;
}

const SPOKEN_RULE = 'A SPOKEN answer is a speech-recognition transcript: ignore its punctuation and pauses, fillers (嗯, 那个), restarts, homophones the recogniser picked (在/再, 他/她, 的/得) and digits for numbers; a single missing or doubled little word (是, 的, 了, 一, 个) is the recogniser\'s slip, not the learner\'s.';

/** The short Jev question: three options with their definitions (condensed from the production prompts). */
function jevShortQuestion(ex) {
  if (ex.kind === 'sentence') {
    return {
      type: 'choice',
      instructions: {
        task: 'A Chinese learner had to make their OWN sentence using the target words (in the situation given, if any). How good is the learner\'s sentence?',
        rules: ['Any topic that plausibly fits the task is fine.', SPOKEN_RULE],
      },
      criteria: {
        right: 'Natural and makes sense as a whole, every target word used appropriately, nothing a teacher would correct.',
        close: 'The target words are used correctly, but there is a real problem elsewhere: it doesn\'t hang together, a connector that doesn\'t fit, a wrong or unusual word, a grammar slip, an unnatural phrasing.',
        wrong: 'A target word is misused or missing, or the sentence can\'t be understood.',
      },
    };
  }
  return {
    type: 'choice',
    instructions: {
      task: 'A Chinese learner answered a lesson exercise in Chinese. Judge the learner\'s answer (in <learner_answer>), not how close it is to the model answer, which is only one way to say it.',
      rules: [
        'Different but natural wording or word order is right.',
        'Optional words (了, 的, 很, a subject Chinese drops) never make an answer wrong.',
        'Arabic digits and Chinese numerals are the same.',
        SPOKEN_RULE,
        'When the learner only HEARD the Chinese: he / she / it (他 / 她 / 它), a tense or a number the Chinese doesn\'t mark are never mistakes.',
      ],
    },
    criteria: {
      right: 'Grammatical, natural and says what was asked — including different wording, or a plainer phrasing a native speaker would accept.',
      close: 'The meaning is there but with a real slip a teacher would correct: a wrong particle or negation, a connector that can\'t join those words, a missing measure word, wrong word order, a clipped or unnatural ending.',
      wrong: 'It doesn\'t say what was asked, or it is ungrammatical enough to be misunderstood.',
    },
  };
}

/** The production-prompt Jev question: the production system prompt as instructions, the production labels as options. */
function jevProdQuestion(ex) {
  return {
    type: 'choice',
    instructions: `${productionSystem(ex)}\n\nFor this request, give only the verdict.`,
    criteria: Object.fromEntries(productionLabels(ex).map((l) => [l, null])),
  };
}

// ============ Calls ============

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** fetch with retries on 429 / 5xx / 529 / network errors; returns { res, ms, retries } for the last attempt. */
async function fetchRetry(url, init, { tries = 6, timeoutMs = 30_000 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    const t0 = performance.now();
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      const ms = performance.now() - t0;
      if ((res.status === 429 || res.status >= 500) && i < tries - 1) {
        const after = Number(res.headers.get('retry-after'));
        await res.arrayBuffer().catch(() => {});
        await sleep(Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 20_000) : 800 * 2 ** i);
        continue;
      }
      return { res, ms, retries: i };
    } catch (error) {
      last = error;
      if (i < tries - 1) await sleep(800 * 2 ** i);
    }
  }
  throw new Error(last?.name === 'TimeoutError' ? 'timeout' : 'network');
}

function makeProvider(name, call) {
  return { name, call, results: [], calls: 0, stopped: null, usage: { input: 0, output: 0, sonnet_input: 0, sonnet_output: 0 }, shapeLogged: false, notes: new Set(), statuses: {} };
}

/** One Jev request with `questions` (id → question); returns { ok, answers, ms } — usage and errors recorded on `p`. */
async function jevRequest(p, ex, questions) {
  const body = { model: JEV_MODEL, state: userTurn(ex), questions };
  const { res, ms, retries } = await fetchRetry(JEV_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.TYPESAFE_AI_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  p.requests = (p.requests ?? 0) + 1;
  if (retries) p.retried = (p.retried ?? 0) + 1;
  const text = await res.text();
  if (!res.ok) {
    if (isCreditStop(res.status, text)) p.stopped = `HTTP ${res.status}`;
    let shape = '';
    try {
      const b = JSON.parse(text);
      // 422: where the request was refused (loc + type only — never msg / input, which may quote it).
      if (Array.isArray(b?.detail)) shape = ` detail: ${b.detail.slice(0, 3).map((d) => `${(d.loc ?? []).join('.')}:${d.type}`).join('; ')}`;
      else shape = ` ${shapeOf(b)}`;
    } catch { /* not JSON */ }
    if (!p.notes.has(`http${res.status}`)) { p.notes.add(`http${res.status}`); say(`[${p.name}] HTTP ${res.status}${shape}`); }
    return { ok: false, error: `http_${res.status}`, retries };
  }
  const json = JSON.parse(text);
  if (!p.shapeLogged) {
    p.shapeLogged = true;
    const first = Object.keys(questions)[0];
    say(`[${p.name}] first response shape: ${shapeOf(json)} · answer: ${shapeOf(json?.answers?.[first])} · model: ${typeof json?.model === 'string' ? json.model.replace(/[^\w.-]/g, '') : '?'}`);
  }
  if (typeof json?.model === 'string') p.model = json.model.replace(/[^\w.-]/g, '');
  p.usage.input += json?.usage?.input_tokens ?? 0;
  p.usage.output += json?.usage?.output_tokens ?? 0;
  return { ok: true, answers: json?.answers ?? {}, ms, retries };
}

async function jevCall(p, ex, question) {
  const r = await jevRequest(p, ex, { verdict: question });
  if (!r.ok) return r;
  const ans = r.answers.verdict;
  const label = toLabel(ex.kind, ans?.choice);
  if (!label) return { ok: false, error: 'bad_answer', ms: r.ms };
  const probs = collapseProbabilities(ex.kind, ans.probabilities);
  return { ok: true, label, ms: r.ms, confidence: typeof ans.confidence === 'number' ? ans.confidence : null, p_top: Math.max(probs.right, probs.close, probs.wrong), p_right: probs.right };
}

/**
 * The rubric: every question its own Jev request, all sent at once (`concurrent`), or every question in ONE request.
 * `ms` = the wall clock of the whole set (the slowest request, retries included); `set_retried` when any request retried.
 */
async function jevRubricCall(p, ex, { concurrent }) {
  const questions = rubricQuestions(ex.kind);
  const t0 = performance.now();
  let answers = {};
  let retried = false;
  if (concurrent) {
    const parts = await Promise.all(Object.entries(questions).map(([id, q]) => jevRequest(p, ex, { [id]: q })));
    const failed = parts.find((x) => !x.ok);
    if (failed) return { ok: false, error: failed.error };
    for (const x of parts) { Object.assign(answers, x.answers); if (x.retries) retried = true; }
  } else {
    const r = await jevRequest(p, ex, questions);
    if (!r.ok) return { ok: false, error: r.error };
    answers = r.answers;
    retried = !!r.retries;
  }
  const ms = performance.now() - t0;
  const signals = readJevRubric(ex.kind, answers);
  if (!signals) return { ok: false, error: 'bad_answer', ms };
  return { ok: true, label: RULES.all(signals), signals, ms, set_retried: retried };
}

/** The Haiku baseline for "one call, all the metadata": a forced rubric tool, thinking off, tiny output. */
async function haikuRubricCall(p, ex) {
  const { res, ms } = await fetchRetry(ANTHROPIC_URL, {
    method: 'POST',
    headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: app.HAIKU_MODEL,
      max_tokens: 200,
      thinking: { type: 'disabled' },
      system: rubricSystemText(ex.kind),
      tools: [{ name: 'rubric', description: 'The rubric of the learner\'s answer.', input_schema: rubricToolSchema(ex.kind) }],
      tool_choice: { type: 'tool', name: 'rubric' },
      messages: [{ role: 'user', content: userTurn(ex) }],
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    if (isCreditStop(res.status, text)) p.stopped = `HTTP ${res.status}`;
    if (!p.notes.has(`http${res.status}`)) { p.notes.add(`http${res.status}`); say(`[${p.name}] HTTP ${res.status}`); }
    return { ok: false, error: `http_${res.status}` };
  }
  const json = await res.json();
  p.usage.input += json?.usage?.input_tokens ?? 0;
  p.usage.output += json?.usage?.output_tokens ?? 0;
  const tool = (json?.content ?? []).find((b) => b.type === 'tool_use');
  const signals = readHaikuRubric(ex.kind, tool?.input);
  if (!signals) return { ok: false, error: json?.stop_reason === 'max_tokens' ? 'cut_off' : 'bad_answer', ms };
  return { ok: true, label: RULES.all(signals), signals, ms };
}

async function haikuWordCall(p, ex) {
  const labels = productionLabels(ex);
  const { res, ms } = await fetchRetry(ANTHROPIC_URL, {
    method: 'POST',
    headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: app.HAIKU_MODEL,
      max_tokens: 64,
      thinking: { type: 'disabled' },
      system: `${productionSystem(ex)}\n\nFor this request, give ONLY the verdict, with the verdict tool.`,
      tools: [{ name: 'verdict', description: 'The verdict, one word.', input_schema: { type: 'object', properties: { verdict: { type: 'string', enum: labels } }, required: ['verdict'] } }],
      tool_choice: { type: 'tool', name: 'verdict' },
      messages: [{ role: 'user', content: userTurn(ex) }],
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    if (isCreditStop(res.status, text)) p.stopped = `HTTP ${res.status}`;
    if (!p.notes.has(`http${res.status}`)) { p.notes.add(`http${res.status}`); say(`[${p.name}] HTTP ${res.status}`); }
    return { ok: false, error: `http_${res.status}` };
  }
  const json = await res.json();
  p.usage.input += json?.usage?.input_tokens ?? 0;
  p.usage.output += json?.usage?.output_tokens ?? 0;
  const tool = (json?.content ?? []).find((b) => b.type === 'tool_use');
  const label = toLabel(ex.kind, tool?.input?.verdict);
  if (label) return { ok: true, label, ms };
  return { ok: false, error: json?.stop_reason === 'max_tokens' ? 'cut_off' : 'bad_answer', ms };
}

let geminiModel = null;
let geminiLogprobs = 'untested';
async function geminiWordCall(p, ex) {
  const labels = productionLabels(ex);
  const models = geminiModel ? [geminiModel] : [...app.GEMINI_FLASH_MODELS];
  for (const model of models) {
    const build = (withLogprobs) => ({
      systemInstruction: { parts: [{ text: `${productionSystem(ex)}\n\nFor this request, answer with ONLY the verdict, one of: ${labels.join(', ')}.` }] },
      contents: [{ role: 'user', parts: [{ text: userTurn(ex) }] }],
      generationConfig: {
        responseMimeType: 'text/x.enum',
        responseSchema: { type: 'STRING', enum: labels },
        maxOutputTokens: 512,
        ...(app.leastThinking(model) ? { thinkingConfig: app.leastThinking(model) } : {}),
        ...(withLogprobs ? { responseLogprobs: true, logprobs: 3 } : {}),
      },
    });
    const url = `${GEMINI_BASE}/models/${model}:generateContent`;
    const send = (withLogprobs) => fetchRetry(url, {
      method: 'POST',
      headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify(build(withLogprobs)),
    });
    let { res, ms } = await send(geminiLogprobs !== 'unsupported');
    p.statuses[res.status] = (p.statuses[res.status] ?? 0) + 1;
    if (res.status === 400 && geminiLogprobs !== 'unsupported') {
      const text = await res.text();
      if (/logprob/i.test(text)) {
        geminiLogprobs = 'unsupported';
        ({ res, ms } = await send(false));
        p.statuses[res.status] = (p.statuses[res.status] ?? 0) + 1;
      } else if (!geminiModel && /model|thinking/i.test(text) && !/api.key/i.test(text)) {
        continue;
      } else {
        if (/api.key/i.test(text)) p.stopped = 'HTTP 400 (key)';
        if (!p.notes.has('http400')) { p.notes.add('http400'); say(`[${p.name}] HTTP 400`); }
        return { ok: false, error: 'http_400' };
      }
    }
    if ((res.status === 404 || res.status === 403) && !geminiModel) { await res.arrayBuffer(); continue; }
    if (!res.ok) {
      const text = await res.text();
      if (isCreditStop(res.status, text) && res.status !== 403) p.stopped = `HTTP ${res.status}`;
      if (!p.notes.has(`http${res.status}`)) { p.notes.add(`http${res.status}`); say(`[${p.name}] HTTP ${res.status}`); }
      return { ok: false, error: `http_${res.status}` };
    }
    geminiModel = model;
    p.model = model;
    const json = await res.json();
    const cand = json?.candidates?.[0];
    if (geminiLogprobs === 'untested') geminiLogprobs = cand?.logprobsResult ? 'returned' : 'not returned';
    p.usage.input += json?.usageMetadata?.promptTokenCount ?? 0;
    p.usage.output += (json?.usageMetadata?.candidatesTokenCount ?? 0) + (json?.usageMetadata?.thoughtsTokenCount ?? 0);
    const text = (cand?.content?.parts ?? []).map((x) => x.text ?? '').join('').trim();
    const label = toLabel(ex.kind, text);
    let confidence = null;
    // With logprobs: the chosen label's first token probability, as a rough confidence.
    const top = cand?.logprobsResult?.chosenCandidates?.[0];
    if (top && typeof top.logProbability === 'number') confidence = Math.exp(top.logProbability);
    return label ? { ok: true, label, ms, confidence } : { ok: false, error: 'bad_answer', ms };
  }
  p.stopped = 'no usable model';
  return { ok: false, error: 'no_model' };
}

let anthropicClient = null;
async function claudeAgainCall(p, ex) {
  anthropicClient ??= new app.Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 20_000, maxRetries: 1 });
  const client = {
    messages: {
      create: async (params, opts) => {
        const r = await anthropicClient.messages.create(params, opts);
        const sonnet = /sonnet/.test(params.model);
        p.usage[sonnet ? 'sonnet_input' : 'input'] += r.usage?.input_tokens ?? 0;
        p.usage[sonnet ? 'sonnet_output' : 'output'] += r.usage?.output_tokens ?? 0;
        return r;
      },
    },
  };
  const t0 = performance.now();
  try {
    if (ex.kind === 'sentence') {
      const { feedback } = await app.checkMadeSentence(null, { words: ex.words, task: ex.task, sentence: ex.answer, input: ex.input }, { apiKey: env.ANTHROPIC_API_KEY, client });
      const label = toLabel('sentence', app.sentenceGradeOf(feedback));
      return label ? { ok: true, label, ms: performance.now() - t0 } : { ok: false, error: 'bad_answer' };
    }
    const check = await app.runAnswerCheck(answerInput(ex), { apiKey: env.ANTHROPIC_API_KEY, client });
    const label = toLabel('answer', check.verdict);
    return label ? { ok: true, label, ms: performance.now() - t0 } : { ok: false, error: 'bad_answer' };
  } catch (error) {
    const status = error?.status ?? error?.last?.status;
    if (status === 401 || status === 403) p.stopped = `HTTP ${status}`;
    return { ok: false, error: status ? `http_${status}` : 'failed' };
  }
}

const ALL = {
  jev: { need: 'TYPESAFE_AI_KEY', call: (p, ex) => jevCall(p, ex, jevShortQuestion(ex)), note: `Jev (${JEV_MODEL}), one Choice question right / close / wrong with condensed definitions; state = the production user turn.` },
  jev_prod: { need: 'TYPESAFE_AI_KEY', call: (p, ex) => jevCall(p, ex, jevProdQuestion(ex)), note: `Jev (${JEV_MODEL}) with the production system prompt as its instructions and the production labels as options (correct / acceptable / almost / wrong; right / needs_work / wrong), mapped to 3. Calibration uses Jev's confidence in the 4-way choice.` },
  jev_rubric: { need: 'TYPESAFE_AI_KEY', call: (p, ex) => jevRubricCall(p, ex, { concurrent: true }), rubric: true, note: `Jev (${JEV_MODEL}), the rubric: every question its OWN request, all sent at once; latency = the wall clock of the whole set (the slowest request). Its own label = rule \`all\`.` },
  jev_rubric_one: { need: 'TYPESAFE_AI_KEY', call: (p, ex) => jevRubricCall(p, ex, { concurrent: false }), rubric: true, note: `Jev (${JEV_MODEL}), the same rubric questions in ONE request (TypeSafe evaluates them in parallel and in isolation). Its own label = rule \`all\`.` },
  haiku_rubric: { need: 'ANTHROPIC_API_KEY', call: haikuRubricCall, rubric: true, note: 'Claude Haiku, the same rubric definitions as its system prompt, one forced `rubric` tool call (max_tokens 200, thinking off): "one call, all the metadata". Its own label = rule `all`.' },
  haiku_word: { need: 'ANTHROPIC_API_KEY', call: haikuWordCall, note: 'Claude Haiku (the production check\'s model) with the production system prompt + user turn, forced to a one-word verdict tool (max_tokens 64 — a tool call needs more than 20, thinking off).' },
  gemini_word: { need: 'GEMINI_API_KEY', call: geminiWordCall, note: 'Gemini Flash (the app\'s model list) with the production prompt, a one-word enum answer (text/x.enum), least thinking.' },
  claude_again: { need: 'ANTHROPIC_API_KEY', call: claudeAgainCall, note: 'The production check itself, run again now (worker code bundled: Haiku, Sonnet as the last-attempt fallback, full feedback). Its agreement with the stored verdict is the ceiling — Claude agreeing with itself — and its latency is what a learner waits today (plus the hop to the worker).' },
};

// ============ Run ============

/** USD per answer a provider cost (Jev: input tokens; Haiku: input + output), or null. */
function costPerAnswer(p, n) {
  if (!n) return null;
  if (p.name.startsWith('jev')) return (p.usage.input / 1e6) * PRICE.jev_in / n;
  if (p.name.startsWith('haiku') || p.name === 'claude_again') return (p.usage.input * PRICE.haiku_in + p.usage.output * PRICE.haiku_out + p.usage.sonnet_input * PRICE.sonnet_in + p.usage.sonnet_output * PRICE.sonnet_out) / 1e6 / n;
  return null;
}

/**
 * The rubric's analysis (aggregates only): for every rubric source, the pre-declared rules as verdicts, each question
 * on its own, the gates, an exploratory cross-validated combination; plus the baselines on the SAME examples (those
 * every rubric source answered), so every row is comparable.
 */
function rubricAnalysis(providers, n) {
  const sources = providers.filter((p) => p.rubric);
  if (!sources.length) return null;
  const single = providers.find((p) => p.name === 'jev');
  const baselines = providers.filter((p) => !p.rubric);
  // The common examples: every rubric source has signals for them.
  const common = [];
  for (let i = 0; i < n; i++) if (sources.every((p) => p.results[i]?.ok && p.results[i].signals)) common.push(i);
  const pick = (p) => common.map((i) => p.results[i]).filter(Boolean);
  const lat = (res) => ({ p50: percentile(res.map((r) => r.ms), 50), p90: percentile(res.map((r) => r.ms), 90), max: res.length ? Math.max(...res.map((r) => r.ms)) : null });
  const rows = [];
  for (const b of baselines) {
    const res = pick(b);
    rows.push({ source: 'baseline', name: b.name, agg: aggregateProvider(res), cost_per_answer: costPerAnswer(b, b.results.filter((r) => r?.ok).length), latency: lat(res.filter((r) => r.ok)) });
  }
  const perSource = [];
  for (const p of sources) {
    const res = pick(p);
    const okAll = p.results.filter((r) => r?.ok);
    const latency = lat(res);
    const clean = res.filter((r) => !r.set_retried);
    const latencyClean = { n: clean.length, ...lat(clean) };
    const cpa = costPerAnswer(p, okAll.length);
    for (const [rule, fn] of Object.entries(RULES)) {
      const derived = res.map((r) => ({ ...r, label: fn(r.signals), confidence: undefined }));
      rows.push({ source: p.name, name: `${p.name} · rule ${rule}`, agg: aggregateProvider(derived), cost_per_answer: cpa, latency });
    }
    const cv = crossValidatedLabels(res.map((r) => ({ reference: r.reference, signals: r.signals })));
    rows.push({ source: p.name, name: `${p.name} · CV logistic (exploratory)`, agg: aggregateProvider(res.map((r, i) => ({ ...r, label: cv[i], confidence: undefined }))), cost_per_answer: cpa, latency });
    const gateRows = res.map((r, k) => ({ reference: r.reference, signals: r.signals, single: single?.results[common[k]]?.ok ? single.results[common[k]] : null }));
    const gates = Object.fromEntries(Object.entries(GATES).map(([g, fn]) => [g, gateStats(gateRows, (x) => fn(x.signals, x.single))]));
    // Cross-validated gates (exploratory): P(right) from the rubric alone, and from the rubric + the single question's P(right).
    const cvAlone = crossValidatedProbs(gateRows);
    const cvGates = {};
    for (const t of CV_GATE_THRESHOLDS) cvGates[`cv_rubric_p_right_≥_${t}`] = gateStats(gateRows.map((x, i) => ({ ...x, pass: cvAlone.pRight[i] >= t })), (x) => x.pass);
    if (single) {
      const withSingle = gateRows.map((x) => ({ ...x, extra: [x.single?.p_right ?? 0] }));
      const cvBoth = crossValidatedProbs(withSingle);
      const lbl = withSingle.map((_, i) => (cvBoth.pRight[i] >= 0.5 ? 'right' : cvBoth.pWrong[i] >= 0.5 ? 'wrong' : 'close'));
      rows.push({ source: p.name, name: `${p.name} + jev single · CV logistic (exploratory)`, agg: aggregateProvider(res.map((r, i) => ({ ...r, label: lbl[i], confidence: undefined }))), cost_per_answer: cpa, latency });
      for (const t of CV_GATE_THRESHOLDS) cvGates[`cv_rubric+single_p_right_≥_${t}`] = gateStats(gateRows.map((x, i) => ({ ...x, pass: cvBoth.pRight[i] >= t })), (x) => x.pass);
    }
    const byType = {};
    for (const rule of ['all', 'strict']) {
      const agg = aggregateProvider(res.map((r) => ({ ...r, label: RULES[rule](r.signals), confidence: undefined })));
      byType[rule] = agg.by_type;
    }
    perSource.push({
      name: p.name, answered: okAll.length, asked: n, errors: aggregateProvider(p.results.filter(Boolean)).errors, latency, latency_clean: latencyClean,
      cost_per_answer: cpa, questions: questionStats(gateRows), gates, cv_gates: cvGates, by_type: byType,
    });
  }
  let singleGates = null;
  if (single) {
    const gateRows = common.map((i) => ({ reference: single.results[i]?.reference, single: single.results[i]?.ok ? single.results[i] : null })).filter((x) => x.reference);
    singleGates = Object.fromEntries(Object.entries(SINGLE_GATES).map(([g, fn]) => [g, gateStats(gateRows, (x) => fn(x.single))]));
  }
  const conc = providers.find((p) => p.name === 'jev_rubric');
  const one = providers.find((p) => p.name === 'jev_rubric_one');
  const modes = conc && one ? modeAgreement(common.map((i) => [conc.results[i]?.signals, one.results[i]?.signals])) : null;
  return { common: common.length, asked: n, rows, sources: perSource, single_gates: singleGates, mode_agreement: modes };
}

async function main() {
  const started_at = new Date().toISOString();
  const rows = loadRows();
  const { examples, stats } = extractExamples(rows, { sentenceGradeOf: app.sentenceGradeOf, exactHeadline: app.EXACT_ANSWER_HEADLINE });
  const picked = sample(examples, MAX_EXAMPLES);
  const sampleInfo = describeSample(picked);
  say(`Rows ${stats.rows} · labelled examples ${examples.length} · sampled ${picked.length} · by type ${JSON.stringify(sampleInfo.by_type)} · by reference ${JSON.stringify(sampleInfo.by_reference)}`);
  if (!picked.length) { say('No labelled examples — nothing to compare.'); }

  const providers = [];
  for (const name of PROVIDERS) {
    const def = ALL[name];
    if (!def) { say(`Unknown provider ${name} — skipped`); continue; }
    if (!env[def.need]) { say(`${name}: ${def.need} not set — skipped`); continue; }
    const p = makeProvider(name, def.call);
    p.note = def.note;
    p.rubric = !!def.rubric;
    providers.push(p);
  }

  silence();
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < picked.length) {
      const idx = next++;
      const ex = picked[idx];
      // Every provider on the same example, in turn (so time-of-run effects hit them alike).
      for (const p of providers) {
        const base = { reference: ex.reference, exercise_type: ex.exercise_type, input: ex.input, kind: ex.kind };
        if (p.stopped || p.calls >= CALL_CAP) { p.results[idx] = { ...base, ok: false, error: p.stopped ? 'stopped' : 'cap' }; continue; }
        p.calls++;
        let r;
        try { r = await p.call(p, ex); } catch (error) { r = { ok: false, error: error instanceof Error && /^(timeout|network)$/.test(error.message) ? error.message : 'exception' }; }
        p.results[idx] = { ...base, ...r };
      }
      done++;
      if (done % 25 === 0) { unsilence(); say(`… ${done}/${picked.length}`); silence(); }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  unsilence();

  const out = providers.map((p) => {
    const agg = aggregateProvider(p.results);
    let cost = null;
    if (p.name.startsWith('jev')) cost = `$${((p.usage.input / 1e6) * PRICE.jev_in).toFixed(4)} (${p.usage.input} input tokens, ${p.requests ?? 0} requests${p.retried ? `, ${p.retried} retried` : ''})`;
    else if (p.name.startsWith('haiku') || p.name === 'claude_again') {
      const usd = (p.usage.input * PRICE.haiku_in + p.usage.output * PRICE.haiku_out + p.usage.sonnet_input * PRICE.sonnet_in + p.usage.sonnet_output * PRICE.sonnet_out) / 1e6;
      cost = `~$${usd.toFixed(3)} (${p.usage.input}+${p.usage.sonnet_input} in / ${p.usage.output}+${p.usage.sonnet_output} out)`;
    } else if (p.name === 'gemini_word') cost = `${p.usage.input} in / ${p.usage.output} out tokens`;
    let note = p.note;
    if (p.model) note += ` Model that answered: ${p.model}.`;
    if (p.name === 'gemini_word') note += ` Logprobs: ${geminiLogprobs}. HTTP statuses of the Gemini requests: ${Object.entries(p.statuses).map(([k, v]) => `${k}×${v}`).join(', ') || 'none'}.`;
    if (p.stopped) note += ` **Stopped early: ${p.stopped}.**`;
    return { name: p.name, agg, cost, note };
  });

  let md = renderReport({ meta: { started_at }, extraction: stats, sampleInfo, providers: out });
  const rubric = rubricAnalysis(providers, picked.length);
  if (rubric) md += `\n${renderRubricReport(rubric)}`;
  say('');
  say(md);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${md}\n`);
  if (env.REPORT_JSON) writeFileSync(env.REPORT_JSON, JSON.stringify({ started_at, extraction: stats, sample: sampleInfo, providers: out, rubric }, null, 2));
}

await main();
