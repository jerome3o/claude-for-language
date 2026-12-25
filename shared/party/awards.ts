/** 🎉 Party games (docs/PARTY_GAMES.md) — the two or three silly awards at the end, from what really happened. */
import type { AwardView } from './protocol';
import type { PartyGameId } from './types';

export interface GuestStats {
  /** 🎮 commands set · how many of them he failed. */
  set: number;
  beat: number;
  yes: number;
  no: number;
  /** 🎬 */
  right: number;
  wrong: number;
  fastest_ms: number | null;
}

export const EMPTY_STATS: GuestStats = { set: 0, beat: 0, yes: 0, no: 0, right: 0, wrong: 0, fastest_ms: null };

export interface HostStats {
  replays: number;
  hints: number;
  did: number;
  failed: number;
  cheats: number;
  talk_ms: number;
}

export const EMPTY_HOST_STATS: HostStats = { replays: 0, hints: 0, did: 0, failed: 0, cheats: 0, talk_ms: 0 };

const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function hostAward(game: PartyGameId, h: HostStats): AwardView {
  const a = (id: string, emoji: string, title: string, why: string): AwardView => ({ id, emoji, title, who: 'host', why });
  if (game === 'subs') {
    if (h.cheats >= 2) return a('cheater', '🚨', 'Serial cheater', `Said a forbidden word ${times(h.cheats)}.`);
    const min = Math.max(1, Math.round(h.talk_ms / 60_000));
    return a('chatterbox', '🗣️', 'Chatterbox', `${s(min, 'whole minute')} of non-stop Chinese.`);
  }
  if (h.did > 0 && h.failed === 0 && h.hints === 0) return a('perfect', '🤖', 'Perfect robot', 'Every command right, not one hint.');
  if (h.replays >= 4 && h.replays >= 2 * (h.did + h.failed)) return a('pardon', '🔁', '“Sorry, one more time?”', `Listened again ${times(h.replays)}.`);
  if (h.failed > h.did) return a('confused', '🥴', 'Beautifully confused', `Got ${h.failed} of ${h.did + h.failed} gloriously wrong.`);
  return a('sport', '🧦', 'Good sport', `Did ${s(h.did, 'very silly thing')} on command.`);
}

/** One award for him, then up to two for different guests, the most deserved first. */
export function partyAwards(game: PartyGameId, hostName: string, host: HostStats, guests: readonly { id: string; stats: GuestStats }[]): AwardView[] {
  const candidates: (AwardView & { weight: number })[] = [];
  for (const { id, stats: g } of guests) {
    const add = (award: string, emoji: string, title: string, why: string, weight: number) => candidates.push({ id: award, emoji, title, who: id, why, weight });
    if (game === 'subs') {
      if (g.right >= 2) add('mind-reader', '🧠', 'Mind reader', `Guessed ${g.right} of them.`, 50 + g.right);
      if (g.fastest_ms !== null) add('lightning', '⚡', 'Lightning thumbs', `Got one in ${s(Math.max(1, Math.round(g.fastest_ms / 1000)), 'second')}.`, 45 - Math.min(20, g.fastest_ms / 4000));
      if (g.wrong >= 3) add('wild', '🤪', 'Wildest guesses', `${g.wrong} wrong ones. Magnificent.`, 40 + Math.min(9, g.wrong));
      if (g.right === 0) add('mystery', '🕵️', 'Still thinking', 'Nearly had it. Every time.', g.wrong > 0 ? 20 : 5);
      else add('good-ear', '👂', 'Speaks fluent nonsense', 'Understood the bad subtitles.', 15);
    } else {
      if (g.beat >= 1) add('evil', '😈', 'Evil genius', `${hostName} failed ${s(g.beat, 'of their commands', 'of their commands')}.`, 50 + g.beat);
      if (g.no >= 3 && g.no >= g.yes) add('judge', '🧑‍⚖️', 'Toughest judge', `Said “Nope” ${times(g.no)}.`, 40 + g.no);
      if (g.yes >= 3 && g.no === 0) add('softie', '😇', 'Total softie', 'Never once said “Nope”.', 35);
      if (g.set >= 1 && g.beat === 0) add('kind', '🎁', 'Too kind', `${hostName} managed everything they asked.`, 25);
      add('boss', '🎮', 'Born to boss', `Had ${hostName} running around.`, 10);
    }
  }
  candidates.sort((a, b) => b.weight - a.weight || (a.who < b.who ? -1 : 1));
  const out: AwardView[] = [];
  for (const c of candidates) {
    if (out.length === 2) break;
    if (out.some((x) => x.who === c.who || x.id === c.id)) continue;
    const { weight: _w, ...award } = c;
    out.push(award);
  }
  return [...out, hostAward(game, host)];
}
