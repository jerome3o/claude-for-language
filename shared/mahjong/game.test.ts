import { describe, expect, it } from 'vitest';
import { applyMahjong, buildTiles, mahjongWakeAt, newGame, parseMahjongAction, seatsToAct, tickMahjong, turnOptions } from './game';
import { shuffle } from './rng';
import { botAction, runBots } from './bot';
import { normalizeRules, PRESET_ORDER, type MahjongPresetId, type MahjongRules } from './rules';
import { sortTiles, type Tile } from './tiles';
import type { MahjongAction, MahjongGame } from './types';
import { viewFor, digestMahjong } from './view';

const T = (s: string): Tile[] => (s.trim() ? s.trim().split(/\s+/) : []);

function setup(preset: MahjongPresetId, hands: string[], wall: string, opts: Partial<MahjongRules> = {}, turn = 0): MahjongGame {
  const seats = hands.length;
  const rules = { ...normalizeRules({ preset }, seats), claim_ms: 0, ...opts };
  const g = newGame({ id: 'g1', seed: 'test', rules, seats, now: 0 }) as MahjongGame;
  g.seat.forEach((s, i) => {
    s.hand = sortTiles(T(hands[i]));
    s.drawn = null;
    s.flowers = [];
    s.void_suit = null;
  });
  g.wall = T(wall);
  g.turn = turn;
  g.dealer = 0;
  g.phase = 'play';
  const last = g.seat[turn].hand;
  g.seat[turn].drawn = last.length % 3 === 2 ? last[last.length - 1] : null;
  return g;
}

function act(g: MahjongGame, seat: number, a: MahjongAction, now = 0): MahjongGame {
  const next = applyMahjong(g, seat, a, now);
  if (!next) throw new Error(`refused: seat ${seat} ${JSON.stringify(a)}\n${digestMahjong(g)}`);
  return next;
}

/** Every tile is somewhere: wall + hands + melds + discards not taken + flowers + 宝. */
function tileTotal(g: MahjongGame): number {
  let n = g.wall.length + (g.bao ? 1 : 0);
  for (const s of g.seat) n += s.hand.length + s.melds.reduce((a, m) => a + m.tiles.length, 0) + s.discards.length - s.taken.length + s.flowers.length;
  return n;
}

const pad = 'm1 m1 m1 m2 m2 m2 m3 m3 m3 z1 z1 z1 z2';

describe('claims', () => {
  // Seat 0 throws p5: seat 1 can 吃 (p4 p6), seat 2 can 碰, seat 3 can 胡 (a Guobiao-free table: any shape wins).
  const free: Partial<MahjongRules> = { min_fan: 0, scoring: 'northeast', open_required: false, need_terminal: false, min_suits: 0, need_pung: false };
  const hands = ['p5 s1 s2 s3 s4 s5 s6 s7 s8 s9 z7 z7 z7 z6', 'p4 p6 m4 m5 m6 m7 m8 m9 s9 s9 z3 z3 z4', 'p5 p5 m4 m5 m6 m7 m8 m9 s9 s9 z3 z3 z4', 'p3 p4 m4 m5 m6 m7 m8 m9 s9 s9 s1 s2 s3'];
  const wall = 'z5 z5 z5 z6 z6 z6 m9 m9';

  it('offers each seat only what it can do', () => {
    const g = act(setup('northeast', hands, wall, free), 0, { type: 'discard', tile: 'p5' });
    expect(g.phase).toBe('claim');
    expect(g.claim?.options[0]).toBeNull();
    expect(g.claim?.options[1]).toEqual({ win: false, pung: false, kong: false, chows: [['p4', 'p6']] });
    expect(g.claim?.options[2]).toMatchObject({ win: false, pung: true, chows: [] });
    expect(g.claim?.options[3]).toMatchObject({ win: true, pung: false, chows: [] });
    expect(seatsToAct(g)).toEqual([1, 2, 3]);
  });

  it('碰 beats 吃', () => {
    let g = act(setup('northeast', hands, wall, free), 0, { type: 'discard', tile: 'p5' });
    g = act(g, 1, { type: 'chow', tiles: ['p4', 'p6'] });
    g = act(g, 2, { type: 'pung' });
    expect(g.phase).toBe('claim'); // seat 3 could still win
    g = act(g, 3, { type: 'pass' });
    expect(g.phase).toBe('play');
    expect(g.turn).toBe(2);
    expect(g.seat[2].melds).toEqual([{ type: 'pung', tiles: ['p5', 'p5', 'p5'], concealed: false, from: 0, claimed: 'p5' }]);
    expect(g.seat[1].melds).toEqual([]);
    expect(g.seat[0].taken).toEqual([0]);
    expect(g.seat[2].drawn).toBeNull();
    expect(tileTotal(g)).toBe(4 * 13 + 1 + T(wall).length);
  });

  it('胡 beats 碰 and settles at once', () => {
    let g = act(setup('northeast', hands, wall, free), 0, { type: 'discard', tile: 'p5' });
    g = act(g, 3, { type: 'win' });
    expect(g.phase).toBe('over');
    expect(g.result?.outcome).toBe('win');
    expect(g.wins).toHaveLength(1);
    expect(g.wins[0]).toMatchObject({ seat: 3, from: 0, tile: 'p5', self_draw: false });
    expect(g.result?.deltas.reduce((a, b) => a + b, 0)).toBe(0);
  });

  it('only the nearest of two winners wins (截胡) unless several may (一炮多响)', () => {
    const two = ['p5 s1 s2 s3 s4 s5 s6 s7 s8 s9 z7 z7 z7 z6', pad, 'p3 p4 m4 m5 m6 m7 m8 m9 s9 s9 s1 s2 s3', 'p3 p4 m4 m5 m6 m7 m8 m9 s9 s9 s1 s2 s3'];
    let g = act(setup('northeast', two, wall, free), 0, { type: 'discard', tile: 'p5' });
    g = act(g, 3, { type: 'win' });
    expect(g.phase).toBe('claim'); // seat 2 is nearer and may still win
    g = act(g, 2, { type: 'win' });
    expect(g.wins.map((w) => w.seat)).toEqual([2]);
    let m = act(setup('northeast', two, wall, { ...free, multi_win: true }), 0, { type: 'discard', tile: 'p5' });
    m = act(m, 2, { type: 'win' });
    m = act(m, 3, { type: 'win' });
    expect(m.wins.map((w) => w.seat)).toEqual([2, 3]);
    // The nearer winner settles it without waiting for the farther one.
    let n = act(setup('northeast', two, wall, free), 0, { type: 'discard', tile: 'p5' });
    n = act(n, 2, { type: 'win' });
    expect(n.phase).toBe('over');
  });

  it('refuses what is not allowed', () => {
    const g0 = setup('northeast', hands, wall, free);
    expect(applyMahjong(g0, 1, { type: 'discard', tile: 'p4' }, 0)).toBeNull(); // not my turn
    expect(applyMahjong(g0, 0, { type: 'discard', tile: 'm1' }, 0)).toBeNull(); // not in my hand
    expect(applyMahjong(g0, 0, { type: 'pung' }, 0)).toBeNull(); // no window open
    expect(applyMahjong(g0, 7, { type: 'discard', tile: 'p5' }, 0)).toBeNull();
    const g = act(g0, 0, { type: 'discard', tile: 'p5' });
    expect(applyMahjong(g, 2, { type: 'chow', tiles: ['p4', 'p6'] }, 0)).toBeNull(); // not the next seat, no such tiles
    expect(applyMahjong(g, 1, { type: 'pung' }, 0)).toBeNull();
    expect(applyMahjong(g, 0, { type: 'pass' }, 0)).toBeNull(); // the discarder has nothing to answer
    expect(applyMahjong(g, 2, { type: 'win' }, 0)).toBeNull();
    const once = act(g, 1, { type: 'pass' });
    expect(applyMahjong(once, 1, { type: 'chow', tiles: ['p4', 'p6'] }, 0)).toBeNull(); // answered already
    expect(applyMahjong(g, 0, { type: 'next_hand' }, 0)).toBeNull();
  });

  it('a window that times out passes everyone and the next seat draws', () => {
    let g = setup('northeast', hands, wall, { ...free, claim_ms: 10000 });
    g = act(g, 0, { type: 'discard', tile: 'p5' }, 1000);
    expect(g.claim?.deadline).toBe(11000);
    expect(tickMahjong(g, 5000)).toBeNull();
    const t = tickMahjong(g, 11000) as MahjongGame;
    expect(t.phase).toBe('play');
    expect(t.turn).toBe(1);
    expect(t.seat[1].drawn).toBe('z5');
    expect(t.v).toBe(g.v + 1);
  });
});

describe('claims in a call (docs/MAHJONG.md "Hidden information")', () => {
  const free: Partial<MahjongRules> = { min_fan: 0, scoring: 'northeast', open_required: false, need_terminal: false, min_suits: 0, need_pung: false, claim_ms: 10000 };
  // Two seats. Seat 0 throws p5 (A) or z5 (B): with p5 seat 1 can 碰; with z5 nobody can claim anything.
  const hands = ['p5 z5 s2 s3 s4 s5 s6 s7 s8 s9 z7 z7 z7 z6', 'p5 p5 m4 m5 m6 m7 m8 m9 s9 s9 z3 z3 z4'];
  const wall = 'm1 m2 m3 m4 m5 m6 m7 m8';
  function paused(): MahjongGame {
    const g = setup('northeast', hands, wall, free);
    g.pause_ms = 1500;
    return g;
  }
  /** What the discarder can see, minus the tile itself. */
  const discarderSees = (g: MahjongGame) => {
    const v = viewFor(g, [0]);
    return { phase: v.phase, to_act: v.to_act, turn_options: v.turn_options, claim: v.claim && { ...v.claim, tile: '-' }, wall: v.wall_count, last: v.last && { ...v.last, tile: '-' }, keys: Object.keys(v.claim ?? {}).sort() };
  };

  it('every discard pauses the same, claimable or not — the discarder cannot tell which', () => {
    const a = act(paused(), 0, { type: 'discard', tile: 'p5' }, 1000);
    const b = act(paused(), 0, { type: 'discard', tile: 'z5' }, 1000);
    expect(a.claim?.options[1]).toMatchObject({ pung: true });
    expect(b.claim?.options.every((o) => o === null)).toBe(true);
    for (const g of [a, b]) {
      expect(g.phase).toBe('claim');
      expect(g.claim).toMatchObject({ until: 2500, deadline: 11000 });
    }
    expect(discarderSees(a)).toEqual(discarderSees(b));
    expect(viewFor(a, [0]).claim).not.toHaveProperty('waiting_others');
    // The other seat answers at once: still nothing for the discarder to see, and the window stays to its end.
    const a2 = act(a, 1, { type: 'pass' }, 1100);
    expect(a2.phase).toBe('claim');
    expect(discarderSees(a2)).toEqual(discarderSees(b));
    // Both close on the room's clock at the pause's end, the same way.
    for (const g of [a2, b]) {
      expect(mahjongWakeAt(g, 1200)).toBe(2500);
      expect(tickMahjong(g, 2499)).toBeNull();
      const t = tickMahjong(g, 2500) as MahjongGame;
      expect(t.phase).toBe('play');
      expect(t.turn).toBe(1);
      expect(t.seat[1].drawn).toBe('m1');
    }
  });

  it('a claim made in the pause waits for its end, then is taken', () => {
    const a = act(act(paused(), 0, { type: 'discard', tile: 'p5' }, 1000), 1, { type: 'pung' }, 1200);
    expect(a.phase).toBe('claim');
    const t = tickMahjong(a, 2500) as MahjongGame;
    expect(t.last).toMatchObject({ seat: 1, type: 'pung' });
  });

  it('a late answer is refused; the deadline passes everyone', () => {
    const a = act(paused(), 0, { type: 'discard', tile: 'p5' }, 1000);
    expect(mahjongWakeAt(a, 3000)).toBe(11000);
    expect(applyMahjong(a, 1, { type: 'pung' }, 11000)).toBeNull();
    expect(applyMahjong(a, 1, { type: 'pung' }, 20000)).toBeNull();
    const t = tickMahjong(a, 11000) as MahjongGame;
    expect(t.phase).toBe('play');
    expect(t.seat[1].melds).toHaveLength(0);
    // Solo (no pause) too: an answer after the deadline never counts.
    const solo = act(setup('northeast', hands, wall, free), 0, { type: 'discard', tile: 'p5' }, 1000);
    expect(applyMahjong(solo, 1, { type: 'pung' }, 10999)).not.toBeNull();
    expect(applyMahjong(solo, 1, { type: 'pung' }, 11000)).toBeNull();
  });

  it('a call deals from the CSPRNG, never the seeded shuffle', () => {
    const rules = normalizeRules({ preset: 'northeast' }, 4);
    const games = Array.from({ length: 4 }, () => newGame({ id: 'g', seed: 'same', rules, seats: 4, now: 0, secure_wall: true }) as MahjongGame);
    const seeded = newGame({ id: 'g', seed: 'same', rules, seats: 4, now: 0 }) as MahjongGame;
    const walls = new Set(games.map((g) => g.seat.map((s) => s.hand.join('')).join('|') + g.wall.join('')));
    expect(walls.size).toBe(4); // the same seed, four different deals
    for (const g of games) {
      expect(g.secure_wall).toBe(true);
      expect(g.wall.join('')).not.toBe(seeded.wall.join(''));
      expect(tileTotal(g)).toBe(136);
      expect(sortTiles(g.seat.flatMap((s) => s.hand).concat(g.wall))).toEqual(sortTiles(buildTiles(rules)));
    }
    // The next hand is dealt the same way.
    const done = { ...games[0], phase: 'over' as const, result: { outcome: 'draw' as const, wins: [], deltas: [0, 0, 0, 0], hands: [], ready_at_draw: [] } };
    const next = applyMahjong(done, 0, { type: 'next_hand' }, 0) as MahjongGame;
    expect(next.hand_no).toBe(2);
    expect(next.wall.join('')).not.toBe(shuffle(buildTiles(rules), 'same:2').slice(4 * 13 + 1).join(''));
  });
});

describe('kongs', () => {
  const free: Partial<MahjongRules> = { min_fan: 0, open_required: false, need_terminal: false, min_suits: 0, need_pung: false };

  it('a hidden kong draws a replacement from the back (杠上开花 if it wins)', () => {
    let g = setup('northeast', ['m1 m1 m1 m1 m2 m3 m4 p5 p6 p7 s2 s2 z1 z1', pad, pad, pad], 'z7 z6 z5 m5', free);
    expect(turnOptions(g, 0)?.kongs).toEqual(['m1']);
    g = act(g, 0, { type: 'kong', tile: 'm1' });
    expect(g.seat[0].melds[0]).toMatchObject({ type: 'kong', concealed: true });
    expect(g.seat[0].drawn).toBe('m5'); // from the back
    expect(g.after_kong).toBe(true);
    expect(g.wall).toEqual(['z7', 'z6', 'z5']);
    // A hidden kong's tiles are not shown to the others.
    expect(viewFor(g, [1]).seat[0].melds[0].tiles).toEqual([]);
    expect(viewFor(g, [0]).seat[0].melds[0].tiles).toEqual(['m1', 'm1', 'm1', 'm1']);
  });

  it('an added kong can be robbed (抢杠胡)', () => {
    const hands = ['m5 m6 m7 p5 p6 p7 s2 s2 z1 z1 m4', 'm2 m3 p1 p2 p3 s5 s6 s7 s8 s8 z3 z3 z3', pad, pad];
    let g = setup('northeast', hands, 'z7 z6 z5 m5', free);
    g.seat[0].melds = [{ type: 'pung', tiles: ['m4', 'm4', 'm4'], concealed: false, from: 2, claimed: 'm4' }];
    g.seat[0].drawn = 'm4';
    g = act(g, 0, { type: 'kong', tile: 'm4' });
    expect(g.phase).toBe('claim');
    expect(g.claim).toMatchObject({ tile: 'm4', rob: true });
    expect(g.claim?.options[1]).toEqual({ win: true, pung: false, kong: false, chows: [] });
    g = act(g, 1, { type: 'win' });
    expect(g.wins[0].score.items.map((i) => i.id)).toContain('rob_kong');
    expect(g.seat[0].melds[0].type).toBe('pung');
  });

  it('kongs are paid at once in Sichuan (刮风下雨)', () => {
    let g = setup('sichuan', ['p1 p1 p1 p1 p2 p3 p4 p5 p6 s2 s2 s3 s4 s5', 'p7 p8 s5 s6 s7 s8 s8 s9 s9 s9 s1 s1 s1', 'p7 p8 s5 s6 s7 s8 s8 s9 s9 s9 s1 s1 s1', 'p7 p8 s5 s6 s7 s8 s8 s9 s9 s9 s1 s1 s1'], 's3 s4 s4 s4 p9', {});
    g.seat.forEach((s) => (s.void_suit = 'm'));
    g = act(g, 0, { type: 'kong', tile: 'p1' });
    expect(g.hand_deltas).toEqual([6, -2, -2, -2]);
    expect(g.seat.map((s) => s.score)).toEqual([6, -2, -2, -2]);
  });
});

describe('dealing, flowers and the end of a hand', () => {
  it('deals 13 each and 14 to the dealer; flowers are set aside and replaced', () => {
    for (let i = 0; i < 20; i++) {
      const g = newGame({ id: 'g', seed: `f${i}`, rules: normalizeRules({ preset: 'cantonese' }), seats: 4, now: 0 }) as MahjongGame;
      expect(g.seat.map((s) => s.hand.length)).toEqual([14, 13, 13, 13]);
      for (const s of g.seat) expect(s.hand.some((t) => t[0] === 'f')).toBe(false);
      expect(tileTotal(g)).toBe(144);
      expect(g.seat[0].drawn).not.toBeNull();
    }
    const flowered = Array.from({ length: 20 }, (_, i) => newGame({ id: 'g', seed: `f${i}`, rules: normalizeRules({ preset: 'cantonese' }), seats: 4, now: 0 }) as MahjongGame);
    expect(flowered.some((g) => g.seat.some((s) => s.flowers.length > 0))).toBe(true);
  });

  it('the same seed deals the same game; another seed another', () => {
    const a = newGame({ id: 'g', seed: 'same', rules: normalizeRules({}), seats: 4, now: 0 }) as MahjongGame;
    const b = newGame({ id: 'g', seed: 'same', rules: normalizeRules({}), seats: 4, now: 0 }) as MahjongGame;
    const c = newGame({ id: 'g', seed: 'other', rules: normalizeRules({}), seats: 4, now: 0 }) as MahjongGame;
    expect(digestMahjong(a)).toBe(digestMahjong(b));
    expect(digestMahjong(a)).not.toBe(digestMahjong(c));
  });

  it('an empty wall is a draw; the dealer keeps the deal (连庄) or passes it on', () => {
    const hands = ['m1 m4 m7 p2 p5 p8 s3 s6 s9 z1 z2 z3 z4 z5', 'm2 m5 m8 p3 p6 p9 s1 s4 s7 z1 z2 z3 z4', 'm2 m5 m8 p3 p6 p9 s1 s4 s7 z5 z6 z7 z7', 'm3 m6 m9 p1 p4 p7 s2 s5 s8 z5 z6 z6 z7'];
    let g = setup('northeast', hands, '');
    g = act(g, 0, { type: 'discard', tile: 'z5' });
    expect(g.phase).toBe('over');
    expect(g.result?.outcome).toBe('draw');
    const keeps = act(g, 2, { type: 'next_hand' });
    expect(keeps.dealer).toBe(0);
    expect(keeps.streak).toBe(1);
    expect(keeps.hand_no).toBe(2);
    expect(keeps.seat[0].hand).toHaveLength(14);
    const rot = act({ ...g, rules: { ...g.rules, dealer: 'rotate' } }, 1, { type: 'next_hand' });
    expect(rot.dealer).toBe(1);
    expect(rot.rotations).toBe(1);
  });
});

describe('Sichuan: 缺一门 and 血战到底', () => {
  it('everyone drops a suit first; the dropped suit must go first', () => {
    let g = newGame({ id: 'g', seed: 'sc', rules: normalizeRules({ preset: 'sichuan' }), seats: 4, now: 0 }) as MahjongGame;
    expect(g.phase).toBe('void');
    expect(applyMahjong(g, 0, { type: 'discard', tile: g.seat[0].hand[0] }, 0)).toBeNull();
    g = act(g, 1, { type: 'void', suit: 'p' });
    // Others don't see my choice until everyone has chosen.
    expect(viewFor(g, [0]).seat[1].void_suit).toBeNull();
    expect(viewFor(g, [1]).seat[1].void_suit).toBe('p');
    expect(applyMahjong(g, 1, { type: 'void', suit: 'm' }, 0)).toBeNull();
    g = act(g, 0, { type: 'void', suit: 'm' });
    g = act(g, 2, { type: 'void', suit: 's' });
    g = act(g, 3, { type: 'void', suit: 'm' });
    expect(g.phase).toBe('play');
    expect(viewFor(g, [0]).seat[1].void_suit).toBe('p');
    const opts = turnOptions(g, 0)!;
    if (g.seat[0].hand.some((t) => t[0] === 'm')) expect(opts.discards.every((t) => t[0] === 'm')).toBe(true);
  });

  it('a win does not end the hand: the others play on', () => {
    const win3 = 'p1 p2 p3 p4 p5 p6 p7 p8 p9 s2 s2 s2 s5';
    let g = setup('sichuan', ['s5 m1 m2 m3 m4 m5 m6 m7 m8 m9 z0'.replace(' z0', ' m1 m1 m1'), win3, pad.replace(/z\d/g, 'm9'), 'm4 m4 m5 m5 m6 m6 m7 m7 m8 m8 p1 p1 p2'], 'p9 p9 p8 p8 s9 s9 s8 s8');
    g.seat.forEach((s) => (s.void_suit = 'm'));
    g.seat[1].void_suit = 'm';
    g.seat[0].void_suit = 'p';
    g = act(g, 0, { type: 'discard', tile: 's5' });
    g = act(g, 1, { type: 'win' });
    expect(g.seat[1].won).toBe(true);
    expect(g.phase === 'play' || g.phase === 'claim').toBe(true);
    expect(g.turn).toBe(2);
    expect(viewFor(g, [0]).seat[1].won).toBe(true);
  });
});

describe('Harbin: 报听 and the 宝', () => {
  it('declaring 听 sets the 宝 aside; only ready seats see it; the hand is then locked', () => {
    // Seat 0 discards z5 into a ready hand (claimed s1 pung, waiting on s6).
    const hands = ['m2 m3 m4 m6 m7 m8 m9 m9 s5 s7 z5', 'm1 m1 m4 p2 p5 p8 s3 s6 s9 m5 m6 p1 p1', 'm1 m1 m4 p2 p5 p8 s3 s6 s9 m5 m6 p1 p1', 'm1 m1 m4 p2 p5 p8 s3 s6 s9 m5 m6 p1 p1'];
    let g = setup('harbin', hands, 'p3 p4 p6 p7 p9 m8');
    g.seat[0].melds = [{ type: 'pung', tiles: ['s1', 's1', 's1'], concealed: false, from: 2, claimed: 's1' }];
    expect(turnOptions(g, 0)?.ready_discards).toEqual(['z5']);
    expect(applyMahjong(g, 0, { type: 'discard', tile: 'm2', ready: true }, 0)).toBeNull();
    g = act(g, 0, { type: 'discard', tile: 'z5', ready: true });
    expect(g.seat[0].ready).toBe(true);
    expect(g.bao).toBe('m8');
    expect(viewFor(g, [0]).bao).toBe('m8');
    expect(viewFor(g, [1]).bao).toBeNull();
    expect(viewFor(g, [1]).bao_set).toBe(true);
  });
});

describe('hidden information (viewFor)', () => {
  it('never carries the wall, the seed or another hand', () => {
    for (const preset of PRESET_ORDER) {
      let g = newGame({ id: 'g', seed: 'secret-seed-123', rules: normalizeRules({ preset }, 4), seats: 4, now: 0 }) as MahjongGame;
      for (let step = 0; step < 60 && g.phase !== 'over'; step++) {
        for (const me of [[0, 2], [1, 3], [0], [1]]) {
          const v = viewFor(g, me);
          const json = JSON.stringify(v);
          expect(json).not.toContain('secret-seed-123');
          expect('wall' in v).toBe(false);
          expect('seed' in v).toBe(false);
          for (const s of v.seat) {
            if (me.includes(s.seat)) {
              expect(s.hand).toEqual(g.seat[s.seat].hand);
            } else {
              expect(s.hand).toBeNull();
              expect(s.drawn).toBeNull();
              for (const m of s.melds) if (m.concealed) expect(m.tiles).toEqual([]);
            }
          }
          if (v.claim) for (const m of v.claim.mine) expect(me).toContain(m.seat);
          if (v.turn_options) expect(me).toContain(v.turn_options.seat);
          if (!me.some((s) => g.seat[s].ready)) expect(v.bao).toBeNull();
          // Nothing of the wall: the next tiles never appear in the view's own tiles of other seats.
          expect(v.wall_count).toBe(g.wall.length);
        }
        const seat = seatsToAct(g)[0];
        if (seat === undefined) break;
        g = applyMahjong(g, seat, botAction(g, seat) as MahjongAction, 0) as MahjongGame;
      }
    }
  }, 120_000);
});

describe('bots play whole games', () => {
  it('every preset, 2 and 4 seats: legal to the end, tiles conserved, zero-sum', () => {
    for (const preset of PRESET_ORDER) {
      for (const seats of [2, 4]) {
        const rules = normalizeRules({ preset }, seats);
        let g = newGame({ id: 'g', seed: `bot-${preset}-${seats}`, rules, seats, now: 0 }) as MahjongGame;
        const total = buildTiles(rules).length;
        for (let hand = 0; hand < 2; hand++) {
          let guard = 0;
          while (g.phase !== 'over' && guard++ < 600) {
            const seat = seatsToAct(g)[0];
            const a = botAction(g, seat) as MahjongAction;
            expect(a).not.toBeNull();
            g = applyMahjong(g, seat, a, 0) as MahjongGame;
            expect(g).not.toBeNull();
            expect(tileTotal(g)).toBe(total);
          }
          expect(g.phase).toBe('over');
          expect(g.result!.deltas.reduce((x, y) => x + y, 0)).toBe(0);
          g = applyMahjong(g, 0, { type: 'next_hand' }, 0) as MahjongGame;
        }
        expect(g.seat.reduce((x, s) => x + s.score, 0)).toBe(0);
      }
    }
  }, 120_000);

  it('runBots stops at a human seat', () => {
    const g = newGame({ id: 'g', seed: 'h', rules: normalizeRules({}), seats: 4, now: 0 }) as MahjongGame;
    const r = runBots(g, (s) => s !== 0, 0);
    expect(r.steps).toBe(0); // seat 0 deals and must discard first
    const after = applyMahjong(g, 0, botAction(g, 0) as MahjongAction, 0) as MahjongGame;
    const r2 = runBots(after, (s) => s !== 0, 0);
    expect(r2.steps).toBeGreaterThan(0);
    const next = seatsToAct(r2.game);
    expect(r2.game.phase === 'over' || next.includes(0)).toBe(true);
  });
});

describe('parseMahjongAction', () => {
  it('accepts only well-formed actions', () => {
    expect(parseMahjongAction({ type: 'discard', tile: 'm1', ready: true })).toEqual({ type: 'discard', tile: 'm1', ready: true });
    expect(parseMahjongAction({ type: 'discard', tile: 'm0' })).toBeNull();
    expect(parseMahjongAction({ type: 'chow', tiles: ['m1'] })).toBeNull();
    expect(parseMahjongAction({ type: 'chow', tiles: ['m1', 'm2', 'm3'] })).toBeNull();
    expect(parseMahjongAction({ type: 'kong' })).toEqual({ type: 'kong' });
    expect(parseMahjongAction({ type: 'void', suit: 'z' })).toBeNull();
    expect(parseMahjongAction({ type: 'steal' })).toBeNull();
    expect(parseMahjongAction('win')).toBeNull();
    expect(parseMahjongAction({ type: 'pass', extra: 1 })).toEqual({ type: 'pass' });
  });
});
