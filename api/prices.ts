import { publicCommunity } from '../server/public-community.js';
import { protectContribution } from '../server/community-security.js';
import { canEditMap } from '../server/custom-maps.js';
import { cities, isCity, cityStoragePath, type City } from '../src/cities.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHmac } from 'node:crypto';
import { communityVenues, validateInput, InputError } from '../src/community.js';
import { mergeStreetfood } from '../src/streetfood-selection.js';
import type { Dataset } from '../src/data.js';
import { blobStore, savePrice, saveVenue } from '../server/prices.js';
import { priceOwner, visiblePrices } from '../server/price-moderation.js';
import { PriceCooldownError, withPriceCooldown } from '../server/price-cooldown.js';
import { isMapId, publicMapSummaries } from '../src/custom-map-data.js';
import { saveCustomMap, mapFingerprint, automaticMapInput, duplicateAutomaticMap } from '../server/custom-maps.js';
import { mapPlacesInBounds, searchMapPlaces } from '../server/map-places.js';
import { withMapQuota } from '../server/map-quota.js';
import { saveVenueCorrection } from '../server/venue-corrections.js';
import { notifyMapRequest } from '../server/community-mail.js';

const dataPromises: Partial<Record<City, Promise<Record<'beer' | 'coffee' | 'pizza' | 'locations', Dataset> & Partial<Record<'ramen' | 'burger' | 'kebab' | 'softdrink' | 'cocktail' | 'wine', Dataset>>>>> = {};
function datasets(city: City) {
  // Ramen, burgers, soft drinks and cocktails exist only where they were scraped; other cities must keep working without the files.
  const optional = (name: string) => readFile(`${process.cwd()}/public/data/${cities[city].data}${name}.json`, 'utf8').then(JSON.parse, () => undefined);
  return dataPromises[city] ||= Promise.all([...['bars', 'coffee', 'pizza', 'locations'].map(name => readFile(`${process.cwd()}/public/data/${cities[city].data}${name}.json`, 'utf8').then(JSON.parse)),
    optional('ramen'), optional('gastro-softdrink'), optional('gastro-cocktail'), optional('burger'), optional('doner'), optional('falafel'), optional('gastro-wine')])
    .then(([beer, coffee, pizza, locations, ramen, softdrink, cocktail, burger, doner, falafel, wine]) => ({ beer, coffee, pizza, locations, ramen, softdrink, cocktail, burger, wine, kebab: mergeStreetfood([doner, falafel]) }));
}
export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Vary', 'Cookie');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const reply = (status: number, body: unknown) => { res.statusCode = status; res.end(JSON.stringify(body)); };
  if (!['GET', 'POST'].includes(req.method || '')) { res.setHeader('Allow', 'GET, POST'); return reply(405, { error: 'Methode nicht erlaubt.' }); }
  try {
    const city = new URL(req.url || '/', 'http://localhost').searchParams.get('city') || 'zurich';
    if (!isCity(city)) throw new InputError('Unbekannte Stadt.');
    const placeQuery = new URL(req.url || '/', 'http://localhost').searchParams.get('mapPlaces');
    if (req.method === 'GET' && placeQuery !== null) return reply(200, { places: await searchMapPlaces(placeQuery, city) });
    const placeBounds = new URL(req.url || '/', 'http://localhost').searchParams.get('mapPlaceBounds');
    if (req.method === 'GET' && placeBounds !== null) return reply(200, { places: await mapPlacesInBounds(placeBounds, city) });
    const store = blobStore(cityStoragePath(city, process.env.VERCEL_ENV === 'production'));
    if (req.method === 'GET') {
      const params = new URL(req.url || '/', 'http://localhost').searchParams;
      if (params.get('view') === 'public' && !params.has('map') && !params.has('mapStatuses')) {
        const data = await publicCommunity(cityStoragePath(city, process.env.VERCEL_ENV === 'production'), store);
        res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
        res.removeHeader?.('Vary');
        return reply(200, data);
      }
      const { state } = await store.read();
      const statusIds = new URL(req.url || '/', 'http://localhost').searchParams.get('mapStatuses');
      if (statusIds !== null) {
        const ids = statusIds.split(',');
        if (ids.length > 20 || !ids.every(isMapId)) throw new InputError('Ungültige Map.');
        return reply(200, { maps: (state.customMaps || []).filter(map => ids.includes(map.id)).map(map => ({
          id: map.id, name: map.name, automaticStatus: map.automatic?.status,
        })) });
      }
      const mapId = new URL(req.url || '/', 'http://localhost').searchParams.get('map');
      if (mapId !== null) {
        if (!isMapId(mapId)) throw new InputError('Ungültige Map.');
        const map = state.customMaps?.find(item => item.id === mapId);
        if (!map) throw new InputError('Diese Map wurde nicht gefunden.', 404);
        return reply(200, { map: { ...map, canEdit: canEditMap(map) } });
      }
      return reply(200, { entries: visiblePrices(state, priceOwner(req, res)), venues: state.venues || [], venueCorrections: state.venueCorrections || [], publicMaps: publicMapSummaries(state.customMaps || []) });
    }
    const origin = req.headers.origin;
    if (!origin || new URL(origin).host !== req.headers.host || req.headers['sec-fetch-site'] === 'cross-site') return reply(403, { error: 'Bitte das Formular auf dieser Website verwenden.' });
    if (!req.headers['content-type']?.startsWith('application/json')) return reply(415, { error: 'JSON erwartet.' });
    if (Number(req.headers['content-length'] || 0) > 8192) return reply(413, { error: 'Eintrag zu gross.' });
    let body = req.body;
    if (body === undefined) {
      const chunks: Buffer[] = []; let size = 0;
      for await (const chunk of req) { size += chunk.length; if (size > 8192) throw new InputError('Eintrag zu gross.', 413); chunks.push(Buffer.from(chunk)); }
      body = Buffer.concat(chunks).toString('utf8');
    }
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { throw new InputError('Ungültiges JSON.'); } }
    if (JSON.stringify(body)?.length > 8192) throw new InputError('Eintrag zu gross.', 413);
    const actor = await protectContribution(req, res, body && typeof body === 'object' && 'botToken' in body ? body.botToken : undefined);
    const data = await datasets(city);
    // Vercel overwrites this header. Only a daily salted hash is kept, never the IP address.
    const ip = req.headers['x-vercel-forwarded-for'] || req.socket.remoteAddress || 'unknown';
    const secret = process.env.BLOB_READ_WRITE_TOKEN;
    if (!secret) throw new Error('Missing storage secret');
    const visitor = createHmac('sha256', secret).update(`${new Date().toISOString().slice(0, 10)}:${ip}`).digest('hex');
    if (body && typeof body === 'object' && 'action' in body && ['createMap', 'requestAutomaticMap', 'recoverMap', 'saveMapEntry', 'requestMapPublication', 'withdrawMapPublication'].includes(String(body.action))) {
      const input = body as Record<string, unknown>;
      const creating = input.action === 'createMap' || input.action === 'requestAutomaticMap';
      const save = async () => {
        const map = await saveCustomMap(store, input, data, visitor, Date.now(), city, actor);
        return { ...map, canEdit: canEditMap(map) };
      };
      if (!creating && input.action !== 'requestMapPublication') return reply(200, { map: await save() });
      if (!isMapId(input.mapId)) throw new InputError('Ungültige Map.');
      const owner = priceOwner(req, res, true)!;
      const mapIp = createHmac('sha256', secret).update(`map-quota:${ip}`).digest('hex');
      const { state } = await store.read();
      const existing = state.customMaps?.find(map => map.id === input.mapId);
      // Retrying a completed operation must not consume another daily slot.
      if (existing && (creating || ['pending', 'approved'].includes(existing.publication?.status || ''))) {
        return reply(200, { map: creating ? await save() : { ...existing, canEdit: true } });
      }
      // Reopening an identical request is read-only, including after a lost response.
      if (input.action === 'requestAutomaticMap' && duplicateAutomaticMap(state.customMaps || [], automaticMapInput(input))) {
        return reply(200, { map: await save() });
      }
      const operation = `${city}:${input.mapId}:${input.action === 'requestMapPublication' && existing ? mapFingerprint(existing) : ''}`;
      const quotaStore = blobStore(`maps/quotas/${process.env.VERCEL_ENV === 'production' ? 'production' : 'development'}.json`);
      const map = await withMapQuota(quotaStore, creating ? 'create' : 'publish', mapIp, actor.account || owner, operation, save);
      if (input.action !== 'createMap') await notifyMapRequest(city, map);
      return reply(200, { map });
    }
    if (body && typeof body === 'object' && 'action' in body && body.action === 'addVenue') {
      return reply(200, await saveVenue(store, 'venue' in body ? body.venue : undefined, data, city, visitor));
    }
    if (body && typeof body === 'object' && 'action' in body && body.action === 'correctVenue') {
      return reply(200, await saveVenueCorrection(store, body, data, visitor));
    }
    const { state } = await store.read();
    const owner = priceOwner(req, res, true)!;
    const input = validateInput(body, communityVenues(data, visiblePrices(state, owner), state.venues, state.venueCorrections));
    // A stable HMAC prevents a midnight reset; timestamps expire after ten minutes.
    const cooldownIp = createHmac('sha256', secret).update(`price-cooldown:${ip}`).digest('hex');
    const cooldownStore = blobStore(`prices/cooldowns/${process.env.VERCEL_ENV === 'production' ? 'production' : 'development'}.json`);
    const entry = await withPriceCooldown(cooldownStore, cooldownIp, actor.account || owner,
      () => savePrice(store, input, data, visitor, Date.now(), owner));
    const after = (await store.read()).state;
    return reply(200, { entry, ...(after.heldPrices?.some(row => row.entry.id === entry.id && row.owner === owner) ? { pending: true } : {}) });
  } catch (error) {
    if (error instanceof PriceCooldownError) {
      res.setHeader('Retry-After', String(error.retryAfter));
      return reply(429, { error: error.message, retryAfter: error.retryAfter });
    }
    if (error instanceof InputError) return reply(error.status, { error: error.message });
    console.error('Price storage failed', error instanceof Error ? error.name : 'UnknownError');
    return reply(503, { error: 'Preise können gerade nicht gespeichert oder geladen werden. Bitte später erneut versuchen.' });
  }
}
