import { track, type BeforeSendEvent } from '@vercel/analytics';
import type { City } from './cities';
import type { Drink } from './community';
import { locale } from './i18n';

type PriceAction = { category: Drink; action: 'add' | 'edit' };
type Events = {
  price_form_opened: PriceAction;
  price_submitted: PriceAction;
  price_saved: PriceAction;
  price_failed: PriceAction & { stage: 'validation' | 'request' };
  menu_upload_started: Record<string, never>;
  menu_upload_completed: { added: number; unchanged: number; conflicts: number; skipped: number };
  // The scan could not read the photo; it was kept for manual review and the user was thanked.
  menu_upload_queued: { reason: 'unreadable' | 'no_prices' | 'wrong_venue' | 'limit' | 'unavailable' | 'invalid' | 'busy' };
  // reason is a fixed code derived from the HTTP status, never the error text itself.
  menu_upload_failed: { stage: 'preparation' | 'request'; reason: 'preparation' | 'network' | 'unreadable' | 'wrong_venue' | 'no_prices' | 'limit' | 'busy' | 'too_large' | 'unavailable' | 'invalid' };
  venue_form_opened: Record<string, never>;
  venue_submitted: Record<string, never>;
  venue_saved: Record<string, never>;
  venue_existing_selected: Record<string, never>;
  venue_failed: { stage: 'validation' | 'request' };
  category_changed: { category: Drink };
  cheap_filter_changed: { category: Drink; enabled: boolean };
  venue_shared: { category: Drink; result: 'shared' | 'copied' | 'manual' | 'cancelled' };
  data_downloaded: { format: 'csv' | 'json' };
};

// Only aggregate attributes: never pass forms, filenames, URLs or error messages.
export function trackEvent<K extends keyof Events>(city: City, name: K, data: Events[K]) {
  try { track(name, { ...data, city, language: locale() }); }
  catch { /* Analytics must never interrupt saving, uploading or sharing. */ }
}

// The smart search sends one summary and the city: the Pro plan allows two properties per event.
// The summary comes from smartAnalyticsLabel and holds only recognised filters, never the sentence.
export function trackSmartSearch(city: City, search: string) {
  try { track('smart_search_applied', { search: search.slice(0, 255), city }); }
  catch { /* Analytics must never interrupt the search. */ }
}

// Search terms and selected venues can appear in the URL attached by the SDK.
export function analyticsBeforeSend(event: BeforeSendEvent): BeforeSendEvent {
  const url = new URL(event.url);
  url.search = ''; url.hash = '';
  return { ...event, url: url.href };
}
