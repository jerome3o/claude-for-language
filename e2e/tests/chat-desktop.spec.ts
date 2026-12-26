import { test, expect, Page } from '@playwright/test';
import { chatApi, chatBubble, chatPage, chatPair, chatSay, chatUser } from './fixtures/chat';

/**
 * The chats on a wide window (docs/CHAT.md "Desktop"): the list and the open chat side by side, each chat
 * its own URL (switching, back, a deep link), the mouse (hover tools, right-click, a dropped picture) and
 * the keyboard (Enter, Shift+Enter, Escape, the message list's own keys).
 */

const DESKTOP = { width: 1280, height: 800 };

/** A mark on the list's element: still there = the list was never built again. */
const markList = (page: Page) => page.getByTestId('chats-people').evaluate((el) => el.setAttribute('data-kept', '1'));

test('list and chat side by side: switching, back, forward and a deep link', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const sam = await chatUser(request, 'Sam');
  const lin = await chatUser(request, '林老师');
  const chen = await chatUser(request, '陈晓雨');
  const a = await chatPair(request, lin, sam);
  const b = await chatPair(request, chen, sam);
  await chatSay(request, lin, a.convId, '明天下午上课，好吗？');
  await chatSay(request, chen, b.convId, '我们练习点菜吧');

  const page = await chatPage(browser, sam, DESKTOP);
  await page.goto('/chats');
  await expect(page.getByTestId('chats-desk')).toBeVisible({ timeout: 20000 });
  const rows = page.getByTestId('chats-row');
  await expect(rows).toHaveCount(2);
  // The Claude box is the other pane; the tabs stand at the left, not along the bottom.
  await expect(page.getByTestId('chats-compose')).toBeVisible();
  const tabs = (await page.getByTestId('tab-bar').boundingBox())!;
  expect(tabs.width).toBeLessThan(100);
  await markList(page);

  await rows.filter({ hasText: '林老师' }).click();
  await expect(page).toHaveURL(new RegExp(`${a.path}$`));
  await expect(chatBubble(page, '明天下午上课，好吗？')).toBeVisible({ timeout: 15000 });
  await expect(rows.filter({ hasText: '林老师' })).toHaveAttribute('aria-current', 'page');
  // Beside each other, and no ← to the list that is already there.
  const list = (await page.getByTestId('chats-people').boundingBox())!;
  const thread = (await page.locator('.chat-messages').boundingBox())!;
  expect(list.x + list.width).toBeLessThanOrEqual(thread.x);
  await expect(page.getByRole('link', { name: 'Back' })).toBeHidden();
  // Bubbles keep a readable width.
  expect((await page.locator('.chat-messages-inner').boundingBox())!.width).toBeLessThanOrEqual(780);

  // A draft stays with its chat.
  const box = page.getByRole('textbox', { name: 'Message' });
  await expect(box).toBeFocused();
  await box.fill('好的，几点？');
  await rows.filter({ hasText: '陈晓雨' }).click();
  await expect(page).toHaveURL(new RegExp(`${b.path}$`));
  await expect(chatBubble(page, '我们练习点菜吧')).toBeVisible({ timeout: 15000 });
  await expect(chatBubble(page, '明天下午上课，好吗？')).toHaveCount(0);
  await expect(box).toHaveValue('');

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${a.path}$`));
  await expect(chatBubble(page, '明天下午上课，好吗？')).toBeVisible();
  await expect(box).toHaveValue('好的，几点？');
  await page.goForward();
  await expect(chatBubble(page, '我们练习点菜吧')).toBeVisible();
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/\/chats$/);
  await expect(page.getByTestId('chats-compose')).toBeVisible();
  // It was one and the same list all along.
  await expect(page.getByTestId('chats-people')).toHaveAttribute('data-kept', '1');

  // A deep link opens on that chat, with the list beside it.
  await page.goto(b.path);
  await expect(chatBubble(page, '我们练习点菜吧')).toBeVisible({ timeout: 20000 });
  await expect(rows.filter({ hasText: '陈晓雨' })).toHaveAttribute('aria-current', 'page');

  // Made narrower it is the phone's chat, the same one, with its ← to the list.
  await box.fill('写到一半');
  await page.setViewportSize({ width: 412, height: 915 });
  await expect(page.getByTestId('chats-desk')).toHaveCount(0);
  await expect(box).toHaveValue('写到一半');
  await page.getByRole('link', { name: 'Back' }).click();
  await expect(page).toHaveURL(/\/chats$/);
  await expect(page.getByTestId('chats-people')).toBeVisible();
  await page.context().close();
});

test('a chat with Claude is a chat in the same place', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const sam = await chatUser(request, 'Sam');
  const lin = await chatUser(request, '林老师');
  const a = await chatPair(request, lin, sam);
  await chatSay(request, lin, a.convId, '你好！');
  const page = await chatPage(browser, sam, DESKTOP);
  await page.goto('/chats');
  await expect(page.getByTestId('chats-row')).toHaveCount(1, { timeout: 20000 });
  // Enter asks; the new thread opens beside the list and joins it.
  const ask = page.getByTestId('claude-chat-voice-text');
  await ask.fill('银行怎么用？');
  await ask.press('Enter');
  await expect(page).toHaveURL(/\/chats\/claude\//, { timeout: 15000 });
  await expect(page.getByTestId('claude-chat-mine')).toContainText('银行怎么用？');
  await expect(page.getByTestId('chats-people')).toBeVisible();
  const row = page.getByTestId('chats-claude-row');
  await expect(row).toHaveCount(1, { timeout: 15000 });
  await expect(row).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('claude-chat-reply').first()).toBeVisible({ timeout: 20000 });
  await page.getByTestId('chats-row').click();
  await expect(chatBubble(page, '你好！')).toBeVisible({ timeout: 15000 });
  await page.goBack();
  await expect(page.getByTestId('claude-chat-mine')).toContainText('银行怎么用？');
  await page.context().close();
});

test('mouse and keyboard: Enter, Shift+Enter, the menu, Escape, the list\'s keys', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const sam = await chatUser(request, 'Sam');
  const lin = await chatUser(request, '林老师');
  const a = await chatPair(request, lin, sam);
  await chatSay(request, lin, a.convId, '第一句话');
  await chatSay(request, lin, a.convId, '第二句话');
  const page = await chatPage(browser, sam, DESKTOP);
  await page.goto(a.path);
  const second = chatBubble(page, '第二句话');
  await expect(second).toBeVisible({ timeout: 20000 });

  // Shift+Enter = a new line (the box grows), Enter = send.
  const box = page.getByRole('textbox', { name: 'Message' });
  await expect(box).toBeFocused();
  const oneLine = (await box.boundingBox())!.height;
  await page.keyboard.type('line one');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('line two');
  await expect(box).toHaveValue('line one\nline two');
  expect((await box.boundingBox())!.height).toBeGreaterThan(oneLine + 10);
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('');
  expect((await box.boundingBox())!.height).toBeLessThan(oneLine + 2);
  await expect(chatBubble(page, 'line two')).toHaveCount(1);
  await expect(box).toBeFocused();

  // Hover tools: they come with the mouse and move nothing. Reply, then Escape drops it.
  const before = (await second.locator('.chat-bubble').boundingBox())!;
  await second.hover();
  await expect(second.getByRole('button', { name: 'React' })).toBeVisible();
  expect((await second.locator('.chat-bubble').boundingBox())!.width).toBeCloseTo(before.width, 0);
  await second.getByRole('button', { name: 'Reply to this message' }).click();
  await expect(page.locator('.reply-bar')).toContainText('第二句话');
  await page.keyboard.press('Escape');
  await expect(page.locator('.reply-bar')).toHaveCount(0);

  // Right-click: the menu at the pointer, ↓ moves in it, Escape closes it — only it.
  await box.fill('还没写完');
  await second.locator('.chat-bubble').click({ button: 'right' });
  const menu = page.getByTestId('message-menu');
  await expect(menu).toBeVisible();
  await expect(menu.locator('.msg-sheet-action').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.locator('.msg-sheet-action').nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(box).toHaveValue('还没写完');

  // What the menu opens is a dialog in the middle, not a sheet at the bottom.
  await second.locator('.chat-bubble').click({ button: 'right' });
  await menu.locator('[data-tool="info"]').click();
  const info = page.getByRole('dialog').last();
  const at = (await info.boundingBox())!;
  expect(at.width).toBeLessThan(560);
  expect(at.y).toBeGreaterThan(40);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The messages are one tab stop: from the box back into them, ↑ through them, Enter = the menu, Escape = the box.
  await page.locator('.chat-messages').focus();
  await page.keyboard.press('ArrowUp');
  await expect(chatBubble(page, 'line two').locator('.chat-bubble')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(second.locator('.chat-bubble')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(second.locator('.chat-bubble')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(box).toBeFocused();

  // Ctrl+K: the list's search, ↓ to the first chat.
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('searchbox', { name: 'Search chats' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('chats-row').first()).toBeFocused();
  await page.context().close();
});

test('a picture pasted or dropped on the chat is ready to send', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const sam = await chatUser(request, 'Sam');
  const lin = await chatUser(request, '林老师');
  const a = await chatPair(request, lin, sam);
  await chatSay(request, lin, a.convId, '发张照片给我看看');
  const page = await chatPage(browser, sam, DESKTOP);
  await page.goto(a.path);
  await expect(chatBubble(page, '发张照片给我看看')).toBeVisible({ timeout: 20000 });

  const withPicture = (type: 'paste' | 'dragenter' | 'drop') =>
    page.evaluate(async (kind) => {
      const cv = document.createElement('canvas');
      cv.width = 160;
      cv.height = 100;
      cv.getContext('2d')!.fillRect(0, 0, 160, 100);
      const blob = await new Promise<Blob>((r) => cv.toBlob((b) => r(b!), 'image/png'));
      const dt = new DataTransfer();
      dt.items.add(new File([blob], 'screenshot.png', { type: 'image/png' }));
      const at = document.querySelector(kind === 'paste' ? '.chat-input' : '.chat-messages')!;
      at.dispatchEvent(
        kind === 'paste'
          ? new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
          : new DragEvent(kind, { dataTransfer: dt, bubbles: true, cancelable: true }),
      );
    }, type);

  await withPicture('paste');
  const sheet = page.getByRole('dialog', { name: 'Send a photo' });
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(sheet).toHaveCount(0);

  await withPicture('dragenter');
  await expect(page.getByTestId('chat-drop')).toBeVisible();
  await withPicture('drop');
  await expect(page.getByTestId('chat-drop')).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await page.getByTestId('photo-send').click();
  await expect(page.getByTestId('chat-photo')).toBeVisible();
  await expect.poll(async () => {
    const r = await chatApi<{ messages: Array<{ attachment: { kind: string } | null }> }>(request, `/api/conversations/${a.convId}/messages`, { token: lin.token });
    return r.body.messages.filter((m) => m.attachment?.kind === 'image').length;
  }, { timeout: 15000 }).toBe(1);
  await page.context().close();
});
