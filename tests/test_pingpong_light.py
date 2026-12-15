import importlib.util
from pathlib import Path

from shapely.geometry import Point

spec = importlib.util.spec_from_file_location('pingpong', Path(__file__).resolve().parents[1] / 'scripts/pingpong-zuerich.py')
pp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pp)

TABLE = Point(8.54, 47.37)


def offset(metres_east=0.0, metres_north=0.0):
    return TABLE.x + metres_east / 75400, TABLE.y + metres_north / 111180


def lamp_feature(metres, **props):
    x, y = offset(metres)
    return {'type': 'Feature', 'properties': props, 'geometry': {'type': 'Point', 'coordinates': [x, y]}}


def square(osm, size, **tags):
    corners = [offset(-size, -size), offset(size, -size), offset(size, size), offset(-size, size), offset(-size, -size)]
    return {'type': 'way', 'id': osm, 'tags': tags, 'geometry': [{'lon': x, 'lat': y} for x, y in corners]}


def test_lit_table_tag_wins():
    assert pp.Light([], []).at(TABLE, {'lit': 'yes'}) == {'light': 'lit', 'lightBy': 'table'}
    assert pp.Light([], []).at(TABLE, {'lit': 'Mo-Su 18:00-22:00'})['light'] == 'lit'


def test_city_lamp_distance_decides_how_much_light():
    near, far = pp.Light([], [lamp_feature(8)]).at(TABLE, {}), pp.Light([], [lamp_feature(22)]).at(TABLE, {})
    assert {k: near[k] for k in ('light', 'lightBy', 'lamp')} == {'light': 'lit', 'lightBy': 'lamp', 'lamp': 8}
    assert {k: far[k] for k in ('light', 'lightBy', 'lamp')} == {'light': 'some', 'lightBy': 'lamp', 'lamp': 22}
    assert pp.Light([], [lamp_feature(45)]).at(TABLE, {}) == {}
    # A table explicitly mapped as unlit only gets «some», even next to a lamp.
    assert pp.Light([], [lamp_feature(5)]).at(TABLE, {'lit': 'no'})['light'] == 'some'


def test_shipping_lights_do_not_count():
    assert pp.Light([], [lamp_feature(5, typ='Schifffahrtsbeleuchtung')]).at(TABLE, {}) == {}


def test_osm_lamps_lit_pitch_and_lit_path():
    x, y = offset(10)
    node = {'type': 'node', 'id': 1, 'lon': x, 'lat': y, 'tags': {'highway': 'street_lamp'}}
    assert pp.Light([node], []).at(TABLE, {})['lamp'] == 10
    pitch = square(2, 15, leisure='pitch', sport='table_tennis', lit='yes')
    assert pp.Light([pitch], []).at(TABLE, {}) == {'light': 'lit', 'lightBy': 'area', 'lightArea': 'way/2'}
    a, b = offset(-50, 6), offset(50, 6)
    path = {'type': 'way', 'id': 3, 'tags': {'highway': 'footway', 'lit': 'yes'},
            'geometry': [{'lon': a[0], 'lat': a[1]}, {'lon': b[0], 'lat': b[1]}]}
    assert pp.Light([path], []).at(TABLE, {}) == {'light': 'some', 'lightBy': 'path'}


def test_a_lit_park_alone_is_not_enough():
    park = square(4, 200, leisure='park', lit='yes')
    assert pp.Light([park], []).at(TABLE, {}) == {}


def test_add_light_keeps_entries_and_skips_approximate_ones():
    x, y = offset(9)
    lighting = [{'type': 'node', 'id': 7, 'lon': TABLE.x, 'lat': TABLE.y, 'tags': {'sport': 'table_tennis', 'lit': 'no'}},
                {'type': 'node', 'id': 8, 'lon': x, 'lat': y, 'tags': {'highway': 'street_lamp'}}]
    rows = [{'id': 'node/7', 'lat': TABLE.y, 'lon': TABLE.x, 'name': 'A', 'light': 'lit', 'lightBy': 'table'},
            {'id': 'city/sp1', 'lat': TABLE.y, 'lon': TABLE.x, 'name': 'B', 'approximate': True, 'light': 'lit'}]
    pp.add_light(rows, lighting, [])
    assert rows[0] == {'id': 'node/7', 'lat': TABLE.y, 'lon': TABLE.x, 'name': 'A', 'light': 'some', 'lightBy': 'lamp', 'lamp': 9,
                       'lamps': [[round(y, 6), round(x, 6)]]}
    assert 'light' not in rows[1]


def test_lv95_lamps_are_converted():
    lon, lat = pp.lv95_to_wgs84(2683250, 1247950)  # Zürich HB, about
    assert abs(lon - 8.540) < 0.002 and abs(lat - 47.378) < 0.002


def test_the_lamps_that_matter_are_stored_nearest_first():
    lamps = [lamp_feature(m) for m in (25, 6, 40, 14, 18, 29)]
    r = pp.Light([], lamps).at(TABLE, {})
    assert r['lamp'] == 6 and len(r['lamps']) == pp.LAMPS_SHOWN
    east = [round((lon - TABLE.x) * 75400) for _, lon in r['lamps']]
    assert east == [6, 14, 18, 25]  # 40 m is too far, the fifth within 30 m is left out


def test_table_details_are_normalised():
    d = pp.table_details({'material': 'concrete', 'net:material': 'metal', 'covered': 'yes', 'condition': 'deficient',
                          'check_date': '2025-06-01', 'surface': 'paving_stones', 'description': 'Netz etwas locker'})
    assert d == {'material': 'concrete', 'net': 'metal', 'covered': True, 'condition': 'bad', 'checked': '2025-06-01',
                 'ground': 'paving', 'osmNote': 'Netz etwas locker'}
    assert pp.table_details({'net': 'no', 'material': 'weird'}) == {'net': 'none'}
    assert pp.table_details({'check_date': 'last summer'}) == {}
