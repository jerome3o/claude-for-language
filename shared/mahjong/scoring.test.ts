import { describe, expect, it } from 'vitest';
import { presetRules, type MahjongPresetId, type MahjongRules } from './rules';
import { legalWaits, scoreWin, settleWin, type WinInput } from './scoring';
import { kindIndex, sortTiles, type Tile } from './tiles';
import type { Meld } from './types';

const T = (s: string): Tile[] => (s.trim() ? s.trim().split(/\s+/) : []);

function meld(type: Meld['type'], tiles: string, concealed = false): Meld {
  const ts = T(tiles);
  return { type, tiles: ts, concealed, from: concealed ? -1 : 1, claimed: concealed ? null : ts[0] };
}

function win(preset: MahjongPresetId | MahjongRules, concealed: string, winTile: string, opts: Partial<WinInput> = {}): ReturnType<typeof scoreWin> {
  const rules = typeof preset === 'string' ? presetRules(preset) : preset;
  return scoreWin({
    rules,
    concealed: sortTiles(T(concealed)),
    melds: [],
    winTile,
    selfDraw: false,
    robKong: false,
    afterKong: false,
    kongDiscard: false,
    lastTile: false,
    bao: false,
    baoTile: null,
    flowers: [],
    ready: false,
    dealer: false,
    seatWind: 28,
    roundWind: 27,
    voidSuit: null,
    ...opts,
  });
}

const ids = (s: ReturnType<typeof scoreWin>) => (s ? s.items.map((i) => (i.count > 1 ? `${i.id}x${i.count}` : i.id)) : null);

describe('Northeast (东北) requirements', () => {
  // A hand with everything: a claimed set (开门), all three suits (三色全), a 1 / 9 (幺九), a pung (刻子).
  const melds = [meld('chow', 's1 s2 s3')];
  const good = 'm2 m3 m4 m6 m6 m6 p3 p3 p5 p6 p7';

  it('accepts a hand that meets every requirement', () => {
    expect(ids(win('northeast', good, 'p7', { melds }))).toEqual(['hu']);
  });

  it('refuses a hidden hand (开门)', () => {
    expect(win('northeast', `${good} s1 s2 s3`, 'p7')).toBeNull();
  });

  it('refuses a hand missing a suit (三色全)', () => {
    expect(win('northeast', 'm2 m3 m4 m6 m6 m6 m7 m7 m5 m6 m7', 'm7', { melds })).toBeNull();
    expect(win('northeast', 'm2 m3 m4 m6 m6 m6 p3 p3 p5 p6 p7', 'p7', { melds: [meld('chow', 'm1 m2 m3')] })).toBeNull();
  });

  it('refuses a hand without a 1 or 9 (幺九)', () => {
    expect(win('northeast', good, 'p7', { melds: [meld('chow', 's2 s3 s4')] })).toBeNull();
  });

  it('refuses a hand without a pung (刻子) — unless the pair is a dragon pair', () => {
    expect(win('northeast', 'm2 m3 m4 m5 m6 m7 p3 p3 p5 p6 p7', 'p7', { melds })).toBeNull();
    expect(ids(win('northeast', 'm2 m3 m4 m5 m6 m7 z5 z5 p5 p6 p7', 'p7', { melds }))).toEqual(['hu']);
    expect(win({ ...presetRules('northeast'), dragon_pair_counts: false }, 'm2 m3 m4 m5 m6 m7 z5 z5 p5 p6 p7', 'p7', { melds })).toBeNull();
  });

  it('夹胡 when the winning tile is the middle; 自摸, 飘胡, 庄家 double', () => {
    expect(ids(win('northeast', good, 'p6', { melds }))).toEqual(['hu', 'closed_wait']);
    expect(win('northeast', good, 'p6', { melds, selfDraw: true, dealer: true })?.fan).toBe(3);
    const piao = win('northeast', 'm6 m6 m6 p3 p3 p9 p9 p9 s5 s5 s5', 'p9', { melds: [meld('pung', 'm1 m1 m1')] });
    expect(ids(piao)).toEqual(['hu', 'piao']);
    expect(piao?.fan).toBe(2);
  });

  it('caps at the 封顶', () => {
    const s = win({ ...presetRules('northeast'), max_fan: 4 }, 'm6 m6 m6 p3 p3 p9 p9 p9 s5 s5 s5', 'p9', { melds: [meld('pung', 'm1 m1 m1')], selfDraw: true, afterKong: true, lastTile: true, dealer: true });
    expect(ids(s)).toEqual(['hu', 'self_draw', 'piao', 'kong_bloom', 'last_tile', 'dealer']);
    expect(s?.raw_fan).toBe(6);
    expect(s?.fan).toBe(4);
  });

  it('pays: everyone pays a discard win, the discarder double, a dealer pair doubles', () => {
    const score = win('northeast', good, 'p6', { melds })!; // 1 番 → a share of 2
    expect(settleWin(presetRules('northeast'), 4, 0, [1, 2, 3], 1, score, 3)).toEqual([2 * 2 + 2 + 4, -4, -2, -4]);
    expect(settleWin(presetRules('northeast'), 4, 0, [1, 2, 3], -1, score, 0)).toEqual([6, -2, -2, -2]);
  });
});

describe('Harbin (哈尔滨)', () => {
  const melds = [meld('pung', 's1 s1 s1')];
  it('two suits are enough, but 听 must have been declared', () => {
    const hand = 'm2 m3 m4 m6 m7 m8 m9 m9 s5 s6 s7';
    expect(win('harbin', hand, 's7', { melds })).toBeNull();
    expect(ids(win('harbin', hand, 's7', { melds, ready: true }))).toEqual(['hu']);
  });
  it('摸宝: the 宝 stands for the best tile the hand waits on; 宝中宝 when it IS that tile', () => {
    const hand = 'm2 m3 m4 m6 m7 m8 m9 m9 s5 s7 z5';
    // Waiting on s6 only; the drawn 红中 is the 宝.
    const s = win('harbin', hand, 'z5', { melds, ready: true, selfDraw: true, bao: true, baoTile: 'z5' });
    expect(ids(s)).toEqual(['hu', 'self_draw', 'closed_wait', 'mo_bao']);
    expect(s?.win_kind).toBe(kindIndex('s6'));
    const s2 = win('harbin', 'm2 m3 m4 m6 m7 m8 m9 m9 s5 s7 s6', 's6', { melds, ready: true, selfDraw: true, bao: true, baoTile: 's6' });
    expect(ids(s2)).toContain('bao_bao');
  });
});

describe('Sichuan (四川)', () => {
  it('never wins holding the dropped suit (缺一门)', () => {
    const hand = 'm1 m2 m3 p4 p5 p6 p7 p8 p9 p3 p3 p3 s5 s5';
    expect(win('sichuan', hand, 's5', { voidSuit: 'p' })).toBeNull();
    expect(win('sichuan', hand, 's5', { voidSuit: 'm' })).toBeNull();
    expect(ids(win('sichuan', 'p1 p2 p3 p4 p5 p6 p7 p8 p9 p3 p3 s5 s5 s5', 's5', { voidSuit: 'm' }))).toEqual(['hu']);
  });
  it('清一色, 七对, 龙七对, 根, 自摸加底', () => {
    expect(ids(win('sichuan', 'p1 p2 p3 p1 p2 p3 p4 p5 p6 p7 p8 p9 p9 p9', 'p9', { voidSuit: 'm' }))).toEqual(['hu', 'full_flush']);
    expect(ids(win('sichuan', 'p1 p1 p3 p3 p5 p5 p7 p7 s2 s2 s4 s4 s9 s9', 's9', { voidSuit: 'm' }))).toEqual(['hu', 'seven_pairs']);
    const dragon = win('sichuan', 'p1 p1 p1 p1 p5 p5 p7 p7 s2 s2 s4 s4 s9 s9', 's9', { voidSuit: 'm', selfDraw: true });
    expect(ids(dragon)).toEqual(['hu', 'dragon_seven_pairs', 'self_draw_base']);
    const gen = win('sichuan', 'p1 p2 p3 p5 p5 p5 p5 p6 p7 s2 s2 s2 s9 s9', 's9', { voidSuit: 'm' });
    expect(ids(gen)).toEqual(['hu', 'gen']);
  });
  it('a self-draw pays a share plus one from each', () => {
    const s = win('sichuan', 'p1 p2 p3 p4 p5 p6 p7 p8 p9 p3 p3 s5 s5 s5', 's5', { voidSuit: 'm', selfDraw: true })!;
    expect(settleWin(presetRules('sichuan'), 4, 2, [0, 1, 3], -1, s, 0)).toEqual([-2, -2, 6, -2]);
  });
});

describe('Cantonese (广东)', () => {
  it('needs 3 faan', () => {
    expect(win('cantonese', 'm1 m2 m3 p4 p5 p6 s6 s7 s8 m7 m8 m9 z1 z1', 'm9')).toBeNull(); // concealed 1 only
    expect(ids(win('cantonese', 'm1 m2 m3 p4 p5 p6 s6 s7 s8 m7 m8 m9 m5 m5', 'm9', { selfDraw: true }))).toEqual(['all_chows', 'self_draw', 'concealed_hand', 'no_flowers']);
  });
  it('limit and big hands', () => {
    expect(win('cantonese', 'm1 m9 p1 p9 s1 s9 z1 z2 z3 z4 z5 z6 z7 z7', 'z7')?.items[0].id).toBe('thirteen_orphans');
    expect(ids(win('cantonese', 'z5 z5 z5 z6 z6 z6 z7 z7 z7 m2 m3 m4 p9 p9', 'p9'))).toContain('big_dragons');
    expect(win('cantonese', 'm1 m2 m3 m4 m5 m6 m7 m8 m9 m2 m2 m2 m5 m5', 'm5')?.fan).toBe(9); // 清一色 7 + 门前清 1 + 无花 1
  });
  it('pays: the discarder pays double, a self-draw everyone', () => {
    const s = win('cantonese', 'm1 m2 m3 p4 p5 p6 s6 s7 s8 m7 m8 m9 m5 m5', 'm9', { selfDraw: true })!; // 4 faan → 16
    expect(settleWin(presetRules('cantonese'), 4, 0, [1, 2, 3], 2, s, 0)).toEqual([32, 0, -32, 0]);
    expect(settleWin(presetRules('cantonese'), 4, 0, [1, 2, 3], -1, s, 0)).toEqual([48, -16, -16, -16]);
  });
});

describe('Guobiao (国标, simplified)', () => {
  it('needs 8 points, flowers not counted', () => {
    expect(win('guobiao', 'm1 m2 m3 p4 p5 p6 s6 s7 s8 m7 m8 m9 m5 m5', 'm9', { flowers: ['f1', 'f2', 'f3'] })).toBeNull();
    const s = win('guobiao', 'm1 m2 m3 m4 m5 m6 m7 m8 m9 p2 p3 p4 s5 s5', 'm9');
    expect(ids(s)).toEqual(['pure_straight', 'concealed_hand', 'all_chows']);
    expect(s?.fan).toBe(20);
  });
  it('big hands: thirteen orphans 88, seven pairs 24, full flush', () => {
    expect(win('guobiao', 'm1 m9 p1 p9 s1 s9 z1 z2 z3 z4 z5 z6 z7 z7', 'z7')?.fan).toBe(88);
    expect(ids(win('guobiao', 'm1 m1 m3 m3 p2 p2 p4 p4 s5 s5 z1 z1 z7 z7', 'z7'))).toEqual(['seven_pairs']);
    expect(ids(win('guobiao', 'm1 m1 m1 m2 m3 m4 m5 m6 m7 m8 m9 m9 m9 m5', 'm5'))).toContain('nine_gates');
  });
  it('pays points + 8 from the discarder, 8 from the others', () => {
    const s = win('guobiao', 'm1 m2 m3 m4 m5 m6 m7 m8 m9 p2 p3 p4 s5 s5', 'm9')!;
    expect(settleWin(presetRules('guobiao'), 4, 0, [1, 2, 3], 1, s, 0)).toEqual([28 + 16, -28, -8, -8]);
    expect(settleWin(presetRules('guobiao'), 2, 0, [1], -1, s, 0)).toEqual([28, -28]);
  });
});

describe('two-player (二人麻将)', () => {
  it('万 and honours only: a half flush and a dragon pung reach 8', () => {
    const s = win('twoplayer', 'm1 m2 m3 m4 m5 m6 m7 m8 m9 z5 z5 z5 z1 z1', 'z1');
    expect(s).not.toBeNull();
    expect(ids(s)).toEqual(['pure_straight', 'half_flush', 'dragon_pung', 'concealed_hand', 'single_wait']);
  });
});

describe('legal waits', () => {
  it('lists only the waits that would be a legal win', () => {
    const base = {
      rules: presetRules('northeast'), melds: [meld('chow', 's1 s2 s3')], selfDraw: false, robKong: false, afterKong: false, kongDiscard: false, lastTile: false,
      bao: false, baoTile: null, flowers: [], ready: false, dealer: false, seatWind: 28, roundWind: 27, voidSuit: null,
    };
    // Waits on p4 / p7 by shape; both legal.
    expect(legalWaits(base, T('m2 m3 m4 m6 m6 m6 p3 p3 p5 p6'))).toEqual([kindIndex('p4'), kindIndex('p7')]);
    // Hidden hand (no meld): nothing is legal in the Northeast.
    expect(legalWaits({ ...base, melds: [] }, T('m2 m3 m4 m6 m6 m6 p3 p3 p5 p6 s1 s2 s3'))).toEqual([]);
  });
});
