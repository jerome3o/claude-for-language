/**
 * Settings → Study → "🎯 Mini goal" (docs/STUDY_SESSION.md "Mini goals"): 10 / 20 / 30 / Off, 20 by default; a choice is
 * cached on the device at once, PUT to /api/profile/mini-goal and tracked as `settings.mini_goal { chunk }`. And the
 * device's milestone mark: each milestone once a study day.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const analytics = vi.hoisted(() => ({ track: vi.fn(), trackError: vi.fn() }));
vi.mock('../../services/analytics', () => analytics);

import { MiniGoalSetting } from './MiniGoalSetting';
import { claimMiniGoal, readMiniGoal, writeMiniGoal } from '../../services/miniGoal';

const flush = async () => {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};

describe('MiniGoalSetting', () => {
  let host: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    analytics.track.mockClear();
    fetchMock = vi.fn(async (_url: string, init?: RequestInit) => new Response(String(init?.body ?? '{}'), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  const render = () => act(() => root.render(<MiniGoalSetting />));
  const btn = (n: number) => host.querySelector<HTMLButtonElement>(`[data-testid="mini-goal-${n}"]`)!;

  it('offers 10 / 20 / 30 / Off with 20 chosen by default', () => {
    render();
    expect([...host.querySelectorAll('[role="radio"]')].map((b) => b.textContent)).toEqual(['10', '20', '30', 'Off']);
    expect(btn(20).getAttribute('aria-checked')).toBe('true');
    expect(host.textContent).toContain('every 20 cards');
  });

  it('a choice is kept on the device at once, saved to the account and tracked', async () => {
    render();
    await act(async () => btn(10).click());
    await flush();
    expect(readMiniGoal()).toBe(10);
    expect(btn(10).getAttribute('aria-checked')).toBe('true');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/profile/mini-goal');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({ mini_goal: 10 });
    expect(analytics.track).toHaveBeenCalledWith('settings.mini_goal', { chunk: 10 });
  });

  it('Off says there are none; values that are not choices are ignored', async () => {
    render();
    await act(async () => btn(0).click());
    await flush();
    expect(readMiniGoal()).toBe(0);
    expect(host.textContent).toContain('No mini goals');
    writeMiniGoal(15);
    expect(readMiniGoal()).toBe(0);
  });

  it('a failed save keeps the choice on this device and says so', async () => {
    fetchMock.mockImplementation(async () => new Response('nope', { status: 500 }));
    render();
    await act(async () => btn(30).click());
    await flush();
    expect(readMiniGoal()).toBe(30);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Saved on this device');
  });
});

describe('claimMiniGoal', () => {
  beforeEach(() => localStorage.clear());

  it('claims a milestone once a study day', () => {
    const noon = new Date(2026, 11, 19, 12).getTime();
    expect(claimMiniGoal(18, 19, 20, noon)).toBeNull();
    expect(claimMiniGoal(19, 20, 20, noon)).toBe(20);
    // Undo, then the same rating: not again.
    expect(claimMiniGoal(19, 20, 20, noon)).toBeNull();
    expect(claimMiniGoal(39, 40, 20, noon)).toBe(40);
    // The next study day starts over.
    const tomorrow = new Date(2026, 11, 20, 12).getTime();
    expect(claimMiniGoal(19, 20, 20, tomorrow)).toBe(20);
  });
});
