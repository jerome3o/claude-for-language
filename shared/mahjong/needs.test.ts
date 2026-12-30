import { describe, expect, it } from 'vitest';
import { newGame, turnOptions } from './game';
import { seatNeeds, whyNoWin, winNeeds, type NeedsHand } from './needs';
import { normalizeRules, presetRules, type MahjongPresetId } from './rules';
import { sortTiles, type Tile } from './tiles';
import type { MahjongGame } from './types';
import { viewFor } from './view';

const T = (s: string): Tile[] => sortTiles(s.split(' '));
/** A real lesson hand (Dec 2026): 88万 345条 中中中, a kong of 发 and a run of 万. Complete, but no 筒. */
function table(preset: MahjongPresetId, hand = 'm8 m8 s3 s4 s5 z5 z5 z5', drawn: Tile | null = 's5'): MahjongGame {
  const g = newGame({ id: 'g', seed: 's', rules: { ...normalizeRules(presetRules(preset), 2), claim_ms: 0 }, seats: 2, now: 0 })!;
  Object.assign(g, { phase: 'play', turn: 0, claim: null });
  Object.assign(g.seat[0], {
    hand: T(hand), drawn,
    melds: [
      { type: 'kong', tiles: ['z6', 'z6', 'z6', 'z6'], concealed: false, from: 1, claimed: 'z6' },
      { type: 'chow', tiles: ['m7', 'm8', 'm9'], concealed: false, from: 1, claimed: 'm8' },
    ],
  });
  return g;
}
const at = (g: MahjongGame) => seatNeeds(viewFor(g, [0]), 0);
const hand = (preset: MahjongPresetId, tiles: string, more: Partial<NeedsHand> = {}): NeedsHand => ({ rules: presetRules(preset), hand: T(tiles), melds: [], ready: false, void_suit: null, ...more });

describe('why there is no 胡 button', () => {
  it('strict Northeast: a full hand without 筒 says which rule stops it', () => {
    const g = table('northeast');
    expect(turnOptions(g, 0)!.win).toBe(false);
    const n = at(g);
    expect(n.blocked).toBe('A full hand, but 东北老规矩 also needs 三色全 sān sè quán: all three suits (no 筒).');
    expect(n.needs.map((x) => `${x.id}${x.ok ? '+' : '-'}`)).toEqual(['open+', 'terminal+', 'suits-', 'pung+']);
  });

  it('the default table: the same hand wins, and there is nothing to list', () => {
    const g = table('northeast_money');
    expect(turnOptions(g, 0)!.win).toBe(true);
    expect(at(g)).toEqual({ needs: [], blocked: null });
  });

  it('a hand that is not full only has its checklist', () => {
    const n = at(table('northeast', 'm8 m8 s3 s4 s6 z5 z5 z5', 's6'));
    expect(n.blocked).toBeNull();
    expect(n.needs).toHaveLength(4);
  });

  it('says it for a tile someone throws, too, and never about the other player', () => {
    const g = table('northeast', 'm8 m8 s3 s4 z5 z5 z5', null);
    Object.assign(g, { phase: 'claim', turn: 1, claim: { tile: 's5', from: 1, rob: false, deadline: 0, until: 0, options: [null, null], responses: [null, null] } });
    expect(at(g).blocked).toContain('三色全');
    expect(seatNeeds(viewFor(g, [0]), 1)).toEqual({ needs: [], blocked: null });
  });

  it('too few points, a suit still held, 听 not said', () => {
    expect(whyNoWin(hand('cantonese', 'm1 m2 m3 m4 m5 m6 p2 p3 p4 s7 s8 s9 z1 z1'))!.map((n) => n.id)).toEqual(['fan']);
    expect(whyNoWin(hand('sichuan', 'm1 m2 m3 m4 m5 m6 p2 p3 p4 p7 p8 p9 p1 p1', { void_suit: 'm' }))![0]).toMatchObject({ id: 'void', detail: 'you hold 万' });
    expect(winNeeds(hand('harbin', 'm1 m2 m3 p4 p5 p6'))[0]).toMatchObject({ id: 'ready', ok: false });
  });

  it('a pung is one the full hand really has: 3-3-3-4-5 read as a pair and a run is none', () => {
    const need = (tiles: string) => winNeeds(hand('northeast', tiles)).find((n) => n.id === 'pung')!.ok;
    expect(need('m3 m3 m3 m4 m5 p1 p2 p3 s1 s2 s3 s4 s5 s6')).toBe(false);
    expect(need('m3 m3 m3 m4 m5 p1 p2 p3 s1 s2 s3 z7 z7')).toBe(true);
  });
});
