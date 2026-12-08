import { afterEach, describe, expect, it, vi } from 'vitest';
import { markRejoin, REJOIN_MAX_AGE_MS, requestCallReload, setCallReloadHandler, takeRejoin } from './callReload';

describe('call reload: the rejoin mark', () => {
  afterEach(() => {
    sessionStorage.clear();
    setCallReloadHandler(null);
  });

  it('is taken once, for that call only, with the recording choice', () => {
    markRejoin('c1', true, 1000);
    expect(takeRejoin('c2', 1500)).toBeNull();
    expect(takeRejoin('c1', 1500)).toEqual({ at: 1000, record: true });
    expect(takeRejoin('c1', 1600)).toBeNull();
  });

  it('a stale or broken mark never auto-joins', () => {
    markRejoin('c1', false, 1000);
    expect(takeRejoin('c1', 1000 + REJOIN_MAX_AGE_MS + 1)).toBeNull();
    sessionStorage.setItem('call-rejoin:c1', '{nope');
    expect(takeRejoin('c1', 1000)).toBeNull();
    sessionStorage.setItem('call-rejoin:c1', JSON.stringify({ at: 'x' }));
    expect(takeRejoin('c1', 1000)).toBeNull();
  });

  it('a request goes to the call page’s handler', () => {
    const h = vi.fn();
    setCallReloadHandler(h);
    requestCallReload('activity');
    expect(h).toHaveBeenCalledWith('activity');
  });
});
