import { expect, type Page } from '@playwright/test';

/**
 * Start an in-call game from the open games menu (ActivityPickerSheet): the games sit in category
 * sub-menus, so a spec finds one by its id in the menu's search (Review together / a prepared one is
 * on the top level).
 */
export async function pickGame(page: Page, id: string) {
  const picker = page.getByTestId('activity-picker');
  await expect(picker).toBeVisible({ timeout: 15000 });
  if (id !== 'review-together' && !id.startsWith('prepared:')) await picker.getByTestId('games-search').fill(id);
  await picker.locator(`[data-testid="activity-picker-row"][data-activity="${id}"]`).click();
}
