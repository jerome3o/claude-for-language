/**
 * 🎲 Game feedback (docs/VIDEO_CALLS.md "🎲 Game feedback: a quick ✓ now, the details after the call"). Jerome: "were
 * the Chinese things you said natural? … I need to know quickly whether I can move on — a little green tick that says
 * 'that was good, move on', or a little orange one that says feedback is being generated. It must NOT make you wait …
 * The feedback should come back later, tied to the lesson, not as homework, so we can review the mistakes."
 *
 * - At the end of each round the STUDENT's device sends what his own mic heard him say in Chinese during it (+ any typed
 *   answer) and his English stretches (englishCheck.ts) to `POST /api/calls/:id/game-feedback`. Jev reads the Chinese
 *   (a ROUTER, never a grade — docs/INSTANT_FEEDBACK.md): `clean` → ✓ "Good — move on"; anything else (flagged, unsure,
 *   Jev unavailable) → ● "Feedback after the call". English always waits for the later feedback.
 * - The later feedback: one batched Claude call per call (the call queue's `game_feedback` job) — natural or not, a more
 *   natural way to say it, a short hint, and for English, how to say it in Chinese. Kept per lesson (`call_game_feedback`,
 *   migration 0186); the call review page shows it as "🎲 Game feedback" to the student and his tutor.
 *
 * Pure: shared by the worker, the web and (ported) the Lab app — `core/…/calls/GameFeedback.kt`, parity-tested by
 * `android-lab/parity/fixtures/game-feedback.ts`.
 */
import type { ActivitySession } from './types';

/** What the round's ✓ / ● shows. `none` = nothing he said to check (no chip). */
export type GameRoundVerdict = 'good' | 'later' | 'none';

export type GameFeedbackKind = 'speech' | 'english';
export type GameFeedbackStatus = 'clean' | 'pending' | 'working' | 'done' | 'failed';

/** Limits on what a round may send. */
export const GAME_FEEDBACK_LIMITS = { heard: 300, english: 120, englishItems: 6, title: 120 } as const;
/** At most this many items go to the model in one batch (the rest wait for the next run). */
export const GAME_FEEDBACK_BATCH = 30;

/**
 * What a finished round sends from the student's device (null = nothing to check): what his mic heard during it, a typed
 * dictation answer of his, and his English stretches of that round (kept flags).
 */
export function gameRoundToSend(
  s: Pick<ActivitySession, 'spec' | 'results' | 'english'>,
  round: number,
  me: string,
  speech: readonly string[],
): { heard: string; english: string[] } | null {
  const result = s.results.find((r) => r.round === round);
  if (!result || result.skipped) return null;
  const typed = s.spec.kind === 'dictation' && result.by === me && typeof result.answer === 'string' ? result.answer : '';
  const heard = [...speech, typed].map((t) => t.trim()).filter(Boolean).join(' ');
  const english = (s.english ?? []).filter((f) => f.round === round && f.by === me && !f.dismissed_by).map((f) => f.text);
  return heard || english.length ? { heard, english } : null;
}

/** The round's chip from Jev's route (null = Jev had nothing: no key, failed, timed out) and whether English was used. */
export function gameRoundVerdict(route: 'clean' | 'flagged' | 'unsure' | null, hasSpeech: boolean, englishCount: number): GameRoundVerdict {
  if (englishCount > 0) return 'later';
  if (!hasSpeech) return 'none';
  return route === 'clean' ? 'good' : 'later';
}

export const GAME_VERDICT_LABEL: Record<Exclude<GameRoundVerdict, 'none'>, string> = {
  good: '✓ Good — move on',
  later: '● Feedback after the call',
};

/** One item of game feedback (GET /api/calls/:id → `game_feedback`). */
export interface GameFeedbackItem {
  id: string;
  call_id: string;
  activity_id: string;
  activity_title: string;
  round: number;
  round_title: string;
  kind: GameFeedbackKind;
  /** What his mic heard (a live transcript — may be a mishearing). */
  heard: string;
  status: GameFeedbackStatus;
  /** Done: was it natural (speech)? null for English / not yet. */
  natural: boolean | null;
  /** A more natural way to say it (speech) / how to say it in Chinese (English). */
  better_hanzi: string | null;
  better_pinyin: string | null;
  better_english: string | null;
  /** One short hint. */
  hint: string | null;
  created_at: string;
}

/** The review page's header line: how many are ready, still being written, fine as said. */
export function gameFeedbackSummary(items: readonly Pick<GameFeedbackItem, 'status' | 'natural' | 'kind'>[]): { total: number; ready: number; waiting: number; good: number; to_review: number } {
  let ready = 0;
  let waiting = 0;
  let good = 0;
  let toReview = 0;
  for (const it of items) {
    if (it.status === 'pending' || it.status === 'working') waiting++;
    else if (it.status === 'done') {
      ready++;
      if (it.kind === 'speech' && it.natural === true) good++;
      else toReview++;
    } else if (it.status === 'clean') good++;
  }
  return { total: items.length, ready, waiting, good, to_review: toReview };
}

/** "Game feedback ready · 3 to look at" / "Game feedback is being written…" / null (nothing). */
export function gameFeedbackHeadline(items: readonly Pick<GameFeedbackItem, 'status' | 'natural' | 'kind'>[]): string | null {
  const s = gameFeedbackSummary(items);
  if (s.total === 0) return null;
  if (s.waiting > 0) return 'Game feedback is being written…';
  if (s.to_review === 0) return 'Game feedback ready · all good';
  return `Game feedback ready · ${s.to_review} to look at`;
}
