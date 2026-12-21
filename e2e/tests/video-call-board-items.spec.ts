import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';

/**
 * 🖼 Pictures and link cards on a board page (shared/calls/boardItems.ts, docs/VIDEO_CALLS.md "Pictures and
 * link cards on the board"). Two browsers in one call: the tutor adds a picture with 🖼 and the student pastes
 * one; each appears for the other; the tutor resizes one from a corner and the student sees the new size; it is
 * deleted for both. A link typed on its own line gets a card on both sides (the room fetches it once — the E2E
 * stand-in, never the web); the student dismisses it and the tutor's card goes too; the link stays text.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const VIEWPORT = { width: 1280, height: 820 };
/** A 48×32 PNG. */
const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAADAAAAAgCAYAAABU1PscAAAAnklEQVR4nO3PkRbCAABA0X1JEOzsBEEQBEEQBEEwCIJBEARBEARBEARBEAyCIAgGgyAIOjtBEAT9zHq/kD+4H3CDohKVRRUhaqijgSZaaKODLnroY4AYQ4yQYIwJpphhjgWWWGGNDbbYYY8DUhxxwhkXZMhxxQ13PPDEC2988I3KwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDDwb+AHim+C0+YTK4oAAAAASUVORK5CYII=';

test.use({
  launchOptions: {
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
  },
  permissions: ['camera', 'microphone'],
  viewport: VIEWPORT,
});

interface SeededUser { id: string; email: string; token: string }

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function seedUser(request: APIRequestContext, tag: string, name: string): Promise<SeededUser> {
  const email = `items-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { id: r.user.id, email, token: r.session_token };
}

async function openAs(browser: Browser, token: string): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: VIEWPORT });
  const page = await ctx.newPage();
  await page.goto(`/?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return page;
}

async function join(page: Page, callId: string) {
  await page.goto(`/calls/${callId}`);
  const button = page.getByTestId('join-call');
  await expect(button).toBeEnabled({ timeout: 20000 });
  await button.click();
  await page.locator('[data-testid="call-live"], [data-testid="call-waiting"]').first().waitFor({ timeout: 20000 });
}

/** The picture really loaded (the private media route answered with an image). */
async function expectLoaded(page: Page) {
  await expect
    .poll(async () => page.getByTestId('board-image').first().locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0).catch(() => false), { timeout: 15000 })
    .toBe(true);
}

test('board pictures and link cards: add, paste, resize, delete; a link card dismissed for both', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const tutor = await seedUser(request, 'tutor', '王老师');
  const student = await seedUser(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: tutor.token, data: { relationship_id: rel.data.id } });

  const tp = await openAs(browser, tutor.token);
  const sp = await openAs(browser, student.token);
  await join(tp, call.id);
  await join(sp, call.id);
  await tp.getByTestId('open-board').click();
  await expect(sp.getByTestId('call-tiles')).toHaveAttribute('data-stage', /text/, { timeout: 10000 });
  const tBoard = tp.getByTestId('text-board');
  const sBoard = sp.getByTestId('text-board');
  await tBoard.click();
  await tp.keyboard.type('今天的图片');
  await expect(sBoard).toHaveValue('今天的图片', { timeout: 10000 });

  // ---- 🖼 The tutor picks a picture: it uploads and appears for both.
  await tp.getByTestId('board-image-input').setInputFiles({ name: 'tea.png', mimeType: 'image/png', buffer: Buffer.from(PNG_B64, 'base64') });
  await expect(tp.getByTestId('board-image')).toHaveCount(1, { timeout: 20000 });
  await expect(tp.getByTestId('board-image-pending')).toHaveCount(0);
  await expect(sp.getByTestId('board-image')).toHaveCount(1, { timeout: 10000 });
  await expectLoaded(sp);
  await expectLoaded(tp);

  // ---- The student pastes a picture into the board (a paste event with an image file).
  await sBoard.click();
  await sp.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'pasted.png', { type: 'image/png' }));
    const ta = document.querySelector('[data-testid="text-board"]') as HTMLTextAreaElement;
    ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, PNG_B64);
  await expect(tp.getByTestId('board-image')).toHaveCount(2, { timeout: 20000 });
  await expect(sp.getByTestId('board-image')).toHaveCount(2);
  // The text is untouched by the paste.
  await expect(sBoard).toHaveValue('今天的图片');

  // ---- The tutor resizes the first picture from its bottom-right corner (aspect kept); the student sees it.
  const tImg = tp.getByTestId('board-image').first();
  const id = (await tImg.getAttribute('data-item'))!;
  const sImg = sp.locator(`[data-testid="board-image"][data-item="${id}"]`);
  const before = (await sImg.boundingBox())!;
  await tp.locator(`[data-testid="board-item-grip"][data-item="${id}"]`).click();
  const handle = tp.getByTestId('board-image-handle-se');
  await expect(handle).toBeVisible();
  const h = (await handle.boundingBox())!;
  await tp.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await tp.mouse.down();
  await tp.mouse.move(h.x + h.width / 2 + 40, h.y + h.height / 2 + 5, { steps: 6 });
  await tp.mouse.move(h.x + h.width / 2 + 80, h.y + h.height / 2 + 10, { steps: 6 });
  await tp.mouse.up();
  await expect
    .poll(async () => Math.round((await sImg.boundingBox())!.width - before.width), { timeout: 10000 })
    .toBeGreaterThan(60);
  const after = (await sImg.boundingBox())!;
  expect(Math.abs(after.width / after.height - before.width / before.height)).toBeLessThan(0.05);

  // ---- Deleted for both.
  await tp.getByTestId('board-image-delete').click();
  await expect(tp.getByTestId('board-image')).toHaveCount(1);
  await expect(sp.getByTestId('board-image')).toHaveCount(1, { timeout: 10000 });
  await expect(sp.locator(`[data-testid="board-image"][data-item="${id}"]`)).toHaveCount(0);

  // ---- 🔗 A link on a line of its own gets a card on both sides.
  await tBoard.click();
  await tp.keyboard.press('End');
  await tp.keyboard.press('Enter');
  await tp.keyboard.type('https://www.example.com/tea');
  // Still on the link's line: no card yet (it may still be being written).
  await tp.waitForTimeout(1500);
  await expect(tp.getByTestId('board-link-card')).toHaveCount(0);
  await tp.keyboard.press('Enter');
  await tp.keyboard.type('乌龙茶');
  await expect(tp.getByTestId('board-link-card')).toHaveAttribute('data-status', 'ready', { timeout: 15000 });
  // A gap of blank lines opened under the link for the card; what I typed went below it.
  await expect(tBoard).toHaveValue(/example\.com\/tea\n\n\n\n乌龙茶$/);
  await expect(tp.getByTestId('board-link-card')).toContainText('Preview of example.com');
  await expect(sp.getByTestId('board-link-card')).toContainText('Preview of example.com', { timeout: 10000 });
  await expect(sp.getByTestId('board-link-open')).toHaveAttribute('href', 'https://www.example.com/tea');

  // The student dismisses it: gone for the tutor too; the link stays plain text on the page.
  await sp.getByTestId('board-link-dismiss').click();
  await expect(sp.getByTestId('board-link-card')).toHaveCount(0);
  await expect(tp.getByTestId('board-link-card')).toHaveCount(0, { timeout: 10000 });
  // The gap closes again (it was still blank); the link stays plain text.
  await expect(sBoard).toHaveValue(/example\.com\/tea\n乌龙茶$/, { timeout: 10000 });
  await expect(tBoard).toHaveValue(/example\.com\/tea\n乌龙茶$/, { timeout: 10000 });
  // Typing on does not bring it back.
  await tp.keyboard.type('好');
  await tp.waitForTimeout(1500);
  await expect(tp.getByTestId('board-link-card')).toHaveCount(0);

  // ---- With the caret in the link, the strip under the board offers "Open".
  await sBoard.click();
  await sp.evaluate(() => {
    const ta = document.querySelector('[data-testid="text-board"]') as HTMLTextAreaElement;
    const i = ta.value.indexOf('example');
    ta.setSelectionRange(i, i);
  });
  await sp.keyboard.press('ArrowRight');
  await expect(sp.getByTestId('text-board-link-helper')).toContainText('www.example.com/tea', { timeout: 5000 });

  // ---- Saved with the page: the tutor reloads and the remaining picture is still there.
  await tp.reload();
  await tp.getByTestId('join-call').click().catch(() => {});
  await tp.locator('[data-testid="call-live"]').waitFor({ timeout: 20000 });
  if (!(await tp.getByTestId('text-board').isVisible().catch(() => false))) await tp.getByTestId('open-board').click();
  await expect(tp.getByTestId('board-image')).toHaveCount(1, { timeout: 15000 });
});
