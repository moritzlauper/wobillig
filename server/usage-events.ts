import { get, put, BlobPreconditionFailedError } from './blob.mjs';
import { escapeHtml } from '../src/data.js';
import { isUsageEventName, USAGE_BATCH_LIMIT, type UsageEvent, type UsageEventName } from '../src/usage-events.js';

// Daily counters only: no visitor ids, no IPs, no timestamps finer than a day.
// Vercel shows custom events only on Pro, so the site counts them in its own store.
type Counter = { count: number; values: Record<string, number> };
export type UsageState = { days: Record<string, Partial<Record<UsageEventName, Counter>>> };
export type UsageStore = { read(): Promise<{ state: UsageState; etag?: string }>; write(state: UsageState, etag?: string): Promise<void> };
export class UsageWriteConflict extends Error {}

const KEEP_DAYS = 90;
const VALUES_PER_EVENT_DAY = 200;
const OTHER = '…=weitere';
const dayKey = (now: number) => new Date(now).toISOString().slice(0, 10);
const daysBack = (now: number, days: number) => dayKey(now - (days - 1) * 86400000);

export function usageStore(): UsageStore {
  const path = `usage/${process.env.VERCEL_ENV === 'production' ? 'production' : 'development'}.json`;
  return {
    async read() {
      const result = await get(path, { access: 'private', useCache: false, headers: { 'accept-encoding': 'identity' } });
      if (!result) return { state: { days: {} } };
      if (result.statusCode !== 200) throw new Error('Unexpected usage storage response');
      const state = await new Response(result.stream).json() as UsageState;
      if (!state.days || typeof state.days !== 'object') throw new Error('Invalid usage state');
      return { state, etag: result.blob.etag };
    },
    async write(state, etag) {
      try {
        await put(path, JSON.stringify(state), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: Boolean(etag), ...(etag ? { ifMatch: etag } : {}) });
      } catch (error) {
        if (error instanceof BlobPreconditionFailedError || (!etag && error instanceof Error && /already exists/i.test(error.message))) throw new UsageWriteConflict();
        throw error;
      }
    },
  };
}

// Accepts the batch the browser sends; anything outside the expected shape drops the whole batch.
export function parseUsageEvents(body: unknown): UsageEvent[] | undefined {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { events?: unknown }).events)) return;
  const events = (body as { events: unknown[] }).events;
  if (!events.length || events.length > USAGE_BATCH_LIMIT) return;
  const parsed: UsageEvent[] = [];
  for (const event of events) {
    if (!event || typeof event !== 'object') return;
    const { name, data } = event as { name?: unknown; data?: unknown };
    if (!isUsageEventName(name) || !data || typeof data !== 'object' || Array.isArray(data)) return;
    const entries = Object.entries(data);
    if (entries.length > 8) return;
    const clean: UsageEvent['data'] = {};
    for (const [key, value] of entries) {
      if (!/^[a-z_]{1,24}$/.test(key)) return;
      if (typeof value === 'string') clean[key] = value.slice(0, 160);
      else if (typeof value === 'boolean') clean[key] = value;
      else if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10000) clean[key] = value;
      else return;
    }
    parsed.push({ name, data: clean });
  }
  return parsed;
}

export async function recordUsage(store: UsageStore, events: UsageEvent[], now = Date.now()) {
  const today = dayKey(now), oldest = daysBack(now, KEEP_DAYS);
  for (let attempt = 0; attempt < 5; attempt++) {
    const { state, etag } = await store.read();
    state.days = Object.fromEntries(Object.entries(state.days).filter(([day]) => day >= oldest && day <= today));
    const day = state.days[today] ||= {};
    for (const { name, data } of events) {
      const counter = day[name] ||= { count: 0, values: {} };
      counter.count++;
      for (const [key, value] of Object.entries(data)) {
        const label = `${key}=${value}`;
        const known = label in counter.values || Object.keys(counter.values).length < VALUES_PER_EVENT_DAY;
        const slot = known ? label : OTHER;
        counter.values[slot] = (counter.values[slot] || 0) + 1;
      }
    }
    try { await store.write(state, etag); return; }
    catch (error) { if (!(error instanceof UsageWriteConflict)) throw error; }
  }
  throw new Error('Usage write conflict');
}

const eventLabels: Record<UsageEventName, string> = {
  smart_search_applied: 'Smart-Suche angewendet',
  category_changed: 'Kategorie gewechselt',
  cheap_filter_changed: 'Günstig-Filter umgeschaltet',
  venue_shared: 'Lokal geteilt',
  data_downloaded: 'Daten heruntergeladen',
  price_form_opened: 'Preisformular geöffnet',
  price_submitted: 'Preis abgeschickt',
  price_saved: 'Preis gespeichert',
  price_failed: 'Preis fehlgeschlagen',
  menu_upload_started: 'Menüfoto gestartet',
  menu_upload_completed: 'Menüfoto ausgewertet',
  menu_upload_queued: 'Menüfoto zur Prüfung',
  menu_upload_failed: 'Menüfoto fehlgeschlagen',
  venue_form_opened: 'Lokalformular geöffnet',
  venue_submitted: 'Lokal abgeschickt',
  venue_saved: 'Lokal gespeichert',
  venue_existing_selected: 'Bestehendes Lokal gewählt',
  venue_failed: 'Lokal fehlgeschlagen',
};

type Totals = { count: number; values: Map<string, number> };
function totals(state: UsageState, from: string, to: string) {
  const result = new Map<UsageEventName, Totals>();
  for (const [day, events] of Object.entries(state.days)) {
    if (day < from || day > to) continue;
    for (const [name, counter] of Object.entries(events) as [UsageEventName, Counter][]) {
      const total = result.get(name) || { count: 0, values: new Map() };
      total.count += counter.count;
      for (const [label, count] of Object.entries(counter.values)) total.values.set(label, (total.values.get(label) || 0) + count);
      result.set(name, total);
    }
  }
  return result;
}

const top = (values: Map<string, number>, prefix: string, limit: number) => [...values]
  .filter(([label]) => label.startsWith(prefix))
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de-CH'))
  .slice(0, limit)
  .map(([label, count]) => [label.slice(prefix.length), count] as const);

export function usageOverviewHtml(state: UsageState | undefined, now = Date.now()) {
  if (!state) return '<section id="usage" aria-labelledby="usage-heading"><h2 id="usage-heading">Nutzung</h2><p>Die Nutzungszahlen konnten nicht geladen werden.</p></section>';
  const today = dayKey(now);
  const [day, week, month] = [1, 7, 30].map(days => totals(state, daysBack(now, days), today));
  const names = [...month.keys()].sort((a, b) => month.get(b)!.count - month.get(a)!.count);
  const number = new Intl.NumberFormat('de-CH');
  const rows = names.map(name => {
    const keys = [...new Set([...month.get(name)!.values.keys()].map(label => label.split('=')[0]))].filter(key => key !== '…').sort();
    const breakdown = keys.map(key => `<p><strong>${escapeHtml(key)}</strong>: ${top(month.get(name)!.values, `${key}=`, 15).map(([value, count]) => `${escapeHtml(value)} (${number.format(count)})`).join(' · ')}</p>`).join('');
    return `<tr><td><strong>${escapeHtml(eventLabels[name])}</strong><small>${name}</small>${breakdown ? `<details><summary>Aufschlüsselung · 30 Tage</summary>${breakdown}</details>` : ''}</td>
      <td class="number">${number.format(day.get(name)?.count || 0)}</td><td class="number">${number.format(week.get(name)?.count || 0)}</td><td class="number">${number.format(month.get(name)!.count)}</td></tr>`;
  }).join('');
  const smart = month.get('smart_search_applied');
  const searches = smart ? top(smart.values, 'search=', 50) : [];
  return `<section id="usage" aria-labelledby="usage-heading"><h2 id="usage-heading">Nutzung</h2>
    <p>Von der Website selbst gezählt, als Tageszähler ohne Personenbezug. Seitenaufrufe stehen weiterhin in Vercel Analytics.</p>
    <div class="table-wrap"><table><thead><tr><th>Ereignis</th><th class="number">Heute</th><th class="number">7 Tage</th><th class="number">30 Tage</th></tr></thead><tbody>${rows}</tbody></table>${rows ? '' : '<p>Noch keine Ereignisse gezählt.</p>'}</div>
    <h3>Smart-Suche · häufigste erkannte Filter (30 Tage)</h3>
    <div class="table-wrap"><table><thead><tr><th>Erkannte Filter</th><th class="number">Anzahl</th></tr></thead><tbody>${searches.map(([search, count]) => `<tr><td>${escapeHtml(search)}</td><td class="number">${number.format(count)}</td></tr>`).join('')}</tbody></table>${searches.length ? '' : '<p>Noch keine Smart-Suchen gezählt.</p>'}</div></section>`;
}
