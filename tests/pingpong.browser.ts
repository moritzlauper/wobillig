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

test('my location ranks matching tables, survives switching views and can be turned off', async ({ context, page }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 47.4136222, longitude: 8.5108462, accuracy: 12 });
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto('/pingpong');
  const locate = page.getByRole('button', { name: 'Mein Standort' });
  await expect(locate).toBeEnabled();
  await expect(page.locator('.user-location')).toHaveCount(0);
  await page.getByRole('button', { name: 'Liste öffnen' }).click();
  const first = page.locator('.result').first();
  const alphabetical = await first.innerText();
  await locate.click();
  await expect(locate).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toContainText('Schule Schauenberg');
  await expect(first).toContainText('Unter 10 m Luftlinie');
  await page.getByRole('button', { name: 'Karte öffnen' }).click();
  await expect(page.locator('.user-location')).toBeInViewport();
  await page.locator('#access').selectOption('school');
  await page.getByRole('searchbox').fill('Buhn');
  await page.getByRole('button', { name: 'Liste öffnen' }).click();
  await expect(first).toContainText('Schule Buhn');
  await expect(first).toContainText(/km Luftlinie/);
  const matchingCount = await page.locator('#count').innerText();
  await first.click();
  await expect(page.locator('.leaflet-popup')).toContainText(/km Luftlinie/);
  await locate.click();
  await expect(page.locator('.user-location')).toHaveCount(0);
  await expect(page.locator('#count')).toHaveText(matchingCount);
  await page.locator('#access').selectOption('');
  await page.getByRole('searchbox').fill('');
  await page.getByRole('button', { name: 'Liste öffnen' }).click();
  await expect(first).toHaveText(alphabetical, { useInnerText: true });
});

test('denied location explains the permission and a second attempt can succeed', async ({ context, page }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 47.38, longitude: 8.54 });
  await page.addInitScript(() => {
    const geo = navigator.geolocation;
    const original = geo.getCurrentPosition.bind(geo);
    geo.getCurrentPosition = (_success, error) => {
      geo.getCurrentPosition = original;
      error?.({ code: 1, message: 'Denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
    };
  });
  await page.goto('/pingpong');
  const locate = page.getByRole('button', { name: 'Mein Standort' });
  await locate.click();
  await expect(page.locator('#location-status')).toContainText('Standort gesperrt');
  await expect(locate).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.user-location')).toHaveCount(0);
  await locate.click();
  await expect(page.locator('.user-location')).toBeInViewport();
  await expect(page.locator('#location-status')).toContainText('Nächste Tische zuerst');
});
