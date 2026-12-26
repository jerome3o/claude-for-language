import { test, expect, Page, APIRequestContext } from '@playwright/test';

/**
 * Bottom tab bar + role-aware navigation + landing preference.
 *
 * Self-contained: seeds its own users through the E2E test-auth endpoint
 * (E2E_TEST_MODE=true) and the public API, so it does not depend on the
 * shared auth fixture. Defaults match e2e/playwright.config.ts; override with
 * E2E_API_URL / E2E_BASE_URL when running against other ports.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

interface SeededUser { id: string; email: string; token: string }

async function api<T = unknown>(
  request: APIRequestContext,
  path: string,
  opts: { method?: 'GET' | 'POST' | 'PUT'; token?: string; data?: unknown } = {},
): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: {
      'content-type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) {
    throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

async function seedUser(request: APIRequestContext, tag: string): Promise<SeededUser> {
  const email = `nav-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', {
    method: 'POST',
    data: { email, name: `Nav ${tag}` },
  });
  return { id: r.user.id, email, token: r.session_token };
}

const WORDS: [string, string, string][] = [
  ['你好', 'nǐ hǎo', 'hello'], ['谢谢', 'xièxie', 'thank you'], ['再见', 'zàijiàn', 'goodbye'],
  ['咖啡', 'kāfēi', 'coffee'], ['火车', 'huǒchē', 'train'], ['朋友', 'péngyou', 'friend'],
];

async function seedDeck(request: APIRequestContext, u: SeededUser, name: string, words = 0) {
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token: u.token, data: { name } });
  for (const [hanzi, pinyin, english] of WORDS.slice(0, words)) {
    await api(request, `/api/decks/${deck.id}/notes`, { method: 'POST', token: u.token, data: { hanzi, pinyin, english } });
  }
  return deck;
}

/** tutor invites student as their tutor; the student accepts. */
async function pair(request: APIRequestContext, tutor: SeededUser, student: SeededUser) {
  const r = await api<{ type: string; data: { id: string } }>(request, '/api/relationships', {
    method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' },
  });
  await api(request, `/api/relationships/${r.data.id}/accept`, { method: 'POST', token: student.token });
  return r.data.id;
}

async function login(page: Page, u: SeededUser, path = '/') {
  const sep = path.includes('?') ? '&' : '?';
  await page.goto(`${path}${sep}session_token=${u.token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
}

const bar = (page: Page) => page.getByTestId('tab-bar');

/** The bar's bottom edge sits exactly on the bottom of the viewport. */
async function expectBarAnchored(page: Page, label: string) {
  await expect(bar(page), label).toBeVisible();
  const m = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="tab-bar"]')!;
    const r = el.getBoundingClientRect();
    return {
      bottom: r.bottom,
      top: r.top,
      innerHeight: window.innerHeight,
      docWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      pos: getComputedStyle(el).position,
    };
  });
  expect(Math.abs(m.bottom - m.innerHeight), `${label}: bar bottom ${m.bottom} vs innerHeight ${m.innerHeight}`).toBeLessThanOrEqual(1);
  expect(m.pos, label).toBe('fixed');
  expect(m.innerHeight - m.top, `${label}: bar height`).toBeGreaterThanOrEqual(44);
  expect(m.docWidth, `${label}: no horizontal scroll`).toBeLessThanOrEqual(m.innerWidth);
}

/** Every tab is at least 44px tall and its label at least 12px. */
async function expectTargets(page: Page) {
  const items = bar(page).locator('.tab-bar-item');
  const n = await items.count();
  expect(n).toBeGreaterThanOrEqual(4);
  for (let i = 0; i < n; i++) {
    const box = await items.nth(i).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    const fs = await items.nth(i).locator('.tab-bar-label').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(fs).toBeGreaterThanOrEqual(12);
  }
}

/** Nothing in the document ends below the top of the bar once scrolled to the bottom. */
async function expectNothingHidden(page: Page, label: string) {
  // Let per-deck stats etc. arrive first: they change the page height.
  await page.waitForLoadState('networkidle');
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(150);
  }
  const m = await page.evaluate(() => {
    const barEl = document.querySelector('[data-testid="tab-bar"]')!;
    const barTop = barEl.getBoundingClientRect().top;
    // deepest visible content bottom, ignoring fixed overlays
    let maxBottom = 0;
    let offender = '';
    const root = document.getElementById('root')!;
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
      if (barEl.contains(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.position === 'fixed') continue;
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.bottom > maxBottom) { maxBottom = r.bottom; offender = el.tagName + '.' + el.className; }
    }
    return { barTop, maxBottom, offender, innerHeight: window.innerHeight,
      scrolledToEnd: Math.abs(window.innerHeight + window.scrollY - document.documentElement.scrollHeight) <= 1 };
  });
  expect(m.scrolledToEnd, `${label}: scrolled to the end`).toBe(true);
  expect(m.maxBottom, `${label}: content (${m.offender}) ends below the bar top`).toBeLessThanOrEqual(m.barTop + 0.5);
}

const VIEWPORTS = [
  { name: 'phone portrait', width: 412, height: 915 },
  { name: 'phone with keyboard', width: 412, height: 700 },
  { name: 'unfolded', width: 840, height: 1000 },
  { name: 'desktop', width: 1280, height: 800 },
];

test.describe('bottom tab bar', () => {
  let student: SeededUser;

  test.beforeAll(async ({ request }) => {
    student = await seedUser(request, 'student');
    // A long page: 30 decks
    for (let i = 1; i <= 30; i++) {
      await seedDeck(request, student, `第${i}课 词汇`, i === 1 ? 3 : 0);
    }
  });

  for (const vp of VIEWPORTS) {
    test(`stays anchored at ${vp.width}×${vp.height} (${vp.name})`, async ({ page, request }) => {
      void request;
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await login(page, student, '/');

      await expectBarAnchored(page, 'after load');
      await expectTargets(page);

      // Long page: the deck list with 30 decks (More → Decks; Decks left the bar for Chats)
      await page.getByTestId('tab-bar').locator('[data-tab="more"]').click();
      await page.getByRole('link', { name: /^Decks & words/ }).click();
      await page.getByRole('link', { name: 'Decks', exact: true }).click();
      await expect(page).toHaveURL(/\/decks$/);
      await expect(bar(page).locator('[data-tab="more"]')).toHaveAttribute('aria-current', 'page');
      await expect(page.getByTestId('deck-card').first()).toBeVisible();
      await expect(page.getByTestId('deck-card')).toHaveCount(30);
      await expectBarAnchored(page, 'decks page');
      await expectNothingHidden(page, 'decks page');
      await expectBarAnchored(page, 'after scrolling to the bottom');

      // Viewport resize (keyboard opening/closing, toolbar collapsing)
      await page.setViewportSize({ width: vp.width, height: Math.max(400, vp.height - 300) });
      await page.waitForTimeout(100);
      await expectBarAnchored(page, 'after shrinking the viewport');
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(100);
      await expectBarAnchored(page, 'after restoring the viewport');

      // Focused input (the search field) stays above the bar
      const search = page.getByTestId('decks-search');
      await search.focus();
      const sb = await search.boundingBox();
      const bb = await bar(page).boundingBox();
      expect(sb!.y + sb!.height).toBeLessThanOrEqual(bb!.y);

      // Navigating between tabs
      for (const tab of ['progress', 'chats', 'more', 'study']) {
        await bar(page).locator(`[data-tab="${tab}"]`).click();
        await page.waitForLoadState('networkidle');
        await expect(bar(page).locator(`[data-tab="${tab}"]`)).toHaveAttribute('aria-current', 'page');
        if (tab === 'chats' && vp.width >= 900) {
          // The desktop chats: the same bar stands at the left of the list (docs/CHAT.md "Desktop").
          await expect(page.getByTestId('chats-desk')).toBeVisible();
          const rail = (await bar(page).boundingBox())!;
          expect(rail.x).toBeLessThan(10);
          expect(rail.width).toBeLessThan(100);
          await expect(page.locator('html')).not.toHaveClass(/has-tab-bar/);
          continue;
        }
        await expectBarAnchored(page, `on tab ${tab}`);
        await expectNothingHidden(page, `on tab ${tab}`);
      }
    });
  }

  test('is absent on /study (immersive) and back on the next page', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    // Study is offline-first: let the first sync fill IndexedDB (the home
    // button shows the counts once it has), then start a session.
    // (/study without autostart bounces home; a running session is the immersive page.)
    await login(page, student, '/');
    await expect(page.getByRole('button', { name: /Study today's cards/ })).toBeVisible({ timeout: 30000 });
    await page.goto(`/study?autostart=true&session_token=${student.token}`);
    await expect(page.locator('.study-page-fullscreen')).toBeVisible({ timeout: 30000 });
    await expect(page).toHaveURL(/\/study/);
    await expect(bar(page)).toHaveCount(0);
    await expect(page.locator('html')).not.toHaveClass(/has-tab-bar/);

    await page.goto(`/more?session_token=${student.token}`);
    await expectBarAnchored(page, 'more page after study');
    await expect(page.locator('html')).toHaveClass(/has-tab-bar/);
  });

  test('hides itself when the visual viewport shrinks under a fixed layout viewport (iOS keyboard)', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    await login(page, student, '/decks');
    await expectBarAnchored(page, 'before');
    // Simulate iOS: the layout viewport keeps its height while the visual
    // viewport loses 300px to the keyboard.
    await page.evaluate(() => {
      const vv = window.visualViewport!;
      Object.defineProperty(vv, 'height', { configurable: true, get: () => window.innerHeight - 300 });
      vv.dispatchEvent(new Event('resize'));
    });
    await expect(page.locator('html')).toHaveClass(/tab-bar-keyboard/);
    await page.evaluate(() => {
      const vv = window.visualViewport!;
      Object.defineProperty(vv, 'height', { configurable: true, get: () => window.innerHeight });
      vv.dispatchEvent(new Event('resize'));
    });
    await expect(page.locator('html')).not.toHaveClass(/tab-bar-keyboard/);
    await page.waitForTimeout(400); // the bar slides back in (0.15s transition)
    await expectBarAnchored(page, 'after keyboard closes');
  });
});

test.describe('role-aware tabs and More page', () => {
  test('no Tutor tab: the tutor page is the chat header, its parts are in the chat ⋯ menu', async ({ page, request }) => {
    const student = await seedUser(request, 'student-chat');
    const tutor = await seedUser(request, 'tutor-chat');
    const relId = await pair(request, tutor, student);
    await page.setViewportSize({ width: 412, height: 915 });
    await login(page, student, '/');
    await page.goto(`/connections/${relId}/chat`);
    await expect(page).toHaveURL(new RegExp(`/connections/${relId}/chat/`), { timeout: 30000 });

    await page.getByRole('button', { name: 'Conversation menu' }).click();
    for (const id of ['person', 'lesson_board', 'homework', 'flags', 'tutor_notes']) {
      await expect(page.getByTestId(`chat-person-link-${id}`)).toBeVisible();
    }
    await expect(page.getByTestId('chat-person-link-homework')).toContainText('Homework from Nav');
    await page.getByTestId('chat-person-link-homework').click();
    await expect(page).toHaveURL(new RegExp(`/connections/${relId}#homework$`));
    await expect(page.getByRole('heading', { name: 'Homework from your tutor' })).toBeVisible();
    await page.goBack();

    await page.getByTestId('chat-header-person').click();
    await expect(page).toHaveURL(new RegExp(`/connections/${relId}$`));
    await expect(page.getByText('Your tutor', { exact: true })).toBeVisible();
    await expect(bar(page).locator('[data-tab="more"]')).toHaveAttribute('aria-current', 'page');
  });

  test('a connection request waiting on me shows on Home and opens Tutors & connections', async ({ page, request }) => {
    const student = await seedUser(request, 'student-req');
    const tutor = await seedUser(request, 'tutor-req');
    await api(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
    await page.setViewportSize({ width: 412, height: 915 });
    await login(page, student, '/');
    const banner = page.getByTestId('home-connection-requests');
    await expect(banner).toHaveText(/Nav tutor-req wants to be your tutor/, { timeout: 30000 });
    await banner.click();
    await expect(page).toHaveURL(/\/connections$/);
    await expect(page.getByRole('button', { name: 'Accept' })).toBeVisible();
  });

  test('student account: Study · Chats · Add · Progress · More', async ({ page, request }) => {
    const student = await seedUser(request, 'student2');
    const tutor = await seedUser(request, 'tutor2');
    await pair(request, tutor, student);
    await seedDeck(request, student, '课本', 3);

    await page.setViewportSize({ width: 412, height: 915 });
    await login(page, student, '/');
    await expect(bar(page).locator('.tab-bar-label')).toHaveText(['Study', 'Chats', 'Add', 'Progress', 'More']);

    // ＋ Add (docs/ADD_TAB.md): the tab lit, ONE title; the old /claude lands on the Chats tab's box.
    await bar(page).locator('[data-tab="add"]').click();
    await expect(page).toHaveURL(/\/add$/);
    await expect(page.getByTestId('add-page')).toBeVisible();
    await expect(bar(page).locator('[data-tab="add"]')).toHaveAttribute('aria-current', 'page');

    await page.goto(`/more?session_token=${student.token}`);
    await expect(page.getByRole('heading', { name: 'More' })).toBeVisible();
    // The Tutor tab went (Nov 2026): connections are More → Lessons & homework → Tutors & connections, and /connections lights More.
    await page.getByRole('link', { name: /Lessons & homework/ }).click();
    await page.getByRole('link', { name: /Tutors & connections/ }).click();
    await expect(page).toHaveURL(/\/connections$/);
    await expect(page.getByRole('heading', { name: 'Tutors & connections' })).toBeVisible();
    await expect(bar(page).locator('[data-tab="more"]')).toHaveAttribute('aria-current', 'page');
    // Back goes to the group it was opened from.
    await page.goBack();
    await expect(page).toHaveURL(/\/more\/lessons$/);
    await expect(page.getByRole('link', { name: /Lesson notes/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Readers/ })).toBeVisible();
    await page.goto(`/more?session_token=${student.token}`);
    await expect(page.getByRole('link', { name: /Teaching/ })).toHaveCount(0);
    // Lesson materials left the menus (Oct 2026); the route still works
    await expect(page.getByRole('link', { name: /Lesson materials/ })).toHaveCount(0);
    await page.goto('/more/decks');
    await expect(page.getByRole('link', { name: /Duplicate finder/ })).toBeVisible();

    // Settings: offline audio and Start on under App, the maintenance tools under Advanced
    await page.goto('/settings/app');
    await expect(page.getByTestId('offline-audio')).toBeVisible();
    await expect(page.getByTestId('start-on')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Audio Quality' })).toHaveCount(0);
    await page.goto('/settings/advanced');
    await expect(page.getByRole('heading', { name: 'Audio Quality' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Full Sync/ })).toBeVisible();

    // The private bio moved to the Profile screen
    await page.goto(`/profile?session_token=${student.token}`);
    await expect(page.getByTestId('personal-bio')).toBeVisible();
  });

  test('tutor-only account: Students · Chats · Study · More, no study extras', async ({ page, request }) => {
    const student = await seedUser(request, 'student3');
    const tutor = await seedUser(request, 'tutor3');
    await pair(request, tutor, student);

    await page.setViewportSize({ width: 412, height: 915 });
    // Explicit landing so we can look at the tabs on the study home first
    await api(request, '/api/profile/landing-page', { method: 'PUT', token: tutor.token, data: { landing_page: 'study' } });
    await login(page, tutor, '/');
    await expect(bar(page).locator('.tab-bar-label')).toHaveText(['Students', 'Chats', 'Study', 'More']);

    await page.goto(`/more?session_token=${tutor.token}`);
    // Teaching comes first, the everyday things are tiles
    await expect(page.getByTestId('menu-groups').getByRole('link').first()).toHaveText(/Teaching/);
    await expect(page.getByTestId('menu-shortcuts').getByRole('link', { name: /Lesson library/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Readers/ })).toHaveCount(0);
    await page.goto('/more/lessons');
    await expect(page.getByRole('link', { name: /Video calls/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Lesson notes/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Readers/ })).toHaveCount(0);
    await page.goto('/more/teaching');
    // Homework library and Lesson materials left the menus (Minghui, Oct 2026) — deep links still work
    await expect(page.getByRole('link', { name: /Homework library/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Lesson materials/ })).toHaveCount(0);
    await page.goto(`/homework-library?session_token=${tutor.token}`);
    await expect(page.getByRole('heading', { name: 'Homework library' })).toBeVisible();
    await page.goto(`/materials?session_token=${tutor.token}`);
    await expect(page.getByRole('heading', { name: /materials/i })).toBeVisible();

    await page.goto(`/settings/app?session_token=${tutor.token}`);
    await expect(page.getByTestId('start-on')).toBeVisible();
    await expect(page.getByTestId('offline-audio')).toHaveCount(0);
    await page.goto(`/profile?session_token=${tutor.token}`);
    await expect(page.getByLabel('About me for students')).toBeVisible();
    await expect(page.getByTestId('personal-bio')).toHaveCount(0);
  });

  // Jerome, Dec 2026: "ever since I onboarded them my app now treats me like a tutor".
  test('a learner who gets a student keeps the learner app; "Use the app as" switches it', async ({ page, request }) => {
    const student = await seedUser(request, 'student4');
    const learner = await seedUser(request, 'learner4');
    const relId = await pair(request, learner, student);
    await seedDeck(request, learner, '我的词汇', 3);
    await page.setViewportSize({ width: 412, height: 915 });

    const LEARNER = ['Study', 'Chats', 'Add', 'Progress', 'More'];
    const TEACHER = ['Students', 'Chats', 'Study', 'Progress', 'More'];
    const labels = bar(page).locator('.tab-bar-label');
    await login(page, learner, '/');
    await expect(labels).toHaveText(LEARNER);
    await expect(page).toHaveURL(/\/$/);

    // The student stays easy to reach: More → My students (the dashboard) and their chat in Chats.
    await bar(page).locator('[data-tab="more"]').click();
    await page.getByRole('link', { name: /My students/ }).click();
    await expect(page).toHaveURL(/\/connections$/);
    await expect(page.getByRole('heading', { name: 'My students' })).toBeVisible();
    await expect(page.locator(`a[href^="/connections/${relId}"]`).first()).toBeVisible();
    await expect(bar(page).locator('[data-tab="more"]')).toHaveAttribute('aria-current', 'page');
    await bar(page).locator('[data-tab="chats"]').click();
    await expect(page.locator('.chats-page-teacher')).toHaveCount(0);
    await page.getByRole('button', { name: 'New chat' }).click();
    await expect(page.getByRole('dialog', { name: 'New chat with' }).getByText('your student')).toBeVisible();

    // The switch: on the profile card at the top of More.
    await page.goto(`/more?session_token=${learner.token}`);
    await page.getByRole('link', { name: /Use the app as: Learner/ }).click();
    await expect(page).toHaveURL(/\/settings\/app\?focus=app-mode$/);
    const mode = page.getByTestId('app-mode');
    await expect(mode.getByRole('radio', { name: 'Automatic' })).toHaveAttribute('aria-checked', 'true');
    await mode.getByRole('radio', { name: 'Teacher' }).click();
    await expect(labels).toHaveText(TEACHER);
    expect((await api<{ app_mode: string | null }>(request, '/api/auth/me', { token: learner.token })).app_mode).toBe('teacher');
    await page.goto(`/?session_token=${learner.token}`);
    await expect(page).toHaveURL(/\/connections$/);

    await page.goto(`/settings/app?session_token=${learner.token}`);
    await mode.getByRole('radio', { name: 'Learner' }).click();
    await expect(labels).toHaveText(LEARNER);
    await page.goto(`/?session_token=${learner.token}`);
    await expect(labels).toHaveText(LEARNER);
    await page.waitForTimeout(1000);
    await expect(page).toHaveURL(/\/(\?.*)?$/);

    // Offline: the tabs and the page it opens on come from this device — no flash of the other app.
    // (The dev server has no service worker: only the API is cut off, like a train tunnel.)
    await page.route((url) => url.pathname.startsWith('/api/'), (r) => r.abort());
    await page.goto('/');
    await expect(labels).toHaveText(LEARNER);
  });

  test('someone with students and no decks can choose Learner, and go back to Automatic', async ({ page, request }) => {
    const student = await seedUser(request, 'student5');
    const tutor = await seedUser(request, 'tutor5');
    await pair(request, tutor, student);
    await page.setViewportSize({ width: 412, height: 915 });
    await api(request, '/api/profile/app-mode', { method: 'PUT', token: tutor.token, data: { app_mode: 'learner' } });
    await login(page, tutor, '/');
    await expect(bar(page).locator('.tab-bar-label')).toHaveText(['Study', 'Chats', 'Add', 'Progress', 'More']);
    await page.goto(`/settings/app?session_token=${tutor.token}`);
    await page.getByTestId('app-mode').getByRole('radio', { name: 'Automatic' }).click();
    await expect(bar(page).locator('.tab-bar-label')).toHaveText(['Students', 'Chats', 'Study', 'More']);
    const bad = await request.fetch(`${API}/api/profile/app-mode`, { method: 'PUT', headers: { 'content-type': 'application/json', Authorization: `Bearer ${tutor.token}` }, data: JSON.stringify({ app_mode: 'boss' }) });
    expect(bad.status()).toBe(400);
  });
});

test.describe('landing page', () => {
  test('a student lands on Study; /search redirects into the Decks search', async ({ page, request }) => {
    const student = await seedUser(request, 'landing-student');
    await seedDeck(request, student, '课本', 3);
    await login(page, student, '/');
    await expect(page).toHaveURL(/\/$/);
    await expect(bar(page).locator('[data-tab="study"]')).toHaveAttribute('aria-current', 'page');

    await page.goto(`/search?q=你好&session_token=${student.token}`);
    await expect(page).toHaveURL(/\/decks\?q=/);
    await expect(page.getByTestId('decks-search')).toHaveValue('你好');
    await expect(page.locator('.search-result-hanzi').first()).toHaveText('你好');
  });

  test('automatic: a tutor with students and nothing due lands on Students', async ({ page, request }) => {
    const student = await seedUser(request, 'landing-s2');
    const tutor = await seedUser(request, 'landing-t2');
    await pair(request, tutor, student);
    await login(page, tutor, '/');
    await expect(page).toHaveURL(/\/connections$/);
    await expect(bar(page).locator('[data-tab="students"]')).toHaveAttribute('aria-current', 'page');
    // …but the Study tab still opens the study home (no redirect loop)
    await bar(page).locator('[data-tab="study"]').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(bar(page).locator('[data-tab="study"]')).toHaveAttribute('aria-current', 'page');
  });

  test('automatic: a learner with a student and cards due lands on Study', async ({ page, request }) => {
    const student = await seedUser(request, 'landing-s3');
    const tutor = await seedUser(request, 'landing-t3');
    await pair(request, tutor, student);
    await seedDeck(request, tutor, '我的词汇', 3);
    await login(page, tutor, '/');
    await page.waitForTimeout(1500); // give the counts time to load — must NOT redirect
    await expect(page).toHaveURL(/\/$/);
  });

  test('explicit preference wins: Decks', async ({ page, request }) => {
    const student = await seedUser(request, 'landing-s4');
    await seedDeck(request, student, '课本', 3);
    await api(request, '/api/profile/landing-page', { method: 'PUT', token: student.token, data: { landing_page: 'decks' } });
    await login(page, student, '/');
    await expect(page).toHaveURL(/\/decks$/);
    // Decks is reached from More now, so a deck page lights More up.
    await expect(bar(page).locator('[data-tab="more"]')).toHaveAttribute('aria-current', 'page');

    // Settings shows the choice and it round-trips through /api/auth/me
    await page.goto(`/settings/app?session_token=${student.token}`);
    await expect(page.getByTestId('start-on').getByRole('radio', { name: 'Decks' })).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('start-on').getByRole('radio', { name: 'Study' }).click();
    await expect(page.getByTestId('start-on').getByRole('radio', { name: 'Study' })).toHaveAttribute('aria-checked', 'true');
    const me = await api<{ landing_page: string | null }>(request, '/api/auth/me', { token: student.token });
    expect(me.landing_page).toBe('study');
  });

  test('explicit preference wins: Students, even with cards due', async ({ page, request }) => {
    const student = await seedUser(request, 'landing-s5');
    const tutor = await seedUser(request, 'landing-t5');
    await pair(request, tutor, student);
    await seedDeck(request, tutor, '我的词汇', 3);
    await api(request, '/api/profile/landing-page', { method: 'PUT', token: tutor.token, data: { landing_page: 'students' } });
    await login(page, tutor, '/');
    await expect(page).toHaveURL(/\/connections$/);
  });
});
