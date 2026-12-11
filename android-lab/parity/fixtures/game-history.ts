/**
 * 🕘 Game history (shared/call-activities/gameHistory.ts): what is to go over, the counts per game / category, a game's
 * plays with their items, the games played, the play's lines, this device's marks. Writes game-history.json; checked by
 * core/…/calls/GameHistoryParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  GAME_CATEGORIES,
  categoryGoOver,
  gameHistoryOf,
  goOverCounts,
  goOverItems,
  isToGoOver,
  menuGames,
  playStars,
  playWhere,
  playedGames,
  withResolved,
  type GameHistoryItem,
  type GamePlay,
} from '../../../shared/call-activities';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = rng(20261212);
const int = (n: number) => Math.floor(r() * n);
const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)];

const GAMES = ['bill-dinner', 'haggle-night-market', 'errand-didi', 'booking-restaurant', 'describe-food-1'];
const SESSIONS = ['s0', 's1', 's2', 's3', 's4', 's5'];
const STATUSES = ['clean', 'pending', 'working', 'done', 'done', 'done', 'failed'] as const;
const TIMES = ['2026-12-09 10:00:00', '2026-12-10 08:00:00', '2026-12-10 08:00:01', '2026-12-11 23:59:59'];

const cases = Array.from({ length: 120 }, () => {
  const plays: GamePlay[] = Array.from({ length: int(6) }, () => ({
    session_id: pick(SESSIONS), activity_id: pick(GAMES), kind: 'bill', title: pick(['', 'Fight to pay', '抢着买单']), source: pick(['call', 'in_person'] as const),
    source_id: 'x', partner_name: pick([null, '', ' Li ', '王老师', 'Ana']), stars: pick([null, 0, 1, 2, 3]), pct: null, english_lost: pick([0, 0, 1, 2]), played_at: int(5) * 1000,
  }));
  const feedback: GameHistoryItem[] = Array.from({ length: int(9) }, (_, i) => ({
    id: `i${int(20)}${i}`, call_id: 'c', session_id: pick(SESSIONS), activity_id: pick(GAMES), activity_title: 'T', round: int(3), round_title: '',
    kind: pick(['speech', 'english'] as const), heard: '我', status: pick(STATUSES), natural: pick([true, false, null]), better_hanzi: null, better_pinyin: null,
    better_english: null, hint: null, created_at: pick(TIMES), resolved: r() < 0.3,
  }));
  const marks: Record<string, boolean> = {};
  for (const it of feedback) if (r() < 0.3) marks[it.id] = r() < 0.5;
  const counts = goOverCounts(feedback);
  const games = menuGames();
  return {
    plays,
    feedback,
    marks,
    to_go_over: feedback.map(isToGoOver),
    go_over: goOverItems(feedback).map((i) => i.id),
    counts,
    categories: Object.fromEntries(GAME_CATEGORIES.map((c) => [c.id, categoryGoOver(games, counts, c.id)])),
    history: Object.fromEntries(GAMES.map((g) => [g, gameHistoryOf({ plays, feedback }, g).map((e) => ({ session: e.play.session_id, items: e.items.map((i) => i.id) }))])),
    played: playedGames({ plays, feedback }),
    where: plays.map(playWhere),
    stars: plays.map(playStars),
    resolved: withResolved(feedback, marks).map((i) => i.resolved),
  };
});

writeFileSync(join(OUT, 'game-history.json'), JSON.stringify({ cases }));
