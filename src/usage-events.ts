// Events the site counts itself. The server accepts only these names; src/analytics.ts types their properties.
export const usageEventNames = [
  'price_form_opened', 'price_submitted', 'price_saved', 'price_failed',
  'menu_upload_started', 'menu_upload_completed', 'menu_upload_queued', 'menu_upload_failed',
  'venue_form_opened', 'venue_submitted', 'venue_saved', 'venue_existing_selected', 'venue_failed',
  'category_changed', 'cheap_filter_changed', 'venue_shared', 'data_downloaded',
  'smart_search_applied',
] as const;
export type UsageEventName = typeof usageEventNames[number];
export type UsageEvent = { name: UsageEventName; data: Record<string, string | number | boolean> };
export const isUsageEventName = (value: unknown): value is UsageEventName => usageEventNames.includes(value as UsageEventName);
export const USAGE_BATCH_LIMIT = 20;
