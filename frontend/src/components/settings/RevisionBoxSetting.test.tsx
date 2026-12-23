/**
 * Settings → Lessons & homework → "Revision a day" (docs/STUDY_SESSION.md "Today's revision"): 10 / 20 / 30 min / Off,
 * about 20 by default; a choice is cached on the device at once (Home re-reads it), PUT to
 * /api/profile/revision-box and tracked as `settings.revision_box { minutes }`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const analytics = vi.hoisted(() => ({ track: vi.fn(), trackError: vi.fn() }));
vi.mock('../../services/analytics', () => analytics);

import { RevisionBoxSetting } from './RevisionBoxSetting';
import { readRevisionBoxMinutes } from '../../services/revisionBox';

const flush = async () => {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};

describe('RevisionBoxSetting', () => {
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

  const render = () => act(() => root.render(<RevisionBoxSetting />));
  const btn = (m: number) => host.querySelector<HTMLButtonElement>(`[data-testid="revision-box-${m}"]`)!;

  it('offers 10 / 20 / 30 min / Off with about 20 minutes chosen by default', () => {
    render();
    expect([...host.querySelectorAll('[role="radio"]')].map((b) => b.textContent)).toEqual(['10 min', '20 min', '30 min', 'Off']);
    expect(btn(20).getAttribute('aria-checked')).toBe('true');
    expect(host.textContent).toContain('about 20 minutes');
  });

  it('a choice is kept on the device at once, saved to the account and tracked', async () => {
    render();
    await act(async () => btn(10).click());
    await flush();
    expect(readRevisionBoxMinutes()).toBe(10);
    expect(btn(10).getAttribute('aria-checked')).toBe('true');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/profile/revision-box');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({ revision_box_minutes: 10 });
    expect(analytics.track).toHaveBeenCalledWith('settings.revision_box', { minutes: 10 });
  });

  it('Off says each lesson gets its own row again', async () => {
    render();
    await act(async () => btn(0).click());
    await flush();
    expect(readRevisionBoxMinutes()).toBe(0);
    expect(host.textContent).toContain("each lesson's revision is its own row");
  });

  it('a failed save keeps the choice on this device and says so', async () => {
    fetchMock.mockImplementation(async () => new Response('nope', { status: 500 }));
    render();
    await act(async () => btn(30).click());
    await flush();
    expect(readRevisionBoxMinutes()).toBe(30);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Saved on this device');
  });
});
