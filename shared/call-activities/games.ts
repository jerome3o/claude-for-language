/**
 * 🎲 The games menu and its rewards (docs/VIDEO_CALLS.md "In-call activities → The games menu & stars").
 *
 * - CATEGORIES: the picker's top level is a grid of sub-menus — 生活 (nine everyday-life categories),
 *   旅游 (a trip to China, ordered by `travel_step`) and 练习 (word & number drills). A spec names its own
 *   `category` (the scenario games do); the older specs get theirs from `GAME_CATEGORY_BY_ID` / their kind.
 * - STARS: one generic rule for every scored kind — `starsFor(right, total)` over a round's `items_right` /
 *   `items_total` (a round without them counts ✓ as 1/1, ✗ as 0/1). Haggling's own ★ score is its stars.
 *   Where a round is a single question (describe, quiz, dictation, build, directions) the PLAY is the whole
 *   session; everywhere else a round is a whole play (one call, one task, one deal…).
 * - BESTS: the student's best per game (stars, %, times played, last played) — the CallRoom keeps them
 *   (`call_game_bests`, worker/src/services/calls/game-bests.ts) and the picker shows them.
 *
 * Pure and parity-tested: the Lab app's `CallGames.kt` is a port (android-lab/parity/fixtures/call-activities.ts).
 */

import { ACTIVITY_CATALOGUE, ACTIVITY_KIND_INFO } from './catalogue';
import { DIRECTIONS_GAMES, DIRECTIONS_LEVEL_LABEL, directionsActivityId } from './directions';
import type { ActivityKind, ActivityRoundResult, ActivitySession, ActivitySpec, GameCategory } from './types';

/** The three top-level groups of the menu. */
export type GameGroup = 'life' | 'travel' | 'drills';

export interface GameCategoryInfo {
  id: GameCategory;
  emoji: string;
  /** English name. */
  name: string;
  /** Chinese name. */
  zh: string;
  group: GameGroup;
}

/** Every category, in menu order. */
export const GAME_CATEGORIES: GameCategoryInfo[] = [
  { id: 'social', emoji: '👋', name: 'Meeting people', zh: '基本交际', group: 'life' },
  { id: 'food', emoji: '🍜', name: 'Eating & drinking', zh: '吃饭', group: 'life' },
  { id: 'shopping', emoji: '🛍️', name: 'Shopping & paying', zh: '购物', group: 'life' },
  { id: 'transport', emoji: '🚇', name: 'Getting around', zh: '交通', group: 'life' },
  { id: 'home', emoji: '🏠', name: 'Home & housing', zh: '住', group: 'life' },
  { id: 'health', emoji: '🩺', name: 'Health', zh: '健康', group: 'life' },
  { id: 'services', emoji: '🏦', name: 'Errands & services', zh: '办事', group: 'life' },
  { id: 'school_work', emoji: '🎓', name: 'School & work', zh: '学校和工作', group: 'life' },
  { id: 'seasons', emoji: '🏮', name: 'Weather & festivals', zh: '天气和节日', group: 'life' },
  { id: 'travel', emoji: '✈️', name: 'A trip to China', zh: '旅游', group: 'travel' },
  { id: 'drills', emoji: '🔤', name: 'Word & number games', zh: '练习', group: 'drills' },
];

export const GAME_GROUPS: { id: GameGroup; name: string; zh: string }[] = [
  { id: 'life', name: 'Everyday life', zh: '生活' },
  { id: 'travel', name: 'Travel', zh: '旅游' },
  { id: 'drills', name: 'Drills', zh: '练习' },
];

export const gameCategoryInfo = (id: GameCategory): GameCategoryInfo => GAME_CATEGORIES.find((c) => c.id === id) ?? GAME_CATEGORIES[GAME_CATEGORIES.length - 1];

/** The older specs' categories (before specs named their own). */
export const GAME_CATEGORY_BY_ID: Record<string, { category: GameCategory; travel_step?: number }> = {
  'info-gap-weekend-1': { category: 'social' },
  'roleplay-restaurant-1': { category: 'food' },
  'roleplay-directions-1': { category: 'transport' },
  'booking-restaurant': { category: 'food' },
  'booking-hotel': { category: 'travel', travel_step: 6 },
  'errand-didi': { category: 'transport' },
  'errand-hotel': { category: 'travel', travel_step: 6 },
  'haggle-night-market': { category: 'shopping' },
  'haggle-antiques': { category: 'travel', travel_step: 11 },
  'bill-dinner': { category: 'food' },
};

/** A kind's category when neither the spec nor `GAME_CATEGORY_BY_ID` names one. */
const KIND_CATEGORY: Partial<Record<string, GameCategory>> = {
  arrange: 'home',
  directions: 'transport',
  booking: 'food',
  errand: 'transport',
  haggle: 'shopping',
  bill: 'food',
  roleplay: 'social',
  info_gap: 'social',
};

/** Where a game sits in the menu. */
export function gameCategoryOf(spec: { id: string; kind: string; category?: GameCategory; travel_step?: number }): { category: GameCategory; travel_step: number | null } {
  if (spec.category && GAME_CATEGORIES.some((c) => c.id === spec.category)) {
    return { category: spec.category, travel_step: spec.category === 'travel' ? (spec.travel_step ?? null) : null };
  }
  const known = GAME_CATEGORY_BY_ID[spec.id];
  if (known) return { category: known.category, travel_step: known.travel_step ?? null };
  if (spec.id.startsWith('directions:')) return { category: 'transport', travel_step: null };
  return { category: KIND_CATEGORY[spec.kind] ?? 'drills', travel_step: null };
}

/** One game in the menu. */
export interface MenuGame {
  id: string;
  kind: ActivityKind;
  emoji: string;
  title: string;
  title_zh: string | null;
  /** A short level label ("Beginner", "Easy"…). */
  level: string;
  summary: string;
  category: GameCategory;
  travel_step: number | null;
  /** 3D city walk: the walker needs a computer. */
  web_only?: boolean;
}

const LEVEL_LABEL: Record<string, string> = { beginner: 'Beginner', elementary: 'Elementary', intermediate: 'Intermediate', advanced: 'Advanced' };

function emojiOf(spec: ActivitySpec): string {
  const own = (spec as { emoji?: unknown }).emoji;
  if (typeof own === 'string' && own) return own;
  if (spec.kind === 'errand') return spec.venue === 'didi' ? '🚕' : '🏨';
  if (spec.kind === 'arrange') return ACTIVITY_KIND_INFO.arrange.icon;
  return ACTIVITY_KIND_INFO[spec.kind]?.icon ?? '🎲';
}

/** Every game in the menu: the catalogue (catalogue order) then the 🧭 city walks. Travel games by their step. */
export function menuGames(catalogue: readonly ActivitySpec[] = ACTIVITY_CATALOGUE): MenuGame[] {
  const out: MenuGame[] = catalogue.map((spec) => {
    const c = gameCategoryOf(spec);
    return {
      id: spec.id,
      kind: spec.kind,
      emoji: emojiOf(spec),
      title: spec.title,
      title_zh: spec.title_zh ?? null,
      level: LEVEL_LABEL[spec.level] ?? spec.level,
      summary: spec.summary,
      category: c.category,
      travel_step: c.travel_step,
    };
  });
  for (const g of DIRECTIONS_GAMES) {
    out.push({
      id: directionsActivityId(g.city),
      kind: 'directions',
      emoji: ACTIVITY_KIND_INFO.directions.icon,
      title: g.title,
      title_zh: g.title_zh,
      level: DIRECTIONS_LEVEL_LABEL[g.level],
      summary: g.summary,
      category: 'transport',
      travel_step: null,
      web_only: true,
    });
  }
  return out;
}

/** The games of one category, in menu order (travel: by step, then as listed). */
export function gamesIn(games: readonly MenuGame[], category: GameCategory): MenuGame[] {
  const list = games.map((g, i) => ({ g, i })).filter(({ g }) => g.category === category);
  if (category === 'travel') list.sort((x, y) => (x.g.travel_step ?? 99) - (y.g.travel_step ?? 99) || x.i - y.i);
  return list.map(({ g }) => g);
}

/** Games whose English or Chinese title has the query (any case, spaces ignored at the ends), or whose id it is. */
export function searchGames(games: readonly MenuGame[], query: string): MenuGame[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return games.filter((g) => g.title.toLowerCase().includes(q) || (g.title_zh ?? '').includes(q) || g.id === q);
}

// ------------------------------------------------------------------ stars

/** Stars for a score: ★★★ all right, ★★ ≥ 70%, ★ ≥ 40%, else none. */
export function starsFor(right: number, total: number): number {
  if (!(total > 0)) return 0;
  if (right >= total) return 3;
  const share = right / total;
  if (share >= 0.7) return 2;
  if (share >= 0.4) return 1;
  return 0;
}

/** Kinds where a round is one question, so a PLAY (and its stars) is the whole session. */
export const SESSION_SCORED_KINDS: readonly string[] = ['describe', 'quiz', 'dictation', 'build', 'directions'];
/** Kinds with no score (a dialogue read together, the tutor's review). */
const UNSCORED_KINDS: readonly string[] = ['roleplay', 'review'];

/** A round's right / total (null = not scored: skipped, a dialogue line). */
export function roundScore(r: Pick<ActivityRoundResult, 'correct' | 'skipped' | 'items_right' | 'items_total'>): { right: number; total: number } | null {
  if (r.skipped) return null;
  if (typeof r.items_total === 'number' && r.items_total > 0) return { right: Math.max(0, Math.min(r.items_total, r.items_right ?? 0)), total: r.items_total };
  if (r.correct === true) return { right: 1, total: 1 };
  if (r.correct === false) return { right: 0, total: 1 };
  return null;
}

/** A round's stars (null = not scored). Haggling's round score is its own ★ count. */
export function roundStars(kind: string, r: Pick<ActivityRoundResult, 'correct' | 'skipped' | 'items_right' | 'items_total'>): number | null {
  const sc = roundScore(r);
  if (!sc) return null;
  if (kind === 'haggle') return Math.max(0, Math.min(3, sc.right));
  return starsFor(sc.right, sc.total);
}

export interface GameScore {
  stars: number;
  /** 0–100. */
  pct: number;
  right: number;
  total: number;
}

function scoreOfRight(kind: string, right: number, total: number): GameScore {
  const stars = kind === 'haggle' ? Math.max(0, Math.min(3, right)) : starsFor(right, total);
  return { stars, pct: total > 0 ? Math.round((100 * right) / total) : 0, right, total };
}

/** Does a play of this kind span the whole session (a round is one question)? */
export const playIsSession = (kind: string) => SESSION_SCORED_KINDS.includes(kind);

/**
 * The best play of a session: the whole session for the one-question kinds, else its best round
 * (most stars, then the highest share). Null = nothing scored yet (or a kind without a score).
 */
export function sessionBest(s: Pick<ActivitySession, 'spec' | 'results'>): GameScore | null {
  const kind = s.spec.kind;
  if (UNSCORED_KINDS.includes(kind)) return null;
  if (playIsSession(kind)) {
    let right = 0;
    let total = 0;
    for (const r of s.results) {
      const sc = roundScore(r);
      if (!sc) continue;
      right += sc.right;
      total += sc.total;
    }
    return total > 0 ? scoreOfRight(kind, right, total) : null;
  }
  let best: GameScore | null = null;
  for (const r of s.results) {
    const sc = roundScore(r);
    if (!sc) continue;
    const g = scoreOfRight(kind, sc.right, sc.total);
    if (!best || g.stars > best.stars || (g.stars === best.stars && g.pct > best.pct)) best = g;
  }
  return best;
}

/** The score of the play that just ended: round `round` (a round game) or the whole session (a one-question kind). */
export function playScore(s: Pick<ActivitySession, 'spec' | 'results'>, round: number): GameScore | null {
  const kind = s.spec.kind;
  if (UNSCORED_KINDS.includes(kind)) return null;
  if (playIsSession(kind)) return sessionBest(s);
  const r = s.results.find((x) => x.round === round);
  const sc = r ? roundScore(r) : null;
  return sc ? scoreOfRight(kind, sc.right, sc.total) : null;
}

/** The student's best at one game (the picker's ★ and "played ×N"). */
export interface GameBest {
  activity_id: string;
  best_stars: number;
  best_pct: number;
  plays: number;
  last_played_at: number;
}

/**
 * Is the play that just ended a new best? `before` = the stars he had at this game before this session
 * (null = never played). A round game also beats the earlier rounds of this session.
 */
export function isNewBest(before: number | null, s: Pick<ActivitySession, 'spec' | 'results'>, round: number): boolean {
  const now = playScore(s, round);
  if (!now || now.stars === 0) return false;
  let prev = before ?? 0;
  if (!playIsSession(s.spec.kind)) {
    for (const r of s.results) {
      if (r.round === round) continue;
      const st = roundStars(s.spec.kind, r);
      if (st !== null && r.round < round) prev = Math.max(prev, st);
    }
  }
  return now.stars > prev;
}

/** A category's totals for its tile: games, stars earned (best per game), stars possible. */
export function categoryStars(games: readonly MenuGame[], category: GameCategory, bests: Readonly<Record<string, GameBest>>): { count: number; stars: number; possible: number } {
  const list = games.filter((g) => g.category === category);
  let stars = 0;
  for (const g of list) stars += Math.max(0, Math.min(3, bests[g.id]?.best_stars ?? 0));
  return { count: list.length, stars, possible: list.length * 3 };
}

/** The games he played most recently (newest first, at most `max`) — the menu's "Recently played" row. */
export function recentGames(games: readonly MenuGame[], bests: Readonly<Record<string, GameBest>>, max = 6): MenuGame[] {
  return games
    .filter((g) => (bests[g.id]?.plays ?? 0) > 0)
    .sort((x, y) => (bests[y.id]?.last_played_at ?? 0) - (bests[x.id]?.last_played_at ?? 0))
    .slice(0, max);
}

/** "★★☆" */
export const starText = (n: number) => '★'.repeat(Math.max(0, Math.min(3, n))) + '☆'.repeat(3 - Math.max(0, Math.min(3, n)));
