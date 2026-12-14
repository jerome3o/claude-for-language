import { describe, expect, it } from 'vitest';
import { API_BASE } from '../api/client';
import { blockedRequests, isProductionHost, isRefusedByGuard } from '@shared/testing/networkGuard';

/**
 * Unit tests never reach the production API (shared/testing/networkGuard.ts): PR Checks runs them with
 * VITE_API_URL = production, and an unmocked fetch used to send real requests from the CI runner.
 */
describe('unit tests and the network', () => {
  it('the API base is local in tests, whatever VITE_API_URL the shell exports', () => {
    expect(API_BASE).toBe('');
  });

  it('a fetch to production fails at once, as offline, and is recorded', async () => {
    const url = 'https://chinese-learning-api.jeromeswannack.workers.dev/api/instant-feedback';
    await expect(fetch(url, { method: 'POST' })).rejects.toThrow(TypeError);
    await expect(fetch('/api/notes/n1/audio')).rejects.toThrow(/never reach the network/);
    expect(blockedRequests()).toContain(url);
  });

  it('knows our production hosts', () => {
    for (const h of ['api.jeromelanguage.com', 'zh.jeromelanguage.com', 'jeromelanguage.com', 'chinese-learning-api.jeromeswannack.workers.dev', 'chinese-learning-2x9.pages.dev', 'API.JEROMELANGUAGE.COM.']) {
      expect(isProductionHost(h)).toBe(true);
    }
    for (const h of ['localhost', '127.0.0.1', 'example.com', 'notjeromelanguage.com', '', null]) {
      expect(isProductionHost(h)).toBe(false);
    }
  });

  it('only production unless every request is refused; data: and blob: always pass', () => {
    expect(isRefusedByGuard('https://api.jeromelanguage.com/api/me')).toBe(true);
    expect(isRefusedByGuard('http://127.0.0.1:8787/api/me')).toBe(false);
    expect(isRefusedByGuard('http://127.0.0.1:8787/api/me', { blockAllHttp: true })).toBe(true);
    expect(isRefusedByGuard('/api/me', { blockAllHttp: true }, 'http://localhost:3000/')).toBe(true);
    expect(isRefusedByGuard('data:text/plain,hi', { blockAllHttp: true })).toBe(false);
    expect(isRefusedByGuard('blob:http://localhost:3000/abc', { blockAllHttp: true })).toBe(false);
  });
});
