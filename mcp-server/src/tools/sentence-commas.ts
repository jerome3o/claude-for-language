/**
 * ADMIN: putting clause commas back into stored example sentences (docs/AUDIO.md "Putting the commas back").
 * Calls the API as the signed-in user; the API's adminMiddleware answers 403 to anyone else
 * (worker/src/routes/sentence-commas.ts).
 */
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { guard, jsonResult } from './context.js';

interface Run {
  id: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  [key: string]: unknown;
}

export interface SentenceCommaToolDeps {
  sleep?: (ms: number) => Promise<void>;
  /** How long the start call waits for a run to finish before answering (ms). */
  waitMs?: number;
  pollMs?: number;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function registerSentenceCommaTools(ctx: ToolContext, deps: SentenceCommaToolDeps = {}): void {
  const { server, api } = ctx;
  const sleep = deps.sleep ?? defaultSleep;
  const waitMs = deps.waitMs ?? 40_000;
  const pollMs = deps.pollMs ?? 4_000;

  /** Poll a run until it is done / failed or `waitMs` passed. */
  const settle = async (run: Run): Promise<Run> => {
    let current = run;
    for (let waited = 0; (current.status === 'queued' || current.status === 'running') && waited < waitMs; waited += pollMs) {
      await sleep(pollMs);
      current = (await api.get<{ run: Run }>(`/api/admin/sentence-commas/runs/${encodeURIComponent(run.id)}`)).run;
    }
    return current;
  };

  server.tool(
    'repair_sentence_commas',
    'ADMIN ONLY. Put the missing clause commas back into STORED example sentences (card sentences + sentence sets) written while the prompts said "no comma" — e.g. 没有咖啡了他只好喝茶 → 没有咖啡了，他只好喝茶。 — so the voice pauses in the right place — and REWRITE sentences with a stray foreign word inside (她connais原谅你一次就不错了 → 她能原谅你一次就不错了: the word taken out or put in Chinese, the English corrected, the pinyin rebuilt by the app; one that cannot be validated is dropped and the normal top-up writes new ones; counted as `letters` / `letters_fixed` / `letters_dropped`). A deterministic pre-filter picks candidates (no comma yet, ≥ 8 characters, a clause-join signal like 了+pronoun / 但是 / 然后 / 如果…; or the same sentence with its comma elsewhere in the note); Claude proposes the commas in batches; the code refuses any answer whose characters differ (only ， and one final 。？！ may be added); the stored pinyin gets the matching comma; the fix is written through the content service (devices get it on their next sync) and a NEW CLIP is queued for each changed sentence. `scope` = a user id or email, or "all". `dry_run` (default TRUE) writes nothing: it counts every candidate and returns a before/after sample (`limit` = sample size, default 20, ≤ 50) plus the estimated cost of a real run. `dry_run: false` fixes at most `limit` sentences (default 300, ≤ 5000) — run again to continue; a sentence already decided is never asked about again. Waits up to ~40 s for the run; if it is still going, call repair_sentence_commas_status with the run id.',
    {
      scope: z.string().min(1).describe('A user id or email (the Chinese app\'s account), or "all" for every account.'),
      dry_run: z.boolean().optional().describe('Default true: count + sample, nothing written. false = write the fixes and queue the new clips.'),
      limit: z.number().int().min(1).max(5000).optional().describe('Dry run: sample size (20, ≤ 50). Real run: at most this many sentences (300, ≤ 5000).'),
    },
    async ({ scope, dry_run, limit }) =>
      guard(async () => {
        const started = await api.post<{ run: Run; existing: boolean }>('/api/admin/sentence-commas/runs', {
          scope,
          dry_run: dry_run !== false,
          ...(limit ? { limit } : {}),
        });
        const run = await settle(started.run);
        return jsonResult({
          ...(started.existing ? { note: 'Another run was still going, so no new run was started — this is that run.' } : {}),
          ...(run.status === 'queued' || run.status === 'running' ? { still_running: `Call repair_sentence_commas_status { run_id: "${run.id}" } in a minute.` } : {}),
          run,
        });
      }),
  );

  server.tool(
    'repair_sentence_commas_status',
    'ADMIN ONLY. Where a repair_sentence_commas run is: status, counts (read, candidates, fixed, unchanged, refused, failed, new clips queued), the before/after sample, model cost so far and a one-line summary. Without `run_id`: the last 10 runs.',
    { run_id: z.string().min(1).optional().describe('The run id (from repair_sentence_commas).') },
    async ({ run_id }) =>
      guard(async () =>
        jsonResult(
          run_id
            ? await api.get(`/api/admin/sentence-commas/runs/${encodeURIComponent(run_id)}`)
            : await api.get('/api/admin/sentence-commas/runs'),
        ),
      ),
  );
}
