/**
 * 🀄 What a table asks of a winning hand besides four sets and a pair (docs/MAHJONG.md "Why no 胡 button"): the
 * checklist beside the hand, and — when a hand is complete but may not win — the sentence that says why. Worked out
 * on the player's own device from their own tiles and the table's rules, so nothing about it reaches anyone else.
 * Lab port: core/…/mahjong/MahjongNeeds.kt (parity-tested).
 */
import { decompositions } from './hand';
import { presetName, type MahjongRules } from './rules';
import { countKinds, isFlower, kindIndex, type Tile } from './tiles';
import type { Meld } from './types';
import type { MahjongView } from './view';

export interface WinNeed {
  id: 'open' | 'terminal' | 'suits' | 'pung' | 'ready' | 'void' | 'fan';
  ok: boolean;
  zh: string;
  pinyin: string;
  en: string;
  /** What is missing or in the way ('' = nothing to add). */
  detail: string;
}

export interface NeedsHand {
  rules: MahjongRules;
  /** The tiles in hand (with the drawn / claimed one, when asking about a full hand). */
  hand: readonly Tile[];
  melds: readonly Meld[];
  ready: boolean;
  void_suit: string | null;
}

const SUIT_ZH = ['万', '筒', '条'];

function shapes(h: NeedsHand) {
  return decompositions(countKinds(h.hand.filter((t) => !isFlower(t))), { sevenPairs: h.rules.seven_pairs, orphans: h.rules.thirteen_orphans, melded: h.melds.length });
}

/** Each thing the rules ask of the hand, and whether it has it so far. Empty at a table where any full hand wins. */
export function winNeeds(h: NeedsHand): WinNeed[] {
  const r = h.rules;
  const out: WinNeed[] = [];
  const add = (id: WinNeed['id'], ok: boolean, zh: string, pinyin: string, en: string, detail = '') => out.push({ id, ok, zh, pinyin, en, detail: ok ? '' : detail });
  const inHand = countKinds(h.hand.filter((t) => !isFlower(t)));
  const all = inHand.slice();
  for (const m of h.melds) for (const t of m.tiles) if (kindIndex(t) >= 0) all[kindIndex(t)]++;
  const full = shapes(h);
  // Seven pairs and thirteen orphans need no claimed set and no pung.
  const special = full.length > 0 && full.every((d) => d.shape !== 'standard');
  if (r.declare_ready) add('ready', h.ready, '报听', 'bào tīng', 'say 听 first');
  if (r.open_required && !special) add('open', h.melds.some((m) => !(m.type === 'kong' && m.concealed)), '开门', 'kāi mén', 'a claimed set');
  if (r.need_terminal) add('terminal', all.some((n, k) => n > 0 && (k >= 27 || k % 9 === 0 || k % 9 === 8)), '幺九', 'yāo jiǔ', 'a 1, a 9 or an honour');
  const want = Math.min(r.min_suits, r.suits);
  if (want > 1) {
    const missing = [0, 1, 2].filter((s) => !all.slice(s * 9, s * 9 + 9).some((n) => n > 0));
    add('suits', 3 - missing.length >= want, want === 3 ? '三色全' : '两色', want === 3 ? 'sān sè quán' : 'liǎng sè', want === 3 ? 'all three suits' : 'two suits', `no ${missing.map((s) => SUIT_ZH[s]).join(want === 3 ? ', no ' : ' or ')}`);
  }
  if (r.need_pung && !special) {
    const pair = (k: number) => r.dragon_pair_counts && k >= 31;
    const has = h.melds.some((m) => m.type !== 'chow')
      || (full.length > 0
        ? full.some((d) => d.shape === 'standard' && (pair(d.pair) || d.sets.some((s) => s.type === 'pung')))
        : inHand.some((n, k) => n >= 3 || (n === 2 && pair(k))));
    add('pung', has, '刻子', 'kèzi', 'three of a kind');
  }
  if (r.missing_suit && h.void_suit) {
    const s = ['m', 'p', 's'].indexOf(h.void_suit);
    add('void', s < 0 || !all.slice(s * 9, s * 9 + 9).some((n) => n > 0), '缺一门', 'quē yì mén', 'none of the suit you dropped', s < 0 ? '' : `you hold ${SUIT_ZH[s]}`);
  }
  return out;
}

/** Why this full hand may not win (only asked once the game has said it may not). Null = it isn't a full hand. */
export function whyNoWin(h: NeedsHand): WinNeed[] | null {
  if (shapes(h).length === 0) return null;
  const missing = winNeeds(h).filter((n) => !n.ok);
  if (missing.length > 0) return missing;
  const points = h.rules.scoring === 'guobiao';
  return h.rules.min_fan > 0
    ? [{ id: 'fan', ok: false, zh: points ? '分不够' : '番不够', pinyin: points ? 'fēn bú gòu' : 'fān bú gòu', en: `at least ${h.rules.min_fan} ${points ? '分' : '番'}`, detail: 'this hand is worth less' }]
    : null;
}

/** "A full hand, but 东北老规矩 also needs 三色全 sān sè quán: all three suits (no 筒)." */
export function whyNoWinText(rules: MahjongRules, missing: readonly WinNeed[]): string {
  return `A full hand, but ${presetName(rules).zh} also needs ${missing.map((n) => `${n.zh} ${n.pinyin}: ${n.en}${n.detail ? ` (${n.detail})` : ''}`).join('; ')}.`;
}

/** For one of my seats: the checklist, and the reason when the tile just drawn / thrown makes a full hand that can't win. */
export function seatNeeds(v: MahjongView, seat: number): { needs: WinNeed[]; blocked: string | null } {
  const s = v.seat[seat];
  if (!s?.mine || !s.hand || s.won || v.phase === 'over' || v.phase === 'void') return { needs: [], blocked: null };
  const h: NeedsHand = { rules: v.rules, hand: s.hand, melds: s.melds, ready: s.ready, void_suit: s.void_suit };
  const needs = winNeeds(h).filter((n) => n.id !== 'ready' && n.id !== 'void');
  let why: WinNeed[] | null = null;
  if (v.phase === 'play' && v.turn_options?.seat === seat && s.drawn !== null && !v.turn_options.win) why = whyNoWin(h);
  else if (v.phase === 'claim' && v.claim && v.claim.from !== seat && !v.claim.mine.find((m) => m.seat === seat)?.option.win) why = whyNoWin({ ...h, hand: [...s.hand, v.claim.tile] });
  return { needs, blocked: why && whyNoWinText(v.rules, why) };
}
