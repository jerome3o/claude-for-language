/**
 * Jev experiment, part 4 — run (see issues.mjs). Sends each SYNTHETIC sentence to Jev with the production `coach_check`
 * rubric (the five questions + the issue-type questions — bundled from worker/src/services/jev, so the check asks
 * exactly what the app asks), then writes precision / recall per issue type to the job summary. No learner data is
 * read; only aggregates are written. Needs TYPESAFE_AI_KEY.
 */
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ISSUE_SENTENCES, SWEEP, issueStats, renderIssueReport } from './issues.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const app = await import(path.join(root, 'scripts/.cache/jev-prompts.mjs'));

const key = process.env.TYPESAFE_AI_KEY?.trim();
if (!key) {
  console.error('TYPESAFE_AI_KEY is not set');
  process.exit(1);
}

const questions = app.rubricQuestions('coach_check');
const rows = [];
const times = [];
let failed = 0;
for (const [sentence, labels] of ISSUE_SENTENCES) {
  const state = app.instantState({ surface: 'coach_check', answer: sentence, input: 'typed' });
  const started = Date.now();
  const res = await app.askJev(state, questions, { apiKey: key, timeoutMs: 8000, budgetMs: 15000 });
  times.push(Date.now() - started);
  if (!res) { failed++; continue; }
  rows.push({ labels, probs: app.readIssues(res.answers) });
}
times.sort((a, b) => a - b);
const stats = issueStats(rows, app.INSTANT_ISSUES, SWEEP);
const md = renderIssueReport({
  stats,
  thresholds: SWEEP,
  appThresholds: app.INSTANT_ISSUE_THRESHOLD,
  meta: {
    sentences: ISSUE_SENTENCES.length,
    good: ISSUE_SENTENCES.filter(([, l]) => l.length === 0).length,
    answered: rows.length,
    failed,
    p50: times[Math.floor(times.length / 2)] ?? 0,
  },
});
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
