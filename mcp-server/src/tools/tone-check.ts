/**
 * Admin: calibrating the study "Tone check" (docs/STUDY_SESSION.md "Tone check" → "Calibration"). Azure gives no tone
 * score for zh-CN, so Fussy's tone lines are set from how native-like audio — our own MiniMax clips — scores through
 * the same Azure path. The API (worker/src/routes/tone-check-admin.ts, behind adminMiddleware — 403 for anyone else)
 * runs the job and reads the numbers; these tools call it.
 */
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { guard, jsonResult } from './context.js';

export function registerToneCheckTools(ctx: ToolContext): void {
  const { server, api } = ctx;

  server.tool(
    'tone_check_calibrate',
    'ADMIN ONLY. Score a sample of our own MiniMax clips (word clips + example-sentence clips, spread across tone patterns: every tone before a 4th, before a neutral and elsewhere, 4th-4th runs and neutral tones included) through the SAME Azure pronunciation path a spoken answer uses, so the tone check\'s Fussy lines can be set from native-like scores. Each clip is rendered again with its own MiniMax voice as 16 kHz WAV (the stored MP3s can\'t go to Azure) and scored in the background, paced by the shared Azure free-tier guards (18 a minute); a run is refused (`plan.skipped`) when it would take this month\'s Azure audio over 60% of the budget, and stops if it gets there. `sample` default 200, max 300. `dry_run: true` = only plan it (sample coverage per tone × context cell, audio estimate, budget share) — nothing is sent. Pass `run_id` alone to read a run\'s progress. Read the results with tone_check_stats.',
    {
      sample: z.number().int().min(1).max(300).optional().describe('How many clips (default 200, max 300).'),
      dry_run: z.boolean().optional().describe('true = plan only (default false: start the run).'),
      run_id: z.string().optional().describe('Read the progress of a run started earlier.'),
    },
    async ({ sample, dry_run, run_id }) =>
      guard(async () => {
        if (run_id) return jsonResult(await api.get(`/api/admin/tone-check/calibrate/${encodeURIComponent(run_id.trim())}`));
        return jsonResult(await api.post('/api/admin/tone-check/calibrate', { ...(sample ? { sample } : {}), dry_run: dry_run === true }));
      }),
  );

  server.tool(
    'tone_check_stats',
    'ADMIN ONLY. The tone check\'s calibration numbers. `native`: Azure syllable scores of our MiniMax clips (from tone_check_calibrate) per expected tone (1–4, 5 = neutral), per position in the word / sentence (single, first, middle, last) and per tone × what follows (before_4th, before_neutral, default), each as n / p5 / p10 / p25 / median / mean, the final phoneme\'s scores per tone, the share the CURRENT Fussy rule flags, and `suggested`: lines at the 5th percentile of native scores per tone × context (null under 20 characters). `takes`: the same distributions for real spoken answers (live tone checks) since `since` (default 90 days), optionally one `user`. `current`: the lines in the shared rule now. `run` narrows native to one calibration run.',
    {
      since: z.string().optional().describe('Real takes since: a date, an ISO timestamp, or "Nd" (default 90d).'),
      user: z.string().optional().describe('Real takes of one account (id or e-mail).'),
      run: z.string().optional().describe('Only this calibration run\'s native clips.'),
    },
    async ({ since, user, run }) =>
      guard(async () => {
        const q: Record<string, string> = {};
        if (since) q.since = since;
        if (user) q.user = user;
        if (run) q.run = run;
        return jsonResult(await api.get('/api/admin/tone-check/stats', Object.keys(q).length ? q : undefined));
      }),
  );
}
