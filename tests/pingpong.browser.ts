import { expect, test } from '@playwright/test';

test('Zürich menu opens the table map, schools and individual sources work on mobile', async ({ page }) => {
  await page.goto('/');
  await page.locator('#categories-toggle').click();
  await page.getByRole('link', { name: 'Pingpong in Zürich' }).click();
  await expect(page.locator('#count')).toHaveText(/\d+ Einträge/);
  await page.locator('#access').selectOption('school');
  await page.getByRole('searchbox').fill('Brunnenhof');
  await expect(page.locator('#count')).toHaveText(/[1-9]\d* Eintr/);
  await page.getByRole('button', { name: 'Liste öffnen' }).click();
  await page.locator('.result').first().click();
  const popup = page.locator('.leaflet-popup');
  await expect(popup).toContainText('Schule Brunnenhof');
  await expect(popup).toContainText('Schulbetrieb');
  await expect(popup.getByRole('link', { name: 'Kartierter Tisch' })).toHaveAttribute('href', /openstreetmap\.org\/node\/\d+/);
  const permalink = await popup.getByRole('link', { name: 'Direktlink' }).getAttribute('href');
  await page.goto(permalink!);
  await expect(popup).toContainText('Schule Brunnenhof');
  await page.getByRole('button', { name: 'Luftbild', exact: true }).click();
  await expect(page.locator('#aerial')).toHaveAttribute('aria-pressed', 'true');
});

test('filters agree with markers and an approximate playground remains identifiable', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto('/pingpong');
  await expect(page.locator('#count')).toHaveText(/\d+ Einträge/);
  await page.locator('#district').selectOption('12');
  await page.locator('#access').selectOption('public');
  await page.getByRole('searchbox').fill('Mattenhof');
  await expect(page.locator('#count')).toHaveText('1 Eintrag');
  await expect(page.locator('.marker')).toHaveCount(1);
  await page.locator('.marker').click();
  await expect(page.locator('.leaflet-popup')).toContainText('Ungefähre Lage');
  await page.locator('#district').selectOption('1');
  await expect(page.locator('#count')).toHaveText('0 Einträge');
  await expect(page.locator('.marker')).toHaveCount(0);
  await expect(page.locator('#list')).toContainText('Keine Treffer');
  await page.getByRole('button', { name: 'Quellen & Erfassung' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('winter access expires without requiring a fresh import', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-05-01T12:00:00Z'));
  await page.goto('/pingpong/');
  await expect(page.locator('#count')).toHaveText(/\d+ Einträge/);
  await page.getByRole('searchbox').fill('Freibad Allenmoos');
  await expect(page.locator('#count')).toHaveText('0 Einträge');
});
