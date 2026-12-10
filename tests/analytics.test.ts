import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyticsBeforeSend, flushUsage, trackEvent, trackSmartSearch } from '../src/analytics';
import { isAutomatedVisit } from '../src/automation';

const safari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const visitor = (navigator: Record<string, unknown> = {}, size = 800) => ({ navigator: { userAgent: safari, webdriver: false, languages: ['de-CH', 'de'], ...navigator }, outerWidth: size, outerHeight: size }) as unknown as Parameters<typeof isAutomatedVisit>[0];

describe('scripted visits', () => {
  it('lets ordinary browsers through', () => {
    expect(isAutomatedVisit(visitor())).toBe(false);
    expect(isAutomatedVisit(visitor({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' }))).toBe(false);
  });
  it('recognises webdriver, headless and crawler signals', () => {
    expect(isAutomatedVisit(visitor({ webdriver: true }))).toBe(true);
    expect(isAutomatedVisit(visitor({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36' }))).toBe(true);
    expect(isAutomatedVisit(visitor({ userAgent: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)' }))).toBe(true);
    expect(isAutomatedVisit(visitor({ languages: [] }))).toBe(true);
    expect(isAutomatedVisit(visitor({}, 0))).toBe(true);
  });
  it('does not send usage events from scripted browsers', () => {
    vi.stubGlobal('window', visitor({ webdriver: true }));
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}'))));
    trackEvent('bern', 'venue_saved', {});
    flushUsage();
    expect(fetch).not.toHaveBeenCalled();
  });
});

const sent = () => vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(String(init!.body)).events);

describe('analytics isolation', () => {
  beforeEach(() => { vi.stubGlobal('window', visitor()); });
  afterEach(() => { flushUsage(); vi.unstubAllGlobals(); });

  it('redacts search terms, selected venues and fragments on both event types', () => {
    for (const type of ['pageview', 'event'] as const) {
      const input = { type, url: 'https://wobillig.ch/en/bern?q=Private%20Address&bar=123#details' };
      expect(analyticsBeforeSend(input)).toEqual({ type, url: 'https://wobillig.ch/en/bern' });
      expect(input.url).toContain('Private');
    }
  });
  it('does not interrupt the user action when counting fails', () => {
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Blocked'); }));
    expect(() => trackEvent('bern', 'venue_saved', {})).not.toThrow();
    expect(() => trackSmartSearch('bern', 'coffee')).not.toThrow();
    expect(() => flushUsage()).not.toThrow();
  });
  it('sends events in one batch to the own counter, with the smart search summary shortened', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}'))));
    trackEvent('zurich', 'category_changed', { category: 'beer' });
    trackSmartSearch('zurich', `beer · ${'x'.repeat(300)}`);
    expect(fetch).not.toHaveBeenCalled();
    flushUsage();
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('/api/categories');
    const [events] = sent();
    expect(events.map((event: { name: string }) => event.name)).toEqual(['category_changed', 'smart_search_applied']);
    expect(events[0].data).toMatchObject({ category: 'beer', city: 'zurich' });
    expect(events[1].data.search).toHaveLength(160);
  });
  it('sends at most twenty events per request', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}'))));
    for (let i = 0; i < 25; i++) trackEvent('bern', 'venue_saved', {});
    flushUsage();
    expect(sent().map(events => events.length)).toEqual([20, 5]);
  });
});
