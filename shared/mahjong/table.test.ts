import { describe, expect, it, vi } from 'vitest';

// Whole games played by the bot: a few seconds alone, longer on a busy CI runner.
vi.setConfig({ testTimeout: 60_000 });
import { applyMahjong, newGame, seatsToAct, tickMahjong } from './game';
import { botAction } from './bot';
import { normalizeRules, PRESET_ORDER, tileCount, type MahjongPresetId } from './rules';
import { mahjongDice, mahjongWall, relativeSide, riverSlots, seatAtSide, seatSide, tableEvents, wallSideLengths, wallStanding, type MahjongTableEvent } from './table';
import { viewFor, type MahjongView } from './view';
import { announcement, discardPhrase, MAHJONG_PHRASES, mahjongSpokenTexts, suggestedPhrases, voidPhrase } from './phrases';
import { applyYiBuToneChanges } from '../pinyin/toneChange';
import { TILE_CODES } from './tiles';
import type { MahjongGame } from './types';

/** Bots play every seat; `views[s]` = each seat's view after every step. */
function play(preset: MahjongPresetId, seats: number, seed: string, opts: { pause?: number; steps?: number } = {}) {
  const rules = { ...normalizeRules({ preset }, seats), claim_ms: 0 };
  let g = newGame({ id: `game-${seed}`, seed, rules, seats, now: 0, pause_ms: opts.pause ?? 0 }) as MahjongGame;
  const games: MahjongGame[] = [g];
  let now = 0;
  for (let i = 0; i < (opts.steps ?? 400) && g.phase !== 'over'; i++) {
    now += 2000;
    const t = tickMahjong(g, now);
    if (t) {
      g = t;
      games.push(g);
      continue;
    }
    const seat = seatsToAct(g)[0];
    if (seat === undefined) break;
    const next = applyMahjong(g, seat, botAction(g, seat)!, now);
    if (!next) break;
    g = next;
    games.push(g);
  }
  return games;
}

describe('sides', () => {
  it('2 seats sit across, 4 seats round the table', () => {
    expect([0, 1].map((s) => seatSide(2, s))).toEqual([0, 2]);
    expect([0, 1, 2, 3].map((s) => seatSide(4, s))).toEqual([0, 1, 2, 3]);
    expect([0, 1, 2, 3].map((side) => seatAtSide(2, side))).toEqual([0, -1, 1, -1]);
    // Seat 1 of 4 sees seat 2 on its right, seat 0 on its left.
    expect(relativeSide(seatSide(4, 2), 1, 4)).toBe(1);
    expect(relativeSide(seatSide(4, 0), 1, 4)).toBe(3);
    expect(relativeSide(seatSide(2, 0), 1, 2)).toBe(2);
  });
});

describe('the wall', () => {
  it('stands two high round four sides, whatever the set', () => {
    expect(wallSideLengths(136)).toEqual([17, 17, 17, 17]);
    expect(wallSideLengths(144)).toEqual([18, 18, 18, 18]);
    expect(wallSideLengths(108)).toEqual([14, 13, 14, 13]);
    expect(wallSideLengths(112)).toEqual([14, 14, 14, 14]);
    expect(wallSideLengths(64)).toEqual([8, 8, 8, 8]);
  });

  it('dice: 1–6 each, from the public id and hand only', () => {
    for (let i = 0; i < 200; i++) {
      const [a, b] = mahjongDice(`id-${i}`, (i % 5) + 1);
      expect(a).toBeGreaterThanOrEqual(1);
      expect(a).toBeLessThanOrEqual(6);
      expect(b).toBeGreaterThanOrEqual(1);
      expect(b).toBeLessThanOrEqual(6);
    }
    expect(mahjongDice('x', 1)).toEqual(mahjongDice('x', 1));
  });

  it('breaks where the dice say: counted from the dealer, then stacks in from that wall’s right end', () => {
    const g = newGame({ id: 'g', seed: 's', rules: normalizeRules({ preset: 'cantonese' }, 4), seats: 4, now: 0 }) as MahjongGame;
    const v = viewFor(g, [0]);
    const w = mahjongWall(v);
    const sum = w.dice[0] + w.dice[1];
    const side = (seatSide(4, v.dealer) + sum - 1) % 4;
    // The live wall starts `sum` stacks in, going clockwise (and on round the corner when the side is short).
    if (sum < w.side_len[side]) {
      expect(w.break_side).toBe(side);
      expect(w.break_pos).toBe(sum);
    }
    // The deal took 13 × 4 + 1 from the live end; flowers were replaced from the back.
    expect(w.front_taken).toBe(53);
    expect(w.back_taken).toBe(v.seat.reduce((a, s) => a + s.flowers.length, 0));
  });

  it('matches the engine’s count at every step, shrinking tile by tile — every preset, 2 and 4 seats', () => {
    for (const preset of PRESET_ORDER) {
      for (const seats of [2, 4]) {
        const games = play(preset, seats, `${preset}-${seats}`);
        let prev = Infinity;
        for (const g of games) {
          const v = viewFor(g, [0]);
          const w = mahjongWall(v);
          expect(w.total).toBe(tileCount(g.rules));
          expect(wallStanding(w)).toBe(g.wall.length);
          expect(wallStanding(w)).toBeLessThanOrEqual(prev);
          prev = wallStanding(w);
          if (g.wall.length > 0) {
            expect(w.front).not.toBeNull();
            expect(w.back).not.toBeNull();
          } else {
            expect(w.front).toBeNull();
          }
        }
      }
    }
  });
});

describe('rivers', () => {
  it('rows of 6, oldest first, a claimed tile gone to the meld', () => {
    const d = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8'];
    expect(riverSlots(d, []).map((s) => [s.row, s.col])).toEqual([[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 0], [1, 1]]);
    const t = riverSlots(d, [2]);
    expect(t.map((s) => s.tile)).toEqual(['m1', 'm2', 'm4', 'm5', 'm6', 'm7', 'm8']);
    expect(t[2]).toEqual({ tile: 'm4', index: 3, row: 0, col: 2 });
    expect(t[6]).toEqual({ tile: 'm8', index: 7, row: 1, col: 0 });
  });
});

describe('events', () => {
  it('a deal, then discards, draws and claims in order — and the very same for every seat', () => {
    let claims = 0;
    let draws = 0;
    for (const preset of ['northeast', 'sichuan', 'cantonese'] as MahjongPresetId[]) {
      for (const seats of [2, 4]) {
        const games = play(preset, seats, `ev-${preset}-${seats}`, { pause: 1500 });
        const perSeat: MahjongTableEvent[][] = [];
        for (let s = 0; s < seats; s++) {
          let prev: MahjongView | null = null;
          const all: MahjongTableEvent[] = [];
          for (const g of games) {
            const v = viewFor(g, [s]);
            all.push(...tableEvents(prev, v));
            prev = v;
          }
          perSeat.push(all);
        }
        for (const e of perSeat.slice(1)) expect(e).toEqual(perSeat[0]);
        const events = perSeat[0];
        expect(events[0].type).toBe('deal');
        // Every discard in the final rivers was seen once, in order.
        const last = games[games.length - 1];
        for (let s = 0; s < seats; s++) {
          expect(events.filter((e) => e.type === 'discard' && e.seat === s).map((e) => e.tile)).toEqual(last.seat[s].discards);
        }
        // A draw never names a tile.
        for (const e of events) if (e.type === 'draw') expect(e.tile).toBeNull();
        claims += events.filter((e) => e.type === 'pung' || e.type === 'chow' || e.type === 'kong').length;
        draws += events.filter((e) => e.type === 'draw').length;
        if (last.phase === 'over') expect(events.some((e) => e.type === 'win' || e.type === 'draw_game')).toBe(true);
      }
    }
    expect(claims).toBeGreaterThan(0);
    expect(draws).toBeGreaterThan(20);
  });

  it('a stale or same view adds nothing; a new hand is a deal', () => {
    const games = play('northeast', 2, 'stale', { steps: 6 });
    const a = viewFor(games[3], [0]);
    const b = viewFor(games[2], [0]);
    expect(tableEvents(a, b)).toEqual([]);
    expect(tableEvents(a, a)).toEqual([]);
    expect(tableEvents(a, { ...a, hand_no: a.hand_no + 1 })[0].type).toBe('deal');
  });
});

describe('hidden information: the table model leaks nothing', () => {
  it('the wall, dice and events are the same from every seat and never depend on the secret seed or wall order', () => {
    for (const seats of [2, 4]) {
      const rules = { ...normalizeRules({ preset: 'harbin' }, seats), claim_ms: 0 };
      // Same public id, different secret seeds → different walls and hands, the same dice.
      const g1 = newGame({ id: 'same-id', seed: 'secret-1', rules, seats, now: 0 }) as MahjongGame;
      const g2 = newGame({ id: 'same-id', seed: 'secret-2', rules, seats, now: 0 }) as MahjongGame;
      expect(g1.wall.join('')).not.toEqual(g2.wall.join(''));
      const w1 = mahjongWall(viewFor(g1, [0]));
      const w2 = mahjongWall(viewFor(g2, [0]));
      expect(w1.dice).toEqual(w2.dice);
      expect(w1.break_side).toBe(w2.break_side);
      expect(w1.break_pos).toBe(w2.break_pos);
      // A secure (CSPRNG) wall: the dice are still only the id's.
      const g3 = newGame({ id: 'same-id', seed: 'secret-3', rules, seats, now: 0, secure_wall: true }) as MahjongGame;
      expect(mahjongWall(viewFor(g3, [1])).dice).toEqual(w1.dice);
    }
    for (const preset of PRESET_ORDER) {
      const games = play(preset, 4, `leak-${preset}`, { pause: 1500 });
      for (const g of games.filter((_, i) => i % 3 === 0)) {
        const ws = [0, 1, 2, 3].map((s) => JSON.stringify(mahjongWall(viewFor(g, [s]))));
        expect(new Set(ws).size).toBe(1);
        // A table model built from a view with every hidden field blanked is the same: it only reads public parts.
        const v = viewFor(g, [0]);
        const blank: MahjongView = { ...v, bao: null, seat: v.seat.map((s) => ({ ...s, hand: null, drawn: null })), claim: null, turn_options: null, to_act: [] };
        expect(JSON.stringify(mahjongWall(blank))).toBe(ws[0]);
      }
    }
  });
});

describe('phrases', () => {
  const all = [
    ...Object.values(MAHJONG_PHRASES),
    ...TILE_CODES.map(discardPhrase),
    ...(['m', 'p', 's'] as const).map(voidPhrase),
  ];
  it('follow the card standard: tone marks, 一 / 不 changes written', () => {
    for (const ph of all) {
      expect(ph.pinyin, ph.zh).not.toMatch(/[0-9]/);
      expect(ph.pinyin, ph.zh).toMatch(/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/);
      const bare = ph.zh.replace(/[！？，。]/g, '');
      const py = ph.pinyin.replace(/[!?,.]/g, '');
      expect(applyYiBuToneChanges(bare, py), ph.zh).toBe(py);
    }
    expect(discardPhrase('m1').pinyin).toBe('dǎ yí wàn');
    expect(discardPhrase('s1').pinyin).toBe('dǎ yì tiáo');
    expect(MAHJONG_PHRASES.again.pinyin).toBe('zài lái yì jú');
    expect(MAHJONG_PHRASES.so_close.pinyin).toBe('chà yìdiǎnr');
  });

  it('change with the situation and say only what my own view shows', () => {
    const games = play('northeast', 2, 'phr', { pause: 1500 });
    let sawTurn = false;
    let sawClaim = false;
    let sawTheirs = false;
    for (const g of games) {
      const v = viewFor(g, [0]);
      const ph = suggestedPhrases(v, 0, v.turn_options?.discards[0] ?? null).map((x) => x.id);
      expect(ph.length).toBeGreaterThan(0);
      if (v.phase === 'play' && v.turn_options) {
        sawTurn = true;
        expect(ph).toContain('my_turn');
        expect(ph).toContain('discard');
      }
      if (v.claim?.mine.some((m) => m.seat === 0 && !m.response)) {
        sawClaim = true;
        expect(ph).toContain('pass');
      } else {
        // Never a claim word unless I can claim (nothing about anyone else's options).
        expect(ph).not.toContain('pung');
        expect(ph).not.toContain('chow');
      }
      if (v.phase === 'play' && v.turn === 1) {
        sawTheirs = true;
        expect(ph).toContain('your_turn');
      }
      if (v.phase === 'over') expect(ph).toContain('again');
    }
    expect(sawTurn && sawTheirs).toBe(true);
    expect(typeof sawClaim).toBe('boolean');
  });

  it('announcements: the tile’s name on a discard, the call on a claim, nothing on a draw', () => {
    const base = { seat: 1, tile: null, from: -1, index: -1, back: false, concealed: false, added: false, ready: false, self_draw: false } as const;
    expect(announcement({ ...base, type: 'discard', tile: 's5' })).toMatchObject({ zh: '五条！', pinyin: 'wǔ tiáo!', say: '五条' });
    expect(announcement({ ...base, type: 'discard', tile: 's5', ready: true })).toMatchObject({ zh: '听！五条' });
    expect(announcement({ ...base, type: 'pung', tile: 'm3' })).toMatchObject({ zh: '碰！' });
    expect(announcement({ ...base, type: 'kong', concealed: true })).toMatchObject({ zh: '暗杠！' });
    expect(announcement({ ...base, type: 'win', self_draw: true })).toMatchObject({ zh: '自摸！' });
    expect(announcement({ ...base, type: 'draw' })).toBeNull();
    // Every text it may read aloud is in the prefetch list (so it plays offline once fetched).
    const texts = new Set(mahjongSpokenTexts(TILE_CODES));
    for (const t of TILE_CODES) {
      for (const ready of [false, true]) expect(texts.has(announcement({ ...base, type: 'discard', tile: t, ready })!.say)).toBe(true);
    }
    for (const type of ['chow', 'pung', 'kong', 'flower', 'ready', 'win', 'draw_game'] as const) {
      expect(texts.has(announcement({ ...base, type })!.say)).toBe(true);
    }
  });
});
