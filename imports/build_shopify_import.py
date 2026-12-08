#!/usr/bin/env python3
"""Convert the Once Golden product sheet into a Shopify product import CSV.

Usage:
    python3 imports/build_shopify_import.py "<source sheet>.csv" imports/shopify-products-import.csv

Also writes metaobject-entries.csv next to the output: the producer / from /
category metaobject entries (by handle) that must exist before importing.
"""
import csv
import re
import sys
from pathlib import Path

# Metafields the theme reads (blocks/_product-detail.liquid, sections/main-product.liquid).
MF = {
    'sounds_like': 'Sounds like (product.metafields.custom.sounds_like)',
    'alcohol': 'Alcohol (product.metafields.custom.alcohol)',
    'size': 'Size (product.metafields.custom.size)',
    'flavour_notes': 'Flavour notes (product.metafields.custom.flavour_notes)',
    'serve': 'Serve (product.metafields.custom.serve)',
    'producer': 'Producer (product.metafields.custom.producer)',
    'from': 'From (product.metafields.custom.from)',
    'category': 'Category (product.metafields.custom.category)',
    'badge': 'Badge (product.metafields.custom.badge)',
    'what_is_it': 'What is it (product.metafields.custom.what_is_it)',
}

CATEGORY_FIXES = {
    'Red Wibne': 'Red Wine',
    'Rum/ Cane Spirit': 'Rum/Cane Spirit',
    'Tequila/ Mezcal': 'Tequila/Mezcal',
}
# Stand-ins until the client supplies real prices and product shots.
# The image is the existing "Doom Juice Weiss 2025" product shot.
PLACEHOLDER_PRICE = '20.00'
PLACEHOLDER_IMAGE = 'https://cdn.shopify.com/s/files/1/0858/3659/5448/files/juice.png?v=1792891482'

# Allowed values of the custom.badge metafield.
BADGES = ('New', 'Limited', 'Staff Pick', 'Back in Stock')
VENDOR_FIXES = {'Nosferatu': 'Nosferatu Distillery'}
# Entries that already exist in the store under a different handle.
EXISTING_HANDLES = {'riverland-sa': 'riverland-south-australia'}

# Sortilege rows have no category in the sheet; inferred from "What is it".
CATEGORY_INFERRED = {'Whisky Liqueur': 'Liqueurs & amaro', 'Canadian Whisky': 'Whisky', 'Whisky': 'Whisky'}

ABV_IN_TITLE = re.compile(r'\s*\b\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?\s*%')


def slug(text):
    text = text.lower().replace('&', ' and ').replace("'", '')
    for a, b in (('ñ', 'n'), ('é', 'e'), ('ü', 'u'), ('ç', 'c')):
        text = text.replace(a, b)
    return re.sub(r'[^a-z0-9]+', '-', text).strip('-')


def ref(name):
    handle = slug(name)
    return EXISTING_HANDLES.get(handle, handle)


def fmt_abv(value):
    return f'{float(value):g}%'


def main(src, out):
    rows, notes = [], []
    metaobjects = {'producer': {}, 'from': {}, 'category': {}}
    handles = set()

    with open(src, newline='', encoding='utf-8-sig') as f:
        for line, r in enumerate(csv.DictReader(f), start=2):
            r = {k.replace(' *', '').strip(): (v or '').strip() for k, v in r.items()}
            raw_title = r['Product name']
            if not raw_title or raw_title.startswith('EXAMPLE'):
                continue

            # Title: drop trailing apostrophe, "NEW" flag and ABV (kept in its own field).
            title = raw_title
            is_new = bool(re.search(r'\bNEW\b', title))
            title = re.sub(r'\s*\bNEW\b', '', title)
            abv_match = ABV_IN_TITLE.search(title)
            title = ABV_IN_TITLE.sub('', title)
            title = re.sub(r"'\s*$", '', title)
            title = re.sub(r'\s+', ' ', title).strip()

            abv = r['ABV (%)']
            if not abv and abv_match and '-' not in abv_match.group():
                abv = abv_match.group().strip(' %')
                notes.append(f'row {line}: ABV {abv}% taken from product name "{raw_title}"')

            vendor = VENDOR_FIXES.get(r['Producer'], r['Producer'])
            category = CATEGORY_FIXES.get(r['Category'], r['Category'])
            if not category:
                category = CATEGORY_INFERRED.get(r['What is it'], '')
                notes.append(f'row {line}: category blank for "{title}" -> inferred "{category}"')
            region = r['Region + Country']

            badge = r['Badge'] or ('New' if is_new else '')
            if badge and badge not in BADGES:
                sys.exit(f'row {line}: badge "{badge}" is not one of {BADGES}')

            handle = f'{slug(vendor)}-{slug(title)}'
            if handle in handles:
                sys.exit(f'duplicate handle {handle} (row {line})')
            handles.add(handle)

            for kind, name in (('producer', vendor), ('from', region), ('category', category)):
                if name:
                    metaobjects[kind][ref(name)] = name

            volume = r['Volume (ml)']
            rows.append({
                'Handle': handle,
                'Title': title,
                'Body (HTML)': '',
                'Vendor': vendor,
                'Type': category,
                'Tags': '',
                'Published': 'FALSE',
                'Option1 Name': 'Title',
                'Option1 Value': 'Default Title',
                'Variant SKU': '',
                'Variant Inventory Policy': 'deny',
                'Variant Fulfillment Service': 'manual',
                'Variant Price': PLACEHOLDER_PRICE,
                'Variant Requires Shipping': 'TRUE',
                'Variant Taxable': 'TRUE',
                'Image Src': PLACEHOLDER_IMAGE,
                'Image Position': '1',
                'Status': 'draft',
                MF['sounds_like']: r['Sounds like'],
                MF['badge']: badge,
                MF['what_is_it']: r['What is it'],
                MF['alcohol']: fmt_abv(abv) if abv else '',
                MF['size']: f'{volume}ml' if volume else '',
                MF['flavour_notes']: r['Flavour notes'],
                MF['serve']: r['How to serve'],
                MF['producer']: ref(vendor),
                MF['from']: ref(region),
                MF['category']: ref(category),
            })

    out = Path(out)
    with open(out, 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

    with open(out.with_name('metaobject-entries.csv'), 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(['Metafield', 'Handle', 'Display name'])
        for kind, entries in metaobjects.items():
            for handle, name in sorted(entries.items()):
                w.writerow([kind, handle, name])

    print(f'{len(rows)} products -> {out}')
    for kind, entries in metaobjects.items():
        print(f'{len(entries)} {kind} entries')
    blank = lambda col: sum(1 for r in rows if not r[col])
    print(f'missing: ABV {blank(MF["alcohol"])}, size {blank(MF["size"])}, '
          f'what-is-it {blank(MF["what_is_it"])}')
    print(f'placeholder price {PLACEHOLDER_PRICE} and placeholder image on all {len(rows)} products')
    print('\n'.join(notes))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
