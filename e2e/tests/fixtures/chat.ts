import { APIRequestContext, Browser, expect, Page } from '@playwright/test';

/** Seeding for the chat specs: people, a pair's one chat, messages; and a signed-in page on it. */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

export interface ChatUser { id: string; token: string; email: string }

export async function chatApi<T = unknown>(
  request: APIRequestContext,
  path: string,
  opts: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; token?: string; data?: unknown } = {},
): Promise<{ status: number; body: T }> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  return { status: res.status(), body: (await res.json().catch(() => null)) as T };
}

export async function chatUser(request: APIRequestContext, name: string): Promise<ChatUser> {
  const email = `chatdesk-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await chatApi<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { id: r.body.user.id, email, token: r.body.session_token };
}

/** `tutor` teaches `student`: their relationship and their one chat. */
export async function chatPair(request: APIRequestContext, tutor: ChatUser, student: ChatUser) {
  const rel = await chatApi<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  const relId = rel.body.data.id;
  await chatApi(request, `/api/relationships/${relId}/accept`, { method: 'POST', token: student.token });
  const conv = await chatApi<{ id: string }>(request, `/api/relationships/${relId}/conversations`, { method: 'POST', token: tutor.token, data: {} });
  return { relId, convId: conv.body.id, path: `/connections/${relId}/chat/${conv.body.id}` };
}

export async function chatSay(request: APIRequestContext, user: ChatUser, convId: string, content: string) {
  const send = () => chatApi<{ id: string }>(request, `/api/conversations/${convId}/messages`, { method: 'POST', token: user.token, data: { content } });
  let r = await send();
  if (r.status === 503) r = await send(); // the dev worker, a hundred messages at once
  expect(r.status).toBe(201);
  return r.body;
}

export async function chatPage(browser: Browser, user: ChatUser, viewport: { width: number; height: number }): Promise<Page> {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.addInitScript(() => {
    try { localStorage.setItem('chat-notify-nudge-dismissed', '1'); } catch { /* ignore */ }
  });
  // The words of a message come from the device's own lists here.
  await page.route('**/api/messages/*/words', (route) => route.fulfill({ json: { words: null, source: null, cached: false } }));
  await page.goto(`/?session_token=${user.token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return page;
}

export const chatBubble = (page: Page, text: string) => page.getByTestId('chat-message').filter({ hasText: text });
