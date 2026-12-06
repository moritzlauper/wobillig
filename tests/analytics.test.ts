import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyticsBeforeSend, flushUsage, trackEvent, trackSmartSearch } from '../src/analytics';

const sent = () => vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(String(init!.body)).events);

describe('analytics isolation', () => {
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
