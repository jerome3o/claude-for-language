import { chromium } from '@playwright/test';
const WEB = 'http://localhost:3099', API = 'http://localhost:8899';
const out = process.argv[2] || '/tmp/claude-0/-home-user-claude-for-language/047d53f3-ef50-5e6b-8a6a-220fad439564/scratchpad/shots';
const seats = process.argv[3] || '2';
const steps = Number(process.argv[4] || 8);
const dark = process.argv[5] === 'dark';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, colorScheme: dark ? 'dark' : 'light' });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
const r = await (await fetch(`${API}/api/test/auth`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `mjshot-${Date.now()}@test.e2e`, name: 'Jerome' }) })).json();
await page.goto(`${WEB}/?session_token=${r.session_token}`);
await page.locator('.header').waitFor({ timeout: 30000 });
await page.goto(`${WEB}/mahjong?fast=1&seed=shot-${seats}`);
if (seats === '4') await page.getByTestId('mj-seats-4').click();
await page.getByTestId('mj-start').click();
await page.getByTestId('mj-table').waitFor();
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}/start-${seats}.png`, fullPage: true });
let n = 0;
for (let i = 0; i < 300 && n < steps; i++) {
  if (await page.getByTestId('mj-over').isVisible()) break;
  const claim = page.getByTestId('mj-claim');
  if (await claim.isVisible()) {
    for (const id of ['mj-act-pung', 'mj-act-chow', 'mj-act-kong', 'mj-act-pass']) {
      const b = claim.getByTestId(id).first();
      if (await b.isVisible()) { await b.click(); break; }
    }
    continue;
  }
  const turn = page.getByTestId('mj-turn-actions');
  if (await turn.isVisible()) {
    const drawn = page.getByTestId('mj-drawn-tile');
    const target = (await drawn.count()) > 0 ? drawn : page.locator('[data-testid="mj-hand-tile"]:not(.dim)').last();
    await target.click(); await target.click(); n++;
    continue;
  }
  await page.waitForTimeout(80);
}
await page.waitForTimeout(500);
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: `${out}/mid-${seats}.png`, fullPage: true });
if (await page.getByTestId('mj-over').isVisible()) {
  await page.getByTestId('mj-peek').click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/laydown-${seats}.png`, fullPage: true });
}
await browser.close();
