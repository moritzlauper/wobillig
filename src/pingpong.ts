import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './pingpong.css';
import { escapeHtml as e } from './data';
import { normalizeSearch } from './search';
import schoolReviewData from '../pingpong/schulpruefung.json';

type Access = 'public' | 'school' | 'unknown';
type Entry = { id: string; name: string; street?: string; lat: number; lon: number; district: number; access: Access;
  parcel?: string; area?: string; school?: string; playground?: string; evidence?: string; free?: boolean; hours?: string;
  note?: string; until?: string; accessArea?: string; municipalSite?: string; noNet?: boolean; approximate?: boolean; aerial?: string; tables?: number;
  schoolNote?: string; sharedSchools?: Record<string, string>; surveyId?: string; aerialYear?: string };
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const labels: Record<Access, string> = { public: 'Öffentlich', school: 'Schulareal', unknown: 'Zugang ungeklärt' };
const map = L.map('map', { zoomControl: false, zoomSnap: 0.25, minZoom: 10, maxZoom: 21 }).setView([47.378, 8.539], 12);
const wmts = 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.';
const options = { attribution: '© <a href="https://www.swisstopo.admin.ch/">swisstopo</a>', maxZoom: 21 };
const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxNativeZoom: 19, maxZoom: 21 }).addTo(map);
const aerial = L.tileLayer(wmts + 'swissimage/default/current/3857/{z}/{x}/{y}.jpeg', { ...options, maxNativeZoom: 20 });
map.attributionControl.addAttribution('Daten © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, Stadt Zürich');
L.control.zoom({ position: 'bottomright', zoomInTitle: 'Vergrössern', zoomOutTitle: 'Verkleinern' }).addTo(map);
const markers = L.layerGroup().addTo(map);
const query = $<HTMLInputElement>('search'), access = $<HTMLSelectElement>('access'), district = $<HTMLSelectElement>('district');
const list = $('list');
let entries: Entry[] = [], filtered: Entry[] = [], limit = 35, fitOnReturn = false;
const position = (r: Entry): L.LatLngTuple => [r.lat, r.lon];
const status = (r: Entry) => `<span class="status ${r.access}">${r.until ? 'Saisonal öffentlich' : labels[r.access]}</span>`;
const place = (r: Entry) => [r.name === r.street ? '' : r.street, `Kreis ${r.district}`].filter(Boolean).join(' · ');
const sharedGrounds = (r: Entry) => r.sharedSchools ? Object.values(r.sharedSchools).join(' und ') : '';
const osmUrl = (id: string) => 'https://www.openstreetmap.org/' + id;
const link = (url: string, label: string) => `<a href="${e(url)}" target="_blank" rel="noopener">${label}</a>`;
const params = new URLSearchParams(location.search);
const searchIndex = new Map<string, string>();
const siblings = new Map<string, string>();
const dateFormat = (day: string) => day.split('-').reverse().join('.');
function setBasemap(photo: boolean) {
  map.removeLayer(photo ? streets : aerial);
  (photo ? aerial : streets).addTo(map);
  $('map').classList.toggle('photo', photo);
  $('streets').setAttribute('aria-pressed', String(!photo));
  $('aerial').setAttribute('aria-pressed', String(photo));
}
$('streets').onclick = () => setBasemap(false);
$('aerial').onclick = () => setBasemap(true);
function setList(open: boolean) {
  document.body.classList.toggle('list-open', open);
  $('mobile-toggle').setAttribute('aria-expanded', String(open));
  $('mobile-toggle').textContent = open ? 'Karte öffnen' : 'Liste öffnen';
  map.invalidateSize({ pan: false });
  if (!open && fitOnReturn) { fitOnReturn = false; fit(filtered); }
}
$('mobile-toggle').onclick = () => setList(!document.body.classList.contains('list-open'));
new ResizeObserver(() => { if ($('map').offsetWidth) map.invalidateSize({ pan: false }); }).observe($('map'));

function showDetails(r: Entry, zoomIn = false) {
  setList(false);
  if (zoomIn) map.setView(position(r), 19, { animate: false });
  const sources = [];
  if (/^(node|way|relation)\//.test(r.id)) sources.push(link(osmUrl(r.id), 'Kartierter Tisch'));
  if (r.playground) sources.push(link('https://www.stadt-zuerich.ch/stadtplan?poi=' + r.playground, 'Spielplatzkataster'));
  if (r.municipalSite && r.municipalSite !== r.playground) sources.push(link('https://www.stadt-zuerich.ch/stadtplan?poi=' + r.municipalSite, 'Städtischer Spielplatz'));
  if (r.accessArea) sources.push(link(osmUrl(r.accessArea), 'Zugangsangabe'));
  if (r.school) sources.push(link('https://www.stadt-zuerich.ch/stadtplan?poi=' + r.school, 'Schulverzeichnis'));
  if (r.parcel) sources.push(link('https://data.stadt-zuerich.ch/dataset/geo_liegenschafteninventar_ogd', 'Grundstück ' + e(r.parcel)));
  if (r.area) sources.push(link(osmUrl(r.area), 'Areal'));
  if (r.evidence) sources.push(link(r.evidence, r.sharedSchools ? 'Gemeinsames Schulareal' : 'Standortbeleg'));
  if (r.aerial) sources.push(link(r.aerial.startsWith('/') ? import.meta.env.BASE_URL + r.aerial.slice(1) : r.aerial,
    'Orthofoto Kanton Zürich ' + e(r.aerialYear || '2024/25')));
  const hint = r.note || ({ public: 'Öffentlicher Zugang erfasst.', unknown: 'Der Tisch ist kartiert. Bitte kläre den Zugang vor Ort.',
    school: 'Schulbetrieb hat Vorrang. Bitte beachte die Öffnungszeiten am Eingang.' }[r.access]);
  const route = 'https://www.google.com/maps/dir/?api=1&destination=' + r.lat + ',' + r.lon + '&travelmode=walking';
  const permalink = new URL(location.href);
  permalink.search = ''; permalink.searchParams.set('ort', r.id);
  const markup = `<article class="details">${status(r)}<h2>${e(r.name)}</h2><small>${e(place(r))}</small>
    ${r.sharedSchools ? `<p>Gemeinsames Schulareal von ${e(sharedGrounds(r))}.</p>` : ''}
    ${r.schoolNote ? `<p>${e(r.schoolNote)}</p>` : ''}
    <p>${e(hint)} ${r.free && !r.until ? 'Kostenlose Nutzung erfasst.' : ''}</p>
    ${r.hours ? `<p>Erfasste Zeiten<br><b>${e(r.hours)}</b></p>` : ''}
    ${r.noNet ? '<p>In der Quelle als Tisch ohne Netz erfasst.</p>' : ''}
    <p>${r.approximate ? 'Ungefähre Lage der Anlage. Die genaue Tischposition ist offen.' : r.tables ? `${r.tables} Tische an dieser Position.` : e(siblings.get(r.id) || 'Kartierte Tischposition')}${r.aerial ? ' · Im Luftbild lokalisiert' : ''}</p>
    <p>${link(route, 'Fussweg planen')} · <a href="${e(permalink.href)}">Direktlink</a></p>
    <footer><small>Quellen · ${sources.join(' · ')}</small></footer></article>`;
  L.popup({ maxWidth: 290, minWidth: 175, maxHeight: Math.max(110, map.getSize().y - 68), autoPanPadding: [15, 20] })
    .setLatLng(position(r)).setContent(markup).openOn(map);
}

function fit(rows: Entry[], maxZoom = 18) {
  if (rows.length) map.fitBounds(L.latLngBounds(rows.map(position)), { padding: [30, 37], maxZoom, animate: false });
}
$('overview').onclick = () => fit(filtered);
function drawMarkers() {
  markers.clearLayers();
  const zoom = map.getZoom();
  const groups: { anchor: L.Point; rows: Entry[] }[] = [];
  for (const r of filtered) {
    const px = map.project(position(r), zoom);
    const group = zoom < 19 && groups.find(group => group.anchor.distanceTo(px) < 45);
    if (group) group.rows.push(r);
    else groups.push({ anchor: px, rows: [r] });
  }
  for (const { rows: group } of groups) {
    const r = group[0], single = group.length === 1;
    const center = position(r);
    const size = single ? 24 : group.length > 9 ? 38 : 31;
    const marker = L.marker(center, {
      title: single ? `${r.name} · ${labels[r.access]}` : `${group.length} Einträge vergrössern`,
      icon: L.divIcon({ className: 'marker ' + (single ? 'single ' + r.access : 'cluster'),
        html: single ? '' : String(group.length), iconSize: [size, size] }),
    }).addTo(markers);
    marker.on('click', () => {
      if (single) showDetails(r);
      else {
        const bounds = L.latLngBounds(group.map(position));
        map.setView(bounds.getCenter(), Math.min(19, Math.max(zoom + 1, map.getBoundsZoom(bounds, false, L.point(60, 80)))), { animate: false });
      }
    });
  }
}
map.on('zoomend', drawMarkers);

function renderList() {
  const results = filtered.slice(0, limit);
  const rows = results.map(r => {
    const button = document.createElement('button'); button.className = 'result';
    const detail = [sharedGrounds(r), place(r), r.approximate ? 'Lage ungefähr' : siblings.get(r.id)].filter(Boolean).join(' · ');
    button.innerHTML = `<b>${e(r.name)}</b><small>${e(detail)}</small>${status(r)}`;
    button.onclick = () => showDetails(r, true);
    return button;
  });
  list.replaceChildren(...rows);
  if (rows.length < filtered.length) {
    const more = document.createElement('button'); more.className = 'more'; more.textContent = 'Weitere Einträge anzeigen';
    more.onclick = () => { limit += 35; renderList(); list.querySelectorAll<HTMLButtonElement>('.result')[rows.length]?.focus(); };
    list.append(more);
  }
  if (!rows.length) {
    const empty = document.createElement('p'); empty.className = 'empty'; empty.textContent = 'Keine Treffer. Ändere den Suchbegriff oder die Filter.'; list.append(empty);
  }
}
function filter() {
  const terms = normalizeSearch(query.value).split(' ').filter(Boolean);
  filtered = entries.filter(r => (!district.value || r.district === Number(district.value)) &&
    (!access.value || (access.value === 'free' ? r.free : r.access === access.value)) && terms.every(t => searchIndex.get(r.id)!.includes(t)));
  limit = 35; list.scrollTop = 0; map.closePopup();
  $('count').textContent = filtered.length === 1 ? '1 Eintrag' : `${filtered.length} Einträge`;
  renderList(); drawMarkers();
  if ($('map').offsetWidth) fit(filtered); else fitOnReturn = true;
}
function openMethod() {
  const center = map.getCenter();
  $<HTMLAnchorElement>('report').href = `https://www.openstreetmap.org/note/new#map=${map.getZoom()}/${center.lat.toFixed(5)}/${center.lng.toFixed(5)}`;
  $<HTMLDialogElement>('method').showModal();
}
const reviewDetails = $<HTMLDetailsElement>('school-review');
const schoolReview: { name: string; address: string; lat: number; lon: number; finding?: string; source?: string; communitySource?: string }[] = schoolReviewData.review;
reviewDetails.querySelector('summary')!.textContent = `${schoolReview.length} Schulstandorte vor Ort prüfen`;
reviewDetails.ontoggle = () => {
  const list = reviewDetails.querySelector('ul')!;
  if (!reviewDetails.open || list.childElementCount) return;
  for (const school of schoolReview) {
    const item = document.createElement('li');
    const osmNote = `https://www.openstreetmap.org/note/new#map=19/${school.lat}/${school.lon}`;
    item.innerHTML = `<b>${e(school.name)}</b> · ${e(school.address)}
      <p>${e(school.finding || 'Für diesen Schulstandort ist die Nachprüfung offen.')}</p>
      ${school.source ? link(school.source, 'Quelle') + ' · ' : ''}${school.communitySource ? link(school.communitySource, 'Frühere Tischmeldung') + ' · ' : ''}${link(osmNote, 'Hinweis vor Ort eintragen')}`;
    list.append(item);
  }
};
$('about').onclick = openMethod;
for (let i = 1; i <= 12; i++) district.add(new Option('Kreis ' + i, String(i)));
access.add(new Option('Gratis belegt', 'free'));
async function load() {
  const response = await fetch(import.meta.env.BASE_URL + 'data/pingpong.json');
  if (!response.ok) throw new Error(String(response.status));
  const data: { date: string; records: Entry[] } = await response.json();
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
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
  $('stand').textContent = `Datenabgleich vom ${dateFormat(data.date)}. Der Bestand wächst mit neuen Meldungen und Nachprüfungen.`;
  filter();
  query.oninput = filter; district.onchange = filter; access.onchange = filter;
  const selectedId = params.get('ort');
  const selected = entries.find(r => r.id === selectedId || r.surveyId === selectedId);
  if (selected) showDetails(selected, true);
}
load().catch(() => {
  $('count').textContent = 'Standorte konnten nicht geladen werden.';
  const retry = document.createElement('button'); retry.className = 'more'; retry.textContent = 'Erneut laden';
  retry.onclick = () => location.reload(); $('count').append(' ', retry);
});
