import { expect, type Page } from '@playwright/test';

// The site skips statistics for scripted browsers (src/automation.ts); tests that check the statistics hide the Playwright signals.
export async function actAsVisitor(target: Pick<Page, 'addInitScript'>) {
  await target.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
    Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' });
  });
}

type Event = { name: string; data: Record<string, string | number | boolean> };
export async function captureAnalytics(page: Page) {
  await page.route('https://va.vercel-scripts.com/**', route => route.fulfill({ body: '', contentType: 'application/javascript' }));
  await page.route('**/_vercel/insights/**', route => route.fulfill({ body: '', contentType: 'application/javascript' }));
  await page.route('https://gc.zgo.at/**', route => route.fulfill({ body: '', contentType: 'application/javascript' }));
  await actAsVisitor(page);
  await page.addInitScript(() => {
    const events: unknown[] = [];
    // Usage events go in batches to the own counter (src/analytics.ts); read them there.
    const send = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (String(input).endsWith('/api/categories') && init?.method === 'POST' && typeof init.body === 'string' && init.body.includes('"events"')) {
        events.push(...JSON.parse(init.body).events);
        return Promise.resolve(new Response('{}', { headers: { 'Content-Type': 'application/json' } }));
      }
      return send(input, init);
    };
    Object.assign(window, { analyticsEvents: events, va: () => undefined });
  });
}
// Hiding the page sends the queued batch at once instead of after ten seconds.
export const events = (page: Page): Promise<Event[]> => page.evaluate(() => {
  addEventListener('pagehide', () => undefined);
  dispatchEvent(new PageTransitionEvent('pagehide'));
  return (window as unknown as { analyticsEvents: Event[] }).analyticsEvents;
});
export async function expectEvent(page: Page, name: string, data: Event['data']) {
  await expect.poll(async () => (await events(page)).filter(event => event.name === name).map(event => event.data)).toContainEqual(data);
}
