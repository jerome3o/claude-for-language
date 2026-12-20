/**
 * Golden vectors: 🎯 mini goals (shared/study/miniGoal.ts) — the setting's choices / default, progress within the
 * chunk, which rating reaches a milestone (marks, days, a changed chunk, a jump), the banner, and what counts: cards
 * FINISHED for the day (computeCardDues replays; Again then Good, learning steps that stay today, a card rated again,
 * Undo, a forget, both sides of the rollover). Writes mini-goal.json; checked by core/…/MiniGoalParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { withForgetEvents, type ReviewEvent, type Rating } from '../../../shared/scheduler/compute-state';
import type { StudyDay } from '../../../shared/study/studyDay';
import {
  isMiniGoalChoice,
  miniGoalBanner,
  miniGoalBannerA11y,
  miniGoalFinishedCount,
  miniGoalFinishes,
  miniGoalRatingsFromHistory,
  miniGoalWithRating,
  miniGoalWithoutRating,
  type MiniGoalRating,
  miniGoalA11y,
  miniGoalChipLabel,
  miniGoalChunk,
  miniGoalLabel,
  miniGoalProgress,
  miniGoalReached,
  miniGoalSettingLabel,
  miniGoalSummary,
  type MiniGoalMark,
} from '../../../shared/study/miniGoal';

const out = process.argv[2];
mkdirSync(out, { recursive: true });

const stored = [null, 0, 5, 10, 15, 20, 25, 30, 40, -10];
const settings = stored.map((v) => ({
  stored: v,
  choice: isMiniGoalChoice(v),
  chunk: miniGoalChunk(v),
  chip: miniGoalChipLabel(miniGoalChunk(v)),
  label: miniGoalSettingLabel(miniGoalChunk(v)),
  summary: miniGoalSummary(miniGoalChunk(v)),
}));

const progress: unknown[] = [];
for (const chunk of [0, 10, 20, 30]) {
  for (const n of [-3, 0, 1, 7, 9, 10, 13, 19, 20, 21, 29, 30, 47, 60, 199]) {
    const p = miniGoalProgress(n, chunk);
    progress.push({ n, chunk, progress: p, label: p ? miniGoalLabel(p) : null, a11y: p ? miniGoalA11y(p) : null });
  }
}

const day = '2026-12-19';
const marks: Array<MiniGoalMark | null> = [null, { day, reached: 20 }, { day, reached: 40 }, { day: '2026-12-18', reached: 60 }, { day, reached: 30 }];
const reached: unknown[] = [];
for (const chunk of [0, 10, 20, 30]) {
  for (const [before, after] of [[0, 1], [9, 10], [12, 13], [19, 20], [20, 21], [18, 22], [39, 40], [29, 30], [59, 60], [20, 19], [20, 20], [0, 0]]) {
    for (const mark of marks) reached.push({ before, after, chunk, mark, day, reached: miniGoalReached(before, after, chunk, mark, day) });
  }
}

const banners: unknown[] = [];
for (const reached of [-1, 0, 10, 20, 40, 60]) {
  for (const left of [-1, 0, 1, 47]) banners.push({ reached, left, banner: miniGoalBanner(reached, left), a11y: miniGoalBannerA11y(reached, left) });
}

// What counts: cards finished for the day. The study day of 19 Dec, 4 am rollover, in UTC and in UTC+8.
const days: StudyDay[] = [
  { key: '2026-12-19', startMs: Date.parse('2026-12-19T04:00:00Z'), endMs: Date.parse('2026-12-20T04:00:00Z') },
  { key: '2026-12-19', startMs: Date.parse('2026-12-18T20:00:00Z'), endMs: Date.parse('2026-12-19T20:00:00Z') },
];
const at = (s: string) => `2026-12-${s}:00.000Z`;
const ev = (id: string, card: string, rating: Rating, when: string): ReviewEvent => ({ id, card_id: card, rating, reviewed_at: at(when) });
const histories: Array<{ name: string; events: ReviewEvent[] }> = [
  { name: 'easy new', events: [ev('a', 'c1', 3, '19T10:00')] },
  { name: 'good new (10 min)', events: [ev('a', 'c1', 2, '19T10:00')] },
  { name: 'again then good', events: [ev('a', 'c1', 0, '19T10:00'), ev('b', 'c1', 2, '19T10:02')] },
  { name: 'steps stay today', events: [ev('a', 'c1', 1, '19T10:00'), ev('b', 'c1', 1, '19T10:07'), ev('c', 'c1', 2, '19T10:14'), ev('d', 'c1', 2, '19T10:20')] },
  { name: 'rated again after finishing', events: [ev('a', 'c1', 3, '19T10:00'), ev('b', 'c1', 3, '19T11:00'), ev('c', 'c1', 0, '19T12:00'), ev('d', 'c1', 2, '19T12:05')] },
  { name: 'review card lapses', events: [ev('a', 'c1', 3, '10T09:00'), ev('b', 'c1', 0, '19T09:00'), ev('c', 'c1', 1, '19T09:02'), ev('d', 'c1', 2, '19T09:10')] },
  { name: 'rollover sides', events: [ev('a', 'c1', 0, '19T03:50'), ev('b', 'c1', 2, '19T04:10')] },
  { name: 'easy before rollover', events: [ev('a', 'c1', 3, '19T03:50')] },
  { name: 'late night', events: [ev('a', 'c1', 2, '20T03:30'), ev('b', 'c1', 2, '20T03:45')] },
  { name: 'evening UTC+8 edge', events: [ev('a', 'c1', 3, '19T19:59'), ev('b', 'c2', 3, '19T20:00')] },
  {
    name: 'forget then good',
    events: withForgetEvents([ev('a', 'c1', 3, '19T10:00'), ev('b', 'c1', 2, '19T11:05')], [{ id: 'f', card_id: 'c1', forgotten_at: at('19T11:00') }]),
  },
];
const finished: unknown[] = [];
for (const day of days) {
  for (const h of histories) {
    const ratings = miniGoalRatingsFromHistory(h.events, day);
    finished.push({
      name: h.name,
      day,
      events: h.events.map((e) => ({ id: e.id, card_id: e.card_id, rating: e.rating, reviewed_at: e.reviewed_at, forget: e.kind === 'forget' })),
      ratings: ratings.map((r) => ({ ...r, finishes: miniGoalFinishes(r, day) })),
      count: miniGoalFinishedCount(ratings, day),
    });
  }
}

// The session's running list: ratings in, Undo out, a rating from before the rollover dropped.
const day0 = days[0];
const tomorrow = Date.parse(at('21T10:00'));
const r = (id: string, card: string, when: string, due: number | null): MiniGoalRating => ({ id, card_id: card, reviewed_at_ms: Date.parse(at(when)), due_ms: due });
const steps: Array<{ op: 'add'; rating: MiniGoalRating } | { op: 'undo'; id: string }> = [
  { op: 'add', rating: r('y', 'c9', '19T03:00', tomorrow) },
  { op: 'add', rating: r('a', 'c1', '19T10:00', Date.parse(at('19T10:01'))) },
  { op: 'add', rating: r('b', 'c1', '19T10:02', tomorrow) },
  { op: 'add', rating: r('c', 'c2', '19T10:03', tomorrow) },
  { op: 'add', rating: r('d', 'c1', '19T10:04', tomorrow) },
  { op: 'undo', id: 'd' },
  { op: 'undo', id: 'b' },
  { op: 'add', rating: r('e', 'c3', '19T10:05', null) },
  { op: 'add', rating: r('c', 'c2', '19T10:03', Date.parse(at('19T10:13'))) },
];
let list: MiniGoalRating[] = [];
const session = steps.map((s) => {
  list = s.op === 'add' ? miniGoalWithRating(list, s.rating, day0) : miniGoalWithoutRating(list, s.id);
  return { ...s, ids: list.map((x) => x.id), count: miniGoalFinishedCount(list, day0) };
});

writeFileSync(join(out, 'mini-goal.json'), JSON.stringify({ settings, progress, reached, banners, finished, day: day0, session }, null, 1));
