import { test, expect, Page } from '@playwright/test';
import { chatApi, chatBubble, chatPage, chatPair, chatSay, chatUser } from './fixtures/chat';

/**
 * Scrolling in a chat (docs/CHAT.md "Scrolling"): at the bottom it stays there whatever grows; reading above,
 * nothing moves the view and the pill counts what is new; older messages go on top without a jump.
 */

const PHONE = { width: 412, height: 915 };

/** How far from the very end the list is. */
const fromEnd = (page: Page) => page.locator('.chat-messages').evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));

/** Where a message's bubble is on screen. */
const topOf = async (page: Page, text: string) => Math.round((await chatBubble(page, text).first().boundingBox())!.y);

test('stays at the end when it is there, and never moves someone reading above', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const sam = await chatUser(request, 'Sam');
  const lin = await chatUser(request, '林老师');
  const a = await chatPair(request, lin, sam);
  for (let i = 1; i <= 40; i++) await chatSay(request, i % 3 ? lin : sam, a.convId, `第${i}句话，我们慢慢说。`);
  // All read: it opens at the end.
  const page = await chatPage(browser, sam, PHONE);
  await page.goto(a.path);
  await expect(chatBubble(page, '第40句话')).toBeInViewport({ timeout: 20000 });
  await expect.poll(() => fromEnd(page)).toBeLessThan(3);
  await page.waitForTimeout(1500); // the live socket

  // A new message, then a smaller screen (the keyboard): still at the end.
  await chatSay(request, lin, a.convId, '新的一句');
  await expect(chatBubble(page, '新的一句')).toBeInViewport({ timeout: 15000 });
  await expect.poll(() => fromEnd(page)).toBeLessThan(3);
  await page.setViewportSize({ width: 412, height: 560 });
  await expect(chatBubble(page, '新的一句')).toBeInViewport();
  expect(await fromEnd(page)).toBeLessThan(3);
  await page.setViewportSize(PHONE);
  await expect.poll(() => fromEnd(page)).toBeLessThan(3);

  // A box that grows takes its room from above, not from under the last message.
  await page.getByRole('button', { name: 'Type a message' }).click();
  await page.getByRole('textbox', { name: 'Message' }).fill('一\n二\n三\n四');
  await expect(chatBubble(page, '新的一句')).toBeInViewport();
  await expect.poll(() => fromEnd(page)).toBeLessThan(3);
  await page.getByRole('textbox', { name: 'Message' }).fill('');

  // Reading above: two more arrive. Not a pixel moves; the pill says 2.
  await chatBubble(page, '第20句话').scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const y = await topOf(page, '第20句话');
  await chatSay(request, lin, a.convId, '你在吗？');
  await chatSay(request, lin, a.convId, '看完了告诉我');
  await expect(page.getByTestId('chat-new-pill')).toContainText('2', { timeout: 15000 });
  expect(Math.abs((await topOf(page, '第20句话')) - y)).toBeLessThanOrEqual(1);
  await page.getByTestId('chat-new-pill').click();
  await expect(chatBubble(page, '看完了告诉我')).toBeInViewport({ timeout: 5000 });
  await expect(page.getByTestId('chat-new-pill')).toHaveCount(0);

  // My own message from up there goes down to it.
  await chatBubble(page, '第20句话').scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.getByRole('textbox', { name: 'Message' }).fill('看完了！');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(chatBubble(page, '看完了！')).toBeInViewport({ timeout: 5000 });
  await page.context().close();
});

const LONG = 'I went to the market this morning and bought far too many oranges, so tell me if you would like some of them.';

test('older messages come in above the one being read', async ({ browser, request }) => {
  test.setTimeout(240_000);
  const sam = await chatUser(request, 'Sam');
  const lin = await chatUser(request, '林老师');
  const a = await chatPair(request, lin, sam);
  // Under 200: more than that within two minutes and a chat starts over from the newest 200 (its catch-up overlaps).
  // Three lines each, so the first page (50) alone is well past "near the top", which asks for the next one.
  const N = 192;
  for (let i = 1; i <= N; i += 8) await Promise.all(Array.from({ length: 8 }, (_, k) => chatSay(request, (i + k) % 5 ? lin : sam, a.convId, `Message ${String(i + k).padStart(3, '0')}: ${LONG}`)));
  const all = await chatApi<{ messages: Array<{ content: string }> }>(request, `/api/conversations/${a.convId}/messages?limit=500`, { token: sam.token });
  const order = all.body.messages.map((m) => m.content);
  expect(order.length).toBe(N);

  // The older page is held until `release`.
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  const page = await chatPage(browser, sam, PHONE);
  await page.route(/\/messages\?.*before=/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(a.path);
  await expect(chatBubble(page, order[N - 1])).toBeInViewport({ timeout: 20000 });
  await expect(page.getByTestId('chat-message')).toHaveCount(50);

  // Read near the top, let it in: the same message is still where it was.
  const reading = order[N - 45];
  await chatBubble(page, reading).scrollIntoViewIfNeeded();
  await expect(page.getByTestId('chat-loading-older')).toBeVisible();
  await page.waitForTimeout(500);
  const y = await topOf(page, reading);
  release();
  await expect(page.getByTestId('chat-message')).toHaveCount(N, { timeout: 15000 });
  await page.waitForTimeout(300);
  expect(Math.abs((await topOf(page, reading)) - y)).toBeLessThanOrEqual(2);

  // Opened again it fetches them quietly by itself, and stays at the end.
  await page.evaluate(() => new Promise<void>((done) => {
    const names = indexedDB.databases ? indexedDB.databases() : Promise.resolve([]);
    void names.then((dbs) => dbs.forEach((d) => d.name && indexedDB.deleteDatabase(d.name))).then(() => done());
  }));
  await page.reload();
  await expect(page.getByTestId('chat-message')).toHaveCount(N, { timeout: 20000 });
  await expect(chatBubble(page, order[N - 1])).toBeInViewport();
  await expect.poll(() => fromEnd(page)).toBeLessThan(3);
  await page.context().close();
});
