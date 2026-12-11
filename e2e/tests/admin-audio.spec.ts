import { test, expect, Page, APIRequestContext } from '@playwright/test';

/**
 * /admin/audio — the TTS provider settings (docs/AUDIO.md "Providers").
 *
 * The admin adds Azure to the stored-clip order, moves it to the top, saves,
 * reloads and finds the order kept; then resets to the defaults so no other
 * spec sees a changed provider order. Locally no provider keys are set, so the
 * cards say "Not configured" — the order is still editable (skipped at run time).
 *
 * Self-contained: seeds an admin through /api/test/auth (E2E_TEST_MODE=true).
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

interface SeededUser { id: string; email: string; token: string }

async function seedAdmin(request: APIRequestContext): Promise<SeededUser> {
  const email = `audio-admin-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const res = await request.post(`${API}/api/test/auth`, { data: { email, name: 'Audio admin', is_admin: true } });
  expect(res.ok()).toBeTruthy();
  const r = (await res.json()) as { user: { id: string }; session_token: string };
  return { id: r.user.id, email, token: r.session_token };
}

async function resetSettings(request: APIRequestContext, token: string) {
  await request.put(`${API}/api/admin/audio/settings`, {
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    data: JSON.stringify({ reset: true }),
  });
}

async function storedOrder(page: Page): Promise<string[]> {
  return page
    .getByTestId('audio-order-stored')
    .locator('.audio-order-row:not(.excluded)')
    .evaluateAll((rows) => rows.map((r) => r.getAttribute('data-provider') ?? ''));
}

test.use({ viewport: { width: 412, height: 915 } });

test.describe('admin: audio providers', () => {
  test('non-admins get 403 from the audio settings API', async ({ request }) => {
    const res = await request.post(`${API}/api/test/auth`, { data: { email: `audio-user-${Date.now()}@test.e2e`, name: 'Not admin' } });
    const { session_token } = (await res.json()) as { session_token: string };
    const r = await request.get(`${API}/api/admin/audio/settings`, { headers: { Authorization: `Bearer ${session_token}` } });
    expect(r.status()).toBe(403);
  });

  test('reorders the stored-clip providers, saves, and keeps it after a reload', async ({ page, request }) => {
    const admin = await seedAdmin(request);
    await resetSettings(request, admin.token);
    try {
      // From the Admin page's shortcut.
      await page.goto(`/admin?session_token=${admin.token}`);
      await page.getByRole('link', { name: /Audio providers/ }).click();
      await expect(page).toHaveURL(/\/admin\/audio$/);

      await expect(page.getByTestId('provider-card-minimax')).toBeVisible();
      await expect(page.getByTestId('provider-card-azure')).toBeVisible();
      await expect(page.getByTestId('provider-card-google')).toBeVisible();
      await expect(page.getByTestId('audio-save')).toBeDisabled();
      expect(await storedOrder(page)).toEqual(['minimax']);

      // Add Azure (appended last), then move it up to first.
      await page.getByTestId('order-include-stored-azure').check();
      expect(await storedOrder(page)).toEqual(['minimax', 'azure']);
      await page.getByTestId('order-up-stored-azure').click();
      expect(await storedOrder(page)).toEqual(['azure', 'minimax']);

      // An invalid value blocks Save with an inline problem; fixing it unblocks it.
      const rpm = page.getByTestId('provider-rpm-azure');
      await rpm.fill('0');
      await expect(page.getByTestId('audio-problems')).toContainText('max_rpm');
      await expect(page.getByTestId('audio-save')).toBeDisabled();
      await rpm.fill('15');
      await expect(page.getByTestId('audio-problems')).toHaveCount(0);

      await expect(page.getByTestId('audio-save')).toBeEnabled();
      await page.getByTestId('audio-save').click();
      await expect(page.getByText(/^Saved/)).toBeVisible();
      await expect(page.getByTestId('audio-save')).toBeDisabled();

      await page.reload();
      await expect(page.getByTestId('provider-card-azure')).toBeVisible();
      expect(await storedOrder(page)).toEqual(['azure', 'minimax']);

      // The server agrees.
      const res = await request.get(`${API}/api/admin/audio/settings`, { headers: { Authorization: `Bearer ${admin.token}` } });
      const body = (await res.json()) as { settings: { stored_order: string[]; live_order: string[] } };
      expect(body.settings.stored_order).toEqual(['azure', 'minimax']);
      expect(body.settings.live_order).toEqual(['minimax', 'google']);

      // The upgrade window (docs/AUDIO.md "Upgrade window"): no limit by default; 5 days is kept.
      const windowSelect = page.getByTestId('audio-upgrade-window');
      await expect(windowSelect).toHaveValue('');
      await expect(windowSelect).toBeEnabled();
      await windowSelect.selectOption('5');
      await page.getByTestId('audio-save').click();
      await expect(page.getByText(/^Saved/)).toBeVisible();
      await page.reload();
      await expect(page.getByTestId('audio-upgrade-window')).toHaveValue('5');
      const after = await request.get(`${API}/api/admin/audio/settings`, { headers: { Authorization: `Bearer ${admin.token}` } });
      expect(((await after.json()) as { settings: { upgrade_backup_window_days: number | null } }).settings.upgrade_backup_window_days).toBe(5);
      // Without the upgrade the window does nothing: the picker is off.
      await page.getByTestId('audio-upgrade-toggle').uncheck();
      await expect(page.getByTestId('audio-upgrade-window')).toBeDisabled();

      // Reset to defaults from the page (two-step confirm).
      await page.getByTestId('audio-reset').click();
      await page.getByTestId('audio-reset-confirm').click();
      await expect(page.getByText(/Back to the default settings/)).toBeVisible();
      expect(await storedOrder(page)).toEqual(['minimax']);
    } finally {
      await resetSettings(request, admin.token);
    }
  });

  test('voice pool: plays a sample, ticks voices with a speed, saves; the house voice stays in', async ({ page, request }) => {
    const M = 'Chinese (Mandarin)_';
    const admin = await seedAdmin(request);
    await resetSettings(request, admin.token);
    try {
      await page.goto(`/admin/audio?session_token=${admin.token}`);
      const pool = page.getByTestId('voice-pool');
      await expect(pool).toBeVisible();
      await expect(page.getByTestId('voice-pool-count')).toHaveText('1 voice');

      // The house voice: ticked and can't be unticked.
      const house = page.getByTestId(`pool-voice-${M}Radio_Host`).getByRole('checkbox');
      await expect(house).toBeChecked();
      await expect(house).toBeDisabled();
      // Nothing that isn't plain Mandarin is offered, nor the voices removed by ear (Dec 2026).
      await expect(pool.getByText('Sweet Lady')).toHaveCount(0);
      await expect(page.getByTestId(`pool-voice-${M}News_Anchor`)).toHaveCount(0);
      await expect(page.getByTestId(`pool-voice-${M}Mature_Woman`)).toHaveCount(0);
      // MiniMax's female role voice is Kind-hearted Auntie (News Anchor is no longer an option).
      await expect(page.getByTestId('provider-voice-minimax-female')).toHaveValue(`${M}Kind-hearted_Antie`);
      await expect(page.getByTestId('provider-voice-minimax-female').locator(`option[value="${M}News_Anchor"]`)).toHaveCount(0);

      // ▶ a sample (the E2E stand-in: no provider call).
      const sample = page.waitForResponse((r) => r.url().includes('/api/admin/audio/pool-sample') && r.request().method() === 'POST');
      await page.getByTestId(`pool-play-${M}Kind-hearted_Antie`).click();
      expect((await sample).status()).toBe(200);

      // Tick two voices, slow one down.
      await page.getByTestId(`pool-voice-${M}Kind-hearted_Antie`).getByRole('checkbox').check();
      await page.getByTestId(`pool-voice-${M}Gentleman`).getByRole('checkbox').check();
      await page.getByTestId(`pool-speed-${M}Kind-hearted_Antie`).selectOption('0.9');
      await expect(page.getByTestId('voice-pool-count')).toHaveText('3 voices');
      await expect(page.getByTestId('voice-pool-balance')).toContainText('1 female · 2 male');
      await page.getByTestId('audio-save').click();
      await expect(page.getByText(/^Saved/)).toBeVisible();

      await page.reload();
      await expect(page.getByTestId(`pool-voice-${M}Kind-hearted_Antie`).getByRole('checkbox')).toBeChecked();
      await expect(page.getByTestId(`pool-speed-${M}Kind-hearted_Antie`)).toHaveValue('0.9');
      const res = await request.get(`${API}/api/admin/audio/settings`, { headers: { Authorization: `Bearer ${admin.token}` } });
      const body = (await res.json()) as { settings: { voice_pool: Array<{ id: string; speed_factor: number }> } };
      expect(body.settings.voice_pool).toEqual([
        { id: `${M}Radio_Host`, speed_factor: 1 },
        { id: `${M}Gentleman`, speed_factor: 1 },
        { id: `${M}Kind-hearted_Antie`, speed_factor: 0.9 },
      ]);

      // MiniMax's own list (the E2E stand-in): a sweet / regional voice is marked as left out.
      await page.getByTestId('voice-pool-check').click();
      await expect(page.getByTestId('voice-pool-minimax')).toContainText('Sweet Lady');
      await expect(page.getByTestId('voice-pool-minimax')).toContainText('left out');
      // …and a voice removed by ear says so (so nobody adds it back).
      await expect(page.getByTestId('voice-pool-minimax')).toContainText('removed by ear (Dec 2026): sounds Cantonese');

      // A voice outside the curated list is refused by the API.
      const bad = await request.put(`${API}/api/admin/audio/settings`, {
        headers: { Authorization: `Bearer ${admin.token}`, 'content-type': 'application/json' },
        data: JSON.stringify({ voice_pool: [`${M}Sweet_Lady`] }),
      });
      expect(bad.status()).toBe(400);
      // So is a voice removed by ear, in the pool or as a role voice.
      for (const data of [{ voice_pool: [`${M}Radio_Host`, `${M}News_Anchor`] }, { providers: { minimax: { voices: { female: `${M}Mature_Woman` } } } }]) {
        const removed = await request.put(`${API}/api/admin/audio/settings`, {
          headers: { Authorization: `Bearer ${admin.token}`, 'content-type': 'application/json' },
          data: JSON.stringify(data),
        });
        expect(removed.status()).toBe(400);
        expect(JSON.stringify(await removed.json())).toContain('removed by ear');
      }
    } finally {
      await resetSettings(request, admin.token);
    }
  });
});
