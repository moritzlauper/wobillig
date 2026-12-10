import { test, expect } from '@playwright/test';

// Playwright sets navigator.webdriver and a HeadlessChrome User-Agent, like the bots in the visitor statistics.
test('scripted browsers load no Vercel Analytics and send no counts', async ({ page }) => {
  const counted: string[] = [];
  page.on('request', request => {
    if (request.url().includes('/_vercel/insights') || (request.url().endsWith('/api/categories') && request.method() === 'POST')) counted.push(request.url());
  });
  await page.route('**/api/categories', route => route.fulfill({ json: { counts: {} } }));
  await page.goto('/');
  await expect(page.locator('#count')).not.toHaveText('Laden …');
  await page.locator('#drink-beer').click();
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide')));
  await page.goto('/cappuccino-lausanne');
  await page.waitForLoadState('networkidle');
  expect(counted).toEqual([]);
});
