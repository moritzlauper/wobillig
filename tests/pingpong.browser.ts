import { expect, test, type Page } from '@playwright/test';

// Pingpong is a category of the Zürich map: the category row stays and switches like any other tab.
const count = (page: Page) => page.locator('#pingpong-count');
const search = (page: Page) => page.locator('#pingpong-search');
const rows = (page: Page) => page.locator('.pingpong-row');

test('the Zürich menu opens pingpong as a category, and another category is one tap away', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.locator('#categories-toggle').click();
  await page.locator('#category-pingpong').click();
  await expect(count(page)).toHaveText(/\d+ Tische/);
  await expect(page).toHaveURL(/\/pingpong$/);
  await expect(page.locator('#category-navigation')).toBeVisible();
  await expect(page.locator('#category-pingpong')).toHaveAttribute('aria-pressed', 'true');
  // The title stays small: no big page heading inside the map.
  await expect(page.locator('#pingpong-view h1')).toHaveCount(0);
  await page.locator('#pingpong-access').selectOption('school');
  await search(page).fill('Brunnenhof');
  await expect(count(page)).toHaveText(/^[1-9]\d* Tisch/);
  await page.locator('#pingpong-show-list').click();
  await rows(page).first().click();
  const popup = page.locator('.leaflet-popup');
  await expect(popup).toContainText('Schule Brunnenhof');
  await expect(popup).toContainText('Schulbetrieb');
  await expect(popup.getByRole('link', { name: 'Kartierter Tisch' })).toHaveAttribute('href', /openstreetmap\.org\/node\/\d+/);
  const permalink = await popup.getByRole('link', { name: 'Direktlink' }).getAttribute('href');
  await page.locator('#pingpong-aerial').click();
  await expect(page.locator('#pingpong-aerial')).toHaveAttribute('aria-pressed', 'true');
  // Back to coffee straight from the category row, as with any other tab.
  await page.locator('#primary-categories button').first().click();
  await expect(page.locator('#pingpong-view')).toBeHidden();
  await expect(page.locator('#map')).toBeVisible();
  await expect(page).not.toHaveURL(/pingpong/);
  await page.goto(permalink!);
  await expect(popup).toContainText('Schule Brunnenhof');
});

test('filters agree with markers and an approximate playground remains identifiable', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto('/pingpong');
  await expect(count(page)).toHaveText(/\d+ Tische/);
  await page.locator('#pingpong-district').selectOption('12');
  await page.locator('#pingpong-access').selectOption('public');
  await search(page).fill('Mattenhof');
  await expect(count(page)).toHaveText('1 Tisch');
  await expect(page.locator('.pingpong-marker')).toHaveCount(1);
  await page.locator('.pingpong-marker').click();
  await expect(page.locator('.leaflet-popup')).toContainText('Ungefähre Lage');
  await page.locator('#pingpong-district').selectOption('1');
  await expect(count(page)).toHaveText('0 Tische');
  await expect(page.locator('.pingpong-marker')).toHaveCount(0);
  await expect(page.locator('#pingpong-results')).toContainText('Keine Treffer');
  await page.locator('#pingpong-info').click();
  await expect(page.locator('#pingpong-sources')).toBeVisible();
});

test('the last category opens again: pingpong after a visit, coffee after leaving it', async ({ page }) => {
  await page.goto('/pingpong');
  await expect(count(page)).toHaveText(/\d+ Tische/);
  await page.goto('/');
  await expect(page.locator('#pingpong-view')).toBeVisible();
  await expect(page).toHaveURL(/\/pingpong$/);
  await page.locator('#primary-categories button').first().click();
  await page.goto('/');
  await expect(page.locator('#pingpong-view')).toBeHidden();
});

test('winter access expires without requiring a fresh import', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-05-01T12:00:00Z'));
  await page.goto('/pingpong/');
  await expect(count(page)).toHaveText(/\d+ Tische/);
  await search(page).fill('Freibad Allenmoos');
  await expect(count(page)).toHaveText('0 Tische');
});

test('school search finds the same tables by either campus name', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto('/pingpong');
  await expect(count(page)).toHaveText(/\d+ Tische/);
  for (const name of ['Münchhalde', 'Pavillon Riesbach']) {
    await search(page).fill(name);
    await expect(count(page)).toHaveText('2 Tische');
    await expect(rows(page).first()).toContainText('Münchhalde und Pavillon Riesbach');
  }
  await rows(page).first().click();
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
  await page.locator('#pingpong-info').click();
  await page.locator('#pingpong-school-review summary').click();
  const school = page.locator('#pingpong-school-review li').filter({ hasText: 'Apfelbaum' });
  await expect(school).toContainText('Solarmodulen');
  await expect(school.getByRole('link', { name: 'Hinweis vor Ort eintragen' })).toHaveAttribute('href', /note\/new#map=19\/47\./);
  await expect(page.locator('#pingpong-school-review li').filter({ hasText: 'Schauenberg' })).toHaveCount(0);
});

test('my location ranks matching tables, survives switching views and can be turned off', async ({ context, page }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 47.4136222, longitude: 8.5108462, accuracy: 12 });
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto('/pingpong');
  const locate = page.locator('#pingpong-locate');
  await expect(count(page)).toHaveText(/\d+ Tische/);
  await expect(page.locator('.pingpong-user')).toHaveCount(0);
  await page.locator('#pingpong-show-list').click();
  const first = rows(page).first();
  const alphabetical = await first.innerText();
  await page.locator('#pingpong-show-map').click();
  await locate.click();
  await expect(locate).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.pingpong-user')).toBeInViewport();
  await page.locator('#pingpong-show-list').click();
  await expect(first).toContainText('Schule Schauenberg');
  await expect(first).toContainText('Unter 10 m');
  await page.locator('#pingpong-access').selectOption('school');
  await search(page).fill('Buhn');
  await expect(first).toContainText('Schule Buhn');
  await expect(first).toContainText(/\d km/);
  const matchingCount = (await count(page).innerText()).replace(/ · .*/, '');
  await page.locator('#pingpong-show-map').click();
  await locate.click();
  await expect(page.locator('.pingpong-user')).toHaveCount(0);
  await expect(count(page)).toHaveText(matchingCount);
  await page.locator('#pingpong-access').selectOption('');
  await search(page).fill('');
  await page.locator('#pingpong-show-list').click();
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
  const locate = page.locator('#pingpong-locate');
  await expect(count(page)).toHaveText(/\d+ Tische/);
  await locate.click();
  await expect(page.locator('#toast')).toContainText('Standort gesperrt');
  await expect(locate).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.pingpong-user')).toHaveCount(0);
  await locate.click();
  await expect(page.locator('.pingpong-user')).toBeInViewport();
  await expect(count(page)).toContainText('nächste zuerst');
});

test('the light filter keeps lit tables and explains the light in the details', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto('/pingpong');
  await expect(count(page)).toHaveText(/\d+ Tische/);
  const total = Number((await count(page).textContent())!.match(/\d+/)![0]);
  await page.locator('#pingpong-light').selectOption('some');
  await expect(count(page)).not.toHaveText(`${total} Tische`);
  const some = Number((await count(page).textContent())!.match(/\d+/)![0]);
  expect(some).toBeGreaterThan(0);
  await page.locator('#pingpong-light').selectOption('lit');
  const lit = Number((await count(page).textContent())!.match(/\d+/)![0]);
  expect(lit).toBeGreaterThan(0);
  expect(lit).toBeLessThan(some);
  await rows(page).first().click();
  await expect(page.locator('.leaflet-popup .pingpong-light')).toContainText('Am Abend beleuchtet');
  await page.locator('#pingpong-info').click();
  await expect(page.locator('#pingpong-light-sources')).toContainText('OpenStreetMap');
});
