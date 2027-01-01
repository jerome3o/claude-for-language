/**
 * Practice per example sentence (shared/study/sentenceHistory.ts): events folded into per-sentence stats
 * (attempts / rights / misses / last per mode, hidden, heard), the history key, how many one top-up makes, and the
 * words of the hide / new-audio sheet. Writes sentence-history.json; core SentenceHistoryParityTest asserts
 * SentenceHistory.kt matches.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  sentenceStats, sentenceHistoryKey, showHiddenLabel, freshTopUpCount,
  SENTENCE_FRESH_BUFFER, SENTENCE_TOPUP_MIN, SENTENCE_TOPUP_MAX, SENTENCE_TOPUP_RETRY_MS,
  SENTENCE_HIDE_REASONS, SENTENCE_HIDE_REASON_LABEL, SENTENCE_HIDE_TITLE,
  SENTENCE_HIDE_HINT, SENTENCE_HIDDEN_TOAST, SENTENCE_SHOW_AGAIN,
  SENTENCE_NEW_AUDIO, SENTENCE_NEW_AUDIO_HINT, SENTENCE_NEW_AUDIO_MAKING, SENTENCE_NEW_AUDIO_OFFLINE,
  SENTENCE_NEW_AUDIO_BUSY, SENTENCE_NEW_AUDIO_FAILED, sentenceNewAudioLabel,
  type SentencePracticeEvent, type SentenceStats,
} from '../../../shared/study/sentenceHistory';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: sentence-history <out-dir>');
mkdirSync(OUT, { recursive: true });

let seed = 7_2026_1024;
const r = () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];

const statsJson = (m: Map<string, SentenceStats>) => Object.fromEntries([...m.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

const cases = [] as unknown[];
// 200 short lists with busy histories, then 160 longer ones (up to 16 sentences) with sparse histories —
// most sentences never practised.
for (let i = 0; i < 360; i++) {
  const long = i >= 200;
  const n = long ? Math.floor(r() * 17) : Math.floor(r() * 9);
  const rows: string[] = [];
  if (r() < 0.7) rows.push(r() < 0.8 ? 'n1-card' : 'clue:n1');
  for (let k = 0; k < n; k++) rows.push(`s${k}`);
  // `clue` = an event written before migration 0154 for the card sentence (folded into `n1-card`).
  const keys = [...rows.map(sentenceHistoryKey), 'gone', 'clue'];
  const events: SentencePracticeEvent[] = [];
  const count = long ? Math.floor(r() * 10) : Math.floor(r() * 30);
  for (let e = 0; e < count; e++) {
    const kind = pick(['attempt', 'attempt', 'attempt', 'attempt', 'hide', 'unhide', 'junk', 'heard'] as const);
    const day = String(1 + Math.floor(r() * 9)).padStart(2, '0');
    const at = `2026-10-${day}T0${Math.floor(r() * 9)}:00:00.000Z`;
    const ev: SentencePracticeEvent = {
      id: r() < 0.08 && events.length ? events[Math.floor(r() * events.length)].id : `ev${i}-${e}`,
      note_id: r() < 0.06 ? 'n2' : 'n1',
      sentence_key: pick(keys),
      kind: kind as SentencePracticeEvent['kind'],
      at,
    };
    if (kind === 'attempt') {
      ev.mode = pick(['read', 'translate', 'listen', 'read', 'translate', 'listen', 'bad'] as never[]);
      ev.result = pick(['right', 'right', 'close', 'wrong', 'meh'] as never[]);
    }
    if (kind === 'hide') ev.reason = pick([...SENTENCE_HIDE_REASONS, 'bogus', null] as never[]);
    // Played on "Listen in context" (listenContext.ts): counted, never a take.
    if (kind === 'heard') ev.mode = 'listen_context' as never;
    events.push(ev);
  }
  cases.push({ events, stats: statsJson(sentenceStats(events, 'n1')) });
}

// The fresh buffer's numbers: how many one top-up makes.
const topUpCounts = Array.from({ length: 23 }, (_, k) => k - 2).map((fresh) => ({ fresh, count: freshTopUpCount(fresh) }));

writeFileSync(join(OUT, 'sentence-history.json'), JSON.stringify({
  cases, topUpCounts,
  keys: ['clue:n1', 'clue:abc', 'abc', 'clue', 'n1-card'].map((k) => ({ row: k, key: sentenceHistoryKey(k) })),
  copy: {
    reasons: SENTENCE_HIDE_REASONS, reasonLabels: SENTENCE_HIDE_REASON_LABEL,
    hideTitle: SENTENCE_HIDE_TITLE, hideHint: SENTENCE_HIDE_HINT, hiddenToast: SENTENCE_HIDDEN_TOAST, showAgain: SENTENCE_SHOW_AGAIN,
    newAudio: SENTENCE_NEW_AUDIO, newAudioHint: SENTENCE_NEW_AUDIO_HINT, newAudioMaking: SENTENCE_NEW_AUDIO_MAKING,
    newAudioOffline: SENTENCE_NEW_AUDIO_OFFLINE, newAudioBusy: SENTENCE_NEW_AUDIO_BUSY, newAudioFailed: SENTENCE_NEW_AUDIO_FAILED,
    newAudioLabels: [null, 0, 1, 2, 10].map((n) => ({ n, label: sentenceNewAudioLabel(n) })),
    showHidden: [0, 1, 7].map(showHiddenLabel),
    freshBuffer: SENTENCE_FRESH_BUFFER, topUpMin: SENTENCE_TOPUP_MIN, topUpMax: SENTENCE_TOPUP_MAX,
    topUpRetryMs: SENTENCE_TOPUP_RETRY_MS,
  },
}, null, 1));
