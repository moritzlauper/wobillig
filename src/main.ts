import { legalPaths } from './legal-links';
import { contributionFetch } from './contribution-security';
import { cities, cityFromPath, cityLink, defaultCityLocale, type City } from './cities';
import L from 'leaflet';
import { inject } from '@vercel/analytics';
import { analyticsBeforeSend, trackEvent, trackSmartSearch } from './analytics';
import { isAutomatedVisit } from './automation';
import 'leaflet/dist/leaflet.css';
import './style.css';
import { cityAverage, coverageLabel, missingPriceLabel } from './coverage';
import { selectBeerSize, cheapPriceLimit, matchingPrices, bestOffer, matchingOffers, isCurrentOffer, isComparableOffer, offerCategory, coffeeLabels as defaultCoffeeLabels, portion, effectiveBeerType, beerTypeLabel, beerTypeLabels, cost, escapeHtml as e, filterBars, isVenueEligible, matchesVenueType, safeUrl, type Bar, type Dataset, type Filters, type BeerType, type Offer, type OutdoorPermit } from './data';
import { communityVenues, applyEntries, offerKey, validateInput, zurichToday, type Drink, type EntryDrink, type PriceEntry, type PriceInput } from './community';
import { barLink, hasCategoryParam, shareLink } from './sharing';
import { cheapModeFromSearch, dropDefaultCheap, filtersFromSearch, writeFilters } from './filters';
import { createExport, downloadExport } from './export';
import { googleMapsLink, withKnownAddress, withKnownDetails, locationAtPosition, nearbyLocations, selectableLocations } from './locations';
import { matchesSearch, normalizeSearch, searchSuggestions } from './search';
import { isSmartQuery, parseSmartQuery, planSmartQuery, smartAnalyticsLabel, smartExamples, type SmartLeftover, type SmartPlan, type SmartQuery, type SmartSource } from './smart-search';
import { createDistrictLookup, districtCities, districtLabel, type Districts } from './districts';
import { isOpenAt, openTime, zurichTime } from './opening-hours';
import { createSearchHistory } from './search-history';
import { searchAddresses, type AddressResult } from './address-search';
import { prepareMenuPhoto, scanSummary, type MenuScanResult } from './menu-scan';
import { dateLocale, locale, localizedPath, t, type Locale } from './i18n';
import { venueForm } from './venue-form';
import { contributionForm, contributionNotes, type ContributionMode } from './contribution-form';
import type { ContributionDraft } from './smart-contribution';
import { venueCorrectionForm } from './venue-correction-form';
import { applyVenueCorrections, type VenueCorrection } from './venue-corrections';
import { categoryNavigation } from './category-navigation';
import { customMaps } from './custom-maps';
import { apartments, APARTMENT_MAP_ID } from './apartments';
import { isPingpongPath, pingpong, PINGPONG_MAP_ID } from './pingpong-category';
import { pizzaMenuContent } from './pizza-menu';
import { pizzaVarieties, beerVarieties, cocktailVarieties, softdrinkVarieties, hasBeerSelection, hasGlutenFreePizza, matchesBeerName, matchesPizza } from './data';
import { beerGroupLabels, parseBeerSelection } from './beer-selection';
import { parsePizzaSelection, pizzaGroupLabels, type PizzaGroup } from './pizza-selection';
import { burgerSelectionLabels, parseBurgerSelection } from './burger-selection';
import { mergeStreetfood, parseStreetfoodPortion, streetfoodFoodLabels, streetfoodPortionLabels } from './streetfood-selection';
import { cocktailSelectionLabels, parseCocktailSelection, parseWineSelection, stillWine, wineSelectionLabels, parseSoftdrinkSelection, parseSoftdrinkSize, softdrinkSelectionLabels, softdrinkSizeLabels, softdrinkSizes } from './gastro-selection';
import { categories, type Category } from './categories';
import { showGoogleRating, clearGoogleRating } from './google-rating';
import { showValueRating } from './value-rating';
import { setupTip } from './tip';

// Scripted browsers would show up as visitors (mostly from data centres in the US and Asia).
if (!isAutomatedVisit()) inject({ mode: import.meta.env.DEV ? 'development' : 'production', beforeSend: analyticsBeforeSend });

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const money = (n: number) => n.toFixed(2);
const options = (values: Record<string, string>) => Object.entries(values).map(([value, label]) => `<option value="${value}">${e(label)}</option>`).join('');
const translated = (labels: Record<string, string>) => Object.fromEntries(Object.entries(labels).map(([key, label]) => [key, t(label)]));
const venueTypes = { '': t('Alle (ohne Imbiss)'), all: t('Alle (inkl. Imbiss)'), bar: 'Bar / Pub', restaurant: 'Restaurant', cafe: 'Café', fast_food: t('Imbiss'), kiosk: 'Kiosk' };
const cityId = cityFromPath(location.pathname, import.meta.env.BASE_URL);
const coffeeLabels = cityId === 'bern' ? { ...defaultCoffeeLabels, milk: 'Milchkaffee / Schale' } : defaultCoffeeLabels;
const coffeeOptions = options(translated(coffeeLabels));
const city = cities[cityId];
const cityName = t(city.name);
const dataPath = `${import.meta.env.BASE_URL}data/${city.data}`;
const pricesApi = `/api/prices?city=${cityId}`;
const coffeePageTitle = document.title;
const initial = new URLSearchParams(location.search);
const f: Filters = filtersFromSearch(initial);
const datasets: Partial<Record<Drink, Dataset>> = {};
let entries: PriceEntry[] = [], venues: Bar[] = [], bars: Bar[] = [], current: Bar[] = [];
let selected: string | undefined, position: [number, number] | undefined, editing: Offer | undefined;
let communityReady = false, saving = false, pizzaAvailable = false, ramenAvailable = false, burgerAvailable = false;
let activeContribution: { mode: ContributionMode; draft?: ContributionDraft } | undefined;
const gastroAvailable = { softdrink: false, cocktail: false, wine: false };
// Imbiss stands stay out of the shared venue list, so they never show up on the drink maps.
let streetfoodDataset: Dataset | undefined;
let streetfoodAvailable = false;
let cheapMode = cheapModeFromSearch(initial);
let cheapLimit: number | undefined;
let pizzaOptions: ReturnType<typeof pizzaVarieties> = [];
let pizzaGlutenFree = false;
let beerOptions: ReturnType<typeof beerVarieties> = [];
let softdrinkOptions: ReturnType<typeof softdrinkVarieties> = [];
let cocktailOptions: ReturnType<typeof cocktailVarieties> = [];
let locationCatalogue: Bar[] = [];
let customMapUI: ReturnType<typeof customMaps> | undefined;
let apartmentUI: ReturnType<typeof apartments> | undefined;
let pingpongUI: ReturnType<typeof pingpong> | undefined;
let addedVenues: Bar[] = [];
let venueCorrections: VenueCorrection[] = [];
let userMarker: L.CircleMarker | undefined;
// A smart suggestion applies a sentence such as «Stange unter 5 Franken im Kreis 4»; examples come from smartExamples.
type SmartSuggestion = { smart: string; example?: boolean };
let suggestions: (Bar | AddressResult | SmartSuggestion)[] = [], activeSuggestion = -1, searchOpen = false;
let smartResultLimit: number | undefined;
// The sentence of the applied smart search: it stays in the field so the visitor sees what is active.
let smartText = '';
let addressResults: AddressResult[] = [], addressSelection: AddressResult | undefined;
let addressController: AbortController | undefined, addressTimer: ReturnType<typeof setTimeout> | undefined;
let addressStatus: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
let addressRequest = 0;
let addressPromise: Promise<void> | undefined;
const searchHistory = createSearchHistory(cityId);
let districts: Districts | undefined, districtOf: ((bar: Bar) => number | undefined) | undefined, districtsPromise: Promise<void> | undefined;
// Text typed into the search field but not applied yet. Typing only updates the suggestions;
// the list and map follow on Enter, a chosen suggestion or an emptied field.
let draft: string | undefined;
const typed = () => draft ?? f.query;
// The sentence being typed, read by the smart search rules; cleared once it is applied.
let smartPreview: { text: string; query: SmartQuery } | undefined;
let exampleList: string[] = [], exampleIndex = 0, dropdownExamples: string[] = [];
// Stop the automatic placeholder rotation after seven examples per page visit.
const SMART_SEARCH_PLACEHOLDER_LIMIT = 7;
const coffee = () => f.drink === 'coffee';
const pizza = () => f.drink === 'pizza';
const beer = () => f.drink === 'beer';
const ramen = () => f.drink === 'ramen';
const burger = () => f.drink === 'burger';
const softdrink = () => f.drink === 'softdrink';
const cocktail = () => f.drink === 'cocktail';
const wine = () => f.drink === 'wine';
const streetfood = () => f.drink === 'kebab';
// Scanned categories offer only the venues their scan found on the map.
const scanned = () => burger() || softdrink() || cocktail() || wine() || streetfood();
// Ramen, burgers, soft drinks and cocktails appear only once enough venues have a current price, like pizza.
const RAMEN_MIN_VENUES = 5;
const BURGER_MIN_VENUES = 5;
const GASTRO_MIN_VENUES = 5;
// Kebab & Falafel opens with the few prices there are; it stays behind "Weitere".
const STREETFOOD_MIN_VENUES = 3;
const unit = (o: Offer) => offerCategory(o) !== 'beer' ? portion(o) : `${f.mode === 'half' ? `5 dl${o.volumeMl === 500 ? '' : ` · ${t('umgerechnet')}`}` : portion(o)} · ${beerTypeLabel(o)}`;

$('app').innerHTML = `
<div class="toolbar">
  <div id="category-navigation" class="toolbar-heading"></div>
  <div class="search-box smart-search-box">
    <div class="smart-search-field">
    <input id="search" type="search" role="combobox" placeholder="${t('Lokal, Adresse, PLZ oder Ort')}" aria-label="${t('Lokal, Adresse oder Wunsch in eigenen Worten')}" enterkeyhint="search" autocomplete="off" aria-autocomplete="list" aria-expanded="false" aria-controls="search-examples search-suggestions">
    <button id="search-clear" type="button" aria-label="${t('Suche löschen')}" title="${t('Suche löschen')}" hidden><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" fill="none"/></svg></button>
    <button id="search-close" type="button" tabindex="-1" aria-label="${t('Suche schliessen')}" title="${t('Suche schliessen')}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" fill="none"/></svg></button>
    </div>
    <div id="search-dropdown" hidden><div id="search-examples" role="listbox" aria-label="${t('Smart-Suche')}" hidden></div><div id="search-history-heading" hidden><strong>${t('Letzte Suchen')}</strong><button id="search-history-clear" type="button">${t('Verlauf löschen')}</button></div><div id="search-suggestions" role="listbox" aria-label="${t('Suchvorschläge')}"></div><p id="search-empty" role="status" hidden></p></div>
  </div>
  <div id="beer-controls" class="beer-controls">
    <select id="beer-type" aria-label="${t('Ausschank')}">${options({ draft: t('Offenbier'), bottle: t('Flaschenbier'), all: t('Alle Ausschankarten'), can: t('Dosenbier'), unknown: t('Unbekannt') })}</select>
    <select id="volume" aria-label="${t('Biergrösse')}">${options({ stange: 'Stange / 3 dl', '300-330': '3 / 3.3 dl', '500': '5 dl', '330': '3.3 dl', '400': '4 dl', all: t('Alle Grössen') })}</select>
  </div>
  <select id="coffeeType" aria-label="${t('Kaffeesorte oder Matcha Latte')}" hidden><option value="all">${e(t('Alle Kaffees & Matcha Latte'))}</option>${coffeeOptions}</select>
  <div id="pizza-controls" class="pizza-controls" hidden>
    <select id="pizza-selection" aria-label="${t('Pizzasorte')}" title="${t('Klassiker nach Zutaten gruppiert')}"><option value="margherita">Margherita</option><option value="all">${t('Alle Pizzen')}</option></select>
    <input id="pizza-query" type="search" maxlength="120" placeholder="${t('z. B. Prosciutto oder Pilze')}" aria-label="${t('Pizzaname oder Zutat')}">
  </div>
  <div id="burger-controls" class="pizza-controls" hidden>
    <select id="burger-selection" aria-label="${t('Burgerauswahl')}">${options(translated(burgerSelectionLabels))}</select>
  </div>
  <div id="streetfood-controls" class="pizza-controls" hidden>
    <select id="streetfood-portion" aria-label="${t('Portion')}">${options(translated(streetfoodPortionLabels))}</select>
  </div>
  <div id="softdrink-controls" class="pizza-controls" hidden>
    <select id="softdrink-selection" aria-label="${t('Softdrinkauswahl')}"><option value="all">${t('Alle Softdrinks')}</option></select>
  </div>
  <div id="wine-controls" class="pizza-controls" hidden>
    <select id="wine-selection" aria-label="${t('Weinauswahl')}">${options(translated(wineSelectionLabels))}</select>
  </div>
  <div id="cocktail-controls" class="pizza-controls" hidden>
    <select id="cocktail-selection" aria-label="${t('Cocktailauswahl')}"><option value="all">${t('Alle Cocktails')}</option></select>
  </div>
  <button id="filters-toggle" aria-expanded="false" aria-controls="filters">${t('Filter')} <span class="filter-chevron" aria-hidden="true"></span></button>
</div>
<div id="filters" hidden>
  <div id="beer-selection-controls" class="beer-selection-controls" hidden>
    <label>${t('Bier')} <select id="beer-selection" aria-label="${t('Bier auswählen')}"><option value="all">${t('Alle Biere')}</option></select></label>
    <input id="beer-query" type="search" maxlength="120" placeholder="${t('z. B. Quöllfrisch')}" aria-label="${t('Biername oder Marke')}">
  </div>
  <span id="streetfood-food-label" class="streetfood-food" role="group" aria-label="${t('Kebab oder Falafel')}" hidden><label><input id="streetfood-doner" type="checkbox" checked> Kebab</label><label><input id="streetfood-falafel" type="checkbox" checked> Falafel</label></span>
  <label id="softdrink-size-label" hidden>${t('Grösse')} <select id="softdrink-size" aria-label="${t('Softdrinkgrösse')}">${softdrinkSizes.map(size => `<option value="${size}">${e(t(softdrinkSizeLabels[size]))}</option>`).join('')}</select></label>
  <label id="type-label">${t('Lokal')} <select id="type">${options(venueTypes)}</select></label>
  <label><input id="unknown" type="checkbox" checked> ${t('Ohne passenden Preis anzeigen')}</label>
  <label><input id="outdoor" type="checkbox"> ${t('Draussen sitzen')}</label>
  <label title="${t('Laut Öffnungszeiten in OpenStreetMap')}"><input id="open-now" type="checkbox"> ${t('Jetzt offen')}</label>
  <label id="alcohol-label"><input id="alcohol-free" type="checkbox"> ${t('Alkoholfrei')}</label>
  <label id="gluten-free-label"><input id="gluten-free" type="checkbox"> ${t('Glutenfrei')}</label>
  <label id="normalize-label"><input id="normalize" type="checkbox"> ${t('Auf 5 dl umrechnen')}</label>
  <button id="reset">${t('Zurücksetzen')}</button>
</div>
<div id="smart-chips" class="smart-chips" role="group" aria-label="${t('Aktive Filter')}" hidden></div>
<div class="status-row"><div class="status-summary" role="status"><strong id="city-average">${e(t('Schnitt {city} {value}', { city: cityName, value: '—' }))}</strong><span id="count">${t('Laden …')}</span></div><div class="mobile-switch" role="group" aria-label="${t('Ansicht')}"><button id="view-map" aria-pressed="true">${t('Karte')}</button><button id="view-list" aria-pressed="false">${t('Liste')}</button></div><div class="status-meta"><nav class="city-switch" aria-label="${t('Stadt wechseln')}">${(['zurich', 'bern', 'basel'] as City[]).map(id => `<a data-city="${id}" href="${e(cityLink(id, location.search, import.meta.env.BASE_URL, locale()))}"${id === cityId ? ' aria-current="page"' : ''}>${t(cities[id].name)}</a>`).join('<span aria-hidden="true">/</span>')}<details class="city-more" id="city-more"><summary aria-label="${t('Weitere Städte')}" title="${t('Weitere Städte')}"><svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="m3 4.5 3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></summary><div class="city-more-menu">${(['winterthur', 'luzern', 'olten', 'lausanne', 'geneva'] as City[]).map(id => `<a data-city="${id}" href="${e(cityLink(id, location.search, import.meta.env.BASE_URL, defaultCityLocale(id, locale())))}"${id === cityId ? ' aria-current="page"' : ''}>${t(cities[id].name)}</a>`).join('')}<a class="city-request" href="mailto:hello@wobillig.ch?subject=${encodeURIComponent(t('Neue Stadt für wobillig'))}&amp;body=${encodeURIComponent(t('Diese Stadt wünsche ich mir auf wobillig:') + '\r\n\r\n')}" aria-label="${t('Stadt wünschen')}" title="${t('Stadt wünschen')}"><span aria-hidden="true">+</span></a></div></details></nav><button id="data-info" class="text-button">${t('Daten')}</button></div></div>
<div id="load-error" role="status" hidden></div>
<main>
  <aside class="list-panel" aria-label="${t('Lokale')}"><div class="list-tools"><a id="rankings-link" class="rankings-link" href="#kaffeepreise" aria-label="${t('Ranglisten und Quellen')}" title="${t('Ranglisten und Quellen')}">${t('Ranglisten')}</a><select id="sort" aria-label="${t('Sortierung')}">${options({ price: t('Preis aufsteigend'), price_desc: t('Preis absteigend'), name: 'Name A–Z', distance: t('Entfernung') })}</select></div><div id="results"></div></aside>
  <section class="map-panel" aria-label="${t('Karte')}"><div id="map"></div><div class="map-actions"><button id="locate" aria-pressed="false" aria-label="${t('Standort anzeigen')}" title="${t('Standort anzeigen')}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg></button><div id="price-range" class="price-range"><button id="cheap" type="button" aria-pressed="false" disabled>${t('Günstig')}</button><div id="price" class="price-slider" role="slider" tabindex="0" aria-label="${t('Höchstpreis in CHF')}" aria-disabled="true"><span class="price-end" id="price-min"></span><div class="price-rail"><div class="price-track"><div class="price-fill"></div><div class="price-thumb"></div></div></div><span class="price-end" id="price-max"></span></div></div></div><section id="detail" aria-label="${t('Lokal und Preise')}" tabindex="-1" hidden></section>
<footer class="app-footer"><button id="tip-coffee" type="button" hidden></button><a href="mailto:hello@wobillig.ch">${t('Kontakt')}</a></footer>
  </section>
</main>

<div id="toast" role="status" hidden></div>
<dialog id="share-dialog" aria-labelledby="share-title"><div class="dialog-top"><strong id="share-title">${t('Lokal teilen')}</strong><button id="close-share" type="button">${t('Schliessen')}</button></div><label for="share-url">${t('Diesen Link kopieren und teilen:')}</label><input id="share-url" type="url" readonly></dialog>
<dialog id="price-dialog" aria-label="${t('Preis eintragen')}"><form id="price-form">
  <div class="dialog-top"><strong id="form-title" tabindex="-1" autofocus>${t('Preis eintragen')}</strong><button id="cancel-price" type="button">${t('Schliessen')}</button></div>
  <input id="entry-bar" type="hidden">
  <label>${t('Lokal')}<input id="entry-bar-name" readonly></label><p id="entry-location" class="muted"></p>
  <button id="entry-change-venue" class="text-button" type="button" hidden>${t('Anderes Lokal wählen')}</button>
  <div id="entry-smart-preview" class="contribution-preview" hidden><p id="entry-smart-text"></p><p id="entry-smart-notes" class="muted"></p></div>
  <section id="menu-scan" class="menu-scan" aria-label="${t('Karte scannen')}">
    <div class="scan-buttons">
      <button id="scan-menu" class="primary" type="button">${t('Kamera')}</button>
      <button id="pick-menu" class="primary" type="button">${t('Galerie')}</button>
    </div>
    <input id="menu-photo" type="file" accept="image/*" capture="environment" aria-label="${t('Kamera')}" hidden>
    <input id="menu-photo-pick" type="file" accept="image/*" aria-label="${t('Galerie')}" hidden>
    <p class="muted">${t('Karte oder Quittung fotografieren. Lesbare Preise aller Kategorien werden automatisch gespeichert.')}</p>
    <p class="scan-privacy">${t('Das Foto wird zur Erkennung an Anthropic gesendet. Kann es nicht automatisch gelesen werden, speichert wobillig es zur Prüfung von Hand und löscht es danach.')}</p>
    <p id="scan-status" role="status" hidden></p>
  </section>
  <details id="manual-entry"><summary>${t('Preis von Hand eintragen')}</summary><fieldset id="manual-fields">
  <div class="form-row"><label>${t('Kategorie')}<select id="entry-drink" required><option value="" disabled>${t('Bitte wählen')}</option><option value="coffee">${t('Kaffee')}</option><option value="beer">${t('Bier')}</option><option value="ramen">${t('Ramen')}</option><option value="burger">${t('Burger')}</option><option value="kebab">${t('Kebab & Falafel')}</option><option value="pizza">Pizza Margherita</option><option value="softdrink">${t('Softdrink')}</option><option value="cocktail">${t('Cocktail')}</option><option value="wine">${t('Wein')}</option></select></label><label id="entry-coffee-label" hidden>${t('Sorte')}<select id="entry-coffee"><option value="" disabled>${t('Bitte wählen')}</option>${coffeeOptions}</select></label></div>
  <div id="entry-wine-fields" class="form-row" hidden><label>${t('Sorte')}<select id="entry-wine-type"><option value="white">${t('Weisswein')}</option><option value="red">${t('Rotwein')}</option><option value="rose">Rosé</option><option value="spritzer">${t('Gespritzter Weisswein')}</option><option value="mulled">${t('Glühwein')}</option></select></label><label class="inline-check"><input id="entry-natural" type="checkbox"> ${t('Naturwein')}</label></div>
  <div id="entry-kebab-fields" class="form-row" hidden><label>${t('Füllung')}<select id="entry-food"><option value="" disabled>${t('Bitte wählen')}</option><option value="doner">Kebab</option><option value="falafel">Falafel</option></select></label><label>${t('Portion')}<select id="entry-portion"><option value="" disabled>${t('Bitte wählen')}</option><option value="wrap">Dürüm</option><option value="bread">${t('Im Brot')}</option><option value="plate">${t('Teller')}</option></select></label></div>
  <label>${t('Bezeichnung')}<input id="entry-name" maxlength="100" placeholder="${t('z. B. Lager oder Espresso')}" required></label>
  <label id="entry-pizza-check" class="check" hidden><input id="entry-whole-pizza" type="checkbox"> ${t('Der Preis gilt für eine ganze, normale Margherita im Lokal.')}</label>
  <div id="entry-beer-fields"><label id="entry-beer-type-label">${t('Ausschank')}<select id="entry-beer-type">${options(translated(beerTypeLabels))}</select></label><small id="entry-type-hint" class="muted" hidden>${t('Diese Vorauswahl ist geschätzt. Bitte prüfen.')}</small><div class="form-row"><label>${t('Menge in dl')}<input id="entry-volume" type="number" min="1" max="10" step="0.01" value="5"></label><label id="entry-stange-label" class="inline-check"><input id="entry-stange" type="checkbox"> Stange</label></div><label id="entry-size-unknown-label" class="check"><input id="entry-size-unknown" type="checkbox"> ${t('Menge nicht angegeben (nur Stange)')}</label><label id="entry-alcohol-label" class="check"><input id="entry-alcohol" type="checkbox"> ${t('Alkoholfrei')}</label></div>
  <div class="form-row"><label>${t('Preis in CHF')}<input id="entry-price" type="number" min="0.5" max="50" step="0.01" inputmode="decimal" required></label><label>${t('Preis gesehen am')}<input id="entry-date" type="date" min="2020-01-01" required></label></div>
  <label>${t('Link zur Karte (optional)')}<input id="entry-source" type="url" maxlength="1500" placeholder="https://…"></label>
  <p class="muted">${t('Kleine Korrekturen kannst du direkt speichern. Bei grösseren Änderungen laden wir dich ein, eine aktuelle Menükarte hochzuladen.')}</p>
  <p class="muted">${t('Wird für alle sichtbar. Bitte den tatsächlichen Preis dieser Portion eintragen.')}</p>
  <button id="save-price" class="primary" type="submit">${t('Speichern')}</button>
  </fieldset></details>
  <p id="form-error" role="alert" hidden></p>
</form></dialog>
<dialog id="info" aria-label="${t('Daten')}"><div class="dialog-top"><strong>${t('Daten')}</strong><button id="close-info">${t('Schliessen')}</button></div><section class="data-download" aria-labelledby="download-title"><strong id="download-title">${e(t('Daten für {city} herunterladen', { city: cityName }))}</strong><p>${t('Alle erfassten Angebote für Bier, Kaffee und Pizza, unabhängig von deinen Filtern. Mit Originalpreisen in CHF, Mengen, Quellen, Datum und Prüfstatus sowie verfügbaren gemeinsamen Korrekturen.')}</p><div class="download-actions"><button id="download-csv" class="primary" disabled>${t('CSV herunterladen')}</button><button id="download-json" disabled>${t('JSON herunterladen')}</button></div><p class="muted">${t('CSV: eine Zeile pro Angebot, UTF-8, Semikolon als Trennzeichen. JSON enthält zusätzlich Lokale ohne Preis und die vollständigen Angebotsdetails. Abgelaufene Angebote sind im CSV gekennzeichnet; im JSON bleibt das Fotodatum erhalten.')}</p><p id="download-status" class="muted" role="status">${t('Daten werden geladen …')}</p></section><p id="coverage"></p><p>${t('Der Stadtdurchschnitt verwendet den günstigsten passenden Preis je Lokal für die gewählte Sorte, Biergrösse und Ausschankart. Alkoholfrei und die optionale Umrechnung auf 5 dl werden berücksichtigt. «Draussen sitzen» wird wie in der Liste berücksichtigt, das Preislimit und die Suche nicht. Der Lokaltyp zählt mit: Ohne Auswahl bleiben Imbisse ausgeschlossen. Lokale ohne passenden Preis zählen nicht mit. Bei «Alle» wird das jeweils günstigste passende Angebot verwendet.')}</p>${cityId === 'basel' ? `<p>${t('Draussen sitzen: In Basel zählen neben den Angaben aus OpenStreetMap auch Lokale mit einer gültigen Boulevard-Bewilligung des Kantons. Zugeordnet sind nur Bewilligungen, deren Name und Standort eindeutig zu einem Lokal passen. Saisonbewilligungen zählen nur während der bewilligten Zeit.')} ${t('Bewilligungen:')} <a href="https://data.bs.ch/explore/dataset/100018/" target="_blank" rel="noopener noreferrer">${t('Kanton Basel-Stadt, Allmendbewilligungen (CC BY 4.0)')}</a>.</p>` : ''}<p>${t('Preise stammen aus verlinkten Speise- und Getränkekarten oder wurden von Besuchern eingetragen. Eingetragene Preise und Foto-Uploads behalten Vorrang, ausser eine belegbar neuere Website-Karte nennt einen abweichenden Preis. Quelle, Menge und Datum stehen beim Angebot.')}</p><p>${t('Pizza: Preis pro ganzer, normaler Margherita im Lokal. Grössen können je nach Restaurant abweichen. Kinderpizzen, Spezialvarianten und reine Liefer- oder Take-away-Preise sind ausgeschlossen.')}</p><p>${t('Bier: Cafés erscheinen mit einem erfassten, aktuellen Bierangebot unabhängig von ihren Öffnungszeiten. Cafés ohne Bierangebot werden auch bei «Ohne passenden Preis anzeigen» ausgeblendet.')}</p><p>${t('Stange: 3 dl oder ausdrücklich als Stange bezeichnete kleine Portion; bekannte Flaschen und Dosen sind ausgeschlossen. Fehlt die Ausschankart in der Quelle, wird sie anhand von Menü, Bezeichnung und Menge geschätzt. Solche Angaben sind als «geschätzt» gekennzeichnet und zählen im Ausschank-Filter mit. Fehlende Mengen bleiben offen. Die optionale Umrechnung auf 5 dl ist ein Vergleichspreis.')}</p><p><a href="${import.meta.env.BASE_URL.replace(/\/$/, '')}${legalPaths(locale()).privacy}">${t('Wie wobillig deine Daten verarbeitet')}</a><br>${t('Standorte und Karte:')} <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">${t('© OpenStreetMap-Mitwirkende, ODbL')}</a>.</p></dialog>`;

const categoryNav = categoryNavigation($('category-navigation'), chooseDrink);
const cityMenu = $<HTMLDetailsElement>('city-more');
document.addEventListener('click', event => {
  if (!cityMenu.contains(event.target as Node)) cityMenu.open = false;
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && cityMenu.open) {
    cityMenu.open = false;
    cityMenu.querySelector('summary')?.focus();
  }
});
const map = L.map('map', { zoomControl: false }).setView(city.center, 14);
let newVenueContinuation: ((bar: Bar) => void) | undefined;
const contributionLocations = () => selectableLocations(selectableLocations(venues, locationCatalogue), streetfoodDataset?.bars || []);
const openVenueForm = venueForm(cityId, pricesApi, () => selectableLocations(venues, locationCatalogue), (bar, created) => {
  if (!addedVenues.some(b => b.id === bar.id)) addedVenues.push(bar);
  clearAddressSelection(); f.query = ''; draft = undefined; f.type = 'all'; f.unknown = true; f.outdoor = false;
  cheapMode = false; f.drink = 'coffee'; selected = bar.id;
  closeSearchSuggestions(); rebuild(); showBar(bar, 18);
  toast(created ? t('Lokal gespeichert und für alle sichtbar. Du kannst jetzt Preise hinzufügen.') : t('Dieses Lokal ist bereits vorhanden. Du kannst hier Preise hinzufügen oder die Angaben über «Lokal korrigieren» ändern.'));
  const continuation = newVenueContinuation; newVenueContinuation = undefined; continuation?.(bar);
});
const contributions = contributionForm(cityId, contributionLocations, (bar, mode, draft) => openPrice(bar, undefined, { mode, draft }), (name, chosen) => {
  newVenueContinuation = chosen;
  openVenueForm(map.getCenter(), name);
});
$('venue-dialog').addEventListener('close', () => {
  if (newVenueContinuation) { newVenueContinuation = undefined; contributions.resume(); }
});
const openVenueCorrection = venueCorrectionForm(pricesApi, correction => {
  venueCorrections = [...venueCorrections.filter(item => item.barId !== correction.barId), correction];
  rebuild();
  const bar = bars.find(item => item.id === correction.barId) || venues.find(item => item.id === correction.barId);
  if (bar) showBar(bar, map.getZoom());
  toast(t('Korrektur gespeichert. Für alle sichtbar.'));
});
const addVenueButton = document.createElement('button');
addVenueButton.id = 'add-venue'; addVenueButton.className = 'text-button'; addVenueButton.textContent = t('Preise ergänzen');
$('data-info').before(addVenueButton);
addVenueButton.onclick = () => {
  if (!communityReady) return toast(t('Gemeinsame Einträge sind gerade nicht verfügbar. Bitte neu laden.'));
  // With a venue open, its prices are what the visitor wants to add.
  const open = selected ? selectedLocation() || venues.find(venue => venue.id === selected) : undefined;
  if (open) return openPrice(open);
  contributions.open(addressSelection ? '' : typed().trim());
};
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19 }).addTo(map);
let mapMoving = false;
let revealFrame: number | undefined;
let pendingReveal: { id: string; zoom?: number } | undefined;
map.on('movestart', () => { mapMoving = true; });
map.on('moveend', () => {
  mapMoving = false;
  if (pendingReveal) scheduleBarReveal();
});
function scheduleBarReveal(zoom?: number) {
  if (!selected) { pendingReveal = undefined; return; }
  pendingReveal = { id: selected, zoom: zoom ?? (pendingReveal?.id === selected ? pendingReveal.zoom : undefined) };
  if (revealFrame !== undefined) return;
  revealFrame = requestAnimationFrame(() => {
    revealFrame = undefined;
    if (mapMoving) return;
    const request = pendingReveal; pendingReveal = undefined;
    const bar = request?.id === selected ? selectedLocation() : undefined;
    if (bar) revealBarInVisibleMap(bar, request?.zoom);
  });
}
const mapLayoutObserver = new ResizeObserver(() => {
  // Keep the map's centre when its box changes (layout settling at load, a tab laid out in the background);
  // without panning, Leaflet keeps the top left corner and the city centre drifts out of view.
  // With a venue open, the reveal below centres that venue instead.
  map.invalidateSize({ pan: !selected });
  scheduleBarReveal();
});
mapLayoutObserver.observe($('map'));
mapLayoutObserver.observe($('detail'));
const layer = L.layerGroup().addTo(map);
const locationLayer = L.layerGroup().addTo(map);
const detailMarkersMinZoom = 17;
map.on('moveend', renderLocations);
map.on('click', event => {
  if (map.getZoom() < detailMarkersMinZoom) { toast(t('Zum Auswählen eines Lokals näher heranzoomen.')); return; }
  const choices = nearbyLocations(mapLocations(), event.containerPoint, b => map.latLngToContainerPoint([b.lat, b.lon]));
  if (!choices.length) { toast(t('Hier wurde kein Lokal gefunden. Tippe auf das Symbol oder näher an den Namen.')); return; }
  if (choices.length === 1) { openPrice(choices[0]); return; }
  const content = document.createElement('div');
  content.className = 'location-choices';
  const title = document.createElement('strong'); title.textContent = t('Für welches Lokal?'); content.append(title);
  for (const bar of choices) {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = [bar.name, bar.address].filter(Boolean).join(' · ');
    button.onclick = () => { map.closePopup(); openPrice(bar); };
    content.append(button);
  }
  L.popup().setLatLng(event.latlng).setContent(content).openOn(map);
});
// Show unpriced dots at the same zoom as the orange location markers.
// Hide detail markers/labels during zoom gestures, including touch pinch zoom.
// Toggle visibility directly so zooming does not rebuild every marker and result.
const venueNamesMinZoom = 19;
const syncZoomVisibility = () => {
  $('map').classList.toggle('show-unpriced-markers', map.getZoom() >= detailMarkersMinZoom);
  $('map').classList.toggle('show-venue-names', map.getZoom() >= venueNamesMinZoom);
};
map.on('zoomstart', () => $('map').classList.remove('show-unpriced-markers', 'show-venue-names'));
map.on('zoomend', syncZoomVisibility);
syncZoomVisibility();
let toastTimer: ReturnType<typeof setTimeout>;
function toast(message: string) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 5000); }
function showView(list: boolean) {
  document.body.classList.toggle('show-list', list);
  $('view-map').setAttribute('aria-pressed', String(!list)); $('view-list').setAttribute('aria-pressed', String(list));
  map.invalidateSize();
}
function rebuild() {
  const catalogueById = new Map(locationCatalogue.map(bar => [bar.id, bar]));
  const correctedIds = new Set(venueCorrections.map(item => item.barId));
  venues = applyVenueCorrections(selectableLocations(communityVenues(datasets, entries, addedVenues), locationCatalogue.filter(bar => correctedIds.has(bar.id)))
    .map(bar => withKnownAddress(bar, catalogueById.get(bar.id))), venueCorrections);
  const pizzaBars = datasets.pizza ? applyEntries(datasets.pizza, entries, venues, 'pizza', venueCorrections).bars : [];
  pizzaOptions = pizzaVarieties(pizzaBars);
  pizzaGlutenFree = hasGlutenFreePizza(pizzaBars);
  // Count priced venues city-wide, including contributions, independently of UI filters.
  pizzaAvailable = pizzaBars.filter(b => [...b.offers, ...(b.pizzaMenu || [])]
    .some(o => o.pizzaType && isCurrentOffer(o) && isComparableOffer(o))).length >= 14;
  if (pizza() && !pizzaAvailable) {
    f.drink = 'coffee'; f.max = Infinity; f.mode = 'glass'; selected = undefined;
  }
  const ramenBars = datasets.ramen ? applyEntries(datasets.ramen, entries, venues, 'ramen', venueCorrections).bars : [];
  ramenAvailable = ramenBars.filter(b => b.offers.some(o => offerCategory(o) === 'ramen' && isCurrentOffer(o) && isComparableOffer(o))).length >= RAMEN_MIN_VENUES;
  if (ramen() && !ramenAvailable) {
    f.drink = 'coffee'; f.max = Infinity; f.mode = 'glass'; selected = undefined;
  }
  const burgerBars = datasets.burger ? applyEntries(datasets.burger, entries, venues, 'burger', venueCorrections).bars : [];
  burgerAvailable = burgerBars.filter(b => b.offers.some(o => offerCategory(o) === 'burger' && isCurrentOffer(o) && isComparableOffer(o))).length >= BURGER_MIN_VENUES;
  if (burger() && !burgerAvailable) {
    f.drink = 'coffee'; f.max = Infinity; f.mode = 'glass'; selected = undefined;
  }
  const gastroBars = { softdrink: [] as Bar[], cocktail: [] as Bar[], wine: [] as Bar[] };
  for (const drink of ['softdrink', 'cocktail', 'wine'] as const) {
    const dataset = datasets[drink];
    gastroBars[drink] = dataset ? applyEntries(dataset, entries, venues, drink, venueCorrections).bars : [];
    gastroAvailable[drink] = gastroBars[drink].filter(b => b.offers.some(o => offerCategory(o) === drink && isCurrentOffer(o) && isComparableOffer(o))).length >= GASTRO_MIN_VENUES;
    if (f.drink === drink && !gastroAvailable[drink]) {
      f.drink = 'coffee'; f.max = Infinity; f.mode = 'glass'; selected = undefined;
    }
  }
  const streetfoodBars = streetfoodDataset ? applyEntries(streetfoodDataset, entries, venues, 'kebab', venueCorrections).bars : [];
  streetfoodAvailable = streetfoodBars.filter(b => b.offers.some(o => offerCategory(o) === 'kebab' && isCurrentOffer(o) && o.priceChf > 0)).length >= STREETFOOD_MIN_VENUES;
  if (streetfood() && !streetfoodAvailable) {
    f.drink = 'coffee'; f.max = Infinity; f.mode = 'glass'; selected = undefined;
  }
  softdrinkOptions = softdrinkVarieties(gastroBars.softdrink);
  cocktailOptions = cocktailVarieties(gastroBars.cocktail);
  const base = datasets[f.drink!];
  bars = streetfood() ? streetfoodBars : softdrink() ? gastroBars.softdrink : cocktail() ? gastroBars.cocktail : wine() ? gastroBars.wine : burger() ? burgerBars : ramen() ? ramenBars : pizza() ? pizzaBars : base ? applyEntries(base, entries, venues, f.drink!, venueCorrections).bars : [];
  if (beer()) beerOptions = beerVarieties(bars);
  render();
}
// On phones the pizza search sits in a row that opens with the filters, unless a search is active.
function syncSearchRow() {
  document.querySelector('.toolbar')!.classList.toggle('search-open', !$('filters').hidden || Boolean($<HTMLInputElement>('search').value || $<HTMLInputElement>('pizza-query').value));
}
function syncControls() {
  if (customMapUI?.isOpen || apartmentUI?.isOpen || pingpongUI?.isOpen) return;
  const heading = t('wobillig {city}', { city: cityName });
  if ($('map-title').textContent !== heading) $('map-title').textContent = heading;
  document.title = coffee() ? coffeePageTitle : t('{heading} vergleichen | wobillig', { heading });
  $<HTMLSelectElement>('type').innerHTML = options(venueTypes);
  $<HTMLSelectElement>('type').value = f.type;
  // Kebab and falafel always include Imbiss stands, so the venue choice would only mislead.
  $('type-label').hidden = streetfood();
  $('beer-controls').hidden = !beer(); $('coffeeType').hidden = !coffee();
  $('beer-selection-controls').hidden = !beer();
  const beerSelect = $<HTMLSelectElement>('beer-selection');
  const beerValue = f.beerQuery?.trim() ? 'all' : f.beerSelection || 'all';
  const availableBeers = [{ value: 'all', label: t('Alle Biere') }, ...beerOptions];
  if (!availableBeers.some(option => option.value === beerValue) && f.beerSelection) {
    availableBeers.push({ value: f.beerSelection, label: beerGroupLabels[f.beerSelection] });
  }
  const beerOptionHtml = availableBeers.map(({ value, label }) => `<option value="${e(value)}">${e(label)}</option>`).join('');
  if (beerSelect.innerHTML !== beerOptionHtml) beerSelect.innerHTML = beerOptionHtml;
  beerSelect.value = beerValue;
  $('pizza-controls').hidden = !pizza();
  $('burger-controls').hidden = !burger();
  $<HTMLSelectElement>('burger-selection').value = f.burgerSelection || 'all';
  $('streetfood-controls').hidden = !streetfood();
  $<HTMLSelectElement>('streetfood-portion').value = f.streetfoodPortion || 'snack';
  $('streetfood-food-label').hidden = !streetfood();
  $<HTMLInputElement>('streetfood-doner').checked = f.streetfoodFood !== 'falafel';
  $<HTMLInputElement>('streetfood-falafel').checked = f.streetfoodFood !== 'doner';
  $('softdrink-controls').hidden = !softdrink();
  $('softdrink-size-label').hidden = !softdrink();
  syncSearchRow();
  $<HTMLSelectElement>('softdrink-size').value = f.softdrinkSize || '300-330';
  const softdrinkSelect = $<HTMLSelectElement>('softdrink-selection');
  const softdrinkValue = f.softdrinkSelection || 'all';
  const availableSoftdrinks: { value: string; label: string }[] = [{ value: 'all', label: t('Alle Softdrinks') }, ...softdrinkOptions.map(option => ({ ...option, label: t(option.label) }))];
  // Retain a shared selection when the destination city lists too few venues for it.
  if (!availableSoftdrinks.some(option => option.value === softdrinkValue)) availableSoftdrinks.push({ value: softdrinkValue, label: t(softdrinkSelectionLabels[softdrinkValue]) });
  const softdrinkOptionHtml = availableSoftdrinks.map(({ value, label }) => `<option value="${e(value)}">${e(label)}</option>`).join('');
  if (softdrinkSelect.innerHTML !== softdrinkOptionHtml) softdrinkSelect.innerHTML = softdrinkOptionHtml;
  softdrinkSelect.value = softdrinkValue;
  $('wine-controls').hidden = !wine();
  $<HTMLSelectElement>('wine-selection').value = f.wineSelection || 'white';
  $('cocktail-controls').hidden = !cocktail();
  const cocktailSelect = $<HTMLSelectElement>('cocktail-selection');
  const cocktailValue = f.cocktailSelection || 'all';
  const availableCocktails: { value: string; label: string }[] = [{ value: 'all', label: t('Alle Cocktails') }, ...cocktailOptions];
  // Retain a shared selection when the destination city lists too few venues for it.
  if (!availableCocktails.some(option => option.value === cocktailValue)) availableCocktails.push({ value: cocktailValue, label: cocktailSelectionLabels[cocktailValue] });
  const cocktailOptionHtml = availableCocktails.map(({ value, label }) => `<option value="${e(value)}">${e(label)}</option>`).join('');
  if (cocktailSelect.innerHTML !== cocktailOptionHtml) cocktailSelect.innerHTML = cocktailOptionHtml;
  cocktailSelect.value = cocktailValue;
  const pizzaSelect = $<HTMLSelectElement>('pizza-selection');
  const pizzaValue = f.pizzaQuery?.trim() ? 'all' : f.pizzaSelection || 'margherita';
  const availablePizzas = [{ value: 'margherita', label: 'Margherita' }, ...pizzaOptions, ...(pizzaGlutenFree ? [{ value: 'glutenfree', label: t('Glutenfrei') }] : []), { value: 'all', label: t('Alle Pizzen') }];
  // Retain a shared selection when the destination city has no price for it.
  if (!availablePizzas.some(option => option.value === pizzaValue)) availablePizzas.push({
    value: pizzaValue,
    label: pizzaValue === 'glutenfree' ? t('Glutenfrei') : pizzaValue.startsWith('group:') ? pizzaGroupLabels[pizzaValue.slice(6) as PizzaGroup] : pizzaValue.slice(5),
  });
  const pizzaOptionHtml = availablePizzas.map(({ value, label }) => `<option value="${e(value)}">${e(label)}</option>`).join('');
  if (pizzaSelect.innerHTML !== pizzaOptionHtml) pizzaSelect.innerHTML = pizzaOptionHtml;
  pizzaSelect.value = pizzaValue;
  $<HTMLInputElement>('pizza-query').value = f.pizzaQuery || '';
  $<HTMLInputElement>('beer-query').value = f.beerQuery || '';
  $<HTMLSelectElement>('volume').querySelector<HTMLOptionElement>('[value=stange]')!.disabled = ['bottle', 'can'].includes(f.beerType!);
  $<HTMLSelectElement>('beer-type').value = f.beerType || 'all';
  $('alcohol-label').hidden = !beer(); $('gluten-free-label').hidden = !beer(); $('normalize-label').hidden = !beer() || ['stange', '300', '300-330'].includes(f.volume);
  $<HTMLSelectElement>('volume').value = f.volume;
  $<HTMLSelectElement>('coffeeType').value = f.coffeeType!;
  $<HTMLInputElement>('normalize').checked = f.mode === 'half';
  categoryNav.update(f.drink!, hiddenCategories());
  const shown = draft !== undefined ? draft : f.query || smartText;
  $<HTMLInputElement>('search').value = shown;
  $('search-clear').hidden = !shown.trim();
  $<HTMLSelectElement>('sort').value = f.sort;
  $<HTMLInputElement>('outdoor').checked = f.outdoor;
  $<HTMLInputElement>('open-now').checked = f.open === 'now';
  $<HTMLInputElement>('alcohol-free').checked = f.alcoholFree;
  $<HTMLInputElement>('gluten-free').checked = Boolean(f.glutenFree);
  const url = new URL(location.href);
  writeFilters(url.searchParams, f, cheapMode);
  if (addressSelection) url.searchParams.set('address', '1'); else url.searchParams.delete('address');
  if (selected) url.searchParams.set('bar', selected); else url.searchParams.delete('bar');
  // The applied smart search travels with shared links and opens the same results.
  if (smartText) url.searchParams.set('s', smartText); else url.searchParams.delete('s');
  dropDefaultCheap(url.searchParams);
  history.replaceState(null, '', url);
  document.querySelectorAll<HTMLAnchorElement>('[data-city]').forEach(link => {
    // City links drop the venue, which can leave cheap=1 as the only parameter.
    const target = new URL(cityLink(link.dataset.city as City, url.search, import.meta.env.BASE_URL, defaultCityLocale(link.dataset.city as City, locale(), cityId)), location.origin);
    dropDefaultCheap(target.searchParams);
    link.href = target.pathname + target.search;
  });
  // The language switch keeps the whole view, including the selected venue.
  document.querySelectorAll<HTMLAnchorElement>('[data-locale]').forEach(link => { link.href = import.meta.env.BASE_URL.replace(/\/$/, '') + localizedPath(city.path, link.dataset.locale as Locale) + url.search; });
}
function hiddenCategories() {
  return new Set<Category>([...(pizzaAvailable ? [] : ['pizza' as const]), ...(ramenAvailable ? [] : ['ramen' as const]), ...(burgerAvailable ? [] : ['burger' as const]),
    ...(['softdrink', 'cocktail', 'wine'] as const).filter(drink => !gastroAvailable[drink]), ...(streetfoodAvailable ? [] : ['kebab' as const])]);
}
function availableCategories() {
  const hidden = hiddenCategories();
  return new Set(categories.filter(category => !hidden.has(category)));
}
function selectedLocation() {
  return bars.find(b => b.id === selected) || locationCatalogue.find(b => b.id === selected);
}
const priceAmount = (price: number) => Number.isInteger(price) ? String(price) : price.toFixed(2);
// The price range runs from the cheapest to the most expensive matching price, in 50 Rappen steps.
// The cheap price sits in the middle: the left half covers the cheap venues, the right half the rest.
let priceLow = 0, priceHigh = 1;
function pricePosition(value: number) {
  const mid = cheapLimit;
  if (priceHigh <= priceLow) return 100;
  if (mid === undefined || mid <= priceLow || mid >= priceHigh) return (value - priceLow) / (priceHigh - priceLow) * 100;
  return value <= mid ? (value - priceLow) / (mid - priceLow) * 50 : 50 + (value - mid) / (priceHigh - mid) * 50;
}
function priceFromPosition(ratio: number) {
  const mid = cheapLimit;
  if (mid === undefined || mid <= priceLow || mid >= priceHigh) return priceLow + ratio * (priceHigh - priceLow);
  return ratio <= .5 ? priceLow + ratio * 2 * (mid - priceLow) : mid + (ratio - .5) * 2 * (priceHigh - mid);
}
function syncPriceRange(prices: number[]) {
  const slider = $('price'), button = $<HTMLButtonElement>('cheap');
  const low = prices.length ? Math.floor(prices[0] * 2) / 2 : 0, high = prices.length ? Math.ceil(prices[prices.length - 1] * 2) / 2 : 1;
  priceLow = low; priceHigh = high;
  const value = Math.min(Math.max(cheapMode && cheapLimit !== undefined ? cheapLimit : Number.isFinite(f.max) ? f.max : high, low), high);
  slider.setAttribute('aria-valuemin', String(low)); slider.setAttribute('aria-valuemax', String(high)); slider.setAttribute('aria-valuenow', String(value));
  slider.setAttribute('aria-disabled', String(!prices.length));
  slider.style.setProperty('--fill', `${pricePosition(value)}%`);
  $('price-min').textContent = prices.length ? priceAmount(low) : ''; $('price-max').textContent = prices.length ? priceAmount(high) : '';
  // Always the same format, so the label keeps its width while the slider moves.
  button.textContent = prices.length ? t('Bis CHF {price}', { price: value.toFixed(2) }) : t('Günstig');
  button.disabled = cheapLimit === undefined && !cheapMode;
  button.setAttribute('aria-pressed', String(cheapMode));
  button.title = cheapMode ? t('Günstig-Filter aufheben') : cheapLimit === undefined ? t('Keine passenden Preise vorhanden') : t('Günstige Lokale für die aktuelle Auswahl anzeigen');
  slider.setAttribute('aria-valuetext', button.textContent);
}
function render() {
  const selection = selectedLocation();
  if (selected && (!selection || !isVenueEligible(selection, f))) selected = undefined;
  syncControls();
  $<HTMLAnchorElement>('rankings-link').href = beer() ? '#bierpreise' : pizza() ? '#pizzapreise' : '#kaffeepreise';
  const searchFilters = addressSelection ? { ...f, query: '' } : f;
  const pool = narrowBars(bars);
  const prices = matchingPrices(pool, searchFilters);
  cheapLimit = cheapPriceLimit(pool, searchFilters);
  syncPriceRange(prices);
  const activeFilters = cheapMode ? { ...searchFilters, max: cheapLimit ?? -Infinity, unknown: false } : searchFilters;
  $<HTMLInputElement>('unknown').checked = activeFilters.unknown;
  current = filterBars(pool, activeFilters, addressSelection ? [addressSelection.lat, addressSelection.lon] : position);
  if (smartResultLimit !== undefined) current = current.slice(0, smartResultLimit);
  if (hasBeerSelection(f) && selected && !current.some(bar => bar.id === selected)) {
    selected = undefined;
    syncControls();
  }
  $('count').textContent = coverageLabel(current, f) + (addressSelection ? ` · ${t('Bezugspunkt: {label}', { label: addressSelection.label })}` : '');
  const average = cityAverage(bars, searchFilters);
  $('city-average').textContent = t('Schnitt {city} {value}', { city: cityName, value: average ? `CHF ${money(average.price)}` : '—' });
  const comparison = wine() ? `${t(wineSelectionLabels[f.wineSelection || 'white'])} · ${stillWine(f.wineSelection === 'natural' ? 'white' : f.wineSelection || 'white') ? t('pro dl') : t('pro Glas')}` : streetfood() ? `${t(streetfoodFoodLabels[f.streetfoodFood || 'all'])} · ${t(streetfoodPortionLabels[f.streetfoodPortion || 'snack'])}` : pizza() ? (f.pizzaQuery?.trim() || $<HTMLSelectElement>('pizza-selection').selectedOptions[0]?.textContent || 'Pizza Margherita') : ramen() ? t('Ramen') : burger() ? t(burgerSelectionLabels[f.burgerSelection || 'all']) : softdrink() ? `${f.softdrinkSelection && f.softdrinkSelection !== 'all' ? t(softdrinkSelectionLabels[f.softdrinkSelection]) : t('Softdrink')} · ${t(softdrinkSizeLabels[f.softdrinkSize || '300-330'])}` : cocktail() ? t(cocktailSelectionLabels[f.cocktailSelection || 'all']) : coffee() ? (f.coffeeType === 'all' ? t('alle Kaffees & Matcha Latte') : t(coffeeLabels[f.coffeeType!])) : t('Bier · {size} · {mode}', {
    size: f.volume === 'all' ? t('alle Grössen') : f.volume === 'stange' ? 'Stange' : f.volume === '300-330' ? '3 / 3.3 dl' : `${Number(f.volume) / 100} dl`,
    mode: f.mode === 'half' ? t('auf 5 dl umgerechnet') : t('Portionspreis'),
  });
  const beerLabel = f.beerQuery?.trim() || (f.beerSelection ? beerGroupLabels[f.beerSelection] : '');
  const productComparison = hasBeerSelection(f) ? `${beerLabel} · ${comparison}` : comparison;
  $('city-average').title = average
    ? t('{comparison}: Durchschnitt des günstigsten passenden Preises pro Lokal ({count} Lokale). «Draussen sitzen» zählt mit, Preislimit und Suche nicht.', { comparison: productComparison, count: average.count })
    : t('{comparison}: Noch keine passenden Preise für den Stadtdurchschnitt vorhanden.', { comparison: productComparison });
  $('results').innerHTML = current.length ? current.map(b => {
    const o = bestOffer(b, f);
    return `<button class="venue ${selected === b.id ? 'selected' : ''}" data-bar="${e(b.id)}"><span><strong>${e(b.name)}</strong><small>${e(b.address || b.postcode || cityName)}</small>${o && hasBeerSelection(f) ? `<small>${e(o.name)}</small>` : ''}${o && (pizza() || cocktail()) ? `<small>${e(o.name)}</small>` : o && streetfood() ? `<small>${e(o.name.toLowerCase().includes(unit(o).toLowerCase()) ? o.name : `${o.name} · ${unit(o)}`)}</small>` : o && (softdrink() || wine()) ? `<small>${e([o.name, unit(o)].filter(Boolean).join(' · '))}</small>` : o && unit(o) ? `<small>${e(unit(o))}</small>` : ''}</span><span class="venue-price">${o ? money(cost(o, f.mode)) : `<small>${missingPriceLabel(b, f)}</small>`}</span></button>`;
  }).join('') : `<p class="empty">${t('Keine passenden Lokale.')} <button type="button" id="reset-filters" class="text-button">${t('Filter zurücksetzen')}</button></p>`;
  // An empty list offers the way back instead of a dead end.
  const reset = document.getElementById('reset-filters');
  if (reset) reset.onclick = () => { f.query = ''; draft = undefined; clearAddressSelection(); resetSmartFilters(); };
  layer.clearLayers();
  const venueMarkers = new Map<string, { marker: L.Marker; zIndex: number }>();
  const selectedBar = selectedLocation();
  const mapped = selectedBar && !current.includes(selectedBar) ? [...current, selectedBar] : current;
  for (const b of mapped) {
    const o = bestOffer(b, f);
    const label = `${b.name}: ${o ? `CHF ${money(cost(o, f.mode))}${unit(o) ? ` / ${unit(o)}` : ''}` : t('kein passender Preis')}`;
    const zIndex = b.id === selected ? 2000 : o ? 1000 : 0;
    const marker = L.marker([b.lat, b.lon], {
      icon: L.divIcon({
        className: `marker-wrap${o ? '' : ' unpriced-marker'}${b.id === selected ? ' selected-marker' : ''}`,
        html: o
          ? `<span class="price-marker ${b.id === selected ? 'active' : ''}">${money(cost(o, f.mode))}</span>`
          : `<span class="price-marker unknown ${b.id === selected ? 'active' : ''}">·</span><span class="venue-marker-name">${e(b.name)}</span>`,
        iconSize: o ? [54, 26] : [44, 44],
        iconAnchor: o ? [27, 13] : [22, 22],
      }),
      title: label, alt: label, zIndexOffset: zIndex,
    }).addTo(layer).on('click', () => showBar(b));
    venueMarkers.set(b.id, { marker, zIndex });
  }
  let hoveredVenue: string | undefined, focusedVenue: string | undefined;
  let highlightedMarker: { marker: L.Marker; zIndex: number } | undefined;
  const highlightVenue = () => {
    const next = venueMarkers.get(hoveredVenue || focusedVenue || '');
    if (next === highlightedMarker) return;
    if (highlightedMarker) {
      highlightedMarker.marker.getElement()?.classList.remove('highlighted');
      highlightedMarker.marker.setZIndexOffset(highlightedMarker.zIndex);
    }
    highlightedMarker = next;
    if (next) {
      next.marker.getElement()?.classList.add('highlighted');
      next.marker.setZIndexOffset(10000);
    }
  };
  $('results').querySelectorAll<HTMLButtonElement>('[data-bar]').forEach(button => {
    button.onclick = () => showBar(bars.find(b => b.id === button.dataset.bar)!);
    button.onpointerenter = event => {
      if (event.pointerType === 'touch') return;
      hoveredVenue = button.dataset.bar; highlightVenue();
    };
    button.onpointerleave = () => { hoveredVenue = undefined; highlightVenue(); };
    button.onfocus = () => { focusedVenue = button.dataset.bar; highlightVenue(); };
    button.onblur = () => { focusedVenue = undefined; highlightVenue(); };
  });
  if (selectedBar) detail(selectedBar); else { $('detail').hidden = true; clearGoogleRating(); }
  renderLocations();
  renderSearchSuggestions();
  renderSmartChips();
}
function loadDistricts(): Promise<void> {
  if (!districtCities.includes(cityId)) return Promise.resolve();
  return districtsPromise ??= fetch(`${dataPath}districts.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); })
    .then((data: Districts) => { districts = data; districtOf = createDistrictLookup(data); })
    .catch(() => { districtsPromise = undefined; });
}
// District and opening time narrow the venues before prices are compared, as if the city were smaller.
// Venues without readable opening hours drop out of "open", so no venue is shown open on a guess.
function narrowBars(list: Bar[]): Bar[] {
  if (!f.district && !f.open) return list;
  const time = f.open ? openTime(f.open, zurichTime()) : undefined;
  return list.filter(b => (!f.district || districtOf?.(b) === f.district) && (!time || isOpenAt(b.openingHours, time) === true));
}
// The parsed sentence while it is still the text in the field.
function livePreview(): SmartQuery | undefined {
  return smartPreview && smartPreview.text === typed() ? smartPreview.query : undefined;
}
function productLabel(plan: SmartPlan, query: SmartQuery): string {
  const p = { ...f, ...plan.filters };
  if (!plan.filters.drink && !query.drink) return '';
  if (p.drink === 'coffee') return p.coffeeType && p.coffeeType !== 'all' ? t(coffeeLabels[p.coffeeType]) : t('Kaffee');
  if (p.drink === 'beer') {
    const size = p.volume === 'stange' ? 'Stange' : ['330', '400', '500'].includes(p.volume) ? `${Number(p.volume) / 100} dl` : '';
    const serving = p.beerType && p.beerType !== 'all' && p.beerType !== 'unknown' ? t(beerTypeLabels[p.beerType]) : '';
    return [p.beerSelection ? beerGroupLabels[p.beerSelection] : t('Bier'), size, size === 'Stange' ? '' : serving, p.alcoholFree ? t('Alkoholfrei') : '', p.glutenFree ? t('Glutenfrei') : ''].filter(Boolean).join(' · ');
  }
  if (p.drink === 'pizza') return p.pizzaSelection === 'glutenfree' ? `Pizza · ${t('Glutenfrei')}` : p.pizzaSelection?.startsWith('group:') ? `Pizza ${pizzaGroupLabels[p.pizzaSelection.slice(6) as PizzaGroup]}` : 'Pizza Margherita';
  if (p.drink === 'burger') return p.burgerSelection === 'vegetarian' ? t('Vegi Burger') : p.burgerSelection && p.burgerSelection !== 'all' ? `${t('Burger')} · ${t(burgerSelectionLabels[p.burgerSelection])}` : t('Burger');
  if (p.drink === 'softdrink') return p.softdrinkSelection && p.softdrinkSelection !== 'all' ? t(softdrinkSelectionLabels[p.softdrinkSelection]) : t('Softdrink');
  if (p.drink === 'wine') return t(wineSelectionLabels[p.wineSelection || 'white']);
  if (p.drink === 'cocktail') return p.cocktailSelection && p.cocktailSelection !== 'all' ? t(cocktailSelectionLabels[p.cocktailSelection]) : t('Cocktail');
  if (p.drink === 'kebab') return [t(streetfoodFoodLabels[p.streetfoodFood || 'all']), p.streetfoodPortion === 'plate' ? t('Teller') : ''].filter(Boolean).join(' · ');
  return t('Ramen');
}
// What a sentence will do, as short labels for the suggestion row.
function smartSummary(query: SmartQuery): string {
  const plan = planSmartQuery(query, availableCategories(), f.drink!);
  const p = plan.filters;
  return [
    plan.unavailable ? t('{category} nicht in {city}', { category: smartCategoryLabel(plan.unavailable), city: cityName }) : '',
    productLabel(plan, query),
    query.max !== undefined ? t('Bis CHF {price}', { price: money(query.max) }) : query.priceOrder === 'desc' ? t('Teuerste zuerst') : query.priceOrder === 'asc' ? t('Günstigste zuerst') : query.cheap ? t('Günstig') : '',
    p.district ? districtLabel(p.district, districts) : '',
    p.open ? (p.open === 'now' ? t('Jetzt offen') : t('Offen um {time}', { time: p.open })) : '',
    p.outdoor ? t('Draussen sitzen') : '',
    p.type ? (venueTypes as Record<string, string>)[p.type] : '',
    plan.near ? t('In der Nähe') : '',
    query.rest.length ? `«${query.rest.join(' ')}»` : '',
  ].filter(Boolean).join(' · ');
}
function smartCategoryLabel(category: Category) {
  return ({ coffee: t('Kaffee'), beer: t('Bier'), ramen: t('Ramen'), burger: t('Burger'), softdrink: t('Softdrinks'), cocktail: t('Cocktails'), wine: t('Wein'), pizza: 'Pizza', kebab: t('Kebab & Falafel') } as Record<Category, string>)[category];
}
async function applySmartSearch(text: string, source: SmartSource = 'eingabe') {
  const query = parseSmartQuery(text, cityId);
  if (query.district) await loadDistricts();
  const plan = planSmartQuery(query, availableCategories(), f.drink!);
  cancelAddressRequest(); clearAddressSelection(); closeSearchSuggestions();
  smartPreview = undefined; selected = undefined;
  smartResultLimit = plan.resultLimit;
  Object.assign(f, plan.filters);
  cheapMode = plan.cheap;
  f.query = ''; draft = undefined; smartText = text.trim();
  rebuild();
  // Unknown words may still name a venue, a beer or a pizza; otherwise they are left aside, never searched for nothing.
  const rest = query.rest.join(' ');
  let leftover: SmartLeftover | undefined;
  if (rest) {
    if (bars.some(b => isVenueEligible(b, f) && matchesSearch(b, rest))) { f.query = rest; leftover = 'lokal'; }
    else if (beer() && bars.some(b => b.offers.some(o => offerCategory(o) === 'beer' && matchesBeerName(o.name, rest)))) { Object.assign(f, { beerQuery: rest, beerSelection: undefined, volume: 'all' }); leftover = 'bier'; }
    else if (pizza() && bars.some(b => [...b.offers, ...(b.pizzaMenu || [])].some(o => matchesPizza(o, { ...f, pizzaQuery: rest }, b)))) { Object.assign(f, { pizzaQuery: rest, pizzaSelection: 'all' }); leftover = 'pizza'; }
    else leftover = 'unbekannt';
  }
  // Only the recognised filters: the sentence and the leftover words stay in the browser.
  const districtName = query.district ? districts?.features.find(d => d.properties.number === query.district)?.properties.name : undefined;
  trackSmartSearch(cityId, smartAnalyticsLabel(query, plan, { category: f.drink!, source, leftover, districtName }));
  if (plan.unavailable) toast(t('{category} gibt es in {city} noch nicht.', { category: smartCategoryLabel(plan.unavailable), city: cityName }));
  $('search').blur();
  showView(document.body.classList.contains('show-list'));
  if (plan.near && !position) locate(false, 16); else render();
  if (f.district) zoomToDistrictResults();
  else if (f.query) zoomToSearchResults();
  else if (smartResultLimit !== undefined) {
    // «günstigste Pizza»: show the few venues found, wherever they are in the city.
    const found = current.filter(b => bestOffer(b, f));
    if (found.length === 1) map.setView([found[0].lat, found[0].lon], 16);
    else if (found.length) map.fitBounds(L.latLngBounds(found.map(b => [b.lat, b.lon] as [number, number])), { padding: [45, 60], maxZoom: 16 });
  }
}
function resetSmartFilters() {
  Object.assign(f, { district: undefined, open: undefined, outdoor: false, type: '', alcoholFree: false, glutenFree: false, pizzaQuery: '', beerQuery: '', max: Infinity });
  if (f.sort === 'distance' || f.sort === 'price_desc') f.sort = 'price';
  smartResultLimit = undefined; smartText = ''; cheapMode = true;
  rebuild();
}
// Filters without their own control in the toolbar, each removable with one tap.
function renderSmartChips() {
  const chips: { label: string; clear: () => void }[] = [];
  // «günstigste Pizza» shows only the cheapest venue: say so, and let it be undone.
  if (smartResultLimit !== undefined) chips.push({ label: smartResultLimit === 1 ? (f.sort === 'price_desc' ? t('Nur das teuerste') : t('Nur das günstigste'))
    : t('Top {count}', { count: smartResultLimit }), clear: () => { smartResultLimit = undefined; } });
  if (f.district) chips.push({ label: districtLabel(f.district, districts), clear: () => { f.district = undefined; } });
  if (f.open) chips.push({ label: f.open === 'now' ? t('Jetzt offen') : t('Offen um {time}', { time: f.open }), clear: () => { f.open = undefined; } });
  if (f.outdoor) chips.push({ label: t('Draussen sitzen'), clear: () => { f.outdoor = false; } });
  if (f.type && !streetfood()) chips.push({ label: (venueTypes as Record<string, string>)[f.type] || f.type, clear: () => { f.type = ''; } });
  if (beer() && f.alcoholFree) chips.push({ label: t('Alkoholfrei'), clear: () => { f.alcoholFree = false; } });
  if (beer() && f.glutenFree) chips.push({ label: t('Glutenfrei'), clear: () => { f.glutenFree = false; } });
  if (f.sort === 'distance') chips.push({ label: t('In der Nähe'), clear: () => { f.sort = 'price'; } });
  const box = $('smart-chips');
  const html = chips.map((chip, index) => `<button type="button" class="smart-chip" data-chip="${index}" title="${e(t('{filter} entfernen', { filter: chip.label }))}" aria-label="${e(t('{filter} entfernen', { filter: chip.label }))}">${e(chip.label)}<span aria-hidden="true">×</span></button>`).join('');
  box.hidden = !html;
  if (box.innerHTML === html) return;
  box.innerHTML = html;
  box.querySelectorAll<HTMLButtonElement>('[data-chip]').forEach(button => button.onclick = () => {
    const index = Number(button.dataset.chip), chip = chips[index];
    cancelAddressRequest(); closeSearchSuggestions();
    chip.clear(); selected = undefined;
    render();
    // Keep focus near the removed chip without reopening the search or mobile keyboard.
    const remaining = box.querySelectorAll<HTMLButtonElement>('[data-chip]');
    (remaining[Math.min(index, remaining.length - 1)] || $('filters-toggle')).focus({ preventScroll: true });
  });
}
let placeholderTimer: ReturnType<typeof setTimeout> | undefined, placeholderInterval: ReturnType<typeof setInterval> | undefined;
function rotatePlaceholder() {
  const input = $<HTMLInputElement>('search');
  if (exampleIndex >= exampleList.length) { clearInterval(placeholderInterval); return; }
  if (document.hidden || input.value || document.activeElement === input) return;
  input.classList.add('placeholder-out');
  clearTimeout(placeholderTimer);
  placeholderTimer = setTimeout(() => {
    if (!document.hidden && !input.value && document.activeElement !== input) input.placeholder = exampleList[exampleIndex++];
    input.classList.remove('placeholder-out');
    if (exampleIndex >= exampleList.length) clearInterval(placeholderInterval);
  }, 220);
}
let addressMarker: L.CircleMarker | undefined;
function clearAddressSelection() {
  if (addressSelection && f.sort === 'distance' && !position) f.sort = 'price';
  addressSelection = undefined; addressMarker?.remove(); addressMarker = undefined;
}
function cancelAddressRequest() {
  clearTimeout(addressTimer); addressController?.abort(); addressRequest++;
  addressPromise = undefined; addressResults = []; addressStatus = 'idle';
}
function scheduleAddressSearch() {
  if (typed().trim().length < 2) return;
  addressStatus = 'loading'; renderSearchSuggestions();
  clearTimeout(addressTimer);
  addressTimer = setTimeout(() => void loadAddressResults(), 350);
}
async function loadAddressResults(): Promise<void> {
  clearTimeout(addressTimer);
  if (addressPromise) return addressPromise;
  if (typed().trim().length < 2) return;
  const request = ++addressRequest, query = typed();
  addressController = new AbortController();
  const controller = addressController;
  const timeout = setTimeout(() => controller.abort(), 8000);
  addressStatus = 'loading'; renderSearchSuggestions();
  addressPromise = (async () => {
    try {
      const results = await searchAddresses(query, city.center, controller.signal, city.name);
      if (request !== addressRequest || query !== typed()) return;
      addressResults = results; addressStatus = 'ready';
    } catch {
      if (request !== addressRequest) return;
      addressResults = []; addressStatus = 'error';
    } finally {
      clearTimeout(timeout);
      if (request === addressRequest) { addressPromise = undefined; renderSearchSuggestions(); }
    }
  })();
  return addressPromise;
}
// Venues of the chosen category first; every other known venue stays findable by name,
// so «Café Zähringer» is found while beer is selected.
function searchCandidates() {
  const eligible = bars.filter(b => isVenueEligible(b, f));
  const ids = new Set(eligible.map(b => b.id));
  return [...eligible, ...selectableLocations(venues, locationCatalogue).filter(b => !ids.has(b.id))];
}
function closeSearchSuggestions() {
  searchOpen = false; activeSuggestion = -1; suggestions = [];
  $('search-dropdown').hidden = true;
  $('search').setAttribute('aria-expanded', 'false');
  $('search').removeAttribute('aria-activedescendant');
}
function renderSearchSuggestions() {
  if (!searchOpen) { closeSearchSuggestions(); return; }
  const text = typed();
  const showHistory = !text.trim();
  const active = suggestions[activeSuggestion];
  const venues = searchSuggestions(searchCandidates(), text);
  const history = showHistory ? searchHistory.results(searchCandidates()) : [];
  const preview = livePreview();
  // A sentence comes first, unless the text is the start of a venue name such as «Pizza Bella».
  const smart: SmartSuggestion[] = preview ? [{ smart: text }] : [];
  const found = /\d/.test(text) && !preview ? [...addressResults, ...venues] : [...venues, ...addressResults];
  // A venue whose name starts with the text («Mars Bar», «Café Zähringer») comes before the sentence,
  // so Enter opens the venue; otherwise smart search is the primary suggestion. With an empty
  // field the examples come before the search history.
  const term = normalizeSearch(text);
  // A single word like «Pizza» stays a category search even though «Pizzeria Napoli» starts with it.
  const venueFirst = term.length >= 3 && venues.some(v => normalizeSearch(v.name) === term || (term.includes(' ') && normalizeSearch(v.name).startsWith(term)));
  suggestions = showHistory ? [...dropdownExamples.map(example => ({ smart: example, example: true })), ...history]
    : venueFirst ? [...venues, ...smart, ...addressResults] : [...smart, ...found];
  $('search-history-heading').hidden = !history.length;
  if (showHistory && !suggestions.length) { closeSearchSuggestions(); return; }
  activeSuggestion = active && 'smart' in active
    ? suggestions.findIndex(result => 'smart' in result && result.smart === active.smart)
    : active ? suggestions.indexOf(active) : -1;
  $('search-dropdown').hidden = false;
  $('search').setAttribute('aria-expanded', 'true');
  $('search-empty').hidden = showHistory || preview !== undefined || (suggestions.length > 0 && addressStatus !== 'loading' && addressStatus !== 'error');
  $('search-empty').textContent = addressStatus === 'loading' ? t('Adressen werden gesucht …')
    : addressStatus === 'error' ? t('Adresssuche gerade nicht verfügbar. Mit Enter erneut versuchen.')
    : text.trim().length < 2 ? t('Mindestens zwei Zeichen eingeben.') : t('Keine Lokale oder Adressen gefunden. Versuche Strasse, Hausnummer, PLZ oder Ort.');
  const visible = new Set(current.map(b => b.id));
  const rows = suggestions.map((b, index) => {
    if ('smart' in b) return `<button type="button" role="option" tabindex="-1" id="search-option-${index}" data-suggestion="${index}" aria-selected="${index === activeSuggestion}" class="smart-option${b.example ? ' smart-example' : ''}"><strong>${b.example ? e(b.smart) : e(smartSummary(preview!))}</strong><small><span class="smart-badge">${t('Smart-Suche')}</span>${b.example ? t('Beispiel ausprobieren') : e(b.smart)}</small></button>`;
    if ('kind' in b) return `<button type="button" role="option" tabindex="-1" id="search-option-${index}" data-suggestion="${index}" aria-selected="${index === activeSuggestion}"><strong>${e(b.label)}</strong><small>${t('Adresse / Ort · Auf Karte anzeigen')}</small></button>`;
    const offer = bestOffer(b, f);
    return `<button type="button" role="option" tabindex="-1" id="search-option-${index}" data-suggestion="${index}" aria-selected="${index === activeSuggestion}"><strong>${e(b.name)}</strong><small>${e([b.address, b.postcode].filter(Boolean).join(' · ') || cityName)}</small><small>${offer ? `CHF ${money(cost(offer, f.mode))} · ${e(unit(offer))}` : missingPriceLabel(b, f)}${visible.has(b.id) ? '' : ` · ${t('ausserhalb der aktuellen Filter')}`}</small></button>`;
  });
  const exampleCount = showHistory ? dropdownExamples.length : 0;
  $('search-examples').innerHTML = rows.slice(0, exampleCount).join('');
  $('search-examples').hidden = !exampleCount;
  $('search-suggestions').innerHTML = rows.slice(exampleCount).join('');
  if (activeSuggestion >= 0) $('search').setAttribute('aria-activedescendant', `search-option-${activeSuggestion}`);
  else $('search').removeAttribute('aria-activedescendant');
  $('search-dropdown').querySelectorAll<HTMLButtonElement>('[data-suggestion]').forEach(button => {
    button.onpointerdown = event => event.preventDefault();
    button.onclick = () => selectSearchSuggestion(Number(button.dataset.suggestion));
  });
}
// A district's boundary reaches into forests, tracks and the lake, so frame the venues found there instead.
function zoomToDistrictResults() {
  const priced = current.filter(b => bestOffer(b, f));
  const points = (priced.length ? priced : current).map(b => [b.lat, b.lon] as [number, number]);
  const area = districts?.features.find(d => d.properties.number === f.district)?.bbox;
  if (points.length === 1) map.setView(points[0], 16);
  else if (points.length) map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 16 });
  else if (area) map.setView([(area[1] + area[3]) / 2, (area[0] + area[2]) / 2], 15);
}
function zoomToSearchResults() {
  if (!f.query.trim()) return;
  if (addressSelection) return;
  const matches = current.length ? current : searchSuggestions(searchCandidates(), f.query, Infinity);
  if (matches.length === 1) map.setView([matches[0].lat, matches[0].lon], 17);
  else if (matches.length) map.fitBounds(L.latLngBounds(matches.map(b => [b.lat, b.lon] as [number, number])), { padding: [45, 60], maxZoom: 17 });
}
function selectSearchSuggestion(index: number, remember = true) {
  const bar = suggestions[index];
  if (!bar) return;
  if ('smart' in bar) { void applySmartSearch(bar.smart, bar.example ? 'beispiel' : 'eingabe'); return; }
  draft = undefined;
  if (remember) searchHistory.remember(bar);
  cancelAddressRequest();
  closeSearchSuggestions();
  if ('kind' in bar) {
    addressSelection = bar;
    f.query = bar.label; f.sort = 'distance'; selected = undefined;
    addressMarker?.remove();
    addressMarker = L.circleMarker([bar.lat, bar.lon], { radius: 9, color: '#fff', fillColor: '#1766c2', fillOpacity: 1, weight: 3 })
      .bindTooltip(() => { const label = document.createElement('span'); label.textContent = bar.label; return label; }, { permanent: true }).addTo(map);
    $('search').blur(); showView(false); render();
    map.setView([bar.lat, bar.lon], bar.origin === 'address' ? 17 : 14);
    return;
  }
  clearAddressSelection();
  f.query = bar.name; smartText = '';
  $('search').blur();
  if (matchMedia('(max-width: 760px)').matches) {
    $('filters').hidden = true; $('filters-toggle').setAttribute('aria-expanded', 'false'); syncSearchRow();
  }
  showBar(bar, 17);
}
function mapLocations(): Bar[] {
  if (hasBeerSelection(f)) return current;
  // The pizza dataset includes confirmed pizzerias without prices and community
  // pizza entries. Do not add the general restaurant catalogue back to this map.
  const candidates = pizza() || ramen() || scanned() ? bars : selectableLocations(venues, locationCatalogue);
  return candidates.filter(b => matchesVenueType(b, f));
}
function renderLocations() {
  locationLayer.clearLayers();
  if (map.getZoom() < detailMarkersMinZoom) return;
  const displayed = new Set([...current.map(b => b.id), ...(selected ? [selected] : [])]);
  for (const bar of mapLocations()) {
    if (displayed.has(bar.id) || !map.getBounds().pad(.1).contains([bar.lat, bar.lon])) continue;
    const label = `${bar.name}: ${t('Preis eintragen')}`;
    L.marker([bar.lat, bar.lon], {
      icon: L.divIcon({ className: 'location-marker', html: '<span aria-hidden="true">+</span>', iconSize: [30, 30], iconAnchor: [15, 15] }),
      title: label, alt: label, zIndexOffset: -1000, bubblingMouseEvents: false,
    }).addTo(locationLayer).bindTooltip(e(bar.name), { direction: 'top' }).on('click', () => openPrice(bar));
  }
}
function permitLabel(p: OutdoorPermit) {
  const day = (monthDay: string) => new Date(`2000-${monthDay}T12:00:00Z`).toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
  const season = p.season === 'year' ? t('Boulevard bewilligt, ganzjährig')
    : p.season === 'seasonal' && p.from && p.until ? t('Boulevard bewilligt, {from}–{until}', { from: day(p.from), until: day(p.until) })
    : t('Boulevard bewilligt');
  return p.areaM2 ? `${season} · ${p.areaM2.toLocaleString(dateLocale())} m²` : season;
}
function offerDescription(o: Offer, matches: Offer[]) {
  return [portion(o), offerCategory(o) === 'beer' ? t(beerTypeLabels[effectiveBeerType(o)]) : '',
    offerCategory(o) === 'beer' && o.alcoholFree ? t('alkoholfrei') : '',
    !matches.includes(o) ? t('ausserhalb Filter') : ''].filter(Boolean).join(' · ');
}
function detail(b: Bar) {
  const ratedVenue = [datasets.pizza, datasets.ramen].some(dataset => dataset?.bars.some(venue => venue.id === b.id));
  const matches = matchingOffers(b, f);
  const other = b.offers.filter(o => isCurrentOffer(o) && isComparableOffer(o) && !matches.includes(o));
  const offers = [...matches, ...other];
  const additionalPizzas = pizza() ? pizzaMenuContent((b.pizzaMenu ?? datasets.pizza?.bars.find(venue => venue.id === b.id)?.pizzaMenu ?? []).filter(o => !matches.includes(o))) : '';
  $('detail').innerHTML = `<div class="detail-top"><strong>${e(b.name)}</strong><button id="close-detail">${t('Schliessen')}</button></div><p class="muted detail-address">${e(b.address ? [b.address, b.postcode, cityName].filter(Boolean).join(' ') : [b.postcode, cityName, t('Standort: {coordinates}', { coordinates: `${b.lat.toFixed(5)}, ${b.lon.toFixed(5)}` })].filter(Boolean).join(' · '))}<span class="detail-maps"><a href="${e(googleMapsLink(b, city.name))}" target="_blank" rel="noopener noreferrer" aria-label="${t('In Google Maps öffnen')}" translate="no">Google Maps</a></span></p>${b.outdoorPermit ? `<p class="muted">${e(permitLabel(b.outdoorPermit))}</p>` : ''}<div class="detail-actions"><button id="add-here" class="primary">${t('Preis hinzufügen')}</button><button id="correct-venue">${t('Lokal korrigieren')}</button><button id="share-bar" aria-label="${e(t('{name} teilen', { name: b.name }))}">${t('Teilen')}</button></div>${offers.length ? offers.map((o, i) => `<div class="offer ${matches.includes(o) ? '' : 'other-offer'}"><div class="offer-top"><strong>${e(o.name)}</strong><strong class="nowrap">CHF ${money(o.priceChf)}</strong></div>${offerDescription(o, matches) ? `<div class="muted">${e(offerDescription(o, matches))}</div>` : ''}${o.pizzaType && o.ingredients ? `<p class="muted">${e(o.ingredients)}</p>` : ''}${offerCategory(o) === 'beer' && o.beerTypeEstimate && (!o.beerType || o.beerType === 'unknown') ? `<details class="estimate muted"><summary>${t('geschätzt')}</summary><p>${e(o.beerTypeEstimate.reason)}</p></details>` : ''}<div class="offer-meta"><span>${o.photoSource ? `${t('Google-Maps-Foto')} · ${e(o.photoSource.date)} · ` : ''}${o.menuScan ? `${o.menuScan.document === 'receipt' ? t('Quittung') : t('Menükarte')} · ` : o.confidence === 'community' ? `${t('Eingetragen')} · ` : o.confidence === 'reviewed' ? `${t('Manuell geprüft')} · ` : ''}${e(new Date(o.verifiedMenuDate?.date || o.observedAt).toLocaleDateString(dateLocale()))}</span>${safeUrl(o.sourceUrl) ? `<a href="${safeUrl(o.sourceUrl)}" target="_blank" rel="noopener noreferrer">${t('Quelle')}</a>` : ''}${o.pizzaType !== 'other' ? `<button data-edit="${i}">${t('Ändern')}</button>` : ''}</div></div>`).join('') : additionalPizzas ? '' : `<p>${t('Noch kein Preis eingetragen.')}</p>`}${additionalPizzas}${safeUrl(b.website) ? `<p><a href="${safeUrl(b.website)}" target="_blank" rel="noopener noreferrer">Website</a></p>` : ''}`;
  $('detail').hidden = false;
  if (ratedVenue) showGoogleRating($('detail').querySelector<HTMLElement>('.detail-maps')!, cityId, b.id);
  else clearGoogleRating();
  showValueRating($('detail').querySelector<HTMLElement>('.detail-actions')!, cityId, b.id);
  $('close-detail').onclick = () => {
    closeSearchSuggestions();
    selected = undefined; f.query = ''; draft = undefined;
    render();
  };
  $('add-here').onclick = () => openPrice(b);
  $('correct-venue').onclick = () => {
    if (!communityReady) return toast(t('Gemeinsame Einträge sind gerade nicht verfügbar. Bitte neu laden.'));
    openVenueCorrection(b, venueCorrections.find(item => item.barId === b.id)?.revision || 0);
  };
  $('share-bar').onclick = async () => {
    const button = $<HTMLButtonElement>('share-bar');
    const url = barLink(location.href, b.id, f.drink!, f.volume, f.beerType);
    button.disabled = true;
    try {
      const result = await shareLink({ title: `${b.name} · wobillig`, url });
      trackEvent(cityId, 'venue_shared', { category: f.drink!, result });
      if (result === 'copied') toast(t('Link kopiert.'));
      if (result === 'manual') {
        $<HTMLInputElement>('share-url').value = url;
        $<HTMLDialogElement>('share-dialog').showModal();
        $<HTMLInputElement>('share-url').focus();
        $<HTMLInputElement>('share-url').select();
      }
    } finally { button.disabled = false; }
  };
  $('detail').querySelectorAll<HTMLButtonElement>('[data-edit]').forEach(button => button.onclick = () => openPrice(b, offers[Number(button.dataset.edit)]));
}
function revealBarInVisibleMap(b: Bar, zoom = map.getZoom()) {
  const mapRect = $('map').getBoundingClientRect();
  if (!mapRect.width || !mapRect.height) return;
  const detailRect = $('detail').getBoundingClientRect();
  let visibleWidth = mapRect.width, visibleHeight = mapRect.height;
  if (!$('detail').hidden) {
    if (matchMedia('(max-width: 760px)').matches) visibleHeight = Math.max(0, detailRect.top - mapRect.top);
    else visibleWidth = Math.max(0, detailRect.left - mapRect.left);
  }
  if (!visibleWidth || !visibleHeight) return;
  // Center the venue in the area left visible by the detail panel.
  const point = map.latLngToContainerPoint([b.lat, b.lon]);
  const target = L.point(visibleWidth / 2, visibleHeight / 2);
  const delta = point.subtract(target);
  if (zoom <= map.getZoom() && Math.abs(delta.x) < 1 && Math.abs(delta.y) < 1) return;
  const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (zoom > map.getZoom()) {
    const offset = L.point((mapRect.width - visibleWidth) / 2, (mapRect.height - visibleHeight) / 2);
    const center = map.unproject(map.project([b.lat, b.lon], zoom).add(offset), zoom);
    map.flyTo(center, zoom, { animate, duration: .5 });
  } else {
    map.panBy(delta, { animate, duration: .45 });
  }
}
function showBar(b: Bar, zoom?: number) {
  closeSearchSuggestions(); selected = b.id;
  showView(false); render();
  scheduleBarReveal(zoom);
  $('detail').focus({ preventScroll: true });
}
function chooseDrink(drink: Drink) {
  if (drink !== f.drink) trackEvent(cityId, 'category_changed', { category: drink });
  // Every category opens at its cheap price, without remembering an earlier slider position.
  cheapMode = true; f.max = Infinity;
  f.drink = drink; f.mode = 'glass'; smartResultLimit = undefined; smartText = ''; selected = undefined;
  // Remember the category per city, so a beer drinker does not start at coffee every time.
  try { localStorage.setItem(`wobillig-category:${cityId}`, drink); } catch { /* storage blocked */ }
  rebuild(); }
$('view-map').onclick = () => showView(false); $('view-list').onclick = () => showView(true);
function commitSearch() {
  if (draft === undefined) return;
  clearAddressSelection();
  smartResultLimit = undefined; smartText = '';
  f.query = draft; draft = undefined; selected = undefined;
  render();
}
$('search').oninput = event => {
  cancelAddressRequest();
  draft = $<HTMLInputElement>('search').value;
  const query = parseSmartQuery(draft, cityId);
  smartPreview = isSmartQuery(query) ? { text: draft, query } : undefined;
  activeSuggestion = -1; searchOpen = true;
  $('search-clear').hidden = !draft.trim();
  // Emptying the field is a reset rather than a search, so the full list returns at once.
  if (!draft.trim() && (f.query || addressSelection)) commitSearch();
  else { renderSearchSuggestions(); renderSmartChips(); }
  if (!(event as InputEvent).isComposing && typed().trim().length >= 2 && !skipsAddressSearch()) {
    scheduleAddressSearch();
  }
};
// A sentence for the smart search is no address; a quarter name alone may still be a street.
function skipsAddressSearch() {
  const preview = livePreview();
  return preview !== undefined && Object.keys(preview).some(key => key !== 'rest' && key !== 'district');
}
$('search').onfocus = () => {
  void loadDistricts();
  dropdownExamples = smartExamples(cityId, locale(), availableCategories());
  searchOpen = true; renderSearchSuggestions();
  if (!addressSelection && addressStatus === 'idle' && !skipsAddressSearch()) scheduleAddressSearch();
};
$('search-history-clear').onpointerdown = event => event.preventDefault();
$('search-history-clear').onclick = () => {
  searchHistory.clear();
  $('search').focus({ preventScroll: true });
  renderSearchSuggestions();
};
$('search-clear').onpointerdown = event => event.preventDefault();
$('search-clear').onclick = () => {
  // While typing, the X empties the field and keeps the search open; after a venue or address was
  // chosen it only resets the search, without reopening the suggestions and the keyboard.
  const typing = document.activeElement === $('search') || searchOpen;
  // The X also undoes an applied smart search: its filters go back to the start of the category.
  if (smartText && draft === undefined) resetSmartFilters();
  cancelAddressRequest(); clearAddressSelection();
  closeSearchSuggestions();
  f.query = ''; draft = undefined; selected = undefined;
  searchOpen = typing;
  render();
  if (typing) $('search').focus({ preventScroll: true });
  else $('search').blur();
};
$('search-close').onpointerdown = event => event.preventDefault();
$('search-close').onclick = () => {
  cancelAddressRequest();
  closeSearchSuggestions();
  $('search').blur();
};
$('search').onblur = event => {
  if (event.relatedTarget instanceof Node && $('search-dropdown').contains(event.relatedTarget)) return;
  cancelAddressRequest(); closeSearchSuggestions();
  // A field with only spaces looks empty but would hide the examples; it is emptied for real.
  const input = $<HTMLInputElement>('search');
  if (input.value && !input.value.trim()) { input.value = ''; draft = undefined; }
};
$('search-dropdown').addEventListener('focusout', event => {
  if (event.relatedTarget instanceof Node && document.querySelector('.search-box')!.contains(event.relatedTarget)) return;
  cancelAddressRequest(); closeSearchSuggestions();
});
$('search').onkeydown = async event => {
  if (event.isComposing) return;
  if (event.key === 'Escape') { cancelAddressRequest(); closeSearchSuggestions(); }
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault(); searchOpen = true;
    renderSearchSuggestions();
    if (!suggestions.length) return;
    activeSuggestion = (activeSuggestion + (event.key === 'ArrowDown' ? 1 : activeSuggestion < 0 ? 0 : -1) + suggestions.length) % suggestions.length;
    renderSearchSuggestions();
    $(`search-option-${activeSuggestion}`).scrollIntoView({ block: 'nearest' });
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (searchOpen && activeSuggestion >= 0) selectSearchSuggestion(activeSuggestion);
    // The first row is the sentence, or a venue whose name the text starts with.
    else if (livePreview()) { if (searchOpen && suggestions.length) selectSearchSuggestion(0); else void applySmartSearch(typed()); }
    else if (searchOpen && suggestions.length && (!/\d/.test(typed()) || addressStatus === 'ready')) selectSearchSuggestion(0);
    else {
      const query = typed();
      searchOpen = true;
      const pending = loadAddressResults(), request = addressRequest;
      await pending;
      if (searchOpen && typed() === query && request === addressRequest) {
        if (suggestions.length) selectSearchSuggestion(0);
        else { commitSearch(); zoomToSearchResults(); }
      }
    }
  }
};
// Dragging to the right end shows every price; the cheap price stays one tap away on the button.
// A custom slider: the whole track takes the pointer, so it drags reliably with a finger.
let priceFrame = 0;
function setPriceLimit(value: number) {
  if ($('price').getAttribute('aria-disabled') === 'true') return;
  // The cheap price itself is a stop, even between two 50 Rappen steps.
  const rounded = Math.round(value * 2) / 2;
  const snapped = Math.min(Math.max(cheapLimit !== undefined && Math.abs(value - cheapLimit) < Math.abs(value - rounded) ? cheapLimit : rounded, priceLow), priceHigh);
  // Back on the cheap price (the middle) is the cheap filter again.
  cheapMode = snapped === cheapLimit;
  f.max = cheapMode || snapped >= priceHigh ? Infinity : snapped;
  selected = undefined;
  // Show the new position and price at once; redraw the map at most once per frame.
  $('price').style.setProperty('--fill', `${pricePosition(snapped)}%`);
  $('cheap').textContent = t('Bis CHF {price}', { price: snapped.toFixed(2) });
  // Quick key presses read the value before the next frame renders, so it must be current right away.
  $('price').setAttribute('aria-valuenow', String(snapped));
  $('price').setAttribute('aria-valuetext', $('cheap').textContent!);
  cancelAnimationFrame(priceFrame);
  priceFrame = requestAnimationFrame(() => render());
}
function priceAt(event: PointerEvent) {
  const track = $('price').querySelector('.price-track')!.getBoundingClientRect();
  return priceFromPosition(Math.min(Math.max((event.clientX - track.left) / track.width, 0), 1));
}
$('price').onpointerdown = event => {
  if ($('price').getAttribute('aria-disabled') === 'true') return;
  event.preventDefault();
  $('price').setPointerCapture(event.pointerId);
  $('price').focus({ preventScroll: true });
  setPriceLimit(priceAt(event));
};
$('price').onpointermove = event => { if ($('price').hasPointerCapture(event.pointerId)) setPriceLimit(priceAt(event)); };
$('price').onkeydown = event => {
  const current = Number($('price').getAttribute('aria-valuenow'));
  const next = ({ ArrowRight: current + .5, ArrowUp: current + .5, ArrowLeft: current - .5, ArrowDown: current - .5,
    PageUp: current + 2, PageDown: current - 2, Home: priceLow, End: priceHigh } as Record<string, number>)[event.key];
  if (next === undefined) return;
  event.preventDefault();
  setPriceLimit(next);
};
// Choosing another product (Espresso instead of Cappuccino, another size or pizza) opens at its own cheap price,
// like a category switch. This runs in the capture phase, before each control's own handler renders.
const productControls = new Set(['coffeeType', 'volume', 'beer-type', 'beer-selection', 'beer-query', 'pizza-selection', 'pizza-query',
  'burger-selection', 'streetfood-portion', 'streetfood-doner', 'streetfood-falafel', 'softdrink-selection', 'softdrink-size', 'cocktail-selection', 'wine-selection']);
for (const type of ['change', 'input']) document.addEventListener(type, event => {
  if (event.target instanceof HTMLElement && productControls.has(event.target.id)) { cheapMode = true; f.max = Infinity; }
}, true);
$('volume').onchange = () => { selectBeerSize(f, $<HTMLSelectElement>('volume').value); render(); };
$('coffeeType').onchange = () => { f.coffeeType = $<HTMLSelectElement>('coffeeType').value; render(); };
$('pizza-selection').onchange = () => {
  f.pizzaSelection = parsePizzaSelection($<HTMLSelectElement>('pizza-selection').value);
  f.pizzaQuery = undefined;
  render();
};
$('burger-selection').onchange = () => {
  f.burgerSelection = parseBurgerSelection($<HTMLSelectElement>('burger-selection').value);
  render();
};
$('streetfood-portion').onchange = () => {
  f.streetfoodPortion = parseStreetfoodPortion($<HTMLSelectElement>('streetfood-portion').value);
  selected = undefined;
  render();
};
// Both are on by default; switching one off shows only the other, and the last one cannot be switched off.
for (const [id, other, only] of [['streetfood-doner', 'streetfood-falafel', 'falafel'], ['streetfood-falafel', 'streetfood-doner', 'doner']] as const) $(id).onchange = () => {
  if (!$<HTMLInputElement>(id).checked && !$<HTMLInputElement>(other).checked) $<HTMLInputElement>(other).checked = true;
  f.streetfoodFood = $<HTMLInputElement>(id).checked ? ($<HTMLInputElement>(other).checked ? undefined : only === 'falafel' ? 'doner' : 'falafel') : only;
  selected = undefined;
  render();
};
$('softdrink-size').onchange = () => {
  f.softdrinkSize = parseSoftdrinkSize($<HTMLSelectElement>('softdrink-size').value);
  render();
};
$('softdrink-selection').onchange = () => {
  f.softdrinkSelection = parseSoftdrinkSelection($<HTMLSelectElement>('softdrink-selection').value);
  selected = undefined;
  render();
};
$('wine-selection').onchange = () => {
  f.wineSelection = parseWineSelection($<HTMLSelectElement>('wine-selection').value);
  selected = undefined;
  render();
};
$('cocktail-selection').onchange = () => {
  f.cocktailSelection = parseCocktailSelection($<HTMLSelectElement>('cocktail-selection').value);
  selected = undefined;
  render();
};
$('pizza-query').oninput = () => {
  f.pizzaQuery = $<HTMLInputElement>('pizza-query').value;
  if (f.pizzaQuery.trim()) f.pizzaSelection = 'all';
  render();
};
$('beer-query').oninput = () => {
  const query = $<HTMLInputElement>('beer-query').value;
  if (!f.beerQuery?.trim() && query.trim()) f.volume = 'all';
  f.beerQuery = query;
  if (query.trim()) f.beerSelection = undefined;
  selected = undefined;
  render();
};
$('beer-selection').onchange = () => {
  f.beerSelection = parseBeerSelection($<HTMLSelectElement>('beer-selection').value);
  f.beerQuery = undefined;
  if (f.beerSelection) f.volume = 'all';
  selected = undefined;
  render();
};
$('beer-type').onchange = () => {
  f.beerType = $<HTMLSelectElement>('beer-type').value as Filters['beerType'];
  if (f.beerType === 'draft') selectBeerSize(f, 'stange');
  else if (f.beerType === 'all') selectBeerSize(f, '300-330');
  else if (['bottle', 'can'].includes(f.beerType!) && f.volume === 'stange') f.volume = 'all';
  render();
};
$('type').onchange = () => { f.type = $<HTMLSelectElement>('type').value; render(); };
let sortChosen = initial.has('sort');
$('sort').onchange = () => { sortChosen = true; f.sort = $<HTMLSelectElement>('sort').value; if (f.sort === 'distance' && !position && !addressSelection) locate(); else render(); };
for (const [id, key] of [['unknown', 'unknown'], ['outdoor', 'outdoor'], ['alcohol-free', 'alcoholFree'], ['gluten-free', 'glutenFree']] as const) $(id).onchange = () => { if (key === 'unknown') cheapMode = false; f[key] = $<HTMLInputElement>(id).checked; render(); };
$('open-now').onchange = () => { f.open = $<HTMLInputElement>('open-now').checked ? 'now' : undefined; selected = undefined; render(); };
$('normalize').onchange = () => { f.mode = $<HTMLInputElement>('normalize').checked ? 'half' : 'glass'; render(); };
$('filters-toggle').onclick = () => { $('filters').hidden = !$('filters').hidden; $('filters-toggle').setAttribute('aria-expanded', String(!$('filters').hidden)); syncSearchRow(); };
$('reset').onclick = () => {
  cancelAddressRequest(); clearAddressSelection();
  closeSearchSuggestions();
  cheapMode = false; draft = undefined;
  Object.assign(f, { pizzaSelection: undefined, pizzaQuery: undefined, beerSelection: undefined, beerQuery: undefined, burgerSelection: undefined, streetfoodPortion: undefined, streetfoodFood: undefined, softdrinkSize: undefined, softdrinkSelection: undefined, cocktailSelection: undefined, wineSelection: undefined, glutenFree: false, district: undefined, open: undefined, query: '', max: Infinity, volume: '300-330', coffeeType: 'cappuccino', beerType: 'all', type: '', unknown: true, outdoor: false, alcoholFree: false, mode: 'glass', sort: 'price' });
  $<HTMLInputElement>('search').value = '';
  $<HTMLSelectElement>('type').value = ''; $<HTMLSelectElement>('sort').value = 'price';
  for (const id of ['unknown', 'outdoor', 'alcohol-free', 'gluten-free', 'open-now']) $<HTMLInputElement>(id).checked = id === 'unknown';
  render();
};
let locating = false;
function locate(openNearby = false, zoom = 18) {
  if (!navigator.geolocation) return toast(t('Standort wird von diesem Browser nicht unterstützt.'));
  if (locating) return;
  locating = true;
  const button = $<HTMLButtonElement>('locate');
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  const finish = () => { locating = false; button.disabled = false; button.removeAttribute('aria-busy'); };
  navigator.geolocation.getCurrentPosition(p => {
    finish();
    if (addressSelection) f.query = '';
    cancelAddressRequest(); clearAddressSelection();
    position = [p.coords.latitude, p.coords.longitude];
    // With a location, the nearest venues come first (price stays beside each one), unless a sort was chosen.
    if (!sortChosen && f.sort === 'price') f.sort = 'distance';
    button.setAttribute('aria-pressed', 'true');
    userMarker?.remove(); userMarker = L.circleMarker(position, { radius: 7, color: '#fff', fillColor: '#1766c2', fillOpacity: 1, weight: 2 }).addTo(map);
    if (openNearby) { selected = undefined; pendingReveal = undefined; }
    map.setView(position, Math.max(map.getZoom(), zoom)); render();
    // Without the full catalogue, a missing neighbour could look unambiguous.
    const nearby = openNearby && locationCatalogue.length
      ? locationAtPosition(selectableLocations(bars, selectableLocations(venues, locationCatalogue)), position, p.coords.accuracy)
      : undefined;
    if (nearby && isVenueEligible(nearby, f)) showBar(nearby);
  }, () => { finish(); if (f.sort === 'distance') { f.sort = 'price'; $<HTMLSelectElement>('sort').value = 'price'; } toast(t('Standort nicht verfügbar.')); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
}
$('locate').onclick = () => locate(true);
$('cheap').onclick = () => {
  cheapMode = !cheapMode;
  if (cheapMode) f.max = Infinity;
  trackEvent(cityId, 'cheap_filter_changed', { category: f.drink!, enabled: cheapMode });
  selected = undefined;
  render();
};
$('data-info').onclick = () => {
  $('coverage').textContent = Object.entries(datasets).map(([drink, data]) => t('{category}: {offers} Angebote aus Karten bei {venues} Lokalen', {
    category: drink === 'pizza' ? 'Pizza Margherita' : drink === 'ramen' ? t('Ramen') : drink === 'burger' ? t('Burger') : drink === 'kebab' ? t('Kebab & Falafel') : drink === 'softdrink' ? t('Softdrinks') : drink === 'cocktail' ? t('Cocktails') : drink === 'wine' ? t('Wein') : drink === 'beer' ? t('Bier') : t('Kaffee'),
    offers: data.bars.reduce((n, b) => n + b.offers.length, 0), venues: data.bars.filter(b => b.offers.length).length,
  })).join('. ') + `. ${t('{count} gemeinsame Einträge/Korrekturen.', { count: entries.length })}`;
  $<HTMLDialogElement>('info').showModal();
};
for (const format of ['csv', 'json'] as const) {
  $('download-' + format).onclick = () => {
    downloadExport(createExport(cityId, datasets, entries, communityReady, undefined, addedVenues, venueCorrections), format);
    trackEvent(cityId, 'data_downloaded', { format });
  };
}
$('close-info').onclick = () => $<HTMLDialogElement>('info').close();
$('close-share').onclick = () => $<HTMLDialogElement>('share-dialog').close();
$('share-url').onclick = () => $<HTMLInputElement>('share-url').select();

function entryFields() {
  const category = $<HTMLSelectElement>('entry-drink').value;
  const isCoffee = category === 'coffee';
  const isBeer = category === 'beer';
  // Soft drinks need a size like beer; cocktails need none.
  const isSoftdrink = category === 'softdrink';
  // A glass of wine needs its size (1 dl, 1.5 dl); a Gespritzter or Glühwein may leave it open.
  const isWine = category === 'wine';
  const stillGlass = isWine && stillWine($<HTMLSelectElement>('entry-wine-type').value);
  const name = $<HTMLInputElement>('entry-name');
  name.readOnly = category === 'pizza';
  if (category === 'pizza') name.value = 'Pizza Margherita';
  else if (name.value === 'Pizza Margherita') name.value = '';
  name.placeholder = category === 'coffee' ? t('z. B. Espresso') : category === 'ramen' ? t('z. B. Shoyu Ramen') : category === 'burger' ? t('z. B. Cheeseburger') : category === 'kebab' ? t('z. B. Dürüm Kebab') : category === 'softdrink' ? t('z. B. Coca-Cola') : category === 'cocktail' ? t('z. B. Aperol Spritz') : category === 'wine' ? t('z. B. Chasselas') : t('z. B. Lager');
  const packaged = ['bottle', 'can'].includes($<HTMLSelectElement>('entry-beer-type').value);
  if (packaged) { $<HTMLInputElement>('entry-stange').checked = false; $<HTMLInputElement>('entry-size-unknown').checked = false; }
  $<HTMLInputElement>('entry-size-unknown').disabled = packaged;
  const unknown = $<HTMLInputElement>('entry-size-unknown').checked;
  $('entry-coffee-label').hidden = !isCoffee; $('entry-beer-fields').hidden = !isBeer && !isSoftdrink && !isWine;
  $('entry-wine-fields').hidden = !isWine;
  $<HTMLSelectElement>('entry-coffee').required = isCoffee;
  $<HTMLSelectElement>('entry-coffee').disabled = !isCoffee;
  $('entry-kebab-fields').hidden = category !== 'kebab';
  for (const id of ['entry-food', 'entry-portion']) {
    $<HTMLSelectElement>(id).required = category === 'kebab';
    $<HTMLSelectElement>(id).disabled = category !== 'kebab';
  }
  const confirmPizza = activeContribution?.mode === 'smart' && category === 'pizza';
  $('entry-pizza-check').hidden = !confirmPizza;
  $<HTMLInputElement>('entry-whole-pizza').required = Boolean(confirmPizza);
  for (const id of ['entry-beer-type-label', 'entry-stange-label', 'entry-size-unknown-label', 'entry-alcohol-label']) $(id).hidden = !isBeer;
  $<HTMLInputElement>('entry-volume').disabled = isSoftdrink || isWine ? false : !isBeer || unknown;
  $<HTMLInputElement>('entry-volume').required = isSoftdrink || stillGlass || isBeer && !unknown;
  if (unknown) $<HTMLInputElement>('entry-stange').checked = true;
  $<HTMLInputElement>('entry-stange').disabled = unknown || packaged;
}
function openPrice(bar: Bar, offer?: Offer, contribution?: { mode: ContributionMode; draft?: ContributionDraft }) {
  if (!communityReady) return toast(t('Gemeinsame Preise sind gerade nicht verfügbar. Bitte neu laden.'));
  map.closePopup();
  editing = offer;
  activeContribution = contribution;
  $<HTMLFormElement>('price-form').reset();
  $('form-title').textContent = offer ? t('Preis ändern') : t('Preise hinzufügen');
  $<HTMLDetailsElement>('manual-entry').open = Boolean(offer || contribution && contribution.mode !== 'scan');
  if (contribution && contribution.mode !== 'scan') $('menu-scan').before($('manual-entry'));
  else $('menu-scan').after($('manual-entry'));
  $('entry-change-venue').hidden = !contribution;
  $('entry-smart-preview').hidden = !contribution?.draft;
  $('entry-smart-text').textContent = contribution?.draft?.text || '';
  $('entry-smart-notes').textContent = contribution?.draft ? [t('Bitte Angaben und Datum prüfen, dann speichern.'), ...contributionNotes(contribution.draft)].join(' ') : '';
  $('scan-status').hidden = true;
  $<HTMLInputElement>('entry-bar').value = bar.id;
  $('entry-location').textContent = t('Die Preise werden diesem Lokal zugeordnet.');
  $<HTMLInputElement>('entry-bar-name').value = [bar.name, bar.address].filter(Boolean).join(' · ');
  $<HTMLSelectElement>('entry-drink').value = offer ? offerCategory(offer) : f.drink!;
  $<HTMLSelectElement>('entry-drink').disabled = Boolean(offer);
  $<HTMLSelectElement>('entry-coffee').value = offer?.coffeeType || (f.coffeeType === 'all' ? 'cappuccino' : f.coffeeType!);
  $<HTMLSelectElement>('entry-food').value = offer?.foodType || (f.streetfoodFood === 'falafel' ? 'falafel' : 'doner');
  $<HTMLSelectElement>('entry-portion').value = offer?.portionType || (f.streetfoodPortion === 'plate' ? 'plate' : 'wrap');
  $<HTMLInputElement>('entry-name').value = offer?.name || (coffee() ? coffeeLabels[$<HTMLSelectElement>('entry-coffee').value] : '');
  $<HTMLInputElement>('entry-price').value = offer ? String(offer.priceChf) : '';
  $<HTMLInputElement>('entry-volume').value = String(offer?.volumeMl ? offer.volumeMl / 100 : softdrink() ? (f.softdrinkSize === '200' ? 2 : f.softdrinkSize === '500' ? 5 : 3) : ['stange', '300-330'].includes(f.volume) ? 3 : f.volume === 'all' ? 5 : Number(f.volume) / 100);
  $<HTMLInputElement>('entry-stange').checked = offer?.serving === 'stange' || (!offer && f.volume === 'stange');
  $<HTMLInputElement>('entry-size-unknown').checked = Boolean(offer && offerCategory(offer) === 'beer' && offer.volumeMl === null);
  $<HTMLSelectElement>('entry-beer-type').value = offer ? effectiveBeerType(offer) : 'draft';
  $<HTMLSelectElement>('entry-wine-type').value = offer?.wineType || (f.wineSelection && f.wineSelection !== 'natural' ? f.wineSelection : 'white');
  $<HTMLInputElement>('entry-natural').checked = offer ? Boolean(offer.natural) : f.wineSelection === 'natural';
  $('entry-type-hint').hidden = !offer?.beerTypeEstimate || Boolean(offer.beerType && offer.beerType !== 'unknown');
  $<HTMLInputElement>('entry-alcohol').checked = offer?.alcoholFree ?? f.alcoholFree;
  $<HTMLInputElement>('entry-date').value = zurichToday(); $<HTMLInputElement>('entry-date').max = zurichToday();
  $<HTMLInputElement>('entry-source').value = offer?.sourceUrl || '';
  if (contribution?.draft) {
    const fields = contribution.draft.fields;
    $<HTMLSelectElement>('entry-drink').value = fields.drink || '';
    $<HTMLSelectElement>('entry-coffee').value = fields.coffeeType || '';
    $<HTMLInputElement>('entry-name').value = fields.name ? t(fields.name) : '';
    $<HTMLInputElement>('entry-price').value = fields.priceChf !== undefined ? String(fields.priceChf) : '';
    $<HTMLInputElement>('entry-volume').value = fields.volumeMl ? String(fields.volumeMl / 100) : '';
    $<HTMLInputElement>('entry-stange').checked = fields.serving === 'stange';
    $<HTMLInputElement>('entry-size-unknown').checked = fields.serving === 'stange' && fields.volumeMl === null;
    $<HTMLSelectElement>('entry-beer-type').value = fields.beerType || 'unknown';
    $<HTMLInputElement>('entry-alcohol').checked = Boolean(fields.alcoholFree);
    $<HTMLSelectElement>('entry-food').value = fields.foodType || '';
    $<HTMLSelectElement>('entry-portion').value = fields.portionType || '';
  }
  $('form-error').hidden = true;
  entryFields();
  $<HTMLDialogElement>('price-dialog').showModal();
  trackEvent(cityId, 'price_form_opened', { category: offer ? offerCategory(offer) : contribution?.draft?.fields.drink || f.drink!, action: offer ? 'edit' : 'add' });
  // Focus the heading even when reopening after typing; inputs must never open
  // the phone keyboard until the visitor explicitly taps a field.
  $('form-title').focus({ preventScroll: true });
}
$('entry-change-venue').onclick = () => {
  if (saving) return;
  $<HTMLDialogElement>('price-dialog').close(); contributions.resume();
};
// Android's photo picker no longer offers the camera, so the choice is ours: camera or gallery.
$('scan-menu').onclick = () => { if (!saving) $<HTMLInputElement>('menu-photo').click(); };
$('pick-menu').onclick = () => { if (!saving) $<HTMLInputElement>('menu-photo-pick').click(); };
$('menu-photo').onchange = $('menu-photo-pick').onchange = async (event: Event) => {
  const picker = event.currentTarget as HTMLInputElement;
  const file = picker.files?.[0];
  if (!file || saving) return;
  const barId = $<HTMLInputElement>('entry-bar').value;
  let stage: 'preparation' | 'request' = 'preparation';
  let completed = false;
  let reason: Parameters<typeof trackEvent<'menu_upload_failed'>>[2]['reason'] = 'preparation';
  trackEvent(cityId, 'menu_upload_started', {});
  saving = true;
  $<HTMLButtonElement>('scan-menu').disabled = true; $<HTMLButtonElement>('pick-menu').disabled = true;
  $<HTMLButtonElement>('cancel-price').disabled = true;
  $<HTMLFieldSetElement>('manual-fields').disabled = true;
  $('menu-scan').setAttribute('aria-busy', 'true');
  $('form-error').hidden = true;
  $('scan-status').hidden = false; $('scan-status').textContent = t('Foto wird vorbereitet …');
  try {
    const image = await prepareMenuPhoto(file);
    stage = 'request'; reason = 'network';
    $('scan-status').textContent = t('Karte wird gelesen und Preise werden gespeichert …');
    const payload = { barId, image, ...(editing ? { edit: { id: editing.communityId, revision: editing.revision || 0, targetKey: editing.originalKey || offerKey(editing), drink: offerCategory(editing) } } : {}) };
    // A dropped connection is retried once; the server recognises the same photo and does not read it twice.
    const response = await contributionFetch(`/api/scan-menu?city=${cityId}`, payload, 190000)
      .catch(error => { if (error instanceof Error && error.name === 'TypeError') return contributionFetch(`/api/scan-menu?city=${cityId}`, payload, 190000); throw error; });
    const result = await response.json().catch(() => { throw new Error(t('Der Scan ist gerade nicht verfügbar. Bitte später erneut versuchen.')); });
    if (!response.ok) {
      const message = String(result.error || '');
      reason = response.status === 413 ? 'too_large' : response.status === 429 ? 'limit' : response.status === 409 ? 'busy'
        : response.status === 503 ? 'unavailable' : response.status !== 422 ? 'invalid'
        : /anderen Lokal/.test(message) ? 'wrong_venue' : /Keine eindeutigen/.test(message) ? 'no_prices' : 'unreadable';
      throw new Error(message || t('Das Foto konnte nicht verarbeitet werden.'));
    }
    const scanned = result as MenuScanResult;
    const previousDrink = f.drink;
    if (scanned.queued) {
      // The photo could not be read automatically; it waits for a manual review instead of failing.
      completed = true;
      trackEvent(cityId, 'menu_upload_queued', { reason: scanned.reason || 'invalid' });
      $<HTMLDialogElement>('price-dialog').close();
      toast(t('Danke für das Foto! Wir konnten die Karte nicht automatisch lesen und tragen die Preise von Hand nach.'));
      return;
    }
    const { added, unchanged, conflicts, skipped } = scanned;
    completed = true;
    trackEvent(cityId, 'menu_upload_completed', { added, unchanged, conflicts, skipped });
    const ids = new Set(scanned.entries.map(entry => entry.id));
    entries = [...entries.filter(entry => !ids.has(entry.id)), ...scanned.entries];
    // A cocktail list uploaded while coffee is open is saved under cocktails: show the category with the most new prices.
    const byCategory = new Map<Drink, number>();
    for (const entry of scanned.entries) byCategory.set(entry.drink, (byCategory.get(entry.drink) || 0) + 1);
    if (byCategory.size && !byCategory.has(f.drink!)) f.drink = [...byCategory].sort((a, b) => b[1] - a[1])[0][0];
    cheapMode = false; selected = barId;
    $<HTMLDialogElement>('price-dialog').close(); rebuild();
    const bar = bars.find(b => b.id === barId) || locationCatalogue.find(b => b.id === barId);
    if (bar) showBar(bar);
    // Name the categories whenever prices went anywhere but the category that was open.
    const where = byCategory.size > 1 || (byCategory.size === 1 && !byCategory.has(previousDrink!))
      ? ' ' + t('Gespeichert unter: {categories}.', { categories: [...byCategory].map(([drink, count]) => `${smartCategoryLabel(drink as Category)} (${count})`).join(', ') }) : '';
    toast(scanned.pending ? t('Danke. Dein Beitrag wird vor der Veröffentlichung geprüft.') : scanSummary(scanned) + where);
  } catch (error) {
    if (!completed) trackEvent(cityId, 'menu_upload_failed', { stage, reason });
    $('scan-status').hidden = true;
    $('form-error').textContent = error instanceof Error && !['TypeError', 'TimeoutError', 'AbortError'].includes(error.name)
      ? t(error.message) : t('Verbindung unterbrochen. Bitte lade die Seite neu, um bereits gespeicherte Preise zu sehen.');
    $('form-error').hidden = false;
  } finally {
    saving = false; picker.value = '';
    $<HTMLButtonElement>('scan-menu').disabled = false; $<HTMLButtonElement>('pick-menu').disabled = false;
    $<HTMLButtonElement>('cancel-price').disabled = false;
    $<HTMLFieldSetElement>('manual-fields').disabled = false;
    $('menu-scan').removeAttribute('aria-busy');
  }
};
$('entry-drink').onchange = () => {
  if (!editing) $<HTMLInputElement>('entry-name').value = $<HTMLSelectElement>('entry-drink').value === 'coffee' ? coffeeLabels[$<HTMLSelectElement>('entry-coffee').value] || '' : '';
  entryFields();
};
$('entry-coffee').onchange = () => { if (!editing) $<HTMLInputElement>('entry-name').value = coffeeLabels[$<HTMLSelectElement>('entry-coffee').value] || ''; };
 $('entry-size-unknown').onchange = entryFields;
$('entry-beer-type').onchange = entryFields;
$('entry-wine-type').onchange = entryFields;
$('cancel-price').onclick = () => { if (!saving) $<HTMLDialogElement>('price-dialog').close(); };
// Kebab stands live only in their own dataset, outside the shared venue list.
const entryVenues = contributionLocations;
$('price-dialog').addEventListener('cancel', event => { if (saving) event.preventDefault(); });
$('price-form').onsubmit = async event => {
  event.preventDefault(); if (saving) return;
  $('form-error').hidden = true;
  const drink = $<HTMLSelectElement>('entry-drink').value as EntryDrink;
  const action = editing ? 'edit' : 'add';
  let stage: 'validation' | 'request' = 'validation';
  let saved = false;
  try {
    const input = validateInput({
      id: editing?.communityId, revision: editing?.revision || 0, targetKey: editing ? editing.originalKey || offerKey(editing) : undefined,
      barId: $<HTMLInputElement>('entry-bar').value, drink,
      name: $<HTMLInputElement>('entry-name').value, priceChf: $<HTMLInputElement>('entry-price').valueAsNumber,
      volumeMl: drink === 'wine' ? (Number.isFinite($<HTMLInputElement>('entry-volume').valueAsNumber) ? Math.round($<HTMLInputElement>('entry-volume').valueAsNumber * 100) : null)
        : drink === 'softdrink' || drink === 'beer' && !$<HTMLInputElement>('entry-size-unknown').checked ? Math.round($<HTMLInputElement>('entry-volume').valueAsNumber * 100) : null,
      wineType: drink === 'wine' ? $<HTMLSelectElement>('entry-wine-type').value as PriceInput['wineType'] : undefined,
      natural: drink === 'wine' ? $<HTMLInputElement>('entry-natural').checked : undefined,
      beerType: drink === 'beer' ? $<HTMLSelectElement>('entry-beer-type').value as BeerType : undefined,
      coffeeType: drink === 'coffee' ? $<HTMLSelectElement>('entry-coffee').value : undefined,
      pizzaType: drink === 'pizza' ? 'margherita' : undefined,
      foodType: drink === 'kebab' ? $<HTMLSelectElement>('entry-food').value as 'doner' | 'falafel' : undefined,
      portionType: drink === 'kebab' ? $<HTMLSelectElement>('entry-portion').value as 'wrap' | 'bread' | 'plate' : undefined,
      serving: drink === 'beer' && $<HTMLInputElement>('entry-stange').checked ? 'stange' : undefined,
      alcoholFree: drink !== 'beer' || $<HTMLInputElement>('entry-alcohol').checked,
      observedAt: $<HTMLInputElement>('entry-date').value, sourceUrl: $<HTMLInputElement>('entry-source').value,
    } satisfies PriceInput, entryVenues());
    stage = 'request';
    trackEvent(cityId, 'price_submitted', { category: drink, action });
    saving = true; $<HTMLButtonElement>('scan-menu').disabled = true; $<HTMLButtonElement>('save-price').disabled = true; $<HTMLButtonElement>('cancel-price').disabled = true; $('save-price').textContent = t('Speichern …');
    const response = await contributionFetch(pricesApi, input);
    const result = await response.json().catch(() => { throw new Error(t('Speichern gerade nicht möglich. Bitte erneut versuchen.')); });
    if (!response.ok) {
      if (response.status === 409 && await loadCommunity()) rebuild();
      if (response.status === 429 && Number.isFinite(result.retryAfter) && result.retryAfter > 0) {
        throw new Error(t('Maximal 10 Preiseingaben pro 10 Minuten. Bitte warte noch {minutes} Min.', { minutes: Math.ceil(result.retryAfter / 60) }));
      }
      throw new Error(result.error || t('Speichern fehlgeschlagen.'));
    }
    if (result.pending) {
      saved = true; $<HTMLDialogElement>('price-dialog').close();
      toast(t('Danke. Dein Beitrag wird vor der Veröffentlichung geprüft.')); return;
    }
    const entry = result.entry as PriceEntry;
    saved = true;
    trackEvent(cityId, 'price_saved', { category: drink, action });
    entries = [...entries.filter(x => x.id !== entry.id), entry];
    cheapMode = false;
    f.drink = drink; selected = input.barId;
    // Keep the saved portion visible even if it differs from the current filter.
    f.mode = 'glass'; f.alcoholFree = input.alcoholFree;
    if (drink === 'coffee') {
      f.coffeeType = input.coffeeType;
    }
    else if (drink === 'beer') { f.volume = input.serving === 'stange' ? 'stange' : String(input.volumeMl); f.beerType = input.beerType || 'unknown'; }
    if (!Array.from($<HTMLSelectElement>('volume').options).some(x => x.value === f.volume)) f.volume = 'all';
    f.max = Math.max(f.max, input.priceChf);
    $<HTMLInputElement>('alcohol-free').checked = f.alcoholFree;
    $<HTMLDialogElement>('price-dialog').close(); rebuild(); showView(false);
    const bar = bars.find(b => b.id === input.barId); if (bar) showBar(bar, 16);
    toast(result.pending ? t('Danke. Dein Beitrag wird vor der Veröffentlichung geprüft.') : t('Gespeichert. Für alle sichtbar.'));
  } catch (error) {
    if (!saved) trackEvent(cityId, 'price_failed', { category: drink, action, stage });
    $('form-error').textContent = error instanceof Error && !['TypeError', 'TimeoutError', 'AbortError'].includes(error.name) ? t(error.message) : t('Speichern fehlgeschlagen. Bitte Verbindung prüfen und erneut versuchen.');
    $('form-error').hidden = false;
  } finally { saving = false; $<HTMLButtonElement>('scan-menu').disabled = false; $<HTMLButtonElement>('save-price').disabled = false; $<HTMLButtonElement>('cancel-price').disabled = false; $('save-price').textContent = t('Speichern'); }
};
async function loadCommunity() {
  try {
    const response = await fetch(pricesApi + '&view=public', { credentials: 'omit', signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error();
    const result = await response.json();
    if (!Array.isArray(result.entries)) throw new Error();
    entries = result.entries; addedVenues = Array.isArray(result.venues) ? result.venues : []; communityReady = true;
    venueCorrections = Array.isArray(result.venueCorrections) ? result.venueCorrections : [];
    customMapUI?.updatePublicMaps(Array.isArray(result.publicMaps) ? result.publicMaps : []);
    return true;
  } catch { communityReady = false; return false; }
}
async function init() {
  const [beerResult, coffeeResult, pizzaResult, ramenResult, burgerResult, softdrinkResult, cocktailResult, loadedCommunity, locationsResult, donerResult, falafelResult, wineResult] = await Promise.all([
    fetch(`${dataPath}bars.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); }).catch(() => null),
    fetch(`${dataPath}coffee.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); }).catch(() => null),
    fetch(`${dataPath}pizza.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); }).catch(() => null),
    fetch(`${dataPath}ramen.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); }).catch(() => null),
    fetch(`${dataPath}burger.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); }).catch(() => null),
    fetch(`${dataPath}gastro-softdrink.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); }).catch(() => null),
    fetch(`${dataPath}gastro-cocktail.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); }).catch(() => null),
    loadCommunity(),
    fetch(`${dataPath}locations.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); }).catch(() => null),
    fetch(`${dataPath}doner.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); }).catch(() => null),
    fetch(`${dataPath}falafel.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); }).catch(() => null),
    fetch(`${dataPath}gastro-wine.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); }).catch(() => null),
  ]);
  if (beerResult) datasets.beer = beerResult;
  if (coffeeResult) datasets.coffee = coffeeResult;
  if (pizzaResult) datasets.pizza = pizzaResult;
  // Ramen is optional: cities without a scraped ramen file simply hide the category.
  if (ramenResult) datasets.ramen = ramenResult;
  // Burgers are optional too: cities without a scanned burger file hide the category.
  if (burgerResult) datasets.burger = burgerResult;
  // Kebab and falafel come from their own scan; cities without it hide the category.
  streetfoodDataset = mergeStreetfood([donerResult, falafelResult]);
  // Soft drinks, cocktails and wine come from the gastro scan; cities without it hide them.
  locationCatalogue = locationsResult?.bars || [];
  const catalogue = new Map(locationCatalogue.map(bar => [bar.id, bar]));
  for (const [drink, result] of [['softdrink', softdrinkResult], ['cocktail', cocktailResult], ['wine', wineResult]] as const)
    if (result) datasets[drink] = { ...result, bars: result.bars.map((bar: Bar) => withKnownDetails(bar, catalogue.get(bar.id))) };
  const missing = [!beerResult ? t('Bier') : '', !coffeeResult ? t('Kaffee') : '', !pizzaResult ? 'Pizza' : '', !loadedCommunity ? t('gemeinsame Einträge') : ''].filter(Boolean);
  const hasData = Object.keys(datasets).length > 0;
  for (const format of ['csv', 'json']) $<HTMLButtonElement>('download-' + format).disabled = !hasData;
  $('download-status').textContent = !hasData ? t('Download nicht verfügbar. Bitte lade die Seite erneut.') : missing.length ? t('Unvollständiger Export: {missing} konnten nicht geladen werden. Bitte lade die Seite erneut für einen vollständigen Export.', { missing: missing.join(', ') }) : t('Gemeinsame Einträge und Korrekturen sind enthalten.');
  const errors = [!beerResult ? t('Bierdaten konnten nicht geladen werden.') : '', !coffeeResult ? t('Kaffeedaten konnten nicht geladen werden.') : '', !pizzaResult ? t('Pizzadaten konnten nicht geladen werden.') : '', !locationsResult ? t('Zusätzliche Kartenlokale konnten nicht geladen werden. Bitte neu laden.') : ''].filter(Boolean);
  if (errors.length) { $('load-error').textContent = errors.join(' '); $('load-error').hidden = false; }
  if (f.district) await loadDistricts();
  // Without a category in the link, open the one chosen last time in this city.
  if (!hasCategoryParam(initial) && !initial.has('bar') && !initial.has('s')) {
    let remembered: string | null = null;
    try { remembered = localStorage.getItem(`wobillig-category:${cityId}`); } catch { /* storage blocked */ }
    if (remembered && remembered !== f.drink && availableCategories().has(remembered as Category)) { f.drink = remembered as Drink; f.mode = 'glass'; }
  }
  rebuild();
  exampleList = smartExamples(cityId, locale(), availableCategories()).slice(0, SMART_SEARCH_PLACEHOLDER_LIMIT);
  // Venue names show that the field also finds a café or restaurant by name («Café Zähringer»).
  const named = bars.filter(b => b.name && b.name.length <= 26 && /caf[eé]|restaurant|bar\b|pizzeria|bistro|beiz/i.test(b.name) && bestOffer(b, f));
  for (const [position, bar] of [[1, named[Math.floor(Math.random() * named.length)]], [4, named[Math.floor(Math.random() * named.length)]]] as const) {
    if (bar && !exampleList.includes(bar.name)) exampleList.splice(position, 0, bar.name);
  }
  exampleList = exampleList.slice(0, SMART_SEARCH_PLACEHOLDER_LIMIT);
  rotatePlaceholder();
  placeholderInterval = setInterval(rotatePlaceholder, 4500);
  if (initial.has('map') && ![APARTMENT_MAP_ID, PINGPONG_MAP_ID].includes(initial.get('map')!)) await customMapUI?.load(initial.get('map')!);
  const sharedSearch = initial.get('s')?.trim();
  if (sharedSearch) await applySmartSearch(sharedSearch.slice(0, 200), 'link');
  const linkedId = initial.get('bar');
  if (linkedId) {
    const linkedBar = bars.find(b => b.id === linkedId);
    if (linkedBar) showBar(linkedBar, detailMarkersMinZoom);
    else toast(t('Das geteilte Lokal ist gerade nicht verfügbar.'));
  } else if (f.query.trim() && f.query === initial.get('q')) {
    searchOpen = true;
    if (initial.get('address') === '1') {
      const query = f.query;
      await loadAddressResults();
      if (searchOpen && f.query === query && addressResults.length) {
        selectSearchSuggestion(suggestions.findIndex(result => result === addressResults[0]), false);
      }
    } else scheduleAddressSearch();
  }
}
customMapUI = customMaps(cityId, () => selectableLocations(venues, locationCatalogue), () => { render(); map.invalidateSize(); }, categoryNav);
// The apartment listings cover the city of Zürich only.
if (cityId === 'zurich') {
  apartmentUI = apartments(categoryNav, () => { render(); map.invalidateSize(); }, toast);
  pingpongUI = pingpong(categoryNav, () => { render(); map.invalidateSize(); }, toast);
  // Links from alert emails open the apartment map right away, without waiting for the price data.
  if (initial.get('map') === APARTMENT_MAP_ID) void apartmentUI.openFromLink();
  // wobillig.ch/pingpong is the pingpong category of the Zürich map.
  else if (isPingpongPath(location.pathname, import.meta.env.BASE_URL) || initial.get('map') === PINGPONG_MAP_ID) void pingpongUI.open(initial.get('ort'));
  else if (!hasCategoryParam(initial) && !['bar', 's', 'map'].some(key => initial.has(key))) {
    // Like any other category, the apartments and pingpong open again when they were chosen last time.
    let remembered: string | null = null;
    try { remembered = localStorage.getItem(`wobillig-category:${cityId}`); } catch { /* storage blocked */ }
    if (remembered === APARTMENT_MAP_ID) void apartmentUI.open();
    else if (remembered === PINGPONG_MAP_ID) void pingpongUI.open();
  }
}
syncControls();
void init();
void setupTip($<HTMLButtonElement>('tip-coffee'), cityId, toast);
// Account entry is temporarily hidden; contribution verification remains available.
