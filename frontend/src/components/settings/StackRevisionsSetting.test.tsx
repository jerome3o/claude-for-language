/**
 * Settings → Lessons & homework → "Revisions in the homework stack a day" (docs/HOMEWORK.md "Homework stack"): 3 / 5 / 10 / 20 / Off,
 * 5 by default; a choice is cached on the device at once (the stack re-reads it), PUT to /api/profile/stack-revisions
 * and tracked as `settings.stack_revisions { per_day }`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const analytics = vi.hoisted(() => ({ track: vi.fn(), trackError: vi.fn() }));
vi.mock('../../services/analytics', () => analytics);

import { StackRevisionsSetting } from './StackRevisionsSetting';
import { readStackRevisions, writeStackRevisions } from '../../services/stackRevisions';

const flush = async () => {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};

describe('StackRevisionsSetting', () => {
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

  const render = () => act(() => root.render(<StackRevisionsSetting />));
  const btn = (n: number) => host.querySelector<HTMLButtonElement>(`[data-testid="stack-revisions-${n}"]`)!;

  it('offers 3 / 5 / 10 / 20 / Off with 5 chosen by default', () => {
    render();
    expect([...host.querySelectorAll('[role="radio"]')].map((b) => b.textContent)).toEqual(['3', '5', '10', '20', 'Off']);
    expect(btn(5).getAttribute('aria-checked')).toBe('true');
    expect(host.textContent).toContain('Up to 5 exercises a day');
  });

  it('a choice is kept on the device at once, saved to the account and tracked', async () => {
    render();
    await act(async () => btn(10).click());
    await flush();
    expect(readStackRevisions()).toBe(10);
    expect(btn(10).getAttribute('aria-checked')).toBe('true');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/profile/stack-revisions');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({ stack_revisions_a_day: 10 });
    expect(analytics.track).toHaveBeenCalledWith('settings.stack_revisions', { per_day: 10 });
  });

  it('Off says the stack holds homework only', async () => {
    render();
    await act(async () => btn(0).click());
    await flush();
    expect(readStackRevisions()).toBe(0);
    expect(host.textContent).toContain('homework only');
  });

  it('a value from elsewhere that is not a chip still shows as chosen', async () => {
    writeStackRevisions(7);
    render();
    expect(btn(7).getAttribute('aria-checked')).toBe('true');
    // Out-of-range values from a sync are ignored.
    writeStackRevisions(99);
    expect(readStackRevisions()).toBe(7);
  });

  it('a failed save keeps the choice on this device and says so', async () => {
    fetchMock.mockImplementation(async () => new Response('nope', { status: 500 }));
    render();
    await act(async () => btn(3).click());
    await flush();
    expect(readStackRevisions()).toBe(3);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Saved on this device');
  });
});
