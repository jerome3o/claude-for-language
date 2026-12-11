import { describe, expect, it } from 'vitest';
import { menuGames } from './games';
import {
  categoryGoOver,
  gameHistoryOf,
  goOverCounts,
  goOverItems,
  isToGoOver,
  playStars,
  playWhere,
  playedGames,
  withResolved,
  type GameHistoryItem,
  type GamePlay,
} from './gameHistory';

const item = (o: Partial<GameHistoryItem>): GameHistoryItem => ({
  id: 'i', call_id: 'c1', activity_id: 'bill-dinner', activity_title: 'Fighting to pay', round: 0, round_title: '', kind: 'speech',
  heard: '我请客', status: 'done', natural: false, better_hanzi: '这次我请客。', better_pinyin: null, better_english: null, hint: null,
  created_at: '2026-12-10 10:00:00', session_id: 's1', resolved: false, ...o,
});
const play = (o: Partial<GamePlay>): GamePlay => ({
  session_id: 's1', activity_id: 'bill-dinner', kind: 'bill', title: 'Fighting to pay', source: 'call', source_id: 'c1', partner_name: 'Li',
  stars: 2, pct: 70, english_lost: 0, played_at: 1000, ...o,
});

describe('🕘 game history', () => {
  it('to go over: written, not said naturally, not marked Got it', () => {
    expect(isToGoOver(item({}))).toBe(true);
    expect(isToGoOver(item({ resolved: true }))).toBe(false);
    expect(isToGoOver(item({ natural: true }))).toBe(false);
    expect(isToGoOver(item({ kind: 'english', natural: null }))).toBe(true);
    expect(isToGoOver(item({ status: 'pending' }))).toBe(false);
    expect(isToGoOver(item({ status: 'clean', natural: null }))).toBe(false);
    expect(isToGoOver(item({ status: 'failed' }))).toBe(false);
  });

  it('lists them newest first, counts them per game and per category', () => {
    const items = [
      item({ id: 'a', created_at: '2026-12-09 10:00:00', session_id: 's0' }),
      item({ id: 'b', created_at: '2026-12-10 10:00:00', round: 1 }),
      item({ id: 'c', created_at: '2026-12-10 10:00:00', round: 0, kind: 'english' }),
      item({ id: 'd', created_at: '2026-12-10 10:00:00', round: 0 }),
      item({ id: 'e', natural: true }),
      item({ id: 'f', activity_id: 'haggle-night-market', resolved: true }),
      item({ id: 'g', activity_id: 'haggle-night-market' }),
    ];
    expect(goOverItems(items).map((i) => i.id)).toEqual(['d', 'g', 'c', 'b', 'a']);
    expect(goOverCounts(items)).toEqual({ 'bill-dinner': 4, 'haggle-night-market': 1 });
    const games = menuGames();
    expect(categoryGoOver(games, goOverCounts(items), 'food')).toBe(4);
    expect(categoryGoOver(games, goOverCounts(items), 'shopping')).toBe(1);
    expect(categoryGoOver(games, goOverCounts(items), 'health')).toBe(0);
  });

  it('a game’s history: its plays newest first, each with its session’s items by round', () => {
    const h = {
      plays: [play({ session_id: 's0', played_at: 500 }), play({}), play({ session_id: 'x', activity_id: 'other' })],
      feedback: [item({ id: 'b', round: 1 }), item({ id: 'a', round: 0, kind: 'english' }), item({ id: 'z', round: 0 }), item({ id: 'o', session_id: 's0' })],
    };
    const entries = gameHistoryOf(h, 'bill-dinner');
    expect(entries.map((e) => e.play.session_id)).toEqual(['s1', 's0']);
    expect(entries[0].items.map((i) => i.id)).toEqual(['z', 'a', 'b']);
    expect(entries[1].items.map((i) => i.id)).toEqual(['o']);
    expect(gameHistoryOf(h, 'nothing')).toEqual([]);
    expect(playedGames({ ...h, feedback: h.feedback })).toEqual([
      { activity_id: 'bill-dinner', title: 'Fighting to pay', plays: 2, last_played_at: 1000, to_go_over: 4 },
      { activity_id: 'other', title: 'Fighting to pay', plays: 1, last_played_at: 1000, to_go_over: 0 },
    ]);
  });

  it('the play’s lines', () => {
    expect(playWhere(play({}))).toBe('📞 Call with Li');
    expect(playWhere(play({ source: 'in_person', partner_name: ' ' }))).toBe('🤝 In person');
    expect(playWhere(play({ partner_name: null }))).toBe('📞 Call');
    expect(playStars(play({}))).toBe('★★☆');
    expect(playStars(play({ stars: 1, english_lost: 1 }))).toBe('★☆☆ · −1 ⭐ for English');
    expect(playStars(play({ stars: null }))).toBe('—');
  });

  it('this device’s marks on top', () => {
    const items = [item({ id: 'a' }), item({ id: 'b', resolved: true })];
    const out = withResolved(items, { a: true, b: true });
    expect(out.map((i) => i.resolved)).toEqual([true, true]);
    expect(out[1]).toBe(items[1]);
    expect(withResolved(items, { b: false })[1].resolved).toBe(false);
  });
});
