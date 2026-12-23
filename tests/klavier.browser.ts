import { expect, test, type Page } from '@playwright/test';

const url = '/klavier-k7m3/index.html';
type Watching = { task: { all: number[]; need: number[]; bass?: number } } | null;
type Asks = { expected?: { midi: number; t: number }[]; notes?: { midi: number; at: number }[]; sixteenth?: number } | null;
type Klavier = { state: { tones: number; chords: object; licks: object; finger: Record<string, { r?: object }>; settings: { input: string } }; session: { asks: Asks } | null; input: { watching: Watching; midiMessage(m: { data: number[]; timeStamp: number }): void } };
declare global { interface Window { klavier: Klavier } }

// A MIDI keyboard that exists only here, and a stored choice for it.
async function withMidi(page: Page) {
  await page.addInitScript(() => {
    if (!localStorage.getItem('klavier.v1')) localStorage.setItem('klavier.v1', JSON.stringify({ v: 1, settings: { input: 'midi' } }));
    Object.assign(navigator, { requestMIDIAccess: async () => ({ inputs: new Map([['a', { state: 'connected', name: 'Testklavier' }]]) }) });
  });
}
const key = (page: Page, midi: number, on: boolean) => page.evaluate(([m, v]) => window.klavier.input.midiMessage({ data: [v ? 0x90 : 0x80, m, v], timeStamp: performance.now() }), [midi, on ? 90 : 0]);

test('the page is unlisted and fits a phone', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
  await expect(page.getByRole('button', { name: 'Runde spielen' })).toBeVisible();
  for (const name of ['Stand', 'Eingang', 'Klang']) {
    await page.getByRole('button', { name, exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: /Zurück|Fertig/ }).click();
  }
  expect(errors).toEqual([]);
});

test('a chord counts once it is right, and the tones stay', async ({ page }) => {
  await withMidi(page); await page.goto(url);
  await page.locator('.white.chords').click(); await page.getByRole('button', { name: 'Los' }).click();
  await page.waitForFunction(() => window.klavier.input.watching);
  const need = await page.evaluate(() => window.klavier.input.watching!.task.need);
  await key(page, 60 + ((need[0] + 1) % 12), true);
  await expect(page.locator('.stage .tip')).toContainText('gehört nicht dazu');
  await key(page, 60 + ((need[0] + 1) % 12), false);
  for (const pc of need) await key(page, 60 + pc, true);
  await expect(page.locator('.stage .tip')).toContainText(/\d\.\d s/);
  for (const pc of need) await key(page, 60 + pc, false);
  await page.getByRole('button', { name: 'Beenden' }).click();
  await expect(page.getByRole('button', { name: 'Runde spielen' })).toBeVisible();
  const tones = await page.evaluate(() => window.klavier.state.tones); expect(tones).toBeGreaterThan(0);
  await page.reload(); expect(await page.evaluate(() => window.klavier.state.tones)).toBe(tones);
});

test('an even run raises the tempo, an echo by ear opens the next key', async ({ page }) => {
  test.setTimeout(60_000);
  await withMidi(page); await page.goto(url);
  await page.evaluate(() => {
    let done: unknown = null;
    const hit = (m: number, t: number) => { for (const [v, d] of [[80, 0], [0, 90]]) setTimeout(() => window.klavier.input.midiMessage({ data: [v ? 0x90 : 0x80, m, v], timeStamp: t + d }), t + d - performance.now()); };
    setInterval(() => {
      const a = window.klavier.session?.asks; if (!a || a === done) return; done = a;
      a.expected?.forEach(n => hit(n.midi, n.t + 30));
      a.notes?.forEach(n => hit(n.midi, performance.now() + 200 + n.at * a.sixteenth! * 1000));
    }, 20);
  });
  await page.locator('.white.finger').click(); await page.getByRole('button', { name: 'Los' }).click();
  await expect(page.locator('.stage h2')).toHaveText('Sauber', { timeout: 25_000 });
  await expect(page.locator('.stage')).toContainText('32 von 32 Tönen');
  await page.getByRole('button', { name: 'Beenden' }).click(); await page.locator('.summary, .home').first().waitFor();
  if (await page.locator('body.summary').count()) await page.getByRole('button', { name: 'Zur Übersicht' }).click();
  await page.locator('.white.echo').click(); await page.getByRole('button', { name: 'Los' }).click();
  await expect(page.locator('.stage h2')).toContainText('Nach Gehör in', { timeout: 15_000 });
});

test('the screen keys work without any instrument', async ({ page }) => {
  await page.goto(url);
  await page.getByRole('button', { name: 'Eingang', exact: true }).click(); await page.locator('.card[data-kind=touch]').click();
  await page.locator('.key[data-midi="64"]').click({ position: { x: 5, y: 150 } });
  await expect(page.locator('.heard')).toContainText('E');
  await page.keyboard.press('h'); await expect(page.locator('.heard')).toContainText('A');
  expect(await page.evaluate(() => window.klavier.state.settings.input)).toBe('touch');
});
