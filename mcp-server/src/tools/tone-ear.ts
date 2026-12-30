/**
 * 🎧 Tone ear results (docs/TONES.md "Answers on the server"; worker routes/tone-ear.ts): every answer the learner
 * gave in Tone ear (/practice/tones, web + Lab) is uploaded by the devices' sync. This tool reads the signed-in
 * user's OWN answers back and analyses them with the same shared rules the end screen uses (shared/tones
 * `toneEarReport`: the per-syllable confusion matrix + plain-English lines, by position and neighbouring tone, the
 * words / pairs he misses most) so Claude can say which tones and words he mishears. Read only; learner-only.
 */
import { z } from 'zod';
import { misheardStats, type MisheardAnswer, type MisheardPair } from '../../../shared/misheard';
import { toneEarReport, type ToneEarAnswer } from '../../../shared/tones';
import type { ToolContext } from './context.js';
import { guard, jsonResult } from './context.js';

export interface ToneAnswersResponse {
  answers: Array<ToneEarAnswer & { received_at?: string }>;
  more: boolean;
  day_rollover_hour: number;
}

const DEFAULT_LIMIT = 2000;
const DEFAULT_RECENT = 30;

/** One answer as a short line for the chat. */
export function answerForChat(a: ToneEarAnswer) {
  const word = (hanzi: string | null, pinyin: string) => (hanzi ? `${hanzi} ${pinyin}` : pinyin);
  return {
    at: new Date(a.answered_at).toISOString(),
    kind: a.kind,
    ...(a.mode ? { mode: a.mode } : {}),
    played: word(a.hanzi, a.pinyin),
    ...(a.sentence ? { sentence: a.sentence } : {}),
    picked: word(a.picked_hanzi, a.picked_pinyin),
    right: a.right,
    ...(a.choices ? { choices: a.choices.map((c) => word(c.hanzi || null, c.pinyin)) } : {}),
    ...(a.replays ? { replays: a.replays } : {}),
    ...(a.slow ? { slow: true } : {}),
    ...(a.ms_to_answer !== null && a.ms_to_answer !== undefined ? { ms: a.ms_to_answer } : {}),
    ...(a.retry ? { asked_again: true } : {}),
    ...(a.legacy ? { before_sync: true } : {}),
  };
}

export function registerToneEarTools(ctx: ToolContext): void {
  const { server, api } = ctx;
  server.tool(
    'get_my_tone_ear_results',
    'The signed-in learner\'s OWN 🎧 Tone ear answers (the tone-listening drill at /practice/tones: hear a clip, pick "Which word?" from words that differ only by tone, "Which tones?" from tone-swapped pinyin, or the word "In a sentence"), uploaded from the web and Lab apps, analysed: `totals`, `by_mode`, `by_kind`, `by_day` (his study days); `confusion` — the per-syllable matrix actual → heard tone, each tone\'s accuracy and plain-English lines ("You hear 2nd tones as 3rd 40% of the time"); `by_position` (single / first / middle / last syllable of the word); `by_neighbour` (each tone\'s accuracy after / before each other tone, worst first); `by_pattern` (whole-word tone patterns like "2-4", worst first); `missed_words` (hanzi, pinyin, how often asked / missed, what he picked instead) and `missed_pairs` (played → picked); `signals` (accuracy with ▶ replays / 🐢 0.75× / asked-again questions, median ms to answer right vs wrong); and the `recent` raw answers. Answers kept on a device before syncing existed are marked before_sync (no mode, choices or timings). Use it to see which tones and words he mishears, then suggest practice or make cards for the confusable pairs. Read only.',
    {
      since: z.string().optional().describe('Only answers given at or after this time (ISO date/time, or ms since the epoch). Default: all.'),
      limit: z.number().int().min(1).max(5000).optional().describe(`How many of the newest answers to analyse (default ${DEFAULT_LIMIT}).`),
      mode: z.enum(['mix', 'word', 'tones', 'sentence']).optional().describe('Only rounds played in this mode (answers from before syncing have no mode and are left out by this filter).'),
      recent: z.number().int().min(0).max(200).optional().describe(`How many raw answers to include, newest first (default ${DEFAULT_RECENT}; 0 = none).`),
    },
    async ({ since, limit, mode, recent }) =>
      guard(async () => {
        const params = new URLSearchParams();
        if (since) params.set('since', since);
        params.set('limit', String(limit ?? DEFAULT_LIMIT));
        if (mode) params.set('mode', mode);
        const res = await api.get<ToneAnswersResponse>(`/api/me/tone-ear/answers?${params.toString()}`);
        if (!res.answers.length) {
          return jsonResult({
            totals: { answers: 0 },
            note: since || mode
              ? 'No Tone ear answers for that filter.'
              : 'No Tone ear answers yet — they are uploaded when the learner plays 🎧 Tone ear (More → Games & practice) and the app syncs.',
          });
        }
        const report = toneEarReport(res.answers, { rolloverHour: res.day_rollover_hour });
        const keep = recent ?? DEFAULT_RECENT;
        return jsonResult({
          ...report,
          ...(res.more ? { note: `Only the newest ${res.answers.length} answers were analysed (raise limit, or use since).` } : {}),
          day_rollover_hour: res.day_rollover_hour,
          ...(keep > 0 ? { recent: res.answers.slice(0, keep).map(answerForChat) } : {}),
        });
      }),
  );

  server.tool(
    'get_my_misheard_sentences',
    'The signed-in learner\'s OWN 👂 Things you misheard: sentences they misheard while studying, each with what they thought they heard (typed by them on the long-press menu of an example sentence, or in Tone ear) and how they do at telling the two apart since. Use it to say which sounds, tones or words they confuse, or to make practice from it. Read only.',
    {
      limit: z.number().int().min(1).max(500).optional().describe('How many of the newest pairs (default 100).'),
    },
    async ({ limit }) =>
      guard(async () => {
        const res = await api.get<{ pairs: MisheardPair[]; answers: MisheardAnswer[] }>('/api/me/misheard');
        const kept = res.pairs.filter((p) => !p.deleted);
        const stats = misheardStats(res.answers);
        return jsonResult({
          total: kept.length,
          ...(kept.length === 0 ? { note: 'Nothing yet: in study, long-press an example sentence → "I heard something else".' } : {}),
          pairs: kept.slice(0, limit ?? 100).map((p) => {
            const s = stats.get(p.id);
            return {
              at: new Date(p.created_at).toISOString(),
              said: p.said, said_pinyin: p.said_pinyin, ...(p.said_english ? { said_english: p.said_english } : {}),
              heard: p.heard, heard_pinyin: p.heard_pinyin, ...(p.heard_english ? { heard_english: p.heard_english } : {}),
              ...(p.note_id ? { note_id: p.note_id } : {}),
              told_apart: s ? { asked: s.asked, right: s.right, right_in_a_row: s.streak } : null,
            };
          }),
        });
      }),
  );
}
