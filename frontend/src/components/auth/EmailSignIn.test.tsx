/**
 * Sign in with e-mail (components/auth/EmailSignIn.tsx): the address → the neutral "if this address can
 * sign in" → the 6-digit code → the same `?code=` hand-off Google ends with (a verifier kept on this
 * device, only its challenge sent). Resend waits 60 s; refusals read as sentences; the banner's Sign in
 * opens the code sheet for someone who last signed in this way.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { EmailSignIn } from './EmailSignIn';
import { AuthProvider } from '../../contexts/AuthContext';
import { SignedOutBanner } from './SignedOutBanner';
import { markSignedOut, resetSignedOutForTests, clearSignedOut } from '../../services/signedOut';
import { resetSignInForTests } from '../../services/signIn';
import { EMAIL_START_NEUTRAL_MESSAGE, emailSignInErrorMessage } from '@shared/auth/emailSignIn';
import { challengeFor } from '@shared/auth/signin';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;

async function render(node: React.ReactNode): Promise<HTMLElement> {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<MemoryRouter>{node}</MemoryRouter>);
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  return host;
}

function q<T extends Element = HTMLElement>(el: Element, id: string): T | null {
  return el.querySelector(`[data-testid="${id}"]`) as T | null;
}

async function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
}

async function click(el: Element | null) {
  await act(async () => { (el as HTMLElement).click(); });
  await settle();
}

/** Let the async work a tap started (WebCrypto, the stubbed fetch, re-renders) finish, even on a busy machine. */
async function settle() {
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
}

async function until(check: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
}

type Call = { url: string; body: Record<string, unknown> };
let calls: Call[];

function stubFetch(answer: (url: string, body: Record<string, unknown>) => { status: number; body: unknown }) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    calls.push({ url, body });
    const a = answer(url, body);
    return new Response(JSON.stringify(a.body), { status: a.status, headers: { 'Content-Type': 'application/json' } });
  }));
}

const ok = (url: string) =>
  url.endsWith('/api/auth/email/start')
    ? { status: 200, body: { ok: true, message: EMAIL_START_NEUTRAL_MESSAGE } }
    : { status: 200, body: { code: 'one-time-code-123', path: '' } };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetSignInForTests();
  resetSignedOutForTests();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  clearSignedOut();
});

describe('EmailSignIn', () => {
  it('address → neutral message → 6 digits sign in through the same ?code= hand-off (verifier kept, challenge sent)', async () => {
    stubFetch(ok);
    const finish = vi.fn();
    const el = await render(<EmailSignIn onFinish={finish} />);
    await type(q<HTMLInputElement>(el, 'email-signin-address')!, '  Mei@Example.COM ');
    await click(q(el, 'email-signin-send'));
    await until(() => !!q(el, 'email-signin-code') || !!q(el, 'email-signin-error'));

    expect(calls[0].url).toMatch(/\/api\/auth\/email\/start$/);
    expect(calls[0].body.email).toBe('mei@example.com');
    const challenge = calls[0].body.challenge as string;
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // The verifier stays on this device: only its hash went out.
    const verifier = sessionStorage.getItem('auth_verifier')!;
    expect(await challengeFor(verifier)).toBe(challenge);
    expect(JSON.stringify(calls[0].body)).not.toContain(verifier);

    expect(q(el, 'email-signin-sent')?.textContent).toContain('If mei@example.com can sign in');
    expect(q<HTMLButtonElement>(el, 'email-signin-resend')!.disabled).toBe(true);

    await type(q<HTMLInputElement>(el, 'email-signin-code')!, '123 456');
    await until(() => calls.length >= 2);
    await settle();
    expect(calls[1].url).toMatch(/\/api\/auth\/email\/verify$/);
    expect(calls[1].body).toEqual({ email: 'mei@example.com', code: '123456', challenge, client: 'web' });
    expect(finish).toHaveBeenCalledWith('/?code=one-time-code-123');
    expect(localStorage.getItem('signin-method-v1')).toBe('email');
    expect(localStorage.getItem('signin-email-v1')).toBe('mei@example.com');
  });

  it('a /join invite rides along, and an existing account lands back on the join page', async () => {
    const token = 'T'.repeat(43);
    stubFetch((url) => (url.endsWith('/start') ? ok(url) : { status: 200, body: { code: 'c0de', path: `/join/${token}` } }));
    const finish = vi.fn();
    const el = await render(<EmailSignIn invite={token} onFinish={finish} />);
    await type(q<HTMLInputElement>(el, 'email-signin-address')!, 'mei@example.com');
    await click(q(el, 'email-signin-send'));
    await until(() => !!q(el, 'email-signin-code') || !!q(el, 'email-signin-error'));
    expect(calls[0].body.invite).toBe(token);
    await type(q<HTMLInputElement>(el, 'email-signin-code')!, '654321');
    await until(() => calls.length >= 2);
    await settle();
    expect(finish).toHaveBeenCalledWith(`/join/${token}?code=c0de`);
  });

  it('never follows a server path that is not the join page', async () => {
    stubFetch((url) => (url.endsWith('/start') ? ok(url) : { status: 200, body: { code: 'c0de', path: 'https://evil.example/' } }));
    const finish = vi.fn();
    const el = await render(<EmailSignIn onFinish={finish} />);
    await type(q<HTMLInputElement>(el, 'email-signin-address')!, 'mei@example.com');
    await click(q(el, 'email-signin-send'));
    await until(() => !!q(el, 'email-signin-code') || !!q(el, 'email-signin-error'));
    await type(q<HTMLInputElement>(el, 'email-signin-code')!, '654321');
    await until(() => calls.length >= 2);
    await settle();
    expect(finish).toHaveBeenCalledWith('/?code=c0de');
  });

  it('a wrong code says so and keeps the field; nothing is handed off', async () => {
    stubFetch((url) => (url.endsWith('/start') ? ok(url) : { status: 400, body: { reason: 'invalid_code' } }));
    const finish = vi.fn();
    const el = await render(<EmailSignIn onFinish={finish} />);
    await type(q<HTMLInputElement>(el, 'email-signin-address')!, 'mei@example.com');
    await click(q(el, 'email-signin-send'));
    await until(() => !!q(el, 'email-signin-code') || !!q(el, 'email-signin-error'));
    await type(q<HTMLInputElement>(el, 'email-signin-code')!, '000000');
    await until(() => calls.length >= 2);
    await settle();
    expect(q(el, 'email-signin-error')?.textContent).toBe(emailSignInErrorMessage('invalid_code'));
    expect(finish).not.toHaveBeenCalled();
    expect(q(el, 'email-signin-code')).not.toBeNull();
  });

  it('too many tries: the calm 429 sentence', async () => {
    stubFetch(() => ({ status: 429, body: { reason: 'rate_limited', error: 'x' } }));
    const el = await render(<EmailSignIn />);
    await type(q<HTMLInputElement>(el, 'email-signin-address')!, 'mei@example.com');
    await click(q(el, 'email-signin-send'));
    await until(() => !!q(el, 'email-signin-code') || !!q(el, 'email-signin-error'));
    expect(q(el, 'email-signin-error')?.textContent).toBe(emailSignInErrorMessage('rate_limited'));
    expect(q(el, 'email-signin-code')).toBeNull();
  });

  it('checks the address before asking the server', async () => {
    stubFetch(ok);
    const el = await render(<EmailSignIn />);
    await type(q<HTMLInputElement>(el, 'email-signin-address')!, 'mei-at-example');
    await click(q(el, 'email-signin-send'));
    await until(() => !!q(el, 'email-signin-code') || !!q(el, 'email-signin-error'));
    expect(calls).toHaveLength(0);
    expect(q(el, 'email-signin-error')?.textContent).toMatch(/whole e-mail address/);
  });

  it('offline: says so', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const el = await render(<EmailSignIn />);
    await type(q<HTMLInputElement>(el, 'email-signin-address')!, 'mei@example.com');
    await click(q(el, 'email-signin-send'));
    await until(() => !!q(el, 'email-signin-code') || !!q(el, 'email-signin-error'));
    expect(q(el, 'email-signin-error')?.textContent).toBe(emailSignInErrorMessage('network'));
  });

  it('"Send a new code" waits 60 s, then sends again with the same challenge', async () => {
    stubFetch(ok);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let t = 1_000_000;
    const el = await render(<EmailSignIn now={() => t} />);
    await type(q<HTMLInputElement>(el, 'email-signin-address')!, 'mei@example.com');
    await click(q(el, 'email-signin-send'));
    await until(() => !!q(el, 'email-signin-code') || !!q(el, 'email-signin-error'));
    expect(q(el, 'email-signin-resend')?.textContent).toBe('Send a new code in 60 s');
    t += 30_000;
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(q(el, 'email-signin-resend')?.textContent).toBe('Send a new code in 30 s');
    t += 30_000;
    await act(async () => { vi.advanceTimersByTime(1000); });
    const resend = q<HTMLButtonElement>(el, 'email-signin-resend')!;
    expect(resend.disabled).toBe(false);
    await click(resend);
    expect(calls).toHaveLength(2);
    expect(calls[1].body.challenge).toBe(calls[0].body.challenge);
  });

  it('inputs are 16px-safe types for phones (e-mail keyboard, numeric one-time-code)', async () => {
    stubFetch(ok);
    const el = await render(<EmailSignIn />);
    const address = q<HTMLInputElement>(el, 'email-signin-address')!;
    expect(address.type).toBe('email');
    expect(address.autocomplete).toBe('email');
    await type(address, 'mei@example.com');
    await click(q(el, 'email-signin-send'));
    await until(() => !!q(el, 'email-signin-code') || !!q(el, 'email-signin-error'));
    const code = q<HTMLInputElement>(el, 'email-signin-code')!;
    expect(code.inputMode).toBe('numeric');
    expect(code.autocomplete).toBe('one-time-code');
  });
});

describe('Sign in again after an e-mail sign-in', () => {
  it("the signed-out banner's Sign in opens the code sheet (not Google), prefilled with the account's address", async () => {
    localStorage.setItem('session_token', 'tok');
    localStorage.setItem('cached_user', JSON.stringify({ id: 'u1', email: 'mei@example.com', name: 'Mei' }));
    localStorage.setItem('signin-method-v1', 'email');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })));
    const el = await render(<AuthProvider><SignedOutBanner /></AuthProvider>);
    act(() => { markSignedOut('/api/sync/changes'); });
    await click(q(el, 'signed-out-signin'));
    const sheet = document.querySelector('[data-testid="email-signin-sheet"]');
    expect(sheet).not.toBeNull();
    expect((sheet!.querySelector('[data-testid="email-signin-address"]') as HTMLInputElement).value).toBe('mei@example.com');
    expect(sheet!.querySelector('.email-signin-actions.sheet-footer')).not.toBeNull();
  });
});
