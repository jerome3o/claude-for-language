import { chromium } from '@playwright/test';

const API = 'http://localhost:8821';
const WEB = 'http://localhost:3021';
const OUT = process.argv[2];

async function api(path: string, opts: { method?: string; token?: string; data?: unknown } = {}) {
  const res = await fetch(API + path, { method: opts.method || 'GET', headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: 'Bearer ' + opts.token } : {}) }, body: opts.data ? JSON.stringify(opts.data) : undefined });
  if (!res.ok) throw new Error(path + ' ' + res.status + ' ' + (await res.text()));
  return res.json();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['camera', 'microphone'], baseURL: WEB });
  await ctx.addInitScript(() => {
    const w = window as unknown as { __callChimes: string[]; __callPopupsTest?: boolean };
    w.__callChimes = [];
    w.__callPopupsTest = true;
  });
  const page = await ctx.newPage();
  const email = 'callshots-' + Date.now() + '@test.e2e';
  const { session_token: token } = await api('/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const call = await api('/api/calls', { method: 'POST', token, data: {} });
  await page.goto('/?session_token=' + token);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await page.goto('/calls/' + call.call.id);
  await page.getByTestId('join-call').waitFor();
  await page.getByTestId('record-toggle').uncheck();
  for (let i = 0; i < 10; i++) {
    if (await page.getByTestId('call-live').isVisible()) break;
    await page.getByTestId('join-call').click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(2000);
  }
  await page.getByTestId('call-live').waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'More' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: OUT + '/01-call-menu-toggle.png' });
  await page.getByTestId('menu-word-popups').click();
  await page.waitForFunction(() => typeof (window as unknown as { __callPopupsHear?: unknown }).__callPopupsHear === 'function', null, { timeout: 15000 });
  const hear = (r: string, t: string) => page.evaluate(([a, b]) => (window as unknown as { __callPopupsHear: (a: string, b: string) => void }).__callPopupsHear(a, b), [r, t]);
  await hear('them', '我上周去上海出差了，回来还要报销。');
  await page.getByTestId('call-word-popup').waitFor();
  await page.waitForTimeout(900);
  await page.screenshot({ path: OUT + '/02-call-word-popup.png' });
  await page.getByTestId('call-word-popup').click();
  await hear('me', 'receipt 怎么说？');
  await hear('them', '你说什么？');
  await hear('me', 'receipt 中文怎么说？');
  await page.locator('[data-testid="call-word-popup"][data-hanzi="发票"]').waitFor();
  await page.waitForTimeout(900);
  await page.screenshot({ path: OUT + '/03-call-struggle-popup.png' });
  await page.waitForTimeout(500);
  await page.goto('/calls/' + call.call.id + '/review');
  await page.getByTestId('review-popup-words').waitFor({ timeout: 20000 });
  await page.getByTestId('review-popup-words').scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  await page.screenshot({ path: OUT + '/04-call-review-words.png' });
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
