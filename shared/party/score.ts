/**
 * 🎉 Party games (docs/PARTY_GAMES.md) — times and points. Pure; the Lab port is core/…/party/Party.kt (`PartyScore`),
 * parity-tested (his phone shows "worth 135" ticking down).
 *
 * 🎮 Remote control: he gets 100 for doing it, up to 50 more for being quick, less for every hint; whoever set the
 * command gets 100 when he fails (40 when it was close). 🎬 Bad subtitles: the first right guess gets 100 + up to 50 for
 * speed (60 + 30 with 👶 pictures), and he gets about as much, less 25 for each 🚨 — so everyone wants it guessed.
 */

export type HintKind = 'slow' | 'hanzi' | 'pinyin' | 'english';
export const HINTS: readonly { kind: HintKind; emoji: string; label: string; cost: number }[] = [
  { kind: 'slow', emoji: '🐢', label: 'Slower', cost: 10 },
  { kind: 'hanzi', emoji: '汉', label: '汉字', cost: 25 },
  { kind: 'pinyin', emoji: 'ā', label: 'Pinyin', cost: 25 },
  { kind: 'english', emoji: '🆘', label: 'English', cost: 60 },
];

/** He has this long to do it. */
export const ACT_MS = 45_000;
/** The family has this long to build a command (then a random one is sent). */
export const BUILD_MS = 60_000;
/** The countdown before his phone speaks, and how long it waits for the voice clip after that. */
export const CUE_MS = 3_000;
export const CUE_WAIT_MS = 9_000;
/** After the first vote (or "Done!"), the others have this long — counted from when ✗ opens, if that is later (`voteDeadline`). */
export const VOTE_GRACE_MS = 8_000;
/** ✗ and 😂 open after this long, or as soon as he says he's done: nobody can fail him before he has moved. */
export const NOPE_AFTER_MS = 8_000;
/** When the votes are counted after one at `now`: an early ✓ never closes the round before the others could say ✗. `nopeAt` = when ✗ opens. */
export function voteDeadline(now: number, nopeAt: number): number {
  return Math.max(now, nopeAt) + VOTE_GRACE_MS;
}
/** One turn of describing. */
export const TALK_MS = 75_000;
/** The reveal moves on by itself after this long. */
export const REVEAL_MS = 14_000;
/** 👶 A wrong picture: that phone waits this long (no tapping them all). */
export const WRONG_PICK_MS = 4_000;

export type Verdict = 'yes' | 'close' | 'no';

function speedBonus(elapsed: number, limit: number, max: number): number {
  const left = Math.max(0, Math.min(1, 1 - elapsed / limit));
  return Math.round(max * left);
}

/** What doing it right is worth after `elapsed` ms with these hints (never under 20). */
export function remotePoints(elapsed: number, hints: readonly HintKind[]): number {
  let cost = 0;
  for (const h of HINTS) if (hints.includes(h.kind)) cost += h.cost;
  return Math.max(20, 100 + speedBonus(elapsed, ACT_MS, 50) - cost);
}

export function remoteScores(verdict: Verdict, elapsed: number, hints: readonly HintKind[]): { host: number; setter: number } {
  const full = remotePoints(elapsed, hints);
  if (verdict === 'yes') return { host: full, setter: 0 };
  if (verdict === 'close') return { host: Math.round(full / 2), setter: 40 };
  return { host: 0, setter: 100 };
}

/** The majority of the votes; a tie goes to him (a yes and a no → yes). null = nobody voted. */
export function voteVerdict(votes: readonly Verdict[]): Verdict | null {
  if (!votes.length) return null;
  const yes = votes.filter((v) => v === 'yes').length;
  const no = votes.filter((v) => v === 'no').length;
  if (yes * 2 >= votes.length) return 'yes';
  if (no * 2 > votes.length) return 'no';
  return 'close';
}

export function subsScores(elapsed: number, cheats: number, picked: boolean): { guesser: number; host: number } {
  return {
    guesser: picked ? 60 + speedBonus(elapsed, TALK_MS, 30) : 100 + speedBonus(elapsed, TALK_MS, 50),
    host: Math.max(10, 80 + speedBonus(elapsed, TALK_MS, 50) - 25 * cheats),
  };
}

/** Seconds left on a countdown (the room's clock), rounded up: 3, 2, 1, 0. */
export function secondsLeft(deadline: number | null, now: number): number {
  return deadline === null ? 0 : Math.max(0, Math.ceil((deadline - now) / 1000));
}

/** How many rounds a game has with this many phones: everyone gets a turn, and it stays short. */
export function roundsFor(game: 'remote' | 'subs', phones: number): number {
  if (game === 'subs') return 5;
  const n = Math.max(1, phones);
  return n === 1 ? 5 : n <= 3 ? 6 : n === 4 ? 8 : n;
}
