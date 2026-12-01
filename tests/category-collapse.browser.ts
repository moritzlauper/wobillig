import { test, expect } from '@playwright/test';

// Uses the published datasets, so ramen, burger, soft drinks and cocktails are available as they are in production.
test('the four most popular available categories lead and the rest sit behind Weitere', async ({ page }) => {
  await page.route('**/api/prices?*', route => route.fulfill({ json: { entries: [] } }));
  await page.route('**/api/categories', route => route.fulfill({ json: { counts: { beer: 50, cocktail: 40, softdrink: 30 } } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('#count')).not.toHaveText('Laden …');
  await expect(page.locator('#primary-categories button')).toHaveText(['Bier', 'Cocktails', 'Softdrinks', 'Kaffee']);
  await page.locator('#categories-toggle').click();
  await expect(page.locator('#additional-categories')).toContainText('Wohnungen');
  await expect(page.locator('#additional-categories')).toContainText('Ramen');
  await expect(page.locator('#additional-categories')).toContainText('Burger');
});
