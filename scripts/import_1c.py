#!/usr/bin/env python3
"""
Import a 1C CommerceML (import.xml + offers.xml + import_files/) export into
static catalog.json / products.json consumed by the SPORT-AVTO frontend.

Usage: python3 scripts/import_1c.py
Reads from /root/1cNomenclature, writes to public/data/*.json and copies
referenced images into public/img/products/.
"""
import re
import os
import json
import shutil
import unicodedata

SRC_DIR = '/root/1cNomenclature'
OUT_DATA_DIR = '/root/sport-avto35/public/data'
OUT_IMG_DIR = '/root/sport-avto35/public/img/products'
RETAIL_PRICE_TYPE = 'a7dcfecd-d59d-11dd-be7d-00151753b84d'
BRAND_PROP_ID = 'b551050f-ecff-11e4-970b-00151753b84c'

TRANSLIT = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e',
    'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
    'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u',
    'ф': 'f', 'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sch',
    'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya',
}


def slugify(text, used):
    text = text.strip().lower()
    out = []
    for ch in text:
        if ch in TRANSLIT:
            out.append(TRANSLIT[ch])
        elif ch.isalnum():
            out.append(ch)
        else:
            out.append('-')
    slug = re.sub(r'-+', '-', ''.join(out)).strip('-') or 'category'
    base = slug
    i = 2
    while slug in used:
        slug = f'{base}-{i}'
        i += 1
    used.add(slug)
    return slug


def unescape(text):
    return (text.replace('&amp;', '&').replace('&lt;', '<').replace('&gt;', '>')
                .replace('&quot;', '"').replace('&apos;', "'"))


def humanize(text):
    text = re.sub(r'\s+', ' ', text).strip()
    if not text:
        return text
    # Product/category names come in as ALL CAPS in the 1C export; convert to
    # sentence case for a modern look, but leave existing mixed-case brand
    # spellings (e.g. "ВерстакоФФ") untouched.
    if text == text.upper():
        text = text[0] + text[1:].lower()
    return text


CATEGORY_ICONS = {
    'bytovaya-himiya': 'gift',
    'apparaty-vysokogo-davleniya-avd': 'truck',
    'turizm-otdyh': 'bag',
    'uborochnoe-oborudovanie': 'wrench',
    'soputstvuyuschie-tovary': 'filter',
    'perchatki-rabochie': 'bag',
    'elementy-pitaniya': 'bag',
    'telezhki': 'truck',
    'verstaki': 'wrench',
    'aksessuary-dlya-mebeli': 'building',
    'lezhaki-i-sideniya': 'building',
    'stellazhi': 'building',
    'shkafy': 'building',
}


def parse_groups(s, pos):
    nodes = []
    while True:
        m = re.match(r'\s*<Группа>', s[pos:])
        if not m:
            break
        pos += m.end()
        idm = re.match(r'\s*<Ид>([^<]+)</Ид>', s[pos:])
        pos += idm.end()
        namem = re.match(r'\s*<Наименование>([^<]*)</Наименование>', s[pos:])
        pos += namem.end()
        node = {'id': idm.group(1), 'name': unescape(namem.group(1)).strip(), 'children': []}
        gm = re.match(r'\s*<Группы>', s[pos:])
        if gm:
            pos += gm.end()
            children, pos = parse_groups(s, pos)
            node['children'] = children
            endgm = re.match(r'\s*</Группы>', s[pos:])
            pos += endgm.end()
        endm = re.match(r'\s*</Группа>', s[pos:])
        pos += endm.end()
        nodes.append(node)
    return nodes, pos


def main():
    print('Reading import.xml...')
    with open(os.path.join(SRC_DIR, 'import.xml'), 'r', encoding='utf-8') as f:
        data = f.read()

    # ---- categories (Классификатор / Группы) ----
    idx = data.find('<Группы>')
    end_idx = data.find('<Свойства>')
    section = data[idx:end_idx]
    body = section[len('<Группы>'):section.rfind('</Группы>')]
    tree, _ = parse_groups(body, 0)

    used_slugs = set()
    categories = {}   # id -> {id, slug, title, parentId, level}
    category_children_count = {}  # level-2 category id -> product count

    def walk(node, parent_id, level):
        categories[node['id']] = {
            'id': node['id'],
            'slug': slugify(node['name'], used_slugs) if level == 2 else None,
            'title': node['name'],
            'parentId': parent_id,
            'level': level,
        }
        for child in node['children']:
            walk(child, node['id'], level + 1)

    for root in tree:
        walk(root, None, 1)

    def resolve_to_level2(group_id):
        node = categories.get(group_id)
        seen = 0
        while node and node['level'] != 2 and seen < 10:
            node = categories.get(node['parentId'])
            seen += 1
        return node

    level2_categories = [c for c in categories.values() if c['level'] == 2]
    print(f'Parsed {len(categories)} groups, {len(level2_categories)} top-level categories')

    # ---- brand dictionary (Свойства) ----
    props_idx = data.find('<Свойства>')
    props_end = data.find('</Свойства>', props_idx) + len('</Свойства>')
    props_section = data[props_idx:props_end]
    brand_block_m = re.search(
        r'<Свойство>\s*<Ид>' + re.escape(BRAND_PROP_ID) + r'</Ид>(.*?)</Свойство>',
        props_section, re.S)
    brand_variants = {}
    if brand_block_m:
        for vid, vname in re.findall(r'<ИдЗначения>([^<]+)</ИдЗначения>\s*<Значение>([^<]*)</Значение>', brand_block_m.group(1)):
            brand_variants[vid] = unescape(vname).strip()
    print(f'{len(brand_variants)} brand values')

    # ---- offers.xml (price + stock) ----
    print('Reading offers.xml...')
    with open(os.path.join(SRC_DIR, 'offers.xml'), 'r', encoding='utf-8') as f:
        offers_data = f.read()

    offers = {}
    for m in re.finditer(r'<Предложение>(.*?)</Предложение>', offers_data, re.S):
        block = m.group(1)
        idm = re.match(r'\s*<Ид>([^<#]+)', block)
        if not idm:
            continue
        pid = idm.group(1)
        price = None
        for pm in re.finditer(r'<Цена>(.*?)</Цена>', block, re.S):
            pblock = pm.group(1)
            type_m = re.search(r'<ИдТипаЦены>([^<]+)</ИдТипаЦены>', pblock)
            if type_m and type_m.group(1) == RETAIL_PRICE_TYPE:
                price_m = re.search(r'<ЦенаЗаЕдиницу>([^<]+)</ЦенаЗаЕдиницу>', pblock)
                if price_m:
                    price = float(price_m.group(1))
        qty_m = re.search(r'<Количество>([^<]+)</Количество>', block)
        qty = float(qty_m.group(1)) if qty_m else 0
        if price:
            offers[pid] = {'price': price, 'qty': qty}
    print(f'{len(offers)} offers with retail price')

    # ---- products (Каталог / Товары / Товар) ----
    catalog_idx = data.find('<Товары>')
    catalog_end = data.find('</Товары>') + len('</Товары>')
    catalog_section = data[catalog_idx:catalog_end]

    products = []
    used_images = set()
    skipped_no_offer = 0
    skipped_no_category = 0

    for m in re.finditer(r'<Товар>(.*?)</Товар>', catalog_section, re.S):
        block = m.group(1)
        idm = re.match(r'\s*<Ид>([^<]+)</Ид>', block)
        pid = idm.group(1)

        offer = offers.get(pid)
        if not offer:
            skipped_no_offer += 1
            continue

        art_m = re.search(r'<Артикул>([^<]*)</Артикул>', block)
        sku = art_m.group(1).strip() if art_m else ''
        if len(sku) < 2 or not any(ch.isalnum() for ch in sku):
            sku = pid[:8]

        name_m = re.search(r'<Наименование>([^<]*)</Наименование>', block)
        title = unescape(name_m.group(1)).strip() if name_m else 'Товар'

        groups_m = re.search(r'<Группы>(.*?)</Группы>', block, re.S)
        group_ids = re.findall(r'<Ид>([^<]+)</Ид>', groups_m.group(1)) if groups_m else []
        category = None
        for gid in group_ids:
            category = resolve_to_level2(gid)
            if category:
                break
        if not category:
            skipped_no_category += 1
            continue

        images = re.findall(r'<Картинка>([^<]+)</Картинка>', block)
        images = [img.strip() for img in images]
        for img in images:
            used_images.add(img)

        desc_m = re.search(r'<Описание>(.*?)</Описание>', block, re.S)
        description = unescape(desc_m.group(1)).strip() if desc_m else ''
        description = re.sub(r'\n{3,}', '\n\n', description)[:1000]

        brand = ''
        brand_m = re.search(
            r'<ЗначенияСвойства>\s*<Ид>' + re.escape(BRAND_PROP_ID) + r'</Ид>\s*<Значение>([^<]*)</Значение>',
            block)
        if brand_m and brand_m.group(1):
            brand = brand_variants.get(brand_m.group(1), '')
        if brand.strip().lower() in ('no brand', 'нет бренда', 'без бренда'):
            brand = ''

        qty = offer['qty']
        if qty <= 0:
            stock, delivery = 'order', 5
        elif qty <= 3:
            stock, delivery = 'low_stock', 1
        else:
            stock, delivery = 'in_stock', 0

        products.append({
            'id': pid,
            'sku': sku,
            'title': humanize(title),
            'brand': brand,
            'categorySlug': category['slug'],
            'images': [f"/img/products/{img.replace('import_files/', '')}" for img in images],
            'price': round(offer['price']),
            'currency': 'RUB',
            'stock': stock,
            'deliveryDays': delivery,
            'rating': 0,
            'reviewsCount': 0,
            'isOriginal': False,
            'compatibleVehicleIds': [],
            'description': description,
            'specs': {},
        })

    print(f'{len(products)} products built, skipped {skipped_no_offer} (no offer), {skipped_no_category} (no category)')

    # ---- category product counts ----
    counts = {}
    for p in products:
        counts[p['categorySlug']] = counts.get(p['categorySlug'], 0) + 1

    out_categories = []
    for c in level2_categories:
        if counts.get(c['slug'], 0) == 0:
            continue
        icon = CATEGORY_ICONS.get(c['slug'], 'bag')
        out_categories.append({
            'id': c['id'],
            'slug': c['slug'],
            'title': humanize(c['title']),
            'image': f'/img/placeholders/{icon}.svg',
            'icon': icon,
            'productCount': counts.get(c['slug'], 0),
        })
    out_categories.sort(key=lambda c: -c['productCount'])

    os.makedirs(OUT_DATA_DIR, exist_ok=True)
    with open(os.path.join(OUT_DATA_DIR, 'categories.json'), 'w', encoding='utf-8') as f:
        json.dump(out_categories, f, ensure_ascii=False, indent=0)
    with open(os.path.join(OUT_DATA_DIR, 'products.json'), 'w', encoding='utf-8') as f:
        json.dump(products, f, ensure_ascii=False, indent=0)

    print(f'{len(out_categories)} non-empty categories written')

    # ---- copy referenced images ----
    print(f'Copying {len(used_images)} referenced images...')
    os.makedirs(OUT_IMG_DIR, exist_ok=True)
    copied = 0
    missing = 0
    for img in used_images:
        rel = img.replace('import_files/', '')
        src = os.path.join(SRC_DIR, 'import_files', rel)
        dst = os.path.join(OUT_IMG_DIR, rel)
        if not os.path.exists(src):
            missing += 1
            continue
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        if not os.path.exists(dst):
            shutil.copyfile(src, dst)
        copied += 1
    print(f'Copied {copied} images, {missing} missing on disk')


if __name__ == '__main__':
    main()
