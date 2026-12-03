#!/usr/bin/env python3
"""Собирает flats.json для сайта из XML-фида (формат ЦИАН, jcat.ru).

Запуск:  python3 build_flats.py            — скачать фид и обновить flats.json
         python3 build_flats.py feed.xml   — взять фид из файла

Брони: квартира, которая пропала из фида, остаётся в flats.json с пометкой «bk» (время, когда пропала)
ещё BOOKING_DAYS дней. Если она вернётся в фид — пометка снимается. «since» — когда квартира впервые появилась.
Планировки и фото ЖК скачиваются в папки plans/ и photos/ рядом с сайтом: с GitHub Pages они грузятся
быстрее и надёжнее, чем с сервера фида (особенно с телефона). Фото уменьшаются до PHOTO_MAX пикселей —
через Pillow (pip install pillow), а на Mac можно и без него (sips). Скачиваются только новые файлы.
"""
import hashlib
import json
import math
import os
import shutil
import subprocess
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

FEED_URL = 'https://xml.jcat.ru/f/cian/cbf6e284/6a54c6ece4761/'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'flats.json')
BOOKING_DAYS = 10
ROOT = os.path.dirname(os.path.abspath(__file__))
PHOTO_MAX = 1600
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

# Парксайд, 2 очередь: в фиде у этих квартир нет планировок. Берём их из каталога очереди
# (планировки plans2/<корпус>-<номер>.jpg, вид из окна, поэтажные планы book/p-NN.jpg).
PARKSIDE2 = {
    'project': '3984844',
    'source': 'https://nmsvglgf-hub.github.io/parkside/',
    # квартиры, которых нет в каталоге очереди: та же планировка из каталога «Простора»
    'fallback': 'https://alenawork001-creator.github.io/lsr-prostor/lsr/parkside2/plans/{k}-{n}.jpg',
    'due': ('3 кв. 2028', 20283),          # в фиде у 2 очереди ошибочно стоит срок 1 очереди («дом сдан»)
    # страница поэтажного плана: корпус → [этаж с, этаж по, страница]
    'floors': {1: [(2, 2, 3), (3, 18, 4), (19, 20, 5), (21, 22, 6)], 2: [(1, 2, 7), (3, 18, 8), (19, 20, 9), (21, 22, 10)],
               3: [(1, 2, 11), (3, 19, 12), (20, 21, 13), (22, 27, 14), (28, 28, 15)]},
}
# Схема метро (линии, цвета, станции с координатами) — открытый справочник hh.ru; копия лежит в metro.json
METRO_URL = 'https://api.hh.ru/metro/1'
# номера линий, как на схеме Московского метро (у справочника свои коды)
LINE_NO = {'133': '8А', '95': '14', '97': '11', '98': '15', '137': '16', '171': '17',
           '131': 'D1', '132': 'D2', '135': 'D3', '136': 'D4'}
METRO_MAX_KM = 2.2       # станции дальше не показываем
METRO_SHOW = 3           # сколько станций в строке сторис
VIEWS = {'лес': 'на лес', 'улица': 'на улицу', 'парк': 'на парк', 'двор': 'во двор'}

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


def fetch(url, tries=3):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'flats-builder/1.0'})
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception:
            if k == tries - 1:
                return None


def shrink_photo(src, dst):
    """Уменьшает фото до PHOTO_MAX по длинной стороне и сохраняет в JPEG."""
    try:
        from PIL import Image
        with Image.open(src) as im:
            im = im.convert('RGB')
            im.thumbnail((PHOTO_MAX, PHOTO_MAX))
            im.save(dst, 'JPEG', quality=80, optimize=True, progressive=True)
        return True
    except ImportError:
        if shutil.which('sips'):
            return subprocess.run(['sips', '-Z', str(PHOTO_MAX), '-s', 'format', 'jpeg', '-s', 'formatOptions', '80',
                                   src, '--out', dst], capture_output=True).returncode == 0
    except Exception:
        pass
    return False


def localize(urls, folder, photo=False):
    """Скачивает картинки в папку сайта; возвращает {адрес в фиде: путь на сайте}. Что не скачалось — остаётся ссылкой."""
    os.makedirs(os.path.join(ROOT, folder), exist_ok=True)
    def one(u):
        ext = '.jpg' if photo else (os.path.splitext(u.split('?')[0])[1].lower() or '.png')
        rel = f'{folder}/{hashlib.sha1(u.encode()).hexdigest()[:16]}{ext}'
        path = os.path.join(ROOT, rel)
        if os.path.exists(path):
            return u, rel
        data = fetch(u)
        if not data:
            return u, u
        if photo:
            tmp = path + '.src'
            with open(tmp, 'wb') as fh:
                fh.write(data)
            ok = shrink_photo(tmp, path)
            os.remove(tmp)
            if not ok:
                return u, u
        else:
            with open(path + '.tmp', 'wb') as fh:
                fh.write(data)
            os.replace(path + '.tmp', path)
        return u, rel
    with ThreadPoolExecutor(12) as ex:
        return dict(ex.map(one, sorted(set(urls))))


def prune(folder, keep):
    d = os.path.join(ROOT, folder)
    for name in os.listdir(d) if os.path.isdir(d) else []:
        if f'{folder}/{name}' not in keep:
            os.remove(os.path.join(d, name))


def parkside2_catalog():
    """Каталог 2 очереди: {(корпус, номер): данные}. Новые планировки докачиваются в parkside2/."""
    saved = os.path.join(ROOT, 'parkside2', 'catalog.json')
    page = fetch(PARKSIDE2['source'])
    m = re.search(rb'const DATA = (\[.*?\]);', page or b'')
    if m:
        cat = json.loads(m.group(1).decode('utf-8'))
        os.makedirs(os.path.dirname(saved), exist_ok=True)
        with open(saved, 'w', encoding='utf-8') as fh:
            json.dump(cat, fh, ensure_ascii=False)
    else:
        try:
            with open(saved, encoding='utf-8') as fh:
                cat = json.load(fh)
        except (OSError, ValueError):
            return {}
    need = [x['img'] for x in cat if x.get('img')]
    need += [f'book/p-{pg:02d}.jpg' for rows in PARKSIDE2['floors'].values() for _, _, pg in rows]
    def get(rel):
        path = os.path.join(ROOT, 'parkside2', rel)
        if os.path.exists(path):
            return
        data = fetch(PARKSIDE2['source'] + rel)
        if data and data[:2] == b'\xff\xd8':
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, 'wb') as fh:
                fh.write(data)
    with ThreadPoolExecutor(12) as ex:
        list(ex.map(get, sorted(set(need))))
    return {(int(x['k']), str(x['n'])): x for x in cat}


def apply_parkside2(f, cat):
    if f['p'] != PARKSIDE2['project']:
        return
    m = re.search(r'2 очередь, корп\. (\d+)', f['h'])
    if not m:
        return
    k = int(m.group(1))
    f['d'], f['dk'] = PARKSIDE2['due']
    x = cat.get((k, f['no'])) or {}
    plan = os.path.join('parkside2', x.get('img') or f'plans2/{k}-{f["no"]}.jpg')
    path = os.path.join(ROOT, plan)
    if not os.path.exists(path) and not x:
        data = fetch(PARKSIDE2['fallback'].format(k=k, n=f['no']), tries=2)
        if data and data[:2] == b'\xff\xd8':
            with open(path, 'wb') as fh:
                fh.write(data)
    if not f.get('img') and os.path.exists(path):
        f['img'] = plan
    if x.get('r') == 'st':
        f['r'], f['eu'] = 0, 0
    if x.get('v'):
        f['view'] = VIEWS.get(x['v'], x['v'])
    page = next((pg for a, b, pg in PARKSIDE2['floors'].get(k, []) if a <= (f['fl'] or 0) <= b), None)
    flp = page and os.path.join('parkside2', f'book/p-{page:02d}.jpg')
    if flp and os.path.exists(os.path.join(ROOT, flp)):
        f['flp'] = flp


def metro_lines():
    saved = os.path.join(ROOT, 'metro.json')
    raw = fetch(METRO_URL)
    try:
        lines = json.loads(raw.decode('utf-8'))['lines']
        lines = [{'id': l['id'], 'c': '#' + l['hex_color'].upper(), 'name': l['name'].strip(),
                  'st': [[x['name'], x['lat'], x['lng']] for x in l['stations'] if x.get('lat')]} for l in lines]
        with open(saved, 'w', encoding='utf-8') as fh:
            json.dump(lines, fh, ensure_ascii=False)
        return lines
    except Exception:
        try:
            with open(saved, encoding='utf-8') as fh:
                return json.load(fh)
        except (OSError, ValueError):
            return []


def dist_m(a, b, c, d):
    x = math.radians(d - b) * math.cos(math.radians((a + c) / 2))
    return 6371000 * math.hypot(x, math.radians(c - a))


def nearby_metro(lat, lng, lines, walk_feed=None, main=None):
    """Ближайшие станции для строки «метро» в сторис: разные линии в приоритете.
    Возвращает {'st': [{'n': станция, 'l': [[номер, цвет, мцд], …], 'm': метров}], 'walk': мин, 'drive': [от, до]}."""
    by = {}
    for l in lines:
        for name, a, b in l['st']:
            d = dist_m(lat, lng, a, b)
            if d > METRO_MAX_KM * 1000 and not (name == main and d < 8000):   # станция из фида — всегда
                continue
            x = by.setdefault(name, {'n': name, 'l': [], 'm': d})
            x['m'] = min(x['m'], d)
            no = LINE_NO.get(l['id'], l['id'])
            if no not in [y[0] for y in x['l']]:
                x['l'].append([no, l['c'], int(no.startswith('D'))])
    near = sorted(by.values(), key=lambda x: x['m'])
    if not near:
        return None
    first = next((x for x in near if x['n'] == main), near[0])
    pick, seen = [first], {y[0] for y in first['l']}
    for x in near:                               # сначала станции новых линий
        if len(pick) == METRO_SHOW:
            break
        if x not in pick and not {y[0] for y in x['l']} <= seen:
            pick.append(x)
            seen |= {y[0] for y in x['l']}
    for x in near:
        if len(pick) < METRO_SHOW and x not in pick and x['m'] < 1500:
            pick.append(x)
    pick.sort(key=lambda x: x['m'])
    walk = walk_feed or max(3, round(pick[0]['m'] * 1.3 / 75))
    walk = walk if walk <= 20 else None          # дальше 20 минут пешком не пишем
    lo = max(3, round(pick[0]['m'] * 1.4 / 450) + 2)            # ~27 км/ч по городу, плюс выезд и парковка
    drive = [lo, max(lo + 3, round(pick[-1]['m'] * 1.4 / 450) + 3)]
    for x in pick:
        x['m'] = round(x['m'])
    return {'st': pick, 'walk': walk, 'drive': drive}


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
    p2 = parkside2_catalog()
    metro = metro_lines()
    for o in root.iter('object'):
        if (o.findtext('Category') or '').strip() not in ('newBuildingFlatSale', 'flatSale'):
            continue
        f, photos, obj = parse_flat(o)
        if not f['pr'] or not f['a']:
            continue
        apply_parkside2(f, p2)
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
        if meta.get('lat') and metro:
            near = nearby_metro(meta['lat'], meta['lng'], metro, meta.get('mt') if meta.get('mw') else None, meta.get('metro'))
            if near:
                meta['near'] = near
        projects.append({'id': pid, **meta, 'photos': photos})

    # картинки — на сайт
    plans = localize([f['img'] for f in flats if (f.get('img') or '').startswith('http')], 'plans')
    for f in flats:
        f['img'] = plans.get(f.get('img'), f.get('img'))
    pics = localize([u for p in projects for u in p['photos'] if u.startswith('http')], 'photos', photo=True)
    for p in projects:
        p['photos'] = [pics.get(u, u) for u in p['photos']]
    prune('plans', {f.get('img') for f in flats})
    prune('photos', {u for p in projects for u in p['photos']})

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
