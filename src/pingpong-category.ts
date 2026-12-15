// Pingpong tables in Zürich as a wobillig category. The category row stays, so another category
// is one tap away; the food and drink controls, list and map make way for the table search,
// its list and its map while it is open. Data: public/data/pingpong.json (scripts/pingpong-zuerich.py).
import L from 'leaflet';
import { distance, escapeHtml as e } from './data';
import { normalizeSearch } from './search';
import { t } from './i18n';
import type { categoryNavigation } from './category-navigation';
import schoolReviewData from '../pingpong/schulpruefung.json';

export const PINGPONG_MAP_ID = 'pingpong';
// The same key the price map uses to remember the last category in Zürich.
const CATEGORY_KEY = 'wobillig-category:zurich';
const PAGE = 35;

type Access = 'public' | 'school' | 'unknown';
type Entry = { id: string; name: string; street?: string; lat: number; lon: number; district: number; access: Access;
  parcel?: string; area?: string; school?: string; playground?: string; evidence?: string; free?: boolean; hours?: string;
  note?: string; until?: string; accessArea?: string; municipalSite?: string; noNet?: boolean; approximate?: boolean; aerial?: string; tables?: number;
  schoolNote?: string; sharedSchools?: Record<string, string>; surveyId?: string; aerialYear?: string;
  // Evening light: «lit» enough to play, «some» a lamp or lit path close by (see scripts/pingpong-zuerich.py).
  light?: 'lit' | 'some'; lightBy?: 'table' | 'area' | 'lamp' | 'path'; lamp?: number; lamps?: [number, number][]; lightArea?: string;
  // From the table's OSM tags (scripts/pingpong-zuerich.py, table_details).
  material?: string; net?: string; covered?: boolean; condition?: 'good' | 'fair' | 'bad'; checked?: string; ground?: string; osmNote?: string };
// Lamps are drawn from this zoom on, where a few metres can be told apart.
const LAMP_ZOOM = 17;

export function isPingpongPath(path: string, base = '/') {
  const relative = path.startsWith(base) ? path.slice(base.length) : path;
  return relative.replace(/^\/+|\/+$/g, '').replace(/\/index\.html$/, '') === PINGPONG_MAP_ID;
}

export function pingpong(navigation: ReturnType<typeof categoryNavigation>, onClose: () => void, toast: (message: string) => void) {
  const app = document.getElementById('app')!;
  const toolbar = app.querySelector<HTMLElement>('.toolbar')!;
  const labels: Record<Access, string> = { public: t('Öffentlich'), school: t('Schulareal'), unknown: t('Zugang ungeklärt') };
  let isOpen = false, loading: Promise<void> | undefined, previousCategory: string | null = null;
  let entries: Entry[] = [], filtered: Entry[] = [], limit = PAGE, fitPending = false, dataDate = '', lightSources: string[] = [];
  let map: L.Map | undefined, streets: L.TileLayer | undefined, aerial: L.TileLayer | undefined;
  let markers: L.LayerGroup | undefined, locationLayer: L.LayerGroup | undefined;
  let lampLayer: L.LayerGroup | undefined, selectedLamps: L.LayerGroup | undefined;
  let userPosition: [number, number] | undefined;
  const distances = new Map<Entry, number>();
  const searchIndex = new Map<string, string>();
  const siblings = new Map<string, string>();
  const kmFormat = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 1 });

  const menuButton = document.createElement('button');
  menuButton.type = 'button'; menuButton.id = 'category-pingpong';
  menuButton.textContent = t('Pingpong');
  navigation.setPingpong(menuButton, () => open());
  navigation.onLeave(() => { if (isOpen) close(); });

  // The controls take the place of the food and drink controls in the toolbar, next to the categories.
  const controls = document.createElement('div');
  controls.id = 'pingpong-controls'; controls.className = 'pingpong-controls'; controls.hidden = true;
  controls.innerHTML = `<input id="pingpong-search" type="search" autocomplete="off" enterkeyhint="search" placeholder="${t('Schule, Park, Strasse')}" aria-label="${t('Schule, Anlage oder Strasse suchen')}">
    <select id="pingpong-access" aria-label="${t('Zugang')}"><option value="">${t('Alle Zugänge')}</option><option value="public">${labels.public}</option><option value="school">${labels.school}</option><option value="unknown">${t('Ungeklärt')}</option><option value="free">${t('Gratis belegt')}</option></select>
    <select id="pingpong-light" aria-label="${t('Licht am Abend')}"><option value="">${t('Licht egal')}</option><option value="some">${t('Mit Licht am Abend')}</option><option value="lit">${t('Gut beleuchtet')}</option></select>
    <select id="pingpong-district" aria-label="${t('Stadtkreis')}"><option value="">${t('Ganze Stadt')}</option>${Array.from({ length: 12 }, (_, k) => `<option value="${k + 1}">${e(t('Kreis {number}', { number: k + 1 }))}</option>`).join('')}</select>`;
  toolbar.append(controls);

  const locateIcon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg>';
  const aerialIcon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3 2.5 8 12 13l9.5-5L12 3Z"/><path d="m2.5 12 9.5 5 9.5-5M2.5 16l9.5 5 9.5-5"/></svg>';
  const view = document.createElement('section');
  view.id = 'pingpong-view'; view.hidden = true; view.setAttribute('aria-label', t('Pingpong in Zürich'));
  view.innerHTML = `<div class="status-row"><div class="pingpong-summary"><span id="pingpong-count" role="status">${t('Laden …')}</span><button type="button" id="pingpong-info" class="text-button">${t('Quellen')}</button></div><div class="mobile-switch" role="group" aria-label="${t('Ansicht')}"><button type="button" id="pingpong-show-map" aria-pressed="true">${t('Karte')}</button><button type="button" id="pingpong-show-list" aria-pressed="false">${t('Liste')}</button></div></div>
  <div class="pingpong-content">
    <aside class="pingpong-list" aria-label="${t('Tische')}"><div id="pingpong-results"></div></aside>
    <div class="pingpong-map-panel"><div id="pingpong-canvas" role="region" aria-label="${t('Karte der Pingpongtische')}"></div>
      <div class="map-actions"><div class="pingpong-map-buttons"><button type="button" id="pingpong-locate" aria-pressed="false" aria-label="${t('Standort anzeigen')}" title="${t('Standort anzeigen')}">${locateIcon}</button><button type="button" id="pingpong-aerial" aria-pressed="false" aria-label="${t('Luftbild')}" title="${t('Luftbild')}">${aerialIcon}</button></div></div>
    </div>
  </div>`;
  toolbar.after(view);

  const sourcesDialog = document.createElement('dialog');
  sourcesDialog.id = 'pingpong-sources'; sourcesDialog.setAttribute('aria-labelledby', 'pingpong-sources-title');
  sourcesDialog.innerHTML = `<div class="dialog-top"><strong id="pingpong-sources-title">Quellen &amp; Erfassung</strong><button type="button" data-close>${t('Schliessen')}</button></div>
    <p id="pingpong-stand"></p>
    <h3>Was zählt als Eintrag?</h3>
    <p>Ein Punkt zeigt eine kartierte Tischposition. Wo die Stadt nur den Spielplatz nennt, zeigt der Punkt die ungefähre Lage der Anlage. Zahlen auf der Karte fassen Einträge beim Herauszoomen zusammen.</p>
    <h3>Wer darf spielen?</h3>
    <p>«Öffentlich» bezeichnet einen erfassten öffentlichen Zugang am Tisch oder auf der Anlage. Auf Schularealen gelten Schulbetrieb und örtlicher Aushang. Bei «Ungeklärt» fehlt ein Beleg für den öffentlichen Zugang. Bekannte private, kostenpflichtige und Hallenangebote werden ausgefiltert.</p>
    <h3>Licht am Abend</h3>
    <p>«Gut beleuchtet» heisst: Der Tisch, sein Platz oder Spielplatz ist in OpenStreetMap als beleuchtet erfasst, oder eine Lampe steht höchstens 12 Meter entfernt. «Etwas Licht» heisst: eine Lampe in höchstens 30 Metern oder ein beleuchteter Weg direkt daneben. <span id="pingpong-light-sources"></span> Ob die Lampen die ganze Nacht brennen, ist nicht erfasst.</p>
    <h3>Material, Netz und Zustand</h3>
    <p>Diese Angaben stammen aus den Merkmalen des Tisches in OpenStreetMap, soweit jemand sie erfasst hat. In Zürich ist das bisher selten. Fehlen sie, sind sie unbekannt. «Fotos der Umgebung» öffnet frei nutzbare Strassenfotos von Mapillary, auf denen der Tisch oft zu sehen ist. Ergänzen lassen sich die Angaben direkt in OpenStreetMap oder über einen Hinweis unten.</p>
    <h3>Wie finden wir weitere Tische?</h3>
    <p>Wir gleichen OpenStreetMap mit den Gerätelisten der Stadt und den Umrissen der Schulareale ab. Offene Schulstandorte prüfen wir anhand von Schulwebseiten und Luftbildern. Ein Luftbild kann die Lage zeigen. Für die Zugangsregeln braucht es einen eigenen Beleg.</p>
    <details id="pingpong-school-review"><summary></summary><ul></ul></details>
    <p><a href="https://data.stadt-zuerich.ch/dataset/geo_poi_oeffentliche_spielplaetze">Spielplatzkataster</a> · <a href="https://data.stadt-zuerich.ch/dataset/geo_oeffentliche_beleuchtung_der_stadt_zuerich">Öffentliche Beleuchtung</a> · <a href="https://data.stadt-zuerich.ch/dataset/geo_schulanlagen">Schulverzeichnis</a> · <a href="https://www.stadt-zuerich.ch/spielplaetze.html">Nutzung von Schulanlagen</a> · <a href="https://data.stadt-zuerich.ch/dataset/ktzh_orthofoto_sommer_rgb_infrarot_2026__ogd_">Orthofoto Sommer 2026, Kanton Zürich (CC0)</a></p>
    <p>Standortdaten © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap-Mitwirkende (ODbL)</a>, Stadt Zürich (CC0). <a href="${import.meta.env.BASE_URL}data/pingpong.json" download>Datensatz herunterladen</a></p>
    <p>Fehlt ein Tisch? <a id="pingpong-report" href="https://www.openstreetmap.org/note/new#map=13/47.377/8.54" target="_blank" rel="noopener">Hinweis auf OpenStreetMap setzen</a></p>`;
  document.body.append(sourcesDialog);

  const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const query = el<HTMLInputElement>('pingpong-search'), access = el<HTMLSelectElement>('pingpong-access'), district = el<HTMLSelectElement>('pingpong-district');
  const lightFilter = el<HTMLSelectElement>('pingpong-light');
  const list = el('pingpong-results'), locate = el<HTMLButtonElement>('pingpong-locate');
  const position = (r: Entry): [number, number] => [r.lat, r.lon];
  const status = (r: Entry) => `<span class="pingpong-status ${r.access}">${e(r.until ? t('Saisonal öffentlich') : labels[r.access])}</span>`;
  const place = (r: Entry) => [r.name === r.street ? '' : r.street, t('Kreis {number}', { number: r.district })].filter(Boolean).join(' · ');
  const sharedGrounds = (r: Entry) => r.sharedSchools ? Object.values(r.sharedSchools).join(' und ') : '';
  const osmUrl = (id: string) => 'https://www.openstreetmap.org/' + id;
  const link = (url: string, label: string) => `<a href="${e(url)}" target="_blank" rel="noopener">${label}</a>`;
  const dateFormat = (day: string) => day.split('-').reverse().join('.');
  const MATERIAL: Record<string, string> = { concrete: 'Betontisch', metal: 'Metalltisch', stone: 'Steintisch', wood: 'Holztisch', plastic: 'Kunststofftisch' };
  const NET: Record<string, string> = { metal: 'Metallnetz', chain: 'Kettennetz', concrete: 'festes Netz aus Beton', plastic: 'Kunststoffnetz', fabric: 'Stoffnetz', yes: 'mit Netz', none: 'ohne Netz' };
  const CONDITION: Record<string, string> = { good: 'Zustand gut', fair: 'Zustand mittel', bad: 'Zustand schlecht' };
  const GROUND: Record<string, string> = { asphalt: 'auf Asphalt', concrete: 'auf Beton', paving: 'auf Pflastersteinen', gravel: 'auf Kies', grass: 'auf Rasen', ground: 'auf Naturboden', tartan: 'auf Kunststoffbelag', sand: 'auf Sand' };
  function tableText(r: Entry) {
    const parts = [r.material && MATERIAL[r.material], r.net && NET[r.net], r.covered ? 'überdacht' : '', r.ground && GROUND[r.ground],
      r.condition ? CONDITION[r.condition] + (r.checked ? ` (geprüft ${r.checked.slice(0, 4)})` : '')
        : r.checked ? `zuletzt vor Ort erfasst ${r.checked.slice(0, 4)}` : ''].filter(Boolean);
    return parts.length ? parts.join(' · ') : '';
  }
  const lightShort = (r: Entry) => r.light === 'lit' ? t('Beleuchtet') : r.light === 'some' ? t('Etwas Licht') : '';
  function lightText(r: Entry) {
    if (!r.light) return r.approximate ? '' : 'Licht am Abend: keine Lampe in 30 Metern erfasst.';
    const lamp = r.lamp !== undefined ? `Lampe in ${r.lamp} m` : '';
    const how = r.lightBy === 'table' ? 'Der Tisch ist als beleuchtet erfasst'
      : r.lightBy === 'area' ? 'Platz bzw. Spielplatz als beleuchtet erfasst'
      : r.lightBy === 'path' ? 'Beleuchteter Weg direkt daneben' : lamp;
    const extra = r.lightBy === 'area' && lamp ? `, ${lamp}` : '';
    const dots = r.lamps?.length ? ` ${r.lamps.length === 1 ? 'Die Lampe ist' : 'Die Lampen sind'} gelb markiert.` : '';
    return `${r.light === 'lit' ? 'Am Abend beleuchtet' : 'Am Abend etwas Licht'}: ${how}${extra}.${dots}`;
  }
  function distanceLabel(r: Entry) {
    const km = distances.get(r);
    if (km === undefined) return '';
    if (km < 0.01) return t('Unter 10 m');
    return km < 1 ? `${Math.round(km * 1000)} m` : `${kmFormat.format(km)} km`;
  }

  function ensureMap() {
    if (map) return;
    map = L.map(el('pingpong-canvas'), { zoomControl: false, zoomSnap: 0.25, minZoom: 10, maxZoom: 21 }).setView([47.378, 8.539], 12);
    streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, Stadt Zürich', maxNativeZoom: 19, maxZoom: 21 }).addTo(map);
    aerial = L.tileLayer('https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg', { attribution: '© <a href="https://www.swisstopo.admin.ch/">swisstopo</a>', maxNativeZoom: 20, maxZoom: 21 });
    L.control.zoom({ position: 'bottomright', zoomInTitle: t('Vergrössern'), zoomOutTitle: t('Verkleinern') }).addTo(map);
    lampLayer = L.layerGroup().addTo(map);
    selectedLamps = L.layerGroup().addTo(map);
    markers = L.layerGroup().addTo(map);
    map.on('popupclose', () => selectedLamps?.clearLayers());
    locationLayer = L.layerGroup().addTo(map);
    map.on('zoomend', drawMarkers);
    map.on('moveend', () => { if (map!.getZoom() >= LAMP_ZOOM) drawMarkers(); });
    new ResizeObserver(() => { if (map && el('pingpong-canvas').offsetWidth) map.invalidateSize({ pan: false }); }).observe(el('pingpong-canvas'));
  }
  function setAerial(photo: boolean) {
    if (!map || !streets || !aerial) return;
    map.removeLayer(photo ? streets : aerial);
    (photo ? aerial : streets).addTo(map);
    el('pingpong-canvas').classList.toggle('photo', photo);
    el('pingpong-aerial').setAttribute('aria-pressed', String(photo));
  }
  el('pingpong-aerial').onclick = () => setAerial(el('pingpong-aerial').getAttribute('aria-pressed') !== 'true');

  function showList(open: boolean) {
    view.classList.toggle('pingpong-show-list', open);
    el('pingpong-show-map').setAttribute('aria-pressed', String(!open));
    el('pingpong-show-list').setAttribute('aria-pressed', String(open));
    map?.invalidateSize({ pan: false });
    if (!open && fitPending) { fitPending = false; fitResults(); }
  }
  el('pingpong-show-map').onclick = () => showList(false);
  el('pingpong-show-list').onclick = () => showList(true);

  function showDetails(r: Entry, zoomIn = false) {
    if (!map) return;
    showList(false);
    if (zoomIn) map.setView(position(r), 19, { animate: false });
    const sources = [];
    if (/^(node|way|relation)\//.test(r.id)) sources.push(link(osmUrl(r.id), 'Kartierter Tisch'));
    if (r.playground) sources.push(link('https://www.stadt-zuerich.ch/stadtplan?poi=' + r.playground, 'Spielplatzkataster'));
    if (r.municipalSite && r.municipalSite !== r.playground) sources.push(link('https://www.stadt-zuerich.ch/stadtplan?poi=' + r.municipalSite, 'Städtischer Spielplatz'));
    if (r.accessArea) sources.push(link(osmUrl(r.accessArea), 'Zugangsangabe'));
    if (r.school) sources.push(link('https://www.stadt-zuerich.ch/stadtplan?poi=' + r.school, 'Schulverzeichnis'));
    if (r.parcel) sources.push(link('https://data.stadt-zuerich.ch/dataset/geo_liegenschafteninventar_ogd', 'Grundstück ' + e(r.parcel)));
    if (r.area) sources.push(link(osmUrl(r.area), 'Areal'));
    if (r.lightArea && r.lightArea !== r.area) sources.push(link(osmUrl(r.lightArea), 'Beleuchtung'));
    if (r.evidence) sources.push(link(r.evidence, r.sharedSchools ? 'Gemeinsames Schulareal' : 'Standortbeleg'));
    if (r.aerial) sources.push(link(r.aerial.startsWith('/') ? import.meta.env.BASE_URL + r.aerial.slice(1) : r.aerial,
      'Orthofoto Kanton Zürich ' + e(r.aerialYear || '2024/25')));
    const hint = r.note || ({ public: 'Öffentlicher Zugang erfasst.', unknown: 'Der Tisch ist kartiert. Bitte kläre den Zugang vor Ort.',
      school: 'Schulbetrieb hat Vorrang. Bitte beachte die Öffnungszeiten am Eingang.' }[r.access]);
    const route = 'https://www.google.com/maps/dir/?api=1&destination=' + r.lat + ',' + r.lon + '&travelmode=walking';
    const permalink = new URL(import.meta.env.BASE_URL + PINGPONG_MAP_ID, location.origin);
    permalink.searchParams.set('ort', r.id);
    selectedLamps?.clearLayers();
    for (const lamp of r.lamps || []) {
      L.polyline([position(r), lamp], { color: '#c99a00', weight: 1.5, dashArray: '3 4', interactive: false }).addTo(selectedLamps!);
      L.circleMarker(lamp, { radius: 7, color: '#7a5d00', weight: 2, fillColor: '#ffd23f', fillOpacity: 1, interactive: false, className: 'pingpong-lamp selected' }).addTo(selectedLamps!);
    }
    const markup = `<article class="pingpong-details">${status(r)}<h2>${e(r.name)}</h2><small>${e([place(r), distanceLabel(r)].filter(Boolean).join(' · '))}</small>
      ${r.sharedSchools ? `<p>Gemeinsames Schulareal von ${e(sharedGrounds(r))}.</p>` : ''}
      ${r.schoolNote ? `<p>${e(r.schoolNote)}</p>` : ''}
      <p>${e(hint)} ${r.free && !r.until ? 'Kostenlose Nutzung erfasst.' : ''}</p>
      ${r.hours ? `<p>Erfasste Zeiten<br><b>${e(r.hours)}</b></p>` : ''}
      ${r.noNet ? '<p>In der Quelle als Tisch ohne Netz erfasst.</p>' : ''}
      ${tableText(r) ? `<p class="pingpong-table">${e(tableText(r))}</p>` : ''}
      ${r.osmNote ? `<p>«${e(r.osmNote)}»</p>` : ''}
      ${lightText(r) ? `<p class="pingpong-light">${e(lightText(r))}</p>` : ''}
      <p>${r.approximate ? 'Ungefähre Lage der Anlage. Die genaue Tischposition ist offen.' : r.tables ? `${r.tables} Tische an dieser Position.` : e(siblings.get(r.id) || 'Kartierte Tischposition')}${r.aerial ? ' · Im Luftbild lokalisiert' : ''}</p>
      <p>${link(route, 'Fussweg planen')} · ${link(`https://www.mapillary.com/app/?lat=${r.lat}&lng=${r.lon}&z=19`, 'Fotos der Umgebung')} · <a href="${e(permalink.href)}">Direktlink</a></p>
      <footer><small>Quellen · ${sources.join(' · ')}</small></footer></article>`;
    L.popup({ maxWidth: 290, minWidth: 175, maxHeight: Math.max(110, map.getSize().y - 68), autoPanPadding: [15, 20] })
      .setLatLng(position(r)).setContent(markup).openOn(map);
  }

  function fit(rows: Entry[], maxZoom = 18) {
    if (map && rows.length) map.fitBounds(L.latLngBounds(rows.map(position)), { padding: [30, 37], maxZoom, animate: false });
  }
  function fitResults() {
    if (!map) return;
    if (!userPosition) return fit(filtered);
    if (!filtered.length) { map.setView(userPosition, 16, { animate: false }); return; }
    map.fitBounds(L.latLngBounds([userPosition, position(filtered[0])]), { padding: [38, 48], maxZoom: 16, animate: false });
  }
  function drawMarkers() {
    if (!map || !markers) return;
    markers.clearLayers();
    const zoom = map.getZoom();
    lampLayer?.clearLayers();
    if (zoom >= LAMP_ZOOM) {
      const bounds = map.getBounds().pad(0.2), seen = new Set<string>();
      for (const r of filtered) for (const lamp of r.lamps || []) {
        const key = lamp.join(',');
        if (seen.has(key) || !bounds.contains(lamp)) continue;
        seen.add(key);
        L.circleMarker(lamp, { radius: 5, color: '#7a5d00', weight: 1.5, fillColor: '#ffd23f', fillOpacity: 0.95, className: 'pingpong-lamp' })
          .bindTooltip(t('Lampe'), { direction: 'top' }).addTo(lampLayer!);
      }
    }
    const groups: { anchor: L.Point; rows: Entry[] }[] = [];
    for (const r of filtered) {
      const px = map.project(position(r), zoom);
      const group = zoom < 19 && groups.find(group => group.anchor.distanceTo(px) < 45);
      if (group) group.rows.push(r);
      else groups.push({ anchor: px, rows: [r] });
    }
    for (const { rows: group } of groups) {
      const r = group[0], single = group.length === 1;
      const size = single ? 24 : group.length > 9 ? 38 : 31;
      const marker = L.marker(position(r), {
        title: single ? `${r.name} · ${labels[r.access]}` : t('{count} Einträge vergrössern', { count: group.length }),
        icon: L.divIcon({ className: 'pingpong-marker ' + (single ? 'single ' + r.access : 'cluster'), html: single ? '' : String(group.length), iconSize: [size, size] }),
      }).addTo(markers);
      marker.on('click', () => {
        if (single) { showDetails(r); return; }
        const bounds = L.latLngBounds(group.map(position));
        map!.setView(bounds.getCenter(), Math.min(19, Math.max(zoom + 1, map!.getBoundsZoom(bounds, false, L.point(60, 80)))), { animate: false });
      });
    }
  }

  function renderList() {
    const rows = filtered.slice(0, limit).map(r => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'venue pingpong-row';
      const detail = [distanceLabel(r), sharedGrounds(r), place(r), lightShort(r), r.approximate ? t('Lage ungefähr') : siblings.get(r.id)].filter(Boolean).join(' · ');
      button.innerHTML = `<span class="pingpong-row-text"><strong>${e(r.name)}</strong><small>${e(detail)}</small></span>${status(r)}`;
      button.onclick = () => showDetails(r, true);
      return button;
    });
    list.replaceChildren(...rows);
    if (rows.length < filtered.length) {
      const more = document.createElement('button');
      more.type = 'button'; more.className = 'pingpong-more'; more.textContent = t('Weitere Einträge anzeigen');
      more.onclick = () => { limit += PAGE; renderList(); list.querySelectorAll<HTMLButtonElement>('.pingpong-row')[rows.length]?.focus(); };
      list.append(more);
    }
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'pingpong-empty'; empty.textContent = t('Keine Treffer. Ändere den Suchbegriff oder die Filter.');
      list.append(empty);
    }
  }
  function render() {
    const terms = normalizeSearch(query.value).split(' ').filter(Boolean);
    filtered = entries.filter(r => (!district.value || r.district === Number(district.value)) &&
      (!access.value || (access.value === 'free' ? r.free : r.access === access.value)) &&
      (!lightFilter.value || r.light === 'lit' || (lightFilter.value === 'some' && r.light === 'some')) &&
      terms.every(term => searchIndex.get(r.id)!.includes(term)));
    if (userPosition) filtered.sort((a, b) => distances.get(a)! - distances.get(b)!);
    limit = PAGE; list.scrollTop = 0; map?.closePopup();
    const count = filtered.length === 1 ? t('1 Tisch') : t('{count} Tische', { count: filtered.length });
    el('pingpong-count').textContent = userPosition ? `${count} · ${t('nächste zuerst')}` : count;
    renderList(); drawMarkers();
    if (el('pingpong-canvas').offsetWidth) fitResults(); else fitPending = true;
  }
  query.oninput = render; district.onchange = render; access.onchange = render; lightFilter.onchange = render;

  locate.onclick = () => {
    if (userPosition) {
      userPosition = undefined; distances.clear(); locationLayer?.clearLayers();
      locate.setAttribute('aria-pressed', 'false'); map?.setMinZoom(10); render();
      return;
    }
    if (!navigator.geolocation) { toast(t('Dieser Browser unterstützt die Standortbestimmung nicht.')); return; }
    locate.disabled = true; locate.setAttribute('aria-busy', 'true');
    const finish = () => { locate.disabled = false; locate.removeAttribute('aria-busy'); };
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      finish();
      userPosition = [coords.latitude, coords.longitude];
      for (const r of entries) distances.set(r, distance(userPosition, position(r)));
      if (coords.accuracy > 0) L.circle(userPosition, { radius: coords.accuracy, stroke: false, fillColor: '#1766c2', fillOpacity: 0.12, interactive: false }).addTo(locationLayer!);
      L.circleMarker(userPosition, { radius: 7, color: '#fff', fillColor: '#1766c2', fillOpacity: 1, weight: 2, interactive: false, className: 'pingpong-user' }).addTo(locationLayer!);
      locate.setAttribute('aria-pressed', 'true');
      // A visitor outside Zürich can still see both their position and the nearest table.
      map?.setMinZoom(0);
      render();
    }, error => {
      finish();
      toast(error.code === 1 ? t('Standort gesperrt. Erlaube den Zugriff in den Website-Einstellungen deines Browsers.')
        : error.code === 3 ? t('Die Standortsuche hat zu lange gedauert. Versuche es erneut.') : t('Standort nicht verfügbar. Prüfe die Ortungsdienste und versuche es erneut.'));
    }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 10000 });
  };

  const reviewDetails = el<HTMLDetailsElement>('pingpong-school-review');
  const schoolReview: { name: string; address: string; lat: number; lon: number; finding?: string; source?: string; communitySource?: string }[] = schoolReviewData.review;
  reviewDetails.querySelector('summary')!.textContent = `${schoolReview.length} Schulstandorte vor Ort prüfen`;
  reviewDetails.ontoggle = () => {
    const items = reviewDetails.querySelector('ul')!;
    if (!reviewDetails.open || items.childElementCount) return;
    for (const school of schoolReview) {
      const item = document.createElement('li');
      const osmNote = `https://www.openstreetmap.org/note/new#map=19/${school.lat}/${school.lon}`;
      item.innerHTML = `<b>${e(school.name)}</b> · ${e(school.address)}
        <p>${e(school.finding || 'Für diesen Schulstandort ist die Nachprüfung offen.')}</p>
        ${school.source ? link(school.source, 'Quelle') + ' · ' : ''}${school.communitySource ? link(school.communitySource, 'Frühere Tischmeldung') + ' · ' : ''}${link(osmNote, 'Hinweis vor Ort eintragen')}`;
      items.append(item);
    }
  };
  el('pingpong-info').onclick = () => {
    const center = map?.getCenter();
    if (center) el<HTMLAnchorElement>('pingpong-report').href = `https://www.openstreetmap.org/note/new#map=${map!.getZoom()}/${center.lat.toFixed(5)}/${center.lng.toFixed(5)}`;
    el('pingpong-light-sources').textContent = lightSources.includes('city')
      ? 'Lampen stammen aus dem Verzeichnis der öffentlichen Beleuchtung der Stadt Zürich und aus OpenStreetMap. Beleuchtung auf Schularealen fehlt dort oft.'
      : 'Lampen stammen bisher nur aus OpenStreetMap, wo längst nicht jede Strassenlampe erfasst ist. Fehlt die Angabe, kann es trotzdem Licht haben.';
    el('pingpong-stand').textContent = dataDate ? `Datenabgleich vom ${dateFormat(dataDate)}. Der Bestand wächst mit neuen Meldungen und Nachprüfungen.` : '';
    sourcesDialog.showModal();
  };
  sourcesDialog.querySelector<HTMLButtonElement>('[data-close]')!.onclick = () => sourcesDialog.close();

  function load(): Promise<void> {
    return loading ??= (async () => {
      const response = await fetch(import.meta.env.BASE_URL + 'data/pingpong.json');
      if (!response.ok) throw new Error(String(response.status));
      const data: { date: string; records: Entry[]; lightSources?: string[] } = await response.json();
      lightSources = data.lightSources || [];
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      dataDate = data.date;
      entries = data.records.filter(r => !r.until || r.until >= today).sort((a, b) =>
        a.name.localeCompare(b.name, 'de-CH') || a.district - b.district || a.lat - b.lat || a.lon - b.lon);
      const groups = new Map<string, Entry[]>();
      for (const r of entries) {
        searchIndex.set(r.id, normalizeSearch([r.name, sharedGrounds(r), r.street || '', 'Kreis ' + r.district].join(' ')));
        const key = r.playground || (r.sharedSchools && r.area) || r.school || r.area;
        if (!key) continue;
        const group = groups.get(key);
        if (group) group.push(r); else groups.set(key, [r]);
      }
      for (const group of groups.values()) if (group.length > 1) group.forEach((r, i) => siblings.set(r.id, `Position ${i + 1} von ${group.length}`));
    })().catch(error => {
      loading = undefined;
      throw error;
    });
  }

  async function open(selectedId?: string | null) {
    if (!isOpen) {
      if (app.classList.contains('custom-map-active')) document.querySelector<HTMLButtonElement>('#map-back')?.click();
      isOpen = true;
      app.classList.add('pingpong-active'); controls.hidden = false; view.hidden = false;
      navigation.setPingpongActive(true);
      const url = new URL(import.meta.env.BASE_URL + PINGPONG_MAP_ID, location.origin);
      if (selectedId) url.searchParams.set('ort', selectedId);
      history.replaceState(null, '', url);
      document.getElementById('map-title')!.textContent = t('Pingpong in Zürich');
      document.title = `${t('Pingpong in Zürich')} | wobillig`;
      // Like the other categories, pingpong opens again on the next visit.
      try {
        const before = localStorage.getItem(CATEGORY_KEY);
        if (before !== PINGPONG_MAP_ID) previousCategory = before;
        localStorage.setItem(CATEGORY_KEY, PINGPONG_MAP_ID);
      } catch { /* storage blocked */ }
      ensureMap();
      map!.invalidateSize();
    }
    try {
      await load();
    } catch {
      el('pingpong-count').textContent = t('Standorte konnten nicht geladen werden. Bitte neu laden.');
      return;
    }
    if (!isOpen) return;
    render();
    const selected = selectedId ? entries.find(r => r.id === selectedId || r.surveyId === selectedId) : undefined;
    if (selected) showDetails(selected, true);
  }
  // Another category or map takes over; the price map behind it comes back.
  function close() {
    if (!isOpen) return;
    sourcesDialog.close(); map?.closePopup();
    try { if (previousCategory) localStorage.setItem(CATEGORY_KEY, previousCategory); else localStorage.removeItem(CATEGORY_KEY); } catch { /* storage blocked */ }
    isOpen = false;
    app.classList.remove('pingpong-active'); controls.hidden = true; view.hidden = true;
    navigation.setPingpongActive(false);
    history.replaceState(null, '', new URL(import.meta.env.BASE_URL, location.origin));
    onClose();
  }
  return { open, close, get isOpen() { return isOpen; } };
}
