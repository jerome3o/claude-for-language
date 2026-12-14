/**
 * Unit tests never reach the production API (Dec 2026).
 *
 * The weekly health & security report counted requests from CI runners to production: the Lab app's Robolectric
 * tests (fixed by android-lab/app-common data/ProductionApiGuard.kt) and the web app's unit tests — PR Checks
 * builds with `VITE_API_URL` = the production API, so a component test whose `fetch` was not mocked sent a real
 * `POST /api/instant-feedback` from the runner (HappyDOM user agent). This is the JS twin of the Lab guard:
 * `installFetchGuard()` in a vitest setup file wraps `globalThis.fetch` so a request to one of OUR production
 * hosts fails at once with a network error (as offline does) and never leaves the machine. A test that mocks
 * `fetch` replaces the wrapper as before; `blockedRequests()` lists what was refused (for the guard's own test).
 */

/** Our production hosts: the custom domain and its sub-domains, and the workers.dev / pages.dev hosts. */
export function isProductionHost(host: string | null | undefined): boolean {
  const h = (host ?? '').toLowerCase().replace(/\.$/, '');
  if (!h) return false;
  return h === 'jeromelanguage.com' || h.endsWith('.jeromelanguage.com') || h.endsWith('.workers.dev') || h.endsWith('.pages.dev');
}

export interface FetchGuardOptions {
  /** Refuse EVERY http(s) request, not only production (a unit test has no business on the network). */
  blockAllHttp?: boolean;
}

const GUARD_MARK = Symbol.for('claude-for-language.fetchGuard');
const blocked: string[] = [];

/** The URLs the guard refused in this test file (newest last). */
export function blockedRequests(): string[] {
  return blocked.slice();
}

function requestUrl(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  const url = (input as { url?: unknown } | null)?.url;
  return typeof url === 'string' ? url : String(input);
}

/** Whether the guard refuses this URL (relative URLs resolve against `base`, e.g. the test page's location). */
export function isRefusedByGuard(url: string, options: FetchGuardOptions = {}, base?: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url, base);
  } catch {
    return false; // not a URL fetch could send anywhere: let fetch answer as it would
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false; // data:, blob:
  return options.blockAllHttp === true || isProductionHost(parsed.hostname);
}

/** Wraps `globalThis.fetch` (once per realm). */
export function installFetchGuard(options: FetchGuardOptions = {}): void {
  const current = globalThis.fetch as (typeof fetch & { [GUARD_MARK]?: true }) | undefined;
  if (typeof current !== 'function' || current[GUARD_MARK]) return;
  const guarded = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = requestUrl(input);
    const base = (globalThis as { location?: { href?: string } }).location?.href;
    if (isRefusedByGuard(url, options, base)) {
      blocked.push(url);
      return Promise.reject(new TypeError(`Unit tests never reach the network (blocked ${url}). Mock fetch in this test.`));
    }
    return current(input, init);
  }) as typeof fetch & { [GUARD_MARK]?: true };
  guarded[GUARD_MARK] = true;
  globalThis.fetch = guarded;
}
