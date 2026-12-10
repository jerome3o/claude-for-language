import { describe, it, expect } from 'vitest';
import {
  ACTIVITY_CATALOGUE,
  GAME_CATEGORIES,
  categoryStars,
  findActivity,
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
} from './index';

const sess = (id: string, results: ActivityRoundResult[]) => ({ spec: findActivity(id) as ActivitySpec, results });

describe('games menu', () => {
  it('gives every catalogue game a known category', () => {
    const ids = new Set(GAME_CATEGORIES.map((c) => c.id));
    for (const g of menuGames()) expect(ids.has(g.category), g.id).toBe(true);
    expect(menuGames().length).toBe(ACTIVITY_CATALOGUE.length + menuGames().filter((g) => g.kind === 'directions').length);
  });

  it('puts the older games where Jerome asked', () => {
    const cat = (id: string) => gameCategoryOf(findActivity(id)!);
    expect(cat('errand-didi')).toEqual({ category: 'transport', travel_step: null });
    expect(cat('errand-hotel')).toEqual({ category: 'travel', travel_step: 6 });
    expect(cat('haggle-night-market').category).toBe('shopping');
    expect(cat('bill-dinner').category).toBe('food');
    expect(cat('booking-restaurant').category).toBe('food');
    expect(cat('roleplay-restaurant-1').category).toBe('food');
    expect(cat('roleplay-directions-1').category).toBe('transport');
    expect(cat('info-gap-weekend-1').category).toBe('social');
    expect(cat('describe-food-1').category).toBe('drills');
    expect(cat('numbers').category).toBe('drills');
    expect(gameCategoryOf({ id: 'directions:old-town', kind: 'directions' }).category).toBe('transport');
    // A spec's own category wins; travel_step only counts for travel.
    expect(gameCategoryOf({ id: 'sc-x', kind: 'scenario', category: 'health' })).toEqual({ category: 'health', travel_step: null });
    expect(gameCategoryOf({ id: 'sc-y', kind: 'scenario', category: 'travel', travel_step: 3 })).toEqual({ category: 'travel', travel_step: 3 });
  });

  it('orders travel by step and searches English and Chinese titles', () => {
    const games = menuGames();
    const travel = gamesIn(games, 'travel');
    const steps = travel.map((g) => g.travel_step ?? 99);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(searchGames(games, '滴滴').map((g) => g.id)).toContain('errand-didi');
    expect(searchGames(games, 'HAGGL').length).toBeGreaterThan(0);
    expect(searchGames(games, '  ')).toEqual([]);
  });

  it('adds up a category and lists recent games', () => {
    const games = menuGames();
    const bests: Record<string, GameBest> = {
      'bill-dinner': { activity_id: 'bill-dinner', best_stars: 2, best_pct: 80, plays: 3, last_played_at: 200 },
      'booking-restaurant': { activity_id: 'booking-restaurant', best_stars: 3, best_pct: 100, plays: 1, last_played_at: 300 },
    };
    const food = categoryStars(games, 'food', bests);
    expect(food.stars).toBe(5);
    expect(food.possible).toBe(food.count * 3);
    expect(recentGames(games, bests).map((g) => g.id)).toEqual(['booking-restaurant', 'bill-dinner']);
  });
});

describe('stars', () => {
  it('starsFor: 3 all right, 2 at 70%, 1 at 40%', () => {
    expect([starsFor(5, 5), starsFor(7, 10), starsFor(69, 100), starsFor(4, 10), starsFor(3, 10), starsFor(0, 0)]).toEqual([3, 2, 1, 1, 0, 0]);
    expect(starText(2)).toBe('★★☆');
  });

  it('scores a round game by its best round and haggling by its own stars', () => {
    const s = sess('booking-restaurant', [{ round: 0, correct: false, items_right: 3, items_total: 5 }, { round: 1, correct: true, items_right: 5, items_total: 5 }]);
    expect(sessionBest(s)).toEqual({ stars: 3, pct: 100, right: 5, total: 5 });
    expect(playScore(s, 0)?.stars).toBe(1);
    expect(roundStars('haggle', { correct: false, items_right: 2, items_total: 3 })).toBe(2);
    expect(roundStars('quiz', { correct: null, skipped: true })).toBeNull();
  });

  it('scores a one-question kind over the whole session', () => {
    const s = sess('quiz-tones-1', [{ round: 0, correct: true }, { round: 1, correct: true }, { round: 2, correct: false }, { round: 3, correct: null, skipped: true }]);
    expect(sessionBest(s)).toEqual({ stars: 1, pct: 67, right: 2, total: 3 });
    expect(sessionBest(sess('roleplay-restaurant-1', [{ round: 0, correct: null }]))).toBeNull();
  });

  it('isNewBest beats the stored best and earlier rounds of the session', () => {
    const s = sess('booking-restaurant', [{ round: 0, correct: true, items_right: 5, items_total: 5 }, { round: 1, correct: false, items_right: 4, items_total: 5 }]);
    expect(isNewBest(null, s, 0)).toBe(true);
    expect(isNewBest(2, s, 0)).toBe(true);
    expect(isNewBest(3, s, 0)).toBe(false);
    expect(isNewBest(null, s, 1)).toBe(false); // round 0 already had ★★★
    expect(isNewBest(null, sess('booking-restaurant', [{ round: 0, correct: false, items_right: 0, items_total: 5 }]), 0)).toBe(false);
  });
});
