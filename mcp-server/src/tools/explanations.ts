/**
 * Rewrite the signed-in user's card explanations (the fun_facts field, which the apps call
 * "Explanation") in plain reference style — worker services/explanation-rewrite.ts through
 * POST /api/me/notes/rewrite-explanations and GET …/:jobId. Only the signed-in user's OWN notes.
 *
 * Tool: rewrite_card_explanations (dry run by default; with job_id it reports a run's progress).
 */
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { guard, jsonResult } from './context.js';

export interface RewriteJob {
  id: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  total: number;
  done: number;
  changed: number;
  skipped: number;
  cost_usd: number;
  error: string | null;
}

interface DryRun {
  dry_run: true;
  matched: number;
  selected: number;
  sample: Array<{ note_id: string; hanzi: string; before: string; after: string | null; skipped?: true }>;
  estimate_usd: number;
}

interface Started {
  job: RewriteJob;
  matched: number;
  existing: boolean;
}

export interface RewriteToolDeps {
  /** How long to wait for an applied run before reporting progress (ms). */
  waitMs?: number;
  pollMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const DEFAULT_WAIT_MS = 60_000;
const DEFAULT_POLL_MS = 3_000;

/** A run's progress as the chat needs it. Pure. */
export function shapeJob(job: RewriteJob) {
  const finished = job.status === 'done' || job.status === 'failed';
  return {
    job_id: job.id,
    status: job.status,
    progress: `${job.done}/${job.total}`,
    changed: job.changed,
    skipped: job.skipped,
    cost_usd: job.cost_usd,
    ...(job.error ? { error: job.error } : {}),
    ...(finished ? {} : { next: 'Still running in the background. Call rewrite_card_explanations again with this job_id to see its progress.' }),
  };
}

export function registerExplanationTools(ctx: ToolContext, deps: RewriteToolDeps = {}): void {
  const { server, api } = ctx;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const now = deps.now ?? (() => Date.now());

  server.tool(
    'rewrite_card_explanations',
    "Rewrite the explanations of the signed-in user's OWN cards (the fun_facts field, shown in the apps as \"Explanation\") into plain reference style — the register of a learner's dictionary: the facts kept, the performance removed. Only cards whose explanation reads as a performance (a heading such as \"Fun fact:\", exclamation marks, emoji, hype phrases) are picked, unless note_ids names cards explicitly. Changes only this user's own cards, never anyone else's (not a student's). DRY RUN by default: reports how many cards match, the cost estimate and up to 10 before → after samples, and writes nothing. With dry_run: false — only when the user asked to apply it — the rewrite runs as a background job through the normal note edit (sync picks it up, audio and review history untouched); the tool waits up to about a minute and returns the job's progress. Pass job_id to check a run started earlier.",
    {
      dry_run: z.boolean().optional().describe('Default true: report and sample only. false = rewrite and save.'),
      deck_id: z.string().optional().describe('Only this deck (one of the user\'s own).'),
      limit: z.number().int().min(1).max(1000).optional().describe('At most this many cards (default 200, max 1000).'),
      note_ids: z.array(z.string()).max(1000).optional().describe('Exactly these notes (the user\'s own, with an explanation) — rewritten even when the style check doesn\'t flag them.'),
      job_id: z.string().optional().describe('Report the progress of a run started earlier (the other parameters are ignored).'),
    },
    async ({ dry_run, deck_id, limit, note_ids, job_id }) =>
      guard(async () => {
        if (job_id) {
          const { job } = await api.get<{ job: RewriteJob }>(`/api/me/notes/rewrite-explanations/${encodeURIComponent(job_id)}`);
          return jsonResult(shapeJob(job));
        }
        const body = {
          dry_run: dry_run !== false,
          ...(deck_id ? { deck_id } : {}),
          ...(limit ? { limit } : {}),
          ...(note_ids?.length ? { note_ids } : {}),
        };
        if (body.dry_run) {
          const r = await api.post<DryRun>('/api/me/notes/rewrite-explanations', body);
          return jsonResult({
            dry_run: true,
            matched: r.matched,
            would_rewrite: r.selected,
            estimate_usd: r.estimate_usd,
            sample: r.sample,
            next: r.selected
              ? 'Nothing was written. Show the user the samples; call again with dry_run: false only when they say to apply it.'
              : 'No explanations to rewrite.',
          });
        }
        const started = await api.post<Started>('/api/me/notes/rewrite-explanations', body);
        let job = started.job;
        const deadline = now() + (deps.waitMs ?? DEFAULT_WAIT_MS);
        while ((job.status === 'queued' || job.status === 'running') && now() < deadline) {
          await sleep(deps.pollMs ?? DEFAULT_POLL_MS);
          job = (await api.get<{ job: RewriteJob }>(`/api/me/notes/rewrite-explanations/${encodeURIComponent(job.id)}`)).job;
        }
        return jsonResult({ ...shapeJob(job), matched: started.matched, ...(started.existing ? { already_running: true } : {}) });
      }),
  );
}
