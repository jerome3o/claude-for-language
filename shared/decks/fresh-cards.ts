/**
 * Fresh words wait — a word the learner has JUST SEEN is not shown straight away
 * (docs/STUDY_SESSION.md "Fresh words wait"). Jerome, Nov 2026: "When I add a new card during a study
 * session, or click ⚡ Study today … it usually comes up as the VERY NEXT card. That's obvious and
 * predictable — I just looked at it, so I get it straight away. Cards added later should come up later."
 *
 * The rule (one pure function, shared by the web — hooks/useStudySession.ts selectNextItem — and the Lab app —
 * core FreshCards.kt / StudyQueue.selectNext —, parity-tested through android-lab/parity/fixtures/fresh-cards.ts):
 *   - A note is FRESH from a mark: the learner bumped it (⚡ Study it today from anywhere — the explorer, a word
 *     sheet, the card hub, the long-press picker, ⋯ on the study card, Ask Claude's bump_cards; NOT the tutor's ⚡:
 *     he hasn't seen it), or it was created (a new card added — its note's created_at, for a note none of whose
 *     cards was ever reviewed). The latest mark of a note counts.
 *   - It stays fresh until the learner has rated FRESH_GAP_CARDS (8) cards of OTHER notes since the mark — counted
 *     from the review events, so it survives a restart — or FRESH_MAX_WAIT_MS (5 min) have passed (time alone is
 *     enough: retrieval after 5 minutes is genuine, and a mark with nothing to count never waits for ever).
 *     A bump from yesterday, the homework pass an hour ago or the tutor is therefore never fresh.
 *   - While fresh its NEW and REVIEW cards wait like a learning card on cooldown (learning cards keep their own
 *     timers): the session picks from everything else first — learning due now, the ⚡ mix, new / review, learning
 *     cards on cooldown — and a fresh card comes only when nothing else is left (never blocks the session;
 *     several fresh notes oldest mark first, queue order within one).
 *   - Once no longer fresh it is mixed in by the usual order (⚡ cards still before plain new / review cards,
 *     the recent-notes and sibling spacing kept).
 * Only the ORDER inside the session changes: Home's counts, "⚡ N bumped for today" and "due today" are untouched.
 */

/** Cards of other notes the learner rates before a fresh word may come. */
export const FRESH_GAP_CARDS = 8;
/** …or this long after the mark, whichever comes first. */
export const FRESH_MAX_WAIT_MS = 5 * 60_000;

/** When a note became fresh (epoch ms). */
export interface FreshMark {
  note_id: string;
  since_ms: number;
}

/** One rating (epoch ms) and the note of its card. Only the last FRESH_MAX_WAIT_MS matter. */
export interface FreshReview {
  note_id: string;
  at_ms: number;
}

export interface FreshStatus {
  fresh: boolean;
  /** Cards of other notes rated since the mark (counted up to FRESH_GAP_CARDS). */
  waited: number;
  /** Why it is no longer fresh: 'gap' = enough other cards, 'time' = FRESH_MAX_WAIT_MS passed; null while fresh. */
  why: 'gap' | 'time' | null;
}

/**
 * One mark at `nowMs`. A mark a little in the future (another clock — a bump the server dated) counts from now
 * until the clock reaches it; one more than FRESH_MAX_WAIT_MS ahead is ignored (never fresh).
 */
export function freshStatus(mark: FreshMark, reviews: ReadonlyArray<FreshReview>, nowMs: number): FreshStatus {
  if (mark.since_ms - nowMs > FRESH_MAX_WAIT_MS) return { fresh: false, waited: 0, why: 'time' };
  const since = Math.min(mark.since_ms, nowMs);
  let waited = 0;
  for (const r of reviews) {
    if (r.note_id !== mark.note_id && r.at_ms >= since) waited++;
    if (waited >= FRESH_GAP_CARDS) break;
  }
  if (waited >= FRESH_GAP_CARDS) return { fresh: false, waited, why: 'gap' };
  if (nowMs - since >= FRESH_MAX_WAIT_MS) return { fresh: false, waited, why: 'time' };
  return { fresh: true, waited, why: null };
}

/** The latest mark per note (ties: the first). */
export function latestMarks(marks: ReadonlyArray<FreshMark>): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of marks) {
    if (!Number.isFinite(m.since_ms)) continue;
    const have = out.get(m.note_id);
    if (have === undefined || m.since_ms > have) out.set(m.note_id, m.since_ms);
  }
  return out;
}

/** The notes fresh at `nowMs` → their mark (epoch ms). */
export function freshNotes(
  marks: ReadonlyArray<FreshMark>,
  reviews: ReadonlyArray<FreshReview>,
  nowMs: number
): Map<string, number> {
  const out = new Map<string, number>();
  for (const [note_id, since_ms] of latestMarks(marks)) {
    if (freshStatus({ note_id, since_ms }, reviews, nowMs).fresh) out.set(note_id, since_ms);
  }
  return out;
}

const LEARNING = (q: number) => q === 1 || q === 3;

/** A card that waits: a NEW or REVIEW card of a fresh note. */
export function isFreshWaiting(card: { note_id: string; queue: number }, fresh: ReadonlyMap<string, number> | null | undefined): boolean {
  return !!fresh && fresh.has(card.note_id) && !LEARNING(card.queue);
}

/**
 * The session's queue split: `ready` = what the usual order picks from (queue order kept), `waiting` = the fresh
 * cards, oldest mark first then queue order — shown only when `ready` gives nothing.
 */
export function splitFreshCards<C extends { note_id: string; queue: number }>(
  queue: ReadonlyArray<C>,
  fresh: ReadonlyMap<string, number> | null | undefined
): { ready: C[]; waiting: C[] } {
  if (!fresh || fresh.size === 0) return { ready: [...queue], waiting: [] };
  const ready: C[] = [];
  const waiting: { c: C; i: number }[] = [];
  queue.forEach((c, i) => {
    if (isFreshWaiting(c, fresh)) waiting.push({ c, i });
    else ready.push(c);
  });
  waiting.sort((a, b) => fresh.get(a.c.note_id)! - fresh.get(b.c.note_id)! || a.i - b.i);
  return { ready, waiting: waiting.map(w => w.c) };
}

/** The reviews still worth keeping at `nowMs` (the window a mark can wait). */
export function pruneFreshReviews<R extends FreshReview>(reviews: ReadonlyArray<R>, nowMs: number): R[] {
  return reviews.filter(r => nowMs - r.at_ms < FRESH_MAX_WAIT_MS);
}
