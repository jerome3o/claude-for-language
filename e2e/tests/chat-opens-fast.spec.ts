import { test, expect, APIRequestContext, Browser, Page, Route } from '@playwright/test';

/**
 * A chat opens from this device, then catches up (docs/CHAT.md "Opening a chat fast"): the message he was
 * told about is on screen while every request hangs; with nothing kept, one bounded page comes first and
 * older messages stay in reach (scrolling up, the pinned bar, a quote, search).
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

interface SeededUser { id: string; token: string }

async function api<T = unknown>(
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

async function seedUser(request: APIRequestContext, tag: string, name: string): Promise<SeededUser & { email: string }> {
  const email = `chatfast-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { id: r.body.user.id, email, token: r.body.session_token };
}

async function seedChat(request: APIRequestContext) {
  const tutor = await seedUser(request, 'tutor', '王老师');
  const student = await seedUser(request, 'student', 'Sam');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  const relId = rel.body.data.id;
  await api(request, `/api/relationships/${relId}/accept`, { method: 'POST', token: student.token });
  const conv = await api<{ id: string }>(request, `/api/relationships/${relId}/conversations`, { method: 'POST', token: tutor.token, data: {} });
  return { tutor, student, relId, convId: conv.body.id, path: `/connections/${relId}/chat/${conv.body.id}` };
}

async function say(request: APIRequestContext, user: SeededUser, convId: string, content: string, replyTo?: string) {
  const r = await api<{ id: string; created_at: string }>(request, `/api/conversations/${convId}/messages`, {
    method: 'POST', token: user.token, data: { content, ...(replyTo ? { reply_to_message_id: replyTo } : {}) },
  });
  expect(r.status).toBe(201);
  return r.body;
}

async function signIn(browser: Browser, user: SeededUser): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    if ('Notification' in window) Object.defineProperty(Notification, 'permission', { get: () => 'default' });
    try { localStorage.setItem('chat-notify-nudge-dismissed', '1'); } catch { /* ignore */ }
  });
  await page.goto(`/?session_token=${user.token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return page;
}

/** Holds matching requests until `release()`; counts them. */
async function hold(page: Page, match: (url: URL, method: string) => boolean) {
  let open = false;
  const waiting: Route[] = [];
  const urls: string[] = [];
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    // (The dev server's own modules live under /src/api/.)
    if (!url.pathname.startsWith('/api/') || !match(url, route.request().method())) return route.fallback();
    urls.push(url.search);
    if (open) return route.continue();
    waiting.push(route);
  });
  return {
    urls,
    release: async () => {
      open = true;
      await Promise.all(waiting.splice(0).map((r) => r.continue().catch(() => undefined)));
    },
  };
}

/** The chats kept on this device, as text. */
const kept = (page: Page) =>
  page.evaluate(
    async () => {
      if (!(await indexedDB.databases()).some((d) => d.name === 'chat-threads')) return '';
      return new Promise<string>((resolve) => {
        const req = indexedDB.open('chat-threads');
        req.onerror = () => resolve('');
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('threads')) { db.close(); return resolve(''); }
          const all = db.transaction('threads').objectStore('threads').getAll();
          all.onsuccess = () => { db.close(); resolve(JSON.stringify(all.result)); };
          all.onerror = () => { db.close(); resolve(''); };
        };
      });
    },
  );

const bubble = (page: Page, text: string) => page.getByTestId('chat-message').filter({ hasText: text });

test('the message he was told about is there while every request hangs, then the chat catches up', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const { tutor, student, relId, convId, path } = await seedChat(request);
  await say(request, tutor, convId, '你好！');
  const gone = await say(request, tutor, convId, '这句话会被删除');

  const page = await signIn(browser, student);
  await page.goto(path);
  await expect(bubble(page, '这句话会被删除')).toBeVisible({ timeout: 20000 });
  await expect.poll(() => kept(page), { timeout: 10000 }).toContain('这句话会被删除');
  await page.waitForTimeout(1200); // read

  // Somewhere else in the app when her message comes in.
  await page.goto('/chats');
  await expect(page.getByText('王老师').first()).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(1500); // the live socket
  await say(request, tutor, convId, '明天下午三点上课，好吗？');
  await expect(page.getByTestId('chats-tab-badge')).toHaveText('1', { timeout: 10000 });
  await expect.poll(() => kept(page), { timeout: 10000 }).toContain('明天下午三点上课，好吗？');
  await api(request, `/api/messages/${gone.id}`, { method: 'DELETE', token: tutor.token });
  // Deleted: not a word of it stays on the device.
  await expect.poll(() => kept(page), { timeout: 10000 }).not.toContain('这句话会被删除');
  const held = await hold(page, (u) => u.pathname === `/api/conversations/${convId}/messages` || u.pathname.startsWith(`/api/relationships/${relId}`));

  // A cold start on the chat (what a tapped notification does).
  await page.goto(path);
  await expect(bubble(page, '明天下午三点上课，好吗？')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('[data-unread-divider]')).toBeVisible();
  await expect(page.getByText('王老师').first()).toBeVisible();
  await expect(page.getByText('这句话会被删除')).toHaveCount(0);
  // It doesn't pass for the whole chat until the server has answered.
  await expect(page.getByTestId('chat-behind')).toHaveText('Not up to date yet');
  expect(held.urls.filter((q) => q.includes('limit='))).toHaveLength(1);
  expect(held.urls.find((q) => q.includes('limit='))).toContain('since='); // only what changed

  // While it hangs she edits and writes again; then the network comes back.
  const later = await say(request, tutor, convId, '带上课本');
  await api(request, `/api/messages/${later.id}`, { method: 'PATCH', token: tutor.token, data: { content: '带上课本和笔' } });
  await held.release();
  await expect(bubble(page, '带上课本和笔')).toBeVisible({ timeout: 10000 });
  await expect(page.getByTestId('chat-behind')).toHaveCount(0);
  await expect(page.locator('[data-unread-divider]')).toHaveCount(1);
  // The chat is read now: the inbox has no badge for it.
  await expect.poll(async () => {
    const list = await api<{ conversations: Array<{ conversation_id: string; unread: number }> }>(request, '/api/me/chats', { token: student.token });
    return list.body.conversations.find((c) => c.conversation_id === convId)?.unread;
  }, { timeout: 10000 }).toBe(0);

  // Offline altogether: the whole kept conversation opens again.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.goto('/chats');
  await expect(page.getByText('王老师').first()).toBeVisible({ timeout: 20000 });
  await hold(page, () => true);
  await page.goto(path);
  await expect(bubble(page, '带上课本和笔')).toBeVisible({ timeout: 15000 });

  // She ends the connection: the chat is not readable from this device either.
  expect((await api(request, `/api/relationships/${relId}`, { method: 'DELETE', token: tutor.token })).status).toBe(200);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.goto(path);
  await expect(page.getByText("This chat isn't available any more.")).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('chat-message')).toHaveCount(0);
  await expect.poll(() => kept(page), { timeout: 10000 }).not.toContain('带上课本和笔');
  await page.context().close();
});

test('nothing kept: one bounded page first; scrolling, pins, quotes and search reach the rest', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const { tutor, student, convId, path } = await seedChat(request);
  const first = await say(request, tutor, convId, '第一课：我们去长城');
  for (let i = 2; i <= 129; i++) await say(request, i % 3 ? tutor : student, convId, `Line ${i}`);
  await say(request, tutor, convId, '还记得这个吗？', first.id);
  await api(request, `/api/messages/${first.id}/pin`, { method: 'POST', token: tutor.token, data: { pinned: true } });
  await api(request, `/api/conversations/${convId}/read`, { method: 'POST', token: student.token, data: {} });

  const page = await signIn(browser, student);
  const older = await hold(page, (u) => u.pathname === `/api/conversations/${convId}/messages` && u.searchParams.has('before'));
  const requests: string[] = [];
  page.on('request', (r) => { if (r.url().includes(`/conversations/${convId}/messages?`)) requests.push(new URL(r.url()).search); });
  await page.goto(path);
  await expect(bubble(page, '还记得这个吗？')).toBeVisible({ timeout: 20000 });
  expect(requests[0]).toBe('?limit=50');
  await expect(page.getByTestId('chat-message')).toHaveCount(50);
  const firstBubble = (p: Page) => p.locator(`.chat-message[data-msg-id="${first.id}"]`);
  await expect(firstBubble(page)).toHaveCount(0);

  // The pinned bar knows a message the page doesn't hold; a tap goes back to it.
  await expect(page.getByTestId('chat-pinned-bar')).toContainText('第一课：我们去长城');
  // The quiet fill is on its way (held): a tap on the quote waits for it.
  await page.locator('.reply-preview').click();
  await older.release();
  await expect(firstBubble(page)).toBeInViewport({ timeout: 15000 });
  await expect(page.getByTestId('chat-message')).toHaveCount(130);

  // The same from the pinned bar, and search, on another cold start of an empty device.
  const again = await signIn(browser, student);
  const slow = await hold(again, (u) => u.pathname === `/api/conversations/${convId}/messages` && u.searchParams.has('before'));
  await again.goto(path);
  await expect(bubble(again, '还记得这个吗？')).toBeVisible({ timeout: 20000 });
  await again.getByRole('button', { name: 'Search messages' }).click();
  await again.getByRole('searchbox', { name: 'Search messages' }).fill('长城');
  await expect(again.getByTestId('chat-search-count')).toHaveText('Searching…');
  await slow.release();
  await expect(again.getByTestId('chat-search-count')).toHaveText('1 of 1', { timeout: 15000 });
  await expect(firstBubble(again)).toBeInViewport({ timeout: 10000 });

  await page.context().close();
  await again.context().close();
});
