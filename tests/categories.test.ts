import { describe, expect, it } from 'vitest';
import { categoryCounts, categoryPeriod, categoryPeriodStart, emptyCategoryCounts, rankedCategories } from '../src/categories';
import { CategoryWriteConflict, emptyCategoryState, popularityCounts, rankingCounts, recordCategoryClick, type CategoryState, type CategoryStore } from '../server/category-popularity';

function memoryStore(initial = emptyCategoryState()): CategoryStore {
  let state = structuredClone(initial), revision = 0;
  return {
    async read() { return { state: structuredClone(state), etag: String(revision) }; },
    async write(next, etag) {
      if (etag !== String(revision)) throw new CategoryWriteConflict();
      state = structuredClone(next); revision++;
    },
  };
}
const now = Date.parse('2026-10-19T12:00:00Z');

describe('shared category popularity', () => {
  it('ranks all available categories by popularity, with stable ties', () => {
    expect(rankedCategories(emptyCategoryCounts()).slice(0, 4)).toEqual(['coffee', 'pizza', 'beer', 'apartments']);
    const counts = { ...emptyCategoryCounts(), kebab: 100, apartments: 90, cocktail: 80, beer: 70, pizza: 60 };
    expect(rankedCategories(counts).slice(0, 5)).toEqual(['kebab', 'apartments', 'cocktail', 'beer', 'pizza']);
    expect(rankedCategories(counts, new Set(['apartments', 'kebab'])).slice(0, 4)).toEqual(['cocktail', 'beer', 'pizza', 'coffee']);
    expect(rankedCategories({ ...counts, coffee: 100 }).slice(0, 2)).toEqual(['coffee', 'kebab']);
  });
  it('decides the row once per two UTC days from the clicks before that period', () => {
    const start = categoryPeriodStart(categoryPeriod(now));
    expect(categoryPeriod(start)).toBe(categoryPeriod(start + 2 * 86400000 - 1));
    expect(categoryPeriod(start + 2 * 86400000)).toBe(categoryPeriod(start) + 1);
    const day = (time: number) => new Date(time).toISOString().slice(0, 10);
    const state: CategoryState = { days: {
      [day(start - 86400000)]: { ...emptyCategoryCounts(), beer: 3 },
      [day(start)]: { ...emptyCategoryCounts(), cocktail: 50 },
    }, visitorDay: '', visitors: {} };
    expect(rankingCounts(state, start + 86400000)).toEqual({ ...emptyCategoryCounts(), beer: 3 });
  });
  it('counts at most one click per visitor, category and UTC day across clients', async () => {
    const store = memoryStore();
    await recordCategoryClick(store, 'kebab', 'visitor-a', now);
    await recordCategoryClick(store, 'kebab', 'visitor-a', now);
    await recordCategoryClick(store, 'pizza', 'visitor-a', now);
    await recordCategoryClick(store, 'apartments', 'visitor-a', now);
    await recordCategoryClick(store, 'kebab', 'visitor-b', now);
    expect(popularityCounts((await store.read()).state, now)).toEqual({ ...emptyCategoryCounts(), pizza: 1, kebab: 2, apartments: 1 });
    await recordCategoryClick(store, 'kebab', 'visitor-a', now + 86400000);
    expect(popularityCounts((await store.read()).state, now + 86400000).kebab).toBe(3);
    expect((await store.read()).state.visitors).toEqual({ 'visitor-a': ['kebab'] });
  });
  it('merges concurrent visitors without losing clicks and deduplicates concurrent retries', async () => {
    const store = memoryStore();
    await Promise.all(['a', 'b', 'a'].map(visitor => recordCategoryClick(store, 'kebab', visitor, now)));
    expect(popularityCounts((await store.read()).state, now).kebab).toBe(2);
  });
  it('expires old popularity after 30 calendar days and removes old visitor hashes', async () => {
    const state: CategoryState = { days: {
      '2026-09-19': { ...emptyCategoryCounts(), pizza: 100 },
      '2026-09-20': { ...emptyCategoryCounts(), coffee: 2 },
    }, visitorDay: '2026-10-18', visitors: { old: ['kebab'] } };
    const store = memoryStore(state);
    expect(popularityCounts(state, now)).toEqual({ ...emptyCategoryCounts(), coffee: 2 });
    await recordCategoryClick(store, 'kebab', 'new', now);
    const saved = (await store.read()).state;
    expect(saved.days).not.toHaveProperty('2026-09-19');
    expect(saved.visitors).toEqual({ new: ['kebab'] });
  });
  it('ignores malformed counts instead of breaking the menu', () => {
    expect(categoryCounts({ beer: -5, pizza: '900', kebab: Infinity, ramen: 3, falafel: 9 })).toEqual({ ...emptyCategoryCounts(), ramen: 3 });
  });
});
