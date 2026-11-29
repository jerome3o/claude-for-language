/**
 * Fresh words wait (shared/decks/fresh-cards.ts): golden vectors for freshStatus / freshNotes / splitFreshCards and
 * whole sessions. Writes fresh-cards.json; core FreshCardsParityTest asserts FreshCards.kt.
 *
 * The sessions drive the pure rule with a deterministic stand-in for the session's pick (the real pick is random:
 * web selectNextItem / Lab StudyQueue.selectNext): the cards that may come now (splitFreshCards' `ready`), ⚡ cards
 * first, skipping the last 5 rated notes while anything else is there, queue order; else the first waiting fresh
 * card. Named scenarios: a bump made mid-session isn't next and comes after 8 other cards; it comes at once when
 * nothing else is left; two fresh bumps in the order bumped; a bump from before the session is eligible at once;
 * a card-level bump of the word on screen (its sibling); a brand-new card added mid-session; slow ratings (5 min).
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { freshNotes, freshStatus, splitFreshCards, type FreshMark, type FreshReview } from '../../../shared/decks/fresh-cards';
import { seededRandom } from '../../../shared/explorer/drill';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: fresh-cards <out-dir>');
mkdirSync(OUT, { recursive: true });

const rand = seededRandom(20261129);
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
const T = 1_800_000_000_000;

// ---- freshStatus / freshNotes ----
const statuses: unknown[] = [];
for (let i = 0; i < 300; i++) {
  const now = T + int(0, 900_000);
  const mark = { note_id: `n${int(0, 3)}`, since_ms: now - int(-400_000, 700_000) };
  const reviews: FreshReview[] = Array.from({ length: int(0, 14) }, () => ({ note_id: `n${int(0, 5)}`, at_ms: now - int(-5_000, 600_000) }));
  statuses.push({ mark, reviews, now, status: freshStatus(mark, reviews, now) });
}
const notes: unknown[] = [];
for (let i = 0; i < 150; i++) {
  const now = T + int(0, 900_000);
  const marks: FreshMark[] = Array.from({ length: int(0, 6) }, () => ({ note_id: `n${int(0, 4)}`, since_ms: now - int(-60_000, 600_000) }));
  const reviews: FreshReview[] = Array.from({ length: int(0, 12) }, () => ({ note_id: `n${int(0, 6)}`, at_ms: now - int(0, 400_000) }));
  notes.push({ marks, reviews, now, fresh: [...freshNotes(marks, reviews, now)] });
}

// ---- splitFreshCards ----
const splits: unknown[] = [];
for (let i = 0; i < 200; i++) {
  const queue = Array.from({ length: int(0, 8) }, (_, k) => ({ id: `c${k}`, note_id: `n${int(0, 4)}`, queue: int(0, 3) }));
  const fresh = new Map<string, number>();
  for (let k = int(0, 3); k > 0; k--) fresh.set(`n${int(0, 4)}`, T + int(0, 5) * 1000);
  const s = splitFreshCards(queue, fresh);
  splits.push({ queue, fresh: [...fresh], ready: s.ready.map(c => c.id), waiting: s.waiting.map(c => c.id) });
}

// ---- sessions ----
interface Card { id: string; note_id: string; queue: number }
/** Before step `at`: cards join the session (`bumped` = ⚡ cards) and the note is marked at the current time (`ago_ms` before it). */
interface SessionEvent { at: number; note_id: string; cards: Card[]; bumped: boolean; mark: boolean; ago_ms?: number }
interface Session { name: string; queue: Card[]; bumped: string[]; marks: FreshMark[]; events: SessionEvent[]; step_ms: number }

function run(s: Session): string[] {
  let queue = [...s.queue];
  const bumped = new Set(s.bumped);
  const marks = [...s.marks];
  const reviews: FreshReview[] = [];
  const recent: string[] = [];
  const shown: string[] = [];
  let now = T;
  for (let step = 0; step < 60; step++) {
    for (const e of s.events.filter(e => e.at === step)) {
      for (const c of e.cards) if (!queue.some(q => q.id === c.id)) queue.push(c);
      if (e.bumped) for (const c of e.cards) bumped.add(c.id);
      if (e.mark) marks.push({ note_id: e.note_id, since_ms: now - (e.ago_ms ?? 0) });
    }
    if (queue.length === 0) break;
    const { ready, waiting } = splitFreshCards(queue, freshNotes(marks, reviews, now));
    const avail = ready.filter(c => !recent.includes(c.note_id));
    const from = avail.length > 0 ? avail : ready;
    const card = from.find(c => bumped.has(c.id)) ?? from[0] ?? waiting[0];
    shown.push(card.id);
    queue = queue.filter(c => c.id !== card.id);
    bumped.delete(card.id);
    reviews.push({ note_id: card.note_id, at_ms: now });
    recent.push(card.note_id);
    if (recent.length > 5) recent.shift();
    now += s.step_ms;
  }
  return shown;
}

const reviewCards = (n: number): Card[] => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, note_id: `nr${i}`, queue: 2 }));
const word = (note: string, types = ['h']): Card[] => types.map(t => ({ id: `${note}-${t}`, note_id: note, queue: 0 }));
const sessions: Session[] = [
  { name: 'bump mid-session: not next, after 8 other cards', queue: reviewCards(12), bumped: [], marks: [], step_ms: 15_000,
    events: [{ at: 1, note_id: 'w1', cards: word('w1'), bumped: true, mark: true }] },
  { name: 'nothing else left: at once', queue: reviewCards(3), bumped: [], marks: [], step_ms: 15_000,
    events: [{ at: 1, note_id: 'w1', cards: word('w1'), bumped: true, mark: true }] },
  { name: 'two fresh bumps in the order bumped', queue: reviewCards(14), bumped: [], marks: [], step_ms: 15_000,
    events: [
      { at: 1, note_id: 'w2', cards: word('w2'), bumped: true, mark: true },
      { at: 2, note_id: 'w1', cards: word('w1'), bumped: true, mark: true },
    ] },
  { name: 'a bump from before the session is eligible at once', queue: [...reviewCards(6), ...word('w1')], bumped: ['w1-h'],
    marks: [{ note_id: 'w1', since_ms: T - 3_600_000 }], step_ms: 15_000, events: [] },
  { name: 'a bump a minute before the session is still fresh', queue: [...reviewCards(10), ...word('w1')], bumped: ['w1-h'],
    marks: [{ note_id: 'w1', since_ms: T - 60_000 }], step_ms: 15_000, events: [] },
  { name: 'card-level bump of the word on screen: its sibling waits', queue: [...word('s', ['h']), ...reviewCards(10)], bumped: [], marks: [], step_ms: 15_000,
    events: [{ at: 1, note_id: 's', cards: [{ id: 's-a', note_id: 's', queue: 0 }], bumped: true, mark: true }] },
  { name: 'a whole-note bump: the word waits, then its cards come spaced', queue: reviewCards(12), bumped: [], marks: [], step_ms: 15_000,
    events: [{ at: 1, note_id: 'w1', cards: word('w1', ['h', 'm', 'a']), bumped: true, mark: true }] },
  { name: 'a brand-new card added mid-session', queue: reviewCards(12), bumped: [], marks: [], step_ms: 15_000,
    events: [{ at: 2, note_id: 'nn', cards: word('nn', ['h', 'm']), bumped: false, mark: true, ago_ms: 2_000 }] },
  { name: 'slow ratings: 5 minutes is enough', queue: reviewCards(12), bumped: [], marks: [], step_ms: 100_000,
    events: [{ at: 1, note_id: 'w1', cards: word('w1'), bumped: true, mark: true }] },
];
for (let i = 0; i < 60; i++) {
  const others = int(0, 14);
  const events: SessionEvent[] = [];
  for (let k = int(0, 4); k > 0; k--) {
    const note = `w${int(0, 5)}`;
    events.push({ at: int(0, 12), note_id: note, cards: word(note, ['h', 'm', 'a'].filter(() => rand() < 0.6)), bumped: rand() < 0.8, mark: rand() < 0.9, ago_ms: int(0, 1) ? 0 : int(0, 400_000) });
  }
  const learning: Card[] = Array.from({ length: int(0, 2) }, (_, k) => ({ id: `l${k}`, note_id: `w${int(0, 5)}`, queue: 1 }));
  sessions.push({ name: `seeded ${i}`, queue: [...reviewCards(others), ...learning], bumped: [], marks: [], events, step_ms: int(5, 80) * 1000 });
}

const out = { statuses, notes, splits, sessions: sessions.map(s => ({ ...s, shown: run(s) })) };
writeFileSync(join(OUT, 'fresh-cards.json'), JSON.stringify(out));
console.log(`fresh-cards: ${statuses.length} statuses, ${notes.length} note sets, ${splits.length} splits, ${sessions.length} sessions`);
