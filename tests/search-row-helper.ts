import type { Page } from '@playwright/test';

// On phones the venue search opens with the filters unless a search is active.
// The pizza search only shows there once the filters are open.
export async function showPizzaSearch(page: Page) {
  if (!await page.locator('#pizza-query').isVisible()) await page.locator('#filters-toggle').click();
}

export async function showSearch(page: Page) {
  if (!await page.locator('#search').isVisible()) await page.locator('#filters-toggle').click();
}
