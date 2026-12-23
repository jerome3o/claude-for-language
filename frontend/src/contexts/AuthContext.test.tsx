/**
 * The web sign-in hand-off in AuthProvider (services/signIn.ts): `?code=` is traded at
 * /api/auth/exchange with the verifier this device kept; a bare `?session_token=` only
 * counts on the dev server; Sign out revokes the session with the Bearer token.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AuthProvider, useAuth } from './AuthContext';
import { resetSignInForTests, startSignIn } from '../services/signIn';
import { clearSessionToken } from '../api/client';
import { refreshPushSubscription } from '../services/push';
import { challengeFor } from '@shared/auth/signin';

const ME = { id: 'u1', email: 'jerome@example.com', name: 'Jerome', role: 'student' };

type Call = { url: string; init?: RequestInit };
let calls: Call[];
let exchangeAnswer: { status: number; body: unknown };

function mockFetch() {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith('/api/auth/exchange')) return json(exchangeAnswer.status, exchangeAnswer.body);
    if (url.endsWith('/api/auth/me')) {
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      return auth === 'Bearer tok-1' || auth === 'Bearer legacy' ? json(200, ME) : json(401, { error: 'Not authenticated' });
    }
    if (url.endsWith('/api/auth/logout') || url.endsWith('/api/auth/logout-all')) return json(200, { success: true, signed_out: 2 });
    return json(404, {});
  }));
}

function Probe() {
  const { user, isLoading, authError, logout, logoutAllDevices } = useAuth();
  return (
    <div>
      <span data-testid="state">{isLoading ? 'loading' : user ? `user:${user.id}` : 'signed-out'}</span>
      <span data-testid="error">{authError ?? ''}</span>
      <button onClick={() => { void logout(); }}>out</button>
      <button onClick={() => { void logoutAllDevices(); }}>out-all</button>
    </div>
  );
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;
function render(node: ReactNode) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => { root!.render(node); });
}
const screen = {
  getByTestId: (id: string) => host!.querySelector(`[data-testid="${id}"]`)!,
  getByText: (text: string) => Array.from(host!.querySelectorAll('button')).find((b) => b.textContent === text)!,
};
async function waitFor(check: () => void, timeoutMs = 2000) {
  const start = Date.now();
  for (;;) {
    try { check(); return; } catch (err) {
      if (Date.now() - start > timeoutMs) throw err;
      await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    }
  }
}

function setUrl(search: string) {
  window.history.replaceState(null, '', `/decks${search}`);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetSignInForTests();
  clearSessionToken();
  exchangeAnswer = { status: 200, body: { session_token: 'tok-1', expires_at: '2026-11-16T00:00:00Z' } };
  mockFetch();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('AuthProvider sign-in', () => {
  it('starting sign-in keeps a verifier and sends only its challenge', async () => {
    const assign = vi.fn();
    const loc = window.location;
    vi.stubGlobal('location', { ...loc, origin: loc.origin, set href(v: string) { assign(v); }, get href() { return loc.href; } });
    await startSignIn('/api/auth/login?invite=abc');
    const target = new URL(assign.mock.calls[0][0] as string);
    const verifier = sessionStorage.getItem('auth_verifier')!;
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(target.pathname).toBe('/api/auth/login');
    expect(target.searchParams.get('invite')).toBe('abc');
    expect(target.searchParams.get('challenge')).toBe(await challengeFor(verifier));
    expect(target.search).not.toContain(verifier);
    // The web app it started from, so the API sends the browser back to this address.
    expect(target.searchParams.get('return_to')).toBe(loc.origin);
  });

  it('trades ?code= for the session with the kept verifier and cleans the address bar', async () => {
    sessionStorage.setItem('auth_verifier', 'V'.repeat(43));
    setUrl('?code=one-time-code&tab=2');
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('user:u1'));
    const ex = calls.find((c) => c.url.endsWith('/api/auth/exchange'))!;
    expect(JSON.parse(String(ex.init?.body))).toEqual({ code: 'one-time-code', verifier: 'V'.repeat(43) });
    expect(localStorage.getItem('session_token')).toBe('tok-1');
    expect(window.location.search).toBe('?tab=2');
    // The verifier is single use.
    expect(sessionStorage.getItem('auth_verifier')).toBeNull();
    expect(localStorage.getItem('auth_verifier')).toBeNull();
  });

  it('falls back to the localStorage copy of the verifier (a WebView that lost sessionStorage)', async () => {
    localStorage.setItem('auth_verifier', JSON.stringify({ v: 'W'.repeat(43), at: Date.now() }));
    setUrl('?code=c2');
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('user:u1'));
    const ex = calls.find((c) => c.url.endsWith('/api/auth/exchange'))!;
    expect(JSON.parse(String(ex.init?.body)).verifier).toBe('W'.repeat(43));
  });

  it('a code this device never asked for signs nobody in and says why', async () => {
    setUrl('?code=attackers-code');
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('signed-out'));
    expect(calls.some((c) => c.url.endsWith('/api/auth/exchange'))).toBe(false);
    expect(screen.getByTestId('error').textContent).toMatch(/wasn’t started on this device/);
    expect(localStorage.getItem('session_token')).toBeNull();
  });

  it('shows the server’s refusal (expired code)', async () => {
    sessionStorage.setItem('auth_verifier', 'V'.repeat(43));
    exchangeAnswer = { status: 400, body: { error: 'expired', reason: 'expired' } };
    setUrl('?code=old');
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('error').textContent).toMatch(/took too long/));
    expect(screen.getByTestId('state').textContent).toBe('signed-out');
  });

  it('ignores ?session_token= outside the dev server (login CSRF)', async () => {
    vi.stubEnv('DEV', false);
    setUrl('?session_token=legacy');
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('signed-out'));
    expect(localStorage.getItem('session_token')).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('still accepts ?session_token= on the dev server (E2E logins)', async () => {
    vi.stubEnv('DEV', true);
    setUrl('?session_token=legacy');
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('user:u1'));
    expect(localStorage.getItem('session_token')).toBe('legacy');
  });

  it('sign out sends the Bearer token so the server revokes the session', async () => {
    localStorage.setItem('session_token', 'tok-1');
    setUrl('');
    vi.stubGlobal('location', { ...window.location, href: '/decks', pathname: '/decks', search: '', hash: '' });
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('user:u1'));
    await act(async () => { (screen.getByText('out') as HTMLButtonElement).click(); });
    const out = calls.find((c) => c.url.endsWith('/api/auth/logout'))!;
    expect((out.init?.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
    await waitFor(() => expect(localStorage.getItem('session_token')).toBeNull());
  });

  it('sign out of all devices calls logout-all with the token, then signs out here', async () => {
    localStorage.setItem('session_token', 'tok-1');
    setUrl('');
    vi.stubGlobal('location', { ...window.location, href: '/decks', pathname: '/decks', search: '', hash: '' });
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('user:u1'));
    await act(async () => { (screen.getByText('out-all') as HTMLButtonElement).click(); });
    const all = calls.find((c) => c.url.endsWith('/api/auth/logout-all'))!;
    expect((all.init?.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
    expect(all.init?.method).toBe('POST');
    await waitFor(() => expect(localStorage.getItem('session_token')).toBeNull());
  });

  describe('this browser’s pushes', () => {
    let endpoint: string | null;
    let unsubscribe: ReturnType<typeof vi.fn>;
    let subscribe: ReturnType<typeof vi.fn>;
    const sub = () => ({
      endpoint,
      options: { applicationServerKey: new Uint8Array([1]).buffer }, // 'AQ' as the server spells it
      toJSON: () => ({ endpoint, keys: {} }),
      unsubscribe,
    });

    beforeEach(() => {
      endpoint = 'https://fcm.googleapis.com/x';
      unsubscribe = vi.fn(async () => { endpoint = null; return true; });
      subscribe = vi.fn(async () => { endpoint = 'https://fcm.googleapis.com/y'; return sub(); });
      vi.stubGlobal('PushManager', class {});
      vi.stubGlobal('Notification', { permission: 'granted' });
      const pushManager = { getSubscription: async () => (endpoint ? sub() : null), subscribe };
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ active: {}, pushManager }), ready: new Promise(() => {}), addEventListener: () => {}, removeEventListener: () => {} } });
      localStorage.setItem('session_token', 'tok-1');
      localStorage.setItem('push-sub-synced-at', String(Date.now()));
      setUrl('');
      vi.stubGlobal('location', { ...window.location, href: '/decks', pathname: '/decks', search: '', hash: '' });
    });
    afterEach(() => { delete (navigator as { serviceWorker?: unknown }).serviceWorker; });
    const signedIn = async () => {
      render(<AuthProvider><Probe /></AuthProvider>);
      await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('user:u1'));
    };
    const press = (name: string) => act(async () => { (screen.getByText(name) as HTMLButtonElement).click(); });

    it('sign out ends them, on the server first while the session still works; the next sign-in subscribes again', async () => {
      await signedIn();
      await press('out');
      await waitFor(() => expect(localStorage.getItem('session_token')).toBeNull());
      const asked = calls.map((c) => `${c.init?.method ?? 'GET'} ${c.url.replace(/^.*\/api/, '')}`);
      expect(asked.indexOf('DELETE /push/subscriptions')).toBeGreaterThan(-1);
      expect(asked.indexOf('DELETE /push/subscriptions')).toBeLessThan(asked.indexOf('POST /auth/logout'));
      const del = calls.find((c) => c.init?.method === 'DELETE')!;
      expect(JSON.parse(String(del.init!.body))).toEqual({ endpoint: 'https://fcm.googleapis.com/x' });
      expect((del.init!.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
      expect(unsubscribe).toHaveBeenCalledTimes(1);

      // Not "turned off" and not throttled by yesterday's check: CallAlerts' refresh after the sign-in subscribes.
      const real = globalThis.fetch;
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => (String(url).endsWith('/push/config') ? new Response(JSON.stringify({ public_key: 'AQ', call_alerts: 'ring', subscriptions: 0 })) : String(url).endsWith('/push/subscriptions') ? (calls.push({ url: String(url), init }), new Response('{"ok":true}', { status: 201 })) : real(url, init))));
      await refreshPushSubscription();
      expect(subscribe).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(calls.at(-1)!.init!.body)).endpoint).toBe('https://fcm.googleapis.com/y');
    });

    it('sign out of all devices ends this browser’s too', async () => {
      await signedIn();
      await press('out-all');
      await waitFor(() => expect(localStorage.getItem('session_token')).toBeNull());
      expect(unsubscribe).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem('push-sub-synced-at')).toBeNull();
    });

    it('offline, or with a push service that never answers, signing out still happens', async () => {
      await signedIn();
      unsubscribe.mockImplementation(() => new Promise(() => {}));
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
      await press('out');
      await waitFor(() => expect(localStorage.getItem('session_token')).toBeNull(), 5000);
      expect(localStorage.getItem('push-sub-synced-at')).toBeNull();
    }, 8000);
  });
});
