import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { applyMahjong, newGame, normalizeRules, sortTiles, viewFor, type MahjongGame } from '@shared/mahjong';
import { MahjongTable } from './MahjongTable';
import { MahjongLobby } from './MahjongLobby';

vi.mock('./mahjongVoice', () => ({ sayMahjong: vi.fn(async () => true), prefetchMahjongVoice: vi.fn(), prefetchGuideVoice: vi.fn(), readAnnounce: () => false, writeAnnounce: vi.fn(), stopMahjongVoice: vi.fn() }));
vi.mock('../../services/analytics', () => ({ track: vi.fn() }));

/** Seat 0 deals and draws the winning tile: 混一色, a flower, an open kong of East → (1 + 1 + 2) × 2 × 2 = 16 each. */
function won(): MahjongGame {
  const g = newGame({ id: 'g', seed: 's', rules: { ...normalizeRules(null, 4), claim_ms: 0 }, seats: 4, now: 0 })!;
  Object.assign(g.seat[0], { hand: sortTiles('m1 m2 m3 m4 m5 m6 m7 m7 m7 z5 z5'.split(' ')), drawn: 'm6', flowers: ['f1'], melds: [{ type: 'kong', tiles: ['z1', 'z1', 'z1', 'z1'], concealed: false, from: 2, claimed: 'z1' }] });
  return applyMahjong(g, 0, { type: 'win' }, 0)!;
}
const noop = () => {};

let host: HTMLDivElement;
let root: Root;
const show = (ui: ReactElement) => act(async () => root.render(ui));
const $ = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const tap = (id: string) => act(async () => $(id)!.click());

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop }));
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('the money table', () => {
  it('in a call with two hands each: works the money out, says which hand pays, and what it comes to between the two', async () => {
    await show(<MahjongTable view={viewFor(won(), [0, 2])} names={['You', '王老师', 'You', '王老师']} act={noop} nextHand={noop} now={Date.now} inCall />);
    const money = $('mj-money')!;
    expect(money.dataset.each).toBe('16');
    expect([...money.querySelectorAll<HTMLElement>('[data-testid="mj-step"]')].map((e) => e.dataset.id)).toEqual(['base', 'flower_tile', 'wind_kong_open', 'half_flush', 'dealer']);
    expect($('mj-pays')!.textContent).toContain('Each pays 16 块: 王老师’s 南 hand, your 西 hand, 王老师’s 北 hand');
    expect($('mj-totals')!.textContent).toContain('You +32 块');
    expect($('mj-totals')!.textContent).toContain('王老师 -32 块');
  });

  it('solo: no totals between two people; the guide opens on the money and closes back to it', async () => {
    await show(<MahjongTable view={viewFor(won(), [0])} names={['You', '小明', '小红', '小刚']} act={noop} nextHand={noop} now={Date.now} inCall={false} />);
    expect($('mj-money')).not.toBeNull();
    expect($('mj-totals')).toBeNull();
    await tap('mj-open-guide');
    expect($('mj-formula')).not.toBeNull();
    await tap('mj-guide-close');
    expect($('mj-guide')).toBeNull();
    expect($('mj-money')).not.toBeNull();
  });

  it('the lobby survives rules from a newer room (an unknown preset)', async () => {
    const rules = { ...normalizeRules(null, 2), preset: 'from_the_future' as never, variant: '' as const };
    await show(<MahjongLobby seats={2} rules={rules} onChange={noop} onStart={noop} inCall />);
    expect($('mj-lobby')).not.toBeNull();
  });
});
