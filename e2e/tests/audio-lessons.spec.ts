import { request as playwrightRequest } from '@playwright/test';
import { test, expect } from './fixtures/auth';

/**
 * Audio lessons (/audio-lessons, docs/AUDIO_LESSONS.md). E2E_TEST_MODE runs the
 * whole pipeline with a fake model (the sample plan) and fake voices (silent
 * lesson-format MP3 clips): the lesson is written, "recorded", rendered into
 * one MP3, saved on the device and played in the player with its chapters,
 * transcript and sleep timer.
 */

test('make a sleep lesson, then play it from the device', async ({ authenticatedPage: page }) => {
  test.setTimeout(120_000);
  await page.gotoAuthenticated('/audio-lessons');
  await expect(page.getByRole('heading', { name: '🎧 Audio lessons' })).toBeVisible({ timeout: 30000 });

  await page.getByRole('radio', { name: /Sleep/ }).click();
  await page.getByLabel(/Paste some Chinese/).fill('我家旁边有一个邮局，邮局在银行旁边。我常常去邮局给妈妈寄信，有时候也寄一本书。');
  await page.getByRole('button', { name: '🎧 Make the lesson' }).click();

  // Built in the background (seconds with the fakes); the list polls.
  const row = page.getByRole('button', { name: 'Play 银行和邮局' });
  await expect(row).toBeVisible({ timeout: 60000 });
  await expect(page.getByText(/2 words/)).toBeVisible();
  await row.click();

  await expect(page).toHaveURL(/\/audio-lessons\/[^/]+$/);
  await expect(page.getByText('🌙 Sleep lesson')).toBeVisible();
  await expect(page.getByText('✓ Saved on this phone · plays offline')).toBeVisible({ timeout: 30000 });

  // The file is real MP3 with a duration the player can read.
  const duration = await page.getByTestId('lesson-audio').evaluate(async (a: HTMLAudioElement) => {
    if (a.readyState < 1) await new Promise((r) => a.addEventListener('loadedmetadata', r, { once: true }));
    return a.duration;
  });
  expect(duration).toBeGreaterThan(30);

  // Transcript hidden by default for a sleep lesson; chapters jump.
  await expect(page.getByLabel('Transcript')).toHaveCount(0);
  await page.getByRole('button', { name: '☰ Chapters' }).click();
  // Each chapter's pinyin on its own line under the hanzi (a sleep title's own pinyin, not doubled).
  await page.locator('.al-chapters button', { hasText: '寄' }).click();
  await expect(page.locator('.al-now-chapter .al-chapter-label')).toHaveText('寄');
  await expect(page.locator('.al-now-chapter .al-chapter-pinyin')).toHaveText('jì');
  await expect(page.locator('.al-chapters .al-chapter-label', { hasText: '开始' })).toHaveText('开始');
  await expect(page.locator('.al-chapters li', { hasText: '开始' }).locator('.al-chapter-pinyin')).toHaveText('kāi shǐ');
  await page.getByRole('button', { name: '📝 Transcript' }).click();
  // Each example sentence ×3 and its spoken English translation: ONE row, "×3".
  const sentenceRow = page.getByLabel('Transcript').locator('li', { hasText: '我想寄一封信。' });
  await expect(sentenceRow).toHaveCount(1);
  await expect(sentenceRow).toContainText('×3');
  await expect(sentenceRow).toContainText('I want to send a letter.');
  // Each character with its tone (a few wordings: "寄，第四声。" / "寄，是第四声。" …), shown with the pinyin,
  // then its own line: words he has with it, common words, or "a new character".
  await expect(page.getByLabel('Transcript').getByText(/^寄，jì，.{0,2}第四声。$/)).toBeVisible();
  await expect(page.getByLabel('Transcript').getByText(/‘寄’/).first()).toBeVisible();
  // After the meaning, before the sentences: ONE English recap line, the word inside it.
  await expect(page.getByLabel('Transcript').getByText(/^(The|That|Our new|The new) word was 寄: to send by post, as in posting a letter, not sending a text message\.$/)).toBeVisible();

  // The music bed: on by default for a sleep lesson, a second looping track that plays with the lesson.
  const music = page.getByRole('button', { name: 'Music' });
  await expect(music).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Music volume')).toHaveValue('0.35');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  const musicTrack = page.getByTestId('lesson-music');
  await expect.poll(() => musicTrack.evaluate((m: HTMLAudioElement) => ({ playing: !m.paused, loop: m.loop, volume: m.volume })), { timeout: 15000 }).toEqual({ playing: true, loop: true, volume: 0.35 });
  expect(await musicTrack.evaluate((m: HTMLAudioElement) => m.duration)).toBeCloseTo(96, 0);
  await page.getByLabel('Music volume').fill('0.6');
  await expect.poll(() => musicTrack.evaluate((m: HTMLAudioElement) => m.volume)).toBe(0.6);
  await expect(page.getByText('60 %')).toBeVisible();
  // Pausing the lesson pauses the music; playing again brings it back.
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect.poll(() => musicTrack.evaluate((m: HTMLAudioElement) => m.paused)).toBe(true);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => musicTrack.evaluate((m: HTMLAudioElement) => m.paused)).toBe(false);
  // Off: it stops, and stays off for the next sleep lesson (remembered on this device).
  await music.click();
  await expect(music).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByLabel('Music volume')).toHaveCount(0);
  await expect.poll(() => musicTrack.evaluate((m: HTMLAudioElement) => m.paused)).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('audio-lesson-music-on-v1:sleep'))).toBe('0');
  await music.click();
  await expect(music).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => musicTrack.evaluate((m: HTMLAudioElement) => !m.paused)).toBe(true);
  await page.getByRole('button', { name: 'Sleep timer' }).click();
  await page.getByRole('menuitem', { name: '15 min' }).click();
  await expect(page.getByRole('button', { name: 'Sleep timer' })).toContainText(/1[45]:\d\d/);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect.poll(() => musicTrack.evaluate((m: HTMLAudioElement) => m.paused)).toBe(true);

  // Offline (in the app — the dev server has no service worker for a full reload): the list
  // and the saved lesson still open and play.
  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'Back to audio lessons' }).click();
  await page.getByRole('button', { name: 'Play 银行和邮局' }).click();
  await expect(page.getByText('✓ Saved on this phone · plays offline')).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  // The music is on this device too: it plays offline.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.getByTestId('lesson-music').evaluate((m: HTMLAudioElement) => !m.paused), { timeout: 15000 }).toBe(true);
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.context().setOffline(false);
});

test('a dialogue lesson lists its chapters and shows the transcript', async ({ authenticatedPage: page }) => {
  test.setTimeout(120_000);
  await page.gotoAuthenticated('/audio-lessons');
  await page.getByLabel('What situation do you want to practise?').fill('Ordering at a Lanzhou noodle shop');
  await page.getByRole('button', { name: '🎧 Make the lesson' }).click();
  const row = page.getByRole('button', { name: /^Play / }).first();
  await expect(row).toBeVisible({ timeout: 60000 });
  await row.click();
  await expect(page.getByText('🎙️ Dialogue lesson')).toBeVisible();
  // Transcript on by default, with the English under the Chinese.
  await expect(page.getByLabel('Transcript').getByText('我要一碗牛肉面。').first()).toBeVisible({ timeout: 30000 });
  // Line by line: the line three times, its English, the line once more — ONE row, "×3 +1".
  await expect(page.getByLabel('Transcript').locator('li', { hasText: '我要一碗牛肉面。' }).filter({ hasText: '×3 +1' })).toHaveCount(1);
  // Each word section says its tones after the word (the pinyin shown, not spoken).
  await expect(page.getByLabel('Transcript').getByText(/^粗, cū, first tone\.$/)).toBeVisible();
  // No music under a dialogue lesson unless asked for.
  await expect(page.getByRole('button', { name: 'Music' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('lesson-music')).toHaveCount(0);
  await page.getByRole('button', { name: '☰ Chapters' }).click();
  for (const title of ['Introduction', 'First listen', 'Second listen', 'Third listen, a little slower', 'Line by line', 'Final listen']) {
    await expect(page.locator('.al-chapters').getByText(title, { exact: true })).toBeVisible();
  }
  // A taught point's chapter carries the point's pinyin under it; the English ones carry none.
  const cu = page.locator('.al-chapters li', { hasText: '粗 — ' });
  await expect(cu.locator('.al-chapter-pinyin')).toHaveText('cū');
  await expect(page.locator('.al-chapters li', { hasText: 'First listen' }).locator('.al-chapter-pinyin')).toHaveCount(0);
});

test('a story lesson: paste a conversation → each line three times, its English, twice more, in the list and the player', async ({ authenticatedPage: page }) => {
  test.setTimeout(120_000);
  await page.gotoAuthenticated('/audio-lessons');
  await page.getByRole('radio', { name: /Story/ }).click();
  // No length slider: a story is as long as its text.
  await expect(page.getByLabel(/Length: about/)).toHaveCount(0);
  await page.getByLabel('Paste a story or a conversation').fill(
    '# 在咖啡馆\n明慧：你好！你今天想喝什么？\n杰罗姆：我要一杯热咖啡，不要糖。\n明慧：好的。你要大杯还是小杯？\n杰罗姆：小杯就好。谢谢！\n他们坐在窗边，外面下着小雨。',
  );
  await expect(page.getByTestId('al-story-estimate')).toHaveText(/^About \d+ minutes? of audio\.$/);
  await page.getByRole('button', { name: '🎧 Make the lesson' }).click();

  // Split by the app, translated (the E2E fake), recorded and rendered in the background.
  const row = page.getByRole('button', { name: 'Play 在咖啡馆' });
  await expect(row).toBeVisible({ timeout: 60000 });
  await expect(row.locator('.al-row-icon')).toHaveText('📖');
  await row.click();
  await expect(page.getByText('📖 Listen & repeat a story')).toBeVisible();
  await expect(page.getByText('✓ Saved on this phone · plays offline')).toBeVisible({ timeout: 30000 });

  // Transcript on by default: each line ONE row, ×3 +2, the speaker's name, its pinyin and its English.
  const transcript = page.getByLabel('Transcript');
  const first = transcript.locator('li', { hasText: '明慧：你好！你今天想喝什么？' });
  await expect(first).toHaveCount(1);
  await expect(first).toContainText('×3 +2');
  await expect(first).toContainText('Line 1 of the story.');
  await expect(first.locator('.al-line-pinyin')).toBeVisible();
  await expect(transcript.locator('li')).toHaveCount(5);
  // 拼 / EN hide the pinyin and the English (remembered on this device).
  await page.getByRole('button', { name: 'Pinyin in the transcript' }).click();
  await expect(first.locator('.al-line-pinyin')).toHaveCount(0);
  await page.getByRole('button', { name: 'English in the transcript' }).click();
  await expect(first).not.toContainText('Line 1 of the story.');
  expect(await page.evaluate(() => localStorage.getItem('audio-lesson-transcript-pinyin-v1'))).toBe('0');
  await page.getByRole('button', { name: 'Pinyin in the transcript' }).click();
  await page.getByRole('button', { name: 'English in the transcript' }).click();
  // Tap a line (not one of its words) → it plays from there.
  await transcript.locator('li', { hasText: '他们坐在窗边' }).locator('.al-line-pinyin').click();
  await expect(transcript.locator('li.current')).toContainText('他们坐在窗边');
  // The Chinese is word chips (the device segmenter): a word opens the language explorer.
  await first.locator('.chat-word', { hasText: '今天' }).click({ timeout: 15000 });
  await expect(page.getByRole('dialog').getByText('今天').first()).toBeVisible();
  await page.keyboard.press('Escape');
  // The heading is the chapter; music on by default, like a sleep lesson.
  await page.getByRole('button', { name: '☰ Chapters' }).click();
  await expect(page.locator('.al-chapters').getByText('在咖啡馆', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Music' })).toHaveAttribute('aria-pressed', 'true');
});

test('a composed lesson (made through the API like the MCP does): dry run, then the list label and the player', async ({ authenticatedPage: page, testUser, request }) => {
  test.setTimeout(120_000);
  const API_URL = process.env.E2E_API_URL || 'http://localhost:8787';
  const headers = { Authorization: `Bearer ${testUser.sessionToken}` };
  const plan = {
    version: 1,
    title: 'Recap: weekend plans',
    blocks: [
      { type: 'chapter', title: 'What we talked about' },
      { type: 'en', text: 'You talked about your plan to go hiking, 爬山, at the weekend.' },
      { type: 'word_focus', hanzi: '打算', pinyin: 'dǎsuàn', english: 'to plan to', examples: [{ hanzi: '我打算去爬山。', english: "I'm planning to go hiking." }] },
      { type: 'recall', english: 'How would you say: I am planning to go hiking?', hanzi: '我打算去爬山。' },
    ],
  };
  // The dry run stores nothing and previews the transcript.
  const dry = await request.post(`${API_URL}/api/audio-lessons/composed/preview`, { headers, data: { plan } });
  expect(dry.ok()).toBe(true);
  const preview = await dry.json();
  expect(preview.problems).toEqual([]);
  expect(preview.transcript_preview.some((r: { text: string; repeat?: string }) => r.text === '我打算去爬山。' && r.repeat === '×3 +2')).toBe(true);
  // Made: recorded with the fake voices in the background, labelled with its source.
  const made = await request.post(`${API_URL}/api/audio-lessons`, { headers, data: { format: 'composed', plan, source: { label: 'Recap of the 21 Nov lesson' } } });
  expect(made.status()).toBe(202);

  await page.gotoAuthenticated('/audio-lessons');
  const row = page.getByRole('button', { name: 'Play Recap: weekend plans' });
  await expect(row).toBeVisible({ timeout: 60000 });
  await expect(row.locator('.al-row-icon')).toHaveText('🧩');
  await expect(row.locator('.al-row-source')).toHaveText('Recap of the 21 Nov lesson');
  await row.click();
  await expect(page.getByText('🧩 Composed lesson · Recap of the 21 Nov lesson')).toBeVisible();
  await expect(page.getByText('✓ Saved on this phone · plays offline')).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: '☰ Chapters' }).click();
  await expect(page.locator('.al-chapters .al-chapter-label', { hasText: '打算' })).toBeVisible();
  // Music off by default (English anchors, like a dialogue lesson).
  await expect(page.getByRole('button', { name: 'Music' })).toHaveAttribute('aria-pressed', 'false');
});

test('a composed lesson with a clip of his own voice from a recorded lesson: cut in the worker, labelled in the player', async ({ authenticatedPage: page, testUser, request }) => {
  test.setTimeout(150_000);
  const API_URL = process.env.E2E_API_URL || 'http://localhost:8787';
  const headers = { Authorization: `Bearer ${testUser.sessionToken}` };
  // A recorded lesson: the tutor's and his own microphone pieces (synthetic WebM / Opus — nobody's voice), transcribed.
  const seeded = await request.post(`${API_URL}/api/test/real-voices-lesson`, {
    data: { user_id: testUser.id, lines: ['你昨天做什么了？'], student_lines: ['我昨天去了公园走路。'] },
  });
  expect(seeded.ok()).toBe(true);
  const { call_id } = await seeded.json();
  // His line is 0:01–0:05 of the lesson (the seeder's timing): the clip block names it in lesson time.
  const plan = {
    version: 1,
    title: 'Your mistakes: the weekend',
    blocks: [
      { type: 'chapter', title: '散步' },
      { type: 'zh', hanzi: '我们聊周末的时候，你说了：' },
      { type: 'clip', from_ms: 800, to_ms: 5200 },
      { type: 'zh', hanzi: '我昨天去公园散步了。', english: "Yesterday I went for a walk in the park.", repeat: 2 },
    ],
  };
  const dry = await request.post(`${API_URL}/api/audio-lessons/composed/preview`, { headers, data: { plan, source: { call_id } } });
  expect(dry.ok()).toBe(true);
  const preview = await dry.json();
  expect(preview.problems).toEqual([]);
  expect(preview.transcript_preview).toContainEqual(expect.objectContaining({ clip: '🎙 你在课上说的', text: '我昨天去了公园走路。' }));

  const made = await request.post(`${API_URL}/api/audio-lessons`, { headers, data: { format: 'composed', plan, source: { call_id } } });
  expect(made.status()).toBe(202);
  const id = (await made.json()).lesson.id as string;
  // Recorded in the background: the clip is decoded (libopus in WebAssembly) and re-encoded into the lesson MP3.
  await expect
    .poll(async () => (await (await request.get(`${API_URL}/api/audio-lessons/${id}`, { headers })).json()).lesson.status, { timeout: 90_000 })
    .toBe('ready');

  await page.gotoAuthenticated(`/audio-lessons/${id}`);
  await expect(page.getByText('✓ Saved on this phone · plays offline')).toBeVisible({ timeout: 30000 });
  const clipRow = page.locator('.al-line-clip');
  await expect(clipRow.locator('.al-line-clip-label')).toHaveText('🎙 你在课上说的');
  await expect(clipRow.locator('.al-line-text')).toHaveText('我昨天去了公园走路。');
  // The file is one real MP3 the player reads to the end.
  const duration = await page.getByTestId('lesson-audio').evaluate(async (a: HTMLAudioElement) => {
    if (a.readyState < 1) await new Promise((r) => a.addEventListener('loadedmetadata', r, { once: true }));
    return a.duration;
  });
  expect(duration).toBeGreaterThan(8);
});

test('the private podcast feed: copy, fetch like a podcast app, Range, reset', async ({ authenticatedPage: page }) => {
  test.setTimeout(120_000);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.gotoAuthenticated('/audio-lessons');
  await page.getByRole('radio', { name: /Sleep/ }).click();
  await page.getByLabel(/Paste some Chinese/).fill('我家旁边有一个邮局，邮局在银行旁边。我常常去邮局给妈妈寄信。');
  await page.getByRole('button', { name: '🎧 Make the lesson' }).click();
  await expect(page.getByRole('button', { name: 'Play 银行和邮局' })).toBeVisible({ timeout: 60000 });

  await page.getByTestId('al-podcast-link').click();
  await expect(page).toHaveURL(/\/settings\/listening\?focus=podcast-feed$/);
  const section = page.getByTestId('podcast-feed');
  // Shown masked; Copy copies the whole link.
  await expect(section.getByTestId('podcast-feed-url')).toContainText(/\/api\/podcast\/[A-Za-z0-9_-]{4}…[A-Za-z0-9_-]{4}\/feed\.xml/, { timeout: 30000 });
  await section.getByTestId('podcast-feed-copy').click();
  await expect(section.getByTestId('podcast-feed-copy')).toHaveText('✓ Copied');
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toMatch(/\/api\/podcast\/[A-Za-z0-9_-]{43}\/feed\.xml$/);
  await expect(section.getByRole('link', { name: 'Open in podcast app' })).toHaveAttribute('href', url.replace(/^https?:/, 'podcast:'));

  // What a podcast app does: no cookies, no login.
  const app = await playwrightRequest.newContext();
  const feed = await app.get(url);
  expect(feed.status()).toBe(200);
  expect(feed.headers()['content-type']).toContain('application/rss+xml');
  const xml = await feed.text();
  expect(xml).toContain('<title>银行和邮局</title>');
  const enclosure = /<enclosure url="([^"]+)" length="(\d+)" type="audio\/mpeg"\/>/.exec(xml);
  expect(enclosure).not.toBeNull();
  const part = await app.get(enclosure![1], { headers: { Range: 'bytes=0-1023' } });
  expect(part.status()).toBe(206);
  expect(part.headers()['content-range']).toBe(`bytes 0-1023/${enclosure![2]}`);
  expect((await part.body()).length).toBe(1024);

  // Reset: the old link (feed and file) stops working at once.
  page.once('dialog', (d) => d.accept());
  await section.getByTestId('podcast-feed-reset').click();
  await expect(async () => {
    await section.getByTestId('podcast-feed-copy').click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).not.toBe(url);
  }).toPass({ timeout: 15000 });
  expect((await app.get(url)).status()).toBe(404);
  expect((await app.get(enclosure![1])).status()).toBe(404);
  const fresh = await page.evaluate(() => navigator.clipboard.readText());
  expect((await app.get(fresh)).status()).toBe(200);
  await app.dispose();
});
