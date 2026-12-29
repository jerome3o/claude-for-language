import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UPDATE_WAIT_MS, UnknownAddress } from './UnknownAddress';
import { hidesFeedbackFab } from './fabPosition';
import { checkForUpdateNow } from '../utils/appUpdates';

vi.mock('../utils/appUpdates', () => ({ checkForUpdateNow: vi.fn() }));
const check = vi.mocked(checkForUpdateNow);
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});
const show = async () => {
  await act(async () => {
    root.render(<UnknownAddress />);
    await vi.advanceTimersByTimeAsync(0);
  });
};

describe('an address this copy of the app does not know', () => {
  it('says a newer version is coming, and gives up in the end', async () => {
    check.mockResolvedValue('updating');
    await show();
    expect(host.textContent).toContain('Getting the newest version');
    await act(async () => { await vi.advanceTimersByTimeAsync(UPDATE_WAIT_MS); });
    expect(host.textContent).toContain('There’s no page here');
  });

  it.each(['latest', 'unsupported'] as const)('is never blank: no page here (%s)', async (r) => {
    check.mockResolvedValue(r);
    await show();
    expect(host.textContent).toContain('There’s no page here');
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/');
  });

  it('is never blank when the check fails (offline)', async () => {
    check.mockRejectedValue(new Error('offline'));
    await show();
    expect(host.textContent).toContain('There’s no page here');
  });
});

it('the public pages never carry the feedback button', () => {
  for (const p of ['/maps', '/maps/china', '/name-it', '/name-it/abc', '/play', '/party', '/g']) expect(hidesFeedbackFab(p)).toBe(true);
  for (const p of ['/', '/groups', '/mapsy', '/picture-hunt']) expect(hidesFeedbackFab(p)).toBe(false);
});
