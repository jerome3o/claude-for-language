/**
 * 🕘 A history per game (docs/VIDEO_CALLS.md "🕘 Game history"). Jerome: "Unresolved feedback doesn't need to be in
 * Review together. Maybe it can just be a history for each game."
 *
 * - Every time he plays a menu game — in a call or 🤝 in person — the server keeps a PLAY (`game_plays`, written with his
 *   best by `recordGameBest`): when, where, who with (first name), its ★ after the English penalty and the stars English
 *   cost. Under each play sit that session's 🎲 game-feedback items (gameFeedback.ts), each with a "✓ Got it" mark
 *   (`resolved`).
 * - An item is TO GO OVER when its feedback is written, it is worth a look (not a round said naturally) and he hasn't
 *   marked it "Got it". Their count shows on the game's row and its category tile; the menu's "Game feedback to go over"
 *   lists them all, newest first.
 *
 * Pure: shared by the worker, the web and (ported) the Lab app — `core/…/calls/GameHistory.kt`, parity-tested by
 * `android-lab/parity/fixtures/game-history.ts`.
 */
import type { GameCategory } from './types';
import type { GameBest, MenuGame } from './games';
import { starText } from './games';
import type { GameFeedbackItem } from './gameFeedback';

export type GamePlaySource = 'call' | 'in_person';

/** One time he played a game (GET /api/me/game-history → `plays`). */
export interface GamePlay {
  session_id: string;
  activity_id: string;
  kind: string;
  title: string;
  source: GamePlaySource;
  /** The call id / the in-person game id. */
  source_id: string;
  /** The other player's first name (null: unknown / a solo call). */
  partner_name: string | null;
  /** The session's best play after the English penalty (null: not scored, or from before plays were kept). */
  stars: number | null;
  pct: number | null;
  /** Stars the 🇨🇳 Chinese-only check cost in this session. */
  english_lost: number;
  /** Epoch ms. */
  played_at: number;
}

/** A game-feedback item as the history shows it: its session (= its play) and the "✓ Got it" mark. */
export interface GameHistoryItem extends GameFeedbackItem {
  session_id: string;
  resolved: boolean;
}

/** GET /api/me/game-history (and the tutor's read-only GET /api/relationships/:relId/game-history). */
export interface GameHistory {
  plays: GamePlay[];
  feedback: GameHistoryItem[];
  bests: GameBest[];
}

export const EMPTY_GAME_HISTORY: GameHistory = { plays: [], feedback: [], bests: [] };

/** Limits on what one history read returns. */
export const GAME_HISTORY_LIMITS = { plays: 300, feedback: 500 } as const;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Written, worth a look (English, or speech that wasn't natural) and not marked "Got it". */
export function isToGoOver(it: Pick<GameHistoryItem, 'status' | 'kind' | 'natural' | 'resolved'>): boolean {
  return it.status === 'done' && !it.resolved && !(it.kind === 'speech' && it.natural === true);
}

/** Worth a look at all (to go over or already gone over): written and not said naturally. */
export function isWorthALook(it: Pick<GameHistoryItem, 'status' | 'kind' | 'natural'>): boolean {
  return it.status === 'done' && !(it.kind === 'speech' && it.natural === true);
}

/** Items in the order a play lists them: by round, speech before English, then id. */
function byRound(a: GameHistoryItem, b: GameHistoryItem): number {
  return a.round - b.round || (a.kind === b.kind ? 0 : a.kind === 'speech' ? -1 : 1) || cmp(a.id, b.id);
}

/** Every item to go over, newest first (the menu's "Game feedback to go over"). */
export function goOverItems(items: readonly GameHistoryItem[]): GameHistoryItem[] {
  return items.filter(isToGoOver).sort((a, b) => cmp(b.created_at, a.created_at) || cmp(a.session_id, b.session_id) || byRound(a, b));
}

/** How many items to go over per game id (games with none are absent). */
export function goOverCounts(items: readonly GameHistoryItem[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const it of items) if (isToGoOver(it)) out[it.activity_id] = (out[it.activity_id] ?? 0) + 1;
  return out;
}

/** Items to go over in one category of the menu (the dot on its tile). */
export function categoryGoOver(games: readonly MenuGame[], counts: Readonly<Record<string, number>>, category: GameCategory): number {
  let n = 0;
  for (const g of games) if (g.category === category) n += counts[g.id] ?? 0;
  return n;
}

/** One play with its feedback items. */
export interface GameHistoryEntry {
  play: GamePlay;
  items: GameHistoryItem[];
}

/** A game's history: its plays newest first, each with its session's items (by round). */
export function gameHistoryOf(h: Pick<GameHistory, 'plays' | 'feedback'>, activityId: string): GameHistoryEntry[] {
  return h.plays
    .filter((p) => p.activity_id === activityId)
    .sort((a, b) => b.played_at - a.played_at || cmp(a.session_id, b.session_id))
    .map((play) => ({ play, items: h.feedback.filter((it) => it.session_id === play.session_id).sort(byRound) }));
}

/** A game he has played, for a list of games (the tutor's student page). */
export interface PlayedGame {
  activity_id: string;
  title: string;
  plays: number;
  last_played_at: number;
  to_go_over: number;
}

/** Every game with at least one play, last played first. */
export function playedGames(h: Pick<GameHistory, 'plays' | 'feedback'>): PlayedGame[] {
  const counts = goOverCounts(h.feedback);
  const by = new Map<string, PlayedGame>();
  for (const p of h.plays) {
    const g = by.get(p.activity_id);
    if (!g) by.set(p.activity_id, { activity_id: p.activity_id, title: p.title, plays: 1, last_played_at: p.played_at, to_go_over: counts[p.activity_id] ?? 0 });
    else {
      g.plays++;
      if (p.played_at > g.last_played_at) {
        g.last_played_at = p.played_at;
        if (p.title) g.title = p.title;
      }
    }
  }
  return [...by.values()].sort((a, b) => b.last_played_at - a.last_played_at || cmp(a.activity_id, b.activity_id));
}

/** "📞 Call with Li" / "🤝 In person with Ana" / "📞 Call". */
export function playWhere(p: Pick<GamePlay, 'source' | 'partner_name'>): string {
  const partner = (p.partner_name ?? '').trim();
  return `${p.source === 'in_person' ? '🤝 In person' : '📞 Call'}${partner ? ` with ${partner}` : ''}`;
}

/** "★★☆" / "★★☆ · −1 ⭐ for English" / "—" (not scored). */
export function playStars(p: Pick<GamePlay, 'stars' | 'english_lost'>): string {
  if (p.stars === null || p.stars === undefined) return '—';
  return `${starText(p.stars)}${p.english_lost > 0 ? ` · −${p.english_lost} ⭐ for English` : ''}`;
}

/** The items with this device's not-yet-uploaded "Got it" marks on top. */
export function withResolved<T extends Pick<GameHistoryItem, 'id' | 'resolved'>>(items: readonly T[], marks: Readonly<Record<string, boolean>>): T[] {
  return items.map((it) => (it.id in marks && marks[it.id] !== it.resolved ? { ...it, resolved: marks[it.id] } : it));
}
