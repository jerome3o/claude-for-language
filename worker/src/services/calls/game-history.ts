/**
 * 🕘 A history per game (docs/VIDEO_CALLS.md "🕘 Game history"; shared/call-activities/gameHistory.ts).
 *
 * - `loadGameHistory`: one student's plays (`game_plays`, written by `recordGameBest`), his 🎲 game-feedback items
 *   (`call_game_feedback`, with their "✓ Got it" mark) and his bests — for the games menu (him) and his tutor's student
 *   page (read-only). A session that has feedback but no play row (played before plays were kept, or never scored) gets
 *   a play made from its items, so every item has a play to sit under.
 * - `resolveGameFeedback`: "✓ Got it" (or undo) on one of HIS items. Idempotent.
 *
 * Privacy: the student's own rows only; no `student_profiles`.
 */
import { GAME_HISTORY_LIMITS, type GameHistory, type GameHistoryItem, type GamePlay, type GamePlaySource } from '@shared/call-activities';
import { listGameBests } from './game-bests';

interface PlayRow {
  session_id: string;
  activity_id: string;
  kind: string;
  title: string;
  source: string;
  source_id: string;
  partner_name: string | null;
  stars: number | null;
  pct: number | null;
  english_lost: number;
  played_at: number;
}

interface ItemRow {
  id: string;
  call_id: string;
  session_id: string;
  activity_id: string;
  activity_title: string;
  round: number;
  round_title: string;
  kind: 'speech' | 'english';
  heard: string;
  status: GameHistoryItem['status'];
  natural: number | null;
  better_hanzi: string | null;
  better_pinyin: string | null;
  better_english: string | null;
  hint: string | null;
  created_at: string;
  resolved_at: number | null;
  source: string | null;
}

/** D1's `datetime('now')` text ("2026-12-11 10:00:00", UTC) → epoch ms (0 when unreadable). */
export function d1TimeMs(s: string): number {
  const t = Date.parse(`${s.replace(' ', 'T')}${/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? '' : 'Z'}`);
  return Number.isFinite(t) ? t : 0;
}

const toSource = (s: string | null | undefined): GamePlaySource => (s === 'in_person' ? 'in_person' : 'call');

export async function loadGameHistory(db: D1Database, userId: string): Promise<GameHistory> {
  const [plays, items, bests] = await Promise.all([
    db
      .prepare(
        `SELECT session_id, activity_id, kind, title, source, source_id, partner_name, stars, pct, english_lost, played_at
           FROM game_plays WHERE user_id = ? ORDER BY played_at DESC LIMIT ?`,
      )
      .bind(userId, GAME_HISTORY_LIMITS.plays)
      .all<PlayRow>(),
    db
      .prepare(
        `SELECT f.id, f.call_id, f.session_id, f.activity_id, f.activity_title, f.round, f.round_title, f.kind, f.heard, f.status, f.natural,
                f.better_hanzi, f.better_pinyin, f.better_english, f.hint, f.created_at, f.resolved_at, p.source
           FROM call_game_feedback f LEFT JOIN game_plays p ON p.user_id = f.user_id AND p.session_id = f.session_id
          WHERE f.user_id = ? ORDER BY f.created_at DESC LIMIT ?`,
      )
      .bind(userId, GAME_HISTORY_LIMITS.feedback)
      .all<ItemRow>(),
    listGameBests(db, userId),
  ]);
  const playList: GamePlay[] = (plays.results ?? []).map((r) => ({
    session_id: r.session_id,
    activity_id: r.activity_id,
    kind: r.kind,
    title: r.title,
    source: toSource(r.source),
    source_id: r.source_id,
    partner_name: r.partner_name,
    stars: r.stars,
    pct: r.pct,
    english_lost: r.english_lost ?? 0,
    played_at: r.played_at,
  }));
  const known = new Set(playList.map((p) => p.session_id));
  const made = new Map<string, GamePlay>();
  const feedback: GameHistoryItem[] = [];
  for (const r of items.results ?? []) {
    feedback.push({
      id: r.id,
      call_id: r.call_id,
      session_id: r.session_id,
      activity_id: r.activity_id,
      activity_title: r.activity_title,
      round: r.round,
      round_title: r.round_title,
      kind: r.kind,
      heard: r.heard,
      status: r.status,
      natural: r.natural === null ? null : r.natural === 1,
      better_hanzi: r.better_hanzi,
      better_pinyin: r.better_pinyin,
      better_english: r.better_english,
      hint: r.hint,
      created_at: r.created_at,
      resolved: r.resolved_at !== null,
    });
    if (known.has(r.session_id)) continue;
    // An item whose session has no play: a play made from its items (the earliest one's time).
    const at = d1TimeMs(r.created_at);
    const p = made.get(r.session_id);
    if (p) p.played_at = Math.min(p.played_at, at);
    else {
      made.set(r.session_id, {
        session_id: r.session_id,
        activity_id: r.activity_id,
        kind: '',
        title: r.activity_title,
        source: toSource(r.source),
        source_id: r.call_id,
        partner_name: null,
        stars: null,
        pct: null,
        english_lost: 0,
        played_at: at,
      });
    }
  }
  playList.push(...made.values());
  return { plays: playList, feedback, bests };
}

/** "✓ Got it" (resolved) or undo, on one of his own items. False when it isn't his / doesn't exist. */
export async function resolveGameFeedback(db: D1Database, userId: string, itemId: string, resolved: boolean, now = Date.now()): Promise<boolean> {
  const r = resolved
    ? await db.prepare('UPDATE call_game_feedback SET resolved_at = COALESCE(resolved_at, ?) WHERE id = ? AND user_id = ?').bind(now, itemId, userId).run()
    : await db.prepare('UPDATE call_game_feedback SET resolved_at = NULL WHERE id = ? AND user_id = ?').bind(itemId, userId).run();
  return (r.meta?.changes ?? 0) > 0;
}
