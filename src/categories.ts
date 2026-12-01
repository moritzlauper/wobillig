export const categories = ['coffee', 'beer', 'ramen', 'burger', 'softdrink', 'cocktail', 'wine', 'pizza', 'kebab'] as const;
export type Category = typeof categories[number];
// This order breaks ties and provides a useful default before any visits are recorded.
export const popularityCategories = ['coffee', 'pizza', 'beer', 'apartments', 'ramen', 'burger', 'softdrink', 'cocktail', 'wine', 'kebab'] as const;
export type PopularityCategory = typeof popularityCategories[number];
export type CategoryCounts = Record<PopularityCategory, number>;
export const emptyCategoryCounts = (): CategoryCounts => ({ coffee: 0, beer: 0, ramen: 0, burger: 0, softdrink: 0, cocktail: 0, wine: 0, pizza: 0, kebab: 0, apartments: 0 });
export const isCategory = (value: unknown): value is Category => categories.includes(value as Category);
export const isPopularityCategory = (value: unknown): value is PopularityCategory => popularityCategories.includes(value as PopularityCategory);

export function categoryCounts(value: unknown): CategoryCounts {
  const counts = emptyCategoryCounts();
  if (value && typeof value === 'object') {
    for (const category of popularityCategories) {
      const count = (value as Record<string, unknown>)[category];
      if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) counts[category] = count;
    }
  }
  return counts;
}

// The category row is decided per period of two UTC days, so it does not shift while people use it.
const dayMs = 86400000;
export const categoryPeriod = (now = Date.now()) => Math.floor(now / dayMs / 2);
export const categoryPeriodStart = (period: number) => period * 2 * dayMs;

export function rankedCategories(counts: CategoryCounts, hidden: ReadonlySet<PopularityCategory> = new Set()): PopularityCategory[] {
  return popularityCategories.filter(category => !hidden.has(category))
    .sort((a, b) => counts[b] - counts[a] || popularityCategories.indexOf(a) - popularityCategories.indexOf(b));
}
