import { describe, expect, it } from 'vitest';
import { parseUsageEvents, recordUsage, usageOverviewHtml, UsageWriteConflict, type UsageState, type UsageStore } from '../server/usage-events';
import { reviewRoute } from '../api/review';

function memoryStore(initial: UsageState = { days: {} }, conflicts = 0): UsageStore & { state: UsageState } {
  let version = 0;
  const store = {
    state: structuredClone(initial),
    async read() { return { state: structuredClone(store.state), etag: String(version) }; },
    async write(state: UsageState, etag?: string) {
      if (conflicts-- > 0 || etag !== String(version)) throw new UsageWriteConflict();
      store.state = structuredClone(state); version++;
    },
  };
  return store;
}

const now = Date.parse('2026-12-06T12:00:00Z');

describe('usage events', () => {
  it('accepts only known events with short, flat properties', () => {
    expect(parseUsageEvents({ events: [{ name: 'smart_search_applied', data: { search: 'beer · cheap', city: 'zurich', open: true, count: 3 } }] })).toHaveLength(1);
    for (const body of [
      { events: [] },
      { events: [{ name: 'unknown', data: {} }] },
      { events: [{ name: 'venue_saved', data: { Url: 'x' } }] },
      { events: [{ name: 'venue_saved', data: { nested: { a: 1 } } }] },
      { events: [{ name: 'venue_saved', data: { count: -1 } }] },
      { events: Array.from({ length: 21 }, () => ({ name: 'venue_saved', data: {} })) },
      { category: 'beer' },
    ]) expect(parseUsageEvents(body)).toBeUndefined();
    expect(parseUsageEvents({ events: [{ name: 'venue_saved', data: { search: 'x'.repeat(500) } }] })![0].data.search).toHaveLength(160);
  });

  it('counts per day and property, retries on conflicts and drops days older than 90', async () => {
    const store = memoryStore({ days: { '2026-08-01': { venue_saved: { count: 1, values: {} } } } }, 1);
    await recordUsage(store, [
      { name: 'smart_search_applied', data: { search: 'beer', city: 'zurich' } },
      { name: 'smart_search_applied', data: { search: 'beer', city: 'bern' } },
    ], now);
    expect(store.state.days).toEqual({ '2026-12-06': { smart_search_applied: { count: 2, values: { 'search=beer': 2, 'city=zurich': 1, 'city=bern': 1 } } } });
  });

  it('caps distinct values per event and day', async () => {
    const store = memoryStore();
    await recordUsage(store, Array.from({ length: 20 }, (_, i) => ({ name: 'smart_search_applied' as const, data: { search: `s${i}` } })), now);
    for (let batch = 1; batch < 12; batch++) await recordUsage(store, Array.from({ length: 20 }, (_, i) => ({ name: 'smart_search_applied' as const, data: { search: `s${batch}-${i}` } })), now);
    const values = store.state.days['2026-12-06'].smart_search_applied!.values;
    expect(Object.keys(values)).toHaveLength(201);
    expect(values['…=weitere']).toBe(40);
  });

  it('shows totals and the most frequent smart searches, escaped', () => {
    const html = usageOverviewHtml({ days: {
      '2026-12-06': { smart_search_applied: { count: 3, values: { 'search=<b>beer</b>': 2, 'search=coffee': 1 } } },
      '2026-12-01': { category_changed: { count: 4, values: { 'category=beer': 4 } } },
      '2026-10-01': { venue_saved: { count: 9, values: {} } },
    } }, now);
    expect(html).toContain('Smart-Suche angewendet');
    expect(html).toContain('&lt;b&gt;beer&lt;/b&gt;');
    expect(html).not.toContain('<b>beer</b>');
    expect(html).toContain('Kategorie gewechselt');
    expect(html).not.toContain('Lokal gespeichert');
    expect(usageOverviewHtml(undefined)).toContain('nicht geladen');
  });
});

describe('review routing', () => {
  it('maps the rewrite destination and the original paths onto the three review areas', () => {
    expect(reviewRoute('/api/review?route=price&format=csv')).toBe('price');
    expect(reviewRoute('/api/review?route=map')).toBe('map');
    expect(reviewRoute('/api/community-review?photo=bern:1')).toBe('community');
    expect(reviewRoute('/output/price-review/production/')).toBe('price');
    expect(reviewRoute('/api/review?route=other')).toBeUndefined();
  });
});
