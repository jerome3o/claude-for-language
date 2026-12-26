/**
 * 🀄 What one person may see (docs/MAHJONG.md "Hidden information"). `viewFor(game, mySeats)` is the ONLY
 * thing a client ever receives: its own concealed tiles, the drawn tile and its own claim options (never whether
 * anyone else has one); for
 * everyone else only public things — how many tiles they hold, melds (a hidden kong's tiles stay hidden),
 * discards, flowers, 听, the wall's COUNT. Never the wall, the seed, another hand, another seat's options,
 * or the 宝 (unless one of my seats has declared 听). At the end of a hand every hand is revealed.
 * `digestMahjong` is a canonical text of a whole game for the parity test.
 */
import { roundWindOf, seatWindOf, turnOptions, type TurnOptions } from './game';
import type { MahjongRules } from './rules';
import type { Suit, Tile } from './tiles';
import type { ClaimOption, ClaimResponse, HandResult, LastEvent, MahjongGame, MahjongPhase, Meld, WinRecord } from './types';

export interface MahjongSeatView {
  seat: number;
  /** Kind index of the seat wind (27 东 … 30 北). */
  wind: number;
  mine: boolean;
  hand_count: number;
  /** My concealed tiles (sorted), or everyone's at the end of a hand; null = hidden. */
  hand: Tile[] | null;
  /** The tile I just drew (mine only). */
  drawn: Tile | null;
  /** A hidden kong of someone else's comes with `tiles: []`. */
  melds: Meld[];
  discards: Tile[];
  taken: number[];
  flowers: Tile[];
  ready: boolean;
  /** 缺一门: mine always; others' once everyone has chosen. */
  void_suit: Suit | null;
  won: boolean;
  score: number;
}

export interface MahjongClaimView {
  tile: Tile;
  from: number;
  rob: boolean;
  deadline: number;
  /** The window stays open at least until then (a call's pause after every discard; 0 = none). */
  until: number;
  /**
   * My seats with a choice to make (or made). Nothing at all about anyone else's: whether another seat can claim,
   * or has answered, is never in a view (in a call the window looks the same either way).
   */
  mine: { seat: number; option: ClaimOption; response: ClaimResponse | null }[];
}

export interface MahjongView {
  id: string;
  v: number;
  rules: MahjongRules;
  seats: number;
  hand_no: number;
  dealer: number;
  streak: number;
  round_wind: number;
  wall_count: number;
  phase: MahjongPhase;
  turn: number;
  /** The seats this view is for. */
  me: number[];
  /** The 宝 — only when one of my seats has declared 听. */
  bao: Tile | null;
  /** A 宝 has been set aside. */
  bao_set: boolean;
  seat: MahjongSeatView[];
  claim: MahjongClaimView | null;
  /** My turn: what I may do (the turn seat must be one of mine). */
  turn_options: (TurnOptions & { seat: number }) | null;
  /** Which of my seats must act now. */
  to_act: number[];
  last: LastEvent | null;
  wins: WinRecord[];
  hand_deltas: number[];
  result: HandResult | null;
}

function hideMeld(m: Meld): Meld {
  return m.type === 'kong' && m.concealed ? { ...m, tiles: [] } : { ...m, tiles: m.tiles.slice() };
}

export function viewFor(g: MahjongGame, mySeats: readonly number[]): MahjongView {
  const me = [...new Set(mySeats.filter((s) => Number.isInteger(s) && s >= 0 && s < g.seats))].sort((a, b) => a - b);
  const mine = (s: number) => me.includes(s);
  const over = g.phase === 'over';
  const voidsPublic = g.phase !== 'void';
  const seeBao = me.some((s) => g.seat[s].ready);
  const seat: MahjongSeatView[] = g.seat.map((s, i) => ({
    seat: i,
    wind: seatWindOf(g, i),
    mine: mine(i),
    hand_count: s.hand.length,
    hand: mine(i) || over ? s.hand.slice() : null,
    drawn: mine(i) ? s.drawn : null,
    melds: s.melds.map((m) => (mine(i) || over ? { ...m, tiles: m.tiles.slice() } : hideMeld(m))),
    discards: s.discards.slice(),
    taken: s.taken.slice(),
    flowers: s.flowers.slice(),
    ready: s.ready,
    void_suit: mine(i) || voidsPublic ? s.void_suit : null,
    won: s.won,
    score: s.score,
  }));
  let claim: MahjongClaimView | null = null;
  if (g.phase === 'claim' && g.claim) {
    const c = g.claim;
    claim = {
      tile: c.tile,
      from: c.from,
      rob: c.rob,
      deadline: c.deadline,
      until: c.until,
      mine: me.filter((s) => c.options[s]).map((s) => ({ seat: s, option: c.options[s] as ClaimOption, response: c.responses[s] })),
    };
  }
  const to = turnOptions(g, g.turn);
  const toAct: number[] = [];
  if (g.phase === 'play' && mine(g.turn)) toAct.push(g.turn);
  if (g.phase === 'claim' && claim) for (const m of claim.mine) if (!m.response) toAct.push(m.seat);
  if (g.phase === 'void') for (const s of me) if (g.seat[s].void_suit === null) toAct.push(s);
  return {
    id: g.id,
    v: g.v,
    rules: { ...g.rules },
    seats: g.seats,
    hand_no: g.hand_no,
    dealer: g.dealer,
    streak: g.streak,
    round_wind: roundWindOf(g),
    wall_count: g.wall.length,
    phase: g.phase,
    turn: g.turn,
    me,
    bao: seeBao ? g.bao : null,
    bao_set: g.bao !== null,
    seat,
    claim,
    turn_options: to && mine(g.turn) ? { ...to, seat: g.turn } : null,
    to_act: toAct,
    last: g.last ? { ...g.last } : null,
    wins: g.wins.map((w) => ({ ...w, deltas: w.deltas.slice() })),
    hand_deltas: g.hand_deltas.slice(),
    result: over && g.result ? { ...g.result, hands: g.result.hands.map((h) => h.slice()) } : null,
  };
}

// ------------------------------------------------------------------ canonical text (parity)

function meldText(m: Meld): string {
  return `${m.type}:${m.tiles.join('')}:${m.concealed ? 'c' : 'o'}:${m.from}:${m.claimed ?? '-'}`;
}

function optText(o: ClaimOption | null): string {
  if (!o) return '-';
  return `${o.win ? 'W' : ''}${o.pung ? 'P' : ''}${o.kong ? 'K' : ''}${o.chows.map((c) => c.join('')).join('/')}`;
}

function respText(r: ClaimResponse | null): string {
  if (!r) return '-';
  return r.tiles ? `${r.type}:${r.tiles.join('')}` : r.type;
}

function winText(w: WinRecord): string {
  return `${w.seat}<${w.from}:${w.tile}:${w.self_draw ? 's' : 'd'}:${w.score.fan}/${w.score.raw_fan}:${w.score.shape}:${w.score.win_kind}:${w.score.items.map((i) => `${i.id}x${i.count}=${i.fan}`).join('+')}:${w.deltas.join(',')}${w.score.money ? `:${w.score.money.base}+${w.score.money.flowers}x${w.score.money.doubles}=${w.score.money.each}` : ''}`;
}

/** Every field of the state as one line per part; equal digests = equal games. */
export function digestMahjong(g: MahjongGame): string {
  const lines: string[] = [];
  lines.push(`v=${g.v} sec=${g.secure_wall} pause=${g.pause_ms} hand=${g.hand_no} dealer=${g.dealer} rot=${g.rotations} streak=${g.streak} phase=${g.phase} turn=${g.turn} ak=${g.after_kong} kd=${g.kong_discard} bao=${g.bao ?? '-'}`);
  lines.push(`wall=${g.wall.join('')}`);
  g.seat.forEach((s, i) => {
    lines.push(`s${i} hand=${s.hand.join('')} drawn=${s.drawn ?? '-'} melds=${s.melds.map(meldText).join(';')} disc=${s.discards.join('')} taken=${s.taken.join(',')} fl=${s.flowers.join('')} ready=${s.ready} void=${s.void_suit ?? '-'} won=${s.won} score=${s.score}`);
  });
  if (g.claim) {
    const c = g.claim;
    lines.push(`claim ${c.tile}<${c.from} rob=${c.rob} dl=${c.deadline} un=${c.until} opts=${c.options.map(optText).join('|')} resp=${c.responses.map(respText).join('|')}`);
  }
  lines.push(`last=${g.last ? `${g.last.seat}:${g.last.type}:${g.last.tile ?? '-'}` : '-'}`);
  lines.push(`wins=${g.wins.map(winText).join(' ; ')}`);
  lines.push(`deltas=${g.hand_deltas.join(',')}`);
  if (g.result) lines.push(`result=${g.result.outcome} ${g.result.deltas.join(',')} ready=${g.result.ready_at_draw.join(',')}`);
  return lines.join('\n');
}
