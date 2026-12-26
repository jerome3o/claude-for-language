/**
 * 🀄 The game engine (docs/MAHJONG.md "Engine"): pure and deterministic. `newGame` deals from a seeded wall;
 * `applyMahjong(game, seat, action, now)` returns the next state or null when the action is refused (wrong
 * seat, wrong phase, illegal); `tickMahjong` closes a claim window whose time ran out. The caller decides
 * which seats a person controls — the engine only ever sees seat numbers.
 *
 * Turn: the seat whose turn it is holds 3n+2 tiles and discards (or declares a kong / a self-drawn win).
 * After a discard every other seat that could claim gets a window (胡 > 碰 / 杠 > 吃, nearest seat first for
 * a win unless 一炮多响); when it closes the best claim is taken, else the next seat draws.
 * Lab port: core/…/mahjong/MahjongGame.kt (parity-tested by replaying whole games).
 */
import { decompositions, waitingKinds } from './hand';
import { rulesProblem, type MahjongRules } from './rules';
import { scoreWin, settleWin, kindsInPlay, type HandScore, type WinInput } from './scoring';
import { secureShuffle, shuffle } from './rng';
import {
  KINDS,
  SUITS,
  countKinds,
  isFlower,
  isSuited,
  isTile,
  rank,
  sortTiles,
  tileAt,
  type Suit,
  type Tile,
} from './tiles';
import type {
  ClaimOption,
  ClaimResponse,
  ClaimWindow,
  MahjongAction,
  MahjongGame,
  Meld,
  SeatState,
} from './types';

// ------------------------------------------------------------------ the tile set

/** Every tile of the set in canonical order (4 of each kind, then the flowers once each). */
export function buildTiles(r: MahjongRules): Tile[] {
  const present = kindsInPlay(r);
  const out: Tile[] = [];
  for (let k = 0; k < KINDS; k++) if (present[k]) for (let i = 0; i < 4; i++) out.push(tileAt(k));
  if (r.flowers) for (let i = 34; i < 42; i++) out.push(tileAt(i));
  return out;
}

export function seatWindOf(g: Pick<MahjongGame, 'dealer' | 'seats'>, seat: number): number {
  return 27 + (((seat - g.dealer + g.seats) % g.seats) * (4 / g.seats));
}

export function roundWindOf(g: Pick<MahjongGame, 'rotations' | 'seats'>): number {
  return 27 + (Math.floor(g.rotations / g.seats) % 4);
}

function clone(g: MahjongGame): MahjongGame {
  return JSON.parse(JSON.stringify(g)) as MahjongGame;
}

function emptySeat(score: number): SeatState {
  return { hand: [], drawn: null, melds: [], discards: [], taken: [], flowers: [], ready: false, void_suit: null, won: false, score };
}

function removeTiles(hand: Tile[], tiles: readonly Tile[]): boolean {
  for (const t of tiles) {
    const i = hand.indexOf(t);
    if (i < 0) return false;
    hand.splice(i, 1);
  }
  return true;
}

function count(hand: readonly Tile[], t: Tile): number {
  let n = 0;
  for (const x of hand) if (x === t) n++;
  return n;
}

function nextSeat(g: MahjongGame, from: number): number {
  for (let i = 1; i <= g.seats; i++) {
    const s = (from + i) % g.seats;
    if (!g.seat[s].won) return s;
  }
  return from;
}

function activeSeats(g: MahjongGame): number[] {
  return g.seat.map((_, i) => i).filter((i) => !g.seat[i].won);
}

// ------------------------------------------------------------------ dealing

export interface NewGameInput {
  id: string;
  seed: string;
  rules: MahjongRules;
  seats: number;
  now: number;
  /** Deal from the CSPRNG (every game between people). Default false: the seeded wall (solo, parity). */
  secure_wall?: boolean;
  /** See `MahjongGame.pause_ms`. Default 0. */
  pause_ms?: number;
}

/** A new game: hand 1 dealt, seat 0 deals. Null when the rules can't be played with these seats. */
export function newGame(input: NewGameInput): MahjongGame | null {
  if (rulesProblem(input.rules, input.seats)) return null;
  const g: MahjongGame = {
    id: input.id,
    seed: input.seed,
    secure_wall: input.secure_wall === true,
    pause_ms: Math.max(0, Math.min(10000, Math.floor(input.pause_ms ?? 0) || 0)),
    v: 0,
    rules: { ...input.rules },
    seats: input.seats,
    hand_no: 1,
    dealer: 0,
    rotations: 0,
    streak: 0,
    wall: [],
    bao: null,
    seat: Array.from({ length: input.seats }, () => emptySeat(0)),
    turn: 0,
    phase: 'play',
    claim: null,
    after_kong: false,
    kong_discard: false,
    last: null,
    wins: [],
    hand_deltas: new Array<number>(input.seats).fill(0),
    result: null,
  };
  deal(g);
  return g;
}

function deal(g: MahjongGame): void {
  g.wall = g.secure_wall ? secureShuffle(buildTiles(g.rules)) : shuffle(buildTiles(g.rules), `${g.seed}:${g.hand_no}`);
  g.seat = g.seat.map((s) => emptySeat(s.score));
  g.bao = null;
  g.claim = null;
  g.after_kong = false;
  g.kong_discard = false;
  g.wins = [];
  g.hand_deltas = new Array<number>(g.seats).fill(0);
  g.result = null;
  for (let i = 0; i < 13; i++) {
    for (let j = 0; j < g.seats; j++) g.seat[(g.dealer + j) % g.seats].hand.push(g.wall.shift() as Tile);
  }
  const d = g.seat[g.dealer];
  const fourteenth = g.wall.shift() as Tile;
  d.hand.push(fourteenth);
  d.drawn = fourteenth;
  // Flowers go aside and are replaced from the back, dealer first.
  for (let j = 0; j < g.seats; j++) {
    const s = g.seat[(g.dealer + j) % g.seats];
    for (;;) {
      const fi = s.hand.findIndex(isFlower);
      if (fi < 0) break;
      const f = s.hand.splice(fi, 1)[0];
      s.flowers.push(f);
      const rep = g.wall.pop() as Tile;
      s.hand.push(rep);
      if (s === d && s.drawn === f) s.drawn = rep;
    }
    s.hand = sortTiles(s.hand);
    s.flowers = sortTiles(s.flowers);
  }
  g.turn = g.dealer;
  g.phase = g.rules.missing_suit ? 'void' : 'play';
  g.last = { seat: g.dealer, type: 'deal', tile: null };
}

// ------------------------------------------------------------------ win checks

function winInput(g: MahjongGame, seat: number, concealed: Tile[], winTile: Tile, extra: Partial<WinInput>): WinInput {
  const s = g.seat[seat];
  return {
    rules: g.rules,
    concealed,
    melds: s.melds,
    winTile,
    selfDraw: false,
    robKong: false,
    afterKong: false,
    kongDiscard: false,
    lastTile: g.wall.length === 0,
    bao: false,
    baoTile: g.bao,
    flowers: s.flowers,
    ready: s.ready,
    dealer: seat === g.dealer,
    seatWind: seatWindOf(g, seat),
    roundWind: roundWindOf(g),
    voidSuit: s.void_suit,
    ...extra,
  };
}

/** The self-drawn win this seat could declare now (best of a plain win and 摸宝), or null. */
export function selfDrawScore(g: MahjongGame, seat: number): { score: HandScore; bao: boolean } | null {
  const s = g.seat[seat];
  // Only on a drawn tile: after a 吃 / 碰 you discard (you would have won on the discard itself).
  if (g.phase !== 'play' || g.turn !== seat || s.won || s.drawn === null) return null;
  const tile = s.drawn;
  const onDeal = seat === g.dealer && g.seat.every((x) => x.discards.length === 0 && x.melds.length === 0);
  const plain = scoreWin(winInput(g, seat, s.hand, tile, { selfDraw: true, afterKong: g.after_kong, onDeal }));
  let bao: HandScore | null = null;
  if (g.rules.bao && s.ready && g.bao !== null && s.drawn !== null && s.drawn === g.bao) {
    bao = scoreWin(winInput(g, seat, s.hand, tile, { selfDraw: true, afterKong: g.after_kong, bao: true }));
  }
  if (bao && (!plain || bao.fan > plain.fan)) return { score: bao, bao: true };
  return plain ? { score: plain, bao: false } : null;
}

function discardWinScore(g: MahjongGame, seat: number, tile: Tile, rob: boolean): HandScore | null {
  const s = g.seat[seat];
  if (s.won) return null;
  return scoreWin(winInput(g, seat, sortTiles([...s.hand, tile]), tile, { robKong: rob, kongDiscard: !rob && g.kong_discard }));
}

/**
 * The kinds a 3n+1 hand would win on (by a discard or a self-draw, under the rules; `ready` assumed true so
 * a 报听 table can ask "may I declare 听 with this discard?").
 */
export function readyWaits(g: MahjongGame, seat: number, hand: readonly Tile[]): number[] {
  const out: number[] = [];
  const fake = { ...g, seat: g.seat.map((x, i) => (i === seat ? { ...x, ready: true } : x)) } as MahjongGame;
  const r = g.rules;
  const shapes = waitingKinds(countKinds(hand), kindsInPlay(r), { sevenPairs: r.seven_pairs, orphans: r.thirteen_orphans, melded: g.seat[seat].melds.length });
  for (const k of shapes) {
    const t = tileAt(k);
    const concealed = sortTiles([...hand, t]);
    const asDiscard = scoreWin(winInput(fake, seat, concealed, t, { ready: true }));
    const asSelf = asDiscard ? null : scoreWin(winInput(fake, seat, concealed, t, { ready: true, selfDraw: true }));
    if (asDiscard || asSelf) out.push(k);
  }
  return out;
}

// ------------------------------------------------------------------ my turn

export interface TurnOptions {
  /** Tiles I may discard (distinct, sorted). */
  discards: Tile[];
  /** Discards after which I could declare 听 (报听 / 宝 tables only). */
  ready_discards: Tile[];
  /** Kongs I may declare (hidden or added), by tile. */
  kongs: Tile[];
  win: boolean;
}

export function turnOptions(g: MahjongGame, seat: number): TurnOptions | null {
  if (g.phase !== 'play' || g.turn !== seat) return null;
  const s = g.seat[seat];
  const distinct = sortTiles([...new Set(s.hand)]);
  let discards = distinct;
  if (s.ready && s.drawn !== null) discards = [s.drawn];
  else if (g.rules.missing_suit && s.void_suit) {
    const voidTiles = distinct.filter((t) => t[0] === s.void_suit);
    if (voidTiles.length > 0) discards = voidTiles;
  }
  const ready_discards: Tile[] = [];
  if (g.rules.declare_ready && !s.ready) {
    for (const t of discards) {
      const rest = s.hand.slice();
      rest.splice(rest.indexOf(t), 1);
      if (readyWaits(g, seat, rest).length > 0) ready_discards.push(t);
    }
  }
  const kongs: Tile[] = [];
  if (g.rules.kong && !s.ready && g.wall.length > 0) {
    for (const t of distinct) {
      if (g.rules.missing_suit && s.void_suit && t[0] === s.void_suit) continue;
      if (count(s.hand, t) === 4) kongs.push(t);
      else if (s.melds.some((m) => m.type === 'pung' && m.tiles[0] === t)) kongs.push(t);
    }
  }
  return { discards, ready_discards, kongs, win: selfDrawScore(g, seat) !== null };
}

// ------------------------------------------------------------------ claims

function claimOptions(g: MahjongGame, seat: number, tile: Tile, from: number, rob: boolean): ClaimOption | null {
  const s = g.seat[seat];
  if (s.won || seat === from) return null;
  const win = discardWinScore(g, seat, tile, rob) !== null;
  const opt: ClaimOption = { win, pung: false, kong: false, chows: [] };
  const voidBlocked = g.rules.missing_suit && s.void_suit !== null && tile[0] === s.void_suit;
  if (!rob && !s.ready && !voidBlocked) {
    const n = count(s.hand, tile);
    opt.pung = n >= 2;
    opt.kong = g.rules.kong && n >= 3 && g.wall.length > 0;
    if (g.rules.chow && isSuited(tile) && (from + 1) % g.seats === seat) {
      const r = rank(tile);
      const su = tile[0];
      const has = (n2: number) => n2 >= 1 && n2 <= 9 && s.hand.includes(`${su}${n2}`);
      for (const [a, b] of [[r - 2, r - 1], [r - 1, r + 1], [r + 1, r + 2]]) {
        if (has(a) && has(b)) opt.chows.push([`${su}${a}`, `${su}${b}`]);
      }
    }
  }
  if (!opt.win && !opt.pung && !opt.kong && opt.chows.length === 0) return null;
  return opt;
}

function openClaims(g: MahjongGame, from: number, tile: Tile, rob: boolean, now: number): boolean {
  const options = g.seat.map((_, i) => claimOptions(g, i, tile, from, rob));
  const pause = g.pause_ms > 0;
  if (!pause && options.every((o) => o === null)) return false;
  const until = pause ? now + g.pause_ms : 0;
  // The time to claim never ends before the pause does.
  const deadline = g.rules.claim_ms > 0 ? Math.max(now + g.rules.claim_ms, until) : 0;
  g.claim = {
    tile,
    from,
    rob,
    options,
    responses: options.map(() => null),
    deadline,
    until,
  };
  g.phase = 'claim';
  return true;
}

/** 0 for the seat right after `from`, 1 the next… (turn order from the discarder). */
function distance(g: MahjongGame, from: number, seat: number): number {
  return (seat - from + g.seats) % g.seats;
}

function rankOf(r: ClaimResponse | null): number {
  if (!r) return 0;
  switch (r.type) {
    case 'win': return 3;
    case 'pung':
    case 'kong': return 2;
    case 'chow': return 1;
    default: return 0;
  }
}

function bestPossible(o: ClaimOption): number {
  if (o.win) return 3;
  if (o.pung || o.kong) return 2;
  if (o.chows.length > 0) return 1;
  return 0;
}

/** Seats still to answer the claim window. */
function pendingClaimSeats(c: ClaimWindow): number[] {
  const out: number[] = [];
  c.options.forEach((o, i) => {
    if (o && !c.responses[i]) out.push(i);
  });
  return out;
}

/** True when no seat still to answer could beat what has been said (and the window's pause is over). */
function claimSettled(g: MahjongGame, now: number): boolean {
  const c = g.claim as ClaimWindow;
  if (c.until > 0 && now < c.until) return false;
  const pending = pendingClaimSeats(c);
  if (pending.length === 0) return true;
  let bestRank = 0;
  let bestDist = g.seats;
  c.responses.forEach((r, i) => {
    const k = rankOf(r);
    if (k > bestRank || (k === bestRank && k === 3 && distance(g, c.from, i) < bestDist)) {
      bestRank = k;
      bestDist = distance(g, c.from, i);
    }
  });
  for (const p of pending) {
    const o = c.options[p] as ClaimOption;
    const k = bestPossible(o);
    if (k > bestRank) return false;
    if (k === 3 && bestRank === 3 && (g.rules.multi_win || distance(g, c.from, p) < bestDist)) return false;
  }
  return true;
}

// ------------------------------------------------------------------ moves

function draw(g: MahjongGame, seat: number, replacement: boolean): void {
  const s = g.seat[seat];
  for (;;) {
    if (g.wall.length === 0) {
      endHand(g, 'draw');
      return;
    }
    const t = (replacement ? g.wall.pop() : g.wall.shift()) as Tile;
    if (isFlower(t)) {
      s.flowers = sortTiles([...s.flowers, t]);
      replacement = true;
      continue;
    }
    s.hand = sortTiles([...s.hand, t]);
    s.drawn = t;
    g.turn = seat;
    g.phase = 'play';
    g.claim = null;
    g.after_kong = replacement && g.last?.type === 'kong';
    g.last = { seat, type: 'draw', tile: null };
    return;
  }
}

function visibleCount(g: MahjongGame, t: Tile): number {
  let n = 0;
  for (const s of g.seat) {
    s.discards.forEach((d, i) => {
      if (d === t && !s.taken.includes(i)) n++;
    });
    for (const m of s.melds) if (!m.concealed) for (const x of m.tiles) if (x === t) n++;
  }
  return n;
}

/** 换宝: a 宝 nobody can draw any more (three showing) is replaced from the back of the wall. */
function refreshBao(g: MahjongGame): void {
  let guard = 0;
  while (g.bao !== null && visibleCount(g, g.bao) >= 3 && g.wall.length > 1 && guard++ < 8) {
    g.bao = g.wall.pop() as Tile;
  }
}

function payKong(g: MahjongGame, seat: number, kind: 'concealed' | 'added' | 'exposed', from: number): void {
  if (!g.rules.kong_pay) return;
  const add = (p: number, amount: number) => {
    g.hand_deltas[p] -= amount;
    g.hand_deltas[seat] += amount;
    g.seat[p].score -= amount;
    g.seat[seat].score += amount;
  };
  if (kind === 'exposed') add(from, 2);
  else for (const p of activeSeats(g)) if (p !== seat) add(p, kind === 'concealed' ? 2 : 1);
}

function recordWin(g: MahjongGame, seat: number, from: number, tile: Tile, score: HandScore, selfDraw: boolean): void {
  const payers = activeSeats(g).filter((p) => p !== seat);
  const deltas = settleWin(g.rules, g.seats, seat, payers, selfDraw ? -1 : from, score, g.dealer);
  for (let i = 0; i < g.seats; i++) {
    g.hand_deltas[i] += deltas[i];
    g.seat[i].score += deltas[i];
  }
  g.wins.push({ seat, from: selfDraw ? -1 : from, tile, self_draw: selfDraw, score, deltas });
}

/** After one or more wins: the hand ends, or (血战到底) play goes on from the seat after `lastWinner`. */
function afterWins(g: MahjongGame, lastWinner: number): void {
  const active = activeSeats(g);
  if (g.rules.after_win === 'bloody' && active.length >= 2 && g.wall.length > 0) {
    draw(g, nextSeat(g, lastWinner), false);
    return;
  }
  endHand(g, 'win');
}

function endHand(g: MahjongGame, outcome: 'win' | 'draw'): void {
  const ready_at_draw = g.seat.map(() => false);
  if (g.wins.length === 0) outcome = 'draw';
  if (outcome === 'draw' || (g.rules.after_win === 'bloody' && g.wall.length === 0)) {
    // 查叫 (Sichuan): those not ready pay those who are, their best possible hand.
    if (g.rules.scoring === 'sichuan') {
      const active = activeSeats(g);
      const best: number[] = g.seat.map(() => -1);
      for (const p of active) {
        const s = g.seat[p];
        for (const k of readyWaits(g, p, s.hand)) {
          const t = tileAt(k);
          const sc = scoreWin(winInput(g, p, sortTiles([...s.hand, t]), t, { lastTile: false }));
          if (sc && sc.fan > best[p]) best[p] = sc.fan;
        }
        ready_at_draw[p] = best[p] >= 0;
      }
      for (const q of active) {
        if (best[q] < 0) continue;
        for (const p of active) {
          if (best[p] >= 0) continue;
          const amount = Math.pow(2, best[q]);
          g.hand_deltas[p] -= amount;
          g.hand_deltas[q] += amount;
          g.seat[p].score -= amount;
          g.seat[q].score += amount;
        }
      }
    }
  }
  g.phase = 'over';
  g.claim = null;
  g.result = {
    outcome,
    wins: g.wins,
    deltas: g.hand_deltas.slice(),
    hands: g.seat.map((s) => s.hand.slice()),
    ready_at_draw,
  };
  if (outcome === 'draw') g.last = { seat: g.turn, type: 'draw_game', tile: null };
}

function afterDiscard(g: MahjongGame, seat: number, tile: Tile, now: number): void {
  if (!openClaims(g, seat, tile, false, now)) {
    g.claim = null;
    draw(g, nextSeat(g, seat), false);
  }
}

function completeAddedKong(g: MahjongGame, seat: number, tile: Tile): void {
  const s = g.seat[seat];
  const m = s.melds.find((x) => x.type === 'pung' && x.tiles[0] === tile) as Meld;
  m.type = 'kong';
  m.tiles = [tile, tile, tile, tile];
  payKong(g, seat, 'added', -1);
  g.last = { seat, type: 'kong', tile };
  draw(g, seat, true);
}

function resolveClaims(g: MahjongGame, now: number): void {
  const c = g.claim as ClaimWindow;
  const from = c.from;
  const order = c.responses.map((_, i) => i).filter((i) => c.responses[i]).sort((a, b) => distance(g, from, a) - distance(g, from, b));
  const winners = order.filter((i) => c.responses[i]?.type === 'win');
  g.claim = null;
  if (winners.length > 0) {
    const taking = g.rules.multi_win ? winners : [winners[0]];
    const src = g.seat[from];
    if (!c.rob) src.taken.push(src.discards.length - 1);
    // Score every winner first (a co-winner never pays the other), then mark them out of the hand.
    const scores = taking.map((w) => discardWinScore(g, w, c.tile, c.rob) as HandScore);
    for (const w of taking) {
      const s = g.seat[w];
      s.hand = sortTiles([...s.hand, c.tile]);
      s.drawn = null;
      s.won = true;
    }
    taking.forEach((w, i) => recordWin(g, w, from, c.tile, scores[i], false));
    const last = taking[taking.length - 1];
    g.last = { seat: last, type: 'win', tile: c.tile };
    g.kong_discard = false;
    afterWins(g, last);
    return;
  }
  const taker = order.find((i) => rankOf(c.responses[i]) === 2) ?? order.find((i) => rankOf(c.responses[i]) === 1);
  if (taker === undefined) {
    if (c.rob) {
      completeAddedKong(g, from, c.tile);
      return;
    }
    g.kong_discard = false;
    draw(g, nextSeat(g, from), false);
    return;
  }
  const r = c.responses[taker] as ClaimResponse;
  const s = g.seat[taker];
  const src = g.seat[from];
  src.taken.push(src.discards.length - 1);
  g.kong_discard = false;
  if (r.type === 'chow') {
    const two = r.tiles as Tile[];
    removeTiles(s.hand, two);
    s.melds.push({ type: 'chow', tiles: sortTiles([...two, c.tile]), concealed: false, from, claimed: c.tile });
  } else if (r.type === 'pung') {
    removeTiles(s.hand, [c.tile, c.tile]);
    s.melds.push({ type: 'pung', tiles: [c.tile, c.tile, c.tile], concealed: false, from, claimed: c.tile });
  } else {
    removeTiles(s.hand, [c.tile, c.tile, c.tile]);
    s.melds.push({ type: 'kong', tiles: [c.tile, c.tile, c.tile, c.tile], concealed: false, from, claimed: c.tile });
    payKong(g, taker, 'exposed', from);
  }
  s.drawn = null;
  g.turn = taker;
  g.phase = 'play';
  g.after_kong = false;
  g.last = { seat: taker, type: r.type === 'chow' ? 'chow' : r.type === 'pung' ? 'pung' : 'kong', tile: c.tile };
  refreshBao(g);
  if (r.type === 'kong') draw(g, taker, true);
  void now;
}

function respond(g: MahjongGame, seat: number, r: ClaimResponse, now: number): boolean {
  const c = g.claim;
  if (!c || g.phase !== 'claim') return false;
  // Time's up: a late answer is refused (the window closes on the room's clock, `tickMahjong`).
  if (c.deadline > 0 && now >= c.deadline) return false;
  const o = c.options[seat];
  if (!o || c.responses[seat]) return false;
  switch (r.type) {
    case 'pass': break;
    case 'win': if (!o.win) return false; break;
    case 'pung': if (!o.pung) return false; break;
    case 'kong': if (!o.kong) return false; break;
    case 'chow': {
      const t = r.tiles;
      if (!t || t.length !== 2) return false;
      const want = sortTiles(t).join(',');
      if (!o.chows.some((ch) => sortTiles(ch).join(',') === want)) return false;
      r = { type: 'chow', tiles: sortTiles(t) };
      break;
    }
    default: return false;
  }
  c.responses[seat] = r;
  if (claimSettled(g, now)) resolveClaims(g, now);
  return true;
}

function pass(g: MahjongGame, seats: readonly number[], now: number): void {
  const c = g.claim as ClaimWindow;
  for (const s of seats) if (c.options[s] && !c.responses[s]) c.responses[s] = { type: 'pass' };
  resolveClaims(g, now);
}

// ------------------------------------------------------------------ the one entry point

/**
 * Apply `action` by `seat`. Returns the next state (v bumped) or null when it is refused — the caller sends
 * the current state back, and nothing changes.
 */
export function applyMahjong(game: MahjongGame, seat: number, action: MahjongAction, now: number): MahjongGame | null {
  if (!Number.isInteger(seat) || seat < 0 || seat >= game.seats) return null;
  const g = clone(game);
  const s = g.seat[seat];
  let ok = false;
  switch (action.type) {
    case 'void': {
      if (g.phase !== 'void' || s.void_suit !== null || !SUITS.includes(action.suit)) return null;
      s.void_suit = action.suit;
      if (g.seat.every((x) => x.void_suit !== null)) {
        g.phase = 'play';
        g.last = { seat, type: 'void', tile: null };
      }
      ok = true;
      break;
    }
    case 'discard': {
      const opts = turnOptions(g, seat);
      if (!opts || !isTile(action.tile) || !opts.discards.includes(action.tile)) return null;
      if (action.ready && !opts.ready_discards.includes(action.tile)) return null;
      removeTiles(s.hand, [action.tile]);
      s.discards.push(action.tile);
      s.drawn = null;
      g.kong_discard = g.after_kong;
      g.after_kong = false;
      g.last = { seat, type: 'discard', tile: action.tile };
      if (action.ready) {
        s.ready = true;
        g.last = { seat, type: 'ready', tile: action.tile };
        if (g.rules.bao && g.bao === null && g.wall.length > 1) g.bao = g.wall.pop() as Tile;
      }
      refreshBao(g);
      afterDiscard(g, seat, action.tile, now);
      ok = true;
      break;
    }
    case 'kong': {
      if (g.phase === 'claim') {
        ok = respond(g, seat, { type: 'kong' }, now);
        break;
      }
      const opts = turnOptions(g, seat);
      const t = action.tile;
      if (!opts || !t || !opts.kongs.includes(t)) return null;
      g.kong_discard = false;
      if (count(s.hand, t) === 4) {
        removeTiles(s.hand, [t, t, t, t]);
        s.melds.push({ type: 'kong', tiles: [t, t, t, t], concealed: true, from: -1, claimed: null });
        s.drawn = null;
        payKong(g, seat, 'concealed', -1);
        g.last = { seat, type: 'kong', tile: null };
        draw(g, seat, true);
      } else {
        removeTiles(s.hand, [t]);
        s.drawn = null;
        g.last = { seat, type: 'kong', tile: t };
        refreshBao(g);
        if (!(g.rules.rob_kong && openClaims(g, seat, t, true, now))) completeAddedKong(g, seat, t);
      }
      ok = true;
      break;
    }
    case 'win': {
      if (g.phase === 'claim') {
        ok = respond(g, seat, { type: 'win' }, now);
        break;
      }
      const w = selfDrawScore(g, seat);
      if (!w) return null;
      const tile = s.drawn as Tile;
      s.won = true;
      recordWin(g, seat, -1, tile, w.score, true);
      s.drawn = null;
      g.last = { seat, type: 'win', tile };
      afterWins(g, seat);
      ok = true;
      break;
    }
    case 'pung':
      ok = respond(g, seat, { type: 'pung' }, now);
      break;
    case 'chow':
      ok = Array.isArray(action.tiles) && respond(g, seat, { type: 'chow', tiles: action.tiles.slice(0, 2) }, now);
      break;
    case 'pass':
      ok = respond(g, seat, { type: 'pass' }, now);
      break;
    case 'next_hand': {
      if (g.phase !== 'over') return null;
      nextHand(g);
      ok = true;
      break;
    }
    default:
      return null;
  }
  if (!ok) return null;
  g.v = game.v + 1;
  return g;
}

function nextHand(g: MahjongGame): void {
  const winners = g.wins.map((w) => w.seat);
  let next = g.dealer;
  switch (g.rules.dealer) {
    case 'rotate':
      next = (g.dealer + 1) % g.seats;
      break;
    case 'keeps':
      next = winners.length === 0 || winners.includes(g.dealer) ? g.dealer : (g.dealer + 1) % g.seats;
      break;
    case 'winner':
      next = winners.length > 0 ? winners[0] : g.dealer;
      break;
  }
  if (next !== g.dealer) {
    g.rotations++;
    g.streak = 0;
  } else g.streak++;
  g.dealer = next;
  g.hand_no++;
  deal(g);
}

/**
 * The room's clock: close a claim window whose time is up (unanswered seats pass), or one whose pause is over
 * with everything said. Null when there is nothing to do.
 */
export function tickMahjong(game: MahjongGame, now: number): MahjongGame | null {
  const c = game.claim;
  if (game.phase !== 'claim' || !c) return null;
  if (c.deadline > 0 && now >= c.deadline) {
    const g = clone(game);
    pass(g, g.seat.map((_, i) => i), now);
    g.v = game.v + 1;
    return g;
  }
  if (c.until > 0 && now >= c.until && claimSettled(game, now)) {
    const g = clone(game);
    resolveClaims(g, now);
    g.v = game.v + 1;
    return g;
  }
  return null;
}

/**
 * When the room's clock must next look at this game (`tickMahjong`): the pause's end, then the deadline. Null when
 * nothing is timed (no window, or one that only waits for answers).
 */
export function mahjongWakeAt(g: MahjongGame, now: number): number | null {
  const c = g.claim;
  if (g.phase !== 'claim' || !c) return null;
  if (c.until > now) return c.until;
  if (c.deadline > 0) return Math.max(now, c.deadline);
  return c.until > 0 && claimSettled(g, now) ? now : null;
}

/** The seats that must act before the game can go on (the turn seat; seats to answer a claim; seats to drop a suit). */
export function seatsToAct(g: MahjongGame): number[] {
  switch (g.phase) {
    case 'void': return g.seat.map((_, i) => i).filter((i) => g.seat[i].void_suit === null);
    case 'play': return [g.turn];
    case 'claim': return g.claim ? pendingClaimSeats(g.claim) : [];
    default: return [];
  }
}

// ------------------------------------------------------------------ untrusted input

/** A client's action, checked for shape only (legality is applyMahjong's job). Null = malformed. */
export function parseMahjongAction(x: unknown): MahjongAction | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  switch (o.type) {
    case 'void':
      return o.suit === 'm' || o.suit === 'p' || o.suit === 's' ? { type: 'void', suit: o.suit as Suit } : null;
    case 'discard':
      if (!isTile(o.tile)) return null;
      return o.ready === true ? { type: 'discard', tile: o.tile, ready: true } : { type: 'discard', tile: o.tile };
    case 'kong':
      if (o.tile === undefined || o.tile === null) return { type: 'kong' };
      return isTile(o.tile) ? { type: 'kong', tile: o.tile } : null;
    case 'chow':
      if (!Array.isArray(o.tiles) || o.tiles.length !== 2 || !o.tiles.every(isTile)) return null;
      return { type: 'chow', tiles: [o.tiles[0] as Tile, o.tiles[1] as Tile] };
    case 'win':
    case 'pung':
    case 'pass':
    case 'next_hand':
      return { type: o.type };
    default:
      return null;
  }
}

/** For tests and the bot: is this 3n+2 concealed hand a complete shape (ignoring the variant's requirements)? */
export function isCompleteShape(hand: readonly Tile[], melded: number, r: MahjongRules): boolean {
  return decompositions(countKinds(hand), { sevenPairs: r.seven_pairs, orphans: r.thirteen_orphans, melded }).length > 0;
}

