"""Rebuild the map and the school review queue from public evidence. See pingpong/README.md."""
import argparse
from collections import Counter, defaultdict
import xml.etree.ElementTree as ET
from datetime import date
import json
import os
from pathlib import Path
import re
import tempfile
from urllib.parse import urlencode

import requests
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon, shape
from shapely.ops import polygonize, unary_union

ROOT = Path(__file__).resolve().parents[1]
WFS = "https://www.ogd.stadt-zuerich.ch/wfs/geoportal/"
TABLES = '(nwr["sport"~"(^|;)table_tennis(;|$)"];nwr["leisure"="table_tennis_table"];nwr["playground"="table_tennis"];nwr["table_tennis"="yes"];)'
AREA = '[out:json][timeout:120][bbox:47.31,8.43,47.45,8.64];'
FIELDS = ('geraete', 'elemente', 'besonderes', 'infrastruktur', 'infrastruk')
SCHOOLS = {'school', 'kindergarten', 'college', 'university'}
PUBLIC = {'yes', 'public', 'permissive', 'designated'}
CLOSED = {'private', 'no', 'customers', 'members', 'permit', 'students', 'residents'}
# These points and the municipal playground pin fall on opposite sides of an OSM
# boundary (or outside a mapped site). Check the object, never just the radius.
REVIEWED_PAIRS = {'sp075': 'node/8668647314', 'sp094': 'node/6570270350',
                  'sp142': 'node/8625311520', 'sp080': 'node/5501749070',
                  'sp085': 'node/5680137401'}
SCHOOL_EVIDENCE = {
    'vo045': 'https://www.gtsm.ch/de/news/tables-ping-pong-tische-pingo-outdoor-schule-ecole-brunnenhof-zurich',
    'vo260': 'https://community.spontacts.com/community/Tischtennis/groups/SHJkaVHzJUa',
}
# Reviewed against the official school POI, municipal parcel and orthophoto.
# Store table IDs, not a radius around the school which would include neighbours.
SCHOOL_PARCELS = {
    'vo046': ('CH354199789180', {'node/14140150450', 'node/14140151418'}),
    'vo301': ('CH999978869191', {'node/10748283207', 'node/4876507246', 'node/4876507247'}),
    'vo211': ('CH179171889914', {'node/8607290810', 'node/8607290811'}),
    'vo221': ('CH385499917743', {'node/8420507458', 'node/8420507459'}),
}
SCHOOL_REVIEW = json.loads((ROOT / 'pingpong/schulabgleich-2026.json').read_text())
# The named schools share these specific grounds, even when the address pin is
# on the other side of the courtyard. The review contains the municipal sources.
SHARED_GROUNDS = {
    'way/210731933': ('vo016', 'vo201'),
    'way/32858301': ('vo021', 'vo272'),
    'way/98279044': ('vo029', 'vo012'),
    'way/551666197': ('vo256', 'vo307'),
}
SURVEYED_TABLES = {
    'survey/vo299-1': ('vo299', Point(8.5108462, 47.4136222)),
    'survey/vo299-2': ('vo299', Point(8.5109359, 47.4136140)),
    'survey/vo019-1': ('vo019', Point(8.5136555, 47.3888577)),
    'survey/vo019-2': ('vo019', Point(8.5135973, 47.3887989)),
}
SCHOOL_PHOTOS = {'vo019': 'pfingstweid', 'vo218': 'buhn', 'vo299': 'schauenberg'}
BUHN_TERRACE = {'node/12714326615': Point(8.5446823, 47.4207358),
                'node/12714326785': Point(8.5447443, 47.4207650)}
# Visually located on the 2024/25 cantonal orthophoto; the city lists the equipment.
AERIAL = {'sp057': (8.570048, 47.357411)}
# Paid baths with missing OSM fee tags (operator tariffs / closure).
PAID_BATHS = {'way/37380208', 'way/38806268'}
# City operator confirms free winter park access. Limit the exception to the
# mapped tables in that bath and the announced season; review next winter.
BATH_URL = 'https://www.stadt-zuerich.ch/de/stadtleben/sport-und-erholung/sport-und-badeanlagen/sommerbaeder/'
# Light in the evening. «lit»: the table, its pitch or its playground is lit, or a
# lamp stands right next to it. «some»: a lamp or a lit path close enough to see
# the ball, if dimly. Lamps from the city's public lighting register and OSM.
LIT_VALUES = {'yes', '24/7', 'automatic', 'interval', 'limited', 'sunset-sunrise', 'dusk-dawn'}
LAMP_LIT, LAMP_SOME, PATH_SOME = 12, 30, 12
LAMPS_SHOWN = 4  # lamps stored per table for the map, nearest first
SMALL_AREA = {'pitch', 'playground', 'sports_centre', 'track', 'fitness_station'}
# Lights for shipping do not light anything on land.
NOT_ON_LAND = re.compile(r'schiff', re.I)
WINTER = {
    'way/11987164': ('allenmoos', {'node/6666602686', 'node/6666602687'}, '2027-04-04',
                     'Im Winterpark gratis. November bis Februar 9–17 Uhr, März und April 9–18 Uhr.'),
    'way/14390375': ('letzigraben', {'node/9153312375'}, '2027-04-04',
                     'Winterpark mit freiem Eintritt. Bauarbeiten können den Zugang einschränken.'),
    'way/27841237': ('mythenquai', {'node/9895974559', 'node/9895974560', 'node/9895974561'}, '2027-04-20',
                     'Im Winterpark ist der Eintritt täglich von 6 bis 20 Uhr frei.'),
}



def osm_id(element):
    return f"{element['type']}/{element['id']}"


def coords(geometry):
    return [(point['lon'], point['lat']) for point in geometry]


def area_geometry(obj):
    if obj['type'] == 'way':
        points = coords(obj.get('geometry', []))
        if len(points) >= 4 and points[0] == points[-1]:
            return Polygon(points).buffer(0)
    elif obj['type'] == 'relation' and obj['tags'].get('type') == 'multipolygon':
        parts = {}
        for role in ('outer', 'inner'):
            lines = [LineString(coords(m['geometry'])) for m in obj['members']
                     if m.get('geometry') and (m.get('role') or 'outer') == role]
            parts[role] = unary_union(list(polygonize(unary_union(lines))))
        return parts['outer'].difference(parts['inner'])
    return None


def distance(a, b):
    # Local planar distance in metres over these short Zürich baselines.
    return (((a.x - b.x) * 75400) ** 2 + ((a.y - b.y) * 111180) ** 2) ** .5


def aerial_url(p, radius=90):
    dx, dy = radius / 75400, radius / 111180
    bbox = ','.join(f'{v:.7f}' for v in (p.x - dx, p.y - dy, p.x + dx, p.y + dy))
    return 'https://wms.zh.ch/OrthoZHWMS?' + urlencode(dict(service='WMS', request='GetMap', version='1.1.1',
        layers='ortho_s_2024', styles='', srs='EPSG:4326', bbox=bbox, width=1200, height=1200, format='image/jpeg'))


def restricted(tags):
    return (bool(CLOSED.intersection(tags.get('access', '').split(';')))
            or tags.get('fee', 'no') not in ('no', 'none', '0', 'unknown')
            or tags.get('foot') in CLOSED)


def indoors(tags):
    return (tags.get('indoor') not in (None, 'no') or tags.get('location') == 'indoor'
            or tags.get('leisure') in ('sports_centre', 'sports_hall')
            or tags.get('building') not in (None, 'no', 'roof')
            or tags.get('club') or tags.get('amenity') in ('bar', 'pub', 'restaurant'))


def download(url, params):
    response = requests.get(url, params=params, timeout=150,
                            headers={'User-Agent': 'wobillig/1.0 (+https://wobillig.ch/pingpong)'})
    response.raise_for_status()
    result = response.json()
    if result.get('remark') or not (result.get('features') or result.get('elements')):
        raise ValueError(f"Incomplete response from {url}: {result.get('remark')}")
    return result


def overpass(query):
    for host in ('overpass.osm.ch', 'overpass-api.de'):
        try:
            return download(f'https://{host}/api/interpreter', {'data': AREA + query})
        except (ValueError, requests.RequestException) as error:
            print(f'{host}: {error}')
    raise RuntimeError('No complete Overpass response')


def wfs(service, layer=None):
    if layer is None:  # the service's only feature type
        response = requests.get(WFS + service, params=dict(service='WFS', version='1.1.0', request='GetCapabilities'),
                                timeout=150, headers={'User-Agent': 'wobillig/1.0 (+https://wobillig.ch/pingpong)'})
        response.raise_for_status()
        types = [t for t in ET.fromstring(response.content).iter() if t.tag.split('}')[-1] == 'FeatureType']
        names = [c.text for t in types for c in t if c.tag.split('}')[-1] == 'Name' and c.text]
        if not names:
            raise ValueError(f'No feature type in {service}')
        layer = names[0]
    return download(WFS + service, dict(service='WFS', version='1.0.0', request='GetFeature',
                                        typeName=layer, outputFormat='application/json', srsName='EPSG:4326'))


LAMPS = 'Oeffentliche_Beleuchtung_der_Stadt_Zuerich'
LIGHTING = (TABLES + '->.t;(.t;way(around.t:60)["lit"];rel(around.t:60)["lit"];'
            'node(around.t:60)["highway"="street_lamp"];node(around.t:60)["man_made"="street_lamp"];);out geom;')


def city_lamps():
    """Public lighting register of the city (ewz). The WFS first, then the plain download."""
    try:
        return wfs(LAMPS)['features']
    except (ValueError, StopIteration, requests.RequestException) as error:
        print(f'{LAMPS} WFS: {error}')
    return download(f'https://www.stadt-zuerich.ch/geodaten/download/{LAMPS}', {'format': '10009'})['features']


# What the table is made of and how it is kept, from its OSM tags. Values are
# normalised to a few keys; the map translates them.
MATERIALS = {'concrete': 'concrete', 'reinforced_concrete': 'concrete', 'beton': 'concrete', 'metal': 'metal',
             'steel': 'metal', 'stainless_steel': 'metal', 'aluminium': 'metal', 'stone': 'stone', 'granite': 'stone',
             'wood': 'wood', 'plastic': 'plastic', 'composite': 'plastic', 'resin': 'plastic', 'polyester': 'plastic'}
NETS = {'metal': 'metal', 'steel': 'metal', 'chain': 'chain', 'concrete': 'concrete', 'stone': 'concrete',
        'plastic': 'plastic', 'fabric': 'fabric', 'textile': 'fabric', 'wire': 'metal', 'mesh': 'metal'}
CONDITIONS = {'good': 'good', 'fair': 'fair', 'bad': 'bad', 'deficient': 'bad', 'broken': 'bad', 'poor': 'bad'}
DETAIL_FIELDS = ('material', 'net', 'covered', 'condition', 'checked', 'ground', 'osmNote')
GROUNDS = {'asphalt': 'asphalt', 'concrete': 'concrete', 'paving_stones': 'paving', 'sett': 'paving',
           'gravel': 'gravel', 'fine_gravel': 'gravel', 'compacted': 'gravel', 'grass': 'grass', 'ground': 'ground',
           'dirt': 'ground', 'tartan': 'tartan', 'rubber': 'tartan', 'woodchips': 'ground', 'sand': 'sand'}


def table_details(tags):
    """Material, net, roof, condition and ground of one table, as far as OSM knows."""
    out = {}
    material = MATERIALS.get((tags.get('material') or '').lower().split(';')[0])
    if material:
        out['material'] = material
    net = (tags.get('net') or tags.get('table_tennis:net') or '').lower()
    net_material = (tags.get('net:material') or '').lower()
    if net == 'no':
        out['net'] = 'none'
    elif NETS.get(net_material) or NETS.get(net):
        out['net'] = NETS.get(net_material) or NETS.get(net)
    elif net == 'yes':
        out['net'] = 'yes'
    if tags.get('covered') == 'yes':
        out['covered'] = True
    condition = CONDITIONS.get((tags.get('condition') or '').lower())
    if condition:
        out['condition'] = condition
    checked = tags.get('check_date') or tags.get('survey:date')
    if checked and re.match(r'^\d{4}(-\d{2}){0,2}$', checked):
        out['checked'] = checked
    ground = GROUNDS.get((tags.get('surface') or '').lower())
    if ground:
        out['ground'] = ground
    note = (tags.get('description:de') or tags.get('description') or '').strip()
    if note:
        out['osmNote'] = note[:200]
    return out


def add_light(rows, lighting, lamps):
    """Light and table details for existing map entries; table tags come from the OSM objects in `lighting`."""
    light = Light(lighting, lamps)
    tags = {osm_id(o): o.get('tags', {}) for o in lighting}
    for row in rows:
        for field in ('light', 'lightBy', 'lamp', 'lamps', 'lightArea') + DETAIL_FIELDS:
            row.pop(field, None)
        own = tags.get(row['id'], {})
        row.update(table_details(own))
        if not row.get('approximate'):
            row.update(light.at(Point(row['lon'], row['lat']), own))
    return rows


def tag_census(lighting):
    """Which detail tags the tables carry at all: shows what OSM knows and what is missing."""
    tables = [o for o in lighting if o.get('tags', {}).get('sport', '').find('table_tennis') >= 0
              or o.get('tags', {}).get('leisure') == 'table_tennis_table']
    keys = Counter(k for o in tables for k in o['tags']
                   if k.split(':')[0] in ('material', 'net', 'covered', 'condition', 'check_date', 'surface',
                                          'description', 'colour', 'lit', 'table_tennis', 'survey'))
    return len(tables), dict(keys.most_common())


def lv95_to_wgs84(e, n):
    """Swiss LV95 to WGS84 (swisstopo approximation, about a metre), for downloads without EPSG:4326."""
    y, x = (e - 2600000) / 1e6, (n - 1200000) / 1e6
    lon = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y ** 3
    lat = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.0140 * x ** 3
    return lon * 100 / 36, lat * 100 / 36


def lit(tags):
    value = (tags.get('lit') or '').lower()
    return value in LIT_VALUES or bool(re.match(r'^(mo|tu|we|th|fr|sa|su|\d{1,2}:\d{2})', value))


class Light:
    """How much light a table gets in the evening, from OSM tags and lamp positions."""

    def __init__(self, lighting, lamps):
        self.areas = Areas([o for o in lighting if o['type'] != 'node' and lit(o['tags'])
                            and not o['tags'].get('highway')])
        paths = [o for o in lighting if o['type'] == 'way' and o['tags'].get('highway') and lit(o['tags'])
                 and len(o.get('geometry', [])) >= 2]
        self.path_tree = STRtree([LineString([(x * 75400, y * 111180) for x, y in coords(o['geometry'])]) for o in paths]) if paths else None
        points = [(o['lon'], o['lat']) for o in lighting if o['type'] == 'node'
                  and 'street_lamp' in (o['tags'].get('highway'), o['tags'].get('man_made'))]
        for f in lamps:
            props = f.get('properties') or {}
            if any(NOT_ON_LAND.search(str(v)) for v in props.values()):
                continue
            g = shape(f['geometry'])
            if not g.is_empty:
                c = g.centroid
                points.append(lv95_to_wgs84(c.x, c.y) if c.x > 1000 else (c.x, c.y))
        self.lamp_points = points
        self.lamp_tree = STRtree([Point(x * 75400, y * 111180) for x, y in points]) if points else None

    def near(self, metric):
        """Lamps within LAMP_SOME metres, nearest first: (metres, [lat, lon])."""
        if self.lamp_tree is None:
            return []
        hits = self.lamp_tree.query(metric.buffer(LAMP_SOME))
        found = sorted((metric.distance(self.lamp_tree.geometries[i]), i) for i in hits)
        return [(d, [round(self.lamp_points[i][1], 6), round(self.lamp_points[i][0], 6)])
                for d, i in found if d <= LAMP_SOME][:LAMPS_SHOWN]

    def at(self, p, tags):
        own = (tags.get('lit') or '').lower()
        if lit(tags):
            near = self.near(Point(p.x * 75400, p.y * 111180))
            return {'light': 'lit', 'lightBy': 'table', **({'lamps': [pos for _, pos in near]} if near else {})}
        metric = Point(p.x * 75400, p.y * 111180)
        near = self.near(metric)
        lamp = round(near[0][0]) if near else None
        shown = {'lamp': lamp, 'lamps': [pos for _, pos in near]} if near else {}
        area = next((a for a in self.areas.at(p)), None)
        small = area is not None and (area['tags'].get('leisure') in SMALL_AREA or area['tags'].get('sport'))
        if small:
            return {'light': 'lit', 'lightBy': 'area', 'lightArea': osm_id(area), **shown}
        if lamp is not None and lamp <= LAMP_LIT and own != 'no':
            return {'light': 'lit', 'lightBy': 'lamp', **shown}
        if lamp is not None:
            return {'light': 'some', 'lightBy': 'lamp', **shown}
        if self.path_tree is not None:
            _, metres = self.path_tree.query_nearest(metric, all_matches=False, return_distance=True)
            if len(metres) and metres[0] <= PATH_SOME:
                return {'light': 'some', 'lightBy': 'path'}
        # A whole park or school ground tagged lit usually means its paths: not counted on its own.
        return {}


class Areas:
    def __init__(self, elements):
        self.items, polygons = [], []
        for item in elements:
            polygon = area_geometry(item)
            if polygon is not None and not polygon.is_empty:
                self.items.append(item)
                polygons.append(polygon)
        self.tree = STRtree(polygons)

    def at(self, point):
        hits = self.tree.query(point, predicate='intersects')
        return [self.items[i] for i in sorted(hits, key=lambda i: self.tree.geometries[i].area)]


def collect(tables, contexts, restrictions, streets, schools, playgrounds, districts, lighting=(), lamps=()):
    areas = Areas({osm_id(o): o for o in restrictions + contexts}.values())
    light = Light(lighting, lamps)
    boundaries = [(shape(d['geometry']), d['properties']['number']) for d in districts]
    roads = [o for o in streets if o['tags'].get('name') and len(o.get('geometry', [])) >= 2]
    # Scale longitude to obtain the nearest street in metres, including long street segments.
    road_tree = STRtree([LineString([(x * 75400, y * 111180) for x, y in coords(o['geometry'])]) for o in roads])
    public_playgrounds = {}
    for f in playgrounds:
        for a in areas.at(shape(f['geometry'])):
            if a['tags'].get('leisure') in ('park', 'playground') and not restricted(a['tags']):
                public_playgrounds.setdefault(osm_id(a), []).append(f)
    school_at = {}
    school_by_id = {f['properties']['poi_id']: f for f in schools}
    for school in schools:
        for a in areas.at(shape(school['geometry'])):
            if a['tags'].get('amenity') in SCHOOLS:
                school_at.setdefault(osm_id(a), []).append(school)

    if 'vo222' in school_by_id:
        # The municipal address pin sits just outside the named Dachslern schoolyard.
        school_at.setdefault('way/533265872', [school_by_id['vo222']])

    records, points, on_grounds = {}, {}, {}
    excluded = Counter()

    def district(p):
        return next((n for polygon, n in boundaries if polygon.covers(p)), None)

    def base(key, p, n, name, status):
        points[key] = p
        records[key] = {'id': key, 'lat': round(p.y, 7), 'lon': round(p.x, 7),
                        'district': n, 'name': name, 'access': status}
        return records[key]

    # Keep neighbouring physical tables separate. A tagged vertex used by a
    # tagged table outline represents the same object; prefer its outline.
    vertices = {v for o in tables if o['type'] == 'way' for v in o.get('nodes', [])}
    candidates = {}
    for o in sorted(tables, key=osm_id):
        if o['type'] == 'node' and o['id'] in vertices:
            continue
        if o['type'] == 'node':
            p = Point(o['lon'], o['lat'])
        else:
            geom = area_geometry(o)
            if geom is None or geom.is_empty:
                continue
            p = geom.representative_point()
        candidates[osm_id(o)] = (p, o['tags'])

    # Associate before access filtering so that a newly private or indoor OSM
    # table at a surveyed position cannot reappear as a second, accessible pin.
    photo_matches = {}
    for survey_id, (_, location) in SURVEYED_TABLES.items():
        nearest = min(((distance(p, location), key) for key, (p, _) in candidates.items()),
                      default=(float('inf'), ''))
        if nearest[0] <= 2.5:
            photo_matches[nearest[1]] = survey_id
        else:
            candidates[survey_id] = (location, {})
            photo_matches[survey_id] = survey_id

    for key, (p, tags) in candidates.items():
        n = district(p)
        if n is None:
            continue
        if indoors(tags) or any(k.split(':')[0] in ('disused', 'abandoned', 'razed', 'removed', 'demolished', 'construction', 'proposed') for k in tags):
            excluded['indoor_or_inactive'] += 1
            continue
        containing = [a for a in areas.at(p) if osm_id(a) != key]
        grounds = [a for a in containing if a['tags'].get('building') in (None, 'no', 'roof')]
        buildings = {osm_id(a) for a in containing if a['tags'].get('building') not in (None, 'no', 'roof')}
        terrace = (key in BUHN_TERRACE and distance(p, BUHN_TERRACE[key]) <= 3
                   and any(osm_id(a) == 'way/251163610' for a in grounds))
        if terrace:
            buildings.discard('way/251166263')
        inside_building = buildings and tags.get('location') not in ('roof', 'rooftop', 'outdoor') and tags.get('indoor') != 'no'
        season = next((WINTER[osm_id(a)] for a in grounds if osm_id(a) in WINTER and key in WINTER[osm_id(a)][1]), None)
        closed = (restricted(tags) or any(restricted(a['tags']) or osm_id(a) in PAID_BATHS for a in containing))
        if (closed and not season) or inside_building:
            excluded['restricted_or_inside'] += 1
            continue
        school = next((a for a in grounds if a['tags'].get('amenity') in SCHOOLS), None)
        site = school or next((a for a in grounds if a['tags'].get('name')), None)
        school_data = school_at.get(osm_id(school), []) if school else []
        nearest_school = min(school_data, key=lambda f: distance(shape(f['geometry']), p), default=None)
        if key in SURVEYED_TABLES and (not nearest_school or nearest_school['properties']['poi_id'] != SURVEYED_TABLES[key][0]):
            continue
        address = ''
        name = tags.get('name') or (site and site['tags'].get('name'))
        parcel = None
        if not nearest_school:
            for school_id, (egrid, reviewed) in SCHOOL_PARCELS.items():
                candidate = school_by_id.get(school_id)
                if key in reviewed and candidate and distance(p, shape(candidate['geometry'])) < 120:
                    nearest_school, parcel = candidate, egrid
                    break
        if nearest_school:
            sp = nearest_school['properties']
            name, address = f"Schule {sp['name']}", sp['adresse']
        street_point = Point(p.x * 75400, p.y * 111180)
        street_idx, metres = road_tree.query_nearest(street_point, all_matches=False, return_distance=True)
        street = roads[street_idx[0]]['tags']['name'] if len(metres) and metres[0] <= 125 else ''
        public_area = next((a for a in grounds if a['tags'].get('access') in PUBLIC), None)
        status = 'school' if school or nearest_school else 'public' if tags.get('access') in PUBLIC or public_area else 'unknown'
        row = base(key, p, n, name or street or f'Tischtennis im Kreis {n}', status)
        if address or street:
            row['street'] = address or street
        if site or public_area:
            row['area'] = osm_id(site or public_area)
        if public_area and public_area != site:
            row['accessArea'] = osm_id(public_area)
        city_sites = [f for a in grounds for f in public_playgrounds.get(osm_id(a), [])
                      if distance(shape(f['geometry']), p) < 180]
        if city_sites and status != 'school':
            park = min(city_sites, key=lambda f: distance(shape(f['geometry']), p))['properties']
            row.update(access='public', municipalSite=park['poi_id'], name=park['name'], street=park['adresse'])
        if season:
            slug, _, until, note = season
            row.update(access='public', evidence=BATH_URL + slug + '.html', until=until, free=True,
                       note=note + ' Diese Winteröffnung endet am ' + date.fromisoformat(until).strftime('%d.%m.%Y') + '.')
        if tags.get('net') == 'no' or tags.get('note') == 'no net':
            row['noNet'] = True
        if nearest_school:
            row['school'] = sp['poi_id']
            if parcel:
                row['parcel'] = parcel
            if sp['poi_id'] in SCHOOL_EVIDENCE:
                row['evidence'] = SCHOOL_EVIDENCE[sp['poi_id']]
            shared = SHARED_GROUNDS.get(row.get('area'), ())
            if sp['poi_id'] in shared and set(shared) <= {f['properties']['poi_id'] for f in school_data}:
                row['sharedSchools'] = {i: school_by_id[i]['properties']['name'] for i in shared}
                row['evidence'] = SCHOOL_REVIEW['schools'][shared[0]]['source']
            survey_id = photo_matches.get(key)
            surveyed = survey_id and SURVEYED_TABLES[survey_id][0] == sp['poi_id']
            photo = (terrace and sp['poi_id'] == 'vo218') or surveyed
            if surveyed and key != survey_id:
                row['surveyId'] = survey_id
            if photo or (sp['poi_id'] == 'vo046' and key in SCHOOL_PARCELS['vo046'][1]):
                review = SCHOOL_REVIEW['schools'][sp['poi_id']]
                row.update(evidence=review['source'], schoolNote=review['finding'])
            if photo:
                row.update(aerial=f"/data/pingpong-luftbilder/{SCHOOL_PHOTOS[sp['poi_id']]}-2026.jpg", aerialYear='2026')
        if tags.get('fee') == 'no':
            row['free'] = True
        if tags.get('opening_hours'):
            row['hours'] = tags['opening_hours']
        if key == 'node/8245129319' and distance(p, Point(8.5311255, 47.3884693)) < 8:
            row.update(note=SCHOOL_REVIEW['schools']['vo041']['finding'],
                       evidence=SCHOOL_REVIEW['schools']['vo041']['communitySource'])
        if tags.get('capacity', '').isdigit() and int(tags['capacity']) > 1:
            row['tables'] = int(tags['capacity'])
        row.update(table_details(tags))
        row.update(light.at(p, tags))
        for a in grounds:
            if a['tags'].get('leisure') in ('playground', 'park', 'garden'):
                on_grounds.setdefault(osm_id(a), set()).add(key)

    for f in playgrounds:
        props = f['properties']
        if not any(re.search(r'tischtennis|ping[\s-]?pong', props.get(k) or '', re.I) for k in FIELDS):
            continue
        origin = shape(f['geometry'])
        poi = props['poi_id']
        p = Point(AERIAL[poi]) if poi in AERIAL else origin
        n = district(p)
        if n is None:
            continue
        matched = set()
        for a in areas.at(origin):
            matched.update(k for k in on_grounds.get(osm_id(a), []) if distance(points[k], origin) < 230)
        pair = REVIEWED_PAIRS.get(poi)
        if pair in points and distance(points[pair], origin) < 45:
            matched.add(pair)
        if poi in AERIAL:
            matched.update(k for k, other in points.items() if distance(p, other) <= 4)
        if not matched:
            restrictions_here = [a for a in areas.at(p) if restricted(a['tags'])]
            if restrictions_here and poi != 'sp074a':
                continue
            key = f'city/{poi}'
            row = base(key, p, n, props['name'], 'public')
            if poi in AERIAL:
                row['aerial'] = aerial_url(p, 18)
                row.update(light.at(p, {}))
            else:
                row['approximate'] = True
            if restrictions_here:
                row.update(access='unknown', area=osm_id(restrictions_here[0]),
                           note='Im städtischen Spielplatzkataster geführt, bei OpenStreetMap als privat markiert. Bitte beim GZ Heuried nachfragen.')
            matched.add(key)
        for key in matched:
            row = records[key]
            row['playground'] = poi
            if row['access'] != 'school' and not row.get('note'):
                row.update(name=props['name'], access='public', street=props['adresse'])

    # Positions less than one metre apart have overlapping table surfaces.
    # Prefer a polygon over its duplicate node. Never merge a playground pin
    # with another location by proximity, nor neighbouring playable tables.
    kept = defaultdict(list)
    for key in sorted(list(records), key=lambda k: (not k.startswith('way/'), k)):
        if key.startswith('city/'):
            continue
        row, p = records[key], points[key]
        duplicate = next((other for other in kept[row['district']]
                          if distance(points[other], p) < 1 and records[other]['access'] == row['access']), None)
        if duplicate:
            for field, value in row.items():
                records[duplicate].setdefault(field, value)
            del records[key]
            excluded['duplicate'] += 1
        else:
            kept[row['district']].append(key)

    school_hits = {row['school'] for row in records.values() if row.get('school')}
    for row in records.values():
        school_hits.update(row.get('sharedSchools', {}))
    review = []
    for school in schools:
        prop = school['properties']
        p = shape(school['geometry'])
        if prop['poi_id'] in school_hits or district(p) is None:
            continue
        entry = dict(id=prop['poi_id'], name=prop['name'], address=prop['adresse'],
                     lon=p.x, lat=p.y, website=prop.get('www'), aerial=aerial_url(p),
                     nearestMappedMetres=round(min(distance(p, points[key]) for key in records)))
        checked = SCHOOL_REVIEW['schools'].get(prop['poi_id'])
        if checked:
            entry.update(reviewedAt=SCHOOL_REVIEW['reviewedAt'], finding=checked['finding'],
                         source=checked['source'], orthophotoTile=checked['orthophotoTile'])
            if 'communitySource' in checked:
                entry['communitySource'] = checked['communitySource']
            if not entry['website'] or prop['poi_id'] == 'vo033':
                entry['website'] = checked['source']
        review.append(entry)
    return sorted(records.values(), key=lambda r: r['id']), sorted(review, key=lambda r: r['name']), excluded


def save(path, data, indent=None):
    with tempfile.NamedTemporaryFile('w', encoding='utf8', dir=path.parent, delete=False) as f:
        json.dump(data, f, ensure_ascii=False, indent=indent, separators=None if indent else (',', ':'))
        f.write('\n')
    os.chmod(f.name, 0o644)
    Path(f.name).replace(path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--reuse-downloads', action='store_true', help='Reprocess the same complete local snapshot')
    parser.add_argument('--light-only', '--details-only', dest='light_only', action='store_true',
                        help='Only refresh evening light and table details (material, net, …) of the entries on the map')
    args = parser.parse_args()
    if args.light_only:
        path = ROOT / 'public/data/pingpong.json'
        data = json.loads(path.read_text())
        try:
            lamps = city_lamps()
        except requests.RequestException as error:
            # The city's servers refuse some networks (GitHub runners among them): OSM alone then.
            print(f'City lighting register unreachable, using OpenStreetMap only: {error}')
            lamps = []
        if lamps and len(lamps) < 1000:
            raise ValueError(f'Only {len(lamps)} lamps from the city; preserving the existing map')
        lighting = overpass(LIGHTING)['elements']
        add_light(data['records'], lighting, lamps)
        print('OSM detail tags on', *tag_census(lighting))
        data['lightSources'] = ['osm', 'city'] if lamps else ['osm']
        city, credit = 'Stadt Zürich, CC0', 'Stadt Zürich (inkl. öffentliche Beleuchtung, ewz), CC0'
        data['license'] = data['license'].replace(*((city, credit) if lamps else (credit, city)))
        save(path, data)
        print(len(data['records']), 'map entries', Counter(r.get('light', 'dark') for r in data['records']),
              Counter(r.get('lightBy') for r in data['records'] if r.get('light')), len(lamps), 'city lamps')
        return
    cache = ROOT / 'scraper/cache/pingpong'
    cache.mkdir(parents=True, exist_ok=True)
    bundle = cache / 'sources.json'
    if args.reuse_downloads:
        raw = json.loads(bundle.read_text())
    else:
        contexts = '(nwr["amenity"~"^(school|kindergarten|college|university|swimming_pool|public_bath)$"];nwr["leisure"~"^(park|playground|swimming_area|water_park|garden|sports_centre)$"];);out geom;'
        # A location taken from an orthophoto has no OSM table to seed "around.t".
        # Include buildings and access areas near those positions in the same request.
        origins = ['around.t:{radius}'] + [f'around:{{radius}},{p.y},{p.x}' for _, p in SURVEYED_TABLES.values()]
        restrictions = []
        for origin in origins:
            for radius, selector in ((45, '["building"]'), (120, '["access"~"^(private|no|customers|members|permit|students|residents)$"]'), (120, '["fee"="yes"]')):
                around = origin.format(radius=radius)
                restrictions.extend(f'{kind}({around}){selector};' for kind in ('way', 'rel'))
        restriction_query = '(' + ''.join(restrictions) + ');out geom;'
        raw = {'date': date.today().isoformat(), 'tables': overpass(TABLES + ';out geom;')['elements'],
               'contexts': overpass(contexts)['elements'], 'restrictions': overpass(TABLES + '->.t;' + restriction_query)['elements'],
               'streets': overpass(TABLES + '->.t;way(around.t:125)["highway"]["name"];out geom;')['elements'],
               'lighting': overpass(LIGHTING)['elements'],
               'lamps': city_lamps(),  # the full import runs where the city's servers answer
               'schools': wfs('Schulanlagen', 'poi_volksschule_view')['features'],
               'playgrounds': wfs('POI_oeffentliche_Spielplaetze', 'poi_spielplatz_view')['features']}
        save(bundle, raw)
    rows, review, excluded = collect(**{k: v for k, v in raw.items() if k != 'date'},
                                    districts=json.loads((ROOT / 'public/data/districts.json').read_text())['features'])
    if not rows or len({r['district'] for r in rows}) != 12:
        raise ValueError('Incomplete Zürich coverage; preserving the existing map')
    save(ROOT / 'pingpong/schulpruefung.json', {'date': raw['date'], 'schoolsConsidered': len(raw['schools']), 'review': review}, indent=2)
    save(ROOT / 'public/data/pingpong.json', {'date': raw['date'], 'records': rows, 'lightSources': ['osm', 'city'],
         'license': 'OpenStreetMap contributors, ODbL 1.0; Stadt Zürich (inkl. öffentliche Beleuchtung, ewz), CC0; Orthofoto Kanton Zürich (2024/25 und Sommer 2026, letztere Aufnahme CC0).'})
    print(len(rows), 'map entries', Counter(r['access'] for r in rows), Counter(r.get('light', 'dark') for r in rows),
          excluded, len(review), 'schools for review')


if __name__ == '__main__':
    main()
