/**
 * Admin: is a podcast episode's / a Watch video's transcript timed right? (docs/PODCASTS.md /
 * docs/WATCH.md "Checking the timing"). The API (worker/src/routes/transcript-timing.ts, behind
 * adminMiddleware — 403 for anyone else) queues a job that re-transcribes a sample of lines cut at
 * their stored times; these tools start it, wait for it, and read it.
 */
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { guard, jsonResult } from './context.js';

interface CheckView {
  id: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  [k: string]: unknown;
}

/** How long verify_transcript_timing waits for a check before handing back its id. */
export const VERIFY_WAIT_MS = 60_000;
const POLL_MS = 5000;

export function registerTranscriptTimingTools(ctx: ToolContext, opts: { waitMs?: number; pollMs?: number; sleep?: (ms: number) => Promise<void> } = {}): void {
  const { server, api } = ctx;
  const waitMs = opts.waitMs ?? VERIFY_WAIT_MS;
  const pollMs = opts.pollMs ?? POLL_MS;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  server.tool(
    'list_transcripts_to_verify',
    'ADMIN ONLY. Podcast episodes and Watch (YouTube) videos with a transcript, to pick ids for verify_transcript_timing. `user` (id or e-mail) = only the ones that person has on their list (e.g. Jerome\'s); without it, the latest for everyone. Podcasts show the segment count and average segment length (ms); videos the line count.',
    {
      user: z.string().optional().describe('A user id or e-mail: only their episodes / videos.'),
      kind: z.enum(['podcast', 'video']).optional().describe('Only podcasts or only videos (default both).'),
      limit: z.number().int().min(1).max(200).optional(),
    },
    async ({ user, kind, limit }) =>
      guard(async () => {
        const q: Record<string, string> = {};
        if (user) q.user = user;
        if (kind) q.kind = kind;
        if (limit) q.limit = String(limit);
        return jsonResult(await api.get('/api/admin/transcript-timing/targets', Object.keys(q).length ? q : undefined));
      }),
  );

  server.tool(
    'verify_transcript_timing',
    'ADMIN ONLY. Check a transcript\'s timing the way a person would: for `samples` lines spread over the whole podcast episode / Watch video (start, middle, end — so a drift over time shows), cut exactly the stored [start, end] and transcribe it again (podcasts: the R2 copy the app plays, Soniox; videos: Gemini reading the public YouTube URL at those offsets — nothing is downloaded), compare with the stored text (similarity 0..1 over the Chinese characters), and find where the stored words are actually heard in a wider window → offset_ms (heard − stored; NEGATIVE = the speech comes before its text, i.e. it runs ahead of the highlighted line). Summary: median similarity, offset at the start vs the end, drift in ms per minute (a straight line through the offsets) and a verdict: aligned | constant_offset | drifting | unreliable. Podcasts also report the MP3\'s facts (VBR? Xing seek table?) and `player_seek`: how far a player seeking by bitrate arithmetic (Android MediaPlayer) would land — the Lab player before Dec 2026 did that. Starts a background job and waits up to ~60 s; if it isn\'t done by then, call again with `job_id` (≈ 1–4 min for 12 samples). Pass `job_id` alone to read a check; ids come from list_transcripts_to_verify. Result is kept (re-readable).',
    {
      kind: z.enum(['podcast', 'video']).optional().describe('"podcast" (a podcast episode id, pe_…) or "video" (a YouTube video id). Required unless job_id is given.'),
      id: z.string().optional().describe('The episode / video id. Required unless job_id is given.'),
      samples: z.number().int().min(3).max(40).optional().describe('How many lines to check (default 12).'),
      job_id: z.string().optional().describe('Read (or keep waiting for) a check started earlier.'),
      wait: z.boolean().optional().describe('Default true: wait up to ~60 s for the result. false = return at once.'),
    },
    async ({ kind, id, samples, job_id, wait }) =>
      guard(async () => {
        let check: CheckView;
        if (job_id) {
          check = (await api.get<{ check: CheckView }>(`/api/admin/transcript-timing/${encodeURIComponent(job_id)}`)).check;
        } else {
          if (!kind || !id) throw new Error('Give kind and id (or job_id to read an earlier check).');
          check = (await api.post<{ check: CheckView }>('/api/admin/transcript-timing', { kind, id: id.trim(), ...(samples ? { samples } : {}) })).check;
        }
        const started = Date.now();
        let waited = 0;
        while (wait !== false && (check.status === 'queued' || check.status === 'running') && waited < waitMs) {
          await sleep(pollMs);
          waited += pollMs;
          check = (await api.get<{ check: CheckView }>(`/api/admin/transcript-timing/${encodeURIComponent(check.id)}`)).check;
        }
        const finished = check.status === 'done' || check.status === 'failed';
        return jsonResult({
          job_id: check.id,
          ...(finished ? {} : { note: `Still ${check.status} after ${Math.round((Date.now() - started) / 1000)} s — call verify_transcript_timing again with job_id "${check.id}".` }),
          check,
        });
      }),
  );

  server.tool(
    'podcast_resegment',
    'ADMIN ONLY. Bring a READY podcast episode cut by the old, short rules (≈ 3–15 s) up to the current sentence-sized segments (≈ 6–25 s, whole sentences): consecutive segments of one speaker are joined (start of the first, end of the last; text, pinyin and English joined — nothing is transcribed or translated again unless a join mixes translated and untranslated halves). `dry_run` (default TRUE) shows before / after counts and average lengths; `dry_run: false` writes it (the apps get the new segments the next time the episode opens; the remembered segment number may then point a little earlier or later).',
    {
      id: z.string().describe('The podcast episode id (pe_…), from list_transcripts_to_verify.'),
      dry_run: z.boolean().optional().describe('Default true: report only. false = write the new segments.'),
    },
    async ({ id, dry_run }) => guard(async () => jsonResult(await api.post(`/api/admin/podcasts/episodes/${encodeURIComponent(id.trim())}/resegment`, { dry_run: dry_run !== false }))),
  );
}
