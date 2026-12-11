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
  englishStarsLost,
  startActivity,
  reduceActivity,
  activitySummary,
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
    expect(sessionBest(s)).toEqual({ stars: 3, pct: 100, right: 5, total: 5, english: 0, penalty: 0 });
    expect(playScore(s, 0)?.stars).toBe(1);
    expect(roundStars('haggle', { correct: false, items_right: 2, items_total: 3 })).toBe(2);
    expect(roundStars('quiz', { correct: null, skipped: true })).toBeNull();
  });

  it('scores a one-question kind over the whole session', () => {
    const s = sess('quiz-tones-1', [{ round: 0, correct: true }, { round: 1, correct: true }, { round: 2, correct: false }, { round: 3, correct: null, skipped: true }]);
    expect(sessionBest(s)).toEqual({ stars: 1, pct: 67, right: 2, total: 3, english: 0, penalty: 0 });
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

describe('🇬🇧 Chinese only: English costs a star', () => {
  const flag = (round: number, dismissed = false) => ({ id: `en${round}${dismissed ? 'd' : ''}`, round, by: 's', text: 'how do you say', words: 4, at: 0, ...(dismissed ? { dismissed_by: 't' } : {}) });

  it('a round game loses one star on the round English was used in (never below 0)', () => {
    const results: ActivityRoundResult[] = [{ round: 0, correct: true, items_right: 5, items_total: 5 }, { round: 1, correct: false, items_right: 0, items_total: 5 }];
    const s = { ...sess('booking-restaurant', results), english: [flag(0), flag(0), flag(1)] };
    expect(playScore(s, 0)).toEqual({ stars: 2, pct: 100, right: 5, total: 5, english: 2, penalty: 1 });
    expect(playScore(s, 1)).toEqual({ stars: 0, pct: 0, right: 0, total: 5, english: 1, penalty: 0 });
    expect(sessionBest(s)?.stars).toBe(2);
    expect(englishStarsLost(s)).toBe(1);
    // A dismissed flag doesn't count: the star comes back.
    const back = { ...s, english: [flag(0, true), flag(1)] };
    expect(playScore(back, 0)?.stars).toBe(3);
    expect(englishStarsLost(back)).toBe(0);
  });

  it('a one-question kind loses one star off the whole session', () => {
    const s = { ...sess('quiz-tones-1', [{ round: 0, correct: true }, { round: 1, correct: true }]), english: [flag(1)] };
    expect(sessionBest(s)).toMatchObject({ stars: 2, english: 1, penalty: 1 });
  });

  it('isNewBest compares the reduced stars', () => {
    const results: ActivityRoundResult[] = [{ round: 0, correct: true, items_right: 5, items_total: 5 }, { round: 1, correct: true, items_right: 5, items_total: 5 }];
    const s = { ...sess('booking-restaurant', results), english: [flag(0)] };
    expect(isNewBest(2, s, 0)).toBe(false); // ★★ after English = not better than ★★
    expect(isNewBest(2, s, 1)).toBe(true); // round 1 clean ★★★ beats round 0's ★★
  });

  it('the engine: only while playing, Chinese only on, either player; dismiss restores; restart clears', () => {
    const spec = findActivity('booking-restaurant') as ActivitySpec;
    const off = startActivity(spec, { sessionId: 'x', starter: 't', tutor: 't', present: ['t', 's'], names: { t: 'Tutor', s: 'Student' }, now: 1 });
    expect(off.chinese_only).toBeUndefined();
    expect(reduceActivity(off, { type: 'english', text: 'how much', words: 2 }, 's', 2)).toBeNull();
    const on = startActivity(spec, { sessionId: 'x', starter: 't', tutor: 't', present: ['t', 's'], names: { t: 'Tutor', s: 'Student' }, now: 1, chineseOnly: true });
    expect(on.chinese_only).toBe(true);
    expect(on.english).toEqual([]);
    expect(reduceActivity(on, { type: 'english', text: 'how much', words: 2 }, 'stranger', 2)).toBeNull();
    expect(reduceActivity(on, { type: 'english', text: '   ', words: 2 }, 's', 2)).toBeNull();
    expect(reduceActivity(on, { type: 'english', text: 'how much', words: 0 }, 's', 2)).toBeNull();
    const a = reduceActivity(on, { type: 'english', text: '  how much  ', words: 2 }, 's', 2)!;
    expect(a.english).toEqual([{ id: 'en1', round: 0, by: 's', text: 'how much', words: 2, at: 2 }]);
    const b = reduceActivity(a, { type: 'english', text: 'too expensive', words: 2 }, 't', 3)!;
    expect(b.english?.map((f) => f.id)).toEqual(['en1', 'en2']);
    // Either player dismisses, once.
    const c = reduceActivity(b, { type: 'english_dismiss', id: 'en1' }, 't', 4)!;
    expect(c.english?.[0].dismissed_by).toBe('t');
    expect(reduceActivity(c, { type: 'english_dismiss', id: 'en1' }, 's', 5)).toBeNull();
    expect(reduceActivity(c, { type: 'english_dismiss', id: 'nope' }, 's', 5)).toBeNull();
    // The summary keeps the kept ones.
    const sum = activitySummary(c);
    expect(sum.english).toEqual({ flags: 1, dismissed: 1, stars_lost: 0, lines: ['Round 1 · Tutor: “too expensive”'] });
    // Reset the round / restart: its flags go.
    const reset = reduceActivity(c, { type: 'reset_round' }, 't', 6)!;
    expect(reset.english).toEqual([]);
    const restart = reduceActivity(c, { type: 'restart' }, 't', 6)!;
    expect(restart.english).toEqual([]);
    expect(restart.chinese_only).toBe(true);
  });

  it('role-plays and Review together have no English check', () => {
    const spec = findActivity('roleplay-restaurant-1') as ActivitySpec;
    const s = startActivity(spec, { sessionId: 'x', starter: 't', tutor: 't', present: ['t', 's'], names: {}, now: 1, chineseOnly: true });
    expect(s.chinese_only).toBeUndefined();
    expect(reduceActivity(s, { type: 'english', text: 'how much', words: 2 }, 's', 2)).toBeNull();
  });
});
