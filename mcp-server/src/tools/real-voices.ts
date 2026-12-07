/**
 * 🎧 Real voices (experimental, docs/REAL_VOICES.md): where a word is said in the signed-in user's
 * real audio (their podcast episodes and Watch videos), and the admin backfill that indexes every
 * ready source. Both call the API (worker/src/routes/real-voices.ts) as the signed-in user.
 */
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { guard, jsonResult } from './context.js';

interface Match {
  kind: string;
  source_id: string;
  title: string;
  label: string | null;
  playable: string;
  segment: { i: number; start_ms: number; end_ms: number; text: string; english: string | null; speaker: string | null };
  word_start_ms: number;
  word_end_ms: number;
  approx: boolean;
  exact: boolean;
}

/** A match as a chat needs it: where, when, the sentence (no audio bytes). */
export function shapeMatch(m: Match): Record<string, unknown> {
  return {
    source: `${m.kind}: ${m.label ? `${m.label} · ` : ''}${m.title}`,
    source_id: m.source_id,
    at: `${(m.segment.start_ms / 1000).toFixed(1)} s`,
    word_ms: [m.word_start_ms, m.word_end_ms],
    approx_word_time: m.approx,
    whole_word: m.exact,
    sentence: m.segment.text,
    english: m.segment.english,
    speaker: m.segment.speaker,
    playable: m.playable,
  };
}

export function registerRealVoicesTools(ctx: ToolContext): void {
  const { server, api } = ctx;

  server.tool(
    'real_voices_search',
    '🎧 Real voices (experimental): where a Chinese word or phrase is said in the signed-in user\'s OWN real audio — the podcast episodes on their list, the YouTube videos they added to Watch, their own 🎧 My audio uploads, their recorded lessons and kept conversations — the way the apps\' "🎧 Heard in your audio" section finds it. Returns the matches (varied across sources and speakers) with the source, the time, the sentence with its English, whether the word\'s time is exact (token times) or interpolated, plus `ms` (the server\'s lookup time). Use it to check the index works, or to point the learner at real examples.',
    {
      q: z.string().min(1).max(60).describe('A Chinese word or phrase (银行, 一起去看).'),
      limit: z.number().int().min(1).max(40).optional().describe('How many matches (default 12).'),
    },
    async ({ q, limit }) =>
      guard(async () => {
        const out = await api.get<{ q: string; matches: Match[]; total: number; sources: number; available_sources: number; enabled: boolean; ms: number }>(
          '/api/real-voices',
          { q, ...(limit ? { limit: String(limit) } : {}) },
        );
        return jsonResult({ q: out.q, total: out.total, shown: out.matches.length, sources: out.sources, indexed_sources_you_have: out.available_sources, setting_on: out.enabled, server_ms: out.ms, matches: out.matches.map(shapeMatch) });
      }),
  );

  server.tool(
    'real_voices_backfill',
    'ADMIN ONLY. 🎧 Real voices: index every READY podcast episode and Watch video that has no index yet (or an older one), on the background queue. `dry_run` (default TRUE) only counts them; `dry_run: false` queues them (`inline: true` also indexes the first three right away, to check at once). Returns the plan, how many were queued and the index\'s size (sources by kind, segments, term rows).',
    {
      dry_run: z.boolean().optional().describe('Default true: count only. false = queue the indexing.'),
      limit: z.number().int().min(1).max(500).optional().describe('At most this many of each kind (default 100).'),
      inline: z.boolean().optional().describe('With dry_run false: index the first three in this call.'),
    },
    async ({ dry_run, limit, inline }) =>
      guard(async () => jsonResult(await api.post('/api/admin/real-voices/backfill', { dry_run: dry_run !== false, ...(limit ? { limit } : {}), ...(inline ? { inline: true } : {}) }))),
  );
}
