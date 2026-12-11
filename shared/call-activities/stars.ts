/**
 * ★ The generic star rules and the 🇨🇳 Chinese-only English penalty (docs/VIDEO_CALLS.md "The games menu & stars",
 * "🇨🇳 Chinese only: the English check"). Imports only types, so the engine (summary) and games.ts (menu, bests)
 * both use it without an import cycle. Lab port: `CallGames.kt` (parity-tested).
 */
import type { ActivityRoundResult, GameEnglishFlag } from './types';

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
export const UNSCORED_KINDS: readonly string[] = ['roleplay', 'review'];

/** A round's right / total (null = not scored: skipped, a dialogue line). */
export function roundScore(r: Pick<ActivityRoundResult, 'correct' | 'skipped' | 'items_right' | 'items_total'>): { right: number; total: number } | null {
  if (r.skipped) return null;
  if (typeof r.items_total === 'number' && r.items_total > 0) return { right: Math.max(0, Math.min(r.items_total, r.items_right ?? 0)), total: r.items_total };
  if (r.correct === true) return { right: 1, total: 1 };
  if (r.correct === false) return { right: 0, total: 1 };
  return null;
}

/** Kinds whose round score IS its stars (`items_right` of 3): haggling (how close to the floor), twenty questions (how few questions), the shopkeeper (bought it all within budget, how much off). */
export const OWN_STAR_KINDS: readonly string[] = ['haggle', 'twenty', 'shop'];

/** A round's stars (null = not scored). Haggling's / twenty questions' round score is its own ★ count. */
export function roundStars(kind: string, r: Pick<ActivityRoundResult, 'correct' | 'skipped' | 'items_right' | 'items_total'>): number | null {
  const sc = roundScore(r);
  if (!sc) return null;
  if (OWN_STAR_KINDS.includes(kind)) return Math.max(0, Math.min(3, sc.right));
  return starsFor(sc.right, sc.total);
}


/** Does a play of this kind span the whole session (a round is one question)? */
export const playIsSession = (kind: string) => SESSION_SCORED_KINDS.includes(kind);

/** 🇬🇧 The English flags that still count (not dismissed) — of one round, or of the whole session. */
export function englishFlags(s: { english?: readonly GameEnglishFlag[] | null }, round?: number | null): GameEnglishFlag[] {
  return (s.english ?? []).filter((f) => !f.dismissed_by && (round === undefined || round === null || f.round === round));
}

/** A score's stars after English: one star less (never below 0) when any counted English was used. */
export const starsAfterEnglish = (stars: number, english: number) => (english > 0 ? Math.max(0, stars - 1) : stars);
