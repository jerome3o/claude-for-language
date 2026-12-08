import { test, expect, type APIRequestContext } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

/**
 * A tap opens the WORD it belongs to (docs/LANGUAGE_EXPLORER.md "Explorable text"). Jerome, Dec
 * 2026: "when I click a character, it opens the Explorer view for that specific character, even if
 * it was part of a word" — tapping 签 in a grammar note's 再过半年，我的签证就到期了。 opened 签.
 * Now the words are cut over the WHOLE text (the device segmenter), even where the text is drawn
 * as coloured structure parts, and a one-character word still opens the Character view.
 */
test.use({ launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH || undefined }, viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.PR_SHOTS;

async function seedUser(request: APIRequestContext, tag: string): Promise<string> {
  const email = `tap-word-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await request.post(`${API}/api/test/auth`, { data: { email, name: 'Jerome' } });
  if (!auth.ok()) throw new Error(`auth ${auth.status()}`);
  return ((await auth.json()) as { session_token: string }).session_token;
}

const VISA_NOTE = {
  type: 'note',
  title: 'Counting forward: 再过',
  patterns: [
    {
      name: '再过 + 时间',
      pieces: [
        { hanzi: '再过', pinyin: 'zài guò', english: 'in … from now' },
        { slot: 'Time', zh: '时间' },
      ],
      meaning: 'in (a length of time) from now',
      examples: [
        {
          hanzi: '再过半年，我的签证就到期了。',
          pinyin: 'Zài guò bànnián, wǒ de qiānzhèng jiù dàoqī le.',
          english: 'In half a year my visa runs out.',
          parts: [{ text: '再过', piece: 0 }, { text: '半年', piece: 1 }, { text: '，我的签证就到期了。' }],
        },
      ],
      note: '再过 counts forward from now: 再过三天 · 再过一会儿\n✗ 再三天就到了。\n✓ 再过三天就到了。',
    },
  ],
};

test('a grammar note: 签 in the coloured example opens 签证; the ✓ row and usage text go by word too', async ({ page, request }) => {
  test.setTimeout(120_000);
  const token = await seedUser(request, 'lesson');
  const res = await request.post(`${API}/api/custom-lessons`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { spec: { title: '再过 + 时间', icon: '⏳', sections: [{ exercises: [VISA_NOTE] }] } },
  });
  if (!res.ok()) throw new Error(`create lesson ${res.status()} ${(await res.text()).slice(0, 300)}`);
  const body = (await res.json()) as { lesson?: { id: string }; id?: string };
  const id = body.lesson?.id ?? body.id!;

  await page.goto(`/lessons/${id}/play?from=lessons_page&session_token=${token}`);
  const card = page.getByTestId('structure-card');
  await expect(card).toBeVisible({ timeout: 30_000 });
  const example = card.getByTestId('structure-example');
  // Still coloured by part…
  await expect(example.locator('.sc-part[data-tone="fixed"]')).toHaveText('再过');
  // …but 签证 is ONE tap inside the plain part, not 签 + 证.
  const visa = example.getByRole('button', { name: '签证', exact: true });
  await expect(visa).toBeVisible({ timeout: 15_000 });
  await expect(example.getByRole('button', { name: '签', exact: true })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/01-lesson-note.png` });
  await visa.click();
  const word = page.getByRole('dialog', { name: 'The word 签证' });
  await expect(word.getByTestId('explorer-word-view')).toContainText('qiānzhèng');
  if (SHOTS) {
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/02-lesson-note-visa.png` });
  }
  // The Word view's chips still drill into one character.
  await word.getByRole('button', { name: /^The character 签/ }).click();
  await expect(page.getByRole('dialog', { name: 'The character 签' })).toBeVisible();
  await page.getByTestId('explorer-close').click();
  await expect(page.getByTestId('explorer')).toHaveCount(0);

  // A one-character word opens the Character view as before.
  await example.getByRole('button', { name: '就', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'The character 就' })).toBeVisible();
  await page.getByTestId('explorer-close').click();

  // The ✓ row and the usage line: 三天 / 一会儿 are words.
  await card.locator('.sc-block-right').getByRole('button', { name: '三天', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'The word 三天' })).toBeVisible();
  await page.getByTestId('explorer-close').click();
  await card.locator('.sc-block-text').getByRole('button', { name: '一会儿', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'The word 一会儿' })).toBeVisible();
});

async function revealFirstCard(page: import('@playwright/test').Page, answer: string) {
  const reveal = page.getByRole('button', { name: /Skip recording|Show Answer|Check Answer|Reveal/i }).first();
  await reveal.waitFor({ timeout: 30_000 });
  const gotIt = page.getByRole('button', { name: 'Got it' });
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
  const typed = page.locator('input[type="text"], textarea').first();
  if (await typed.isVisible().catch(() => false)) await typed.fill(answer);
  await reveal.click();
  await page.getByTestId('study-action-row').waitFor({ timeout: 15_000 });
}

test('a ONE-word card: a tap on 极 opens the character 极, and "Open 极端" goes on to the word', async ({ page, request }) => {
  // Jerome, Dec 2026: "When a card is just one word and I click on the characters, I think it should open
  // that character instead of for the word. But if it's a sentence … the word containing that character."
  test.setTimeout(120_000);
  const token = await seedUser(request, 'one-word');
  const headers = { Authorization: `Bearer ${token}` };
  const deck = (await (await request.post(`${API}/api/decks`, { headers, data: { name: 'HSK 6' } })).json()) as { id: string };
  const note = await request.post(`${API}/api/decks/${deck.id}/notes`, {
    headers,
    data: { hanzi: '极端', pinyin: 'jíduān', english: 'extreme' },
  });
  if (!note.ok()) throw new Error(`note ${note.status()} ${(await note.text()).slice(0, 200)}`);

  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('HSK 6').first()).toBeVisible({ timeout: 30_000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  await revealFirstCard(page, '极端');

  const back = page.getByTestId('study-card-back');
  if (SHOTS) {
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/05-one-word-card.png` });
  }
  await back.locator('.diff-char-clickable, .hanzi-char-clickable').filter({ hasText: '极' }).first().click();
  const char = page.getByRole('dialog', { name: 'The character 极' });
  await expect(char.getByTestId('explorer-char-view')).toBeVisible();
  const link = char.getByTestId('explorer-card-word');
  await expect(link).toHaveText(/Open 极端 — the card's word/);
  if (SHOTS) {
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/06-one-word-card-char.png` });
  }
  await link.click();
  const word = page.getByRole('dialog', { name: 'The word 极端' });
  await expect(word.getByTestId('explorer-word-view')).toContainText('jíduān');
  await expect(page.getByTestId('explorer').locator('.xp-crumb')).toHaveText(['极', '极端']);
  // ← back to the character.
  await page.getByTestId('explorer-back').click();
  await expect(char).toBeVisible();
  await page.getByTestId('explorer-close').click();
  await expect(page.getByTestId('explorer')).toHaveCount(0);

  // The other character opens itself too.
  await back.locator('.diff-char-clickable, .hanzi-char-clickable').filter({ hasText: '端' }).first().click();
  await expect(page.getByRole('dialog', { name: 'The character 端' })).toBeVisible();
});

test('the study card answer side: 签 in a sentence card opens 签证; the explanation goes by word', async ({ page, request }) => {
  test.setTimeout(120_000);
  const token = await seedUser(request, 'study');
  const headers = { Authorization: `Bearer ${token}` };
  const deck = (await (await request.post(`${API}/api/decks`, { headers, data: { name: 'Travel' } })).json()) as { id: string };
  const sentence = '我的签证下个月到期。';
  const note = await request.post(`${API}/api/decks/${deck.id}/notes`, {
    headers,
    data: {
      hanzi: sentence,
      pinyin: 'Wǒ de qiānzhèng xià ge yuè dàoqī.',
      english: 'My visa runs out next month.',
      fun_facts: '签证 (qiānzhèng) visa. 到期 (dàoqī) to expire. Take your 护照 to renew it.',
    },
  });
  if (!note.ok()) throw new Error(`note ${note.status()} ${(await note.text()).slice(0, 200)}`);

  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('Travel').first()).toBeVisible({ timeout: 30_000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  await revealFirstCard(page, sentence);

  const back = page.getByTestId('study-card-back');
  if (SHOTS) {
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/03-study-card.png` });
  }
  await back.locator('.diff-char-clickable, .hanzi-char-clickable').filter({ hasText: '签' }).first().click();
  const word = page.getByRole('dialog', { name: 'The word 签证' });
  await expect(word.getByTestId('explorer-word-view')).toContainText('qiānzhèng');
  if (SHOTS) {
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/04-study-card-visa.png` });
  }
  await page.getByTestId('explorer-close').click();
  await expect(page.getByTestId('explorer')).toHaveCount(0);

  // The explanation's Chinese is tappable by word.
  await back.locator('.study-fun-fact').getByRole('button', { name: '护照', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'The word 护照' })).toBeVisible();
});
