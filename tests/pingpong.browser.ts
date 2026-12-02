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

test('school search finds the same tables by either campus name', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto('/pingpong');
  const search = page.getByRole('searchbox');
  await expect(page.locator('#count')).toHaveText(/\d+ Einträge/);
  for (const name of ['Münchhalde', 'Pavillon Riesbach']) {
    await search.fill(name);
    await expect(page.locator('#count')).toHaveText('2 Einträge');
    await expect(page.locator('.result').first()).toContainText('Münchhalde und Pavillon Riesbach');
  }
  await page.locator('.result').first().click();
  await expect(page.locator('.leaflet-popup')).toContainText('Gemeinsames Schulareal von Münchhalde und Pavillon Riesbach');
});

test('surveyed tables link to their aerial proof and the open school list explains the gaps', async ({ page }) => {
  await page.goto('/pingpong?ort=survey%2Fvo299-1');
  const popup = page.locator('.leaflet-popup');
  await expect(popup).toContainText('Schule Schauenberg');
  await expect(popup).toContainText('Schulbetrieb hat Vorrang');
  const photo = await popup.getByRole('link', { name: 'Orthofoto Kanton Zürich 2026' }).getAttribute('href');
  const response = await page.request.get(photo!);
  expect(response.headers()['content-type']).toContain('image/jpeg');
  await page.getByRole('button', { name: 'Quellen & Erfassung' }).click();
  await page.locator('#school-review summary').click();
  const school = page.locator('#school-review li').filter({ hasText: 'Apfelbaum' });
  await expect(school).toContainText('Solarmodulen');
  await expect(school.getByRole('link', { name: 'Hinweis vor Ort eintragen' })).toHaveAttribute('href', /note\/new#map=19\/47\./);
  await expect(page.locator('#school-review li').filter({ hasText: 'Schauenberg' })).toHaveCount(0);
});
