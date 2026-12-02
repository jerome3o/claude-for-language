import { test, expect, APIRequestContext, Browser } from '@playwright/test';

/**
 * A long URL inside a Chinese (word-chip) chat message (docs/CHAT.md "Links in messages"): the
 * bubble stays inside the message column at phone and desktop widths — mine (right-aligned) used to
 * spill off the column's LEFT edge, its first characters clipped — and the URL is ONE link, not chips.
 * All ids / names are made up.
 */

test.use({ launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH || undefined } });

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const URL = 'https://www.youtube.com/watch?v=abcdEFGhijk&list=PLLGT0cEMIAze5tmNSlEvUKo-abcdefg&index=5';
const TEXT = `你好，这是我们刚聊的视频 ${URL}`;

interface SeededUser { id: string; email: string; token: string }

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}) {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  return { status: res.status(), body: (await res.json().catch(() => null)) as T };
}

async function seedUser(request: APIRequestContext, tag: string, name: string): Promise<SeededUser> {
  const email = `chaturl-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { id: r.body.user.id, email, token: r.body.session_token };
}

async function seedChat(request: APIRequestContext) {
  const tutor = await seedUser(request, 'tutor', '李老师');
  const student = await seedUser(request, 'student', 'Sam');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  const relId = rel.body.data.id;
  await api(request, `/api/relationships/${relId}/accept`, { method: 'POST', token: student.token });
  const conv = await api<{ id: string }>(request, `/api/relationships/${relId}/conversations`, { method: 'POST', token: tutor.token, data: {} });
  const convId = conv.body.id;
  const say = async (u: SeededUser, content: string, extra: Record<string, unknown> = {}) => {
    const r = await api<{ id: string }>(request, `/api/conversations/${convId}/messages`, { method: 'POST', token: u.token, data: { content, ...extra } });
    expect(r.status).toBe(201);
    return r.body;
  };
  const question = await say(tutor, '你昨天看的那个视频叫什么？');
  // Mine, replying (the quote sits in the bubble too); theirs; mine replying to the long one.
  const long = await say(student, TEXT, { reply_to_message_id: question.id });
  await say(tutor, `好的，我看看 ${URL}`);
  await say(student, '这个你看了吗？', { reply_to_message_id: long.id });
  return { student, relId, convId, longId: long.id };
}

async function openChat(browser: Browser, user: SeededUser, path: string, phone: boolean) {
  const context = await browser.newContext(
    phone ? { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true } : { viewport: { width: 1366, height: 900 } },
  );
  const page = await context.newPage();
  await page.addInitScript(() => {
    try {
      localStorage.setItem('chat-notify-nudge-dismissed', '1');
    } catch {
      /* ignore */
    }
  });
  // Hermetic: no Claude word chips (the device segmenter makes them), no link preview fetch.
  await page.route('**/api/messages/*/words', (route) => route.fulfill({ json: { words: null, source: null, cached: false } }));
  await page.route('**/api/link-preview*', (route) => route.fulfill({ status: 404, json: { error: 'No preview' } }));
  await page.goto(`/?session_token=${user.token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await page.goto(path);
  return page;
}

for (const phone of [true, false]) {
  test(`a long URL in a Chinese message stays inside the column (${phone ? '412' : '1366'} px)`, async ({ browser, request }) => {
    test.setTimeout(120_000);
    const { student, relId, convId, longId } = await seedChat(request);
    const page = await openChat(browser, student, `/connections/${relId}/chat/${convId}`, phone);
    const mine = page.locator(`[data-testid="chat-message"][data-msg-id="${longId}"]`);
    await expect(mine).toBeVisible({ timeout: 20000 });
    // The device segmenter has made word chips (the bug was in that path).
    await expect(mine.locator('.chat-word').filter({ hasText: '视频' })).toBeVisible();

    // The URL is ONE link, never chips.
    const link = mine.getByTestId('chat-link');
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute('href', URL);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveText(URL);
    await expect(mine.locator('.chat-word').filter({ hasText: 'https' })).toHaveCount(0);

    // Every bubble (mine, theirs, the reply to the long one) sits inside the message column.
    const column = (await page.locator('.chat-messages').boundingBox())!;
    const bubbles = page.getByTestId('chat-message').locator('.chat-bubble');
    await expect(bubbles).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      const b = (await bubbles.nth(i).boundingBox())!;
      expect(b.x, `bubble ${i} left`).toBeGreaterThanOrEqual(column.x);
      expect(b.x + b.width, `bubble ${i} right`).toBeLessThanOrEqual(column.x + column.width + 0.5);
      // Nothing inside is clipped: the bubble is as wide as its content.
      const clipped = await bubbles.nth(i).evaluate((el) => el.scrollWidth > el.clientWidth + 1);
      expect(clipped, `bubble ${i} overflows`).toBe(false);
    }
    // Mine sit at the column's right edge (they used to stop short of it).
    const mineBox = (await mine.locator('.chat-bubble').boundingBox())!;
    const padRight = await page.locator('.chat-messages').evaluate((el) => parseFloat(getComputedStyle(el).paddingRight));
    expect(Math.abs(column.x + column.width - padRight - (mineBox.x + mineBox.width))).toBeLessThan(2);
    await page.context().close();
  });
}
