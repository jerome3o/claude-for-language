/**
 * 🎲 The in-call games menu & stars (shared/call-activities/games.ts): categories, where each game sits,
 * search, the generic stars, a session's best play, "New best!", the menu's totals.
 * Writes call-games.json; checked by core/…/calls/CallGamesParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  ACTIVITY_CATALOGUE,
  GAME_CATEGORIES,
  GAME_GROUPS,
  categoryStars,
  englishStarsLost,
  gameCategoryOf,
  gamesIn,
  isNewBest,
  menuGames,
  playScore,
  recentGames,
  roundStars,
  searchGames,
  sessionBest,
  starText,
  starsFor,
  type ActivityRoundResult,
  type ActivitySpec,
  type GameBest,
  type GameEnglishFlag,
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
const r = rng(20261210);
const int = (n: number) => Math.floor(r() * n);

// The Lab menu has no 🧭 city walks (web only).
const games = menuGames().filter((g) => g.kind !== 'directions');

const KINDS = ['describe', 'quiz', 'dictation', 'build', 'info_gap', 'roleplay', 'arrange', 'booking', 'numbers', 'errand', 'haggle', 'bill', 'scenario'];
function randomResults(): ActivityRoundResult[] {
  const n = int(6);
  const out: ActivityRoundResult[] = [];
  for (let i = 0; i < n; i++) {
    const x = r();
    if (x < 0.15) out.push({ round: i, correct: null, skipped: true });
    else if (x < 0.25) out.push({ round: i, correct: null });
    else if (x < 0.55) out.push({ round: i, correct: r() < 0.6 });
    else {
      const total = int(7);
      out.push({ round: i, correct: r() < 0.5, items_right: int(total + 2), items_total: total });
    }
  }
  return out;
}

/** 🇬🇧 Chinese only: some sessions carry English flags (some dismissed). */
function randomEnglish(): GameEnglishFlag[] {
  if (r() < 0.4) return [];
  return Array.from({ length: 1 + int(4) }, (_, i) => ({
    id: `en${i}`,
    round: int(6),
    by: 's',
    text: 'how much',
    words: 2,
    at: i,
    ...(r() < 0.3 ? { dismissed_by: r() < 0.8 ? 't' : '' } : {}),
  }));
}

const sessions = Array.from({ length: 400 }, () => {
  const kind = KINDS[int(KINDS.length)];
  const results = randomResults();
  const round = int(6);
  const before = r() < 0.3 ? null : int(4);
  const spec = { kind } as ActivitySpec;
  const english = randomEnglish();
  return {
    kind,
    results,
    round,
    before,
    english,
    best: sessionBest({ spec, results, english }),
    play: playScore({ spec, results, english }, round),
    new_best: isNewBest(before, { spec, results, english }, round),
    lost: englishStarsLost({ spec, results, english }),
    round_stars: results.map((x) => roundStars(kind, x)),
  };
});

const bestsCases = Array.from({ length: 30 }, () => {
  const bests: Record<string, GameBest> = {};
  for (const g of games) {
    if (r() < 0.3) bests[g.id] = { activity_id: g.id, best_stars: int(5) - 1, best_pct: int(101), plays: int(4), last_played_at: int(1000) };
  }
  return {
    bests: Object.values(bests),
    categories: GAME_CATEGORIES.map((c) => ({ id: c.id, ...categoryStars(games, c.id, bests) })),
    recent: recentGames(games, bests).map((g) => g.id),
    recent3: recentGames(games, bests, 3).map((g) => g.id),
  };
});

const out = {
  categories: GAME_CATEGORIES,
  groups: GAME_GROUPS,
  games: games.map((g) => ({ id: g.id, kind: g.kind, emoji: g.emoji, title: g.title, title_zh: g.title_zh, level: g.level, summary: g.summary, category: g.category, travel_step: g.travel_step })),
  catalogue_ids: ACTIVITY_CATALOGUE.map((s) => s.id),
  category_of: [
    { id: 'sc-a', kind: 'scenario', category: 'health' },
    { id: 'sc-b', kind: 'scenario', category: 'travel', travel_step: 3 },
    { id: 'sc-c', kind: 'scenario', category: 'health', travel_step: 3 },
    { id: 'sc-d', kind: 'scenario', category: 'nonsense' },
    { id: 'directions:clocktower', kind: 'directions' },
    { id: 'whatever', kind: 'arrange' },
    { id: 'whatever', kind: 'quiz' },
    { id: 'errand-hotel', kind: 'errand' },
  ].map((c) => ({ ...c, out: gameCategoryOf(c) })),
  in_category: GAME_CATEGORIES.map((c) => ({ id: c.id, games: gamesIn(games, c.id).map((g) => g.id) })),
  search: ['滴滴', 'HAGGL', '  ', 'book', '猜', 'numbers', 'zzz', ' Bill '].map((q) => ({ q, out: searchGames(games, q).map((g) => g.id) })),
  stars_for: Array.from({ length: 13 }, (_, total) => Array.from({ length: 14 }, (_, right) => starsFor(right, total))),
  star_text: [-1, 0, 1, 2, 3, 4].map((n) => starText(n)),
  sessions,
  bests_cases: bestsCases,
};

writeFileSync(join(OUT, 'call-games.json'), JSON.stringify(out));
