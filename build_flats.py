#!/usr/bin/env python3
"""Собирает flats.json для сайта из XML-фида (формат ЦИАН, jcat.ru).

Запуск:  python3 build_flats.py            — скачать фид и обновить flats.json
         python3 build_flats.py feed.xml   — взять фид из файла

Брони: квартира, которая пропала из фида, остаётся в flats.json с пометкой «bk» (время, когда пропала)
ещё BOOKING_DAYS дней. Если она вернётся в фид — пометка снимается. «since» — когда квартира впервые появилась.
Нужен только стандартный Python 3.8+.
"""
import json
import os
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import datetime, timedelta, timezone

FEED_URL = 'https://xml.jcat.ru/f/cian/cbf6e284/6a54c6ece4761/'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'flats.json')
BOOKING_DAYS = 10
MSK = timezone(timedelta(hours=3))

# Данные о ЖК, которых нет в фиде в готовом виде (адрес без дома, точка на карте, метро).
# Новый ЖК из фида появится на сайте и без этой таблицы: адрес и координаты возьмутся из его квартир.
PROJECTS = {
    '7889':    {'name': 'ЗИЛАРТ', 'addr': 'Москва, Автозаводская улица, вл.23', 'lat': 55.697894, 'lng': 37.632763, 'metro': 'ЗИЛ'},
    '8226':    {'name': 'Лучи', 'addr': 'Москва, Производственная улица', 'lat': 55.644219, 'lng': 37.38877, 'metro': 'Солнцево'},
    '4312264': {'name': 'Обручева 30', 'addr': 'Москва, Обручева улица', 'lat': 55.65593, 'lng': 37.52974, 'metro': 'Калужская'},
    '3984844': {'name': 'Парксайд', 'addr': 'Москва, 800-летия Москвы улица', 'lat': 55.607285, 'lng': 37.576965, 'metro': 'Пражская'},
    '3231111': {'name': 'ВЕЙВ', 'addr': 'Москва, Борисовские Пруды улица', 'lat': 55.637119, 'lng': 37.708024, 'metro': 'Каширская'},
    '4051330': {'name': 'Дмитровское небо', 'addr': 'Москва, Ильменский проезд, 2', 'lat': 55.859358, 'lng': 37.551436, 'metro': 'Селигерская'},
}
MAX_PHOTOS = 8

DECOR = {'without': 'Без отделки', 'rough': 'Черновая отделка', 'preFine': 'Предчистовая отделка',
         'fine': 'Чистовая отделка', 'fineWithFurniture': 'Отделка с мебелью', 'design': 'Дизайнерская отделка'}
QUARTER = {'first': 1, 'second': 2, 'third': 3, 'fourth': 4}


def https(u):
    return re.sub(r'^http://', 'https://', u.strip()) if u else None


def num(s, cast=float):
    try:
        return cast(float(s.replace(',', '.'))) if s and s.strip() else None
    except ValueError:
        return None


def yes(s):
    return 1 if (s or '').strip().lower() == 'true' else 0


def load_feed(src):
    if src:
        with open(src, 'rb') as fh:
            raw, modified = fh.read(), None
    else:
        req = urllib.request.Request(FEED_URL, headers={'User-Agent': 'flats-builder/1.0'})
        with urllib.request.urlopen(req, timeout=180) as r:
            raw, modified = r.read(), r.headers.get('Last-Modified')
    head = raw[:200].decode('ascii', 'ignore')
    enc = (re.search(r'encoding="([^"]+)"', head) or [None, 'utf-8'])[1]
    text = raw.decode(enc, errors='replace')
    text = re.sub(r'^<\?xml[^>]*\?>', '', text.lstrip('﻿'))
    return ET.fromstring(text), modified


def parse_flat(o):
    t = o.findtext
    photos = [(https(p.findtext('FullUrl')), p.findtext('PhotoType'), p.findtext('isDefault') == 'true')
              for p in o.findall('Photos/PhotoSchema')]
    img = https(t('LayoutPhoto/FullUrl')) or next((u for u, _, d in photos if d), None)
    flp = next((u for u, tp, _ in photos if tp == 'realtyFloorLayout'), None)
    # схемы из orders (кроме самой планировки и поэтажного плана): вторая — расположение квартиры в доме
    pngs = [u for u, tp, d in photos if '/files/orders/' in u and u.endswith('.png') and not d and tp != 'realtyFloorLayout']
    sch = pngs[1] if len(pngs) >= 2 else None
    rooms = num(t('FlatRoomsCount'), int) or 0
    if rooms == 9 or 'Студия' in (t('JKSchema/House/Flat/FlatType') or ''):
        rooms = 0
    y, q = num(t('Building/Deadline/Year'), int), QUARTER.get(t('Building/Deadline/Quarter') or '')
    f = {
        'id': t('ExternalId').strip(),
        'p': t('JKSchema/Id').strip(),
        'h': (t('JKSchema/House/Name') or '').strip(),
        's': (t('JKSchema/House/Flat/SectionNumber') or '').strip(),
        'no': (t('JKSchema/House/Flat/FlatNumber') or '').strip(),
        'fl': num(t('FloorNumber'), int),
        'ff': num(t('Building/FloorsCount'), int),
        'r': rooms,
        'eu': yes(t('IsEuroFlat')) if rooms else 0,
        'a': num(t('TotalArea')),
        'la': num(t('LivingArea')),
        'ka': num(t('KitchenArea')),
        'pr': num(t('BargainTerms/Price'), int),
        'mp': num(t('BargainTerms/AdditionalPrices/Option1/Price'), int),
        'dec': DECOR.get((t('Decoration') or '').strip(), (t('Decoration') or '').strip()),
        'ch': num(t('Building/CeilingHeight')),
        'd': f'{q} кв. {y}' if y and q else (str(y) if y else ''),
        'dk': y * 10 + q if y and q else None,
        'img': img,
        'ap': yes(t('IsApartments')),
        'ph': yes(t('IsPenthouse')),
    }
    if flp:
        f['flp'] = flp
    if sch:
        f['sch'] = sch
    return f, photos, o


def build(src=None):
    root, modified = load_feed(src)
    now = datetime.now(MSK).replace(microsecond=0).isoformat()
    try:
        with open(OUT, encoding='utf-8') as fh:
            old = json.load(fh)
    except (OSError, ValueError):
        old = {'flats': [], 'projects': []}
    prev = {f['id']: f for f in old.get('flats', [])}

    flats, proj_photos, proj_objs = [], {}, {}
    for o in root.iter('object'):
        if (o.findtext('Category') or '').strip() not in ('newBuildingFlatSale', 'flatSale'):
            continue
        f, photos, obj = parse_flat(o)
        if not f['pr'] or not f['a']:
            continue
        f['since'] = prev.get(f['id'], {}).get('since') or now
        flats.append(f)
        proj_photos.setdefault(f['p'], Counter()).update(
            u for u, tp, _ in photos if u and '/images/' in u and not tp)
        proj_objs.setdefault(f['p'], []).append(obj)

    # пропавшие из фида — под бронью BOOKING_DAYS дней
    live = {f['id'] for f in flats}
    cut = datetime.now(MSK) - timedelta(days=BOOKING_DAYS)
    for fid, f in prev.items():
        if fid in live:
            continue
        bk = f.get('bk') or now
        if datetime.fromisoformat(bk) > cut:
            flats.append({**f, 'bk': bk})

    projects = []
    for pid in dict.fromkeys(f['p'] for f in flats):
        meta = dict(PROJECTS.get(pid, {}))
        objs = proj_objs.get(pid, [])
        if not meta:
            o = objs[0] if objs else None
            meta = {'name': o.findtext('JKSchema/Name').strip() if o is not None else pid,
                    'addr': o.findtext('Address').strip() if o is not None else ''}
            pts = [(num(x.findtext('Coordinates/Lat')), num(x.findtext('Coordinates/Lng'))) for x in objs]
            pts = [p for p in pts if p[0] and p[1]]
            if pts:
                meta['lat'] = round(sum(p[0] for p in pts) / len(pts), 6)
                meta['lng'] = round(sum(p[1] for p in pts) / len(pts), 6)
        old_p = next((p for p in old.get('projects', []) if p['id'] == pid), {})
        photos = [u for u, _ in proj_photos.get(pid, Counter()).most_common(MAX_PHOTOS)] or old_p.get('photos', [])
        # время до метро: самое частое у квартир ЖК (mt — минут, mw — 1 пешком, 0 транспортом)
        way = Counter((num(x.findtext('Undergrounds/UndergroundInfoSchema/Time'), int),
                       x.findtext('Undergrounds/UndergroundInfoSchema/TransportType') == 'walk') for x in objs)
        way = [w for w in way.most_common() if w[0][0]]
        if way:
            meta['mt'], meta['mw'] = way[0][0][0], int(way[0][0][1])
        projects.append({'id': pid, **meta, 'photos': photos})

    data = {'projects': projects, 'flats': flats}
    same = json.dumps(data, sort_keys=True) == json.dumps(
        {'projects': old.get('projects'), 'flats': old.get('flats')}, sort_keys=True)
    out = {'updated': old.get('updated') if same and old.get('updated') else now,
           'feed_modified': modified or old.get('feed_modified'), **data}
    with open(OUT, 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(',', ':'))
    nbk = sum(1 for f in flats if f.get('bk'))
    print(f'{len(flats) - nbk} в продаже, {nbk} под бронью, {len(projects)} ЖК'
          + (' — без изменений' if same else ' — обновлено'))


if __name__ == '__main__':
    build(sys.argv[1] if len(sys.argv) > 1 else None)
